import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PaymentsModule } from './payments/payments.module.js';
import { UsersModule } from './users/users.module.js';

export const DEFAULT_MONGODB_URI = 'mongodb://localhost:27017/payments?replicaSet=rs0';

@Module({
  imports: [
    MongooseModule.forRootAsync({
      // Lu à l'initialisation (et non à l'import) : main.ts peut fournir une URI en mémoire.
      useFactory: () => ({ uri: process.env.MONGODB_URI ?? DEFAULT_MONGODB_URI }),
    }),
    UsersModule,
    PaymentsModule,
  ],
})
export class AppModule {}
