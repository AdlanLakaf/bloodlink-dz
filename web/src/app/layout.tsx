import type { Metadata } from 'next';
import { Atkinson_Hyperlegible_Mono, Atkinson_Hyperlegible_Next } from 'next/font/google';
import './globals.css';

// Atkinson Hyperlegible: designed for legibility (0/O, 1/l/I stay distinct),
// which matters for blood groups and stock figures read at a glance or on a
// projector. The Mono sibling is used only for SQL.
// adjustFontFallback off: Next has no metric overrides for these new faces.
const sans = Atkinson_Hyperlegible_Next({ subsets: ['latin', 'latin-ext'], variable: '--font-sans', display: 'swap', adjustFontFallback: false });
const mono = Atkinson_Hyperlegible_Mono({ subsets: ['latin'], variable: '--font-mono', display: 'swap', adjustFontFallback: false });

export const metadata: Metadata = {
  title: 'BloodLink DZ',
  description: 'Shared blood-bag stock across Algerian hospitals and transfusion centres (synthetic demonstration data).',
};

// Applies the saved theme and the SQL switch before first paint, so neither
// flashes on load.
const prePaint = `try{var d=document.documentElement;if(localStorage.getItem('theme')==='dark')d.dataset.theme='dark';if(localStorage.getItem('sql')==='on')d.dataset.sql='on'}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: prePaint }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
