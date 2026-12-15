'use client';

// The API is a separate cloud service; say what failed and how to recover.
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div>
      <div className="report-head">
        <h1 className="report-title">The report could not be issued</h1>
      </div>
      <p style={{ maxWidth: '60ch', color: 'var(--ink-2)' }}>
        The BloodLink API did not answer. It runs as its own service on Railway; it may be restarting.
        Nothing was changed. Try again in a few seconds.
      </p>
      <button className="btn" type="button" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
