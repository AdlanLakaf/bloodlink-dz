'use client';

import { useEffect, useState } from 'react';

/** A barely visible switch in the bottom-right corner. Off (the default):
 *  every "Show SQL" toggle is hidden, so the dashboard reads as a product.
 *  On: they all appear, for the database demo. Kept in localStorage; the
 *  layout's pre-paint script applies it before the first frame. */
export function SqlToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(document.documentElement.dataset.sql === 'on'), []);

  function flip() {
    const next = !on;
    setOn(next);
    if (next) document.documentElement.dataset.sql = 'on';
    else delete document.documentElement.dataset.sql;
    try {
      localStorage.setItem('sql', next ? 'on' : 'off');
    } catch {}
  }

  return (
    <button type="button" className="sql-switch" aria-pressed={on} onClick={flip} title={on ? 'Hide SQL' : 'Show SQL buttons'}>
      SQL
    </button>
  );
}
