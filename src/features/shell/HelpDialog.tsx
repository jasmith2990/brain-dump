import { Modal } from '../../components/Overlay.tsx';
import { setUi, useUi } from '../../lib/ui.ts';
import { ALT, MOD } from '../capture/CaptureBar.tsx';

export const SHORTCUTS: { title: string; keys: [keys: string[], label: string][] }[] = [
  {
    title: 'Anywhere',
    keys: [
      [['N'], 'Dump a thought'],
      [[MOD, 'K'], 'Dump a thought, even while typing elsewhere'],
      [['G', 'H'], 'Home'],
      [['G', 'I'], 'Inbox'],
      [['G', 'R'], 'Review'],
      [['G', 'P'], 'Projects'],
      [[MOD, 'Z'], 'Undo the last action'],
      [['?'], 'This list'],
    ],
  },
  {
    title: 'While dumping',
    keys: [
      [['Enter'], 'Save'],
      [['Shift', 'Enter'], 'New line'],
      [[MOD, 'Enter'], 'Save and promote'],
      [[ALT, '1–5'], 'Importance'],
      [['#tag'], 'Add a tag'],
      [['!high'], 'Set importance (or !1 to !5)'],
    ],
  },
  {
    title: 'Inbox and Review',
    keys: [
      [['1–5'], 'Critical, High, Medium, Low, Someday'],
      [['0'], 'Clear importance'],
      [['P'], 'Promote to a project'],
      [['E'], 'Archive'],
      [['S'], 'Snooze'],
      [['Delete'], 'Delete'],
      [['↑', '↓'], 'Move through the inbox (or J and K)'],
      [['X'], 'Select, Shift + ↑↓ for more'],
      [['A'], 'Select all'],
      [['Enter'], 'Edit'],
      [['/'], 'Search'],
      [['K'], 'In Review: keep for another week'],
    ],
  },
  {
    title: 'Projects',
    keys: [
      [['C'], 'New project, or a new task inside one'],
      [['D'], 'Add from the dump'],
      [['V'], 'Switch between board and list'],
      [['Space'], 'Pick up the focused task, then ↑↓←→ and Space to drop it'],
    ],
  },
  {
    title: 'Subtasks',
    keys: [
      [['Enter'], 'Add another below'],
      [['Tab'], 'Nest under the one above'],
      [['Shift', 'Tab'], 'Move back out'],
      [[ALT, '↑↓'], 'Move up or down'],
      [['Backspace'], 'Delete when empty'],
    ],
  },
];

export function Shortcuts() {
  return (
    <div className="gap-x-10 sm:columns-2">
      {SHORTCUTS.map(({ title, keys }) => (
        <section key={title} className="mb-6 break-inside-avoid">
          <h3 className="mb-2 font-cond text-lg font-semibold text-volt">{title}</h3>
          <dl className="grid gap-1.5">
            {keys.map(([combo, label]) => (
              <div key={label} className="flex items-baseline gap-3">
                <dt className="flex w-28 shrink-0 gap-1">
                  {combo.map((key) => (
                    <kbd key={key} className="kbd">
                      {key}
                    </kbd>
                  ))}
                </dt>
                <dd>{label}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

export function HelpDialog() {
  const open = useUi((state) => state.helpOpen);
  return (
    <Modal open={open} onClose={() => setUi({ helpOpen: false })} title="Keyboard shortcuts" width="max-w-3xl">
      <div tabIndex={0} role="group" aria-label="Shortcuts" className="overflow-y-auto px-5 pt-2 pb-1 -outline-offset-2">
        <Shortcuts />
      </div>
    </Modal>
  );
}
