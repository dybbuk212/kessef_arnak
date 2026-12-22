# Kessef — Comptabilité marocaine SaaS

**Kessef** est un ERP marocain unique (CGNC + hypermarché) construit en TypeScript
dans un monorepo, hébergé sur Cloudflare Workers, D1, R2, KV et Queues. Le
commerce utilise la même session, le même Worker et la même base tenant que la
comptabilité : POS, achats et stock alimentent le grand livre par des écritures
brouillon soumises à validation humaine.

Il reprend le meilleur de deux logiciels existants — sans porter leur stack —
et les réécrit proprement :

| Source | Ce que Kessef en garde (logique uniquement) |
|---|---|
| **compta.libremen.com** (PHP/mod-perl) | Le flux de saisie clavier d'abord : date **JJMM** auto-complétée, **Espace** sur N° Pièce = numéro automatique, **Espace** sur Libellé = répéter le libellé précédent, validation bloquante si l'écriture est déséquilibrée. |
| **winner-compta-maroc** (desktop legacy) | Le plan comptable **CGNC marocain** (classes 1–8), les journaux (AC, VT, BQ, CA, OD, AN), la TVA (20/14/10/7/0 %), le mapping **Bilan/CPC**, et les règles **EDI SIMPL-IS / SIMPL-TVA**. |

> Cloudflare Workers ne peut pas exécuter PHP, Apache ou mod-perl : tout le
> code ci-dessus est réimplémenté en TypeScript pur (`packages/*`), testé par Vitest.

## Principes non négociables

1. **Argent en centimes entiers.** Chaque montant MAD est un `INTEGER`
   (`120000` = 1 200,00 MAD) en base, en API et dans le XML. Aucun flottant,
   aucun bug d'arrondi dans `SUM(Débit) === SUM(Crédit)`.
2. **Écriture équilibrée garantie à 3 niveaux** : grille web (en tapant) →
   validation API (`@kessef/ledger-engine`) → **trigger SQLite**
   `trg_block_unbalanced_post` qui rejette tout `POST` bancal, même si le code régresse.
3. **Une D1 par entreprise** (+ 1 D1 `control` pour users/orgs/sessions/billing).
   Isolation totale, backup/export d'une société = dump d'une base.
4. **Écritures validées immuables** : jamais d'UPDATE/DELETE ; on contrepasse
   (`POST /entries/:id/reverse`).
5. **Zod partagé** : mêmes schémas de validation navigateur, API et générateurs XML.

## Architecture

```
kessef/
├── apps/api/    Hono sur Workers — auth, tenant-router, routes ledger/EDI, consumer Queue
├── apps/web/    React 19 + Vite + Tailwind — comptabilité et espace commerce hypermarché intégrés
├── packages/
│   ├── ledger-engine/  équilibre, validation, JJMM/Espace, numérotation pièces, lettrage
│   ├── reconciliation/ banque, règlement carte, caisse, achats 3 pièces, stock-vers-livre
│   ├── import-engine/  imports idempotents et validations de lots
│   ├── ma-cgnc/        plan CGNC (seed), ICE/IF, taux TVA, mapping Bilan/CPC
│   ├── ma-edi/         SIMPL-IS / SIMPL-TVA XML (depuis des centimes entiers)
│   ├── db/             schémas Drizzle (control + tenant) + migrations SQL + triggers
│   └── ui/             boutons/inputs partagés
└── scripts/     provision-tenant-d1.ts (onboarding), migrate-tenants.ts
```

- **Control plane** (`CONTROL_DB`) : `users`, `sessions`, `organizations` (avec
  `d1_binding_name`), `memberships`, `edi_jobs`.
- **Tenant plane** (1 D1/entreprise) : `fiscal_years`, `journals`, `accounts`,
  `tiers`, `journal_entries`, `entry_lines`.
- **Fichiers** : factures scannées, PDF/XML générés → **R2**. Résolution
  org→D1 en cache **KV** (5 min), invalidée aux changements de membership.
- **Async** : import de masse, clôture annuelle, génération XML → **Queues**
  (`kessef-edi-jobs`, DLQ incluse).

## Raccourcis de saisie (grille journal)

| Touche | Effet |
|---|---|
| `2112` + Tab/Entrée | Date → `2026-12-21` (année de l'exercice) |
| Espace (N° Pièce vide) | Numéro automatique `VT-2026-00042` (assigné atomiquement côté serveur) |
| Espace (Libellé vide) | Répète le libellé de la ligne précédente |
| `=` (montant vide) | Remplit exactement le montant manquant pour équilibrer |
| Ctrl+Entrée | Valider (bloqué si déséquilibré) |

## Démarrage rapide

```bash
pnpm install

# Tests des packages purs (ledger, CGNC, EDI) — aucun Cloudflare requis
pnpm test

# Web en démo locale (données fictives, 100 % navigateur)
pnpm --filter @kessef/web dev        # http://localhost:5173

# API + D1 locales (Wrangler simule D1/R2/KV/Queues)
pnpm --filter @kessef/api dev        # http://localhost:8787
```

### Brancher un vrai tenant

```bash
# 1) Créer la D1 du tenant, appliquer les migrations, semer le CGNC,
#    enregistrer l'organisation dans CONTROL_DB
npx tsx scripts/provision-tenant-d1.ts \
  --slug atlas-negoce --name "Atlas Négoce SARL" \
  --ice 001234567890123 --if 1234567 \
  --binding TENANT_DB_001 --owner-user-id <uuid>

# 2) Coller le bloc [[d1_databases]] imprimé dans apps/api/wrangler.toml
# 3) Redéployer
pnpm --filter @kessef/api deploy
```

## API (résumé)

```
POST /api/auth/register | login | logout        GET  /api/auth/me
GET  /api/orgs                                  POST /api/orgs
GET  /api/ledger/accounts[/:code]
GET  /api/ledger/journals[/fiscal-years]        POST /api/ledger/journals/fiscal-years
GET  /api/ledger/entries                        GET  /api/ledger/entries/:id
POST /api/ledger/entries            -> 201 {pieceNumber,status,auditHash} | 400 ENTRY_UNBALANCED | 409 PIECE_SEQUENCE_CONFLICT
POST /api/ledger/entries/:id/post   POST /api/ledger/entries/:id/reverse   DELETE /api/ledger/entries/:id (draft only)
GET  /api/ledger/reports/balance | grand-livre | journal-general
POST /api/ledger/edi/simpl-is | simpl-tva       GET  /api/ledger/edi/jobs[/:id/download]
```

Authentification : cookie de session HttpOnly `SameSite=Lax` (hash SHA-256 au
repos, mot de passe scrypt via `@noble/hashes`), header `X-Kessef-Org-Id` pour
sélectionner l'entreprise active. Le rôle `viewer` est en lecture seule.

## Tests

```bash
pnpm test         # Vitest across API, payroll, CGNC, ledger, import and EDI
```

Les triggers SQL sont vérifiables sur SQLite local (les migrations
`packages/db/migrations/**` sont du SQL standard, sans syntaxe propriétaire).


## Modules ajoutés : Banque & Import en masse

- **Rapprochement bancaire** (`apps/web` → page « Banque », API `/api/ledger/bank/*`) :
  import de lignes de relevé signées (centimes), suggestions par montant exact +
  date + libellé/tiers (`packages/ledger-engine/src/reconciliation.ts`),
  approbation humaine → lettrage des deux côtés. Même esprit que le tableau
  « Mismatches found » de la référence : candidats surlignés, score, « pourquoi ».
- **Import Excel/CSV en masse** (`packages/import-engine`, page « Import Excel »,
  API `/api/ledger/imports`) : `.xlsx` converti en CSV dans le navigateur
  (SheetJS, chargé à la demande), parsing `;`/`,` + dates JJMM/FR/ISO,
  regroupement Date+Journal+Pièce, validation débit=crédit par écriture.
  En production : fichier → R2 → **Queue `kessef-import-jobs`** → écritures en
  **brouillon** dans la D1 du tenant + rapport JSON dans R2. Rien n'est posté
  automatiquement.

## Commerce hypermarché

Le commerce est un module de ce même monorepo et du même ERP. Il n'a pas de
deuxième serveur, deuxième authentification ou deuxième ledger. La page
`/commerce` (menu « Magasin ») lit les magasins, références de stock et clôtures
POS depuis les routes `/api/commerce/*` du même Worker, routées vers la base D1
de l'entreprise active. Les écritures commerciales doivent rejoindre les
journaux existants sous forme de brouillons; le déploiement garde cette étape
incomplète tant que les règles CGNC et le workflow de validation ne sont pas
terminés.

`@kessef/reconciliation` centralise les suggestions bancaires et les règles de
revue settlement carte, dépôt de caisse, rapprochement trois pièces et stock
contre grand livre. L'API `/api/commerce` expose les magasins, caisses, produits,
stock disponible et les Z-clôtures POS idempotentes. Les écritures comptables
restent à créer en brouillon via une règle CGNC validée par le comptable; une
suggestion ou une clôture importée ne poste rien automatiquement.

## Build & déploiement (Git + Cloudflare)

Voir **[DEPLOY.md](./DEPLOY.md)** pour le Worker unique avec web assets,
local checks, migration/backup order, and the manually approved GitHub deploy.
See **[MERGE_INVENTORY.md](docs/MERGE_INVENTORY.md)** for the Enterprise merge
decisions and remaining operational work.

## ⚠ Avant un dépôt réel à la DGI

Vérifiez les noms d'éléments XML SIMPL-IS/SIMPL-TVA (`packages/ma-edi`) et le
mapping liasse (`packages/ma-cgnc/src/statements-map.ts`) contre le cahier des
charges EDI en vigueur et avec votre fiduciaire. La logique métier est fidèle,
les balises doivent suivre la spec officielle du moment.
