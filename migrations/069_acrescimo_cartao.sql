-- ============================================================
-- Freguês - Migration 069 · Acréscimo no cartão (crédito/débito)
--
-- A loja pode cobrar a mais quando o cliente paga no cartão (permitido
-- pela Lei 13.455/2017, desde que o cliente seja informado):
--   * Regra geral em Configurações: sem acréscimo, R$ por item ou % do item,
--     valendo para crédito e/ou débito.
--   * Por produto: "acréscimo no cartão" em R$ por unidade. Preenchido,
--     vale no lugar da regra geral (0 = este produto não tem acréscimo).
-- O acréscimo fica separado no pedido (orders.card_fee) e entra no total.
-- Pagamento dividido não recebe acréscimo automático.
-- Gerada por scratchpad/gen069.py a partir da 055, 062, 065 e 066.
-- ============================================================

ALTER TABLE establishments ADD COLUMN IF NOT EXISTS card_fee_mode TEXT NOT NULL DEFAULT 'off';
ALTER TABLE establishments ADD COLUMN IF NOT EXISTS card_fee_value NUMERIC(10,2) NOT NULL DEFAULT 0;
ALTER TABLE establishments ADD COLUMN IF NOT EXISTS card_fee_credit BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE establishments ADD COLUMN IF NOT EXISTS card_fee_debit BOOLEAN NOT NULL DEFAULT true;
DO $$ BEGIN
  ALTER TABLE establishments ADD CONSTRAINT establishments_card_fee_check
    CHECK (card_fee_mode IN ('off', 'fixed', 'percent') AND card_fee_value >= 0
           AND (card_fee_mode <> 'percent' OR card_fee_value <= 30));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE products ADD COLUMN IF NOT EXISTS card_fee NUMERIC(10,2);
DO $$ BEGIN
  ALTER TABLE products ADD CONSTRAINT products_card_fee_check CHECK (card_fee IS NULL OR (card_fee >= 0 AND card_fee <= 1000));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS card_fee NUMERIC(10,2) NOT NULL DEFAULT 0;

-- Acréscimo de um pedido pago no cartão. Mesma conta de lib/cardFee.ts.
CREATE OR REPLACE FUNCTION order_card_fee(p_est UUID, p_items JSONB, p_method TEXT, p_splits JSONB)
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e establishments%ROWTYPE;
  v_total NUMERIC := 0;
  i JSONB;
  v_qty INT;
  v_unit NUMERIC;
  v_pid TEXT;
  v_product_fee NUMERIC;
BEGIN
  IF p_splits IS NOT NULL OR p_method IS NULL OR p_method NOT IN ('cartao_credito', 'cartao_debito') THEN
    RETURN 0;
  END IF;
  SELECT * INTO e FROM establishments WHERE id = p_est;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;
  IF (p_method = 'cartao_credito' AND NOT e.card_fee_credit) OR (p_method = 'cartao_debito' AND NOT e.card_fee_debit) THEN
    RETURN 0;
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN 0;
  END IF;

  FOR i IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := GREATEST(COALESCE((i->>'quantity')::int, 0), 0);
    v_unit := GREATEST(COALESCE((i->>'unit_price')::numeric, 0), 0);
    v_product_fee := NULL;
    v_pid := NULLIF(i->>'product_id', '');
    -- Combo segue a regra geral; produto (e sabor de pizza) pode ter a sua.
    IF NULLIF(i->>'combo_id', '') IS NULL AND v_pid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      SELECT p.card_fee INTO v_product_fee FROM products p WHERE p.id = v_pid::uuid AND p.establishment_id = p_est;
    END IF;
    IF v_product_fee IS NOT NULL THEN
      v_total := v_total + v_product_fee * v_qty;
    ELSIF e.card_fee_mode = 'fixed' THEN
      v_total := v_total + e.card_fee_value * v_qty;
    ELSIF e.card_fee_mode = 'percent' THEN
      v_total := v_total + round(v_unit * e.card_fee_value / 100, 2) * v_qty;
    END IF;
  END LOOP;
  RETURN round(v_total, 2);
END;
$$;
REVOKE EXECUTE ON FUNCTION order_card_fee(UUID, JSONB, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE VIEW public_establishments AS
SELECT
  e.id,
  e.name,
  e.slug,
  e.whatsapp_number,
  e.logo_url,
  e.theme_color,
  e.address,
  e.opening_hours,
  e.is_open,
  e.delivery_fee,
  e.offers_delivery,
  e.offers_pickup,
  e.order_tracking_enabled,
  e.use_neighborhood_delivery_fee,
  e.birthday_discount_percent,
  e.free_shipping_threshold,
  e.pix_key,
  e.pix_city,
  e.custom_domain,
  EXISTS (
    SELECT 1 FROM mercadopago_accounts ma
    WHERE ma.establishment_id = e.id AND ma.is_active = true
  ) AND e.billing_mode = 'comissao' AND establishment_has_completo_access(e.id) AS mercadopago_pix_enabled,
  e.description,
  e.instagram_url,
  e.plan_tier,
  establishment_has_completo_access(e.id) AS has_completo_access,
  e.delivery_time_min,
  e.delivery_time_max,
  e.min_order_value,
  e.paused_until,
  e.timezone,
  -- Remover o selo da plataforma é recurso do plano Completo.
  (e.hide_platform_badge AND establishment_has_completo_access(e.id)) AS hide_platform_badge,
  e.google_review_url,
  e.free_delivery,
  e.card_fee_mode,
  e.card_fee_value,
  e.card_fee_credit,
  e.card_fee_debit
FROM establishments e;
GRANT SELECT ON public_establishments TO anon, authenticated;

CREATE OR REPLACE VIEW public_products AS
SELECT
  id,
  establishment_id,
  category_id,
  name,
  description,
  product_price_now(products)::numeric(10,2) AS price,
  image_url,
  display_order,
  (CASE WHEN track_stock THEN stock_qty > 0 ELSE true END)
    AND (sold_out_until IS NULL OR sold_out_until <= now())
    AND product_available_today(products) AS in_stock,
  is_featured,
  pizza_flavor_id,
  CASE WHEN product_price_now(products) < price THEN price END::numeric(10,2) AS original_price,
  CASE WHEN product_price_now(products) < price THEN promo_until END AS promo_until,
  available_weekdays,
  model_3d_url,
  model_3d_ios_url,
  card_fee
FROM products
WHERE is_active = true
  AND (pizza_flavor_id IS NULL OR EXISTS (
    SELECT 1 FROM pizza_flavors f WHERE f.id = products.pizza_flavor_id AND f.is_active = true
  ));
GRANT SELECT ON public_products TO anon, authenticated;

-- ---------- Pedido do cardápio (gerado a partir da 062) ----------
CREATE OR REPLACE FUNCTION place_order(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_est_id UUID := (p_payload->>'establishment_id')::uuid;
  e establishments%ROWTYPE;
  v_name TEXT := left(trim(COALESCE(p_payload->>'customer_name', '')), 80);
  v_phone TEXT := left(trim(COALESCE(p_payload->>'customer_phone', '')), 30);
  v_digits TEXT;
  v_token TEXT := p_payload->>'customer_token';
  v_token_ok BOOLEAN := false;
  v_new_token TEXT;
  v_order_type TEXT := COALESCE(p_payload->>'order_type', 'delivery');
  v_items JSONB;
  v_subtotal NUMERIC;
  v_fee NUMERIC := 0;
  v_discount NUMERIC := 0;
  v_discount_source TEXT;
  v_coupon_code TEXT;
  v_reward_id UUID;
  v_points INT := 0;
  v_total NUMERIC;
  v_payment TEXT := NULLIF(p_payload->>'payment_method', '');
  v_payment_status TEXT;
  v_change NUMERIC := NULLIF(p_payload->>'change_for', '')::numeric;
  v_addr JSONB := p_payload->'delivery_address';
  v_neigh delivery_neighborhoods%ROWTYPE;
  v_has_neighborhoods BOOLEAN;
  v_tab_id UUID;
  v_customer customers%ROWTYPE;
  v_customer_has_tokens BOOLEAN;
  v_birth DATE := NULLIF(p_payload->>'birth_date', '')::date;
  v_coupon RECORD;
  v_reward RECORD;
  v_free_shipping BOOLEAN := false;
  v_fee_to_confirm BOOLEAN := false;
  v_local_md TEXT;
  v_order_id UUID := gen_random_uuid();
  v_request_id UUID;
  v_existing orders%ROWTYPE;
  v_mp_ok BOOLEAN;
  v_card_fee NUMERIC := 0;
BEGIN
  SELECT * INTO e FROM establishments WHERE id = v_est_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loja não encontrada.';
  END IF;

  -- Mesmo envio repetido (a internet caiu depois que o pedido foi gravado e o
  -- cardápio tentou de novo): devolve o pedido que já existe, sem duplicar.
  BEGIN
    v_request_id := NULLIF(p_payload->>'request_id', '')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    v_request_id := NULL;
  END;
  IF v_request_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM orders WHERE establishment_id = v_est_id AND client_request_id = v_request_id;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'order_id', v_existing.id,
        'subtotal', v_existing.subtotal,
        'discount', v_existing.discount,
        'shipping_fee', v_existing.shipping_fee,
        'shipping_fee_to_confirm', v_existing.shipping_fee_to_confirm,
        'total', v_existing.total,
        'card_fee', COALESCE(v_existing.card_fee, 0),
        'items', v_existing.items,
        'customer_token', NULL,
        'repeated', true
      );
    END IF;
  END IF;

  IF NOT check_rate_limit('place_order', v_est_id::text || ':' || request_ip(), 15, INTERVAL '5 minutes') THEN
    RAISE EXCEPTION 'Muitos pedidos seguidos deste aparelho. Aguarde alguns minutos.';
  END IF;

  IF establishment_is_blocked(v_est_id) THEN
    RAISE EXCEPTION 'Esta loja não está recebendo pedidos online no momento.';
  END IF;
  IF NOT establishment_is_open_now(v_est_id) THEN
    RAISE EXCEPTION 'A loja está fechada agora. Confira o horário de funcionamento.';
  END IF;

  IF v_name = '' THEN
    RAISE EXCEPTION 'Informe seu nome.';
  END IF;
  v_digits := phone_digits(v_phone);

  IF v_order_type NOT IN ('delivery', 'pickup', 'mesa') THEN
    RAISE EXCEPTION 'Tipo de pedido inválido.';
  END IF;
  IF v_order_type <> 'mesa' AND (length(v_digits) < 10 OR length(v_digits) > 13) THEN
    RAISE EXCEPTION 'Informe um telefone com DDD.';
  END IF;
  IF v_order_type = 'mesa' AND v_digits <> '' AND length(v_digits) < 10 THEN
    RAISE EXCEPTION 'Telefone inválido.';
  END IF;
  IF v_order_type = 'delivery' AND NOT COALESCE(e.offers_delivery, true) THEN
    RAISE EXCEPTION 'Esta loja não faz entrega.';
  END IF;
  IF v_order_type = 'pickup' AND NOT COALESCE(e.offers_pickup, true) THEN
    RAISE EXCEPTION 'Esta loja não oferece retirada.';
  END IF;

  IF v_order_type = 'mesa' THEN
    SELECT tab_id INTO v_tab_id FROM get_or_create_table_tab(v_est_id, (p_payload->>'table_id')::uuid);
    IF v_tab_id IS NULL THEN
      RAISE EXCEPTION 'Mesa indisponível no momento.';
    END IF;
  END IF;

  v_items := price_order_items(v_est_id, p_payload->'items');
  SELECT round(COALESCE(SUM((i->>'total_price')::numeric), 0), 2) INTO v_subtotal FROM jsonb_array_elements(v_items) i;

  IF v_order_type <> 'mesa' AND e.min_order_value IS NOT NULL AND v_subtotal < e.min_order_value THEN
    RAISE EXCEPTION 'O pedido mínimo desta loja é R$ %.', to_char(e.min_order_value, 'FM999990D00');
  END IF;

  -- Entrega e frete
  IF v_order_type = 'delivery' THEN
    IF v_addr IS NULL OR COALESCE(trim(v_addr->>'street'), '') = '' OR COALESCE(trim(v_addr->>'number'), '') = '' THEN
      RAISE EXCEPTION 'Informe rua e número para a entrega.';
    END IF;
    SELECT EXISTS (SELECT 1 FROM delivery_neighborhoods WHERE establishment_id = v_est_id AND is_active = true) INTO v_has_neighborhoods;
    IF COALESCE(e.use_neighborhood_delivery_fee, false) AND v_has_neighborhoods THEN
      SELECT * INTO v_neigh FROM delivery_neighborhoods
      WHERE id = NULLIF(v_addr->>'neighborhood_id', '')::uuid AND establishment_id = v_est_id AND is_active = true;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Escolha um bairro atendido pela loja.';
      END IF;
      v_fee := v_neigh.fee;
      v_addr := v_addr || jsonb_build_object('neighborhood', v_neigh.name);
    ELSE
      IF COALESCE(trim(v_addr->>'neighborhood'), '') = '' THEN
        RAISE EXCEPTION 'Informe o bairro.';
      END IF;
      -- Taxa geral: cobra se tiver valor; grátis só se o lojista marcou
      -- "Entrega grátis"; 0 sem marcar é "a combinar" (definida no aceite).
      IF COALESCE(e.delivery_fee, 0) > 0 THEN
        v_fee := e.delivery_fee;
      ELSE
        v_fee := 0;
        v_fee_to_confirm := NOT COALESCE(e.free_delivery, false);
      END IF;
    END IF;
    IF COALESCE(e.free_shipping_threshold, 0) > 0 AND v_subtotal >= e.free_shipping_threshold THEN
      v_fee := 0;
      v_fee_to_confirm := false;
    END IF;
    v_addr := jsonb_build_object(
      'street', left(trim(v_addr->>'street'), 120),
      'number', left(trim(v_addr->>'number'), 20),
      'neighborhood', left(trim(v_addr->>'neighborhood'), 80),
      'complement', NULLIF(left(trim(COALESCE(v_addr->>'complement', '')), 80), ''),
      'reference', NULLIF(left(trim(COALESCE(v_addr->>'reference', '')), 120), ''),
      'zip_code', NULLIF(left(trim(COALESCE(v_addr->>'zip_code', '')), 10), ''),
      'neighborhood_id', NULLIF(v_addr->>'neighborhood_id', '')
    );
  ELSE
    v_addr := NULL;
  END IF;

  -- Cliente: perfil, token do aparelho
  IF v_digits <> '' THEN
    v_token_ok := customer_token_valid(v_est_id, v_digits, v_token);
    SELECT * INTO v_customer FROM customers WHERE establishment_id = v_est_id AND phone = v_digits;
    SELECT EXISTS (SELECT 1 FROM customer_tokens WHERE establishment_id = v_est_id AND phone = v_digits) INTO v_customer_has_tokens;

    IF v_customer.id IS NULL THEN
      INSERT INTO customers (establishment_id, phone, name, birth_date, birth_date_set_at)
      VALUES (v_est_id, v_digits, v_name, v_birth, CASE WHEN v_birth IS NOT NULL THEN now() END)
      RETURNING * INTO v_customer;
      v_new_token := issue_customer_token(v_est_id, v_digits);
      v_token_ok := true;
    ELSIF v_token_ok OR NOT v_customer_has_tokens THEN
      -- Aparelho já verificado, ou primeiro aparelho a reivindicar um
      -- cliente antigo (de antes desta migration).
      IF NOT v_token_ok THEN
        v_new_token := issue_customer_token(v_est_id, v_digits);
        v_token_ok := true;
      END IF;
      UPDATE customers SET
        name = v_name,
        birth_date = CASE WHEN v_birth IS NOT NULL AND birth_date IS DISTINCT FROM v_birth THEN v_birth ELSE birth_date END,
        birth_date_set_at = CASE WHEN v_birth IS NOT NULL AND birth_date IS DISTINCT FROM v_birth THEN now() ELSE birth_date_set_at END,
        updated_at = now()
      WHERE id = v_customer.id
      RETURNING * INTO v_customer;
    END IF;
  END IF;

  -- Desconto (um só por pedido)
  IF NULLIF(trim(COALESCE(p_payload->>'coupon_code', '')), '') IS NOT NULL THEN
    SELECT * INTO v_coupon FROM validate_coupon(v_est_id, p_payload->>'coupon_code', v_phone);
    IF NOT v_coupon.valid THEN
      RAISE EXCEPTION '%', v_coupon.message;
    END IF;
    v_coupon_code := upper(trim(p_payload->>'coupon_code'));
    IF v_coupon.discount_type = 'percent' THEN
      v_discount := v_subtotal * v_coupon.discount_value / 100;
    ELSIF v_coupon.discount_type = 'fixed' THEN
      v_discount := LEAST(v_coupon.discount_value, v_subtotal);
    ELSE
      v_free_shipping := true;
    END IF;
    v_discount_source := 'coupon';
  ELSIF NULLIF(p_payload->>'reward_id', '') IS NOT NULL THEN
    IF NOT v_token_ok THEN
      RAISE EXCEPTION 'Confirme seu telefone para usar seus pontos neste aparelho.';
    END IF;
    v_reward_id := (p_payload->>'reward_id')::uuid;
    SELECT * INTO v_reward FROM validate_loyalty_redemption(v_est_id, v_reward_id, v_phone);
    IF NOT v_reward.valid THEN
      RAISE EXCEPTION '%', v_reward.message;
    END IF;
    IF v_reward.benefit_type = 'percent_discount' THEN
      v_discount := v_subtotal * COALESCE(v_reward.benefit_value, 0) / 100;
    ELSIF v_reward.benefit_type = 'fixed_discount' THEN
      v_discount := LEAST(COALESCE(v_reward.benefit_value, 0), v_subtotal);
    ELSE
      v_free_shipping := true;
    END IF;
    v_points := v_reward.points_cost;
    v_discount_source := 'loyalty';
  ELSIF COALESCE((p_payload->>'use_birthday')::boolean, false) AND COALESCE(e.birthday_discount_percent, 0) > 0
        AND v_customer.id IS NOT NULL AND v_customer.birth_date IS NOT NULL THEN
    v_local_md := to_char(now() AT TIME ZONE COALESCE(NULLIF(e.timezone, ''), 'America/Sao_Paulo'), 'MM-DD');
    -- Data informada há pelo menos 30 dias: não vale "digitar hoje".
    IF to_char(v_customer.birth_date, 'MM-DD') = v_local_md
       AND v_customer.birth_date_set_at IS NOT NULL AND v_customer.birth_date_set_at <= now() - INTERVAL '30 days'
       AND NOT EXISTS (
         SELECT 1 FROM orders o WHERE o.establishment_id = v_est_id AND o.discount_source = 'birthday'
           AND phone_digits(o.customer_phone) = v_digits AND o.status <> 'cancelled'
           AND o.created_at > now() - INTERVAL '300 days'
       ) THEN
      v_discount := v_subtotal * e.birthday_discount_percent / 100;
      v_discount_source := 'birthday';
    END IF;
  END IF;

  IF v_free_shipping THEN
    v_fee := 0;
    v_fee_to_confirm := false;
  END IF;
  v_discount := round(v_discount, 2);
  v_fee := round(v_fee, 2);
  v_total := round(GREATEST(0, v_subtotal - v_discount + v_fee), 2);

  -- Pagamento
  IF v_order_type = 'mesa' THEN
    v_payment := NULL;
  ELSIF v_payment IS NOT NULL AND v_payment NOT IN ('dinheiro', 'pix', 'mercadopago_pix', 'cartao_credito', 'cartao_debito', 'outro') THEN
    RAISE EXCEPTION 'Forma de pagamento inválida.';
  END IF;
  IF v_payment = 'mercadopago_pix' THEN
    SELECT EXISTS (SELECT 1 FROM mercadopago_accounts ma WHERE ma.establishment_id = v_est_id AND ma.is_active = true)
           AND e.billing_mode = 'comissao' AND establishment_has_completo_access(v_est_id)
    INTO v_mp_ok;
    IF NOT v_mp_ok THEN
      RAISE EXCEPTION 'Pix automático não está disponível nesta loja.';
    END IF;
    IF v_total < 5 THEN
      RAISE EXCEPTION 'Pix automático exige pedido de no mínimo R$ 5,00.';
    END IF;
    IF v_fee_to_confirm THEN
      RAISE EXCEPTION 'A taxa de entrega desta loja é combinada depois. Escolha outra forma de pagamento.';
    END IF;
    v_payment_status := 'pending';
  END IF;
  -- Acréscimo no cartão (crédito/débito), pela regra da loja ou do produto.
  v_card_fee := order_card_fee(v_est_id, v_items, v_payment, NULL);
  v_total := round(v_total + v_card_fee, 2);

  IF v_payment = 'dinheiro' AND v_change IS NOT NULL THEN
    IF v_change < v_total THEN
      RAISE EXCEPTION 'O valor para troco precisa ser maior que o total do pedido.';
    END IF;
  ELSE
    v_change := NULL;
  END IF;

  INSERT INTO orders (
    id, establishment_id, customer_name, customer_phone, items, subtotal, shipping_fee, discount, total,
    status, source, order_type, delivery_address, payment_method, payment_status, notes,
    coupon_code, loyalty_reward_id, loyalty_points_redeemed, table_tab_id, change_for, discount_source, priced_by_server,
    shipping_fee_to_confirm, client_request_id, card_fee
  ) VALUES (
    v_order_id, v_est_id, v_name, v_phone, v_items, v_subtotal, v_fee, v_discount, v_total,
    'pending', CASE WHEN v_order_type = 'mesa' THEN 'mesa' ELSE 'online' END, v_order_type, v_addr, v_payment, v_payment_status,
    NULLIF(left(trim(COALESCE(p_payload->>'notes', '')), 500), ''),
    v_coupon_code, v_reward_id, v_points, v_tab_id, v_change, v_discount_source, true,
    v_fee_to_confirm, v_request_id, v_card_fee
  );

  -- Endereço salvo no perfil (só para aparelho verificado)
  IF v_order_type = 'delivery' AND v_token_ok AND v_customer.id IS NOT NULL
     AND COALESCE((p_payload->>'save_address')::boolean, true) THEN
    IF NOT EXISTS (
      SELECT 1 FROM customer_addresses
      WHERE customer_id = v_customer.id AND lower(street) = lower(v_addr->>'street') AND lower(number) = lower(v_addr->>'number')
    ) THEN
      INSERT INTO customer_addresses (customer_id, label, street, number, neighborhood, complement, reference, zip_code)
      VALUES (v_customer.id, COALESCE(NULLIF(left(trim(COALESCE(p_payload->>'address_label', '')), 40), ''), 'Principal'),
              v_addr->>'street', v_addr->>'number', v_addr->>'neighborhood', v_addr->>'complement', v_addr->>'reference', v_addr->>'zip_code');
    ELSE
      UPDATE customer_addresses SET updated_at = now(), neighborhood = v_addr->>'neighborhood',
        complement = v_addr->>'complement', reference = v_addr->>'reference', zip_code = v_addr->>'zip_code'
      WHERE customer_id = v_customer.id AND lower(street) = lower(v_addr->>'street') AND lower(number) = lower(v_addr->>'number');
    END IF;
  END IF;

  IF v_digits <> '' THEN
    UPDATE cart_drafts SET recovered_at = now()
    WHERE establishment_id = v_est_id AND customer_phone = v_digits AND recovered_at IS NULL;
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'shipping_fee', v_fee,
    'shipping_fee_to_confirm', v_fee_to_confirm,
    'total', v_total,
    'card_fee', v_card_fee,
    'items', v_items,
    'customer_token', v_new_token
  );
END;
$$;

-- ---------- Venda do Balcão (gerado a partir da 065) ----------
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
  v_card_fee NUMERIC := 0;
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

  -- Acréscimo no cartão (não entra em pagamento dividido).
  v_card_fee := order_card_fee(v_est_id, v_items, v_payment, v_splits);
  v_total := round(v_total + v_card_fee, 2);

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
                      accepted_at, completed_at, delivery_address, payment_splits, card_fee)
  VALUES (v_id, v_est_id,
          COALESCE(NULLIF(left(trim(COALESCE(p_payload->>'customer_name', '')), 80), ''), 'Consumidor final'),
          left(trim(COALESCE(p_payload->>'customer_phone', '')), 30),
          v_items, v_subtotal, v_fee, v_discount, v_total, v_status, 'balcao', v_order_type,
          v_payment, NULLIF(p_payload->>'change_for', '')::numeric,
          CASE WHEN v_discount > 0 THEN 'manual' END,
          NULLIF(left(trim(COALESCE(p_payload->>'notes', '')), 300), ''),
          CASE WHEN v_status <> 'pending' THEN now() END,
          CASE WHEN v_status = 'completed' THEN now() END,
          v_addr, v_splits, v_card_fee)
  RETURNING * INTO o;

  -- Em "Novos", financeiro e estoque ficam para o aceite (accept_order),
  -- igual a um pedido online; nos outros casos já entram agora.
  IF v_status <> 'pending' THEN
    PERFORM apply_first_acceptance(o);
  END IF;
  RETURN v_id;
END;
$$;

-- ---------- Editar pedido (gerado a partir da 066) ----------
CREATE OR REPLACE FUNCTION edit_order(p_order_id UUID, p_changes JSONB)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o orders%ROWTYPE;
  e establishments%ROWTYPE;
  v_was_accepted BOOLEAN;
  v_items JSONB := '[]'::jsonb;
  v_item JSONB;
  v_old JSONB;
  v_idx INT;
  v_qty INT;
  v_unit NUMERIC;
  v_pid UUID;
  v_items_changed BOOLEAN := false;
  v_subtotal NUMERIC;
  v_discount NUMERIC;
  v_fee NUMERIC;
  v_fee_to_confirm BOOLEAN;
  v_total NUMERIC;
  v_addr JSONB;
  v_neigh delivery_neighborhoods%ROWTYPE;
  v_notes TEXT;
  v_change NUMERIC;
  v_splits JSONB;
  v_type TEXT;
  v_value NUMERIC;
  v_summary TEXT;
  v_card_fee NUMERIC := 0;
BEGIN
  o := assert_order_owner(p_order_id);
  SELECT * INTO e FROM establishments WHERE id = o.establishment_id;

  IF o.status NOT IN ('pending', 'confirmed', 'preparing') OR o.dispatched_at IS NOT NULL THEN
    RAISE EXCEPTION 'Este pedido já saiu para entrega ou foi finalizado; não dá mais para editar.';
  END IF;
  IF o.payment_method = 'mercadopago_pix' AND o.payment_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'Este pedido aguarda o Pix automático. Espere o pagamento cair ou cancele o pedido.';
  END IF;
  IF p_changes IS NULL OR jsonb_typeof(p_changes) <> 'object' THEN
    RAISE EXCEPTION 'Nada para alterar.';
  END IF;
  v_was_accepted := o.status IN ('confirmed', 'preparing');

  -- Itens
  IF p_changes ? 'items' THEN
    IF jsonb_typeof(p_changes->'items') <> 'array' OR jsonb_array_length(p_changes->'items') = 0 THEN
      RAISE EXCEPTION 'O pedido precisa ter pelo menos um item. Para tirar tudo, cancele o pedido.';
    END IF;
    IF jsonb_array_length(p_changes->'items') > 60 THEN
      RAISE EXCEPTION 'Pedido com itens demais.';
    END IF;
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_changes->'items') LOOP
      v_qty := COALESCE((v_item->>'quantity')::int, 0);
      IF v_qty < 1 OR v_qty > 99 THEN
        RAISE EXCEPTION 'Quantidade inválida.';
      END IF;
      IF v_item ? 'keep' THEN
        v_idx := (v_item->>'keep')::int;
        v_old := o.items->v_idx;
        IF v_old IS NULL OR v_idx < 0 THEN
          RAISE EXCEPTION 'Um item do pedido não foi encontrado. Recarregue a tela.';
        END IF;
        v_unit := COALESCE((v_old->>'unit_price')::numeric, 0);
        v_old := v_old || jsonb_build_object('quantity', v_qty, 'total_price', round(v_unit * v_qty, 2));
        IF v_item ? 'note' THEN
          v_old := v_old || jsonb_build_object('note', NULLIF(left(trim(COALESCE(v_item->>'note', '')), 200), ''));
        END IF;
        v_items := v_items || jsonb_build_array(v_old);
      ELSE
        v_pid := NULLIF(v_item->>'product_id', '')::uuid;
        IF v_pid IS NULL OR NOT (
          EXISTS (SELECT 1 FROM products WHERE id = v_pid AND establishment_id = o.establishment_id)
          OR EXISTS (SELECT 1 FROM combos WHERE id = v_pid AND establishment_id = o.establishment_id)
        ) THEN
          RAISE EXCEPTION 'Um item novo não é desta loja.';
        END IF;
        v_unit := round(COALESCE((v_item->>'unit_price')::numeric, -1), 2);
        IF v_unit < 0 OR v_unit > 10000 THEN
          RAISE EXCEPTION 'Preço inválido em um item novo.';
        END IF;
        v_items := v_items || jsonb_build_array(jsonb_build_object(
          'product_id', v_pid,
          'product_name', left(COALESCE(v_item->>'product_name', 'Item'), 120),
          'image_url', v_item->>'image_url',
          'quantity', v_qty,
          'unit_price', v_unit,
          'total_price', round(v_unit * v_qty, 2),
          'variations', CASE WHEN jsonb_typeof(v_item->'variations') = 'array' THEN v_item->'variations' ELSE '[]'::jsonb END,
          'note', NULLIF(left(trim(COALESCE(v_item->>'note', '')), 200), ''),
          'combo_id', NULLIF(v_item->>'combo_id', ''),
          'combo_selections', CASE WHEN jsonb_typeof(v_item->'combo_selections') = 'array' THEN v_item->'combo_selections' ELSE NULL END,
          'added_by_store', true
        ));
      END IF;
    END LOOP;
    v_items_changed := v_items IS DISTINCT FROM o.items;
  ELSE
    v_items := o.items;
  END IF;

  SELECT round(COALESCE(SUM((i->>'total_price')::numeric), 0), 2) INTO v_subtotal FROM jsonb_array_elements(v_items) i;

  -- Endereço (só entrega)
  v_addr := o.delivery_address;
  IF o.order_type = 'delivery' AND p_changes ? 'delivery_address' AND jsonb_typeof(p_changes->'delivery_address') = 'object' THEN
    v_addr := p_changes->'delivery_address';
    IF COALESCE(trim(v_addr->>'street'), '') = '' OR COALESCE(trim(v_addr->>'number'), '') = '' THEN
      RAISE EXCEPTION 'Informe rua e número para a entrega.';
    END IF;
    IF NULLIF(v_addr->>'neighborhood_id', '') IS NOT NULL THEN
      SELECT * INTO v_neigh FROM delivery_neighborhoods
      WHERE id = (v_addr->>'neighborhood_id')::uuid AND establishment_id = o.establishment_id;
      IF FOUND THEN
        v_addr := v_addr || jsonb_build_object('neighborhood', v_neigh.name);
      END IF;
    END IF;
    IF COALESCE(trim(v_addr->>'neighborhood'), '') = '' THEN
      RAISE EXCEPTION 'Informe o bairro.';
    END IF;
    v_addr := jsonb_build_object(
      'street', left(trim(v_addr->>'street'), 120),
      'number', left(trim(v_addr->>'number'), 20),
      'neighborhood', left(trim(v_addr->>'neighborhood'), 80),
      'complement', NULLIF(left(trim(COALESCE(v_addr->>'complement', '')), 80), ''),
      'reference', NULLIF(left(trim(COALESCE(v_addr->>'reference', '')), 120), ''),
      'zip_code', NULLIF(left(trim(COALESCE(v_addr->>'zip_code', '')), 10), ''),
      'neighborhood_id', NULLIF(v_addr->>'neighborhood_id', '')
    );
  END IF;

  -- Taxa de entrega: a que a loja mandar (o painel sugere pela regra) ou a atual.
  v_fee := COALESCE(o.shipping_fee, 0);
  v_fee_to_confirm := COALESCE(o.shipping_fee_to_confirm, false);
  IF o.order_type <> 'delivery' THEN
    v_fee := 0;
    v_fee_to_confirm := false;
  ELSIF p_changes ? 'shipping_fee' AND NULLIF(p_changes->>'shipping_fee', '') IS NOT NULL THEN
    v_fee := round((p_changes->>'shipping_fee')::numeric, 2);
    IF v_fee < 0 OR v_fee > 999 THEN
      RAISE EXCEPTION 'Taxa de entrega inválida.';
    END IF;
    v_fee_to_confirm := false;
  END IF;

  -- Desconto recalculado sobre o novo subtotal
  v_discount := 0;
  IF o.discount_source = 'coupon' AND o.coupon_code IS NOT NULL THEN
    SELECT c.discount_type, c.discount_value INTO v_type, v_value FROM coupons c
    WHERE c.establishment_id = o.establishment_id AND upper(c.code) = upper(o.coupon_code)
    LIMIT 1;
    IF v_type = 'percent' THEN
      v_discount := v_subtotal * v_value / 100;
    ELSIF v_type = 'fixed' THEN
      v_discount := LEAST(v_value, v_subtotal);
    ELSIF v_type IS NOT NULL THEN
      v_fee := 0;
      v_fee_to_confirm := false;
    ELSIF COALESCE(o.subtotal, 0) > 0 THEN
      v_discount := v_subtotal * COALESCE(o.discount, 0) / o.subtotal;
    END IF;
  ELSIF o.discount_source = 'loyalty' AND o.loyalty_reward_id IS NOT NULL THEN
    SELECT r.benefit_type, r.benefit_value INTO v_type, v_value FROM loyalty_rewards r WHERE r.id = o.loyalty_reward_id;
    IF v_type = 'percent_discount' THEN
      v_discount := v_subtotal * COALESCE(v_value, 0) / 100;
    ELSIF v_type = 'fixed_discount' THEN
      v_discount := LEAST(COALESCE(v_value, 0), v_subtotal);
    ELSIF v_type = 'free_shipping' THEN
      v_fee := 0;
      v_fee_to_confirm := false;
    ELSIF COALESCE(o.subtotal, 0) > 0 THEN
      v_discount := v_subtotal * COALESCE(o.discount, 0) / o.subtotal;
    END IF;
  ELSIF o.discount_source = 'birthday' AND COALESCE(o.subtotal, 0) > 0 THEN
    v_discount := v_subtotal * COALESCE(o.discount, 0) / o.subtotal;
  ELSE
    -- Desconto em reais (balcão): o mesmo valor, sem passar do subtotal.
    v_discount := LEAST(COALESCE(o.discount, 0), v_subtotal);
  END IF;
  v_discount := round(v_discount, 2);
  v_fee := round(v_fee, 2);
  v_card_fee := order_card_fee(o.establishment_id, v_items, o.payment_method, o.payment_splits);
  v_total := round(GREATEST(0, v_subtotal - v_discount + v_fee) + v_card_fee, 2);

  -- Observação
  v_notes := o.notes;
  IF p_changes ? 'notes' THEN
    v_notes := NULLIF(left(trim(COALESCE(p_changes->>'notes', '')), 500), '');
  END IF;

  -- Troco e pagamento dividido deixam de valer se o total mudou demais.
  v_change := o.change_for;
  IF v_change IS NOT NULL AND v_change < v_total THEN
    v_change := NULL;
  END IF;
  v_splits := o.payment_splits;
  IF v_splits IS NOT NULL AND (
    SELECT round(COALESCE(SUM((s->>'amount')::numeric), 0), 2) FROM jsonb_array_elements(v_splits) s
  ) <> v_total THEN
    v_splits := NULL;
  END IF;

  IF NOT v_items_changed AND v_addr IS NOT DISTINCT FROM o.delivery_address AND v_fee = COALESCE(o.shipping_fee, 0)
     AND v_notes IS NOT DISTINCT FROM o.notes AND v_total = o.total THEN
    RAISE EXCEPTION 'Nenhuma alteração para salvar.';
  END IF;

  v_summary := NULLIF(left(trim(COALESCE(p_changes->>'summary', '')), 400), '');

  -- Estoque: devolve o que estava e baixa o novo (só se já tinha baixado).
  IF v_was_accepted AND v_items_changed THEN
    PERFORM adjust_stock_for_items(o.establishment_id, o.items, -1);
    PERFORM adjust_stock_for_items(o.establishment_id, v_items, 1);
  END IF;

  INSERT INTO order_edits (order_id, establishment_id, summary, old_total, new_total, old_items)
  VALUES (o.id, o.establishment_id, COALESCE(v_summary, 'Pedido alterado pela loja'), o.total, v_total,
          CASE WHEN v_items_changed THEN o.items END);

  UPDATE orders SET
    items = v_items,
    subtotal = v_subtotal,
    discount = v_discount,
    shipping_fee = v_fee,
    shipping_fee_to_confirm = v_fee_to_confirm,
    total = v_total,
    card_fee = v_card_fee,
    delivery_address = v_addr,
    notes = v_notes,
    change_for = v_change,
    payment_splits = v_splits,
    edited_at = now(),
    edit_count = edit_count + 1,
    courier_resend = (courier_sent_at IS NOT NULL) OR courier_resend
  WHERE id = o.id
  RETURNING * INTO o;

  -- Financeiro acompanha o novo total.
  IF v_was_accepted THEN
    UPDATE financial_entries SET amount = v_total
    WHERE order_id = o.id AND type = 'income';
  END IF;

  RETURN o;
END;
$$;
REVOKE EXECUTE ON FUNCTION edit_order(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION edit_order(UUID, JSONB) TO authenticated;

-- ---------- Link do pedido (gerado a partir da 055) ----------
DROP FUNCTION IF EXISTS get_order_status(UUID);
CREATE FUNCTION get_order_status(p_order_id UUID)
RETURNS TABLE(
  id UUID,
  status TEXT,
  customer_name TEXT,
  items JSONB,
  subtotal NUMERIC,
  shipping_fee NUMERIC,
  discount NUMERIC,
  total NUMERIC,
  order_type TEXT,
  delivery_address JSONB,
  payment_method TEXT,
  coupon_code TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ,
  establishment_name TEXT,
  establishment_slug TEXT,
  establishment_theme_color TEXT,
  order_tracking_enabled BOOLEAN,
  payment_status TEXT,
  cancellation_reason TEXT,
  accepted_at TIMESTAMPTZ,
  dispatched_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  eta_minutes INT,
  change_for NUMERIC,
  establishment_whatsapp TEXT,
  establishment_logo_url TEXT,
  google_review_url TEXT,
  customer_rating INT,
  establishment_id UUID,
  shipping_fee_to_confirm BOOLEAN,
  card_fee NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT o.id, o.status, o.customer_name, o.items, o.subtotal, o.shipping_fee,
         o.discount, o.total, o.order_type, o.delivery_address, o.payment_method,
         o.coupon_code, o.notes, o.created_at,
         e.name, e.slug, e.theme_color, COALESCE(e.order_tracking_enabled, true),
         o.payment_status, o.cancellation_reason,
         o.accepted_at, o.dispatched_at, o.completed_at, o.cancelled_at, o.eta_minutes, o.change_for,
         e.whatsapp_number, e.logo_url, e.google_review_url, o.customer_rating, e.id,
         o.shipping_fee_to_confirm, COALESCE(o.card_fee, 0)
  FROM orders o
  JOIN establishments e ON e.id = o.establishment_id
  WHERE o.id = p_order_id;
END;
$$;
GRANT EXECUTE ON FUNCTION get_order_status(UUID) TO anon, authenticated;

-- ---------- Trocar a forma de pagamento (substitui a da 065) ----------
-- Trocar para cartão põe o acréscimo; trocar para Pix/dinheiro ou dividir
-- tira. O Financeiro acompanha o novo total.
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
  v_base NUMERIC;
  v_card_fee NUMERIC := 0;
  v_total NUMERIC;
BEGIN
  o := assert_order_owner(p_order_id);
  IF o.status = 'cancelled' THEN
    RAISE EXCEPTION 'Pedido cancelado.';
  END IF;
  IF o.payment_method = 'mercadopago_pix' THEN
    RAISE EXCEPTION 'Pedido pago no Pix automático: a forma de pagamento não muda.';
  END IF;
  v_base := round(o.total - COALESCE(o.card_fee, 0), 2);
  v_splits := normalize_payment_splits(p_splits, v_base);
  IF v_splits IS NOT NULL THEN
    SELECT sp->>'method' INTO v_method FROM jsonb_array_elements(v_splits) sp ORDER BY (sp->>'amount')::numeric DESC LIMIT 1;
  ELSIF v_method IS NULL OR v_method NOT IN ('dinheiro', 'pix', 'cartao_credito', 'cartao_debito', 'outro') THEN
    RAISE EXCEPTION 'Escolha a forma de pagamento.';
  END IF;
  v_card_fee := order_card_fee(o.establishment_id, o.items, v_method, v_splits);
  v_total := round(v_base + v_card_fee, 2);
  UPDATE orders SET payment_method = v_method, payment_splits = v_splits,
    card_fee = v_card_fee, total = v_total,
    change_for = CASE WHEN v_method = 'dinheiro' AND v_splits IS NULL AND change_for >= v_total THEN change_for END
  WHERE id = o.id RETURNING * INTO o;
  UPDATE financial_entries SET amount = v_total
  WHERE order_id = o.id AND type = 'income' AND amount IS DISTINCT FROM v_total;
  RETURN o;
END;
$fn$;
GRANT EXECUTE ON FUNCTION set_order_payment(UUID, TEXT, JSONB) TO authenticated;
