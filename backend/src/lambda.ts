import { NestFactory } from '@nestjs/core';
import serverless from 'serverless-http';
import { AppModule } from './app.module.js';
import { configureApp } from './setup.js';

/**
 * Point d'entrée serverless (Netlify Functions / AWS Lambda).
 *
 * L'application Nest (et sa connexion MongoDB) est créée au premier appel puis réutilisée
 * tant que l'instance de la fonction reste « chaude ». La cohérence des paiements ne dépend pas
 * de cette instance : plusieurs instances peuvent tourner en parallèle, les garanties (débit
 * conditionnel atomique, transaction, index unique d'idempotence) sont portées par MongoDB.
 */
type Handler = serverless.Handler;

let cached: Promise<Handler> | undefined;

async function bootstrap(): Promise<Handler> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  await app.init();
  // Les redirections Netlify peuvent exposer le chemin /.netlify/functions/api/... : on le retire
  // pour retrouver les routes /api/... de l'application.
  return serverless(app.getHttpAdapter().getInstance(), { basePath: '/.netlify/functions' });
}

export const handler: Handler = async (event, context) => {
  cached ??= bootstrap().catch((err: unknown) => {
    cached = undefined; // échec de démarrage (ex. MongoDB injoignable) : on réessaiera au prochain appel
    throw err;
  });
  return (await cached)(event, context);
};
