import type { SupabaseClient } from "@supabase/supabase-js";

export const MAX_PHOTO_SIZE_BYTES = 5 * 1024 * 1024; // 5 Mo
export const MAX_PHOTOS_RECLAMATION = 3;

export const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Valide un fichier image côté serveur : type MIME et taille. Retourne un
 * message d'erreur en français si le fichier est invalide, `null` sinon.
 * Ne jamais faire confiance au seul contrôle côté client (HTML `accept`,
 * JS) : cette validation doit systématiquement être répétée côté serveur,
 * y compris pour un appel API direct qui contournerait le formulaire.
 */
export function validatePhotoFile(file: File): string | null {
  if (!ALLOWED_PHOTO_TYPES.includes(file.type as (typeof ALLOWED_PHOTO_TYPES)[number])) {
    return `Le fichier « ${file.name} » n'est pas une image valide (JPG, PNG ou WEBP uniquement).`;
  }
  if (file.size > MAX_PHOTO_SIZE_BYTES) {
    return `Le fichier « ${file.name} » dépasse la taille maximale de 5 Mo.`;
  }
  return null;
}

/** Extension de fichier dérivée du type MIME validé (jamais du nom de fichier fourni par le client). */
export function extensionFromMimeType(mimeType: string): string {
  return MIME_EXTENSIONS[mimeType] ?? "jpg";
}

export type ResultatUrlSignee =
  | { signedUrl: string; token: string; path: string; error?: undefined }
  | { error: string; signedUrl?: undefined; token?: undefined; path?: undefined };

/**
 * Génère une URL d'upload signée à usage unique, pour que le navigateur
 * envoie le fichier directement à Supabase Storage sans jamais transiter
 * par cette Server Action (donc sans jamais être soumis à sa limite de
 * taille de requête). Le chemin est entièrement décidé ici, côté serveur —
 * le client ne choisit ni le dossier ni le nom de fichier — et inclut un
 * UUID : jamais de collision, jamais d'écrasement d'un fichier existant.
 * Pas d'{ upsert: true } : un chemin déjà pris ferait échouer l'upload au
 * lieu de le remplacer silencieusement.
 */
export async function genererUrlUploadSignee(
  supabase: SupabaseClient,
  bucket: string,
  dossier: string,
  contentType: string,
): Promise<ResultatUrlSignee> {
  if (!ALLOWED_PHOTO_TYPES.includes(contentType as (typeof ALLOWED_PHOTO_TYPES)[number])) {
    return { error: "Format d'image non supporté (JPG, PNG ou WEBP uniquement)." };
  }

  const ext = extensionFromMimeType(contentType);
  const path = `${dossier}/${crypto.randomUUID()}.${ext}`;

  const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(path);

  if (error || !data) {
    return { error: "Impossible de préparer l'envoi de la photo. Réessayez." };
  }

  return { signedUrl: data.signedUrl, token: data.token, path: data.path };
}
