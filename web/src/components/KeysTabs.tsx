import Link from 'next/link';

/** Sub-views of the API section (managers): keys, and the API's own health. */
export function KeysTabs({ current }: { current: 'keys' | 'endpoints' }) {
  return (
    <nav className="chips" aria-label="API section">
      <Link className="chip" href="/keys" aria-current={current === 'keys' ? 'true' : undefined}>
        Keys
      </Link>
      <Link className="chip" href="/keys/endpoints" aria-current={current === 'endpoints' ? 'true' : undefined}>
        Health &amp; endpoints
      </Link>
    </nav>
  );
}
