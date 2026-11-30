-- =====================================================================
-- OnlyPok — Expiration à 48 h des demandes de coaching (R2, 2026-11-30)
-- À exécuter dans Supabase > SQL Editor. Idempotent. Tout-ou-rien.
--
-- CE QUE ÇA AJOUTE
--   - bookings.requested_at : l'heure où la séance est passée en
--     'pending_coach_approval' (demande au coach). created_at ne convient pas :
--     il date l'achat, et confirm-slot met en attente des séances achetées
--     des jours plus tôt (pack, créneau choisi après coup).
--   - un trigger qui la remplit seul, à l'insertion en attente (checkout) et au
--     passage paid_pending_schedule -> pending_coach_approval (confirm-slot).
--     Un retour en attente après un remboursement échoué ne relance pas le délai.
--   - les demandes déjà en attente partent de maintenant : 48 h laissées au
--     coach, pas de remboursement en masse au premier passage.
--   Pas de contrainte CHECK sur bookings.status : le statut 'expired' n'a pas
--   besoin de migration.
--
-- /api/cron/expire-requests n'expire RIEN tant que cette colonne n'existe pas
-- (la lecture échoue, la route répond 500).
--
-- RETOUR ARRIÈRE :
--   DROP TRIGGER IF EXISTS bookings_set_requested_at ON public.bookings;
--   DROP FUNCTION IF EXISTS public.bookings_set_requested_at();
--   ALTER TABLE public.bookings DROP COLUMN IF EXISTS requested_at;
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS requested_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.bookings_set_requested_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.status = 'pending_coach_approval' AND (
       TG_OP = 'INSERT'
       OR OLD.status IS DISTINCT FROM 'pending_coach_approval' AND OLD.status IS DISTINCT FROM 'declined_by_coach' AND OLD.status IS DISTINCT FROM 'expired'
     ) THEN
    NEW.requested_at := now();
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS bookings_set_requested_at ON public.bookings;
CREATE TRIGGER bookings_set_requested_at
  BEFORE INSERT OR UPDATE OF status ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_set_requested_at();

UPDATE public.bookings SET requested_at = now()
WHERE status = 'pending_coach_approval' AND requested_at IS NULL;

-- La tâche horaire ne lit que les demandes en attente : index partiel, petit.
CREATE INDEX IF NOT EXISTS bookings_request_pending_idx
  ON public.bookings (requested_at)
  WHERE status = 'pending_coach_approval';

COMMIT;

-- Vérification : 1 ligne, puis 0 demande en attente sans date
SELECT column_name, data_type FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'requested_at';
SELECT count(*) FROM public.bookings WHERE status = 'pending_coach_approval' AND requested_at IS NULL;
