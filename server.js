import http from 'node:http';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as steam from './steam.js';
import * as shops from './prices.js';

const PORT = Number(process.env.PORT || 8080);
const DATA = process.env.DATA_DIR || './data';
const FILE = path.join(DATA, 'state.json');
const STALE = Number(process.env.REFRESH_HOURS || 6) * 3600e3;
const PAGE = path.join(import.meta.dirname, 'public', 'index.html');

if (!process.env.STEAM_API_KEY) {
  console.error('STEAM_API_KEY is not set. Get one at https://steamcommunity.com/dev/apikey and put it in .env');
  process.exit(1);
}

await mkdir(DATA, { recursive: true });
// members and games are shared by all groups; a group only lists member ids and proposed appids.
let db = { members: [], groups: [], games: [], syncedAt: 0, warnings: [] };
try { db = { ...db, ...JSON.parse(await readFile(FILE, 'utf8')) }; }
catch (e) { if (e.code !== 'ENOENT') throw e; }
const newGroup = (name, members = [], proposed = []) => ({ id: randomUUID().slice(0, 8), name, members, proposed });
// Data from before groups existed becomes the first group.
if (!db.groups.length) db.groups.push(newGroup('My group', db.members.map(m => m.id), db.proposed));
delete db.proposed; delete db.hidden;

let writing = Promise.resolve();
const save = () => (writing = writing.catch(() => {}).then(async () => {
  await writeFile(FILE + '.tmp', JSON.stringify(db));
  await rename(FILE + '.tmp', FILE);
}));

let running = null, again = false;
function sync() {
  if (running) { again = true; return running; }
  running = doSync()
    .catch(e => { console.error('sync failed:', e.message); db.warnings = [`Refresh failed (${e.message}). Showing the last good data.`]; db.syncedAt = Date.now() - STALE + 10 * 60e3; })
    .then(save)
    .catch(e => console.error('save failed:', e.message))
    .finally(() => { running = null; if (again) { again = false; sync(); } });
  return running;
}

async function doSync() {
  const warnings = [];
  const ids = db.members.map(m => m.id);
  const fresh = new Map((ids.length ? await steam.profiles(ids) : []).map(p => [p.id, p]));
  const got = new Map();
  for (const m of db.members.slice()) {
    try {
      got.set(m.id, { ...fresh.get(m.id), wishlist: await steam.wishlist(m.id), owned: await steam.owned(m.id) });
    } catch (e) { warnings.push(`Couldn't refresh ${m.name} (${e.message}); using their last known lists.`); }
  }
  // Re-read db.members: someone may have been added or removed while we were waiting on Steam.
  db.members = db.members.map(m => ({ ...m, ...got.get(m.id) }));

  const wanted = [...new Set(db.members.flatMap(m => m.wishlist ?? []))];
  const tags = await steam.tagNames().catch(() => (warnings.push('Tag names are unavailable right now.'), {}));
  const items = await steam.storeItems(wanted, tags);
  if (wanted.length && !items.length) throw new Error('Steam returned no store details');
  const games = items.filter(g => g.isGame && g.multiplayer);

  const old = Object.fromEntries(db.games.map(g => [g.appid, g]));
  let p = null;
  try { p = await shops.prices(games.filter(g => !g.free).map(g => g.appid)); }
  catch (e) { warnings.push(`Third-party prices weren't refreshed (${e.message}).`); }
  for (const g of games) {
    const src = p ? p[g.appid] : old[g.appid];
    g.offers = src?.offers ?? [];
    g.low = src?.low ?? null;
  }
  Object.assign(db, { games, warnings, syncedAt: Date.now() });
}

const fail = (status, message) => Object.assign(new Error(message), { status });
const find = id => db.groups.find(g => g.id === id);
// Writes must name a group that exists, so a stale page can't change the wrong one.
const need = id => find(id) ?? (() => { throw fail(404, 'That group no longer exists. Reload the page.'); })();
const cleanName = (name, self) => {
  const s = String(name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!s) throw fail(400, 'Give the group a name');
  if (db.groups.some(g => g !== self && g.name.toLowerCase() === s.toLowerCase())) throw fail(400, `There is already a group called "${s}"`);
  return s;
};
// Forget people who are no longer in any group.
const prune = () => { db.members = db.members.filter(m => db.groups.some(g => g.members.includes(m.id))); };

function view(group = db.groups[0]) {
  const members = group.members.map(id => db.members.find(m => m.id === id)).filter(Boolean);
  const known = new Set(db.games.map(g => g.appid));
  return {
  group: group.id,
  groups: db.groups.map(g => ({ id: g.id, name: g.name, count: g.members.length })),
  others: db.members.filter(m => !group.members.includes(m.id)).map(({ id, name, avatar }) => ({ id, name, avatar })),
  members: members.map(({ wishlist, owned, ...m }) => ({ ...m, wishlistCount: wishlist?.length ?? null, libraryKnown: owned === undefined ? null : !!owned })),
  games: db.games.map(g => ({
    ...g,
    wants: members.filter(m => m.wishlist?.includes(g.appid)).map(m => m.id),
    owns: members.filter(m => m.owned?.includes(g.appid)).map(m => m.id),
  })).filter(g => g.wants.length || group.proposed.includes(g.appid)),
  proposed: group.proposed, syncedAt: db.syncedAt, syncing: !!running,
  hidden: new Set(members.flatMap(m => m.wishlist ?? []).filter(a => !known.has(a))).size, warnings: db.warnings,
  priceSource: shops.source, demo: !!process.env.DEMO,
  currency: process.env.CURRENCY || 'USD',
  };
}

async function body(req) {
  // Requiring JSON forces a CORS preflight, so other sites can't post here from a visitor's browser.
  if (!req.headers['content-type']?.startsWith('application/json')) throw Object.assign(new Error('Expected JSON'), { status: 415 });
  let s = '';
  for await (const c of req) if ((s += c).length > 1e4) throw Object.assign(new Error('Too large'), { status: 413 });
  try { return JSON.parse(s || '{}') ?? {}; } catch { throw Object.assign(new Error('Bad JSON'), { status: 400 }); }
}

const routes = {
  'GET /api/state': async ({ group }) => {
    if (db.members.length && !running && Date.now() - db.syncedAt > STALE) sync();
    return view(find(group));
  },
  'POST /api/sync': async ({ group }) => { sync(); return view(find(group)); },
  'POST /api/groups': async ({ name }) => {
    if (db.groups.length >= 50) throw fail(400, 'That is the most groups this can hold');
    const g = newGroup(cleanName(name));
    db.groups.push(g);
    await save();
    return view(g);
  },
  'POST /api/groups/rename': async ({ group, name }) => { const g = need(group); g.name = cleanName(name, g); await save(); return view(g); },
  'POST /api/groups/remove': async ({ group }) => {
    const g = need(group);
    if (db.groups.length === 1) throw fail(400, 'The last group cannot be deleted');
    db.groups = db.groups.filter(x => x !== g);
    prune();
    await save();
    return view();
  },
  'POST /api/members': async ({ group, profiles }) => {
    need(group);
    const lines = String(profiles ?? '').split(/[\s,]+/).filter(Boolean).slice(0, 25);
    if (!lines.length) throw Object.assign(new Error('Paste at least one Steam profile link'), { status: 400 });
    const errors = [], ids = [];
    for (const l of lines) try { ids.push(await steam.resolveId(l)); } catch (e) { errors.push(e.message); }
    const wanted = [...new Set(ids)];
    const add = wanted.filter(id => !db.members.some(m => m.id === id));
    const found = add.length ? await steam.profiles(add) : [];
    for (const p of found) if (!db.members.some(m => m.id === p.id)) db.members.push(p);
    for (const id of add) if (!found.some(p => p.id === id)) errors.push(`Steam has no profile ${id}`);
    const g = find(group);
    if (!g) { prune(); need(group); } // deleted while we were waiting on Steam
    for (const id of wanted) if (!g.members.includes(id) && db.members.some(m => m.id === id)) g.members.push(id);
    await save();
    if (found.length) sync();
    return { ...view(g), errors };
  },
  'POST /api/members/remove': async ({ group, id }) => { const g = need(group); g.members = g.members.filter(m => m !== id); prune(); await save(); return view(g); },
  'POST /api/propose': async ({ group, appid, on }) => {
    const g = need(group);
    const known = db.games.some(g => g.appid === appid);
    g.proposed = g.proposed.filter(a => a !== appid);
    if (on && known) g.proposed.push(appid);
    await save();
    return view(g);
  },
};

const server = http.createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://x');
  const send = (status, type, data) => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' }); res.end(data); };
  const json = (status, o) => send(status, 'application/json', JSON.stringify(o));
  try {
    if (req.method === 'GET' && pathname === '/') return send(200, 'text/html; charset=utf-8', await readFile(PAGE));
    if (req.method === 'GET' && pathname === '/healthz') return send(200, 'text/plain', 'ok');
    const h = routes[`${req.method} ${pathname}`];
    if (!h) return json(404, { error: 'Not found' });
    json(200, await h(req.method === 'POST' ? await body(req) : Object.fromEntries(searchParams)));
  } catch (e) {
    if (!e.status) console.error(`${req.method} ${pathname}:`, e.message);
    json(e.status || 502, { error: e.message });
  }
});
server.listen(PORT, () => console.log(`Next Up on http://localhost:${PORT} (prices: ${shops.source})`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(); writing.finally(() => process.exit(0)); });
