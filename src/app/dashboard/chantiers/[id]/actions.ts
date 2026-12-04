"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import {
  sendEtapeUpdate,
  sendNouveauMessageClient,
  sendPriseEnCharge,
  sendCloture,
  sendClotureChantier,
} from "@/lib/emails";
import type {
  StatutChantier,
  StatutEtape,
  Priorite,
} from "@/lib/types";
import {
  genererUrlUploadSignee,
  type ResultatUrlSignee,
} from "@/lib/uploads";
import { erreurLongueur } from "@/lib/validation";

export type ChantierActionState = { error: string | null; success: boolean };

async function logActivite(
  supabase: SupabaseClient,
  reclamationId: string,
  description: string,
) {
  await supabase
    .from("activites_ticket")
    .insert({ reclamation_id: reclamationId, description });
}

export async function updateChantier(
  chantierId: string,
  _prevState: ChantierActionState,
  formData: FormData,
): Promise<ChantierActionState> {
  const statutSaisi = String(formData.get("statut") ?? "");
  // "termine" et "conteste" ne sont accessibles que via les flux dédiés
  // (clôture avec preuve photo, contestation client) : on ignore toute
  // tentative de les définir depuis ce formulaire générique.
  const statut: StatutChantier =
    statutSaisi === "en_retard" ? "en_retard" : "en_cours";
  const date_debut = String(formData.get("date_debut") ?? "") || null;
  const date_fin_prevue = String(formData.get("date_fin_prevue") ?? "") || null;
  const type_travaux = String(formData.get("type_travaux") ?? "").trim();
  const urgent = formData.get("urgent") === "on";
  const montantSaisi = String(formData.get("montant") ?? "").trim();
  const montant = montantSaisi ? Number(montantSaisi) : null;

  const erreurTypeTravaux = erreurLongueur(type_travaux, 100, "Le type de travaux");
  if (erreurTypeTravaux) return { error: erreurTypeTravaux, success: false };
  if (montantSaisi && !Number.isFinite(montant)) {
    return { error: "Le montant doit être un nombre valide.", success: false };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("chantiers")
    .update({
      statut,
      date_debut,
      date_fin_prevue,
      type_travaux: type_travaux || null,
      urgent,
      montant,
    })
    .eq("id", chantierId);

  if (error) {
    return { error: "Impossible de mettre à jour le chantier.", success: false };
  }

  revalidatePath(`/dashboard/chantiers/${chantierId}`);
  revalidatePath("/dashboard");
  return { error: null, success: true };
}

// Recalcule la progression (0/25/50/75/100 %) à partir du nombre d'étapes
// marquées "fait". Si une clôture avait déjà eu lieu et qu'une étape repasse
// "à faire" (progression < 100), la clôture est annulée : le chantier
// redevient "en_cours" et les informations de clôture sont effacées.
async function recalculerProgression(
  supabase: SupabaseClient,
  chantierId: string,
) {
  const { data: etapes } = await supabase
    .from("etapes")
    .select("statut")
    .eq("chantier_id", chantierId);

  const total = etapes?.length ?? 0;
  const faites = (etapes ?? []).filter((e) => e.statut === "fait").length;
  const progression = total > 0 ? Math.round((faites / total) * 100) : 0;

  const { data: chantier } = await supabase
    .from("chantiers")
    .select("statut")
    .eq("id", chantierId)
    .single();

  const update: {
    progression: number;
    statut?: StatutChantier;
    date_cloture?: null;
    date_limite_contestation?: null;
    description_cloture?: null;
    photo_cloture_url?: null;
  } = { progression };

  if (
    progression < 100 &&
    chantier &&
    (chantier.statut === "termine" || chantier.statut === "conteste")
  ) {
    update.statut = "en_cours";
    update.date_cloture = null;
    update.date_limite_contestation = null;
    update.description_cloture = null;
    update.photo_cloture_url = null;
  }

  await supabase.from("chantiers").update(update).eq("id", chantierId);
}

export async function toggleEtape(
  chantierId: string,
  etapeId: string,
  currentStatut: StatutEtape,
) {
  const supabase = await createClient();
  const nouveauStatut: StatutEtape = currentStatut === "fait" ? "pending" : "fait";

  const { error } = await supabase
    .from("etapes")
    .update({ statut: nouveauStatut })
    .eq("id", etapeId);

  if (!error) {
    await recalculerProgression(supabase, chantierId);

    if (nouveauStatut === "fait") {
      const [{ data: chantier }, { data: etape }] = await Promise.all([
        supabase
          .from("chantiers")
          .select("email_client, adresse, entreprise_id, entreprises(nom)")
          .eq("id", chantierId)
          .single(),
        supabase.from("etapes").select("nom").eq("id", etapeId).single(),
      ]);

      const entrepriseNom = (
        chantier as unknown as { entreprises: { nom: string } | null } | null
      )?.entreprises?.nom;

      if (chantier && etape && entrepriseNom) {
        await sendEtapeUpdate(
          chantier.email_client,
          entrepriseNom,
          chantier.adresse,
          etape.nom,
        ).catch(() => {});
      }
    }
  }

  revalidatePath(`/dashboard/chantiers/${chantierId}`);
  revalidatePath("/dashboard");
}

// ━━━ Upload direct navigateur -> Supabase Storage (URL signée) ━━━
//
// Le fichier ne transite plus par ces Server Actions : le navigateur envoie
// la photo directement à Supabase Storage via l'URL renvoyée ici, puis
// soumet le formulaire (clorChantier/uploadPhoto/clorReclamation) avec
// seulement le chemin obtenu — jamais le fichier lui-même. Contourne ainsi
// la limite de taille de requête des Server Actions (1 Mo par défaut) et
// celle, non contournable, de Vercel (4,5 Mo par Function).

export async function obtenirUrlUploadPhotoChantier(
  chantierId: string,
  contentType: string,
): Promise<ResultatUrlSignee> {
  const supabase = await createClient();
  return genererUrlUploadSignee(supabase, "chantier-photos", chantierId, contentType);
}

export async function obtenirUrlUploadPhotoReclamation(
  reclamationId: string,
  contentType: string,
): Promise<ResultatUrlSignee> {
  const supabase = await createClient();
  return genererUrlUploadSignee(supabase, "reclamation-photos", reclamationId, contentType);
}

// ━━━ Clôture du chantier (progression 100 % requise, preuve photo obligatoire) ━━━

export async function clorChantier(
  chantierId: string,
  _prevState: ChantierActionState,
  formData: FormData,
): Promise<ChantierActionState> {
  const description = String(formData.get("description_cloture") ?? "").trim();
  const photoPath = String(formData.get("photoPath") ?? "").trim();

  if (!description) {
    return {
      error: "La description de fin de chantier est obligatoire.",
      success: false,
    };
  }
  const erreurDescription = erreurLongueur(description, 2000, "La description de fin de chantier");
  if (erreurDescription) return { error: erreurDescription, success: false };
  if (!photoPath) {
    return { error: "Une photo finale est obligatoire.", success: false };
  }

  const supabase = await createClient();

  const { data: chantierActuel } = await supabase
    .from("chantiers")
    .select("progression, statut")
    .eq("id", chantierId)
    .single();

  if (!chantierActuel || chantierActuel.progression < 100) {
    return {
      error: "Toutes les étapes doivent être terminées avant de clôturer le chantier.",
      success: false,
    };
  }
  if (chantierActuel.statut !== "en_cours") {
    return { error: "Ce chantier est déjà clôturé.", success: false };
  }

  // Le client a uploadé directement vers Supabase Storage (URL signée) —
  // on vérifie ici que ce fichier existe bel et bien avant d'enregistrer
  // quoi que ce soit, plutôt que de faire confiance à un chemin fourni par
  // le client sans jamais vérifier qu'un upload a réellement eu lieu.
  const { data: existePhoto } = await supabase.storage
    .from("chantier-photos")
    .exists(photoPath);
  if (!existePhoto) {
    return {
      error: "La photo n'a pas été reçue correctement. Merci de la renvoyer.",
      success: false,
    };
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from("chantier-photos").getPublicUrl(photoPath);

  await supabase.from("photos").insert({
    chantier_id: chantierId,
    url: publicUrl,
    caption: "Photo de clôture",
  });

  const now = new Date();
  const dateLimiteContestation = new Date(now.getTime() + 72 * 60 * 60 * 1000);

  const { data: chantier, error: updateError } = await supabase
    .from("chantiers")
    .update({
      statut: "termine",
      description_cloture: description,
      photo_cloture_url: publicUrl,
      date_cloture: now.toISOString(),
      date_limite_contestation: dateLimiteContestation.toISOString(),
    })
    .eq("id", chantierId)
    .select("email_client, nom_client, entreprises(nom)")
    .single();

  if (updateError || !chantier) {
    return { error: "Impossible de clôturer le chantier.", success: false };
  }

  const entrepriseNom = (
    chantier as unknown as { entreprises: { nom: string } | null } | null
  )?.entreprises?.nom;

  if (entrepriseNom) {
    await sendClotureChantier(
      chantier.email_client,
      entrepriseNom,
      chantier.nom_client,
      description,
      publicUrl,
    ).catch(() => {});
  }

  revalidatePath(`/dashboard/chantiers/${chantierId}`);
  revalidatePath("/dashboard");
  return { error: null, success: true };
}

export async function uploadPhoto(
  chantierId: string,
  _prevState: ChantierActionState,
  formData: FormData,
): Promise<ChantierActionState> {
  const photoPath = String(formData.get("photoPath") ?? "").trim();
  const caption = String(formData.get("caption") ?? "").trim();

  if (!photoPath) {
    return { error: "Merci de sélectionner une photo.", success: false };
  }
  const erreurCaption = erreurLongueur(caption, 200, "La légende");
  if (erreurCaption) return { error: erreurCaption, success: false };

  const supabase = await createClient();

  const { data: existePhoto } = await supabase.storage
    .from("chantier-photos")
    .exists(photoPath);
  if (!existePhoto) {
    return {
      error: "La photo n'a pas été reçue correctement. Merci de la renvoyer.",
      success: false,
    };
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from("chantier-photos").getPublicUrl(photoPath);

  const { error: insertError } = await supabase.from("photos").insert({
    chantier_id: chantierId,
    url: publicUrl,
    caption: caption || null,
  });

  if (insertError) {
    return {
      error: "Photo envoyée mais impossible de l'enregistrer.",
      success: false,
    };
  }

  revalidatePath(`/dashboard/chantiers/${chantierId}`);
  return { error: null, success: true };
}

export async function sendMessageEntreprise(
  chantierId: string,
  _prevState: ChantierActionState,
  formData: FormData,
): Promise<ChantierActionState> {
  const contenu = String(formData.get("contenu") ?? "").trim();
  if (!contenu) {
    return { error: "Le message ne peut pas être vide.", success: false };
  }
  const erreurContenu = erreurLongueur(contenu, 2000, "Le message");
  if (erreurContenu) return { error: erreurContenu, success: false };

  const supabase = await createClient();
  const { error } = await supabase.from("messages").insert({
    chantier_id: chantierId,
    contenu,
    auteur: "entreprise",
  });

  if (error) {
    return { error: "Impossible d'envoyer le message.", success: false };
  }

  const { data: chantier } = await supabase
    .from("chantiers")
    .select("email_client, entreprises(nom)")
    .eq("id", chantierId)
    .single();

  const entrepriseNom = (
    chantier as unknown as { entreprises: { nom: string } | null } | null
  )?.entreprises?.nom;

  if (chantier && entrepriseNom) {
    await sendNouveauMessageClient(chantier.email_client, entrepriseNom).catch(
      () => {},
    );
  }

  revalidatePath(`/dashboard/chantiers/${chantierId}`);
  return { error: null, success: true };
}

// ━━━ Étape 03 — Qualification ━━━

export async function updatePrioriteReclamation(
  chantierId: string,
  reclamationId: string,
  priorite: Priorite,
) {
  const supabase = await createClient();
  await supabase
    .from("reclamations")
    .update({ priorite, derniere_mise_a_jour: new Date().toISOString() })
    .eq("id", reclamationId);

  revalidatePath(`/dashboard/chantiers/${chantierId}`);
  revalidatePath("/dashboard");
}

export async function updateNoteInterne(
  chantierId: string,
  reclamationId: string,
  noteInterne: string,
): Promise<{ error: string | null }> {
  const erreur = erreurLongueur(noteInterne, 2000, "La note interne");
  if (erreur) return { error: erreur };

  const supabase = await createClient();
  await supabase
    .from("reclamations")
    .update({
      note_interne: noteInterne || null,
      derniere_mise_a_jour: new Date().toISOString(),
    })
    .eq("id", reclamationId);

  revalidatePath(`/dashboard/chantiers/${chantierId}`);
  return { error: null };
}

// ━━━ Étape 04 — Prise en charge ━━━

export async function prendreEnCharge(chantierId: string, reclamationId: string) {
  const supabase = await createClient();
  const now = new Date().toISOString();

  const { data: reclamation } = await supabase
    .from("reclamations")
    .select("numero_ticket")
    .eq("id", reclamationId)
    .single();

  const { error } = await supabase
    .from("reclamations")
    .update({
      statut: "en_cours",
      date_prise_en_charge: now,
      derniere_mise_a_jour: now,
      niveau_relance: 0,
    })
    .eq("id", reclamationId);

  if (error || !reclamation) return;

  await logActivite(
    supabase,
    reclamationId,
    "Votre demande a été prise en charge par notre équipe.",
  );

  const { data: chantier } = await supabase
    .from("chantiers")
    .select("email_client, entreprises(nom)")
    .eq("id", chantierId)
    .single();

  const entrepriseNom = (
    chantier as unknown as { entreprises: { nom: string } | null } | null
  )?.entreprises?.nom;

  if (chantier && entrepriseNom) {
    await sendPriseEnCharge(
      chantier.email_client,
      entrepriseNom,
      reclamation.numero_ticket,
    ).catch(() => {});
  }

  revalidatePath(`/dashboard/chantiers/${chantierId}`);
  revalidatePath("/dashboard");
}

// ━━━ Étape 06 — Clôture ━━━

export async function clorReclamation(
  chantierId: string,
  reclamationId: string,
  _prevState: ChantierActionState,
  formData: FormData,
): Promise<ChantierActionState> {
  const description = String(formData.get("description_resolution") ?? "").trim();
  const photoPath = String(formData.get("photoPath") ?? "").trim();

  if (!description) {
    return {
      error: "La description de l'intervention est obligatoire.",
      success: false,
    };
  }
  const erreurDescription = erreurLongueur(description, 2000, "La description de l'intervention");
  if (erreurDescription) return { error: erreurDescription, success: false };
  if (!photoPath) {
    return {
      error: "Une photo « après intervention » est obligatoire.",
      success: false,
    };
  }

  const supabase = await createClient();

  const { data: existePhoto } = await supabase.storage
    .from("reclamation-photos")
    .exists(photoPath);
  if (!existePhoto) {
    return {
      error: "La photo n'a pas été reçue correctement. Merci de la renvoyer.",
      success: false,
    };
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from("reclamation-photos").getPublicUrl(photoPath);

  await supabase.from("reclamation_photos").insert({
    reclamation_id: reclamationId,
    url: publicUrl,
    type: "resolution",
  });

  const now = new Date();
  const dateLimiteContestation = new Date(now.getTime() + 72 * 60 * 60 * 1000);

  const { data: reclamation, error: updateError } = await supabase
    .from("reclamations")
    .update({
      statut: "resolue",
      description_resolution: description,
      date_cloture: now.toISOString(),
      date_limite_contestation: dateLimiteContestation.toISOString(),
      derniere_mise_a_jour: now.toISOString(),
    })
    .eq("id", reclamationId)
    .select("numero_ticket")
    .single();

  if (updateError || !reclamation) {
    return { error: "Impossible de clôturer la réclamation.", success: false };
  }

  await logActivite(
    supabase,
    reclamationId,
    "Votre demande a été résolue. Vous disposez de 72h pour la contester si besoin.",
  );

  const { data: chantier } = await supabase
    .from("chantiers")
    .select("email_client, entreprises(nom)")
    .eq("id", chantierId)
    .single();

  const entrepriseNom = (
    chantier as unknown as { entreprises: { nom: string } | null } | null
  )?.entreprises?.nom;

  if (chantier && entrepriseNom) {
    await sendCloture(
      chantier.email_client,
      entrepriseNom,
      reclamation.numero_ticket,
      description,
      publicUrl,
    ).catch(() => {});
  }

  revalidatePath(`/dashboard/chantiers/${chantierId}`);
  revalidatePath("/dashboard");
  return { error: null, success: true };
}
