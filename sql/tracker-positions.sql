-- T6 : stats préflop par position et par format (tracker tournois).
-- Une ligne = un joueur × un tournoi × une position × une taille de table. Des compteurs entiers seulement :
-- les pourcentages se recalculent à l'écran (sum(vpip) / sum(hands)), quel que soit le regroupement.
-- Idempotent : se relance sans erreur. NE PAS exécuter sans relecture (Edgar, SQL Editor Supabase).
-- Prérequis : la table tournament_results et sa contrainte UNIQUE (user_id, tournament_id) (sql/migrate-root-schema.sql).

BEGIN;

-- 0. La clé étrangère composite a besoin de l'unicité (user_id, tournament_id) sur tournament_results.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class t ON t.oid = i.indrelid AND t.relname = 'tournament_results'
    JOIN pg_namespace n ON n.oid = t.relnamespace AND n.nspname = 'public'
    WHERE i.indisunique
      AND i.indpred IS NULL
      AND (SELECT array_agg(a.attname::text ORDER BY a.attname)
           FROM pg_attribute a
           WHERE a.attrelid = t.oid AND a.attnum = ANY (i.indkey)) = ARRAY['tournament_id', 'user_id']
  ) THEN
    RAISE EXCEPTION 'tournament_results n''a pas d''unicité sur (user_id, tournament_id) : lancer d''abord sql/migrate-root-schema.sql';
  END IF;
END $$;

-- 1. Table d'agrégats
CREATE TABLE IF NOT EXISTS public.tracker_position_stats (
  user_id        uuid        NOT NULL,
  tournament_id  text        NOT NULL,
  -- Position du héros sur la main, calculée depuis la grosse blind (voir .claude/finalisation/T6-POSITIONS.md)
  position       text        NOT NULL CHECK (position IN ('UTG', 'MP', 'CO', 'BTN', 'SB', 'BB')),
  -- Joueurs servis : 'hu' = 2, 'short' = 3 à 5, 'full' = 6 et plus. Un BTN en tête-à-tête ne se compare pas à un BTN à 6.
  table_size     text        NOT NULL CHECK (table_size IN ('hu', 'short', 'full')),
  -- Copiés du tournoi pour filtrer sans jointure ; le format est celui que calcule lib/tracker (il n'est pas stocké ailleurs).
  room           text        NOT NULL CHECK (room IN ('winamax', 'betclic')),
  format         text        NOT NULL CHECK (format IN ('classic', 'ko', 'mystery_ko', 'space_ko', 'spin_rush')),
  played_on      date        NOT NULL,
  hands          integer     NOT NULL CHECK (hands > 0 AND hands <= 100000),
  vpip           integer     NOT NULL DEFAULT 0,
  pfr            integer     NOT NULL DEFAULT 0,
  threebet_opp   integer     NOT NULL DEFAULT 0,
  threebet       integer     NOT NULL DEFAULT 0,
  steal_opp      integer     NOT NULL DEFAULT 0,
  steal          integer     NOT NULL DEFAULT 0,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tracker_position_stats_pkey PRIMARY KEY (user_id, tournament_id, position, table_size),
  -- Supprimer le tournoi (ou le compte, par la cascade de tournament_results) supprime ses lignes.
  CONSTRAINT tracker_position_stats_tournament_fkey FOREIGN KEY (user_id, tournament_id)
    REFERENCES public.tournament_results (user_id, tournament_id) ON DELETE CASCADE,
  CONSTRAINT tracker_position_stats_counts_chk CHECK (
        vpip BETWEEN 0 AND hands
    AND pfr BETWEEN 0 AND vpip
    AND threebet_opp BETWEEN 0 AND hands
    AND threebet BETWEEN 0 AND threebet_opp
    AND steal_opp BETWEEN 0 AND hands
    AND steal BETWEEN 0 AND steal_opp
  ),
  -- Une tentative de vol ne se joue que du CO, du BTN ou de la SB.
  CONSTRAINT tracker_position_stats_steal_pos_chk CHECK (steal_opp = 0 OR position IN ('CO', 'BTN', 'SB'))
);

COMMENT ON TABLE public.tracker_position_stats IS
  'Compteurs préflop du héros par tournoi, position et taille de table. Rempli à l''import (lib/tracker), jamais à la main.';

-- 2. Index des écrans. La clé primaire (user_id en tête) sert déjà « tout, par utilisateur » et la clé étrangère.
CREATE INDEX IF NOT EXISTS tracker_position_stats_user_date_idx
  ON public.tracker_position_stats (user_id, played_on DESC);
CREATE INDEX IF NOT EXISTS tracker_position_stats_user_format_date_idx
  ON public.tracker_position_stats (user_id, format, played_on DESC);

-- 3. RLS : chacun ses lignes. (select auth.uid()) est évalué une fois par requête, pas une fois par ligne.
ALTER TABLE public.tracker_position_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tracker_position_stats FROM anon;
REVOKE ALL ON public.tracker_position_stats FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tracker_position_stats TO authenticated;

DROP POLICY IF EXISTS "tps_select_own" ON public.tracker_position_stats;
DROP POLICY IF EXISTS "tps_insert_own" ON public.tracker_position_stats;
DROP POLICY IF EXISTS "tps_update_own" ON public.tracker_position_stats;
DROP POLICY IF EXISTS "tps_delete_own" ON public.tracker_position_stats;
CREATE POLICY "tps_select_own" ON public.tracker_position_stats FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));
CREATE POLICY "tps_insert_own" ON public.tracker_position_stats FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "tps_update_own" ON public.tracker_position_stats FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "tps_delete_own" ON public.tracker_position_stats FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

-- 4. Contrôle : échoue (et annule tout) si un élément manque.
DO $$
DECLARE
  policies int;
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.tracker_position_stats'::regclass) THEN
    RAISE EXCEPTION 'RLS désactivée sur tracker_position_stats';
  END IF;
  SELECT count(*) INTO policies FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'tracker_position_stats' AND policyname LIKE 'tps\_%';
  IF policies <> 4 THEN
    RAISE EXCEPTION 'tracker_position_stats : % politiques au lieu de 4', policies;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'tracker_position_stats_tournament_fkey' AND confdeltype = 'c') THEN
    RAISE EXCEPTION 'clé étrangère en cascade absente';
  END IF;
  IF (SELECT count(*) FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'tracker_position_stats') < 3 THEN
    RAISE EXCEPTION 'index manquants sur tracker_position_stats';
  END IF;
  RAISE NOTICE 'tracker_position_stats OK';
END $$;

COMMIT;

-- Lecture type d'un écran (VPIP/PFR/3-bet/steal par position, format KO, 30 derniers jours, tables pleines) :
-- SELECT position, sum(hands) AS hands,
--        round(100.0 * sum(vpip) / sum(hands), 1) AS vpip_pct,
--        round(100.0 * sum(pfr) / sum(hands), 1) AS pfr_pct,
--        round(100.0 * sum(threebet) / nullif(sum(threebet_opp), 0), 1) AS threebet_pct,
--        round(100.0 * sum(steal) / nullif(sum(steal_opp), 0), 1) AS steal_pct
-- FROM tracker_position_stats
-- WHERE user_id = auth.uid() AND format = 'ko' AND table_size = 'full' AND played_on >= current_date - 30
-- GROUP BY position;

-- Retour arrière (perd les compteurs, pas les tournois) :
-- BEGIN;
-- DROP TABLE IF EXISTS public.tracker_position_stats;  -- emporte index, contraintes et politiques
-- COMMIT;
