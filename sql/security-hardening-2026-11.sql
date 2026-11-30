-- =====================================================================
-- OnlyPok — Q9-SQL : durcissement de sécurité avant lancement (2026-11-30)
-- Sources : .claude/finalisation/AUDIT-SECURITE-2026-11-30-code.md (C1, H1, M2)
--           .claude/finalisation/AUDIT-SECURITE-2026-11-30-base.md (H1, H2, H3, M3, V1-V4)
-- À exécuter par Edgar dans Supabase > SQL Editor. Idempotent : chaque bloc
-- peut être relancé sans effet de bord.
--
-- MODE D'EMPLOI
--   Lancer les blocs UN PAR UN (sélectionner le bloc, puis « Run ») : le SQL
--   Editor n'affiche que le résultat de la dernière requête, et chaque bloc
--   finit par une requête de contrôle dont il faut lire le résultat.
--   Chaque bloc d'écriture est une transaction (tout ou rien, lock_timeout 5 s).
--
-- ORDRE D'EXÉCUTION
--   0. BLOC 8 (lecture seule) EN PREMIER, et renvoyer les résultats.
--      V1 (exec_sql) et V2 (trigger auth.users) peuvent être CRITIQUES :
--      les traiter avant tout le reste, y compris avant ce script.
--   1. BLOCS 1 puis 2 (C1, index unique bookings.stripe_session_id) : dès
--      que possible, indépendants du reste. Compatibles avec le code déjà en
--      ligne (lib/bookings.ts traite déjà 23505 par « continue »), donc AVANT
--      ou APRÈS le déploiement du code, au choix.
--   2. BLOC 3 (H1 code, formation_purchases.content_type) : prérequis
--      sql/formation-purchases-ledger.sql (colonne stripe_session_id). Peut
--      passer avant ou après le code H1 (lib/purchases.ts retombe sur une
--      écriture sans la colonne tant qu'elle n'existe pas). S'il passe AVANT
--      le déploiement : le RELANCER après, pour remplir les achats faits
--      entre-temps (il ne touche que les lignes encore à NULL).
--   3. BLOC 4 (H1 base, suppression bloquée) : à tout moment. Avant le code
--      qui traduit 'formation_has_sales', le bouton Supprimer affiche une
--      erreur générique, mais plus aucune vente n'est effacée.
--   4. BLOC 5 (H2, preuves) : à tout moment.
--   5. BLOC 6 (H3, avis) : APRÈS sql/purchase-refunds.sql (refunded_at) et
--      sql/reviews-legit-cases.sql (§9, étapes 3 et 4).
--   6. BLOC 7 (Storage) : APRÈS avoir lu le résultat du BLOC 8 (V4) : une
--      policy permissive déjà en base l'emporte sur celles-ci (les policies
--      s'additionnent), il faut alors la supprimer.
--   Place dans BACKLOG.md §9 : étape 11, après les étapes 1 à 10, sauf les
--   blocs 1-2 et 8 qui passent tout de suite.
--
-- NE JAMAIS RELANCER ENSUITE sans relancer ce fichier derrière :
--   sql/security-rls.sql        (remet l'ancienne protect_proof_validation)
--   sql/security-rls-reviews.sql (remet l'ancienne reviews_update_own)
--   app/api/migrate/security-rls (copie de security-rls.sql)
-- =====================================================================


-- =====================================================================
-- BLOC 1 — C1 : CONTRÔLE DES DOUBLONS DE stripe_session_id (lecture seule)
-- À lancer SEUL. Attendu : 0 ligne.
--
-- S'il y a des lignes : chaque ligne = un paiement Stripe qui a créé
-- plusieurs séances avec le même stripe_session_id (course verify-session /
-- webhook). La plus ancienne est la séance légitime ; les autres sont des
-- séances en trop, non payées. Ne pas supprimer à l'aveugle :
--   - séance en trop encore 'paid_pending_schedule' (jamais planifiée) :
--       la passer en 'cancelled' après avoir prévenu l'élève ;
--   - séance en trop déjà planifiée ou jouée : garder la ligne (historique,
--       reversement du coach) et la renommer pour libérer la clé :
--       UPDATE public.bookings
--          SET stripe_session_id = stripe_session_id || 'dup:' || id
--        WHERE id = '<id de la séance en trop>';
--     Pas de suffixe « _N » : lib/payouts-load.ts rattache « <session>_N » à
--     la vente (replace(/_\d+$/)) ; « dup:<id> » n'y correspond pas, la
--     séance en trop sort donc du partage du reversement. Elle reste comptée
--     par l'idempotence de lib/bookings.ts (LIKE '<session>_%', où « _ » est
--     un joker d'un caractère), qui ne recréera donc rien.
--   - recalculer ensuite le reversement du coach concerné (lib/payouts.ts
--     divise le montant par le nombre de séances).
-- =====================================================================
SELECT
  stripe_session_id,
  count(*)                                  AS nb,
  array_agg(id         ORDER BY created_at) AS booking_ids,
  array_agg(status     ORDER BY created_at) AS statuts,
  array_agg(student_id ORDER BY created_at) AS student_ids,
  min(created_at)                           AS premiere_creation
FROM public.bookings
WHERE stripe_session_id IS NOT NULL
GROUP BY stripe_session_id
HAVING count(*) > 1
ORDER BY premiere_creation;


-- =====================================================================
-- BLOC 2 — C1 : INDEX UNIQUE PARTIEL bookings(stripe_session_id)
--
-- NOM : bookings_stripe_session_uniq. lib/bookings.ts (isSlotConflictError)
-- reconnaît l'index des créneaux en cherchant 'bookings_coach_slot_active_uniq'
-- dans le message 23505 ; ce nom-ci ne contient pas cette chaîne, donc un
-- doublon de paiement tombe dans le « if (code === '23505') continue » : la
-- séance n'est pas recréée. Si les deux index sont violés en même temps
-- (rejeu concurrent sur un créneau), le repli « créneau pris » réessaie sans
-- créneau, heurte cet index et finit lui aussi dans le continue.
--
-- Pas de CONCURRENTLY : interdit dans une transaction et dans un script
-- multi-requêtes du SQL Editor. bookings est petite : verrou d'écriture bref.
-- La garde refuse de poser l'index s'il reste des doublons (voir BLOC 1).
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  dups text;
BEGIN
  SELECT string_agg(format('%s (%s séances)', stripe_session_id, nb), E'\n')
    INTO dups
  FROM (
    SELECT stripe_session_id, count(*) AS nb
    FROM public.bookings
    WHERE stripe_session_id IS NOT NULL
    GROUP BY stripe_session_id
    HAVING count(*) > 1
  ) d;
  IF dups IS NOT NULL THEN
    RAISE EXCEPTION E'Doublons de stripe_session_id à traiter avant l''index (voir BLOC 1) :\n%', dups;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_stripe_session_uniq
  ON public.bookings (stripe_session_id)
  WHERE stripe_session_id IS NOT NULL;

COMMIT;

-- Contrôle : 1 ligne, indexdef avec « UNIQUE » et « WHERE (stripe_session_id IS NOT NULL) »
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'bookings'
  AND indexname = 'bookings_stripe_session_uniq';
-- Retour arrière : DROP INDEX IF EXISTS public.bookings_stripe_session_uniq;


-- =====================================================================
-- BLOC 3 — H1 (code) : formation_purchases.content_type, type figé à l'achat
--
-- Le coach peut changer formations.content_type après la vente ; les
-- reversements (lib/payouts-load.ts) doivent lire le type au moment de
-- l'achat. Colonne nullable, sans défaut ni CHECK : une valeur inattendue
-- venant des métadonnées Stripe ne doit jamais faire échouer l'enregistrement
-- d'un paiement (le webhook répondrait 500 et l'achat serait perdu).
--
-- Remplissage des lignes existantes :
--   - 'coaching' si une réservation porte le même stripe_session_id (preuve
--     que la vente était un coaching, même si le coach a changé le type
--     depuis) ;
--   - sinon formations.content_type, 'formation' s'il est NULL (défaut de
--     la colonne d'origine).
-- Ne touche que les lignes à NULL : relançable après le déploiement du code.
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'formation_purchases'
      AND column_name = 'stripe_session_id'
  ) THEN
    RAISE EXCEPTION 'formation_purchases.stripe_session_id absente : lancer d''abord sql/formation-purchases-ledger.sql';
  END IF;
END $$;

ALTER TABLE public.formation_purchases
  ADD COLUMN IF NOT EXISTS content_type text;

COMMENT ON COLUMN public.formation_purchases.content_type IS
  'Type du contenu au moment de l''achat (formation, video, coaching). Fait foi pour les reversements ; formations.content_type peut changer après la vente.';

UPDATE public.formation_purchases fp
   SET content_type = CASE
         WHEN fp.stripe_session_id IS NOT NULL AND EXISTS (
           SELECT 1 FROM public.bookings b
           WHERE b.stripe_session_id = fp.stripe_session_id
         ) THEN 'coaching'
         ELSE COALESCE(f.content_type, 'formation')
       END
  FROM public.formations f
 WHERE f.id = fp.formation_id
   AND fp.content_type IS NULL;

COMMIT;

-- Contrôle : répartition par type, et ventes dont le type figé diffère du
-- type actuel du contenu. « sans_type » doit valoir 0 (sinon : achats sans
-- formation_id, à examiner). Toute ligne « type_change » = un contenu dont
-- le type a changé après la vente : vérifier le coach concerné avant le
-- prochain reversement.
SELECT
  fp.content_type                                   AS type_fige,
  f.content_type                                    AS type_actuel,
  count(*)                                          AS nb,
  count(*) FILTER (WHERE fp.content_type IS NULL)   AS sans_type,
  count(*) FILTER (WHERE fp.content_type IS DISTINCT FROM COALESCE(f.content_type, 'formation')) AS type_change
FROM public.formation_purchases fp
LEFT JOIN public.formations f ON f.id = fp.formation_id
GROUP BY 1, 2
ORDER BY 1, 2;
-- Retour arrière : ALTER TABLE public.formation_purchases DROP COLUMN IF EXISTS content_type;
--   (seulement si le code H1 n'est pas déployé : il lit cette colonne)


-- =====================================================================
-- BLOC 4 — H1 (base) : un contenu vendu ne peut plus être supprimé
--
-- CHOIX : un trigger BEFORE DELETE sur formations, plutôt que de passer les
-- clés étrangères en ON DELETE RESTRICT.
--   - Message exploitable : l'erreur vaut exactement 'formation_has_sales'
--     (error.message côté supabase-js). Un RESTRICT renverrait un 23503
--     générique, nommé d'après la contrainte.
--   - Moins intrusif : pas de réécriture de deux clés étrangères dont le
--     nom en production n'est pas versionné (verrou ACCESS EXCLUSIVE sur
--     formation_purchases et bookings, revalidation). Retrait immédiat :
--     DROP TRIGGER.
--   - Plus sûr qu'une condition dans la policy DELETE : la policy ferait
--     échouer la suppression EN SILENCE (0 ligne supprimée, pas d'erreur),
--     et ne couvrirait pas les suppressions en cascade.
--   Le trigger vaut pour TOUT le monde, service role compris : supprimer
--   une vente est une décision manuelle (désactiver le trigger le temps de
--   l'opération). Conséquence voulue : supprimer le compte auth d'un coach
--   qui a des ventes échoue aussi (formations.coach_id en cascade).
--
-- NOTE RGPD (non implémentée, décision d'Edgar) : une demande d'effacement
-- d'un coach qui a des ventes est donc refusée par la base. La sortie prévue
-- est une ANONYMISATION par le service role : profil vidé (pseudo, photo,
-- bio, coordonnées, IBAN), contenus dépubliés, compte auth banni, ventes et
-- réservations conservées. Justification : obligation de conservation des
-- pièces comptables pendant 10 ans (art. L123-22 C. com.), exception au
-- droit à l'effacement prévue par l'art. 17.3.b du RGPD. Script à écrire.
--
-- « Ventes » = toute ligne formation_purchases (remboursées comprises : le
-- registre Stripe et la preuve de consentement doivent rester) et toute
-- réservation, quel que soit son statut.
--
-- SECURITY DEFINER : la lecture des ventes ne doit pas dépendre de ce que la
-- RLS laisse voir au coach. Sinon un EXISTS faux laisserait la cascade
-- (qui, elle, ignore la RLS) effacer les ventes. search_path vide, EXECUTE
-- retiré : la fonction ne sert qu'au trigger.
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Clé étrangère non indexée : sert le trigger et les cascades.
CREATE INDEX IF NOT EXISTS bookings_formation_idx
  ON public.bookings (formation_id);

CREATE OR REPLACE FUNCTION public.prevent_formation_delete_with_sales()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.formation_purchases fp WHERE fp.formation_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.formation_id = OLD.id) THEN
    RAISE EXCEPTION 'formation_has_sales'
      USING ERRCODE = 'P0001',
            DETAIL  = format('Le contenu %s a des achats ou des réservations.', OLD.id),
            HINT    = 'Dépublier le contenu au lieu de le supprimer.';
  END IF;
  RETURN OLD;
END $$;

REVOKE ALL ON FUNCTION public.prevent_formation_delete_with_sales() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_prevent_formation_delete_with_sales ON public.formations;
CREATE TRIGGER trg_prevent_formation_delete_with_sales
  BEFORE DELETE ON public.formations
  FOR EACH ROW EXECUTE FUNCTION public.prevent_formation_delete_with_sales();

COMMIT;

-- Contrôle : 1 ligne, tgenabled = 'O'.
-- Test manuel (facultatif, annulé par ROLLBACK) :
--   BEGIN; DELETE FROM public.formations WHERE id = (SELECT formation_id FROM public.formation_purchases LIMIT 1); ROLLBACK;
--   => ERREUR « formation_has_sales »
SELECT tgname, tgenabled, tgfoid::regproc AS fonction
FROM pg_trigger
WHERE tgrelid = 'public.formations'::regclass
  AND tgname = 'trg_prevent_formation_delete_with_sales';
-- Retour arrière :
--   DROP TRIGGER IF EXISTS trg_prevent_formation_delete_with_sales ON public.formations;
--   DROP FUNCTION IF EXISTS public.prevent_formation_delete_with_sales();


-- =====================================================================
-- BLOC 5 — H2 : preuves de gains, le contenu validé est verrouillé
--
-- Complète protect_proof_validation (sql/security-rls.sql:251-269).
-- CHOIX, colonne par colonne, pour un client (hors service role) :
--   - url, coach_id, created_at : modification REFUSÉE, quel que soit le
--     statut. L'image est la preuve ; l'interface ne les modifie jamais
--     (parts.tsx n'envoie que category et caption), refuser ne casse rien.
--   - validation_status, reviewed_at, rejection_reason : REFUSÉE (inchangé).
--   - caption, category d'une preuve APPROUVÉE : acceptée, mais la preuve
--     REPASSE EN ATTENTE (le texte et la catégorie s'affichent à côté du
--     badge « vérifié », ils font partie de ce que l'admin a validé). Un
--     refus bloquerait toute correction de légende ; la remise en attente
--     garde l'édition possible sans laisser un texte non relu sous le badge.
--     L'interface doit le signaler (« la preuve repasse en validation »).
--   - order_index : libre (ordre d'affichage seulement).
-- AJOUT hors rapport : l'INSERT client n'était pas protégé (trigger UPDATE
-- seulement, policy INSERT = auth.uid() = coach_id) : un coach pouvait
-- insérer directement une preuve 'approved'. Le trigger couvre désormais
-- l'INSERT et force 'pending' (l'interface envoie déjà 'pending').
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.protect_proof_validation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('service_role', 'supabase_admin', 'postgres') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.validation_status := 'pending';
    NEW.reviewed_at       := NULL;
    NEW.rejection_reason  := NULL;
    RETURN NEW;
  END IF;

  IF NEW.validation_status IS DISTINCT FROM OLD.validation_status
     OR NEW.reviewed_at      IS DISTINCT FROM OLD.reviewed_at
     OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason THEN
    RAISE EXCEPTION 'La validation d''une preuve ne peut être modifiée que par un administrateur'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.url        IS DISTINCT FROM OLD.url
     OR NEW.coach_id   IS DISTINCT FROM OLD.coach_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'proof_locked'
      USING ERRCODE = 'insufficient_privilege',
            HINT    = 'Supprimer la preuve et en envoyer une nouvelle.';
  END IF;

  IF OLD.validation_status = 'approved'
     AND (NEW.caption  IS DISTINCT FROM OLD.caption
       OR NEW.category IS DISTINCT FROM OLD.category) THEN
    NEW.validation_status := 'pending';
    NEW.reviewed_at       := NULL;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_protect_proof_validation ON public.coach_proofs;
CREATE TRIGGER trg_protect_proof_validation
  BEFORE INSERT OR UPDATE ON public.coach_proofs
  FOR EACH ROW EXECUTE FUNCTION public.protect_proof_validation();

COMMIT;

-- Contrôle : 1 ligne ; la définition contient « BEFORE INSERT OR UPDATE ».
SELECT tgname, tgenabled, pg_get_triggerdef(oid) AS definition
FROM pg_trigger
WHERE tgrelid = 'public.coach_proofs'::regclass
  AND tgname = 'trg_protect_proof_validation';
-- Retour arrière : relancer la section coach_proofs de sql/security-rls.sql.


-- =====================================================================
-- BLOC 6 — H3 : un avis ne se modifie que sur rating / comment
--
-- Une policy (WITH CHECK) ne voit que la ligne NOUVELLE : elle ne peut pas
-- dire quelle colonne a changé. Donc :
--   a) reviews_update_own recréée : la ligne modifiée doit rester éligible
--      aux mêmes conditions que l'INSERT de sql/reviews-legit-cases.sql
--      (content_type non NULL, élève ≠ coach, achat non remboursé, séance
--      terminée ou passée, contenu gratuit consulté) ;
--   b) trigger reviews_update_guard : un client ne peut changer que rating,
--      comment et category_ratings (le détail par critère dont rating est la
--      moyenne, à garder cohérent). content_type, coach_id, formation_id,
--      student_id, created_at, id et tout futur champ sont figés (liste
--      blanche, comparaison de la ligne entière). coach_reply reste couvert
--      par trg_protect_review_reply.
-- Aucune interface ne modifie un avis côté élève aujourd'hui : rien ne casse.
-- Effet voulu : les anciens avis à content_type NULL ou sans formation_id
-- ne sont plus modifiables par leur auteur.
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

DROP POLICY IF EXISTS "reviews_update_own" ON public.reviews;
CREATE POLICY "reviews_update_own" ON public.reviews
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = student_id)
  WITH CHECK (
    (SELECT auth.uid()) = student_id
    AND content_type IS NOT NULL
    AND student_id <> coach_id
    AND (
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
      (
        content_type <> 'coaching'
        AND formation_id IS NOT NULL
        AND (
          EXISTS (
            SELECT 1 FROM public.formation_purchases fp
            JOIN public.formations f ON f.id = fp.formation_id
            WHERE fp.user_id      = (SELECT auth.uid())
              AND fp.formation_id = reviews.formation_id
              AND fp.refunded_at IS NULL
              AND f.coach_id      = reviews.coach_id
              AND COALESCE(f.content_type, 'formation') = reviews.content_type
          )
          OR EXISTS (
            SELECT 1 FROM public.formation_progress fpr
            JOIN public.formation_lessons  l ON l.id = fpr.lesson_id
            JOIN public.formation_chapters c ON c.id = l.chapter_id
            JOIN public.formations         f ON f.id = c.formation_id
            WHERE fpr.user_id   = (SELECT auth.uid())
              AND fpr.completed IS TRUE
              AND f.id          = reviews.formation_id
              AND f.price       = 0
              AND f.coach_id    = reviews.coach_id
              AND COALESCE(f.content_type, 'formation') = reviews.content_type
          )
        )
      )
    )
  );

CREATE OR REPLACE FUNCTION public.reviews_update_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('service_role', 'supabase_admin', 'postgres', 'supabase_auth_admin') THEN
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'rating' - 'comment' - 'category_ratings')
     IS DISTINCT FROM
     (to_jsonb(OLD) - 'rating' - 'comment' - 'category_ratings') THEN
    RAISE EXCEPTION 'review_field_locked'
      USING ERRCODE = 'insufficient_privilege',
            HINT    = 'Seuls rating, comment et category_ratings sont modifiables.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_reviews_update_guard ON public.reviews;
CREATE TRIGGER trg_reviews_update_guard
  BEFORE UPDATE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.reviews_update_guard();

COMMIT;

-- Contrôle : 2 lignes. La policy (cmd UPDATE, with_check contenant
-- « refunded_at IS NULL ») puis le trigger (tgenabled = 'O').
SELECT 'policy' AS objet, policyname AS nom, cmd AS detail, with_check AS definition
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'reviews' AND policyname = 'reviews_update_own'
UNION ALL
SELECT 'trigger', tgname, tgenabled::text, pg_get_triggerdef(oid)
FROM pg_trigger
WHERE tgrelid = 'public.reviews'::regclass AND tgname = 'trg_reviews_update_guard';
-- Test manuel (facultatif) : en tant qu'élève auteur d'un avis,
--   PATCH /rest/v1/reviews?id=eq.<id> {"content_type": null}  => 42501 review_field_locked
-- Retour arrière : DROP TRIGGER IF EXISTS trg_reviews_update_guard ON public.reviews;
--   DROP FUNCTION IF EXISTS public.reviews_update_guard();
--   puis relancer la policy UPDATE de sql/security-rls-reviews.sql.


-- =====================================================================
-- BLOC 7 — Storage : chacun n'écrit que dans son dossier <auth.uid()>/…
--
-- Buckets trouvés dans le code (storage.from( dans app/ et components/) :
--   formations-thumbnails : écrit par le CLIENT (coach), chemins
--       <uid>/<horodatage>.<ext> et <uid>/gallery/<formation>/…, upload en
--       upsert (exige INSERT + SELECT + UPDATE). Aussi écrit par
--       /api/enhance-thumbnail en service role.
--   coach-proofs          : écrit par le CLIENT (coach), chemin <uid>/…,
--       upload puis remove (exige SELECT + DELETE).
--   avatars               : SERVEUR seulement (/api/upload-avatar, service
--       role, <uid>/avatar.jpg). Aucune policy client : volontaire.
--   message-attachments   : SERVEUR seulement (/api/upload-message-attachment,
--       service role). Aucune policy client : volontaire.
-- Les buckets sont publics : la lecture par URL publique ne passe pas par
-- ces policies. La policy SELECT ci-dessous est limitée au propre dossier
-- de l'utilisateur connecté : elle sert à l'upsert et à remove, et
-- n'autorise PAS à lister le dossier des autres.
--
-- ATTENTION : les policies s'additionnent. Si le BLOC 8 (V4) montre une
-- autre policy plus large sur ces buckets (ex. bucket_id = '…' sans test
-- du dossier, ou rôle public), ces policies-ci ne servent à rien tant
-- qu'elle n'est pas supprimée : DROP POLICY "<nom>" ON storage.objects;
--
-- M2 / M3 — message-attachments, PROPOSITION À DÉCIDER PAR EDGAR (ne rien
-- lancer tant que le code n'est pas prêt) :
--   Aujourd'hui le bucket est public et la route renvoie getPublicUrl :
--   une pièce jointe privée est lisible sans compte par qui a le lien.
--   Cible : bucket privé, lien signé de courte durée (createSignedUrl)
--   généré côté serveur après avoir vérifié que l'appelant est un des deux
--   participants de la conversation. Ordre obligatoire :
--     1. déployer le code (URL signée à l'affichage + chemins aléatoires
--        crypto.randomUUID au lieu de Date.now) ;
--     2. seulement ensuite :
--        -- UPDATE storage.buckets SET public = false WHERE id = 'message-attachments';
--     3. aucune policy client à ajouter : tout passe par le service role.
--   Dans l'autre ordre, les liens déjà envoyés dans les conversations cassent.
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

-- formations-thumbnails
DROP POLICY IF EXISTS "op_thumbnails_select_own" ON storage.objects;
DROP POLICY IF EXISTS "op_thumbnails_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "op_thumbnails_update_own" ON storage.objects;
DROP POLICY IF EXISTS "op_thumbnails_delete_own" ON storage.objects;
CREATE POLICY "op_thumbnails_select_own" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'formations-thumbnails' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
CREATE POLICY "op_thumbnails_insert_own" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'formations-thumbnails' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
CREATE POLICY "op_thumbnails_update_own" ON storage.objects FOR UPDATE TO authenticated
  USING      (bucket_id = 'formations-thumbnails' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text)
  WITH CHECK (bucket_id = 'formations-thumbnails' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
CREATE POLICY "op_thumbnails_delete_own" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'formations-thumbnails' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

-- coach-proofs : le fichier EST la preuve. Pas de policy UPDATE (l'interface
-- n'utilise jamais upsert sur ce bucket) : un fichier ne se réécrit pas.
-- INSERT et DELETE refusés tant qu'une ligne coach_proofs du coach pointe
-- sur ce fichier (l'URL publique se termine par '/<name>') : une preuve
-- validée ne peut être ni remplacée ni effacée en passant par le Storage.
-- La suppression normale marche : parts.tsx (remove) efface d'abord la
-- ligne coach_proofs (l. 262), puis le fichier (l. 264-265). L'envoi normal
-- aussi : le fichier part (l. 247) avant l'insertion de la ligne (l. 250).
-- Le nom du fichier est assaini ([a-zA-Z0-9._-]) : l'URL n'est pas encodée,
-- la comparaison par suffixe est exacte.
DROP POLICY IF EXISTS "op_proofs_select_own" ON storage.objects;
DROP POLICY IF EXISTS "op_proofs_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "op_proofs_update_own" ON storage.objects;
DROP POLICY IF EXISTS "op_proofs_delete_own" ON storage.objects;
CREATE POLICY "op_proofs_select_own" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'coach-proofs' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
CREATE POLICY "op_proofs_insert_own" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'coach-proofs'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND NOT EXISTS (
      SELECT 1 FROM public.coach_proofs p
      WHERE p.coach_id = (SELECT auth.uid())
        AND right(p.url, length(objects.name) + 1) = '/' || objects.name
    )
  );
CREATE POLICY "op_proofs_delete_own" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'coach-proofs'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND NOT EXISTS (
      SELECT 1 FROM public.coach_proofs p
      WHERE p.coach_id = (SELECT auth.uid())
        AND right(p.url, length(objects.name) + 1) = '/' || objects.name
    )
  );

-- Types acceptés (vérifiés dans le code) : les champs fichier sont en
-- accept="image/*" sans conversion côté client, le type envoyé est celui du
-- navigateur ; /api/enhance-thumbnail écrit du image/jpeg (service role,
-- soumis lui aussi à cette liste). JPEG, PNG, WebP, plus GIF et AVIF
-- (formats web courants qu'un coach peut choisir). SVG exclu exprès (script
-- possible dans un bucket public). HEIC refusé : les navigateurs ne
-- l'affichent pas ; l'interface montrera l'erreur d'envoi.
UPDATE storage.buckets
   SET allowed_mime_types = '{image/jpeg,image/png,image/webp,image/gif,image/avif}'
 WHERE id IN ('coach-proofs', 'formations-thumbnails');

COMMIT;

-- Contrôle : TOUTES les policies de storage.objects. Attendu : les 7 « op_* »
-- ci-dessus, et aucune autre qui vise formations-thumbnails, coach-proofs,
-- avatars ou message-attachments sans test de (storage.foldername(name))[1].
SELECT policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
ORDER BY policyname;
-- Retour arrière : DROP POLICY des 7 noms « op_* » ci-dessus ;
--   UPDATE storage.buckets SET allowed_mime_types = NULL WHERE id IN ('coach-proofs', 'formations-thumbnails');


-- =====================================================================
-- BLOC 8 — À VÉRIFIER PAR EDGAR (lecture seule) : lancer chaque requête
-- SEULE, EN PREMIER, et renvoyer les résultats.
-- =====================================================================

-- 8.1 — V1 : RPC exec_sql (exécution de SQL arbitraire)
--   0 ligne                        : rien à faire.
--   anon_exec OU auth_exec = true  : CRITIQUE. Lancer aussitôt
--       DROP FUNCTION public.exec_sql(text);
--     (adapter la signature à la colonne « signature »), puis supprimer
--     app/api/migrate/* qui l'appellent (le SQL est déjà dans sql/).
--   ligne présente, les deux false : non exploitable depuis le client ; la
--     supprimer quand même (même commande) une fois app/api/migrate/* retiré.
SELECT p.oid::regprocedure AS signature, p.prosecdef AS security_definer,
       has_function_privilege('anon',          p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
FROM pg_proc p
WHERE p.proname = 'exec_sql';

-- 8.2 — V2 : triggers sur auth.users
--   0 ligne                         : rien à faire.
--   ecrit_role = false              : sans danger pour le rôle ; renvoyer
--     quand même le résultat (lecture de la définition).
--   ecrit_role = true               : CRITIQUE si la fonction recopie
--     raw_user_meta_data->>'role' dans profiles (n'importe qui s'inscrit
--     admin). Remplacer la valeur par 'student' en dur dans la fonction (ou
--     supprimer le trigger : auth/callback crée déjà le profil), puis
--     contrôler : SELECT id, role FROM public.profiles WHERE role = 'admin';
SELECT t.tgname,
       t.tgfoid::regproc                                   AS fonction,
       t.tgenabled,
       pg_get_functiondef(t.tgfoid) ILIKE '%role%'         AS ecrit_role,
       pg_get_functiondef(t.tgfoid)                        AS definition
FROM pg_trigger t
WHERE t.tgrelid = 'auth.users'::regclass AND NOT t.tgisinternal;

-- 8.3 — V3 : policies réelles de messages (+ RLS activée)
--   Attendu :
--     rls_active = true ;
--     SELECT : USING limité aux participants (auth.uid() = coach_id OR
--              auth.uid() = student_id) ;
--     INSERT : WITH CHECK avec sender_id = auth.uid() ET auth.uid() parmi
--              coach_id / student_id ;
--     UPDATE : absente, ou limitée au marquage « lu » par le destinataire ;
--     DELETE : absente (ou auteur seulement).
--   Si rls_active = false, ou une policy USING (true), ou un INSERT sans
--   sender_id = auth.uid(), ou un UPDATE qui permet de changer content :
--   HAUT, renvoyer le résultat, un script correctif sera écrit.
SELECT c.relrowsecurity AS rls_active, p.policyname, p.cmd, p.roles, p.qual, p.with_check
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
LEFT JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = c.relname
WHERE c.relname = 'messages'
ORDER BY p.cmd, p.policyname;

-- 8.4 — V4 / M3 : buckets et leurs policies
--   Attendu : 4 buckets (avatars, coach-proofs, formations-thumbnails,
--   message-attachments), public = true aujourd'hui (message-attachments
--   passera à false, voir BLOC 7). nb_policies_larges doit valoir 0 :
--   sinon chaque nom listé est une policy qui ne teste pas le dossier de
--   l'utilisateur ; la supprimer (DROP POLICY "<nom>" ON storage.objects;)
--   avant ou après le BLOC 7. Toute policy SELECT à rôle public ou anon sur
--   message-attachments rend la liste des pièces jointes lisible : HAUT,
--   la supprimer tout de suite. Un bucket inconnu du code : le signaler.
SELECT b.id, b.public, b.file_size_limit, b.allowed_mime_types,
       count(p.policyname) FILTER (
         WHERE COALESCE(p.qual, '') || COALESCE(p.with_check, '') NOT LIKE '%foldername%'
       ) AS nb_policies_larges,
       string_agg(p.policyname || ' [' || p.cmd || ' ' || array_to_string(p.roles, ',') || ']', ' ; ') AS policies
FROM storage.buckets b
LEFT JOIN pg_policies p
  ON p.schemaname = 'storage' AND p.tablename = 'objects'
 AND (COALESCE(p.qual, '') || COALESCE(p.with_check, '')) LIKE '%' || b.id || '%'
GROUP BY b.id, b.public, b.file_size_limit, b.allowed_mime_types
ORDER BY b.id;
-- Complément : policies storage qui ne nomment AUCUN bucket (elles valent
-- pour tous). Attendu : 0 ligne ; sinon les renvoyer, elles sont à supprimer.
SELECT policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
  AND COALESCE(qual, '') || COALESCE(with_check, '') NOT LIKE '%bucket_id%';

-- 8.5 — C1 : index de bookings
--   Avant le BLOC 2 : un index UNIQUE sur stripe_session_id déjà présent
--     (hors dépôt) => C1 était déjà couvert ; lancer quand même le BLOC 2
--     (même protection, nom attendu par la doc), puis supprimer l'ancien
--     doublon d'index : DROP INDEX public.<ancien_nom>;
--   Après le BLOC 2 : attendu au minimum bookings_pkey,
--     bookings_coach_slot_active_uniq, bookings_stripe_session_uniq,
--     bookings_formation_idx. Si bookings_coach_slot_active_uniq manque :
--     lancer sql/bookings-slot-unique.sql (sinon deux élèves peuvent
--     réserver le même créneau).
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'bookings'
ORDER BY indexname;

-- 8.6 — H3 : index d'unicité des avis (élève, coach, type)
--   Attendu : 1 ligne. Sans lui, un élève peut publier plusieurs avis du
--   même type sur le même coach (le BLOC 6 ne le remplace pas). Si 0 ligne :
--   relancer sql/security-rls-reviews.sql PUIS sql/reviews-legit-cases.sql
--   PUIS le BLOC 6 de ce fichier (security-rls-reviews.sql remet l'ancienne
--   policy UPDATE), et renvoyer l'erreur éventuelle (23505 = doublons
--   existants à nettoyer d'abord).
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'reviews'
  AND indexname = 'reviews_unique_student_coach_type';

-- 8.7 — V1 bis : fonctions SECURITY DEFINER de public, search_path et droits
--   Attendu : get_my_profile (auth_exec seul), formations_hide_paid_video_url,
--   rate_limit_hit, prevent_formation_delete_with_sales (ni anon ni auth).
--   config doit contenir search_path= pour chacune (get_my_profile : B1).
--   Toute autre ligne, ou anon_exec = true sur une fonction qui écrit :
--   la renvoyer ; en attendant, REVOKE EXECUTE ON FUNCTION public.<nom>(<args>)
--   FROM PUBLIC, anon, authenticated; si le code ne l'appelle pas.
SELECT p.oid::regprocedure AS signature, p.proconfig AS config,
       has_function_privilege('anon',          p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef
ORDER BY 1;

-- 8.8 — Tables de public sans RLS
--   Attendu : 0 ligne. Sinon, chaque table listée est lisible et modifiable
--   par la clé publique : ALTER TABLE public.<table> ENABLE ROW LEVEL SECURITY;
--   APRÈS avoir vérifié qu'elle a des policies (sinon le client n'y a plus
--   accès du tout), et renvoyer la liste.
SELECT c.relname AS table_sans_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
ORDER BY 1;
