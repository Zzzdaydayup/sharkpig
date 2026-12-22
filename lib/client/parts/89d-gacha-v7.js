    /* ═══════════════════════════════════════════════════════════════════
     * V7 · 夜场「慢吞吞扭蛋剧场」—— TwGachaCinemaV7（89d-gacha-v7.js）
     *
     * 结构：夜场大舞台（深靛/黄铜/木台/纸云/灯串）+ 机台是主角；
     * 投币 → 摇柄棘轮 → 玻璃球翻涌 → 胶囊滚落木台 → 点蛋开壳 → 稀有度揭示 → 结算。
     *  - 结果先落数据（run/opened 状态 + data-v5-* 锚点），演出只是叠加的呈现层；
     *  - 跳过 / reduced-motion = 清定时器、全部 opened、直达结算，不重发请求、不丢结果；
     *  - SSR：暗场→金缝→光爆/光柱/46 金粒/2–3px 震屏→八只 SSR 各自母题→大图+名字+UP/初见/铜印；
     *    升阶（第 2 / 4 份）再炸一次；
     *  - 十连：10 颗依次落盘；逐颗开 / 全部打开（快速连开）/ 全程跳过 → 5×2 结算托盘；
     *  - WebAudio 合成全部音效（无音频文件）；可一键静音并持久；Canvas2D 粒子（DPR≤2，rAF 清理）。
     * 不改 /life/capsule 概率/保底/花费语义；全部请求仍走 p.act。
     * ═══════════════════════════════════════════════════════════════════ */

    const TW_GC_SSR_PARTICLES = 46; // 30–50 枚金粒（金箔/纸屑）
    const TW_GC_MOTIFS = {
      sun_lamp: { key: 'sun', world: '金色日出', colors: ['255,214,130', '255,176,86', '255,244,200'], deco: 'sun' },
      cloud: { key: 'cloud', world: '糖霜星雨', colors: ['255,238,214', '202,226,255', '255,196,214'], deco: 'cloud' },
      moon_cat: { key: 'moon', world: '月夜星屑', colors: ['210,220,255', '172,184,255', '255,240,200'], deco: 'moon' },
      crane: { key: 'crane', world: '飞信纸鹤', colors: ['255,238,208', '236,170,130', '255,214,160'], deco: 'crane' },
      dew: { key: 'dew', world: '露水萤光', colors: ['170,236,190', '214,255,214', '120,212,192'], deco: 'dew' },
      star_snail: { key: 'snail', world: '银河旋臂', colors: ['222,190,255', '255,222,150', '172,150,255'], deco: 'snail' },
      chime_ray: { key: 'ray', world: '风铃水波', colors: ['170,226,255', '120,200,240', '232,250,255'], deco: 'ray' },
      tea_time: { key: 'tea', world: '钟表蒸汽', colors: ['255,212,150', '222,172,112', '255,236,202'], deco: 'tea' },
      // 「旅装季」第二系列 8 只 SSR：沿用八套母题结构，换专属母题词/配色（64 只池兼容）。
      suitcase_sprite: { key: 'sun', world: '行囊启程', colors: ['255,224,160', '236,168,96', '255,244,214'], deco: 'sun' },
      atlas_moth: { key: 'moon', world: '地图夜航', colors: ['206,220,255', '160,180,255', '255,236,190'], deco: 'moon' },
      ticket_grub: { key: 'crane', world: '车票叠叠', colors: ['255,236,206', '232,166,128', '255,216,166'], deco: 'crane' },
      postmark_bird: { key: 'crane', world: '邮戳飞鸟', colors: ['255,230,198', '236,150,118', '255,214,166'], deco: 'crane' },
      harbor_lighthouse: { key: 'ray', world: '海港灯塔', colors: ['176,230,255', '126,200,242', '236,250,255'], deco: 'ray' },
      cloud_cable: { key: 'cloud', world: '云上缆车', colors: ['236,244,255', '200,222,255', '255,202,224'], deco: 'cloud' },
      raincoat_sprite: { key: 'dew', world: '雨衣小雨', colors: ['180,238,206', '224,255,222', '132,214,196'], deco: 'dew' },
      stargazer: { key: 'snail', world: '观星银河', colors: ['220,192,255', '255,224,154', '178,154,255'], deco: 'snail' },
    };
    const TW_GC_MOTIF_FALLBACK = { key: 'star', world: '星屑', colors: ['255,222,150', '255,240,200', '222,202,255'], deco: 'sun' };

    function twGcMotifOf(id) {
      return TW_GC_MOTIFS[twStr(id)] || TW_GC_MOTIF_FALLBACK;
    }

    function twGcIsReduced() {
      try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
      } catch (err) { return false; }
    }

    function twGcQuickAscend(res) {
      if (!res || res.isNew) return false;
      const n = Math.max(1, Math.floor(twNum(res.copies, 1)));
      return n === 2 || n === 4;
    }

    /** 羁绊状态（三阶）：1 份初见 / 2–3 份熟悉 / 4 份以上旅伴；old→new。 */
    function twGcBondInfo(res) {
      const r = res || {};
      const n = Math.max(1, Math.floor(twNum(r.copies, 1)));
      const isNew = !!r.isNew || n <= 1;
      const bond = isNew ? 1 : Math.max(1, Math.min(3, Math.floor(twNum(r.bond, 0)) || twBondLevel(n)));
      const prevBond = isNew ? 0 : twBondLevel(Math.max(0, n - 1));
      return {
        copies: n, isNew, bond, prevBond,
        prevName: twBondName(prevBond), name: twBondName(bond) || '初见',
        ascend: !isNew && bond > prevBond,
        full: !isNew && n > 4,
      };
    }

    function twGcBondText(res) {
      const b = twGcBondInfo(res);
      if (b.isNew) return '第一位住进小生灵柜';
      if (b.full) return '羁绊已满 · 旅伴';
      return '羁绊 +1 · ' + b.name;
    }

    function twGcStatusBadge(res) {
      const b = twGcBondInfo(res);
      if (b.isNew) return 'NEW · 初遇';
      if (b.ascend) return '升阶 · ' + b.prevName + ' → ' + b.name;
      return '';
    }

    /** 三枚羁绊铜印（初见/熟悉/旅伴），亮到当前阶；只做视觉，data-v5-bond* 在结果卡根节点。 */
    function twGcSeals(res, opts) {
      const b = twGcBondInfo(res);
      const names = ['初见', '熟悉', '旅伴'];
      return h('span', { className: 'tw-gc-seals' + (opts && opts.large ? ' tw-gc-seals-lg' : '') },
        names.map((nm, i) => {
          const lv = i + 1;
          const on = lv <= b.bond;
          return h('span', {
            key: nm,
            className: 'tw-gc-seal' + (on ? ' tw-gc-seal-on' : ' tw-gc-seal-off') + (lv === b.bond ? ' tw-gc-seal-cur' : ''),
            title: '羁绊 · ' + nm + (on ? '（已点亮）' : '（未点亮）'),
          },
            h('i', { className: 'tw-gc-seal-ring', 'aria-hidden': 'true' }),
            h('b', null, nm),
          );
        }),
      );
    }

    function twGcGainText(results) {
      const list = twList(results);
      const anyNew = list.some((r) => r.isNew);
      const allNew = list.length > 0 && list.every((r) => r.isNew);
      if (allNew) return '都是新朋友，住进来啦';
      if (anyNew) return '收好这一轮，柜子里又热闹了一点';
      return '羁绊又深了一点';
    }

    /* ───────────── V7 邮局上新 / 本周小报：只读内容视图（缺数据安全降级，不碰概率/价格/余额） ───────────── */

    const TW_GC_WEEK_FALLBACK = {
      headline: '夜班邮差把新到的包裹，轻轻放在你门口',
      deck: '邮局这周照旧慢吞吞：茶在炉上温着，信在桌上晾着。报纸还带着一点油墨香，慢慢看。',
      ps: '下期预告：邮袋里还剩半块饼干，和一段没讲完的路。',
      sign: '慢递邮局 · 夜班邮差',
    };
    // 本周小报的已读标记（localStorage；只记「哪一期看过」：「featuredId:issueNo」）。存储不可用就一直显示 NEW，不崩。
    const TW_GC_WEEKLY_SEEN_KEY = 'sharkpig-games:gacha-weekly-seen-v1';

    function twGcWeekKey(week) {
      const w = week && typeof week === 'object' ? week : {};
      const fid = twStr(w.featured && w.featured.id).trim();
      const no = Math.floor(twNum(w.issueNo, 0));
      return (fid || no) ? (fid + ':' + no) : '';
    }

    function twGcWeekSeenLoad() {
      try {
        if (typeof localStorage === 'undefined') return '';
        return twStr(localStorage.getItem(TW_GC_WEEKLY_SEEN_KEY)).trim();
      } catch (err) { return ''; }
    }

    function twGcWeekSeenSave(key) {
      try {
        if (key && typeof localStorage !== 'undefined') localStorage.setItem(TW_GC_WEEKLY_SEEN_KEY, key);
      } catch (err) { /* 无痕/禁用存储：本次会话仍靠 state 把 NEW 收起来 */ }
    }

    /** 按 id 找 catalog 里的卡面（只读；找不到返回 null）。 */
    function twGcCharmOf(caps, id) {
      const key = twStr(id).trim();
      if (!key) return null;
      const catalog = twList(caps && caps.catalog);
      for (let i = 0; i < catalog.length; i += 1) {
        const c = catalog[i];
        if (c && twStr(c.id) === key) return c;
      }
      return null;
    }

    /** 取一张 charm 的小传（catalog.lore → weekly 里的内容兜底；都没有返回 ''）。 */
    function twGcLoreOf(caps, id) {
      const key = twStr(id).trim();
      if (!key) return '';
      const c = twGcCharmOf(caps, key);
      if (c && twStr(c.lore)) return twStr(c.lore);
      const w = caps && caps.weekly && typeof caps.weekly === 'object' && !Array.isArray(caps.weekly) ? caps.weekly : null;
      if (w) {
        const list = [w.featured].concat(twList(w.arrivals));
        for (let i = 0; i < list.length; i += 1) {
          const it = list[i];
          if (it && twStr(it.id) === key && twStr(it.lore || it.story)) return twStr(it.lore || it.story);
        }
      }
      return '';
    }

    /** 取邮差便笺（只有 SSR 有；缺数据返回 ''）。 */
    function twGcNoteOf(caps, id) {
      const key = twStr(id).trim();
      if (!key) return '';
      const c = twGcCharmOf(caps, key);
      if (c && twStr(c.note)) return twStr(c.note);
      const w = caps && caps.weekly && typeof caps.weekly === 'object' && !Array.isArray(caps.weekly) ? caps.weekly : null;
      if (w && w.featured && twStr(w.featured.id) === key && twStr(w.featured.note)) return twStr(w.featured.note);
      return '';
    }

    /** 把一张周报卡片洗成安全形状：优先用服务端给的内容，缺了按 id 从 catalog 补；story 缺省退回 quip。 */
    function twGcWeekCard(raw, caps, fallbackId) {
      const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const id = twStr(src.id || src.charmId || fallbackId).trim();
      const cat = twGcCharmOf(caps, id);
      const quip = twStr(src.quip) || (cat && twStr(cat.quirk)) || '';
      const lore = twStr(src.lore || src.story) || (cat && twStr(cat.lore)) || '';
      return {
        id: id || 'charm',
        name: twStr(src.name) || (cat && twStr(cat.name)) || '小生灵',
        rarity: twRarityKey(src.rarity || (cat && cat.rarity)),
        quip,
        image: twStr(src.image) || (cat && twStr(cat.image)) || '',
        lore: lore || quip,
        note: twStr(src.note) || (cat && twStr(cat.note)) || '',
      };
    }

    /**
     * 本周小报视图：有 caps.weekly 就用它（服务端按 7 天桶轮换）；没有就按 featured 在目录里的位置
     * 确定性地补 3 位新到（非当期 SSR + SR + R）并回退到静态刊头。缺 catalog 也返回可用空结构，不抛错。
     */
    function twGcWeeklyOf(caps) {
      const c = caps && typeof caps === 'object' ? caps : {};
      const catalog = twList(c.catalog);
      const rawW = c.weekly && typeof c.weekly === 'object' && !Array.isArray(c.weekly) ? c.weekly : null;
      const featuredCat = twGcCharmOf(c, c.featuredId)
        || (c.featured && typeof c.featured === 'object' ? c.featured : null)
        || catalog.find((x) => x && x.rarity === 'SSR') || catalog[0] || null;
      const featuredId = twStr((featuredCat && featuredCat.id) || c.featuredId || (rawW && rawW.featured && rawW.featured.id)).trim();
      const rawF = rawW && rawW.featured && typeof rawW.featured === 'object' ? rawW.featured : null;
      const featured = twGcWeekCard(rawF, caps, featuredId);
      if (!featured.note && featured.quip) featured.note = '邮差这一页还没写完，先记下它的小习惯：' + featured.quip + '。';
      const arrivals = [];
      const used = {};
      used[featured.id] = true;
      if (rawW && Array.isArray(rawW.arrivals)) {
        rawW.arrivals.forEach((it) => {
          if (arrivals.length >= 3) return;
          const id = twStr(it && (it.id || it.charmId)).trim();
          if (!id || used[id]) return;
          arrivals.push(twGcWeekCard(it, caps, id));
          used[id] = true;
        });
      }
      if (arrivals.length < 3) {
        const fIdx = Math.max(0, catalog.findIndex((x) => x && twStr(x.id) === featured.id));
        const pools = [
          catalog.filter((x) => x && x.rarity === 'SSR' && twStr(x.id) !== featured.id),
          catalog.filter((x) => x && x.rarity === 'SR'),
          catalog.filter((x) => x && x.rarity === 'R'),
        ];
        for (let p = 0; p < pools.length && arrivals.length < 3; p += 1) {
          const pool = pools[p];
          if (!pool.length) continue;
          let idx = (fIdx + p * 5 + 1) % pool.length;
          for (let k = 0; k < pool.length && used[twStr(pool[idx] && pool[idx].id)]; k += 1) idx = (idx + 1) % pool.length;
          const pick = pool[idx];
          const pid = twStr(pick && pick.id).trim();
          if (!pid || used[pid]) continue;
          arrivals.push(twGcWeekCard(null, caps, pid));
          used[pid] = true;
        }
      }
      for (let i = 0; arrivals.length < 3 && i < catalog.length; i += 1) {
        const cid = twStr(catalog[i] && catalog[i].id).trim();
        if (!cid || used[cid]) continue;
        arrivals.push(twGcWeekCard(null, caps, cid));
        used[cid] = true;
      }
      const rawIssue = rawW ? Math.floor(twNum(rawW.issueNo, 0)) : 0;
      const issueNo = rawIssue >= 1 && rawIssue <= 999
        ? rawIssue
        : ((Math.max(0, catalog.findIndex((x) => x && twStr(x.id) === featured.id)) % 99) + 1);
      return {
        issueNo,
        headline: twStr(rawW && rawW.headline) || TW_GC_WEEK_FALLBACK.headline,
        deck: twStr(rawW && rawW.deck) || TW_GC_WEEK_FALLBACK.deck,
        ps: twStr(rawW && rawW.ps) || TW_GC_WEEK_FALLBACK.ps,
        sign: twStr(rawW && rawW.sign) || TW_GC_WEEK_FALLBACK.sign,
        featured,
        arrivals,
      };
    }

    /* ───────────── V7 音效：WebAudio 全合成（无音频文件），异常时静默 ───────────── */

    function twGcCreateSfx() {
      let ac = null;
      let master = null;
      let noiseBuf = null;
      let dead = false;
      const view = typeof window !== 'undefined' ? window : {};
      const nowOf = (c) => {
        try { const n = c.currentTime; return (typeof n === 'number' && isFinite(n)) ? n : 0; } catch (err) { return 0; }
      };
      const ensure = () => {
        if (dead) return null;
        try {
          if (ac) {
            if (ac.state === 'suspended' && typeof ac.resume === 'function') { try { ac.resume(); } catch (err) { /* ignore */ } }
            return ac;
          }
          const AC = view.AudioContext || view.webkitAudioContext;
          if (typeof AC !== 'function') return null;
          ac = new AC();
          master = ac.createGain();
          try { master.gain.value = 0.2; } catch (err) { /* ignore */ }
          master.connect(ac.destination);
          return ac;
        } catch (err) { ac = null; master = null; return null; }
      };
      const set = (prm, v, t) => {
        try { if (prm && typeof prm.setValueAtTime === 'function') prm.setValueAtTime(v, t); else if (prm) prm.value = v; } catch (err) { /* ignore */ }
      };
      const lin = (prm, v, t) => {
        try { if (prm && typeof prm.linearRampToValueAtTime === 'function') prm.linearRampToValueAtTime(v, t); else if (prm) prm.value = v; } catch (err) { /* ignore */ }
      };
      const exp = (prm, v, t) => {
        try { if (prm && typeof prm.exponentialRampToValueAtTime === 'function') prm.exponentialRampToValueAtTime(v, t); else if (prm) prm.value = v; } catch (err) { /* ignore */ }
      };
      const tone = (c, t0, freq, dur, opt) => {
        const o = opt || {};
        const osc = c.createOscillator();
        const g = c.createGain();
        try { osc.type = o.type || 'sine'; } catch (err) { /* ignore */ }
        set(osc.frequency, Math.max(20, freq), t0);
        if (o.to) exp(osc.frequency, Math.max(20, o.to), t0 + dur);
        const peak = Math.max(0.0002, o.gain == null ? 0.05 : o.gain);
        set(g.gain, 0.0001, t0);
        exp(g.gain, peak, t0 + Math.min(0.025, Math.max(0.008, dur * 0.2)));
        exp(g.gain, 0.0001, t0 + dur);
        osc.connect(g);
        g.connect(master);
        try { osc.start(t0); } catch (err) { /* ignore */ }
        try { osc.stop(t0 + dur + 0.05); } catch (err) { /* ignore */ }
      };
      const getNoise = (c) => {
        if (noiseBuf) return noiseBuf;
        try {
          const rate = c.sampleRate || 44100;
          const len = Math.max(1, Math.floor(rate * 1.2));
          noiseBuf = c.createBuffer(1, len, rate);
          const data = noiseBuf.getChannelData(0);
          let s = 0x2f6e2b1;
          for (let i = 0; i < len; i += 1) {
            s = (s * 1664525 + 1013904223) >>> 0;
            data[i] = (s / 2147483648) - 1;
          }
        } catch (err) { noiseBuf = null; }
        return noiseBuf;
      };
      const hiss = (c, t0, dur, opt) => {
        const o = opt || {};
        const buf = getNoise(c);
        if (!buf) return;
        const src = c.createBufferSource();
        src.buffer = buf;
        try { src.loop = true; } catch (err) { /* ignore */ }
        let node = src;
        if (typeof c.createBiquadFilter === 'function') {
          try {
            const filt = c.createBiquadFilter();
            filt.type = o.type || 'bandpass';
            set(filt.frequency, o.freq || 1200, t0);
            if (o.to) exp(filt.frequency, o.to, t0 + dur);
            if (o.q != null) set(filt.Q, o.q, t0);
            src.connect(filt);
            node = filt;
          } catch (err) { node = src; }
        }
        const g = c.createGain();
        const peak = Math.max(0.0002, o.gain == null ? 0.05 : o.gain);
        set(g.gain, 0.0001, t0);
        exp(g.gain, peak, t0 + Math.min(0.03, Math.max(0.008, dur * 0.28)));
        exp(g.gain, 0.0001, t0 + dur);
        node.connect(g);
        g.connect(master);
        try { src.start(t0); } catch (err) { /* ignore */ }
        try { src.stop(t0 + dur + 0.05); } catch (err) { /* ignore */ }
      };
      const play = (fn) => {
        if (dead) return;
        const c = ensure();
        if (!c) return;
        try { fn(c, nowOf(c)); } catch (err) { /* 无 AudioContext / 节点不支持：静默降级 */ }
      };

      return {
        click() {
          play((c, t) => { tone(c, t, 900, 0.045, { type: 'triangle', gain: 0.028 }); });
        },
        coin() {
          play((c, t) => {
            tone(c, t, 2350, 0.09, { type: 'sine', gain: 0.085 });
            tone(c, t + 0.02, 3050, 0.075, { type: 'sine', gain: 0.05 });
            tone(c, t, 172, 0.07, { type: 'triangle', gain: 0.07 });
            hiss(c, t, 0.03, { type: 'highpass', freq: 2600, gain: 0.03 });
          });
        },
        crank() {
          play((c, t) => {
            for (let i = 0; i < 6; i += 1) {
              const at = t + i * 0.085;
              hiss(c, at, 0.035, { type: 'bandpass', freq: 1250 + i * 150, q: 2.4, gain: 0.05 });
              tone(c, at, 186 + i * 22, 0.035, { type: 'square', gain: 0.024 });
            }
            hiss(c, t + 0.1, 0.46, { type: 'bandpass', freq: 300, to: 1200, q: 1.1, gain: 0.035 });
            tone(c, t + 0.54, 104, 0.2, { type: 'sine', gain: 0.1, to: 68 });
            hiss(c, t + 0.54, 0.12, { type: 'lowpass', freq: 500, gain: 0.07 });
          });
        },
        swirl() {
          play((c, t) => {
            hiss(c, t, 0.95, { type: 'bandpass', freq: 420, to: 1700, q: 1.2, gain: 0.045 });
            for (let i = 0; i < 4; i += 1) tone(c, t + 0.16 + i * 0.18, 330 + i * 92, 0.13, { type: 'triangle', gain: 0.028, to: 440 + i * 96 });
          });
        },
        drop(i) {
          play((c, t) => {
            const idx = twNum(i, 0);
            tone(c, t, 226 - idx * 5, 0.11, { type: 'triangle', gain: 0.085, to: 150 });
            hiss(c, t, 0.045, { type: 'bandpass', freq: 950, q: 1.6, gain: 0.04 });
            tone(c, t + 0.095, 198 - idx * 4, 0.07, { type: 'sine', gain: 0.038 });
            hiss(c, t + 0.095, 0.03, { type: 'bandpass', freq: 1400, gain: 0.02 });
          });
        },
        openR() {
          play((c, t) => {
            tone(c, t, 420, 0.1, { type: 'sine', gain: 0.07, to: 760 });
            tone(c, t + 0.07, 659, 0.25, { type: 'sine', gain: 0.055 });
            tone(c, t + 0.16, 784, 0.3, { type: 'sine', gain: 0.045 });
            hiss(c, t, 0.04, { type: 'highpass', freq: 2200, gain: 0.025 });
          });
        },
        openSR() {
          play((c, t) => {
            hiss(c, t, 0.55, { type: 'bandpass', freq: 320, to: 1900, q: 1, gain: 0.05 });
            tone(c, t + 0.05, 300, 0.45, { type: 'sine', gain: 0.07, to: 780 });
            [523, 659, 784, 1047].forEach((f, i) => tone(c, t + 0.12 + i * 0.09, f, 0.42, { type: 'sine', gain: 0.06 }));
            for (let i = 0; i < 5; i += 1) tone(c, t + 0.34 + i * 0.06, 1568 + i * 180, 0.24, { type: 'sine', gain: 0.022 });
          });
        },
        ssrSeam() {
          play((c, t) => {
            tone(c, t, 58, 0.52, { type: 'sine', gain: 0.11, to: 88 });
            hiss(c, t, 0.5, { type: 'lowpass', freq: 220, to: 620, gain: 0.05 });
            tone(c, t + 0.05, 392, 0.45, { type: 'sine', gain: 0.02, to: 440 });
          });
        },
        ssrBurst(motifKey) {
          play((c, t) => {
            tone(c, t, 92, 0.55, { type: 'sine', gain: 0.2, to: 38 });
            hiss(c, t, 0.34, { type: 'lowpass', freq: 480, to: 140, gain: 0.14 });
            hiss(c, t, 0.08, { type: 'highpass', freq: 1700, gain: 0.07 });
            [523, 659, 784, 988, 1319].forEach((f, i) => {
              tone(c, t + 0.06 + i * 0.1, f, 0.95, { type: i === 0 ? 'triangle' : 'sine', gain: 0.055 });
              tone(c, t + 0.06 + i * 0.1, f * 2, 0.6, { type: 'sine', gain: 0.02 });
            });
            const key = twStr(motifKey);
            if (key === 'sun') {
              [392, 494, 587].forEach((f, i) => tone(c, t + 0.5 + i * 0.07, f, 1.1, { type: 'triangle', gain: 0.035 }));
            } else if (key === 'cloud') {
              hiss(c, t + 0.45, 0.8, { type: 'highpass', freq: 2800, gain: 0.024 });
              [1568, 2093, 1760].forEach((f, i) => tone(c, t + 0.55 + i * 0.12, f, 0.5, { type: 'sine', gain: 0.022 }));
            } else if (key === 'moon') {
              [1047, 1568, 1320].forEach((f, i) => tone(c, t + 0.52 + i * 0.14, f, 0.7, { type: 'sine', gain: 0.026 }));
            } else if (key === 'crane') {
              hiss(c, t + 0.42, 0.2, { type: 'bandpass', freq: 700, to: 1300, q: 1.2, gain: 0.04 });
              hiss(c, t + 0.7, 0.18, { type: 'bandpass', freq: 800, to: 1200, q: 1.2, gain: 0.03 });
              tone(c, t + 0.46, 659, 0.3, { type: 'triangle', gain: 0.03 });
            } else if (key === 'dew') {
              [880, 1100, 1320, 1760].forEach((f, i) => tone(c, t + 0.5 + i * 0.11, f, 0.24, { type: 'sine', gain: 0.03, to: f * 1.25 }));
            } else if (key === 'snail') {
              [196, 294, 392].forEach((f, i) => tone(c, t + 0.5 + i * 0.08, f, 1.2, { type: 'sine', gain: 0.03 }));
              [1568, 2093].forEach((f, i) => tone(c, t + 0.7 + i * 0.16, f, 0.5, { type: 'sine', gain: 0.02 }));
            } else if (key === 'ray') {
              [1319, 1568, 1760, 2093, 2637].forEach((f, i) => tone(c, t + 0.46 + i * 0.09, f, 0.85, { type: 'sine', gain: 0.028 }));
            } else if (key === 'tea') {
              tone(c, t + 0.5, 220, 0.12, { type: 'triangle', gain: 0.05 });
              tone(c, t + 0.7, 196, 0.12, { type: 'triangle', gain: 0.04 });
              tone(c, t + 0.92, 220, 0.12, { type: 'triangle', gain: 0.03 });
              hiss(c, t + 0.5, 0.8, { type: 'bandpass', freq: 900, to: 1500, q: 0.9, gain: 0.02 });
            } else {
              [1047, 1319, 1568].forEach((f, i) => tone(c, t + 0.5 + i * 0.11, f, 0.6, { type: 'sine', gain: 0.025 }));
            }
          });
        },
        ssrAscend() {
          play((c, t) => {
            [440, 554, 659, 880].forEach((f, i) => tone(c, t + i * 0.065, f, 0.34, { type: 'triangle', gain: 0.055 }));
            hiss(c, t, 0.22, { type: 'highpass', freq: 2400, gain: 0.045 });
            tone(c, t, 214, 0.36, { type: 'sine', gain: 0.09, to: 108 });
          });
        },
        cascade(rarity, i) {
          play((c, t) => {
            const idx = twNum(i, 0);
            if (rarity === 'SR') {
              [784, 988, 1175].forEach((f, k) => tone(c, t + k * 0.045, f, 0.22, { type: 'sine', gain: 0.03 }));
            } else {
              tone(c, t, 700 + (idx % 5) * 34, 0.1, { type: 'triangle', gain: 0.03, to: 920 });
            }
          });
        },
        settle() {
          play((c, t) => {
            tone(c, t, 659, 0.34, { type: 'sine', gain: 0.032 });
            tone(c, t + 0.08, 880, 0.38, { type: 'sine', gain: 0.026 });
          });
        },
        summary() {
          play((c, t) => {
            [523, 659, 784, 1047].forEach((f, i) => tone(c, t + i * 0.075, f, 0.7, { type: 'triangle', gain: 0.038 }));
            tone(c, t, 262, 0.5, { type: 'sine', gain: 0.05 });
          });
        },
        skip() {
          play((c, t) => { tone(c, t, 520, 0.14, { type: 'sine', gain: 0.04, to: 300 }); });
        },
        paper() {
          // 小报翻开：一页纸的窸窣 + 两声很轻的木质铃（全合成，无音频文件）。
          play((c, t) => {
            hiss(c, t, 0.28, { type: 'bandpass', freq: 1500, to: 3200, q: 0.8, gain: 0.045 });
            hiss(c, t + 0.08, 0.22, { type: 'highpass', freq: 2400, gain: 0.026 });
            tone(c, t + 0.14, 659, 0.3, { type: 'triangle', gain: 0.028 });
            tone(c, t + 0.22, 880, 0.34, { type: 'sine', gain: 0.022 });
          });
        },
        stamp() {
          // 邮戳落纸：一记闷闷的「咚」+ 纸面轻响 + 一点金属余音。
          play((c, t) => {
            tone(c, t, 118, 0.16, { type: 'sine', gain: 0.12, to: 58 });
            hiss(c, t, 0.08, { type: 'lowpass', freq: 560, gain: 0.085 });
            tone(c, t + 0.02, 1568, 0.06, { type: 'sine', gain: 0.022 });
          });
        },
        dispose() {
          dead = true;
          const c = ac;
          ac = null; master = null; noiseBuf = null;
          try { if (c && typeof c.close === 'function') { const p = c.close(); if (p && typeof p.catch === 'function') p.catch(() => {}); } } catch (err) { /* ignore */ }
        },
      };
    }

    /* ───────────── V7 粒子 / 光效：单张 Canvas2D（DPR 上限 2，rAF 可清理） ───────────── */

    function twGcFxStart(canvas, stageEl) {
      let ctx = null;
      try { ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null; } catch (err) { ctx = null; }
      const view = typeof window !== 'undefined' ? window : {};
      const rafFn = typeof view.requestAnimationFrame === 'function' ? view.requestAnimationFrame.bind(view) : null;
      const cafFn = typeof view.cancelAnimationFrame === 'function' ? view.cancelAnimationFrame.bind(view) : null;
      if (!ctx || !rafFn) return { swirl() {}, burst() {}, ssr() {}, escalate() {}, paper() {}, land() {}, destroy() {} };
      const parts = [];
      const motes = [];
      let w = 800, h = 500, dpr = 1, stop = false, rid = 0, last = 0, rate = 0, flash = 0, flashCol = '255,224,160';
      let seed = 20261217;
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      const resize = () => {
        try {
          const el = stageEl || canvas;
          const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
          const cw = Math.max(1, Math.round((r && r.width) || canvas.clientWidth || 800));
          const ch = Math.max(1, Math.round((r && r.height) || canvas.clientHeight || 500));
          dpr = Math.min(2, Math.max(1, Number(view.devicePixelRatio) || 1));
          w = cw; h = ch;
          canvas.width = Math.round(cw * dpr);
          canvas.height = Math.round(ch * dpr);
          if (typeof ctx.setTransform === 'function') ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        } catch (err) { w = 800; h = 500; }
      };
      resize();
      for (let i = 0; i < 24; i += 1) motes.push({ x: rnd(), y: rnd(), r: 0.8 + rnd() * 1.7, s: 0.14 + rnd() * 0.42, p: rnd() * 6.28, a: 0.2 + rnd() * 0.42 });
      let ro = null;
      try {
        if (typeof view.ResizeObserver === 'function') { ro = new view.ResizeObserver(resize); ro.observe(stageEl || canvas); }
        else if (typeof view.addEventListener === 'function') view.addEventListener('resize', resize);
      } catch (err) { ro = null; }

      const globeCenter = () => {
        try {
          const m = stageEl && stageEl.querySelector ? stageEl.querySelector('.tw-gc-machine') : null;
          if (m) {
            const r = m.getBoundingClientRect(); const s = stageEl.getBoundingClientRect();
            return { x: r.left - s.left + r.width * 0.5, y: r.top - s.top + r.height * 0.36, r: r.width * 0.27 };
          }
        } catch (err) { /* ignore */ }
        return { x: w * 0.36, y: h * 0.4, r: Math.min(w, h) * 0.15 };
      };

      const frame = (ts) => {
        if (stop) return;
        const now = typeof ts === 'number' ? ts : Date.now();
        if (!last) last = now;
        const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
        last = now; rate += dt;
        ctx.clearRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < motes.length; i += 1) {
          const m = motes[i];
          const yy = (((m.y - rate * m.s * 0.02) % 1) + 1) % 1;
          const xx = Math.max(0, Math.min(1, m.x + Math.sin(rate * 0.5 + m.p) * 0.02));
          const tw = 0.55 + 0.45 * Math.sin(rate * 1.6 + m.p);
          const px = xx * w, py = yy * h;
          const g = ctx.createRadialGradient(px, py, 0, px, py, m.r * 4);
          g.addColorStop(0, 'rgba(255,222,160,' + (m.a * tw).toFixed(3) + ')');
          g.addColorStop(1, 'rgba(255,200,120,0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(px, py, m.r * 4, 0, 6.2832); ctx.fill();
        }
        for (let i = parts.length - 1; i >= 0; i -= 1) {
          const p = parts[i];
          p.age += dt;
          if (p.age >= p.life) { parts.splice(i, 1); continue; }
          if (p.orbit) {
            p.ang += p.spin * dt;
            p.x = p.ox + Math.cos(p.ang) * p.rx;
            p.y = p.oy + Math.sin(p.ang) * p.ry;
          } else {
            p.vy += (p.g || 0) * dt;
            const drag = p.drag == null ? 0.985 : p.drag;
            const f = Math.pow(drag, dt * 60);
            p.vx *= f; p.vy *= f;
            p.x += p.vx * dt; p.y += p.vy * dt;
            p.rot = (p.rot || 0) + (p.vr || 0) * dt;
          }
          const k = 1 - p.age / p.life;
          const a = Math.max(0, p.a * (p.fadeIn ? Math.min(1, p.age / 0.12) : 1) * k);
          if (a <= 0.004) continue;
          const col = p.col;
          if (p.shape === 'star') {
            ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0);
            ctx.fillStyle = 'rgba(' + col + ',' + a.toFixed(3) + ')';
            const R1 = p.size, R0 = p.size * 0.36;
            ctx.beginPath();
            for (let q = 0; q < 8; q += 1) {
              const ang = q * Math.PI / 4; const rr = q % 2 === 0 ? R1 : R0;
              const px = Math.cos(ang) * rr; const py = Math.sin(ang) * rr;
              if (q === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
            ctx.closePath(); ctx.fill(); ctx.restore();
          } else if (p.shape === 'streak') {
            ctx.strokeStyle = 'rgba(' + col + ',' + a.toFixed(3) + ')';
            ctx.lineWidth = p.size; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045); ctx.stroke();
          } else if (p.shape === 'rect') {
            ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0);
            ctx.fillStyle = 'rgba(' + col + ',' + a.toFixed(3) + ')';
            ctx.fillRect(-p.size * 0.65, -p.size * 0.28, p.size * 1.3, p.size * 0.56);
            ctx.restore();
          } else {
            ctx.fillStyle = 'rgba(' + col + ',' + a.toFixed(3) + ')';
            ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 6.2832); ctx.fill();
          }
        }
        if (flash > 0.002) {
          const g = ctx.createRadialGradient(w * 0.5, h * 0.46, 0, w * 0.5, h * 0.46, Math.max(w, h) * 0.72);
          g.addColorStop(0, 'rgba(' + flashCol + ',' + (flash * 0.82).toFixed(3) + ')');
          g.addColorStop(0.35, 'rgba(' + flashCol + ',' + (flash * 0.32).toFixed(3) + ')');
          g.addColorStop(1, 'rgba(' + flashCol + ',0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
          flash = Math.max(0, flash - dt * 2.8);
        }
        ctx.globalCompositeOperation = 'source-over';
        rid = rafFn(frame);
      };
      rid = rafFn(frame);

      return {
        swirl() {
          const c = globeCenter();
          const cols = ['255,196,120', '255,228,170', '176,214,140', '240,140,104', '255,244,214', '250,170,120'];
          for (let i = 0; i < 44; i += 1) {
            parts.push({ orbit: true, ox: c.x + (rnd() - 0.5) * c.r * 0.9, oy: c.y + (rnd() - 0.5) * c.r * 0.8, rx: c.r * (0.2 + rnd() * 0.7), ry: c.r * (0.16 + rnd() * 0.5), ang: rnd() * 6.28, spin: (1.6 + rnd() * 2.8) * (rnd() < 0.5 ? -1 : 1), x: 0, y: 0, size: 2.2 + rnd() * 4.4, col: cols[i % cols.length], age: 0, life: 1.1 + rnd() * 0.7, a: 0.5 + rnd() * 0.4, shape: 'circle', drag: 1, g: 0, fadeIn: true });
          }
          for (let i = 0; i < 16; i += 1) {
            const ang = rnd() * 6.28; const sp = 40 + rnd() * 110;
            parts.push({ x: c.x, y: c.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 20, size: 2 + rnd() * 3.4, col: cols[i % cols.length], age: 0, life: 0.5 + rnd() * 0.6, a: 0.7, shape: 'star', rot: rnd() * 6.28, vr: (rnd() - 0.5) * 6, drag: 0.93, g: 60, fadeIn: true });
          }
        },
        burst(tier) {
          const cx = w * 0.5, cy = h * 0.48;
          const sr = tier === 'SR';
          const cols = sr ? ['200,180,255', '156,128,255', '235,225,255', '255,244,255'] : ['255,232,196', '170,222,204', '255,246,220', '255,210,150'];
          const n = sr ? 30 : 16;
          for (let i = 0; i < n; i += 1) {
            const ang = rnd() * 6.2832;
            const sp = (sr ? 90 : 60) + rnd() * (sr ? 230 : 130);
            parts.push({ x: cx, y: cy, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 30, g: 110, drag: 0.955, size: 2.4 + rnd() * (sr ? 5.5 : 3.8), col: cols[i % cols.length], age: 0, life: 0.6 + rnd() * 0.8, a: 0.8, shape: i % 3 === 0 ? 'star' : 'circle', rot: rnd() * 6.28, vr: (rnd() - 0.5) * 5, fadeIn: true });
          }
          if (sr) { flash = Math.min(0.7, flash + 0.35); flashCol = '210,190,255'; }
        },
        ssr(cols, count) {
          const use = (cols && cols.length ? cols : ['255,214,130', '255,176,86', '255,244,200']);
          const cx = w * 0.5, cy = h * 0.46;
          const N = Math.max(30, Math.min(50, Math.floor(twNum(count, TW_GC_SSR_PARTICLES)) || TW_GC_SSR_PARTICLES));
          for (let i = 0; i < N; i += 1) {
            const ang = rnd() * 6.2832;
            const sp = 70 + rnd() * 300;
            parts.push({ x: cx + (rnd() - 0.5) * 40, y: cy + (rnd() - 0.5) * 40, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 70, g: 70 + rnd() * 110, drag: 0.965, size: 3 + rnd() * 6, col: use[i % use.length], age: 0, life: 1.3 + rnd() * 1.7, a: 0.85, shape: i % 4 === 0 ? 'star' : (i % 7 === 0 ? 'rect' : 'circle'), rot: rnd() * 6.28, vr: (rnd() - 0.5) * 5, fadeIn: true });
          }
          for (let i = 0; i < 14; i += 1) {
            const ang = -Math.PI * 0.5 + (rnd() - 0.5) * 2.4;
            const sp = 160 + rnd() * 300;
            parts.push({ x: cx, y: cy, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, size: 1.4 + rnd() * 1.6, col: use[i % use.length], age: 0, life: 0.5 + rnd() * 0.4, a: 0.9, shape: 'streak', drag: 0.94, g: 40, rot: 0, vr: 0, fadeIn: false });
          }
          flash = Math.min(1, flash + 0.95);
          flashCol = use[0];
        },
        escalate(cols) {
          this.ssr(cols, 26);
        },
        paper(cols, count) {
          // 纸屑/金箔补一层：从画面上沿飘落，和 CSS 的金箔片叠在一起（只做加法，不改粒子常量）。
          const use = (cols && cols.length ? cols : ['255,214,130', '255,244,200', '255,176,86']);
          const N = Math.max(8, Math.min(30, Math.floor(twNum(count, 18)) || 18));
          for (let i = 0; i < N; i += 1) {
            parts.push({
              x: rnd() * w, y: -20 - rnd() * 70,
              vx: (rnd() - 0.5) * 90, vy: 90 + rnd() * 130, g: 70 + rnd() * 70,
              drag: 0.988, size: 3.6 + rnd() * 6, col: use[i % use.length],
              age: 0, life: 1.6 + rnd() * 1.5, a: 0.86,
              shape: i % 3 === 0 ? 'rect' : (i % 5 === 0 ? 'star' : 'rect'),
              rot: rnd() * 6.28, vr: (rnd() - 0.5) * 5, fadeIn: true,
            });
          }
        },
        land() {
          const cx = w * 0.68, cy = h * 0.76;
          for (let i = 0; i < 6; i += 1) {
            const ang = rnd() * 6.28;
            parts.push({ x: cx + (rnd() - 0.5) * 60, y: cy + (rnd() - 0.5) * 20, vx: Math.cos(ang) * 26, vy: Math.sin(ang) * 16 - 20, g: 40, drag: 0.94, size: 1.4 + rnd() * 2.2, col: '255,228,176', age: 0, life: 0.35 + rnd() * 0.3, a: 0.6, shape: 'circle', rot: 0, vr: 0, fadeIn: true });
          }
        },
        destroy() {
          stop = true;
          if (rid && cafFn) { try { cafFn(rid); } catch (err) { /* ignore */ } }
          rid = 0;
          try { if (ro && typeof ro.disconnect === 'function') ro.disconnect(); else if (view.removeEventListener) view.removeEventListener('resize', resize); } catch (err) { /* ignore */ }
        },
      };
    }

    /* ───────────── V7 SSR 母题装饰（纯 CSS + 少量 DOM 光点，8 只各不同） ───────────── */

    function twGcDeco(motif) {
      const mo = motif || TW_GC_MOTIF_FALLBACK;
      const out = [];
      const add = (cls, style, text) => {
        out.push(h('span', { key: 'mo' + out.length, className: 'tw-gc-mo ' + cls, style: style || undefined, 'aria-hidden': 'true' }, text == null ? null : text));
      };
      const deco = mo.deco || 'sun';
      if (deco === 'sun') {
        for (let i = 0; i < 14; i += 1) add('tw-gc-mo-ray', { '--a': (i * 360 / 14) + 'deg', '--d': (i * 0.08) + 's' });
        for (let i = 0; i < 16; i += 1) add('tw-gc-mo-dust', { '--x': (6 + ((i * 37) % 88)) + '%', '--y': (18 + ((i * 53) % 72)) + '%', '--s': (5 + (i % 4) * 2) + 'px', '--d': (i * 0.17) + 's' });
      } else if (deco === 'cloud') {
        for (let i = 0; i < 6; i += 1) add('tw-gc-mo-puff', { '--x': (4 + i * 16) + '%', '--y': (8 + (i % 2) * 13) + '%', '--s': (128 + (i % 3) * 50) + 'px', '--d': (i * 0.32) + 's' });
        for (let i = 0; i < 16; i += 1) add('tw-gc-mo-star', { '--x': (6 + ((i * 29) % 88)) + '%', '--y': (14 + ((i * 43) % 68)) + '%', '--s': (10 + (i % 4) * 4) + 'px', '--d': (i * 0.13) + 's' }, '✦');
      } else if (deco === 'moon') {
        add('tw-gc-mo-moon');
        for (let i = 0; i < 20; i += 1) add('tw-gc-mo-star', { '--x': (5 + ((i * 31) % 90)) + '%', '--y': (10 + ((i * 47) % 76)) + '%', '--s': (8 + (i % 5) * 3) + 'px', '--d': (i * 0.11) + 's' }, '✦');
        for (let i = 0; i < 5; i += 1) add('tw-gc-mo-cloudlet', { '--x': (8 + i * 19) + '%', '--y': (66 + (i % 2) * 14) + '%', '--d': (i * 0.4) + 's' });
      } else if (deco === 'crane') {
        for (let i = 0; i < 7; i += 1) add('tw-gc-mo-env', { '--x': (4 + ((i * 23) % 86)) + '%', '--y': (10 + ((i * 37) % 64)) + '%', '--r': ((i % 2 ? 1 : -1) * (8 + i * 3)) + 'deg', '--d': (i * 0.24) + 's' });
        add('tw-gc-mo-post', { '--x': '78%', '--y': '12%' });
        add('tw-gc-mo-post tw-gc-mo-post-b', { '--x': '8%', '--y': '70%' });
        for (let i = 0; i < 6; i += 1) add('tw-gc-mo-feather', { '--x': (10 + i * 15) + '%', '--y': (26 + (i % 3) * 20) + '%', '--d': (i * 0.3) + 's' });
      } else if (deco === 'dew') {
        for (let i = 0; i < 8; i += 1) add('tw-gc-mo-leaf', { '--x': (3 + ((i * 19) % 92)) + '%', '--y': (10 + ((i * 41) % 76)) + '%', '--r': ((i * 47) % 120 - 40) + 'deg', '--s': (36 + (i % 3) * 14) + 'px', '--d': (i * 0.22) + 's' });
        for (let i = 0; i < 14; i += 1) add('tw-gc-mo-drop', { '--x': (5 + ((i * 33) % 90)) + '%', '--y': (14 + ((i * 57) % 72)) + '%', '--s': (8 + (i % 4) * 4) + 'px', '--d': (i * 0.16) + 's' });
        for (let i = 0; i < 10; i += 1) add('tw-gc-mo-fly', { '--x': (8 + ((i * 43) % 84)) + '%', '--y': (18 + ((i * 29) % 66)) + '%', '--d': (i * 0.22) + 's' });
      } else if (deco === 'snail') {
        for (let i = 0; i < 3; i += 1) add('tw-gc-mo-spiral', { '--s': (260 + i * 150) + 'px', '--d': (i * 0.22) + 's' });
        add('tw-gc-mo-neb', { '--x': '16%', '--y': '18%', '--s': '330px' });
        add('tw-gc-mo-neb tw-gc-mo-neb-b', { '--x': '68%', '--y': '58%', '--s': '280px' });
        for (let i = 0; i < 22; i += 1) add('tw-gc-mo-star', { '--x': (5 + ((i * 37) % 90)) + '%', '--y': (8 + ((i * 53) % 80)) + '%', '--s': (7 + (i % 5) * 3) + 'px', '--d': (i * 0.08) + 's' }, '✦');
      } else if (deco === 'ray') {
        for (let i = 0; i < 7; i += 1) add('tw-gc-mo-chime', { '--x': (6 + i * 13) + '%', '--d': (i * 0.2) + 's', '--l': (15 + (i % 3) * 8) + '%' });
        for (let i = 0; i < 4; i += 1) add('tw-gc-mo-wave', { '--y': (68 + i * 8) + '%', '--d': (i * 0.16) + 's' });
        for (let i = 0; i < 8; i += 1) add('tw-gc-mo-bubble', { '--x': (8 + i * 11) + '%', '--y': (40 + (i % 3) * 9) + '%', '--s': (8 + (i % 4) * 5) + 'px', '--d': (i * 0.22) + 's' });
      } else if (deco === 'tea') {
        add('tw-gc-mo-clock', { '--s': '260px' });
        add('tw-gc-mo-gear', { '--x': '10%', '--y': '20%', '--s': '76px' });
        add('tw-gc-mo-gear tw-gc-mo-gear-b', { '--x': '80%', '--y': '68%', '--s': '96px' });
        for (let i = 0; i < 3; i += 1) add('tw-gc-mo-steam', { '--x': (22 + i * 22) + '%', '--d': (i * 0.42) + 's' });
        for (let i = 0; i < 10; i += 1) add('tw-gc-mo-dust', { '--x': (8 + ((i * 41) % 84)) + '%', '--y': (14 + ((i * 31) % 74)) + '%', '--s': (5 + (i % 4) * 2) + 'px', '--d': (i * 0.2) + 's' });
      } else {
        for (let i = 0; i < 14; i += 1) add('tw-gc-mo-star', { '--x': (6 + ((i * 31) % 88)) + '%', '--y': (12 + ((i * 43) % 72)) + '%', '--s': (8 + (i % 4) * 4) + 'px', '--d': (i * 0.12) + 's' }, '✦');
      }
      return out;
    }

    /** R/SR 揭示层的星屑（12–18 枚）。 */
    function twGcRvStars(tier) {
      const out = [];
      const n = tier === 'SR' ? 16 : 8;
      for (let i = 0; i < n; i += 1) {
        out.push(h('span', {
          key: 'rs' + i, className: 'tw-gc-rv-star', 'aria-hidden': 'true',
          style: { '--x': (8 + ((i * 29 + 7) % 84)) + '%', '--y': (10 + ((i * 41 + 13) % 76)) + '%', '--s': (9 + (i % 4) * 4) + 'px', '--d': (i * 0.07) + 's' },
        }, '✦'));
      }
      return out;
    }

    /** SSR 揭示的纸屑/金箔（16 枚，纯 CSS 变量驱动；金环/邮戳另由类名承担）。 */
    function twGcFoils() {
      const out = [];
      const cols = ['#ffe7a8', '#ffcf7a', '#fff4d8', '#f2b279', '#f7e6c2'];
      for (let i = 0; i < 16; i += 1) {
        out.push(h('i', {
          key: 'foil' + i,
          'aria-hidden': 'true',
          style: {
            '--x': (8 + ((i * 23 + 5) % 84)) + '%',
            '--dx': (((i % 5) - 2) * 20) + 'px',
            '--r': (((i * 67) % 300) - 150) + 'deg',
            '--d': ((i % 6) * 0.09) + 's',
            '--s': (5 + (i % 4) * 2) + 'px',
            '--c': cols[i % cols.length],
          },
        }));
      }
      return out;
    }

    /* ───────────── V7 · TwGachaCinemaV7 ───────────── */

    function TwGachaCinemaV7(props) {
      const p = props || {};
      const actFn = typeof p.act === 'function' ? p.act : null;
      const caps = p.caps || twNormalizeCapsules(null);
      const stamps = twNum(p.stamps, caps.stamps);
      const featured = caps.featured || (caps.catalog && caps.catalog[0]) || null;
      const rules = caps.rules || {};
      const costs = rules.costs || {};
      const dupRules = rules.dupStamps || { R: 0, SR: 0, SSR: 0 };
      const rates = rules.rates || { SSR: 3, SR: 17, R: 80 };
      const srPityMax = twNum(rules.srPity, 10);
      const ssrPityMax = twNum(rules.ssrPity, 60);
      const beginnerMax = twNum(rules.beginnerSSR, twNum(caps.beginnerSSR, 10));
      const pulls = Math.max(0, Math.floor(twNum(caps.pulls, 0)));

      const [stage, setStage] = React.useState('idle'); // idle | roll | tray | overview
      const [inserted, setInserted] = React.useState(0);
      const [run, setRun] = React.useState(null);
      const [opened, setOpened] = React.useState({});
      const [reveal, setReveal] = React.useState(null);
      const [drop, setDrop] = React.useState(0);
      const [rollCount, setRollCount] = React.useState(1);
      const [busy, setBusy] = React.useState(false);
      const [short, setShort] = React.useState('');
      const [ticketOpen, setTicketOpen] = React.useState(false);
      const [weeklyOpen, setWeeklyOpen] = React.useState(false);
      const [weeklySeen, setWeeklySeen] = React.useState(() => twGcWeekSeenLoad());
      const [muted, setMuted] = React.useState(() => {
        // 与其它 V7 页（album/journal/shop/mailbox）共用 `tw-sfx` on/off；只有旧缓存缺 tw-sfx 时才读旧 gacha 键。
        try {
          if (typeof localStorage === 'undefined') return false;
          const sfx = localStorage.getItem('tw-sfx');
          if (sfx === 'on') return false;
          if (sfx === 'off') return true;
          return localStorage.getItem('tw-gacha-mute') === '1';
        } catch (err) { return false; }
      });
      const [reduced, setReduced] = React.useState(() => twGcIsReduced());
      const [crankDeg, setCrankDeg] = React.useState(0);
      const [crankTurns, setCrankTurns] = React.useState(0);
      const [coinFly, setCoinFly] = React.useState(0);

      const busyRef = React.useRef(false);
      const runRef = React.useRef(null);
      const openedRef = React.useRef({});
      const revealRef = React.useRef(null);
      const cascadeRef = React.useRef(null);
      const skipWantedRef = React.useRef(false);
      const timersRef = React.useRef([]);
      const seqRef = React.useRef(0);
      const reducedRef = React.useRef(reduced);
      const mutedRef = React.useRef(muted);
      const fxRef = React.useRef(null);
      const sfxRef = React.useRef(null);
      const canvasRef = React.useRef(null);
      const stageElRef = React.useRef(null);
      const rootRef = React.useRef(null);
      const keyHandlerRef = React.useRef(null);
      const crankDragRef = React.useRef(null);
      const suppressClickRef = React.useRef(0);

      reducedRef.current = reduced;
      mutedRef.current = muted;

      const clearTimers = () => {
        const arr = timersRef.current || [];
        timersRef.current = [];
        for (let i = 0; i < arr.length; i += 1) {
          try {
            if (typeof window !== 'undefined' && typeof window.clearTimeout === 'function') window.clearTimeout(arr[i]);
            else clearTimeout(arr[i]);
          } catch (err) { /* ignore */ }
        }
      };
      const later = (fn, ms) => {
        const id = (typeof window !== 'undefined' && typeof window.setTimeout === 'function')
          ? window.setTimeout(fn, ms) : setTimeout(fn, ms);
        timersRef.current.push(id);
        return id;
      };
      const sound = (name, a, b) => {
        if (mutedRef.current) return;
        try {
          if (!sfxRef.current) sfxRef.current = twGcCreateSfx();
          const s = sfxRef.current;
          if (s && typeof s[name] === 'function') s[name](a, b);
        } catch (err) { /* 静默降级 */ }
      };
      const fx = () => fxRef.current;

      const applyRun = (next) => { runRef.current = next; setRun(next); };
      const applyOpened = (next) => { openedRef.current = next || {}; setOpened(next || {}); };
      const applyReveal = (next) => { revealRef.current = next || null; setReveal(next || null); };

      // 当前邮票 / 本轮结果派生
      const avail = run && run.stampsAfter != null ? run.stampsAfter : stamps;
      const liveCount = stage === 'roll' ? rollCount : (run ? run.count : inserted);
      const results = run ? run.results : [];
      const openedCount = run ? results.filter((r, i) => opened[i] === true).length : 0;
      const allOpened = !!run && results.length > 0 && openedCount === results.length;
      const phase = (busy || stage === 'roll') ? 'rolling' : (run ? (allOpened ? 'done' : 'ready') : 'idle');
      const againCost = run ? (run.count === 10 ? 10 : 1) : 1;
      const canAgain = avail >= againCost;
      const canCrank = !busy && stage === 'idle' && inserted > 0 && avail >= inserted;
      const showSkip = stage === 'roll' || !!reveal || (stage === 'tray' && !!run && !allOpened);
      const srPityNow = Math.max(0, Math.floor(twNum(caps.srPity, 0)));
      const ssrPityNow = Math.max(0, Math.floor(twNum(caps.ssrPity, 0)));
      const beginnerLeft = beginnerMax > 0 ? Math.max(0, beginnerMax - pulls) : 0;
      const shortMsg = '邮票不够，等它带新的明信片回来吧。';
      const weeklyData = twGcWeeklyOf(caps);
      const weeklySeenKey = twGcWeekKey(weeklyData);
      const weeklyIsNew = !!weeklySeenKey && weeklySeen !== weeklySeenKey;
      const featuredLore = featured ? twGcLoreOf(caps, featured.id) : '';
      const setShortSay = (msg) => {
        const m = twStr(msg).slice(0, 60);
        setShort(m);
        if (m && typeof p.onSay === 'function') { try { p.onSay(m); } catch (err) { /* ignore */ } }
      };

      /* —— 关闭 / 静音 —— */
      const closeGacha = () => {
        if (busyRef.current) return;
        if (typeof p.onClose === 'function') p.onClose();
      };
      const toggleMute = () => {
        const next = !mutedRef.current;
        mutedRef.current = next;
        setMuted(next);
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem('tw-sfx', next ? 'off' : 'on');
            localStorage.setItem('tw-gacha-mute', next ? '1' : '0');
          }
        } catch (err) { /* ignore */ }
        if (!next) sound('click');
      };

      /* —— 邮局上新 / 本周小报：只读浮层，不请求、不掷骰、不改票 —— */
      const markWeeklySeen = () => {
        if (!weeklySeenKey || weeklySeen === weeklySeenKey) return;
        setWeeklySeen(weeklySeenKey);
        twGcWeekSeenSave(weeklySeenKey);
      };
      const closeWeekly = () => {
        setWeeklyOpen(false);
        markWeeklySeen();
      };
      const openWeekly = () => {
        if (busyRef.current || revealRef.current) return;
        setTicketOpen(false);
        setWeeklyOpen(true);
        sound('paper');
      };
      const toggleTicket = () => {
        if (weeklyOpen) markWeeklySeen();
        setWeeklyOpen(false);
        setTicketOpen((v) => !v);
      };

      /* —— 投币 —— */
      const insertCoin = (n) => {
        if (busyRef.current || revealRef.current) return;
        const c = n === 10 ? 10 : 1;
        if (avail < c) { setShortSay(shortMsg); return; }
        setInserted(c);
        setShort('');
        setCoinFly((v) => v + 1);
        setTicketOpen(false);
        if (weeklyOpen) markWeeklySeen();
        setWeeklyOpen(false);
        sound('coin');
      };

      /* —— 打开结果（数据先写 opened；演出层只做呈现） —— */
      function finishReveal() {
        clearTimers();
        const rv = revealRef.current;
        if (!rv) return;
        applyReveal(null);
        if (cascadeRef.current) {
          const casc = cascadeRef.current;
          if (casc.pos >= casc.queue.length) {
            cascadeRef.current = null;
            setDrop(runRef.current ? runRef.current.results.length : 0);
            setStage('overview');
            sound('summary');
          } else {
            runCascadeNext();
          }
          return;
        }
        const cur = runRef.current;
        if (cur && cur.results.every((x, i) => openedRef.current[i] === true)) {
          setDrop(cur.results.length);
          setStage('overview');
          sound('summary');
        } else {
          setStage('tray');
          sound('settle');
        }
      }

      function runCascadeNext() {
        const casc = cascadeRef.current;
        const cur = runRef.current;
        if (!casc || !cur) { cascadeRef.current = null; setStage('overview'); return; }
        if (casc.pos >= casc.queue.length) { cascadeRef.current = null; setDrop(cur.results.length); setStage('overview'); sound('summary'); return; }
        const idx = casc.queue[casc.pos];
        casc.pos += 1;
        const r = cur.results[idx];
        if (r.rarity !== 'SSR') sound('cascade', r.rarity, idx);
        beginReveal(idx, r, { quick: r.rarity !== 'SSR', auto: true, mode: 'cascade' });
      }

      function beginReveal(i, res, opts) {
        const o = opts || {};
        clearTimers();
        const tier = res.rarity === 'SSR' ? 'SSR' : (res.rarity === 'SR' ? 'SR' : 'R');
        const ascend = tier === 'SSR' && twGcQuickAscend(res);
        const next = {
          idx: i, res, tier, quick: !!o.quick, auto: !!o.auto, mode: o.mode || 'single',
          sub: tier === 'SSR' ? 'seam' : 'show', ascend,
        };
        applyReveal(next);
        const inst = fx();
        if (tier === 'SSR') {
          sound('ssrSeam');
          if (inst) inst.swirl();
          later(() => {
            const rv = revealRef.current;
            if (!rv || rv.idx !== i || !rv.tier === 'SSR') return;
            if (!rv || rv.idx !== i) return;
            if (rv.tier !== 'SSR') return;
            const mo = twGcMotifOf(res.id);
            applyReveal(Object.assign({}, rv, { sub: 'burst' }));
            sound('ssrBurst', mo.key);
            if (fxRef.current) fxRef.current.ssr(mo.colors, TW_GC_SSR_PARTICLES);
          }, 550);
          later(() => {
            const rv = revealRef.current;
            if (!rv || rv.idx !== i || rv.tier !== 'SSR') return;
            applyReveal(Object.assign({}, rv, { sub: 'world' }));
            if (fxRef.current && typeof fxRef.current.paper === 'function') fxRef.current.paper(twGcMotifOf(res.id).colors, 18);
          }, 1050);
          later(() => {
            const rv = revealRef.current;
            if (!rv || rv.idx !== i || rv.tier !== 'SSR') return;
            applyReveal(Object.assign({}, rv, { sub: 'identity' }));
            if (res.isNew) sound('stamp');
          }, 2600);
          if (ascend) {
            later(() => {
              const rv = revealRef.current;
              if (!rv || rv.idx !== i || rv.tier !== 'SSR') return;
              const mo = twGcMotifOf(res.id);
              applyReveal(Object.assign({}, rv, { sub: 'ascend' }));
              sound('ssrAscend');
              if (fxRef.current) {
                if (fxRef.current.escalate) fxRef.current.escalate(mo.colors);
                else fxRef.current.ssr(mo.colors, 26);
              }
            }, 3050);
          }
          later(() => {
            const rv = revealRef.current;
            if (!rv || rv.idx !== i || rv.tier !== 'SSR') return;
            applyReveal(Object.assign({}, rv, { sub: 'settle' }));
          }, 3400);
          later(() => {
            const rv = revealRef.current;
            if (!rv || rv.idx !== i || rv.tier !== 'SSR') return;
            finishReveal();
          }, ascend ? 4900 : 4600);
          return;
        }
        sound(tier === 'SR' ? 'openSR' : 'openR');
        if (inst) inst.burst(tier);
        const dur = tier === 'R' ? (o.quick ? 420 : 950) : (o.quick ? 900 : 1900);
        later(() => {
          const rv = revealRef.current;
          if (!rv || rv.idx !== i) return;
          finishReveal();
        }, dur);
      }

      function advanceReveal() {
        const rv = revealRef.current;
        if (!rv) return;
        if (rv.tier !== 'SSR' || rv.sub === 'settle') { finishReveal(); return; }
        clearTimers();
        applyReveal(Object.assign({}, rv, { sub: 'settle' }));
        later(() => { finishReveal(); }, 1300);
      }

      function openOne(i) {
        if (busyRef.current || revealRef.current || busy || !run) return;
        if (openedRef.current[i] === true) return;
        const res = results[i];
        if (!res) return;
        const next = Object.assign({}, openedRef.current, { [i]: true });
        applyOpened(next);
        setShort('');
        if (reducedRef.current) {
          if (results.every((x, j) => next[j] === true)) { setDrop(results.length); setStage('overview'); sound('summary'); }
          return;
        }
        sound('click');
        beginReveal(i, res, { auto: true, mode: 'single' });
      }

      function openAll() {
        if (busyRef.current || revealRef.current || !run) return;
        const cur = openedRef.current || {};
        const queue = [];
        results.forEach((r, i) => { if (cur[i] !== true) queue.push(i); });
        if (!queue.length) { setDrop(results.length); setStage('overview'); return; }
        const all = {};
        results.forEach((r, i) => { all[i] = true; });
        applyOpened(all);
        setShort('');
        if (reducedRef.current) {
          setDrop(results.length);
          setStage('overview');
          sound('summary');
          return;
        }
        cascadeRef.current = { queue, pos: 0 };
        runCascadeNext();
      }

      function skipShow() {
        if (busyRef.current) { skipWantedRef.current = true; return; }
        const cur = runRef.current;
        if (!cur) return;
        clearTimers();
        cascadeRef.current = null;
        applyReveal(null);
        const all = {};
        cur.results.forEach((r, i) => { all[i] = true; });
        applyOpened(all);
        setDrop(cur.results.length);
        setStage('overview');
        setShort('');
        sound('skip');
      }

      /* —— 请求 /life/capsule —— */
      async function requestCapsules(count) {
        if (busyRef.current) return;
        const n = count === 10 ? 10 : 1;
        const curAvail = runRef.current && runRef.current.stampsAfter != null ? runRef.current.stampsAfter : stamps;
        if (curAvail < n) { setShortSay(shortMsg); return; }
        if (!actFn) { setShort('机器还没接上电，稍等一下。'); return; }
        clearTimers();
        cascadeRef.current = null;
        skipWantedRef.current = false;
        applyReveal(null);
        busyRef.current = true;
        setBusy(true);
        setShort('');
        setTicketOpen(false);
        if (weeklyOpen) markWeeklySeen();
        setWeeklyOpen(false);
        setStage('roll');
        setDrop(0);
        setRollCount(n);
        setCrankTurns((v) => v + 1);
        setCrankDeg(0);
        sound('crank');
        if (!reducedRef.current) later(() => sound('swirl'), 260);
        let res = null;
        try { res = await actFn('/life/capsule', { count: n }); } catch (err) { res = null; }
        busyRef.current = false;
        setBusy(false);
        const prev = runRef.current;
        const prevAll = !!prev && prev.results.every((x, i) => openedRef.current[i] === true);
        if (res && res.ok === false && res.reason === 'inflight') {
          setStage(prev ? (prevAll ? 'overview' : 'tray') : 'idle');
          return;
        }
        if (!res || res.ok === false || !res.pull || !Array.isArray(res.pull.results) || !res.pull.results.length) {
          let msg = '机器卡了一下，邮票还在。';
          if (res && res.reason === 'no-stamps') msg = shortMsg;
          else if (!res) msg = '没连上，邮票还在。';
          setShort(msg);
          if (typeof p.onSay === 'function') { try { p.onSay(msg); } catch (err) { /* ignore */ } }
          setStage(prev ? (prevAll ? 'overview' : 'tray') : 'idle');
          return;
        }
        const freshRaw = res && res.secondLife && typeof res.secondLife === 'object' ? res.secondLife : null;
        const freshCaps = freshRaw ? twNormalizeCapsules(freshRaw) : caps;
        const nextResults = res.pull.results.map((raw) => twResolveCharm(freshCaps, raw));
        const fallbackGain = nextResults.reduce((sum, r) => sum + r.dupStamps, 0);
        seqRef.current += 1;
        applyOpened({});
        setInserted(0);
        const nextRun = {
          nonce: seqRef.current,
          count: n,
          results: nextResults,
          gained: Math.max(0, Math.floor(twNum(res.pull.gained, fallbackGain))),
          stampsAfter: Math.max(0, Math.floor(twNum(res.pull.stampsAfter, twNum(freshRaw && freshRaw.gacha && freshRaw.gacha.stamps, stamps)))),
        };
        applyRun(nextRun);
        // 新住客：记到柜子的「新」标记（首次开柜高亮「新住客」，看过即消）。
        try {
          if (typeof localStorage !== 'undefined') {
            const freshIds = nextResults.filter((r) => r.isNew).map((r) => r.id);
            if (freshIds.length) {
              let old = [];
              try { old = JSON.parse(localStorage.getItem('tw-cab-new:v1') || '[]'); } catch (err) { old = []; }
              if (!Array.isArray(old)) old = [];
              old.forEach((x) => { if (freshIds.indexOf(x) < 0) freshIds.push(x); });
              localStorage.setItem('tw-cab-new:v1', JSON.stringify(freshIds.slice(0, 20)));
            }
          }
        } catch (err) { /* ignore */ }
        // 预加载本轮角色图（SSR 大图 / 结果卡），避免首帧白图。
        try {
          if (typeof window !== 'undefined' && typeof window.Image === 'function') {
            nextResults.forEach((r) => { if (r && r.image) { const im = new window.Image(); im.src = r.image; } });
          }
        } catch (err) { /* ignore */ }
        if (reducedRef.current || skipWantedRef.current) {
          skipWantedRef.current = false;
          const all = {};
          nextResults.forEach((r, i) => { all[i] = true; });
          applyOpened(all);
          setDrop(n);
          setStage('overview');
          sound('summary');
          return;
        }
        const gap = n === 10 ? 122 : 0;
        const base = n === 10 ? 1000 : 760;
        for (let i = 0; i < n; i += 1) {
          later(() => {
            setDrop((d) => Math.max(d, i + 1));
            sound('drop', i);
            if (fxRef.current) fxRef.current.land();
          }, base + i * gap);
        }
        later(() => {
          if (revealRef.current || cascadeRef.current) return;
          setStage('tray');
          sound('settle');
        }, base + (n - 1) * gap + 280);
      }

      const onCrank = () => {
        if (busyRef.current) return;
        if (stage === 'tray') { setShort('先点开托盘里的胶囊，或「全部打开」。'); return; }
        if (stage !== 'idle') return;
        if (!inserted) { setShort('先投一枚票币，再转一下摇柄。'); return; }
        if (avail < inserted) { setShortSay(shortMsg); return; }
        void requestCapsules(inserted);
      };

      const onAgain = () => {
        if (busyRef.current || revealRef.current || !run) return;
        const c = run.count === 10 ? 10 : 1;
        if (avail < c) { setShortSay(shortMsg); return; }
        void requestCapsules(c);
      };

      /* —— 摇柄：拖 ≥ 28px / 转过 55° / 点一下（都不本地掷骰） —— */
      const onCrankDown = (ev) => {
        if (!canCrank || busyRef.current) return;
        let x = 0, y = 0;
        try { x = ev && ev.clientX != null ? ev.clientX : 0; y = ev && ev.clientY != null ? ev.clientY : 0; } catch (err) { /* ignore */ }
        crankDragRef.current = { x, y, ax: x, ay: y, moved: false, lastA: 0 };
        setCrankDeg(0);
        try { if (ev && ev.currentTarget && typeof ev.currentTarget.setPointerCapture === 'function' && ev.pointerId != null) ev.currentTarget.setPointerCapture(ev.pointerId); } catch (err) { /* ignore */ }
      };
      const onCrankMove = (ev) => {
        const d = crankDragRef.current;
        if (!d || !canCrank) return;
        let x = d.x, y = d.y;
        try { x = ev && ev.clientX != null ? ev.clientX : d.x; y = ev && ev.clientY != null ? ev.clientY : d.y; } catch (err) { /* ignore */ }
        const dx = x - d.x, dy = y - d.y;
        const dist = Math.abs(dx) + Math.abs(dy);
        if (!d.moved && dist > 28) {
          d.moved = true;
          // 直线拖也认：位移 > 46px 即当作摇了一圈（仍然不本地掷骰，只触发请求）。
          if (dist > 46 && !d.fired) {
            d.fired = true;
            crankDragRef.current = null;
            setCrankDeg(360);
            suppressClickRef.current = Date.now();
            onCrank();
            return;
          }
        }
        let deg = Math.round(Math.atan2(dy, dx) * 180 / Math.PI);
        if (d.moved && !d.lastA) d.lastA = deg;
        if (d.moved && d.lastA) {
          let delta = deg - d.lastA;
          while (delta > 180) delta -= 360;
          while (delta < -180) delta += 360;
          d.total = (d.total || 0) + Math.abs(delta);
          d.lastA = deg;
          setCrankDeg(Math.round(deg));
          if (d.total >= 55 && !d.fired) {
            d.fired = true;
            crankDragRef.current = null;
            setCrankDeg(360);
            suppressClickRef.current = Date.now();
            onCrank();
          }
        }
      };
      const onCrankUp = () => {
        if (crankDragRef.current) { crankDragRef.current = null; if (!busyRef.current) setCrankDeg(0); }
      };
      const onCrankClick = () => {
        if (Date.now() - (suppressClickRef.current || 0) < 600) { suppressClickRef.current = 0; return; }
        onCrank();
      };

      /* —— 键盘：演出中 Esc / 空格 = 跳过/推进；静止时 Esc 不动作（由外层处理） —— */
      keyHandlerRef.current = (ev) => {
        if (!ev || !ev.key) return;
        if (ev.key === 'Escape') {
          if (weeklyOpen) { ev.preventDefault(); closeWeekly(); return; }
          if (ticketOpen) { ev.preventDefault(); setTicketOpen(false); return; }
          if (busyRef.current) return;
          if (revealRef.current || stage === 'roll' || stage === 'tray') {
            if (stage === 'tray' && !revealRef.current) { /* 托盘静止：Esc 不动作，避免误关 */ return; }
            ev.preventDefault();
            skipShow();
          }
          return;
        }
        if (ev.key === ' ' || ev.key === 'Enter') {
          const rv = revealRef.current;
          if (rv) { ev.preventDefault(); advanceReveal(); }
        }
      };

      /* —— 生命周期：键盘 / reduced-motion 订阅 / 图片预加载 / Canvas / 清理 —— */
      React.useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
        const onKey = (ev) => { try { if (keyHandlerRef.current) keyHandlerRef.current(ev); } catch (err) { /* ignore */ } };
        window.addEventListener('keydown', onKey);
        return () => { try { window.removeEventListener('keydown', onKey); } catch (err) { /* ignore */ } };
      }, []);

      React.useEffect(() => {
        try {
          if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
          const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
          if (!mq || typeof mq.addEventListener !== 'function') return undefined;
          const onChange = () => setReduced(!!(mq && mq.matches));
          mq.addEventListener('change', onChange);
          return () => { try { mq.removeEventListener('change', onChange); } catch (err) { /* ignore */ } };
        } catch (err) { return undefined; }
      }, []);

      React.useEffect(() => {
        try {
          if (typeof window === 'undefined' || typeof window.Image !== 'function') return;
          const list = twList(caps.catalog).filter((c) => c && (c.rarity === 'SSR' || (featured && featured.id === c.id)));
          list.forEach((c) => { if (c.image) { const im = new window.Image(); im.src = c.image; } });
        } catch (err) { /* ignore */ }
      }, []);

      React.useEffect(() => {
        if (reduced) return undefined;
        const canvas = canvasRef.current;
        const el = stageElRef.current;
        if (!canvas || typeof canvas.getContext !== 'function') return undefined;
        let engine = null;
        try { engine = twGcFxStart(canvas, el); } catch (err) { engine = null; }
        fxRef.current = engine;
        return () => { fxRef.current = null; try { if (engine) engine.destroy(); } catch (err) { /* ignore */ } };
      }, [reduced]);

      React.useEffect(() => () => {
        clearTimers();
        try { if (fxRef.current) fxRef.current.destroy(); } catch (err) { /* ignore */ }
        fxRef.current = null;
        try { if (sfxRef.current) sfxRef.current.dispose(); } catch (err) { /* ignore */ }
        sfxRef.current = null;
      }, []);

      /* ───────────── 渲染：顶部栏 ───────────── */
      const topNode = h('div', { className: 'tw-gc-top' },
        h('div', { className: 'tw-gc-brand' },
          h('span', { className: 'tw-gc-brand-pin', 'aria-hidden': 'true' }),
          h('b', { className: 'tw-gc-brand-main' }, '慢吞吞扭蛋剧场'),
          h('span', { className: 'tw-gc-brand-sub' }, '夜场'),
        ),
        h('div', { className: 'tw-gc-hud' },
          showSkip ? h('button', { type: 'button', className: 'tw-gc-skip', 'data-v5-action': 'skip-reveal', 'data-v5-reveal-skip': '1', onClick: skipShow, 'aria-label': '跳过当前演出，直接看结果' }, '跳过 ›') : null,
          h('span', { className: 'tw-gc-jar', 'data-v5-jar': '1', title: '邮票罐' },
            h('i', { className: 'tw-gc-jar-coin', 'aria-hidden': 'true' }, '邮'),
            h('b', { className: 'tw-gc-jar-n' }, String(avail)),
            h('small', null, '邮票'),
          ),
          h('button', {
            type: 'button', className: 'tw-gc-snd' + (muted ? ' tw-gc-snd-off' : ''),
            'data-v7-action': 'sound', 'data-v7-sound': muted ? 'off' : 'on',
            'aria-label': muted ? '开启音效' : '静音', 'aria-pressed': muted ? 'true' : 'false',
            title: muted ? '开启音效' : '静音', onClick: toggleMute,
          }, muted ? '静' : '♪'),
          h('button', { type: 'button', className: 'tw-gc-x', 'data-v5-action': 'close', 'aria-label': '离开扭蛋机', onClick: closeGacha }, '×'),
        ),
      );

      /* ───────────── 渲染：待机（夜场 + 机台 + 票币 + UP 海报） ───────────── */
      const machineNode = (small) => h('div', {
        className: 'tw-gc-machine' + (small ? ' tw-gc-machine-s' : '')
          + (inserted ? ' tw-gc-has-coin' : '') + (canCrank ? ' tw-gc-ready' : '')
          + (small && stage === 'roll' ? ' tw-gc-rolling' : ''),
        'data-v5-machine': '1',
      },
        h(TwImg, {
          className: 'tw-gc-machine-art', src: twArt('capsule-machine.png'), alt: '', eager: true,
          fallbackNode: h('div', { className: 'tw-gc-machine-fb', 'aria-hidden': 'true' }, h('i', null), h('i', null), h('span', null, '扭蛋机')),
        }),
        h('span', { className: 'tw-gc-machine-shade', 'aria-hidden': 'true' }),
        h('span', { className: 'tw-gc-globe' + (small && stage === 'roll' ? ' tw-gc-globe-on' : ''), 'aria-hidden': 'true' }),
        !small ? h('span', { className: 'tw-gc-slot' + (inserted ? ' tw-gc-slot-on' : ''), 'data-v5-slot': '1', 'aria-hidden': 'true' }, h('i', null)) : null,
        !small && inserted ? h('span', { className: 'tw-gc-inserted', 'data-v5-inserted-badge': '1' }, '已投 ' + inserted + ' 枚') : null,
        !small && coinFly > 0 ? h('span', { key: 'cf' + coinFly, className: 'tw-gc-coinfly', 'aria-hidden': 'true' }, '邮') : null,
        !small ? h('button', {
          type: 'button',
          className: 'tw-gc-crank' + (canCrank ? ' tw-gc-crank-on' : '') + (busy ? ' tw-gc-crank-busy' : ''),
          'data-v5-action': 'crank', 'data-v5-crank-turns': String(crankTurns),
          'data-v5-crank-ready': canCrank ? '1' : '0', 'data-v5-crank-deg': String(crankDeg),
          'aria-label': '转动扭蛋机摇柄', title: canCrank ? '拖一下，或点一下' : '先投一枚票币',
          disabled: !canCrank,
          onPointerDown: onCrankDown, onPointerMove: onCrankMove, onPointerUp: onCrankUp, onPointerCancel: onCrankUp,
          onClick: onCrankClick,
        },
          h('span', { className: 'tw-gc-crank-ring', 'aria-hidden': 'true', style: (canCrank || busy) ? { transform: 'rotate(' + crankDeg + 'deg)' } : undefined },
            h('i', { className: 'tw-gc-crank-arrow' }),
          ),
        ) : null,
        !small && canCrank ? h('span', { className: 'tw-gc-crank-tip', 'aria-hidden': 'true' }, '转一下') : null,
      );

      const coinBtn = (n, title, label, art) => {
        const c = n === 10 ? 10 : 1;
        const off = !!(busy || reveal) || avail < c;
        const used = inserted === c;
        return h('button', {
          type: 'button',
          className: 'tw-gc-coin' + (n === 10 ? ' tw-gc-coinx10' : '') + (off ? ' tw-gc-coin-off' : '') + (used ? ' tw-gc-coin-used' : ''),
          'data-v5-action': n === 10 ? 'coin-10' : 'coin-1',
          'data-v5-tender': n === 10 ? '10' : '1',
          'data-v5-dragging': '0',
          'data-v5-used': used ? '1' : '0',
          'aria-disabled': off ? 'true' : 'false',
          'aria-label': title + '：' + label,
          onClick: () => insertCoin(n),
        },
          h('span', { className: 'tw-gc-coinart', 'aria-hidden': 'true' }, art),
          h('span', { className: 'tw-gc-coinlab' }, h('b', null, title), h('small', null, label)),
        );
      };

      const idleNode = h('div', { className: 'tw-gc-idle' },
        h('div', { className: 'tw-gc-hero' },
          machineNode(false),
          inserted > 0 ? null : h('span', { className: 'tw-gc-plaque tw-gc-idle-plaque', role: 'status' }, '先投币'),
        ),
        h('div', { className: 'tw-gc-side' },
          featured ? h('div', { className: 'tw-gc-up', 'data-v5-up': featured.id, 'data-v5-up-poster': '1', title: featuredLore || featured.quirk || featured.name },
            h('span', { className: 'tw-gc-up-tape', 'aria-hidden': 'true' }),
            h('span', { className: 'tw-gc-up-kicker' }, '本期 UP'),
            h('span', { className: 'tw-gc-up-frame' },
              h(TwImg, { className: 'tw-gc-up-img', src: featured.image, alt: '', fallbackNode: h('span', { className: 'tw-gc-up-fb', 'aria-hidden': 'true' }, (featured.name || '灵').slice(0, 1)) }),
            ),
            h('b', { className: 'tw-gc-up-name' }, featured.name || '小生灵'),
            h('span', { className: 'tw-gc-up-quip' }, featured.quirk || ''),
            featuredLore ? h('span', { className: 'tw-gc-up-lore', 'data-v7-up-lore': featured.id }, featuredLore) : null,
          ) : null,
          h('button', {
            type: 'button',
            className: 'tw-gc-posttag' + (weeklyOpen ? ' tw-gc-posttag-on' : '') + (weeklyIsNew ? ' tw-gc-posttag-new' : ''),
            'data-v7-action': 'weekly-open', 'data-v7-weekly-open': '1',
            'data-v7-weekly-issue': String(weeklyData.issueNo),
            'data-v7-weekly-new': weeklyIsNew ? '1' : '0',
            'aria-haspopup': 'dialog', 'aria-expanded': weeklyOpen ? 'true' : 'false',
            'aria-label': '打开邮局上新 · 本周小报' + (weeklyIsNew ? '（有新内容）' : ''),
            title: '邮局上新 · 本周小报' + (weeklyIsNew ? ' · 有新内容' : ''),
            onClick: openWeekly,
          },
            h('span', { className: 'tw-gc-posttag-stamp', 'aria-hidden': 'true' }, weeklyIsNew ? '新' : '邮'),
            h('span', { className: 'tw-gc-posttag-text' },
              h('b', { className: 'tw-gc-posttag-k' }, '邮局上新'),
              h('small', { className: 'tw-gc-posttag-sub' }, '本周小报 · 第 ' + weeklyData.issueNo + ' 期'),
            ),
            h('span', { className: 'tw-gc-posttag-arrow', 'aria-hidden': 'true' }, '›'),
          ),
          h('div', { className: 'tw-gc-coinbox' },
            h('div', { className: 'tw-gc-coins', 'data-v5-coin-tray': '1', role: 'group', 'aria-label': '票币盘：点一下投币' },
              coinBtn(1, '单抽', '一枚 · ' + twNum(costs.single, 1) + ' 邮票', h('i', { className: 'tw-gc-coin-face' }, '邮')),
              coinBtn(10, '十连', '一小卷 · ' + twNum(costs.ten, 10) + ' 枚', h('i', { className: 'tw-gc-coin-stack' }, h('i', null), h('i', null), h('i', null), h('i', null, '邮'))),
            ),
            h('div', { className: 'tw-gc-coinfoot' },
              h('button', { type: 'button', className: 'tw-gc-ticket-tag' + (ticketOpen ? ' tw-gc-tag-on' : ''), 'data-v5-action': 'ticket', 'aria-expanded': ticketOpen ? 'true' : 'false', onClick: toggleTicket }, '小票 · 规则'),
              h('span', { className: 'tw-gc-pity' }, 'SR+ 保底 ' + Math.min(srPityMax, srPityNow) + '/' + srPityMax + ' · SSR ' + Math.min(ssrPityMax, ssrPityNow) + '/' + ssrPityMax),
            ),
          ),
        ),
      );

      /* ───────────── 渲染：落蛋 / 托盘 ───────────── */
      const showTray = !!run;
      const miniNode = (i, r) => h('div', {
        key: 'mini-' + run.nonce + '-' + i,
        className: 'tw-gc-mini tw-gc-mini-' + r.rarity.toLowerCase(),
        'data-v5-capsule': String(i), 'data-v5-opened': '1',
        'data-v5-charm-result': r.id, 'data-v5-rarity': r.rarity,
        'data-v5-new': r.isNew ? '1' : '0', 'data-v5-dup': String(r.dupStamps),
        'data-v5-featured': r.featured ? '1' : '0', 'data-v5-bond': String(r.bond || 1),
        'data-v5-bond-name': r.bondName || twBondName(r.bond), 'data-v5-copies': String(r.copies || 0),
        style: { '--i': String(i) },
      },
        h(TwImg, { className: 'tw-gc-mini-img', src: r.image, alt: r.name, fallbackNode: h('span', { className: 'tw-gc-mini-fb' }, r.name.slice(0, 1)) }),
        h('span', { className: 'tw-gc-mini-name' }, r.name),
        h('span', { className: 'tw-gc-mini-rar' }, r.rarity),
        r.isNew ? h('span', { className: 'tw-gc-mini-new' }, '新') : null,
      );

      const playNode = h('div', { className: 'tw-gc-play' + (stage === 'tray' ? ' tw-gc-traying' : '') },
        h('div', { className: 'tw-gc-playleft' },
          machineNode(true),
          stage === 'roll'
            ? h('span', { className: 'tw-gc-plaque', role: 'status' }, drop > 0 ? '落蛋中…' : '摇着…')
            : null,
        ),
        h('div', { className: 'tw-gc-trayside' },
          !showTray
            ? h('div', { className: 'tw-gc-rollwait' }, h('i', { 'aria-hidden': 'true' }), h('i', { 'aria-hidden': 'true' }), h('i', { 'aria-hidden': 'true' }), h('span', null, '玻璃球转起来了…'))
            : h('div', { className: 'tw-gc-traytw' },
                h('div', { className: 'tw-gc-tray', 'data-v5-tray': '1' },
                  h('div', { className: 'tw-gc-tray-inner ' + (run.count === 10 ? 'tw-gc-tray-ten' : 'tw-gc-tray-one') },
                    results.map((r, i) => {
                      if (i >= drop) return null;
                      const isOpen = opened[i] === true;
                      if (isOpen) return miniNode(i, r);
                      return h('button', {
                        key: 'cap-' + run.nonce + '-' + i, type: 'button',
                        className: 'tw-gc-cap' + (stage === 'roll' ? ' tw-gc-cap-in' : ''),
                        'data-v5-capsule': String(i), 'data-v5-opened': '0',
                        'aria-label': '第 ' + (i + 1) + ' 颗胶囊，点开',
                        style: { '--i': String(i) },
                        disabled: busy || !!reveal || stage === 'roll',
                        onClick: () => openOne(i),
                      },
                        h('span', { className: 'tw-gc-cap-top', 'aria-hidden': 'true' }),
                        h('span', { className: 'tw-gc-cap-bot', 'aria-hidden': 'true' }),
                        h('span', { className: 'tw-gc-cap-shine', 'aria-hidden': 'true' }),
                      );
                    }),
                  ),
                  h('span', { className: 'tw-gc-tray-edge', 'aria-hidden': 'true' }),
                ),
                stage === 'tray' && !allOpened ? h('div', { className: 'tw-gc-trayacts' },
                  h('button', { type: 'button', className: 'tw-gc-openall', 'data-v5-action': 'open-all', onClick: openAll }, '全部打开'),
                ) : null,
              ),
        ),
      );

      /* ───────────── 渲染：结算（单抽立牌 / 十连托盘总览） ───────────── */
      let overviewNode = null;
      if (run && stage === 'overview') {
        const gainText = twGcGainText(results);
        const anyNew = results.some((r) => r.isNew);
        const bestIdx = (() => {
          let bi = 0;
          for (let i = 1; i < results.length; i += 1) {
            if (twRarityOrder(results[i].rarity) < twRarityOrder(results[bi].rarity)) bi = i;
            else if (twRarityOrder(results[i].rarity) === twRarityOrder(results[bi].rarity) && results[i].featured && !results[bi].featured) bi = i;
          }
          return bi;
        })();
        const bestLore = results[bestIdx] ? twGcLoreOf(caps, results[bestIdx].id) : '';
        if (run.count !== 10) {
          const r = results[0];
          const mo = twGcMotifOf(r.id);
          const ascend = twGcQuickAscend(r);
          const bi = twGcBondInfo(r);
          const sb = twGcStatusBadge(r);
          const loreText = twGcLoreOf(caps, r.id);
          const noteText = twGcNoteOf(caps, r.id);
          overviewNode = h('div', {
            className: 'tw-gc-final tw-gc-final-one tw-gc-final-' + r.rarity.toLowerCase() + (r.rarity === 'SSR' ? ' tw-gc-motif-' + mo.key : ''),
            'data-v5-summary': '1', 'data-v5-best': '1',
            'data-v5-capsule': '0', 'data-v5-opened': '1',
            'data-v5-charm-result': r.id, 'data-v5-rarity': r.rarity,
            'data-v5-new': r.isNew ? '1' : '0', 'data-v5-dup': String(r.dupStamps),
            'data-v5-featured': r.featured ? '1' : '0', 'data-v5-bond': String(r.bond || 1),
            'data-v5-bond-name': r.bondName || twBondName(r.bond), 'data-v5-copies': String(r.copies || 0),
            'data-v7-motif': r.rarity === 'SSR' ? mo.key : undefined,
          },
            h('div', { className: 'tw-gc-final-glow', 'aria-hidden': 'true' }),
            h('div', { className: 'tw-gc-final-art' },
              h(TwImg, { className: 'tw-gc-final-img', src: r.image, alt: r.name, eager: true, fallbackNode: h('span', { className: 'tw-gc-final-fb' }, r.name.slice(0, 1)) }),
              h('span', { className: 'tw-gc-final-pool', 'aria-hidden': 'true' }),
            ),
            h('div', { className: 'tw-gc-final-info' },
              h('span', { className: 'tw-gc-final-kicker' }, '收进柜子'),
              h('div', { className: 'tw-gc-final-titlerow' },
                h('span', { className: 'tw-gc-final-rar tw-gc-rar-' + r.rarity.toLowerCase() }, r.rarity),
                h('h2', { className: 'tw-gc-final-name' }, r.name),
              ),
              h('p', { className: 'tw-gc-final-quip' }, r.quirk),
              loreText ? h('div', { className: 'tw-gc-final-lore' },
                h('span', { className: 'tw-gc-final-lore-k' }, '邮差便笺'),
                h('p', { className: 'tw-gc-final-lore-t', 'data-v7-lore': r.id }, loreText),
                noteText ? h('span', { className: 'tw-gc-final-lore-sign', 'data-v7-postman-note': r.id }, noteText) : null,
              ) : null,
              h('div', { className: 'tw-gc-final-badges' },
                r.featured ? h('span', { className: 'tw-gc-ribbon' }, '本期 UP') : null,
                sb ? h('span', { className: bi.ascend ? 'tw-gc-badge-up' : 'tw-gc-badge-new' }, sb) : null,
              ),
              h('div', { className: 'tw-gc-final-bond' },
                twGcSeals(r, { large: true }),
                h('span', { className: 'tw-gc-final-bt', 'data-v5-dup-text': bi.isNew ? undefined : '1' }, twGcBondText(r)),
              ),
              h('div', { className: 'tw-gc-final-foot' },
                h('span', { className: 'tw-gc-gain', 'data-v5-gain': '1' }, gainText),
                (r.isNew && r.rarity === 'SSR') ? h('button', { type: 'button', className: 'tw-gc-btn tw-gc-tocab', 'data-v7-action': 'to-cabinet', onClick: () => { if (typeof p.onOpenCabinet === 'function') p.onOpenCabinet(); } }, '去柜子看看') : null,
                h('button', { type: 'button', className: 'tw-gc-btn tw-gc-again', 'data-v5-action': 'crank-again', disabled: busy || !canAgain, title: canAgain ? '再摇一次' : '邮票不够', onClick: onAgain }, '再摇一次'),
                h('button', { type: 'button', className: 'tw-gc-btn tw-gc-accept', 'data-v7-action': 'accept', onClick: closeGacha }, '收下'),
              ),
            ),
          );
        } else {
          overviewNode = h('div', { className: 'tw-gc-final tw-gc-final-ten', 'data-v5-summary': '1' },
            h('div', { className: 'tw-gc-sumhead' },
              h('div', { className: 'tw-gc-sumtitle' },
                h('b', null, '十颗都开好啦'),
                h('span', { className: 'tw-gc-gain', 'data-v5-gain': '1' }, gainText),
              ),
              h('div', { className: 'tw-gc-sumseals' },
                anyNew ? h('span', { className: 'tw-gc-sumseal' }, 'NEW ×' + results.filter((x) => x.isNew).length) : null,
                h('span', { className: 'tw-gc-sumseal' }, '羁绊 ×' + results.filter((x) => !x.isNew).length),
                h('span', { className: 'tw-gc-sumseal tw-gc-sumseal-pity' }, 'SR+ ' + Math.min(srPityMax, srPityNow) + '/' + srPityMax + ' · SSR ' + Math.min(ssrPityMax, ssrPityNow) + '/' + ssrPityMax),
              ),
            ),
            h('div', { className: 'tw-gc-grid' },
              results.map((r, i) => {
                const isBest = i === bestIdx;
                const ascend = twGcQuickAscend(r);
                const bi = twGcBondInfo(r);
                return h('div', {
                  key: 'ov-' + run.nonce + '-' + i,
                  className: 'tw-gc-card tw-gc-card-' + r.rarity.toLowerCase() + (isBest ? ' tw-gc-best' : '') + (ascend ? ' tw-gc-upg' : ''),
                  'data-v5-capsule': String(i), 'data-v5-opened': '1',
                  'data-v5-charm-result': r.id, 'data-v5-rarity': r.rarity,
                  'data-v5-new': r.isNew ? '1' : '0', 'data-v5-dup': String(r.dupStamps),
                  'data-v5-featured': r.featured ? '1' : '0', 'data-v5-bond': String(r.bond || 1),
                  'data-v5-bond-name': r.bondName || twBondName(r.bond), 'data-v5-copies': String(r.copies || 0),
                  style: { '--i': String(i) },
                },
                  isBest ? h('span', { className: 'tw-gc-besttag', 'data-v5-best': '1' }, '最亮的一颗') : null,
                  h('div', { className: 'tw-gc-card-art' },
                    h(TwImg, { className: 'tw-gc-card-img', src: r.image, alt: r.name, fallbackNode: h('span', { className: 'tw-gc-card-fb' }, r.name.slice(0, 1)) }),
                    r.featured ? h('span', { className: 'tw-gc-card-up' }, 'UP') : null,
                    r.rarity === 'SSR' ? h('span', { className: 'tw-gc-card-star', 'aria-hidden': 'true' }, '✦') : null,
                  ),
                  h('div', { className: 'tw-gc-card-meta' },
                    h('span', { className: 'tw-gc-card-rar' }, r.rarity),
                    h('b', { className: 'tw-gc-card-name' }, r.name),
                    h('span', { className: 'tw-gc-card-sub', 'data-v5-dup-text': r.isNew ? undefined : '1' },
                      r.isNew ? 'NEW' : (bi.ascend ? bi.prevName + ' → ' + bi.name : (bi.full ? '羁绊已满 · 旅伴' : '羁绊 +1 · ' + bi.name))),
                  ),
                );
              }),
            ),
            h('div', { className: 'tw-gc-sumfoot' },
              bestLore ? h('span', { className: 'tw-gc-sumfoot-note', 'data-v7-lore': results[bestIdx].id, title: bestLore }, '邮差便笺 · ' + bestLore) : null,
              results.some((x) => x.rarity === 'SSR' && x.isNew) ? h('button', { type: 'button', className: 'tw-gc-btn tw-gc-tocab', 'data-v7-action': 'to-cabinet', onClick: () => { if (typeof p.onOpenCabinet === 'function') p.onOpenCabinet(); } }, '去柜子看看') : null,
              h('button', { type: 'button', className: 'tw-gc-btn tw-gc-again', 'data-v5-action': 'crank-again', disabled: busy || !canAgain, title: canAgain ? '再摇一次' : '邮票不够', onClick: onAgain }, '再摇一次'),
              h('button', { type: 'button', className: 'tw-gc-btn tw-gc-accept', 'data-v7-action': 'accept', onClick: closeGacha }, '收下'),
            ),
          );
        }
      }

      /* ───────────── 渲染：揭示层（R/SR/SSR） ───────────── */
      let revealNode = null;
      if (reveal) {
        const r = reveal.res;
        const tier = reveal.tier;
        const rvSub = reveal.sub || 'show';
        if (tier === 'SSR') {
          const mo = twGcMotifOf(r.id);
          const worldOn = ['world', 'identity', 'ascend', 'settle'].indexOf(rvSub) >= 0;
          const idOn = ['identity', 'ascend', 'settle'].indexOf(rvSub) >= 0;
          const ascend = !!reveal.ascend;
          const bi = twGcBondInfo(r);
          const sb = twGcStatusBadge(r);
          const loreText = twGcLoreOf(caps, r.id);
          const noteText = twGcNoteOf(caps, r.id);
          const noteShow = loreText || ('邮差还在写这一页，先把它的小习惯记下来：' + twStr(r.quirk));
          revealNode = h('div', {
            className: 'tw-gc-rv tw-gc-ssr tw-gc-motif-' + mo.key + ' tw-gc-st-' + rvSub + (ascend ? ' tw-gc-ssr-upg' : ''),
            'data-v5-reveal': 'SSR', 'data-v5-reveal-charm': r.id, 'data-v5-reveal-stage': rvSub,
            'data-v7-motif': mo.key, 'data-v7-ssr-particles': String(TW_GC_SSR_PARTICLES),
            'data-v7-ssr-upgrade': ascend ? '1' : '0', 'data-v7-ssr-auto': reveal.auto ? '1' : '0',
            role: 'dialog', 'aria-label': r.name + '，SSR 揭示',
            onClick: advanceReveal,
          },
            h('div', { className: 'tw-gc-ssr-sky', 'aria-hidden': 'true' }),
            h('div', { className: 'tw-gc-ssr-rays', 'aria-hidden': 'true' }),
            h('div', { className: 'tw-gc-ssr-beam', 'aria-hidden': 'true' }),
            h('div', { className: 'tw-gc-ssr-goldring', 'aria-hidden': 'true' }, h('i', null), h('i', null), h('i', null)),
            h('div', { className: 'tw-gc-ssr-deco', 'aria-hidden': 'true' }, twGcDeco(mo)),
            h('div', { className: 'tw-gc-ssr-foil', 'aria-hidden': 'true' }, twGcFoils()),
            h('div', { className: 'tw-gc-ssr-flash', 'aria-hidden': 'true' }),
            h('div', { className: 'tw-gc-ssr-seam', 'aria-hidden': 'true' }),
            h('div', { className: 'tw-gc-ssr-inner' },
              h('div', { className: 'tw-gc-ssr-artwrap' },
                h('span', { className: 'tw-gc-ssr-pool', 'aria-hidden': 'true' }),
                h(TwImg, {
                  className: 'tw-gc-ssr-img', src: r.image, alt: r.name, eager: true,
                  fallbackNode: h('span', { className: 'tw-gc-ssr-fb', 'aria-hidden': 'true' }, r.name.slice(0, 1)),
                }),
                (bi.isNew && idOn) ? h('span', { className: 'tw-gc-ssr-newstamp', 'data-v7-new-stamp': '1', 'aria-hidden': 'true' },
                  h('b', null, 'NEW'), h('small', null, '新到')) : null,
              ),
              h('div', { className: 'tw-gc-ssr-copy' },
                h('span', { className: 'tw-gc-ssr-rar' }, 'SSR'),
                h('span', { className: 'tw-gc-ssr-world' }, mo.world),
                h('h2', { className: 'tw-gc-ssr-name' }, r.name),
                h('p', { className: 'tw-gc-ssr-quip' }, r.quirk),
                idOn ? h('div', { className: 'tw-gc-ssr-note' },
                  h('span', { className: 'tw-gc-ssr-note-k' }, '邮差便笺'),
                  h('p', { className: 'tw-gc-ssr-note-t', 'data-v7-lore': r.id }, noteShow),
                  noteText ? h('p', { className: 'tw-gc-ssr-note-sign', 'data-v7-postman-note': r.id }, noteText) : null,
                  h('span', { className: 'tw-gc-ssr-postmark', 'data-v7-postmark': '1', 'aria-hidden': 'true' }, h('b', null, '慢递邮局'), h('small', null, '已盖戳')),
                ) : null,
                h('div', { className: 'tw-gc-ssr-tags' + (idOn ? ' tw-gc-on' : '') },
                  r.featured ? h('span', { className: 'tw-gc-ribbon' }, '本期 UP') : null,
                  sb ? h('span', { className: bi.ascend ? 'tw-gc-badge-up' : 'tw-gc-badge-new' }, sb) : null,
                ),
                h('div', { className: 'tw-gc-ssr-bond' + (idOn ? ' tw-gc-on' : '') },
                  twGcSeals(r, { large: true }),
                  h('span', { className: 'tw-gc-ssr-bt', 'data-v5-dup-text': bi.isNew ? undefined : '1' }, twGcBondText(r)),
                ),
                idOn ? h('button', {
                  type: 'button', className: 'tw-gc-ssr-accept', 'data-v7-action': 'accept',
                  onClick: (ev) => { if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation(); finishReveal(); },
                }, '收下') : null,
              ),
            ),
          );
        } else {
          const isSR = tier === 'SR';
          const bi = twGcBondInfo(r);
          const sb = twGcStatusBadge(r);
          const loreText = twGcLoreOf(caps, r.id);
          revealNode = h('div', {
            className: 'tw-gc-rv tw-gc-rv-' + tier.toLowerCase() + (reveal.quick ? ' tw-gc-rv-quick' : '') + (reveal.ascend ? ' tw-gc-rv-upg' : ''),
            'data-v5-reveal': tier, 'data-v5-reveal-charm': r.id, 'data-v5-reveal-stage': 'show',
            'data-v7-reveal-quick': reveal.quick ? '1' : '0',
            role: 'dialog', 'aria-label': r.name + '，' + tier + ' 揭示',
            onClick: advanceReveal,
          },
            h('div', { className: 'tw-gc-rv-aura', 'aria-hidden': 'true' }),
            isSR ? h('div', { className: 'tw-gc-rv-ring', 'aria-hidden': 'true' }) : null,
            h('div', { className: 'tw-gc-rv-stars', 'aria-hidden': 'true' }, twGcRvStars(tier)),
            h('div', { className: 'tw-gc-rv-card' },
              h('div', { className: 'tw-gc-rv-shell', 'aria-hidden': 'true' }, h('i', null), h('i', null)),
              h('div', { className: 'tw-gc-rv-art' },
                h(TwImg, { className: 'tw-gc-rv-img', src: r.image, alt: r.name, eager: true, fallbackNode: h('span', { className: 'tw-gc-rv-fb' }, r.name.slice(0, 1)) }),
              ),
              h('div', { className: 'tw-gc-rv-info' },
                h('span', { className: 'tw-gc-rv-rar' }, tier),
                h('b', { className: 'tw-gc-rv-name' }, r.name),
                h('span', { className: 'tw-gc-rv-quip' }, r.quirk),
                loreText ? h('span', { className: 'tw-gc-rv-lore', 'data-v7-lore': r.id }, loreText) : null,
                h('div', { className: 'tw-gc-rv-tags' },
                  r.featured ? h('span', { className: 'tw-gc-ribbon' }, '本期 UP') : null,
                  sb ? h('span', { className: bi.ascend ? 'tw-gc-badge-up' : 'tw-gc-badge-new' }, sb) : null,
                ),
                h('div', { className: 'tw-gc-rv-bond' },
                  twGcSeals(r, { large: false }),
                  h('span', { 'data-v5-dup-text': bi.isNew ? undefined : '1' }, twGcBondText(r)),
                ),
              ),
            ),
          );
        }
      }

      /* ───────────── 渲染：小票 · 规则 ───────────── */
      const ticketNode = ticketOpen ? h('div', {
        className: 'tw-gc-ticketwrap',
        onClick: (ev) => { if (ev.target === ev.currentTarget) setTicketOpen(false); },
      },
        h('div', { className: 'tw-gc-ticketcard', 'data-v5-ticket': '1', role: 'dialog', 'aria-label': '小票 · 规则' },
          h('span', { className: 'tw-gc-ticketclip', 'aria-hidden': 'true' }),
          h('b', { className: 'tw-gc-tickettitle' }, '小票 · 规则'),
          h('div', { className: 'tw-gc-trow' }, h('b', null, '小生灵'), h('span', null, 'SSR ' + twNum(rates.SSR, 3) + '% · SR ' + twNum(rates.SR, 17) + '% · R ' + twNum(rates.R, 80) + '%')),
          h('div', { className: 'tw-gc-trow' }, h('b', null, '保底'), h('span', null, '连续 ' + srPityMax + ' 回没见 SR+，下一回必有 SR+；连续 ' + ssrPityMax + ' 回没见 SSR，下一回必有 SSR')),
          (beginnerMax > 0) ? h('div', { className: 'tw-gc-trow' }, h('b', null, '启程'), h('span', null, beginnerLeft > 0 ? '前 ' + beginnerMax + ' 回内必见 SSR · 还差 ' + beginnerLeft + ' 回' : '前 ' + beginnerMax + ' 回内必见 SSR · 已生效')) : null,
          h('div', { className: 'tw-gc-trow' }, h('b', null, '本期 UP'), h('span', null, (featured ? featured.name : '小生灵') + ' · 抽到 SSR 时一半机会是它；没遇上，下一次 SSR 必是它')),
          h('div', { className: 'tw-gc-trow' }, h('b', null, '重复'), h('span', null, '抽到重复的小生灵 → 羁绊 +1；一位小生灵 1 份初见、2–3 份熟悉、4 份以上旅伴；满阶后不再增加')),
          h('div', { className: 'tw-gc-trow' }, h('b', null, '邮票'), h('span', null, '新明信片首次收录得邮票：R +1 · SR +2 · SSR +3；每趟归来不再另发邮票，三叶草也不换邮票')),
          h('div', { className: 'tw-gc-trow' }, h('b', null, '投币'), h('span', null, '一枚 ' + twNum(costs.single, 1) + ' 邮票 · 一小卷 ' + twNum(costs.ten, 10) + ' 邮票')),
          h('div', { className: 'tw-gc-ticketpity' },
            h('span', null, 'SR+ 保底 ' + Math.min(srPityMax, srPityNow) + ' / ' + srPityMax),
            h('span', null, 'SSR 保底 ' + Math.min(ssrPityMax, ssrPityNow) + ' / ' + ssrPityMax),
            caps.guaranteed ? h('span', { className: 'tw-gc-ticketg' }, '下只 SSR 必为当期') : null,
          ),
          h('button', { type: 'button', className: 'tw-gc-ticketclose', 'data-v7-action': 'ticket-close', onClick: () => setTicketOpen(false) }, '收好小票'),
        ),
      ) : null;

      /* ───────────── 渲染：邮局上新 · 本周小报（纸质感浮层；× / 背景 / Esc 可关） ───────────── */
      const weeklyNode = weeklyOpen ? h('div', {
        className: 'tw-gc-paperwrap',
        'data-v7-weekly': '1',
        onClick: (ev) => { if (ev && ev.target === ev.currentTarget) closeWeekly(); },
      },
        h('div', {
          className: 'tw-gc-paper' + (reduced ? ' tw-gc-paper-still' : ''),
          'data-v7-weekly-card': '1',
          'data-v7-weekly-feature': weeklyData.featured.id,
          role: 'dialog', 'aria-modal': 'true', 'aria-label': '邮局上新 · 本周小报',
        },
          h('span', { className: 'tw-gc-paperclip', 'aria-hidden': 'true' }),
          h('button', {
            type: 'button', className: 'tw-gc-paper-x', 'data-v7-action': 'weekly-close',
            'aria-label': '合上小报', title: '合上小报', onClick: closeWeekly,
          }, '×'),
          h('div', { className: 'tw-gc-paper-masthead' },
            h('div', { className: 'tw-gc-paper-mast-l' },
              h('span', { className: 'tw-gc-paper-kicker' }, '慢递邮局 · 夜班号外'),
              h('b', { className: 'tw-gc-paper-title' }, '邮局上新'),
            ),
            h('div', { className: 'tw-gc-paper-mast-r' },
              h('span', { className: 'tw-gc-paper-issue', 'data-v7-weekly-issue': String(weeklyData.issueNo) }, '第 ' + weeklyData.issueNo + ' 期'),
              h('span', { className: 'tw-gc-paper-week' }, '本周小报'),
            ),
            h('span', { className: 'tw-gc-paper-stamp', 'aria-hidden': 'true' }, h('b', null, '新到'), h('small', null, '已盖戳')),
          ),
          h('p', { className: 'tw-gc-paper-headline' }, weeklyData.headline),
          h('p', { className: 'tw-gc-paper-deck' }, weeklyData.deck),
          h('div', { className: 'tw-gc-paper-rule', 'aria-hidden': 'true' }),
          h('div', { className: 'tw-gc-paper-body' },
            h('div', { className: 'tw-gc-paper-news' },
              h('div', { className: 'tw-gc-paper-sec' },
                h('b', { className: 'tw-gc-paper-sec-t' }, '本周新到'),
                h('span', { className: 'tw-gc-paper-sec-s' }, '三位刚从邮袋里探出头的小东西'),
              ),
              weeklyData.arrivals.map((it, i) => h('div', {
                key: 'wk-' + (it.id || i) + '-' + i,
                className: 'tw-gc-paper-item tw-gc-paper-item-' + twStr(it.rarity).toLowerCase(),
                'data-v7-weekly-item': it.id,
                'data-v7-weekly-item-rarity': it.rarity,
              },
                h('div', { className: 'tw-gc-paper-item-art' },
                  h('span', { className: 'tw-gc-paper-num', 'aria-hidden': 'true' }, '0' + (i + 1)),
                  h(TwImg, {
                    className: 'tw-gc-paper-item-img', src: it.image, alt: '',
                    fallbackNode: h('span', { className: 'tw-gc-paper-item-fb', 'aria-hidden': 'true' }, (it.name || '灵').slice(0, 1)),
                  }),
                ),
                h('div', { className: 'tw-gc-paper-item-meta' },
                  h('span', { className: 'tw-gc-paper-item-rar' }, it.rarity),
                  h('b', { className: 'tw-gc-paper-item-name' }, it.name),
                  h('p', { className: 'tw-gc-paper-item-story', 'data-v7-lore': it.id }, it.lore),
                  it.quip && it.quip !== it.lore && !it.lore.includes(it.quip)
                    ? h('span', { className: 'tw-gc-paper-item-quip' }, '“' + it.quip + '”') : null,
                ),
              )),
            ),
            h('aside', { className: 'tw-gc-paper-up', 'data-v7-weekly-up': weeklyData.featured.id },
              h('div', { className: 'tw-gc-paper-up-k' }, h('span', null, '本期 UP'), h('b', null, weeklyData.featured.rarity)),
              h('div', { className: 'tw-gc-paper-up-art' },
                h(TwImg, {
                  className: 'tw-gc-paper-up-img', src: weeklyData.featured.image, alt: '',
                  fallbackNode: h('span', { className: 'tw-gc-paper-up-fb', 'aria-hidden': 'true' }, (weeklyData.featured.name || '灵').slice(0, 1)),
                }),
              ),
              h('b', { className: 'tw-gc-paper-up-name' }, weeklyData.featured.name),
              h('p', { className: 'tw-gc-paper-up-story', 'data-v7-lore': weeklyData.featured.id }, weeklyData.featured.lore),
              weeklyData.featured.note ? h('div', { className: 'tw-gc-paper-note' },
                h('span', { className: 'tw-gc-paper-note-k' }, '邮差便笺'),
                h('p', { className: 'tw-gc-paper-note-t', 'data-v7-postman-note': weeklyData.featured.id }, weeklyData.featured.note),
              ) : null,
            ),
          ),
          h('div', { className: 'tw-gc-paper-foot' },
            h('span', { className: 'tw-gc-paper-ps' }, weeklyData.ps),
            h('span', { className: 'tw-gc-paper-sign' }, weeklyData.sign),
            h('button', { type: 'button', className: 'tw-gc-paper-fold', 'data-v7-action': 'weekly-fold', onClick: closeWeekly }, '把报纸折好'),
          ),
        ),
      ) : null;

      const mainNode = stage === 'idle' ? idleNode : (stage === 'overview' ? overviewNode : playNode);

      return h('div', {
        ref: rootRef,
        className: 'tw-veil tw-gc-veil tw-gc-stage-' + stage + (reveal ? ' tw-gc-in-reveal' : '') + (muted ? ' tw-gc-is-muted' : '') + (reduced ? ' tw-gc-is-reduced' : ''),
        'data-v5-overlay': 'capsule', 'data-v7-overlay': 'gacha',
        'data-v5-phase': phase, 'data-v5-count': String(liveCount), 'data-v5-stamps': String(avail),
        'data-v5-opened-count': String(openedCount), 'data-v5-ticket-open': ticketOpen ? '1' : '0',
        'data-v7-weekly-open': weeklyOpen ? '1' : '0',
        'data-v7-weekly-issue': String(weeklyData.issueNo),
        'data-v7-weekly-new': weeklyIsNew ? '1' : '0',
        'data-v5-inserted': String(inserted), 'data-v5-coin-drag': '0', 'data-v5-drag-coin': '',
        'data-v5-gacha-stage': stage, 'data-v7-phase': reveal ? 'reveal' : stage,
        'data-v5-reveal-skip': showSkip ? '1' : '0',
        'data-v7-sound': muted ? 'off' : 'on', 'data-v7-reduced': reduced ? '1' : '0',
        'data-v7-reveal-tier': reveal ? reveal.tier : undefined,
        role: 'dialog', 'aria-label': '慢吞吞扭蛋剧场',
        onClick: (ev) => {
          if (!ev || ev.target !== ev.currentTarget) return;
          // 小报打开时，点舞台外沿的暗背景也只关小报（算看完，记已读），不误关整台扭蛋机。
          if (weeklyOpen) { closeWeekly(); return; }
          if (!busyRef.current && typeof p.onClose === 'function') p.onClose();
        },
      },
        h('div', { className: 'tw-gc-stage', ref: stageElRef },
          h('div', { className: 'tw-gc-sky', 'aria-hidden': 'true' }),
          h('div', { className: 'tw-gc-strings', 'aria-hidden': 'true' },
            [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => h('i', { key: i, style: { '--i': String(i) } })),
          ),
          h('div', { className: 'tw-gc-cloud tw-gc-cloud-a', 'aria-hidden': 'true' }),
          h('div', { className: 'tw-gc-cloud tw-gc-cloud-b', 'aria-hidden': 'true' }),
          h('div', { className: 'tw-gc-floor', 'aria-hidden': 'true' }),
          h('div', { className: 'tw-gc-lamp', 'aria-hidden': 'true' }),
          topNode,
          h('div', { className: 'tw-gc-main' }, mainNode),
          h('canvas', { className: 'tw-gc-fx', ref: canvasRef, 'aria-hidden': 'true' }),
          revealNode,
          ticketNode,
          weeklyNode,
          short ? h('div', { className: 'tw-gc-short', 'data-v5-short': '1', role: 'status', 'aria-live': 'polite' }, short) : null,
        ),
      );
    }
