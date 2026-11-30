// Jeu de données de démonstration local :
// - une session de club avec le code d'invitation 123456
// - un compte animateur de démonstration rattaché à cette session
// Idempotent : relancer npm run db:seed ne duplique rien.

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const CODE = "123456";
const ANIMATOR_EMAIL = "animateur.demo@sylvagreen.club";

async function main() {
  let clubSession = await prisma.clubSession.findUnique({
    where: { invitationCode: CODE },
  });
  if (!clubSession) {
    clubSession = await prisma.clubSession.create({
      data: { name: "Club Démo SylvaGreen", invitationCode: CODE },
    });
    console.log("Session de démonstration créée : " + clubSession.name + " (code " + CODE + ")");
  } else {
    console.log("Session de démonstration déjà présente (code " + CODE + ")");
  }

  let animator = await prisma.user.findUnique({
    where: { email: ANIMATOR_EMAIL },
  });
  if (!animator) {
    animator = await prisma.user.create({
      data: {
        email: ANIMATOR_EMAIL,
        firstName: "Anim",
        lastName: "Démo",
        role: "ANIMATOR",
        consentAt: new Date(),
      },
    });
    console.log("Compte animateur de démonstration créé : " + ANIMATOR_EMAIL);
  }

  const membership = await prisma.membership.findUnique({
    where: {
      userId_sessionId: { userId: animator.id, sessionId: clubSession.id },
    },
  });
  if (!membership) {
    await prisma.membership.create({
      data: { userId: animator.id, sessionId: clubSession.id },
    });
    console.log("Animateur de démonstration rattaché à la session.");
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
