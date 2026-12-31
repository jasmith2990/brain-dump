import { AlarmClock, AlarmClockOff, Archive, CloudOff, Ellipsis, FolderInput, FolderOpen, Inbox, Pencil, Trash2 } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { useLocation } from 'wouter';
import { STALE_AFTER_DAYS } from '../../../shared/constants.ts';
import { ageInDays, detailsOf, isSnoozed, titleOf } from '../../../shared/thoughts.ts';
import type { Thought } from '../../../shared/types.ts';
import { ImportanceMenu, importanceName, Slashes } from '../../components/Importance.tsx';
import { Menu, MenuItem, MenuLine, Tip } from '../../components/Menu.tsx';
import { Tag } from '../../components/Tags.tsx';
import { archive, remove, setImportance, unarchive, wake } from '../../lib/actions.ts';
import { formatAge, formatWake } from '../../lib/format.ts';
import { useProject } from '../../lib/store.ts';
import { setUi, useUi } from '../../lib/ui.ts';

export function ThoughtRow({
  thought,
  now,
  unsent,
  current,
  selected,
  leading,
  onClick,
  onEdit,
  onTag,
}: {
  thought: Thought;
  now: number;
  /** Still waiting in this browser for the server. */
  unsent?: boolean;
  current?: boolean;
  selected?: boolean;
  /** Goes in front of the importance, for example a checkbox. */
  leading?: ReactNode;
  onClick?: (event: MouseEvent) => void;
  onEdit?: () => void;
  onTag?: (tag: string) => void;
}) {
  const [, navigate] = useLocation();
  const zipping = useUi((state) => state.zipping.includes(thought.id));
  const project = useProject(thought.promotedTo?.projectId);
  const ids = [thought.id];
  const details = detailsOf(thought.text);
  const isFresh = now - Date.parse(thought.createdAt) < 4000;
  const isInInbox = thought.status === 'inbox';
  const snoozed = isSnoozed(thought, now);
  const promote = () => setUi({ promoting: ids });

  return (
    <div
      onClick={onClick}
      className={`group relative flex items-start gap-3 px-3 py-3 sm:px-4 ${zipping ? 'zipping' : ''} ${isFresh ? 'anim-arrive' : ''} ${
        current ? 'bg-raised shadow-[inset_3px_0_0_var(--volt)]' : selected ? 'bg-[color-mix(in_oklab,var(--volt-deep)_14%,transparent)]' : ''
      }`}
    >
      {leading}
      <ImportanceMenu value={thought.importance} onChange={(level) => void setImportance(ids, level)}>
        <button
          type="button"
          disabled={unsent || !isInInbox}
          className="-m-1.5 grid min-h-9 shrink-0 place-items-center p-1.5 pointer-coarse:min-h-11"
          aria-label={`Importance: ${importanceName(thought.importance)}`}
          title={importanceName(thought.importance)}
        >
          <Slashes level={thought.importance} />
        </button>
      </ImportanceMenu>

      <div className="min-w-0 flex-1">
        <p className="text-lg leading-snug font-medium [overflow-wrap:anywhere]">{titleOf(thought.text)}</p>
        {details && <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-muted [overflow-wrap:anywhere]">{details}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.9375rem] text-muted">
          {unsent ? (
            <span className="inline-flex items-center gap-1.5 text-high">
              <CloudOff size={15} aria-hidden /> Kept in this browser
            </span>
          ) : (
            <span
              className={isInInbox && !snoozed && ageInDays(thought.createdAt, now) >= STALE_AFTER_DAYS ? 'text-high' : ''}
              title={new Date(thought.createdAt).toLocaleString()}
            >
              {formatAge(thought.createdAt, now)}
              {thought.by && ` by ${thought.by}`}
            </span>
          )}
          {snoozed && (
            <span className="inline-flex items-center gap-1.5 text-low">
              <AlarmClock size={15} aria-hidden /> Back {formatWake(thought.snoozedUntil!, now)}
            </span>
          )}
          {project && (
            <button
              type="button"
              className="inline-flex items-center gap-1.5 text-volt hover:underline"
              onClick={() => {
                const task = thought.promotedTo?.taskId;
                navigate(`/projects/${project.id}${task && project.tasks.some((item) => item.id === task) ? `?task=${task}` : ''}`);
              }}
            >
              <FolderOpen size={15} aria-hidden /> {project.name}
            </button>
          )}
          {thought.status === 'promoted' && !project && <span>Its project was deleted</span>}
          {thought.tags.map((tag) => (
            <Tag key={tag} name={tag} onClick={onTag && (() => onTag(tag))} />
          ))}
        </div>
      </div>

      {!unsent && (
        <div className="-my-1 -mr-1.5 flex shrink-0 items-center" onClick={(event) => event.stopPropagation()}>
          {isInInbox && (
            <>
              <div
                className={`flex pointer-coarse:hidden ${current ? '' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'}`}
              >
                {snoozed ? (
                  <Tip label="Wake up now">
                    <button type="button" className="icon-btn" aria-label="Wake up now" onClick={() => void wake(ids)}>
                      <AlarmClockOff size={19} />
                    </button>
                  </Tip>
                ) : (
                  <Tip label="Snooze" keys="S">
                    <button type="button" className="icon-btn" aria-label="Snooze" onClick={() => setUi({ snoozing: ids })}>
                      <AlarmClock size={19} />
                    </button>
                  </Tip>
                )}
                <Tip label="Archive" keys="E">
                  <button type="button" className="icon-btn" aria-label="Archive" onClick={() => void archive(ids)}>
                    <Archive size={19} />
                  </button>
                </Tip>
              </div>
              <Tip label="Promote to a project" keys="P">
                <button type="button" className="icon-btn" aria-label="Promote to a project" onClick={promote}>
                  <FolderInput size={20} />
                </button>
              </Tip>
            </>
          )}
          <Menu
            label="Thought actions"
            trigger={
              <button type="button" className="icon-btn" aria-label="More actions">
                <Ellipsis size={20} />
              </button>
            }
          >
            {onEdit && thought.status !== 'promoted' && (
              <MenuItem onSelect={onEdit} hint="Enter">
                <Pencil /> Edit
              </MenuItem>
            )}
            {isInInbox ? (
              <>
                <MenuItem onSelect={promote} hint="P">
                  <FolderInput /> Promote
                </MenuItem>
                {snoozed ? (
                  <MenuItem onSelect={() => void wake(ids)}>
                    <AlarmClockOff /> Wake up now
                  </MenuItem>
                ) : (
                  <MenuItem onSelect={() => setUi({ snoozing: ids })} hint="S">
                    <AlarmClock /> Snooze
                  </MenuItem>
                )}
                <MenuItem onSelect={() => void archive(ids)} hint="E">
                  <Archive /> Archive
                </MenuItem>
              </>
            ) : (
              thought.status === 'archived' && (
                <MenuItem onSelect={() => void unarchive(ids)} hint="E">
                  <Inbox /> Back to inbox
                </MenuItem>
              )
            )}
            <MenuLine />
            <MenuItem onSelect={() => void remove(ids)} danger hint="Del">
              <Trash2 /> Delete
            </MenuItem>
          </Menu>
        </div>
      )}
    </div>
  );
}
