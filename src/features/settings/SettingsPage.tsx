import { type ReactNode, useEffect, useRef, useState } from 'react';
import { toDay } from '../../../shared/dates.ts';
import { Modal } from '../../components/Overlay.tsx';
import { Switcher } from '../../components/Switcher.tsx';
import { attempt, changeSettings } from '../../lib/actions.ts';
import { api } from '../../lib/api.ts';
import { downloadBlob } from '../../lib/clipboard.ts';
import { feedback } from '../../lib/feedback.ts';
import { formatStamp, plural } from '../../lib/format.ts';
import { useHasKeyboard, useTitle } from '../../lib/hooks.ts';
import { useOutbox } from '../../lib/outbox.ts';
import { receive, send, useApp, useSettings } from '../../lib/store.ts';
import { ask, setUi, toast } from '../../lib/ui.ts';
import { useSaveText } from '../shell/SaveStatus.tsx';
import { MIN_PASSWORD } from '../shell/Screens.tsx';

export default function SettingsPage() {
  useTitle('Settings');
  const hasKeyboard = useHasKeyboard();
  return (
    <div className="mx-auto max-w-4xl px-3 pt-8 sm:px-5">
      <h1 className="mb-6 font-stencil text-3xl tracking-wide">Settings</h1>
      <Storage />
      <Look />
      <SampleData />
      <Account />
      {hasKeyboard && (
        <Section title="Keyboard">
          <button type="button" className="btn" onClick={() => setUi({ helpOpen: true })}>
            Show all shortcuts
          </button>
          <p className="mt-2 text-muted">
            Or press <kbd className="kbd">?</kbd> anywhere.
          </p>
        </Section>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-3 border-t border-line py-7 md:grid-cols-[11rem_minmax(0,1fr)]">
      <h2 className="font-cond text-xl font-semibold">{title}</h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Storage() {
  const sync = useApp((state) => state.sync);
  const { text, tone, state } = useSaveText();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState('');

  const run = async (what: string, work: () => Promise<void>) => {
    setBusy(what);
    await attempt(work());
    setBusy('');
  };
  const backUp = () =>
    run('backup', async () => {
      const { blob, missing } = await api.makeBackup();
      downloadBlob(`brain-dump-${toDay(new Date())}.zip`, blob);
      if (missing.length > 0) toast(`The backup is ready, but without ${missing.join(', ')}: that could not be downloaded.`, { tone: 'error' });
      else toast('Backup downloaded');
    });
  const restore = async (file: File) => {
    const yes = await ask({
      title: `Restore ${file.name}?`,
      body: 'Every thought and project in the backup returns to how it was then, replacing the version you have now. Anything you added since stays.',
      action: 'Restore this backup',
      danger: false,
    });
    if (!yes) return;
    await run('restore', async () => {
      const { patch, thoughts, projects } = await api.restoreBackup(file);
      receive(patch);
      toast(`Restored ${plural(thoughts, 'thought')} and ${plural(projects, 'project')}`);
    });
  };
  return (
    <Section title="Your notes">
      <p className={`tabular-nums ${tone}`}>{state === 'ok' && sync?.lastSavedAt ? `Last saved ${formatStamp(sync.lastSavedAt, true)}` : text}</p>
      <p className="mt-2 text-muted">
        Everything is saved online in your own Supabase project, and only your account can open it. Download a backup now and then, so that is never your only copy.
        It holds all thoughts, projects and attached files.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={busy !== ''} onClick={() => void backUp()}>
          {busy === 'backup' ? 'Packing…' : 'Download a backup'}
        </button>
        <button type="button" className="btn" disabled={busy !== ''} onClick={() => picker.current?.click()}>
          {busy === 'restore' ? 'Restoring…' : 'Restore a backup'}
        </button>
        <input
          ref={picker}
          type="file"
          accept=".zip,.json"
          hidden
          data-testid="backup-input"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void restore(file);
          }}
        />
      </div>
    </Section>
  );
}

function Account() {
  const [email, setEmail] = useState('');
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const unsent = useOutbox((state) => state.items.length);
  useEffect(() => void api.accountEmail().then(setEmail), []);

  const leave = async () => {
    const yes =
      unsent === 0 ||
      (await ask({
        title: 'Sign out now?',
        body: `${plural(unsent, 'thought is', 'thoughts are')} not saved online yet. They stay in this browser until you sign in here again.`,
        action: 'Sign out',
        danger: false,
      }));
    if (yes) await attempt(api.signOut());
  };
  return (
    <Section title="Account">
      <p className="[overflow-wrap:anywhere]">{email}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => setOpen(true)}>
          Change password
        </button>
        <button type="button" className="btn" onClick={() => void leave()}>
          Sign out
        </button>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Change password">
        <form
          className="grid gap-4 px-5 pt-1 pb-5"
          onSubmit={async (event) => {
            event.preventDefault();
            if ((await attempt(api.changePassword(password).then(() => true))) === null) return;
            setOpen(false);
            setPassword('');
            toast('Password changed');
          }}
        >
          <label className="grid gap-1.5 font-semibold">
            New password
            <input type="password" autoComplete="new-password" className="field font-normal" value={password} onChange={(event) => setPassword(event.target.value)} />
            <span className="font-normal text-muted">At least {MIN_PASSWORD} characters.</span>
          </label>
          <button type="submit" className="btn btn-main" disabled={password.length < MIN_PASSWORD}>
            Change password
          </button>
        </form>
      </Modal>
    </Section>
  );
}

function Look() {
  const { theme, sound } = useSettings();
  return (
    <Section title="Look and sound">
      <div className="flex flex-wrap items-center gap-4">
        <Switcher
          label="Theme"
          value={theme}
          options={[
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
          ]}
          onChange={(next) => void changeSettings({ theme: next })}
        />
      </div>
      <label className="mt-5 flex w-fit items-start gap-3">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={sound}
          onChange={() => {
            if (!sound) feedback('dump', true);
            void changeSettings({ sound: !sound });
          }}
        />
        <span>
          Clicks and zips
          <span className="block text-muted">Short mechanical sounds when you dump, sort and promote. Android phones buzz as well.</span>
        </span>
      </label>
    </Section>
  );
}

function SampleData() {
  const hasSample = useApp(({ data }) => data.thoughts.some((item) => item.sample) || data.projects.some((project) => project.sample || project.tasks.some((task) => task.sample)));
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    if (await attempt(send(hasSample ? api.removeSample : api.loadSample))) toast(hasSample ? 'Sample data removed' : 'Sample data loaded');
    setBusy(false);
  };
  return (
    <Section title="Sample data">
      <p className="text-muted">
        {hasSample
          ? 'The example thoughts and projects are loaded. Removing them keeps everything you added or changed yourself.'
          : 'Two example projects and a few thoughts to try things out. You can remove them again here.'}
      </p>
      <button type="button" className="btn mt-4" disabled={busy} onClick={() => void run()}>
        {hasSample ? 'Remove sample data' : 'Load sample data'}
      </button>
    </Section>
  );
}
