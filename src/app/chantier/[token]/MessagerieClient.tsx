"use client";

import { useEffect, useRef, useState } from "react";
import { useFormState } from "react-dom";
import { sendMessageClient, type PublicActionState } from "./actions";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDateHeure } from "@/lib/format";
import type { Message } from "@/lib/types";

const initialState: PublicActionState = { error: null, success: false };

export function MessagerieClient({
  token,
  messages: messagesInitiaux,
}: {
  token: string;
  messages: Message[];
}) {
  const action = sendMessageClient.bind(null, token);
  const [state, formAction] = useFormState(action, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  // État local affiché immédiatement à l'envoi — voir Messagerie.tsx
  // (composant miroir côté dashboard) pour le détail du raisonnement.
  const [messages, setMessages] = useState(messagesInitiaux);
  // Ajustement pendant le rendu (pas dans un effet) — voir Messagerie.tsx.
  const [messagesServeur, setMessagesServeur] = useState(messagesInitiaux);
  if (messagesInitiaux !== messagesServeur) {
    setMessagesServeur(messagesInitiaux);
    setMessages(messagesInitiaux);
  }

  // Ajustement pendant le rendu (pas dans un effet) : voir Messagerie.tsx.
  const [etatPrecedent, setEtatPrecedent] = useState(state);
  if (state !== etatPrecedent) {
    setEtatPrecedent(state);
    if (state.success && state.message) {
      setMessages((precedents) => [...precedents, state.message!]);
    }
  }

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state.success]);

  return (
    <div className="space-y-4">
      <div className="max-h-64 space-y-3 overflow-y-auto">
        {messages.length === 0 ? (
          <p className="text-sm text-slate-500">
            Aucun message pour le moment.
          </p>
        ) : (
          messages.map((message) => (
            <div
              key={message.id}
              className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                message.auteur === "client"
                  ? "ml-auto bg-[#2563EB] text-white"
                  : "bg-slate-100 text-slate-900"
              }`}
            >
              <p>{message.contenu}</p>
              <p
                className={`mt-1 text-[10px] ${
                  message.auteur === "client" ? "text-blue-100" : "text-slate-400"
                }`}
              >
                {message.auteur === "client" ? "Vous" : "Entreprise"} ·{" "}
                {formatDateHeure(message.created_at)}
              </p>
            </div>
          ))
        )}
      </div>

      <form ref={formRef} action={formAction} className="space-y-2">
        {state.error && (
          <div className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-inset ring-red-200">
            {state.error}
          </div>
        )}
        <div className="flex items-end gap-2">
          <textarea
            name="contenu"
            required
            rows={2}
            maxLength={2000}
            placeholder="Écrire un message..."
            className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
          <SubmitButton pendingLabel="Envoi...">Envoyer</SubmitButton>
        </div>
      </form>
    </div>
  );
}
