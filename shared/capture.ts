import { IMPORTANCE, LIMITS } from './constants.ts';
import type { Importance } from './types.ts';

export interface ParsedCapture {
  text: string;
  tags: string[];
  importance: Importance | null;
}

// "#tag" needs a space (or line start) before it and at least one letter in it,
// so "C#", "#3 cylinder" and "site.com/#top" are left alone.
const TAG = /(?<=^|\s)#((?=[\p{N}_-]*\p{L})[\p{L}\p{N}][\p{L}\p{N}_-]*)/gu;
const LEVEL = /(?<=^|\s)!(critical|high|medium|med|low|someday|[1-5])(?=$|\s)/gi;
const TRAILING_TOKENS = /(?:\s+|^)(?:#[\p{L}\p{N}_-]+|\s)+$/u;

/** "#ff8800" is a colour, not a tag. */
const isHexColour = (tag: string) => /^(?=.*\d)[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(tag);

export function normalizeTag(value: string): string {
  return value
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '')
    .slice(0, LIMITS.tag);
}

export function normalizeTags(values: readonly string[]): string[] {
  return [...new Set(values.map(normalizeTag).filter(Boolean))].slice(0, LIMITS.tags);
}

function toImportance(token: string): Importance {
  const value = token.toLowerCase();
  if (value === 'med') return 'medium';
  const byNumber = IMPORTANCE[Number(value) - 1];
  return byNumber ?? (value as Importance);
}

/**
 * Pulls "#tags" and "!high" / "!2" out of a quick capture.
 * Tags at the end of a line are removed; tags inside a sentence keep their word,
 * so "look into #python packaging" stays readable.
 */
export function parseCapture(raw: string): ParsedCapture {
  let importance: Importance | null = null;
  const tags: string[] = [];

  const text = raw
    .split(/\r?\n/)
    .map((line) => {
      let next = line.replace(LEVEL, (_match, token: string) => {
        importance = toImportance(token);
        return '';
      });

      let found = false;
      for (const match of next.matchAll(TAG)) {
        const tag = match[1] ?? '';
        if (isHexColour(tag)) continue;
        tags.push(tag);
        found = true;
      }
      if (found) {
        const trailing = next.match(TRAILING_TOKENS);
        if (trailing && !trailing[0].split(/\s+/).some((token) => isHexColour(token.replace(/^#/, '')))) {
          next = next.slice(0, trailing.index);
        }
        next = next.replace(TAG, (match, tag: string) => (isHexColour(tag) ? match : tag));
      }
      // Close the gap a removed token leaves, without touching indentation.
      return next === line ? line : next.replace(/(\S)[ \t]{2,}/g, '$1 ').trimEnd();
    })
    .join('\n')
    .trim();

  return {
    // A capture that is nothing but tags still has to say something.
    text: text || raw.replace(LEVEL, '').replace(/#/g, '').replace(/\s+/g, ' ').trim(),
    tags: normalizeTags(tags),
    importance,
  };
}
