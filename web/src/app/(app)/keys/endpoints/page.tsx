import { api } from '@/lib/api';
import { fmtAgo, fmtInt } from '@/lib/format';
import { requireRole } from '@/lib/session';
import { SYSTEM_DB } from '@/lib/sql';
import type { EndpointHealth, SystemHealth } from '@/lib/types';
import { ReportHead, Sql } from '@/components/report';
import { Bars, Chart, ChartGrid, Tiles } from '@/components/charts';
import { KeysTabs } from '@/components/KeysTabs';

export const dynamic = 'force-dynamic'; // live numbers on every visit

/** 4.4 ms, 66.9 ms, 142 ms, 1,671 ms: one decimal only where it matters. */
const ms = (v: number) => `${v >= 100 ? fmtInt(Math.round(v)) : v} ms`;

// bcrypt makes a login deliberately slow (password guessing costs the same),
// so it would flatten every other bar: it is reported in the subtitle instead.
const SLOW_BY_DESIGN = 'POST /auth/login';

function uptime(s: number) {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}

// Health of one endpoint, as text plus a shape (never colour alone; red is
// reserved for critical blood shortages, so failures are marked in ink).
type Health = 'ok' | 'failing' | 'recovered' | 'idle';
function healthOf(r: EndpointHealth): Health {
  if (r.calls === 0) return 'idle';
  if (r.server_errors === 0) return 'ok';
  return r.last_status !== null && r.last_status >= 500 ? 'failing' : 'recovered';
}
const HEALTH_LABEL: Record<Health, string> = {
  ok: 'healthy',
  failing: 'failing',
  recovered: 'had errors',
  idle: 'not called yet',
};

/** /requests/:id/fulfil → ['requests', ':id', 'fulfil'] → group 'requests', rest '/:id/fulfil'. */
function treeOf(routes: EndpointHealth[]) {
  const groups = new Map<string, EndpointHealth[]>();
  for (const r of routes) {
    const top = r.url.split('/')[1] ?? '';
    groups.set(top, [...(groups.get(top) ?? []), r]);
  }
  return [...groups.entries()].map(([top, rs]) => ({
    top,
    routes: rs.sort((a, b) => a.url.length - b.url.length || a.url.localeCompare(b.url) || a.method.localeCompare(b.method)),
  }));
}

export default async function EndpointsPage() {
  await requireRole('manager');
  const health = await api<SystemHealth>('/system/health');
  const h = health.data;
  const routes = h.routes;
  const calls = routes.reduce((n, r) => n + r.calls, 0);
  const server = routes.reduce((n, r) => n + r.server_errors, 0);
  const client = routes.reduce((n, r) => n + r.client_errors, 0);
  const used = routes.filter((r) => r.calls > 0).length;
  const failing = routes.filter((r) => healthOf(r) === 'failing');
  const timed = routes.filter((r) => r.p95_ms !== null);
  const login = timed.find((r) => `${r.method} ${r.url}` === SLOW_BY_DESIGN);
  const slow = timed.filter((r) => r !== login).sort((a, b) => b.p95_ms! - a.p95_ms!).slice(0, 8);
  const tree = treeOf(routes);

  return (
    <>
      <ReportHead title="API health and endpoints" />
      <KeysTabs current="endpoints" />
      <Tiles
        tiles={[
          { label: 'API', value: failing.length ? `${failing.length} failing` : 'Up', note: `running for ${uptime(h.uptime_s)} · Node ${h.node.replace(/^v/, '')}` },
          { label: 'Database', value: h.db.ok ? `${h.db.latency_ms} ms` : 'Down', note: h.db.ok ? `PostgreSQL ${h.db.version?.split(' ')[0]} · ${h.db.size} · as ${h.db.connected_as}` : (h.db.error ?? 'probe failed') },
          { label: 'Requests served', value: fmtInt(calls), note: `${server} server errors · ${client} refused (4xx) · since start` },
          { label: 'Endpoints', value: String(routes.length), note: `${used} called since start · ${routes.filter((r) => r.public).length} public` },
        ]}
      />

      <div className="split">
        <section className="section" aria-labelledby="tree-title">
          <div className="section-head">
            <h2 className="section-title" id="tree-title">
              {routes.length} endpoints under {tree.length} resources{failing.length ? `; ${failing.length} failing now` : ', none failing'}
            </h2>
            <p className="section-note">Counts since the API last started</p>
          </div>
          <div className="ep-tree" role="tree" aria-label="API endpoints">
            <p className="ep-root">
              <code>{'{API_URL}'}</code>
            </p>
            {tree.map((g) => (
              <div className="ep-group" role="treeitem" aria-expanded="true" aria-selected="false" key={g.top}>
                <p className="ep-group-name">
                  <code>/{g.top}</code>
                  <span>
                    {g.routes.length} {g.routes.length === 1 ? 'endpoint' : 'endpoints'} · {fmtInt(g.routes.reduce((n, r) => n + r.calls, 0))} calls
                  </span>
                </p>
                <ul role="group">
                  {g.routes.map((r) => {
                    const st = healthOf(r);
                    const rest = r.url.slice(g.top.length + 1) || '/';
                    return (
                      <li className="ep" role="treeitem" aria-selected="false" key={r.method + r.url}>
                        <span className={`ep-method m-${r.method.toLowerCase()}`}>{r.method}</span>
                        <span className="ep-path">
                          <code>{rest}</code>
                          <small>{r.purpose}</small>
                        </span>
                        <span className="ep-access" title="Who may call it: M manager, H hospital staff, C centre staff">
                          {r.access}
                        </span>
                        <span className={`ep-health h-${st}`}>
                          <i aria-hidden="true" />
                          {HEALTH_LABEL[st]}
                        </span>
                        <span className="ep-num" title={r.calls ? `${r.ok} ok · ${r.client_errors} refused · ${r.server_errors} failed` : undefined}>
                          {r.calls ? fmtInt(r.calls) : '—'}
                        </span>
                        <span className="ep-num">{r.p95_ms !== null ? ms(r.p95_ms) : '—'}</span>
                        <span className="ep-last">{r.last_at ? `${r.last_status} · ${fmtAgo(r.last_at)}` : ''}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <p className="ep-legend">
            Columns: method · path · who may call it (M manager, H hospital, C centre) · health · calls · p95 time · last status.
            “Refused” (4xx) means the API said no as designed (bad input, wrong role); only 5xx counts as failing.
          </p>
        </section>

        <aside className="panel section" aria-label="Response times and database">
          <ChartGrid>
            {slow.length > 0 ? (
              <Chart
                wide
                title={`${slow[0].method} ${slow[0].url} is the slowest: ${ms(slow[0].p95_ms!)} at p95`}
                sub={`95th-percentile response time, last 200 calls per endpoint.${login ? ` Login is left out: ${ms(login.p95_ms!)}, slow by design (bcrypt).` : ''}`}
                table={{ head: ['Endpoint', 'Calls', 'p50 ms', 'p95 ms'], num: [1, 2, 3], rows: slow.map((r) => [`${r.method} ${r.url}`, r.calls, String(r.p50_ms), String(r.p95_ms)]) }}
              >
                <Bars
                  rows={slow.map((r, i) => ({
                    key: r.method + r.url,
                    label: `${r.method} ${r.url}`,
                    value: r.p95_ms!,
                    valueLabel: ms(r.p95_ms!),
                    tone: i === 0 ? 'accent' : 'muted',
                    tip: `${r.method} ${r.url}\n${ms(r.p95_ms!)} p95 · ${ms(r.p50_ms!)} median\n${fmtInt(r.calls)} calls`,
                  }))}
                />
              </Chart>
            ) : (
              <p className="section-note">No endpoint has been called since the API started.</p>
            )}
          </ChartGrid>
          <h2 className="section-title panel-sub panel-gap">Database connection</h2>
          <dl className="kv">
            <dt>Probe round trip</dt><dd className="num">{h.db.ok ? `${h.db.latency_ms} ms` : 'failed'}</dd>
            <dt>API pool</dt><dd className="num">{h.db.pool.total} open · {h.db.pool.idle} idle · {h.db.pool.waiting} waiting</dd>
            <dt>Connections</dt><dd className="num">{h.db.connections ?? '—'} to this database</dd>
            <dt>API memory</dt><dd className="num">{h.memory_mb} MB</dd>
          </dl>
          <Sql sql={SYSTEM_DB} label="health probe · pg_stat_activity" ms={health.ms} />
        </aside>
      </div>
    </>
  );
}
