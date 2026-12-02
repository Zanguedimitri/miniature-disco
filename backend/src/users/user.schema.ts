import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Schema as MongooseSchema } from 'mongoose';
import { CURRENCY, type Decimal } from '../common/money.js';

@Schema({ collection: 'users', timestamps: true, versionKey: false })
export class User {
  @Prop({ type: String, default: () => randomUUID() })
  _id!: string;

  @Prop({ type: String, required: true, trim: true, maxlength: 100 })
  name!: string;

  /** Solde disponible, entier en FCFA, jamais négatif (aussi garanti par un validateur MongoDB). */
  @Prop({ type: MongooseSchema.Types.Decimal128, required: true })
  balance!: Decimal;

  @Prop({ type: String, required: true, default: CURRENCY })
  currency!: string;

  createdAt!: Date;
  updatedAt!: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);

/**
 * Validateur au niveau de la base : même une écriture qui contournerait le code applicatif
 * ne peut pas rendre un solde négatif.
 */
export const USERS_COLLECTION_VALIDATOR = {
  $jsonSchema: {
    bsonType: 'object',
    required: ['name', 'balance', 'currency'],
    properties: {
      balance: { bsonType: 'decimal', minimum: 0 },
    },
  },
};
