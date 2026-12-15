'use client';

import { useState } from 'react';
import type { ActionResult } from '@/app/actions';

/** Outcome of an action. role=status so screen readers announce it; a
 *  refusal names the database rule that caused it (errors are information). */
export function Result({ result }: { result: ActionResult | null }) {
  return (
    <div role="status" aria-live="polite" className="result-slot">
      {result && (
        <div key={result.at} className={`result ${result.ok ? 'result-ok' : 'result-refused'}`}>
          <p className="result-title">{result.title}</p>
          {result.detail && <p className="result-detail">{result.detail}</p>}
          {result.secret && <Secret value={result.secret} />}
          {result.rule && (
            <p className="result-rule">
              <span className="result-rule-label">{result.ok ? 'Done by' : 'Refused by'}</span> {result.rule}
              {result.ms !== undefined && <span className="tnum"> · {result.ms} ms</span>}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** A secret shown once, with a copy button. */
function Secret({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="secret">
      <code>{value}</code>
      <button
        type="button"
        className="btn btn-sm btn-quiet"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}
