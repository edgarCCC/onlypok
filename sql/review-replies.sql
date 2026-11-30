-- =====================================================================
-- OnlyPok — Réponse du coach à un avis (2026-11-11)
-- À exécuter dans Supabase > SQL Editor. Idempotent. Tout-ou-rien.
--
-- CE QUE ÇA AJOUTE
--   - reviews.coach_reply / coach_reply_at : une réponse publique du coach,
--     affichée sous l'avis sur son profil.
--   - Un garde : seul le serveur (POST /api/coach/reviews/reply, service
--     role, après vérification que l'avis vise bien ce coach) écrit ces
--     colonnes. Sans lui, l'élève auteur de l'avis pourrait rédiger une
--     fausse réponse du coach via la policy UPDATE de son propre avis.
--
-- SANS RISQUE POUR LE CODE DÉJÀ EN LIGNE : colonnes nullables, jamais
-- écrites par l'ancien code ; le garde ne se déclenche que si elles changent.
--
-- RETOUR ARRIÈRE :
--   DROP TRIGGER IF EXISTS trg_protect_review_reply ON public.reviews;
--   DROP FUNCTION IF EXISTS public.protect_review_reply();
--   ALTER TABLE public.reviews DROP COLUMN IF EXISTS coach_reply, DROP COLUMN IF EXISTS coach_reply_at;
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS coach_reply    TEXT CHECK (char_length(coach_reply) <= 1000),
  ADD COLUMN IF NOT EXISTS coach_reply_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.protect_review_reply()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Rôles privilégiés : identiques aux autres gardes (protect_coach_role)
  IF current_user IN ('service_role', 'supabase_admin', 'postgres', 'supabase_auth_admin') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.coach_reply IS NOT NULL OR NEW.coach_reply_at IS NOT NULL THEN
      RAISE EXCEPTION 'La réponse du coach ne s''écrit pas depuis le client'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF NEW.coach_reply IS DISTINCT FROM OLD.coach_reply
     OR NEW.coach_reply_at IS DISTINCT FROM OLD.coach_reply_at THEN
    RAISE EXCEPTION 'La réponse du coach ne s''écrit pas depuis le client'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_protect_review_reply ON public.reviews;
CREATE TRIGGER trg_protect_review_reply
  BEFORE INSERT OR UPDATE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.protect_review_reply();

COMMIT;

-- Vérification : 2 colonnes, puis 1 trigger avec tgenabled = 'O'
SELECT column_name, data_type FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'reviews' AND column_name IN ('coach_reply', 'coach_reply_at');
SELECT tgname, tgenabled FROM pg_trigger
WHERE tgrelid = 'public.reviews'::regclass AND tgname = 'trg_protect_review_reply';
