-- =====================================================================
-- OnlyPok — F3 : registre des reversements aux coachs (2026-11-30)
-- =====================================================================
-- Virements manuels (décision X5). Chaque virement fait à un coach est
-- inscrit ici par l'admin (/api/admin/payouts). Le solde dû se calcule
-- dans lib/payouts.ts à partir de formation_purchases et bookings.
--
-- Registre : jamais de DELETE. Corriger une erreur = annuler la ligne
-- (voided_at + void_reason) puis enregistrer à nouveau.
-- Seul le service role écrit (routes API). Le coach lit ses lignes,
-- l'admin lit tout.
--
-- À exécuter APRÈS sql/purchase-refunds.sql.
-- Idempotent : rejouable sans effet de bord.
-- =====================================================================

-- 1. Table ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.coach_payouts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coach_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  amount_cents  integer NOT NULL CONSTRAINT coach_payouts_amount_nonzero CHECK (amount_cents <> 0),
  paid_on       date NOT NULL,
  reference     text NOT NULL CONSTRAINT coach_payouts_reference_length CHECK (char_length(reference) BETWEEN 1 AND 140),
  created_by    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  voided_at     timestamptz,
  voided_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  void_reason   text CONSTRAINT coach_payouts_void_reason_length CHECK (char_length(void_reason) <= 300),
  CONSTRAINT coach_payouts_void_has_reason CHECK (voided_at IS NULL OR void_reason IS NOT NULL)
);

COMMENT ON TABLE public.coach_payouts IS
  'Registre des virements manuels aux coachs (F3). Jamais de DELETE : annuler via voided_at + void_reason.';

-- Rejeu sur une table créée par une version antérieure de ce script.
ALTER TABLE public.coach_payouts ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.coach_payouts DROP CONSTRAINT IF EXISTS coach_payouts_amount_positive;
ALTER TABLE public.coach_payouts DROP CONSTRAINT IF EXISTS coach_payouts_amount_nonzero;
-- Montant signé : négatif = « virement négatif » (argent rendu, correction), voir lib/payouts.ts.
ALTER TABLE public.coach_payouts ADD CONSTRAINT coach_payouts_amount_nonzero CHECK (amount_cents <> 0);
ALTER TABLE public.coach_payouts DROP CONSTRAINT IF EXISTS coach_payouts_created_by_fkey;
ALTER TABLE public.coach_payouts ADD CONSTRAINT coach_payouts_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- 2. Index ----------------------------------------------------------------
CREATE INDEX IF NOT EXISTS coach_payouts_coach_paid_on_idx
  ON public.coach_payouts (coach_id, paid_on DESC)
  WHERE voided_at IS NULL;

-- Anti double saisie : une même référence active une seule fois par coach (409 côté API).
CREATE UNIQUE INDEX IF NOT EXISTS coach_payouts_ref_uniq
  ON public.coach_payouts (coach_id, reference)
  WHERE voided_at IS NULL;

-- 3. RLS : lecture seule pour le coach concerné et l'admin ---------------
ALTER TABLE public.coach_payouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payouts_select" ON public.coach_payouts;
CREATE POLICY "payouts_select" ON public.coach_payouts FOR SELECT
  TO authenticated
  USING (
    coach_id = (select auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (select auth.uid()) AND p.role = 'admin'
    )
  );

-- Aucune écriture hors service role, même si une policy était ajoutée par erreur.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.coach_payouts FROM anon, authenticated;

-- 4. Contrôle ---------------------------------------------------------------
-- Attendu : rls_active = true ; une policy payouts_select (SELECT) ;
-- deux index (coach_payouts_coach_paid_on_idx, coach_payouts_ref_uniq) ;
-- aucune ligne dans la 3e requête (pas de droit d'écriture pour anon/authenticated).
SELECT relname, relrowsecurity AS rls_active
FROM pg_class
WHERE oid = 'public.coach_payouts'::regclass;

SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'coach_payouts';

SELECT indexname FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'coach_payouts' AND indexname <> 'coach_payouts_pkey';

SELECT grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND table_name = 'coach_payouts'
  AND grantee IN ('anon', 'authenticated')
  AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE');
