// Netlify Function (API v2 : Request -> Response) qui expose l'API NestJS compilée (backend/dist).
// Elle traduit la requête web standard en événement de type Lambda pour le handler Nest.
import { handler } from '../../dist/lambda.js';

export default async (req) => {
  if (!process.env.MONGODB_URI?.trim()) {
    return Response.json(
      {
        statusCode: 503,
        error: 'SERVICE_UNAVAILABLE',
        message: 'La base de données n’est pas connectée. Les utilisateurs et les paiements sont indisponibles.',
      },
      { status: 503 },
    );
  }

  const url = new URL(req.url);

  const query = {};
  for (const [key, value] of url.searchParams) (query[key] ??= []).push(value);

  const body = req.body ? Buffer.from(await req.arrayBuffer()) : null;

  const res = await handler(
    {
      httpMethod: req.method,
      path: url.pathname,
      headers: Object.fromEntries(req.headers),
      multiValueQueryStringParameters: Object.keys(query).length ? query : null,
      body: body?.length ? body.toString('base64') : null,
      isBase64Encoded: Boolean(body?.length),
      requestContext: {},
    },
    {},
  );

  // serverless-http répartit les en-têtes : valeur unique dans `headers`, multiples dans `multiValueHeaders`.
  const headers = new Headers();
  for (const [key, value] of Object.entries(res.headers ?? {})) headers.set(key, String(value));
  for (const [key, values] of Object.entries(res.multiValueHeaders ?? {})) {
    for (const value of values) headers.append(key, String(value));
  }

  const payload = res.isBase64Encoded ? Buffer.from(res.body, 'base64') : res.body;
  const noBody = res.statusCode === 204 || res.statusCode === 304 || req.method === 'HEAD';
  return new Response(noBody ? null : payload, { status: res.statusCode, headers });
};

// Toutes les routes /api/* sont servies par cette fonction (prioritaire sur les redirections).
export const config = { path: '/api/*' };
