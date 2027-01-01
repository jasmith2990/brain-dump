import { type ReactNode, useEffect, useRef, useState } from 'react';
import { toDay } from '../../../shared/dates.ts';
import { Modal } from '../../components/Overlay.tsx';
import { Switcher } from '../../components/Switcher.tsx';
import type { Person, Space } from '../../../shared/types.ts';
import { attempt, changeSettings } from '../../lib/actions.ts';
import { api } from '../../lib/api.ts';
import { downloadBlob } from '../../lib/clipboard.ts';
import { feedback } from '../../lib/feedback.ts';
import { formatStamp, plural } from '../../lib/format.ts';
import { useHasKeyboard, useTitle } from '../../lib/hooks.ts';
import { canSetVolume, HAS_MUSIC, setMusicVolume, toggleMusic, useMusic } from '../../lib/music.ts';
import { useUnsentCount } from '../../lib/outbox.ts';
import { receive, send, useApp, useSettings, useSpace } from '../../lib/store.ts';
import { ask, setUi, toast } from '../../lib/ui.ts';
import { useSaveText } from '../shell/SaveStatus.tsx';
import { MIN_PASSWORD } from '../shell/Screens.tsx';

export default function SettingsPage() {
  useTitle('Settings');
  const hasKeyboard = useHasKeyboard();
  const space = useSpace();
  return (
    <div className="mx-auto max-w-4xl px-3 pt-8 sm:px-5">
      <h1 className="mb-6 font-stencil text-3xl tracking-wide">Settings</h1>
      <Storage />
      {space && <People space={space} />}
      <Look />
      {!space && <SampleData />}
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
  const space = useSpace();
  const isGuest = useApp((state) => state.spaces.length > 0 && state.spaces.every((item) => item.role !== 'owner'));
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
      downloadBlob(`${space ? fileSafe(space.name) : 'brain-dump'}-${toDay(new Date())}.zip`, blob);
      if (missing.length > 0) toast(`The backup is ready, but without ${missing.join(', ')}: that could not be downloaded.`, { tone: 'error' });
      else toast('Backup downloaded');
    });
  const restore = async (file: File) => {
    const yes = await ask({
      title: `Restore ${file.name}${space ? ` into ${space.name}` : ''}?`,
      body: `${space ? `This changes ${space.name} for everyone in it. ` : ''}Every thought and project in the backup returns to how it was then, replacing the version you have now. Anything added since stays.`,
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
    <Section title={space ? space.name : 'Your notes'}>
      <p className={`tabular-nums ${tone}`}>{state === 'ok' && sync?.lastSavedAt ? `Last saved ${formatStamp(sync.lastSavedAt, true)}` : text}</p>
      <p className="mt-2 text-muted">
        {space ? `Everything here is saved online, and everyone in ${space.name} can see and change it.` : 'Everything is saved online, and only your account can open it.'}
        {!space && isGuest && ' Whoever runs this Brain Dump could still look it up in its database.'} Download a backup now and then, so that is never the only copy. It
        holds all thoughts, projects and attached files{space ? ` of ${space.name}, not your personal ones` : ''}.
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

const fileSafe = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'space';

function People({ space }: { space: Space }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const isOwner = space.role === 'owner';
  const load = () => attempt(api.people(space.id)).then((found) => found && setPeople(found));
  useEffect(() => void load(), [space.id]);

  const approve = async () => {
    if ((await attempt(api.approvePerson(space.id, name.trim(), email.trim()).then(() => true))) === null) return;
    setName('');
    setEmail('');
    await load();
  };
  const remove = async (person: Person) => {
    const yes = await ask({
      title: `Remove ${person.name} from ${space.name}?`,
      body: person.joined
        ? `They can no longer open ${space.name}. What they added stays. Their login and personal notes remain until you delete the user in Supabase.`
        : 'Their email address can no longer be used for a login here.',
      action: 'Remove',
    });
    if (!yes) return;
    await attempt(api.removePerson(space.id, person.email!));
    await load();
  };
  const waiting = people?.some((person) => !person.joined);
  return (
    <Section title="People">
      <ul className="cut divide-y divide-line border border-line bg-panel">
        {people?.map((person) => (
          <li key={person.email ?? person.name} className="flex min-h-14 flex-wrap items-center gap-x-4 px-4 py-2">
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{person.name}</span>
              {person.email && <span className="block text-[0.9375rem] text-muted [overflow-wrap:anywhere]">{person.email}</span>}
            </span>
            {person.role === 'owner' && <span className="text-muted">Owner</span>}
            {!person.joined && <span className="text-high">No login yet</span>}
            {isOwner && person.role !== 'owner' && (
              <button type="button" className="btn btn-quiet btn-small" aria-label={`Remove ${person.name}`} onClick={() => void remove(person)}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {isOwner && waiting && (
        <p className="mt-3">
          Next, make their login: in Supabase, open <b>Authentication</b>, <b>Users</b>, <b>Add user</b>, <b>Create new user</b>, and use exactly the email address above. They can
          change the password here in Settings.
        </p>
      )}
      {isOwner && (
        <form
          className="mt-5 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void approve();
          }}
        >
          <label className="grid min-w-40 flex-1 gap-1.5 font-semibold">
            Name
            <input className="field font-normal" autoComplete="off" maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="grid min-w-56 flex-2 gap-1.5 font-semibold">
            Email
            <input type="email" className="field font-normal" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <button type="submit" className="btn" disabled={!name.trim() || !email.trim()}>
            Add to {space.name}
          </button>
        </form>
      )}
    </Section>
  );
}

function Account() {
  const [email, setEmail] = useState('');
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const unsent = useUnsentCount();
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
      {HAS_MUSIC && <BackgroundMusic />}
    </Section>
  );
}

function BackgroundMusic() {
  const { on, volume } = useMusic();
  const [hasVolume] = useState(canSetVolume);
  return (
    <>
      <label data-music className="mt-5 flex w-fit items-start gap-3">
        <input type="checkbox" className="mt-0.5" checked={on} onChange={toggleMusic} />
        <span>
          Background music
          <span className="block text-muted">Only on this device. It pauses while you are in another tab.</span>
        </span>
      </label>
      {hasVolume && (
        <label className="mt-4 flex w-fit flex-wrap items-center gap-x-4 font-semibold">
          Music volume
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(volume * 100)}
            className="h-11 w-52 accent-[var(--action)]"
            onChange={(event) => setMusicVolume(Number(event.target.value) / 100)}
          />
        </label>
      )}
    </>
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
