-- =====================================================================
-- DÉJÀ APPLIQUÉ en base le 01/12/2026 (via le connecteur Supabase, accord
-- d'Edgar), suite aux contrôles du BLOC 8 de security-hardening-2026-11.sql.
-- Idempotent : peut être rejoué sans effet de bord.
-- =====================================================================

-- 1. CRITIQUE (8.2) : handle_new_user recopiait raw_user_meta_data->>'role'.
--    Ce champ est fourni par le client à l'inscription (signUp options.data) et
--    la fonction, SECURITY DEFINER, contournait protect_privileged_profile_columns :
--    n'importe qui pouvait s'inscrire admin. Le code n'envoie que 'student'.
BEGIN;
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
begin
  -- Rôle jamais lu depuis raw_user_meta_data (modifiable par le client à l'inscription).
  insert into public.profiles (id, email, username, role, xp)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
          'student', 0)
  on conflict (id) do nothing;
  return new;
end;
$function$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
COMMIT;

-- 2. HAUT (8.3) : messages.
--    « Envoyer un message » ne testait que sender_id : on pouvait écrire dans
--    une conversation dont on n'est pas participant. messages_insert_own suffit.
--    messages_update_read permettait de réécrire content : seul read reste modifiable.
BEGIN;
DROP POLICY IF EXISTS "Envoyer un message" ON public.messages;
REVOKE UPDATE ON public.messages FROM anon, authenticated;
GRANT UPDATE (read) ON public.messages TO authenticated;
COMMIT;

-- Contrôle : 0 ligne attendue pour la 1re, false pour la 2e.
SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'messages' AND policyname = 'Envoyer un message';
SELECT pg_get_functiondef('public.handle_new_user'::regproc) ILIKE '%raw_user_meta_data->>''role''%' AS lit_encore_role;
