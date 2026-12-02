-- ============================================================
-- Freguês - Migration 064
-- Motoboys: cadastro, motoboy padrão (atribuído sozinho às entregas),
-- repasse calculado por entrega, envio do pedido pelo WhatsApp, link do
-- motoboy ("Saí para entrega" / "Entreguei") e acerto (pagamento) que
-- lança a saída no Financeiro.
-- ============================================================

CREATE TABLE IF NOT EXISTS couriers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  establishment_id UUID REFERENCES establishments(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 60),
  whatsapp TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_default BOOLEAN NOT NULL DEFAULT false,
  -- taxa: recebe a taxa de entrega do pedido; fixo: valor fixo por entrega;
  -- diaria: diária por dia trabalhado + valor por entrega (pode ser 0).
  pay_mode TEXT NOT NULL DEFAULT 'taxa' CHECK (pay_mode IN ('taxa', 'fixo', 'diaria')),
  pay_per_delivery NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (pay_per_delivery >= 0),
  daily_rate NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (daily_rate >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_couriers_establishment ON couriers(establishment_id);
CREATE UNIQUE INDEX IF NOT EXISTS couriers_one_default ON couriers(establishment_id) WHERE is_default;

ALTER TABLE couriers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS couriers_owner_all ON couriers;
CREATE POLICY couriers_owner_all ON couriers FOR ALL
  USING (establishment_id IN (SELECT id FROM establishments WHERE owner_id = auth.uid()))
  WITH CHECK (establishment_id IN (SELECT id FROM establishments WHERE owner_id = auth.uid()));

CREATE TABLE IF NOT EXISTS courier_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  establishment_id UUID REFERENCES establishments(id) ON DELETE CASCADE NOT NULL,
  courier_id UUID REFERENCES couriers(id) ON DELETE SET NULL,
  courier_name TEXT NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  deliveries INT NOT NULL,
  days_worked INT NOT NULL DEFAULT 0,
  amount NUMERIC(10,2) NOT NULL,
  paid_from_cash BOOLEAN NOT NULL DEFAULT false,
  financial_entry_id UUID REFERENCES financial_entries(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_courier_settlements_est ON courier_settlements(establishment_id, paid_at DESC);
ALTER TABLE courier_settlements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS courier_settlements_owner_select ON courier_settlements;
CREATE POLICY courier_settlements_owner_select ON courier_settlements FOR SELECT
  USING (establishment_id IN (SELECT id FROM establishments WHERE owner_id = auth.uid()));
-- Escrita só pela função pay_courier_settlement.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_id UUID REFERENCES couriers(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_fee NUMERIC(10,2);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_sent_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_resend BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_token UUID DEFAULT gen_random_uuid();
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_paid_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_settlement_id UUID REFERENCES courier_settlements(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS orders_courier_token_uniq ON orders(courier_token);
CREATE INDEX IF NOT EXISTS idx_orders_courier ON orders(courier_id) WHERE courier_id IS NOT NULL;

-- Motoboy padrão entra sozinho quando a entrega é aceita (ou já nasce
-- aceita, como no Pedido por telefone); o repasse acompanha a regra do
-- motoboy e a taxa do pedido (que pode mudar no aceite). Trocar o motoboy
-- pede um novo envio do pedido.
CREATE OR REPLACE FUNCTION orders_courier_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c couriers%ROWTYPE;
BEGIN
  IF NEW.order_type = 'delivery' AND NEW.courier_id IS NULL
     AND NEW.status IN ('confirmed', 'preparing', 'completed')
     AND (TG_OP = 'INSERT' OR OLD.status = 'pending')
     AND NOT (TG_OP = 'UPDATE' AND OLD.courier_id IS NOT NULL) THEN
    SELECT id INTO NEW.courier_id FROM couriers
    WHERE establishment_id = NEW.establishment_id AND is_default AND is_active
    LIMIT 1;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.courier_id IS DISTINCT FROM OLD.courier_id THEN
    NEW.courier_sent_at := NULL;
    NEW.courier_resend := false;
  END IF;

  -- Repasse já pago não muda.
  IF NEW.courier_paid_at IS NULL THEN
    IF NEW.courier_id IS NULL OR NEW.order_type <> 'delivery' THEN
      NEW.courier_fee := NULL;
    ELSE
      SELECT * INTO c FROM couriers WHERE id = NEW.courier_id;
      NEW.courier_fee := CASE WHEN c.pay_mode = 'taxa' THEN COALESCE(NEW.shipping_fee, 0) ELSE c.pay_per_delivery END;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_courier_fields ON orders;
CREATE TRIGGER trg_orders_courier_fields
  BEFORE INSERT OR UPDATE OF courier_id, shipping_fee, status, order_type ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_courier_fields();

-- Painel: escolher/trocar/tirar o motoboy do pedido.
CREATE OR REPLACE FUNCTION assign_order_courier(p_order_id UUID, p_courier_id UUID)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o orders%ROWTYPE;
BEGIN
  o := assert_order_owner(p_order_id);
  IF o.order_type <> 'delivery' THEN
    RAISE EXCEPTION 'Só pedidos de entrega têm motoboy.';
  END IF;
  IF o.courier_paid_at IS NOT NULL THEN
    RAISE EXCEPTION 'O repasse desta entrega já foi pago; não dá para trocar o motoboy.';
  END IF;
  IF p_courier_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM couriers WHERE id = p_courier_id AND establishment_id = o.establishment_id AND is_active
  ) THEN
    RAISE EXCEPTION 'Motoboy não encontrado ou inativo.';
  END IF;
  UPDATE orders SET courier_id = p_courier_id WHERE id = o.id RETURNING * INTO o;
  RETURN o;
END;
$$;
GRANT EXECUTE ON FUNCTION assign_order_courier(UUID, UUID) TO authenticated;

-- Painel: registra que o pedido foi enviado ao motoboy pelo WhatsApp.
CREATE OR REPLACE FUNCTION mark_courier_sent(p_order_id UUID)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o orders%ROWTYPE;
BEGIN
  o := assert_order_owner(p_order_id);
  IF o.courier_id IS NULL THEN
    RAISE EXCEPTION 'Escolha o motoboy antes de enviar.';
  END IF;
  UPDATE orders SET courier_sent_at = now(), courier_resend = false WHERE id = o.id RETURNING * INTO o;
  RETURN o;
END;
$$;
GRANT EXECUTE ON FUNCTION mark_courier_sent(UUID) TO authenticated;

-- Link do motoboy (sem login): só a entrega daquele link, por 3 dias.
CREATE OR REPLACE FUNCTION get_courier_delivery(p_token UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o orders%ROWTYPE;
  e establishments%ROWTYPE;
  c couriers%ROWTYPE;
BEGIN
  IF NOT check_rate_limit('courier_link', request_ip(), 120, INTERVAL '5 minutes') THEN
    RAISE EXCEPTION 'Muitas consultas seguidas. Aguarde um pouco.';
  END IF;
  SELECT * INTO o FROM orders WHERE courier_token = p_token AND order_type = 'delivery' AND created_at > now() - INTERVAL '3 days';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entrega não encontrada ou link expirado.';
  END IF;
  SELECT * INTO e FROM establishments WHERE id = o.establishment_id;
  SELECT * INTO c FROM couriers WHERE id = o.courier_id;
  RETURN jsonb_build_object(
    'order_id', o.id,
    'code', upper(substr(o.id::text, 1, 6)),
    'status', o.status,
    'created_at', o.created_at,
    'dispatched_at', o.dispatched_at,
    'completed_at', o.completed_at,
    'customer_name', o.customer_name,
    'customer_phone', o.customer_phone,
    'address', o.delivery_address,
    'items', (SELECT COALESCE(jsonb_agg(jsonb_build_object('quantity', i->'quantity', 'name', i->>'product_name', 'variations', i->'variations')), '[]'::jsonb) FROM jsonb_array_elements(o.items) i),
    'total', o.total,
    'shipping_fee', o.shipping_fee,
    'payment_method', o.payment_method,
    'payment_status', o.payment_status,
    'change_for', o.change_for,
    'notes', o.notes,
    'store_name', e.name,
    'store_whatsapp', e.whatsapp_number,
    'courier_name', c.name
  );
END;
$$;
GRANT EXECUTE ON FUNCTION get_courier_delivery(UUID) TO anon, authenticated;

-- Link do motoboy: "Saí para entrega" e "Entreguei".
CREATE OR REPLACE FUNCTION courier_delivery_action(p_token UUID, p_action TEXT)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o orders%ROWTYPE;
BEGIN
  IF NOT check_rate_limit('courier_action', request_ip(), 30, INTERVAL '5 minutes') THEN
    RAISE EXCEPTION 'Muitas ações seguidas. Aguarde um pouco.';
  END IF;
  SELECT * INTO o FROM orders WHERE courier_token = p_token AND order_type = 'delivery' AND created_at > now() - INTERVAL '3 days' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entrega não encontrada ou link expirado.';
  END IF;
  IF o.status = 'cancelled' THEN
    RAISE EXCEPTION 'Este pedido foi cancelado pela loja.';
  END IF;
  IF o.status = 'pending' THEN
    RAISE EXCEPTION 'A loja ainda não aceitou este pedido.';
  END IF;
  IF p_action = 'saiu' THEN
    IF o.status = 'completed' THEN
      RETURN o;
    END IF;
    UPDATE orders SET dispatched_at = COALESCE(dispatched_at, now()) WHERE id = o.id RETURNING * INTO o;
  ELSIF p_action = 'entregue' THEN
    IF o.status = 'completed' THEN
      RETURN o;
    END IF;
    UPDATE orders SET status = 'completed', dispatched_at = COALESCE(dispatched_at, now()) WHERE id = o.id RETURNING * INTO o;
  ELSE
    RAISE EXCEPTION 'Ação inválida.';
  END IF;
  RETURN o;
END;
$$;
GRANT EXECUTE ON FUNCTION courier_delivery_action(UUID, TEXT) TO anon, authenticated;

-- Acerto do motoboy: soma as entregas concluídas e ainda não pagas no
-- período (datas no horário da loja), mais as diárias, lança a saída no
-- Financeiro e marca as entregas como pagas.
CREATE OR REPLACE FUNCTION pay_courier_settlement(p_courier_id UUID, p_from DATE, p_to DATE, p_from_cash BOOLEAN DEFAULT false)
RETURNS courier_settlements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c couriers%ROWTYPE;
  v_tz TEXT;
  v_count INT;
  v_days INT;
  v_fees NUMERIC;
  v_amount NUMERIC;
  v_entry UUID;
  s courier_settlements%ROWTYPE;
BEGIN
  SELECT * INTO c FROM couriers WHERE id = p_courier_id
    AND establishment_id IN (SELECT id FROM establishments WHERE owner_id = auth.uid());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Motoboy não encontrado.';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;
  SELECT COALESCE(NULLIF(timezone, ''), 'America/Sao_Paulo') INTO v_tz FROM establishments WHERE id = c.establishment_id;

  SELECT count(*), COALESCE(sum(courier_fee), 0), count(DISTINCT (completed_at AT TIME ZONE v_tz)::date)
  INTO v_count, v_fees, v_days
  FROM orders
  WHERE courier_id = c.id AND status = 'completed' AND courier_paid_at IS NULL
    AND (completed_at AT TIME ZONE v_tz)::date BETWEEN p_from AND p_to;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'Nenhuma entrega a pagar para % nesse período.', c.name;
  END IF;
  v_amount := round(v_fees + CASE WHEN c.pay_mode = 'diaria' THEN v_days * c.daily_rate ELSE 0 END, 2);

  IF v_amount > 0 THEN
    INSERT INTO financial_entries (establishment_id, type, amount, description)
    VALUES (c.establishment_id, 'expense', v_amount,
            'Repasse motoboy ' || c.name || ' (' || v_count || ' entrega' || CASE WHEN v_count = 1 THEN '' ELSE 's' END || ')')
    RETURNING id INTO v_entry;
  END IF;

  INSERT INTO courier_settlements (establishment_id, courier_id, courier_name, period_start, period_end, deliveries, days_worked, amount, paid_from_cash, financial_entry_id)
  VALUES (c.establishment_id, c.id, c.name, p_from, p_to, v_count, CASE WHEN c.pay_mode = 'diaria' THEN v_days ELSE 0 END, v_amount, COALESCE(p_from_cash, false), v_entry)
  RETURNING * INTO s;

  UPDATE orders SET courier_paid_at = now(), courier_settlement_id = s.id
  WHERE courier_id = c.id AND status = 'completed' AND courier_paid_at IS NULL
    AND (completed_at AT TIME ZONE v_tz)::date BETWEEN p_from AND p_to;
  RETURN s;
END;
$$;
GRANT EXECUTE ON FUNCTION pay_courier_settlement(UUID, DATE, DATE, BOOLEAN) TO authenticated;
