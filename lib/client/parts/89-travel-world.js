    /* ═══════════════ V5 · 鲨猪的慢日子：TravelWorld（89-travel-world.js） ═══════════════
     * 唯一旅行入口：一个会过日子的世界，不是页签/清单/表格。
     * 读 st.secondLife：status/awayInfo.postcard/latestReturn/returns/keepsakes/friends/
     * shelf/clovers/capsules/gacha(stamps + 旧卡)。写只走 act(path, body)。
     * 世界画面交给 88 的 WorldStage（scene/away/returning/newPostcard/postcards/clovers/charms/onHotspot）；
     * 本文件只做五类实物浮层：明信片正反、手账书、小生灵柜、扭蛋机、拆包 + 三叶草 + 环境声。
     * 没有页签、没有常显文字标签、没有清单/长说明。 */

    const TW_PC_CITIES = ['chengdu', 'kyoto', 'lisbon', 'istanbul', 'capetown', 'marrakech', 'mexicocity', 'newyork', 'lima', 'rio', 'melbourne', 'sydney', 'hobart', 'tunis', 'shanghai', 'tokyo', 'paris', 'asuncion', 'queenstown', 'reykjavik', 'berlin', 'budapest', 'perth', 'cairo'];

    // 40 只小生灵/小物：id/名字/稀有度/怪癖。后端 capsules.catalog 到位时以它为准，这里兜底。
    const TW_CHARM_ROWS = [
      ['cloud', '糖霜云', 'SSR', '在窗边下一场很小的雨'],
      ['moon_cat', '月光猫', 'SSR', '趴在窗台打盹'],
      ['crane', '纸鹤邮差', 'SSR', '叼着信飞去又飞回'],
      ['sun_lamp', '小太阳灯', 'SSR', '夜里把屋子烘得暖暖的'],
      ['dew', '露水精灵', 'SSR', '草叶上刚醒来的小绿芽'],
      ['star_snail', '星屑蜗牛', 'SSR', '壳上藏着一小片银河'],
      ['chime_ray', '风铃鳐', 'SSR', '游过时留下一串风铃'],
      ['tea_time', '时间茶壶', 'SSR', '壶嘴冒着慢吞吞的钟表蒸汽'],
      ['snore_pot', '打鼾茶壶', 'SR', '一边烧水一边打小呼噜'],
      ['salt', '海盐瓶', 'SR', '下雨天会结一小粒盐'],
      ['postmark', '邮戳印章', 'SR', '把今天轻轻盖在信上'],
      ['snowball', '雪球', 'SR', '住在冰箱里，偶尔滚出来'],
      ['music_box', '音乐盒', 'SR', '只肯唱半首旧曲子'],
      ['cactus', '小盆栽', 'SR', '不用浇水，也会好好长'],
      ['candle', '烛台', 'SR', '把影子照得很软很软'],
      ['magnifier', '放大镜', 'SR', '专门找掉在地上的小东西'],
      ['compass', '小罗盘', 'SR', '总是指向有茶香的地方'],
      ['pudding', '布丁', 'SR', '晃一下，就抖三下'],
      ['wind_chime', '风铃', 'SR', '有风的时候替屋子说话'],
      ['knit_spider', '织毛线的小蜘蛛', 'SR', '织毛线，也织一点网'],
      ['shell_radio', '贝壳收音机', 'SR', '贴着耳朵能听见海'],
      ['star_jar', '星星罐', 'SR', '装了一罐会打盹的星星'],
      ['ink', '墨水瓶', 'SR', '只吸夜色和一点点墨'],
      ['travel_pillow', '旅行枕', 'SR', '记得每一次出门的形状'],
      ['stamp', '小邮票', 'R', '边角有一点没撕齐'],
      ['paper_boat', '纸船', 'R', '在洗脸盆里绕过一小圈'],
      ['keyring', '钥匙圈', 'R', '替钥匙保管一个秘密'],
      ['badge', '小徽章', 'R', '别在旧外套上最合适'],
      ['shell', '贝壳', 'R', '贴着耳朵能听见很远的海'],
      ['button', '纽扣', 'R', '从某件大衣上掉下来的'],
      ['feather', '羽毛', 'R', '不知道是哪只鸟落下的'],
      ['pebble', '小石子', 'R', '圆圆的，适合放在口袋'],
      ['candy_wrap', '糖纸', 'R', '折一折，会亮亮的'],
      ['dried_flower', '干花', 'R', '颜色淡了，香味还在'],
      ['ticket', '车票', 'R', '终点站被磨得看不清了'],
      ['map_scrap', '地图碎片', 'R', '只够画到下一个转角'],
      ['bell', '小铃铛', 'R', '轻轻一碰，就想起放学'],
      ['cap', '瓶盖', 'R', '还留着一点点汽水味'],
      ['clothespin', '小木夹', 'R', '能夹住一张便条和半句话'],
      ['sticker', '贴纸', 'R', '贴在哪儿，哪儿就亮一点'],
    ];

    function twStr(v) {
      return v == null ? '' : String(v);
    }

    function twNum(v, fallback) {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    }

    function twList(v) {
      return Array.isArray(v) ? v : [];
    }

    function twArt(name) {
      return API + '/life/art/' + String(name).replace(/^\/+/, '');
    }

    function twCityPhoto(cityId) {
      const id = twStr(cityId).trim();
      return id ? API + '/travel/photo/' + encodeURIComponent(id) + '.jpg' : '';
    }

    function twPostcardSrc(cityId) {
      const id = twStr(cityId).trim();
      if (!id || TW_PC_CITIES.indexOf(id) < 0) return '';
      return twArt('postcard-' + id + '.jpg');
    }

    function twCharmSrc(id) {
      const key = twStr(id).trim();
      return key ? twArt('charm-' + key + '.png') : '';
    }

    function twSceneBg(scene) {
      if (scene === 'post') return API + '/life/art/post-v5.jpg';
      if (scene === 'garden') return API + '/travel/art/yard.jpg';
      return API + '/life/art/room-v5.jpg';
    }

    function twSceneFallbackBg(scene) {
      if (scene === 'post') return API + '/life/art/scene-post.jpg';
      if (scene === 'garden') return API + '/travel/art/yard.jpg';
      return API + '/life/art/scene-home.jpg';
    }

    function twDateText(at) {
      const ms = twNum(at, 0);
      if (!ms) return '';
      try {
        const d = new Date(ms);
        const m = d.getMonth() + 1;
        const day = d.getDate();
        return m + '月' + day + '日';
      } catch (err) { return ''; }
    }

    function twBuiltinCharms() {
      return TW_CHARM_ROWS.map((row, i) => ({
        id: row[0], name: row[1], rarity: row[2], quirk: row[3], image: twCharmSrc(row[0]), index: i,
      }));
    }

    function twRarityOrder(rarity) {
      if (rarity === 'SSR') return 0;
      if (rarity === 'SR') return 1;
      return 2;
    }

    function twRarityKey(r) {
      const v = twStr(r).toUpperCase();
      return v === 'SSR' || v === 'SR' ? v : 'R';
    }

    /** 读邮票：优先 capsules.stamps，缺省回退 gacha.stamps（V5 共享邮票）。 */
    function twStamps(raw) {
      const s = raw && typeof raw === 'object' ? raw : {};
      const caps = s.capsules && typeof s.capsules === 'object' ? s.capsules : {};
      if (caps.stamps != null && Number.isFinite(Number(caps.stamps))) return Math.max(0, Math.floor(Number(caps.stamps)));
      const g = s.gacha && typeof s.gacha === 'object' ? s.gacha : {};
      return Math.max(0, Math.floor(twNum(g.stamps, 0)));
    }

    /** 把 capsules 洗成 UI 形状；缺失时以 40 只兜底目录 + 空收藏展示（不崩）。 */
    function twNormalizeCapsules(raw) {
      const s = raw && typeof raw === 'object' ? raw : {};
      const c = s.capsules && typeof s.capsules === 'object' && !Array.isArray(s.capsules) ? s.capsules : {};
      const builtin = twBuiltinCharms();
      const byId = {};
      builtin.forEach((x) => { byId[x.id] = x; });
      const rawCatalog = twList(c.catalog);
      let catalog = [];
      if (rawCatalog.length) {
        catalog = rawCatalog.map((it, i) => {
          const id = twStr(it && (it.id || it.charmId || it.key)).trim();
          const base = byId[id] || {};
          return {
            id: id || ('charm-' + i),
            name: twStr(it && it.name) || base.name || id || '小生灵',
            rarity: twRarityKey(it && (it.rarity || base.rarity)),
            quirk: twStr(it && (it.quirk || it.quip || it.quirkText || it.habit || it.desc || it.line)) || base.quirk || '安安静静地待着',
            image: twStr(it && it.image) || twCharmSrc(id),
            featured: !!(it && it.featured),
            index: i,
          };
        });
      } else {
        catalog = builtin.slice();
      }
      // 后端只给了部分目录时，用内置 40 补齐，保证柜子始终有 40 项。
      if (catalog.length < 40) {
        const have = {};
        catalog.forEach((it) => { have[it.id] = true; });
        builtin.forEach((it) => { if (!have[it.id]) catalog.push(it); });
      }
      const ownedRaw = c.owned && typeof c.owned === 'object' && !Array.isArray(c.owned) ? c.owned : {};
      const owned = {};
      Object.keys(ownedRaw).forEach((k) => {
        const n = Math.max(0, Math.floor(twNum(ownedRaw[k], 0)));
        if (n > 0) owned[k] = n;
      });
      const ownedCount = Math.max(0, Math.floor(twNum(c.ownedCount, Object.keys(owned).length)));
      const featuredId = twStr(c.featuredId || (c.featured && c.featured.id)).trim();
      let featured = null;
      if (featuredId) featured = catalog.find((x) => x.id === featuredId) || null;
      if (!featured) {
        featured = catalog.find((x) => x.featured) || catalog.find((x) => x.rarity === 'SSR') || catalog[0] || null;
      }
      const rules = c.rules && typeof c.rules === 'object' ? c.rules : {};
      return {
        exists: !!Object.keys(c).length,
        catalog,
        owned,
        ownedCount,
        featuredId: featured ? featured.id : '',
        featured,
        pulls: Math.max(0, Math.floor(twNum(c.pulls, 0))),
        srPity: Math.max(0, Math.floor(twNum(c.srPity, 0))),
        ssrPity: Math.max(0, Math.floor(twNum(c.ssrPity, 0))),
        guaranteed: c.guaranteed === true,
        rules: Object.assign({}, rules, { beginnerSSR: twNum(rules.beginnerSSR, twNum(c.beginnerSSR, 10)) }),
        beginnerSSR: twNum(c.beginnerSSR, twNum(rules.beginnerSSR, 10)),
        stamps: twStamps(s),
        welcome: c.welcome === true,
      };
    }

    /**
     * 旧 gacha 卡（只取已拥有的 city:/friend:/object: 卡）。
     * V5.3 起不再有格状旧卡页：city: → 旧日明信片追加进册子；object: → 屋里旧物；friend: → 邮局旧识。
     * 只读 gacha.owned/catalog（缺 catalog 时从 id 前缀兜底），不碰 gacha 数据、不新增状态。
     */
    function twOwnedGachaCards(raw) {
      const s = raw && typeof raw === 'object' ? raw : {};
      const g = s.gacha && typeof s.gacha === 'object' ? s.gacha : {};
      const owned = g.owned && typeof g.owned === 'object' && !Array.isArray(g.owned) ? g.owned : {};
      const catalog = twList(g.catalog);
      const byId = {};
      catalog.forEach((c) => { if (c && c.id != null) byId[String(c.id)] = c; });
      const out = [];
      const seen = {};
      const push = (id, c) => {
        if (!id || seen[id]) return;
        const n = Math.max(0, Math.floor(twNum(owned[id], 0)));
        if (n <= 0) return;
        const cc = c || byId[id] || {};
        const m = /^(city|friend|object):(.+)$/.exec(id);
        if (!m) return;
        const kind = m[1];
        const cardKind = twStr(cc.kind);
        if (cardKind && cardKind !== kind) return;
        const key = m[2];
        const fallbackName = kind === 'city' ? key : key;
        const name = twStr(cc.name).trim() || fallbackName;
        seen[id] = true;
        out.push({
          id, kind, key,
          name,
          rarity: twRarityKey(cc.rarity),
          image: twStr(cc.image) || '',
          line: twStr(cc.line).trim(),
          sub: twStr(cc.sub).trim(),
          role: twStr(cc.role).trim() || twStr(cc.sub).trim(),
          count: n,
          cityId: kind === 'city' ? key : '',
        });
      };
      catalog.forEach((c) => { if (c && c.id != null) push(String(c.id), c); });
      Object.keys(owned).forEach((id) => push(String(id), byId[id]));
      return out;
    }

    /** return 列表（含 latestReturn），按 id 去重。 */
    function twReturnList(s) {
      const out = [];
      const seen = {};
      const push = (r) => {
        if (!r || typeof r !== 'object') return;
        const id = r.id != null ? String(r.id) : '';
        if (id && seen[id]) return;
        if (id) seen[id] = true;
        out.push(r);
      };
      twList(s && s.returns).forEach(push);
      if (s && s.latestReturn) push(s.latestReturn);
      return out;
    }

    /** 旧城卡（city: 前缀）→ 旧日明信片；追加到册子末尾，重游次数来自 returns 同城条数。 */
    function twOldCityPostcards(raw) {
      const s = raw && typeof raw === 'object' ? raw : {};
      const rets = twReturnList(s);
      return twOwnedGachaCards(s).filter((c) => c.kind === 'city' && c.cityId).map((c) => {
        const cityId = c.cityId;
        const cityName = c.name || cityId;
        const fact = c.line || ('它以前去过' + cityName + '。');
        const visits = rets.filter((r) => twStr(r.cityId).trim() === cityId);
        const latest = visits.slice().sort((a, b) => twNum(b.at, 0) - twNum(a.at, 0))[0] || null;
        return {
          key: 'old-' + c.id,
          id: 'old:' + c.id,
          source: 'old',
          oldCardId: c.id,
          rawId: c.id,
          cityId,
          cityName,
          title: '旧日 · ' + cityName,
          sentence: fact,
          lines: c.line ? [c.line] : [],
          note: fact,
          friend: null,
          guest: null,
          keepsake: null,
          change: '',
          promise: '',
          dateText: '旧日',
          isNew: false,
          seen: true,
          illustration: twPostcardSrc(cityId),
          photoSrc: twCityPhoto(cityId),
          oldImage: c.image || '',
          revisitCount: visits.length,
          revisitDateText: latest ? twDateText(latest.at) : '',
        };
      });
    }

    function twNormalizeFriend(f) {
      if (!f || typeof f !== 'object') return null;
      const name = twStr(f.name).trim();
      if (!name) return null;
      return { id: twStr(f.id), name, role: twStr(f.role), image: twStr(f.image), emoji: '🐾' };
    }

    function twNormalizeKeepsake(k) {
      if (!k || typeof k !== 'object') return null;
      const name = twStr(k.name).trim();
      if (!name && !k.id) return null;
      return {
        id: twStr(k.id), name: name || '小东西', fromCity: twStr(k.fromCity), note: twStr(k.note),
        image: twStr(k.image) || twArt('object-' + twStr(k.id) + '.jpg'),
        emoji: '🎁',
      };
    }

    /** 手账里的明信片页：来自 return 或 awayInfo.postcard；正反面所需字段一次备齐。 */
    function twPostcardFromReturn(r) {
      if (!r || typeof r !== 'object') return null;
      const rawId = r.id != null ? String(r.id) : '';
      if (!rawId) return null;
      const cityId = twStr(r.cityId).trim();
      const cityName = twStr(r.cityName).trim() || cityId || '远方';
      const lines = twList(r.lines).map((x) => twStr(x).trim()).filter(Boolean);
      const note = twStr(r.note).trim();
      const title0 = twStr(r.title).trim();
      const title = !title0 ? cityName : (title0.indexOf(cityName) >= 0 ? title0 : cityName + ' · ' + title0);
      const sentence = lines[0] || note || twStr(r.photo && r.photo.caption).trim() || '';
      return {
        key: 'ret-' + rawId,
        id: rawId,
        source: 'return',
        rawId,
        cityId,
        cityName,
        title,
        sentence,
        lines,
        note,
        friend: twNormalizeFriend(r.friend),
        guest: twNormalizeFriend(r.guest),
        keepsake: twNormalizeKeepsake(r.keepsake),
        change: r.change && twStr(r.change.text).trim() ? twStr(r.change.text).trim() : '',
        promise: r.promise && twStr(r.promise.text).trim() ? twStr(r.promise.text).trim() : '',
        dateText: twDateText(r.at),
        isNew: r.seen === false,
        seen: r.seen !== false,
        illustration: twPostcardSrc(cityId),
        photoSrc: twCityPhoto(cityId),
      };
    }

    function twPostcardFromAway(pc) {
      if (!pc || typeof pc !== 'object') return null;
      const rawId = pc.id != null ? String(pc.id) : '';
      const cityId = twStr(pc.cityId).trim();
      if (!rawId && !cityId) return null;
      const cityName = twStr(pc.cityName).trim() || cityId || '远方';
      const caption = twStr(pc.caption).trim();
      const text = twStr(pc.text).trim();
      const lines = text ? [text] : [];
      return {
        key: 'pc-' + (rawId || cityId),
        id: 'pc:' + (rawId || cityId),
        source: 'away',
        rawId,
        cityId,
        cityName,
        title: caption || cityName,
        sentence: caption || text || '',
        lines,
        note: text || caption,
        friend: null,
        guest: null,
        keepsake: null,
        change: '',
        promise: '',
        dateText: twDateText(pc.at),
        isNew: true,
        seen: false,
        illustration: twPostcardSrc(cityId),
        photoSrc: twCityPhoto(cityId),
      };
    }

    function twAllPostcards(sl) {
      const s = sl || {};
      const out = [];
      const seen = {};
      const pc = s.awayInfo && s.awayInfo.postcard ? twPostcardFromAway(s.awayInfo.postcard) : null;
      if (pc) { out.push(pc); seen[pc.id] = true; }
      const push = (r) => {
        const v = twPostcardFromReturn(r);
        if (!v || seen[v.id]) return;
        seen[v.id] = true;
        out.push(v);
      };
      twList(s.returns).forEach(push);
      if (s.latestReturn) push(s.latestReturn);
      // 旧日明信片：新明信片在前、旧城卡在后（同一本册子、普通 4 张/页）；旧城卡不重复/不丢。
      const oldCities = twOldCityPostcards(s);
      const oldCitySet = {};
      oldCities.forEach((o) => { oldCitySet[o.cityId] = true; });
      out.forEach((x) => { if (x.source === 'return' && oldCitySet[x.cityId]) x.revisit = true; });
      oldCities.forEach((o) => { if (!seen[o.id]) { seen[o.id] = true; out.push(o); } });
      return out;
    }

    /** object: 旧卡 → 屋里的旧物（最多 3 件展示，交给 88；不加入册子、不碰 keepsakes）。 */
    function twOldObjects(raw) {
      const s = raw && typeof raw === 'object' ? raw : {};
      return twOwnedGachaCards(s).filter((c) => c.kind === 'object').map((c) => ({
        id: c.id,
        oldCardId: c.id,
        name: c.name,
        image: c.image || twArt('object-' + c.key + '.jpg'),
        line: c.line || '一件旧物，安安静静留在屋里。',
      }));
    }

    /** friend: 旧卡 → 邮局旧识（结合 secondLife.friends 的 times；无旧友卡则不出现）。 */
    function twOldFriends(raw) {
      const s = raw && typeof raw === 'object' ? raw : {};
      const friends = twList(s.friends);
      return twOwnedGachaCards(s).filter((c) => c.kind === 'friend').map((c) => {
        const key = c.id.replace(/^friend:/, '');
        const match = friends.find((f) => f && (String(f.id) === c.id || String(f.id) === key || String(f.friendId || '') === c.id || String(f.friendId || '') === key))
          || friends.find((f) => f && twStr(f.name).trim() && twStr(f.name).trim() === c.name);
        return {
          id: c.id,
          oldCardId: c.id,
          name: c.name,
          role: c.sub || (match && twStr(match.role)) || '旧识',
          image: c.image || (match && twStr(match.image)) || '',
          line: c.line || '旧日认识的朋友。',
          times: match ? Math.max(1, Math.floor(twNum(match.times, 1))) : 1,
        };
      });
    }

    function twPendingReturn(sl) {
      const s = sl || {};
      for (const r of twList(s.returns)) { if (r && r.seen === false) return r; }
      if (s.latestReturn && s.latestReturn.seen === false) return s.latestReturn;
      return null;
    }

    function twPendingCount(sl) {
      const s = sl || {};
      let n = 0;
      twList(s.returns).forEach((r) => { if (r && r.seen === false) n += 1; });
      if (s.latestReturn && s.latestReturn.seen === false && !twList(s.returns).some((r) => r && String(r.id) === String(s.latestReturn.id))) n += 1;
      return Math.max(n, Math.max(0, Math.floor(twNum(s.unseenReturns, 0))));
    }

    /** 图：主图坏了换 fallback，再坏给 fallbackNode；不出现裂图。 */
    function TwImg(props) {
      const p = props || {};
      const candidates = [p.src, p.fallbackSrc].filter(Boolean);
      const [bad, setBad] = React.useState(0);
      React.useEffect(() => { setBad(0); }, [p.src, p.fallbackSrc]);
      const src = candidates[bad] || '';
      if (!src || bad >= candidates.length) return p.fallbackNode || null;
      return h('img', {
        className: p.className, src, alt: p.alt || '', draggable: false,
        loading: p.eager ? 'eager' : 'lazy',
        style: p.style,
        onError: () => setBad((n) => n + 1),
      });
    }

    /* ───────────── 明信片：正反面 + 3D 翻转 ───────────── */

    function TwPostcardFace(props) {
      const p = props || {};
      const pc = p.pc || {};
      const side = p.side === 'back' ? 'back' : 'front';
      const frontImage = h(TwImg, {
        className: 'tw-pc-art', src: pc.illustration || '', fallbackSrc: pc.photoSrc || '',
        alt: '', eager: true,
        fallbackNode: h('div', { className: 'tw-pc-art-fallback', 'aria-hidden': 'true' }, '✉'),
      });
      // 邮票：城市名首字 + 价格感的小齿孔纸；不依赖图片。
      const stampChar = twStr(pc.cityName).slice(0, 1) || '邮';
      const front = h('div', { className: 'tw-pc-face tw-pc-front', 'data-v5-face': 'front' },
        h('span', { className: 'tw-pc-tape', 'aria-hidden': 'true' }),
        frontImage,
        h('div', { className: 'tw-pc-front-body' },
          h('div', { className: 'tw-pc-city' }, pc.cityName || '远方'),
          h('p', { className: 'tw-pc-sentence' }, pc.sentence || '它从那边寄来一张明信片。'),
        ),
        h('div', { className: 'tw-pc-marks' },
          pc.source === 'old' ? h('span', { className: 'tw-pc-oldmark', 'data-v5-old-mark': '1' }, '旧日') : null,
          pc.source === 'old' && twNum(pc.revisitCount, 0) > 0 ? h('span', { className: 'tw-pc-revisit', 'data-v5-revisit-mark': String(pc.revisitCount) }, '重游 ×' + pc.revisitCount) : null,
          pc.source !== 'old' && pc.revisit ? h('span', { className: 'tw-pc-revisit tw-pc-revisit-new', 'data-v5-revisit-mark': 'new' }, '旧地重游') : null,
        ),
        h('span', { className: 'tw-pc-stamp', 'aria-hidden': 'true' }, h('i', null, stampChar), h('small', null, '邮')),
        h('span', { className: 'tw-pc-mark', 'aria-hidden': 'true' }, h('b', null, pc.cityName || '远方'), h('small', null, pc.dateText || '今日')),
      );
      const friendBits = [];
      if (pc.friend) friendBits.push(h('span', { key: 'f', className: 'tw-pc-chip', 'data-v5-friend': pc.friend.id || '1' }, '🐾 ' + pc.friend.name));
      if (pc.guest) friendBits.push(h('span', { key: 'g', className: 'tw-pc-chip', 'data-v5-guest': pc.guest.id || '1' }, '🐾 ' + pc.guest.name));
      if (pc.keepsake) friendBits.push(h('span', { key: 'k', className: 'tw-pc-chip', 'data-v5-keepsake': pc.keepsake.id || '1' }, '🎁 ' + pc.keepsake.name));
      const backLines = p.more
        ? (pc.lines.length ? pc.lines : (pc.note ? [pc.note] : []))
        : (pc.lines.slice(1).length ? pc.lines.slice(1) : []);
      const backFull = h('div', { className: 'tw-pc-face tw-pc-back', 'data-v5-face': 'back' },
        h('div', { className: 'tw-pc-back-head' },
          h('b', { className: 'tw-pc-back-title' }, pc.title || pc.cityName || '途中来信'),
          h('small', { className: 'tw-pc-back-date' }, pc.dateText || ''),
        ),
        h('p', { className: 'tw-pc-note' }, pc.note || pc.sentence || '背面是它随手写下的几句。'),
        backLines.length && pc.note
          ? h('div', { className: 'tw-pc-lines' }, backLines.map((line, i) => h('p', { key: i, className: 'tw-pc-line' }, line)))
          : null,
        friendBits.length ? h('div', { className: 'tw-pc-chips' }, friendBits) : null,
        (pc.source !== 'old' && (pc.source === 'away' || pc.lines.length <= 1))
          ? h('div', { className: 'tw-pc-back-away', 'data-v5-back-away': pc.source === 'away' ? '1' : '0' },
              h('span', { className: 'tw-pc-back-away-tag' }, pc.source === 'away' ? '在路上' : '寄自远方'),
              pc.dateText ? h('small', { className: 'tw-pc-back-away-date' }, pc.dateText) : null,
              h('i', { className: 'tw-pc-back-away-doodle', 'aria-hidden': 'true' }, pc.source === 'away' ? '✉' : '✿'),
            )
          : null,
        p.more ? h('div', { className: 'tw-pc-journal', 'data-v5-journal': '1' },
          pc.keepsake ? h('div', { className: 'tw-pc-journal-row' }, h('b', null, '带回来的小东西'), h('span', null, pc.keepsake.name + (pc.keepsake.note ? ' · ' + pc.keepsake.note : ''))) : null,
          pc.friend ? h('div', { className: 'tw-pc-journal-row' }, h('b', null, '路上认识的'), h('span', null, pc.friend.name + (pc.friend.role ? ' · ' + pc.friend.role : ''))) : null,
          pc.guest ? h('div', { className: 'tw-pc-journal-row' }, h('b', null, '同行的'), h('span', null, pc.guest.name + (pc.guest.role ? ' · ' + pc.guest.role : ''))) : null,
          pc.change ? h('div', { className: 'tw-pc-journal-row' }, h('b', null, '它的一点变化'), h('span', null, pc.change)) : null,
          pc.promise ? h('div', { className: 'tw-pc-journal-row' }, h('b', null, '它的小约定'), h('span', null, pc.promise)) : null,
        ) : null,
      );
      // 背面内容只在翻到背面后进入 DOM：未翻时看不到、读不到，也不会被当成「提前剧透」。
      const back = p.flipped ? backFull : h('div', { className: 'tw-pc-face tw-pc-back', 'data-v5-face': 'back' });
      return h('div', {
        className: 'tw-pc' + (p.flipped ? ' tw-pc-flipped' : '') + (pc.source === 'old' ? ' tw-pc-old' : ''),
        'data-v5-postcard': pc.id || '',
        'data-v5-pc-source': pc.source || '',
        'data-v5-old-postcard': pc.source === 'old' ? (pc.oldCardId || '1') : undefined,
        'data-v5-return-revisit': pc.source !== 'old' && pc.revisit ? '1' : undefined,
        'data-v5-revisit-date': pc.source === 'old' && twNum(pc.revisitCount, 0) > 0 && pc.revisitDateText ? pc.revisitDateText : undefined,
        'data-v5-side': side,
        'data-v5-flipped': p.flipped ? '1' : '0',
        tabIndex: 0, role: 'button',
        'aria-label': p.flipped ? '翻回正面' : '翻到背面',
        onClick: p.onFlip,
        onKeyDown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); if (p.onFlip) p.onFlip(); } },
      },
        h('div', { className: 'tw-pc-inner' }, front, back),
      );
    }

    /* ───────────── 手账：一本可以翻的书（新明信片 + 旧日明信片，普通 4 张/页） ───────────── */

    function TwBook(props) {
      const p = props || {};
      const pcs = twList(p.pcs);
      const spreadCount = Math.max(1, Math.ceil(pcs.length / 4));
      const total = spreadCount;
      const [page, setPage] = React.useState(() => Math.max(0, Math.min(total - 1, twNum(p.initialPage, 0))));
      const safePage = Math.max(0, Math.min(total - 1, page));
      const spread = pcs.slice(safePage * 4, safePage * 4 + 4);
      const firstNo = pcs.length ? safePage * 4 + 1 : 0;
      const lastNo = Math.min(pcs.length, safePage * 4 + 4);
      const hasOld = spread.some((pc) => pc && pc.source === 'old');
      const go = (n) => {
        const next = Math.max(0, Math.min(total - 1, n));
        setPage(next);
      };
      const onKey = (ev) => {
        if (!ev || !ev.key) return;
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); go(safePage - 1); }
        else if (ev.key === 'ArrowRight') { ev.preventDefault(); go(safePage + 1); }
        else if (ev.key === 'Escape') { ev.preventDefault(); if (p.onClose) p.onClose(); }
      };
      const stickers = twList(p.stickers);
      const cardNode = (pc, idx) => {
        const isOld = pc.source === 'old';
        const oldRevisit = isOld && twNum(pc.revisitCount, 0) > 0;
        const newRevisit = !isOld && !!pc.revisit;
        const marks = [];
        if (pc.friend) marks.push(h('span', { key: 'f', className: 'tw-bk-mark tw-bk-mark-friend', title: pc.friend.name }, '友'));
        if (pc.guest) marks.push(h('span', { key: 'g', className: 'tw-bk-mark tw-bk-mark-guest', title: pc.guest.name }, '伴'));
        if (pc.keepsake) marks.push(h('span', { key: 'k', className: 'tw-bk-mark tw-bk-mark-keep', title: pc.keepsake.name }, '物'));
        return h('button', {
          key: 'bk-' + (pc.id || idx) + '-' + (safePage * 4 + idx),
          type: 'button',
          className: 'tw-bk-card' + (pc.source === 'away' ? ' tw-bk-away' : '') + (pc.seen === false ? ' tw-bk-new' : '')
            + (isOld ? ' tw-bk-old' : '') + (newRevisit ? ' tw-bk-revisit-new' : ''),
          'data-v5-book-card': pc.id || '',
          'data-v5-old-postcard': isOld ? (pc.oldCardId || '') : undefined,
          'data-v5-revisit': oldRevisit ? String(pc.revisitCount) : (newRevisit ? 'new' : undefined),
          'data-v5-revisit-date': oldRevisit && pc.revisitDateText ? pc.revisitDateText : undefined,
          'aria-label': '拿起来看：' + (isOld ? '旧日 · ' : '') + (pc.cityName || '明信片'),
          title: isOld ? '旧日明信片 · 点一张，拿起来看' : '点一张，拿起来看',
          onClick: () => { if (p.onOpenPostcard) p.onOpenPostcard(pc, safePage); },
        },
          h('span', { className: 'tw-bk-tape', 'aria-hidden': 'true' }),
          h('span', { className: 'tw-bk-art' },
            h(TwImg, {
              className: 'tw-bk-img', src: pc.illustration || '', fallbackSrc: pc.photoSrc || '', alt: '',
              fallbackNode: h('span', { className: 'tw-bk-img-fb', 'aria-hidden': 'true' }, '邮'),
            }),
          ),
          h('span', { className: 'tw-bk-info' },
            h('b', { className: 'tw-bk-city' }, pc.cityName || '远方'),
            h('small', { className: 'tw-bk-date' }, pc.dateText || ''),
          ),
          h('span', { className: 'tw-bk-stamp', 'aria-hidden': 'true' }, (pc.cityName || '邮').slice(0, 1)),
          h('span', { className: 'tw-bk-line', 'aria-hidden': 'true' }, '（ ' + pc.cityName + ' 的 ' + (pc.dateText || '一页') + ' ）'),
          isOld ? h('span', { className: 'tw-bk-oldmark', 'data-v5-old-mark': '1' }, '旧日') : null,
          oldRevisit ? h('span', { className: 'tw-bk-revisit', 'data-v5-revisit-badge': String(pc.revisitCount) }, '重游 ×' + pc.revisitCount) : null,
          newRevisit ? h('span', { className: 'tw-bk-revisit tw-bk-revisit-new', 'data-v5-revisit-badge': 'new' }, '旧地重游') : null,
          marks.length ? h('span', { className: 'tw-bk-marks' }, marks) : null,
        );
      };
      const spreadNode = h('div', { className: 'tw-book-spread', 'data-v5-book-spread-grid': '1' },
        h('div', { className: 'tw-book-page tw-book-page-left' },
          spread.slice(0, 2).map((pc, i) => cardNode(pc, i)),
          spread.length === 0 ? h('div', { className: 'tw-book-empty-page' }, h('span', null, '这本明信片册还空着'), h('small', null, '等它从远方带第一张回来。')) : null,
          spread.length === 1 ? h('div', { className: 'tw-book-blank' }, h('span', { className: 'tw-book-blank-dot', 'aria-hidden': 'true' }), h('small', null, '这一页只贴了一张')) : null,
        ),
        h('div', { className: 'tw-book-gutter', 'aria-hidden': 'true' }),
        h('div', { className: 'tw-book-page tw-book-page-right' },
          spread.slice(2, 4).map((pc, i) => cardNode(pc, i + 2)),
          spread.length <= 2 && spread.length > 0 ? h('div', { className: 'tw-book-blank' }, h('span', { className: 'tw-book-blank-dot', 'aria-hidden': 'true' }), h('small', null, '剩下的位置，留给下一次')) : null,
        ),
      );
      return h('div', {
        className: 'tw-veil tw-book-veil', 'data-v5-overlay': 'book', role: 'dialog', 'aria-label': '桌上的手账 · 明信片册',
        'data-v5-book-page': String(safePage), 'data-v5-book-total': String(total),
        'data-v5-book-spread': String(safePage + 1),
        'data-v5-book-kind': 'spread',
        'data-v5-old-day': hasOld ? '1' : undefined,
        'data-v5-book-side': undefined,
        tabIndex: 0, onKeyDown: onKey,
        onClick: (ev) => { if (ev.target === ev.currentTarget && p.onClose) p.onClose(); },
      },
        h('div', { className: 'tw-book' },
          h('button', { type: 'button', className: 'tw-x', 'data-v5-action': 'close', 'aria-label': '合上手账', onClick: p.onClose }, '×'),
          h('div', { className: 'tw-book-head' },
            h('div', { className: 'tw-book-titles' },
              h('span', { className: 'tw-book-title' }, '它带回来的手账'),
              h('small', { className: 'tw-book-sub' }, '旅行明信片册 · 摊开的一页页，点一张拿起来看'),
            ),
            h('span', { className: 'tw-book-stamps', 'data-v5-book-stamps': '1' }, '邮票 ' + twNum(p.stamps, 0)),
          ),
          h('div', { className: 'tw-book-stage' }, spreadNode),
          h('div', { className: 'tw-book-foot' },
            h('button', { type: 'button', className: 'tw-book-nav', 'data-v5-action': 'book-prev', disabled: safePage <= 0, onClick: () => go(safePage - 1), 'aria-label': '上一页' }, '‹ 上一页'),
            h('span', { className: 'tw-book-count', 'data-v5-book-count': '1' }, (pcs.length ? '第 ' + firstNo + '–' + lastNo + ' 张 / 共 ' + pcs.length + ' 张' : '还没有明信片') + ' · ' + (safePage + 1) + ' / ' + total),
            h('button', { type: 'button', className: 'tw-book-nav', 'data-v5-action': 'book-next', disabled: safePage >= total - 1, onClick: () => go(safePage + 1), 'aria-label': '下一页' }, '下一页 ›'),
          ),
          h('div', { className: 'tw-book-hint', 'data-v5-book-hint': '1' }, hasOld ? '旧日 · 它以前去过的地方，重游会盖新戳；点一张，拿起来看' : '点一张，拿起来看；合上明信片会回到这一页。'),
          stickers.length ? h('div', { className: 'tw-book-stickers', 'data-v5-book-stickers': '1', 'aria-hidden': 'true' }, stickers.map((c) => h(TwImg, {
            key: c.id, className: 'tw-book-sticker', src: c.image, alt: '',
            fallbackNode: h('span', { className: 'tw-book-sticker-fb' }, c.name.slice(0, 1)),
          }))) : null,
        ),
      );
    }

    /* ───────────── 小生灵柜：40 只，三层木柜，不筛选 ───────────── */

    function TwCabinet(props) {
      const p = props || {};
      const caps = p.caps || {};
      const catalog = twList(caps.catalog);
      const owned = caps.owned || {};
      const [selId, setSelId] = React.useState(caps.featuredId || (catalog[0] && catalog[0].id) || '');
      const sel = catalog.find((c) => c.id === selId) || catalog[0] || null;
      const selN = sel ? twNum(owned[sel.id], 0) : 0;
      const shelves = [['SSR', '最上层 · 小生灵'], ['SR', '中间层 · 小物'], ['R', '下层 · 小贴纸']];
      return h('div', {
        className: 'tw-veil tw-cab-veil', 'data-v5-overlay': 'cabinet', role: 'dialog', 'aria-label': '小生灵柜',
        onClick: (ev) => { if (ev.target === ev.currentTarget && p.onClose) p.onClose(); },
      },
        h('div', { className: 'tw-cab' },
          h('button', { type: 'button', className: 'tw-x', 'data-v5-action': 'close', 'aria-label': '关上小生灵柜', onClick: p.onClose }, '×'),
          h('div', { className: 'tw-cab-head' },
            h('span', { className: 'tw-cab-title' }, '木质小生灵柜'),
            caps.featured ? h('span', { className: 'tw-cab-up', 'data-v5-up': caps.featured.id, title: caps.featured.quirk },
              h(TwImg, { className: 'tw-cab-up-img', src: caps.featured.image, alt: '', fallbackNode: h('span', null, '✦') }),
              h('span', null, '本期 UP · ' + caps.featured.name),
            ) : null,
          ),
          h('div', { className: 'tw-cab-body' },
            h('div', { className: 'tw-cab-shelves' }, shelves.map(([rar, label]) => {
              const items = catalog.filter((c) => c.rarity === rar).sort((a, b) => twNum(owned[b.id], 0) - twNum(owned[a.id], 0) || a.index - b.index);
              return h('div', { key: rar, className: 'tw-cab-shelf tw-cab-shelf-' + rar.toLowerCase(), 'data-v5-shelf': rar },
                h('div', { className: 'tw-cab-shelf-label' }, label),
                h('div', { className: 'tw-cab-items' }, items.map((c) => {
                  const n = twNum(owned[c.id], 0);
                  return h('button', {
                    key: c.id, type: 'button',
                    className: 'tw-charm' + (n > 0 ? ' tw-owned' : ' tw-locked') + (sel && sel.id === c.id ? ' tw-on' : ''),
                    'data-v5-charm': c.id, 'data-v5-rarity': c.rarity, 'data-v5-owned': n > 0 ? '1' : '0',
                    'aria-label': c.name + (n > 0 ? '，已拥有 ' + n + ' 只' : '，还没遇见'),
                    title: n > 0 ? c.name : '？',
                    onClick: () => setSelId(c.id),
                  },
                    h(TwImg, {
                      className: 'tw-charm-img', src: c.image, alt: '',
                      fallbackNode: h('span', { className: 'tw-charm-fb', 'aria-hidden': 'true' }, c.name.slice(0, 1)),
                    }),
                    h('span', { className: 'tw-charm-name' }, n > 0 ? c.name : '？？？'),
                    n > 1 ? h('em', { className: 'tw-charm-n' }, '×' + n) : null,
                  );
                })),
              );
            })),
            sel ? h('div', { className: 'tw-cab-view', 'data-v5-charm-view': sel.id, 'data-v5-rarity': sel.rarity },
              h('div', { className: 'tw-cab-view-art' + (selN > 0 ? ' tw-owned' : ' tw-locked') },
                h(TwImg, {
                  className: 'tw-cab-view-img', src: sel.image, alt: sel.name,
                  fallbackNode: h('span', { className: 'tw-cab-view-fb', 'aria-hidden': 'true' }, sel.name.slice(0, 1)),
                }),
              ),
              h('div', { className: 'tw-cab-view-info' },
                h('span', { className: 'tw-rarity tw-rarity-' + sel.rarity.toLowerCase() }, sel.rarity),
                h('b', { className: 'tw-cab-view-name' }, sel.name),
                h('p', { className: 'tw-cab-view-quirk' }, selN > 0 ? sel.quirk : '还没遇见。它藏在一颗扭蛋里。'),
                h('span', { className: 'tw-cab-view-own', 'data-v5-charm-owned': String(selN) }, selN > 0 ? '已拥有 ×' + selN : '未拥有'),
                selN > 0 && sel.id === caps.featuredId ? h('span', { className: 'tw-cab-view-up' }, '本期 UP') : null,
              ),
            ) : null,
          ),
        ),
      );
    }

    /* ───────────── 扭蛋机：投币 → 摇柄 → 胶囊 → 拧开 → 小生灵 ───────────── */

    function twResolveCharm(caps, raw) {
      const id = twStr(raw && (raw.charmId != null ? raw.charmId : (raw.cardId != null ? raw.cardId : (raw.id != null ? raw.id : raw.charm)))).trim();
      const cat = twList(caps && caps.catalog);
      const base = cat.find((c) => c.id === id) || twBuiltinCharms().find((c) => c.id === id) || null;
      const rarity = twRarityKey(raw && raw.rarity != null ? raw.rarity : (base && base.rarity));
      const name = (base && base.name) || twStr(raw && raw.name) || id || '小生灵';
      const quirk = (base && base.quirk) || twStr(raw && raw.quirk) || '安安静静地待着';
      return {
        id: id || 'charm',
        name, rarity, quirk,
        image: (base && base.image) || twCharmSrc(id),
        isNew: !!(raw && raw.isNew === true),
        dupStamps: Math.max(0, Math.floor(twNum(raw && raw.dupStamps, 0))),
        featured: !!(raw && raw.featured === true) || (!!caps && caps.featuredId === id),
      };
    }

    function TwCapsule(props) {
      const p = props || {};
      const actFn = typeof p.act === 'function' ? p.act : null;
      const caps = p.caps || twNormalizeCapsules(null);
      const stamps = twNum(p.stamps, caps.stamps);
      const [inserted, setInserted] = React.useState(0); // 已投入投币口的票币 0 / 1 / 10
      const [busy, setBusy] = React.useState(false);
      const busyRef = React.useRef(false);
      const [run, setRun] = React.useState(null); // {count, results, stampsAfter, gained, nonce}
      const [opened, setOpened] = React.useState({});
      const [short, setShort] = React.useState('');
      const [ticketOpen, setTicketOpen] = React.useState(false);
      const [crankTurns, setCrankTurns] = React.useState(0);
      const [crankDeg, setCrankDeg] = React.useState(0);
      const [drag, setDrag] = React.useState(null);
      const dragRef = React.useRef(null);       // {n,startX,startY,dx,dy,moved}
      const dragStartRef = React.useRef(null);
      const suppressClickRef = React.useRef(null);
      const slotRef = React.useRef(null);
      const seqRef = React.useRef(0);

      const allOpened = !!run && run.results.length > 0 && run.results.every((r, i) => opened[i] === true);
      const openedCount = run ? run.results.filter((r, i) => opened[i] === true).length : 0;
      const phase = busy ? 'rolling' : (run ? (allOpened ? 'done' : 'ready') : 'idle');
      const avail = run && run.stampsAfter != null ? run.stampsAfter : stamps;
      const againCost = run ? (run.count === 10 ? 10 : 1) : 1;
      const canAgain = avail >= againCost;
      const canCrank = !busy && (inserted > 0 ? avail >= inserted : (run && allOpened && canAgain));
      const crankHint = busy ? '摇着…' : (inserted > 0 ? '转一下' : (run && !allOpened ? '先开胶囊' : (run && allOpened ? (canAgain ? '再摇一次' : '邮票不够') : '先投币')));
      const featured = caps.featured || (caps.catalog && caps.catalog[0]) || null;
      const rules = caps.rules || {};
      const costs = rules.costs || {};
      const dup = rules.dupStamps || { R: 1, SR: 3, SSR: 10 };
      const rates = rules.rates || { SSR: 3, SR: 17, R: 80 };
      const srPity = twNum(rules.srPity, 10);
      const ssrPity = twNum(rules.ssrPity, 60);
      const beginner = twNum(rules.beginnerSSR, twNum(caps.beginnerSSR, 10));
      const pulls = caps.pulls;
      const pityLeft = Math.max(0, ssrPity - caps.ssrPity);
      const srLeft = Math.max(0, srPity - caps.srPity);
      const beginnerLeft = beginner > 0 ? Math.max(0, beginner - pulls) : 0;
      const shortMsg = '邮票不够，先去院子采一株三叶草，或等它带新的回来。';

      const close = () => { if (!busyRef.current && p.onClose) p.onClose(); };

      const insertCoin = (n) => {
        if (busyRef.current) return;
        const c = n === 10 ? 10 : 1;
        if (avail < c) {
          setShort(shortMsg);
          if (p.onSay) p.onSay(shortMsg);
          return;
        }
        // 投币只做物理投入：不请求、不扣票；旧托盘清空（已入账的收藏不会丢）。
        setInserted(c);
        setRun(null);
        setOpened({});
        setShort('');
      };

      const requestCapsules = async (count) => {
        if (busyRef.current) return;
        const n = count === 10 ? 10 : 1;
        if (avail < n) {
          setShort(shortMsg);
          return;
        }
        if (!actFn) { setShort('机器还没接上电，稍等一下。'); return; }
        busyRef.current = true;
        setBusy(true);
        setShort('');
        setCrankTurns((v) => v + 1);
        let res = null;
        try { res = await actFn('/life/capsule', { count: n }); } catch (err) { res = null; }
        busyRef.current = false;
        setBusy(false);
        if (res && res.ok === false && res.reason === 'inflight') return;
        if (!res || res.ok === false || !res.pull || !Array.isArray(res.pull.results) || !res.pull.results.length) {
          let msg = '机器卡了一下，邮票还在。';
          if (res && res.reason === 'no-stamps') msg = shortMsg;
          else if (!res) msg = '没连上，邮票还在。';
          setShort(msg);
          if (p.onSay) p.onSay(msg);
          // 没成功不扣票：已投的币保留在投币口，可以再摇一次。
          return;
        }
        const freshRaw = res && res.secondLife && typeof res.secondLife === 'object' ? res.secondLife : null;
        const freshCaps = freshRaw ? twNormalizeCapsules(freshRaw) : caps;
        const results = res.pull.results.map((raw) => twResolveCharm(freshCaps, raw));
        const fallbackGain = results.reduce((n2, r) => n2 + r.dupStamps, 0);
        seqRef.current += 1;
        setOpened({});
        setInserted(0);
        setRun({
          nonce: seqRef.current,
          count: n,
          results,
          gained: Math.max(0, Math.floor(twNum(res.pull.gained, fallbackGain))),
          stampsAfter: Math.max(0, Math.floor(twNum(res.pull.stampsAfter, twNum(freshRaw && freshRaw.gacha && freshRaw.gacha.stamps, stamps)))),
        });
        setShort('');
      };

      const onCrank = () => {
        if (busyRef.current) return;
        if (run && !allOpened) { setShort('先把托盘里的胶囊打开，再摇下一次。'); return; }
        const reqCount = inserted > 0 ? inserted : (run && allOpened ? run.count : 0);
        if (!reqCount) { setShort('先投一枚票币，再转一下摇柄。'); return; }
        const reqCost = reqCount === 10 ? 10 : 1;
        if (avail < reqCost) { setShort(shortMsg); return; }
        void requestCapsules(reqCount);
      };
      const onAgain = () => {
        if (busyRef.current || !run) return;
        if (avail < againCost) { setShort(shortMsg); return; }
        void requestCapsules(run.count);
      };
      const openOne = (i) => {
        if (busyRef.current || !run) return;
        if (opened[i] === true) return;
        const next = Object.assign({}, opened, { [i]: true });
        setOpened(next);
        if (run.results.every((r, j) => next[j] === true)) setShort('');
      };
      const openAll = () => {
        if (busyRef.current || !run) return;
        const next = {};
        run.results.forEach((r, i) => { next[i] = true; });
        setOpened(next);
        setShort('');
      };

      /* —— 摇柄：拖一下（累计 > 28px）或点一下 —— */
      const onHandleDown = (ev) => {
        if (!canCrank) return;
        dragRef.current = true;
        setCrankDeg(0);
        try {
          dragStartRef.current = { x: ev && ev.clientX != null ? ev.clientX : 0, y: ev && ev.clientY != null ? ev.clientY : 0 };
          if (ev && ev.currentTarget && ev.currentTarget.setPointerCapture && ev.pointerId != null) ev.currentTarget.setPointerCapture(ev.pointerId);
        } catch (err) { dragStartRef.current = { x: 0, y: 0 }; }
      };
      const onHandleMove = (ev) => {
        if (!dragRef.current || !dragStartRef.current) return;
        const dx = twNum(ev && ev.clientX, dragStartRef.current.x) - dragStartRef.current.x;
        const dy = twNum(ev && ev.clientY, dragStartRef.current.y) - dragStartRef.current.y;
        setCrankDeg(Math.round(Math.atan2(dy, dx) * 180 / Math.PI));
        if (Math.abs(dx) + Math.abs(dy) > 28) {
          dragRef.current = false;
          dragStartRef.current = null;
          setCrankDeg(360);
          onCrank();
        }
      };
      const onHandleUp = () => { dragRef.current = false; dragStartRef.current = null; if (!busyRef.current) setCrankDeg(0); };

      /* —— 票币：点 = 直接投；拖到投币口松手 = 投 —— */
      const onCoinDown = (n) => (ev) => {
        if (busyRef.current) return;
        const x = ev && ev.clientX != null ? ev.clientX : 0;
        const y = ev && ev.clientY != null ? ev.clientY : 0;
        dragStartRef.current = { x, y };
        dragRef.current = { n, startX: x, startY: y, dx: 0, dy: 0, moved: false };
        setDrag({ n, dx: 0, dy: 0, moved: false });
        try { if (ev && ev.currentTarget && ev.currentTarget.setPointerCapture && ev.pointerId != null) ev.currentTarget.setPointerCapture(ev.pointerId); } catch (err) { /* ignore */ }
      };
      const onCoinMove = (ev) => {
        const d = dragRef.current;
        if (!d) return;
        const x = ev && ev.clientX != null ? ev.clientX : d.startX;
        const y = ev && ev.clientY != null ? ev.clientY : d.startY;
        const dx = x - d.startX;
        const dy = y - d.startY;
        const moved = d.moved || (Math.abs(dx) + Math.abs(dy) > 8);
        dragRef.current = { n: d.n, startX: d.startX, startY: d.startY, dx, dy, moved };
        setDrag({ n: d.n, dx, dy, moved });
      };
      const onCoinUp = (ev) => {
        const d = dragRef.current;
        dragRef.current = null;
        setDrag(null);
        if (!d) return;
        if (!d.moved) return; // 没拖动：让 onClick 走「点币投入」
        suppressClickRef.current = { n: d.n, at: Date.now() };
        let hit = false;
        try {
          const t = ev && ev.target;
          if (t && typeof t.closest === 'function' && t.closest('[data-v5-slot]')) hit = true;
        } catch (err) { /* ignore */ }
        try {
          const slot = slotRef.current;
          if (!hit && slot && typeof slot.getBoundingClientRect === 'function' && ev && ev.clientX != null && ev.clientY != null) {
            const r = slot.getBoundingClientRect();
            hit = ev.clientX >= r.left - 34 && ev.clientX <= r.right + 34 && ev.clientY >= r.top - 34 && ev.clientY <= r.bottom + 34;
          } else if (!hit && !slot) {
            // 无 DOM 的测试环境：拖动即视为放入投币口
            hit = true;
          }
        } catch (err) { hit = true; }
        if (hit) insertCoin(d.n);
      };
      const onCoinClick = (n) => () => {
        const s = suppressClickRef.current;
        if (s && s.n === n && Date.now() - s.at < 800) { suppressClickRef.current = null; return; }
        insertCoin(n);
      };
      const onCoinCancel = () => { dragRef.current = null; setDrag(null); };

      const coinNode = (n, label, inner) => {
        const c = n === 10 ? 10 : 1;
        const off = busy || avail < c;
        const used = inserted === c;
        const dragging = drag && drag.n === n;
        // 注意：按钮不能带 tw-tender-roll 类，否则会和内部币卷 span 的 tw-tender-roll 撞类，
        // 把按钮压成 32px 高的 block，标签溢出去被面板底边裁掉（短视口 bug）。
        const cls = 'tw-tender'
          + (off ? ' tw-tender-off' : '') + (used ? ' tw-tender-used' : '')
          + (dragging ? (drag.moved ? ' tw-tender-dragging' : ' tw-tender-hold') : '');
        return h('button', {
          type: 'button', className: cls,
          'data-v5-action': n === 10 ? 'coin-10' : 'coin-1',
          'data-v5-tender': n === 10 ? '10' : '1',
          'data-v5-dragging': dragging && drag.moved ? '1' : '0',
          'data-v5-used': used ? '1' : '0',
          'aria-label': label, 'aria-disabled': off ? 'true' : 'false',
          style: dragging ? { transform: 'translate(' + drag.dx + 'px,' + drag.dy + 'px) rotate(' + (drag.moved ? '-5deg' : '0deg') + ') scale(1.08)' } : undefined,
          onPointerDown: onCoinDown(n), onPointerMove: onCoinMove, onPointerUp: onCoinUp, onPointerCancel: onCoinCancel,
          onClick: onCoinClick(n),
        }, inner, h('span', { className: 'tw-tender-label' }, label));
      };

      const tray = run ? h('div', { className: 'tw-gacha-tray tw-gacha-tray-on', 'data-v5-tray': '1' },
        h('div', { className: 'tw-gacha-tray-head' },
          h('span', null, run.count === 1 ? '木托盘里的小胶囊' : '木托盘里的 ' + run.results.length + ' 颗胶囊'),
          h('span', { className: 'tw-gacha-tray-count' }, '已开 ' + openedCount + ' / ' + run.results.length),
        ),
        h('div', { className: 'tw-gacha-caps' + (run.count === 10 ? ' tw-gacha-caps-ten' : '') },
          run.results.map((r, i) => {
            const isOpen = opened[i] === true;
            return h('button', {
              key: run.nonce + '-' + i,
              type: 'button',
              className: 'tw-gacha-cap' + (isOpen ? ' tw-gacha-open' : '') + ' tw-rar-' + r.rarity.toLowerCase(),
              'data-v5-capsule': String(i),
              'data-v5-opened': isOpen ? '1' : '0',
              'data-v5-charm-result': r.id,
              'data-v5-rarity': r.rarity,
              'data-v5-new': r.isNew ? '1' : '0',
              'data-v5-dup': String(r.dupStamps),
              'data-v5-featured': r.featured ? '1' : '0',
              'aria-label': isOpen ? r.name + '，' + r.rarity : '第 ' + (i + 1) + ' 颗胶囊，拧开',
              disabled: busy,
              onClick: () => openOne(i),
            },
              isOpen
                ? h('span', { className: 'tw-gacha-reveal' },
                    h(TwImg, {
                      className: 'tw-gacha-charm', src: r.image, alt: r.name,
                      fallbackNode: h('span', { className: 'tw-gacha-charm-fb', 'aria-hidden': 'true' }, r.name.slice(0, 1)),
                    }),
                    h('span', { className: 'tw-gacha-info' },
                      h('span', { className: 'tw-gacha-badges' },
                        h('em', { className: 'tw-rarity tw-rarity-' + r.rarity.toLowerCase() }, r.rarity),
                        r.featured ? h('em', { className: 'tw-gacha-up' }, '本期 UP') : null,
                        r.isNew ? h('em', { className: 'tw-gacha-new' }, 'NEW') : null,
                      ),
                      h('b', { className: 'tw-gacha-name' }, r.name),
                      h('small', { className: 'tw-gacha-quirk' }, r.quirk),
                      !r.isNew && r.dupStamps > 0 ? h('small', { className: 'tw-gacha-dup' }, '重复 → +' + r.dupStamps + ' 邮票') : null,
                    ),
                  )
                : h('span', { className: 'tw-gacha-closed' },
                    h('span', { className: 'tw-pill-shell', 'aria-hidden': 'true' }, h('i', null), h('i', null)),
                    h('span', { className: 'tw-gacha-tap' }, '点开'),
                  ),
            );
          }),
        ),
        h('div', { className: 'tw-gacha-tray-foot' },
          !allOpened ? h('button', { type: 'button', className: 'tw-gacha-openall', 'data-v5-action': 'open-all', onClick: openAll }, '全部打开') : null,
          allOpened ? h('span', { className: 'tw-gacha-gain', 'data-v5-gain': '1' }, run.gained > 0 ? '重复换回 ' + run.gained + ' 张邮票' : '都是新朋友，住进来啦') : null,
          allOpened ? h('button', { type: 'button', className: 'tw-gacha-again', 'data-v5-action': 'crank-again', disabled: busy || !canAgain, onClick: onAgain, title: canAgain ? '再摇一次' : '邮票不够' }, busy ? '摇着…' : '再摇一次') : null,
        ),
      ) : null;

      const upNode = !run ? h('div', { className: 'tw-gacha-up-card', 'data-v5-up': featured ? featured.id : '', 'data-v5-up-poster': '1' },
        h('span', { className: 'tw-gacha-up-pin', 'aria-hidden': 'true' }),
        featured ? h(TwImg, {
          className: 'tw-gacha-up-img', src: featured.image, alt: '',
          fallbackNode: h('span', { className: 'tw-gacha-up-fb' }, (featured.name || '灵').slice(0, 1)),
        }) : null,
        h('span', { className: 'tw-gacha-up-info' },
          h('small', { className: 'tw-gacha-up-kicker' }, '本期小海报'),
          h('b', null, featured ? featured.name : '小生灵'),
          featured ? h('span', { className: 'tw-gacha-up-quip' }, featured.quirk) : null,
        ),
      ) : null;

      const ticketNode = ticketOpen && !run ? h('div', { className: 'tw-ticket tw-ticket-slip', 'data-v5-ticket': '1' },
        h('div', { className: 'tw-ticket-row' }, h('b', null, '小生灵'), h('span', null, 'SSR ' + twNum(rates.SSR, 3) + '% · SR ' + twNum(rates.SR, 17) + '% · R ' + twNum(rates.R, 80) + '%')),
        h('div', { className: 'tw-ticket-row' }, h('b', null, '保底'), h('span', null, '连续 ' + srPity + ' 回没见 SR+，下一回必有 SR+；连续 ' + ssrPity + ' 回没见 SSR，下一回必有 SSR')),
        beginner > 0 ? h('div', { className: 'tw-ticket-row' }, h('b', null, '启程'), h('span', null, beginnerLeft > 0 ? '前 ' + beginner + ' 回内必见 SSR · 还差 ' + beginnerLeft + ' 回' : '前 ' + beginner + ' 回内必见 SSR · 已生效')) : null,
        h('div', { className: 'tw-ticket-row' }, h('b', null, '本期 UP'), h('span', null, (featured ? featured.name : '小生灵') + ' · 抽到 SSR 时一半机会是它；没遇上，下一次 SSR 必是它')),
        h('div', { className: 'tw-ticket-row' }, h('b', null, '重复'), h('span', null, '变成邮票：R +' + twNum(dup.R, 1) + ' · SR +' + twNum(dup.SR, 3) + ' · SSR +' + twNum(dup.SSR, 10))),
        h('div', { className: 'tw-ticket-row' }, h('b', null, '投币'), h('span', null, '一枚 ' + twNum(costs.single, 1) + ' 邮票 · 一小卷 ' + twNum(costs.ten, 10) + ' 邮票')),
        h('div', { className: 'tw-ticket-pity' },
          h('span', null, 'SR+ 保底 ' + Math.min(srPity, caps.srPity) + ' / ' + srPity),
          h('span', null, 'SSR 保底 ' + Math.min(ssrPity, caps.ssrPity) + ' / ' + ssrPity),
          caps.guaranteed ? h('span', { className: 'tw-ticket-g' }, '下只 SSR 必为当期') : null,
        ),
      ) : null;

      return h('div', {
        className: 'tw-veil tw-gacha-veil', 'data-v5-overlay': 'capsule', role: 'dialog', 'aria-label': '扭蛋机',
        'data-v5-phase': phase, 'data-v5-count': String(run ? run.count : inserted),
        'data-v5-stamps': String(avail), 'data-v5-opened-count': String(openedCount),
        'data-v5-ticket-open': ticketOpen ? '1' : '0',
        'data-v5-inserted': String(inserted),
        'data-v5-coin-drag': drag && drag.moved ? '1' : '0',
        'data-v5-drag-coin': drag ? String(drag.n) : '',
        onClick: (ev) => { if (ev.target === ev.currentTarget && !busyRef.current && p.onClose) p.onClose(); },
      },
        h('div', { className: 'tw-gacha' + (run ? ' tw-gacha-has-run' : '') + (busy ? ' tw-gacha-rolling' : '') },
          h('button', { type: 'button', className: 'tw-x', 'data-v5-action': 'close', 'aria-label': '离开扭蛋机', onClick: close }, '×'),
          h('div', { className: 'tw-gacha-head' },
            h('span', { className: 'tw-gacha-title' }, '慢吞吞扭蛋机'),
            h('span', { className: 'tw-gacha-jar', 'data-v5-jar': '1' }, h('i', { className: 'tw-jar-ico', 'aria-hidden': 'true' }, '邮'), h('b', null, String(avail)), h('small', null, '邮票')),
          ),
          h('div', { className: 'tw-gacha-world' + (run ? ' tw-has-run' : '') },
            h('div', { className: 'tw-gacha-left' },
              h('div', { className: 'tw-machine' + (busy ? ' tw-machine-rolling' : '') + (inserted ? ' tw-has-coin' : '') + (run ? ' tw-machine-small' : ''), 'data-v5-machine': '1' },
                h(TwImg, {
                  className: 'tw-machine-art', src: twArt('capsule-machine.png'), alt: '',
                  fallbackNode: h('div', { className: 'tw-machine-fb', 'aria-hidden': 'true' },
                    h('span', { className: 'tw-machine-dome' }, h('i', null), h('i', null), h('i', null)),
                    h('span', { className: 'tw-machine-body' }),
                    h('span', { className: 'tw-machine-tray' }),
                  ),
                }),
                h('span', { className: 'tw-machine-slot' + (inserted ? ' tw-slot-on' : ''), 'data-v5-slot': '1', ref: slotRef, 'aria-hidden': 'true' }, h('i', null)),
                inserted ? h('span', { className: 'tw-machine-inserted', 'data-v5-inserted-badge': '1' }, '已投 ' + inserted + ' 枚') : null,
                h('button', {
                  type: 'button', className: 'tw-crank' + (busy ? ' tw-crank-busy' : '') + (canCrank ? ' tw-crank-ready' : ''),
                  'data-v5-action': 'crank', 'data-v5-crank-turns': String(crankTurns), 'data-v5-crank-ready': canCrank ? '1' : '0',
                  'data-v5-crank-deg': String(crankDeg),
                  'aria-label': '转动扭蛋机摇柄', title: canCrank ? '拖一下，或点一下' : crankHint,
                  disabled: !canCrank,
                  onPointerDown: onHandleDown, onPointerMove: onHandleMove, onPointerUp: onHandleUp, onPointerCancel: onHandleUp,
                  onClick: onCrank,
                }, h('span', { className: 'tw-crank-rotor', 'aria-hidden': 'true', style: busy ? undefined : { transform: 'rotate(' + crankDeg + 'deg)' } }, h('span', { className: 'tw-crank-arm' }), h('span', { className: 'tw-crank-knob' }, h('i', null)))),
                h('span', { className: 'tw-crank-tag' + (canCrank ? ' tw-crank-tag-on' : ''), 'aria-hidden': 'true' }, crankHint),
                h('span', { className: 'tw-machine-chute', 'aria-hidden': 'true' }, h('i', null), h('i', null), h('i', null)),
              ),
              h('div', { className: 'tw-gacha-coins', 'data-v5-coin-tray': '1', role: 'group', 'aria-label': '票币盘：把票币拖到投币口，或直接点一下' },
                coinNode(1, '一枚', h('span', { className: 'tw-tender-coin', 'aria-hidden': 'true' }, h('i', null, '邮'))),
                coinNode(10, '一小卷 · 10 枚', h('span', { className: 'tw-tender-roll', 'aria-hidden': 'true' }, h('i', null), h('i', null), h('i', null), h('i', null, '邮'))),
              ),
            ),
            tray,
            upNode,
            !run ? h('button', { type: 'button', className: 'tw-ticket-tag' + (ticketOpen ? ' tw-ticket-tag-on' : ''), 'data-v5-action': 'ticket', 'aria-expanded': ticketOpen ? 'true' : 'false', 'aria-label': '小票与规则', onClick: () => setTicketOpen((v) => !v) }, ticketOpen ? '收起小票' : '小票 · 规则') : null,
            ticketNode,
          ),
          short ? h('div', { className: 'tw-gacha-short', 'data-v5-short': '1', role: 'status' }, short) : null,
        ),
      );
    }
    /* ───────────── 环境声：WebAudio 合成，无音频文件 ───────────── */

    function twCanAudio() {
      return typeof window !== 'undefined' && (typeof window.AudioContext === 'function' || typeof window.webkitAudioContext === 'function');
    }

    /**
     * 88 尚未到位时的极简可玩兜底（不是复制舞台）：场景底图 + 几个真实热点按钮 + 明信片/包裹/三叶草。
     * 真实构建（88 在作用域里）不会走到这里；它只保证任何时候打开旅行都有东西可点、能进浮层。
     */
    function TwFallbackStage(props) {
      const p = props || {};
      const scene = p.scene || 'room';
      const hs = [];
      const label = { door: '门', desk: '明信片册', shelf: '小生灵柜', rack: '明信片册', machine: '扭蛋机', gate: '院门', postbox: '邮筒', clover: '三叶草', parcel: '包裹', postcard: '明信片', diary: '日记本' };
      const add = (id, x, y, w, h) => hs.push({ id, x, y, w, h, label: label[id] || id });
      if (scene === 'room') { add('door', 5, 34, 9, 38); add('desk', 48, 62, 26, 14); add('shelf', 24, 38, 14, 28); add('diary', 20, 62, 8, 12); }
      else if (scene === 'garden') { add('door', 70, 50, 9, 20); add('gate', 32, 84, 16, 11); add('postbox', 84, 68, 9, 15); if (p.clovers > 0) add('clover', 9, 86, 13, 10); }
      else { add('door', 8, 52, 10, 28); add('machine', 74, 46, 14, 36); add('rack', 30, 48, 16, 20); }
      if (p.returning && scene === 'room') add('parcel', 62, 68, 13, 17);
      return h('div', {
        className: 'tw-stage-fallback tw-fb-stage', 'data-v5-stage-fallback': '1',
        'data-v5-world': '1', 'data-v5-scene': scene, 'data-v5-away': p.away ? '1' : '0',
        'data-v5-returning': p.returning ? '1' : '0', 'data-v5-new-postcard': p.newPostcard ? '1' : '0',
        'data-v5-clovers': String(twNum(p.clovers, 0)), 'data-v5-postcards': String(twList(p.postcards).length),
        'data-v5-charms': String(twList(p.charms).length),
        'data-v5-old-objects': String(twList(p.oldObjects).length), 'data-v5-old-friends': String(twList(p.oldFriends).length),
      },
        h(TwImg, {
          className: 'tw-stage-fallback-bg', src: twSceneBg(scene), fallbackSrc: twSceneFallbackBg(scene), eager: true, alt: '',
          fallbackNode: h('div', { className: 'tw-stage-fallback-color', 'aria-hidden': 'true' }, scene === 'post' ? '🏤' : scene === 'garden' ? '🌿' : '🏡'),
        }),
        p.away ? null : h('span', { className: 'tw-fb-pig', 'aria-hidden': 'true' }, '🐷'),
        (p.postcards || []).slice(0, 4).map((pc, i) => h('button', {
          key: 'fbwall-' + i, type: 'button',
          className: 'tw-fb-wall' + ((p.newPostcard && i === 0) || pc.seen === false ? ' tw-fb-new' : ''),
          'data-v5-hot': 'postcard', 'data-v5-wall-card': String(pc.id || pc.cityId || i), 'aria-label': '看明信片',
          style: { left: (64 - i * 13) + '%', top: (10 + (i % 2) * 13) + '%' },
          onClick: () => p.onHotspot && p.onHotspot('postcard'),
        }, h(TwImg, {
          className: 'tw-fb-wall-img', src: pc.image || twCityPhoto(pc.cityId), fallbackSrc: twPostcardSrc(pc.cityId) || twCityPhoto(pc.cityId), alt: '',
          fallbackNode: h('span', { className: 'tw-fb-wall-fb', 'aria-hidden': 'true' }, '✉'),
        }))),
        (p.charms || []).slice(0, 8).map((id, i) => h(TwImg, {
          key: 'fbch-' + id, className: 'tw-fb-charm', src: twCharmSrc(id), alt: '', style: { left: (26 + i * 7) + '%', top: (26 + (i % 2) * 8) + '%' },
          fallbackNode: null,
        })),
        scene === 'garden' && p.clovers > 0 ? h('span', { className: 'tw-fb-clovers', 'aria-hidden': 'true', style: { left: '8%' } }, '🍀'.repeat(Math.min(3, p.clovers))) : null,
        scene === 'room' ? (p.oldObjects || []).slice(0, 3).map((o, i) => h('button', {
          key: 'fboldobj-' + o.id, type: 'button', className: 'tw-fb-hot tw-fb-old',
          'data-v5-hot': 'old-object:' + o.id, 'data-v5-old-object': o.id, 'aria-label': '旧物：' + o.name, title: '旧物：' + o.name,
          style: { left: (8 + i * 8) + '%', bottom: '20%', width: '8%', height: '11%' },
          onClick: () => p.onHotspot && p.onHotspot('old-object:' + o.id),
        }, h('span', { className: 'tw-fb-tip' }, '旧物 · ' + o.name))) : null,
        scene === 'post' ? (p.oldFriends || []).map((o, i) => h('button', {
          key: 'fboldfr-' + o.id, type: 'button', className: 'tw-fb-hot tw-fb-old',
          'data-v5-hot': 'old-friend:' + o.id, 'data-v5-old-friend': o.id, 'aria-label': '旧识：' + o.name, title: '旧识：' + o.name,
          style: { left: (10 + i * 8) + '%', top: '30%', width: '8%', height: '12%' },
          onClick: () => p.onHotspot && p.onHotspot('old-friend:' + o.id),
        }, h('span', { className: 'tw-fb-tip' }, '旧识 · ' + o.name))) : null,
        hs.map((x) => h('button', {
          key: 'fbhot-' + x.id, type: 'button', className: 'tw-fb-hot',
          'data-v5-hot': x.id, 'aria-label': x.label, title: x.label,
          style: { left: x.x + '%', top: x.y + '%', width: x.w + '%', height: x.h + '%' },
          onClick: () => p.onHotspot && p.onHotspot(x.id),
        }, h('span', { className: 'tw-fb-tip' }, x.label))),
      );
    }

    /* ───────────── TravelWorld 主组件 ───────────── */

    function TravelWorld({ st, act, setToast } = {}) {
      const stObj = st && typeof st === 'object' ? st : {};
      const raw = stObj.secondLife && typeof stObj.secondLife === 'object' && !Array.isArray(stObj.secondLife) ? stObj.secondLife : null;
      const actFn = typeof act === 'function' ? act : null;
      const [scene, setScene] = React.useState('room');
      const [overlay, setOverlay] = React.useState(null);
      const [flash, setFlash] = React.useState('');
      const [parcelBusy, setParcelBusy] = React.useState(false);
      const [cloverBusy, setCloverBusy] = React.useState(false);
      const [leafTick, setLeafTick] = React.useState(0);
      const [soundOn, setSoundOn] = React.useState(() => {
        try { return typeof localStorage !== 'undefined' && localStorage.getItem('tw-sound') === '1'; } catch (err) { return false; }
      });
      const flashTimer = React.useRef(0);
      const parcelRef = React.useRef(false);
      const cloverRef = React.useRef(false);
      const audioRef = React.useRef(null);
      const rootRef = React.useRef(null);
      const wallPickRef = React.useRef('');

      const say = (text) => {
        const msg = twStr(text).slice(0, 60);
        if (!msg) return;
        setFlash(msg);
        if (flashTimer.current) { try { window.clearTimeout(flashTimer.current); } catch (err) { /* ignore */ } }
        flashTimer.current = window.setTimeout(() => { flashTimer.current = 0; setFlash(''); }, 2600);
      };

      // 环境声：仅用户点开小喇叭后启动；关闭时 stop 节点并 close context。
      const startAudio = () => {
        if (audioRef.current || !twCanAudio()) return;
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          const ctx = new AC();
          const master = ctx.createGain();
          master.gain.value = 0.028;
          master.connect(ctx.destination);
          const nodes = [];
          const mkOsc = (freq, gainV, type) => {
            const o = ctx.createOscillator();
            o.type = type || 'sine';
            o.frequency.value = freq;
            const g = ctx.createGain();
            g.gain.value = gainV;
            o.connect(g); g.connect(master); o.start();
            nodes.push(o, g);
          };
          mkOsc(92, 0.34, 'sine');
          mkOsc(138, 0.12, 'sine');
          mkOsc(184, 0.05, 'triangle');
          // 很轻的一层空气声：噪声 → 低通 → 极低增益
          const len = Math.floor(ctx.sampleRate * 1.2);
          const buf = ctx.createBuffer(1, len, ctx.sampleRate);
          const data = buf.getChannelData(0);
          for (let i = 0; i < len; i += 1) data[i] = (Math.sin(i * 12.9898) * 0.5 + Math.sin(i * 4.1414) * 0.5) * 0.35;
          const src = ctx.createBufferSource();
          src.buffer = buf; src.loop = true;
          const filt = ctx.createBiquadFilter();
          filt.type = 'lowpass'; filt.frequency.value = 420;
          const ng = ctx.createGain(); ng.gain.value = 0.1;
          src.connect(filt); filt.connect(ng); ng.connect(master); src.start();
          nodes.push(src, filt, ng);
          // 极慢的呼吸 LFO
          const lfo = ctx.createOscillator();
          lfo.frequency.value = 0.06;
          const lg = ctx.createGain(); lg.gain.value = 0.008;
          lfo.connect(lg); lg.connect(master.gain); lfo.start();
          nodes.push(lfo, lg);
          audioRef.current = { ctx, master, nodes };
          if (ctx.state === 'suspended' && typeof ctx.resume === 'function') { try { ctx.resume(); } catch (err) { /* ignore */ } }
        } catch (err) { audioRef.current = null; }
      };
      const stopAudio = () => {
        const a = audioRef.current;
        audioRef.current = null;
        if (!a) return;
        try { a.nodes.forEach((n) => { try { if (n.stop) n.stop(); } catch (e1) { /* ignore */ } try { if (n.disconnect) n.disconnect(); } catch (e2) { /* ignore */ } }); } catch (err) { /* ignore */ }
        try { if (a.master) a.master.disconnect(); } catch (err) { /* ignore */ }
        try { if (a.ctx && a.ctx.close) a.ctx.close(); } catch (err) { /* ignore */ }
      };
      const toggleSound = () => {
        const next = !soundOn;
        setSoundOn(next);
        try { if (typeof localStorage !== 'undefined') localStorage.setItem('tw-sound', next ? '1' : '0'); } catch (err) { /* ignore */ }
        if (next) startAudio(); else stopAudio();
      };
      const ensureAudio = () => {
        if (!soundOn) return;
        if (!audioRef.current) startAudio();
        else if (audioRef.current.ctx && audioRef.current.ctx.state === 'suspended') {
          try { audioRef.current.ctx.resume(); } catch (err) { /* ignore */ }
        }
      };

      React.useEffect(() => () => {
        if (flashTimer.current) { try { window.clearTimeout(flashTimer.current); } catch (err) { /* ignore */ } }
        stopAudio();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);

      // Esc：关闭最上层浮层（书页内另有方向键）。
      React.useEffect(() => {
        const onKey = (ev) => {
          if (!ev || ev.key !== 'Escape') return;
          if (overlay && overlay.type === 'postcard' && overlay.fromBook) setOverlay({ type: 'book', initialPage: twNum(overlay.bookPage, 0) });
          else if (overlay && overlay.type !== 'capsule') setOverlay(null);
        };
        if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('keydown', onKey);
        return () => { if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('keydown', onKey); };
      }, [overlay]);

      const away = !!(raw && (raw.status === 'away' || raw.away === true));
      const pendingRet = raw ? twPendingReturn(raw) : null;
      const pendingCount = raw ? twPendingCount(raw) : 0;
      const returning = !away && pendingCount > 0;
      const awayPc = raw && raw.awayInfo && raw.awayInfo.postcard ? twPostcardFromAway(raw.awayInfo.postcard) : null;
      const newPostcard = !!awayPc;
      const allPcs = raw ? twAllPostcards(raw) : [];
      // 墙上只钉新明信片（归来的 / 途中）；旧日明信片只在手账册子里，不占墙。
      const wallPcs = allPcs.filter((pc) => pc && pc.source !== 'old').slice(0, 5);
      const caps = twNormalizeCapsules(raw);
      const stamps = twStamps(raw);
      const oldObjects = raw ? twOldObjects(raw) : [];
      const oldFriends = raw ? twOldFriends(raw) : [];
      const cloverCount = raw ? Math.max(0, Math.min(3, Math.floor(twNum(raw.clovers, 0)))) : 0;
      const ownedCharms = caps.catalog.filter((c) => twNum(caps.owned[c.id], 0) > 0);
      const roomCharms = ownedCharms.filter((c) => c.rarity === 'SSR' || c.rarity === 'SR').map((c) => ({
        id: c.id, name: c.name, rarity: c.rarity, quirk: c.quirk, image: c.image,
        owned: twNum(caps.owned[c.id], 0), featured: c.id === caps.featuredId,
      }));
      const stickers = ownedCharms.filter((c) => c.rarity === 'R').map((c) => ({ id: c.id, name: c.name, image: c.image }));

      const closeOverlay = () => { setOverlay(null); };
      // 从册页拿起来的明信片：合上后回原册页；其它来源（墙卡/包裹/途中卡）直接回场景。
      const closePostcardOverlay = () => {
        if (overlay && overlay.type === 'postcard' && overlay.fromBook) {
          setOverlay({ type: 'book', initialPage: twNum(overlay.bookPage, 0) });
          return;
        }
        setOverlay(null);
      };
      const openPc = (pc, extra) => {
        if (!pc) return;
        ensureAudio();
        setOverlay(Object.assign({ type: 'postcard', pc }, extra || {}));
      };

      const switchScene = (next) => {
        const to = next === 'garden' || next === 'post' ? next : 'room';
        ensureAudio();
        if (to === scene) return;
        setOverlay(null);
        setScene(to);
      };

      const onHotspot = (id) => {
        const hot = twStr(id);
        ensureAudio();
        if (hot === 'door') {
          if (scene === 'room') switchScene('garden');
          else switchScene(scene === 'post' ? 'garden' : 'room');
          return;
        }
        if (hot === 'gate' || hot === 'postbox') {
          if (scene === 'garden' || scene === 'post') switchScene('post');
          return;
        }
        if (hot === 'machine') {
          if (scene === 'post') setOverlay({ type: 'capsule' });
          return;
        }
        if (hot === 'desk' || hot === 'rack') {
          setOverlay({ type: 'book', initialPage: 0 });
          return;
        }
        if (hot === 'diary') {
          // 床边/床头柜的日记本（88 的 room hotspot）；书桌仍是明信片册，两个本子不同。
          if (scene === 'room') setOverlay({ type: 'diary' });
          return;
        }
        if (hot.indexOf('old-object:') === 0) {
          const key = hot.slice('old-object:'.length);
          const item = oldObjects.find((o) => String(o.id) === key || String(o.oldCardId) === key || String(o.id).replace(/^object:/, '') === key);
          if (item) setOverlay({ type: 'old-object', item });
          return;
        }
        if (hot.indexOf('old-friend:') === 0) {
          const key = hot.slice('old-friend:'.length);
          const item = oldFriends.find((o) => String(o.id) === key || String(o.oldCardId) === key || String(o.id).replace(/^friend:/, '') === key);
          if (item) setOverlay({ type: 'old-friend', item });
          return;
        }
        if (hot === 'shelf') {
          setOverlay({ type: 'cabinet' });
          return;
        }
        if (hot === 'postcard') {
          // 88 的墙卡统一回调 'postcard'；真实点击时由根节点的 capture 读 data-v5-wall-card，
          // 这样点任意一张旧卡都能近看它（键盘/无 event 时退回最新一张）。
          const pickId = wallPickRef.current;
          wallPickRef.current = '';
          const picked = pickId ? allPcs.find((x) => String(x.id) === String(pickId)) : null;
          const latest = pendingRet ? twPostcardFromReturn(pendingRet) : null;
          const pick = picked || latest || allPcs[0] || null;
          if (pick) openPc(pick); else say('还没有收到明信片。');
          return;
        }
        if (hot === 'clover') {
          pickClover();
          return;
        }
        if (hot === 'parcel') {
          takeParcel();
          return;
        }
        // window / radio / pond / tree / pigeon 由 WorldStage 自己演；这里不抢。
      };

      const takeParcel = async () => {
        if (parcelRef.current || !pendingRet || !raw) return;
        const id = pendingRet.id != null ? String(pendingRet.id) : '';
        if (!id) return;
        const snap = twPostcardFromReturn(pendingRet);
        parcelRef.current = true;
        setParcelBusy(true);
        let r = null;
        try { r = actFn ? await actFn('/life/see', { id }) : null; } catch (err) { r = null; }
        parcelRef.current = false;
        setParcelBusy(false);
        if (r && r.ok === false && r.reason === 'inflight') return;
        if (!r || r.ok === false) {
          say('没拆开，等会儿再试。');
          return;
        }
        setOverlay({ type: 'postcard', pc: snap, fromParcel: true });
      };

      const pickClover = async () => {
        if (cloverRef.current) return;
        if (cloverCount <= 0) {
          say('今天刚采完，等它再长。');
          return;
        }
        cloverRef.current = true;
        setCloverBusy(true);
        let r = null;
        try { r = actFn ? await actFn('/life/clover', {}) : null; } catch (err) { r = null; }
        cloverRef.current = false;
        setCloverBusy(false);
        if (r && r.ok === false && r.reason === 'inflight') return;
        if (!r || r.ok === false) {
          const why = r && r.reason;
          say(why === 'no-clover' || why === 'none' || why === 'empty' ? '今天刚采完，等它再长。' : '没连上，三叶草还在。');
          return;
        }
        setLeafTick((n) => n + 1);
        say('三叶草 +1 邮票，收好啦。');
      };

      const soundBtn = h('button', {
        type: 'button', className: 'tw-sound' + (soundOn ? ' tw-on' : ''),
        'data-v5-action': 'sound', 'data-v5-sound-btn': soundOn ? 'on' : 'off',
        'aria-label': soundOn ? '关掉环境声' : '打开环境声', 'aria-pressed': soundOn ? 'true' : 'false',
        title: soundOn ? '关掉环境声' : '打开环境声',
        onClick: toggleSound,
      }, soundOn ? '🔊' : '🔈');

      const stageProps = {
        scene,
        away,
        returning,
        newPostcard,
        postcards: wallPcs.map((pc) => ({
          id: pc.id,
          image: pc.illustration || pc.photoSrc || '',
          title: pc.title,
          cityName: pc.cityName,
          cityId: pc.cityId,
          seen: pc.seen,
        })),
        clovers: cloverCount,
        charms: roomCharms.map((c) => c.id),
        oldObjects,
        oldFriends,
        onHotspot,
        paused: !!overlay || parcelBusy || cloverBusy,
      };
      // 88 在同一个 build 作用域里时由它接管全部舞台；任何原因缺位时，TwFallbackStage 保证还能进门/开书/开柜/进扭蛋机。
      const stageNode = typeof WorldStage === 'function' ? h(WorldStage, stageProps) : h(TwFallbackStage, stageProps);

      let overlayNode = null;
      if (overlay && overlay.type === 'postcard') {
        let pc = overlay.pc || null;
        if (!pc && overlay.id) pc = allPcs.find((x) => x.id === overlay.id) || null;
        if (!pc && overlay.id) pc = wallPcs.concat(allPcs).find((x) => x.id === overlay.id) || null;
        if (pc) overlayNode = h(TwPostcardModal, {
          key: 'pc-' + (pc.id || ''),
          pc,
          fromParcel: !!overlay.fromParcel,
          fromBook: !!overlay.fromBook,
          bookPage: twNum(overlay.bookPage, 0),
          onClose: closePostcardOverlay,
        });
      } else if (overlay && overlay.type === 'book') {
        overlayNode = h(TwBook, {
          key: 'book-' + twNum(overlay.initialPage, 0),
          pcs: allPcs, stamps, stickers,
          initialPage: twNum(overlay.initialPage, 0),
          onClose: closeOverlay,
          onOpenPostcard: (pc, page) => { if (pc) setOverlay({ type: 'postcard', pc, fromBook: true, bookPage: page }); },
        });
      } else if (overlay && overlay.type === 'cabinet') {
        overlayNode = h(TwCabinet, { caps, onClose: closeOverlay });
      } else if (overlay && overlay.type === 'capsule') {
        overlayNode = h(TwCapsule, { caps, stamps, act: actFn, onClose: closeOverlay, onSay: say });
      } else if (overlay && overlay.type === 'diary') {
        // V5.2：日记本 overlay（89a 的 TwDiaryBook；内层复用 82 DiaryPage，不离开旅行面板）。
        overlayNode = h(TwDiaryBook, { st: st, onClose: closeOverlay });
      } else if (overlay && overlay.type === 'old-object') {
        overlayNode = h(TwOldMemory, { key: 'old-object-' + ((overlay.item && overlay.item.id) || ''), kind: 'object', item: overlay.item, onClose: closeOverlay });
      } else if (overlay && overlay.type === 'old-friend') {
        overlayNode = h(TwOldMemory, { key: 'old-friend-' + ((overlay.item && overlay.item.id) || ''), kind: 'friend', item: overlay.item, onClose: closeOverlay });
      }

      // 浮层挂到「旅行面板 .spg」里，而不是 document.body：
      //  - .tw-veil 是 position:fixed，仍能脱离 500px 面板的裁剪、全屏居中（面板入场动画结束后无 transform）；
      //  - DSH 的 panelOutside 在 document 捕获阶段监听 mousedown：target 不在 .spg 内就会关掉整个旅行面板。
      //    挂到 body 时，用户在明信片/手账/扭蛋机里任意一次按下都会把面板一起关掉（V5 真机 bug）。
      // 找不到 .spg（单测/极简环境）则内联，行为相同。
      let overlayMount = overlayNode;
      let portalFn = null;
      let portalHost = null;
      try {
        if (typeof createPortal === 'function') portalFn = createPortal;
        else if (typeof ReactDOM !== 'undefined' && ReactDOM && typeof ReactDOM.createPortal === 'function') portalFn = ReactDOM.createPortal;
        if (typeof document !== 'undefined') {
          portalHost = document.querySelector('.spg.spg-travelpanel') || document.querySelector('.spg') || null;
        }
      } catch (err) { portalFn = null; portalHost = null; }
      if (overlayNode && portalFn && portalHost) {
        try { overlayMount = portalFn(overlayNode, portalHost); } catch (err) { overlayMount = overlayNode; }
      }

      return h('div', {
        ref: rootRef,
        onClickCapture: (ev) => {
          try {
            const t = ev && ev.target;
            const el = t && typeof t.closest === 'function' ? t.closest('[data-v5-wall-card]') : null;
            if (el && el.dataset) wallPickRef.current = el.dataset.v5WallCard || '';
          } catch (err) { /* 非 DOM 环境忽略 */ }
        },
        className: 'tw-root tw-scene-' + scene + (overlay ? ' tw-has-overlay' : ''),
        'data-v5-shell': '1',
        'data-v5-shell-scene': scene,
        'data-v5-shell-away': away ? '1' : '0',
        'data-v5-shell-returning': returning ? '1' : '0',
        'data-v5-shell-new-postcard': newPostcard ? '1' : '0',
        'data-v5-shell-stamps': String(stamps),
        'data-v5-shell-clovers': String(cloverCount),
        'data-v5-sound': soundOn ? 'on' : 'off',
        'data-v5-open': overlay ? overlay.type : undefined,
        'data-v5-parcel-busy': parcelBusy ? '1' : '0',
      },
        h('div', { className: 'tw-corner' }, soundBtn),
        h('div', {
          className: 'tw-stage-wrap tw-stage-' + scene, key: scene,
          'data-v5-stage': scene, 'data-v5-stage-key': scene,
        }, stageNode),
        leafTick > 0 ? h('span', { key: 'leaf-' + leafTick, className: 'tw-leaf-fly', 'data-v5-leaf': String(leafTick), 'aria-hidden': 'true' }, '🍀') : null,
        flash ? h('div', { className: 'tw-say', 'data-v5-say': '1', role: 'status', 'aria-live': 'polite' }, flash) : null,
        overlayMount,
      );
    }

    /** 单张明信片近景：正面 → 翻到背面 → 可展手账；包裹拆出时带纪念物小条。 */
    function TwPostcardModal(props) {
      const p = props || {};
      const pc = p.pc || {};
      const [flipped, setFlipped] = React.useState(false);
      const [more, setMore] = React.useState(false);
      React.useEffect(() => { setFlipped(false); setMore(false); }, [pc.id]);
      const ks = pc.keepsake;
      const isOldPc = pc.source === 'old';
      return h('div', {
        className: 'tw-veil tw-postcard-veil', 'data-v5-overlay': 'postcard', role: 'dialog',
        'aria-label': '一张明信片', 'data-v5-pc-modal': pc.id || '',
        'data-v5-parcel': p.fromParcel ? '1' : '0',
        'data-v5-pc-from-book': p.fromBook ? '1' : '0',
        onClick: (ev) => { if (ev.target === ev.currentTarget && p.onClose) p.onClose(); },
      },
        h('div', { className: 'tw-pc-modal' + (p.fromParcel ? ' tw-pc-from-parcel' : '') },
          h('button', { type: 'button', className: 'tw-x', 'data-v5-action': 'close', 'aria-label': '合上明信片', onClick: p.onClose }, '×'),
          p.fromParcel ? h('div', { className: 'tw-unseal', 'data-v5-unseal': '1', 'aria-hidden': 'true' }, h('span', null, '拆开包裹'), h('i', null, '✂')) : null,
          h(TwPostcardFace, { key: (pc.id || '') + ':' + (flipped ? 'b' : 'f'), pc, flipped, side: flipped ? 'back' : 'front', more, onFlip: () => setFlipped((v) => !v) }),
          p.fromParcel && ks ? h('div', { className: 'tw-keepsake-pop', 'data-v5-keepsake-pop': '1' },
            h('small', null, '这次带回来的'),
            h('span', { className: 'tw-keepsake-pop-ico', 'aria-hidden': 'true' }, '🎁'),
            h('b', null, ks.name),
            ks.note ? h('em', null, ks.note) : null,
          ) : null,
          h('div', { className: 'tw-pc-actions' },
            h('button', { type: 'button', className: 'tw-pc-btn', 'data-v5-action': 'postcard-flip', onClick: () => setFlipped((v) => !v) }, flipped ? '翻回正面' : '翻到背面看看'),
            flipped && !isOldPc ? h('button', { type: 'button', className: 'tw-pc-btn tw-pc-btn-soft', 'data-v5-action': 'postcard-more', 'aria-expanded': more ? 'true' : 'false', onClick: () => setMore((v) => !v) }, more ? '收起小记' : '展开这趟小记') : null,
          ),
          h('div', { className: 'tw-pc-hint' }, isOldPc
            ? (flipped ? '背面是旧日留下的一句话 · 合上回明信片册' : '旧日的一张明信片 · 从明信片册拿起来看的')
            : (flipped
              ? (p.fromBook ? '背面是它随手写的便条 · 合上回明信片册' : '背面是它随手写的便条')
              : (p.fromBook ? '正面是这次寄回来的画 · 从明信片册拿起来看的' : '正面是这次寄回来的画'))),
        ),
      );
    }
