import { newId } from '../../shared/ids.ts';
import { toDay } from '../../shared/dates.ts';
import { normalizeSubtasks } from '../../shared/progress.ts';
import type { Importance, Patch, Phase, Project, Subtask, Task, Thought } from '../../shared/types.ts';
import { defaultPhases } from './schema.ts';
import type { Store } from './store.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type SubtaskSeed = [title: string, done: boolean, children?: SubtaskSeed[]];

function subtasks(seeds: SubtaskSeed[], depth = 0): Subtask[] {
  return seeds.flatMap(([title, done, children = []]) => [
    { id: newId.subtask(), title, done, notes: '', depth, attachmentIds: [] },
    ...subtasks(children, depth + 1),
  ]);
}

/** Adds clearly marked example data. Everything it creates carries `sample: true`. */
export function loadSample(store: Store): Patch {
  const now = Date.now();
  const at = (agoMs: number) => new Date(now - agoMs).toISOString();
  const inDays = (days: number) => toDay(new Date(now + days * DAY));

  const thought = (agoMs: number, text: string, tags: string[], importance: Importance | null = null): Thought => ({
    id: newId.thought(), text, importance, tags, status: 'inbox', snoozedUntil: null, reviewedAt: null,
    promotedTo: null, createdAt: at(agoMs), updatedAt: at(agoMs), sample: true,
  });
  const thoughts = [
    thought(2 * HOUR, 'Label every breaker in the garage panel\nHalf of them say SPARE and at least two are wrong.', ['garage', 'electrical'], 'high'),
    thought(5 * HOUR, 'Check that the weekly NAS backup really runs', ['homelab']),
    thought(26 * HOUR, 'Write down the router config before I forget it again', ['homelab', 'network'], 'critical'),
    thought(30 * HOUR, 'Sketch a wall mount for the cordless tools', ['garage', '3dprint'], 'low'),
    thought(3 * DAY, 'Find a dust collector that fits under the bench', ['garage']),
    thought(9 * DAY, 'Sort the box of mystery cables', ['garage']),
    thought(12 * DAY, 'Learn enough KiCad to draw the relay board', ['electronics'], 'someday'),
    thought(17 * DAY, 'Compare small label printers', ['tools'], 'low'),
  ];

  const task = (phase: Phase, title: string, over: Partial<Task> = {}): Task => ({
    id: newId.task(), phaseId: phase.id, title, notes: '', importance: null, dueDate: null, tags: [], subtasks: [],
    attachmentIds: [], sourceThoughtId: null, createdAt: at(6 * DAY), updatedAt: at(DAY),
    completedAt: phase.isDone ? at(3 * DAY) : null, sample: true, ...over,
  });
  const project = (name: string, over: Partial<Project>): Project => ({
    id: newId.project(name), name, notes: '', importance: 'medium', dueDate: null, status: 'active',
    phases: defaultPhases(), tasks: [], log: [], attachments: [], createdAt: at(8 * DAY), updatedAt: at(2 * HOUR),
    sample: true, ...over,
  });
  const phasesOf = (item: Project) => item.phases as [Phase, Phase, Phase, Phase, Phase];

  const network = project('Garage network upgrade', {
    importance: 'high',
    dueDate: inDays(12),
    notes: 'Wired gigabit to the workbench and solid Wi-Fi in the whole garage, without cables across the floor.',
  });
  {
    const [backlog, planning, doing, blocked, done] = phasesOf(network);
    const cable = task(doing, 'Run cable from the panel to the workbench', {
      importance: 'high',
      dueDate: inDays(4),
      subtasks: normalizeSubtasks(
        subtasks([
          ['Measure and buy', false, [['Measure the run along the joists', true], ['Order the cable and jacks', true]]],
          ['Drill through the top plate', true],
          ['Pull both runs', false],
          ['Terminate both ends', false, [['Keystone at the bench', false], ['Patch panel side', false]]],
        ]),
      ),
    });
    network.tasks = [
      cable,
      task(blocked, 'Mount the access point', { dueDate: inDays(6), notes: 'Waiting for the ceiling bracket to arrive.' }),
      task(planning, 'Choose a quiet PoE switch', {
        importance: 'medium',
        subtasks: subtasks([['List what needs power', true], ['Compare fan noise', false]]),
      }),
      task(backlog, 'Label both ends of every cable', { importance: 'low' }),
      task(done, 'Map every device that needs a wired port', {
        subtasks: subtasks([['Workbench', true], ['3D printer', true], ['Camera', true]]),
      }),
    ];
    const entry = (agoMs: number, text: string) => ({
      id: newId.log(), at: at(agoMs), text, editedAt: null, sample: true,
    });
    network.log = [
      entry(4 * DAY, 'Measured the run: 18 m with slack. The conduit fits two cables.'),
      entry(20 * HOUR, 'Bench port only linked at 100 Mbit.\n\n- Swapped the patch cable: no change\n- Re-terminated the keystone: the **blue pair was reversed**\n\nNow at 1 Gbit.'),
    ];
  }

  const panel = project('Workbench control panel', {
    importance: 'medium',
    updatedAt: at(2 * DAY),
    notes: 'One box with switches for the lights, the dust collector and the compressor.',
  });
  {
    const [backlog, planning, doing] = phasesOf(panel);
    panel.tasks = [
      task(doing, 'Draw the front panel layout', { subtasks: subtasks([['Measure the switches', true], ['Print a paper template', false]]) }),
      task(planning, 'Pick relays for a 10 A load', { importance: 'high', dueDate: inDays(-1) }),
      task(backlog, 'Order an enclosure'),
      task(backlog, 'Add an emergency stop', { importance: 'critical' }),
    ];
  }

  return store.update((tx) => {
    for (const item of thoughts) tx.putThought(item);
    tx.putProject(network);
    tx.putProject(panel);
  }).patch;
}

/**
 * Removes only what loadSample created. A sample project that has since gained real tasks,
 * notes or files stays, with just the sample parts taken out.
 */
export function removeSample(store: Store): Patch {
  const { patch } = store.update((tx) => {
    for (const thought of store.data.thoughts) {
      if (thought.sample) tx.removeThought(thought.id);
    }
    for (const { id, sample, tasks, log, attachments } of store.data.projects) {
      const parts = [...tasks, ...log, ...attachments];
      if (sample && parts.every((part) => part.sample)) {
        tx.removeProject(id);
        continue;
      }
      if (!sample && !parts.some((part) => part.sample)) continue;

      const project = tx.project(id);
      delete project.sample;
      const gone = new Set(attachments.filter((item) => item.sample).map((item) => item.id));
      const keep = (ids: string[]) => ids.filter((item) => !gone.has(item));
      project.attachments = project.attachments.filter((item) => !item.sample);
      project.log = project.log.filter((item) => !item.sample);
      project.tasks = project.tasks
        .filter((item) => !item.sample)
        .map((item) => ({
          ...item,
          attachmentIds: keep(item.attachmentIds),
          subtasks: item.subtasks.map((subtask) => ({ ...subtask, attachmentIds: keep(subtask.attachmentIds) })),
        }));
    }
  });
  return patch;
}
