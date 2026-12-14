
    /* ───────────────────────── 第二生活 · 手账面板（87-away.js） ─────────────────────────
     * 挂载：AwayPanel({ st, act, setToast })，由 80-canteen 的 which === 'travel' 分支渲染。
     * 读：只读 st.secondLife（缺失/字段不全时安全降级）；不碰旧旅行字段。
     * 写：全部走 act(path, body)；不自己发请求、不改 st；出错或断网时保留旧状态。
     * 三幕：home（门口 / 小篮子）、away（空家 / 途中明信片）、return（包裹 / 拆开看看）。
     * 另有：记忆相册、它去过的地方（地图）、物件架。
     * 纯函数挂在 globalThis.SPG_AWAY，供 test/client/away-panel.test.mjs 直接测。
     * ─────────────────────────────────────────────────────────────────────────────────── */

    const SL_BASKET_LIMIT = 2;
    const SL_SHELF_LIMIT = 6;
    const SL_DECOR_LIMIT = 3;
    const SL_HINT = '把想让它带上的东西放在门口。它什么时候走，由它决定。';
    // 稀有度与卡种是两套标签：稀有度只有 SSR/SR/R；卡种看卡自身 kind（city/friend/object）。
    const SL_RARITY = {
      SSR: { cls: 'sl-rar-ssr' },
      SR: { cls: 'sl-rar-sr' },
      R: { cls: 'sl-rar-r' },
    };
    const SL_KIND = {
      city: { label: '城市卡', cls: 'sl-kind-city' },
      friend: { label: '旅伴卡', cls: 'sl-kind-friend' },
      object: { label: '纪念卡', cls: 'sl-kind-object' },
      other: { label: '旅行卡', cls: 'sl-kind-other' },
    };

    // 物件 id → emoji 兜底（图片缺失或加载不出来时用；尽量用各平台都有的常见 emoji，避免旧系统豆腐块）
    const SL_OBJECT_EMOJI = {
      ticket: '🎫', key: '🔑', pressed_leaf: '🍃', shell: '🐚', button: '🔘', ribbon: '🎀',
      postcard: '💌', bus_ticket: '🎟️', receipt: '📄', paper_bag: '🛍️', chipped_cup: '☕', toy_cat: '🐈',
      feather: '🐦', coin: '💰', map_scrap: '🗺️', lunchbox: '🍱',
    };
    // 朋友 id → emoji 兜底（图片缺失时用）
    const SL_FRIEND_EMOJI = {
      grandma: '👵', tea_owner: '🍵', tram_cat: '🐈', ferry_clerk: '⛴️', dock_fisher: '🎣', spice_seller: '🌶️',
      market_auntie: '🛒', bookstore_owner: '📚', lima_fisher: '🐟', beach_vendor: '🏖️', barista: '☕',
      ferry_captain: '⚓', station_cat: '🐱', pigeon: '🕊️', little_dog: '🐕', old_traveler: '🎒',
    };
    // 照片滤镜白名单；未知值一律退回 none，避免把任意字符串塞进 style。
    const SL_PHOTO_FILTERS = {
      none: 'none',
      warm: 'sepia(.22) saturate(1.12) brightness(1.03)',
      rain: 'saturate(.82) brightness(.94) contrast(1.02)',
      dusk: 'sepia(.32) saturate(1.08) brightness(.9) hue-rotate(-8deg)',
      faded: 'saturate(.72) brightness(1.06) contrast(.94)',
    };

    /* ───────────── 纯辅助函数 ───────────── */

    function slStr(v) {
      return typeof v === 'string' ? v : '';
    }

    function slNum(v, fallback) {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    }

    function slList(v) {
      return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [];
    }

    function slClamp01(v) {
      const n = Number(v);
      if (!Number.isFinite(n)) return 0;
      return Math.max(0, Math.min(1, n));
    }

    /** 0..1 → 百分比字符串；用 1e2 而不是字面量，和旧旅行那套数字文案彻底分开。 */
    function slPct(v) {
      return (slClamp01(v) * 1e2).toFixed(2) + '%';
    }

    function slArtUrl(name) {
      const clean = slStr(name).trim().replace(/^\/+/, '');
      return API + '/life/art/' + clean;
    }

    function slSceneUrl(key) {
      if (key === 'away') return API + '/life/art/scene-away.jpg';
      if (key === 'return') return API + '/life/art/scene-return.jpg';
      if (key === 'post') return API + '/life/art/scene-post.jpg';
      return API + '/life/art/scene-home.jpg';
    }

    /** 把接口/素材字段里的图片值收成可用 src；裸文件名拼到 /life/art/ 下。 */
    function slImageSrc(raw, fallbackName) {
      const s = slStr(raw).trim();
      if (s) {
        if (/^(?:https?:)?\/\//i.test(s) || s.charAt(0) === '/' || /^data:image\//i.test(s)) return s;
        if (/^(?:life|travel|pic)\//.test(s)) return API + '/' + s;
        if (/^[a-zA-Z0-9._-]+\.(?:jpe?g|png|webp|gif)$/i.test(s)) return slArtUrl(s);
      }
      const fb = slStr(fallbackName).trim();
      return fb ? slArtUrl(fb) : '';
    }

    function slCityPhoto(cityId) {
      const id = slStr(cityId).trim();
      return /^[a-z0-9][a-z0-9-]*$/i.test(id) ? API + '/travel/photo/' + id + '.jpg' : '';
    }

    /** 归来照片：优先服务端投影的 photo.src；缺了才回退城市底图。 */
    function slReturnPhoto(ret) {
      const r = ret && typeof ret === 'object' ? ret : {};
      const photo = r.photo && typeof r.photo === 'object' ? r.photo : {};
      return slImageSrc(photo.src, '') || slCityPhoto(r.cityId);
    }

    /** 途中明信片：优先 postcard.image，缺了回退城市底图。 */
    function slPostcardPhoto(pc) {
      const p = pc && typeof pc === 'object' ? pc : {};
      return slImageSrc(p.image, '') || slCityPhoto(p.cityId);
    }

    function slObjectEmoji(id) {
      return SL_OBJECT_EMOJI[slStr(id)] || '🎁';
    }

    function slFriendEmoji(id) {
      return SL_FRIEND_EMOJI[slStr(id)] || '🧑';
    }

    /** 小物件图按 object-ID.jpg 约定拼到 /life/art/ 下；也接受服务端直接给的 image。 */
    function slKeepsakeSrc(keepsake) {
      const k = keepsake && typeof keepsake === 'object' ? keepsake : {};
      const id = slStr(k.id).trim();
      return slImageSrc(k.image, /^[a-z0-9][a-z0-9_-]*$/i.test(id) ? 'object-' + id + '.jpg' : '');
    }

    /** 朋友/客人图按 friend-ID.jpg 约定拼到 /life/art/ 下；也接受服务端直接给的 image。 */
    function slFriendSrc(friend) {
      const f = friend && typeof friend === 'object' ? friend : {};
      const id = slStr(f.id).trim();
      return slImageSrc(f.image, /^[a-z0-9][a-z0-9_-]*$/i.test(id) ? 'friend-' + id + '.jpg' : '');
    }

    /** 篮子/门口物品图（食物图或物件图由投影给 image；没有就退回 emoji）。 */
    function slItemSrc(item) {
      const it = item && typeof item === 'object' ? item : {};
      return slImageSrc(it.image, '');
    }

    function slItemEmoji(item) {
      const it = item && typeof item === 'object' ? item : {};
      const em = slStr(it.emoji).trim();
      if (em) return em;
      if (it.kind === 'food') return '🍎';
      const key = slStr(it.key);
      const objId = key.indexOf('keepsake:') === 0 ? key.slice('keepsake:'.length) : (it.id != null ? String(it.id) : '');
      return SL_OBJECT_EMOJI[objId] || '🎁';
    }

    function slPhotoTilt(photo) {
      const p = photo && typeof photo === 'object' ? photo : {};
      const raw = Number(p.tilt);
      if (!Number.isFinite(raw)) return 0;
      return Math.max(-8, Math.min(8, raw));
    }

    function slPhotoStyle(photo) {
      const p = photo && typeof photo === 'object' ? photo : {};
      const filter = SL_PHOTO_FILTERS[slStr(p.filter)] || SL_PHOTO_FILTERS.none;
      const tilt = slPhotoTilt(p);
      return { filter, transform: 'rotate(' + tilt.toFixed(2) + 'deg)' };
    }

    /** 时间戳 → 「9月12日」；非法值返回空串，不显示 1970 这种脏日期。 */
    function slDate(at) {
      const n = Number(at);
      if (!Number.isFinite(n) || n <= 0) return '';
      try {
        const d = new Date(n);
        if (Number.isNaN(d.getTime())) return '';
        return (d.getMonth() + 1) + '月' + d.getDate() + '日';
      } catch (err) {
        return '';
      }
    }

    /* ───────────── V3.1：轻文本 / 摆件 / 邮局辅助 ───────────── */

    function slPostSceneUrl() {
      return slSceneUrl('post');
    }

    /** V3.2 拆信：封信与卡背素材；缺失/破图时由组件回退到 CSS 纸面。 */
    function slSealImgSrc() {
      return API + '/life/art/envelope-sealed.jpg';
    }

    function slCardBackSrc() {
      return API + '/life/art/card-back.jpg';
    }

    /* ───────────── V4：旅行小院世界辅助 ───────────── */

    /** V4 舞台贴片素材：新增透明 PNG 走 /life/art/ 白名单；缺图由组件回退 emoji/CSS。 */
    function slParcelSrc() {
      return API + '/life/art/parcel.png';
    }

    function slCloverSrc() {
      return API + '/life/art/clover.png';
    }

    function slPostboxSrc() {
      return API + '/life/art/postbox.png';
    }

    /** 世界三态：away（在旅途）/ return（有未读归来）/ home。 */
    function slWorldMode(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      if (s.status === 'away' || s.away === true) return 'away';
      return slPendingReturn(s) ? 'return' : 'home';
    }

    /** 鲨猪动作轮换：在家 react/hop/shy；火车 lookup；到达城市 celebrate/lookup。短句均 ≤26 字。 */
    const SL_PIG_HOME = Object.freeze([
      Object.freeze({ action: 'react', say: '嗯？摸我做什么。' }),
      Object.freeze({ action: 'hop', say: '今天也想多走两步。' }),
      Object.freeze({ action: 'shy', say: '别一直看啦，会害羞。' }),
    ]);
    const SL_PIG_TRAIN = Object.freeze([
      Object.freeze({ action: 'lookup', say: '窗外的树，一排排往后跑。' }),
      Object.freeze({ action: 'react', say: '嗯？你也想来看看吗。' }),
      Object.freeze({ action: 'shy', say: '别一直看啦，会害羞。' }),
    ]);
    const SL_PIG_CITY = Object.freeze([
      Object.freeze({ action: 'celebrate', say: '这里的风，和家里不一样。' }),
      Object.freeze({ action: 'lookup', say: '这里的风景，想给你看看。' }),
      Object.freeze({ action: 'react', say: '嗯？你也一起来啦。' }),
    ]);

    function slPigCycle(mode, place) {
      if (mode === 'away') return place === 'city' ? SL_PIG_CITY : SL_PIG_TRAIN;
      return SL_PIG_HOME;
    }

    /** 鲨猪默认短句（≤26 字）。不在家时不写与行程冲突的话。 */
    function slWorldDefaultSay(mode, place, pending) {
      if (mode === 'away') {
        return place === 'city' ? '这里的风景，想给你看看。' : '它看着窗外，车慢慢开着。';
      }
      if (pending) return '门口有个包裹，拆开看看吧。';
      if (place === 'yard') return '院子里风很轻，随便看看。';
      return '摸摸我，或者去院子里看看。';
    }

    /** 舞台角标/HUD 的地点短标签；city 只在明信片到了之后才显示城市名，不泄露还没到的城市。 */
    function slWorldPlaceLabel(mode, place, postcard) {
      if (mode === 'away') {
        if (place !== 'city') return '在路上';
        const name = slStr(postcard && postcard.cityName);
        return name ? '在' + name : '到了';
      }
      return place === 'yard' ? '小院' : '小屋';
    }

    // 无 81f 时（单测/缺省）的热区中心百分比；有 81f 时以 tgHotBox 为准，保证与 Canvas 发光贴片对齐。
    const SL_HOT_FALLBACK = Object.freeze({
      room: {
        door: { cx: 8.0, cy: 46.3, w: 9.2, h: 40.4 },
        map: { cx: 55.9, cy: 60.0, w: 12.4, h: 7.1 },
        passport: { cx: 65.0, cy: 58.2, w: 4.8, h: 5.0 },
        bag: { cx: 18.3, cy: 81.6, w: 17.1, h: 18.9 },
        photo: { cx: 48.9, cy: 38.2, w: 27.4, h: 13.6 },
        shark: { cx: 42.0, cy: 80.7, w: 15.8, h: 26.8 },
      },
      yard: {
        door: { cx: 73.6, cy: 61.3, w: 8.2, h: 20.4 },
        gate: { cx: 38.2, cy: 88.0, w: 16.3, h: 9.6 },
        pond: { cx: 22.1, cy: 78.4, w: 23.7, h: 15.4 },
        tree: { cx: 13.2, cy: 44.3, w: 22.1, h: 41.4 },
        shark: { cx: 52.0, cy: 82.7, w: 15.8, h: 26.8 },
      },
      train: {
        window: { cx: 36.3, cy: 65.5, w: 11.6, h: 9.6 },
        shark: { cx: 50.0, cy: 82.7, w: 15.8, h: 26.8 },
      },
      city: {
        shark: { cx: 50.0, cy: 72.3, w: 15.8, h: 26.8 },
      },
    });

    // 新贴片/背景热区（不在 81f 的 TG_GLOW 里，由本文件的 DOM 按钮承载；不挡鲨猪）。
    const SL_HOT_CUSTOM = Object.freeze({
      room: { parcel: { cx: 72.0, cy: 78.0, w: 12.0, h: 15.0 } },
      yard: {
        clover: { cx: 16.0, cy: 92.0, w: 8.0, h: 9.0 },
        postbox: { cx: 86.0, cy: 72.0, w: 8.5, h: 14.0 },
      },
      city: {
        view: { cx: 48.0, cy: 28.0, w: 44.0, h: 20.0 },
        postcard: { cx: 78.0, cy: 44.0, w: 14.0, h: 18.0 },
      },
    });

    function slHotBox(place, id) {
      const custom = SL_HOT_CUSTOM[place] && SL_HOT_CUSTOM[place][id];
      if (custom) return custom;
      if (typeof tgHotBox === 'function') {
        const key = place === 'train' && id === 'window' ? 'envelope' : id;
        try {
          const box = tgHotBox(place, key);
          if (box && box.cx != null) return box;
        } catch (err) { /* 落到本文件兜底 */ }
      }
      const fallback = SL_HOT_FALLBACK[place] || {};
      return fallback[id] || { cx: 50, cy: 50, w: 10, h: 10 };
    }

    /** 无 81f 兜底舞台的背景图：room/yard/train 用旧舞台图，city 用明信片/城市照片。 */
    function slStageBgSrc(place, cityPhoto) {
      if (place === 'city') return slStr(cityPhoto) || API + '/travel/art/room.jpg';
      const name = place === 'room' ? 'room.jpg' : place === 'yard' ? 'yard.jpg' : 'train.jpg';
      return API + '/travel/art/' + name;
    }

    /** 摆出来的物件最多取前 3 件；没有真摆出时返回空数组，场景里不出现空架子。 */
    function slDecorItems(sl) {
      return slShelfItems(sl).slice(0, SL_DECOR_LIMIT);
    }

    /** 手账默认的「同伴/物件小图」：朋友、客人、带回的小东西。 */
    function slStoryPeeks(story) {
      const v = story && typeof story === 'object' ? story : {};
      const out = [];
      if (v.friend) out.push({ key: 'friend', name: v.friend.name, src: slFriendSrc(v.friend), emoji: slFriendEmoji(v.friend.id) });
      if (v.guest) out.push({ key: 'guest', name: v.guest.name, src: slFriendSrc(v.guest), emoji: slFriendEmoji(v.guest.id) });
      if (v.keepsake) out.push({ key: 'keepsake', name: v.keepsake.name, src: slKeepsakeSrc(v.keepsake), emoji: slObjectEmoji(v.keepsake.id) });
      return out;
    }

    /** 邮局规则兜底：优先用投影里的 gacha.rules，缺字段才补默认值。 */
    function slDefaultGachaRules() {
      return {
        rates: { SSR: 3, SR: 17, R: 80 },
        costs: { single: 1, ten: 10 },
        srPity: 10,
        ssrPity: 60,
        beginnerSSR: 10,
        dupStamps: { R: 1, SR: 3, SSR: 10 },
        tripStamps: 10,
        welcomeStamps: 10,
      };
    }

    function slMergeGachaRules(raw) {
      const d = slDefaultGachaRules();
      const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const rates = r.rates && typeof r.rates === 'object' ? r.rates : {};
      const costs = r.costs && typeof r.costs === 'object' ? r.costs : {};
      const dup = r.dupStamps && typeof r.dupStamps === 'object' ? r.dupStamps : {};
      const nonNeg = (v, fb) => {
        const n = Math.floor(slNum(v, fb));
        return n >= 0 ? n : fb;
      };
      const positive = (v, fb) => {
        const n = Math.floor(slNum(v, fb));
        return n >= 1 ? n : fb;
      };
      return {
        rates: { SSR: nonNeg(rates.SSR, d.rates.SSR), SR: nonNeg(rates.SR, d.rates.SR), R: nonNeg(rates.R, d.rates.R) },
        costs: { single: positive(costs.single, d.costs.single), ten: positive(costs.ten, d.costs.ten) },
        srPity: positive(r.srPity, d.srPity),
        ssrPity: positive(r.ssrPity, d.ssrPity),
        beginnerSSR: nonNeg(r.beginnerSSR, d.beginnerSSR),
        dupStamps: {
          R: nonNeg(dup.R, d.dupStamps.R),
          SR: nonNeg(dup.SR, d.dupStamps.SR),
          SSR: nonNeg(dup.SSR, d.dupStamps.SSR),
        },
        tripStamps: nonNeg(r.tripStamps, d.tripStamps),
        welcomeStamps: nonNeg(r.welcomeStamps, d.welcomeStamps),
      };
    }

    function slCardKind(id) {
      const s = slStr(id);
      const i = s.indexOf(':');
      return i > 0 ? s.slice(0, i) : '';
    }

    function slRarityKey(rarity) {
      const r = slStr(rarity).trim().toUpperCase();
      return r === 'SSR' || r === 'SR' ? r : 'R';
    }

    /** 稀有度标签只写 SSR / SR / R；卡种另由 slKindLabel 按 kind 给出。 */
    function slRarityLabel(rarity) {
      return slRarityKey(rarity);
    }

    function slRarityClass(rarity) {
      return SL_RARITY[slRarityKey(rarity)].cls;
    }

    /** 卡种归一：优先卡自身 kind，缺了才按 cardId 前缀猜，未知归 other（旅行卡）。 */
    function slKindKey(kind, id) {
      const k = slStr(kind).trim().toLowerCase();
      if (k === 'city' || k === 'friend' || k === 'object') return k;
      const from = slCardKind(id);
      return from === 'city' || from === 'friend' || from === 'object' ? from : 'other';
    }

    function slKindLabel(kind, id) {
      return SL_KIND[slKindKey(kind, id)].label;
    }

    function slKindClass(kind, id) {
      return SL_KIND[slKindKey(kind, id)].cls;
    }

    /** 卡面统一形状：id / kind / rarity / name / sub / line / image。 */
    function slNormalizeCard(raw) {
      const c = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const id = slStr(c.id != null ? c.id : c.cardId).trim();
      const kindRaw = slStr(c.kind).trim();
      const kind = slKindKey(kindRaw, id);
      const rarity = slRarityKey(c.rarity);
      return {
        id,
        kind,
        rarity,
        name: slStr(c.name).trim() || id || '旅行卡',
        sub: slStr(c.sub).trim(),
        line: slStr(c.line).trim(),
        image: slStr(c.image).trim(),
      };
    }

    /** 卡面主视觉：优先投影给的 image；缺了按卡 ID 回退城市/朋友/物件素材。 */
    function slCardImgSrc(card) {
      const c = card && typeof card === 'object' ? card : {};
      const id = slStr(c.id).trim();
      const own = slImageSrc(c.image, '');
      if (own) return own;
      if (id.indexOf('city:') === 0) return slCityPhoto(id.slice(5));
      if (id.indexOf('friend:') === 0) {
        const fid = id.slice(7);
        return /^[a-z0-9][a-z0-9_-]*$/i.test(fid) ? slArtUrl('friend-' + fid + '.jpg') : '';
      }
      if (id.indexOf('object:') === 0) {
        const oid = id.slice(7);
        return /^[a-z0-9][a-z0-9_-]*$/i.test(oid) ? slArtUrl('object-' + oid + '.jpg') : '';
      }
      return '';
    }

    function slCardEmoji(card) {
      const c = card && typeof card === 'object' ? card : {};
      const id = slStr(c.id).trim();
      const kind = slStr(c.kind) || slCardKind(id);
      if (kind === 'city' || id.indexOf('city:') === 0) return '🌍';
      if (kind === 'friend' || id.indexOf('friend:') === 0) return slFriendEmoji(id.slice(7));
      if (kind === 'object' || id.indexOf('object:') === 0) return slObjectEmoji(id.slice(7));
      return '🎴';
    }

    /**
     * 把 st.secondLife.gacha 洗成安全形状；缺失时 exists=false 走空态。
     * 只读投影给的字段：不自己抽卡、不自己算保底，也不推导任何隐藏状态。
     */
    function normalizeGacha(raw) {
      const rules = slMergeGachaRules(raw && typeof raw === 'object' ? raw.rules : null);
      const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
      if (!src) {
        return {
          exists: false, stamps: 0, pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false,
          featuredId: '', owned: {}, ownedCount: 0, featured: null, catalog: [], rules,
        };
      }
      const owned = {};
      const ownedRaw = src.owned && typeof src.owned === 'object' && !Array.isArray(src.owned)
        ? src.owned
        : (src.cards && typeof src.cards === 'object' && !Array.isArray(src.cards) ? src.cards : {});
      Object.keys(ownedRaw).forEach((key) => {
        const n = Math.floor(slNum(ownedRaw[key], 0));
        if (key && n > 0) owned[String(key)] = n;
      });
      const catalog = slList(src.catalog).map(slNormalizeCard).filter((c) => c.id);
      const featuredRaw = src.featured && typeof src.featured === 'object' && !Array.isArray(src.featured)
        ? slNormalizeCard(src.featured) : null;
      const featuredId = slStr(src.featuredId).trim() || (featuredRaw ? featuredRaw.id : '');
      const featured = featuredRaw || catalog.find((c) => c.id === featuredId) || (featuredId ? slNormalizeCard({ id: featuredId }) : null);
      const actualOwned = catalog.filter((c) => owned[c.id] > 0).length;
      return {
        exists: true,
        stamps: Math.max(0, Math.min(9999, Math.floor(slNum(src.stamps, 0)))),
        pulls: Math.max(0, Math.floor(slNum(src.pulls, 0))),
        srPity: Math.max(0, Math.floor(slNum(src.srPity, 0))),
        ssrPity: Math.max(0, Math.floor(slNum(src.ssrPity, 0))),
        guaranteed: src.guaranteed === true,
        featuredId,
        owned,
        ownedCount: Math.max(0, Math.floor(slNum(src.ownedCount, actualOwned))),
        featured,
        catalog,
        rules,
      };
    }

    function slGachaCardView(card, owned) {
      const c = card && typeof card === 'object' ? card : {};
      const id = slStr(c.id).trim();
      const times = Math.max(0, Math.floor(slNum(owned && owned[id], 0)));
      const rarity = slRarityKey(c.rarity);
      const kind = slKindKey(c.kind, id);
      return {
        id,
        kind,
        kindLabel: slKindLabel(kind, id),
        kindClass: slKindClass(kind, id),
        rarity,
        rarityLabel: slRarityLabel(rarity),
        rarityClass: slRarityClass(rarity),
        name: slStr(c.name).trim() || id || '旅行卡',
        sub: slStr(c.sub).trim(),
        line: slStr(c.line).trim(),
        image: slCardImgSrc(c),
        emoji: slCardEmoji(c),
        times,
        owned: times > 0,
      };
    }

    /** 邮册卡片视图：卡种（ALL / city / friend / object）与稀有度（ALL / SSR / SR / R）两级筛选。 */
    function slGachaCards(gacha, filter, kindFilter) {
      const g = gacha && typeof gacha === 'object' ? gacha : {};
      const f = slStr(filter).trim().toUpperCase();
      const k = slStr(kindFilter).trim().toLowerCase();
      const owned = g.owned && typeof g.owned === 'object' ? g.owned : {};
      return (Array.isArray(g.catalog) ? g.catalog : [])
        .filter((c) => {
          if (!c || !c.id) return false;
          if (f && f !== 'ALL' && slRarityKey(c.rarity) !== f) return false;
          if (k && k !== 'all' && slKindKey(c.kind, c.id) !== k) return false;
          return true;
        })
        .map((c) => slGachaCardView(c, owned));
    }

    function slGachaFilterCounts(gacha) {
      const g = gacha && typeof gacha === 'object' ? gacha : {};
      const list = Array.isArray(g.catalog) ? g.catalog : [];
      const counts = { all: list.length, SSR: 0, SR: 0, R: 0 };
      list.forEach((c) => {
        if (!c || !c.id) return;
        counts[slRarityKey(c.rarity)] += 1;
      });
      return counts;
    }

    /** 卡种计数：全部 / 城市 / 旅伴 / 纪念，数量全部由 catalog 动态算。 */
    function slGachaKindCounts(gacha) {
      const g = gacha && typeof gacha === 'object' ? gacha : {};
      const list = Array.isArray(g.catalog) ? g.catalog : [];
      const counts = { all: list.length, city: 0, friend: 0, object: 0, other: 0 };
      list.forEach((c) => {
        if (!c || !c.id) return;
        const k = slKindKey(c.kind, c.id);
        counts[k === 'city' || k === 'friend' || k === 'object' ? k : 'other'] += 1;
      });
      return counts;
    }

    /** 两条保底条 + 当期状态，全部由投影计数换算成短句；不碰内部隐藏状态。 */
    function slGachaPity(gacha) {
      const g = gacha && typeof gacha === 'object' ? gacha : {};
      const rules = slMergeGachaRules(g.rules);
      const srLimit = Math.max(1, Math.floor(slNum(rules.srPity, 10)));
      const ssrLimit = Math.max(1, Math.floor(slNum(rules.ssrPity, 60)));
      const srRaw = Math.max(0, Math.min(srLimit, Math.floor(slNum(g.srPity, 0))));
      const ssrRaw = Math.max(0, Math.min(ssrLimit, Math.floor(slNum(g.ssrPity, 0))));
      return {
        sr: {
          value: srRaw + ' / ' + srLimit,
          hint: '再抽 ' + Math.max(1, srLimit - srRaw) + ' 次必得',
          pct: slPct(srRaw / srLimit),
        },
        ssr: {
          value: ssrRaw + ' / ' + ssrLimit,
          hint: '再抽 ' + Math.max(1, ssrLimit - ssrRaw) + ' 次必得',
          pct: slPct(ssrRaw / ssrLimit),
        },
        guarantee: g.guaranteed === true,
        guaranteeText: g.guaranteed === true ? '下张 SSR 必为当期' : '当期 50%',
      };
    }

    /** 规则折页的短行：默认不展示，点开「规则」才读。 */
    function slGachaRulesView(rules) {
      const r = slMergeGachaRules(rules);
      return {
        rates: 'SSR ' + r.rates.SSR + '% · SR ' + r.rates.SR + '% · R ' + r.rates.R + '%',
        costs: '单抽 ' + r.costs.single + ' 张 · 十连 ' + r.costs.ten + ' 张',
        sr: '连续 ' + r.srPity + ' 抽没有 SR 或以上，第 ' + r.srPity + ' 抽必为 SR+',
        ssr: '连续 ' + r.ssrPity + ' 抽没有 SSR，第 ' + r.ssrPity + ' 抽必为 SSR',
        beginner: r.beginnerSSR > 0 ? '启程保底：前 ' + r.beginnerSSR + ' 抽内必得 SSR' : '',
        featured: '当期 SSR 占 50%；抽到非当期 SSR 后，下一张 SSR 必为当期',
        dup: '重复卡换成邮票：R +' + r.dupStamps.R + ' · SR +' + r.dupStamps.SR + ' · SSR +' + r.dupStamps.SSR,
        trip: '它每次回来会带 ' + r.tripStamps + ' 张邮票；十连至少有一张 SR+',
      };
    }

    function slPostShortText(rules) {
      return '邮票不够，它回来会带 ' + slMergeGachaRules(rules).tripStamps + ' 张';
    }

    /** 启程保底短句：pulls < beginnerSSR 时显示；达到后返回空串，不在邮局页占位。 */
    function slBeginnerHint(gacha) {
      const g = gacha && typeof gacha === 'object' ? gacha : {};
      const rules = slMergeGachaRules(g.rules);
      const limit = Math.max(0, Math.floor(slNum(rules.beginnerSSR, 0)));
      if (!limit) return '';
      const pulls = Math.max(0, Math.floor(slNum(g.pulls, 0)));
      if (pulls >= limit) return '';
      return '启程保底：前 ' + limit + ' 抽内必得 SSR · 还差 ' + Math.max(0, limit - pulls) + ' 抽';
    }

    /** 本次最高稀有度 → 封信光晕：SSR 金 / SR 紫 / R 蓝。 */
    function slGachaAura(cards) {
      const list = Array.isArray(cards) ? cards : [];
      let aura = 'r';
      list.forEach((c) => {
        const r = slRarityKey(c && c.rarity);
        if (r === 'SSR') aura = 'ssr';
        else if (r === 'SR' && aura !== 'ssr') aura = 'sr';
      });
      return aura;
    }

    /** 抽卡结果 → 卡面列表：按 pull.results 顺序，用返回快照里的 catalog 补齐名字/短句/图。 */
    function slGachaResultCards(pull, catalog) {
      const p = pull && typeof pull === 'object' ? pull : {};
      const list = Array.isArray(p.results) ? p.results : [];
      const map = {};
      (Array.isArray(catalog) ? catalog : []).forEach((raw) => {
        const card = slNormalizeCard(raw);
        if (card.id) map[card.id] = card;
      });
      const out = [];
      list.forEach((raw, i) => {
        if (!raw || typeof raw !== 'object') return;
        const cardId = slStr(raw.cardId != null ? raw.cardId : raw.id).trim();
        const base = map[cardId] || {
          id: cardId, kind: slKindKey('', cardId), rarity: slRarityKey(raw.rarity),
          name: cardId || '旅行卡', sub: '', line: '', image: '',
        };
        const rarity = slRarityKey(raw.rarity || base.rarity);
        const kind = slKindKey(base.kind || raw.kind, cardId);
        out.push({
          key: (cardId || 'card') + '-' + i,
          cardId,
          kind,
          kindLabel: slKindLabel(kind, cardId),
          kindClass: slKindClass(kind, cardId),
          rarity,
          rarityLabel: slRarityLabel(rarity),
          rarityClass: slRarityClass(rarity),
          isNew: raw.isNew === true,
          dupStamps: Math.max(0, Math.floor(slNum(raw.dupStamps, 0))),
          featured: raw.featured === true,
          name: slStr(base.name) || cardId || '旅行卡',
          sub: slStr(base.sub),
          line: slStr(base.line),
          image: slCardImgSrc(base),
          emoji: slCardEmoji(base),
        });
      });
      return out;
    }

    /** 结果汇总：本次 +邮票 与抽后余额；缺字段时用 results / 快照余额兜底。 */
    function slGachaPullSummary(pull, stampsFallback) {
      const p = pull && typeof pull === 'object' ? pull : {};
      const results = Array.isArray(p.results) ? p.results : [];
      let dupSum = 0;
      results.forEach((r) => { dupSum += Math.max(0, Math.floor(slNum(r && r.dupStamps, 0))); });
      const gained = Math.max(0, Math.floor(slNum(p.gained, dupSum)));
      const stampsAfter = Math.max(0, Math.floor(slNum(p.stampsAfter, slNum(stampsFallback, 0))));
      const count = Math.max(0, Math.floor(slNum(p.count, results.length)));
      return { count, single: count === 1 || (count === 0 && results.length <= 1), gained, stampsAfter };
    }

    /**
     * 把 st.secondLife 洗成组件可用的安全形状。任何脏值/缺字段都不抛错。
     * 只保留手账要用的字段；不读旧旅行数据，也不保留任何时间承诺类字段。
     */
    function normalizeAway(raw) {
      const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const returns = slList(src.returns).filter((r) => r.id != null);
      const latest = src.latestReturn && typeof src.latestReturn === 'object' && !Array.isArray(src.latestReturn) ? src.latestReturn : null;
      const away = src.status === 'away' || (src.status !== 'home' && src.away === true);
      const basket = slList(src.basket).filter((b) => typeof b.key === 'string' && b.key);
      const offerings = slList(src.offerings).filter((o) => typeof o.key === 'string' && o.key);
      const keepsakes = slList(src.keepsakes).filter((k) => k.id != null);
      const shelf = slList(src.shelf).filter((k) => k.id != null);
      const visited = slList(src.visited).filter((c) => c.id != null);
      const friends = slList(src.friends);
      const habits = slList(src.habits);
      const promises = slList(src.promises);
      const awayInfoRaw = src.awayInfo && typeof src.awayInfo === 'object' && !Array.isArray(src.awayInfo) ? src.awayInfo : {};
      const postcard = awayInfoRaw.postcard && typeof awayInfoRaw.postcard === 'object' && !Array.isArray(awayInfoRaw.postcard)
        ? awayInfoRaw.postcard : null;
      const notice = src.notice && typeof src.notice === 'object' && slStr(src.notice.text).trim()
        ? { at: slNum(src.notice.at, 0), text: slStr(src.notice.text).trim() }
        : null;
      const actualUnseen = returns.filter((r) => r.seen === false).length;
      return {
        exists: src.exists === true || typeof src.status === 'string',
        status: away ? 'away' : 'home',
        away,
        awaySince: slNum(src.awaySince, 0),
        day: Math.max(0, Math.floor(slNum(src.day, 0))),
        offerings,
        basket,
        basketFull: src.basketFull === true || basket.length >= SL_BASKET_LIMIT,
        notice,
        awayInfo: {
          startedAt: slNum(awayInfoRaw.startedAt, 0),
          day: Math.max(0, Math.floor(slNum(awayInfoRaw.day, 0))),
          postcard,
        },
        latestReturn: latest,
        returns,
        unseenReturns: Math.max(0, Math.floor(slNum(src.unseenReturns, actualUnseen))),
        keepsakes,
        shelf,
        friends,
        visited,
        habits,
        promises,
        gacha: normalizeGacha(src.gacha),
      };
    }

    /** 门口篮子视图：固定两格 + 每件可放物品是否已在篮子里。 */
    function slBasketView(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      const rawBasket = slList(s.basket).filter((b) => typeof b.key === 'string' && b.key);
      const basket = rawBasket.slice(0, SL_BASKET_LIMIT);
      const keys = {};
      basket.forEach((b) => { keys[b.key] = true; });
      const rawOfferings = slList(s.offerings).filter((o) => typeof o.key === 'string' && o.key);
      const offerings = rawOfferings.map((item) => ({
        item,
        inBasket: !!(keys[item.key] || item.inBasket === true),
      }));
      return {
        basket,
        slots: [basket[0] || null, basket[1] || null],
        keys,
        full: basket.length >= SL_BASKET_LIMIT || s.basketFull === true,
        offerings,
      };
    }

    function slFindReturn(sl, id) {
      if (id == null) return null;
      const key = String(id);
      const s = sl && typeof sl === 'object' ? sl : {};
      for (const r of slList(s.returns)) {
        if (r && r.id != null && String(r.id) === key) return r;
      }
      if (s.latestReturn && s.latestReturn.id != null && String(s.latestReturn.id) === key) return s.latestReturn;
      return null;
    }

    /** 第一份还没拆的归来；没有就 null。 */
    function slPendingReturn(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      for (const r of slList(s.returns)) {
        if (r && r.seen === false) return r;
      }
      if (s.latestReturn && s.latestReturn.seen === false) return s.latestReturn;
      return null;
    }

    /** 相册列表：returns 原序（新→旧），并把漏在 returns 外的 latestReturn 补上，去重。 */
    function slAlbumReturns(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      const out = [];
      const seen = {};
      const push = (r) => {
        if (!r || typeof r !== 'object' || r.id == null) return;
        const key = String(r.id);
        if (seen[key]) return;
        seen[key] = true;
        out.push(r);
      };
      slList(s.returns).forEach(push);
      if (s.latestReturn && typeof s.latestReturn === 'object') push(s.latestReturn);
      return out;
    }

    function slPendingCount(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      let actual = 0;
      for (const r of slAlbumReturns(s)) if (r && r.seen === false) actual += 1;
      return Math.max(actual, Math.max(0, Math.floor(slNum(s.unseenReturns, 0))));
    }

    /**
     * 当前主场景：away 永远优先；刚拆开的 openedId 优先于其它待拆包裹；
     * 其次第一份待拆包裹；都没有就是 home。
     */
    function slSceneOf(sl, openId) {
      const s = sl && typeof sl === 'object' ? sl : {};
      if (s.status === 'away' || s.away === true) return { key: 'away', ret: null, opened: false };
      const openRet = slFindReturn(s, openId);
      if (openRet && openRet.seen) return { key: 'return', ret: openRet, opened: true };
      const pending = slPendingReturn(s);
      if (pending) return { key: 'return', ret: pending, opened: false };
      if (openRet) return { key: 'return', ret: openRet, opened: false };
      return { key: 'home', ret: null, opened: false };
    }

    /**
     * 归来故事的可展示形状：所有字段兜底；照片优先 photo.src；日期转成手账式短日期。
     * 不引入任何旧旅行字段，只保留这一页手账真正要展示的事实。
     */
    function slStoryParts(ret) {
      const r = ret && typeof ret === 'object' ? ret : {};
      const photoRaw = r.photo && typeof r.photo === 'object' ? r.photo : {};
      const cityName = slStr(r.cityName);
      const friendRaw = r.friend && typeof r.friend === 'object' ? r.friend : null;
      const guestRaw = r.guest && typeof r.guest === 'object' ? r.guest : null;
      const keepRaw = r.keepsake && typeof r.keepsake === 'object' ? r.keepsake : null;
      const changeRaw = r.change && typeof r.change === 'object' && slStr(r.change.text).trim() ? r.change : null;
      const promiseRaw = r.promise && typeof r.promise === 'object' && slStr(r.promise.text).trim() ? r.promise : null;
      const lines = Array.isArray(r.lines) ? r.lines.map((x) => slStr(x).trim()).filter(Boolean) : [];
      const note = slStr(r.note).trim();
      // 默认那句：优先便条 note，缺省取 lines[0]；其余短句折叠到「翻开手账」里。
      const lead = note || lines[0] || '';
      const leadFrom = note ? 'note' : (lines[0] ? 'line' : '');
      const moreLines = note ? lines : lines.slice(1);
      return {
        id: r.id != null ? String(r.id) : '',
        at: slNum(r.at, 0),
        cityId: slStr(r.cityId),
        cityName,
        title: slStr(r.title).trim() || '这一趟',
        lines,
        lead,
        leadFrom,
        moreLines,
        note,
        noteSource: slStr(r.noteSource),
        photo: {
          src: slReturnPhoto(r),
          alt: slStr(photoRaw.alt).trim() || (cityName ? cityName + '的风景' : '它带回来的照片'),
          caption: slStr(photoRaw.caption).trim(),
          filter: slStr(photoRaw.filter) || 'none',
          tilt: slPhotoTilt(photoRaw),
        },
        friend: friendRaw ? {
          id: slStr(friendRaw.id),
          name: slStr(friendRaw.name).trim() || '路上认识的朋友',
          role: slStr(friendRaw.role).trim(),
          image: slStr(friendRaw.image),
          metBefore: friendRaw.metBefore === true,
        } : null,
        guest: guestRaw ? {
          id: slStr(guestRaw.id),
          name: slStr(guestRaw.name).trim() || '同行的伙伴',
          role: slStr(guestRaw.role).trim(),
          image: slStr(guestRaw.image),
          line: slStr(guestRaw.line),
        } : null,
        keepsake: keepRaw ? {
          id: slStr(keepRaw.id),
          name: slStr(keepRaw.name).trim() || '小东西',
          image: slStr(keepRaw.image),
          fromCity: slStr(keepRaw.fromCity),
          note: slStr(keepRaw.note),
          isNew: keepRaw.isNew === true,
        } : null,
        change: changeRaw ? { id: slStr(changeRaw.id), text: slStr(changeRaw.text).trim() } : null,
        promise: promiseRaw ? { id: slStr(promiseRaw.id), text: slStr(promiseRaw.text).trim() } : null,
        unseen: r.seen === false,
        dateText: slDate(r.at),
      };
    }

    /**
     * 包裹标题：内容库标题多数已带城市前缀（「曼谷 · …」「里约 · …」）。
     * 只有标题里完全没有地名/分隔时，才补上城市名，避免出现「曼谷 · 曼谷 · …」。
     */
    function slPlaceTitle(cityName, title) {
      const c = slStr(cityName).trim();
      const t = slStr(title).trim();
      if (!t) return c || '一个小包裹';
      if (!c || t.indexOf(c) >= 0 || t.indexOf(' · ') >= 0) return t;
      return c + ' · ' + t;
    }

    /** 摆出来的物件：优先 shelf 投影的顺序，再补 keepsakes 里 placed=true 的；最多 6 件。 */
    function slShelfItems(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      const out = [];
      const marked = {};
      const push = (k) => {
        if (!k || typeof k !== 'object' || k.id == null) return;
        const key = String(k.id);
        if (marked[key]) return;
        marked[key] = true;
        out.push(k);
      };
      slList(s.shelf).forEach(push);
      slList(s.keepsakes).forEach((k) => { if (k.placed === true) push(k); });
      return out.slice(0, SL_SHELF_LIMIT);
    }

    /** 摆出/收回前的本地判定：已摆出来 → 收回；未摆且满 6 件 → 先收回一件。 */
    function slShelfPlan(sl, id) {
      const key = id == null ? '' : String(id);
      const placed = slShelfItems(sl);
      const on = placed.some((k) => String(k.id) === key);
      const full = placed.length >= SL_SHELF_LIMIT;
      return { id: key, removing: on, full, allowed: on || !full };
    }

    /** 归来便条是否值得静默试一次 /life/voice；voicePending=false 或已经是 model 便条就不试。 */
    function slShouldVoice(ret) {
      if (!ret || typeof ret !== 'object' || ret.id == null) return false;
      if (ret.voicePending === false) return false;
      if (ret.noteSource === 'model') return false;
      return ret.voicePending === true || ret.noteSource === 'template' || !ret.noteSource;
    }

    /** 每份归来本次挂载只试一次 voice；已试过/不该试返回 null。 */
    function slVoicePlan(ret, tried) {
      if (!slShouldVoice(ret)) return null;
      const id = String(ret.id);
      if (tried && tried[id]) return null;
      return { path: '/life/voice', body: { id } };
    }

    /** 去过的城市 → 地图图钉；x/y 缺失或非数字的不上图钉（仍会出现在下方清单里）。 */
    function slVisitedPins(visited) {
      const list = Array.isArray(visited) ? visited : [];
      const out = [];
      for (const c of list) {
        if (!c || typeof c !== 'object' || c.id == null) continue;
        const x = Number(c.x);
        const y = Number(c.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        out.push({ item: c, left: slPct(x), top: slPct(y) });
      }
      return out;
    }

    /**
     * 写接口的唯一出口：所有请求都用 act(path, body) 发出，这里只生成 path/body。
     * 只有门口放/拿、拆开、摆出/收回、试写便条几类；没有离门远行类动作。
     */
    function slRequest(kind, arg) {
      const key = arg == null ? '' : String(arg);
      switch (kind) {
        case 'basket-add': return { path: '/life/basket', body: { action: 'add', key } };
        case 'basket-remove': return { path: '/life/basket', body: { action: 'remove', key } };
        case 'see': return { path: '/life/see', body: { id: key } };
        case 'shelf': return { path: '/life/shelf', body: { id: key } };
        case 'voice': return { path: '/life/voice', body: { id: key } };
        case 'gacha': return { path: '/life/gacha', body: { count: Number(arg) === 10 ? 10 : 1 } };
        default: return null;
      }
    }

    if (typeof globalThis !== 'undefined') {
      globalThis.SPG_AWAY = {
        SL_HINT,
        SL_BASKET_LIMIT,
        SL_SHELF_LIMIT,
        SL_PHOTO_FILTERS,
        SL_OBJECT_EMOJI,
        SL_FRIEND_EMOJI,
        slStr,
        slNum,
        slPct,
        slArtUrl,
        slSceneUrl,
        slImageSrc,
        slCityPhoto,
        slReturnPhoto,
        slPostcardPhoto,
        slObjectEmoji,
        slFriendEmoji,
        slKeepsakeSrc,
        slFriendSrc,
        slItemSrc,
        slItemEmoji,
        slPhotoTilt,
        slPhotoStyle,
        slDate,
        normalizeAway,
        slBasketView,
        slFindReturn,
        slPendingReturn,
        slAlbumReturns,
        slPendingCount,
        slSceneOf,
        slStoryParts,
        slPlaceTitle,
        slStoryPeeks,
        slShelfItems,
        slShelfPlan,
        slDecorItems,
        slShouldVoice,
        slVoicePlan,
        slVisitedPins,
        slRequest,
        slPostSceneUrl,
        slSealImgSrc,
        slCardBackSrc,
        slParcelSrc,
        slCloverSrc,
        slPostboxSrc,
        slWorldMode,
        slPigCycle,
        slWorldDefaultSay,
        slWorldPlaceLabel,
        slHotBox,
        slStageBgSrc,
        SL_PIG_HOME,
        SL_PIG_TRAIN,
        SL_PIG_CITY,
        slDefaultGachaRules,
        slMergeGachaRules,
        slCardKind,
        slKindKey,
        slKindLabel,
        slKindClass,
        slRarityKey,
        slRarityLabel,
        slRarityClass,
        slNormalizeCard,
        slCardImgSrc,
        slCardEmoji,
        normalizeGacha,
        slGachaCardView,
        slGachaCards,
        slGachaFilterCounts,
        slGachaKindCounts,
        slGachaPity,
        slGachaRulesView,
        slPostShortText,
        slBeginnerHint,
        slGachaAura,
        slGachaResultCards,
        slGachaPullSummary,
      };
    }

    /* ───────────── 小组件 ───────────── */

    /**
     * 带兜底的图：破图/无 src 时渲染 fallback（emoji 或纸面占位），不显示裂图。
     * 传了 fallbackSrc 时先退到它（如 scene-post.jpg → scene-return.jpg），再退到 fallback。
     */
    function SlImg(props) {
      const p = props || {};
      const list = [slStr(p.src).trim(), slStr(p.fallbackSrc).trim()].filter(Boolean);
      const [failed, setFailed] = React.useState({});
      const cur = list.find((s) => !failed[s]) || '';
      if (!cur) return p.fallback != null ? p.fallback : null;
      return h('img', {
        className: 'sl-img' + (p.className ? ' ' + p.className : ''),
        src: cur,
        alt: slStr(p.alt),
        draggable: false,
        loading: p.eager ? 'eager' : 'lazy',
        onError: () => setFailed((old) => Object.assign({}, old, { [cur]: true })),
        style: p.style || undefined,
      });
    }

    /** 摆出来的物件（最多 3 件）以玄关小架形式出现在在家/不在家场景；没摆出就不渲染。 */
    function SlDecor(props) {
      const p = props || {};
      const items = slDecorItems(p.sl);
      if (!items.length) return null;
      return h('div', { className: 'sl-decor', 'data-sl-decor': '1', 'aria-label': '门口摆着的小东西' },
        h('div', { className: 'sl-decor-board' }, items.map((k) => {
          const name = slStr(k.name) || '小东西';
          return h('span', {
            key: 'decor-' + String(k.id),
            className: 'sl-decor-item',
            'data-sl-decor-item': String(k.id),
            title: name,
            'aria-label': name,
          },
            h(SlImg, {
              className: 'sl-decor-img', src: slKeepsakeSrc(k), alt: name,
              fallback: h('span', { className: 'sl-decor-emoji', 'aria-hidden': 'true' }, slObjectEmoji(k.id)),
            }),
          );
        })),
        h('div', { className: 'sl-decor-ledge', 'aria-hidden': 'true' }),
      );
    }

    /* ───────────── 在家：门口 + 小篮子 ───────────── */

    function SlHomeScene(props) {
      const p = props || {};
      const sl = p.sl || {};
      const bv = p.basketView || slBasketView(sl);
      const busy = !!p.busyKey;

      const slotNodes = bv.slots.map((b, i) => {
        if (!b) {
          return h('div', { key: 'empty-' + i, className: 'sl-slot sl-slot-empty', 'data-sl-slot': String(i) },
            h('span', { className: 'sl-slot-plus', 'aria-hidden': 'true' }, '＋'),
            h('span', { className: 'sl-slot-empty-text' }, '空着'),
          );
        }
        const name = slStr(b.name) || '小东西';
        return h('button', {
          key: 'slot-' + (b.key || i),
          type: 'button',
          className: 'sl-slot sl-slot-filled' + (p.busyKey === b.key ? ' sl-slot-busy' : ''),
          'data-sl-slot': String(i),
          'data-sl-key': slStr(b.key),
          disabled: busy,
          'aria-label': '把' + name + '从门口拿回来',
          title: '点一下拿回屋里',
          onClick: () => p.onBasketItem && p.onBasketItem(b),
        },
          h(SlImg, {
            className: 'sl-slot-pic',
            src: slItemSrc(b),
            alt: '',
            fallback: h('span', { className: 'sl-slot-emoji', 'aria-hidden': 'true' }, slItemEmoji(b)),
          }),
          h('span', { className: 'sl-slot-info' },
            h('b', { className: 'sl-slot-name' }, name),
            h('small', { className: 'sl-slot-from' }, b.fromCity ? '从' + slStr(b.fromCity) + '带回' : '点一下拿回来'),
          ),
          h('span', { className: 'sl-slot-x', 'aria-hidden': 'true' }, '×'),
        );
      });

      const offerNodes = bv.offerings.map(({ item, inBasket }) => {
        const key = slStr(item.key);
        const name = slStr(item.name) || '小东西';
        const fullBlock = bv.full && !inBasket;
        return h('button', {
          key: 'offer-' + key,
          type: 'button',
          className: 'sl-offer' + (inBasket ? ' sl-offer-in' : '') + (fullBlock ? ' sl-offer-full' : '') + (p.busyKey === key ? ' sl-offer-busy' : ''),
          'data-sl-key': key,
          'data-sl-in': inBasket ? '1' : '0',
          disabled: busy,
          'aria-pressed': inBasket ? 'true' : 'false',
          'aria-disabled': fullBlock ? 'true' : undefined,
          'aria-label': inBasket ? '把' + name + '拿回屋里' : '把' + name + '放到门口',
          title: inBasket ? '点一下拿回屋里' : (fullBlock ? '篮子满了，最多放两件' : '点一下放到门口'),
          onClick: () => p.onOffering && p.onOffering(item, inBasket),
        },
          h(SlImg, {
            className: 'sl-offer-pic',
            src: slItemSrc(item),
            alt: '',
            fallback: h('span', { className: 'sl-offer-emoji', 'aria-hidden': 'true' }, slItemEmoji(item)),
          }),
          h('span', { className: 'sl-offer-info' },
            h('b', { className: 'sl-offer-name' }, name),
            item.fromCity ? h('small', { className: 'sl-offer-from' }, '从' + slStr(item.fromCity) + '带回') : null,
          ),
          h('span', { className: 'sl-offer-mark' }, inBasket ? '✓ 在门口' : (fullBlock ? '满了' : '放门口')),
        );
      });

      const links = [];
      if (sl.returns && sl.returns.length) {
        links.push(h('button', {
          key: 'memory', type: 'button', className: 'sl-link', 'data-sl-link': 'memory',
          onClick: () => p.onTab && p.onTab('memory'),
        }, '翻翻记忆相册 →'));
      }
      if (sl.keepsakes && sl.keepsakes.length) {
        links.push(h('button', {
          key: 'shelf', type: 'button', className: 'sl-link', 'data-sl-link': 'shelf',
          onClick: () => p.onTab && p.onTab('shelf'),
        }, '看看物件架 →'));
      }

      const notice = sl.notice
        ? h('div', { className: 'sl-note', 'data-sl-notice': '1' },
            h('b', null, '它注意到了'),
            h('p', null, sl.notice.text),
          )
        : null;

      const door = h('div', { className: 'sl-door' + (bv.full ? ' sl-door-full' : ''), 'data-sl-door': '1' },
        h('div', { className: 'sl-door-head' },
          h('div', { className: 'sl-door-title' },
            h('b', null, '门口的小篮子'),
            h('small', null, '最多两件 · 点一下放，点一下拿'),
          ),
          bv.full ? h('span', { className: 'sl-door-badge' }, '满') : null,
        ),
        h('div', { className: 'sl-slots' }, slotNodes),
        bv.full ? h('div', { className: 'sl-door-tip' }, '篮子满了，点篮子里的东西可以拿回来。') : null,
        h('div', { className: 'sl-offer-head' }, h('b', null, '可以放到门口的')),
        offerNodes.length
          ? h('div', { className: 'sl-offers' }, offerNodes)
          : h('div', { className: 'sl-quiet' }, '门口还没有能放的东西。'),
      );

      return h('div', { className: 'sl-scene sl-scene-home' },
        h(SlImg, { className: 'sl-scene-img', src: slSceneUrl('home'), alt: '', eager: true }),
        h('div', { className: 'sl-scene-veil', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-scene-inner' },
          h('div', { className: 'sl-scene-head' },
            h('div', { className: 'sl-titlecard' },
              h('div', { className: 'sl-kicker' }, '今天在家'),
              h('h2', { className: 'sl-title' }, '它在家'),
            ),
            h('span', { className: 'sl-seal sl-seal-home', 'aria-hidden': 'true' }, '家'),
          ),
          h('div', { className: 'sl-scene-mid' }, notice),
          h('div', { className: 'sl-scene-foot' },
            h(SlDecor, { sl }),
            door,
            links.length ? h('div', { className: 'sl-home-links' }, links) : null,
          ),
        ),
      );
    }

    /* ───────────── 不在家：空家 + 信封 ───────────── */

    function SlAwayScene(props) {
      const p = props || {};
      const sl = p.sl || {};
      const pc = p.postcard || null;
      const dayN = sl.awayInfo && sl.awayInfo.day > 0 ? sl.awayInfo.day : sl.day;
      const left = Array.isArray(sl.basket) ? sl.basket.slice(0, SL_BASKET_LIMIT) : [];

      const mid = pc
        ? h('div', { className: 'sl-env-wrap' },
            h('button', {
              type: 'button', className: 'sl-envelope', 'data-sl-postcard': '1',
              'aria-label': '拆开途中寄来的明信片',
              onClick: () => p.onOpenPostcard && p.onOpenPostcard(),
            },
              h('span', { className: 'sl-env-flap', 'aria-hidden': 'true' }),
              h('span', { className: 'sl-env-stamp', 'aria-hidden': 'true' }, '寄'),
              h('span', { className: 'sl-env-postmark', 'aria-hidden': 'true' }, '途中'),
              h('span', { className: 'sl-env-city' }, pc.cityName ? '从 ' + slStr(pc.cityName) + ' 寄来' : '从路上寄来'),
              h('span', { className: 'sl-env-title' }, '途中寄来的明信片'),
              h('span', { className: 'sl-env-hint' }, '点开看看 →'),
            ),
          )
        : h('div', { className: 'sl-quiet-card', 'data-sl-postcard-empty': '1' },
            h('div', { className: 'sl-env-ghost', 'aria-hidden': 'true' }, '✉'),
            h('b', null, '路上还没有信'),
            h('p', null, '它大概正忙着看别的。'),
          );

      const leftNode = left.length
        ? h('div', { className: 'sl-away-left' },
            h('span', null, '门口还留着：'),
            left.map((b) => h('span', { key: slStr(b.key), className: 'sl-away-chip' }, slItemEmoji(b) + ' ' + (slStr(b.name) || '小东西'))),
          )
        : null;

      return h('div', { className: 'sl-scene sl-scene-away' },
        h(SlImg, { className: 'sl-scene-img', src: slSceneUrl('away'), alt: '', eager: true }),
        h('div', { className: 'sl-scene-veil', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-scene-inner' },
          h('div', { className: 'sl-scene-head' },
            h('div', { className: 'sl-titlecard' },
              h('div', { className: 'sl-kicker' }, '它出门了'),
              h('h2', { className: 'sl-title' }, '它不在家'),
              dayN > 0 ? h('span', { className: 'sl-daytag' }, '出门第 ' + dayN + ' 天') : null,
            ),
            h('span', { className: 'sl-seal sl-seal-away', 'aria-hidden': 'true' }, '信'),
          ),
          h('div', { className: 'sl-scene-mid' }, mid),
          h('div', { className: 'sl-scene-foot' },
            h(SlDecor, { sl }),
            leftNode,
          ),
        ),
      );
    }

    /* ───────────── 归来：包裹 / 拆开后的故事 ───────────── */

    function SlReturnStory(props) {
      const p = props || {};
      const v = slStoryParts(p.ret);
      const ps = slPhotoStyle(v.photo);
      const peeks = slStoryPeeks(v);
      const expanded = p.expanded === true;
      const cards = [];

      if (v.friend) {
        cards.push(h('div', { key: 'friend', className: 'sl-card sl-card-friend', 'data-sl-friend': v.friend.id || '1' },
          h('div', { className: 'sl-card-kicker' }, '路上认识的'),
          h('div', { className: 'sl-card-row' },
            h(SlImg, {
              className: 'sl-avatar', src: slFriendSrc(v.friend), alt: v.friend.name,
              fallback: h('span', { className: 'sl-avatar-fallback', 'aria-hidden': 'true' }, slFriendEmoji(v.friend.id)),
            }),
            h('div', { className: 'sl-card-body' },
              h('b', { className: 'sl-card-name' }, v.friend.name),
              h('small', { className: 'sl-card-sub' }, [v.friend.role, v.friend.metBefore ? '之前见过' : '第一次见'].filter(Boolean).join(' · ')),
            ),
          ),
        ));
      }
      if (v.guest) {
        cards.push(h('div', { key: 'guest', className: 'sl-card sl-card-guest', 'data-sl-guest': v.guest.id || '1' },
          h('div', { className: 'sl-card-kicker' }, '同行的'),
          h('div', { className: 'sl-card-row' },
            h(SlImg, {
              className: 'sl-avatar', src: slFriendSrc(v.guest), alt: v.guest.name,
              fallback: h('span', { className: 'sl-avatar-fallback', 'aria-hidden': 'true' }, slFriendEmoji(v.guest.id)),
            }),
            h('div', { className: 'sl-card-body' },
              h('b', { className: 'sl-card-name' }, v.guest.name),
              v.guest.role ? h('small', { className: 'sl-card-sub' }, v.guest.role) : null,
            ),
          ),
          v.guest.line ? h('p', { className: 'sl-card-quote' }, '“' + v.guest.line + '”') : null,
        ));
      }
      if (v.keepsake) {
        cards.push(h('div', { key: 'keepsake', className: 'sl-card sl-card-keep', 'data-sl-keepsake': v.keepsake.id || '1' },
          h('div', { className: 'sl-card-kicker' }, '带回来的小东西'),
          h('div', { className: 'sl-card-row' },
            h(SlImg, {
              className: 'sl-keep-pic', src: slKeepsakeSrc(v.keepsake), alt: v.keepsake.name,
              fallback: h('span', { className: 'sl-keep-emoji', 'aria-hidden': 'true' }, slObjectEmoji(v.keepsake.id)),
            }),
            h('div', { className: 'sl-card-body' },
              h('b', { className: 'sl-card-name' }, v.keepsake.name, v.keepsake.isNew ? h('em', { className: 'sl-badge' }, '新') : null),
              v.keepsake.fromCity ? h('small', { className: 'sl-card-sub' }, '来自' + v.keepsake.fromCity) : null,
            ),
          ),
          v.keepsake.note ? h('p', { className: 'sl-card-note' }, v.keepsake.note) : null,
        ));
      }
      if (v.change) {
        cards.push(h('div', { key: 'change', className: 'sl-card sl-card-change', 'data-sl-change': '1' },
          h('div', { className: 'sl-card-kicker' }, '它的一点变化'),
          h('p', { className: 'sl-card-text' }, v.change.text),
        ));
      }
      if (v.promise) {
        cards.push(h('div', { key: 'promise', className: 'sl-card sl-card-promise', 'data-sl-promise': '1' },
          h('div', { className: 'sl-card-kicker' }, '它自己的小约定'),
          h('p', { className: 'sl-card-text' }, v.promise.text),
        ));
      }

      const photoNode = h('div', { className: 'sl-photo-wrap' },
        h('span', { className: 'sl-tape sl-tape-top', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-photo', style: { transform: ps.transform } },
          h(SlImg, {
            className: 'sl-photo-img',
            src: v.photo.src,
            alt: v.photo.alt,
            eager: true,
            style: { filter: ps.filter },
            fallback: h('div', { className: 'sl-photo-fallback' },
              h('span', { 'aria-hidden': 'true' }, '🖼'),
              h('b', null, v.cityName || '路上'),
            ),
          }),
        ),
        h('div', { className: 'sl-photo-cap' },
          h('span', null, v.photo.caption || (v.cityName ? v.cityName + '的一眼' : '路上的一眼')),
          v.dateText ? h('em', null, v.dateText) : null,
        ),
      );

      // 默认只读：照片 + 完整题名 + 1 句（优先 note，缺省 lines[0]）+ 同伴/物件小图。
      // 其余短句、同行者台词、物件注脚、变化、约定都折叠到「翻开手账」之后。
      const title = slPlaceTitle(v.cityName, v.title);
      const leadNode = v.lead
        ? h('div', { className: 'sl-lead', 'data-sl-lead': v.leadFrom || 'line' },
            h('p', { className: 'sl-lead-text' }, v.lead),
            v.leadFrom === 'note' && v.noteSource === 'model'
              ? h('em', { className: 'sl-lead-tag' }, '它自己写的')
              : null,
          )
        : null;
      const peekNode = peeks.length
        ? h('div', { className: 'sl-peeks', 'data-sl-peeks': '1' }, peeks.map((peek) => h('span', {
            key: 'peek-' + peek.key, className: 'sl-peek', 'data-sl-peek': peek.key, title: peek.name,
          },
            h(SlImg, {
              className: 'sl-peek-pic', src: peek.src, alt: '',
              fallback: h('span', { className: 'sl-peek-emoji', 'aria-hidden': 'true' }, peek.emoji),
            }),
            h('span', { className: 'sl-peek-name' }, peek.name),
          )))
        : null;

      const mainNode = h('div', { className: 'sl-story-main' },
        h('h3', { className: 'sl-story-title' }, title),
        leadNode,
        peekNode,
      );

      const moreNode = expanded
        ? h('div', { className: 'sl-story-open', 'data-sl-story-open': '1' },
            v.moreLines.length
              ? h('div', { className: 'sl-lines' }, v.moreLines.map((line, i) => h('p', { key: 'line-' + i, className: 'sl-line' }, line)))
              : null,
            cards.length ? h('div', { className: 'sl-story-grid' }, cards) : null,
          )
        : null;

      const hasFoot = (p.moreCount || 0) > 0 || !!p.onHome || !!p.onToggle;
      return h('div', {
        className: 'sl-story' + (expanded ? ' sl-story-expanded' : ''),
        'data-sl-story': v.id || '1',
        'data-sl-expanded': expanded ? '1' : '0',
      },
        h('div', { className: 'sl-story-top' }, photoNode, mainNode),
        moreNode,
        hasFoot
          ? h('div', { className: 'sl-story-foot' },
              p.moreCount > 0 ? h('span', { className: 'sl-story-more' }, '还有 ' + p.moreCount + ' 份没拆。') : null,
              h('div', { className: 'sl-story-actions' },
                p.onToggle
                  ? h('button', {
                      type: 'button',
                      className: 'sl-btn sl-btn-soft sl-story-toggle',
                      'data-sl-action': 'story-more',
                      'aria-expanded': expanded ? 'true' : 'false',
                      onClick: () => p.onToggle(),
                    }, expanded ? '合上手账' : '翻开手账')
                  : null,
                p.onHome ? h('button', { type: 'button', className: 'sl-btn sl-btn-main', 'data-sl-action': 'home', onClick: () => p.onHome() }, slStr(p.homeLabel) || '回门口看看') : null,
              ),
            )
          : null,
      );
    }

    function SlReturnScene(props) {
      const p = props || {};
      const ret = p.ret || {};
      const v = slStoryParts(ret);
      const inner = p.opened
        ? h(SlReturnStory, {
            ret,
            expanded: p.expanded === true,
            onToggle: p.onToggle,
            onHome: p.onHome,
            moreCount: p.moreCount || 0,
          })
        : h('div', {
            className: 'sl-parcel' + (p.openingId ? ' sl-parcel-opening' : ''),
            'data-sl-parcel': '1',
            'data-sl-opening': p.openingId ? '1' : undefined,
          },
            h('div', { className: 'sl-parcel-box', 'aria-hidden': 'true' },
              h('span', { className: 'sl-parcel-box-mark' }, '回'),
              h('span', { className: 'sl-parcel-tag' }, '带回来'),
            ),
            h('div', { className: 'sl-parcel-info' },
              h('div', { className: 'sl-parcel-kicker' }, '它带回来的'),
              h('div', { className: 'sl-parcel-city' }, slPlaceTitle(v.cityName, v.title)),
              h('p', { className: 'sl-parcel-text' }, '东西已经替你收好了。'),
              h('div', { className: 'sl-parcel-actions' },
                h('button', {
                  type: 'button',
                  className: 'sl-btn sl-btn-main sl-btn-unpack',
                  'data-sl-action': 'unpack',
                  disabled: !!p.openingId,
                  onClick: () => p.onUnpack && p.onUnpack(ret),
                }, p.openingId ? '正在拆…' : '拆开看看'),
              ),
              p.moreCount > 0 ? h('small', { className: 'sl-parcel-more' }, '还有 ' + p.moreCount + ' 份没拆，一件一件慢慢看。') : null,
            ),
          );

      return h('div', { className: 'sl-scene sl-scene-return' },
        h(SlImg, { className: 'sl-scene-img', src: slSceneUrl('return'), alt: '', eager: true }),
        h('div', { className: 'sl-scene-veil', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-scene-inner' },
          // 打开手账后隐藏重复的大标题卡；背景保留，「回门口看看」在故事页底部。
          p.opened
            ? null
            : h('div', { className: 'sl-scene-head' },
                h('div', { className: 'sl-titlecard' },
                  h('div', { className: 'sl-kicker' }, '到家了'),
                  h('h2', { className: 'sl-title' }, '它回来了'),
                ),
                h('span', { className: 'sl-seal sl-seal-return', 'aria-hidden': 'true' }, '回'),
              ),
          h('div', { className: 'sl-scene-mid' }, inner),
          h('div', { className: 'sl-scene-foot' }),
        ),
      );
    }

    /* ───────────── V4：旅行小院世界（舞台 + 鲨猪 + 热点 + 包裹/明信片 + 篮子浮层） ───────────── */

    function SlStageFallback(props) {
      const p = props || {};
      const bg = slStageBgSrc(p.place, p.cityPhoto);
      return h('div', { className: 'sl-stage-fallback', 'data-sl-stage-fallback': '1' },
        h(SlImg, {
          className: 'sl-stage-bg', src: bg, alt: '', eager: true,
          fallback: h('div', { className: 'sl-stage-bg-fallback', 'aria-hidden': 'true' }, '🏡'),
        }),
        h('canvas', { className: 'tg-art tg-stage-canvas', 'data-sl-stage-canvas': '1', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-pig-fallback', 'data-sl-pig-fallback': '1', 'aria-hidden': 'true' }, '🐷'),
        h('div', { className: 'sl-world-hots', 'data-sl-world-hots': '1' }, p.children),
      );
    }

    /** 无 81d 时（单测/缺省）的 DOM 热点兜底：同时带 data-tg-hot 与 data-sl-hot。 */
    function SlHotFallback(props) {
      const p = props || {};
      return h('button', {
        type: 'button',
        className: 'tg-hot sl-hot-fallback ' + (p.cls || '') + (p.on ? ' sl-on' : ''),
        'data-tg-hot': p.id || '',
        'data-sl-hot': p.id || '',
        'aria-label': p.label,
        tabIndex: 0,
        style: { left: p.x + '%', top: p.y + '%', width: p.w + '%', height: p.h + '%', transform: 'translate(-50%, -50%)' },
        onClick: (ev) => { ev.preventDefault(); if (p.onClick) return p.onClick(ev); return undefined; },
      }, h('span', { className: 'tg-hot-tag' }, p.label));
    }

    /** 新贴片/背景热区：始终是真正的 DOM 按钮（可点、可聚焦、可自动截图），不是 Canvas 命中。 */
    function SlObjHot(props) {
      const p = props || {};
      const attrs = Object.assign({}, p.attrs || {});
      return h('button', Object.assign({
        type: 'button',
        className: 'sl-obj-hot sl-hot-' + p.id + (p.transparent ? ' sl-obj-ghost' : '') + (p.busy ? ' sl-obj-busy' : '') + (p.labelOn ? ' sl-obj-labelled' : ''),
        'data-tg-hot': p.id,
        'data-sl-hot': p.id,
        'data-sl-obj': p.id,
        'aria-label': p.label,
        title: p.label,
        disabled: !!p.disabled,
        style: { left: p.cx + '%', top: p.cy + '%', width: p.w + '%', height: p.h + '%', transform: 'translate(-50%, -50%)' },
        onClick: (ev) => { if (ev && ev.preventDefault) ev.preventDefault(); if (p.onClick) return p.onClick(ev); return undefined; },
      }, attrs),
        p.transparent ? null : h(SlImg, {
          className: 'sl-obj-art', src: p.src, alt: '',
          fallback: h('span', { className: 'sl-obj-emoji', 'aria-hidden': 'true' }, p.emoji || '📦'),
        }),
        h('span', { className: 'sl-obj-tag' }, p.tag || p.label),
      );
    }

    /** 门口篮子浮层：由 room 的 bag、yard 的 gate 或 HUD 小按钮打开；默认不铺在主页。 */
    function SlBasketSheet(props) {
      const p = props || {};
      const sl = p.sl || {};
      const bv = p.basketView || slBasketView(sl);
      const busy = !!p.busyKey;
      const close = () => { if (p.onClose) p.onClose(); };

      const slotNodes = bv.slots.map((b, i) => {
        if (!b) {
          return h('div', { key: 'empty-' + i, className: 'sl-slot sl-slot-empty', 'data-sl-slot': String(i) },
            h('span', { className: 'sl-slot-plus', 'aria-hidden': 'true' }, '＋'),
            h('span', { className: 'sl-slot-empty-text' }, '空着'),
          );
        }
        const name = slStr(b.name) || '小东西';
        return h('button', {
          key: 'slot-' + (b.key || i),
          type: 'button',
          className: 'sl-slot sl-slot-filled' + (p.busyKey === b.key ? ' sl-slot-busy' : ''),
          'data-sl-slot': String(i),
          'data-sl-key': slStr(b.key),
          disabled: busy,
          'aria-label': '把' + name + '从门口拿回来',
          title: '点一下拿回屋里',
          onClick: () => p.onBasketItem && p.onBasketItem(b),
        },
          h(SlImg, {
            className: 'sl-slot-pic', src: slItemSrc(b), alt: '',
            fallback: h('span', { className: 'sl-slot-emoji', 'aria-hidden': 'true' }, slItemEmoji(b)),
          }),
          h('span', { className: 'sl-slot-info' },
            h('b', { className: 'sl-slot-name' }, name),
            h('small', { className: 'sl-slot-from' }, b.fromCity ? '从' + slStr(b.fromCity) + '带回' : '点一下拿回来'),
          ),
          h('span', { className: 'sl-slot-x', 'aria-hidden': 'true' }, '×'),
        );
      });

      const offerNodes = bv.offerings.map(({ item, inBasket }) => {
        const key = slStr(item.key);
        const name = slStr(item.name) || '小东西';
        const fullBlock = bv.full && !inBasket;
        return h('button', {
          key: 'offer-' + key,
          type: 'button',
          className: 'sl-offer' + (inBasket ? ' sl-offer-in' : '') + (fullBlock ? ' sl-offer-full' : '') + (p.busyKey === key ? ' sl-offer-busy' : ''),
          'data-sl-key': key,
          'data-sl-in': inBasket ? '1' : '0',
          disabled: busy,
          'aria-pressed': inBasket ? 'true' : 'false',
          'aria-disabled': fullBlock ? 'true' : undefined,
          'aria-label': inBasket ? '把' + name + '拿回屋里' : '把' + name + '放到门口',
          title: inBasket ? '点一下拿回屋里' : (fullBlock ? '篮子满了，最多放两件' : '点一下放到门口'),
          onClick: () => p.onOffering && p.onOffering(item, inBasket),
        },
          h(SlImg, {
            className: 'sl-offer-pic', src: slItemSrc(item), alt: '',
            fallback: h('span', { className: 'sl-offer-emoji', 'aria-hidden': 'true' }, slItemEmoji(item)),
          }),
          h('span', { className: 'sl-offer-info' },
            h('b', { className: 'sl-offer-name' }, name),
            item.fromCity ? h('small', { className: 'sl-offer-from' }, '从' + slStr(item.fromCity) + '带回') : null,
          ),
          h('span', { className: 'sl-offer-mark' }, inBasket ? '✓ 在门口' : (fullBlock ? '满了' : '放门口')),
        );
      });

      const door = h('div', { className: 'sl-door' + (bv.full ? ' sl-door-full' : ''), 'data-sl-door': '1' },
        h('div', { className: 'sl-door-head' },
          h('div', { className: 'sl-door-title' },
            h('b', null, '门口的小篮子'),
            h('small', null, '最多两件 · 点一下放，点一下拿'),
          ),
          bv.full ? h('span', { className: 'sl-door-badge' }, '满') : null,
        ),
        h('div', { className: 'sl-slots' }, slotNodes),
        bv.full ? h('div', { className: 'sl-door-tip' }, '篮子满了，点篮子里的东西可以拿回来。') : null,
        h('div', { className: 'sl-offer-head' }, h('b', null, '可以放到门口的')),
        offerNodes.length
          ? h('div', { className: 'sl-offers' }, offerNodes)
          : h('div', { className: 'sl-quiet' }, '门口还没有能放的东西。'),
      );

      return h('div', {
        className: 'sl-veil sl-basket-veil',
        'data-sl-overlay': 'basket',
        'data-sl-basket': '1',
        role: 'dialog',
        'aria-label': '门口的小篮子',
        onClick: (ev) => { if (ev.target === ev.currentTarget) close(); },
      },
        h('div', { className: 'sl-basket-sheet' },
          h('button', { type: 'button', className: 'sl-veil-close', 'data-sl-action': 'basket-close', 'aria-label': '合上篮子', onClick: close }, '×'),
          door,
          h('div', { className: 'sl-basket-foot' },
            h('button', { type: 'button', className: 'sl-btn sl-btn-soft', onClick: close }, '合上篮子'),
          ),
        ),
      );
    }

    function SlWorld(props) {
      const p = props || {};
      const sl = p.sl || {};
      const worldMode = p.worldMode || 'home';
      const place = p.place || 'room';
      const pending = p.pendingRet || null;
      const postcard = p.postcard || null;
      const away = worldMode === 'away';
      const pendingId = pending && pending.id != null ? String(pending.id) : '';
      const cityPhoto = slPostcardPhoto(postcard);

      const [hover, setHover] = React.useState('');
      const [pigAction, setPigAction] = React.useState('idle');
      const [pigSay, setPigSay] = React.useState(() => slWorldDefaultSay(worldMode, place, pending));
      const [pigSeq, setPigSeq] = React.useState(0);
      const pigTimer = React.useRef(0);
      const pigIdx = React.useRef(0);

      const clearPigTimer = () => {
        if (pigTimer.current) {
          try { window.clearTimeout(pigTimer.current); } catch (err) { /* ignore */ }
          pigTimer.current = 0;
        }
      };

      // 场景/未读状态变化：回到 idle，短句换成对应场景的默认句。
      React.useEffect(() => {
        clearPigTimer();
        pigIdx.current = 0;
        setPigAction('idle');
        setPigSay(slWorldDefaultSay(worldMode, place, pending));
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [worldMode, place, pendingId]);

      React.useEffect(() => () => { clearPigTimer(); }, []);

      const playPig = (action, text) => {
        clearPigTimer();
        const act = slStr(action) || 'react';
        const line = slStr(text).slice(0, 26) || slWorldDefaultSay(worldMode, place, pending);
        setPigAction(act);
        setPigSay(line);
        setPigSeq((n) => n + 1);
        pigTimer.current = window.setTimeout(() => {
          pigTimer.current = 0;
          setPigAction('idle');
        }, 1600);
      };

      const touchPig = () => {
        const list = slPigCycle(worldMode, place);
        const it = list[pigIdx.current % list.length] || list[0];
        pigIdx.current += 1;
        playPig(it.action, it.say);
      };

      const handleHot = (id) => {
        const key = slStr(id);
        if (!key) return;
        if (key === 'shark') { touchPig(); return; }
        if (key === 'door') {
          if (!away) { const next = place === 'room' ? 'yard' : 'room'; if (p.onPlace) p.onPlace(next); }
          return;
        }
        if (key === 'map') { if (p.onMap) p.onMap(); return; }
        if (key === 'photo') { if (p.onMemory) p.onMemory(); return; }
        if (key === 'bag' || key === 'gate') { if (p.onBasket) p.onBasket(); return; }
        if (key === 'passport' || key === 'postbox') { if (p.onPost) p.onPost(); return; }
        if (key === 'pond') { playPig('lookup', '池塘里有一条慢吞吞的鱼。'); return; }
        if (key === 'tree') { playPig('hop', '叶子沙沙响，像在打招呼。'); return; }
        if (key === 'clover') { playPig('hop', '采了一把三叶草，放进口袋。'); return; }
        if (key === 'window') { playPig('lookup', '窗外的树，一排排往后跑。'); return; }
        if (key === 'view') { playPig('celebrate', '这里的风，和家里不一样。'); return; }
        if (key === 'postcard') { if (p.onPostcard) p.onPostcard(); return; }
        if (key === 'parcel') { if (p.onParcel && pending) return p.onParcel(pending); return; }
      };

      // 画布命中（标准物件/鲨猪/火车信窗）与 DOM TgHot 按钮走同一个处理函数。
      const handleStageActivate = (id) => {
        if (!id) return;
        if (id === 'envelope') { handleHot('window'); return; }
        handleHot(id);
      };

      const defs = [];
      if (worldMode === 'home' || worldMode === 'return') {
        if (place === 'room') {
          defs.push({ id: 'door', label: '去院子' });
          defs.push({ id: 'map', label: '摊开地图' });
          defs.push({ id: 'photo', label: '照片墙' });
          defs.push({ id: 'bag', label: '篮子' });
          defs.push({ id: 'passport', label: '去邮局' });
        } else {
          defs.push({ id: 'door', label: '回屋' });
          defs.push({ id: 'gate', label: '院门' });
          defs.push({ id: 'pond', label: '看看池塘' });
          defs.push({ id: 'tree', label: '看看树' });
          defs.push({ id: 'postbox', label: '小邮筒，去邮局', tag: '小邮筒', obj: true, kind: 'postbox' });
          defs.push({ id: 'clover', label: '三叶草，采一把', tag: '三叶草', obj: true, kind: 'clover' });
        }
      } else if (place === 'train') {
        defs.push({ id: 'window', label: '看看窗外' });
      } else if (place === 'city') {
        defs.push({ id: 'view', label: '看看风景', obj: true, kind: 'view' });
        defs.push({ id: 'postcard', label: '看明信片', obj: true, kind: 'postcard' });
      }
      defs.push({ id: 'shark', label: '摸摸鲨猪' });
      if (pending && place === 'room') defs.push({ id: 'parcel', label: '拆开包裹', obj: true, kind: 'parcel' });

      const standard = defs.filter((d) => !d.obj);
      const custom = defs.filter((d) => d.obj);
      const stageActive = standard.filter((d) => d.id !== 'window').map((d) => d.id).concat(
        place === 'train' ? ['envelope'] : [],
        ['shark'],
      );

      const hasTgHot = typeof TgHot === 'function';
      const hotNodes = standard.map((d) => {
        const box = slHotBox(place, d.id);
        const hotProps = {
          key: d.id,
          id: d.id,
          label: d.label,
          cls: 'sl-hot sl-hot-' + d.id + (d.id === 'shark' ? ' sl-hot-shark' : ''),
          x: box.cx,
          y: box.cy,
          w: Math.max(5, box.w),
          h: Math.max(5, box.h),
          on: hover === d.id,
          onHot: (id) => setHover(slStr(id)),
          onClick: () => handleHot(d.id),
        };
        return hasTgHot ? h(TgHot, hotProps) : h(SlHotFallback, hotProps);
      });

      const objNodes = custom.map((d) => {
        const box = slHotBox(place, d.id);
        if (d.kind === 'parcel') {
          return h(SlObjHot, {
            key: d.id, id: d.id, label: '拆开包裹', tag: '包裹', labelOn: true,
            cx: box.cx, cy: box.cy, w: box.w, h: box.h,
            src: slParcelSrc(), emoji: '📦',
            busy: !!p.parcelBusy, disabled: !!p.parcelBusy,
            attrs: { 'data-sl-parcel': '1', 'data-sl-return': pendingId, 'aria-busy': p.parcelBusy ? 'true' : undefined },
            onClick: () => handleHot('parcel'),
          });
        }
        if (d.kind === 'clover') {
          return h(SlObjHot, {
            key: d.id, id: d.id, label: '三叶草，采一把', tag: '三叶草', labelOn: true,
            cx: box.cx, cy: box.cy, w: box.w, h: box.h,
            src: slCloverSrc(), emoji: '🍀',
            attrs: { 'data-sl-clover': '1' },
            onClick: () => handleHot('clover'),
          });
        }
        if (d.kind === 'postbox') {
          return h(SlObjHot, {
            key: d.id, id: d.id, label: '小邮筒，去邮局', tag: '小邮筒', labelOn: true,
            cx: box.cx, cy: box.cy, w: box.w, h: box.h,
            src: slPostboxSrc(), emoji: '📮',
            attrs: { 'data-sl-postbox': '1' },
            onClick: () => handleHot('postbox'),
          });
        }
        if (d.kind === 'postcard') {
          return h(SlObjHot, {
            key: d.id, id: d.id, label: '看明信片', tag: '明信片', labelOn: true,
            cx: box.cx, cy: box.cy, w: box.w, h: box.h,
            src: cityPhoto, emoji: '✉',
            attrs: { 'data-sl-postcard': '1' },
            onClick: () => handleHot('postcard'),
          });
        }
        return h(SlObjHot, {
          key: d.id, id: d.id, label: '看看风景', tag: '看风景', transparent: true,
          cx: box.cx, cy: box.cy, w: box.w, h: box.h,
          onClick: () => handleHot('view'),
        });
      });

      const placeLabel = slWorldPlaceLabel(worldMode, place, postcard);
      // 玄关小架子只在家（小屋/小院）；火车与城市舞台不搬玄关。
      const decorNodes = worldMode === 'away' ? [] : slDecorItems(sl);
      const stageChildren = hotNodes;
      const stageNode = typeof TgStage === 'function'
        ? h(TgStage, {
            place,
            cityPhoto: place === 'city' ? cityPhoto : '',
            apples: 0,
            active: stageActive,
            action: pigAction,
            actionKey: pigSeq,
            onHot: (id) => setHover(slStr(id)),
            onActivate: handleStageActivate,
          }, stageChildren)
        : h(SlStageFallback, { place, cityPhoto: place === 'city' ? cityPhoto : '' }, stageChildren);

      const stateKey = worldMode === 'return'
        ? (pending && place === 'room' ? 'return-parcel' : 'return-' + place)
        : worldMode + '-' + place;

      return h('div', {
        className: 'sl-world sl-world-' + worldMode + ' sl-place-' + place,
        'data-sl-world': worldMode,
        'data-sl-place': place,
        'data-sl-state': stateKey,
        'data-sl-pig': '1',
        'data-sl-pig-action': pigAction,
      },
        h('div', { className: 'sl-world-top' },
          h('div', { className: 'sl-world-say', 'data-sl-world-say': '1', 'aria-live': 'polite' },
            h('i', { className: 'sl-world-dot', 'aria-hidden': 'true' }),
            h('span', null, pigSay),
          ),
          h('span', { className: 'sl-world-chip', 'data-sl-world-place': '1' }, placeLabel),
        ),
        h('div', { className: 'sl-world-stage', 'data-sl-stage': '1' },
          stageNode,
          decorNodes.length
            ? h('div', { className: 'sl-world-decor' },
                h('span', { className: 'sl-world-decor-label' }, '玄关'),
                h(SlDecor, { sl }),
              )
            : null,
          h('div', { className: 'sl-world-objs' }, objNodes),
        ),
        h('div', { className: 'sl-world-tools' },
          (!away)
            ? h('button', {
                type: 'button', className: 'sl-world-tool', 'data-sl-action': 'open-basket', 'aria-label': '打开门口的小篮子',
                onClick: () => { if (p.onBasket) p.onBasket(); },
              }, h('span', { 'aria-hidden': 'true' }, '🧺'), h('span', null, '篮子'))
            : null,
          h('span', { className: 'sl-world-tip' }, away
            ? (place === 'train' ? '点一点它，或看看窗外。' : '点一点它，或看看明信片。')
            : '点一点场景里的东西。'),
        ),
      );
    }

    /* ───────────── 途中明信片（弹层） ───────────── */

    function SlPostcard(props) {
      const p = props || {};
      const pc = p.postcard || {};
      const cityName = slStr(pc.cityName);
      const src = slPostcardPhoto(pc);
      const dateText = slDate(pc.at);
      const close = () => p.onClose && p.onClose();
      return h('div', {
        className: 'sl-veil sl-postcard-veil', 'data-sl-overlay': 'postcard', role: 'dialog', 'aria-label': '途中寄来的明信片',
        onClick: (ev) => { if (ev.target === ev.currentTarget) close(); },
      },
        h('div', { className: 'sl-postcard' },
          h('span', { className: 'sl-tape sl-tape-top', 'aria-hidden': 'true' }),
          h('button', { type: 'button', className: 'sl-veil-close', 'aria-label': '合上明信片', onClick: close }, '×'),
          h('div', { className: 'sl-postcard-photo' },
            h(SlImg, {
              className: 'sl-postcard-img', src, alt: (cityName || '路上') + '的风景', eager: true,
              fallback: h('div', { className: 'sl-postcard-noimg' },
                h('span', { 'aria-hidden': 'true' }, '🖼'),
                h('b', null, cityName || '路上'),
              ),
            }),
            h('span', { className: 'sl-postcard-stamp', 'aria-hidden': 'true' }, '途中'),
          ),
          h('div', { className: 'sl-postcard-body' },
            h('div', { className: 'sl-postcard-kicker' }, '途中寄来的明信片'),
            h('div', { className: 'sl-postcard-head' },
              h('b', { className: 'sl-postcard-city' }, cityName || '路上'),
              dateText ? h('small', null, dateText) : null,
            ),
            h('p', { className: 'sl-postcard-text' }, slStr(pc.text) || '它没写什么，只寄来一张照片。'),
            slStr(pc.caption) ? h('p', { className: 'sl-postcard-cap' }, slStr(pc.caption)) : null,
            h('div', { className: 'sl-postcard-foot' },
              h('span', { className: 'sl-postcard-sign' }, '—— 它'),
              h('button', { type: 'button', className: 'sl-btn sl-btn-soft', 'data-sl-postcard-close': '1', onClick: close }, '合上明信片'),
            ),
          ),
        ),
      );
    }

    /* ───────────── 记忆相册 ───────────── */

    function SlAlbum(props) {
      const p = props || {};
      const sl = p.sl || {};
      const list = slAlbumReturns(sl);
      const memRet = p.memId ? slFindReturn(sl, p.memId) : null;

      if (memRet) {
        return h('div', { className: 'sl-page sl-album-page' },
          h('div', { className: 'sl-page-head sl-page-head-row' },
            h('button', { type: 'button', className: 'sl-back', onClick: () => p.onBack && p.onBack() }, '← 回到相册'),
            h('div', { className: 'sl-page-titles' }, h('h3', null, '记忆相册')),
          ),
          h(SlReturnStory, { ret: memRet, expanded: p.storyOpen === true, onToggle: p.onToggleStory, moreCount: 0 }),
        );
      }

      return h('div', { className: 'sl-page' },
        h('div', { className: 'sl-page-head' }, h('h3', null, '记忆相册')),
        list.length
          ? h('div', { className: 'sl-album' }, list.map((r) => {
              const v = slStoryParts(r);
              const unseen = r && r.seen === false;
              const title = slPlaceTitle(v.cityName, v.title);
              return h('button', {
                key: v.id || 'return',
                type: 'button',
                className: 'sl-album-card' + (unseen ? ' sl-album-unseen' : ''),
                'data-sl-return': v.id,
                'aria-label': '翻开' + title,
                title: '翻开这一页',
                onClick: () => p.onOpen && p.onOpen(r),
              },
                h('span', { className: 'sl-tape sl-tape-mini', 'aria-hidden': 'true' }),
                h('span', { className: 'sl-album-photo' },
                  h(SlImg, {
                    className: 'sl-album-img', src: v.photo.src, alt: v.photo.alt,
                    fallback: h('span', { className: 'sl-album-fallback', 'aria-hidden': 'true' }, '🖼'),
                  }),
                  unseen ? h('span', { className: 'sl-album-new' }, '还没拆') : null,
                ),
                h('span', { className: 'sl-album-info' },
                  h('b', { className: 'sl-album-title' }, title),
                  v.dateText ? h('small', { className: 'sl-album-sub' }, v.dateText) : null,
                ),
              );
            }))
          : h('div', { className: 'sl-empty' },
              h('div', { className: 'sl-empty-art', 'aria-hidden': 'true' }, '📷'),
              h('b', null, '相册还是空的'),
              h('p', null, '等它回来，第一张照片就会贴上来。'),
            ),
      );
    }

    /* ───────────── 它去过的地方（地图） ───────────── */

    function SlMap(props) {
      const p = props || {};
      const sl = p.sl || {};
      const visited = Array.isArray(sl.visited) ? sl.visited.filter((c) => c && c.id != null) : [];
      const pins = slVisitedPins(visited);
      const active = visited.find((c) => String(c.id) === String(p.mapSel || '')) || visited[0] || null;
      const activeId = active ? String(active.id) : '';

      const pinNodes = pins.map((pin) => {
        const c = pin.item;
        const on = String(c.id) === activeId;
        return h('button', {
          key: 'pin-' + String(c.id),
          type: 'button',
          className: 'sl-pin' + (on ? ' sl-on' : ''),
          style: { left: pin.left, top: pin.top },
          'data-sl-visit': String(c.id),
          'aria-label': '它去过的' + (slStr(c.name) || '地方'),
          title: slStr(c.name) || '它去过的地方',
          onClick: () => p.onSelect && p.onSelect(String(c.id)),
        },
          h('span', { className: 'sl-pin-dot', 'aria-hidden': 'true' }),
          h('span', { className: 'sl-pin-name' }, slStr(c.name) || '地方'),
        );
      });

      const activeNode = active
        ? h('div', { className: 'sl-visit-card', 'data-sl-visit-card': activeId },
            h('div', { className: 'sl-visit-main' },
              h('b', { className: 'sl-visit-name' }, slStr(active.name) || '一个地方'),
              h('small', { className: 'sl-visit-sub' }, [
                slStr(active.country),
                slNum(active.visits, 0) > 0 ? '去过 ' + Math.floor(slNum(active.visits, 0)) + ' 次' : '',
                slDate(active.lastAt) ? '上次去 ' + slDate(active.lastAt) : '',
              ].filter(Boolean).join(' · ')),
            ),
            visited.length > 1
              ? h('div', { className: 'sl-visit-list' }, visited.map((c) => h('button', {
                  key: 'chip-' + String(c.id),
                  type: 'button',
                  className: 'sl-visit-chip' + (String(c.id) === activeId ? ' sl-on' : ''),
                  'data-sl-visit': String(c.id),
                  onClick: () => p.onSelect && p.onSelect(String(c.id)),
                }, slStr(c.name) || '地方')))
              : null,
          )
        : null;

      return h('div', { className: 'sl-page' },
        h('div', { className: 'sl-page-head' }, h('h3', null, '它去过的地方')),
        h('div', { className: 'sl-map-wrap' },
          h('div', { className: 'sl-map' },
            h(SlImg, { className: 'sl-map-bg', src: API + '/travel/art/map-world.jpg', alt: '它走过的世界地图', eager: true }),
            h('div', { className: 'sl-map-veil', 'aria-hidden': 'true' }),
            pinNodes,
            !visited.length
              ? h('div', { className: 'sl-map-empty' },
                  h('b', null, '地图还空着'),
                  h('small', null, '它去过的地方，会在这里插上小图钉。'),
                )
              : null,
          ),
          activeNode,
        ),
      );
    }

    /* ───────────── 物件架 ───────────── */

    function SlShelf(props) {
      const p = props || {};
      const sl = p.sl || {};
      const keepsakes = Array.isArray(sl.keepsakes) ? sl.keepsakes.filter((k) => k && k.id != null) : [];
      const placed = Array.isArray(p.shelfItems) ? p.shelfItems : slShelfItems(sl);
      const placedIds = {};
      placed.forEach((k) => { placedIds[String(k.id)] = true; });
      const busy = !!p.shelfBusy;

      const board = placed.length
        ? placed.map((k) => {
            const name = slStr(k.name) || '小东西';
            return h('div', { key: 'shelf-' + String(k.id), className: 'sl-shelf-item', title: name },
              h(SlImg, {
                className: 'sl-shelf-pic', src: slKeepsakeSrc(k), alt: name,
                fallback: h('span', { className: 'sl-shelf-emoji', 'aria-hidden': 'true' }, slObjectEmoji(k.id)),
              }),
              h('span', { className: 'sl-shelf-name' }, name),
            );
          })
        : h('span', { className: 'sl-shelf-empty' }, '架子还空着。');

      const keepNodes = keepsakes.map((k) => {
        const id = String(k.id);
        const on = !!placedIds[id];
        const name = slStr(k.name) || '小东西';
        const sub = [slStr(k.fromCity), slStr(k.note)].filter(Boolean).join(' · ');
        return h('div', { key: 'keep-' + id, className: 'sl-keep' + (on ? ' sl-on' : ''), 'data-sl-keep': id },
          h('div', { className: 'sl-keep-pic' },
            h(SlImg, {
              className: 'sl-keep-img', src: slKeepsakeSrc(k), alt: name,
              fallback: h('span', { className: 'sl-keep-emoji', 'aria-hidden': 'true' }, slObjectEmoji(k.id)),
            }),
          ),
          h('div', { className: 'sl-keep-info' },
            h('b', { className: 'sl-keep-name' }, name, on ? h('em', { className: 'sl-badge sl-badge-soft' }, '在架上') : null),
            sub ? h('small', { className: 'sl-keep-note' }, sub) : null,
          ),
          h('button', {
            type: 'button',
            className: 'sl-btn sl-btn-soft' + (on ? ' sl-on' : ''),
            'data-sl-shelf': id,
            disabled: busy,
            'aria-label': on ? '把' + name + '收回' : '把' + name + '摆出来',
            onClick: () => p.onShelf && p.onShelf(k),
          }, p.shelfBusy === id ? '…' : (on ? '收回' : '摆出来')),
        );
      });

      return h('div', { className: 'sl-page' },
        h('div', { className: 'sl-page-head' }, h('h3', null, '物件架')),
        h('div', { className: 'sl-shelf', 'data-sl-shelf-board': '1' },
          h('div', { className: 'sl-shelf-board' }, board),
          h('div', { className: 'sl-shelf-ledge', 'aria-hidden': 'true' }),
        ),
        h('div', { className: 'sl-shelf-count' },
          h('span', null, '已经摆出来 ' + placed.length + ' 件'),
          h('small', null, '最多六件'),
        ),
        keepsakes.length
          ? h('div', { className: 'sl-keeps' }, keepNodes)
          : h('div', { className: 'sl-empty' },
              h('div', { className: 'sl-empty-art', 'aria-hidden': 'true' }, '🧸'),
              h('b', null, '还没有带回来的小东西'),
              h('p', null, '等它回来，架子上就会有第一件。'),
            ),
      );
    }

    /* ───────────── 旅行邮局（抽卡 / 邮册 / 规则） ───────────── */

    function SlPost(props) {
      const p = props || {};
      const g = p.gacha || normalizeGacha(null);
      const busy = slStr(p.busy);
      const rules = g.rules || slDefaultGachaRules();
      const empty = !g.exists || !Array.isArray(g.catalog) || !g.catalog.length;
      const stamps = Math.max(0, Math.floor(slNum(g.stamps, 0)));
      const canOne = stamps >= rules.costs.single;
      const canTen = stamps >= rules.costs.ten;
      const short = !canOne || !canTen;
      const pity = slGachaPity(g);
      const featured = g.featured || null;
      const rv = slGachaRulesView(rules);
      const total = Array.isArray(g.catalog) ? g.catalog.length : 0;
      const ownedCount = Math.min(total, Math.max(0, Math.floor(slNum(g.ownedCount, 0))));
      const beginnerText = slBeginnerHint(g);
      const head = h('div', { className: 'sl-post-head' },
        h('div', { className: 'sl-post-heading' },
          h('span', { className: 'sl-post-ico', 'aria-hidden': 'true' }, '📮'),
          h('h3', { className: 'sl-post-title' }, '旅行邮局'),
        ),
        empty ? null : h('div', { className: 'sl-post-head-right' },
          h('span', { className: 'sl-post-progress', 'data-sl-post-progress': '1' }, '邮册 ' + ownedCount + ' / ' + total),
          h('span', { className: 'sl-post-stamps', 'data-sl-stamps': String(stamps) }, '邮票 ' + stamps),
        ),
      );

      if (empty) {
        return h('div', { className: 'sl-page sl-post', 'data-sl-post': 'empty' },
          head,
          h('div', { className: 'sl-empty', 'data-sl-post-empty': '1' },
            h('div', { className: 'sl-empty-art', 'aria-hidden': 'true' }, '📮'),
            h('b', null, '邮局还没开门'),
            h('p', null, '等它回来，这里会有新的远方。'),
          ),
        );
      }

      const featureSub = featured ? slStr(featured.sub) : '';
      const featureLine = featured ? slStr(featured.line) : '';
      const hero = h('div', { className: 'sl-post-hero', 'data-sl-featured': featured ? featured.id : '' },
        h(SlImg, {
          className: 'sl-post-hero-img',
          src: slPostSceneUrl(),
          fallbackSrc: slSceneUrl('return'),
          alt: '',
          eager: true,
        }),
        h('div', { className: 'sl-post-hero-veil', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-post-hero-body' },
          h('div', { className: 'sl-post-hero-main' },
            h('span', { className: 'sl-post-badge' }, '本期远方'),
            h('b', { className: 'sl-post-feature-name' }, featured ? featured.name : '远方'),
            featureSub ? h('small', { className: 'sl-post-feature-sub' }, featureSub) : null,
            featureLine ? h('p', { className: 'sl-post-feature-line' }, featureLine) : null,
          ),
          h('div', { className: 'sl-post-feature-card' },
            h(SlImg, {
              className: 'sl-post-feature-img',
              src: featured ? slCardImgSrc(featured) : '',
              alt: featured ? featured.name : '',
              eager: true,
              fallback: h('span', { className: 'sl-post-feature-emoji', 'aria-hidden': 'true' }, featured ? slCardEmoji(featured) : '🌍'),
            }),
            h('span', { className: 'sl-post-feature-rar' }, featured ? slRarityKey(featured.rarity) : 'SSR'),
          ),
        ),
      );

      const actions = h('div', { className: 'sl-post-actions' },
        h('button', {
          type: 'button',
          className: 'sl-btn sl-btn-soft sl-post-btn',
          'data-sl-action': 'gacha-one',
          disabled: !!busy || !canOne,
          onClick: () => p.onDraw && p.onDraw(1),
        }, busy ? '正在投递…' : '单抽 · ' + rules.costs.single + ' 邮票'),
        h('button', {
          type: 'button',
          className: 'sl-btn sl-btn-main sl-post-btn',
          'data-sl-action': 'gacha-ten',
          disabled: !!busy || !canTen,
          onClick: () => p.onDraw && p.onDraw(10),
        }, busy ? '正在投递…' : '十连 · ' + rules.costs.ten + ' 邮票'),
      );

      const shortNode = short
        ? h('div', { className: 'sl-post-short', 'data-sl-post-short': '1' }, slPostShortText(rules))
        : null;
      const beginnerNode = beginnerText
        ? h('div', { className: 'sl-post-beginner', 'data-sl-beginner': '1' }, beginnerText)
        : null;

      const pityNode = h('div', { className: 'sl-pity', 'data-sl-pity': '1' },
        h('div', { className: 'sl-pity-item', 'data-sl-pity-row': 'sr' },
          h('div', { className: 'sl-pity-top' },
            h('span', { className: 'sl-pity-label' }, 'SR+ 保底'),
            h('span', { className: 'sl-pity-num' }, pity.sr.value),
            h('span', { className: 'sl-pity-hint' }, pity.sr.hint),
          ),
          h('div', { className: 'sl-pity-bar', 'aria-hidden': 'true' }, h('i', { style: { width: pity.sr.pct } })),
        ),
        h('div', { className: 'sl-pity-item', 'data-sl-pity-row': 'ssr' },
          h('div', { className: 'sl-pity-top' },
            h('span', { className: 'sl-pity-label' }, 'SSR 保底'),
            h('span', { className: 'sl-pity-num' }, pity.ssr.value),
            h('span', { className: 'sl-pity-hint' }, pity.ssr.hint),
          ),
          h('div', { className: 'sl-pity-bar', 'aria-hidden': 'true' }, h('i', { style: { width: pity.ssr.pct } })),
        ),
        h('span', {
          className: 'sl-guarantee' + (pity.guarantee ? ' sl-on' : ''),
          'data-sl-guarantee': pity.guarantee ? 'on' : 'off',
        }, pity.guaranteeText),
      );

      const links = h('div', { className: 'sl-post-links' },
        h('button', {
          type: 'button', className: 'sl-btn sl-btn-soft',
          'data-sl-action': 'post-album',
          onClick: () => p.onAlbum && p.onAlbum(),
        }, '邮册'),
        h('button', {
          type: 'button',
          className: 'sl-btn sl-btn-soft' + (p.rulesOpen ? ' sl-on' : ''),
          'data-sl-action': 'post-rules',
          'aria-expanded': p.rulesOpen ? 'true' : 'false',
          onClick: () => p.onRules && p.onRules(),
        }, p.rulesOpen ? '收起规则' : '规则'),
      );

      const rulesNode = p.rulesOpen
        ? h('div', { className: 'sl-post-rules', 'data-sl-rules': '1' },
            h('div', { className: 'sl-rules-card' },
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, '概率'), h('span', { className: 'sl-rules-v' }, rv.rates)),
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, '邮票'), h('span', { className: 'sl-rules-v' }, rv.costs)),
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, 'SR+ 保底'), h('span', { className: 'sl-rules-v' }, rv.sr)),
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, 'SSR 保底'), h('span', { className: 'sl-rules-v' }, rv.ssr)),
              rv.beginner ? h('div', { className: 'sl-rules-row sl-rules-row-beginner' }, h('span', { className: 'sl-rules-v' }, rv.beginner)) : null,
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, '当期'), h('span', { className: 'sl-rules-v' }, rv.featured)),
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, '重复卡'), h('span', { className: 'sl-rules-v' }, rv.dup)),
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, '邮票来源'), h('span', { className: 'sl-rules-v' }, rv.trip)),
            ),
          )
        : null;

      return h('div', { className: 'sl-page sl-post', 'data-sl-post': 'ready' },
        head,
        hero,
        actions,
        shortNode,
        beginnerNode,
        pityNode,
        links,
        rulesNode,
      );
    }

    /* ───────────── 拆信翻牌（V3.2） ───────────── */

    function SlGachaResult(props) {
      const p = props || {};
      const result = p.result || {};
      const cards = Array.isArray(result.cards) ? result.cards : [];
      const sum = slGachaPullSummary(result.pull, result.stamps);
      const single = sum.single || cards.length === 1;
      const aura = slGachaAura(cards);
      const rules = p.rules || slDefaultGachaRules();
      const balance = Math.max(0, Math.floor(slNum(p.balance, sum.stampsAfter)));
      const againCount = Number(result.count) === 10 ? 10 : 1;
      const againCost = againCount === 10 ? rules.costs.ten : rules.costs.single;
      const canAgain = balance >= againCost;
      const againBusy = !!p.againBusy;
      // 仪式阶段：seal（封信，必须手动拆）→ cards（卡背逐张翻）；全部翻开后仍留在 cards，并加 done。
      const [phase, setPhase] = React.useState('seal');
      const [revealed, setRevealed] = React.useState({});
      // 结果对象变化（再抽/新一次）时重置；父组件同时用 key 重挂载，首帧即 seal。
      React.useEffect(() => {
        setPhase('seal');
        setRevealed({});
      }, [p.result]);
      const close = () => p.onClose && p.onClose();
      const openSeal = () => {
        setRevealed({});
        setPhase('cards');
      };
      const flip = (index) => {
        setRevealed((old) => {
          if (old && old[index]) return old;
          return Object.assign({}, old, { [index]: true });
        });
      };
      const flipAll = () => {
        const next = {};
        cards.forEach((_, i) => { next[i] = true; });
        setRevealed(next);
      };
      const revealedCount = cards.reduce((n, _, i) => n + (revealed && revealed[i] ? 1 : 0), 0);
      const done = cards.length > 0 && revealedCount >= cards.length;
      const again = () => {
        if (againBusy || !canAgain) return;
        if (p.onAgain) return p.onAgain(againCount);
      };

      const closeButton = h('button', {
        type: 'button', className: 'sl-veil-close', 'data-sl-action': 'pull-close', 'aria-label': '收下', onClick: close,
      }, '×');

      const overlayProps = {
        className: 'sl-veil sl-gacha-veil sl-aura-' + aura + (done ? ' sl-done' : ''),
        'data-sl-overlay': 'gacha',
        'data-sl-phase': phase,
        'data-sl-aura': aura,
        'data-sl-done': done ? '1' : '0',
        role: 'dialog',
        'aria-label': '旅行邮局抽卡结果',
        onClick: (ev) => { if (ev.target === ev.currentTarget) close(); },
      };
      const sheetClass = 'sl-gacha-sheet sl-ritual-sheet ' + (single ? 'sl-single' : 'sl-ten')
        + ' sl-aura-' + aura + (done ? ' sl-done' : '');

      if (phase === 'seal') {
        return h('div', overlayProps,
          h('div', { className: sheetClass, 'data-sl-gacha-sheet': single ? 'single' : 'ten' },
            closeButton,
            h('div', { className: 'sl-seal-stage' },
              h('div', { className: 'sl-seal-glow', 'aria-hidden': 'true' }),
              h('button', {
                type: 'button',
                className: 'sl-seal-btn',
                'data-sl-action': 'pull-seal',
                'aria-label': '拆开这封信',
                onClick: openSeal,
              },
                h(SlImg, {
                  className: 'sl-seal-img',
                  src: slSealImgSrc(),
                  alt: '',
                  fallback: h('span', { className: 'sl-seal-fallback', 'aria-hidden': 'true' },
                    h('span', { className: 'sl-seal-flap' }),
                    h('span', { className: 'sl-seal-wax' }),
                  ),
                }),
                h('span', { className: 'sl-seal-hint' }, '轻点，拆开这封信'),
              ),
            ),
          ),
        );
      }

      const cardsNode = h('div', { className: 'sl-ritual-body' },
        h('div', { className: 'sl-seal-burst', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-gacha-head' },
          h('b', null, single ? '单抽' : '十连'),
          h('small', { className: 'sl-gacha-head-sub' }, done ? '全翻开了' : ('翻开 ' + revealedCount + ' / ' + cards.length)),
        ),
        h('div', { className: 'sl-flip-grid' + (single ? ' sl-flip-grid-single' : ' sl-flip-grid-ten') }, cards.map((card, i) => {
          const shown = !!(revealed && revealed[i]);
          const label = shown
            ? (card.name + '，' + card.kindLabel + '，' + card.rarity)
            : ('翻开第 ' + (i + 1) + ' 张卡');
          return h('button', {
            key: card.key,
            type: 'button',
            className: 'sl-flip-card ' + card.rarityClass + ' ' + card.kindClass
              + (shown ? ' sl-revealed' : ' sl-face-down') + (card.isNew ? ' sl-new' : ' sl-dup')
              + (single ? ' sl-flip-single' : ''),
            'data-sl-flip': String(i),
            'data-sl-revealed': shown ? '1' : '0',
            'data-sl-result': card.cardId,
            'data-sl-rarity': card.rarity,
            'data-sl-kind': card.kind,
            'aria-label': label,
            onClick: () => flip(i),
          },
            h('span', { className: 'sl-flip-inner' },
              h('span', { className: 'sl-flip-face sl-flip-back', 'aria-hidden': 'true' },
                h(SlImg, {
                  className: 'sl-cardback-img',
                  src: slCardBackSrc(),
                  alt: '',
                  fallback: h('span', { className: 'sl-cardback-fallback', 'aria-hidden': 'true' }),
                }),
              ),
              shown ? h('span', { className: 'sl-flip-face sl-flip-front' },
                h('span', { className: 'sl-gacha-art' },
                  h(SlImg, {
                    className: 'sl-gacha-img', src: card.image, alt: card.name,
                    fallback: h('span', { className: 'sl-gacha-emoji', 'aria-hidden': 'true' }, card.emoji),
                  }),
                  h('span', { className: 'sl-gacha-rar' }, card.rarity),
                  h('span', { className: 'sl-gacha-kind ' + card.kindClass }, card.kindLabel),
                  card.featured ? h('span', { className: 'sl-gacha-feat' }, '当期') : null,
                ),
                h('span', { className: 'sl-gacha-info' },
                  h('b', { className: 'sl-gacha-name' }, card.name),
                  single && card.sub ? h('small', { className: 'sl-gacha-sub' }, card.sub) : null,
                  single && card.line ? h('span', { className: 'sl-gacha-line' }, card.line) : null,
                  h('span', { className: 'sl-gacha-tags' },
                    h('span', { className: 'sl-gacha-tag ' + (card.isNew ? 'sl-new' : 'sl-dup') }, card.isNew ? 'NEW' : ('重复 → +' + card.dupStamps + ' 邮票')),
                  ),
                ),
              ) : null,
            ),
          );
        })),
        done ? null : h('div', { className: 'sl-ritual-tools' },
          h('button', {
            type: 'button',
            className: 'sl-btn sl-btn-soft sl-flip-all',
            'data-sl-action': 'pull-flip-all',
            onClick: flipAll,
          }, '全部翻开'),
        ),
        done ? h('div', { className: 'sl-gacha-sum sl-summary', 'data-sl-summary': '1' },
          h('div', { className: 'sl-gacha-sum-line' },
            h('span', { className: 'sl-gacha-gain', 'data-sl-gain': '1' }, '本次 +' + sum.gained + ' 邮票'),
            h('span', { className: 'sl-gacha-balance', 'data-sl-balance': '1' }, '邮票 ' + balance),
          ),
          h('div', { className: 'sl-gacha-sum-actions' },
            h('button', {
              type: 'button', className: 'sl-btn sl-btn-soft', 'data-sl-action': 'gacha-close', onClick: close,
            }, '收下'),
            h('button', {
              type: 'button',
              className: 'sl-btn sl-btn-main',
              'data-sl-action': 'pull-again',
              disabled: againBusy || !canAgain,
              onClick: again,
            }, againBusy ? '正在投递…' : '再抽一次'),
          ),
          !canAgain
            ? h('div', { className: 'sl-gacha-again-short', 'data-sl-again-short': '1' }, slPostShortText(rules))
            : null,
        ) : null,
      );

      return h('div', overlayProps,
        h('div', { className: sheetClass, 'data-sl-gacha-sheet': single ? 'single' : 'ten' },
          closeButton,
          cardsNode,
        ),
      );
    }

    function SlPostAlbum(props) {
      const p = props || {};
      const g = p.gacha || normalizeGacha(null);
      const rawFilter = slStr(p.filter).toUpperCase();
      const f = rawFilter === 'SSR' || rawFilter === 'SR' || rawFilter === 'R' ? rawFilter : 'ALL';
      const rawKind = slStr(p.kindFilter).toLowerCase();
      const k = rawKind === 'city' || rawKind === 'friend' || rawKind === 'object' ? rawKind : 'ALL';
      const cards = slGachaCards(g, f === 'ALL' ? '' : f, k === 'ALL' ? '' : k);
      const rarityCounts = slGachaFilterCounts(g);
      const kindCounts = slGachaKindCounts(g);
      const total = Array.isArray(g.catalog) ? g.catalog.length : 0;
      const ownedCount = Math.min(total, Math.max(0, Math.floor(slNum(g.ownedCount, 0))));
      const focusRaw = p.cardId ? g.catalog.find((c) => c && String(c.id) === String(p.cardId)) : null;
      const focus = focusRaw ? slGachaCardView(focusRaw, g.owned) : null;
      const close = () => p.onClose && p.onClose();
      const kindDefs = [['ALL', '全部'], ['city', '城市'], ['friend', '旅伴'], ['object', '纪念']];
      const rarityDefs = [['ALL', '全部'], ['SSR', 'SSR'], ['SR', 'SR'], ['R', 'R']];
      const kindCount = (key) => (key === 'ALL' ? kindCounts.all : kindCounts[key]);
      const rarityCount = (key) => (key === 'ALL' ? rarityCounts.all : rarityCounts[key]);
      return h('div', {
        className: 'sl-veil', 'data-sl-overlay': 'album', role: 'dialog', 'aria-label': '旅行邮册',
        onClick: (ev) => { if (ev.target === ev.currentTarget) close(); },
      },
        h('div', { className: 'sl-album-sheet' },
          h('button', { type: 'button', className: 'sl-veil-close', 'data-sl-action': 'post-album-close', 'aria-label': '合上邮册', onClick: close }, '×'),
          h('div', { className: 'sl-album-head' },
            h('b', { className: 'sl-album-sheet-title' }, '旅行邮册'),
            h('small', { className: 'sl-album-collected', 'data-sl-collected': '1' }, '已收集 ' + ownedCount + ' / ' + total),
          ),
          focus
            ? h('div', { className: 'sl-card-focus', 'data-sl-card-focus': focus.id, 'data-sl-kind': focus.kind },
                h('div', { className: 'sl-card-focus-art' + (focus.owned ? ' sl-owned' : ' sl-locked') },
                  h(SlImg, {
                    className: 'sl-card-focus-img', src: focus.image, alt: focus.name,
                    fallback: h('span', { className: 'sl-card-focus-emoji', 'aria-hidden': 'true' }, focus.emoji),
                  }),
                ),
                h('div', { className: 'sl-card-focus-info' },
                  h('div', { className: 'sl-card-focus-tags' },
                    h('span', { className: 'sl-card-focus-kind ' + focus.kindClass }, focus.kindLabel),
                    h('span', { className: 'sl-card-focus-rar ' + focus.rarityClass }, focus.rarity),
                  ),
                  h('b', { className: 'sl-card-focus-name' }, focus.name),
                  focus.sub ? h('small', { className: 'sl-card-focus-sub' }, focus.sub) : null,
                  h('p', { className: 'sl-card-focus-line' + (focus.owned ? '' : ' sl-muted') }, focus.owned ? (focus.line || '它把这一张留在了邮册里。') : '还没遇见'),
                  h('div', { className: 'sl-card-focus-foot' },
                    h('span', { className: 'sl-card-focus-times' }, focus.owned ? '获得 ×' + focus.times : '未获得'),
                    h('button', { type: 'button', className: 'sl-btn sl-btn-soft', 'data-sl-action': 'post-album-back', onClick: () => p.onBack && p.onBack() }, '← 回邮册'),
                  ),
                ),
              )
            : h(React.Fragment, null,
                h('div', { className: 'sl-album-filters', role: 'group', 'aria-label': '卡种筛选' },
                  h('span', { className: 'sl-filter-label' }, '卡种'),
                  kindDefs.map(([key, label]) => h('button', {
                    key,
                    type: 'button',
                    className: 'sl-filter' + (k === key ? ' sl-on' : ''),
                    'data-sl-kind-filter': key,
                    'aria-pressed': k === key ? 'true' : 'false',
                    onClick: () => p.onKindFilter && p.onKindFilter(key),
                  }, label + ' ' + kindCount(key))),
                ),
                h('div', { className: 'sl-album-filters', role: 'group', 'aria-label': '稀有度筛选' },
                  h('span', { className: 'sl-filter-label' }, '稀有度'),
                  rarityDefs.map(([key, label]) => h('button', {
                    key,
                    type: 'button',
                    className: 'sl-filter' + (f === key ? ' sl-on' : ''),
                    'data-sl-filter': key,
                    'aria-pressed': f === key ? 'true' : 'false',
                    onClick: () => p.onFilter && p.onFilter(key),
                  }, label + ' ' + rarityCount(key))),
                ),
                cards.length
                  ? h('div', { className: 'sl-album-grid', 'data-sl-album-grid': '1' }, cards.map((card) => h('button', {
                      key: card.id,
                      type: 'button',
                      className: 'sl-acard ' + card.rarityClass + ' ' + card.kindClass + (card.owned ? ' sl-owned' : ' sl-locked'),
                      'data-sl-card': card.id,
                      'data-sl-kind': card.kind,
                      'aria-label': card.name,
                      onClick: () => p.onCard && p.onCard(card.id),
                    },
                      h('span', { className: 'sl-acard-art' },
                        h(SlImg, {
                          className: 'sl-acard-img', src: card.image, alt: card.name,
                          fallback: h('span', { className: 'sl-acard-emoji', 'aria-hidden': 'true' }, card.emoji),
                        }),
                        h('span', { className: 'sl-acard-rar' }, card.rarity),
                        h('span', { className: 'sl-acard-kind ' + card.kindClass }, card.kindLabel),
                      ),
                      h('span', { className: 'sl-acard-name' }, card.name),
                      h('span', { className: 'sl-acard-times' }, card.owned ? '获得 ×' + card.times : '未获得'),
                    )))
                  : h('div', { className: 'sl-empty sl-album-empty', 'data-sl-album-empty': '1' },
                      h('div', { className: 'sl-empty-art', 'aria-hidden': 'true' }, '🔎'),
                      h('b', null, '这一格还没有卡'),
                      h('p', null, '换个筛选看看。'),
                    ),
              ),
        ),
      );
    }

    /* ───────────── 主组件 ───────────── */

    function AwayPanel({ st, act, setToast } = {}) {
      const stObj = st && typeof st === 'object' ? st : {};
      const actFn = typeof act === 'function' ? act : null;
      const toastFn = typeof setToast === 'function' ? setToast : null;
      const raw = stObj.secondLife && typeof stObj.secondLife === 'object' && !Array.isArray(stObj.secondLife) ? stObj.secondLife : null;

      const [tab, setTab] = React.useState('door');
      const [memId, setMemId] = React.useState('');
      const [postcardOpen, setPostcardOpen] = React.useState(false);
      const [mapSel, setMapSel] = React.useState('');
      const [flash, setFlash] = React.useState('');
      const [busyKey, setBusyKey] = React.useState('');
      const [shelfBusy, setShelfBusy] = React.useState('');
      // V4：小院世界（room/yard/train/city）、篮子浮层、舞台手账浮层、未读包裹
      const [worldPlace, setWorldPlace] = React.useState('room');
      const [basketOpen, setBasketOpen] = React.useState(false);
      const [overlayStoryId, setOverlayStoryId] = React.useState('');
      const [overlayStoryRet, setOverlayStoryRet] = React.useState(null);
      const [parcelBusy, setParcelBusy] = React.useState('');
      // V3.1：手账折叠 / 邮局规则折页 / 邮册筛选与单卡 / 抽卡结果与在途状态
      // V3.2：邮册卡种筛选、扩容卡池、拆信翻牌仪式（结果 nonce 重挂载）
      const [storyOpen, setStoryOpen] = React.useState(false);
      const [postRulesOpen, setPostRulesOpen] = React.useState(false);
      const [postAlbumOpen, setPostAlbumOpen] = React.useState(false);
      const [postAlbumFilter, setPostAlbumFilter] = React.useState('ALL');
      const [postAlbumKind, setPostAlbumKind] = React.useState('ALL');
      const [postCardId, setPostCardId] = React.useState('');
      const [gachaResult, setGachaResult] = React.useState(null);
      const [gachaBusy, setGachaBusy] = React.useState('');
      const flashTimer = React.useRef(0);
      const parcelBusyRef = React.useRef('');
      const voiceTried = React.useRef({});
      const gachaBusyRef = React.useRef('');
      const gachaSeq = React.useRef(0);

      React.useEffect(() => () => {
        if (flashTimer.current) {
          try { window.clearTimeout(flashTimer.current); } catch (err) { /* ignore */ }
          flashTimer.current = 0;
        }
      }, []);

      const sl = normalizeAway(raw);
      const basketView = slBasketView(sl);
      const postcard = sl.awayInfo && sl.awayInfo.postcard ? sl.awayInfo.postcard : null;
      const pendingRet = slPendingReturn(sl);
      const pendingCount = slPendingCount(sl);
      const worldMode = slWorldMode(sl);
      const worldPlaceEffective = worldMode === 'away'
        ? (postcard ? 'city' : 'train')
        : (worldPlace === 'yard' ? 'yard' : 'room');

      // 回到家/归来时默认回小屋；门热点只改 room/yard，不刷新数据。
      React.useEffect(() => {
        if (worldMode !== 'away') setWorldPlace('room');
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [worldMode]);

      const say = (text, opts) => {
        const msg = slStr(text).slice(0, 96);
        if (!msg) return;
        setFlash(msg);
        if (flashTimer.current) {
          try { window.clearTimeout(flashTimer.current); } catch (err) { /* ignore */ }
        }
        flashTimer.current = window.setTimeout(() => {
          flashTimer.current = 0;
          setFlash('');
        }, 2600);
        if (opts && opts.toast && toastFn) {
          try {
            toastFn(msg);
            window.setTimeout(() => { try { toastFn(''); } catch (err) { /* ignore */ } }, 2600);
          } catch (err) { /* ignore */ }
        }
      };

      const call = async (req) => {
        if (!req || !req.path || !actFn) return null;
        try {
          return await actFn(req.path, req.body);
        } catch (err) {
          return null;
        }
      };

      /** 每份归来本次挂载只静默试一次 voice；不计较结果，旧便条原样留着。 */
      const tryVoice = async (ret) => {
        const plan = slVoicePlan(ret, voiceTried.current);
        if (!plan) return;
        voiceTried.current[plan.body.id] = true;
        await call(plan);
      };

      const closePostOverlays = () => {
        setPostRulesOpen(false);
        setPostAlbumOpen(false);
        setPostAlbumFilter('ALL');
        setPostAlbumKind('ALL');
        setPostCardId('');
        setGachaResult(null);
      };

      const switchTab = (next) => {
        const id = slStr(next) || 'door';
        if (id === 'door') {
          setMemId('');
          setStoryOpen(false);
        } else if (id === 'memory') {
          setMemId('');
          setStoryOpen(false);
        }
        setPostcardOpen(false);
        setBasketOpen(false);
        setOverlayStoryId('');
        setOverlayStoryRet(null);
        closePostOverlays();
        setTab(id);
      };

      const closeStoryOverlay = () => {
        setOverlayStoryId('');
        setOverlayStoryRet(null);
        setStoryOpen(false);
      };

      const openBasket = () => {
        if (worldMode !== 'away') setBasketOpen(true);
      };

      const closeMemory = () => {
        setMemId('');
        setStoryOpen(false);
      };

      const toggleStory = () => setStoryOpen((v) => !v);

      const onOffering = async (item, inBasket) => {
        if (!item || item.key == null || busyKey) return;
        const key = String(item.key);
        if (!inBasket && basketView.full) {
          say('篮子满了，先拿一件下来吧。');
          return;
        }
        setBusyKey(key);
        const r = await call(slRequest(inBasket ? 'basket-remove' : 'basket-add', key));
        setBusyKey('');
        if (r && r.ok === false && r.reason === 'inflight') return;
        if (!r || r.ok === false) {
          const why = r && r.reason;
          say(why === 'away' ? '它不在家，门口先不放了。' : why === 'full' ? '篮子满了，先拿一件下来吧。' : '没连上，门口还是原来的样子。', { toast: true });
          return;
        }
        say(inBasket ? '拿回屋里了。' : '放到门口了。');
      };

      const onBasketItem = async (b) => {
        if (!b || b.key == null || busyKey) return;
        const key = String(b.key);
        setBusyKey(key);
        const r = await call(slRequest('basket-remove', key));
        setBusyKey('');
        if (r && r.ok === false && r.reason === 'inflight') return;
        if (!r || r.ok === false) {
          const why = r && r.reason;
          say(why === 'away' ? '它不在家，门口先不放了。' : '没连上，门口还是原来的样子。', { toast: true });
          return;
        }
        say('拿回屋里了。');
      };

      /**
       * V4 归来的包裹：点包裹 → 标 seen（/life/see，沿用旧逻辑）→ 在舞台上打开紧凑手账浮层。
       * 关闭浮层回场景；若还有未读，下一份包裹继续留在小屋门口。
       */
      const onOpenParcel = async (ret) => {
        if (!ret || ret.id == null || parcelBusyRef.current) return;
        const id = String(ret.id);
        parcelBusyRef.current = id;
        setParcelBusy(id);
        setStoryOpen(false); // 每次拆包先回到默认的紧凑手账
        const r = await call(slRequest('see', id));
        parcelBusyRef.current = '';
        setParcelBusy('');
        if (r && r.ok === false && r.reason === 'inflight') return;
        if (!r || r.ok === false) {
          say('没连上，这条先记着还没拆。', { toast: true });
          return;
        }
        const freshSl = r && r.secondLife && typeof r.secondLife === 'object' ? normalizeAway(r.secondLife) : null;
        const fresh = (freshSl && slFindReturn(freshSl, id)) || ret;
        setOverlayStoryId(id);
        setOverlayStoryRet(fresh);
        say('拆开了。东西都在这儿，慢慢看。');
        void tryVoice(fresh);
      };

      const onOpenMemory = (ret) => {
        if (!ret || ret.id == null) return;
        const id = String(ret.id);
        setMemId(id);
        setStoryOpen(false);
        const run = async () => {
          if (ret.seen !== false) return; // 已经看过的不重复 see；voice 只跟在 see 之后
          const r = await call(slRequest('see', id));
          if (!r || r.ok === false) {
            if (!(r && r.reason === 'inflight')) say('没连上，这条先记着还没拆。');
            return;
          }
          const freshSl = r && r.secondLife && typeof r.secondLife === 'object' ? normalizeAway(r.secondLife) : null;
          void tryVoice((freshSl && slFindReturn(freshSl, id)) || ret);
        };
        void run();
      };

      /** 邮局单抽 / 十连：只发 /life/gacha { count }；结果直接从返回快照 + pull 读。 */
      const onGacha = async (count) => {
        if (gachaBusy || gachaBusyRef.current) return;
        const n = Number(count) === 10 ? 10 : 1;
        const g = sl.gacha && sl.gacha.exists ? sl.gacha : normalizeGacha(null);
        const cost = n === 10 ? g.rules.costs.ten : g.rules.costs.single;
        if (g.stamps < cost) {
          say(slPostShortText(g.rules));
          return;
        }
        const req = slRequest('gacha', n);
        if (!req) return;
        gachaBusyRef.current = String(n);
        setGachaBusy(String(n));
        const r = await call(req);
        gachaBusyRef.current = '';
        setGachaBusy('');
        if (r && r.ok === false) {
          if (r.reason === 'inflight') return;
          if (r.reason === 'no-stamps') say(slPostShortText(g.rules), { toast: true });
          else say('邮局没开门，再试一次。', { toast: true });
          return;
        }
        if (!r) {
          say('没连上，邮票还在。', { toast: true });
          return;
        }
        if (!r.pull || !Array.isArray(r.pull.results) || !r.pull.results.length) {
          say('邮局这会儿没动静，邮票还在。', { toast: true });
          return;
        }
        const after = normalizeGacha(r.secondLife && typeof r.secondLife === 'object' ? r.secondLife.gacha : null);
        const catalog = after.catalog && after.catalog.length ? after.catalog : g.catalog;
        const cards = slGachaResultCards(r.pull, catalog);
        const stampsAfter = slNum(r.pull.stampsAfter, slNum(after.stamps, g.stamps));
        gachaSeq.current += 1;
        setPostAlbumOpen(false);
        setPostCardId('');
        setPostAlbumKind('ALL');
        setGachaResult({ nonce: gachaSeq.current, count: n, pull: r.pull, cards, stamps: stampsAfter });
      };

      const openPostAlbum = () => {
        setPostAlbumFilter('ALL');
        setPostAlbumKind('ALL');
        setPostCardId('');
        setPostAlbumOpen(true);
      };

      const closePostAlbum = () => {
        setPostAlbumOpen(false);
        setPostCardId('');
        setPostAlbumFilter('ALL');
        setPostAlbumKind('ALL');
      };

      const onShelf = async (k) => {
        if (!k || k.id == null || shelfBusy) return;
        const plan = slShelfPlan(sl, k.id);
        if (!plan.allowed) {
          say('架子最多摆六件，先收回一件吧。');
          return;
        }
        const id = String(k.id);
        setShelfBusy(id);
        const r = await call(slRequest('shelf', id));
        setShelfBusy('');
        if (r && r.ok === false && r.reason === 'inflight') return;
        if (!r || r.ok === false) {
          const why = r && r.reason;
          say(why === 'full' ? '架子最多摆六件，先收回一件吧。' : '没摆成，架子上还是原来的样子。', { toast: true });
          return;
        }
        say(plan.removing ? '收回抽屉里了。' : '摆到架子上了。');
      };

      const hintNode = h('div', { className: 'sl-hint' },
        h('span', { className: 'sl-hint-mark', 'aria-hidden': 'true' }, '✎'),
        h('span', null, SL_HINT),
      );

      if (!raw) {
        return h('div', { className: 'sl-root sl-root-empty', 'data-sl-scene': 'empty' },
          hintNode,
          h('div', { className: 'sl-empty' },
            h('div', { className: 'sl-empty-art', 'aria-hidden': 'true' }, '📖'),
            h('b', null, '手账还没翻开'),
            h('p', null, '等它把第一页写上来。'),
          ),
        );
      }

      const tabs = [
        { id: 'door', label: '门口', icon: '🏠' },
        { id: 'post', label: '邮局', icon: '📮' },
        { id: 'memory', label: '记忆', icon: '📷' },
        { id: 'map', label: '地图', icon: '🗺️' },
        { id: 'shelf', label: '物件架', icon: '🧸' },
      ];

      let bodyNode = null;
      if (tab === 'post') {
        bodyNode = h(SlPost, {
          gacha: sl.gacha,
          busy: gachaBusy,
          rulesOpen: postRulesOpen,
          onDraw: onGacha,
          onRules: () => setPostRulesOpen((v) => !v),
          onAlbum: openPostAlbum,
        });
      } else if (tab === 'memory') {
        bodyNode = h(SlAlbum, {
          sl,
          memId,
          storyOpen,
          onToggleStory: toggleStory,
          onOpen: onOpenMemory,
          onBack: closeMemory,
        });
      } else if (tab === 'map') {
        bodyNode = h(SlMap, { sl, mapSel, onSelect: (id) => setMapSel(String(id || '')) });
      } else if (tab === 'shelf') {
        bodyNode = h(SlShelf, { sl, shelfItems: slShelfItems(sl), shelfBusy, onShelf });
      } else {
        bodyNode = h(SlWorld, {
          sl,
          worldMode,
          place: worldPlaceEffective,
          pendingRet,
          postcard,
          parcelBusy: !!parcelBusy,
          onPlace: (next) => setWorldPlace(next === 'yard' ? 'yard' : 'room'),
          onMap: () => switchTab('map'),
          onMemory: () => switchTab('memory'),
          onPost: () => switchTab('post'),
          onBasket: openBasket,
          onPostcard: () => { if (postcard) setPostcardOpen(true); },
          onParcel: onOpenParcel,
        });
      }

      const worldStoryRet = overlayStoryId ? (slFindReturn(sl, overlayStoryId) || overlayStoryRet) : null;
      const storyVeil = worldStoryRet && tab === 'door'
        ? h('div', {
            className: 'sl-veil sl-story-veil',
            'data-sl-overlay': 'story',
            'data-sl-story-view': '1',
            role: 'dialog',
            'aria-label': '拆开的手账',
            onClick: (ev) => { if (ev.target === ev.currentTarget) closeStoryOverlay(); },
          },
            h('div', { className: 'sl-story-sheet' },
              h('button', {
                type: 'button', className: 'sl-veil-close', 'data-sl-action': 'story-close', 'aria-label': '合上手账',
                onClick: closeStoryOverlay,
              }, '×'),
              h(SlReturnStory, {
                ret: worldStoryRet,
                expanded: storyOpen,
                onToggle: toggleStory,
                onHome: closeStoryOverlay,
                homeLabel: '回小院',
                moreCount: Math.max(0, pendingCount - (worldStoryRet.seen === false ? 1 : 0)),
              }),
            ),
          )
        : null;
      const basketVeil = basketOpen && tab === 'door'
        ? h(SlBasketSheet, {
            sl,
            basketView,
            busyKey,
            onOffering,
            onBasketItem,
            onClose: () => setBasketOpen(false),
          })
        : null;

      const postcardVeil = postcardOpen && postcard && tab === 'door'
        ? h(SlPostcard, { postcard, onClose: () => setPostcardOpen(false) })
        : null;
      const gachaVeil = gachaResult
        ? h(SlGachaResult, {
            key: 'gacha-' + (gachaResult.nonce || 0),
            result: gachaResult,
            balance: sl.gacha && sl.gacha.exists ? sl.gacha.stamps : gachaResult.stamps,
            rules: sl.gacha && sl.gacha.rules ? sl.gacha.rules : slDefaultGachaRules(),
            againBusy: !!gachaBusy,
            onAgain: (count) => onGacha(count),
            onClose: () => setGachaResult(null),
          })
        : null;
      const albumVeil = postAlbumOpen && tab === 'post'
        ? h(SlPostAlbum, {
            gacha: sl.gacha,
            filter: postAlbumFilter,
            kindFilter: postAlbumKind,
            cardId: postCardId,
            onFilter: (key) => { setPostAlbumFilter(key); setPostCardId(''); },
            onKindFilter: (key) => { setPostAlbumKind(key); setPostCardId(''); },
            onCard: (id) => setPostCardId(id),
            onBack: () => setPostCardId(''),
            onClose: closePostAlbum,
          })
        : null;

      return h('div', {
        className: 'sl-root' + (tab === 'door' ? '' : ' sl-subpage'),
        'data-sl-scene': worldMode,
        'data-sl-page': tab,
      },
        // V4：门口就是世界舞台，不再放长提示横幅（提示交给鲨猪短句与场景标签）；
        // 记忆 / 地图 / 物件架 / 邮局各有自己的短标题。
        h('div', { className: 'sl-tabs', role: 'tablist', 'aria-label': '手账页' },
          tabs.map((t) => h('button', {
            key: t.id,
            type: 'button',
            role: 'tab',
            'aria-selected': tab === t.id ? 'true' : 'false',
            className: 'sl-tab' + (tab === t.id ? ' sl-on' : ''),
            'data-sl-tab': t.id,
            onClick: () => switchTab(t.id),
          },
            h('span', { className: 'sl-tab-ico', 'aria-hidden': 'true' }, t.icon),
            h('span', null, t.label),
          )),
        ),
        h('div', { className: 'sl-body' + (tab === 'door' ? ' sl-body-scene' : '') }, bodyNode),
        flash ? h('div', { className: 'sl-flash', role: 'status', 'aria-live': 'polite', 'data-sl-flash': '1' }, flash) : null,
        postcardVeil,
        storyVeil,
        basketVeil,
        gachaVeil,
        albumVeil,
      );
    }
