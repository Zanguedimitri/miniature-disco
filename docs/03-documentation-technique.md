# 3. Documentation technique

## 3.1 Fonctionnement général

1. Un utilisateur est créé avec un solde initial (`POST /api/users`).
2. Le client soumet un paiement (`POST /api/payments`) avec une **clé d'idempotence**
   (`Idempotency-Key`) qui identifie la demande.
3. Le serveur enregistre la demande en `PENDING` avec une **référence unique** `PAY-<UUID>`.
4. Dans **une transaction MongoDB**, il débite le solde *si et seulement si* il est suffisant,
   exécute l'étape de traitement, puis passe le paiement en `SUCCEEDED`.
5. Si le solde est insuffisant ou qu'une erreur survient, la transaction est annulée et le
   paiement passe en `FAILED` avec son motif (`INSUFFICIENT_FUNDS` / `PROCESSING_ERROR`).
6. Le paiement, le solde et l'historique sont consultables à tout moment.

Le code métier se trouve dans [`backend/src/payments/payments.service.ts`](../backend/src/payments/payments.service.ts).

## 3.2 Comment chaque règle est garantie

| Règle | Mécanisme | Où |
|---|---|---|
| Paiement ≤ solde | Débit **conditionnel atomique** : `findOneAndUpdate({ _id, balance: { $gte: amount } }, { $inc: { balance: -amount } })`. Le test et la modification forment une seule opération sur le document. | `PaymentsService.execute` |
| Solde jamais négatif | La condition ci-dessus, **plus** un validateur `$jsonSchema` (`balance ≥ 0`) installé sur la collection : même une écriture qui contournerait l'application est refusée par MongoDB (vérifié par un test). | `UsersService.onModuleInit` |
| Référence unique | Générée côté serveur (`PAY-` + UUID v4) et utilisée comme `_id` : l'unicité est imposée par la base. | `payment.schema.ts` |
| Pas de double débit | Index **unique** `{ userId, idempotencyKey }`. Une demande répétée heurte l'index (erreur `E11000`) et on renvoie le paiement existant au lieu d'en créer un. Une même clé avec un contenu différent (empreinte SHA-256) → 409. Valable même pour des doublons **simultanés** et avec plusieurs instances de l'API. | `PaymentsService.pay` / `replay` |
| Demandes simultanées | Débit atomique + transactions : deux transactions qui modifient le même utilisateur entrent en conflit d'écriture ; MongoDB en annule une, `session.withTransaction` la rejoue et elle relit le solde à jour. Aucune perte de mise à jour possible. | `PaymentsService.execute` |
| Statut de suivi | `PENDING` → `SUCCEEDED` / `FAILED` + `failureReason`, avec `balanceBefore` / `balanceAfter` et horodatages. Toutes les transitions sont conditionnées à `status = PENDING` (pas de retour en arrière). | `payment.schema.ts` |
| Pas d'état incohérent | Le débit et le passage à `SUCCEEDED` sont **dans la même transaction** : soit les deux sont validés, soit aucun. Invariant : *un utilisateur est débité ⇔ le paiement est `SUCCEEDED`*. | `PaymentsService.execute` |
| Précision des montants | Le FCFA (XOF) n'a pas de subdivision : montants **entiers** validés (`@IsInt`, ≤ 10¹²), stockés en `Decimal128` (décimal exact de MongoDB), calculs en `BigInt`. Les décimaux, textes et valeurs négatives sont refusés (400). | `common/money.ts`, DTO |

## 3.3 Choix techniques

**NestJS** — structure modulaire (un module par agrégat), injection de dépendances qui rend
l'étape de traitement remplaçable (indispensable pour tester la panne du scénario E),
validation déclarative des entrées (`class-validator`, champs inconnus refusés).

**MongoDB en replica set** — les transactions multi-documents (débit du solde + mise à jour du
paiement) n'existent qu'en replica set. Un replica set à un seul nœud suffit pour le
développement (`docker-compose.yml`). Les opérations critiques (débit) utilisent le driver
natif pour une sémantique explicite et sans conversion implicite.

**Enregistrer la demande avant de la traiter** — le paiement est inséré en `PENDING` *avant*
la transaction. Cela donne un statut observable, une trace de chaque tentative (y compris
refusée) et surtout permet à l'index unique de jouer le rôle de verrou d'idempotence.

**Clé d'idempotence fournie par le client** — seul le client sait que deux requêtes sont « la
même demande » (nouvelle tentative après un timeout, double clic…). Le frontend génère une clé
par intention de paiement et la conserve en cas d'erreur réseau, pour pouvoir réessayer sans
risque.

**Gestion d'erreur défensive** — en cas d'erreur, le paiement est marqué `FAILED` uniquement
s'il est encore `PENDING` : si la transaction avait en réalité abouti (ex. réponse de commit
perdue puis rejouée), son statut `SUCCEEDED` n'est pas écrasé.

**Tests contre une vraie base** — les tests end-to-end démarrent un replica set MongoDB en
mémoire (`mongodb-memory-server`) et appellent l'API HTTP réelle : les transactions, index
uniques, conflits d'écriture et validateurs sont réellement exercés, sans dépendance externe.

**Angular** — composants autonomes, signaux, formulaires réactifs. L'interface expose aussi des
démonstrations des scénarios C (renvoi de la même demande), D (deux paiements simultanés) et
E (simulation de panne).

## 3.4 Codes HTTP

| Situation | Code | `error` |
|---|---|---|
| Paiement réussi | 201 | — |
| Rejeu d'une demande déjà réussie | 200 + `Idempotent-Replayed: true` | — |
| Données invalides | 400 | `Bad Request` / `INVALID_IDEMPOTENCY_KEY` |
| Utilisateur / paiement inconnu | 404 | `USER_NOT_FOUND` / `PAYMENT_NOT_FOUND` |
| Clé réutilisée pour une autre demande | 409 | `IDEMPOTENCY_KEY_REUSED` |
| Même demande encore en cours de traitement | 409 | `PAYMENT_IN_PROGRESS` |
| Solde insuffisant | 422 | `INSUFFICIENT_FUNDS` |
| Erreur pendant le traitement (débit annulé) | 500 | `PROCESSING_ERROR` |

Les réponses d'échec d'un paiement contiennent le paiement (`payment`) et donc sa référence.

## 3.5 Limites et pistes d'amélioration

- **Paiements restés `PENDING`** : si le processus s'arrête brutalement entre l'enregistrement
  et la transaction, le paiement reste `PENDING` (sans débit, l'invariant tient). En production,
  une tâche de réconciliation les passerait en `FAILED` au-delà d'un délai.
- Un paiement `FAILED` est définitif : une nouvelle tentative utilise une nouvelle clé.
- Pas d'authentification, de crédit de solde ni de remboursement (hors périmètre).
- Production : journal comptable (ledger) en double écriture, expiration des clés
  d'idempotence, observabilité (traces, métriques), limitation de débit.
