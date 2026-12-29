import { getJSON, chunk } from './http.js';

const API = process.env.STEAM_API || 'https://api.steampowered.com';
const CDN = process.env.STEAM_CDN || 'https://shared.akamai.steamstatic.com/store_item_assets/';
const KEY = process.env.STEAM_API_KEY;
const COUNTRY = process.env.COUNTRY || 'US';

const call = (method, params, opt) =>
  getJSON(`Steam ${method.split('/')[1]}`, `${API}/${method}/`, { params: { key: KEY, ...params }, ...opt }).then(r => r.response ?? {});

// Steam store category ids that mean "more than one person".
const MODES = {
  coop: [9, 38, 48, 39],
  pvp: [49, 36, 47, 37],
  online: [38, 36, 20],
  couch: [24, 37, 39],
  crossplay: [27],
};
const MULTI = new Set([1, 20, 24, 27, ...Object.values(MODES).flat()]);

// Accepts a SteamID64, a profile URL, or a custom URL name.
export async function resolveId(input) {
  const s = String(input).trim();
  const id = s.match(/^(?:.*\/profiles\/)?(7656119\d{10})(?:[/?#].*)?$/)?.[1];
  if (id) return id;
  const name = s.match(/^(?:.*\/id\/)?([\w-]{2,64})(?:[/?#].*)?$/)?.[1];
  if (!name) throw new Error(`"${s.slice(0, 80)}" isn't a Steam profile link, custom URL name or SteamID64`);
  const r = await call('ISteamUser/ResolveVanityURL/v1', { vanityurl: name });
  if (r.success !== 1) throw new Error(`Steam has no profile with the custom URL "${name}"`);
  return r.steamid;
}

export async function profiles(ids) {
  const out = [];
  for (const c of chunk(ids, 100)) out.push(...((await call('ISteamUser/GetPlayerSummaries/v2', { steamids: c.join() })).players ?? []));
  return out.map(p => ({ id: p.steamid, name: p.personaname, avatar: p.avatarmedium, url: p.profileurl }));
}

// Steam answers {} both for a private wishlist and for an empty one, so the UI says "empty or private".
export const wishlist = async id =>
  ((await call('IWishlistService/GetWishlist/v1', { steamid: id })).items ?? []).map(i => i.appid);

// null = library is private, which must not be read as "owns nothing".
export async function owned(id) {
  const r = await call('IPlayerService/GetOwnedGames/v1', { steamid: id, include_played_free_games: 1, skip_unvetted_apps: 0 });
  return r.game_count === undefined ? null : (r.games ?? []).map(g => g.appid);
}

export async function tagNames() {
  const r = await call('IStoreService/GetTagList/v1', { language: 'english' });
  return Object.fromEntries((r.tags ?? []).map(t => [t.tagid, t.name]));
}

const asset = (a, file) => (a?.asset_url_format && file ? CDN + a.asset_url_format.replace('${FILENAME}', file) : null);
const cents = v => (v === undefined || v === null ? null : Number(v));

export function toGame(it, tags) {
  const cats = it.categories?.supported_player_categoryids ?? [];
  const buy = it.best_purchase_option;
  const rev = it.reviews?.summary_filtered;
  const price = cents(buy?.final_price_in_cents);
  return {
    appid: it.appid,
    name: it.name,
    isGame: (it.type ?? 0) === 0,
    multiplayer: cats.some(c => MULTI.has(c)),
    modes: Object.keys(MODES).filter(m => MODES[m].some(c => cats.includes(c))),
    url: `https://store.steampowered.com/app/${it.appid}/`,
    blurb: it.basic_info?.short_description ?? '',
    developer: it.basic_info?.developers?.[0]?.name ?? '',
    tags: (it.tags ?? it.tagids?.map(tagid => ({ tagid })) ?? []).map(t => tags[t.tagid]).filter(Boolean).slice(0, 5),
    image: asset(it.assets, it.assets?.header) ?? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${it.appid}/header.jpg`,
    shots: (it.screenshots?.all_ages_screenshots ?? []).slice(0, 4).map(s => CDN + s.filename),
    released: it.release?.steam_release_date ? it.release.steam_release_date * 1000 : null,
    comingSoon: !!it.release?.is_coming_soon,
    review: rev?.review_count ? { label: rev.review_score_label, pct: rev.percent_positive, count: rev.review_count } : null,
    free: !!it.is_free,
    steam: price === null ? null : { price, regular: cents(buy.original_price_in_cents) ?? price, cut: buy.discount_pct ?? 0 },
  };
}

export async function storeItems(appids, tags) {
  const out = [];
  for (const c of chunk(appids, 50)) {
    const r = await call('IStoreBrowseService/GetItems/v1', {
      input_json: JSON.stringify({
        ids: c.map(appid => ({ appid })),
        context: { language: 'english', country_code: COUNTRY },
        data_request: {
          include_assets: true, include_release: true, include_reviews: true, include_basic_info: true,
          include_screenshots: true, include_tag_count: 5,
        },
      }),
    });
    out.push(...(r.store_items ?? []).filter(i => i.appid && i.name && i.success !== 0).map(i => toGame(i, tags)));
  }
  return out;
}
