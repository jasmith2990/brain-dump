import type { Project } from '../../../shared/types.ts';
import { attempt } from '../../lib/actions.ts';
import { api } from '../../lib/api.ts';
import { copyText, downloadText } from '../../lib/clipboard.ts';
import { allSent } from '../../lib/store.ts';
import { toast } from '../../lib/ui.ts';

/** Prepares the brief, then offers what people do with it next. */
export async function exportBrief(project: Project, format: 'md' | 'json' = 'md'): Promise<void> {
  // Something typed a moment ago may still be on its way.
  await allSent();
  const brief = await attempt(api.exportProject(project.id, format));
  if (!brief) return;
  toast('The brief is ready', {
    actions: [
      { label: 'Download', run: () => downloadText(brief.name, brief.content) },
      {
        label: 'Copy',
        run: () => void copyText(brief.content).then((done) => (done ? toast('Brief copied') : toast('Copying did not work.', { tone: 'error' }))),
      },
    ],
  });
}
