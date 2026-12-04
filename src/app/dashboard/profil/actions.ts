"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  genererUrlUploadSignee,
  type ResultatUrlSignee,
} from "@/lib/uploads";
import { erreurLongueur } from "@/lib/validation";

export type ProfilActionState = { error: string | null; success: boolean };

export async function updateProfil(
  _prevState: ProfilActionState,
  formData: FormData,
): Promise<ProfilActionState> {
  const nom = String(formData.get("nom") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const tel = String(formData.get("tel") ?? "").trim();
  const google_maps_url = String(formData.get("google_maps_url") ?? "").trim();

  if (!nom || !email) {
    return { error: "Le nom et l'email sont obligatoires.", success: false };
  }
  for (const [valeur, max, label] of [
    [nom, 100, "Le nom de la société"],
    [email, 254, "L'email"],
    [tel, 20, "Le téléphone"],
    [google_maps_url, 500, "Le lien Google Maps"],
  ] as const) {
    const erreur = erreurLongueur(valeur, max, label);
    if (erreur) return { error: erreur, success: false };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Session expirée, reconnectez-vous.", success: false };
  }

  const { error } = await supabase
    .from("entreprises")
    .update({ nom, email, tel: tel || null, google_maps_url: google_maps_url || null })
    .eq("user_id", user.id);

  if (error) {
    return { error: "Impossible de mettre à jour le profil.", success: false };
  }

  revalidatePath("/dashboard/profil");
  revalidatePath("/dashboard");
  return { error: null, success: true };
}

/**
 * Génère l'URL d'upload signée pour le logo — le navigateur envoie ensuite
 * le fichier directement à Supabase Storage, sans jamais passer par une
 * Server Action (voir dashboard/chantiers/[id]/actions.ts pour le
 * raisonnement complet).
 */
export async function obtenirUrlUploadLogo(contentType: string): Promise<ResultatUrlSignee> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Session expirée, reconnectez-vous." };
  }

  const { data: entreprise } = await supabase
    .from("entreprises")
    .select("id")
    .eq("user_id", user.id)
    .single();

  if (!entreprise) {
    return { error: "Impossible de retrouver votre entreprise." };
  }

  return genererUrlUploadSignee(supabase, "logos", entreprise.id, contentType);
}

export async function uploadLogo(
  _prevState: ProfilActionState,
  formData: FormData,
): Promise<ProfilActionState> {
  const logoPath = String(formData.get("logoPath") ?? "").trim();

  if (!logoPath) {
    return { error: "Merci de sélectionner une image.", success: false };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Session expirée, reconnectez-vous.", success: false };
  }

  const { data: entreprise } = await supabase
    .from("entreprises")
    .select("id")
    .eq("user_id", user.id)
    .single();

  if (!entreprise) {
    return { error: "Impossible de retrouver votre entreprise.", success: false };
  }

  const { data: existeLogo } = await supabase.storage.from("logos").exists(logoPath);
  if (!existeLogo) {
    return {
      error: "Le logo n'a pas été reçu correctement. Merci de le renvoyer.",
      success: false,
    };
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from("logos").getPublicUrl(logoPath);

  const { error: updateError } = await supabase
    .from("entreprises")
    .update({ logo_url: publicUrl })
    .eq("id", entreprise.id);

  if (updateError) {
    return { error: "Logo envoyé mais impossible de l'enregistrer.", success: false };
  }

  revalidatePath("/dashboard/profil");
  return { error: null, success: true };
}

export type PasswordActionState = { error: string | null; success: boolean };

export async function changePassword(
  _prevState: PasswordActionState,
  formData: FormData,
): Promise<PasswordActionState> {
  const currentPassword = String(formData.get("currentPassword") ?? "");
  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmation = String(formData.get("confirmation") ?? "");

  if (!currentPassword || !newPassword) {
    return { error: "Merci de renseigner tous les champs.", success: false };
  }
  if (newPassword.length < 8) {
    return {
      error: "Le nouveau mot de passe doit contenir au moins 8 caractères.",
      success: false,
    };
  }
  if (newPassword !== confirmation) {
    return { error: "Les mots de passe ne correspondent pas.", success: false };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email) {
    return { error: "Session expirée, reconnectez-vous.", success: false };
  }

  const { error: verifyError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  });

  if (verifyError) {
    return { error: "Mot de passe actuel incorrect.", success: false };
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (updateError) {
    return { error: "Impossible de mettre à jour le mot de passe.", success: false };
  }

  return { error: null, success: true };
}
