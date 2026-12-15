import Link from 'next/link';
import { cancelRequest, createRequest } from '@/app/actions';
import { api, ApiError } from '@/lib/api';
import { fmtAgo, fmtDate, fmtUntil, group } from '@/lib/format';
import { getMe } from '@/lib/session';
import { Q3_FULFIL, Q5_SUPPLIERS, REQUEST_CANCEL, REQUEST_CREATE, REQUESTS_FILLABLE, REQUESTS_LIST } from '@/lib/sql';
import { A_REQUESTS_DAILY, REQUESTS_FILLABLE as FILLABLE_SQL } from '@/lib/sql';
import { BLOOD_GROUPS, type Analytics, type FillableRequest, type Me, type Supplier, type TransferRequest } from '@/lib/types';
import { Bars, Chart, ChartGrid, Columns, Lines, Tiles, type BarRow } from '@/components/charts';
import { demand, flow, URGENCY } from '@/lib/chart-data';
import { fmtInt } from '@/lib/format';
import { Grp, ReportHead, Sql } from '@/components/report';
import { ActionForm, FulfilForm } from '@/components/forms';

export const dynamic = 'force-dynamic';

const STATUSES = ['open', 'fulfilled', 'cancelled'] as const;
const FIRST_ROWS = 14;

type Search = Promise<{ status?: string; id?: string; all?: string }>;

/** Open bags asked for, per blood group: the largest in the accent, the rest as context. */
function byGroup(rows: { blood_type: string; quantity: number; urgency: string }[]) {
  const g = BLOOD_GROUPS.map((b) => {
    const mine = rows.filter((r) => r.blood_type === b);
    return { b, bags: mine.reduce((n, r) => n + r.quantity, 0), emerg: mine.filter((r) => r.urgency === 'emergency').reduce((n, r) => n + r.quantity, 0), n: mine.length };
  }).filter((x) => x.n > 0).sort((x, y) => y.bags - x.bags);
  const bars: BarRow[] = g.map((x, i) => ({
    key: x.b,
    label: group(x.b),
    value: x.bags,
    tone: i === 0 ? 'accent' : 'muted',
    tip: `${group(x.b)}\n${x.bags} bags in ${x.n} requests\n${x.emerg} bags are emergencies`,
  }));
  const table = { head: ['Group', 'Requests', 'Bags', 'Emergency bags'], num: [1, 2, 3], rows: g.map((x) => [group(x.b), x.n, x.bags, x.emerg]) };
  return { g, bars, table };
}

export default async function RequestsPage({ searchParams }: { searchParams: Search }) {
  const me = await getMe();
  const sp = await searchParams;
  return me.role === 'manager' ? <ManagerBoard sp={sp} /> : <StaffBoard sp={sp} me={me} />;
}

/** Hospitals and centres: requests their own stock can cover (fulfil from
 *  their own bags); hospitals also send and cancel their own requests. */
async function StaffBoard({ sp, me }: { sp: Awaited<Search>; me: Me }) {
  const isHospital = me.role === 'hospital';
  const [fillable, mine, analytics] = await Promise.all([
    api<FillableRequest[]>('/requests/fillable'),
    isHospital ? api<TransferRequest[]>('/requests?status=open&mine=true') : null,
    isHospital ? api<Analytics>('/analytics?mine=true') : null,
  ]);
  const fillGroups = byGroup(fillable.data);
  const bagsNeeded = fillable.data.reduce((n, r) => n + r.quantity, 0);
  const showAll = sp.all === '1';
  const shown = showAll ? fillable.data : fillable.data.slice(0, FIRST_ROWS);
  const emergencies = fillable.data.filter((r) => r.urgency === 'emergency').length;

  return (
    <>
      <ReportHead title={isHospital ? 'Transfer requests' : 'Requests to fill'} />
      <Tiles
        tiles={[
          { label: 'Requests you can fill now', value: fmtInt(fillable.data.length), note: 'from your own compatible red cells' },
          { label: 'Emergencies among them', value: fmtInt(emergencies), note: 'listed first' },
          { label: 'Bags they need', value: fmtInt(bagsNeeded), note: 'in total' },
          ...(mine ? [{ label: 'Your open requests', value: fmtInt(mine.data.length), note: 'requests per day, 30 days', spark: analytics!.data.requests_daily.map((d) => d.requests) }] : []),
        ]}
      />
      <div className="split">
        <div>
          <section className="section" aria-labelledby="fill-title">
            <div className="section-head">
              <h2 className="section-title" id="fill-title">
                {fillable.data.length === 0
                  ? 'No open request matches your stock right now'
                  : `Your stock can cover ${fillable.data.length} open requests, ${emergencies} emergencies`}
              </h2>
              {fillable.data.length > FIRST_ROWS && (
                <p className="section-note">
                  <Link href={showAll ? '/requests' : '/requests?all=1'} scroll={false}>
                    {showAll ? 'show fewer' : `show all ${fillable.data.length}`}
                  </Link>
                </p>
              )}
            </div>
            {fillable.data.length > 0 && (
              <div className="results-wrap">
                <table className="results">
                  <thead>
                    <tr>
                      <th scope="col">Request</th>
                      <th scope="col">Requested by</th>
                      <th scope="col">Wilaya</th>
                      <th scope="col">Group</th>
                      <th scope="col" className="num">Bags</th>
                      <th scope="col" className="num">You hold</th>
                      <th scope="col">Urgency</th>
                      <th scope="col"><span className="visually-hidden">Fulfil</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.id}>
                        <td className="tnum">#{r.id}</td>
                        <td>{r.requesting_hospital}</td>
                        <td className="cell-muted">{r.wilaya}</td>
                        <td><Grp g={r.blood_type} /></td>
                        <td className="num">{r.quantity}</td>
                        <td className="num cell-muted">{r.my_bags}</td>
                        <td className={r.urgency === 'emergency' ? 'urg-emergency' : undefined}>{r.urgency}</td>
                        <td><FulfilForm requestId={r.id} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Sql sql={REQUESTS_FILLABLE} label="Fillable · LATERAL subquery + compatibility join" ms={fillable.ms} />
            <Sql sql={Q3_FULFIL} label="Q3 · procedure, FOR UPDATE SKIP LOCKED" />
          </section>

          {mine && (
            <section className="section" aria-labelledby="mine-title" style={{ marginTop: 16 }}>
              <div className="section-head">
                <h2 className="section-title" id="mine-title">
                  {mine.data.length === 0 ? 'You have no open request' : `${mine.data.length} of your requests are waiting`}
                </h2>
              </div>
              {mine.data.length > 0 && (
                <div className="results-wrap">
                  <table className="results">
                    <thead>
                      <tr>
                        <th scope="col">Request</th>
                        <th scope="col">Group</th>
                        <th scope="col" className="num">Bags</th>
                        <th scope="col">Urgency</th>
                        <th scope="col">Sent</th>
                        <th scope="col"><span className="visually-hidden">Cancel</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {mine.data.map((r) => (
                        <tr key={r.id}>
                          <td className="tnum">#{r.id}</td>
                          <td><Grp g={r.blood_type} /></td>
                          <td className="num">{r.quantity}</td>
                          <td className={r.urgency === 'emergency' ? 'urg-emergency' : undefined}>{r.urgency}</td>
                          <td className="cell-muted">{fmtAgo(r.created_at)}</td>
                          <td>
                            <ActionForm action={cancelRequest} submit="Cancel" pending="…" className="inline-form" buttonClass="btn btn-sm btn-quiet" label={`Cancel request ${r.id}`}>
                              <input type="hidden" name="request_id" value={r.id} />
                            </ActionForm>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Sql sql={REQUESTS_LIST} label="Your requests · same query, filtered by facility" ms={mine.ms} />
              <Sql sql={REQUEST_CANCEL} label="Cancel · only open, only yours" />
            </section>
          )}
        </div>

        <aside className="panel section" aria-labelledby="new-title">
          {isHospital ? (
            <>
              <h2 className="section-title" id="new-title">Ask for blood</h2>
              <p className="section-note" style={{ margin: '6px 0 14px' }}>
                The request goes to every hospital and centre; the system manager matches it with the best supplier.
              </p>
              <ActionForm action={createRequest} submit="Send request" pending="Sending…">
                <div className="field-row">
                  <label className="field">
                    Blood group
                    <select name="blood_type" required defaultValue="">
                      <option value="" disabled>Choose</option>
                      {BLOOD_GROUPS.map((g) => (
                        <option key={g} value={g}>{group(g)}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Bags
                    <input name="quantity" type="number" min={1} max={50} defaultValue={2} required />
                  </label>
                </div>
                <label className="field">
                  Urgency
                  <select name="urgency" defaultValue="normal">
                    <option value="normal">Normal</option>
                    <option value="urgent">Urgent</option>
                    <option value="emergency">Emergency</option>
                  </select>
                </label>
              </ActionForm>
              <Sql sql={REQUEST_CREATE} label="Insert · trigger refuses centres" />
            </>
          ) : (
            <>
              <h2 className="section-title" id="new-title">How filling works</h2>
              <p className="section-note" style={{ marginTop: 6 }}>
                A transfusion centre supplies blood and never requests it. The list shows open requests your compatible,
                unexpired red cells can cover in full. <b>Fulfil</b> reserves your oldest compatible bags and moves them to
                the requesting hospital, in one transaction.
              </p>
            </>
          )}
        </aside>
      </div>

      <section className="section charts-section" aria-labelledby="staff-charts">
        <h2 className="visually-hidden" id="staff-charts">Charts</h2>
        <ChartGrid>
          {fillGroups.bars.length > 0 && (
            <Chart
              title={`${group(fillGroups.g[0].b)} is where you can help most: ${fmtInt(fillGroups.g[0].bags)} bags in ${fillGroups.g[0].n} requests`}
              sub="Bags asked for in open requests your stock can cover, by blood group"
              table={fillGroups.table}
              sql={<Sql sql={FILLABLE_SQL} label="LATERAL count per request" ms={fillable.ms} />}
            >
              <Bars rows={fillGroups.bars} />
            </Chart>
          )}
          {analytics && (() => {
            const d = demand(analytics.data, 'mine');
            return (
              <Chart title={d.title} sub="Bags you requested per day by urgency, last 30 days" legend={URGENCY} table={d.table}
                sql={<Sql sql={A_REQUESTS_DAILY} label="$1 = your facility" ms={analytics.ms} />}>
                <Columns points={d.points} series={URGENCY} />
              </Chart>
            );
          })()}
        </ChartGrid>
      </section>
    </>
  );
}

/** System manager: the national board, ranked suppliers (Q5), fulfil from any (Q3). */
async function ManagerBoard({ sp }: { sp: Awaited<Search> }) {
  const status = (STATUSES as readonly string[]).includes(sp.status ?? '') ? sp.status! : 'open';
  const [list, analytics, openList] = await Promise.all([
    api<TransferRequest[]>(`/requests?status=${status}`),
    api<Analytics>('/analytics'),
    status === 'open' ? null : api<TransferRequest[]>('/requests?status=open'),
  ]);
  const fl = flow(analytics.data);
  const openGroups = byGroup((openList ?? list).data);
  const showAll = sp.all === '1';
  const shown = showAll ? list.data : list.data.slice(0, FIRST_ROWS);
  const selectedId = Number(sp.id) || list.data[0]?.id;

  // Q5 for the selected request (it may come from a link on the Overview).
  let detail: { request: TransferRequest; suppliers: Supplier[] } | null = null;
  let detailMs: number | undefined;
  if (selectedId) {
    try {
      const r = await api<{ request: TransferRequest; suppliers: Supplier[] }>(`/requests/${selectedId}/suppliers`);
      detail = r.data;
      detailMs = r.ms;
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    }
  }
  const req = detail?.request;
  const emergencies = list.data.filter((r) => r.urgency === 'emergency').length;
  const oldest = list.data.reduce<TransferRequest | null>((o, r) => (!o || r.created_at < o.created_at ? r : o), null);

  const title =
    status === 'open'
      ? `${list.data.length} requests are waiting, ${emergencies} are emergencies`
      : `${list.data.length} ${status} requests`;
  const href = (o: { status?: string; id?: number; all?: boolean }) => {
    const q = new URLSearchParams({ status: o.status ?? status });
    if (o.id) q.set('id', String(o.id));
    if (o.all ?? showAll) q.set('all', '1');
    return `/requests?${q}`;
  };

  return (
    <>
      <ReportHead title="Transfer requests" />

      <nav className="chips" aria-label="Request status">
        {STATUSES.map((s) => (
          <Link key={s} className="chip" href={href({ status: s, all: false })} aria-current={status === s ? 'true' : undefined} scroll={false}>
            {s[0].toUpperCase() + s.slice(1)}
          </Link>
        ))}
      </nav>

      <div className="split">
        <section className="section" aria-labelledby="req-title">
          <div className="section-head">
            <h2 className="section-title" id="req-title">{title}</h2>
            <p className="section-note">
              {status === 'open' && oldest && <>Oldest waiting since {fmtDate(oldest.created_at)}</>}
              {list.data.length > FIRST_ROWS && (
                <>
                  {status === 'open' && ' · '}
                  <Link href={href({ id: selectedId, all: !showAll })} scroll={false}>
                    {showAll ? 'show fewer' : `show all ${list.data.length}`}
                  </Link>
                </>
              )}
            </p>
          </div>
          <div className="results-wrap">
            <table className="results">
              <thead>
                <tr>
                  <th scope="col">Request</th>
                  <th scope="col">Requested by</th>
                  <th scope="col">Wilaya</th>
                  <th scope="col">Group</th>
                  <th scope="col" className="num">Bags</th>
                  <th scope="col">Urgency</th>
                  <th scope="col">{status === 'fulfilled' ? 'Supplied by' : 'Created'}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} aria-selected={r.id === selectedId || undefined}>
                    <td>
                      <Link className="row-link tnum" href={href({ id: r.id })} scroll={false}>
                        #{r.id}
                      </Link>
                    </td>
                    <td>{r.requesting_hospital}</td>
                    <td className="cell-muted">{r.wilaya}</td>
                    <td><Grp g={r.blood_type} /></td>
                    <td className="num">{r.quantity}</td>
                    <td className={r.urgency === 'emergency' ? 'urg-emergency' : undefined}>{r.urgency}</td>
                    <td className="cell-muted">{status === 'fulfilled' ? r.supplying_hospital : fmtAgo(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {list.data.length === 0 && <p className="empty">No {status} requests.</p>}
          <Sql sql={REQUESTS_LIST} label="Requests board · enum order puts emergencies first" ms={list.ms} />
        </section>

        <aside className="panel section" aria-labelledby="sel-title">
          {!req && <p className="empty">Choose a request to rank its possible suppliers.</p>}
          {req && (
            <>
              <h2 className="section-title" id="sel-title">
                Request #{req.id} · {req.quantity} × {group(req.blood_type)}
              </h2>
              <dl className="kv">
                <dt>Requested by</dt>
                <dd>{req.requesting_hospital}</dd>
                <dt>Wilaya</dt>
                <dd>{req.wilaya} · {req.region}</dd>
                <dt>Urgency</dt>
                <dd className={req.urgency === 'emergency' ? 'urg-emergency' : undefined}>{req.urgency}</dd>
                <dt>Status</dt>
                <dd><span className="status-tag">{req.status}</span></dd>
              </dl>

              <h3 className="panel-sub">
                {detail!.suppliers.length > 0
                  ? `${detail!.suppliers.length} facilities can cover it, same region first`
                  : `No facility holds ${req.quantity} compatible bags`}
              </h3>
              {detail!.suppliers.map((s) => (
                <div className="supplier" key={s.hospital_id}>
                  <span className="supplier-rank tnum" aria-label={`Rank ${s.rank}`}>{s.rank}</span>
                  <div>
                    <div className="supplier-name">{s.hospital}</div>
                    <div className="req-meta">
                      {s.wilaya} · <span className="tnum">{s.bags}</span> compatible bags · first expires {fmtUntil(s.first_expiry)}
                    </div>
                  </div>
                  {req.status === 'open' ? (
                    <FulfilForm requestId={req.id} supplierId={s.hospital_id} supplierName={s.hospital} />
                  ) : (
                    <span />
                  )}
                </div>
              ))}
              {req.status === 'open' && (
                <ActionForm action={cancelRequest} submit="Cancel this request" pending="Cancelling…" className="form" buttonClass="btn btn-sm btn-quiet">
                  <input type="hidden" name="request_id" value={req.id} />
                </ActionForm>
              )}
              {req.status !== 'open' && <p className="req-meta">This request is {req.status}; it stays on the board with its state.</p>}
              <Sql sql={Q5_SUPPLIERS} label="Q5 · CTEs, 4-table join, RANK()" ms={detailMs} />
              <Sql sql={Q3_FULFIL} label="Q3 · procedure, FOR UPDATE SKIP LOCKED" />
            </>
          )}
        </aside>
      </div>

      <section className="section charts-section" aria-labelledby="req-charts">
        <h2 className="visually-hidden" id="req-charts">Charts</h2>
        <ChartGrid>
          <Chart title={fl.title} sub="Requests opened and fulfilled per day, last 30 days (one axis: both are counts of requests)" legend={fl.series} table={fl.table}
            sql={<Sql sql={A_REQUESTS_DAILY} label="two aggregates on one generate_series calendar" ms={analytics.ms} />}>
            <Lines points={fl.points} series={fl.series} />
          </Chart>
          {openGroups.bars.length > 0 && (
            <Chart
              title={`${group(openGroups.g[0].b)} has the most open demand: ${fmtInt(openGroups.g[0].bags)} bags, ${fmtInt(openGroups.g[0].emerg)} of them emergencies`}
              sub="Bags asked for in open requests, by blood group"
              table={openGroups.table}
            >
              <Bars rows={openGroups.bars} />
            </Chart>
          )}
        </ChartGrid>
      </section>
    </>
  );
}
