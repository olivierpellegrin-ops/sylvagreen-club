"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { resetSimulation, resolveCurrentStep } from "@/lib/simulation";

// Actions du mini-cockpit animateur (brique S5). Barrière niveau 2 de
// la spec §3.2 bis : la validation explicite de l'animateur est le seul
// déclencheur du calcul global d'une étape ; la révélation d'un
// événement scénarisé maîtrise le suspense (spec §4.3 vue Affaires) ;
// le chrono de pause rythme les temps de saisie.

const CHRONO_PAUSE_SECONDS = 600; // pause de jeu : 10 minutes

async function requireAnimatorSession(): Promise<{ sessionId: string }> {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user?.sessionId || (role !== "ANIMATOR" && role !== "ADMIN")) {
    throw new Error("Action réservée à l'animateur de la session.");
  }
  return { sessionId: session.user.sessionId };
}

export async function validateCurrentStepAction(): Promise<void> {
  const { sessionId } = await requireAnimatorSession();
  await resolveCurrentStep(sessionId);
  revalidatePath("/animation");
  revalidatePath("/");
}

export async function revealEventAction(eventId: string): Promise<void> {
  const { sessionId } = await requireAnimatorSession();
  const event = await prisma.gameEvent.findUnique({
    where: { id: eventId },
    include: { deal: true },
  });
  if (!event || event.deal.sessionId !== sessionId) {
    throw new Error("Événement inconnu dans cette session.");
  }
  await prisma.gameEvent.update({
    where: { id: event.id },
    data: { isRevealed: true },
  });
  revalidatePath("/animation");
  revalidatePath("/");
}

export async function startChronoAction(): Promise<void> {
  const { sessionId } = await requireAnimatorSession();
  await prisma.clubSession.update({
    where: { id: sessionId },
    data: { stepEndsAt: new Date(Date.now() + CHRONO_PAUSE_SECONDS * 1000) },
  });
  revalidatePath("/animation");
  revalidatePath("/");
}

export async function stopChronoAction(): Promise<void> {
  const { sessionId } = await requireAnimatorSession();
  await prisma.clubSession.update({
    where: { id: sessionId },
    data: { stepEndsAt: null },
  });
  revalidatePath("/animation");
  revalidatePath("/");
}

// Réinitialisation de la simulation (outil de démonstration) : remet
// la partie à zéro — jalons réouverts, trésoreries à l'enveloppe de
// départ, positions et journal effacés, événements re-masqués — pour
// rejouer une session complète. Réservée à l'animateur.
export async function resetSimulationAction(): Promise<void> {
  const { sessionId } = await requireAnimatorSession();
  await resetSimulation(sessionId);
  revalidatePath("/animation");
  revalidatePath("/");
  revalidatePath("/portefeuille");
}
