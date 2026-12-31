export type FileKind = 'image' | 'pdf' | 'markdown' | 'text' | 'video' | 'audio' | 'other';

const TYPES: Record<Exclude<FileKind, 'other'>, Record<string, string>> = {
  image: {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml',
  },
  pdf: { pdf: 'application/pdf' },
  video: { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' },
  audio: { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac' },
  markdown: { md: 'text/plain', markdown: 'text/plain' },
  // Everything readable is sent as plain text, HTML included, so nothing in it can run.
  text: Object.fromEntries(
    (
      'txt log csv tsv json jsonl xml yml yaml toml ini cfg conf env properties html htm css scss js mjs cjs ts jsx tsx ' +
      'py rb php go rs java kt c h cpp hpp cs swift lua sql sh bash zsh ps1 bat cmd ino gcode diff patch'
    )
      .split(' ')
      .map((extension) => [extension, 'text/plain']),
  ),
};

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** How the app can show a file. Decided by extension, never by what the uploader claims. */
export function fileKind(name: string): FileKind {
  const extension = extensionOf(name);
  for (const [kind, types] of Object.entries(TYPES)) {
    if (extension in types) return kind as FileKind;
  }
  return 'other';
}

export function contentType(name: string): string {
  const kind = fileKind(name);
  if (kind === 'other') return 'application/octet-stream';
  const type = TYPES[kind][extensionOf(name)]!;
  return type.startsWith('text/') ? `${type}; charset=utf-8` : type;
}

export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 999.5 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
