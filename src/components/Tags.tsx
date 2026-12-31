import { X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { normalizeTag } from '../../shared/capture.ts';
import { LIMITS } from '../../shared/constants.ts';
import { useApp } from '../lib/store.ts';

export function Tag({ name, onClick, active }: { name: string; onClick?: () => void; active?: boolean }) {
  const look = `font-cond text-[0.9375rem] leading-6 font-semibold ${active ? 'text-volt' : 'text-bronze'}`;
  if (!onClick) return <span className={look}>#{name}</span>;
  return (
    <button type="button" className={`${look} hover:underline`} onClick={onClick}>
      #{name}
    </button>
  );
}

/** Every tag in use, most used first. */
export function useKnownTags(): string[] {
  const { thoughts, projects } = useApp((state) => state.data);
  return useMemo(() => {
    const counts = new Map<string, number>();
    const items = [...thoughts, ...projects.flatMap((project) => project.tasks)];
    for (const { tags } of items) for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
  }, [thoughts, projects]);
}

/** Enter, comma or space adds the tag being typed. Backspace in an empty field removes the last one. */
export function TagInput({ value, onChange, placeholder = 'Add tag' }: { value: string[]; onChange: (tags: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState('');
  const known = useKnownTags();
  const listId = useId();

  const add = (raw: string) => {
    const tag = normalizeTag(raw);
    setText('');
    if (tag && !value.includes(tag) && value.length < LIMITS.tags) onChange([...value, tag]);
  };

  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      {value.map((tag) => (
        <span key={tag} className="cut inline-flex items-center gap-0.5 border border-line bg-well py-0.5 pr-0.5 pl-2" style={{ '--cut': '5px' }}>
          <Tag name={tag} />
          <button
            type="button"
            aria-label={`Remove tag ${tag}`}
            className="grid size-6 place-items-center text-faint hover:text-critical pointer-coarse:size-9"
            onClick={() => onChange(value.filter((item) => item !== tag))}
          >
            <X size={14} />
          </button>
        </span>
      ))}
      <input
        value={text}
        list={listId}
        aria-label="Add a tag"
        placeholder={placeholder}
        className="bare h-8 w-28 px-2 pointer-coarse:h-11"
        onChange={(event) => (/[,\s]$/.test(event.target.value) ? add(event.target.value) : setText(event.target.value))}
        onBlur={() => add(text)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            add(text);
          } else if (event.key === 'Backspace' && text === '') {
            onChange(value.slice(0, -1));
          }
        }}
      />
      <datalist id={listId}>
        {known.filter((tag) => !value.includes(tag)).map((tag) => (
          <option key={tag} value={tag} />
        ))}
      </datalist>
    </div>
  );
}
