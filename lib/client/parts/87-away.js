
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
    const SL_HINT = '把想让它带上的东西放在门口。它什么时候走，由它决定。';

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
      return {
        id: r.id != null ? String(r.id) : '',
        at: slNum(r.at, 0),
        cityId: slStr(r.cityId),
        cityName,
        title: slStr(r.title).trim() || '这一趟',
        lines,
        note: slStr(r.note),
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
        slShelfItems,
        slShelfPlan,
        slShouldVoice,
        slVoicePlan,
        slVisitedPins,
        slRequest,
      };
    }

    /* ───────────── 小组件 ───────────── */

    /** 带兜底的图：破图/无 src 时渲染 fallback（emoji 或纸面占位），不显示裂图。 */
    function SlImg(props) {
      const p = props || {};
      const src = slStr(p.src).trim();
      const [badSrc, setBadSrc] = React.useState('');
      if (!src || badSrc === src) return p.fallback != null ? p.fallback : null;
      return h('img', {
        className: 'sl-img' + (p.className ? ' ' + p.className : ''),
        src,
        alt: slStr(p.alt),
        draggable: false,
        loading: p.eager ? 'eager' : 'lazy',
        onError: () => setBadSrc(src),
        style: p.style || undefined,
      });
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
            h('small', { className: 'sl-slot-hint' }, '最多两件'),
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
          h('span', { className: 'sl-offer-mark' }, inBasket ? '✓ 在门口' : (fullBlock ? '篮子满了' : '放门口')),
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
            h('small', null, '最多两件 · 点一下放进去，点一下拿回来'),
          ),
          bv.full ? h('span', { className: 'sl-door-badge' }, '满') : null,
        ),
        h('div', { className: 'sl-slots' }, slotNodes),
        h('div', { className: 'sl-door-tip' }, bv.full
          ? '篮子满了，最多两件。点篮子里的东西可以拿回来。'
          : '它还在家。门口可以放两件东西，带不带由它自己看。'),
        h('div', { className: 'sl-offer-head' },
          h('b', null, '可以放到门口的'),
          h('small', null, '它走的时候，会自己看看带不带'),
        ),
        offerNodes.length
          ? h('div', { className: 'sl-offers' }, offerNodes)
          : h('div', { className: 'sl-quiet' }, '门口还没有能放的东西。等厨房里有了吃的，或者它带回小物件，再来看看。'),
      );

      return h('div', { className: 'sl-scene sl-scene-home' },
        h(SlImg, { className: 'sl-scene-img', src: slSceneUrl('home'), alt: '', eager: true }),
        h('div', { className: 'sl-scene-veil', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-scene-inner' },
          h('div', { className: 'sl-scene-head' },
            h('div', { className: 'sl-titlecard' },
              h('div', { className: 'sl-kicker' }, '今天在家'),
              h('h2', { className: 'sl-title' }, '它在家'),
              h('p', { className: 'sl-sub' }, '门口的小篮子，最多放两件。它走的时候，会自己看看带不带。'),
            ),
            h('span', { className: 'sl-seal sl-seal-home', 'aria-hidden': 'true' }, '家'),
          ),
          h('div', { className: 'sl-scene-mid' }, notice),
          h('div', { className: 'sl-scene-foot' },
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
            h('p', { className: 'sl-env-cap' }, '它没说什么时候回来，只寄了这一张。'),
          )
        : h('div', { className: 'sl-quiet-card', 'data-sl-postcard-empty': '1' },
            h('div', { className: 'sl-env-ghost', 'aria-hidden': 'true' }, '✉'),
            h('b', null, '路上还没有信'),
            h('p', null, '它大概正忙着看别的。等它寄来，信封会出现在这里。'),
          );

      const foot = left.length
        ? h('div', { className: 'sl-away-left' },
            h('span', null, '门口还留着：'),
            left.map((b) => h('span', { key: slStr(b.key), className: 'sl-away-chip' }, slItemEmoji(b) + ' ' + (slStr(b.name) || '小东西'))),
          )
        : h('div', { className: 'sl-away-foot' }, '门没锁，灯给你留着。');

      return h('div', { className: 'sl-scene sl-scene-away' },
        h(SlImg, { className: 'sl-scene-img', src: slSceneUrl('away'), alt: '', eager: true }),
        h('div', { className: 'sl-scene-veil', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-scene-inner' },
          h('div', { className: 'sl-scene-head' },
            h('div', { className: 'sl-titlecard' },
              h('div', { className: 'sl-kicker' }, '它出门了'),
              h('h2', { className: 'sl-title' }, '它不在家'),
              h('p', { className: 'sl-sub' }, '它自己出门了。什么时候回来，它说了算。'),
              dayN > 0 ? h('span', { className: 'sl-daytag' }, '出门第 ' + dayN + ' 天') : null,
            ),
            h('span', { className: 'sl-seal sl-seal-away', 'aria-hidden': 'true' }, '信'),
          ),
          h('div', { className: 'sl-scene-mid' }, mid),
          h('div', { className: 'sl-scene-foot' }, foot),
        ),
      );
    }

    /* ───────────── 归来：包裹 / 拆开后的故事 ───────────── */

    function SlReturnStory(props) {
      const p = props || {};
      const v = slStoryParts(p.ret);
      const ps = slPhotoStyle(v.photo);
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

      const mainNode = h('div', { className: 'sl-story-main' },
        h('div', { className: 'sl-story-kicker' }, v.cityName ? '从' + v.cityName + '回来' : '这一趟'),
        h('h3', { className: 'sl-story-title' }, v.title),
        v.lines.length
          ? h('div', { className: 'sl-lines' }, v.lines.map((line, i) => h('p', { key: 'line-' + i, className: 'sl-line' }, line)))
          : null,
        h('div', { className: 'sl-note-paper' },
          h('span', { className: 'sl-tape sl-tape-side', 'aria-hidden': 'true' }),
          h('div', { className: 'sl-note-label' },
            h('b', null, '它写的便条'),
            v.noteSource === 'model' ? h('em', null, '它自己写的') : null,
          ),
          h('p', { className: 'sl-note-text' }, v.note || '它这次没写什么，只把东西带回来了。'),
        ),
      );

      const hasFoot = (p.moreCount || 0) > 0 || !!p.onHome || !!p.onBack;
      return h('div', { className: 'sl-story', 'data-sl-story': v.id || '1' },
        h('div', { className: 'sl-story-top' }, photoNode, mainNode),
        cards.length ? h('div', { className: 'sl-story-grid' }, cards) : null,
        hasFoot
          ? h('div', { className: 'sl-story-foot' },
              p.moreCount > 0 ? h('span', { className: 'sl-story-more' }, '还有 ' + p.moreCount + ' 份没拆。') : null,
              h('div', { className: 'sl-story-actions' },
                p.onBack ? h('button', { type: 'button', className: 'sl-btn sl-btn-soft', onClick: () => p.onBack() }, '← 回到相册') : null,
                p.onHome ? h('button', { type: 'button', className: 'sl-btn sl-btn-main', 'data-sl-action': 'home', onClick: () => p.onHome() }, '回门口看看') : null,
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
        ? h(SlReturnStory, { ret, onHome: p.onHome, moreCount: p.moreCount || 0 })
        : h('div', { className: 'sl-parcel', 'data-sl-parcel': '1' },
            h('div', { className: 'sl-parcel-box', 'aria-hidden': 'true' },
              h('span', { className: 'sl-parcel-box-mark' }, '回'),
              h('span', { className: 'sl-parcel-tag' }, '带回来'),
            ),
            h('div', { className: 'sl-parcel-info' },
              h('div', { className: 'sl-parcel-kicker' }, '它带回来的'),
              h('div', { className: 'sl-parcel-city' }, slPlaceTitle(v.cityName, v.title)),
              h('p', { className: 'sl-parcel-text' }, '东西已经替你收好了，都在这个包裹里。拆开看看，它这一趟遇见了什么。'),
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
          h('div', { className: 'sl-scene-head' },
            h('div', { className: 'sl-titlecard' },
              h('div', { className: 'sl-kicker' }, '它回来了'),
              h('h2', { className: 'sl-title' }, '它回来了'),
              h('p', { className: 'sl-sub' }, p.opened ? '包裹摊开了，东西一样一样摆出来。' : '门口放着一个包裹，还带着路上的潮气。'),
            ),
            h('span', { className: 'sl-seal sl-seal-return', 'aria-hidden': 'true' }, '回'),
          ),
          h('div', { className: 'sl-scene-mid' }, inner),
          h('div', { className: 'sl-scene-foot' }),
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
        className: 'sl-veil', role: 'dialog', 'aria-label': '途中寄来的明信片',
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
            h('div', { className: 'sl-page-titles' },
              h('h3', null, '记忆相册'),
              h('p', null, '这一页，是它带回来的。'),
            ),
          ),
          h(SlReturnStory, { ret: memRet, moreCount: 0 }),
        );
      }

      return h('div', { className: 'sl-page' },
        h('div', { className: 'sl-page-head' },
          h('h3', null, '记忆相册'),
          h('p', null, '它带回来的照片和故事，都贴在这本手账里。'),
        ),
        list.length
          ? h('div', { className: 'sl-album' }, list.map((r) => {
              const v = slStoryParts(r);
              const unseen = r && r.seen === false;
              return h('button', {
                key: v.id || 'return',
                type: 'button',
                className: 'sl-album-card' + (unseen ? ' sl-album-unseen' : ''),
                'data-sl-return': v.id,
                'aria-label': '翻开' + v.title,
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
                  h('b', { className: 'sl-album-title' }, v.title),
                  h('small', { className: 'sl-album-sub' }, [v.cityName, v.dateText].filter(Boolean).join(' · ') || '路上'),
                  h('span', { className: 'sl-album-note' }, v.note || v.lines[0] || ''),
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
        h('div', { className: 'sl-page-head' },
          h('h3', null, '它去过的地方'),
          h('p', null, '地图上只插它真的去过的图钉。'),
        ),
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
          visited.length ? h('p', { className: 'sl-map-note' }, '点图钉或名字，看看它去过几次。') : null,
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
        : h('span', { className: 'sl-shelf-empty' }, '架子还空着。摆一件它带回来的东西吧。');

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
        h('div', { className: 'sl-page-head' },
          h('h3', null, '物件架'),
          h('p', null, '它带回来的小东西，摆出来就是家里的样子。'),
        ),
        h('div', { className: 'sl-shelf', 'data-sl-shelf-board': '1' },
          h('div', { className: 'sl-shelf-board' }, board),
          h('div', { className: 'sl-shelf-ledge', 'aria-hidden': 'true' }),
        ),
        h('div', { className: 'sl-shelf-count' },
          h('span', null, '已经摆出来 ' + placed.length + ' 件'),
          h('small', null, '架子最多摆六件；点下面的按钮摆出或收回'),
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

    /* ───────────── 主组件 ───────────── */

    function AwayPanel({ st, act, setToast } = {}) {
      const stObj = st && typeof st === 'object' ? st : {};
      const actFn = typeof act === 'function' ? act : null;
      const toastFn = typeof setToast === 'function' ? setToast : null;
      const raw = stObj.secondLife && typeof stObj.secondLife === 'object' && !Array.isArray(stObj.secondLife) ? stObj.secondLife : null;

      const [tab, setTab] = React.useState('door');
      const [openedId, setOpenedId] = React.useState('');
      const [openingId, setOpeningId] = React.useState('');
      const [memId, setMemId] = React.useState('');
      const [postcardOpen, setPostcardOpen] = React.useState(false);
      const [mapSel, setMapSel] = React.useState('');
      const [flash, setFlash] = React.useState('');
      const [busyKey, setBusyKey] = React.useState('');
      const [shelfBusy, setShelfBusy] = React.useState('');
      const flashTimer = React.useRef(0);
      const openingRef = React.useRef('');
      const voiceTried = React.useRef({});

      React.useEffect(() => () => {
        if (flashTimer.current) {
          try { window.clearTimeout(flashTimer.current); } catch (err) { /* ignore */ }
          flashTimer.current = 0;
        }
      }, []);

      const sl = normalizeAway(raw);
      const basketView = slBasketView(sl);
      const scene = slSceneOf(sl, openedId || openingId);
      const postcard = sl.awayInfo && sl.awayInfo.postcard ? sl.awayInfo.postcard : null;
      const pendingCount = slPendingCount(sl);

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

      const switchTab = (next) => {
        const id = slStr(next) || 'door';
        if (id === 'door') {
          setOpenedId('');
          setOpeningId('');
          openingRef.current = '';
          setMemId('');
        } else if (id === 'memory') {
          setMemId('');
        }
        setPostcardOpen(false);
        setTab(id);
      };

      const goDoor = () => {
        setOpenedId('');
        setOpeningId('');
        openingRef.current = '';
        setMemId('');
        setPostcardOpen(false);
        setTab('door');
      };

      const onOffering = async (item, inBasket) => {
        if (!item || item.key == null || busyKey) return;
        const key = String(item.key);
        if (!inBasket && basketView.full) {
          say('篮子满了，最多放两件。先拿一件下来吧。');
          return;
        }
        setBusyKey(key);
        const r = await call(slRequest(inBasket ? 'basket-remove' : 'basket-add', key));
        setBusyKey('');
        if (r && r.ok === false && r.reason === 'inflight') return;
        if (!r || r.ok === false) {
          const why = r && r.reason;
          say(why === 'away' ? '它不在家，门口先不放了。' : why === 'full' ? '篮子满了，最多放两件。' : '没连上，门口还是原来的样子。', { toast: true });
          return;
        }
        say(inBasket ? '拿回屋里了。' : '放到门口了。它走的时候会自己看。');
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

      const onUnpack = async (ret) => {
        if (!ret || ret.id == null || openingRef.current) return;
        const id = String(ret.id);
        openingRef.current = id;
        setOpeningId(id);
        const r = await call(slRequest('see', id));
        openingRef.current = '';
        if (!r || r.ok === false) {
          setOpeningId('');
          say('没拆开，等会儿再试一次。', { toast: true });
          return;
        }
        const freshSl = r && r.secondLife && typeof r.secondLife === 'object' ? normalizeAway(r.secondLife) : null;
        const fresh = (freshSl && slFindReturn(freshSl, id)) || ret;
        setOpenedId(id);
        setOpeningId('');
        say('拆开了。东西都在这儿，慢慢看。');
        void tryVoice(fresh);
      };

      const onOpenMemory = (ret) => {
        if (!ret || ret.id == null) return;
        const id = String(ret.id);
        setMemId(id);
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
            h('p', null, '等它把第一页写上来，这里就会有门口的小篮子、途中的信，还有带回来的小东西。'),
          ),
        );
      }

      const tabs = [
        { id: 'door', label: '门口', icon: '🏠' },
        { id: 'memory', label: '记忆', icon: '📷' },
        { id: 'map', label: '地图', icon: '🗺️' },
        { id: 'shelf', label: '物件架', icon: '🧸' },
      ];

      let moreCount = 0;
      if (scene.key === 'return' && scene.ret) {
        if (scene.opened) moreCount = Math.max(0, pendingCount - (scene.ret.seen === false ? 1 : 0));
        else moreCount = Math.max(0, pendingCount - 1);
      }

      let bodyNode = null;
      if (tab === 'memory') {
        bodyNode = h(SlAlbum, { sl, memId, onOpen: onOpenMemory, onBack: () => setMemId('') });
      } else if (tab === 'map') {
        bodyNode = h(SlMap, { sl, mapSel, onSelect: (id) => setMapSel(String(id || '')) });
      } else if (tab === 'shelf') {
        bodyNode = h(SlShelf, { sl, shelfItems: slShelfItems(sl), shelfBusy, onShelf });
      } else if (scene.key === 'away') {
        bodyNode = h(SlAwayScene, { sl, postcard, onOpenPostcard: () => { if (postcard) setPostcardOpen(true); } });
      } else if (scene.key === 'return') {
        bodyNode = h(SlReturnScene, {
          sl,
          ret: scene.ret,
          opened: scene.opened,
          openingId,
          onUnpack,
          onHome: goDoor,
          moreCount,
        });
      } else {
        bodyNode = h(SlHomeScene, { sl, basketView, busyKey, onOffering, onBasketItem, onTab: switchTab });
      }

      const veilNode = postcardOpen && postcard && tab === 'door' && scene.key === 'away'
        ? h(SlPostcard, { postcard, onClose: () => setPostcardOpen(false) })
        : null;

      return h('div', {
        className: 'sl-root' + (tab === 'door' ? '' : ' sl-subpage'),
        'data-sl-scene': scene.key,
      },
        hintNode,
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
        veilNode,
      );
    }
