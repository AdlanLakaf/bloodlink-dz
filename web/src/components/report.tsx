import type { ReactNode } from 'react';
import { CRIT_DAYS, REF_DAYS, SCALE_DAYS, flagOf, fmtDays } from '@/lib/report';
import { group } from '@/lib/format';

/** The signature: a value on its reference-range bar, like a lab result.
 *  The bar is decorative for screen readers; the text says the same thing. */
export function RangeBar({ days }: { days: number | null }) {
  if (days === null) return <span className="cell-muted">no demand</span>;
  const pos = (Math.min(days, SCALE_DAYS) / SCALE_DAYS) * 100;
  const cls = ['range-mark', days < CRIT_DAYS && 'is-ll', days > SCALE_DAYS && 'is-over'].filter(Boolean).join(' ');
  return (
    <span className="range">
      <span className="range-val">{fmtDays(days)} d</span>
      <span className="range-bar" aria-hidden="true">
        <span className="range-band" style={{ left: `${(REF_DAYS / SCALE_DAYS) * 100}%`, right: 0 }} />
        <span className={cls} style={{ left: `${pos}%` }} />
      </span>
    </span>
  );
}

/** L / LL flag, always spelled out so meaning never depends on colour. */
export function Flag({ days }: { days: number | null }) {
  const f = flagOf(days);
  if (!f) return <span className="flag flag-none" aria-label="in range">—</span>;
  return (
    <span className={`flag ${f === 'LL' ? 'flag-ll' : 'flag-l'}`} title={f === 'LL' ? 'Critical: under 2 days' : 'Low: under 5 days'}>
      {f}
    </span>
  );
}

/** Blood-group token: one specimen, the same everywhere. */
export const Grp = ({ g }: { g: string }) => <span className="grp">{group(g)}</span>;

/** Report header: title, issue time, source and the synthetic-data notice. */
export function ReportHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  const issued = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Algiers',
  }).format(new Date());
  return (
    <div className="report-head">
      <div>
        <h1 className="report-title">{title}</h1>
        {children}
      </div>
      <p className="report-meta">
        Issued <b>{issued}</b> · Source <b>BloodLink DZ API</b>
        <br />
        <span className="synthetic">All figures are synthetic demonstration data</span>
      </p>
    </div>
  );
}

/** "Show SQL": the static text of the query behind a section, the query id,
 *  and how long the API call took end to end. */
export function Sql({ sql, label, ms }: { sql: string; label: string; ms?: number }) {
  return (
    <details className="sql">
      <summary>
        Show SQL
        <span className="sql-meta">
          {label}
          {ms !== undefined && ` · API ${ms} ms`}
        </span>
      </summary>
      <pre>
        <code>{sql.trim()}</code>
      </pre>
    </details>
  );
}
