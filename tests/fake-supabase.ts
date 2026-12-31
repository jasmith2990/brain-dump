import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';

/** What supabase/schema.sql expects to find: roles, sign-in and file tables. */
const GROUND = `
create role anon; create role authenticated; create role supabase_auth_admin;
create schema auth; create schema storage;
grant usage on schema public, auth, storage to anon, authenticated;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
create table storage.objects (bucket_id text, name text, primary key (bucket_id, name));
alter table storage.objects enable row level security;
grant select, insert, delete on storage.objects to authenticated, anon;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`;

export interface Fake {
  url: string;
  db: PGlite;
  userId: string;
  /** Requests fail as if the connection were gone. */
  down: boolean;
  /** The next save goes through but its answer is lost. */
  loseNextAnswer: boolean;
  requests: string[];
  /** Runs SQL the way a request with this user id (or none) would. */
  as<T>(user: string | null, sql: string, values?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

export const EMAIL = 'owner@example.com';

/** Stands in for Supabase with a real Postgres that runs the real rules. */
export async function startFake(port = 0, password = 'correct horse battery'): Promise<Fake> {
  const db = await PGlite.create();
  await db.exec(GROUND);
  await db.exec(fs.readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  const { rows } = await db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [EMAIL]);
  const userId = rows[0]!.id;
  const objects = new Map<string, { type: string; bytes: Buffer }>();

  const session = () => {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const user = { id: userId, aud: 'authenticated', email: EMAIL, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
    return { access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: userId, exp })}.x`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: randomUUID(), user };
  };

  const fake: Fake = {
    url: '', db, userId, down: false, loseNextAnswer: false, requests: [],
    as: (user, sql, values = []) =>
      db.transaction(async (tx) => {
        await tx.query("select set_config('request.jwt.sub', $1, true)", [user ?? '']);
        await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
        return (await tx.query(sql, values)).rows as never[];
      }),
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await db.close();
    },
  };

  const answer = async (req: http.IncomingMessage, url: URL, body: Buffer): Promise<[number, unknown, string?]> => {
    const path = decodeURIComponent(url.pathname);
    const json = () => JSON.parse(body.toString() || '{}');
    const token = /^Bearer (\w+)\.([\w-]+)\./.exec(req.headers.authorization ?? '');
    const user = token ? ((JSON.parse(Buffer.from(token[2]!, 'base64url').toString()) as { sub: string }).sub ?? null) : null;

    if (path === '/auth/v1/token') {
      if (url.searchParams.get('grant_type') === 'refresh_token') return [200, session()];
      const input = json();
      if (input.email !== EMAIL || input.password !== password) return [400, { code: 'invalid_credentials', msg: 'Invalid login credentials' }];
      return [200, session()];
    }
    if (path === '/auth/v1/user') {
      if (req.method === 'PUT') password = json().password;
      return [200, session().user];
    }
    if (path === '/auth/v1/logout') return [204, null];
    if (path === '/auth/v1/recover') return [200, {}];

    if (path === '/rest/v1/brain_heads') return [200, await fake.as(user, 'select rev::int from public.brain_heads')];
    if (path === '/rest/v1/brain_items') {
      const after = Number(url.searchParams.get('rev')!.replace('gt.', ''));
      const [offset, limit] = [Number(url.searchParams.get('offset') ?? 0), Number(url.searchParams.get('limit') ?? 1000)];
      return [200, await fake.as(user, 'select kind, id, data, updated_at from public.brain_items where rev > $1 order by rev, kind, id offset $2 limit $3', [after, offset, limit])];
    }
    if (path === '/rest/v1/rpc/save_items') {
      const { base_rev, changes } = json();
      const [row] = await fake.as<{ rev: number | null }>(user, 'select public.save_items($1, $2)::int as rev', [base_rev, JSON.stringify(changes)]);
      return [200, row!.rev];
    }

    if (path === '/storage/v1/object/list/files') {
      const { prefix, limit, offset = 0 } = json();
      const rows = await fake.as<{ name: string }>(user, 'select name from storage.objects where starts_with(name, $1) order by name offset $2 limit $3', [`${prefix}/`, offset, limit]);
      return [200, rows.map(({ name }) => ({ name: name.slice(prefix.length + 1) }))];
    }
    const file = /^\/storage\/v1\/object\/(sign\/)?files(?:\/(.+))?$/.exec(path);
    if (file) {
      const name = file[2]!;
      if (req.method === 'DELETE') {
        for (const prefix of json().prefixes as string[]) {
          const gone = await fake.as(user, "delete from storage.objects where bucket_id = 'files' and name = $1 returning name", [prefix]);
          if (gone.length > 0) objects.delete(prefix);
        }
        return [200, []];
      }
      if (req.method === 'POST' && !file[1]) {
        await fake.as(user, "insert into storage.objects values ('files', $1)", [name]);
        objects.set(name, { type: req.headers['content-type']!, bytes: body });
        return [200, { Key: name }];
      }
      const visible = url.searchParams.get('token') === 'signed' || (await fake.as(user, "select 1 from storage.objects where name = $1", [name])).length > 0;
      if (!visible || !objects.has(name)) return [400, { statusCode: '404', error: 'not_found', message: 'Object not found' }];
      if (req.method === 'POST') return [200, { signedURL: `/object/sign/files/${name}?token=signed` }];
      return [200, objects.get(name)!.bytes, objects.get(name)!.type];
    }
    return [404, { message: `No such address: ${path}` }];
  };

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const url = new URL(req.url!, 'http://fake');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*, authorization, apikey, content-type, x-client-info, range, accept-profile, content-profile, x-supabase-api-version, prefer, accept');
    res.setHeader('Access-Control-Allow-Methods', '*');
    if (fake.down) return void req.socket.destroy();
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();
    fake.requests.push(`${req.method} ${url.pathname}`);
    let result: [number, unknown, string?];
    try {
      result = await answer(req, url, Buffer.concat(chunks));
    } catch (error) {
      result = [403, { code: (error as { code?: string }).code ?? 'X', message: (error as Error).message }];
    }
    if (fake.loseNextAnswer && url.pathname.endsWith('/save_items')) {
      fake.loseNextAnswer = false;
      return void req.socket.destroy();
    }
    const [status, value, type] = result;
    if (url.searchParams.has('download')) res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(url.searchParams.get('download')!)}`);
    res.writeHead(status, { 'Content-Type': type ?? 'application/json' });
    res.end(status === 204 ? undefined : type ? (value as Buffer) : JSON.stringify(value));
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  fake.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return fake;
}

if (process.argv[1]?.endsWith('fake-supabase.ts')) {
  const fake = await startFake(Number(process.argv[2] ?? 54321));
  // Lets a browser test change the weather.
  http.createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x');
    if (url.pathname === '/down') fake.down = true;
    if (url.pathname === '/up') fake.down = false;
    if (url.pathname === '/lose') fake.loseNextAnswer = true;
    const rows = url.pathname === '/items' ? (await fake.db.query('select kind, id, data from public.brain_items')).rows : url.pathname === '/objects' ? (await fake.db.query('select name from storage.objects')).rows : [];
    res.end(JSON.stringify(rows));
  }).listen(Number(process.argv[2] ?? 54321) + 1, '127.0.0.1');
  console.log(`fake Supabase on ${fake.url}`);
}
