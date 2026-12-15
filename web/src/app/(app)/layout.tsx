import { Rail } from '@/components/Rail';
import { SqlToggle } from '@/components/SqlToggle';
import { api } from '@/lib/api';
import { getMe } from '@/lib/session';
import type { Hospital } from '@/lib/types';

// Every page behind the login: the user is known here once, and the rail
// shows only the pages their role may use.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  let facility: Hospital | undefined;
  if (me.facility_id !== null) {
    facility = (await api<Hospital[]>('/hospitals')).data.find((h) => h.id === me.facility_id);
  }
  return (
    <div className="shell">
      <Rail role={me.role} name={me.name} facility={facility?.name ?? null} />
      <main className="page main">{children}</main>
      <SqlToggle />
    </div>
  );
}
