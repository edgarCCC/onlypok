# OnlyPok

Plateforme française de coaching, de formations et d'entraînement au poker (marketplace de coachs, trainer préflop, tracker de mains).

## Stack

Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind 4, Supabase (base, auth, RLS), Stripe (paiements, Connect), Resend (emails), Daily (visio), Vercel (hébergement, cron). Tests : Playwright.

> Cette version de Next.js a des changements incompatibles : lire `node_modules/next/dist/docs/` avant de coder (voir `AGENTS.md`).

## Installation

Node 24 (version utilisée par la CI).

```bash
npm ci
cp .env.example .env.local   # puis remplir les valeurs
npm run dev                  # http://localhost:3000
```

Toutes les variables sont décrites une par une dans `.env.example`. Ne jamais committer `.env.local`.

## Scripts (`package.json`)

| Commande | Rôle |
|---|---|
| `npm run dev` | serveur de développement (Turbopack, 4 Go de mémoire) |
| `npm run build` | build de production |
| `npm run start` | serveur de production (après `build`) |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |

Les scripts de `scripts/*.mjs` (données de démonstration, génération des spots) se lancent avec `node scripts/<fichier>.mjs` ; les `seed-*` lisent `.env.local` et écrivent dans la base configurée : à n'utiliser que sur une base de test. [À VÉRIFIER] usage détaillé de chacun.

## Tests

Tests unitaires (Playwright, sans serveur) :

```bash
E2E_BASE_URL=http://127.0.0.1:9 npx playwright test tests/e2e/tracker-engine.spec.ts --workers=1
```

Tests navigateur : sans `E2E_BASE_URL`, Playwright lance `next dev` lui-même (`playwright.config.ts`) :

```bash
npx playwright test <fichier> --workers=1
```

`E2E_BASE_URL` peut aussi pointer vers un serveur déjà lancé (ex. un build de production). Sur une machine chargée, ajouter `--timeout=150000`.

## Migrations SQL

Les fichiers sont dans `sql/`. Ils s'exécutent à la main dans le SQL Editor de Supabase, jamais avant que le code correspondant soit sur `main` et déployé (la base est partagée avec la production). L'ordre en cours est dans `.claude/finalisation/BACKLOG.md`, section 9.

## Tâches planifiées

- Rappels de séance : cron Vercel quotidien à 07:00 UTC, route `/api/cron/session-reminders` (`vercel.json`).
- Expiration des demandes de coaching (48 h sans réponse, remboursement) : GitHub Actions toutes les heures, `.github/workflows/expire-requests.yml`, route `/api/cron/expire-requests`. Ne tourne que depuis `main`.
- Secrets : `CRON_SECRET` (même valeur sur Vercel et dans les secrets GitHub) et `APP_URL` (secret GitHub, sans `/` final, ex. `https://onlypok.com`).

## Webhook Stripe

Endpoint : `/api/stripe/webhook`, avec son secret dans `STRIPE_WEBHOOK_SECRET`. Événements à cocher :

- `checkout.session.completed`
- `charge.refunded`
- `charge.dispute.created`
- `payment_intent.payment_failed`
- `checkout.session.expired`

En local : [À VÉRIFIER] relais via Stripe CLI (`stripe listen --forward-to localhost:3000/api/stripe/webhook`).

## Déploiement

Hébergé sur Vercel. Définir sur Vercel les variables de `.env.example` (au minimum celles marquées obligatoires, dont `CRON_SECRET`), puis déployer depuis `main`. Les cron Vercel viennent de `vercel.json`. [À VÉRIFIER] réglages du projet Vercel (branche de production, domaines).

## Règles du projet

- `AGENTS.md` : règles pour les agents et mise en garde sur Next.js.
- `.claude/ORGANISATION.md` : organisation de l'équipe d'agents et répartition des tâches.
- `CLAUDE.md` : instructions du projet pour Claude Code.
- Tout est rédigé en français.
