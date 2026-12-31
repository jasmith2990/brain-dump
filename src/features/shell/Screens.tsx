import { Component, type ReactNode, useEffect, useState } from 'react';
import { Emblem } from '../../components/Brand.tsx';
import { api } from '../../lib/api.ts';
import { linkExpired } from '../../backend/index.ts';
import { look, open, useApp } from '../../lib/store.ts';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="circuits grid min-h-dvh place-items-center p-4">
      <div className="plate strip w-full max-w-md px-6 py-8 text-center">
        <Emblem size={72} className="mx-auto" />
        <h1 className="mt-4 font-stencil text-2xl tracking-wide">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function OfflineScreen() {
  const problem = useApp((state) => state.problem);
  useEffect(() => {
    const timer = setInterval(() => void look(), 5000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Card title="Your notes are out of reach">
      <p className="mt-3 text-muted">{problem}</p>
      <p className="mt-2 text-muted">This page opens by itself as soon as it can.</p>
    </Card>
  );
}

/** One sign-in or password form: fields above, a problem or a message, one button. */
function AccountForm({ action, ready, submit, children }: { action: string; ready: boolean; submit: () => Promise<unknown>; children: ReactNode }) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-5 grid gap-4 text-left"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setProblem('');
        submit()
          .catch((error: unknown) => setProblem(error instanceof Error ? error.message : 'That did not work.'))
          .finally(() => setBusy(false));
      }}
    >
      {children}
      <p role="alert" className={problem ? 'text-critical' : 'sr-only'}>
        {problem}
      </p>
      <button type="submit" className="btn btn-main" disabled={busy || !ready}>
        {busy ? 'One moment…' : action}
      </button>
    </form>
  );
}

export function SignInScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState(linkExpired ? 'That link has expired or was already used. Ask for a new one here.' : '');
  // The link in the email has to lead back to a website, not to a file on this computer.
  const canReset = window.location.protocol.startsWith('http');
  const reset = async () => {
    if (!email) return setNote('Type your email address first.');
    try {
      await api.sendReset(email);
      setNote('If that is your account, an email with a link is on its way.');
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'That did not work.');
    }
  };
  return (
    <Card title="Sign in">
      <AccountForm action="Open my notes" ready={email !== '' && password !== ''} submit={() => api.signIn(email.trim(), password).then(open)}>
        <label className="grid gap-1.5 font-semibold">
          Email
          <input type="email" autoFocus autoComplete="username" className="field font-normal" value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="grid gap-1.5 font-semibold">
          Password
          <input type="password" autoComplete="current-password" className="field font-normal" value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
      </AccountForm>
      {canReset && (
        <button type="button" className="btn btn-quiet btn-small mt-3" onClick={() => void reset()}>
          Forgot your password?
        </button>
      )}
      <p role="status" className="mt-1 text-muted">
        {note}
      </p>
    </Card>
  );
}

export const MIN_PASSWORD = 12;

/** Opened by the link in a password email. */
export function NewPasswordScreen() {
  const [password, setPassword] = useState('');
  return (
    <Card title="Choose a new password">
      <AccountForm action="Save and open" ready={password.length >= MIN_PASSWORD} submit={() => api.changePassword(password).then(open)}>
        <label className="grid gap-1.5 font-semibold">
          New password
          <input type="password" autoFocus autoComplete="new-password" className="field font-normal" value={password} onChange={(event) => setPassword(event.target.value)} />
          <span className="font-normal text-muted">At least {MIN_PASSWORD} characters.</span>
        </label>
      </AccountForm>
    </Card>
  );
}

/** Last resort for a bug: the data is safe online, so starting the page over is enough. */
export class CrashGuard extends Component<{ children: ReactNode }, { crashed: boolean }> {
  override state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  override render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <Card title="Something short-circuited">
        <p className="mt-3 text-muted">This page ran into a problem. Everything already saved is safe online.</p>
        <button type="button" className="btn btn-main mt-5" onClick={() => location.reload()}>
          Reload
        </button>
      </Card>
    );
  }
}
