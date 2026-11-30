-- =====================================================================
-- OnlyPok — V2 « Ne plus exposer le lien des vidéos payantes » (2026-11-30)
-- À exécuter par Edgar dans Supabase > SQL Editor > Run, APRÈS
-- sql/video-hosting.sql et APRÈS le déploiement du code V2. Idempotent,
-- tout-ou-rien (transaction), verrous brefs (lock_timeout 5 s).
--
-- POURQUOI
--   La RLS filtre des LIGNES, pas des colonnes : une formation publiée est
--   lisible de tous (formations_select), donc formations.video_url aussi, y
--   compris celui d'une vidéo payante (clé anon + /rest/v1/formations). Les
--   policies de video-hosting.sql protègent formation_videos, pas cette
--   colonne. Retirer le droit SELECT sur la colonne casserait tous les
--   select('*') de formations (marketplace, fiches, espace coach) : on vide
--   donc la colonne pour le payant, la table protégée devient la seule
--   source du lien.
--
-- CE QUE ÇA FAIT
--   1. Copie le lien de chaque formation « video » PAYANTE dans
--      formation_videos (formations.video_url fait foi : c'est lui que les
--      pages élève lisaient jusqu'ici ; une ligne d'upload n'est pas touchée).
--   2. Vide formations.video_url de ces formations (seulement si la copie est
--      identique : aucun lien perdu).
--   3. Trigger formations_hide_paid_video_url : toute écriture future d'un
--      lien payant (coach, admin, changement de prix ou de type) est recopiée
--      dans formation_videos puis effacée de formations.
--   Les formations GRATUITES gardent leur lien en clair (lecture libre voulue,
--   bouton « lecture » des cartes du catalogue).
--
-- CODE : app/(student)/formations/[id] et l'espace coach lisent le lien via
-- lib/video-columns.ts readFormationVideoUrl (formation_videos d'abord, repli
-- sur formations.video_url) : ils marchent avant et après ce script.
--
-- LIMITE CONNUE : une formation payante qui devient gratuite garde son lien
-- dans formation_videos seulement (lisible de tous via la RLS, fiche OK) ;
-- le bouton « lecture » des cartes du catalogue n'apparaît qu'au prochain
-- enregistrement du lien par le coach.
--
-- RETOUR ARRIÈRE : bloc commenté en fin de fichier.
-- =====================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('public.formation_videos') IS NULL THEN
    RAISE EXCEPTION 'formation_videos absente : lancer sql/video-hosting.sql d''abord';
  END IF;
END $$;

-- 1. Copie (formations.video_url fait foi ; jamais sur une ligne d'upload).
INSERT INTO public.formation_videos (formation_id, video_url, video_provider, video_asset_id)
SELECT f.id,
       btrim(f.video_url),
       public.video_provider_from_url(f.video_url),
       public.video_asset_id_from_url(f.video_url)
FROM public.formations f
WHERE f.content_type = 'video'
  AND COALESCE(f.price, 0) > 0
  AND NULLIF(btrim(f.video_url), '') IS NOT NULL
ON CONFLICT (formation_id) DO UPDATE
  SET video_url              = EXCLUDED.video_url,
      video_provider         = EXCLUDED.video_provider,
      video_asset_id         = EXCLUDED.video_asset_id,
      video_storage          = NULL,
      video_status           = 'ready',
      video_duration_seconds = NULL,
      video_meta             = '{}'::jsonb
  WHERE formation_videos.video_provider IS DISTINCT FROM 'upload';

-- 2. Vidage, seulement là où la copie protégée est identique.
UPDATE public.formations f
SET video_url = NULL
FROM public.formation_videos fv
WHERE fv.formation_id = f.id
  AND f.content_type = 'video'
  AND COALESCE(f.price, 0) > 0
  AND NULLIF(btrim(f.video_url), '') IS NOT NULL
  AND fv.video_url = btrim(f.video_url);

-- 3. Trigger : un lien payant écrit dans formations part dans formation_videos.
--    AFTER (et non BEFORE) : à l'INSERT, la formation doit exister pour la clé
--    étrangère de formation_videos. Le second UPDATE relance le trigger, dont
--    la clause WHEN est alors fausse (video_url NULL) : pas de boucle.
--    SECURITY DEFINER : un admin (non propriétaire) n'a pas de policy
--    d'écriture sur formation_videos ; seul le lien de la ligne écrite est
--    recopié, par quelqu'un que la RLS de formations a déjà laissé écrire.
CREATE OR REPLACE FUNCTION public.formations_hide_paid_video_url()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.formation_videos (formation_id, video_url, video_provider, video_asset_id,
                                       video_storage, video_status, video_duration_seconds, video_meta)
  VALUES (NEW.id, btrim(NEW.video_url),
          public.video_provider_from_url(NEW.video_url),
          public.video_asset_id_from_url(NEW.video_url),
          NULL, 'ready', NULL, '{}'::jsonb)
  ON CONFLICT (formation_id) DO UPDATE
    SET video_url              = EXCLUDED.video_url,
        video_provider         = EXCLUDED.video_provider,
        video_asset_id         = EXCLUDED.video_asset_id,
        video_storage          = NULL,
        video_status           = 'ready',
        video_duration_seconds = NULL,
        video_meta             = '{}'::jsonb
    WHERE public.formation_videos.video_provider IS DISTINCT FROM 'upload';
  -- Ligne d'upload (V4) : le lien n'est pas recopié mais reste effacé de
  -- formations (jamais exposé en clair pour du payant).
  UPDATE public.formations SET video_url = NULL WHERE id = NEW.id;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.formations_hide_paid_video_url() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_formations_hide_paid_video_url ON public.formations;
CREATE TRIGGER trg_formations_hide_paid_video_url
  AFTER INSERT OR UPDATE OF video_url, price, content_type ON public.formations
  FOR EACH ROW
  WHEN (NEW.content_type = 'video'
        AND COALESCE(NEW.price, 0) > 0
        AND NULLIF(btrim(NEW.video_url), '') IS NOT NULL)
  EXECUTE FUNCTION public.formations_hide_paid_video_url();

COMMENT ON COLUMN public.formations.video_url IS
  'Lien en clair des seules formations « video » GRATUITES. Payant : NULL, lien dans public.formation_videos (RLS), vidé par trg_formations_hide_paid_video_url (sql/video-url-hide.sql).';

COMMIT;

NOTIFY pgrst, 'reload schema';


-- ---------------------------------------------------------------------
-- CONTRÔLE 1 (lancer seul). Attendu : liens_payants_exposes = 0 (tout
-- contenu payant, quel que soit son type), payantes_sans_lien_protege = 0
-- (sinon : formation « video » payante sans vidéo, à vérifier à la main ; les
-- uploads sont exclus), trigger_present = true.
-- ---------------------------------------------------------------------
SELECT
  (SELECT count(*) FROM public.formations
    WHERE COALESCE(price, 0) > 0
      AND NULLIF(btrim(video_url), '') IS NOT NULL)                              AS liens_payants_exposes,
  (SELECT count(*) FROM public.formations f
    LEFT JOIN public.formation_videos fv ON fv.formation_id = f.id
    WHERE f.content_type = 'video' AND COALESCE(f.price, 0) > 0
      AND fv.video_provider IS DISTINCT FROM 'upload'
      AND NULLIF(btrim(fv.video_url), '') IS NULL)                              AS payantes_sans_lien_protege,
  EXISTS (SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_formations_hide_paid_video_url'
      AND tgrelid = 'public.formations'::regclass)                              AS trigger_present;


-- ---------------------------------------------------------------------
-- CONTRÔLE 2 (lancer seul) — lecture directe en anon, sous la RLS.
-- Attendu : lignes_vues_par_anon = formations_gratuites_publiees_avec_video
-- (anon ne voit que la vidéo des formations gratuites ; un brouillon gratuit
-- est invisible). ROLLBACK : rien n'est modifié.
-- ---------------------------------------------------------------------
-- BEGIN;
-- SELECT count(*) AS formations_gratuites_publiees_avec_video
-- FROM public.formation_videos fv JOIN public.formations f ON f.id = fv.formation_id
-- WHERE COALESCE(f.price, 0) = 0 AND f.published;
-- SET LOCAL ROLE anon;
-- SELECT count(*) AS lignes_vues_par_anon FROM public.formation_videos;
-- ROLLBACK;
-- (L'éditeur Supabase n'affiche que le dernier résultat : lancer le bloc tel
-- quel pour lignes_vues_par_anon, puis le premier SELECT seul pour la référence.)

-- ---------------------------------------------------------------------
-- RETOUR ARRIÈRE (ne pas lancer sauf besoin) : remet le lien en clair.
-- ---------------------------------------------------------------------
-- BEGIN;
-- DROP TRIGGER IF EXISTS trg_formations_hide_paid_video_url ON public.formations;
-- DROP FUNCTION IF EXISTS public.formations_hide_paid_video_url();
-- UPDATE public.formations f SET video_url = fv.video_url
-- FROM public.formation_videos fv
-- WHERE fv.formation_id = f.id AND f.content_type = 'video' AND f.video_url IS NULL;
-- COMMIT;
