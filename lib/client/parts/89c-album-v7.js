    /* ═══════════════════════════════════════════════════════════════════════════
     * V7 · 明信片册（89c-album-v7.js）
     *    「桌上摊开的旧旅行册 + 世界集邮折页」
     *
     * 由 89 的 overlay book 以 `TwAlbumBookV7` 挂载；props 与旧 TwBook 相同：
     *   pcs, album, stamps, stickers, atlas, initialPage,
     *   onClose, onOpenPostcard(pc, page), onOpenJournal(page)
     *
     * 实体：布面书脊/封皮 + 纸页堆 + 相纸白边 + 相角 + 和纸胶带 + 火漆 + 手写页码；
     *   每跨页 2 张（1 张/页，大画）。相角翻页（←→ / 书页角），书签翻到：
     *   ① 明信片册 ② 世界集邮折页（6 大洲 · 100 枚城邮票 · 已到点亮）③ 旅行手账（开旧 overlay）。
     * 新到的一组卡先睡在硫酸纸封套里（不在相角里）；点/拖/Enter →「贴进册子」→ 相角扣上、
     *   胶带与火漆响一声「啪」→ 卡片落进相角。已贴 id 记 localStorage['tw-album-mounted:v1']，
     *   下次打开不再出现封套（不写任何后端字段）。
     * 声音：WebAudio 合成（开合书 / 翻页纸声 / 撕封套 / 贴卡「啪」 / 盖章 / 未到的小闷响），
     *   书脊上一枚小喇叭可静音，偏好写 localStorage['tw-sfx'] = 'off'。
     * 只读 album / pcs / atlas；坏数据/空册/无图都安全降级。
     * ═══════════════════════════════════════════════════════════════════════════ */

    const TW_ALB_MOUNT_KEY = 'tw-album-mounted:v1';
    const TW_ALB_SFX_KEY = 'tw-sfx';

    const TW_ALB_CONTINENTS = [
      { key: 'asia', label: '亚洲' },
      { key: 'europe', label: '欧洲' },
      { key: 'africa', label: '非洲' },
      { key: 'north-america', label: '北美洲' },
      { key: 'south-america', label: '南美洲' },
      { key: 'oceania', label: '大洋洲' },
    ];

    /** 100 城兜底（id, 名, 国家, 洲, deep）：album.atlas 缺失时也不退化成「只有已收集」。 */
    const TW_ALB_ATLAS_FALLBACK = [
      ['chengdu','成都','中国','asia',1],['shanghai','上海','中国','asia',0],['xian','西安','中国','asia',0],['kyoto','京都','日本','asia',1],
      ['tokyo','东京','日本','asia',0],['seoul','首尔','韩国','asia',0],['busan','釜山','韩国','asia',0],['bangkok','曼谷','泰国','asia',0],
      ['chiangmai','清迈','泰国','asia',0],['hanoi','河内','越南','asia',0],['hoian','会安','越南','asia',0],['hochiminh','胡志明市','越南','asia',0],
      ['singapore','新加坡','新加坡','asia',0],['kualalumpur','吉隆坡','马来西亚','asia',0],['penang','槟城','马来西亚','asia',0],['ubud','乌布','印度尼西亚','asia',0],
      ['yogyakarta','日惹','印度尼西亚','asia',0],['manila','马尼拉','菲律宾','asia',0],['jaipur','斋浦尔','印度','asia',0],['colombo','科伦坡','斯里兰卡','asia',0],
      ['dubai','迪拜','阿联酋','asia',0],['kathmandu','加德满都','尼泊尔','asia',0],
      ['lisbon','里斯本','葡萄牙','europe',1],['porto','波尔图','葡萄牙','europe',0],['seville','塞维利亚','西班牙','europe',0],['barcelona','巴塞罗那','西班牙','europe',0],
      ['paris','巴黎','法国','europe',0],['lyon','里昂','法国','europe',0],['rome','罗马','意大利','europe',0],['florence','佛罗伦萨','意大利','europe',0],
      ['venice','威尼斯','意大利','europe',0],['vienna','维也纳','奥地利','europe',0],['prague','布拉格','捷克','europe',0],['budapest','布达佩斯','匈牙利','europe',0],
      ['berlin','柏林','德国','europe',0],['amsterdam','阿姆斯特丹','荷兰','europe',0],['copenhagen','哥本哈根','丹麦','europe',0],['stockholm','斯德哥尔摩','瑞典','europe',0],
      ['helsinki','赫尔辛基','芬兰','europe',0],['reykjavik','雷克雅未克','冰岛','europe',0],['edinburgh','爱丁堡','英国','europe',0],['london','伦敦','英国','europe',0],
      ['dublin','都柏林','爱尔兰','europe',0],['zurich','苏黎世','瑞士','europe',0],['athens','雅典','希腊','europe',0],['istanbul','伊斯坦布尔','土耳其','europe',1],
      ['capetown','开普敦','南非','africa',1],['marrakech','马拉喀什','摩洛哥','africa',1],['fez','非斯','摩洛哥','africa',0],['casablanca','卡萨布兰卡','摩洛哥','africa',0],
      ['cairo','开罗','埃及','africa',0],['luxor','卢克索','埃及','africa',0],['nairobi','内罗毕','肯尼亚','africa',0],['zanzibar','桑给巴尔','坦桑尼亚','africa',0],
      ['addis','亚的斯亚贝巴','埃塞俄比亚','africa',0],['lagos','拉各斯','尼日利亚','africa',0],['accra','阿克拉','加纳','africa',0],['dakar','达喀尔','塞内加尔','africa',0],
      ['tunis','突尼斯','突尼斯','africa',0],['windhoek','温得和克','纳米比亚','africa',0],
      ['mexicocity','墨西哥城','墨西哥','north-america',1],['oaxaca','瓦哈卡','墨西哥','north-america',0],['guanajuato','瓜纳华托','墨西哥','north-america',0],['newyork','纽约','美国','north-america',1],
      ['boston','波士顿','美国','north-america',0],['chicago','芝加哥','美国','north-america',0],['sanfrancisco','旧金山','美国','north-america',0],['losangeles','洛杉矶','美国','north-america',0],
      ['seattle','西雅图','美国','north-america',0],['vancouver','温哥华','加拿大','north-america',0],['montreal','蒙特利尔','加拿大','north-america',0],['quebec','魁北克城','加拿大','north-america',0],
      ['neworleans','新奥尔良','美国','north-america',0],['havana','哈瓦那','古巴','north-america',0],
      ['lima','利马','秘鲁','south-america',1],['cusco','库斯科','秘鲁','south-america',0],['buenosaires','布宜诺斯艾利斯','阿根廷','south-america',0],['rio','里约热内卢','巴西','south-america',1],
      ['saopaulo','圣保罗','巴西','south-america',0],['salvador','萨尔瓦多','巴西','south-america',0],['bogota','波哥大','哥伦比亚','south-america',0],['cartagena','卡塔赫纳','哥伦比亚','south-america',0],
      ['quito','基多','厄瓜多尔','south-america',0],['lapaz','拉巴斯','玻利维亚','south-america',0],['santiago','圣地亚哥','智利','south-america',0],['valparaiso','瓦尔帕莱索','智利','south-america',0],
      ['montevideo','蒙得维的亚','乌拉圭','south-america',0],['asuncion','亚松森','巴拉圭','south-america',0],['manaus','马瑙斯','巴西','south-america',0],['ushuaia','乌斯怀亚','阿根廷','south-america',0],
      ['melbourne','墨尔本','澳大利亚','oceania',1],['sydney','悉尼','澳大利亚','oceania',1],['brisbane','布里斯班','澳大利亚','oceania',0],['perth','珀斯','澳大利亚','oceania',0],
      ['adelaide','阿德莱德','澳大利亚','oceania',0],['hobart','霍巴特','澳大利亚','oceania',0],['auckland','奥克兰','新西兰','oceania',0],['wellington','惠灵顿','新西兰','oceania',0],
      ['queenstown','皇后镇','新西兰','oceania',0],['suva','苏瓦','斐济','oceania',0],
    ];

    function twAlbContKey(v) {
      const s = twStr(v).trim().toLowerCase().replace(/[\s_]+/g, '-');
      if (!s) return '';
      if (s === 'asia' || s === 'as') return 'asia';
      if (s === 'europe' || s === 'eu') return 'europe';
      if (s === 'africa' || s === 'af') return 'africa';
      if (s === 'north-america' || s === 'northamerica' || s === 'na') return 'north-america';
      if (s === 'south-america' || s === 'southamerica' || s === 'sa' || s === 'latin-america') return 'south-america';
      if (s === 'oceania' || s === 'oc' || s === 'au' || s === 'australia') return 'oceania';
      return '';
    }

    function twAlbFallbackCont(id) {
      for (let i = 0; i < TW_ALB_ATLAS_FALLBACK.length; i += 1) {
        if (TW_ALB_ATLAS_FALLBACK[i][0] === id) return TW_ALB_ATLAS_FALLBACK[i][3];
      }
      return '';
    }

    /** album.atlas / props.atlas → 100 城完整花名册（数组或 {cities} 都吃；缺的用内嵌表补齐）。 */
    function twAlbAtlasList(p, pcs) {
      const pp = p || {};
      const alb = pp.album && typeof pp.album === 'object' ? pp.album : {};
      const sources = [];
      const pushSrc = (v) => {
        if (Array.isArray(v)) sources.push(v);
        else if (v && Array.isArray(v.cities)) sources.push(v.cities);
      };
      pushSrc(pp.atlas);
      pushSrc(alb.atlas);
      const byId = {};
      const list = [];
      TW_ALB_ATLAS_FALLBACK.forEach((row, i) => {
        const c = { id: row[0], name: row[1], country: row[2], continent: twAlbContKey(row[3]) || 'asia', deep: !!row[4], order: i };
        byId[c.id] = c;
        list.push(c);
      });
      sources.forEach((arr) => {
        arr.forEach((raw) => {
          if (!raw || typeof raw !== 'object') return;
          const id = twStr(raw.id || raw.cityId).trim();
          if (!id) return;
          const base = byId[id];
          const cont = twAlbContKey(raw.continent || raw.region || raw.area) || (base ? base.continent : 'asia');
          const name = twStr(raw.name || raw.cityName).trim() || (base ? base.name : id);
          const country = twStr(raw.country).trim() || (base ? base.country : '');
          const deep = raw.deep != null ? !!raw.deep : (base ? base.deep : false);
          if (base) {
            base.name = name; base.country = country; base.continent = cont; base.deep = deep;
          } else {
            const c = { id, name, country, continent: cont, deep, order: 100 + list.length };
            byId[id] = c;
            list.push(c);
          }
        });
      });
      // 册里已到、但 atlas 没列的城也补上（绝不丢一张已到的票）
      twList(pcs).forEach((pc) => {
        const id = twStr(pc && pc.cityId).trim();
        if (!id || byId[id]) return;
        const c = { id, name: twStr(pc.cityName) || id, country: '', continent: twAlbContKey(twAlbFallbackCont(id)) || 'asia', deep: false, order: 500 + list.length };
        byId[id] = c;
        list.push(c);
      });
      const contOrder = {};
      TW_ALB_CONTINENTS.forEach((c, i) => { contOrder[c.key] = i; });
      list.sort((a, b) => ((contOrder[a.continent] == null ? 99 : contOrder[a.continent]) - (contOrder[b.continent] == null ? 99 : contOrder[b.continent]))
        || (a.order - b.order) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      return list;
    }

    /** 每座城 → 已到? / 翻回册页的目标卡 / 邮票小图 / 到达日期。 */
    function twAlbStampIndex(pcs, atlasList) {
      const byCity = {};
      twList(pcs).forEach((pc, idx) => {
        const cid = twStr(pc && pc.cityId).trim();
        if (!cid) return;
        let rec = byCity[cid];
        if (!rec) { rec = { cityId: cid, cards: [] }; byCity[cid] = rec; }
        rec.cards.push({ pc, idx });
      });
      const out = {};
      twList(atlasList).forEach((city) => {
        const rec = byCity[city.id];
        let target = null;
        if (rec && rec.cards.length) {
          const mains = rec.cards.filter((x) => x.pc.kind === 'city');
          const pick = mains.find((x) => x.pc.variant !== 'night') || mains[0] || rec.cards[0];
          target = pick;
        }
        let img = '';
        let fb = twCityPhoto(city.id);
        let dateText = '';
        if (target) {
          const mains = rec.cards.filter((x) => x.pc.kind === 'city');
          const cityCard = mains.find((x) => x.pc.variant !== 'night') || mains[0] || null;
          if (cityCard) {
            img = twStr(cityCard.pc.illustration);
            if (twStr(cityCard.pc.photoSrc)) fb = twStr(cityCard.pc.photoSrc);
          }
          dateText = twStr(target.pc.dateText) || twStr(cityCard && cityCard.pc.dateText);
        }
        if (!img) img = twPostcardSrc(city.id) || twArt('photo-' + city.id + '.jpg') || fb;
        out[city.id] = {
          owned: !!target,
          targetPc: target ? target.pc : null,
          targetIdx: target ? target.idx : -1,
          page: target ? Math.floor(target.idx / 2) : 0,
          dateText,
          img,
          fb,
        };
      });
      return out;
    }

    /** 最新一组（tripAt；无则 at；再无数值时间则同日 dateText）里还没贴进册子的卡。 */
    function twAlbPendingOf(pcs, mountedSet) {
      const list = twList(pcs);
      if (!list.length) return [];
      const mounted = mountedSet && typeof mountedSet.has === 'function' ? mountedSet : new Set();
      const numOf = (pc, k) => twNum(pc && pc[k], 0);
      const hasTrip = list.some((pc) => numOf(pc, 'tripAt') > 0);
      let group = [];
      if (hasTrip) {
        let max = 0;
        list.forEach((pc) => { const v = numOf(pc, 'tripAt'); if (v > max) max = v; });
        group = list.filter((pc) => numOf(pc, 'tripAt') === max && max > 0);
      } else {
        const hasAt = list.some((pc) => numOf(pc, 'at') > 0);
        if (hasAt) {
          let max = 0;
          list.forEach((pc) => { const v = numOf(pc, 'at'); if (v > max) max = v; });
          group = list.filter((pc) => numOf(pc, 'at') === max);
        } else {
          const firstDate = twStr(list[0] && list[0].dateText);
          group = firstDate ? list.filter((pc) => twStr(pc.dateText) === firstDate) : [list[0]];
        }
      }
      return group.filter((pc) => pc && !mounted.has(twStr(pc.id)));
    }

    /* ── 本机已贴 / 静音偏好（localStorage 不可用时退化为仅本会话） ── */
    let twAlbSessionMounted = null;

    function twAlbReadMounted() {
      const out = new Set();
      if (twAlbSessionMounted) twAlbSessionMounted.forEach((id) => out.add(id));
      try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(TW_ALB_MOUNT_KEY) : null;
        if (raw) {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr)) arr.forEach((id) => { if (id != null) out.add(String(id)); });
        }
      } catch (err) { /* 坏值：只用本会话，不炸 */ }
      return out;
    }

    function twAlbSaveMounted(set) {
      const arr = [];
      try { if (set) set.forEach((id) => { if (id != null) arr.push(String(id)); }); } catch (err) { /* ignore */ }
      twAlbSessionMounted = new Set(arr);
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(TW_ALB_MOUNT_KEY, JSON.stringify(arr));
      } catch (err) { /* 隐私模式等：本会话仍记得 */ }
    }

    function twAlbReadMuted() {
      try { return typeof localStorage !== 'undefined' && localStorage.getItem(TW_ALB_SFX_KEY) === 'off'; } catch (err) { return false; }
    }

    function twAlbWriteMuted(muted) {
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(TW_ALB_SFX_KEY, muted ? 'off' : 'on'); } catch (err) { /* ignore */ }
    }

    function twAlbSetTimer(fn, ms) {
      try { if (typeof setTimeout === 'function') return setTimeout(fn, ms); } catch (err) { /* ignore */ }
      try { if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') return window.setTimeout(fn, ms); } catch (err) { /* ignore */ }
      return 0;
    }

    function twAlbClearTimer(id) {
      try { if (id && typeof clearTimeout === 'function') clearTimeout(id); } catch (err) { /* ignore */ }
      try { if (id && typeof window !== 'undefined' && typeof window.clearTimeout === 'function') window.clearTimeout(id); } catch (err) { /* ignore */ }
    }

    /* ── 图：主图 → 备图 → 再备图 → 字；不裂图 ── */
    function TwAlbImg(props) {
      const q = props || {};
      const candidates = [q.src, q.fallbackSrc, q.fallbackSrc2].filter(Boolean);
      const [bad, setBad] = React.useState(0);
      React.useEffect(() => { setBad(0); }, [q.src, q.fallbackSrc, q.fallbackSrc2]);
      const src = candidates[bad] || '';
      if (!src || bad >= candidates.length) return q.fallbackNode || null;
      return h('img', {
        className: q.className, src, alt: q.alt || '', draggable: false,
        loading: q.eager ? 'eager' : 'lazy', decoding: q.eager ? 'sync' : 'async',
        style: q.style, onError: () => setBad((n) => n + 1),
      });
    }

    /* ── WebAudio 小合成器：开合书 / 翻页纸声 / 撕封套 / 贴卡「啪」/ 盖章 / 未到 ── */
    let twAlbAudioCtx = null;

    function twAlbAudio() {
      try {
        if (twAlbAudioCtx) return twAlbAudioCtx;
        const AC = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) || null;
        if (!AC) return null;
        twAlbAudioCtx = new AC();
        return twAlbAudioCtx;
      } catch (err) { twAlbAudioCtx = null; return null; }
    }

    function twAlbNoise(ac, opts) {
      const o = opts || {};
      const dur = Math.max(0.02, twNum(o.dur, 0.12));
      const at = twNum(o.at, 0);
      const len = Math.max(1, Math.floor(ac.sampleRate * dur));
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i += 1) {
        const white = Math.random() * 2 - 1;
        last = last * 0.55 + white * 0.45;
        const k = i / len;
        data[i] = (white * 0.6 + last * 0.4) * Math.pow(1 - k, twNum(o.decay, 1.4));
      }
      const src = ac.createBufferSource();
      src.buffer = buf;
      const flt = ac.createBiquadFilter();
      flt.type = o.type || 'bandpass';
      flt.Q.value = twNum(o.q, 0.8);
      const f0 = Math.max(40, twNum(o.freq, 1200));
      const t0 = ac.currentTime + at;
      flt.frequency.setValueAtTime(f0, t0);
      if (o.to) flt.frequency.exponentialRampToValueAtTime(Math.max(40, o.to), t0 + dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0003, twNum(o.gain, 0.12)), t0 + twNum(o.attack, 0.012));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(flt); flt.connect(g); g.connect(ac.destination);
      src.start(t0); src.stop(t0 + dur + 0.03);
    }

    function twAlbTone(ac, opts) {
      const o = opts || {};
      const dur = Math.max(0.03, twNum(o.dur, 0.12));
      const at = twNum(o.at, 0);
      const t0 = ac.currentTime + at;
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = o.type || 'sine';
      const f0 = Math.max(30, twNum(o.freq, 330));
      osc.frequency.setValueAtTime(f0, t0);
      if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.to), t0 + dur);
      const peak = Math.max(0.0004, twNum(o.gain, 0.1));
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + twNum(o.attack, 0.012));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g); g.connect(ac.destination);
      osc.start(t0); osc.stop(t0 + dur + 0.03);
    }

    function twAlbPlay(kind, muted) {
      if (muted) return;
      try {
        const ac = twAlbAudio();
        if (!ac) return;
        if (ac.state === 'suspended') { try { const r = ac.resume(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* ignore */ } }
        if (kind === 'open') {
          twAlbNoise(ac, { dur: 0.32, freq: 760, to: 300, q: 0.6, gain: 0.1 });
          twAlbTone(ac, { freq: 96, to: 62, dur: 0.26, gain: 0.09 });
        } else if (kind === 'close') {
          twAlbNoise(ac, { dur: 0.22, freq: 380, to: 180, q: 0.6, gain: 0.1 });
          twAlbTone(ac, { freq: 82, to: 52, dur: 0.22, gain: 0.11 });
        } else if (kind === 'page') {
          twAlbNoise(ac, { dur: 0.28, freq: 1500, to: 460, q: 0.7, gain: 0.14, at: 0 });
          twAlbNoise(ac, { dur: 0.16, freq: 2600, to: 900, q: 0.5, gain: 0.06, at: 0.05 });
          twAlbNoise(ac, { dur: 0.1, freq: 520, q: 0.5, gain: 0.05, at: 0.17 });
        } else if (kind === 'pull') {
          twAlbNoise(ac, { dur: 0.24, freq: 1900, to: 700, q: 1.1, gain: 0.11 });
          twAlbTone(ac, { freq: 230, to: 190, dur: 0.08, gain: 0.03, type: 'triangle', at: 0.05 });
        } else if (kind === 'stick') {
          /* 相角「嗒」+ 胶带「啪」+ 火漆轻「咚」 */
          twAlbNoise(ac, { dur: 0.05, freq: 2600, q: 0.8, gain: 0.2, at: 0 });
          twAlbTone(ac, { freq: 150, to: 58, dur: 0.15, gain: 0.26, type: 'sine', at: 0.02 });
          twAlbNoise(ac, { dur: 0.09, freq: 850, to: 420, q: 0.7, gain: 0.13, at: 0.02 });
          twAlbTone(ac, { freq: 880, to: 860, dur: 0.16, gain: 0.028, type: 'sine', at: 0.1 });
          twAlbTone(ac, { freq: 1320, dur: 0.18, gain: 0.02, type: 'sine', at: 0.12 });
        } else if (kind === 'pasteall') {
          for (let i = 0; i < 3; i += 1) {
            const at = i * 0.11;
            twAlbNoise(ac, { dur: 0.05, freq: 2600, q: 0.8, gain: 0.17, at });
            twAlbTone(ac, { freq: 150, to: 58, dur: 0.14, gain: 0.22, type: 'sine', at: at + 0.02 });
          }
          twAlbTone(ac, { freq: 660, dur: 0.22, gain: 0.03, type: 'sine', at: 0.38 });
          twAlbTone(ac, { freq: 990, dur: 0.26, gain: 0.026, type: 'sine', at: 0.44 });
        } else if (kind === 'tab') {
          twAlbTone(ac, { freq: 540, to: 440, dur: 0.07, gain: 0.035, type: 'triangle' });
        } else if (kind === 'stamp') {
          twAlbTone(ac, { freq: 128, to: 70, dur: 0.14, gain: 0.18, type: 'sine' });
          twAlbNoise(ac, { dur: 0.07, freq: 900, q: 0.6, gain: 0.09, at: 0.01 });
          twAlbTone(ac, { freq: 784, dur: 0.3, gain: 0.03, type: 'sine', at: 0.07 });
          twAlbTone(ac, { freq: 1175, dur: 0.32, gain: 0.025, type: 'sine', at: 0.12 });
        } else if (kind === 'deny') {
          twAlbTone(ac, { freq: 132, to: 104, dur: 0.09, gain: 0.12, type: 'sine' });
          twAlbTone(ac, { freq: 118, to: 92, dur: 0.11, gain: 0.09, type: 'sine', at: 0.11 });
        }
      } catch (err) { /* 没有声卡也不影响翻/贴 */ }
    }

    /* ── 卡片上的字：题名 / 副题 / 类别签 / 复本 ── */
    function twAlbKindMark(pc) {
      const kind = twStr(pc && pc.kind) || 'city';
      const variant = twStr(pc && pc.variant);
      if (kind === 'photo') return { key: 'photo', label: '随手拍' };
      if (kind === 'companion') return { key: 'companion', label: '同行' };
      if (kind === 'keepsake') return { key: 'keepsake', label: '纪念物' };
      if (variant === 'night') return { key: 'night', label: '夜色' };
      return null;
    }

    function twAlbCardText(pc) {
      const q = pc || {};
      const kind = twStr(q.kind) || 'city';
      const variant = twStr(q.variant);
      const city = twStr(q.cityName) || twStr(q.cityId) || '';
      const title = twStr(q.title) || city || '明信片';
      if (kind === 'city' && !variant) {
        const head = city || title;
        let t = title;
        if (city && t.indexOf(city) === 0) t = t.slice(city.length).replace(/^[\s·:：\-—]+/, '');
        return { head, sub: t && t !== head ? t : '' };
      }
      if (kind === 'city' && variant === 'night') {
        return { head: city || title.replace(/^夜色\s*[·:：\-—]?\s*/, '') || title, sub: '' };
      }
      if (kind === 'photo') {
        return { head: city || title.replace(/^随手拍\s*[·:：\-—]?\s*/, '') || title, sub: '' };
      }
      return { head: title, sub: city && title.indexOf(city) < 0 ? city : '' };
    }

    function twAlbExcerpt(pc, txt) {
      const note = twStr(pc && pc.note).trim();
      if (!note) return '';
      if (note === twStr(pc.cityName) || note === twStr(pc.title) || note === txt.head || note === txt.sub) return '';
      return note;
    }

    function twAlbFallbackArt(pc) {
      const q = pc || {};
      const kind = twStr(q.kind) || 'city';
      const ch = kind === 'companion' ? '友' : kind === 'keepsake' ? '物' : kind === 'photo' ? '拍' : (twStr(q.variant) === 'night' ? '夜' : (twStr(q.cityName || q.title) || '邮').slice(0, 1));
      return h('span', { className: 'tw-alb-art-fb', 'aria-hidden': 'true' }, ch);
    }

    function twAlbTapeTone(idx) {
      return ['sage', 'rust', 'gold'][Math.abs(Math.floor(twNum(idx, 0))) % 3] || 'sage';
    }

    /** 旧地图（/travel/art 走 assets/travel 根目录；/life/art 的 v5/v3 回退在预览服务里没有根级兜底）。 */
    function twAlbMapSrc() {
      return API + '/travel/art/map-world.jpg';
    }

    function twAlbVoidArt() {
      return h('svg', { className: 'tw-alb-voidsvg', viewBox: '0 0 64 40', 'aria-hidden': 'true', focusable: 'false' },
        h('circle', { cx: 23, cy: 19, r: 10.5, fill: 'none', stroke: 'currentColor', strokeWidth: '1.5' }),
        h('circle', { cx: 23, cy: 19, r: 6.2, fill: 'none', stroke: 'currentColor', strokeWidth: '1', strokeDasharray: '1.5 2.2' }),
        h('path', { d: 'M36 16 q4 -4 8 0 t8 0', fill: 'none', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round' }),
        h('path', { d: 'M36 22 q4 -4 8 0 t8 0', fill: 'none', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round' }),
        h('path', { d: 'M39 30 l4 -6 4 6z', fill: 'currentColor', opacity: '.55' }),
      );
    }

    /* ── 一枚城邮票（已到＝彩色城邮票；未到＝压纹空票） ── */
    function TwAlbStamp(props) {
      const q = props || {};
      const city = q.city || {};
      const owned = !!q.owned;
      const date = twStr(q.dateText);
      const tilt = ((((Math.floor(twNum(q.index, 0)) % 5) - 2) * 0.32)).toFixed(2) + 'deg';
      const name = twStr(city.name) || twStr(city.id) || '远方';
      return h('button', {
        type: 'button',
        className: 'tw-alb-stamp ' + (owned ? 'is-owned' : 'is-empty') + (q.shake ? ' is-shake' : ''),
        'data-v7-stamp': twStr(city.id),
        'data-v7-stamp-owned': owned ? '1' : '0',
        'data-v7-continent': twStr(city.continent),
        'data-v7-stamp-date': owned && date ? date : undefined,
        'aria-label': owned ? (name + (date ? '，' + date : '') + '，点开这张明信片') : (name + '，还没寄到'),
        title: owned ? ('点开 ' + name + (date ? ' · ' + date : '')) : (name + ' · 还没寄到'),
        style: { '--tw-alb-tilt': tilt },
        onClick: () => { if (typeof q.onPick === 'function') q.onPick(city, owned); },
      },
        owned
          ? h(TwAlbImg, {
              // 折页切到哪一折，就把那一折的 img 以 eager 重新挂载（lazy→eager 的原地切换在浏览器里不可靠，
              // 会看到空白票；换 key 后新 img 立刻按 eager 取图）。
              key: q.eager ? 'stamp-img-eager' : 'stamp-img-lazy',
              className: 'tw-alb-stamp-img', src: q.src || '', fallbackSrc: q.fb || '', fallbackSrc2: twCityPhoto(city.id),
              alt: '', eager: !!q.eager,
              fallbackNode: h('span', { className: 'tw-alb-stamp-fb', 'aria-hidden': 'true' }, name.slice(0, 1)),
            })
          : h('span', { className: 'tw-alb-stamp-void', 'aria-hidden': 'true' }, twAlbVoidArt(), h('em', { className: 'tw-alb-voidmark' }, '未到')),
        owned ? h('span', { className: 'tw-alb-stamp-pm', 'aria-hidden': 'true' }) : null,
        h('span', { className: 'tw-alb-stamp-foot' },
          h('b', { className: 'tw-alb-stamp-name' }, name),
          owned ? h('small', { className: 'tw-alb-stamp-sub' }, date || '已到') : null,
        ),
      );
    }

    /* ═══════════════════════════════════════════════════════════════════════════
     * 主组件
     * ═══════════════════════════════════════════════════════════════════════════ */
    function TwAlbumBookV7(props) {
      const p = props || {};

      /* 册中卡（保序、去重、坏项跳过） */
      const allPcs = [];
      const seenIds = {};
      twList(p.pcs).forEach((pc, i) => {
        if (!pc || typeof pc !== 'object') return;
        const id = twStr(pc.id) || ('pc-' + i);
        if (seenIds[id]) return;
        seenIds[id] = true;
        allPcs.push(twStr(pc.id) ? pc : Object.assign({}, pc, { id }));
      });
      const totalSpreads = Math.max(1, Math.ceil(allPcs.length / 2));

      const album = p.album && typeof p.album === 'object' ? p.album : {};
      const stickers = twList(p.stickers).filter((s) => s && (s.image || s.name));
      const stampsNum = Math.max(0, Math.floor(twNum(p.stamps, 0)));

      /* 统计只为了隐藏 aria 摘要与折页铜牌（页面上不摆 KPI 行） */
      const cityMainIds = {};
      let copiesTotal = 0;
      allPcs.forEach((pc) => {
        if (pc.kind === 'city' && pc.cityId && pc.variant !== 'night') cityMainIds[pc.cityId] = true;
        copiesTotal += Math.max(0, Math.floor(twNum(pc.copies, 0)));
      });
      let cityCount = Object.keys(cityMainIds).length;
      if (!allPcs.length && Number.isFinite(Number(album.cityCount))) cityCount = Math.max(0, Math.floor(Number(album.cityCount)));

      const atlasList = twAlbAtlasList(p, allPcs);
      const stampIdx = twAlbStampIndex(allPcs, atlasList);
      const litCount = atlasList.reduce((n, c) => n + (stampIdx[c.id] && stampIdx[c.id].owned ? 1 : 0), 0);
      const contStats = TW_ALB_CONTINENTS.map((c) => {
        const cities = atlasList.filter((x) => x.continent === c.key);
        return { key: c.key, label: c.label, cities, total: cities.length, lit: cities.reduce((n, x) => n + (stampIdx[x.id] && stampIdx[x.id].owned ? 1 : 0), 0) };
      });
      const atlasTotal = atlasList.length || 100;
      /* 折页：每折最多 15 枚（5 列 × 3 行），同洲均分成折 → 亚洲 11+11、欧洲 12+12、南美 8+8；
       * 非洲 14、北美 14、大洋洲 10 各一折。共 9 折；页签仍按 6 大洲计数（22/24/14/14/16/10）。 */
      const ATLAS_FOLD_CAP = 15;
      /* 每折在 5 列/4 列 里挑一个「不剩半截空行」的排法：11/12 枚 → 4 列×3 行（4,4,3 / 4,4,4）；
       * 10 枚 → 5 列×2 行；14 枚 → 5 列×3 行（5,5,4）；8 枚 → 4 列×2 行。这样不会出现 5+5+1 的孤票。 */
      const twAlbFoldGrid = (count) => {
        const n = Math.max(0, Math.floor(twNum(count, 0)));
        let best = null;
        [5, 4].forEach((cols) => {
          const rows = Math.max(1, Math.ceil(n / cols));
          if (rows > 3) return;
          const blank = rows * cols - n;
          const score = blank * 10 + (cols === 4 ? 1 : 0);
          if (!best || score < best.score) best = { cols, rows, blank, score };
        });
        return best || { cols: 5, rows: 4, blank: 0, score: 0 };
      };
      const atlasFolds = [];
      contStats.forEach((c) => {
        const n = c.cities.length;
        if (!n) {
          const g0 = twAlbFoldGrid(0);
          atlasFolds.push({ key: c.key, label: c.label, idx: 0, total: 1, cities: [], cols: g0.cols, rows: g0.rows });
          return;
        }
        const parts = Math.max(1, Math.ceil(n / ATLAS_FOLD_CAP));
        const size = Math.ceil(n / parts);
        for (let k = 0; k < parts; k += 1) {
          const slice = c.cities.slice(k * size, (k + 1) * size);
          const g = twAlbFoldGrid(slice.length);
          atlasFolds.push({ key: c.key, label: c.label, idx: k, total: parts, cities: slice, cols: g.cols, rows: g.rows });
        }
      });
      const firstLitFold = atlasFolds.findIndex((f) => f.cities.some((x) => stampIdx[x.id] && stampIdx[x.id].owned));
      const firstFoldOf = (key) => Math.max(0, atlasFolds.findIndex((f) => f.key === key));

      const [mounted, setMounted] = React.useState(() => twAlbReadMounted());
      const mountedSet = mounted && typeof mounted.has === 'function' ? mounted : new Set(mounted || []);
      const pendingPcs = twAlbPendingOf(allPcs, mountedSet);
      const pendingSet = new Set(pendingPcs.map((pc) => twStr(pc.id)));
      const pendingCount = pendingPcs.length;

      /* 打开时：先落在有已贴卡的一页（新到的那组待在右下角封套里，不占相角）；
       * 只有全部卡都还没贴时，才停在新到卡的那一页（四角空着等它）。 */
      const initRaw = Math.floor(twNum(p.initialPage, 0));
      let startPage = Math.max(0, Math.min(totalSpreads - 1, initRaw));
      if (initRaw <= 0 && pendingPcs.length) {
        const pi = allPcs.findIndex((pc) => twStr(pc.id) === twStr(pendingPcs[0].id));
        const pendingPage0 = pi >= 0 ? Math.min(totalSpreads - 1, Math.floor(pi / 2)) : 0;
        let pick = -1;
        for (let pg = pendingPage0; pg < totalSpreads; pg += 1) {
          const a = allPcs[pg * 2];
          const b = allPcs[pg * 2 + 1];
          const hasPasted = (a && !pendingSet.has(twStr(a.id))) || (b && !pendingSet.has(twStr(b.id)));
          if (hasPasted) { pick = pg; break; }
        }
        startPage = pick >= 0 ? pick : pendingPage0;
      }

      const [page, setPage] = React.useState(startPage);
      const safePage = Math.max(0, Math.min(totalSpreads - 1, Math.floor(twNum(page, 0))));
      const [view, setView] = React.useState('album');
      const [muted, setMuted] = React.useState(() => twAlbReadMuted());
      const [outId, setOutId] = React.useState('');
      const [justPasted, setJustPasted] = React.useState([]);
      const [focusId, setFocusId] = React.useState('');
      const [flip, setFlip] = React.useState(null);
      const [atlasFold, setAtlasFold] = React.useState(() => (firstLitFold >= 0 ? firstLitFold : 0));
      const safeFold = Math.max(0, Math.min(atlasFolds.length - 1, Math.floor(twNum(atlasFold, 0))));
      const foldRow = atlasFolds[safeFold] || { key: 'asia', label: '亚洲', idx: 0, total: 1, cities: [] };
      const atlasCont = foldRow.key;
      const [atlasTip, setAtlasTip] = React.useState('');
      const [shakeId, setShakeId] = React.useState('');
      const [drag, setDrag] = React.useState(null);

      const rootRef = React.useRef(null);
      const stickBtnRef = React.useRef(null);
      const newDragRef = React.useRef(null);
      const newClickGuardRef = React.useRef(false);
      const flipSeqRef = React.useRef(0);

      React.useEffect(() => {
        try { if (rootRef.current && typeof rootRef.current.focus === 'function') rootRef.current.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
        return undefined;
      }, []);

      React.useEffect(() => {
        if (!outId) return undefined;
        try { if (stickBtnRef.current && typeof stickBtnRef.current.focus === 'function') stickBtnRef.current.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
        return undefined;
      }, [outId]);

      React.useEffect(() => {
        if (!flip) return undefined;
        const id = twAlbSetTimer(() => setFlip(null), 480);
        return () => twAlbClearTimer(id);
      }, [flip ? flip.n : 0]);

      React.useEffect(() => {
        if (!atlasTip && !shakeId) return undefined;
        const id = twAlbSetTimer(() => { setAtlasTip(''); setShakeId(''); }, 1500);
        return () => twAlbClearTimer(id);
      }, [atlasTip, shakeId]);

      React.useEffect(() => {
        if (!focusId) return undefined;
        const id = twAlbSetTimer(() => setFocusId(''), 2000);
        return () => twAlbClearTimer(id);
      }, [focusId]);

      const play = (kind) => { twAlbPlay(kind, muted); };

      const closeBook = () => {
        play('close');
        if (typeof p.onClose === 'function') p.onClose();
      };

      const switchView = (next) => {
        if (next === view) return;
        setView(next);
        setOutId('');
        setDrag(null);
        setAtlasTip('');
        setShakeId('');
        setJustPasted([]);
        setFocusId('');
        play(next === 'atlas' ? 'page' : 'tab');
      };

      const goPage = (target) => {
        const next = Math.max(0, Math.min(totalSpreads - 1, target));
        if (next === safePage) return;
        flipSeqRef.current += 1;
        setFlip({ dir: next > safePage ? 'next' : 'prev', n: flipSeqRef.current });
        setPage(next);
        setOutId('');
        setDrag(null);
        setJustPasted([]);
        setFocusId('');
        play('page');
      };
      const turnPrev = () => goPage(safePage - 1);
      const turnNext = () => goPage(safePage + 1);

      const stepFold = (dir) => {
        const n = atlasFolds.length;
        if (!n) return;
        const next = (safeFold + dir + n) % n;
        if (next === safeFold) return;
        setAtlasFold(next);
        setAtlasTip('');
        setShakeId('');
        play('page');
      };

      const onKeyDown = (ev) => {
        if (!ev || !ev.key) return;
        if (ev.key === 'ArrowLeft') {
          if (ev.preventDefault) ev.preventDefault();
          if (view === 'atlas') stepFold(-1); else turnPrev();
        } else if (ev.key === 'ArrowRight') {
          if (ev.preventDefault) ev.preventDefault();
          if (view === 'atlas') stepFold(1); else turnNext();
        } else if (ev.key === 'Escape') {
          if (ev.preventDefault) ev.preventDefault();
          if (outId) { setOutId(''); setDrag(null); play('pull'); }
          else closeBook();
        }
      };

      const toggleMute = () => {
        const next = !muted;
        setMuted(next);
        twAlbWriteMuted(next);
        if (!next) twAlbPlay('tab', false);
      };

      const openJournal = () => {
        play('tab');
        if (typeof p.onOpenJournal === 'function') p.onOpenJournal(safePage);
      };

      const markMounted = (ids) => {
        const next = new Set(mountedSet);
        ids.forEach((id) => next.add(id));
        setMounted(next);
        twAlbSaveMounted(next);
      };

      const pasteOne = (id) => {
        const sid = twStr(id);
        if (!sid || mountedSet.has(sid)) return;
        const idx = allPcs.findIndex((x) => twStr(x.id) === sid);
        markMounted([sid]);
        setOutId('');
        setDrag(null);
        setJustPasted([sid]);
        setFocusId('');
        if (idx >= 0) {
          const pg = Math.floor(idx / 2);
          if (pg !== safePage) { setPage(pg); setFlip(null); }
        }
        play('stick');
      };

      const pasteAll = () => {
        const ids = pendingPcs.map((pc) => twStr(pc.id));
        if (!ids.length) return;
        const i0 = allPcs.findIndex((x) => twStr(x.id) === ids[0]);
        if (i0 >= 0) setPage(Math.min(totalSpreads - 1, Math.floor(i0 / 2)));
        markMounted(ids);
        setOutId('');
        setDrag(null);
        setJustPasted(ids);
        setFocusId('');
        play('pasteall');
      };

      /* 右下角的硫酸纸封套：拆开 → 抽出一张相纸（同时册子翻到它的空相角那页） */
      const openEnv = () => {
        const top = pendingPcs[0];
        if (!top) return;
        const idx = allPcs.findIndex((x) => twStr(x.id) === twStr(top.id));
        if (idx >= 0) setPage(Math.min(totalSpreads - 1, Math.floor(idx / 2)));
        setOutId(twStr(top.id));
        setDrag(null);
        setJustPasted([]);
        setFocusId('');
        play('pull');
      };

      const newDown = (ev) => {
        newClickGuardRef.current = false;
        newDragRef.current = { x: twNum(ev && ev.clientX, 0), y: twNum(ev && ev.clientY, 0), moved: false };
        try {
          if (ev && ev.currentTarget && ev.currentTarget.setPointerCapture && ev.pointerId != null) ev.currentTarget.setPointerCapture(ev.pointerId);
        } catch (err) { /* ignore */ }
      };
      const newMove = (ev) => {
        const d = newDragRef.current;
        if (!d) return;
        const dx = twNum(ev && ev.clientX, 0) - d.x;
        const dy = twNum(ev && ev.clientY, 0) - d.y;
        if (!d.moved && Math.hypot(dx, dy) > 14) d.moved = true;
        if (d.moved) setDrag({ dx, dy });
      };
      const newUp = (ev) => {
        const d = newDragRef.current;
        newDragRef.current = null;
        if (!d) return;
        const dx = twNum(ev && ev.clientX, 0) - d.x;
        const dy = twNum(ev && ev.clientY, 0) - d.y;
        if (d.moved && Math.hypot(dx, dy) > 26) {
          newClickGuardRef.current = true;
          if (outId) pasteOne(outId);
        }
        setDrag(null);
      };
      const newClick = () => {
        if (newClickGuardRef.current) { newClickGuardRef.current = false; return; }
        if (outId) pasteOne(outId);
      };

      const pickStamp = (city, owned) => {
        const st = stampIdx[city.id];
        if (!owned || !st || !st.targetPc) {
          setShakeId(city.id);
          setAtlasTip((twStr(city.name) || '这座城') + ' · 还没寄到');
          play('deny');
          return;
        }
        setShakeId('');
        setAtlasTip('');
        setFocusId(twStr(st.targetPc.id));
        setOutId('');
        setJustPasted([]);
        setView('album');
        setPage(st.page);
        play('stamp');
        if (typeof p.onOpenPostcard === 'function') p.onOpenPostcard(st.targetPc, st.page);
      };

      /* ── 当前跨页与待贴卡 ── */
      const leftPc = allPcs[safePage * 2] || null;
      const rightPc = allPcs[safePage * 2 + 1] || null;
      const isEmptyAlbum = allPcs.length === 0;
      const outPc = outId ? (pendingPcs.find((pc) => twStr(pc.id) === outId) || null) : null;
      const justSet = new Set(justPasted || []);
      const stackPx = Math.max(3, Math.min(9, Math.round(2 + totalSpreads * 1.1)));
      const pendingIdx0 = pendingPcs.length ? allPcs.findIndex((pc) => twStr(pc.id) === twStr(pendingPcs[0].id)) : -1;
      const pendingPage = pendingIdx0 >= 0 ? Math.min(totalSpreads - 1, Math.floor(pendingIdx0 / 2)) : 0;
      const pendingOnPage = !!(leftPc && pendingSet.has(twStr(leftPc.id))) || !!(rightPc && pendingSet.has(twStr(rightPc.id)));

      /* ── 单张相纸卡 ── */
      const renderCard = (pc, slotIdx) => {
        const rarity = twRarityKey(pc.rarity);
        const kind = twStr(pc.kind) || 'city';
        const variant = twStr(pc.variant);
        const copyN = Math.max(0, Math.floor(twNum(pc.copies, 0)));
        const txt = twAlbCardText(pc);
        const km = twAlbKindMark(pc);
        const excerpt = twAlbExcerpt(pc, txt);
        const tilt = (slotIdx === 0 ? -1.15 : 1.05) + ((((safePage % 2) ? 0.5 : -0.35) * (slotIdx === 0 ? -1 : 1)));
        const isJust = justSet.has(twStr(pc.id));
        const isFocus = focusId && focusId === twStr(pc.id);
        const under = [];
        for (let i = 1; i <= Math.min(3, copyN); i += 1) under.push(h('span', { key: 'u' + i, className: 'tw-alb-under', style: { '--u': String(i) }, 'aria-hidden': 'true' }));
        return h('div', { className: 'tw-alb-slot tw-alb-slot-card', 'data-v7-slot': String(slotIdx), 'data-v7-slot-card': twStr(pc.id) },
          h('button', {
            type: 'button',
            key: 'card-' + twStr(pc.id),
            className: 'tw-alb-card tw-bk-card tw-alb-r-' + rarity.toLowerCase()
              + (kind !== 'city' ? ' tw-alb-k-' + kind : '') + (variant === 'night' ? ' tw-alb-night' : '')
              + (isJust ? ' tw-alb-just' : '') + (isFocus ? ' tw-alb-focus' : ''),
            'data-v5-book-card': twStr(pc.id),
            'data-v5-album-card': twStr(pc.id),
            'data-v5-kind': kind,
            'data-v5-rarity': rarity,
            'data-v5-variant': variant || undefined,
            'data-v5-copies': copyN ? String(copyN) : undefined,
            'data-v5-new': pc.isNew ? '1' : '0',
            'data-v7-card': twStr(pc.id),
            'data-v7-card-focus': isFocus ? '1' : undefined,
            'aria-label': '拿起来看：' + txt.head + '，' + rarity + (copyN ? '，复本 ×' + copyN : ''),
            title: '拿起来看',
            style: { '--tw-alb-tilt': tilt.toFixed(2) + 'deg' },
            onClick: (ev) => {
              if (ev && ev.stopPropagation) ev.stopPropagation();
              if (typeof p.onOpenPostcard === 'function') p.onOpenPostcard(pc, safePage);
            },
          },
            under.length ? under : null,
            h('span', { className: 'tw-alb-paper' },
              h('span', { className: 'tw-alb-tape tw-alb-tape-' + twAlbTapeTone(safePage * 2 + slotIdx), 'aria-hidden': 'true' }),
              h('span', { className: 'tw-alb-art' },
                h(TwAlbImg, {
                  className: 'tw-alb-img', src: twStr(pc.illustration), fallbackSrc: twStr(pc.photoSrc),
                  fallbackSrc2: pc.cityId ? twCityPhoto(pc.cityId) : '', alt: '', eager: true,
                  fallbackNode: twAlbFallbackArt(pc),
                }),
                variant === 'night' ? h('span', { className: 'tw-alb-nightveil', 'aria-hidden': 'true' }) : null,
                h('span', { className: 'tw-alb-phcorner tw-alb-phcorner-tl', 'aria-hidden': 'true' }),
                h('span', { className: 'tw-alb-phcorner tw-alb-phcorner-tr', 'aria-hidden': 'true' }),
                h('span', { className: 'tw-alb-phcorner tw-alb-phcorner-bl', 'aria-hidden': 'true' }),
                h('span', { className: 'tw-alb-phcorner tw-alb-phcorner-br', 'aria-hidden': 'true' }),
              ),
              h('span', { className: 'tw-alb-wax tw-alb-wax-' + rarity.toLowerCase(), 'data-v5-rarity-badge': rarity, 'aria-label': '稀有度 ' + rarity }, rarity),
              h('span', { className: 'tw-alb-cap' },
                h('span', { className: 'tw-alb-cap-row' },
                  km ? h('span', { className: 'tw-alb-kindtag tw-alb-kindtag-' + km.key, 'data-v5-kind-badge': km.key }, km.label) : null,
                  h('b', { className: 'tw-alb-city' }, txt.head),
                  h('span', { className: 'tw-alb-date' }, twStr(pc.dateText)),
                ),
                (txt.sub || copyN) ? h('span', { className: 'tw-alb-cap-sub' },
                  txt.sub ? h('span', { className: 'tw-alb-sub' }, txt.sub) : null,
                  copyN ? h('span', { className: 'tw-alb-copies', 'data-v5-copies-badge': String(copyN) }, '×' + copyN) : null,
                ) : null,
                excerpt ? h('span', { className: 'tw-alb-excerpt' }, excerpt) : null,
              ),
            ),
            isJust ? h('span', { className: 'tw-alb-slap', 'aria-hidden': 'true' }) : null,
            pc.isNew ? h('span', { className: 'tw-alb-newmark', 'data-v5-new-badge': '1' }, '新') : null,
          ),
        );
      };

      /* ── 空框：留给下一次 / 等你贴上 / 贴在这里（四角相角空着） ── */
      const renderEmptyFrame = (slotIdx, kind) => {
        const label = kind === 'target' ? '贴在这里' : (kind === 'pending' ? '等你贴上' : '留给下一次');
        const sub = kind === 'target' ? '相角已经空好了' : (kind === 'pending' ? '新到的相纸在封套里' : '留一张相纸的位置');
        return h('div', {
          className: 'tw-alb-slot tw-alb-slot-empty' + (kind === 'target' ? ' is-target' : '') + (kind === 'pending' ? ' is-pending' : ''),
          'data-v7-slot': String(slotIdx), 'data-v7-slot-empty': kind || '1',
        },
          h('div', { className: 'tw-alb-emptyframe' },
            h('span', { className: 'tw-alb-tape tw-alb-tape-sage', 'aria-hidden': 'true' }),
            h('span', { className: 'tw-alb-emptyframe-mark', 'aria-hidden': 'true' }, '✦'),
            h('span', { className: 'tw-alb-emptyframe-note' }, label),
            h('span', { className: 'tw-alb-emptyframe-sub' }, sub),
            h('span', { className: 'tw-alb-ec tw-alb-ec-tl', 'aria-hidden': 'true' }),
            h('span', { className: 'tw-alb-ec tw-alb-ec-tr', 'aria-hidden': 'true' }),
            h('span', { className: 'tw-alb-ec tw-alb-ec-bl', 'aria-hidden': 'true' }),
            h('span', { className: 'tw-alb-ec tw-alb-ec-br', 'aria-hidden': 'true' }),
          ),
        );
      };

      /* ── 装订中缝 ── */
      const gutterNode = h('div', { className: 'tw-alb-gutter', 'aria-hidden': 'true' },
        h('span', { className: 'tw-alb-stitch tw-alb-stitch-top' }),
        h('span', { className: 'tw-alb-stitch tw-alb-stitch-bot' }),
      );

      /* ── 一页（页码 + 贴纸 + 邮戳 + 内容 + 翻页角） ── */
      const renderPage = (side, pageNode) => {
        const slotIdx = side === 'left' ? 0 : 1;
        const pageNo = safePage * 2 + slotIdx + 1;
        const st = stickers.length && !isEmptyAlbum ? stickers[(safePage * 2 + slotIdx) % stickers.length] : null;
        return h('div', {
          key: side,
          className: 'tw-alb-page tw-alb-page-' + side + (isEmptyAlbum ? ' is-emptypage' : '') + (view === 'atlas' ? ' is-atlas' : ''),
          'data-v7-page': side,
        },
          h('span', { className: 'tw-alb-pageno', 'data-v7-page-no': String(pageNo) }, '第 ' + pageNo + ' 页'),
          st ? h('img', {
            className: 'tw-alb-stick tw-alb-stick-' + side, src: twStr(st.image), alt: '', draggable: false,
            'aria-hidden': 'true', 'data-v5-book-sticker': twStr(st.id || st.name || '1'),
            onError: (e) => { try { e.currentTarget.style.display = 'none'; } catch (err) { /* ignore */ } },
          }) : null,
          h('span', { className: 'tw-alb-postmark', 'aria-hidden': 'true' }, '邮'),
          h('div', { className: 'tw-alb-pagebody' }, pageNode),
          side === 'left'
            ? h('button', {
                type: 'button', className: 'tw-alb-turn tw-alb-turn-prev' + (safePage <= 0 ? ' is-off' : ''),
                'data-v5-action': 'book-prev', 'aria-label': '上一页', title: '上一页',
                disabled: safePage <= 0, onClick: turnPrev,
              }, h('span', { className: 'tw-alb-turn-arrow', 'aria-hidden': 'true' }, '‹'))
            : h('button', {
                type: 'button', className: 'tw-alb-turn tw-alb-turn-next' + (safePage >= totalSpreads - 1 ? ' is-off' : ''),
                'data-v5-action': 'book-next', 'aria-label': '下一页', title: '下一页',
                disabled: safePage >= totalSpreads - 1, onClick: turnNext,
              }, h('span', { className: 'tw-alb-turn-arrow', 'aria-hidden': 'true' }, '›')),
        );
      };

      /* ── 空册：一张空相纸 + 铅笔字「等它带第一张回来」 ── */
      const emptyAlbumLeft = h('div', { className: 'tw-alb-emptyblank' },
        h('span', { className: 'tw-alb-tape tw-alb-tape-sage', 'aria-hidden': 'true' }),
        h('span', { className: 'tw-alb-emptyblank-art', 'aria-hidden': 'true' }, h('i', null, '✦')),
        h('span', { className: 'tw-alb-emptyblank-line' }, '等它带第一张回来'),
        h('span', { className: 'tw-alb-emptyblank-sub' }, '这一页，先替它空着'),
        h('span', { className: 'tw-alb-phcorner tw-alb-phcorner-tl', 'aria-hidden': 'true' }),
        h('span', { className: 'tw-alb-phcorner tw-alb-phcorner-tr', 'aria-hidden': 'true' }),
        h('span', { className: 'tw-alb-phcorner tw-alb-phcorner-bl', 'aria-hidden': 'true' }),
        h('span', { className: 'tw-alb-phcorner tw-alb-phcorner-br', 'aria-hidden': 'true' }),
      );
      const emptyAlbumRight = h('div', { className: 'tw-alb-emptyalbum-next' },
        h('span', { className: 'tw-alb-emptystamp', 'aria-hidden': 'true' }, h('i', null, '？')),
        h('span', { className: 'tw-alb-emptyalbum-note' }, '留给下一次'),
        h('span', { className: 'tw-alb-emptyalbum-sub' }, '远方寄来的那张，会贴在这里'),
        h('span', { className: 'tw-alb-pencilline', 'aria-hidden': 'true' }),
      );

      const bodyFor = (side) => {
        if (isEmptyAlbum) return side === 'left' ? emptyAlbumLeft : emptyAlbumRight;
        const slotIdx = side === 'left' ? 0 : 1;
        const pc = slotIdx === 0 ? leftPc : rightPc;
        if (!pc) return renderEmptyFrame(slotIdx, 'next');
        if (pendingSet.has(twStr(pc.id))) return renderEmptyFrame(slotIdx, outId === twStr(pc.id) ? 'target' : 'pending');
        return renderCard(pc, slotIdx);
      };

      /* ── 待贴：只在「这一跨页有空相角」时出封套 + 都贴好；别的页只给一张「去贴新到 n 张」小签 ── */
      const envTop = pendingPcs[0] || null;
      const hasEnv = pendingOnPage;
      const envNode = envTop && pendingOnPage && !outId ? h('div', {
        className: 'tw-alb-envelope', 'data-v7-envelope': '1', 'data-v7-envelope-count': String(pendingCount),
      },
        h('button', {
          type: 'button', className: 'tw-alb-env-main', 'data-v7-envelope-open': '1',
          'aria-label': '刚寄到 ' + pendingCount + ' 张明信片，拆开贴进相角', title: '刚寄到 · 拆开看看',
          onClick: openEnv,
        },
          h('span', { className: 'tw-alb-env-thumb' },
            h(TwAlbImg, {
              className: 'tw-alb-env-img', src: twStr(envTop.illustration), fallbackSrc: twStr(envTop.photoSrc), alt: '', eager: true,
              fallbackNode: twAlbFallbackArt(envTop),
            }),
            h('span', { className: 'tw-alb-env-glass', 'aria-hidden': 'true' }),
          ),
          h('span', { className: 'tw-alb-env-copy' },
            h('b', { className: 'tw-alb-env-tag' }, '刚寄到 · ' + pendingCount + ' 张'),
            h('span', { className: 'tw-alb-env-cta' }, '拆开看看'),
          ),
          h('span', { className: 'tw-alb-env-seal', 'aria-hidden': 'true' }, '新'),
        ),
        pendingCount > 1 ? h('button', {
          type: 'button', className: 'tw-alb-env-all', 'data-v7-action': 'stick-all', onClick: pasteAll,
        }, '都贴好') : null,
      ) : null;

      const cueNode = envTop && !pendingOnPage && !outId ? h('button', {
        type: 'button', className: 'tw-alb-newcue', 'data-v7-action': 'goto-new', 'data-v7-newcount': String(pendingCount),
        'aria-label': '去贴新到 ' + pendingCount + ' 张明信片（翻到第 ' + (pendingPage + 1) + ' 页）', title: '翻到新到的那一页',
        onClick: () => goPage(pendingPage),
      },
        h('span', { className: 'tw-alb-newcue-dot', 'aria-hidden': 'true' }),
        h('span', { className: 'tw-alb-newcue-tag' }, '去贴新到 ' + pendingCount + ' 张'),
        h('span', { className: 'tw-alb-newcue-go', 'aria-hidden': 'true' }, '›'),
      ) : null;

      const pagesNode = h('div', { className: 'tw-alb-spread' + (isEmptyAlbum ? ' is-emptyalbum' : '') + (hasEnv ? ' has-envelope' : ''), 'data-v7-spread': '1', 'data-v5-book-stickers': stickers.length ? '1' : undefined },
        renderPage('left', bodyFor('left')),
        gutterNode,
        renderPage('right', bodyFor('right')),
        envNode,
        cueNode,
      );

      const leafNode = flip ? h('div', {
        key: 'leaf-' + String(flip.n),
        className: 'tw-alb-leaf tw-alb-leaf-' + flip.dir,
        'data-v7-flip': flip.dir,
        'aria-hidden': 'true',
        onAnimationEnd: () => setFlip(null),
      }, h('span', { className: 'tw-alb-leaf-face' })) : null;

      /* ── 集邮折页：6 大洲页签 + 分行折页（每折 5 列，最多 15 枚，邮票放大到 ~145px 宽） ── */
      const contButtons = [];
      contButtons.push(h('button', {
        type: 'button', key: 'cprev', className: 'tw-alb-cstep tw-alb-cstep-prev', 'data-v7-action': 'atlas-prev',
        'aria-label': '上一折', title: '上一折', onClick: () => stepFold(-1),
      }, '‹'));
      contStats.forEach((c) => {
        contButtons.push(h('button', {
          type: 'button', key: c.key,
          className: 'tw-alb-contab' + (c.key === atlasCont ? ' is-on' : ''),
          'data-v7-continent-tab': c.key, 'data-v7-cont-total': String(c.total), 'data-v7-cont-lit': String(c.lit),
          'aria-pressed': c.key === atlasCont ? 'true' : 'false',
          'aria-label': c.label + '，已点亮 ' + c.lit + ' / ' + c.total,
          onClick: () => {
            const target = firstFoldOf(c.key);
            if (target === safeFold) return;
            setAtlasFold(target);
            setAtlasTip('');
            setShakeId('');
            play('tab');
          },
        }, h('b', null, c.label), h('small', null, c.lit + '/' + c.total)));
      });
      contButtons.push(h('button', {
        type: 'button', key: 'cnext', className: 'tw-alb-cstep tw-alb-cstep-next', 'data-v7-action': 'atlas-next',
        'aria-label': '下一折', title: '下一折', onClick: () => stepFold(1),
      }, '›'));

      const atlasPanels = atlasFolds.map((fold, fi) => {
        return h('div', {
          key: 'panel-' + fold.key + '-' + fold.idx,
          className: 'tw-alb-stampgridwrap',
          hidden: fi !== safeFold,
          'data-v7-continent-panel': fold.key,
          'data-v7-fold-panel': String(fi),
        }, h('div', {
          className: 'tw-alb-stampgrid', role: 'group',
          style: { '--tw-rows': String(fold.rows || 1), '--tw-cols': String(fold.cols || 5) },
          'aria-label': fold.label + (fold.total > 1 ? ' 第 ' + (fold.idx + 1) + ' 折' : '') + '的城邮票',
        },
          fold.cities.map((city, i) => {
            const st = stampIdx[city.id] || {};
            return h(TwAlbStamp, {
              key: 'st-' + city.id, city, owned: !!st.owned, dateText: st.dateText, src: st.img, fb: st.fb,
              index: i, shake: shakeId === city.id, eager: fi === safeFold, onPick: pickStamp,
            });
          }),
        ));
      });

      const atlasNode = h('div', {
        className: 'tw-alb-atlas', 'data-v7-foldout': '1',
        'data-v5-book-city-count': String(cityCount),
        'data-v7-lit-count': String(litCount),
        'data-v7-atlas-total': String(atlasTotal),
        'data-v7-continent': atlasCont,
        'data-v7-fold': String(safeFold + 1), 'data-v7-fold-total': String(atlasFolds.length),
        'data-v7-fold-in-continent': String(foldRow.idx + 1),
        'data-v7-folds-in-continent': String(foldRow.total),
      },
        h('img', { className: 'tw-alb-atlas-mapbg', src: twAlbMapSrc(), alt: '', 'aria-hidden': 'true', draggable: false }),
        h('div', { className: 'tw-alb-atlas-head' },
          h('span', { className: 'tw-alb-mapchip', 'aria-hidden': 'true' },
            h(TwAlbImg, {
              className: 'tw-alb-mapimg', src: twAlbMapSrc(), fallbackSrc: twArt('map-world.jpg'), alt: '', eager: true,
              fallbackNode: h('span', { className: 'tw-alb-mapfb' }, '图'),
            }),
            h('span', { className: 'tw-alb-mapchip-tape' }),
          ),
          h('div', { className: 'tw-alb-atlas-titles' },
            h('b', { className: 'tw-alb-atlas-title' }, '世界集邮折页'),
            h('small', { className: 'tw-alb-atlas-sub' }, '六大洲 · 一百枚'),
          ),
          foldRow.total > 1 ? h('span', { className: 'tw-alb-foldtag', 'data-v7-fold-tag': '1' }, '第 ' + (foldRow.idx + 1) + ' / ' + foldRow.total + ' 折') : null,
          h('div', { className: 'tw-alb-plaque', 'data-v7-lit-count': String(litCount) },
            h('span', { className: 'tw-alb-plaque-label' }, '已点亮'),
            h('b', { className: 'tw-alb-plaque-num' }, String(litCount)),
            h('i', { 'aria-hidden': 'true' }, '/'),
            h('span', { className: 'tw-alb-plaque-total' }, String(atlasTotal)),
          ),
        ),
        h('div', { className: 'tw-alb-conttabs', role: 'group', 'aria-label': '六大洲邮票页签' }, contButtons),
        h('div', { className: 'tw-alb-stampwrap' }, atlasPanels),
        h('div', { className: 'tw-alb-atlasfoot' },
          h('span', { className: 'tw-alb-legend' },
            h('i', { className: 'tw-alb-legend-void', 'aria-hidden': 'true' }),
            h('span', null, '空票 · 还没寄到'),
            h('i', { className: 'tw-alb-legend-ring', 'aria-hidden': 'true' }),
            h('span', null, '红圈印 · 已到'),
          ),
          h('span', { className: 'tw-alb-foldinfo', 'data-v7-fold-info': '1' }, foldRow.total > 1 ? (foldRow.label + ' · 第 ' + (foldRow.idx + 1) + ' / ' + foldRow.total + ' 折') : foldRow.label),
        ),
        atlasTip ? h('div', { className: 'tw-alb-atlastip', 'data-v7-atlas-tip': '1', role: 'status', 'aria-live': 'polite' }, atlasTip) : null,
      );

      /* ── 新到明信片从封套里抽出来：贴在相角里 ── */
      const outTxt = outPc ? twAlbCardText(outPc) : null;
      const newLayerNode = outPc ? h('div', {
        className: 'tw-alb-newlayer', 'data-v7-newlayer': '1',
        onClick: (ev) => { if (ev.target === ev.currentTarget) { setOutId(''); setDrag(null); } },
      },
        h('div', { className: 'tw-alb-newstage' },
          h('button', {
            type: 'button',
            className: 'tw-alb-newcard' + (drag ? ' is-dragging' : ''),
            'data-v7-lift': twStr(outPc.id),
            'data-v5-album-card': twStr(outPc.id),
            'data-v5-kind': twStr(outPc.kind) || 'city',
            'data-v5-rarity': twRarityKey(outPc.rarity),
            'data-v5-new': '1',
            'aria-label': '把这张明信片贴进相角：' + outTxt.head,
            title: '贴进册子',
            style: drag ? { transform: 'translate(' + Math.round(drag.dx) + 'px,' + Math.round(drag.dy) + 'px) rotate(-2.2deg)' } : undefined,
            onClick: newClick,
            onPointerDown: newDown, onPointerMove: newMove, onPointerUp: newUp,
            onPointerCancel: () => { newDragRef.current = null; setDrag(null); },
          },
            h('span', { className: 'tw-alb-newpaper' },
              h('span', { className: 'tw-alb-newart' },
                h(TwAlbImg, {
                  className: 'tw-alb-img', src: twStr(outPc.illustration), fallbackSrc: twStr(outPc.photoSrc), alt: '', eager: true,
                  fallbackNode: twAlbFallbackArt(outPc),
                }),
              ),
              h('span', { className: 'tw-alb-newcap' },
                h('span', { className: 'tw-alb-newcaprow' },
                  h('b', { className: 'tw-alb-newcity' }, outTxt.head),
                  h('span', { className: 'tw-alb-newdate' }, twStr(outPc.dateText)),
                ),
                outTxt.sub ? h('span', { className: 'tw-alb-newsub' }, outTxt.sub) : null,
                outPc.note ? h('span', { className: 'tw-alb-newnote' }, twStr(outPc.note)) : null,
              ),
            ),
            h('span', { className: 'tw-alb-newwax tw-alb-wax-' + twRarityKey(outPc.rarity).toLowerCase(), 'aria-hidden': 'true' }, twRarityKey(outPc.rarity)),
          ),
          h('div', { className: 'tw-alb-newprompt' },
            h('span', { className: 'tw-alb-newtag' }, pendingCount > 1 ? ('新到 · 还有 ' + pendingCount + ' 张') : '新到的一封'),
            h('button', {
              type: 'button', ref: stickBtnRef, className: 'tw-alb-stickbtn', 'data-v7-action': 'stick-one', 'data-v7-stick': twStr(outPc.id),
              onClick: () => pasteOne(twStr(outPc.id)),
            }, '贴进册子'),
            h('span', { className: 'tw-alb-newhint' }, '拖到相角，或按 Enter'),
            h('button', {
              type: 'button', className: 'tw-alb-newcancel', 'data-v7-action': 'new-close',
              onClick: () => { setOutId(''); setDrag(null); play('pull'); },
            }, '先放回封套'),
          ),
        ),
      ) : null;

      /* ── 书脊（布面压纹 + 竖题 + 静音小喇叭） ── */
      const muteBtn = h('button', {
        type: 'button', className: 'tw-alb-mute' + (muted ? ' is-muted' : ''),
        'data-v7-action': 'mute', 'data-v7-muted': muted ? '1' : '0',
        'aria-label': muted ? '打开册子里的声音' : '让册子安静', 'aria-pressed': muted ? 'true' : 'false',
        title: muted ? '打开声音' : '静音',
        onClick: toggleMute,
      },
        h('svg', { viewBox: '0 0 24 24', width: '15', height: '15', 'aria-hidden': 'true', focusable: 'false' },
          h('path', { d: 'M4 9.2h3.4L12 5.6v12.8L7.4 14.8H4z', fill: 'currentColor' }),
          h('path', { className: 'tw-alb-mute-wave', d: 'M15.2 8.7a4.7 4.7 0 0 1 0 6.6M17.9 6.3a8 8 0 0 1 0 11.4', fill: 'none', stroke: 'currentColor', strokeWidth: '1.7', strokeLinecap: 'round' }),
        ),
        h('i', { className: 'tw-alb-mute-slash', 'aria-hidden': 'true' }),
      );

      /* ── 右侧书签：明信片册 / 世界集邮 / 旅行手账 / 合上 / 邮票夹 ── */
      const railNode = h('div', { className: 'tw-alb-rail' },
        h('button', { type: 'button', className: 'tw-alb-close', 'data-v5-action': 'close', 'aria-label': '合上明信片册', title: '合上', onClick: closeBook },
          h('span', { className: 'tw-alb-close-txt' }, '合上'),
        ),
        h('div', { className: 'tw-alb-tabs', role: 'group', 'aria-label': '册边书签' },
          h('button', {
            type: 'button', className: 'tw-alb-tab tw-alb-tab-album' + (view === 'album' ? ' is-on' : ''),
            'data-v5-book-tab': 'album', 'data-v7-action': 'tab-album',
            'aria-pressed': view === 'album' ? 'true' : 'false', title: '翻回明信片册',
            onClick: () => switchView('album'),
          }, '明信片册'),
          h('button', {
            type: 'button', className: 'tw-alb-tab tw-alb-tab-atlas' + (view === 'atlas' ? ' is-on' : ''),
            'data-v5-book-tab': 'atlas', 'data-v7-action': 'tab-atlas',
            'aria-pressed': view === 'atlas' ? 'true' : 'false', title: '摊开世界集邮折页',
            onClick: () => switchView('atlas'),
          }, '世界集邮'),
          h('button', {
            type: 'button', className: 'tw-alb-tab tw-alb-tab-journal',
            'data-v5-book-tab': 'journal', 'data-v5-action': 'open-journal', title: '翻开旅行手账',
            onClick: openJournal,
          }, '旅行手账'),
        ),
        h('span', { className: 'tw-alb-railfill', 'aria-hidden': 'true' }),
        h('div', {
          className: 'tw-alb-stampclip', 'data-v5-book-stamps': String(stampsNum),
          role: 'note', 'aria-label': '邮票夹，' + stampsNum + ' 枚', title: '邮票夹 · ' + stampsNum + ' 枚',
        },
          h('span', { className: 'tw-alb-clip', 'aria-hidden': 'true' }),
          h('span', { className: 'tw-alb-ministamp' },
            h('b', null, String(stampsNum)),
            h('small', null, '邮票'),
          ),
        ),
      );

      const bookCls = 'tw-alb-book tw-book' + (view === 'atlas' ? ' is-atlas' : '') + (isEmptyAlbum ? ' is-empty' : '');
      const statsText = '册中 ' + allPcs.length + ' 张明信片，点亮 ' + cityCount + ' 座城，另有复本 ' + copiesTotal + ' 张。';

      return h('div', {
        ref: rootRef,
        className: 'tw-veil tw-alb-veil' + (view === 'atlas' ? ' is-atlas' : '') + (outId ? ' is-newopen' : ''),
        'data-v5-overlay': 'book',
        'data-v7-album': '1',
        'data-v5-book-book': '1',
        'data-v5-book-page': String(safePage),
        'data-v5-book-total': String(totalSpreads),
        'data-v5-book-spread': String(safePage + 1),
        'data-v5-book-kind': 'spread',
        'data-v5-book-view': view,
        'data-v5-book-album-count': String(allPcs.length),
        'data-v5-book-city-count': view === 'album' ? String(cityCount) : undefined,
        'data-v7-pending-count': String(pendingCount),
        'data-v7-muted': muted ? '1' : '0',
        'data-v7-focus': focusId || undefined,
        'data-v7-turning': flip ? flip.dir : undefined,
        'data-v7-empty': isEmptyAlbum ? 'album' : undefined,
        role: 'dialog', 'aria-modal': 'true', 'aria-label': '桌上摊开的旅行明信片册',
        tabIndex: 0, onKeyDown,
        onClick: (ev) => { if (ev && ev.target === ev.currentTarget) closeBook(); },
      },
        h('img', { className: 'tw-alb-backdrop', src: twArt('room-v5.jpg'), alt: '', 'aria-hidden': 'true', draggable: false }),
        h('div', { className: 'tw-alb-desklight', 'aria-hidden': 'true' }),
        h('div', {
          className: 'tw-alb-stage',
          onClick: (ev) => { if (ev && ev.target === ev.currentTarget) closeBook(); },
        },
          h('div', { className: 'tw-alb-wrap' },
            h('div', { className: bookCls },
              h('span', { className: 'tw-alb-cover', 'aria-hidden': 'true' }),
              h('div', { className: 'tw-alb-spine' },
                muteBtn,
                h('div', { className: 'tw-alb-spine-mark', 'aria-hidden': 'true' }, h('i', null, '✦')),
                h('div', { className: 'tw-alb-spine-title', 'aria-hidden': 'true' },
                  h('small', null, '鲨猪的'),
                  h('b', null, '旅行明信片册'),
                ),
                h('span', { className: 'tw-alb-spine-rule', 'aria-hidden': 'true' }),
                h('span', { className: 'tw-alb-spine-vol', 'aria-hidden': 'true' }, 'VOL. Ⅰ'),
              ),
              h('div', { className: 'tw-alb-pages', style: { '--tw7-stack': stackPx + 'px' } },
                view === 'atlas' ? atlasNode : pagesNode,
                view === 'album' ? leafNode : null,
              ),
              newLayerNode,
            ),
            railNode,
          ),
        ),
        h('span', { className: 'tw-alb-sr', 'data-v5-book-count': String(safePage + 1), 'data-v5-book-stats': '1' }, statsText),
      );
    }
