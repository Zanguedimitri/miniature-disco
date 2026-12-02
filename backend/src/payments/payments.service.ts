import { ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { createHash } from 'node:crypto';
import type { Connection, Model } from 'mongoose';
import { CURRENCY, toBigInt, toDecimal, toNumber } from '../common/money.js';
import { User } from '../users/user.schema.js';
import { UsersService } from '../users/users.service.js';
import { CreatePaymentDto } from './dto/create-payment.dto.js';
import { HistoryQueryDto } from './dto/history-query.dto.js';
import { FailureReason, Payment, PaymentStatus } from './payment.schema.js';
import { PaymentProcessor } from './payment-processor.js';

export interface PaymentView {
  reference: string;
  userId: string;
  amount: number;
  currency: string;
  description: string | null;
  status: PaymentStatus;
  failureReason: FailureReason | null;
  idempotencyKey: string;
  balanceBefore: number | null;
  balanceAfter: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentResult {
  payment: PaymentView;
  /** true si la demande avait déjà été traitée (rejeu idempotent, aucun nouveau débit). */
  replayed: boolean;
}

export interface PaymentHistory {
  items: PaymentView[];
  total: number;
  limit: number;
  offset: number;
}

export interface PayOptions {
  simulateFailure?: boolean;
}

class InsufficientFundsError extends Error {}

const DUPLICATE_KEY = 11000;

@Injectable()
export class PaymentsService implements OnModuleInit {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectModel(Payment.name) private readonly paymentModel: Model<Payment>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectConnection() private readonly connection: Connection,
    private readonly usersService: UsersService,
    private readonly processor: PaymentProcessor,
  ) {}

  /** Garantit que les index (dont l'index unique d'idempotence) existent avant tout trafic. */
  async onModuleInit(): Promise<void> {
    await this.paymentModel.init();
  }

  /**
   * Effectue un paiement.
   *
   * 1. La demande est enregistrée en PENDING. L'index unique { userId, idempotencyKey }
   *    garantit qu'une même demande n'est enregistrée qu'une fois, même en cas d'envois simultanés.
   * 2. Le débit et le passage à SUCCEEDED sont faits dans UNE transaction MongoDB :
   *    l'utilisateur est débité si et seulement si le paiement est SUCCEEDED.
   * 3. En cas d'échec, la transaction est annulée et le paiement passe en FAILED avec son motif.
   */
  async pay(dto: CreatePaymentDto, idempotencyKey: string, options: PayOptions = {}): Promise<PaymentResult> {
    await this.usersService.getOrThrow(dto.userId);

    const description = dto.description ?? null;
    const requestHash = PaymentsService.hashRequest(dto.userId, dto.amount, description);

    let payment: Payment;
    try {
      const created = await this.paymentModel.create({
        userId: dto.userId,
        amount: toDecimal(dto.amount),
        currency: CURRENCY,
        description,
        status: PaymentStatus.PENDING,
        idempotencyKey,
        requestHash,
      });
      payment = created.toObject();
    } catch (err: unknown) {
      if ((err as { code?: number }).code === DUPLICATE_KEY) {
        return this.replay(dto.userId, idempotencyKey, requestHash);
      }
      throw err;
    }

    const processed = await this.execute(payment, options.simulateFailure ?? false);
    return { payment: PaymentsService.toView(processed), replayed: false };
  }

  async findByReference(reference: string): Promise<PaymentView> {
    const payment = await this.paymentModel.findById(reference).lean().exec();
    if (!payment) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'PAYMENT_NOT_FOUND',
        message: `Paiement ${reference} introuvable`,
      });
    }
    return PaymentsService.toView(payment);
  }

  async history(userId: string, query: HistoryQueryDto): Promise<PaymentHistory> {
    await this.usersService.getOrThrow(userId);
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    const filter: Record<string, unknown> = { userId };
    if (query.status) filter.status = query.status;

    const [items, total] = await Promise.all([
      this.paymentModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit).lean().exec(),
      this.paymentModel.countDocuments(filter).exec(),
    ]);
    return { items: items.map((p) => PaymentsService.toView(p)), total, limit, offset };
  }

  /** Demande déjà reçue : on renvoie le résultat existant, sans jamais re-débiter. */
  private async replay(userId: string, idempotencyKey: string, requestHash: string): Promise<PaymentResult> {
    const existing = await this.paymentModel.findOne({ userId, idempotencyKey }).lean().exec();
    if (!existing) {
      throw new Error(`Paiement introuvable pour la clé d'idempotence ${idempotencyKey}`);
    }
    if (existing.requestHash !== requestHash) {
      throw new ConflictException({
        statusCode: 409,
        error: 'IDEMPOTENCY_KEY_REUSED',
        message: "Cette clé d'idempotence a déjà été utilisée pour une demande différente",
      });
    }
    if (existing.status === PaymentStatus.PENDING) {
      throw new ConflictException({
        statusCode: 409,
        error: 'PAYMENT_IN_PROGRESS',
        message: 'Cette demande de paiement est déjà en cours de traitement',
        payment: PaymentsService.toView(existing),
      });
    }
    return { payment: PaymentsService.toView(existing), replayed: true };
  }

  private async execute(payment: Payment, simulateFailure: boolean): Promise<Payment> {
    const session = await this.connection.startSession();
    try {
      // withTransaction rejoue automatiquement la transaction en cas de conflit d'écriture
      // (paiements simultanés sur le même utilisateur) : le solde est alors relu à jour.
      await session.withTransaction(async () => {
        // Débit conditionnel ATOMIQUE : vérification du solde et décrémentation en une seule opération.
        const before = await this.userModel.collection.findOneAndUpdate(
          { _id: payment.userId as never, balance: { $gte: payment.amount } },
          { $inc: { balance: toDecimal(-toBigInt(payment.amount)) }, $set: { updatedAt: new Date() } },
          { session, returnDocument: 'before' },
        );
        if (!before) {
          throw new InsufficientFundsError();
        }
        const balanceBefore = toBigInt(before.balance);
        const balanceAfter = balanceBefore - toBigInt(payment.amount);

        await this.processor.process({ payment, session, simulateFailure });

        const updated = await this.paymentModel.updateOne(
          { _id: payment._id, status: PaymentStatus.PENDING },
          {
            $set: {
              status: PaymentStatus.SUCCEEDED,
              balanceBefore: toDecimal(balanceBefore),
              balanceAfter: toDecimal(balanceAfter),
            },
          },
          { session },
        );
        if (updated.modifiedCount !== 1) {
          throw new Error(`Transition de statut invalide pour ${payment._id}`);
        }
      });
    } catch (err: unknown) {
      if (err instanceof InsufficientFundsError) {
        return this.markFailed(payment._id, FailureReason.INSUFFICIENT_FUNDS);
      }
      this.logger.error(`Échec du traitement du paiement ${payment._id} : ${(err as Error).message}`);
      return this.markFailed(payment._id, FailureReason.PROCESSING_ERROR);
    } finally {
      await session.endSession();
    }
    return (await this.paymentModel.findById(payment._id).lean().exec())!;
  }

  /**
   * Passe le paiement en FAILED, uniquement s'il est encore PENDING : si la transaction avait
   * en réalité abouti, on ne réécrit pas son statut et on renvoie son état réel.
   */
  private async markFailed(reference: string, reason: FailureReason): Promise<Payment> {
    await this.paymentModel
      .updateOne(
        { _id: reference, status: PaymentStatus.PENDING },
        { $set: { status: PaymentStatus.FAILED, failureReason: reason } },
      )
      .exec();
    return (await this.paymentModel.findById(reference).lean().exec())!;
  }

  static hashRequest(userId: string, amount: number, description: string | null): string {
    return createHash('sha256').update(JSON.stringify({ userId, amount, description })).digest('hex');
  }

  static toView(p: Payment): PaymentView {
    return {
      reference: p._id,
      userId: p.userId,
      amount: toNumber(p.amount)!,
      currency: p.currency,
      description: p.description ?? null,
      status: p.status,
      failureReason: p.failureReason ?? null,
      idempotencyKey: p.idempotencyKey,
      balanceBefore: toNumber(p.balanceBefore),
      balanceAfter: toNumber(p.balanceAfter),
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }
}
