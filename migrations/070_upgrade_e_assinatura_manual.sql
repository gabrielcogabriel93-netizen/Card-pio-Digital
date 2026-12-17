-- ============================================================
-- Freguês - Migration 070
-- 1) Upgrade Essencial -> Completo a qualquer momento pelo Pix, pagando só
--    a diferença proporcional aos dias que faltam: o vencimento não muda
--    e a próxima mensalidade já sai pelo preço do Completo.
-- 2) Admin ativa a assinatura na mão (cliente pagou por fora), com
--    registro do pagamento, e encerra/bloqueia quando precisar.
-- Depende da 067 (mensalidade por Pix).
-- ============================================================

ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'renewal';
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE subscription_payments DROP CONSTRAINT IF EXISTS subscription_payments_kind_check;
ALTER TABLE subscription_payments ADD CONSTRAINT subscription_payments_kind_check CHECK (kind IN ('renewal', 'upgrade', 'manual'));

ALTER TABLE comissoes DROP CONSTRAINT IF EXISTS comissoes_origem_check;
ALTER TABLE comissoes ADD CONSTRAINT comissoes_origem_check CHECK (origem IN ('stripe', 'pix', 'manual'));

-- Comissão do divulgador sobre um pagamento de mensalidade (Pix ou manual).
CREATE OR REPLACE FUNCTION subscription_payment_commission(p_payment_id UUID, p_origem TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sp subscription_payments%ROWTYPE;
  v_ref RECORD;
BEGIN
  SELECT * INTO sp FROM subscription_payments WHERE id = p_payment_id;
  IF NOT FOUND OR COALESCE(sp.amount, 0) <= 0 THEN
    RETURN;
  END IF;
  SELECT i.divulgador_id, d.percentual_comissao INTO v_ref
  FROM indicacoes i JOIN divulgadores d ON d.id = i.divulgador_id
  WHERE i.estabelecimento_id = sp.establishment_id AND d.status = 'ativo'
  LIMIT 1;
  IF FOUND AND COALESCE(v_ref.percentual_comissao, 0) > 0 THEN
    INSERT INTO comissoes (divulgador_id, estabelecimento_id, origem, subscription_payment_id, valor_assinatura,
                           percentual_aplicado, valor_comissao, status)
    VALUES (v_ref.divulgador_id, sp.establishment_id, p_origem, sp.id, sp.amount, v_ref.percentual_comissao,
            round(sp.amount * v_ref.percentual_comissao / 100, 2), 'a_pagar')
    ON CONFLICT DO NOTHING;
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION subscription_payment_commission(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- Pix confirmado pelo Mercado Pago (substitui a da 067). Upgrade só troca
-- o plano; mensalidade soma os meses como antes.
CREATE OR REPLACE FUNCTION confirm_subscription_pix(p_mp_payment_id TEXT, p_amount NUMERIC)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sp subscription_payments%ROWTYPE;
  e establishments%ROWTYPE;
  v_base TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
BEGIN
  SELECT * INTO sp FROM subscription_payments WHERE mercadopago_payment_id = p_mp_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'unknown');
  END IF;
  IF sp.status <> 'pending' THEN
    RETURN jsonb_build_object('status', sp.status, 'establishment_id', sp.establishment_id, 'repeated', true);
  END IF;
  IF p_amount IS NULL OR p_amount + 0.009 < sp.amount THEN
    RETURN jsonb_build_object('status', 'amount_mismatch', 'establishment_id', sp.establishment_id);
  END IF;

  SELECT * INTO e FROM establishments WHERE id = sp.establishment_id FOR UPDATE;

  IF sp.kind = 'upgrade' THEN
    UPDATE establishments SET plan_tier = 'completo' WHERE id = e.id;
    UPDATE subscription_payments SET status = 'approved', paid_at = now(), period_start = now(), period_end = e.current_period_end
    WHERE id = sp.id;
    INSERT INTO subscription_events (establishment_id, event, plan_tier, amount, external_id)
    VALUES (e.id, 'paid', 'completo', sp.amount, 'mp_' || p_mp_payment_id)
    ON CONFLICT DO NOTHING;
    PERFORM subscription_payment_commission(sp.id, 'pix');
    RETURN jsonb_build_object('status', 'approved', 'establishment_id', e.id, 'period_end', e.current_period_end,
                              'plan_tier', 'completo', 'months', 0, 'upgrade', true);
  END IF;

  -- Conta a partir do vencimento: em dia ou na carência, soma ao fim do
  -- período atual (a carência não vira dias grátis); vencido há mais
  -- tempo, a partir de hoje; no teste, a partir do fim do teste.
  v_base := now();
  IF e.current_period_end IS NOT NULL AND e.current_period_end > now() - INTERVAL '4 days' THEN
    v_base := e.current_period_end;
  END IF;
  IF e.subscription_status = 'trial' AND e.trial_ends_at IS NOT NULL AND e.trial_ends_at > v_base THEN
    v_base := e.trial_ends_at;
  END IF;
  v_end := v_base + make_interval(months => sp.months);

  UPDATE establishments SET
    subscription_status = CASE WHEN subscription_status = 'exempt' THEN 'exempt' ELSE 'active' END,
    plan_tier = COALESCE(sp.plan_tier, plan_tier),
    current_period_end = v_end
  WHERE id = e.id;

  UPDATE subscription_payments SET status = 'approved', paid_at = now(), period_start = v_base, period_end = v_end
  WHERE id = sp.id;

  INSERT INTO subscription_events (establishment_id, event, plan_tier, amount, external_id)
  VALUES (e.id, 'paid', sp.plan_tier, sp.amount, 'mp_' || p_mp_payment_id)
  ON CONFLICT DO NOTHING;

  PERFORM subscription_payment_commission(sp.id, 'pix');

  RETURN jsonb_build_object('status', 'approved', 'establishment_id', e.id, 'period_end', v_end,
                            'plan_tier', sp.plan_tier, 'months', sp.months);
END;
$$;
REVOKE EXECUTE ON FUNCTION confirm_subscription_pix(TEXT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION confirm_subscription_pix(TEXT, NUMERIC) TO service_role;

-- Admin: cliente pagou por fora (transferência, dinheiro...). Ativa o plano
-- até a data escolhida (ou soma os meses como um Pix faria) e registra o
-- pagamento para relatórios e comissão.
CREATE OR REPLACE FUNCTION admin_activate_subscription(
  p_establishment_id UUID, p_tier TEXT, p_months INT, p_until TIMESTAMPTZ, p_amount NUMERIC, p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e establishments%ROWTYPE;
  v_base TIMESTAMPTZ := now();
  v_end TIMESTAMPTZ;
  v_months INT := CASE WHEN p_months = 12 THEN 12 ELSE 1 END;
  v_amount NUMERIC := round(GREATEST(COALESCE(p_amount, 0), 0), 2);
  v_id UUID;
BEGIN
  IF p_tier NOT IN ('essencial', 'completo') THEN
    RAISE EXCEPTION 'Plano inválido.';
  END IF;
  SELECT * INTO e FROM establishments WHERE id = p_establishment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loja não encontrada.';
  END IF;
  IF e.subscription_status = 'active' AND e.current_period_end IS NOT NULL AND e.current_period_end > now() - INTERVAL '4 days' THEN
    v_base := e.current_period_end;
  ELSIF e.subscription_status = 'trial' AND e.trial_ends_at IS NOT NULL AND e.trial_ends_at > now() THEN
    v_base := e.trial_ends_at;
  END IF;
  v_end := COALESCE(p_until, v_base + make_interval(months => v_months));
  IF v_end <= now() THEN
    RAISE EXCEPTION 'A data de vencimento precisa ser no futuro.';
  END IF;

  UPDATE establishments SET subscription_status = 'active', plan_tier = p_tier, current_period_end = v_end
  WHERE id = e.id;

  INSERT INTO subscription_payments (establishment_id, amount, status, period_start, period_end, months, plan_tier,
                                     method, kind, paid_at, note)
  VALUES (e.id, v_amount, 'approved', LEAST(v_base, v_end), v_end, v_months, p_tier,
          'manual', 'manual', now(), NULLIF(left(trim(COALESCE(p_note, '')), 200), ''))
  RETURNING id INTO v_id;

  IF v_amount > 0 THEN
    INSERT INTO subscription_events (establishment_id, event, plan_tier, amount, external_id)
    VALUES (e.id, 'paid', p_tier, v_amount, 'manual_' || v_id);
    PERFORM subscription_payment_commission(v_id, 'manual');
  END IF;

  RETURN jsonb_build_object('status', 'active', 'plan_tier', p_tier, 'period_end', v_end, 'payment_id', v_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_activate_subscription(UUID, TEXT, INT, TIMESTAMPTZ, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_activate_subscription(UUID, TEXT, INT, TIMESTAMPTZ, NUMERIC, TEXT) TO service_role;

-- Admin: encerra a assinatura. Com carência (vence hoje e bloqueia como
-- um vencimento normal) ou bloqueando na hora.
CREATE OR REPLACE FUNCTION admin_end_subscription(p_establishment_id UUID, p_block_now BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e establishments%ROWTYPE;
  v_end TIMESTAMPTZ := CASE WHEN p_block_now THEN now() - INTERVAL '10 days' ELSE now() END;
BEGIN
  SELECT * INTO e FROM establishments WHERE id = p_establishment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loja não encontrada.';
  END IF;
  IF e.subscription_status = 'exempt' THEN
    RAISE EXCEPTION 'Loja isenta: use "Voltar ao normal" antes de encerrar.';
  END IF;
  IF e.subscription_status = 'active' THEN
    UPDATE establishments SET current_period_end = v_end WHERE id = e.id;
  ELSE
    UPDATE establishments SET trial_ends_at = v_end WHERE id = e.id;
  END IF;
  INSERT INTO subscription_events (establishment_id, event, plan_tier)
  VALUES (e.id, 'canceled', e.plan_tier);
  RETURN jsonb_build_object('status', e.subscription_status, 'ends_at', v_end, 'blocked', p_block_now);
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_end_subscription(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_end_subscription(UUID, BOOLEAN) TO service_role;
