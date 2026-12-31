import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { device as newDevice, texts } from './device.ts';
import { EMAIL, type Fake, startFake } from './fake-supabase.ts';

let fake: Fake;
beforeEach(async () => void (fake = await startFake()));
afterEach(() => fake.close());

const device = (...options: Parameters<typeof newDevice> extends [Fake, ...infer Rest] ? Rest : never) => newDevice(fake, ...options);

describe('shared spaces', () => {
  const brother = { email: 'brother@example.com', password: 'another long password' };
  const join = async () => {
    const space = await fake.startSpace();
    await fake.as(fake.userId, "select public.approve_person($1, ' Brother@Example.com ', 'Sam')", [space]);
    const id = await fake.addUser(brother.email, brother.password);
    return { space, id };
  };

  it('are worked on by everyone in them, with names, at the same time', async () => {
    const { space } = await join();
    const [a, b] = [await device(true, { space, by: 'Owner' }), await device(true, { ...brother, space, by: 'Sam' })];
    await Promise.all([1, 2, 3].flatMap((n) => [a.call('POST', '/thoughts', { text: `a${n}` }), b.call('POST', '/thoughts', { text: `b${n}` })]));
    const { id } = await a.call('POST', '/projects', { name: 'Prototype' });
    await b.store.pull();
    await Promise.all([a.call('POST', `/projects/${id}/tasks`, { title: 'from a' }), b.call('POST', `/projects/${id}/log`, { text: 'from b' })]);
    await Promise.all([a.store.pull(), b.store.pull()]);
    for (const { store } of [a, b]) {
      expect(store.data.thoughts.map(({ text, by }) => `${text} ${by}`).sort()).toEqual(['a1 Owner', 'a2 Owner', 'a3 Owner', 'b1 Sam', 'b2 Sam', 'b3 Sam']);
      expect(store.requireProject(id)).toMatchObject({ tasks: [{ title: 'from a' }], log: [{ text: 'from b', by: 'Sam' }] });
    }
  });

  it('keep personal notes and files personal, both ways', async () => {
    const { space, id } = await join();
    const mine = await device();
    await mine.call('POST', '/thoughts', { text: 'only the owner' });
    const his = await device(true, brother);
    await his.call('POST', '/thoughts', { text: 'only the brother' });
    await (await device(true, { space })).call('POST', '/thoughts', { text: 'both' });
    await fake.as(fake.userId, "insert into storage.objects values ('files', $1), ('files', $2)", [`${fake.userId}/p/a`, `${space}/p/a`]);
    await his.store.pull();
    await mine.store.pull();
    expect(texts(his.store)).toEqual(['only the brother']);
    expect(texts(mine.store)).toEqual(['only the owner']);
    expect(await fake.as(id, 'select name from storage.objects')).toEqual([{ name: `${space}/p/a` }]);
    expect(await fake.as(id, 'select user_id from public.brain_items')).toEqual([{ user_id: id }]);
    expect(await fake.as(fake.userId, 'select user_id from public.brain_items')).toEqual([{ user_id: fake.userId }]);
    expect(await fake.as(id, "update public.brain_items set data = '{}' where user_id = $1 returning id", [fake.userId])).toEqual([]);
    expect(await fake.as(id, 'delete from storage.objects where name = $1 returning name', [`${fake.userId}/p/a`])).toEqual([]);
    await expect(fake.as(id, 'insert into public.brain_items (user_id, kind, id, rev) values ($1, $2, $3, 1)', [fake.userId, 'thought', 'x'])).rejects.toThrow(/row-level security/);
  });

  it('show nothing to anyone else', async () => {
    const { space } = await join();
    await (await device(true, { space })).call('POST', '/thoughts', { text: 'both' });
    await fake.as(fake.userId, "insert into storage.objects values ('files', $1)", [`${space}/p/a`]);
    // Someone with an account, in another space only.
    const other = await fake.startSpace('Other');
    await fake.as(fake.userId, "select public.approve_person($1, 'x@example.com', 'X')", [other]);
    const x = await fake.addUser('x@example.com', 'x');
    for (const sql of ['select * from public.space_items', 'select * from public.space_heads', 'select * from storage.objects', 'delete from storage.objects returning name']) {
      expect(await fake.as(x, sql)).toEqual([]);
    }
    expect(await fake.as(x, 'select * from public.people($1)', [space])).toEqual([]);
    expect(await fake.as(x, 'select name from public.my_spaces()')).toEqual([{ name: 'Other' }]);
    await expect(fake.as(x, "select public.save_space_items($1, 1, '[]')", [space])).rejects.toThrow(/Not a member/);
    await expect(fake.as(x, 'insert into public.space_heads values ($1, 5)', [space])).rejects.toThrow(/row-level security/);
    await expect(fake.as(x, "insert into storage.objects values ('files', $1)", [`${space}/p/b`])).rejects.toThrow(/row-level security/);
    for (const sql of ['select * from public.space_items', 'select * from public.my_spaces()', `select * from public.people('${space}')`, `select public.save_space_items('${space}', 0, '[]')`, `select public.approve_person('${space}', 'e@e.com', 'E')`]) {
      await expect(fake.as(null, sql)).rejects.toThrow(/permission denied/);
    }
  });

  it('are managed by their owner only', async () => {
    const { space, id } = await join();
    await expect(fake.as(id, "select public.approve_person($1, 'friend@example.com', 'F')", [space])).rejects.toThrow(/Only the owner/);
    await expect(fake.as(id, 'select public.remove_person($1, $2)', [space, EMAIL])).rejects.toThrow(/Only the owner/);
    for (const sql of ['select * from private.members', 'select * from private.approved', "update private.members set role = 'owner'", `select private.start_space('Mine', '${brother.email}', 'S')`]) {
      await expect(fake.as(id, sql)).rejects.toThrow(/permission denied/);
    }
    expect(await fake.as(id, 'select name, email from public.people($1)', [space])).toEqual([{ name: 'Owner', email: null }, { name: 'Sam', email: null }]);
    await fake.as(fake.userId, 'select public.remove_person($1, $2)', [space, EMAIL]);
    expect(await fake.as(fake.userId, 'select name, email, joined from public.people($1)', [space])).toEqual([
      { name: 'Owner', email: EMAIL, joined: true },
      { name: 'Sam', email: brother.email, joined: true },
    ]);
    await expect(fake.as(fake.userId, "select public.approve_person($1, 'nonsense', 'N')", [space])).rejects.toThrow(/not an email/);
  });

  it('close for someone who was removed, who keeps their personal notes', async () => {
    const { space } = await join();
    const [his, personal] = [await device(true, { ...brother, space }), await device(true, brother)];
    await his.call('POST', '/thoughts', { text: 'before' });
    await personal.call('POST', '/thoughts', { text: 'private' });
    await fake.as(fake.userId, 'select public.remove_person($1, $2)', [space, brother.email]);
    await expect(his.store.pull()).rejects.toMatchObject({ code: 'no_access' });
    await expect(his.call('POST', '/thoughts', { text: 'after' })).rejects.toMatchObject({ code: 'no_access' });
    await personal.store.pull();
    expect(texts(personal.store)).toEqual(['private']);
    await fake.as(fake.userId, "select public.approve_person($1, $2, 'Sam')", [space, brother.email]);
    await his.store.pull();
    expect(texts(his.store)).toEqual(['before']);
  });

  it('only let approved addresses get an account, once', async () => {
    const space = await fake.startSpace();
    await fake.as(fake.userId, "select public.approve_person($1, 'late@example.com', 'L')", [space]);
    await fake.as(fake.userId, "select public.remove_person($1, 'late@example.com')", [space]);
    await expect(fake.addUser('late@example.com', 'x')).rejects.toThrow(/approved/);
  });
});
