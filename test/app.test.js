import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startMock, people } from './mock.js';

let mock; const kids = [];
const root = path.join(import.meta.dirname, '..');
async function boot(port, env, dir = mkdtempSync(path.join(tmpdir(), 'nu-'))) {
  const k = spawn(process.execPath, ['server.js'], { cwd: root, env: { PATH: process.env.PATH, PORT: port, DATA_DIR: dir, STEAM_API_KEY: 'sekrit', STEAM_API: mock.url, ITAD_API: mock.url, CHEAPSHARK_API: mock.url, ...env } });
  kids.push(k); await new Promise(r => k.stdout.once('data', r));
  const call = async (p, d) => { if (d && !('group' in d)) d = { group: first, ...d }; const r = await fetch(`http://127.0.0.1:${port}/api/${p}`, d && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) }); return { status: r.status, ...(await r.json()) }; };
  const first = (await (await fetch(`http://127.0.0.1:${port}/api/state`)).json()).group;
  const settled = async () => { for (;;) { const s = await call('state'); if (!s.syncing) return s; await new Promise(r => setTimeout(r, 30)); } };
  return { call, settled, dir, k, first };
}
before(async () => { mock = await startMock(); });
after(() => { kids.forEach(k => k.kill()); mock.close(); });

test('IsThereAnyDeal flow, ownership, persistence', async () => {
  const a = await boot(18101, { ITAD_API_KEY: 'k' });
  const r = await a.call('members', { profiles: `https://steamcommunity.com/id/marlow/\nhttps://steamcommunity.com/profiles/${people[1].steamid}/ ${people[2].steamid} juno wren nobodyhere` });
  assert.equal(r.members.length, 4); // juno given twice
  assert.equal(r.errors.length, 1);
  const s = await a.settled();
  assert.deepEqual(s.warnings, []);
  assert.ok(!s.games.some(g => g.appid === 106), 'single-player hidden');
  assert.equal(s.hidden, 1);
  const g = s.games.find(g => g.appid === 105);
  assert.equal(g.wants.length, 2); assert.deepEqual(g.owns, [people[2].steamid]);
  assert.deepEqual(g.steam, { price: 1199, regular: 2999, cut: 60 });
  assert.equal(g.offers[0].price, 1019);
  assert.ok(!g.offers.some(o => o.shop === 'Steam'));
  assert.equal(s.games.find(g => g.appid === 101).offers.find(o => o.shop === 'GOG').steamKey, false);
  assert.equal(s.members.find(m => m.name === 'Wren').libraryKnown, false, 'private library is not "owns nothing"');
  assert.deepEqual((await a.call('propose', { appid: 101, on: true })).proposed, [101]);
  assert.deepEqual((await a.call('propose', { appid: 999, on: true })).proposed, [101]);
  await new Promise(r => { a.k.once('exit', r); a.k.kill(); });
  const b = await (await boot(18102, { ITAD_API_KEY: 'k' }, a.dir)).call('state');
  assert.equal(b.members.length, 4); assert.deepEqual(b.proposed, [101]);
});

test('CheapShark fallback', async () => {
  const a = await boot(18103, {});
  await a.call('members', { profiles: 'marlow' });
  const o = (await a.settled()).games.find(g => g.appid === 101).offers;
  assert.deepEqual(o.map(x => [x.shop, x.price, x.steamKey]), [['GOG', 1199, false], ['Fanatical', 1274, null]]);
});

test('upstream failure keeps data and never leaks the key', async () => {
  const a = await boot(18104, { STEAM_API: 'http://127.0.0.1:18999' });
  const r = await a.call('members', { profiles: 'marlow' });
  assert.match(r.errors[0], /ECONNREFUSED/); assert.ok(!JSON.stringify(r).includes('sekrit'));
  const x = await fetch('http://127.0.0.1:18104/api/sync', { method: 'POST', body: '{}' });
  assert.equal(x.status, 415);
});

test('groups keep separate people and proposals but share Steam data', async () => {
  const a = await boot(18105, { ITAD_API_KEY: 'k' });
  await a.call('members', { profiles: 'marlow juno' });
  await a.settled();
  await a.call('propose', { appid: 105, on: true });
  const two = await a.call('groups', { name: '  Second   crew ' });
  assert.equal(two.groups[1].name, 'Second crew');
  assert.deepEqual([two.members, two.games, two.proposed], [[], [], []]);
  assert.deepEqual(two.others.map(o => o.name), ['Marlow', 'Juno']);
  const r = await a.call('members', { group: two.group, profiles: people[0].steamid });
  assert.equal(r.syncing, false, 'someone already known is not fetched again');
  assert.equal(r.members[0].wishlistCount, 5);
  assert.equal(r.hidden, 1);
  assert.ok(!r.games.some(g => g.appid === 104), 'only Juno wants 104');
  assert.equal(r.games.find(g => g.appid === 105).wants.length, 1);
  assert.equal((await a.call('state')).games.find(g => g.appid === 105).wants.length, 2);
  // Leaving one group must not remove them from the other.
  const left = await a.call('members/remove', { id: people[0].steamid });
  assert.deepEqual(left.members.map(m => m.name), ['Juno']); assert.deepEqual(left.proposed, [105]);
  assert.equal((await a.call(`state?group=${two.group}`)).members.length, 1);
  assert.equal((await a.call('groups', { name: 'second CREW' })).status, 400);
  assert.equal((await a.call('groups', { name: ' ' })).status, 400);
  assert.equal((await a.call('groups/rename', { group: two.group, name: 'Duo' })).groups[1].name, 'Duo');
  const gone = await a.call('groups/remove', { group: two.group });
  assert.equal(gone.group, a.first); assert.deepEqual(gone.others, [], 'people in no group are forgotten');
  assert.equal((await a.call('members', { group: two.group, profiles: 'wren' })).status, 404);
  assert.equal((await a.call('groups/remove', {})).status, 400);
});

test('data from before groups becomes the first group', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nu-'));
  writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ members: [{ id: people[0].steamid, name: 'Marlow', wishlist: [101], owned: [] }], games: [{ appid: 101, name: 'Hollow Freight', offers: [] }], proposed: [101], syncedAt: Date.now(), hidden: 0, warnings: [] }));
  const s = await (await boot(18106, {}, dir)).call('state');
  assert.deepEqual(s.groups.map(g => [g.name, g.count]), [['My group', 1]]);
  assert.deepEqual(s.proposed, [101]); assert.equal(s.games.length, 1);
});
