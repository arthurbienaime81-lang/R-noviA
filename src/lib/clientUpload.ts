"use client";

import { createClient } from "@/lib/supabase/client";
import {
  ALLOWED_PHOTO_TYPES,
  MAX_PHOTO_SIZE_BYTES,
  type ResultatUrlSignee,
} from "@/lib/uploads";

const HEIC_TYPES = ["image/heic", "image/heif"];

/**
 * Safari ne pose pas toujours un `file.type` correct pour un HEIC (champ
 * vide selon le flux de sélection) — on retombe sur l'extension du nom de
 * fichier, jamais fiable seule mais suffisante en complément du type MIME.
 */
function estHeic(file: File): boolean {
  if (HEIC_TYPES.includes(file.type)) return true;
  return /\.hei[cf]$/i.test(file.name);
}

/**
 * Redimensionne et recompresse une image en JPEG via canvas, pour qu'une
 * photo de téléphone (souvent 3000-4000px, plusieurs Mo) devienne une
 * image raisonnable avant l'upload. Ne préserve pas la transparence —
 * jamais appelé pour le logo (voir uploaderPhoto, option `recompresser`
 * omise dans ce cas).
 */
async function redimensionner(
  source: Blob,
  maxDimension: number,
  qualite: number,
): Promise<Blob> {
  const bitmap = await createImageBitmap(source);
  const ratio = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const largeur = Math.round(bitmap.width * ratio);
  const hauteur = Math.round(bitmap.height * ratio);

  const canvas = document.createElement("canvas");
  canvas.width = largeur;
  canvas.height = hauteur;
  const ctx = canvas.getContext("2d");
  if (!ctx) return source;
  ctx.drawImage(bitmap, 0, 0, largeur, hauteur);
  bitmap.close();

  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => resolve(blob ?? source),
      "image/jpeg",
      qualite,
    );
  });
}

export type ResultatUpload =
  | { path: string; error?: undefined }
  | { error: string; path?: undefined };

/**
 * Prépare un fichier image pour l'upload (conversion HEIC si besoin,
 * redimensionnement/recompression optionnels), puis l'envoie directement à
 * Supabase Storage via une URL signée à usage unique — le fichier ne
 * transite jamais par une Server Action ni par la Function Vercel qui
 * l'exécute, contournant ainsi leurs limites de taille de requête (1 Mo
 * par défaut pour les Server Actions, 4,5 Mo imposés par Vercel sans
 * dérogation possible).
 *
 * `obtenirUrlSignee` doit être lié au bon bucket et au bon contexte
 * (chantier/réclamation/entreprise) côté appelant — cette fonction ne
 * connaît que le fichier et le type de contenu final à transmettre pour la
 * génération de l'URL.
 */
export async function uploaderPhoto(
  file: File,
  bucket: string,
  obtenirUrlSignee: (contentType: string) => Promise<ResultatUrlSignee>,
  options: { recompresser?: { maxDimension: number; qualite: number } } = {},
): Promise<ResultatUpload> {
  let fichier: Blob = file;
  let contentType = file.type;

  if (estHeic(file)) {
    try {
      const { default: heic2any } = await import("heic2any");
      const resultat = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.82 });
      fichier = Array.isArray(resultat) ? resultat[0] : resultat;
      contentType = "image/jpeg";
    } catch {
      return {
        error:
          "Cette photo HEIC n'a pas pu être convertie. Essayez une photo au format JPG ou PNG, ou vérifiez les réglages \"Format\" de l'appareil photo dans Réglages > Appareil photo.",
      };
    }
  }

  if (!ALLOWED_PHOTO_TYPES.includes(contentType as (typeof ALLOWED_PHOTO_TYPES)[number])) {
    return { error: "Format d'image non supporté (JPG, PNG ou WEBP uniquement)." };
  }

  if (options.recompresser) {
    try {
      fichier = await redimensionner(
        fichier,
        options.recompresser.maxDimension,
        options.recompresser.qualite,
      );
      contentType = "image/jpeg";
    } catch {
      // Recompression indisponible (navigateur trop ancien, image corrompue) :
      // on tente l'upload du fichier original tel quel plutôt que de bloquer.
    }
  }

  if (fichier.size > MAX_PHOTO_SIZE_BYTES) {
    return {
      error: `Cette image dépasse ${Math.round(MAX_PHOTO_SIZE_BYTES / 1024 / 1024)} Mo même après compression.`,
    };
  }

  const signe = await obtenirUrlSignee(contentType);
  if (!signe.path || !signe.token) {
    return { error: signe.error ?? "Impossible de préparer l'envoi de la photo." };
  }

  const supabase = createClient();
  const { error: uploadError } = await supabase.storage
    .from(bucket)
    .uploadToSignedUrl(signe.path, signe.token, fichier, { contentType });

  if (uploadError) {
    return { error: "Impossible d'envoyer la photo. Vérifiez votre connexion et réessayez." };
  }

  return { path: signe.path };
}
