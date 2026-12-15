import Link from 'next/link';
import { saveDonor, setBagStatus } from '@/app/actions';
import { api, ApiError } from '@/lib/api';
import { fmtDate, fmtInt, fmtUntil, group } from '@/lib/format';
import { requireRole } from '@/lib/session';
import {
  BAG_SET_STATUS, BAGS_LIST, DONOR_CREATE, DONOR_UPDATE, DONORS_LIST, Q1_RECORD_DONATION, Q2_STOCK, Q4_ERASE_DONOR,
} from '@/lib/sql';
import { A_COLLECTED_WEEKLY, A_EXPIRING_DAILY, A_REQUESTS_DAILY } from '@/lib/sql';
import { BLOOD_GROUPS, type Analytics, type Bag, type Donor, type Hospital, type Stock } from '@/lib/types';
import { Bars, Chart, ChartGrid, Columns, Tiles } from '@/components/charts';
import { collections, demand, expiry, EXPIRY, URGENCY } from '@/lib/chart-data';
import { Grp, ReportHead, Sql } from '@/components/report';
import { ActionForm, DonationForm, EraseForm } from '@/components/forms';

export const dynamic = 'force-dynamic';

const FIRST_ROWS = 12;
type Search = Promise<{ donor?: string; all?: string; bags?: string }>;
type DonorDetail = { id: number; full_name: string; phone: string | null; blood_type: string; sex: 'M' | 'F'; birth_date: string };

// "My hospital" / "My centre": the staff member's own facility. Every call is
// made with their session, so the API and row-level security decide what
// comes back; the page never passes a facility id for donors.
export default async function FacilityPage({ searchParams }: { searchParams: Search }) {
  const me = await requireRole('hospital', 'centre');
  const sp = await searchParams;
  const [hospitals, stock, donors, bags, analytics] = await Promise.all([
    api<Hospital[]>('/hospitals'),
    api<Stock>('/stock'),
    api<{ total: number; donors: Donor[] }>('/donors?limit=500'),
    api<{ total: number; bags: Bag[] }>('/bags?status=available&limit=500'),
    api<Analytics>('/analytics?mine=true'),
  ]);
  const a = analytics.data;
  const exp = expiry(a);
  const col = collections(a);
  const dem = demand(a, 'mine');
  // Scarcest blood group by usable red cells (all 8 groups, missing = 0).
  const redByGroup = BLOOD_GROUPS.map((g) => ({ g, n: stock.data.groups.find((x) => x.blood_type === g)?.red_cells ?? 0 }))
    .sort((x, y) => x.n - y.n);
  const facility = hospitals.data.find((h) => h.id === me.facility_id)!;
  const isCentre = facility.type === 'CTS';

  let editing: DonorDetail | null = null;
  if (Number(sp.donor) > 0) {
    try {
      editing = (await api<DonorDetail>(`/donors/${Number(sp.donor)}`)).data;
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    }
  }

  const allDonors = sp.all === '1';
  const shownDonors = allDonors ? donors.data.donors : donors.data.donors.slice(0, FIRST_ROWS);
  const allBags = sp.bags === 'all';
  const shownBags = allBags ? bags.data.bags : bags.data.bags.slice(0, FIRST_ROWS);
  const eligible = donors.data.donors.filter((d) => d.can_donate).length;
  // Still marked available but past expiry: the bags to discard first.
  const now = Date.now();
  const outOfDate = bags.data.bags.filter((b) => new Date(b.expires_at).getTime() <= now).length;
  const total = stock.data.groups.reduce((n, g) => n + g.total, 0);
  const expiring = stock.data.groups.reduce((n, g) => n + g.expiring_7d, 0);
  const qs = (o: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ donor: sp.donor, all: sp.all, bags: sp.bags, ...o })) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `/facility?${s}` : '/facility';
  };

  return (
    <>
      <ReportHead title={`${facility.name} stock report`}>
        <p className="section-note" style={{ margin: '6px 0 0' }}>
          {isCentre ? 'Blood transfusion centre' : facility.type} · {facility.wilaya} · {facility.region}
        </p>
      </ReportHead>
      <Tiles
        tiles={[
          { label: 'Usable bags', value: fmtInt(total), note: 'collected per week, 12 weeks', spark: a.collected_weekly.map((w) => w.bags) },
          { label: 'Expiring within 7 days', value: fmtInt(expiring), note: 'next 14 days', spark: a.expiring_daily.map((d) => d.red_cells + d.other) },
          { label: 'Scarcest group', value: group(redByGroup[0].g), note: `${fmtInt(redByGroup[0].n)} red-cell bags`, critical: redByGroup[0].n === 0 },
          { label: 'Donors who can give now', value: fmtInt(eligible), note: `of ${fmtInt(donors.data.total)} registered` },
        ]}
      />

      <div className="split">
        <div>
          <section className="section" aria-labelledby="stock-title">
            <div className="section-head">
              <h2 className="section-title" id="stock-title">
                {fmtInt(total)} usable bags, {fmtInt(expiring)} expire within 7 days
              </h2>
            </div>
            <div className="results-wrap">
              <table className="results">
                <thead>
                  <tr>
                    <th scope="col">Group</th>
                    <th scope="col" className="num">Red cells</th>
                    <th scope="col" className="num">Plasma</th>
                    <th scope="col" className="num">Platelets</th>
                    <th scope="col" className="num">Total</th>
                    <th scope="col" className="num">Expiring ≤ 7 d</th>
                    <th scope="col">Next expiry</th>
                  </tr>
                </thead>
                <tbody>
                  {stock.data.groups.map((g) => (
                    <tr key={g.blood_type}>
                      <td><Grp g={g.blood_type} /></td>
                      <td className="num">{fmtInt(g.red_cells)}</td>
                      <td className="num">{fmtInt(g.plasma)}</td>
                      <td className="num">{fmtInt(g.platelets)}</td>
                      <td className="num"><b>{fmtInt(g.total)}</b></td>
                      <td className="num">{fmtInt(g.expiring_7d)}</td>
                      <td className="cell-muted">{g.next_expiry ? `${fmtDate(g.next_expiry)} (${fmtUntil(g.next_expiry)})` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {stock.data.groups.length === 0 && <p className="empty">No usable bags here right now.</p>}
            <Sql sql={Q2_STOCK} label="Q2 · GROUP BY with FILTER, range @> now()" ms={stock.ms} />
          </section>

          <section className="section" aria-labelledby="bags-title" style={{ marginTop: 16 }}>
            <div className="section-head">
              <h2 className="section-title" id="bags-title">
                {outOfDate > 0 ? `${outOfDate} bags on the shelf are out of date: discard them` : 'Bags on the shelf, soonest expiry first'}
              </h2>
              <p className="section-note">
                {fmtInt(bags.data.total)} on the shelf
                {bags.data.bags.length > FIRST_ROWS && (
                  <>
                    {' · '}
                    <Link href={qs({ bags: allBags ? undefined : 'all' })} scroll={false}>
                      {allBags ? 'show fewer' : `show all ${bags.data.bags.length}`}
                    </Link>
                  </>
                )}
              </p>
            </div>
            <div className="results-wrap">
              <table className="results">
                <thead>
                  <tr>
                    <th scope="col">Bag</th>
                    <th scope="col">Group</th>
                    <th scope="col">Component</th>
                    <th scope="col">Collected</th>
                    <th scope="col">Expires</th>
                    <th scope="col"><span className="visually-hidden">Change status</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shownBags.map((b) => (
                    <tr key={b.id}>
                      <td className="tnum">#{b.id}</td>
                      <td><Grp g={b.blood_type} /></td>
                      <td className="cell-muted">{b.component.replace('_', ' ')}</td>
                      <td className="cell-muted">{fmtDate(b.collected_at)}</td>
                      <td>{new Date(b.expires_at).getTime() <= now ? <b>out of date</b> : fmtUntil(b.expires_at)}</td>
                      <td>
                        <div className="row-actions">
                          <ActionForm action={setBagStatus} submit="Used" pending="…" className="inline-form" buttonClass="btn btn-sm btn-quiet" label={`Mark bag ${b.id} used`}>
                            <input type="hidden" name="bag_id" value={b.id} />
                            <input type="hidden" name="status" value="used" />
                          </ActionForm>
                          <ActionForm action={setBagStatus} submit="Discard" pending="…" className="inline-form" buttonClass="btn btn-sm btn-quiet" label={`Discard bag ${b.id}`}>
                            <input type="hidden" name="bag_id" value={b.id} />
                            <input type="hidden" name="status" value="expired" />
                          </ActionForm>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Sql sql={BAGS_LIST} label="Bags · window function count(*) OVER ()" ms={bags.ms} />
            <Sql sql={BAG_SET_STATUS} label="Bag leaves the stock · bags are never deleted" />
          </section>

          <section className="section" aria-labelledby="donors-title" style={{ marginTop: 16 }}>
            <div className="section-head">
              <h2 className="section-title" id="donors-title">
                This account sees {fmtInt(donors.data.total)} donors, all registered here
              </h2>
              <p className="section-note">
                {fmtInt(eligible)} can donate now
                {donors.data.donors.length > FIRST_ROWS && (
                  <>
                    {' · '}
                    <Link href={qs({ all: allDonors ? undefined : '1' })} scroll={false}>
                      {allDonors ? 'show fewer' : `show all ${donors.data.donors.length}`}
                    </Link>
                  </>
                )}
              </p>
            </div>
            <p className="section-note" style={{ margin: '0 0 10px', maxWidth: '75ch' }}>
              The query has no facility filter. Row-level security policy <b>donor_own_hospital</b> returns only this
              facility’s donors; another facility gets other people, and a system manager gets none.
            </p>
            <div className="results-wrap">
              <table className="results">
                <thead>
                  <tr>
                    <th scope="col">Donor</th>
                    <th scope="col">Name</th>
                    <th scope="col">Group</th>
                    <th scope="col">Last donation</th>
                    <th scope="col">Can donate</th>
                    <th scope="col"><span className="visually-hidden">Erase</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shownDonors.map((d) => (
                    <tr key={d.id} aria-selected={editing?.id === d.id || undefined}>
                      <td className="tnum">#{d.id}</td>
                      <td>
                        <Link className="row-link" href={qs({ donor: String(d.id) })} scroll={false}>
                          {d.full_name}
                        </Link>
                      </td>
                      <td><Grp g={d.blood_type} /></td>
                      <td className="cell-muted">{d.last_donation_at ? fmtDate(d.last_donation_at) : 'never'}</td>
                      <td>{d.can_donate ? 'yes' : <span className="cell-muted">not yet (8-week rule)</span>}</td>
                      <td><EraseForm donorId={d.id} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {donors.data.total === 0 && <p className="empty">No donors registered here yet.</p>}
            <Sql sql={DONORS_LIST} label="Donors · filtered by row-level security" ms={donors.ms} />
            <Sql sql={Q4_ERASE_DONOR} label="Q4 · ON DELETE SET NULL keeps the bags" />
          </section>
        </div>

        <aside className="panel section" aria-labelledby="panel-title">
          {editing ? (
            <>
              <h2 className="section-title" id="panel-title" style={{ marginBottom: 12 }}>Edit donor #{editing.id}</h2>
              <DonorFields action={saveDonor} donor={editing} submit="Save changes" />
              <p className="req-meta" style={{ marginTop: 10 }}>
                <Link href={qs({ donor: undefined })} scroll={false}>Close and record a donation</Link>
              </p>
              <Sql sql={DONOR_UPDATE} label="Update · RLS: 0 rows for another facility's donor" />
            </>
          ) : (
            <>
              <h2 className="section-title" id="panel-title">Record a donation</h2>
              <p className="section-note" style={{ margin: '6px 0 14px' }}>
                The database refuses a donor who gave less than 8 weeks ago. Pick one marked “gave …” to see it.
              </p>
              <DonationForm donors={donors.data.donors} />
              <Sql sql={Q1_RECORD_DONATION} label="Q1 · trigger + exclusion constraint" />

              <h2 className="section-title" style={{ margin: '32px 0 12px' }}>Register a donor</h2>
              <DonorFields action={saveDonor} submit="Register donor" />
              <Sql sql={DONOR_CREATE} label="Insert · RLS checks the facility" />
            </>
          )}
        </aside>
      </div>

      <section className="section charts-section" aria-labelledby="fac-charts">
        <div className="section-head">
          <h2 className="section-title" id="fac-charts">Trends for {facility.name}</h2>
        </div>
        <ChartGrid>
          <Chart
            title={`${group(redByGroup[0].g)} is your scarcest group: ${fmtInt(redByGroup[0].n)} red-cell ${redByGroup[0].n === 1 ? 'bag' : 'bags'}`}
            sub="Usable red cells by blood group, fewest first"
            table={{ head: ['Group', 'Red cells'], num: [1], rows: redByGroup.map((x) => [group(x.g), x.n]) }}
          >
            <Bars rows={redByGroup.map((x, i) => ({
              key: x.g, label: group(x.g), value: x.n,
              tone: x.n === 0 ? 'critical' : i === 0 ? 'accent' : 'muted',
              tip: `${group(x.g)}\n${x.n} usable red-cell bags`,
            }))} />
          </Chart>
          <Chart title={exp.title} sub="Your usable bags reaching the end of their shelf life, next 14 days" legend={EXPIRY} table={exp.table}
            sql={<Sql sql={A_EXPIRING_DAILY} label="$1 = your facility" ms={analytics.ms} />}>
            <Columns points={exp.points} series={EXPIRY} labelEvery={3} />
          </Chart>
          <Chart title={col.title} sub="Bags collected here per week, last 12 weeks (this week so far)" table={col.table}
            sql={<Sql sql={A_COLLECTED_WEEKLY} label="$1 = your facility" />}>
            <Columns points={col.points} series={col.series} labelEvery={3} />
          </Chart>
          {!isCentre && (
            <Chart title={dem.title} sub="Bags you requested per day by urgency, last 30 days" legend={URGENCY} table={dem.table}
              sql={<Sql sql={A_REQUESTS_DAILY} label="$1 = your facility" />}>
              <Columns points={dem.points} series={URGENCY} />
            </Chart>
          )}
        </ChartGrid>
      </section>
    </>
  );
}

/** Donor form: create (no donor) or edit. */
function DonorFields({ action, donor, submit }: { action: typeof saveDonor; donor?: DonorDetail; submit: string }) {
  return (
    <ActionForm action={action} submit={submit} key={donor?.id ?? 'new'}>
      {donor && <input type="hidden" name="id" value={donor.id} />}
      <label className="field">
        Full name
        <input name="full_name" required minLength={2} defaultValue={donor?.full_name} autoComplete="off" />
      </label>
      <div className="field-row">
        <label className="field">
          Blood group
          <select name="blood_type" required defaultValue={donor?.blood_type ?? ''}>
            <option value="" disabled>Choose</option>
            {BLOOD_GROUPS.map((g) => (
              <option key={g} value={g}>{group(g)}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Sex
          <select name="sex" required defaultValue={donor?.sex ?? ''}>
            <option value="" disabled>Choose</option>
            <option value="F">F</option>
            <option value="M">M</option>
          </select>
        </label>
      </div>
      <div className="field-row">
        <label className="field">
          Birth date
          <input name="birth_date" type="date" required defaultValue={donor?.birth_date?.slice(0, 10)} max={new Date().toISOString().slice(0, 10)} />
        </label>
        <label className="field">
          Phone
          <input name="phone" type="tel" defaultValue={donor?.phone ?? ''} autoComplete="off" />
        </label>
      </div>
    </ActionForm>
  );
}
