'use client';

import { useActionState } from 'react';
import { login, type ActionResult } from '@/app/actions';

export function LoginForm() {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(login, null);
  return (
    <form action={action} className="form">
      <label className="field">
        E-mail
        <input name="email" type="email" autoComplete="username" required autoFocus />
      </label>
      <label className="field">
        Password
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      <button className="btn" type="submit" disabled={pending}>
        {pending ? 'Checking…' : 'Log in'}
      </button>
      <div role="alert" className="result-slot">
        {state && !state.ok && (
          <div className="result result-refused">
            <p className="result-title">{state.title}</p>
            {state.detail && <p className="result-detail">{state.detail}</p>}
          </div>
        )}
      </div>
    </form>
  );
}
