"use client";

import { useEffect, useRef, useState } from "react";
import { useFormState } from "react-dom";
import { submitReclamation, obtenirUrlUploadPhotoReclamationClient, type PublicActionState } from "./actions";
import { SubmitButton } from "@/components/SubmitButton";
import { CATEGORIES_RECLAMATION, CANAUX_RECLAMATION } from "@/lib/priorites";
import { MAX_PHOTOS_RECLAMATION } from "@/lib/uploads";
import { uploaderPhoto } from "@/lib/clientUpload";

const initialState: PublicActionState = { error: null, success: false };
const MAX_PHOTOS = MAX_PHOTOS_RECLAMATION;

type PhotoEnCours = {
  cle: string;
  nom: string;
  statut: "uploading" | "done" | "error";
  path?: string;
  erreur?: string;
};

export function ReclamationForm({ token }: { token: string }) {
  const action = submitReclamation.bind(null, token);
  const [state, formAction] = useFormState(action, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const [photos, setPhotos] = useState<PhotoEnCours[]>([]);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state.success]);

  async function handlePhotosChange(e: React.ChangeEvent<HTMLInputElement>) {
    const fichiers = Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS);

    const enCours: PhotoEnCours[] = fichiers.map((file, index) => ({
      cle: `${file.name}-${index}-${Date.now()}`,
      nom: file.name,
      statut: "uploading",
    }));
    setPhotos(enCours);

    await Promise.all(
      fichiers.map(async (file, index) => {
        const resultat = await uploaderPhoto(
          file,
          "reclamation-photos",
          (contentType) => obtenirUrlUploadPhotoReclamationClient(token, contentType),
          { recompresser: { maxDimension: 1920, qualite: 0.82 } },
        );
        setPhotos((precedentes) =>
          precedentes.map((p, i) =>
            i === index
              ? resultat.error
                ? { ...p, statut: "error", erreur: resultat.error }
                : { ...p, statut: "done", path: resultat.path }
              : p,
          ),
        );
      }),
    );
  }

  const uploadsEnCours = photos.some((p) => p.statut === "uploading");
  const photosReussies = photos.filter(
    (p): p is PhotoEnCours & { path: string } => p.statut === "done" && Boolean(p.path),
  );

  if (state.success) {
    return (
      <div className="rounded-lg bg-green-50 p-4 text-sm text-green-700 ring-1 ring-inset ring-green-200">
        Votre réclamation a bien été envoyée. Vous recevrez un email de
        confirmation avec votre numéro de suivi.
      </div>
    );
  }

  return (
    <form ref={formRef} action={formAction} className="space-y-4">
      {state.error && (
        <div className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-inset ring-red-200">
          {state.error}
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-slate-700">
          Comment nous contactez-vous ?
        </label>
        <select
          name="canal"
          required
          defaultValue={CANAUX_RECLAMATION[0]}
          className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        >
          {CANAUX_RECLAMATION.map((canal) => (
            <option key={canal} value={canal}>
              {canal}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700">
          Sujet
        </label>
        <select
          name="sujet"
          required
          defaultValue=""
          className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        >
          <option value="" disabled>
            Choisissez un sujet
          </option>
          {CATEGORIES_RECLAMATION.map((categorie) => (
            <option key={categorie.label} value={categorie.label}>
              {categorie.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700">
          Message
        </label>
        <textarea
          name="message"
          required
          rows={4}
          maxLength={3000}
          placeholder="Décrivez votre réclamation en détail"
          className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700">
          Photos (jusqu&apos;à {MAX_PHOTOS}, 5 Mo max chacune, facultatif)
        </label>
        <input
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          onChange={handlePhotosChange}
          className="mt-1 block w-full text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-200"
        />
        {photosReussies.map((p) => (
          <input key={p.cle} type="hidden" name="photoPaths" value={p.path} />
        ))}
        {photos.map((p) => (
          <p
            key={p.cle}
            className={`mt-1 text-xs ${
              p.statut === "error"
                ? "text-red-600"
                : p.statut === "done"
                  ? "text-green-600"
                  : "text-slate-500"
            }`}
          >
            {p.nom} —{" "}
            {p.statut === "uploading"
              ? "envoi en cours..."
              : p.statut === "done"
                ? "prête ✓"
                : p.erreur}
          </p>
        ))}
      </div>

      <SubmitButton
        className="w-full py-3"
        pendingLabel="Envoi..."
        disabled={uploadsEnCours}
      >
        Envoyer
      </SubmitButton>
    </form>
  );
}
