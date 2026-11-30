import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

import BoTabs from "@/components/animation/BoTabs";
import EditorForm from "@/components/animation/EditorForm";

import { createDealAction } from "../actions";

// Éditeur d'affaires du backoffice animateur (maquette BO-10) :
// spécification d'une affaire avant ou pendant la session — carte
// d'identité, calibrage (montant, part de 10 %, clôture à 10
// souscripteurs, apparition), script d'événements et échéancier
// standard rendu en mini-Gantt, recalculé en direct à la saisie.
// La soumission crée l'affaire complète dans la session.

export default async function EditeurPage() {
  const session = await auth();
  if (!session?.user?.sessionId) {
    redirect("/login");
  }
  const role = session.user.role;
  if (role !== "ANIMATOR" && role !== "ADMIN") {
    redirect("/");
  }

  const clubSession = await prisma.clubSession.findUnique({
    where: { id: session.user.sessionId },
    select: { id: true, name: true },
  });
  if (!clubSession) {
    redirect("/login");
  }

  return (
    <main className="anim-page">
      <header className="anim-head">
        <h1>Éditeur d&apos;affaires — {clubSession.name}</h1>
        <p className="muted">
          Spécification d&apos;une affaire : carte d&apos;identité,
          calibrage, script d&apos;événements et échéancier standard.
          Le moteur propose, l&apos;animateur dispose.
        </p>
      </header>
      <BoTabs active="editeur" />

      <EditorForm action={createDealAction} />

      <p className="muted small" style={{ margin: "4px 0 0" }}>
        Une affaire d&apos;apparition au jalon courant est immédiatement
        proposée aux joueurs ; une affaire d&apos;un jalon futur reste
        programmée et s&apos;ouvrira automatiquement le moment venu.
      </p>
    </main>
  );
}
