/**
 * core/travel-view.js —— 旅行/护照/Atlas 的只读投影
 *
 * 不写状态；快照只读它。城市列表压到最小字段，避免 100 城每 1 秒把整份数据塞给前端。
 */
import {
  ATTR_KEYS, ATTR_LABEL, LEVEL_NAMES, levelOf, nextThreshold, toNext, titlesFor, tierInfo,
} from './attributes.js';
import {
  CITY_LIST, CONTINENT_ORDER, CONTINENTS, cityById, cardsOwnedIn, cityPageDone,
} from './cities.js';
import { cityPoint } from './city-geo.js';
import {
  STYLE_LABEL, normalizeTravel, remainMs, due, restRemainMs, uniqueStamps, styleGain, tasteOf, gardenRipe, GARDEN,
} from './travel.js';
import { CATALOG } from './economy.js';
import { dayOf } from './travel-mid.js';
import { isSeasonOpen, seasonLabel } from './season.js';
import { secondLifeView } from './second-life-view.js';

const STYLE_TEXT = Object.freeze({
  rush: '它没怎么停，想把路走完。',
  wander: '它不赶路，看见好风景就停一会儿。',
  visit: '它去本地人门口坐了一会儿。',
  fair: '它没带饭，去集市上转了一圈。',
});

function stampCount(state, cityId) {
  const owned = state.postcards && state.postcards.owned ? state.postcards.owned : {};
  return cardsOwnedIn(cityId, owned);
}

export function attrsView(state) {
  const attrs = state && state.attrs ? state.attrs : {};
  return {
    list: ATTR_KEYS.map((key) => {
      const p = Math.max(0, Math.floor(Number(attrs[key]) || 0));
      const lv = levelOf(p, key);
      return {
        key,
        label: ATTR_LABEL[key],
        points: p,
        level: lv,
        levelName: lv ? LEVEL_NAMES[key][lv] : '还没开始',
        nextAt: nextThreshold(p, key),
        toNext: toNext(p, key),
        stamps: lv,
      };
    }),
    tier: tierInfo(attrs, uniqueStamps(state.destinations)),
  };
}

export function postcardView(card, city, style, attrs) {
  if (!card) return null;
  const a = attrs || {};
  const lines = [
    '它在' + (city ? city.name : card.cityName) + '的' + card.scene + '待了一会儿。',
    card.fact,
    STYLE_TEXT[style] || STYLE_TEXT.wander,
  ];
  const extras = [];
  if (levelOf(a.insight, 'insight') >= 2) extras.push('它记得来时的路：先过' + (city ? city.tags[0] : '街口') + '，再往里走。');
  if (levelOf(a.knowledge, 'knowledge') >= 2) extras.push('它说：' + (city ? city.facts[0] : card.fact));
  if (levelOf(a.craft, 'craft') >= 2) extras.push('它把便当里的东西留了一半，说路上吃。');
  if (levelOf(a.vitality, 'vitality') >= 2) extras.push('它走了很远，但没喊累。');
  return {
    id: card.id,
    cityId: card.cityId,
    cityName: card.cityName,
    title: card.title,
    scene: card.scene,
    season: !!card.season,
    lines,
    extras,
    ps: '下次带你去。',
    style: STYLE_LABEL[style] || STYLE_LABEL.wander,
  };
}

function cityMini(city, state, now) {
  const stamps = uniqueStamps(state.destinations);
  const tier = tierInfo(state.attrs || {}, stamps).tier;
  const done = cityPageDone(city.id, state.postcards && state.postcards.owned);
  return {
    id: city.id,
    name: city.name,
    ...(cityPoint(city.id) || {}),
    country: city.country,
    continent: city.continent,
    tier: city.tier,
    deep: city.deep,
    locked: city.tier > tier,
    cards: stampCount(state, city.id),
    total: city.cards.length,
    pageDone: done,
    stamp: !!(state.destinations && state.destinations.seen && state.destinations.seen[city.id]),
    tags: city.tags,
    fact: city.facts[0],
    premise: city.premises[0],
    npc: city.npc ? city.npc.name : '',
    snack: city.snack ? city.snack.name : '',
    seasonOpen: isSeasonOpen(city, now),
    seasonLabel: seasonLabel(city),
  };
}

export function travelView(state, now) {
  const s = state && typeof state === 'object' ? state : {};
  const t = normalizeTravel(s.travel);
  const city = t.dest ? cityById(t.dest) : null;
  const owned = s.postcards && s.postcards.owned ? s.postcards.owned : {};
  const stamps = uniqueStamps(s.destinations);
  const tier = tierInfo(s.attrs || {}, stamps);
  const card = t.cardId ? (city && city.cards.find((c) => c.id === t.cardId)) || null : null;
  const seenContinents = new Set(
    Object.keys((s.destinations && s.destinations.seen) || {})
      .map((id) => cityById(id))
      .filter(Boolean)
      .map((c) => c.continent),
  );
  const lastCard = (() => {
    if (!t.lastCard) return null;
    const c = cityById(t.lastCard.split('-')[0]);
    const k = c && c.cards.find((x) => x.id === t.lastCard);
    return k ? postcardView(k, c, 'wander', s.attrs || {}) : null;
  })();
  const pageIds = Object.keys((s.destinations && s.destinations.pages) || {});
  const deepPages = pageIds.filter((id) => cityById(id) && cityById(id).deep).length;
  const byContinent = CONTINENT_ORDER.map((key) => {
    const all = CITY_LIST.filter((c) => c.continent === key);
    return {
      key,
      label: CONTINENTS[key],
      total: all.length,
      deep: all.filter((c) => c.deep).length,
      stamps: all.filter((c) => s.destinations && s.destinations.seen && s.destinations.seen[c.id]).length,
    };
  });
  const list = CITY_LIST.map((c) => cityMini(c, s, now));
  const memories = (Array.isArray(s.postcards && s.postcards.memories) ? s.postcards.memories : [])
    .slice(-8)
    .map((m) => ({ ...m, cityName: (cityById(m.cityId) || {}).name || '' }));
  const rawPhotos = Array.isArray(s.postcards && s.postcards.photos) ? s.postcards.photos : [];
  const allPhotos = rawPhotos
    .slice(-80)
    .map((p) => ({
      ...p,
      cityName: (cityById(p.cityId) || {}).name || '',
      atLabel: p.at ? new Date(p.at).toLocaleDateString('zh-CN') : '',
    }))
    .reverse();
  const result = {
    trip: {
      status: t.status,
      dest: t.dest,
      city: city ? { id: city.id, name: city.name, country: city.country, continent: city.continent, deep: city.deep } : null,
      style: t.style,
      styleLabel: STYLE_LABEL[t.style] || '',
      slots: t.slots,
      garden: { ...t.garden, ripe: gardenRipe(t.garden, now), appleGrowMs: GARDEN.appleGrowMs, appleMax: GARDEN.appleMax },
      via: t.via,
      route: t.route,
      stamina: t.stamina,
      events: t.events,
      photos: t.photos,
      weather: t.weather,
      totalMin: t.totalMin,
      journal: t.journal,
      leftAt: t.leftAt,
      awayMs: t.awayMs,
      remainMs: remainMs(t, now),
      due: due(t, now),
      // 这一趟的"账"与归来休息：客户端据此显示"第 N 天 / 在休息"，不再暴露精确归期。
      planDays: t.planDays,
      planMs: t.planMs,
      foodNeed: t.foodNeed,
      failChance: t.failChance,
      hungry: t.hungry,
      restRemainMs: restRemainMs(t, now),
      resting: restRemainMs(t, now) > 0,
      // 玩家只看到"第几天"和"它寄回来的那张"，永远不看到归期。
      day: Math.max(1, Math.min((t.planDays || 1) + (t.extraDays || 0), dayOf(t, now))),
      mid: t.mid || null,
      // 逐日推进（S2）：每天一段明信片 + 当天一次三选一；segments 只给"已经寄出的"。
      lastDay: t.lastDay,
      segments: t.segments,
      pending: t.pending,
      extraDays: t.extraDays,
      totalDays: (() => {
        const base = Math.max(1, Number(t.planDays) || 1);
        return Math.max(1, Math.min(9, base + (Number(t.extraDays) || 0)));
      })(),
      // 自发出行（S4）：这一趟是它自己走的，便条写着为什么。
      failed: !!t.failed,
      journal: t.journal,
      journalSource: t.journalSource,
      noteSource: t.noteSource,
      origin: t.origin,
      wanderReason: t.wanderReason,
      note: t.note,
      card: card ? postcardView(card, city, t.style, s.attrs || {}) : null,
      cardNew: !!t.cardNew,
      dup: t.dup,
      readAt: t.readAt,
      collectedAt: t.collectedAt,
      lastCard,
      premise: t.premise,
      choice: t.choice,
      choiceLabel: t.choiceLabel,
    },
    album: {
      photos: allPhotos,
      total: rawPhotos.length,
      byRarity: rawPhotos.reduce((acc, p) => {
        acc[p.rarity] = (acc[p.rarity] || 0) + 1;
        return acc;
      }, {}),
    },
    passport: {
      stamps,
      cards: Object.keys(owned).length,
      cities: stamps,
      pages: pageIds.length,
      continents: seenContinents.size,
      photoCount: Array.isArray(s.postcards && s.postcards.photos) ? s.postcards.photos.length : 0,
      titles: titlesFor(s.attrs || {}, {
        stamps,
        continents: seenContinents.size,
        pages: deepPages,
        cards: Object.keys(owned).length,
      }),
      attrs: attrsView(s),
      tier: tier.tier,
      tierName: tier.name,
      nextTier: tier.next,
      memories,
    },
    atlas: { continents: byContinent, cities: list, total: CITY_LIST.length },
    tastes: Object.fromEntries(Object.keys(CATALOG).map((k) => [k, tasteOf(k)])),
    styleGain: styleGain(t.style || 'wander'),
  };
  // Travel V3 的在途态借用旧投影的 trip 给桌面/菜单当「存在感」用：
  // 只给 status/day，不把 due/remaining/城市泄露出去（旧旅行还在途时仍以旧为准）。
  const life = secondLifeView(s, now);
  if (t.status !== 'away' && life.away) {
    result.trip = { status: 'away', dest: '', city: null, day: life.day, resting: false };
  }
  return result;
}
