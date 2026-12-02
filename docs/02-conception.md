# 2. Conception

## 2.1 Architecture

```
┌──────────────────────┐   HTTP/JSON    ┌───────────────────────────────────────────┐      ┌───────────────────┐
│ Frontend Angular     │ ─────────────▶ │ Backend NestJS (/api)                     │ ───▶ │ MongoDB           │
│ (port 4200)          │                │  UsersModule    → UsersController/Service │      │ (replica set,     │
│ - Utilisateurs       │                │  PaymentsModule → PaymentsController/     │      │  transactions)    │
│ - Paiement           │                │                   PaymentsService         │      │  users            │
│ - Recherche/Historique│               │  ValidationPipe, filtre d'erreurs global  │      │  payments         │
└──────────────────────┘                └───────────────────────────────────────────┘      └───────────────────┘
```

- **Backend** : NestJS (TypeScript), Mongoose (`@nestjs/mongoose`), validation `class-validator`.
- **Découpage** : un module par agrégat (`users`, `payments`). Les contrôleurs ne font que du
  transport HTTP ; toutes les règles de gestion sont dans les services.
- **Frontend** : Angular (composants autonomes, signaux, `HttpClient`), proxy de dev vers l'API.

## 2.2 Modèle de données

### Collection `users`

| Champ | Type | Contraintes |
|---|---|---|
| `_id` | string (UUID) | clé primaire |
| `name` | string | obligatoire, 1–100 caractères |
| `balance` | Decimal128 | obligatoire, ≥ 0 |
| `currency` | string | `XOF` |
| `createdAt`, `updatedAt` | Date | horodatage automatique |

### Collection `payments`

| Champ | Type | Contraintes |
|---|---|---|
| `_id` (exposé `reference`) | string `PAY-<UUID>` | clé primaire → unicité de la référence |
| `userId` | string | référence vers `users` |
| `amount` | Decimal128 | > 0, entier |
| `currency` | string | `XOF` |
| `description` | string | optionnel |
| `status` | enum | `PENDING`, `SUCCEEDED`, `FAILED` |
| `failureReason` | enum \| null | `INSUFFICIENT_FUNDS`, `PROCESSING_ERROR` |
| `idempotencyKey` | string | fournie par le client |
| `requestHash` | string | SHA-256 du contenu de la demande |
| `balanceBefore`, `balanceAfter` | Decimal128 \| null | renseignés si `SUCCEEDED` |
| `createdAt`, `updatedAt` | Date | |

Index : `{ userId: 1, idempotencyKey: 1 }` **unique** ; `{ userId: 1, createdAt: -1 }` pour l'historique.

## 2.3 Cycle de vie d'un paiement

```
            ┌──────────── débit + statut dans la même transaction ───────────┐
 demande ─▶ PENDING ─────────────────────────────────────────────────────▶ SUCCEEDED
              │
              ├── solde insuffisant ─────────────────────────────────────▶ FAILED (INSUFFICIENT_FUNDS)
              └── erreur technique → transaction annulée ───────────────▶ FAILED (PROCESSING_ERROR)
```

Invariant central : **un utilisateur est débité si et seulement si le paiement est `SUCCEEDED`**,
car le débit et le passage à `SUCCEEDED` sont validés (ou annulés) ensemble.

## 2.4 Algorithme de paiement

1. Valider la demande (`userId`, `amount` entier > 0, `description`) et l'en-tête `Idempotency-Key`.
2. Vérifier que l'utilisateur existe (sinon 404).
3. Calculer `requestHash = sha256({ userId, amount, description })`.
4. **Enregistrer la demande** : insérer le paiement en `PENDING`.
   - Si l'index unique `{ userId, idempotencyKey }` est violé, la demande a déjà été reçue :
     - contenu différent (`requestHash` ≠) → **409** `IDEMPOTENCY_KEY_REUSED` ;
     - paiement encore `PENDING` → **409** `PAYMENT_IN_PROGRESS` ;
     - sinon → on renvoie le paiement existant (**rejeu**, en-tête `Idempotent-Replayed: true`),
       **sans nouveau débit**.
5. **Transaction MongoDB** (`session.withTransaction`) :
   1. débit conditionnel atomique
      `users.findOneAndUpdate({ _id, balance: { $gte: amount } }, { $inc: { balance: -amount } })` ;
      aucun document modifié → solde insuffisant ;
   2. étape de traitement (`PaymentProcessor.process`, point d'extension/injection de panne) ;
   3. passage du paiement à `SUCCEEDED` (+ `balanceBefore` / `balanceAfter`), conditionné à `status = PENDING`.
6. Selon l'issue :
   - succès → **201** ;
   - solde insuffisant → paiement `FAILED / INSUFFICIENT_FUNDS` → **422** ;
   - exception → la transaction est annulée (le débit disparaît), paiement
     `FAILED / PROCESSING_ERROR` → **500** avec la référence.

### Gestion de la concurrence (scénario D)

- Le débit est **une seule opération atomique** sur le document utilisateur : la vérification du
  solde et la décrémentation ne peuvent pas être entrelacées avec une autre requête.
- Deux transactions qui débitent le même utilisateur entrent en **conflit d'écriture** ; MongoDB en
  annule une, que `withTransaction` rejoue : elle relit alors le solde à jour.
- Résultat pour 100 000 FCFA avec 80 000 et 50 000 simultanés : un seul paiement passe.

### Idempotence (scénario C)

La clé d'idempotence est générée par le client (UUID) **une fois par intention de paiement** et
renvoyée telle quelle en cas de nouvelle tentative (timeout, double clic…). L'index unique rend la
garantie valable même pour des doublons simultanés et même avec plusieurs instances de l'API.

Un paiement `FAILED` est définitif : retenter après un échec nécessite une **nouvelle** clé (nouvelle demande).

### Précision des montants

Le franc CFA (XOF) n'a pas de subdivision : les montants sont des **entiers** validés
(`Number.isSafeInteger`, borne max 10¹²). Ils sont stockés en `Decimal128` (type décimal exact de
MongoDB) et toute arithmétique sur le solde est faite par MongoDB (`$inc`) sur ce type décimal :
aucun calcul en virgule flottante.

## 2.5 API REST (préfixe `/api`)

| Méthode | Route | Description | Codes |
|---|---|---|---|
| POST | `/users` | Créer un utilisateur `{ name, initialBalance }` | 201, 400 |
| GET | `/users` | Lister les utilisateurs | 200 |
| GET | `/users/:id` | Détail d'un utilisateur | 200, 404 |
| GET | `/users/:id/balance` | Solde disponible | 200, 404 |
| GET | `/users/:id/payments` | Historique (plus récent d'abord, filtre `status`, pagination `limit`/`offset`) | 200, 404 |
| POST | `/payments` | Effectuer un paiement `{ userId, amount, description? }` + en-tête `Idempotency-Key` | 201, 200 (rejeu), 400, 404, 409, 422, 500 |
| GET | `/payments/:reference` | Consulter un paiement | 200, 404 |

Format d'erreur uniforme :

```json
{ "statusCode": 422, "error": "INSUFFICIENT_FUNDS", "message": "Solde insuffisant", "payment": { "...": "..." } }
```

## 2.6 Stratégie de tests

- **Tests unitaires** (`PaymentsService`) : règles de gestion, idempotence, échec du traitement.
- **Tests end-to-end** (API HTTP réelle + MongoDB replica set en mémoire) : scénarios A à E,
  validation des entrées, consultation, historique.
- Le scénario E est simulé en remplaçant le `PaymentProcessor` par une implémentation qui lève une
  exception **après** le débit, pour prouver que le rollback a bien lieu.
