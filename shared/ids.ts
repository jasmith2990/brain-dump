// No look-alike characters (l, o, 0, 1): these ids end up in folder names people read.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** getRandomValues also works on plain-http LAN addresses, where randomUUID does not. */
export function randomToken(length: number): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => ALPHABET[byte & 31]).join('');
}

export const newId = {
  thought: () => `t-${randomToken(10)}`,
  task: () => `k-${randomToken(10)}`,
  subtask: () => `s-${randomToken(10)}`,
  phase: () => `ph-${randomToken(8)}`,
  log: () => `l-${randomToken(10)}`,
  attachment: () => `att-${randomToken(9)}`,
  /** Readable on disk: "garage-network-k3x9q2". Stays put if the project is renamed. */
  project: (name: string) => `${slugify(name)}-${randomToken(6)}`,
};

export function slugify(value: string, fallback = 'project', maxLength = 32): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return slug || fallback;
}

/**
 * Ids become file and folder names, so only a strict lowercase subset is allowed:
 * no dots, no separators, nothing that differs only by case.
 */
export function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(value);
}
