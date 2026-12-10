-- 068: link personalizado da loja e dados do titular da conta.
--
-- 1) O lojista pode trocar a parte final do link (/loja/<slug>). O link
--    antigo continua funcionando: guardamos cada slug antigo e o cardápio
--    redireciona para o atual (QR codes impressos não quebram).
-- 2) Telefone do titular (owner_phone): separado do WhatsApp da loja,
--    para a troca de titularidade (cadastro feito pela equipe e passado
--    para o dono do estabelecimento depois).

ALTER TABLE establishments ADD COLUMN IF NOT EXISTS owner_phone TEXT;

CREATE TABLE IF NOT EXISTS establishment_slug_history (
  old_slug TEXT PRIMARY KEY,
  establishment_id UUID NOT NULL REFERENCES establishments(id) ON DELETE CASCADE,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_slug_history_establishment ON establishment_slug_history(establishment_id, changed_at DESC);
-- Sem políticas: só as funções abaixo leem e escrevem.
ALTER TABLE establishment_slug_history ENABLE ROW LEVEL SECURITY;

-- Palavras que não podem virar link de loja (rotas e subdomínios do app).
CREATE OR REPLACE FUNCTION store_slug_problem(p_slug TEXT, p_establishment_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_slug IS NULL OR length(p_slug) < 3 THEN RETURN 'curto'; END IF;
  IF length(p_slug) > 40 THEN RETURN 'longo'; END IF;
  IF p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN RETURN 'invalido'; END IF;
  IF p_slug = ANY (ARRAY[
    'www','app','api','admin','painel','mail','static','cdn','status','blog','ajuda',
    'loja','lojas','login','cadastro','entrar','sair','pedido','pedidos','entrega',
    'divulgador','onboarding','termos','privacidade','suporte','fregues','p','icone',
    'completar-cadastro','redefinir-senha','manifest','offline'
  ]) THEN RETURN 'reservado'; END IF;
  IF EXISTS (SELECT 1 FROM establishments WHERE slug = p_slug AND id IS DISTINCT FROM p_establishment_id) THEN
    RETURN 'em_uso';
  END IF;
  IF EXISTS (SELECT 1 FROM establishment_slug_history WHERE old_slug = p_slug AND establishment_id IS DISTINCT FROM p_establishment_id) THEN
    RETURN 'em_uso';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION store_slug_problem(TEXT, UUID) FROM PUBLIC, anon, authenticated;

-- Toda troca de slug passa por aqui: guarda o antigo e só aceita a troca
-- feita pela função change_store_slug (ou pelo service_role).
CREATE OR REPLACE FUNCTION track_establishment_slug()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Slug que já foi de outra loja continua redirecionando para ela:
    -- devolve unique_violation para o cadastro tentar o próximo sufixo.
    IF EXISTS (SELECT 1 FROM establishment_slug_history WHERE old_slug = NEW.slug) THEN
      RAISE EXCEPTION 'slug já usado por outra loja' USING ERRCODE = '23505';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.slug IS DISTINCT FROM OLD.slug THEN
    IF auth.role() <> 'service_role' AND coalesce(current_setting('app.slug_change', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Para trocar o link da loja use a opção "Link da loja" em Configurações.';
    END IF;
    INSERT INTO establishment_slug_history (old_slug, establishment_id, changed_at)
    VALUES (OLD.slug, OLD.id, now())
    ON CONFLICT (old_slug) DO UPDATE SET establishment_id = EXCLUDED.establishment_id, changed_at = now();
    -- Voltou para um link que já foi dela: deixa de ser "antigo".
    DELETE FROM establishment_slug_history WHERE old_slug = NEW.slug AND establishment_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_track_establishment_slug ON establishments;
CREATE TRIGGER trg_track_establishment_slug
  BEFORE INSERT OR UPDATE OF slug ON establishments
  FOR EACH ROW EXECUTE FUNCTION track_establishment_slug();

-- Confere um link antes de salvar (mensagem ao vivo no painel).
CREATE OR REPLACE FUNCTION check_store_slug(p_slug TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_est UUID;
BEGIN
  SELECT id INTO v_est FROM establishments WHERE owner_id = auth.uid();
  IF v_est IS NULL THEN RAISE EXCEPTION 'Loja não encontrada'; END IF;
  RETURN coalesce(store_slug_problem(lower(trim(p_slug)), v_est), 'ok');
END;
$$;
REVOKE EXECUTE ON FUNCTION check_store_slug(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION check_store_slug(TEXT) TO authenticated;

-- Troca o link da loja do usuário logado. Limite de 5 trocas em 30 dias
-- para ninguém ficar "reservando" nomes.
CREATE OR REPLACE FUNCTION change_store_slug(p_slug TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_est establishments%ROWTYPE;
  v_slug TEXT := lower(trim(p_slug));
  v_problem TEXT;
BEGIN
  SELECT * INTO v_est FROM establishments WHERE owner_id = auth.uid();
  IF v_est.id IS NULL THEN RAISE EXCEPTION 'Loja não encontrada'; END IF;
  IF v_est.slug = v_slug THEN RETURN v_slug; END IF;

  v_problem := store_slug_problem(v_slug, v_est.id);
  IF v_problem = 'curto' THEN RAISE EXCEPTION 'O link precisa ter pelo menos 3 letras ou números.'; END IF;
  IF v_problem = 'longo' THEN RAISE EXCEPTION 'O link pode ter no máximo 40 caracteres.'; END IF;
  IF v_problem = 'invalido' THEN RAISE EXCEPTION 'Use só letras minúsculas, números e hífen (sem acento ou espaço).'; END IF;
  IF v_problem = 'reservado' THEN RAISE EXCEPTION 'Esse nome é reservado pelo sistema. Escolha outro.'; END IF;
  IF v_problem = 'em_uso' THEN RAISE EXCEPTION 'Esse link já é de outra loja. Tente uma variação.'; END IF;

  IF (SELECT count(*) FROM establishment_slug_history
      WHERE establishment_id = v_est.id AND changed_at > now() - interval '30 days') >= 5 THEN
    RAISE EXCEPTION 'Você já trocou o link 5 vezes neste mês. Tente de novo mais tarde.';
  END IF;

  PERFORM set_config('app.slug_change', 'on', true);
  UPDATE establishments SET slug = v_slug WHERE id = v_est.id;
  PERFORM set_config('app.slug_change', '', true);
  RETURN v_slug;
END;
$$;
REVOKE EXECUTE ON FUNCTION change_store_slug(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION change_store_slug(TEXT) TO authenticated;

-- Link antigo -> link atual (cardápio público redireciona).
CREATE OR REPLACE FUNCTION resolve_store_slug(p_slug TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.slug
  FROM establishment_slug_history h
  JOIN establishments e ON e.id = h.establishment_id
  WHERE h.old_slug = lower(trim(p_slug))
  LIMIT 1
$$;
REVOKE EXECUTE ON FUNCTION resolve_store_slug(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_store_slug(TEXT) TO anon, authenticated, service_role;
