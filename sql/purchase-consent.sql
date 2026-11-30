-- =====================================================================
-- OnlyPok — L3 : accord aux CGV recueilli au paiement (2026-11-30)
-- =====================================================================
-- Stripe Checkout fait cocher les CGV (consent_collection). Pour une
-- formation ou une vidéo, la case vaut aussi demande d'accès immédiat et
-- renonciation au droit de rétractation (C. consom. art. L221-28 13°).
-- lib/purchases.ts conserve l'accord sur la ligne de l'achat :
--   terms_accepted_at : date de l'accord (premier enregistrement du paiement)
--   terms_version     : version des CGV acceptée (CGV_VERSION, lib/constants.ts)
-- NULL = achat antérieur à L3 ou accord non recueilli.
--
-- Ordre : après sql/formation-purchases-ledger.sql (colonne stripe_session_id,
-- par laquelle l'accord est rattaché à l'achat). Le code fonctionne avant ce
-- script : l'achat est enregistré, l'accord ne l'est pas (log
-- « terms_accepted_at absente »).
-- Idempotent : rejouable sans effet de bord.
-- =====================================================================

ALTER TABLE public.formation_purchases
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS terms_version     text;

COMMENT ON COLUMN public.formation_purchases.terms_accepted_at IS
  'L3 : accord aux CGV coché dans Stripe Checkout (contenu : renonciation à la rétractation). NULL = non recueilli.';
COMMENT ON COLUMN public.formation_purchases.terms_version IS
  'L3 : version des CGV acceptée (CGV_VERSION au moment du paiement).';

-- Contrôle ------------------------------------------------------------
-- Attendu : 2 lignes (terms_accepted_at timestamptz, terms_version text).
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'formation_purchases'
  AND column_name IN ('terms_accepted_at', 'terms_version')
ORDER BY column_name;

-- Après un premier paiement : accords conservés par version.
SELECT terms_version, count(*) AS achats, max(terms_accepted_at) AS dernier_accord
FROM public.formation_purchases
WHERE terms_accepted_at IS NOT NULL
GROUP BY terms_version;
