# Mini-système de paiement

Application permettant à des utilisateurs disposant d'un solde (en FCFA) d'effectuer des
paiements de manière fiable : pas de double débit, pas de solde négatif, cohérence garantie en
cas de demandes simultanées ou d'erreur pendant le traitement.

| Couche | Technologie |
|---|---|
| Backend (API REST) | NestJS 12 · TypeScript · Mongoose |
| Base de données | MongoDB 8 (replica set, pour les transactions) |
| Frontend | Angular 22 |
| Tests | Vitest + Supertest (API réelle + MongoDB en mémoire) |

```
.
├── backend/            API NestJS
│   ├── src/users/      utilisateurs et soldes
│   ├── src/payments/   paiements (cœur métier : payments.service.ts)
│   ├── src/common/     manipulation des montants
│   └── test/           tests end-to-end des scénarios A à E
├── frontend/           interface Angular
├── docs/               analyse, conception, documentation technique
├── docker-compose.yml  MongoDB en replica set
└── netlify.toml        déploiement Netlify (voir § 7)
```

Documentation :
[1. Analyse du besoin](docs/01-analyse.md) ·
[2. Conception](docs/02-conception.md) ·
[3. Documentation technique et choix](docs/03-documentation-technique.md)

---

## 1. Prérequis

- **Node.js ≥ 22** (testé avec Node 24) et npm ≥ 10
- **Au choix** pour MongoDB :
  - Docker (recommandé), **ou**
  - rien : le mode « en mémoire » télécharge et démarre automatiquement un MongoDB local.

## 2. Installation

```bash
cd backend  && npm install
cd ../frontend && npm install
```

> `mongodb-memory-server` (tests et mode en mémoire) télécharge un binaire MongoDB au premier
> lancement (plusieurs centaines de Mo). Si MongoDB est déjà installé sur la machine, on peut
> l'utiliser directement et éviter ce téléchargement :
>
> ```powershell
> $env:MONGOMS_SYSTEM_BINARY = "C:\Program Files\MongoDB\Server\8.0\bin\mongod.exe"
> ```

## 3. Exécution

### Option A — avec Docker (MongoDB persistant)

```bash
docker compose up -d          # à la racine : MongoDB en replica set "rs0" sur le port 27017
cd backend && npm run start:dev
```

L'API utilise par défaut `mongodb://localhost:27017/payments?replicaSet=rs0`
(modifiable via la variable `MONGODB_URI`).

### Option B — sans Docker (MongoDB en mémoire)

```bash
cd backend && npm run start:mem
```

Les données sont perdues à l'arrêt. Ce mode active aussi la simulation de panne (scénario E).

> Sans rechargement à chaud : `npm run build` puis `node dist/main-memory.js`.

### Frontend

```bash
cd frontend && npm start
```

Ouvrir **http://localhost:4200**. Les appels `/api` sont relayés vers `http://localhost:3000`.

### Variables d'environnement (backend)

| Variable | Défaut | Rôle |
|---|---|---|
| `MONGODB_URI` | `mongodb://localhost:27017/payments?replicaSet=rs0` | Connexion MongoDB (replica set obligatoire) |
| `PORT` | `3000` | Port HTTP de l'API |
| `PAYMENT_FAILURE_SIMULATION` | `false` (`true` avec `start:mem`) | Autorise l'en-tête `X-Simulate-Failure: true` |
| `MONGO_IN_MEMORY` | `false` | Démarre un MongoDB en mémoire |

## 4. Tests automatisés

```bash
cd backend
npm test            # tests unitaires (montants)
npm run test:e2e    # tests end-to-end : API HTTP réelle + MongoDB replica set en mémoire

cd ../frontend
npm test            # tests du frontend (client API, formatage)
```

Les tests end-to-end n'ont besoin ni de Docker ni d'un MongoDB installé.

| Scénario | Test(s) dans `backend/test/payments.e2e-spec.ts` |
|---|---|
| A – Paiement normal | 100 000 − 30 000 → `SUCCEEDED`, solde 70 000, consultation et historique |
| B – Solde insuffisant | 20 000, paiement 35 000 → 422, `FAILED/INSUFFICIENT_FUNDS`, solde inchangé |
| C – Demande répétée | même demande ×5 (séquentiel) et ×10 (simultané) → un seul débit ; clé réutilisée pour un autre montant → 409 |
| D – Demandes simultanées | 80 000 et 50 000 simultanés sur 100 000 → un seul passe ; charge : 25 × 10 000 → exactement 10 réussites, solde 0 |
| E – Erreur pendant le traitement | panne injectée **après** le débit → 500, `FAILED/PROCESSING_ERROR`, débit annulé, solde inchangé |

## 5. Tester manuellement les fonctionnalités

### Via l'interface (http://localhost:4200)

1. **Utilisateurs** : créer « Awa » avec 100 000 FCFA, puis cliquer sur *Ouvrir*.
2. **Scénario A** : payer 30 000 → « Paiement effectué », solde 70 000.
3. **Scénario B** : payer 500 000 → « solde insuffisant », solde inchangé.
4. **Scénario C** : après un paiement, cliquer *Renvoyer la dernière demande* → « Paiement déjà
   effectué · rejeu idempotent », le solde ne bouge pas.
5. **Scénario D** : sur un utilisateur à 100 000, bloc *Demandes simultanées* (80 000 / 50 000)
   → un paiement réussi, l'autre refusé.
6. **Scénario E** (mode `start:mem`) : cocher *Simuler une panne*, payer → « Paiement annulé »,
   solde inchangé, paiement `FAILED` dans l'historique.
7. **Consultation** : cliquer une référence ou utiliser *Rechercher un paiement*.

### Via l'API (curl)

```bash
# Créer un utilisateur
curl -s -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" -d '{"name":"Awa","initialBalance":100000}'
# → {"id":"<USER_ID>","name":"Awa","balance":100000,"currency":"XOF",...}

# Payer (la clé d'idempotence identifie la demande)
curl -s -i -X POST http://localhost:3000/api/payments \
  -H "Content-Type: application/json" -H "Idempotency-Key: commande-42" \
  -d '{"userId":"<USER_ID>","amount":30000,"description":"Facture"}'
# → 201 {"reference":"PAY-…","status":"SUCCEEDED","balanceAfter":70000,...}
# Renvoyer EXACTEMENT la même commande → 200 + en-tête Idempotent-Replayed: true, pas de nouveau débit

# Consulter un paiement, le solde, l'historique
curl -s http://localhost:3000/api/payments/<REFERENCE>
curl -s http://localhost:3000/api/users/<USER_ID>/balance
curl -s "http://localhost:3000/api/users/<USER_ID>/payments?status=SUCCEEDED&limit=10&offset=0"

# Scénario E (si PAYMENT_FAILURE_SIMULATION=true)
curl -s -i -X POST http://localhost:3000/api/payments \
  -H "Content-Type: application/json" -H "Idempotency-Key: panne-1" -H "X-Simulate-Failure: true" \
  -d '{"userId":"<USER_ID>","amount":1000}'
# → 500 {"error":"PROCESSING_ERROR","payment":{"status":"FAILED",...}} ; solde inchangé
```

## 6. Référence de l'API

| Méthode | Route | Description | Réponses |
|---|---|---|---|
| POST | `/api/users` | Créer un utilisateur `{ name, initialBalance }` | 201, 400 |
| GET | `/api/users` | Lister les utilisateurs | 200 |
| GET | `/api/users/:id` | Détail d'un utilisateur | 200, 404 |
| GET | `/api/users/:id/balance` | Solde disponible | 200, 404 |
| GET | `/api/users/:id/payments` | Historique (`status`, `limit` ≤ 100, `offset`) | 200, 404 |
| POST | `/api/payments` | Payer `{ userId, amount, description? }` + en-tête **`Idempotency-Key`** | 201, 200 (rejeu), 400, 404, 409, 422, 500 |
| GET | `/api/payments/:reference` | Consulter un paiement | 200, 404 |

Codes métier renvoyés dans le champ `error` : `INSUFFICIENT_FUNDS`, `PROCESSING_ERROR`,
`IDEMPOTENCY_KEY_REUSED`, `PAYMENT_IN_PROGRESS`, `INVALID_IDEMPOTENCY_KEY`, `USER_NOT_FOUND`,
`PAYMENT_NOT_FOUND`.

## 7. Déploiement gratuit (Netlify + MongoDB Atlas)

Tout le code est hébergé sur **Netlify** : le frontend Angular est servi comme site statique et
l'API NestJS tourne dans une **Netlify Function** (`backend/netlify/functions/api.mjs`, route
`/api/*`). Le frontend et l'API partagent le même domaine, il n'y a donc pas de CORS. La base de
données est hébergée sur **MongoDB Atlas** (offre gratuite M0), qui est toujours en replica set et
prend donc en charge les transactions.

### 7.1 MongoDB Atlas
1. Créer un cluster **M0 Free** sur https://cloud.mongodb.com.
2. *Database Access* : créer un utilisateur avec le rôle « Read and write to any database ».
3. *Network Access* : autoriser `0.0.0.0/0`. Les fonctions Netlify n'ont pas d'adresse IP fixe.
4. *Connect → Drivers* : copier l'URI et y ajouter le nom de la base, par exemple
   `mongodb+srv://<user>:<mot-de-passe>@cluster0.xxxxx.mongodb.net/payments?retryWrites=true&w=majority`.

### 7.2 Netlify
Toute la configuration est dans `netlify.toml` (build, dossier publié, fonction, redirection SPA).

- **Depuis GitHub** : *Add new site → Import an existing project*, choisir le dépôt et garder les
  réglages proposés.
- **Ou en ligne de commande** :
  ```bash
  npx netlify-cli login
  npx netlify-cli init          # crée et lie le site
  npx netlify-cli deploy --build --prod
  ```

Variables d'environnement à définir (*Site configuration → Environment variables*) :

| Variable | Valeur |
|---|---|
| `MONGODB_URI` | l'URI Atlas ci-dessus, avec accès à la portée **Functions** |
| `PAYMENT_FAILURE_SIMULATION` | `true` pour pouvoir montrer le scénario E (optionnel) |

Redéployer après avoir défini les variables, puis vérifier que `https://<site>.netlify.app/api/users`
renvoie `[]`.

### 7.3 Limites
- **Démarrage à froid** : le premier appel après une période d'inactivité prend 1 à 3 s, le temps
  de démarrer Nest et de se connecter à Atlas.
- **10 s maximum par requête** (offre gratuite), ce qui est largement suffisant pour un paiement.
- Plusieurs instances de la fonction peuvent s'exécuter en parallèle. La cohérence des paiements
  n'en dépend pas, car elle est garantie par MongoDB : débit conditionnel atomique, transaction et
  index unique d'idempotence.
- L'API n'a pas d'authentification : un tel déploiement convient pour une démonstration, pas pour
  de vrais fonds.
