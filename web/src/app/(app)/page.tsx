import Link from 'next/link';
import { api } from '@/lib/api';
import { getMe } from '@/lib/session';
import { fmtInt, group } from '@/lib/format';
import { byDays, flagOf } from '@/lib/report';
import { A_COLLECTED_WEEKLY, A_EXPIRING_DAILY, A_REGIONS, A_REQUESTS_DAILY, Q2_STOCK, Q6_SHORTAGES } from '@/lib/sql';
import { BLOOD_GROUPS, type Analytics, type Hospital, type Shortage, type Stock, type TransferRequest } from '@/lib/types';
import { Bars, Chart, ChartGrid, Columns, Tiles } from '@/components/charts';
import { collections, demand, expiry, EXPIRY, URGENCY } from '@/lib/chart-data';
import { Flag, Grp, RangeBar, ReportHead, Sql } from '@/components/report';

export const dynamic = 'force-dynamic'; // live stock: render on every request

// The national picture is shared with every role: hospitals and centres see
// where blood is short too. Only a manager gets the "Find suppliers" link.

type Search = Promise<{ group?: string; w?: string; all?: string }>;

const FIRST_ROWS = 12; // the first screen stays calm; "Show all" lists the rest
const PANEL_REQUESTS = 3;

export default async function Overview({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const [me, shortages, requests, hospitals, stock, analytics] = await Promise.all([
    getMe(),
    api<Shortage[]>('/shortages'),
    api<TransferRequest[]>('/requests?status=open'),
    api<Hospital[]>('/hospitals'),
    api<Stock>('/stock?national=true'),
    api<Analytics>('/analytics'),
  ]);
  const a = analytics.data;
  const dem = demand(a, 'national');
  const exp = expiry(a);
  const col = collections(a);
  const regions = a.regions.filter((r) => r.days_of_supply !== null);
  const thinnest = regions[0];
  const isManager = me.role === 'manager';
  const all = [...shortages.data].sort(byDays);

  // Default to the blood group of the worst result: the shortage comes first.
  const groupParam = sp.group === 'all' || BLOOD_GROUPS.includes(sp.group as never) ? sp.group! : (all[0]?.blood_type ?? 'all');
  const rows = groupParam === 'all' ? all : all.filter((r) => r.blood_type === groupParam);
  const crit = rows.filter((r) => flagOf(r.days_of_supply) === 'LL').length;
  const low = rows.filter((r) => flagOf(r.days_of_supply) === 'L').length;
  const selected = rows.find((r) => String(r.code) === sp.w) ?? rows[0];

  const title =
    groupParam === 'all'
      ? `${crit} wilaya-groups are critical, ${low} are low`
      : crit > 0
        ? `${group(groupParam)} is critical in ${crit} ${crit === 1 ? 'wilaya' : 'wilayas'}`
        : low > 0
          ? `${group(groupParam)} is low in ${low} ${low === 1 ? 'wilaya' : 'wilayas'}`
          : `${group(groupParam)} is within the reference range everywhere`;

  const showAll = sp.all === '1';
  const shown = showAll ? rows : rows.slice(0, FIRST_ROWS);
  const href = (g: string, w?: number, all = showAll) =>
    `/?group=${encodeURIComponent(g)}${w ? `&w=${w}` : ''}${all ? '&all=1' : ''}`;
  const wilayaHospitals = selected ? hospitals.data.filter((h) => h.wilaya_code === selected.code) : [];
  const wilayaRequests = requests.data.filter((q) => wilayaHospitals.some((h) => h.id === q.requesting_hospital_id));

  // National days of supply per group = national red cells / national demand per day.
  const usePerDay = new Map<string, number>();
  for (const r of all) usePerDay.set(r.blood_type, (usePerDay.get(r.blood_type) ?? 0) + r.units_per_day);
  const totals = stock.data.groups.reduce(
    (t, g) => ({ bags: t.bags + g.total, exp: t.exp + g.expiring_7d }),
    { bags: 0, exp: 0 },
  );
  const critAll = all.filter((r) => flagOf(r.days_of_supply) === 'LL').length;

  return (
    <>
      {/* First screen = the approved layout (shortage view). The national
          stock section starts one scroll below it. */}
      <div className="first-screen">
      <ReportHead title="Days of supply by wilaya" />

      <nav className="chips" aria-label="Blood group">
        <Link className="chip" href={href('all')} aria-current={groupParam === 'all' ? 'true' : undefined} scroll={false}>
          All
        </Link>
        {BLOOD_GROUPS.map((g) => (
          <Link key={g} className="chip" href={href(g)} aria-current={groupParam === g ? 'true' : undefined} scroll={false}>
            {group(g)}
          </Link>
        ))}
      </nav>

      <div className="split">
        <section className="section" aria-labelledby="results-title">
          <div className="section-head">
            <h2 className="section-title" id="results-title">{title}</h2>
            <p className="section-note">
              {rows.length} {groupParam === 'all' ? 'results' : `wilayas with ${group(groupParam)} demand`}
              {rows.length > FIRST_ROWS && (
                <>
                  {' · '}
                  <Link href={href(groupParam, selected?.code, !showAll)} scroll={false}>
                    {showAll ? 'show fewer' : `show all ${rows.length}`}
                  </Link>
                </>
              )}
            </p>
          </div>
          <div className="results-wrap">
            <table className="results">
              <thead>
                <tr>
                  <th scope="col">Wilaya</th>
                  <th scope="col">Region</th>
                  <th scope="col">Group</th>
                  <th scope="col" className="num">Bags</th>
                  <th scope="col" className="num">Use / day</th>
                  <th scope="col">Days of supply · ref. 5+</th>
                  <th scope="col">Flag</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const isSel = selected && r.code === selected.code && r.blood_type === selected.blood_type;
                  return (
                    <tr
                      key={`${r.code}-${r.blood_type}`}
                      className={flagOf(r.days_of_supply) === 'LL' ? 'is-ll' : undefined}
                      aria-selected={isSel || undefined}
                    >
                      <td>
                        <Link className="row-link" href={href(groupParam, r.code)} scroll={false}>
                          {r.wilaya}
                        </Link>
                      </td>
                      <td className="cell-muted">{r.region}</td>
                      <td><Grp g={r.blood_type} /></td>
                      <td className="num">{fmtInt(r.bags)}</td>
                      <td className="num">{r.units_per_day.toFixed(2)}</td>
                      <td><RangeBar days={r.days_of_supply} /></td>
                      <td><Flag days={r.days_of_supply} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <p className="empty">No hospital requested this group in the last 30 days, so there is no demand to measure.</p>}
          <Sql sql={Q6_SHORTAGES} label="Q6 · aggregation over 30 days" ms={shortages.ms} />
        </section>

        {selected && (
          <aside className="panel section" aria-labelledby="panel-title">
            <h2 className="section-title" id="panel-title">{selected.wilaya}</h2>
            <dl className="kv">
              <dt>Region</dt>
              <dd>{selected.region}</dd>
              <dt>Hospitals</dt>
              <dd>{wilayaHospitals.map((h) => h.name).join(', ')}</dd>
              <dt>{group(selected.blood_type)} in stock</dt>
              <dd className="tnum">{fmtInt(selected.bags)} bags</dd>
              <dt>{group(selected.blood_type)} use</dt>
              <dd className="tnum">{selected.units_per_day.toFixed(2)} / day</dd>
            </dl>
            <h3 className="panel-sub">Open requests</h3>
            {wilayaRequests.length === 0 && <p className="empty">No open request from this wilaya.</p>}
            {wilayaRequests.slice(0, PANEL_REQUESTS).map((q) => (
              <div className="req" key={q.id}>
                <div>
                  <b className="tnum">#{q.id}</b> · {q.quantity} × <Grp g={q.blood_type} />
                  <br />
                  <span className="req-meta">
                    <span className={q.urgency === 'emergency' ? 'urg-emergency' : undefined}>{q.urgency}</span> · {q.requesting_hospital}
                  </span>
                </div>
                {isManager && (
                  <Link className="btn btn-sm" href={`/requests?id=${q.id}`}>
                    Find suppliers
                  </Link>
                )}
              </div>
            ))}
            {wilayaRequests.length > PANEL_REQUESTS && (
              <p className="req-meta" style={{ marginTop: 8 }}>
                {wilayaRequests.length - PANEL_REQUESTS} more on the <Link href="/requests">requests board</Link>
              </p>
            )}
          </aside>
        )}
      </div>
      </div>

      <section className="section" aria-labelledby="national-title">
        <div className="section-head">
          <h2 className="section-title" id="national-title">National stock by blood group</h2>
          <p className="section-note">All hospitals · usable now (range @&gt; now())</p>
        </div>
        <Tiles
          tiles={[
            { label: 'Usable bags', value: fmtInt(totals.bags), note: 'red cells, plasma, platelets', spark: a.collected_weekly.map((w) => w.bags) },
            { label: 'Wilaya-groups at critical (LL)', value: String(critAll), note: 'under 2 days of supply', critical: critAll > 0 },
            { label: 'Bags expiring within 7 days', value: fmtInt(totals.exp), note: 'next 14 days below', spark: a.expiring_daily.map((d) => d.red_cells + d.other) },
            { label: 'Open transfer requests', value: fmtInt(requests.data.length), note: 'requests per day, 30 days', spark: a.requests_daily.map((d) => d.requests) },
          ]}
        />
        <div className="results-wrap">
          <table className="results">
            <thead>
              <tr>
                <th scope="col">Group</th>
                <th scope="col" className="num">Red cells</th>
                <th scope="col" className="num">Plasma</th>
                <th scope="col" className="num">Platelets</th>
                <th scope="col" className="num">Expiring ≤ 7 d</th>
                <th scope="col">National days of supply · ref. 5+</th>
                <th scope="col">Flag</th>
              </tr>
            </thead>
            <tbody>
              {stock.data.groups.map((g) => {
                const use = usePerDay.get(g.blood_type);
                const days = use ? g.red_cells / use : null;
                return (
                  <tr key={g.blood_type} className={flagOf(days) === 'LL' ? 'is-ll' : undefined}>
                    <td><Grp g={g.blood_type} /></td>
                    <td className="num">{fmtInt(g.red_cells)}</td>
                    <td className="num">{fmtInt(g.plasma)}</td>
                    <td className="num">{fmtInt(g.platelets)}</td>
                    <td className="num">{fmtInt(g.expiring_7d)}</td>
                    <td><RangeBar days={days} /></td>
                    <td><Flag days={days} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Sql sql={Q2_STOCK} label="Q2 · GROUP BY with FILTER" ms={stock.ms} />
      </section>

      <section className="section charts-section" aria-labelledby="trends-title">
        <div className="section-head">
          <h2 className="section-title" id="trends-title">Trends</h2>
          <p className="section-note">Demand, expiry and collections · one consistent snapshot</p>
        </div>
        <ChartGrid>
          <Chart title={dem.title} sub="Bags requested per day by urgency, last 30 days" legend={URGENCY} table={dem.table}
            sql={<Sql sql={A_REQUESTS_DAILY} label="generate_series calendar + FILTER by urgency" ms={analytics.ms} />}>
            <Columns points={dem.points} series={URGENCY} />
          </Chart>
          <Chart title={exp.title} sub="Usable bags reaching the end of their shelf life, next 14 days" legend={EXPIRY} table={exp.table}
            sql={<Sql sql={A_EXPIRING_DAILY} label="upper(shelf_life) per day · range @> now()" />}>
            <Columns points={exp.points} series={EXPIRY} labelEvery={3} />
          </Chart>
          {thinnest && (
            <Chart
              title={`${thinnest.region} has the least cover: ${thinnest.days_of_supply} days of red cells`}
              sub="Usable red cells ÷ bags requested per day (30 days), by region; the dashed line is the 5-day target"
              table={{ head: ['Region', 'Red cells', 'Bags per day', 'Days of supply'], num: [1, 2, 3], rows: regions.map((r) => [r.region, r.red_cells, r.per_day.toFixed(2), String(r.days_of_supply)]) }}
              sql={<Sql sql={A_REGIONS} label="two aggregates joined by region" />}
            >
              <Bars
                refLine={{ value: 5, label: '5-day target' }}
                rows={regions.map((r, i) => ({
                  key: r.region,
                  label: r.region,
                  value: r.days_of_supply!,
                  valueLabel: `${r.days_of_supply} d`,
                  tone: r.days_of_supply! < 2 ? 'critical' : i === 0 ? 'accent' : 'muted',
                  tip: `${r.region}\n${r.days_of_supply} days of supply\n${fmtInt(r.red_cells)} red cells · ${r.per_day.toFixed(2)} bags/day`,
                }))}
              />
            </Chart>
          )}
          <Chart title={col.title} sub="Bags collected per week, last 12 weeks (this week so far)" table={col.table}
            sql={<Sql sql={A_COLLECTED_WEEKLY} label="date_trunc('week') on lower(shelf_life)" />}>
            <Columns points={col.points} series={col.series} labelEvery={3} />
          </Chart>
        </ChartGrid>
      </section>
    </>
  );
}
