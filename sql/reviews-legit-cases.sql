-- =====================================================================
-- OnlyPok — R12b : avis, deux cas légitimes refusés par R12 (2026-11-30)
-- À exécuter dans Supabase > SQL Editor, APRÈS sql/security-rls-reviews.sql.
-- Idempotent (DROP POLICY IF EXISTS / CREATE POLICY). Tout-ou-rien.
--
-- Recrée en entier la policy INSERT "reviews_insert_verified".
-- Ajouts par rapport à R12 (le reste est identique) :
--
--  1. Coaching : une séance 'scheduled' dont l'heure est passée depuis plus
--     d'une heure compte comme terminée. C'est exactement la règle de
--     POST /api/bookings/complete-past, qui n'est appelée que depuis
--     /schedule et l'agenda coach : sans ce passage, l'élève qui note son
--     coach directement depuis la fiche était refusé (42501).
--
--  2. Contenu GRATUIT (formations.price = 0) : pas de ligne d'achat, donc
--     il faut une trace réelle de consultation : au moins une leçon marquée
--     terminée (formation_progress.completed) appartenant bien à CETTE
--     formation (via formation_lessons -> formation_chapters, on ne se fie
--     pas à formation_progress.formation_id, écrit par le client).
--     Le prix est vérifié : une progression sur un contenu payant ne
--     remplace pas l'achat (la policy de formation_progress laisse l'élève
--     écrire ses propres lignes).
--     Limite : une vidéo gratuite (content_type 'video') n'a pas de leçon,
--     donc aucune trace : elle reste refusée.
--
--  Remboursements : un achat remboursé ne donne pas droit à un avis
--  (fp.refunded_at IS NULL). PRÉREQUIS : sql/purchase-refunds.sql exécuté avant.
--
--  La policy UPDATE "reviews_update_own" n'est pas modifiée (aucune
--  interface de modification d'avis côté élève aujourd'hui).
--
--  Durcissements (audit sécurité R12b) :
--   - content_type IS NOT NULL : un NULL contournait l'unicité
--     (élève, coach, type), NULL n'étant jamais égal à NULL (CWE-837).
--   - student_id <> coach_id : un coach ne peut pas se noter (CWE-639).
--  RISQUE ACCEPTÉ : la progression est déclarée par le client ; au pire un compte obtient un avis par coach et par type (unicité), pas davantage.
-- =====================================================================

BEGIN;

-- Sous-requête coaching élargie aux séances passées encore 'scheduled'.
CREATE INDEX IF NOT EXISTS bookings_student_coach_scheduled_idx
  ON public.bookings (student_id, coach_id, scheduled_at)
  WHERE status = 'scheduled';

DROP POLICY IF EXISTS "reviews_insert_verified" ON public.reviews;
CREATE POLICY "reviews_insert_verified" ON public.reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    content_type IS NOT NULL
    AND student_id <> coach_id
    AND (SELECT auth.uid()) = student_id
    AND (
      -- Avis coaching : une séance terminée, ou passée depuis plus d'une heure
      (
        content_type = 'coaching'
        AND EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.student_id = (SELECT auth.uid())
            AND b.coach_id   = reviews.coach_id
            AND (
              b.status = 'completed'
              OR (b.status = 'scheduled' AND b.scheduled_at < now() - interval '1 hour')
            )
        )
      )
      OR
      -- Avis formation / vidéo
      (
        COALESCE(reviews.content_type, 'formation') <> 'coaching'
        AND reviews.formation_id IS NOT NULL
        AND (
          -- a) achat de CETTE formation
          EXISTS (
            SELECT 1 FROM public.formation_purchases fp
            JOIN public.formations f ON f.id = fp.formation_id
            WHERE fp.user_id      = (SELECT auth.uid())
              AND fp.formation_id = reviews.formation_id
              AND fp.refunded_at IS NULL
              AND f.coach_id      = reviews.coach_id
              AND COALESCE(f.content_type, 'formation') = COALESCE(reviews.content_type, 'formation')
          )
          OR
          -- b) contenu gratuit réellement consulté : une leçon terminée
          EXISTS (
            SELECT 1 FROM public.formation_progress fpr
            JOIN public.formation_lessons  l ON l.id = fpr.lesson_id
            JOIN public.formation_chapters c ON c.id = l.chapter_id
            JOIN public.formations         f ON f.id = c.formation_id
            WHERE fpr.user_id   = (SELECT auth.uid())
              AND fpr.completed IS TRUE
              AND f.id          = reviews.formation_id
              AND f.price       = 0
              AND f.coach_id    = reviews.coach_id
              AND COALESCE(f.content_type, 'formation') = COALESCE(reviews.content_type, 'formation')
          )
        )
      )
    )
  );

COMMIT;


-- ---------------------------------------------------------------------
-- CONTRÔLE — la policy est en place et contient les deux nouveaux cas
-- (attendu : 1 ligne, les trois colonnes à true)
-- ---------------------------------------------------------------------
SELECT policyname,
       with_check LIKE '%formation_progress%'  AS cas_gratuit,
       with_check LIKE '%scheduled_at%'        AS cas_seance_passee,
       with_check LIKE '%formation_purchases%' AS cas_achat
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'reviews'
  AND policyname = 'reviews_insert_verified';


-- ---------------------------------------------------------------------
-- TESTS (à jouer un par un, chacun dans sa transaction, ROLLBACK final :
-- rien n'est écrit). Remplacer les <...> par de vrais identifiants.
-- ---------------------------------------------------------------------
-- T1 — REFUS : élève sans achat, sans séance, sans leçon terminée
-- BEGIN;
--   SET LOCAL ROLE authenticated;
--   SELECT set_config('request.jwt.claims',
--     '{"sub":"<uuid élève vierge>","role":"authenticated"}', true);
--   INSERT INTO public.reviews (coach_id, student_id, rating, content_type, formation_id)
--   VALUES ('<coach>', '<uuid élève vierge>', 5, 'formation', '<formation gratuite>');
--   -- => ERROR 42501: new row violates row-level security policy for table "reviews"
--   INSERT INTO public.reviews (coach_id, student_id, rating, content_type)
--   VALUES ('<coach>', '<uuid élève vierge>', 5, 'coaching');
--   -- => ERROR 42501 (même erreur ; relancer dans une nouvelle transaction)
-- ROLLBACK;
--
-- T2 — REFUS : progression écrite sur une formation PAYANTE non achetée
-- BEGIN;
--   SET LOCAL ROLE authenticated;
--   SELECT set_config('request.jwt.claims',
--     '{"sub":"<uuid élève>","role":"authenticated"}', true);
--   INSERT INTO public.formation_progress (user_id, lesson_id, formation_id, completed)
--   VALUES ('<uuid élève>', '<leçon de la formation payante>', '<formation payante>', true);
--   INSERT INTO public.reviews (coach_id, student_id, rating, content_type, formation_id)
--   VALUES ('<coach>', '<uuid élève>', 5, 'formation', '<formation payante>');
--   -- => ERROR 42501
-- ROLLBACK;
--
-- Les tests « PASSE » exigent un élève SANS avis existant sur ce coach pour
-- ce type (sinon 23505, index reviews_unique_student_coach_type), à vérifier :
--   SELECT count(*) FROM public.reviews
--   WHERE student_id = '<uuid élève>' AND coach_id = '<coach>' AND content_type = '<type>';  -- => 0
--
-- T3 — PASSE : formation gratuite avec une leçon terminée
--   (élève sans avis 'formation' sur ce coach, sans achat de cette formation)
-- BEGIN;
--   SET LOCAL ROLE authenticated;
--   SELECT set_config('request.jwt.claims',
--     '{"sub":"<uuid élève sans avis>","role":"authenticated"}', true);
--   INSERT INTO public.formation_progress (user_id, lesson_id, formation_id, completed)
--   VALUES ('<uuid élève sans avis>', '<leçon de la formation gratuite>', '<formation gratuite>', true);
--   INSERT INTO public.reviews (coach_id, student_id, rating, content_type, formation_id)
--   VALUES ('<coach>', '<uuid élève sans avis>', 5, 'formation', '<formation gratuite>');
--   -- => INSERT 0 1
-- ROLLBACK;
--
-- T4 — PASSE : séance 'scheduled' passée depuis plus d'une heure
--   (élève sans avis 'coaching' sur ce coach ; l'UPDATE se fait en
--   postgres, avant SET LOCAL ROLE, pour préparer la séance)
-- BEGIN;
--   UPDATE public.bookings SET status = 'scheduled', scheduled_at = now() - interval '2 hours'
--   WHERE id = '<booking de cet élève avec ce coach>';
--   SET LOCAL ROLE authenticated;
--   SELECT set_config('request.jwt.claims',
--     '{"sub":"<uuid élève sans avis>","role":"authenticated"}', true);
--   INSERT INTO public.reviews (coach_id, student_id, rating, content_type, formation_id)
--   VALUES ('<coach>', '<uuid élève sans avis>', 5, 'coaching', '<fiche coaching du coach>');
--   -- => INSERT 0 1
-- ROLLBACK;
--
-- T5 — REFUS : séance future, élève SANS aucune séance 'completed' avec
--   ce coach (sinon le test passe pour une autre raison), à vérifier :
--   SELECT count(*) FROM public.bookings
--   WHERE student_id = '<uuid élève>' AND coach_id = '<coach>' AND status = 'completed';  -- => 0
-- BEGIN;
--   UPDATE public.bookings SET status = 'scheduled', scheduled_at = now() + interval '1 day'
--   WHERE id = '<booking de cet élève avec ce coach>';
--   SET LOCAL ROLE authenticated;
--   SELECT set_config('request.jwt.claims',
--     '{"sub":"<uuid élève>","role":"authenticated"}', true);
--   INSERT INTO public.reviews (coach_id, student_id, rating, content_type, formation_id)
--   VALUES ('<coach>', '<uuid élève>', 5, 'coaching', '<fiche coaching du coach>');
--   -- => ERROR 42501
-- ROLLBACK;
--
-- T6 — REFUS : content_type NULL (élève qui A acheté la formation :
--   seul le NULL doit faire échouer)
-- BEGIN;
--   SET LOCAL ROLE authenticated;
--   SELECT set_config('request.jwt.claims',
--     '{"sub":"<uuid acheteur>","role":"authenticated"}', true);
--   INSERT INTO public.reviews (coach_id, student_id, rating, content_type, formation_id)
--   VALUES ('<coach>', '<uuid acheteur>', 5, NULL, '<formation achetée>');
--   -- => ERROR 42501
-- ROLLBACK;
--
-- T7 — REFUS : un coach se note lui-même (il a terminé une leçon de sa
--   propre formation gratuite : seul student_id = coach_id doit faire échouer)
-- BEGIN;
--   SET LOCAL ROLE authenticated;
--   SELECT set_config('request.jwt.claims',
--     '{"sub":"<coach>","role":"authenticated"}', true);
--   INSERT INTO public.formation_progress (user_id, lesson_id, formation_id, completed)
--   VALUES ('<coach>', '<leçon de sa formation gratuite>', '<sa formation gratuite>', true);
--   INSERT INTO public.reviews (coach_id, student_id, rating, content_type, formation_id)
--   VALUES ('<coach>', '<coach>', 5, 'formation', '<sa formation gratuite>');
--   -- => ERROR 42501
-- ROLLBACK;
--
-- T8 — REFUS : leçon terminée d'une AUTRE formation, formation_id forgé
--   (formations A et B gratuites, même coach ; la leçon appartient à A)
-- BEGIN;
--   SET LOCAL ROLE authenticated;
--   SELECT set_config('request.jwt.claims',
--     '{"sub":"<uuid élève sans avis>","role":"authenticated"}', true);
--   INSERT INTO public.formation_progress (user_id, lesson_id, formation_id, completed)
--   VALUES ('<uuid élève sans avis>', '<leçon de A>', '<formation B>', true);
--   INSERT INTO public.reviews (coach_id, student_id, rating, content_type, formation_id)
--   VALUES ('<coach>', '<uuid élève sans avis>', 5, 'formation', '<formation B>');
--   -- => ERROR 42501
-- ROLLBACK;
-- ---------------------------------------------------------------------


-- ---------------------------------------------------------------------
-- CONTRÔLE — index d'unicité (élève, coach, type) présent (1 ligne attendue)
-- ---------------------------------------------------------------------
SELECT indexname FROM pg_indexes
WHERE schemaname = 'public' AND indexname = 'reviews_unique_student_coach_type';


-- ---------------------------------------------------------------------
-- ÉTAPE SÉPARÉE, PLUS TARD (ne pas lancer avec ce script) :
-- content_type NOT NULL au niveau de la colonne.
-- 1) Compter les avis sans type (attendu : 0 avant l'ALTER)
--   SELECT count(*) FROM public.reviews WHERE content_type IS NULL;
-- 2) Si > 0, les nettoyer après revue (le défaut de la colonne est 'formation') :
--   UPDATE public.reviews SET content_type = 'formation' WHERE content_type IS NULL;
--   (échoue en 23505 si l'élève a déjà un avis 'formation' sur ce coach :
--    traiter ces doublons à la main avant)
-- 3) Puis :
--   ALTER TABLE public.reviews ALTER COLUMN content_type SET NOT NULL;
-- ---------------------------------------------------------------------
