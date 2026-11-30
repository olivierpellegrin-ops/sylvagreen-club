import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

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
    select: { id: true },
  });
  if (!clubSession) {
    redirect("/login");
  }

  return <EditorForm action={createDealAction} />;
}
