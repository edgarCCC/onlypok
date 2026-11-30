-- =====================================================================
-- OnlyPok — N3b : suspension d'un coach et barrière onboarding_completed.
-- À exécuter par Edgar dans Supabase > SQL Editor > Run. Idempotent,
-- réexécutable. Indépendant de sql/coach-role-guard.sql : marche qu'il ait
-- été lancé avant, après ou jamais (fonction et trigger distincts).
--
-- ORDRE RECOMMANDÉ :
--   1. sql/coach-terms.sql (si pas déjà fait).
--   2. Déployer le code N3b : l'inscription coach passe onboarding_completed
--      à true via POST /api/coach/complete-onboarding (service role), plus
--      jamais depuis le navigateur. Lancé AVANT ce déploiement, ce fichier
--      bloquerait la dernière étape de l'inscription de l'ancien code.
--   3. CE fichier.
--   4. sql/coach-role-guard.sql JUSTE APRÈS CELUI-CI (son verrou exige un
--      passage en coach réussi via /become-coach : voir son en-tête).
--      OBLIGATOIRE : ce fichier ne bloque l'auto-promotion que des comptes
--      SUSPENDUS. Sans coach-role-guard, un élève NON suspendu peut encore
--      se donner role = 'coach' depuis la console du navigateur.
--   Le code N3b tolère l'absence de la colonne (PGRST204 / 42703) : il
--   journalise « coach_suspended_at absente » et continue sans suspension.
--
-- CE QUE ÇA FAIT :
--   1. Colonne coach_suspended_at (timestamptz ; NULL = non suspendu).
--      Privée : hors du GRANT SELECT public de profiles (security-rls.sql).
--   2. Trigger trg_protect_coach_status, pour les clients anon/authenticated :
--      - coach_suspended_at : ni posée à l'INSERT, ni modifiée à l'UPDATE ;
--      - onboarding_completed : ne peut pas passer à true (le repasser à
--        false reste permis, cela ne fait que masquer le profil) ;
--      - role : un compte suspendu ne redevient pas coach par un UPDATE
--        direct (ferme aussi la porte tant que coach-role-guard n'est pas lancé).
--   4. Policy formations_update_own recréée : le WITH CHECK exige en plus
--      que l'auteur soit encore coach ou admin dans profiles. Un coach
--      rétrogradé ne peut plus republier ni modifier ses contenus (l'admin
--      les dépublie via POST /api/admin/coaches). formations_insert_coach
--      vérifie déjà le rôle : inchangée. ATTENTION : relancer un jour
--      sql/security-rls.sql remet l'ancienne policy ; relancer alors ce fichier.
--   3. Rôles privilégiés (service role, SQL Editor) : tout est permis, et un
--      passage coach → élève pose coach_suspended_at s'il est vide. La
--      rétrogradation faite à la main dans le Table Editor suspend donc aussi.
--   Lever une suspension : UPDATE public.profiles SET coach_suspended_at = NULL
--   WHERE id = '<uuid>'; (SQL Editor), puis le compte peut repasser par
--   /become-coach.
--
-- RETOUR ARRIÈRE :
--   DROP TRIGGER IF EXISTS trg_protect_coach_status ON public.profiles;
--   DROP FUNCTION IF EXISTS public.protect_coach_status();
--   (la colonne peut rester : le code la lit sans en dépendre)
-- =====================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- Nullable sans défaut : métadonnées seulement, pas de réécriture de table.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS coach_suspended_at timestamptz;

COMMENT ON COLUMN public.profiles.coach_suspended_at IS
  'Coach rétrogradé par l''admin (UTC). Non NULL = POST /api/coach/apply refuse (403). Écriture serveur uniquement (trg_protect_coach_status).';

CREATE OR REPLACE FUNCTION public.protect_coach_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Rôles privilégiés : identiques à protect_privileged_profile_columns()
  IF current_user IN ('service_role', 'supabase_admin', 'postgres', 'supabase_auth_admin') THEN
    IF TG_OP = 'UPDATE' AND OLD.role = 'coach' AND NEW.role = 'student' THEN
      NEW.coach_suspended_at := COALESCE(NEW.coach_suspended_at, now());
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.coach_suspended_at IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.coach_suspended_at END) THEN
    RAISE EXCEPTION 'coach_suspended_at : écriture serveur uniquement'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.onboarding_completed IS TRUE
     AND (TG_OP = 'INSERT' OR OLD.onboarding_completed IS NOT TRUE) THEN
    RAISE EXCEPTION 'onboarding_completed : passe par la fin de l''inscription coach'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.role = 'coach' AND OLD.role IS DISTINCT FROM 'coach'
     AND OLD.coach_suspended_at IS NOT NULL THEN
    RAISE EXCEPTION 'Action impossible pour ce compte'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_protect_coach_status ON public.profiles;
CREATE TRIGGER trg_protect_coach_status
  BEFORE INSERT OR UPDATE OF role, onboarding_completed, coach_suspended_at ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_coach_status();

-- Copie de sql/security-rls.sql (formations_update_own) + contrôle du rôle.
DROP POLICY IF EXISTS "formations_update_own" ON public.formations;
CREATE POLICY "formations_update_own" ON public.formations FOR UPDATE
  USING (auth.uid() = coach_id) WITH CHECK (
    auth.uid() = coach_id
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('coach', 'admin'))
  );

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Contrôle — attendu : true, false, false, true, un nombre, true, true, 0.
-- update_verifie_role / insert_verifie_role à false : policy sans contrôle
-- du rôle (security-rls.sql relancé après ce fichier ?), relancer ce fichier.
-- suspendus_publies > 0 : contenus encore en vente d'un compte suspendu ;
-- les dépublier : UPDATE public.formations f SET published = false FROM
-- public.profiles p WHERE p.id = f.coach_id AND p.coach_suspended_at IS NOT NULL;
-- anon_lit / authenticated_lit à true : sql/security-rls.sql n'est pas
-- appliqué (colonne lisible par tous), le relancer.
-- eleves_visibles > 0 : élèves (souvent d'anciens coachs rétrogradés) avec
-- onboarding_completed = true. Sans effet sur l'annuaire (filtré sur
-- role = 'coach'), mais à remettre à false pour qu'un retour en coach repasse
-- par l'inscription :
--   UPDATE public.profiles SET onboarding_completed = false
--   WHERE role = 'student' AND onboarding_completed;
SELECT
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles'
      AND column_name = 'coach_suspended_at'
  ) AS colonne_presente,
  has_column_privilege('anon', 'public.profiles', 'coach_suspended_at', 'SELECT') AS anon_lit,
  has_column_privilege('authenticated', 'public.profiles', 'coach_suspended_at', 'SELECT') AS authenticated_lit,
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.profiles'::regclass
      AND tgname = 'trg_protect_coach_status' AND tgenabled = 'O'
  ) AS trigger_actif,
  (SELECT count(*) FROM public.profiles
   WHERE role = 'student' AND onboarding_completed) AS eleves_visibles,
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'formations'
      AND policyname = 'formations_update_own' AND with_check LIKE '%role%'
  ) AS update_verifie_role,
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'formations'
      AND policyname = 'formations_insert_coach' AND with_check LIKE '%role%'
  ) AS insert_verifie_role,
  (SELECT count(*) FROM public.formations f JOIN public.profiles p ON p.id = f.coach_id
   WHERE p.coach_suspended_at IS NOT NULL AND COALESCE(f.published, false)) AS suspendus_publies;

-- Test manuel facultatif, transaction annulée (BEGIN obligatoire, sinon
-- SET LOCAL ROLE est ignoré et l'UPDATE passerait en postgres).
-- Attendu : erreur 42501 « onboarding_completed : passe par … ».
--   BEGIN;
--   SET LOCAL ROLE authenticated;
--   SELECT set_config('request.jwt.claims',
--     '{"sub":"<uuid d''un coach de test>","role":"authenticated"}', true);
--   UPDATE public.profiles SET onboarding_completed = true WHERE id = '<le même uuid>';
--   ROLLBACK;
