import { Logger, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PaymentsModule } from './payments/payments.module.js';
import { UsersModule } from './users/users.module.js';

export const DEFAULT_MONGODB_URI = 'mongodb://localhost:27017/payments?replicaSet=rs0';

@Module({
  imports: [
    MongooseModule.forRootAsync({
      // Lu à l'initialisation (et non à l'import) : main.ts peut fournir une URI en mémoire.
      useFactory: () => ({
        uri: process.env.MONGODB_URI ?? DEFAULT_MONGODB_URI,
        serverSelectionTimeoutMS: 5_000,
        retryAttempts: 2,
        connectionErrorFactory: (error) => {
          new Logger('MongoDB').error(
            `Connexion impossible à ${process.env.MONGODB_URI ?? DEFAULT_MONGODB_URI}. ` +
              "L'API a besoin d'un MongoDB en REPLICA SET (transactions). Solutions : " +
              '`docker compose up -d` à la racine, `npm run start:mem` (sans Docker), ' +
              'ou MONGODB_URI vers un replica set existant.',
          );
          return error;
        },
      }),
    }),
    UsersModule,
    PaymentsModule,
  ],
})
export class AppModule {}
