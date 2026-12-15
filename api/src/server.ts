import Fastify from 'fastify';
import { authenticate } from './auth.js';
import { assertLeastPrivilege, pool, type Caller } from './db.js';
import { errorHandler, forbidden } from './errors.js';
import analytics from './routes/analytics.js';
import authRoutes from './routes/auth.js';
import bags from './routes/bags.js';
import donations from './routes/donations.js';
import keys from './routes/keys.js';
import users from './routes/users.js';
import donors from './routes/donors.js';
import hospitals from './routes/hospitals.js';
import requests from './routes/requests.js';
import shortages from './routes/shortages.js';
import stock from './routes/stock.js';
import system from './routes/system.js';
import { installMonitor } from './monitor.js';

declare module 'fastify' {
  interface FastifyRequest {
    caller: Caller;
  }
  interface FastifyContextConfig {
    public?: boolean; // the only public route is POST /auth/login
  }
}

// Fastify's default request logs hold method, URL and IP, never headers,
// so API keys do not end up in the logs.
const app = Fastify({ logger: true });

// Every route except login needs a session or a key: authenticate once,
// before any handler runs. A read-only key may only use GET routes.
app.decorateRequest('caller', null as unknown as Caller);
app.addHook('onRequest', async (req) => {
  if (req.routeOptions.config?.public) return;
  req.caller = await authenticate(req.headers);
  if (req.caller.scope === 'read' && req.method !== 'GET') {
    throw forbidden('This API key is read-only');
  }
});
app.setErrorHandler(errorHandler);
installMonitor(app); // before the routes: it lists them as they register

// No CORS plugin on purpose: the dashboard calls the API from its server,
// and hospital software calls it server-to-server, never from a browser.
await app.register(authRoutes);
await app.register(analytics);
await app.register(users);
await app.register(keys);
await app.register(bags);
await app.register(donations);
await app.register(stock);
await app.register(requests);
await app.register(donors);
await app.register(shortages);
await app.register(hospitals);
await app.register(system);

const role = await assertLeastPrivilege();
app.log.info(`connected to the database as ${role}`);

const port = Number(process.env.PORT ?? 3001);
await app.listen({ port, host: '0.0.0.0' }); // 0.0.0.0: reachable inside Railway's network

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.close();
    await pool.end();
    process.exit(0);
  });
}
