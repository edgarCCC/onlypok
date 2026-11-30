-- =====================================================================
-- OnlyPok — R9 : un achat remboursé ne donne plus accès (2026-11-30)
-- =====================================================================
-- Le webhook Stripe (charge.refunded, remboursement TOTAL) remplit
-- formation_purchases.refunded_at. Ce script :
--   1. ajoute la colonne refunded_at ;
--   2. recopie en entier les policies d'accès qui reposent sur un achat,
--      avec « AND fp.refunded_at IS NULL » :
--        - formation_lessons.lessons_select   (source : sql/security-rls.sql)
--        - formation_videos.fvideos_select    (source : sql/video-hosting.sql)
--
-- À EXÉCUTER AVANT DE DÉPLOYER LE CODE R9 : sinon chaque remboursement
-- total fait répondre 500 au webhook (colonne refunded_at absente).
-- Idempotent : rejouable sans effet de bord.
-- Prérequis : sql/formation-purchases-ledger.sql (colonne stripe_session_id,
-- par laquelle le webhook retrouve l'achat) et sql/video-hosting.sql.
--
-- Non traité ici (zone « avis », autre chantier) : reviews_insert_verified
-- (sql/security-rls-reviews.sql) accepte encore un achat remboursé.
-- ATTENTION : rejouer sql/security-rls.sql, sql/video-hosting.sql ou
-- /api/migrate/security-rls réécrit ces policies SANS le filtre : relancer
-- ce script ensuite.
-- =====================================================================

-- 1. Colonne ------------------------------------------------------------
ALTER TABLE public.formation_purchases
  ADD COLUMN IF NOT EXISTS refunded_at timestamptz;

COMMENT ON COLUMN public.formation_purchases.refunded_at IS
  'Remboursement total constaté par le webhook Stripe (charge.refunded). Non NULL = plus d''accès.';

-- 2. formation_lessons.lessons_select -------------------------------------
-- DROP + CREATE dans une transaction : jamais d'instant sans policy.
BEGIN;
DROP POLICY IF EXISTS "lessons_select" ON public.formation_lessons;
CREATE POLICY "lessons_select" ON public.formation_lessons FOR SELECT USING (
  is_free = true
  OR EXISTS (
    SELECT 1 FROM formation_chapters c
    JOIN formation_purchases fp ON fp.formation_id = c.formation_id
    WHERE c.id = formation_lessons.chapter_id AND fp.user_id = auth.uid()
      AND fp.refunded_at IS NULL
  )
  OR EXISTS (
    SELECT 1 FROM formation_chapters c
    JOIN formations f ON f.id = c.formation_id
    WHERE c.id = formation_lessons.chapter_id AND (f.coach_id = auth.uid() OR COALESCE(f.price, 0) = 0)
  )
  OR EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
);

-- 3. formation_videos.fvideos_select --------------------------------------
DROP POLICY IF EXISTS "fvideos_select" ON public.formation_videos;
CREATE POLICY "fvideos_select" ON public.formation_videos FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.formations f
      WHERE f.id = formation_videos.formation_id
        AND (f.coach_id = (select auth.uid()) OR COALESCE(f.price, 0) = 0)
    )
    OR EXISTS (
      SELECT 1 FROM public.formation_purchases fp
      WHERE fp.formation_id = formation_videos.formation_id
        AND fp.user_id = (select auth.uid())
        AND fp.refunded_at IS NULL
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (select auth.uid()) AND p.role = 'admin'
    )
  );
COMMIT;

-- 4. Contrôle ---------------------------------------------------------------
-- Attendu : refunded_at | timestamp with time zone, puis deux lignes avec
-- filtre_rembourse = true (lessons_select et fvideos_select).
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'formation_purchases' AND column_name = 'refunded_at';

SELECT tablename, policyname, qual LIKE '%refunded_at IS NULL%' AS filtre_rembourse
FROM pg_policies
WHERE schemaname = 'public'
  AND (tablename, policyname) IN (('formation_lessons', 'lessons_select'), ('formation_videos', 'fvideos_select'));
