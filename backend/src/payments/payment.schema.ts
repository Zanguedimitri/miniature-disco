import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Schema as MongooseSchema } from 'mongoose';
import { CURRENCY, type Decimal } from '../common/money.js';

export enum PaymentStatus {
  PENDING = 'PENDING',
  SUCCEEDED = 'SUCCEEDED',
  FAILED = 'FAILED',
}

export enum FailureReason {
  INSUFFICIENT_FUNDS = 'INSUFFICIENT_FUNDS',
  PROCESSING_ERROR = 'PROCESSING_ERROR',
}

export function generateReference(): string {
  return `PAY-${randomUUID()}`;
}

@Schema({ collection: 'payments', timestamps: true, versionKey: false })
export class Payment {
  /** Référence unique du paiement (clé primaire => unicité garantie par MongoDB). */
  @Prop({ type: String, default: generateReference })
  _id!: string;

  @Prop({ type: String, required: true })
  userId!: string;

  @Prop({ type: MongooseSchema.Types.Decimal128, required: true })
  amount!: Decimal;

  @Prop({ type: String, required: true, default: CURRENCY })
  currency!: string;

  @Prop({ type: String, default: null })
  description!: string | null;

  @Prop({ type: String, enum: Object.values(PaymentStatus), required: true })
  status!: PaymentStatus;

  @Prop({ type: String, enum: [...Object.values(FailureReason), null], default: null })
  failureReason!: FailureReason | null;

  /** Clé fournie par le client pour rendre la demande idempotente. */
  @Prop({ type: String, required: true })
  idempotencyKey!: string;

  /** Empreinte du contenu de la demande, pour détecter la réutilisation d'une clé avec un autre contenu. */
  @Prop({ type: String, required: true })
  requestHash!: string;

  @Prop({ type: MongooseSchema.Types.Decimal128, default: null })
  balanceBefore!: Decimal | null;

  @Prop({ type: MongooseSchema.Types.Decimal128, default: null })
  balanceAfter!: Decimal | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const PaymentSchema = SchemaFactory.createForClass(Payment);

// Une même demande (même utilisateur + même clé d'idempotence) ne peut exister qu'une fois.
PaymentSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true });
// Historique d'un utilisateur, du plus récent au plus ancien.
PaymentSchema.index({ userId: 1, createdAt: -1, _id: -1 });
