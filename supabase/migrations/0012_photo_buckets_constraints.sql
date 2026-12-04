-- Contraintes de type et de taille sur les buckets de photos, imposées par
-- Supabase Storage lui-même plutôt que seulement en code applicatif.
--
-- Nécessaire depuis le passage à l'upload direct navigateur -> Supabase
-- Storage (URL signée) : le fichier ne transite plus par une Server Action,
-- donc validatePhotoFile() (src/lib/uploads.ts), qui ne s'exécutait que
-- côté serveur, ne voit plus jamais le fichier avant son stockage. Cette
-- contrainte au niveau du bucket devient la seule vérification qui
-- s'applique réellement à l'objet déposé, quel que soit le client qui
-- appelle l'URL signée.
--
-- Vérifié en lecture seule avant d'écrire cette migration (2026-12) :
--   - chantier-photos : 2 fichiers, PNG uniquement, 0,54 Mo max
--   - reclamation-photos : 1 fichier, PNG uniquement, 0,54 Mo max
--   - logos : vide
-- Aucun fichier existant ne serait bloqué par les valeurs ci-dessous.
--
-- Les logos SVG n'ont jamais été possibles dans cette application :
-- validatePhotoFile() n'a jamais autorisé que image/jpeg, image/png,
-- image/webp, malgré l'attribut accept="image/*" (indicatif pour le
-- navigateur seulement, jamais la seule protection réelle) du champ de
-- sélection de fichier du logo. Ce n'est donc pas une régression.
--
-- Limite de taille alignée sur MAX_PHOTO_SIZE_BYTES (src/lib/uploads.ts),
-- déjà annoncée aux utilisateurs ("5 Mo max") — en pratique les photos de
-- chantier/réclamation sont redimensionnées et recompressées côté client
-- avant l'upload, donc largement sous cette limite ; le logo n'est pas
-- recompressé (préserve la transparence PNG), 5 Mo reste très généreux
-- pour ce cas.

update storage.buckets
set
  file_size_limit = 5 * 1024 * 1024,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id in ('chantier-photos', 'reclamation-photos', 'logos');
