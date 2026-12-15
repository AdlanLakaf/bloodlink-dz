import type { FastifyInstance } from 'fastify';

// In-memory endpoint health: every route Fastify registers, and for each one
// the calls, errors and response times since the API process started.
// Why in memory and not a table: it is operational data that is fine to lose
// on a restart, and a request log table is out of scope (no audit logs).
// Only the route PATTERN is kept (/donors/:id), never ids, query strings,
// headers or bodies, so nothing personal or secret is recorded.

type Stat = {
  calls: number;
  ok: number; // 2xx and 3xx
  client: number; // 4xx: refused input or access, the API worked as designed
  server: number; // 5xx: the API or the database failed
  times: number[]; // last WINDOW durations in ms, for p50 / p95
  lastStatus: number | null;
  lastAt: string | null;
};

export type RouteInfo = { method: string; url: string; public: boolean };

const WINDOW = 200;
const routes: RouteInfo[] = [];
const stats = new Map<string, Stat>();
export const startedAt = new Date();

const keyOf = (method: string, url: string) => `${method} ${url}`;

function pct(sorted: number[], p: number) {
  if (!sorted.length) return null;
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] * 10) / 10;
}

/** Call before the routes are registered (onRoute only sees later routes). */
export function installMonitor(app: FastifyInstance) {
  app.addHook('onRoute', (r) => {
    const methods = Array.isArray(r.method) ? r.method : [r.method];
    for (const m of methods) {
      if (m === 'HEAD' || m === 'OPTIONS') continue; // added by Fastify for GET routes
      routes.push({ method: m, url: r.url, public: Boolean((r.config as { public?: boolean } | undefined)?.public) });
    }
  });
  app.addHook('onResponse', async (req, reply) => {
    const url = req.routeOptions.url;
    if (!url) return; // 404 for an unknown path: not an endpoint
    const k = keyOf(req.method, url);
    const s = stats.get(k) ?? { calls: 0, ok: 0, client: 0, server: 0, times: [], lastStatus: null, lastAt: null };
    const code = reply.statusCode;
    s.calls++;
    if (code >= 500) s.server++;
    else if (code >= 400) s.client++;
    else s.ok++;
    s.times.push(reply.elapsedTime);
    if (s.times.length > WINDOW) s.times.shift();
    s.lastStatus = code;
    s.lastAt = new Date().toISOString();
    stats.set(k, s);
  });
}

export function snapshot() {
  return routes
    .map((r) => {
      const s = stats.get(keyOf(r.method, r.url));
      const sorted = s ? [...s.times].sort((a, b) => a - b) : [];
      return {
        ...r,
        calls: s?.calls ?? 0,
        ok: s?.ok ?? 0,
        client_errors: s?.client ?? 0,
        server_errors: s?.server ?? 0,
        p50_ms: pct(sorted, 50),
        p95_ms: pct(sorted, 95),
        last_status: s?.lastStatus ?? null,
        last_at: s?.lastAt ?? null,
      };
    })
    .sort((a, b) => a.url.localeCompare(b.url) || a.method.localeCompare(b.method));
}
