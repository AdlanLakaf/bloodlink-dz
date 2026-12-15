import { LoginForm } from './LoginForm';

// Outside the (app) group: no rail, no session needed.
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const { expired } = await searchParams;
  return (
    <main className="login">
      <div className="login-card">
        <p className="wordmark">
          BloodLink <span>DZ</span>
        </p>
        <h1 className="login-title">Log in</h1>
        <p className="login-note">
          Shared blood stock for Algerian hospitals and transfusion centres. Accounts are created by a system manager.
        </p>
        {expired && (
          <p className="login-expired" role="status">
            Your session ended. Log in again.
          </p>
        )}
        <LoginForm />
        {/* Demo help for the course presentation. The password comes from the
            server env (DEMO_PASSWORD, never in git); a local copy falls back to
            the seed's public password. */}
        <details className="demo-accounts">
          <summary>Demo accounts</summary>
          <p>
            Password for all: <code>{process.env.DEMO_PASSWORD || 'BloodLink-demo-2026'}</code>
          </p>
          <ul>
            <li>
              <code>manager@bloodlink.dz</code> system manager
            </li>
            <li>
              <code>hospital3@bloodlink.dz</code> hospital (CHU Béjaïa); any <code>hospital1</code>–<code>hospital30</code>
            </li>
            <li>
              <code>centre31@bloodlink.dz</code> transfusion centre (CNTS Alger); <code>centre31</code>–<code>centre35</code>
            </li>
          </ul>
          <p className="synthetic">All data is synthetic.</p>
        </details>
      </div>
    </main>
  );
}
