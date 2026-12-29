// npm run check -- <steam profile>   Calls every upstream API once and reports what came back.
import * as steam from './steam.js';
import * as shops from './prices.js';

const who = process.argv[2];
if (!who || !process.env.STEAM_API_KEY) { console.error('Usage: npm run check -- <steam profile link>   (with STEAM_API_KEY in .env)'); process.exit(1); }
let bad = 0;
const step = async (name, fn, show) => {
  try { const r = await fn(); const s = show(r); if (s.startsWith('!')) bad++; console.log(`${s.startsWith('!') ? 'WARN' : 'ok  '} ${name}: ${s.replace(/^!/, '')}`); return r; }
  catch (e) { bad++; console.log(`FAIL ${name}: ${e.message}`); }
};
const TEST = 548430; // Deep Rock Galactic: multiplayer, paid, sold in many shops
const id = await step('profile', () => steam.resolveId(who), r => r);
if (id) {
  await step('wishlist', () => steam.wishlist(id), r => (r.length ? `${r.length} games` : '!empty or private'));
  await step('library', () => steam.owned(id), r => (r ? `${r.length} games` : '!private'));
}
const tags = await step('tags', steam.tagNames, r => (Object.keys(r).length ? `${Object.keys(r).length} names` : '!none returned'));
await step('store details', () => steam.storeItems([TEST], tags ?? {}), ([g]) => {
  if (!g) return '!nothing returned';
  const missing = ['multiplayer', 'steam', 'review', 'blurb'].filter(k => !g[k]).concat(g.tags.length ? [] : 'tags', g.shots.length ? [] : 'screenshots');
  return missing.length ? `!${g.name}, but missing: ${missing.join(', ')}` : `${g.name}, Steam price ${g.steam.price / 100}, ${g.review.pct}% positive`;
});
await step(`prices (${shops.source})`, () => shops.prices([TEST]), r => {
  const o = r[TEST]?.offers ?? [];
  return o.length ? `${o.length} shops, cheapest ${o[0].shop} at ${o[0].price / 100}` : '!no offers returned';
});
process.exit(bad ? 1 : 0);
