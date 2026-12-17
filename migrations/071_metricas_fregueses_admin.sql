-- ============================================================
-- Freguês - Migration 071
-- Métricas do Admin sobre os fregueses das lojas: pedidos, ticket,
-- recompra, retenção de clientes, mix de pagamento, série semanal e
-- lojas esfriando. O cliente é (loja, telefone): o mesmo telefone em
-- duas lojas conta como dois fregueses. Só service role.
-- ============================================================

CREATE OR REPLACE FUNCTION admin_marketplace_metrics(p_days INT DEFAULT 30)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH params AS (
    SELECT GREATEST(7, LEAST(COALESCE(p_days, 30), 180)) AS d, now() AS t
  ),
  o AS (
    SELECT o.establishment_id AS est, o.created_at, o.total, o.status, o.source, o.payment_method,
      NULLIF(right(regexp_replace(COALESCE(o.customer_phone, ''), '\D', '', 'g'), 11), '') AS phone
    FROM orders o, params p
    WHERE o.created_at > p.t - make_interval(days => GREATEST(p.d * 2, 120))
  ),
  ok AS (
    SELECT * FROM o WHERE status <> 'cancelled'
  ),
  cur AS (SELECT ok.* FROM ok, params p WHERE ok.created_at > p.t - make_interval(days => p.d)),
  prev AS (SELECT ok.* FROM ok, params p WHERE ok.created_at <= p.t - make_interval(days => p.d) AND ok.created_at > p.t - make_interval(days => p.d * 2)),
  cust_cur AS (
    SELECT est, phone, count(*) AS n FROM cur WHERE length(phone) >= 10 GROUP BY 1, 2
  ),
  cust_prev AS (
    SELECT DISTINCT est, phone FROM prev WHERE length(phone) >= 10
  ),
  -- Quem já tinha pedido antes do período (qualquer data).
  seen_before AS (
    SELECT DISTINCT c.est, c.phone
    FROM cust_cur c
    JOIN orders x ON x.establishment_id = c.est AND x.status <> 'cancelled'
      AND x.created_at <= (SELECT t - make_interval(days => d) FROM params)
      AND right(regexp_replace(COALESCE(x.customer_phone, ''), '\D', '', 'g'), 11) = c.phone
  ),
  cust90 AS (
    SELECT est, phone, count(*) AS n
    FROM ok WHERE created_at > now() - INTERVAL '90 days' AND length(phone) >= 10
    GROUP BY 1, 2
  ),
  totals AS (
    SELECT
      (SELECT count(*) FROM cur) AS orders,
      (SELECT count(*) FROM prev) AS orders_prev,
      (SELECT COALESCE(sum(total), 0) FROM cur) AS gmv,
      (SELECT COALESCE(sum(total), 0) FROM prev) AS gmv_prev,
      (SELECT count(DISTINCT est) FROM cur) AS active_stores,
      (SELECT count(DISTINCT est) FROM prev) AS active_stores_prev,
      (SELECT count(*) FROM o, params p WHERE o.status = 'cancelled' AND o.created_at > p.t - make_interval(days => p.d)) AS cancelled,
      (SELECT count(*) FROM cur WHERE COALESCE(source, 'online') = 'online') AS online_orders,
      (SELECT count(*) FROM cust_cur) AS customers,
      (SELECT count(*) FROM cust_prev) AS customers_prev,
      (SELECT count(*) FROM seen_before) AS returning_customers,
      (SELECT count(*) FROM cust_cur WHERE n >= 2) AS repeat_in_period,
      (SELECT count(*) FROM cust90) AS customers_90d,
      (SELECT count(*) FROM cust90 WHERE n >= 2) AS repeat_90d,
      (SELECT count(*) FROM cust_prev cp JOIN cust_cur cc USING (est, phone)) AS retained
  ),
  weeks AS (
    SELECT gs::date AS week
    FROM generate_series(date_trunc('week', now() AT TIME ZONE 'America/Sao_Paulo') - INTERVAL '11 weeks',
                         date_trunc('week', now() AT TIME ZONE 'America/Sao_Paulo'), INTERVAL '1 week') gs
  ),
  weekly AS (
    SELECT w.week,
      count(ok.est) AS orders,
      COALESCE(sum(ok.total), 0) AS gmv,
      count(DISTINCT (ok.est, ok.phone)) FILTER (WHERE length(ok.phone) >= 10) AS customers
    FROM weeks w
    LEFT JOIN ok ON date_trunc('week', ok.created_at AT TIME ZONE 'America/Sao_Paulo')::date = w.week
    GROUP BY w.week
  ),
  pay AS (
    SELECT COALESCE(NULLIF(payment_method, ''), 'outro') AS method, count(*) AS n, COALESCE(sum(total), 0) AS gmv
    FROM cur GROUP BY 1
  ),
  per_store AS (
    SELECT e.id, e.name, e.slug, e.subscription_status, e.plan_tier,
      (SELECT count(*) FROM cur WHERE cur.est = e.id) AS orders,
      (SELECT count(*) FROM prev WHERE prev.est = e.id) AS orders_prev,
      (SELECT COALESCE(sum(total), 0) FROM cur WHERE cur.est = e.id) AS gmv,
      (SELECT count(*) FROM cust_cur c WHERE c.est = e.id) AS customers,
      (SELECT count(*) FROM cust90 c WHERE c.est = e.id) AS customers_90d,
      (SELECT count(*) FROM cust90 c WHERE c.est = e.id AND c.n >= 2) AS repeat_90d,
      (SELECT max(created_at) FROM orders x WHERE x.establishment_id = e.id AND x.status <> 'cancelled') AS last_order_at
    FROM establishments e
  )
  SELECT jsonb_build_object(
    'days', (SELECT d FROM params),
    'generated_at', now(),
    'totals', (SELECT to_jsonb(totals) FROM totals),
    'weekly', (SELECT COALESCE(jsonb_agg(to_jsonb(weekly) ORDER BY week), '[]'::jsonb) FROM weekly),
    'payments', (SELECT COALESCE(jsonb_agg(to_jsonb(pay) ORDER BY n DESC), '[]'::jsonb) FROM pay),
    'stores', (SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.orders DESC, s.last_order_at DESC NULLS LAST), '[]'::jsonb)
               FROM per_store s WHERE s.orders > 0 OR s.orders_prev > 0 OR s.last_order_at IS NOT NULL)
  )
$$;

REVOKE EXECUTE ON FUNCTION admin_marketplace_metrics(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_marketplace_metrics(INT) TO service_role;
