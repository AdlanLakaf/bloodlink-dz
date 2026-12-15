'use client';

import { useActionState, type ReactNode } from 'react';
import { eraseDonor, fulfilRequest, recordDonation, type ActionResult } from '@/app/actions';
import { Result } from './Result';
import type { Donor } from '@/lib/types';
import { group } from '@/lib/format';

type Action = (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;

/** Any create / edit / delete form: fields from the server page, one submit
 *  button, and the outcome (with the database rule) announced below it. */
export function ActionForm({
  action,
  submit,
  pending = 'Saving…',
  children,
  className = 'form',
  buttonClass = 'btn',
  label,
}: {
  action: Action;
  submit: string;
  pending?: string;
  children?: ReactNode;
  className?: string;
  buttonClass?: string;
  label?: string;
}) {
  const [state, run, isPending] = useActionState<ActionResult | null, FormData>(action, null);
  return (
    <form action={run} className={className}>
      {children}
      <button className={buttonClass} type="submit" disabled={isPending} aria-label={label}>
        {isPending ? pending : submit}
      </button>
      <Result result={state} />
    </form>
  );
}

/** Q3 · Fulfil button. supplierId: a manager choosing a ranked supplier;
 *  omitted: staff fulfilling from their own stock. */
export function FulfilForm({ requestId, supplierId, supplierName }: { requestId: number; supplierId?: number; supplierName?: string }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(fulfilRequest, null);
  return (
    <form action={action}>
      <input type="hidden" name="request_id" value={requestId} />
      {supplierId && <input type="hidden" name="supplier_id" value={supplierId} />}
      <button
        className="btn btn-sm"
        type="submit"
        disabled={pending}
        aria-label={supplierName ? `Fulfil from ${supplierName}` : `Fulfil request ${requestId} from our stock`}
      >
        {pending ? 'Reserving…' : 'Fulfil'}
      </button>
      <Result result={state} />
    </form>
  );
}

/** Q1 · New donation. Every donor of this facility is listed, including those
 *  who gave recently: choosing one shows the database refusing it. */
export function DonationForm({ donors }: { donors: Donor[] }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(recordDonation, null);
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Algiers' }).format(new Date(iso));
  return (
    <form action={action} className="form">
      <label className="field">
        Donor
        <select name="donor_id" required defaultValue="">
          <option value="" disabled>
            Choose a donor
          </option>
          {donors.map((d) => (
            <option key={d.id} value={d.id}>
              #{d.id} {d.full_name} · {group(d.blood_type)}
              {d.can_donate ? '' : ` · gave ${fmt(d.last_donation_at!)}`}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Component
        <select name="component" defaultValue="red_cells">
          <option value="red_cells">Red cells (42 days)</option>
          <option value="plasma">Plasma (365 days)</option>
          <option value="platelets">Platelets (5 days)</option>
        </select>
      </label>
      <button className="btn" type="submit" disabled={pending}>
        {pending ? 'Recording…' : 'Record donation'}
      </button>
      <Result result={state} />
    </form>
  );
}

/** Q4 · Erase, behind a disclosure so it takes two deliberate clicks. */
export function EraseForm({ donorId }: { donorId: number }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(eraseDonor, null);
  if (state?.ok) return <Result result={state} />;
  return (
    <details className="erase">
      <summary>Erase…</summary>
      <form action={action}>
        <input type="hidden" name="donor_id" value={donorId} />
        <p className="erase-note">Deletes the person. Their bags stay in the stock, unlinked.</p>
        <button className="btn btn-sm btn-quiet" type="submit" disabled={pending}>
          {pending ? 'Erasing…' : `Erase donor #${donorId}`}
        </button>
      </form>
      <Result result={state} />
    </details>
  );
}
