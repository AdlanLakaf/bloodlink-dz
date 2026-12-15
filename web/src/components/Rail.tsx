'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { logout } from '@/app/actions';
import type { Role } from '@/lib/types';
import { ThemeSwitch } from './ThemeSwitch';

// One menu per role. The API refuses anything outside the role anyway; the
// menu only hides what would be refused.
const PAGES: Record<Role, { href: string; label: string }[]> = {
  manager: [
    { href: '/', label: 'Overview' },
    { href: '/requests', label: 'Requests' },
    { href: '/facilities', label: 'Facilities' },
    { href: '/users', label: 'Users' },
    { href: '/keys', label: 'API keys' },
  ],
  hospital: [
    { href: '/facility', label: 'My hospital' },
    { href: '/requests', label: 'Requests' },
    { href: '/', label: 'National view' },
    { href: '/keys', label: 'API keys' },
  ],
  centre: [
    { href: '/facility', label: 'My centre' },
    { href: '/requests', label: 'Requests to fill' },
    { href: '/', label: 'National view' },
    { href: '/keys', label: 'API keys' },
  ],
};

const ROLE_LABEL: Record<Role, string> = { manager: 'System manager', hospital: 'Hospital staff', centre: 'Transfusion centre' };

export function Rail({ role, name, facility }: { role: Role; name: string; facility: string | null }) {
  const path = usePathname();
  return (
    <aside className="rail">
      <Link className="wordmark" href={role === 'manager' ? '/' : '/facility'}>
        BloodLink <span>DZ</span>
      </Link>
      <nav aria-label="Pages">
        {PAGES[role].map((p) => (
          <Link key={p.href} className="item" href={p.href} aria-current={path === p.href || (p.href !== '/' && path.startsWith(p.href + '/')) ? 'page' : undefined}>
            {p.label}
          </Link>
        ))}
      </nav>
      <div className="rail-foot">
        <div className="who">
          <span className="who-name">{name}</span>
          <span className="who-role">
            {ROLE_LABEL[role]}
            {facility && ` · ${facility}`}
          </span>
        </div>
        <form action={logout}>
          <button className="btn btn-sm btn-quiet" type="submit">
            Log out
          </button>
        </form>
        <ThemeSwitch />
      </div>
    </aside>
  );
}
