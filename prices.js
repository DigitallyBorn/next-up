// Third-party prices. IsThereAnyDeal when a key is set (any country, knows which offers are Steam keys);
// otherwise CheapShark, which needs no key but is USD only.
import { getJSON, chunk, sleep } from './http.js';

const ITAD = process.env.ITAD_API || 'https://api.isthereanydeal.com';
const SHARK = process.env.CHEAPSHARK_API || 'https://www.cheapshark.com';
const KEY = process.env.ITAD_API_KEY;
const COUNTRY = process.env.COUNTRY || 'US';
const STEAM_SHOP = 61;

export const source = KEY ? 'IsThereAnyDeal' : 'CheapShark';
const https = u => (/^https?:\/\//.test(u ?? '') ? u : null);

async function itad(appids) {
  const params = { key: KEY };
  const out = {};
  for (const c of chunk(appids, 200)) {
    const ids = await getJSON('IsThereAnyDeal lookup', `${ITAD}/lookup/id/shop/${STEAM_SHOP}/v1`, { params, body: c.map(a => `app/${a}`) });
    const back = Object.fromEntries(Object.entries(ids).filter(([, v]) => v).map(([k, v]) => [v, k.slice(4)]));
    if (!Object.keys(back).length) continue;
    const rows = await getJSON('IsThereAnyDeal prices', `${ITAD}/games/prices/v3`, { params: { ...params, country: COUNTRY }, body: Object.keys(back) });
    for (const g of rows) {
      out[back[g.id]] = {
        low: g.historyLow?.all?.amountInt ?? null,
        offers: (g.deals ?? []).filter(d => d.shop.id !== STEAM_SHOP && https(d.url)).map(d => ({
          shop: d.shop.name, price: d.price.amountInt, regular: d.regular.amountInt, cut: d.cut, currency: d.price.currency,
          voucher: d.voucher || null, url: d.url,
          // true = Steam key, false = plays on another launcher
          steamKey: (d.drm ?? []).length ? d.drm.some(x => x.name === 'Steam') : null,
          drm: (d.drm ?? []).map(x => x.name).join(', '),
        })),
      };
    }
  }
  return out;
}

const OTHER_LAUNCHER = /^(gog|epic|origin|ea |uplay|ubisoft|blizzard)/i;

async function cheapshark(appids) {
  const stores = Object.fromEntries((await getJSON('CheapShark stores', `${SHARK}/api/1.0/stores`)).map(s => [s.storeID, s.storeName]));
  const out = {};
  // Results are capped at 60 rows per request, so keep each batch small enough not to be cut off.
  for (const c of chunk(appids, 4)) {
    const rows = await getJSON('CheapShark deals', `${SHARK}/api/1.0/deals`, { params: { steamAppID: c.join(), pageSize: 60 } });
    for (const d of rows) {
      const shop = stores[d.storeID];
      if (!shop || shop === 'Steam') continue;
      const o = (out[d.steamAppID] ??= { low: null, offers: [] });
      if (o.offers.some(x => x.shop === shop)) continue; // first row per shop is enough; extra rows are special editions
      const cur = Math.round(d.salePrice * 100), reg = Math.round(d.normalPrice * 100);
      o.offers.push({
        shop, price: cur, regular: reg, cut: Math.round(d.savings), currency: 'USD', voucher: null,
        url: `https://www.cheapshark.com/redirect?dealID=${d.dealID}`,
        steamKey: OTHER_LAUNCHER.test(shop) ? false : null, drm: OTHER_LAUNCHER.test(shop) ? shop : '',
      });
    }
    await sleep(process.env.CHEAPSHARK_API ? 0 : 400);
  }
  return out;
}

export async function prices(appids) {
  const out = appids.length ? await (KEY ? itad(appids) : cheapshark(appids)) : {};
  for (const v of Object.values(out)) v.offers.sort((a, b) => a.price - b.price);
  return out;
}
