# 1. Analyse du besoin

## 1.1 Objectif

Permettre à des utilisateurs disposant d'un compte et d'un solde (en FCFA) de réaliser des
paiements fiables : pas de double débit, pas de solde négatif, pas d'état incohérent, même en
cas de requêtes simultanées ou d'erreur pendant le traitement.

## 1.2 Acteurs

| Acteur | Description |
|---|---|
| Opérateur / client de l'API | Crée des utilisateurs, soumet des paiements, consulte soldes et historiques (via l'interface Angular ou directement via l'API REST). |
| Système | Valide, exécute et trace les paiements. |

## 1.3 Exigences fonctionnelles

| ID | Exigence | Source |
|---|---|---|
| F1 | Créer / initialiser un utilisateur avec un solde initial | §2 |
| F2 | Effectuer un paiement à partir du solde disponible | §2 |
| F3 | Consulter un paiement à partir de sa référence | §2 |
| F4 | Consulter l'historique des paiements d'un utilisateur | §2 |
| F5 | Consulter le solde disponible d'un utilisateur | §2 |

## 1.4 Règles de gestion

| ID | Règle | Traduction technique |
|---|---|---|
| R1 | Paiement ≤ solde disponible | Débit conditionnel atomique : `findOneAndUpdate({ _id, balance: { $gte: amount } }, { $inc: { balance: -amount } })` |
| R2 | Référence de paiement unique | Référence générée côté serveur (`PAY-<UUID>`) + index unique MongoDB |
| R3 | Une même demande ne débite qu'une fois | Clé d'idempotence obligatoire (`Idempotency-Key`), index unique `{ userId, idempotencyKey }` |
| R4 | Demandes simultanées possibles | Débit atomique au niveau document + transaction MongoDB (conflits d'écriture rejoués automatiquement) |
| R5 | Solde jamais négatif | Condition `balance >= amount` dans la mise à jour + validateur de schéma `min: 0` |
| R6 | Statut de suivi du paiement | `PENDING` → `SUCCEEDED` / `FAILED` (+ motif d'échec) |
| R7 | Une erreur ne laisse pas d'état incohérent | Transaction multi-documents (débit + statut) annulée en cas d'erreur, puis échec tracé |
| R8 | Précision adaptée aux montants | Montants **entiers** (le FCFA/XOF n'a pas de subdivision, exposant ISO 4217 = 0), stockés en `Decimal128` ; jamais de calcul en flottant |

## 1.5 Scénarios d'acceptation

| Scénario | Données | Résultat attendu |
|---|---|---|
| A – Paiement normal | Solde 100 000, paiement 30 000 | Paiement `SUCCEEDED`, solde 70 000 |
| B – Solde insuffisant | Solde 20 000, paiement 35 000 | Paiement `FAILED` (`INSUFFICIENT_FUNDS`), HTTP 422, solde inchangé 20 000 |
| C – Demande répétée | Même requête + même `Idempotency-Key` envoyée N fois | Un seul paiement, un seul débit ; les rejeux renvoient le même paiement |
| D – Demandes simultanées | Solde 100 000, paiements simultanés 80 000 et 50 000 | Exactement un réussit, l'autre échoue (`INSUFFICIENT_FUNDS`) ; solde final 20 000 ou 50 000, jamais négatif |
| E – Erreur pendant le traitement | Panne après le débit, avant la validation | Débit annulé (rollback), paiement `FAILED` (`PROCESSING_ERROR`), solde inchangé |

## 1.6 Exigences non fonctionnelles

- Fiabilité et cohérence des données (ACID).
- Stockage MongoDB (imposé), en replica set pour disposer des transactions.
- Simplicité d'installation : MongoDB via Docker Compose, ou en mémoire sans Docker.
- Testabilité : scénarios A à E couverts par des tests automatisés.
- Validation stricte des entrées (types, bornes, champs inconnus refusés).

## 1.7 Hors périmètre

Authentification, multi-devises, remboursements, crédit/rechargement de solde après création,
paiement entre deux utilisateurs (le bénéficiaire est décrit par un libellé).
