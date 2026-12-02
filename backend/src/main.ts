import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './setup.js';

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  // Mode démo sans Docker : MongoDB (replica set, nécessaire aux transactions) démarré en mémoire.
  if (process.env.MONGO_IN_MEMORY === 'true') {
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    const replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
      instanceOpts: [{ launchTimeout: 60_000 }],
    });
    process.env.MONGODB_URI = replSet.getUri('payments');
    logger.warn('MongoDB en mémoire : les données seront perdues à l\'arrêt du serveur');
    process.on('SIGINT', () => void replSet.stop().then(() => process.exit(0)));
  }

  const app = await NestFactory.create(AppModule);
  configureApp(app);
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  logger.log(`API disponible sur http://localhost:${port}/api`);
}
await bootstrap();
