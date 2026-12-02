import { INestApplication, ValidationPipe } from '@nestjs/common';

/** Configuration commune à l'application réelle et aux tests end-to-end. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
  app.enableCors({ exposedHeaders: ['Idempotent-Replayed'] });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true, // champs inconnus refusés
      transform: true,
    }),
  );
}
