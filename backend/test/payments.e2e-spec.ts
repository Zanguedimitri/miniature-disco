import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PaymentProcessor, ProcessingContext } from '../src/payments/payment-processor.js';
import { configureApp } from '../src/setup.js';

/** Processeur contrôlable : permet de provoquer une panne APRÈS le débit (scénario E). */
class ControllableProcessor extends PaymentProcessor {
  fail = false;
  calls = 0;
  async process(_context: ProcessingContext): Promise<void> {
    this.calls++;
    if (this.fail) throw new Error('Panne du service de traitement');
  }
}

describe('API de paiement (e2e)', () => {
  let replSet: MongoMemoryReplSet;
  let app: INestApplication<App>;
  let connection: Connection;
  const processor = new ControllableProcessor();

  const api = () => request(app.getHttpServer());

  async function createUser(initialBalance: number, name = 'Awa'): Promise<string> {
    const res = await api().post('/api/users').send({ name, initialBalance }).expect(201);
    return res.body.id as string;
  }

  function pay(userId: string, amount: number, key: string = randomUUID(), description?: string) {
    return api().post('/api/payments').set('Idempotency-Key', key).send({ userId, amount, description });
  }

  async function balanceOf(userId: string): Promise<number> {
    const res = await api().get(`/api/users/${userId}/balance`).expect(200);
    return res.body.balance as number;
  }

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
      instanceOpts: [{ launchTimeout: 60_000 }],
    });
    process.env.MONGODB_URI = replSet.getUri('payments-test');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PaymentProcessor)
      .useValue(processor)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    connection = app.get<Connection>(getConnectionToken());
  });

  afterAll(async () => {
    await app?.close();
    await replSet?.stop();
  });

  beforeEach(async () => {
    processor.fail = false;
    processor.calls = 0;
    // deleteMany (et non drop) : on conserve les index et le validateur de la collection.
    await connection.collection('payments').deleteMany({});
    await connection.collection('users').deleteMany({});
  });

  describe('Utilisateurs', () => {
    it('crée un utilisateur avec un solde initial et expose son solde', async () => {
      const res = await api().post('/api/users').send({ name: 'Moussa', initialBalance: 100_000 }).expect(201);
      expect(res.body).toMatchObject({ name: 'Moussa', balance: 100_000, currency: 'XOF' });
      expect(await balanceOf(res.body.id)).toBe(100_000);
    });

    it('refuse un solde initial négatif, décimal ou non numérique', async () => {
      for (const initialBalance of [-1, 10.5, '1000', null]) {
        await api().post('/api/users').send({ name: 'X', initialBalance }).expect(400);
      }
    });

    it('renvoie 404 pour un utilisateur inconnu', async () => {
      const res = await api().get('/api/users/inconnu/balance').expect(404);
      expect(res.body.error).toBe('USER_NOT_FOUND');
    });

    it('la base refuse elle-même un solde négatif (validateur MongoDB)', async () => {
      const id = await createUser(1_000);
      await expect(
        connection
          .collection('users')
          .updateOne({ _id: id as never }, { $set: { balance: Types.Decimal128.fromString('-1') } }),
      ).rejects.toThrow(/validation/i);
      expect(await balanceOf(id)).toBe(1_000);
    });
  });

  describe('Scénario A — paiement normal', () => {
    it('100 000 FCFA, paiement de 30 000 : paiement enregistré et solde à 70 000', async () => {
      const userId = await createUser(100_000);

      const res = await pay(userId, 30_000, randomUUID(), 'Facture électricité').expect(201);
      expect(res.body).toMatchObject({
        userId,
        amount: 30_000,
        currency: 'XOF',
        status: 'SUCCEEDED',
        failureReason: null,
        balanceBefore: 100_000,
        balanceAfter: 70_000,
        description: 'Facture électricité',
      });
      expect(res.body.reference).toMatch(/^PAY-[0-9a-f-]{36}$/);
      expect(await balanceOf(userId)).toBe(70_000);

      // Consultation par référence
      const byRef = await api().get(`/api/payments/${res.body.reference}`).expect(200);
      expect(byRef.body).toMatchObject({ reference: res.body.reference, status: 'SUCCEEDED', amount: 30_000 });

      // Historique
      const history = await api().get(`/api/users/${userId}/payments`).expect(200);
      expect(history.body.total).toBe(1);
      expect(history.body.items[0].reference).toBe(res.body.reference);
    });

    it('chaque paiement reçoit une référence unique', async () => {
      const userId = await createUser(100_000);
      const refs = new Set<string>();
      for (let i = 0; i < 5; i++) {
        refs.add((await pay(userId, 1_000).expect(201)).body.reference);
      }
      expect(refs.size).toBe(5);
    });
  });

  describe('Scénario B — solde insuffisant', () => {
    it('20 000 FCFA, paiement de 35 000 : refus 422, paiement FAILED tracé, solde inchangé', async () => {
      const userId = await createUser(20_000);

      const res = await pay(userId, 35_000).expect(422);
      expect(res.body.error).toBe('INSUFFICIENT_FUNDS');
      expect(res.body.payment).toMatchObject({
        status: 'FAILED',
        failureReason: 'INSUFFICIENT_FUNDS',
        amount: 35_000,
        balanceBefore: null,
        balanceAfter: null,
      });
      expect(await balanceOf(userId)).toBe(20_000);

      const byRef = await api().get(`/api/payments/${res.body.payment.reference}`).expect(200);
      expect(byRef.body.status).toBe('FAILED');
    });

    it('un paiement égal au solde est accepté et le solde tombe exactement à 0', async () => {
      const userId = await createUser(20_000);
      await pay(userId, 20_000).expect(201);
      expect(await balanceOf(userId)).toBe(0);
      await pay(userId, 1).expect(422);
      expect(await balanceOf(userId)).toBe(0);
    });
  });

  describe('Scénario C — demande répétée', () => {
    it('la même demande envoyée 5 fois ne débite qu\'une seule fois', async () => {
      const userId = await createUser(100_000);
      const key = randomUUID();

      const first = await pay(userId, 30_000, key).expect(201);
      for (let i = 0; i < 4; i++) {
        const again = await pay(userId, 30_000, key).expect(200);
        expect(again.headers['idempotent-replayed']).toBe('true');
        expect(again.body.reference).toBe(first.body.reference);
      }
      expect(await balanceOf(userId)).toBe(70_000);
      const history = await api().get(`/api/users/${userId}/payments`).expect(200);
      expect(history.body.total).toBe(1);
    });

    it('10 envois SIMULTANÉS de la même demande : un seul paiement, un seul débit', async () => {
      const userId = await createUser(100_000);
      const key = randomUUID();

      const responses = await Promise.all(Array.from({ length: 10 }, () => pay(userId, 30_000, key)));
      const statuses = responses.map((r) => r.status);
      expect(statuses.filter((s) => s === 201)).toHaveLength(1);
      // Les autres : rejeu (200) ou demande encore en cours (409 PAYMENT_IN_PROGRESS).
      expect(statuses.every((s) => [200, 201, 409].includes(s))).toBe(true);

      expect(await balanceOf(userId)).toBe(70_000);
      const history = await api().get(`/api/users/${userId}/payments`).expect(200);
      expect(history.body.total).toBe(1);
    });

    it('le rejeu d\'une demande refusée renvoie le même refus sans nouveau traitement', async () => {
      const userId = await createUser(20_000);
      const key = randomUUID();
      const first = await pay(userId, 35_000, key).expect(422);
      const again = await pay(userId, 35_000, key).expect(422);
      expect(again.body.payment.reference).toBe(first.body.payment.reference);
      expect(again.headers['idempotent-replayed']).toBe('true');
    });

    it('réutiliser une clé pour une demande différente est refusé (409)', async () => {
      const userId = await createUser(100_000);
      const key = randomUUID();
      await pay(userId, 30_000, key).expect(201);
      const res = await pay(userId, 40_000, key).expect(409);
      expect(res.body.error).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await balanceOf(userId)).toBe(70_000);
    });

    it('refuse un paiement sans clé d\'idempotence', async () => {
      const userId = await createUser(100_000);
      const res = await api().post('/api/payments').send({ userId, amount: 1_000 }).expect(400);
      expect(res.body.error).toBe('INVALID_IDEMPOTENCY_KEY');
      expect(await balanceOf(userId)).toBe(100_000);
    });
  });

  describe('Scénario D — demandes simultanées', () => {
    it('100 000 FCFA, 80 000 et 50 000 simultanés : un seul passe, solde cohérent et jamais négatif', async () => {
      const userId = await createUser(100_000);

      const [r80, r50] = await Promise.all([pay(userId, 80_000), pay(userId, 50_000)]);
      const statuses = [r80.status, r50.status].sort();
      expect(statuses).toEqual([201, 422]);

      const succeeded = r80.status === 201 ? r80.body : r50.body;
      const balance = await balanceOf(userId);
      expect(balance).toBe(100_000 - succeeded.amount);
      expect([20_000, 50_000]).toContain(balance);
      expect(succeeded.balanceAfter).toBe(balance);
    });

    it('charge : 25 paiements simultanés de 10 000 sur 100 000 → exactement 10 réussites, solde 0', async () => {
      const userId = await createUser(100_000);

      const responses = await Promise.all(Array.from({ length: 25 }, () => pay(userId, 10_000)));
      expect(responses.filter((r) => r.status === 201)).toHaveLength(10);
      expect(responses.filter((r) => r.status === 422)).toHaveLength(15);
      expect(await balanceOf(userId)).toBe(0);

      // Cohérence : solde initial = solde final + somme des paiements réussis.
      const history = await api().get(`/api/users/${userId}/payments?status=SUCCEEDED&limit=100`).expect(200);
      const debited = history.body.items.reduce((sum: number, p: { amount: number }) => sum + p.amount, 0);
      expect(debited).toBe(100_000);
    });
  });

  describe('Scénario E — erreur pendant le traitement', () => {
    it('une panne après le débit annule tout : paiement FAILED, solde inchangé', async () => {
      const userId = await createUser(100_000);
      processor.fail = true;

      const res = await pay(userId, 30_000).expect(500);
      expect(processor.calls).toBeGreaterThan(0); // la panne survient bien APRÈS le débit
      expect(res.body.error).toBe('PROCESSING_ERROR');
      expect(res.body.payment).toMatchObject({ status: 'FAILED', failureReason: 'PROCESSING_ERROR' });

      // Le débit effectué dans la transaction a été annulé.
      expect(await balanceOf(userId)).toBe(100_000);
      const byRef = await api().get(`/api/payments/${res.body.payment.reference}`).expect(200);
      expect(byRef.body.status).toBe('FAILED');

      // Le système reste opérationnel une fois la panne résolue.
      processor.fail = false;
      await pay(userId, 30_000).expect(201);
      expect(await balanceOf(userId)).toBe(70_000);
    });
  });

  describe('Validation et consultation', () => {
    it('refuse les montants invalides (nul, négatif, décimal, texte, champ inconnu)', async () => {
      const userId = await createUser(100_000);
      for (const amount of [0, -500, 10.5, '1000', null]) {
        await pay(userId, amount as number).expect(400);
      }
      await api()
        .post('/api/payments')
        .set('Idempotency-Key', randomUUID())
        .send({ userId, amount: 100, balance: 1e9 })
        .expect(400);
      expect(await balanceOf(userId)).toBe(100_000);
    });

    it('renvoie 404 pour une référence ou un utilisateur inconnus', async () => {
      const ref = await api().get('/api/payments/PAY-inconnu').expect(404);
      expect(ref.body.error).toBe('PAYMENT_NOT_FOUND');
      await pay('utilisateur-inconnu', 1_000).expect(404);
    });

    it('historique : plus récent d\'abord, filtre par statut et pagination', async () => {
      const userId = await createUser(50_000);
      await pay(userId, 10_000, randomUUID(), 'p1').expect(201);
      await pay(userId, 99_000, randomUUID(), 'p2').expect(422);
      await pay(userId, 20_000, randomUUID(), 'p3').expect(201);

      const all = await api().get(`/api/users/${userId}/payments`).expect(200);
      expect(all.body.total).toBe(3);
      expect(all.body.items.map((p: { description: string }) => p.description)).toEqual(['p3', 'p2', 'p1']);

      const failed = await api().get(`/api/users/${userId}/payments?status=FAILED`).expect(200);
      expect(failed.body.total).toBe(1);

      const page = await api().get(`/api/users/${userId}/payments?limit=1&offset=1`).expect(200);
      expect(page.body.items).toHaveLength(1);
      expect(page.body.items[0].description).toBe('p2');
    });
  });
});
