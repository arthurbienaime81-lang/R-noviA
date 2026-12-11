import { redirect } from "next/navigation";

// Le middleware (src/proxy.ts) redirige déjà un utilisateur connecté qui
// arrive sur /login vers /dashboard : une seule redirection ici couvre donc
// les deux cas (visiteur -> connexion, déjà connecté -> tableau de bord).
export default function Home() {
  redirect("/login");
}
