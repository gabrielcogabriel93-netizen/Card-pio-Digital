-- 067 · Mensalidade por Pix (Mercado Pago da plataforma) e plano anual
--
-- A loja escolhe o plano (Essencial ou Completo) e paga 1 mês ou 12 meses
-- (anual = preço de 10 meses) com Pix. Quando o Mercado Pago confirma, o
-- webhook chama confirm_subscription_pix: libera na hora e soma os meses
-- a partir do vencimento atual (ou do fim do teste). Renovação é manual:
-- os avisos de vencimento (migration 063) chamam para pagar de novo.
--
-- Divulgador: no Pix o dinheiro entra 100% na conta da plataforma, então a
-- comissão fica "a pagar" e o dono da plataforma marca como paga no admin.

ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS months INT NOT NULL DEFAULT 1;
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS plan_tier TEXT;
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS method TEXT NOT NULL DEFAULT 'pix';
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS qr_code TEXT;
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS qr_code_base64 TEXT;
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS campaign_code TEXT;
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS discount NUMERIC(10,2) NOT NULL DEFAULT 0;

ALTER TABLE subscription_payments DROP CONSTRAINT IF EXISTS subscription_payments_months_check;
ALTER TABLE subscription_payments ADD CONSTRAINT subscription_payments_months_check CHECK (months IN (1, 12));
ALTER TABLE subscription_payments DROP CONSTRAINT IF EXISTS subscription_payments_plan_tier_check;
ALTER TABLE subscription_payments ADD CONSTRAINT subscription_payments_plan_tier_check CHECK (plan_tier IS NULL OR plan_tier IN ('essencial', 'completo'));

-- A loja vê o próprio histórico de pagamentos (Planos).
DROP POLICY IF EXISTS "subscription_payments_owner_select" ON subscription_payments;
CREATE POLICY "subscription_payments_owner_select" ON subscription_payments FOR SELECT
  USING (establishment_id IN (SELECT id FROM establishments WHERE owner_id = auth.uid()));

-- Comissões do Pix (a pagar pela plataforma no fim do mês).
ALTER TABLE comissoes ALTER COLUMN stripe_invoice_id DROP NOT NULL;
ALTER TABLE comissoes ADD COLUMN IF NOT EXISTS origem TEXT NOT NULL DEFAULT 'stripe';
ALTER TABLE comissoes ADD COLUMN IF NOT EXISTS subscription_payment_id UUID REFERENCES subscription_payments(id) ON DELETE SET NULL;
ALTER TABLE comissoes ADD COLUMN IF NOT EXISTS paga_em TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS comissoes_subscription_payment_key ON comissoes (subscription_payment_id) WHERE subscription_payment_id IS NOT NULL;
ALTER TABLE comissoes DROP CONSTRAINT IF EXISTS comissoes_status_check;
ALTER TABLE comissoes ADD CONSTRAINT comissoes_status_check CHECK (status IN ('confirmada', 'falhou', 'a_pagar', 'paga'));
ALTER TABLE comissoes DROP CONSTRAINT IF EXISTS comissoes_origem_check;
ALTER TABLE comissoes ADD CONSTRAINT comissoes_origem_check CHECK (origem IN ('stripe', 'pix'));

-- Pix confirmado pelo Mercado Pago (chamado só pelo webhook, com a
-- service role). Idempotente: o mesmo pagamento nunca soma dias duas vezes.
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
  v_ref RECORD;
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

  SELECT i.divulgador_id, d.percentual_comissao INTO v_ref
  FROM indicacoes i JOIN divulgadores d ON d.id = i.divulgador_id
  WHERE i.estabelecimento_id = e.id AND d.status = 'ativo'
  LIMIT 1;
  IF FOUND AND COALESCE(v_ref.percentual_comissao, 0) > 0 THEN
    INSERT INTO comissoes (divulgador_id, estabelecimento_id, origem, subscription_payment_id, valor_assinatura,
                           percentual_aplicado, valor_comissao, status)
    VALUES (v_ref.divulgador_id, e.id, 'pix', sp.id, sp.amount, v_ref.percentual_comissao,
            round(sp.amount * v_ref.percentual_comissao / 100, 2), 'a_pagar')
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN jsonb_build_object('status', 'approved', 'establishment_id', e.id, 'period_end', v_end,
                            'plan_tier', sp.plan_tier, 'months', sp.months);
END;
$$;

REVOKE EXECUTE ON FUNCTION confirm_subscription_pix(TEXT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION confirm_subscription_pix(TEXT, NUMERIC) TO service_role;
