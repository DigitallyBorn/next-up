// Stand-in for the Steam, IsThereAnyDeal and CheapShark APIs. Every person, game and price here is invented.
import http from 'node:http';

const P = i => `7656119800000000${i}`;
export const people = [['Marlow', 1], ['Juno', 2], ['Tobias', 3], ['Wren', 4]].map(([n, i]) => ({ steamid: P(i), personaname: n, avatarmedium: '', profileurl: `https://steamcommunity.com/profiles/${P(i)}` }));
const tags = ['Co-op', 'Survival', 'Mining', 'Roguelite', 'Space', 'Party Game', 'Horror', 'Racing', 'Base Building', 'Free to Play', 'Action', 'Sailing'];
const T = (...n) => n.map(x => ({ tagid: tags.indexOf(x) + 1, weight: 1 }));
// id, name, categories, price, regular, review%, review count, tags, blurb, extra
const G = [
  [101, 'Hollow Freight', [1, 9, 38], 1499, 2499, 94, 18234, T('Co-op', 'Space', 'Mining'), 'Crew a failing cargo hauler through collapsing asteroid lanes. Four jobs, one reactor, no spare parts.'],
  [102, 'Lanternfall', [1, 9, 38, 27], 1999, 1999, 88, 6120, T('Co-op', 'Horror', 'Survival'), 'Keep the light alive while something in the valley learns your names.'],
  [103, 'Saltwind Raiders', [1, 9, 49, 36, 38], 2799, 3999, 79, 40310, T('Sailing', 'Action', 'Co-op'), 'Share a ship, steal a better one, and argue about the map.'],
  [104, 'Goblin Grand Prix', [1, 49, 36, 24, 37, 44], 899, 1499, 91, 2280, T('Racing', 'Party Game'), 'Eight-goblin racing where the track is mostly on fire.'],
  [105, 'Deepcore Union', [1, 9, 38], 1199, 2999, 96, 90211, T('Mining', 'Co-op', 'Roguelite'), 'Clock in, dig down, unionise.'],
  [106, 'Quiet Orchard', [2], 999, 999, 97, 800, T('Base Building'), 'A solitary farming game.'],
  [107, 'Arcfield Zero', [1, 20, 36], null, null, 66, 150000, T('Free to Play', 'Action'), 'A free team shooter.', { is_free: true }],
  [108, 'Moonshed', [1, 9, 38], null, null, 0, 0, T('Base Building', 'Space'), 'Build a town on the far side.', { soon: true }],
  [109, 'Bridge <Crew> & Sons', [1, 9, 48], 599, 599, 45, 312, T('Party Game', 'Co-op'), 'Markup in a title should be harmless.'],
];
const wish = { [P(1)]: [101, 102, 105, 106, 109], [P(2)]: [101, 103, 104, 105, 108], [P(3)]: [101, 102, 103, 107] };
const own = { [P(1)]: [103, 107], [P(2)]: [102], [P(3)]: [105, 104] };
const shops = [[6, 'Fanatical'], [36, 'GreenManGaming'], [37, 'Humble Store'], [35, 'GOG'], [48, 'GameBillet']];
const offers = { 101: [1274, 1349, 1499, 1199, 1399], 102: [1699, 1649, 1999], 103: [2519, 2599, 2799], 104: [854, 899], 105: [1139, 1019, 1199] };

export const hits = [];
export function startMock(port = 0) {
  const s = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), q = u.searchParams;
    let b = ''; for await (const c of req) b += c;
    hits.push(u.pathname);
    const send = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname.startsWith('/img/')) { // demo artwork
      const n = [...u.pathname].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7), h = n % 360;
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      return res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 215" preserveAspectRatio="xMidYMid slice"><rect width="460" height="215" fill="hsl(${h} 45% 22%)"/><circle cx="${80 + n % 300}" cy="70" r="${30 + n % 30}" fill="hsl(${h + 40} 70% 65%)"/><path d="M0 215V${130 + n % 30}L110 ${90 + n % 40}L210 160L320 ${80 + n % 50}L460 150V215Z" fill="hsl(${h} 40% 13%)"/>${u.pathname.endsWith('header.jpg') ? `<text x="24" y="190" font-family="sans-serif" font-weight="800" font-size="34" fill="#fff">${G.find(g => u.pathname.includes('/' + g[0] + '/'))[1].replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>` : ''}</svg>`);
    }
    const p = u.pathname, id = q.get('steamid');
    if (p.includes('ResolveVanityURL')) { const m = people.find(x => x.personaname.toLowerCase() === q.get('vanityurl')); return send({ response: m ? { success: 1, steamid: m.steamid } : { success: 42 } }); }
    if (p.includes('GetPlayerSummaries')) return send({ response: { players: people.filter(x => q.get('steamids').split(',').includes(x.steamid)) } });
    if (p.includes('GetWishlist')) return send({ response: wish[id] ? { items: wish[id].map((appid, priority) => ({ appid, priority })) } : {} });
    if (p.includes('GetOwnedGames')) return send({ response: own[id] ? { game_count: own[id].length, games: own[id].map(appid => ({ appid })) } : {} });
    if (p.includes('GetTagList')) return send({ response: { tags: tags.map((name, i) => ({ tagid: i + 1, name })) } });
    if (p.includes('GetItems')) {
      const ids = JSON.parse(q.get('input_json')).ids.map(i => i.appid);
      return send({ response: { store_items: G.filter(g => ids.includes(g[0])).map(([appid, name, c, price, reg, pct, count, t, d, x = {}]) => ({
        appid, id: appid, success: 1, type: 0, name, is_free: x.is_free, categories: { supported_player_categoryids: c }, tags: t,
        basic_info: { short_description: d, developers: [{ name: 'Demo Studio' }] },
        reviews: { summary_filtered: { review_count: count, percent_positive: pct, review_score_label: pct >= 95 ? 'Overwhelmingly Positive' : pct >= 80 ? 'Very Positive' : pct >= 70 ? 'Mostly Positive' : 'Mixed' } },
        release: x.soon ? { is_coming_soon: true } : { steam_release_date: 1700000000 },
        screenshots: { all_ages_screenshots: [1, 2, 3, 4].map(n => ({ filename: `steam/apps/${appid}/ss${n}.jpg` })) },
        assets: { asset_url_format: `steam/apps/${appid}/\${FILENAME}?t=1`, header: 'header.jpg' },
        ...(price !== null && { best_purchase_option: { final_price_in_cents: String(price), ...(reg > price && { original_price_in_cents: String(reg), discount_pct: Math.round(100 - price / reg * 100) }) } }),
      })) } });
    }
    if (p.startsWith('/lookup')) return send(Object.fromEntries(JSON.parse(b).map(k => [k, offers[k.slice(4)] ? `uuid-${k.slice(4)}` : null])));
    if (p === '/games/prices/v3') return send(JSON.parse(b).map(uid => {
      const a = +uid.slice(5), reg = G.find(g => g[0] === a)[4], m = v => ({ amount: v / 100, amountInt: v, currency: 'USD' });
      return { id: uid, historyLow: { all: m(Math.min(...offers[a]) - 100) }, deals: [...offers[a].map((v, i) => ({ shop: { id: shops[i][0], name: shops[i][1] }, price: m(v), regular: m(reg), cut: Math.round(100 - v / reg * 100), voucher: null, drm: shops[i][1] === 'GOG' ? [{ id: 1000, name: 'DRM Free' }] : [{ id: 61, name: 'Steam' }], url: 'https://example.com/' + a })), { shop: { id: 61, name: 'Steam' }, price: m(1), regular: m(1), cut: 0, drm: [], url: 'https://example.com' }] };
    }));
    if (p.endsWith('/stores')) return send([{ storeID: '1', storeName: 'Steam' }, { storeID: '7', storeName: 'GOG' }, { storeID: '15', storeName: 'Fanatical' }]);
    if (p.endsWith('/deals')) return send(q.get('steamAppID').split(',').flatMap(a => a === '101' ? [['1', '14.99'], ['7', '11.99'], ['15', '12.74'], ['15', '19.99']].map(([storeID, salePrice]) => ({ storeID, salePrice, normalPrice: '24.99', savings: '49.0196', dealID: 'abc%2B', steamAppID: a })) : []));
    send({}, 404);
  });
  return new Promise(r => s.listen(port, '127.0.0.1', () => r({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() })));
}
