// Shown while the API answers: the report's own rhythm, not a spinner.
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading the report">
      <div className="report-head">
        <p className="report-title" style={{ color: 'var(--ink-3)' }}>Reading the live stock…</p>
      </div>
      <div style={{ marginTop: 64 }}>
        {Array.from({ length: 10 }, (_, i) => (
          <div className="skeleton-row" key={i} />
        ))}
      </div>
    </div>
  );
}
