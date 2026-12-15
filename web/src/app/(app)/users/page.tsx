import Link from 'next/link';
import { deleteUser, saveUser } from '@/app/actions';
import { api } from '@/lib/api';
import { fmtAgo } from '@/lib/format';
import { requireRole } from '@/lib/session';
import { USER_CREATE, USER_DELETE, USER_UPDATE, USERS_LIST } from '@/lib/sql';
import type { Hospital, Role, User } from '@/lib/types';
import { ReportHead, Sql } from '@/components/report';
import { ActionForm } from '@/components/forms';
import { Chart, ChartGrid, Split, Tiles } from '@/components/charts';

export const dynamic = 'force-dynamic';

const ROLE_LABEL: Record<Role, string> = { manager: 'System manager', hospital: 'Hospital staff', centre: 'Centre staff' };

// Manager only: accounts. No self sign-up: every account is created here.
export default async function UsersPage({ searchParams }: { searchParams: Promise<{ id?: string; role?: string }> }) {
  const me = await requireRole('manager');
  const sp = await searchParams;
  const [users, facilities] = await Promise.all([api<User[]>('/users'), api<Hospital[]>('/hospitals')]);
  const role = ['manager', 'hospital', 'centre'].includes(sp.role ?? '') ? (sp.role as Role) : undefined;
  const rows = role ? users.data.filter((u) => u.role === role) : users.data;
  const editing = users.data.find((u) => String(u.id) === sp.id);
  const inactive = users.data.filter((u) => !u.active).length;
  const weekAgo = Date.now() - 7 * 86400000;
  const recent = users.data.filter((u) => u.last_login && new Date(u.last_login).getTime() >= weekAgo).length;
  const never = users.data.filter((u) => !u.last_login).length;
  const byRole = (['manager', 'hospital', 'centre'] as const).map((r) => ({ r, n: users.data.filter((u) => u.role === r).length }));
  const href = (o: { id?: number; role?: string }) => {
    const q = new URLSearchParams();
    if (o.role ?? role) q.set('role', (o.role ?? role)!);
    if (o.id) q.set('id', String(o.id));
    const s = q.toString();
    return s ? `/users?${s}` : '/users';
  };

  return (
    <>
      <ReportHead title="Users" />
      <Tiles
        tiles={[
          { label: 'Accounts', value: String(users.data.length), note: `${users.data.length - inactive} active` },
          { label: 'Logged in this week', value: String(recent), note: 'last 7 days' },
          { label: 'Never logged in', value: String(never), note: 'accounts not used yet' },
          { label: 'System managers', value: String(byRole[0].n), note: 'can approve keys' },
        ]}
      />
      <nav className="chips" aria-label="Role">
        <Link className="chip" href="/users" aria-current={!role ? 'true' : undefined} scroll={false}>All</Link>
        {(['manager', 'hospital', 'centre'] as const).map((r) => (
          <Link key={r} className="chip" href={`/users?role=${r}`} aria-current={role === r ? 'true' : undefined} scroll={false}>
            {ROLE_LABEL[r]}
          </Link>
        ))}
      </nav>
      <div className="split">
        <section className="section" aria-labelledby="users-title">
          <div className="section-head">
            <h2 className="section-title" id="users-title">
              {users.data.length} accounts{inactive ? `, ${inactive} deactivated` : ', all active'}
            </h2>
          </div>
          <div className="results-wrap">
            <table className="results">
              <thead>
                <tr>
                  <th scope="col">E-mail</th>
                  <th scope="col">Name</th>
                  <th scope="col">Role</th>
                  <th scope="col">Facility</th>
                  <th scope="col">Last login</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} aria-selected={editing?.id === u.id || undefined}>
                    <td>
                      <Link className="row-link" href={href({ id: u.id })} scroll={false}>{u.email}</Link>
                      {!u.active && <span className="status-tag" style={{ marginLeft: 8 }}>off</span>}
                    </td>
                    <td>{u.full_name}</td>
                    <td className="cell-muted">{ROLE_LABEL[u.role]}</td>
                    <td className="cell-muted">{u.facility ?? 'National'}</td>
                    <td className="cell-muted">{u.last_login ? fmtAgo(u.last_login) : 'never'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Sql sql={USERS_LIST} label="Users · column privileges hide password_hash" ms={users.ms} />
        </section>

        <aside className="panel section" aria-labelledby="user-panel">
          <h2 className="section-title" id="user-panel">{editing ? `Edit ${editing.email}` : 'Add an account'}</h2>
          <ActionForm action={saveUser} submit={editing ? 'Save changes' : 'Create account'} key={editing?.id ?? 'new'}>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <label className="field">
              E-mail
              <input name="email" type="email" required defaultValue={editing?.email} autoComplete="off" />
            </label>
            <label className="field">
              Full name
              <input name="full_name" required defaultValue={editing?.full_name} autoComplete="off" />
            </label>
            <label className="field">
              Role
              <select name="role" required defaultValue={editing?.role ?? ''}>
                <option value="" disabled>Choose</option>
                {(['manager', 'hospital', 'centre'] as const).map((r) => (
                  <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Facility <span className="cell-muted">(not for a system manager)</span>
              <select name="facility_id" defaultValue={editing?.facility_id ?? ''}>
                <option value="">National (none)</option>
                {facilities.data.map((f) => (
                  <option key={f.id} value={f.id}>{f.name} · {f.type}</option>
                ))}
              </select>
            </label>
            <label className="field">
              {editing ? 'New password (leave empty to keep)' : 'Password (10+ characters)'}
              <input name="password" type="password" minLength={10} required={!editing} autoComplete="new-password" />
            </label>
            {editing && (
              <label className="check">
                <input type="checkbox" name="active" defaultChecked={editing.active} disabled={editing.id === me.id} /> Active
                {editing.id === me.id && <input type="hidden" name="active" value="on" />}
              </label>
            )}
          </ActionForm>
          {editing && editing.id !== me.id && (
            <>
              <h3 className="panel-sub" style={{ marginTop: 28 }}>Delete</h3>
              <p className="section-note" style={{ margin: '0 0 8px' }}>
                Deactivating keeps the account’s history on API keys it decided. Deleting removes it.
              </p>
              <ActionForm action={deleteUser} submit={`Delete ${editing.email}`} pending="Deleting…" buttonClass="btn btn-sm btn-quiet">
                <input type="hidden" name="id" value={editing.id} />
              </ActionForm>
            </>
          )}
          {editing && (
            <p className="req-meta" style={{ marginTop: 12 }}>
              <Link href={href({})} scroll={false}>Close and add a new account</Link>
            </p>
          )}
          <Sql sql={editing ? USER_UPDATE : USER_CREATE} label={editing ? 'Update · trigger checks role vs facility' : 'Insert · crypt() + gen_salt(\'bf\') = bcrypt'} />
          {editing && <Sql sql={USER_DELETE} label="Delete · sessions cascade" />}
        </aside>
      </div>

      <section className="section charts-section" aria-labelledby="users-chart">
        <h2 className="visually-hidden" id="users-chart">Charts</h2>
        <ChartGrid>
          <Chart
            title={`${Math.round((byRole[1].n / Math.max(users.data.length, 1)) * 100)}% of accounts are hospital staff`}
            sub="Accounts by role"
            table={{ head: ['Role', 'Accounts'], num: [1], rows: byRole.map((x) => [ROLE_LABEL[x.r], x.n]) }}
          >
            <Split label="Accounts by role" parts={[
              { key: 'hospital', name: ROLE_LABEL.hospital, value: byRole[1].n, tone: 'u2' },
              { key: 'centre', name: ROLE_LABEL.centre, value: byRole[2].n, tone: 'u1' },
              { key: 'manager', name: ROLE_LABEL.manager, value: byRole[0].n, tone: 'u3' },
            ]} />
          </Chart>
          <Chart
            title={recent === 0 ? 'Nobody logged in this week' : `${recent} of ${users.data.length} accounts logged in this week`}
            sub="Accounts by last login"
            table={{ head: ['Last login', 'Accounts'], num: [1], rows: [['This week', recent], ['Earlier', users.data.length - recent - never], ['Never', never]] }}
          >
            <Split label="Accounts by last login" parts={[
              { key: 'week', name: 'This week', value: recent, tone: 'accent' },
              { key: 'earlier', name: 'Earlier', value: users.data.length - recent - never, tone: 'u1' },
              { key: 'never', name: 'Never', value: never, tone: 'muted' },
            ]} />
          </Chart>
        </ChartGrid>
      </section>
    </>
  );
}
