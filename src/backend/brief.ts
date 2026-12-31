import { IMPORTANCE_LABEL } from '../../shared/constants.ts';
import { toDay } from '../../shared/dates.ts';
import { formatSize } from '../../shared/files.ts';
import { countSubtasks, projectProgress } from '../../shared/progress.ts';
import type { Attachment, Project, Subtask, Task } from '../../shared/types.ts';

const minutes = (date: Date) =>
  `${toDay(date)} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** Titles are plain text, so characters Markdown would act on are escaped. Notes are left alone. */
const plain = (text: string) =>
  text
    .replace(/\s*\n\s*/g, ' ')
    .replace(/([\\`*[\]<>|])/g, '\\$1')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_');

const indent = (text: string, prefix: string) =>
  text
    .split('\n')
    .map((line) => (line.trim() ? prefix + line : ''))
    .join('\n');

function fileNames(ids: string[], attachments: Attachment[]): string {
  return ids
    .flatMap((id) => attachments.find((attachment) => attachment.id === id) ?? [])
    .map((attachment) => plain(attachment.name))
    .join(', ');
}

function subtaskLines(subtask: Subtask, attachments: Attachment[]): string[] {
  const pad = '  '.repeat(subtask.depth + 1);
  const files = fileNames(subtask.attachmentIds, attachments);
  return [
    `${pad}- [${subtask.done ? 'x' : ' '}] ${plain(subtask.title) || 'Untitled'}${files ? ` (files: ${files})` : ''}`,
    ...(subtask.notes.trim() ? [indent(subtask.notes.trim(), `${pad}  `)] : []),
  ];
}

function taskLines(task: Task, isDone: boolean, attachments: Attachment[]): string[] {
  const { done, total } = countSubtasks(task.subtasks);
  const facts = [
    task.importance && IMPORTANCE_LABEL[task.importance],
    task.dueDate && `due ${task.dueDate}`,
    total > 0 && `${done} of ${total} subtasks`,
    task.tags.length > 0 && task.tags.map((tag) => `#${tag}`).join(' '),
  ].filter(Boolean);
  const files = fileNames(task.attachmentIds, attachments);
  return [
    `- [${isDone ? 'x' : ' '}] **${plain(task.title)}**${facts.length > 0 ? ` (${facts.join(', ')})` : ''}`,
    ...(task.notes.trim() ? ['', indent(task.notes.trim(), '  '), ''] : []),
    ...(files ? [`  Files: ${files}`] : []),
    ...task.subtasks.flatMap((subtask) => subtaskLines(subtask, attachments)),
  ];
}

/** Everything about a project in one Markdown file that reads well anywhere. */
export function projectBrief(project: Project, now: Date): string {
  const progress = projectProgress(project);
  const lines: string[] = [
    `# ${plain(project.name)}`,
    '',
    [
      `**Priority:** ${IMPORTANCE_LABEL[project.importance]}`,
      `**Due:** ${project.dueDate ?? 'not set'}`,
      `**Progress:** ${progress.percent}% (${progress.doneTasks} of ${progress.totalTasks} tasks done)`,
    ].join('  \n'),
    '',
  ];

  if (project.notes.trim()) lines.push('## Notes', '', project.notes.trim(), '');

  lines.push('## Phases', '', '| Phase | Tasks | Complete |', '| --- | ---: | ---: |');
  for (const { phase, tasks, percent } of progress.phases) {
    lines.push(`| ${plain(phase.name)} | ${tasks} | ${tasks > 0 ? `${percent}%` : ''} |`);
  }
  lines.push('');
  for (const phase of project.phases) {
    const tasks = project.tasks.filter((task) => task.phaseId === phase.id);
    if (tasks.length === 0) continue;
    lines.push(`### ${plain(phase.name)}`, '');
    for (const task of tasks) lines.push(...taskLines(task, phase.isDone, project.attachments));
    lines.push('');
  }

  if (project.attachments.length > 0) {
    lines.push('## Files', '', '| File | Size | Added | Stored in |', '| --- | ---: | --- | --- |');
    for (const file of project.attachments) {
      const stored = `attachments/${project.id}/${file.fileName}`;
      lines.push(`| ${plain(file.name)} | ${formatSize(file.size)} | ${toDay(new Date(file.addedAt))} | \`${stored}\` |`);
    }
    lines.push('');
  }

  if (project.log.length > 0) {
    lines.push('## Log', '');
    for (const entry of [...project.log].sort((a, b) => b.at.localeCompare(a.at))) {
      lines.push(`### ${minutes(new Date(entry.at))}`, '', entry.text.trim(), '');
    }
  }

  lines.push('---', '', `Exported from Brain Dump on ${minutes(now)}. Powered by Jake.`);
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}
