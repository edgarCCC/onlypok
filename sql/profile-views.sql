-- =====================================================================
-- OnlyPok — Vues du profil public d'un coach (2026-11-12)
-- À exécuter dans Supabase > SQL Editor. Idempotent. Tout-ou-rien.
--
-- CE QUE ÇA AJOUTE
--   - profile_views : un compteur par coach et par jour. Aucune donnée sur
--     le visiteur n'est gardée (ni identifiant, ni adresse IP).
--   - increment_profile_view(coach) : ajoute 1 au compteur du jour, de façon
--     atomique. Réservée au serveur (service role) : la route
--     POST /api/coaches/[id]/view limite la fréquence et ignore le coach
--     qui regarde sa propre page.
--   - Le coach lit ses propres compteurs ; personne d'autre.
--
-- RETOUR ARRIÈRE :
--   DROP FUNCTION IF EXISTS public.increment_profile_view(uuid);
--   DROP TABLE IF EXISTS public.profile_views;
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.profile_views (
  coach_id UUID    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day      DATE    NOT NULL DEFAULT CURRENT_DATE,
  views    INTEGER NOT NULL DEFAULT 0 CHECK (views >= 0),
  PRIMARY KEY (coach_id, day)
);

ALTER TABLE public.profile_views ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pviews_select_own" ON public.profile_views;
CREATE POLICY "pviews_select_own" ON public.profile_views
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = coach_id);
-- Aucune policy d'écriture : seul le service role écrit, via la fonction ci-dessous.

CREATE OR REPLACE FUNCTION public.increment_profile_view(p_coach UUID)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  INSERT INTO public.profile_views (coach_id, day, views)
  VALUES (p_coach, CURRENT_DATE, 1)
  ON CONFLICT (coach_id, day) DO UPDATE SET views = public.profile_views.views + 1;
$$;

REVOKE ALL ON FUNCTION public.increment_profile_view(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_profile_view(UUID) TO service_role;

COMMIT;

-- Vérification : la table, sa policy, et la fonction réservée au service role
SELECT 'table' AS kind, tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename = 'profile_views'
UNION ALL SELECT 'policy', policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profile_views'
UNION ALL SELECT 'fonction', proname FROM pg_proc WHERE proname = 'increment_profile_view';
