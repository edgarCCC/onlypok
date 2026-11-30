-- =====================================================================
-- OnlyPok — Q10 : rate limiting partagé entre instances serverless (2026-11-30)
-- =====================================================================
-- lib/rate-limit.ts (rateLimitShared) appelle public.rate_limit_hit avec le
-- client service role. Une ligne par clé (« route:userId ») : compteur et fin
-- de fenêtre. Le compteur repart à 1 quand reset_at est dépassé.
--
-- Accès : RLS activée sans policy et EXECUTE réservé à service_role. Ni anon
-- ni authenticated ne lisent la table ni n'appellent la fonction.
-- Nettoyage : purge opportuniste dans la fonction (1 appel sur 100 supprime
-- les lignes expirées depuis plus d'une heure). Purge manuelle possible :
--   DELETE FROM public.rate_limits WHERE reset_at < now() - interval '1 hour';
--
-- Ordre : indépendant des autres scripts. Le code fonctionne avant ce script :
-- il retombe sur le bucket mémoire (log « rate_limit_hit indisponible »).
-- Idempotent : rejouable sans effet de bord.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.rate_limits (
  key      text        PRIMARY KEY,
  count    integer     NOT NULL DEFAULT 0,
  reset_at timestamptz NOT NULL
);

COMMENT ON TABLE public.rate_limits IS
  'Q10 : compteurs de rate limiting par clé (route:userId). Écrit uniquement par public.rate_limit_hit.';

ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer)
RETURNS TABLE (ok boolean, retry_after integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
  v_reset timestamptz;
BEGIN
  IF p_key IS NULL OR p_limit IS NULL OR p_limit < 1 OR p_window_seconds IS NULL OR p_window_seconds < 1 THEN
    RAISE EXCEPTION 'rate_limit_hit: paramètres invalides' USING ERRCODE = '22023';
  END IF;

  -- Purge opportuniste : borne la taille de la table sans pg_cron.
  IF pg_catalog.random() < 0.01 THEN
    DELETE FROM public.rate_limits WHERE reset_at < pg_catalog.now() - interval '1 hour';
  END IF;

  -- Atomique : la ligne est verrouillée par ON CONFLICT, deux appels simultanés
  -- sur la même clé s'enchaînent sans perdre d'incrément.
  INSERT INTO public.rate_limits AS r (key, count, reset_at)
  VALUES (p_key, 1, pg_catalog.now() + pg_catalog.make_interval(secs => p_window_seconds))
  ON CONFLICT (key) DO UPDATE
    SET count    = CASE WHEN r.reset_at <= pg_catalog.now() THEN 1 ELSE r.count + 1 END,
        reset_at = CASE WHEN r.reset_at <= pg_catalog.now() THEN excluded.reset_at ELSE r.reset_at END
  RETURNING r.count, r.reset_at INTO v_count, v_reset;

  IF v_count <= p_limit THEN
    RETURN QUERY SELECT true, 0;
  ELSE
    RETURN QUERY SELECT false,
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_reset - pg_catalog.now())))::integer);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.rate_limit_hit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rate_limit_hit(text, integer, integer) TO service_role;

-- Contrôle ------------------------------------------------------------
-- Attendu : rls_active = true, policies = 0, security_definer = true,
-- anon_execute = false, authenticated_execute = false, service_execute = true.
SELECT
  c.relrowsecurity AS rls_active,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'rate_limits') AS policies,
  p.prosecdef AS security_definer,
  has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
  has_function_privilege('service_role', p.oid, 'EXECUTE')  AS service_execute
FROM pg_class c, pg_proc p
WHERE c.oid = 'public.rate_limits'::regclass
  AND p.oid = 'public.rate_limit_hit(text, integer, integer)'::regprocedure;

-- Essai : limite 2 → ok, ok, refus avec retry_after entre 1 et 60, puis nettoyage.
-- Attendu : t|0, t|0, f|1..60.
SELECT * FROM public.rate_limit_hit('selftest:q10', 2, 60);
SELECT * FROM public.rate_limit_hit('selftest:q10', 2, 60);
SELECT * FROM public.rate_limit_hit('selftest:q10', 2, 60);
DELETE FROM public.rate_limits WHERE key = 'selftest:q10';
