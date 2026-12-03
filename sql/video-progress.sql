-- =====================================================================
-- OnlyPok — Progression vidéo : reprise et validation automatique (2026-12-03)
-- Idempotent, tout-ou-rien. Sans risque pour le code déjà en ligne : colonnes
-- nouvelles avec valeur par défaut, index en plus, aucune ligne modifiée.
--
-- formation_progress gardait seulement « leçon vue » (completed), posé à la main.
-- Il garde maintenant, par élève et par vidéo :
--   position_seconds  dernier temps de lecture (reprise)
--   duration_seconds  durée de la vidéo, donnée par le lecteur
--   watched_ranges    plages réellement regardées, fusionnées : [[début, fin], …]
--   watched_seconds   somme de ces plages (la vidéo est validée à 90 % de la durée)
--   updated_at        dernier enregistrement (pour « reprendre » sur l'accueil)
-- Écriture par POST /api/progress (lib/video-progress.ts) ; la RLS progress_all_own
-- (chacun ses lignes) reste la seule policy.
--
-- Une formation de type « vidéo » n'a pas de leçon : sa ligne a lesson_id NULL.
-- L'index unique NULLS NOT DISTINCT (PostgreSQL 15+) garantit une seule ligne par
-- (élève, formation, leçon), NULL compris, et sert de cible à l'upsert.
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.formation_progress
  ADD COLUMN IF NOT EXISTS position_seconds numeric,
  ADD COLUMN IF NOT EXISTS duration_seconds numeric,
  ADD COLUMN IF NOT EXISTS watched_ranges   jsonb       NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS watched_seconds  numeric     NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at       timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.formation_progress DROP CONSTRAINT IF EXISTS formation_progress_video_values_chk;
ALTER TABLE public.formation_progress ADD CONSTRAINT formation_progress_video_values_chk CHECK (
      (position_seconds IS NULL OR position_seconds BETWEEN 0 AND 43200)
  AND (duration_seconds IS NULL OR duration_seconds BETWEEN 0 AND 43200)
  AND watched_seconds BETWEEN 0 AND 43200
  AND jsonb_typeof(watched_ranges) = 'array'
  AND pg_column_size(watched_ranges) <= 16384
);

CREATE UNIQUE INDEX IF NOT EXISTS formation_progress_user_formation_lesson_uniq
  ON public.formation_progress (user_id, formation_id, lesson_id) NULLS NOT DISTINCT;

CREATE INDEX IF NOT EXISTS formation_progress_user_updated_idx
  ON public.formation_progress (user_id, updated_at DESC);

COMMENT ON COLUMN public.formation_progress.position_seconds IS 'Dernier temps de lecture, pour reprendre (lib/video-progress.ts resumeAt).';
COMMENT ON COLUMN public.formation_progress.watched_ranges IS 'Plages réellement regardées [[début, fin], …], fusionnées ; un déplacement dans la vidéo ne compte pas.';
COMMENT ON COLUMN public.formation_progress.watched_seconds IS 'Somme des plages regardées. completed passe à true à 90 % de duration_seconds.';
COMMIT;

NOTIFY pgrst, 'reload schema';

-- Contrôle : 5 colonnes, la contrainte et les 2 index.
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'formation_progress'
     AND column_name IN ('position_seconds', 'duration_seconds', 'watched_ranges', 'watched_seconds', 'updated_at')) AS colonnes,
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'formation_progress_video_values_chk') AS contrainte,
  (SELECT count(*) FROM pg_indexes WHERE tablename = 'formation_progress'
     AND indexname IN ('formation_progress_user_formation_lesson_uniq', 'formation_progress_user_updated_idx')) AS index;
