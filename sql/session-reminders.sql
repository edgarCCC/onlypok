-- =====================================================================
-- OnlyPok — Rappels de séance (2026-11-12)
-- À exécuter dans Supabase > SQL Editor. Idempotent. Tout-ou-rien.
--
-- CE QUE ÇA AJOUTE
--   - bookings.reminder_sent_at : l'heure où le rappel de la veille est parti.
--     La tâche quotidienne /api/cron/session-reminders s'en sert pour ne
--     jamais envoyer deux fois le même rappel. Elle n'envoie RIEN tant que
--     cette colonne n'existe pas.
--
-- SANS RISQUE POUR LE CODE DÉJÀ EN LIGNE : colonne nullable, ignorée par
-- l'ancien code.
--
-- RETOUR ARRIÈRE :
--   ALTER TABLE public.bookings DROP COLUMN IF EXISTS reminder_sent_at;
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;

-- La tâche ne lit que les séances planifiées sans rappel : index partiel, petit.
CREATE INDEX IF NOT EXISTS bookings_reminder_due_idx
  ON public.bookings (scheduled_at)
  WHERE status = 'scheduled' AND reminder_sent_at IS NULL;

COMMIT;

-- Vérification : 1 ligne
SELECT column_name, data_type FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'reminder_sent_at';
