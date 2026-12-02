-- ============================================================
-- Freguês - Migration 065
-- 1) Pedido por telefone (Balcão/PDV): retirada ou ENTREGA, com endereço,
--    taxa pela regra do cardápio (bairro, frete grátis), cliente
--    cadastrado (fidelidade e endereço salvo) e pagamento dividido.
-- 2) Caixa: abertura com fundo de troco, sangria/suprimento, resumo por
--    forma de pagamento e fechamento com o contado e a diferença.
-- 3) Forma de pagamento do pedido pode ser trocada/dividida depois.
-- Gerada por scratchpad/gen065.cjs a partir da 047 (balcao_sale).
-- Depende da 064 (motoboys: a entrega do telefone recebe o motoboy padrão).
-- ============================================================

ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_splits JSONB;

-- Valida e arruma a divisão do pagamento: [{method, amount}], soma = total.
-- NULL quando não há divisão (uma forma só).
CREATE OR REPLACE FUNCTION normalize_payment_splits(p_splits JSONB, p_total NUMERIC)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $fn$
DECLARE
  v_out JSONB := '[]'::jsonb;
  v_sum NUMERIC := 0;
  s JSONB;
BEGIN
  IF p_splits IS NULL OR jsonb_typeof(p_splits) <> 'array' OR jsonb_array_length(p_splits) < 2 THEN
    RETURN NULL;
  END IF;
  IF jsonb_array_length(p_splits) > 4 THEN
    RAISE EXCEPTION 'Divida o pagamento em no máximo 4 formas.';
  END IF;
  FOR s IN SELECT * FROM jsonb_array_elements(p_splits) LOOP
    IF s->>'method' NOT IN ('dinheiro', 'pix', 'cartao_credito', 'cartao_debito', 'outro') THEN
      RAISE EXCEPTION 'Forma de pagamento inválida na divisão.';
    END IF;
    IF COALESCE((s->>'amount')::numeric, 0) <= 0 THEN
      RAISE EXCEPTION 'Cada parte do pagamento precisa ter um valor.';
    END IF;
    v_sum := v_sum + round((s->>'amount')::numeric, 2);
    v_out := v_out || jsonb_build_object('method', s->>'method', 'amount', round((s->>'amount')::numeric, 2));
  END LOOP;
  IF abs(v_sum - round(p_total, 2)) > 0.009 THEN
    RAISE EXCEPTION 'As partes do pagamento somam R$ %, mas o total é R$ %.', replace(to_char(v_sum, 'FM999990.00'), '.', ','), replace(to_char(p_total, 'FM999990.00'), '.', ',');
  END IF;
  RETURN v_out;
END;
$fn$;

CREATE OR REPLACE FUNCTION balcao_sale(p_payload JSONB)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_est_id UUID := (p_payload->>'establishment_id')::uuid;
  v_items JSONB := COALESCE(p_payload->'items', '[]'::jsonb);
  v_item JSONB;
  v_sel JSONB;
  v_qty INT;
  v_stock RECORD;
  v_subtotal NUMERIC;
  v_discount NUMERIC := GREATEST(COALESCE(NULLIF(p_payload->>'discount', '')::numeric, 0), 0);
  v_total NUMERIC;
  v_id UUID := gen_random_uuid();
  v_tracking BOOLEAN;
  v_status TEXT := 'completed';
  o orders%ROWTYPE;
  e establishments%ROWTYPE;
  v_order_type TEXT := CASE WHEN p_payload->>'order_type' = 'delivery' THEN 'delivery' ELSE 'pickup' END;
  v_fee NUMERIC := 0;
  v_addr JSONB := p_payload->'delivery_address';
  v_neigh delivery_neighborhoods%ROWTYPE;
  v_splits JSONB;
  v_payment TEXT := NULLIF(p_payload->>'payment_method', '');
  v_digits TEXT;
  v_customer_id UUID;
BEGIN
  SELECT COALESCE(order_tracking_enabled, true) INTO v_tracking
  FROM establishments WHERE id = v_est_id AND owner_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loja não encontrada.';
  END IF;
  SELECT * INTO e FROM establishments WHERE id = v_est_id;
  IF jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'Adicione itens à venda.';
  END IF;
  IF COALESCE((p_payload->>'send_to_kitchen')::boolean, false) OR v_order_type = 'delivery' THEN
    v_status := CASE WHEN v_tracking THEN 'preparing' ELSE 'pending' END;
  END IF;

  -- Confere estoque com trava de linha antes de vender.
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_items) LOOP
    v_qty := COALESCE((v_item->>'quantity')::int, 0);
    IF v_qty < 1 THEN
      RAISE EXCEPTION 'Quantidade inválida.';
    END IF;
    FOR v_sel IN
      SELECT * FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(v_item->'combo_selections') = 'array' AND jsonb_array_length(v_item->'combo_selections') > 0
             THEN v_item->'combo_selections' ELSE jsonb_build_array(v_item) END)
    LOOP
      SELECT name, stock_qty, track_stock INTO v_stock FROM products
      WHERE id = (v_sel->>'product_id')::uuid AND establishment_id = v_est_id FOR UPDATE;
      IF FOUND AND v_stock.track_stock AND v_stock.stock_qty < v_qty THEN
        RAISE EXCEPTION 'Estoque insuficiente de % (disponível: %).', v_stock.name, v_stock.stock_qty;
      END IF;
    END LOOP;
  END LOOP;

  SELECT round(COALESCE(SUM((i->>'total_price')::numeric), 0), 2) INTO v_subtotal FROM jsonb_array_elements(v_items) i;
  v_discount := LEAST(round(v_discount, 2), v_subtotal);

  -- Pedido por telefone com entrega: mesma regra de taxa do cardápio
  -- (bairro, taxa geral, frete grátis acima do valor), salvo se a loja
  -- digitou a taxa na hora.
  IF v_order_type = 'delivery' THEN
    IF v_addr IS NULL OR COALESCE(trim(v_addr->>'street'), '') = '' OR COALESCE(trim(v_addr->>'number'), '') = '' THEN
      RAISE EXCEPTION 'Informe rua e número para a entrega.';
    END IF;
    IF NULLIF(v_addr->>'neighborhood_id', '') IS NOT NULL THEN
      SELECT * INTO v_neigh FROM delivery_neighborhoods
      WHERE id = (v_addr->>'neighborhood_id')::uuid AND establishment_id = v_est_id AND is_active = true;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Bairro não encontrado. Escolha de novo.';
      END IF;
      v_fee := v_neigh.fee;
      v_addr := v_addr || jsonb_build_object('neighborhood', v_neigh.name);
    ELSE
      IF COALESCE(trim(v_addr->>'neighborhood'), '') = '' THEN
        RAISE EXCEPTION 'Informe o bairro.';
      END IF;
      v_fee := COALESCE(e.delivery_fee, 0);
    END IF;
    IF COALESCE(e.free_shipping_threshold, 0) > 0 AND v_subtotal >= e.free_shipping_threshold THEN
      v_fee := 0;
    END IF;
    IF NULLIF(p_payload->>'shipping_fee', '') IS NOT NULL THEN
      v_fee := GREATEST(0, (p_payload->>'shipping_fee')::numeric);
    END IF;
    v_fee := round(v_fee, 2);
    v_addr := jsonb_build_object(
      'street', left(trim(v_addr->>'street'), 120),
      'number', left(trim(v_addr->>'number'), 20),
      'neighborhood', left(trim(COALESCE(v_addr->>'neighborhood', '')), 80),
      'complement', NULLIF(left(trim(COALESCE(v_addr->>'complement', '')), 80), ''),
      'reference', NULLIF(left(trim(COALESCE(v_addr->>'reference', '')), 120), ''),
      'neighborhood_id', NULLIF(v_addr->>'neighborhood_id', '')
    );
  ELSE
    v_addr := NULL;
  END IF;
  v_total := v_subtotal - v_discount + v_fee;

  -- Pagamento dividido (ex.: parte Pix, parte dinheiro): precisa fechar o total.
  v_splits := normalize_payment_splits(p_payload->'payment_splits', v_total);
  IF v_splits IS NOT NULL THEN
    SELECT s->>'method' INTO v_payment FROM jsonb_array_elements(v_splits) s ORDER BY (s->>'amount')::numeric DESC LIMIT 1;
  END IF;

  -- Cliente do pedido por telefone: cadastrado/atualizado (pontos de
  -- fidelidade e endereço salvo para a próxima vez).
  v_digits := phone_digits(COALESCE(p_payload->>'customer_phone', ''));
  IF length(v_digits) BETWEEN 10 AND 13 AND NULLIF(trim(COALESCE(p_payload->>'customer_name', '')), '') IS NOT NULL THEN
    INSERT INTO customers (establishment_id, phone, name)
    VALUES (v_est_id, v_digits, left(trim(p_payload->>'customer_name'), 80))
    ON CONFLICT (establishment_id, phone) DO UPDATE SET name = EXCLUDED.name, updated_at = now()
    RETURNING id INTO v_customer_id;
    IF v_order_type = 'delivery' AND NOT EXISTS (
      SELECT 1 FROM customer_addresses
      WHERE customer_id = v_customer_id AND lower(street) = lower(v_addr->>'street') AND lower(number) = lower(v_addr->>'number')
    ) THEN
      INSERT INTO customer_addresses (customer_id, label, street, number, neighborhood, complement, reference)
      VALUES (v_customer_id, 'Principal', v_addr->>'street', v_addr->>'number', v_addr->>'neighborhood', v_addr->>'complement', v_addr->>'reference');
    END IF;
  END IF;

  INSERT INTO orders (id, establishment_id, customer_name, customer_phone, items, subtotal, shipping_fee, discount, total,
                      status, source, order_type, payment_method, change_for, discount_source, notes,
                      accepted_at, completed_at, delivery_address, payment_splits)
  VALUES (v_id, v_est_id,
          COALESCE(NULLIF(left(trim(COALESCE(p_payload->>'customer_name', '')), 80), ''), 'Consumidor final'),
          left(trim(COALESCE(p_payload->>'customer_phone', '')), 30),
          v_items, v_subtotal, v_fee, v_discount, v_total, v_status, 'balcao', v_order_type,
          v_payment, NULLIF(p_payload->>'change_for', '')::numeric,
          CASE WHEN v_discount > 0 THEN 'manual' END,
          NULLIF(left(trim(COALESCE(p_payload->>'notes', '')), 300), ''),
          CASE WHEN v_status <> 'pending' THEN now() END,
          CASE WHEN v_status = 'completed' THEN now() END,
          v_addr, v_splits)
  RETURNING * INTO o;

  -- Em "Novos", financeiro e estoque ficam para o aceite (accept_order),
  -- igual a um pedido online; nos outros casos já entram agora.
  IF v_status <> 'pending' THEN
    PERFORM apply_first_acceptance(o);
  END IF;
  RETURN v_id;
END;
$$;

-- ---------- Caixa ----------
CREATE TABLE IF NOT EXISTS cash_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  establishment_id UUID REFERENCES establishments(id) ON DELETE CASCADE NOT NULL,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  opened_by UUID,
  opening_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (opening_amount >= 0),
  closed_at TIMESTAMPTZ,
  expected JSONB,
  counted JSONB,
  difference NUMERIC(10,2),
  notes TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS cash_sessions_one_open ON cash_sessions(establishment_id) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_cash_sessions_est ON cash_sessions(establishment_id, opened_at DESC);

CREATE TABLE IF NOT EXISTS cash_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID REFERENCES cash_sessions(id) ON DELETE CASCADE NOT NULL,
  establishment_id UUID REFERENCES establishments(id) ON DELETE CASCADE NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('sangria', 'suprimento')),
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cash_movements_session ON cash_movements(session_id);

ALTER TABLE cash_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_movements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cash_sessions_owner_select ON cash_sessions;
CREATE POLICY cash_sessions_owner_select ON cash_sessions FOR SELECT
  USING (establishment_id IN (SELECT id FROM establishments WHERE owner_id = auth.uid()));
DROP POLICY IF EXISTS cash_movements_owner_select ON cash_movements;
CREATE POLICY cash_movements_owner_select ON cash_movements FOR SELECT
  USING (establishment_id IN (SELECT id FROM establishments WHERE owner_id = auth.uid()));
-- Escrita só pelas funções abaixo (conferem o dono e o caixa aberto).

CREATE OR REPLACE FUNCTION my_establishment_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
  SELECT id FROM establishments WHERE owner_id = auth.uid() LIMIT 1
$fn$;

CREATE OR REPLACE FUNCTION open_cash_session(p_opening NUMERIC)
RETURNS cash_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_est UUID := my_establishment_id();
  s cash_sessions%ROWTYPE;
BEGIN
  IF v_est IS NULL THEN
    RAISE EXCEPTION 'Loja não encontrada.';
  END IF;
  IF EXISTS (SELECT 1 FROM cash_sessions WHERE establishment_id = v_est AND closed_at IS NULL) THEN
    RAISE EXCEPTION 'Já existe um caixa aberto. Feche antes de abrir outro.';
  END IF;
  INSERT INTO cash_sessions (establishment_id, opened_by, opening_amount)
  VALUES (v_est, auth.uid(), round(GREATEST(COALESCE(p_opening, 0), 0), 2))
  RETURNING * INTO s;
  RETURN s;
END;
$fn$;
GRANT EXECUTE ON FUNCTION open_cash_session(NUMERIC) TO authenticated;

CREATE OR REPLACE FUNCTION add_cash_movement(p_kind TEXT, p_amount NUMERIC, p_reason TEXT DEFAULT NULL)
RETURNS cash_movements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_est UUID := my_establishment_id();
  v_session UUID;
  m cash_movements%ROWTYPE;
BEGIN
  SELECT id INTO v_session FROM cash_sessions WHERE establishment_id = v_est AND closed_at IS NULL;
  IF v_session IS NULL THEN
    RAISE EXCEPTION 'Abra o caixa primeiro.';
  END IF;
  IF p_kind NOT IN ('sangria', 'suprimento') THEN
    RAISE EXCEPTION 'Movimento inválido.';
  END IF;
  IF COALESCE(p_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'Digite um valor maior que zero.';
  END IF;
  INSERT INTO cash_movements (session_id, establishment_id, kind, amount, reason)
  VALUES (v_session, v_est, p_kind, round(p_amount, 2), NULLIF(left(trim(COALESCE(p_reason, '')), 120), ''))
  RETURNING * INTO m;
  RETURN m;
END;
$fn$;
GRANT EXECUTE ON FUNCTION add_cash_movement(TEXT, NUMERIC, TEXT) TO authenticated;

-- Resumo do caixa: vendas por forma de pagamento (pedidos aceitos no
-- período do caixa, divisões somadas parte a parte), movimentos, repasses
-- pagos com dinheiro do caixa e o dinheiro que deveria estar na gaveta.
CREATE OR REPLACE FUNCTION cash_session_summary(p_session_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  s cash_sessions%ROWTYPE;
  v_end TIMESTAMPTZ;
  v_by JSONB;
  v_orders INT;
  v_sangria NUMERIC;
  v_suprimento NUMERIC;
  v_courier NUMERIC;
  v_cash_sales NUMERIC;
BEGIN
  SELECT * INTO s FROM cash_sessions WHERE id = p_session_id AND establishment_id = my_establishment_id();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Caixa não encontrado.';
  END IF;
  v_end := COALESCE(s.closed_at, now());

  WITH o AS (
    SELECT * FROM orders
    WHERE establishment_id = s.establishment_id AND status <> 'cancelled'
      AND COALESCE(accepted_at, completed_at) >= s.opened_at AND COALESCE(accepted_at, completed_at) <= v_end
  ), parts AS (
    SELECT COALESCE(sp->>'method', 'nao_informado') AS method, (sp->>'amount')::numeric AS amount
    FROM o, jsonb_array_elements(o.payment_splits) sp WHERE o.payment_splits IS NOT NULL
    UNION ALL
    SELECT COALESCE(o.payment_method, 'nao_informado'), o.total FROM o WHERE o.payment_splits IS NULL
  )
  SELECT COALESCE(jsonb_object_agg(method, total), '{}'::jsonb) INTO v_by
  FROM (SELECT method, round(sum(amount), 2) AS total FROM parts GROUP BY method) t;

  SELECT count(*) INTO v_orders FROM orders
  WHERE establishment_id = s.establishment_id AND status <> 'cancelled'
    AND COALESCE(accepted_at, completed_at) >= s.opened_at AND COALESCE(accepted_at, completed_at) <= v_end;

  SELECT COALESCE(sum(amount) FILTER (WHERE kind = 'sangria'), 0), COALESCE(sum(amount) FILTER (WHERE kind = 'suprimento'), 0)
  INTO v_sangria, v_suprimento FROM cash_movements WHERE session_id = s.id;

  SELECT COALESCE(sum(amount), 0) INTO v_courier FROM courier_settlements
  WHERE establishment_id = s.establishment_id AND paid_from_cash AND paid_at >= s.opened_at AND paid_at <= v_end;

  v_cash_sales := COALESCE((v_by->>'dinheiro')::numeric, 0);
  RETURN jsonb_build_object(
    'session_id', s.id,
    'opened_at', s.opened_at,
    'closed_at', s.closed_at,
    'opening', s.opening_amount,
    'by_method', v_by,
    'orders', v_orders,
    'sangria', v_sangria,
    'suprimento', v_suprimento,
    'courier_cash', v_courier,
    'cash_expected', round(s.opening_amount + v_cash_sales + v_suprimento - v_sangria - v_courier, 2)
  );
END;
$fn$;
GRANT EXECUTE ON FUNCTION cash_session_summary(UUID) TO authenticated;

-- Fecha o caixa com o que foi contado (por forma) e guarda a diferença.
CREATE OR REPLACE FUNCTION close_cash_session(p_session_id UUID, p_counted JSONB, p_notes TEXT DEFAULT NULL)
RETURNS cash_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  s cash_sessions%ROWTYPE;
  v_sum JSONB;
  v_diff NUMERIC := 0;
  k TEXT;
  v_expected NUMERIC;
BEGIN
  SELECT * INTO s FROM cash_sessions WHERE id = p_session_id AND establishment_id = my_establishment_id() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Caixa não encontrado.';
  END IF;
  IF s.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Este caixa já foi fechado.';
  END IF;
  v_sum := cash_session_summary(s.id);
  FOR k IN SELECT jsonb_object_keys(COALESCE(p_counted, '{}'::jsonb)) LOOP
    IF k NOT IN ('dinheiro', 'pix', 'cartao_credito', 'cartao_debito', 'outro') THEN
      CONTINUE;
    END IF;
    v_expected := CASE WHEN k = 'dinheiro' THEN (v_sum->>'cash_expected')::numeric ELSE COALESCE((v_sum->'by_method'->>k)::numeric, 0) END;
    v_diff := v_diff + COALESCE((p_counted->>k)::numeric, 0) - v_expected;
  END LOOP;
  UPDATE cash_sessions SET
    closed_at = now(), expected = v_sum, counted = p_counted, difference = round(v_diff, 2),
    notes = NULLIF(left(trim(COALESCE(p_notes, '')), 300), '')
  WHERE id = s.id RETURNING * INTO s;
  -- Resumo final com o horário de fechamento.
  UPDATE cash_sessions SET expected = cash_session_summary(s.id) WHERE id = s.id RETURNING * INTO s;
  RETURN s;
END;
$fn$;
GRANT EXECUTE ON FUNCTION close_cash_session(UUID, JSONB, TEXT) TO authenticated;

-- Trocar ou dividir a forma de pagamento de um pedido (ex.: o cliente pagou
-- metade no Pix e metade em dinheiro). Pix automático não muda.
CREATE OR REPLACE FUNCTION set_order_payment(p_order_id UUID, p_method TEXT, p_splits JSONB DEFAULT NULL)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  o orders%ROWTYPE;
  v_splits JSONB;
  v_method TEXT := NULLIF(p_method, '');
BEGIN
  o := assert_order_owner(p_order_id);
  IF o.status = 'cancelled' THEN
    RAISE EXCEPTION 'Pedido cancelado.';
  END IF;
  IF o.payment_method = 'mercadopago_pix' THEN
    RAISE EXCEPTION 'Pedido pago no Pix automático: a forma de pagamento não muda.';
  END IF;
  v_splits := normalize_payment_splits(p_splits, o.total);
  IF v_splits IS NOT NULL THEN
    SELECT sp->>'method' INTO v_method FROM jsonb_array_elements(v_splits) sp ORDER BY (sp->>'amount')::numeric DESC LIMIT 1;
  ELSIF v_method IS NULL OR v_method NOT IN ('dinheiro', 'pix', 'cartao_credito', 'cartao_debito', 'outro') THEN
    RAISE EXCEPTION 'Escolha a forma de pagamento.';
  END IF;
  UPDATE orders SET payment_method = v_method, payment_splits = v_splits,
    change_for = CASE WHEN v_method = 'dinheiro' AND v_splits IS NULL THEN change_for END
  WHERE id = o.id RETURNING * INTO o;
  RETURN o;
END;
$fn$;
GRANT EXECUTE ON FUNCTION set_order_payment(UUID, TEXT, JSONB) TO authenticated;

