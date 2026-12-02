-- ============================================================
-- Freguês - Migration 063
-- Vencimento justo (incidente de 29/11: o teste da Mega Massa "venceu" às
-- 21h de sábado, meia-noite UTC, e clientes foram barrados no jantar).
-- 1) O prazo vale até o fim do dia do vencimento no horário da loja.
-- 2) Carência de 3 dias: a loja continua vendendo e o painel avisa.
-- 3) O bloqueio só começa às 10h do dia seguinte à carência (nunca à
--    noite). Cadastro sem teste grátis (campanha que cobra desde o
--    início) não tem carência: continua pedindo o plano na hora.
-- 4) get_my_subscription_status passa a dizer o vencimento, se está em
--    carência e quando bloqueia, para a faixa de aviso do painel.
-- 5) subscription_notices: um aviso por loja/tipo/dia (cron).
-- ============================================================

-- Momento do bloqueio para um vencimento: 10h do 4º dia depois do dia do
-- vencimento, no fuso da loja.
CREATE OR REPLACE FUNCTION subscription_block_at(p_end TIMESTAMPTZ, p_tz TEXT)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT CASE WHEN p_end IS NULL THEN NULL ELSE
    ((((p_end AT TIME ZONE COALESCE(NULLIF(p_tz, ''), 'America/Sao_Paulo'))::date + 4) + TIME '10:00')
      AT TIME ZONE COALESCE(NULLIF(p_tz, ''), 'America/Sao_Paulo'))
  END
$$;

-- NULL = nunca bloqueia (cobrança desligada, isenta ou sem prazo).
CREATE OR REPLACE FUNCTION establishment_block_at(e establishments)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_billing BOOLEAN;
  v_end TIMESTAMPTZ;
BEGIN
  SELECT ps.billing_enabled INTO v_billing FROM platform_settings ps LIMIT 1;
  IF NOT COALESCE(v_billing, false) OR e.subscription_status = 'exempt' THEN
    RETURN NULL;
  END IF;
  v_end := CASE WHEN e.subscription_status = 'active' THEN e.current_period_end ELSE e.trial_ends_at END;
  IF v_end IS NULL THEN
    RETURN NULL;
  END IF;
  -- Sem teste grátis de verdade (o prazo acabou junto com o cadastro):
  -- a campanha cobra desde o início, então não há carência.
  IF e.subscription_status <> 'active' AND e.created_at IS NOT NULL AND v_end - e.created_at < INTERVAL '1 day' THEN
    RETURN v_end;
  END IF;
  RETURN subscription_block_at(v_end, e.timezone);
END;
$$;
REVOKE EXECUTE ON FUNCTION establishment_block_at(establishments) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION establishment_is_blocked(p_establishment_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e establishments%ROWTYPE;
  v_block TIMESTAMPTZ;
BEGIN
  SELECT * INTO e FROM establishments WHERE id = p_establishment_id;
  IF NOT FOUND THEN
    RETURN true;
  END IF;
  v_block := establishment_block_at(e);
  RETURN v_block IS NOT NULL AND v_block <= now();
END;
$$;
REVOKE EXECUTE ON FUNCTION establishment_is_blocked(UUID) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS get_my_subscription_status();
CREATE OR REPLACE FUNCTION get_my_subscription_status()
RETURNS TABLE(
  blocked BOOLEAN,
  status TEXT,
  trial_ends_at TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  monthly_price NUMERIC,
  billing_enabled BOOLEAN,
  plan_tier TEXT,
  completo_access BOOLEAN,
  due_at TIMESTAMPTZ,
  blocks_at TIMESTAMPTZ,
  in_grace BOOLEAN,
  timezone TEXT,
  auto_renew BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e establishments%ROWTYPE;
  v_billing BOOLEAN;
  v_price NUMERIC;
  v_due TIMESTAMPTZ;
  v_block TIMESTAMPTZ;
  v_tz TEXT;
BEGIN
  SELECT ps.billing_enabled, ps.monthly_price INTO v_billing, v_price FROM platform_settings ps LIMIT 1;
  SELECT * INTO e FROM establishments WHERE owner_id = auth.uid() LIMIT 1;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  v_tz := COALESCE(NULLIF(e.timezone, ''), 'America/Sao_Paulo');
  v_block := establishment_block_at(e);
  IF v_block IS NOT NULL THEN
    v_due := CASE WHEN e.subscription_status = 'active' THEN e.current_period_end ELSE e.trial_ends_at END;
  END IF;

  RETURN QUERY SELECT
    v_block IS NOT NULL AND v_block <= now(),
    e.subscription_status,
    e.trial_ends_at,
    e.current_period_end,
    COALESCE(v_price, 49.90),
    COALESCE(v_billing, false),
    e.plan_tier,
    establishment_has_completo_access(e.id),
    v_due,
    v_block,
    -- Carência: já passou o fim do dia do vencimento, mas ainda não bloqueou.
    v_block IS NOT NULL AND v_due IS NOT NULL AND v_block > now()
      AND now() >= ((((v_due AT TIME ZONE v_tz)::date + 1)::timestamp) AT TIME ZONE v_tz),
    v_tz,
    -- Cartão na Stripe renova sozinho: não precisa de lembrete de pagamento.
    e.subscription_status = 'active' AND e.stripe_subscription_id IS NOT NULL;
END;
$$;
GRANT EXECUTE ON FUNCTION get_my_subscription_status() TO authenticated;

-- Avisos de vencimento já mandados (um por loja/tipo/dia).
CREATE TABLE IF NOT EXISTS subscription_notices (
  establishment_id UUID REFERENCES establishments(id) ON DELETE CASCADE NOT NULL,
  kind TEXT NOT NULL,
  ref_date DATE NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (establishment_id, kind, ref_date)
);
ALTER TABLE subscription_notices ENABLE ROW LEVEL SECURITY;
-- Sem políticas: só o servidor (service role) lê e grava.
