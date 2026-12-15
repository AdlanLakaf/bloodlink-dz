import { decideKey, requestKey } from '@/app/actions';
import { api } from '@/lib/api';
import { fmtAgo } from '@/lib/format';
import { getMe } from '@/lib/session';
import { KEY_CREATE, KEY_DECIDE, KEYS_LIST } from '@/lib/sql';
import type { ApiKey, Hospital } from '@/lib/types';
import { ReportHead, Sql } from '@/components/report';
import { ActionForm } from '@/components/forms';
import { Chart, ChartGrid, Split, Tiles } from '@/components/charts';
import { KeysTabs } from '@/components/KeysTabs';

export const dynamic = 'force-dynamic';

const STATUS_ORDER = ['pending', 'active', 'revoked', 'rejected'] as const;

// API keys for hospital software and server-to-server use.
// Staff request a key for their facility; it works only after a system
// manager approves it here. Row-level security filters the list itself.
export default async function KeysPage() {
  const me = await getMe();
  const isManager = me.role === 'manager';
  const [keys, facilities] = await Promise.all([api<ApiKey[]>('/api-keys'), isManager ? api<Hospital[]>('/hospitals') : null]);
  const pending = keys.data.filter((k) => k.status === 'pending');
  const count = (st: string) => keys.data.filter((k) => k.status === st).length;
  const dayAgo = Date.now() - 86400000;
  const usedToday = keys.data.filter((k) => k.last_used_at && new Date(k.last_used_at).getTime() >= dayAgo).length;
  const activeKeys = keys.data.filter((k) => k.status === 'active');
  const readOnly = activeKeys.filter((k) => k.scope === 'read').length;
  const others = keys.data.filter((k) => k.status !== 'pending').sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));

  return (
    <>
      <ReportHead title="API keys" />
      {isManager && <KeysTabs current="keys" />}
      <Tiles
        tiles={[
          { label: 'Active keys', value: String(count('active')), note: `${readOnly} read-only` },
          { label: 'Waiting for approval', value: String(count('pending')), note: isManager ? 'decide below' : 'a manager decides' },
          { label: 'Used in the last 24 h', value: String(usedToday), note: 'by hospital software' },
          { label: 'Revoked or rejected', value: String(count('revoked') + count('rejected')), note: 'kept for the record' },
        ]}
      />
      <div className="split">
        <div>
          <section className="section" aria-labelledby="pending-title">
            <div className="section-head">
              <h2 className="section-title" id="pending-title">
                {pending.length === 0
                  ? 'No key is waiting for approval'
                  : isManager
                    ? `${pending.length} ${pending.length === 1 ? 'key waits' : 'keys wait'} for your approval`
                    : `${pending.length} of your ${pending.length === 1 ? 'requests waits' : 'requests wait'} for a manager`}
              </h2>
            </div>
            {pending.length > 0 && (
              <div className="results-wrap">
                <table className="results">
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      <th scope="col">Facility</th>
                      <th scope="col">Scope</th>
                      <th scope="col">Requested</th>
                      <th scope="col"><span className="visually-hidden">Decision</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pending.map((k) => (
                      <tr key={k.id}>
                        <td>
                          {k.name}
                          <div className="req-meta"><code>{k.key_prefix}…</code></div>
                        </td>
                        <td className="cell-muted">{k.facility ?? 'National'}</td>
                        <td>{k.scope === 'write' ? 'read + write' : 'read only'}</td>
                        <td className="cell-muted">
                          {fmtAgo(k.created_at)}
                          {k.requested_by && <div className="req-meta">{k.requested_by}</div>}
                        </td>
                        <td>
                          <div className="row-actions">
                            {isManager && (
                              <>
                                <KeyButton id={k.id} action="approve" label="Approve" strong />
                                <KeyButton id={k.id} action="reject" label="Reject" />
                              </>
                            )}
                            {!isManager && <KeyButton id={k.id} action="revoke" label="Withdraw" />}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="section" aria-labelledby="keys-title" style={{ marginTop: 16 }}>
            <div className="section-head">
              <h2 className="section-title" id="keys-title">
                {others.filter((k) => k.status === 'active').length} keys are active
              </h2>
              <p className="section-note">{isManager ? 'All facilities' : 'Your facility only (row-level security)'}</p>
            </div>
            <div className="results-wrap">
              <table className="results">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Facility</th>
                    <th scope="col">Scope</th>
                    <th scope="col">Status</th>
                    <th scope="col">Last used</th>
                    <th scope="col"><span className="visually-hidden">Revoke</span></th>
                  </tr>
                </thead>
                <tbody>
                  {others.map((k) => (
                    <tr key={k.id}>
                      <td>
                        {k.name}
                        <div className="req-meta"><code>{k.key_prefix}…</code></div>
                      </td>
                      <td className="cell-muted">{k.facility ?? 'National'}</td>
                      <td>{k.scope === 'write' ? 'read + write' : 'read only'}</td>
                      <td>
                        <span className="status-tag">{k.status}</span>
                        {k.decided_by && <div className="req-meta">by {k.decided_by}</div>}
                      </td>
                      <td className="cell-muted">{k.last_used_at ? fmtAgo(k.last_used_at) : 'never'}</td>
                      <td>{k.status === 'active' && <KeyButton id={k.id} action="revoke" label="Revoke" />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Sql sql={KEYS_LIST} label="Keys · no WHERE: RLS policy api_key_read filters" ms={keys.ms} />
            <Sql sql={KEY_DECIDE} label="Approve / reject / revoke · RLS policy api_key_decide" />
          </section>
        </div>

        <aside className="panel section" aria-labelledby="new-key">
          <h2 className="section-title" id="new-key">{isManager ? 'Create a key' : 'Request a key'}</h2>
          <p className="section-note" style={{ margin: '6px 0 14px' }}>
            {isManager
              ? 'For a facility’s software, or a national system (server to server). Active at once.'
              : 'For your facility’s software (laboratory, blood-bank system). It works once a system manager approves it.'}
            {' '}The key is shown once; only its SHA-256 hash is stored.
          </p>
          <ActionForm action={requestKey} submit={isManager ? 'Create key' : 'Request key'} pending="Creating…">
            <label className="field">
              What will use it
              <input name="name" required minLength={2} placeholder="e.g. Laboratory system" autoComplete="off" />
            </label>
            <label className="field">
              Scope
              <select name="scope" defaultValue="read">
                <option value="read">Read only (GET)</option>
                <option value="write">Read and write</option>
              </select>
            </label>
            {facilities && (
              <label className="field">
                Facility
                <select name="facility_id" defaultValue="national">
                  <option value="national">National (acts as a manager)</option>
                  {facilities.data.map((f) => (
                    <option key={f.id} value={f.id}>{f.name} · {f.type}</option>
                  ))}
                </select>
              </label>
            )}
          </ActionForm>
          <h3 className="panel-sub" style={{ marginTop: 28 }}>Using a key</h3>
          <pre className="usage"><code>{`curl ${'$'}API_URL/stock \\\n  -H "X-API-Key: bl_live_…"`}</code></pre>
          <Sql sql={KEY_CREATE} label="Insert · RLS policy api_key_request" />
        </aside>
      </div>

      <section className="section charts-section" aria-labelledby="keys-chart">
        <h2 className="visually-hidden" id="keys-chart">Charts</h2>
        <ChartGrid>
          <Chart
            title={`${count('active')} of ${keys.data.length} keys are active; ${count('pending')} ${count('pending') === 1 ? 'waits' : 'wait'} for a decision`}
            sub="Keys by status"
            table={{ head: ['Status', 'Keys'], num: [1], rows: STATUS_ORDER.map((st) => [st, count(st)]) }}
          >
            <Split label="Keys by status" parts={[
              { key: 'active', name: 'Active', value: count('active'), tone: 'accent' },
              { key: 'pending', name: 'Pending', value: count('pending'), tone: 'u1' },
              { key: 'revoked', name: 'Revoked', value: count('revoked'), tone: 'muted' },
              { key: 'rejected', name: 'Rejected', value: count('rejected'), tone: 'muted' },
            ]} />
          </Chart>
          <Chart
            title={activeKeys.length === 0 ? 'No active key' : `${Math.round((readOnly / activeKeys.length) * 100)}% of active keys are read-only`}
            sub="Active keys by scope: read-only keys can only use GET"
            table={{ head: ['Scope', 'Active keys'], num: [1], rows: [['read only', readOnly], ['read + write', activeKeys.length - readOnly]] }}
          >
            <Split label="Active keys by scope" parts={[
              { key: 'read', name: 'Read only', value: readOnly, tone: 'u1' },
              { key: 'write', name: 'Read and write', value: activeKeys.length - readOnly, tone: 'u3' },
            ]} />
          </Chart>
        </ChartGrid>
      </section>
    </>
  );
}

function KeyButton({ id, action, label, strong }: { id: number; action: 'approve' | 'reject' | 'revoke'; label: string; strong?: boolean }) {
  return (
    <ActionForm action={decideKey} submit={label} pending="…" className="inline-form" buttonClass={strong ? 'btn btn-sm' : 'btn btn-sm btn-quiet'} label={`${label} key ${id}`}>
      <input type="hidden" name="key_id" value={id} />
      <input type="hidden" name="action" value={action} />
    </ActionForm>
  );
}
