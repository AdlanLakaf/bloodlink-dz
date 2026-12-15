'use client';

import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';

/** Light is the default (office daylight). The choice is kept in
 *  localStorage; an inline script in the layout applies it before paint. */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>('light');

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  }, []);

  function choose(t: Theme) {
    setTheme(t);
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem('theme', t);
    } catch {}
  }

  return (
    <div className="theme-switch" role="group" aria-label="Theme">
      {(['light', 'dark'] as const).map((t) => (
        <button key={t} type="button" aria-pressed={theme === t} onClick={() => choose(t)}>
          {t === 'light' ? 'Light' : 'Dark'}
        </button>
      ))}
    </div>
  );
}
