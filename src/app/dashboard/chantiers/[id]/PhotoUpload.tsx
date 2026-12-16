"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { uploadPhoto, obtenirUrlUploadPhotoChantier, type ChantierActionState } from "./actions";
import { SubmitButton } from "@/components/SubmitButton";
import { uploaderPhoto } from "@/lib/clientUpload";

const initialState: ChantierActionState = { error: null, success: false };

export function PhotoUpload({ chantierId }: { chantierId: string }) {
  const action = uploadPhoto.bind(null, chantierId);
  const [state, formAction] = useActionState(action, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [uploadEnCours, setUploadEnCours] = useState(false);
  const [uploadErreur, setUploadErreur] = useState<string | null>(null);
  const [caption, setCaption] = useState("");

  // Ajustement pendant le rendu (pas dans un effet) : voir NewChantierModal.tsx.
  const [successPrecedent, setSuccessPrecedent] = useState(state.success);
  if (state.success !== successPrecedent) {
    setSuccessPrecedent(state.success);
    if (state.success) {
      setPreview(null);
      setPhotoPath(null);
      setUploadErreur(null);
      setCaption("");
    }
  }

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state.success]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setPreview(file ? URL.createObjectURL(file) : null);
    setPhotoPath(null);
    setUploadErreur(null);
    if (!file) return;

    setUploadEnCours(true);
    const resultat = await uploaderPhoto(
      file,
      "chantier-photos",
      (contentType) => obtenirUrlUploadPhotoChantier(chantierId, contentType),
      { recompresser: { maxDimension: 1920, qualite: 0.82 } },
    );
    setUploadEnCours(false);

    if (!resultat.path) {
      setUploadErreur(resultat.error ?? "Impossible d'envoyer la photo.");
      return;
    }
    setPhotoPath(resultat.path);
  }

  return (
    <form ref={formRef} action={formAction} className="space-y-3">
      {state.error && (
        <div className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-inset ring-red-200">
          {state.error}
        </div>
      )}
      <input
        type="file"
        accept="image/*,.heic,.heif"
        required
        onChange={handleFileChange}
        className="block w-full text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-200"
      />
      <input type="hidden" name="photoPath" value={photoPath ?? ""} />
      {preview && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={preview}
          alt="Aperçu de la photo"
          className="h-32 w-32 rounded-md border border-slate-200 object-cover"
        />
      )}
      {uploadEnCours && <p className="text-xs text-slate-500">Envoi de la photo...</p>}
      {uploadErreur && <p className="text-xs text-red-600">{uploadErreur}</p>}
      {photoPath && !uploadEnCours && (
        <p className="text-xs text-green-600">Photo prête ✓</p>
      )}
      <input
        type="text"
        name="caption"
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        placeholder="Légende (optionnel)"
        maxLength={200}
        className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
      />
      <SubmitButton pendingLabel="Envoi..." disabled={!photoPath || uploadEnCours}>
        Ajouter la photo
      </SubmitButton>
    </form>
  );
}
