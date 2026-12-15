'use client';

import { useRef, useState, type ReactNode } from 'react';

type Tip = { lines: string[]; x: number; y: number };

/** One tooltip for every mark inside: any element with data-tip
 *  ("Title\nvalue · name\n…") shows it on hover and on keyboard focus.
 *  Text is set with React text nodes (never innerHTML): labels come from data.
 *  Tooltips only enhance; every value is also in the chart's table view. */
export function ChartHover({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  function show(target: EventTarget | null, clientX?: number, clientY?: number) {
    const el = (target as HTMLElement | null)?.closest<HTMLElement>('[data-tip]');
    const root = box.current;
    if (!el || !root) return setTip(null);
    const r = root.getBoundingClientRect();
    const m = el.getBoundingClientRect();
    const x = (clientX ?? m.left + m.width / 2) - r.left;
    const y = (clientY ?? m.top) - r.top;
    setTip({ lines: el.dataset.tip!.split('\n'), x, y });
  }

  return (
    <div
      ref={box}
      className="chart-hover"
      onPointerMove={(e) => show(e.target, e.clientX, e.clientY)}
      onPointerLeave={() => setTip(null)}
      onFocus={(e) => show(e.target)}
      onBlur={() => setTip(null)}
    >
      {children}
      {tip && (
        <div
          className="chart-tip"
          role="presentation"
          style={{
            left: tip.x,
            top: tip.y,
            transform: `translate(${tip.x > (box.current?.clientWidth ?? 0) * 0.6 ? 'calc(-100% - 12px)' : '12px'}, -50%)`,
          }}
        >
          {tip.lines.map((l, i) => (i === 0 ? <b key={i}>{l}</b> : <span key={i}>{l}</span>))}
        </div>
      )}
    </div>
  );
}
