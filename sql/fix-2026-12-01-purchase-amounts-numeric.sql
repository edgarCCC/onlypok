-- DÉJÀ APPLIQUÉ en base le 01/12/2026 (connecteur Supabase).
-- formation_purchases.amount / amount_paid / net_amount / platform_fee_pct
-- existaient en integer avant formation-purchases-ledger.sql (ADD COLUMN IF NOT
-- EXISTS n'a donc pas changé leur type) : tout achat dont le net a des centimes
-- (8 € - 15 % = 6,80 €) échouait à l'insert (webhook ET page de retour), l'achat
-- n'était pas enregistré. Passage en numeric (élargissement, sans perte).
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.formation_purchases
  ALTER COLUMN amount_paid TYPE numeric USING amount_paid::numeric,
  ALTER COLUMN net_amount TYPE numeric USING net_amount::numeric,
  ALTER COLUMN platform_fee_pct TYPE numeric USING platform_fee_pct::numeric,
  ALTER COLUMN amount TYPE numeric USING amount::numeric;
COMMIT;
NOTIFY pgrst, 'reload schema';
