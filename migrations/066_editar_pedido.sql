-- 066 · Editar pedido pelo painel (até sair para entrega)
--
-- A loja muda quantidade, tira ou põe item, troca endereço, taxa e
-- observação. O servidor recalcula subtotal, desconto (cupom, pontos,
-- aniversário ou desconto do balcão) e total; devolve e baixa o estoque de
-- novo; ajusta o lançamento do Financeiro; marca o motoboy para reenvio e
-- guarda um histórico que o cliente vê no link do pedido.
--
-- Itens no p_changes->'items' (lista final, na ordem):
--   {"keep": 0, "quantity": 2, "note": "sem cebola"}  -> item que já estava
--      (mantém o preço do pedido original, só muda quantidade/observação)
--   {"product_id": ..., "product_name": ..., "quantity": 1, "unit_price": 30,
--    "variations": [...], "combo_id": ..., "combo_selections": [...]}
--      -> item novo, montado no painel como no Balcão (preço da loja).

ALTER TABLE orders ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS edit_count INT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS order_edits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  establishment_id UUID NOT NULL REFERENCES establishments(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  summary TEXT NOT NULL,
  old_total NUMERIC(10,2) NOT NULL,
  new_total NUMERIC(10,2) NOT NULL,
  old_items JSONB
);
CREATE INDEX IF NOT EXISTS order_edits_order_idx ON order_edits (order_id, created_at);

ALTER TABLE order_edits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "order_edits_owner_select" ON order_edits;
CREATE POLICY "order_edits_owner_select" ON order_edits FOR SELECT
  USING (establishment_id IN (SELECT id FROM establishments WHERE owner_id = auth.uid()));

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
  v_total := round(GREATEST(0, v_subtotal - v_discount + v_fee), 2);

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

-- Link do pedido: o cliente vê o que a loja mudou (o id do pedido é a
-- credencial, como em get_order_status).
CREATE OR REPLACE FUNCTION get_order_edits(p_order_id UUID)
RETURNS TABLE(created_at TIMESTAMPTZ, summary TEXT, old_total NUMERIC, new_total NUMERIC)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT x.created_at, x.summary, x.old_total, x.new_total
  FROM order_edits x
  WHERE x.order_id = p_order_id
  ORDER BY x.created_at DESC
  LIMIT 10;
$$;

GRANT EXECUTE ON FUNCTION get_order_edits(UUID) TO anon, authenticated;
