import type { ReactNode } from 'react';
import { fmtInt } from '@/lib/format';
import { ChartHover } from './ChartHover';

// Small chart kit in the report's own language (no chart library: a dozen
// HTML/SVG shapes are lighter than a dependency and match the design exactly).
// Rules (dataviz method): the title states the finding; one calm green ink,
// grey for context, red only for a critical shortage; thin marks with 4px
// rounded data ends; solid hairline grid; a legend for 2+ series; every
// chart has a table view, so no value depends on hover or on colour.

/** accent = the series the story is about; muted = context; critical = LL only;
 *  u1–u3 = the ordinal urgency ramp (normal → urgent → emergency). */
export type Tone = 'accent' | 'muted' | 'critical' | 'u1' | 'u2' | 'u3';
export type Series = { key: string; name: string; tone: Tone };

/** Clean axis ticks: 0 and 3–5 round steps (1, 2, 2.5, 5 × 10^n). */
export function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1];
  const rough = max / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const n = rough / mag;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

/** Every `every`-th label plus the last one, skipping a regular label that
 *  would sit too close to the last (labels never collide). */
const showLabel = (i: number, n: number, every: number) =>
  i === n - 1 || (i % every === 0 && n - 1 - i >= Math.max(2, every * 0.6));

const tick = (v: number) => (v >= 10000 ? `${Math.round(v / 1000)}K` : fmtInt(v));

// ------------------------------------------------------------------ frame

export function Chart({
  title,
  sub,
  legend,
  table,
  sql,
  children,
  wide,
}: {
  title: string;
  sub?: string;
  legend?: Series[];
  table: { head: string[]; rows: (string | number)[][]; num?: number[] };
  sql?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <figure className={`chart${wide ? ' chart-wide' : ''}`}>
      <figcaption>
        <h3 className="chart-title">{title}</h3>
        {sub && <p className="chart-sub">{sub}</p>}
      </figcaption>
      {legend && legend.length > 1 && (
        <ul className="chart-legend" aria-label="Legend">
          {legend.map((s) => (
            <li key={s.key}>
              <span className={`swatch tone-${s.tone}`} aria-hidden="true" />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <ChartHover>{children}</ChartHover>
      <details className="chart-table">
        <summary>Table</summary>
        <div className="results-wrap">
          <table className="results">
            <thead>
              <tr>
                {table.head.map((h, i) => (
                  <th key={h} scope="col" className={table.num?.includes(i) ? 'num' : undefined}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} className={table.num?.includes(j) ? 'num' : undefined}>
                      {typeof c === 'number' ? fmtInt(c) : c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {sql}
    </figure>
  );
}

export const ChartGrid = ({ children }: { children: ReactNode }) => <div className="chart-grid">{children}</div>;

// ------------------------------------------------------------------ y-axis + grid (shared)

function Grid({ ticks }: { ticks: number[] }) {
  const top = ticks[ticks.length - 1];
  return (
    <div className="plot-grid" aria-hidden="true">
      {ticks.map((t) => (
        <div key={t} className="gridline" style={{ bottom: `${(t / top) * 100}%` }}>
          <span>{tick(t)}</span>
        </div>
      ))}
    </div>
  );
}

function RefLine({ value, top, label }: { value: number; top: number; label: string }) {
  return (
    <div className="refline-h" style={{ bottom: `${(Math.min(value, top) / top) * 100}%` }} aria-hidden="true">
      <span>{label}</span>
    </div>
  );
}

// ------------------------------------------------------------------ columns (time series)

export type ColumnPoint = { key: string; short: string; values: Record<string, number>; tip: string };

/** Vertical columns over time, optionally stacked (2px surface gap between
 *  segments, 4px rounded top). x labels every `labelEvery` points. */
export function Columns({
  points,
  series,
  height = 168,
  labelEvery = 7,
  refLine,
}: {
  points: ColumnPoint[];
  series: Series[];
  height?: number;
  labelEvery?: number;
  refLine?: { value: number; label: string };
}) {
  const totals = points.map((p) => series.reduce((s, k) => s + (p.values[k.key] ?? 0), 0));
  const ticks = niceTicks(Math.max(...totals, refLine?.value ?? 0));
  const top = ticks[ticks.length - 1];
  return (
    <div className="plot" style={{ height }}>
      <Grid ticks={ticks} />
      {refLine && <RefLine value={refLine.value} top={top} label={refLine.label} />}
      <div className="cols" style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}>
        {points.map((p, i) => (
          <div key={p.key} className="col" data-tip={p.tip} aria-label={p.tip.replace(/\n/g, ', ')} role="img">
            <div className="stack" style={{ height: `${(totals[i] / top) * 100}%` }}>
              {series.map((s) =>
                (p.values[s.key] ?? 0) > 0 ? (
                  <span key={s.key} className={`seg tone-${s.tone}`} style={{ flexGrow: p.values[s.key] }} />
                ) : null,
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="xlabels" style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }} aria-hidden="true">
        {points.map((p, i) => (
          <span key={p.key}>{showLabel(i, points.length, labelEvery) ? p.short : ''}</span>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ horizontal bars (ranked)

export type BarRow = { key: string; label: string; value: number; tone: Tone; tip: string; valueLabel?: string };

/** Ranked horizontal bars: label · bar · value at the tip. Bars 14px, 4px
 *  rounded end, square at the baseline. Optional dashed reference line. */
export function Bars({ rows, max, refLine }: { rows: BarRow[]; max?: number; refLine?: { value: number; label: string } }) {
  const top = niceTicks(Math.max(max ?? 0, ...rows.map((r) => r.value), refLine?.value ?? 0)).at(-1)!;
  return (
    <div className="hbars">
      {refLine && (
        <div className="hbars-ref" aria-hidden="true">
          <span />
          <span className="hbars-ref-track">
            <span className="refline-v" style={{ left: `${(refLine.value / top) * 100}%` }}>
              <em>{refLine.label}</em>
            </span>
          </span>
          <span />
        </div>
      )}
      {rows.map((r) => (
        <div key={r.key} className="hbar" data-tip={r.tip} tabIndex={0} aria-label={r.tip.replace(/\n/g, ', ')}>
          <span className="hbar-label">{r.label}</span>
          <span className="hbar-track">
            {refLine && <span className="refline-v" style={{ left: `${(refLine.value / top) * 100}%` }} aria-hidden="true" />}
            <span className={`hbar-fill tone-${r.tone}`} style={{ width: `${(r.value / top) * 100}%` }} />
          </span>
          <span className="hbar-value">{r.valueLabel ?? fmtInt(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ lines (same unit, one axis)

/** Up to 3 lines on ONE axis (same unit only: never a dual axis). 2px lines,
 *  8px end dots with a 2px surface ring, a crosshair that snaps to each day. */
export function Lines({ points, series, height = 168, labelEvery = 7 }: { points: ColumnPoint[]; series: Series[]; height?: number; labelEvery?: number }) {
  const n = points.length;
  const ticks = niceTicks(Math.max(...points.flatMap((p) => series.map((s) => p.values[s.key] ?? 0))));
  const top = ticks[ticks.length - 1];
  const y = (v: number) => 100 - (v / top) * 100;
  return (
    <div className="plot" style={{ height }}>
      <Grid ticks={ticks} />
      <svg className="lines-svg" viewBox={`0 0 ${n - 1} 100`} preserveAspectRatio="none" aria-hidden="true">
        {series.map((s) => (
          <polyline
            key={s.key}
            className={`line tone-${s.tone}`}
            points={points.map((p, i) => `${i},${y(p.values[s.key] ?? 0)}`).join(' ')}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {series.map((s) => (
        <span
          key={s.key}
          className={`end-dot tone-${s.tone}`}
          style={{ left: '100%', bottom: `${((points[n - 1].values[s.key] ?? 0) / top) * 100}%` }}
          aria-hidden="true"
        />
      ))}
      <div className="cols hits" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        {points.map((p) => (
          <div key={p.key} className="hit" data-tip={p.tip} role="img" aria-label={p.tip.replace(/\n/g, ', ')} />
        ))}
      </div>
      <div className="xlabels" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }} aria-hidden="true">
        {points.map((p, i) => (
          <span key={p.key}>{showLabel(i, n, labelEvery) ? p.short : ''}</span>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ figures

export function Sparkline({ values, tone = 'muted' }: { values: number[]; tone?: Tone }) {
  const max = Math.max(...values, 1);
  const n = values.length;
  return (
    <svg className="spark" viewBox={`0 0 ${n - 1} 100`} preserveAspectRatio="none" aria-hidden="true">
      <polyline
        className={`line tone-${tone}`}
        points={values.map((v, i) => `${i},${96 - (v / max) * 92}`).join(' ')}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export type Tile = { label: string; value: string; note?: string; spark?: number[]; critical?: boolean };

/** KPI row: label, value (proportional figures), a note, an optional
 *  sparkline in the de-emphasis grey. */
export function Tiles({ tiles }: { tiles: Tile[] }) {
  return (
    <dl className="tiles">
      {tiles.map((t) => (
        <div key={t.label} className="tile">
          <dt>{t.label}</dt>
          <dd className={`tile-value${t.critical ? ' is-critical' : ''}`}>{t.value}</dd>
          {t.note && <dd className="tile-note">{t.note}</dd>}
          {t.spark && t.spark.length > 1 && (
            <dd className="tile-spark">
              <Sparkline values={t.spark} />
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

/** Thin segmented bar (8px): one whole split into parts, names and figures
 *  in the list below it (one swatch per row instead of a legend box). */
export function Split({ parts, label }: { parts: { key: string; name: string; value: number; tone: Tone }[]; label: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div className="split-bar">
      <div className="segbar" role="img" aria-label={`${label}: ${parts.map((p) => `${p.name} ${p.value}`).join(', ')}`}>
        {parts.map((p) => (p.value > 0 ? <span key={p.key} className={`tone-${p.tone}`} style={{ flexGrow: p.value }} /> : null))}
      </div>
      <ul className="segbar-list">
        {parts.map((p) => (
          <li key={p.key}>
            <span className={`swatch tone-${p.tone}`} aria-hidden="true" />
            <span>{p.name}</span>
            <b className="tnum">{fmtInt(p.value)}</b>
            <span className="cell-muted tnum">{Math.round((p.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "15 Dec" style label for chart axes and tooltips. */
export const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso.slice(0, 10)));
