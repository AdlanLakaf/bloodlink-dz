import Link from 'next/link';
import { deleteFacility, saveFacility } from '@/app/actions';
import { api } from '@/lib/api';
import { requireRole } from '@/lib/session';
import { FACILITY_CREATE, FACILITY_DELETE, FACILITY_UPDATE, HOSPITALS_LIST } from '@/lib/sql';
import { A_FACILITIES } from '@/lib/sql';
import type { Analytics, Hospital, Wilaya } from '@/lib/types';
import { Bars, Chart, ChartGrid, Tiles } from '@/components/charts';
import { fmtInt } from '@/lib/format';
import { ReportHead, Sql } from '@/components/report';
import { ActionForm } from '@/components/forms';

export const dynamic = 'force-dynamic';

const TYPE_LABEL = { CHU: 'University hospital (CHU)', EPH: 'Public hospital (EPH)', CTS: 'Transfusion centre (CTS)' } as const;

// Manager only: hospitals and transfusion centres. Selecting a row edits it
// in the side panel; with nothing selected the panel adds a new one.
export default async function FacilitiesPage({ searchParams }: { searchParams: Promise<{ id?: string; type?: string }> }) {
  await requireRole('manager');
  const sp = await searchParams;
  const [facilities, wilayas, analytics] = await Promise.all([api<Hospital[]>('/hospitals'), api<Wilaya[]>('/wilayas'), api<Analytics>('/analytics')]);
  const stockRank = analytics.data.facilities;
  const top = stockRank.slice(0, 12);
  const redTotal = stockRank.reduce((n, f) => n + f.red_cells, 0);
  const ctsShare = Math.round((stockRank.filter((f) => f.type === 'CTS').reduce((n, f) => n + f.red_cells, 0) / Math.max(redTotal, 1)) * 100);
  const covered = new Set(facilities.data.map((f) => f.wilaya_code)).size;
  const type = ['CHU', 'EPH', 'CTS'].includes(sp.type ?? '') ? sp.type : undefined;
  const rows = type ? facilities.data.filter((f) => f.type === type) : facilities.data;
  const editing = facilities.data.find((f) => String(f.id) === sp.id);
  const centres = facilities.data.filter((f) => f.type === 'CTS').length;
  const href = (o: { id?: number; type?: string }) => {
    const q = new URLSearchParams();
    if (o.type ?? type) q.set('type', (o.type ?? type)!);
    if (o.id) q.set('id', String(o.id));
    const s = q.toString();
    return s ? `/facilities?${s}` : '/facilities';
  };

  return (
    <>
      <ReportHead title="Facilities" />
      <Tiles
        tiles={[
          { label: 'Facilities', value: fmtInt(facilities.data.length), note: 'hospitals and centres' },
          { label: 'Transfusion centres', value: fmtInt(centres), note: `hold ${ctsShare}% of usable red cells` },
          { label: 'Wilayas with a facility', value: `${covered} of 69`, note: 'the rest rely on transfers' },
          { label: 'Usable red cells', value: fmtInt(redTotal), note: 'across all facilities' },
        ]}
      />
      <nav className="chips" aria-label="Facility type">
        <Link className="chip" href="/facilities" aria-current={!type ? 'true' : undefined} scroll={false}>All</Link>
        {(['CHU', 'EPH', 'CTS'] as const).map((t) => (
          <Link key={t} className="chip" href={`/facilities?type=${t}`} aria-current={type === t ? 'true' : undefined} scroll={false}>
            {t}
          </Link>
        ))}
      </nav>
      <div className="split">
        <section className="section" aria-labelledby="fac-title">
          <div className="section-head">
            <h2 className="section-title" id="fac-title">
              {facilities.data.length - centres} hospitals and {centres} transfusion centres share stock
            </h2>
          </div>
          <div className="results-wrap">
            <table className="results">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Type</th>
                  <th scope="col">Wilaya</th>
                  <th scope="col">Region</th>
                  <th scope="col">Phone</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((f) => (
                  <tr key={f.id} aria-selected={editing?.id === f.id || undefined}>
                    <td>
                      <Link className="row-link" href={href({ id: f.id })} scroll={false}>{f.name}</Link>
                    </td>
                    <td>{f.type}</td>
                    <td className="cell-muted">{f.wilaya}</td>
                    <td className="cell-muted">{f.region}</td>
                    <td className="cell-muted tnum">{f.phone ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Sql sql={HOSPITALS_LIST} label="Facilities · composite type field (contact).phone" ms={facilities.ms} />
        </section>

        <aside className="panel section" aria-labelledby="fac-panel">
          <h2 className="section-title" id="fac-panel">{editing ? `Edit ${editing.name}` : 'Add a facility'}</h2>
          <ActionForm action={saveFacility} submit={editing ? 'Save changes' : 'Add facility'} key={editing?.id ?? 'new'}>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <label className="field">
              Name
              <input name="name" required minLength={2} defaultValue={editing?.name} autoComplete="off" />
            </label>
            <label className="field">
              Type
              <select name="type" required defaultValue={editing?.type ?? ''}>
                <option value="" disabled>Choose</option>
                {(['CHU', 'EPH', 'CTS'] as const).map((t) => (
                  <option key={t} value={t}>{TYPE_LABEL[t]}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Wilaya
              <select name="wilaya_code" required defaultValue={editing?.wilaya_code ?? ''}>
                <option value="" disabled>Choose</option>
                {wilayas.data.map((w) => (
                  <option key={w.code} value={w.code}>{String(w.code).padStart(2, '0')} {w.name}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Phone
              <input name="phone" type="tel" defaultValue={editing?.phone ?? ''} autoComplete="off" />
            </label>
            <label className="field">
              Address
              <input name="address" defaultValue={editing?.address ?? ''} autoComplete="off" />
            </label>
          </ActionForm>
          {editing && (
            <>
              <h3 className="panel-sub" style={{ marginTop: 28 }}>Delete</h3>
              <p className="section-note" style={{ margin: '0 0 8px' }}>
                Only a facility with no donors, bags, requests or staff can be deleted: its history is never lost.
              </p>
              <ActionForm action={deleteFacility} submit={`Delete ${editing.name}`} pending="Deleting…" buttonClass="btn btn-sm btn-quiet">
                <input type="hidden" name="id" value={editing.id} />
              </ActionForm>
              <p className="req-meta" style={{ marginTop: 12 }}>
                <Link href={href({})} scroll={false}>Close and add a new facility</Link>
              </p>
            </>
          )}
          <Sql sql={editing ? FACILITY_UPDATE : FACILITY_CREATE} label={editing ? 'Update · ROW() builds contact_info' : 'Insert · ROW() builds contact_info'} />
          {editing && <Sql sql={FACILITY_DELETE} label="Delete · foreign keys protect the history" />}
        </aside>
      </div>

      <section className="section charts-section" aria-labelledby="fac-chart">
        <h2 className="visually-hidden" id="fac-chart">Charts</h2>
        <ChartGrid>
          <Chart
            wide
            title={`Transfusion centres hold ${ctsShare}% of usable red cells with ${centres} of ${facilities.data.length} facilities`}
            sub="Usable red cells per facility, the 12 largest stocks"
            legend={[{ key: 'cts', name: 'Transfusion centre', tone: 'accent' }, { key: 'h', name: 'Hospital', tone: 'muted' }]}
            table={{ head: ['Rank', 'Facility', 'Type', 'Red cells'], num: [0, 3], rows: stockRank.map((f) => [f.rank, f.name, f.type, f.red_cells]) }}
            sql={<Sql sql={A_FACILITIES} label="LEFT JOIN + RANK() OVER" ms={analytics.ms} />}
          >
            <Bars rows={top.map((f) => ({
              key: String(f.id), label: f.name, value: f.red_cells,
              tone: f.type === 'CTS' ? 'accent' : 'muted',
              tip: `${f.name}\n${fmtInt(f.red_cells)} usable red cells\nrank ${f.rank} of ${stockRank.length}`,
            }))} />
          </Chart>
        </ChartGrid>
      </section>
    </>
  );
}
