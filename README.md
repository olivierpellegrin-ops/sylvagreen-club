# SylvaGreen Club

Application web du jeu de simulation d'investissement SylvaGreen : clubs
investisseurs, prise de positions sur des affaires (crédit-bail, capital),
reporting des gains en temps réel, back office animateur.

À terme : PWA puis application mobile, avec un mode simulation (par défaut,
apprentissage obligatoire) et un mode réel (investissements réels sur le fonds
SylvaGreen Capital). Ce dépôt démarre par le mode simulation.

## Briques du chantier

| Brique | Contenu | État |
|---|---|---|
| S1 | Socle technique : Next.js + Prisma + CI | en place |
| S2 | Authentification (code session 6 chiffres, inscription, rôles joueur / animateur) | en place |
| S3 | Modèles du jeu (affaires, positions, échéanciers) | à venir |
| S4+ | Moteur de simulation, catalogue, portefeuille, back office animateur | à venir |

La spécification détaillée et les maquettes sont conservées hors dépôt.

## Stack

- Next.js 15 (App Router) + TypeScript strict
- Auth.js (Authentification Credentials + rôles, sessions JWT)
- Prisma + PostgreSQL 17 (Docker en local)
- Zod pour la validation des données
- Mailpit comme bac à sable emails en développement
- CI GitHub Actions : typecheck + build à chaque push et pull request

## Prérequis

- Node.js 22 LTS
- Git
- Docker Desktop
- VS Code avec les extensions ESLint, Prettier, Prisma

## Installation locale (PowerShell, une commande par ligne)

```powershell
cd $HOME\Documents\projets
git clone https://github.com/olivierpellegrin-ops/sylvagreen-club.git
cd sylvagreen-club
Copy-Item .env.example .env
npm install
docker compose up -d
npm run db:push
npm run db:seed
npm run dev
```

Après `Copy-Item .env.example .env`, renseigner dans `.env` un `AUTH_SECRET`
généré localement (voir `docs/SECRETS.md`). Les autres valeurs par défaut
conviennent au développement local.

L'application démarre sur http://localhost:3500, l'interface Mailpit
sur http://localhost:8026.

## Jeu de données de démonstration

`npm run db:seed` crée, sans rien dupliquer :

- une session de club « Club Démo SylvaGreen » avec le code
  d'invitation **123456** ;
- un compte animateur de démonstration :
  `animateur.demo@sylvagreen.club` (rôle animateur).

La première connexion avec votre propre email et le code 123456 déroule
l'inscription joueur (prénom, nom, téléphone facultatif, consentement) et
crédite l'enveloppe de départ de 200 000,00 €.

## Ports locaux dédiés

La stack SylvaGreen Club n'utilise pas les ports standard, déjà occupés
sur le poste de développement par d'autres environnements (notamment la
stack Chemins et Fontaines) :

| Service | Port local |
|---|---|
| Application Next.js | 3500 |
| PostgreSQL 17 | 5433 |
| Mailpit SMTP | 1026 |
| Mailpit interface web | 8026 |

Le port de l'application est fixé dans les scripts npm (`next dev -p 3500`)
pour éviter la bascule automatique de Next.js vers un port de remplacement
lorsque le port standard est occupé.

## Règles du chantier

- Une brique = une branche + une pull request + CI verte avant merge.
- Jamais de secret dans le dépôt (voir `docs/SECRETS.md`).
- Comptes et services du chantier sous l'adresse
  olivier.pellegrin@sylvagreen-capital.fr (séparation stricte des
  environnements).
- Le fichier `package-lock.json` est committé après le premier
  `npm install` local (il dépasse la taille que l'outillage de push de
  l'agent traite de façon fiable). La CI passera de `npm install` à
  `npm ci` une fois le lock présent.

## Déploiement (à venir)

Phase simulation : Vercel + Neon (région Union européenne). Le dimensionnement
et le passage à un environnement national multi-clubs sont décrits dans la
spécification (annexe B).
