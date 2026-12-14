/* 真机测试：挂载面板 → 模拟点击 → 断言（不使用 $ 记号，避免脚本转义问题） */
(function () {
  var out = [];
  function pass(name, extra) { out.push('PASS  ' + name + (extra ? '  [' + extra + ']' : '')); }
  function fail(name, extra) { out.push('FAIL  ' + name + (extra ? '  [' + extra + ']' : '')); }
  function check(name, cond, extra) { (cond ? pass : fail)(name, extra); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function one(sel) { return document.querySelector(sel); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function click(el) {
    if (!el) return false;
    ['pointerdown', 'mousedown', 'mouseup', 'click'].forEach(function (type) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    });
    return true;
  }
  // 真实命中测试：合成 click 会绕过 pointer-events/遮挡；elementFromPoint 才能发现「按钮点不动」。
  function hitOk(sel) {
    var e = one(sel);
    if (!e) return false;
    var b = e.getBoundingClientRect();
    if (b.width < 1 || b.height < 1) return false;
    var t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return !!t && (t === e || e.contains(t));
  }
  function calls(path) { return window.__calls.filter(function (c) { return c.url.indexOf(path) >= 0; }); }
  function text(el) { return el ? String(el.textContent || '') : '无'; }
  function rotOf(t) {
    var m = /matrix\(([^)]+)\)/.exec(t || '');
    if (!m) return 0;
    var v = m[1].split(',').map(Number);
    return Math.atan2(v[1], v[0]) * 180 / Math.PI;
  }
  function normAng(a) { return ((a % 360) + 540) % 360 - 180; }
  function maxAbs(a) { return a.reduce(function (m, x) { return Math.max(m, Math.abs(x)); }, 0); }

  function finish() {
    var errs = window.__errors.slice();
    out.push('');
    out.push('--- 控制台错误 ---');
    out.push(errs.length ? errs.join('\n') : '(无)');
    var failed = out.filter(function (l) { return l.indexOf('FAIL') === 0; }).length;
    out.unshift('===== ' + (failed ? failed + ' 项失败' : '全部通过') + ' =====');
    document.getElementById('results').textContent = out.join('\n');
    document.title = failed ? 'FAILED' : 'DONE';
  }

  function deselect() {
    var b = document.querySelector('.spg-detailback');
    if (b) b.click();
  }

  function poke() {
    var el = document.querySelector('.dsh-pet-root') || document.body;
    try { el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); } catch (e) { /* ignore */ }
  }

  async function main() {
    try { localStorage.clear(); } catch (e) { /* ignore */ }

    if (!window.__factory) { fail('模块 factory 存在'); return finish(); }
    var mod;
    try {
      mod = window.__factory(function (n) {
        if (n === 'react') return window.React;
        if (n === 'react-dom') return window.ReactDOM;   // 浮层要 createPortal 到 body
        return undefined;
      });
    } catch (e) {
      fail('factory 执行', e.message);
      return finish();
    }
    check('factory 返回 apply', typeof mod.apply === 'function');

    var Comp = null;
    var CompOrder = -Infinity;
    var ctx = {
      slots: {
        inject: function (name, gen) { var it = gen(); it.next(); },
        // 单槽假实现：真实 DSH 按 order 渲染多个组件；这里只保留 order 最大的那个（面板 40），
        // 运行时的挂载层（39）由 test/client/runtime-mount.test.mjs + 预览页单独覆盖。
        register: function (opts, comp) {
          var order = opts && typeof opts.order === 'number' ? opts.order : 0;
          if (!Comp || order >= CompOrder) { Comp = comp; CompOrder = order; }
          return function () {};
        },
      },
    };
    try { mod.apply(ctx); } catch (e) { fail('apply 执行', e.message); }
    check('槽位组件已捕获', typeof Comp === 'function');
    if (!Comp) return finish();

    var root = window.ReactDOM.createRoot(document.getElementById('mount'));
    root.render(window.React.createElement(Comp));
    await wait(400);
    check('皮肤 CSS 已注入', !!document.getElementById('sharkpig-games-css'));

    // ---------- 食堂基础 ----------
    window.__state = window.__mkState({ openAt: Date.now(), openPanel: 'canteen' });
    poke();
    await wait(1400);
    check('食堂面板出现', !!one('.spg'));
    check('标题为猪猪食堂', text(one('.spg-title')).indexOf('猪猪食堂') >= 0, text(one('.spg-title')));
    check('两条状态条', all('.spg-stat').length === 2, String(all('.spg-stat').length));
    var CHEF_STYLE_IDS = ['clay', 'ink', 'flat', 'chibi'];
    var chefStyle0 = one('.spg-chef') ? one('.spg-chef').getAttribute('data-chef-style') : '';
    check('主厨是奶蛙厨师位图（不是鲨猪矢量；打开时随机固定 4 款之一）',
      !!one('.spg-chef img.spg-chef-img') && !one('.spg-chef svg')
        && CHEF_STYLE_IDS.indexOf(chefStyle0) >= 0,
      one('.spg-chef-img') ? (one('.spg-chef-img').getAttribute('src') || '') + ' style=' + chefStyle0 : '无主厨');
    check('已取消换装按钮（不再有 .spg-chefstyle / 「换装」字样 / localStorage 偏好）',
      !one('.spg-chefstyle') && text(one('.spg')).indexOf('换装') < 0
        && !window.localStorage.getItem('sharkpig-games:chef-style'),
      'btn=' + !!one('.spg-chefstyle') + ' ls=' + window.localStorage.getItem('sharkpig-games:chef-style'));
    check('木牌只挂有货的（≤12 且窄牌一排）', all('.spg-sign').length > 0 && all('.spg-sign').length <= 12, String(all('.spg-sign').length));
    check('稀有度 class 齐全',
      all('.spg-sign.rare, .spg-sign.epic, .spg-sign.legendary').length > 0,
      'rare=' + all('.spg-sign.rare').length + ' epic=' + all('.spg-sign.epic').length + ' legendary=' + all('.spg-sign.legendary').length);
    // 真实点击回归：V4.2 的 .spg-scene 是 pointer-events:none，菜单/换装/气泡必须自己重新打开命中，
    // 否则 harness 的合成 click 能过、真浏览器却点不动（2026-12-15 用户反馈）。
    check('真实点击可达：菜单 / 木牌（命中自身，不被场景吞掉）',
      hitOk('.spg-allbtn') && hitOk('.spg-sign'),
      'menu=' + hitOk('.spg-allbtn') + ' sign=' + hitOk('.spg-sign'));
    var signNs = all('.spg-sign-n').map(text);
    var signPic = one('.spg-sign .spg-sign-pic');
    var signImg = one('.spg-sign .spg-sign-pic img');
    var signCompact = one('.spg') && one('.spg').className.indexOf('compact') >= 0;
    check('木牌数量是清晰的 ×N 药丸（不是看不懂的裸数字/白块）',
      signNs.length === all('.spg-sign').length && all('.spg-sign').every(function (s) {
        var n = s.querySelector('.spg-sign-n');
        return !!n && /^×\d+$/.test(text(n)) && /有 \d+ 份/.test(s.getAttribute('aria-label') || '');
      }),
      'n=' + signNs.join('/'));
    check('木牌食物图：大号圆角盘 + contain（不裁切包装）',
      !!signPic && !!signImg && signPic.getBoundingClientRect().width >= (signCompact ? 16 : 28)
        && getComputedStyle(signPic).overflow !== 'hidden'
        && getComputedStyle(signImg).objectFit === 'contain',
      'picW=' + (signPic ? Math.round(signPic.getBoundingClientRect().width) : '-')
        + ' overflow=' + (signPic ? getComputedStyle(signPic).overflow : '-')
        + ' fit=' + (signImg ? getComputedStyle(signImg).objectFit : '-'));
    var noTokenBtn = all('.spg-actions .spg-btn')[0];
    check('无票时主按钮不可点', !!noTokenBtn && noTokenBtn.disabled === true, noTokenBtn ? text(noTokenBtn) : '无');

    // ---------- 选中 ----------
    click(all('.spg-sign')[0]);
    await wait(300);
    check('选中后出现详情卡', !!one('.spg-detail'));
    check('详情卡显示名称', text(one('.spg-name')).length > 0, text(one('.spg-name')));
    check('详情卡有稀有度缎带', !!one('.spg-ribbon'), text(one('.spg-ribbon')));
    check('详情卡有效果胶囊', !!one('.spg-effpill'), text(one('.spg-effpill')));
    check('选中后场景常驻+详情浮层', !!one('.spg-scene') && !!one('.spg-detailwrap-float'), 'scene=' + all('.spg-scene').length + ' float=' + all('.spg-detailwrap-float').length);
    check('木牌是 40px+ 的点击目标（不再 19px 窄条）',
      all('.spg-sign').every(function (el) { return el.getBoundingClientRect().width >= 40; }),
      all('.spg-sign').slice(0, 3).map(function (el) { return Math.round(el.getBoundingClientRect().width); }).join('/'));
    check('详情卡有风味描述与图鉴进度',
      !!one('.spg-desc') && text(one('.spg-desc')).length > 0 && text(one('.spg-detail-foot')).indexOf('/') >= 0,
      'desc=' + text(one('.spg-desc')) + ' foot=' + text(one('.spg-detail-foot')));

    // ---------- 喂食成功 ----------
    // 叠层用的时间轴：与 lib/index.js 的 FEED_FX 同值（夹在末尾 4 秒内跑完）
    window.__state.feedFx = {
      clip: '进食-张嘴接食', mouth: { u: 0.498, v: 0.52 },
      appearSec: 1.55, fallStartSec: 1.75, fallSec: 1.45,
      suckStartSec: 3.2, suckSec: 0.2, endSec: 3.5,
    };
    var feedBtn = all('.spg-actions .spg-btn').filter(function (b) { return text(b).indexOf('喂给它') >= 0; })[0];
    check('选中后出现按钮栏', all('.spg-actions .spg-btn').length === 2, String(all('.spg-actions .spg-btn').length));
    check('找到喂给它按钮', !!feedBtn);
    if (feedBtn) {
      click(feedBtn);
      await wait(600);
      check('点击喂食触发 POST /feed', calls('/feed').length === 1, JSON.stringify(calls('/feed')[0] ? calls('/feed')[0].body : null));
      check('喂食后面板保持打开', !!one('.spg'));
      check('喂食时主厨也在张嘴接食', !!one('.spg-chef.bite'), one('.spg-chef') ? one('.spg-chef').className : '无主厨');
      check('喂食显示实际增量', text(one('.spg-toastfixed')).indexOf('+') >= 0, 'toast=' + text(one('.spg-toastfixed')) + ' calls=' + JSON.stringify(window.__calls.slice(-1)));
      // 食物叠层：1.55s 出现、3.5s 结束（与 FEED_FX 同值）
      await wait(1400);
      var flyEl = one('.spg-fly');
      check('喂食出现食物叠层', !!flyEl, flyEl ? flyEl.getAttribute('src') : '没有 .spg-fly');
      check('食物叠层带位移', !!flyEl && String(flyEl.style.transform).indexOf('translate') >= 0, flyEl ? flyEl.style.transform : '无');
      await wait(2000);
      var flyGone = false;
      for (var fgi = 0; fgi < 20; fgi += 1) {
        await wait(300);
        if (!one('.spg-fly')) { flyGone = true; break; }
      }
      var flyLeft = one('.spg-fly');
      check('食物叠层会自动消失', flyGone, flyLeft ? ('仍在，transform=' + flyLeft.style.transform + ' opacity=' + flyLeft.style.opacity) : '');
    }

    // ---------- 图鉴 / 菜单：12 道菜都能翻看，不再"有货才看得到" ----------
    deselect();
    await wait(250);
    var menuBtn = one('.spg-allbtn');
    check('菜单入口常驻（不依赖有货）', !!menuBtn && text(menuBtn).indexOf('菜单') >= 0, menuBtn ? text(menuBtn) : '无');
    if (menuBtn) { click(menuBtn); await wait(450); }
    var menuExpect = Object.keys(window.__state.catalog || {}).filter(function (k) {
      return (Number(window.__state.inventory[k]) || 0) > 0 || Number((window.__state.unlocked || {})[k] || 0) > 0;
    }).length;
    check('菜单只摆拥有过的菜：未见过的不显示（无 .unseen、无「还没见过/未见过」）',
      !!one('.spg-allwrap') && all('.spg-slot').length === menuExpect
        && all('.spg-slot.unseen').length === 0
        && all('.spg-slot').every(function (s) {
          return !!s.querySelector('img') && !!s.querySelector('.spg-slot-name')
            && (s.className.indexOf('owned') >= 0 || s.className.indexOf('seen') >= 0)
            && text(s).indexOf('未见过') < 0 && text(s).indexOf('还没见过') < 0;
        }),
      'wrap=' + !!one('.spg-allwrap') + ' slots=' + all('.spg-slot').length + '/' + menuExpect
        + ' unseen=' + all('.spg-slot.unseen').length);
    var menuSlot = all('.spg-slot')[0];
    if (menuSlot) { click(menuSlot); await wait(400); }
    check('点菜单卡片 → 关闭菜单并打开详情', !one('.spg-allwrap') && !!one('.spg-detail') && text(one('.spg-name')).length > 0,
      'wrap=' + !!one('.spg-allwrap') + ' detail=' + !!one('.spg-detail') + ' name=' + text(one('.spg-name')));
    deselect();
    await wait(250);

    // 解锁过但暂时吃完了：保留卡片并标「吃完了」；没解锁的隐藏；旧的错位灰框（.unseen:after）不再出现。
    window.__state = window.__mkState({ openAt: Date.now() + 8, openPanel: 'canteen' });
    window.__state.inventory = { 'snack.corn': 1 };
    window.__state.unlocked = {
      'snack.corn': Date.now() - 4000, 'snack.chips': Date.now() - 3000, 'drink.mangopomelo': Date.now() - 2000,
    };
    poke();
    await wait(1200);
    if (one('.spg-allbtn')) { click(one('.spg-allbtn')); await wait(450); }
    var threeSlots = all('.spg-slot');
    var seenBadges = all('.spg-slot-seen');
    var seenCard = seenBadges.length ? seenBadges[0].closest('.spg-slot') : null;
    var seenR = seenBadges.length ? seenBadges[0].getBoundingClientRect() : null;
    var seenCardR = seenCard ? seenCard.getBoundingClientRect() : null;
    var firstSlotAfter = all('.spg-slot')[0];
    check('解锁但吃完了的菜仍在菜单（3 张：1 在架 + 2 吃完了；未解锁的隐藏）',
      all('.spg-slot').length === 3 && seenBadges.length === 2
        && text(one('.spg-allwrap')).indexOf('酱香饼') < 0
        && all('.spg-slot').some(function (s) { return text(s).indexOf('薯片') >= 0; })
        && all('.spg-slot').some(function (s) { return text(s).indexOf('杨枝甘露') >= 0; }),
      'slots=' + threeSlots.map(text).join('|') + ' seen=' + seenBadges.length);
    check('「吃完了」角标贴在卡片右上角（不再是被旧扫光 :after 带歪的斜灰框）',
      !!seenR && !!seenCardR
        && seenR.left >= seenCardR.left && seenR.right <= seenCardR.right + 1
        && seenR.top >= seenCardR.top && seenR.top <= seenCardR.bottom
        && getComputedStyle(firstSlotAfter, '::after').content === 'none',
      'badge=' + (seenR ? [Math.round(seenR.left), Math.round(seenR.top), Math.round(seenR.width), Math.round(seenR.height)].join(',') : '-')
        + ' card=' + (seenCardR ? [Math.round(seenCardR.left), Math.round(seenCardR.top), Math.round(seenCardR.width), Math.round(seenCardR.height)].join(',') : '-')
        + ' after=' + (firstSlotAfter ? getComputedStyle(firstSlotAfter, '::after').content : '-'));
    if (one('.spg-all-x')) { click(one('.spg-all-x')); await wait(350); }

    // ---------- 饭票：0 张 ----------
    deselect();
    window.__state = window.__mkState({ openAt: Date.now() + 10, openPanel: 'canteen' });
    window.__state.canteen.meal.tokens = 0;
    poke();
    await wait(1400);
    check('面板重新打开', !!one('.spg'));
    // 每次点开食堂随机固定一套：关掉再开重新摇，且避开上一次；同一次打开内切菜单/等 tick 都不换。
    var styleOpen1 = one('.spg-chef') ? one('.spg-chef').getAttribute('data-chef-style') : '';
    var origRandom = Math.random;
    Math.random = function () { return 0.99; };
    if (one('.spg-close')) { click(one('.spg-close')); await wait(450); }
    window.__state = window.__mkState({ openAt: Date.now() + 11, openPanel: 'canteen' });
    poke();
    await wait(1400);
    Math.random = origRandom;
    var styleOpen2 = one('.spg-chef') ? one('.spg-chef').getAttribute('data-chef-style') : '';
    if (one('.spg-allbtn')) { click(one('.spg-allbtn')); await wait(350); }
    var styleStay = one('.spg-chef') ? one('.spg-chef').getAttribute('data-chef-style') : '';
    if (one('.spg-all-x')) { click(one('.spg-all-x')); await wait(350); }
    check('每次点开食堂随机固定一套（重开换一套、避开上一套；同一次打开内不换）',
      CHEF_STYLE_IDS.indexOf(styleOpen2) >= 0 && styleOpen2 !== styleOpen1
        && styleStay === styleOpen2 && !one('.spg-chefstyle'),
      'open1=' + styleOpen1 + ' open2=' + styleOpen2 + ' stay=' + styleStay);
    var zeroBtn = all('.spg-actions .spg-btn')[0];
    check('0 张票：主按钮不可点', !!zeroBtn && zeroBtn.disabled === true, zeroBtn ? text(zeroBtn) : '无');
    check('0 张票：提示写下一次发放时间', !!zeroBtn && (text(zeroBtn).indexOf('12:00') >= 0 || text(zeroBtn).indexOf('17:30') >= 0), zeroBtn ? text(zeroBtn) : '无');
    if (zeroBtn) {
      click(zeroBtn);
      await wait(300);
      check('0 张票点不开转盘', !one('.spg-wheelring'));
    }

    // ---------- devUnlimitedWheel：无票也能转、不显示票数 ----------
    deselect();
    window.__state = window.__mkState({ openAt: Date.now() + 15, openPanel: 'canteen' });
    window.__state.settings.devUnlimitedWheel = true;
    window.__state.canteen.meal.tokens = 0;
    poke();
    await wait(2800);
    var devBtn = all('.spg-actions .spg-btn').filter(function (b) { return text(b).indexOf('转盘') >= 0; })[0];
    check('devUnlimitedWheel 无票按钮仍可用', !!devBtn && devBtn.disabled === false, devBtn ? text(devBtn) : '无');
    check('devUnlimitedWheel 不显示票数限制', !!devBtn && text(devBtn).indexOf('×') < 0, devBtn ? text(devBtn) : '无');

    // ---------- 转盘：1 张票转一次 ----------
    deselect();
    window.__state = window.__mkState({ openAt: Date.now() + 20, openPanel: 'canteen' });
    window.__state.canteen.meal.tokens = 1;
    poke();
    await wait(3000);
    var mealBtn = all('.spg-actions .spg-btn').filter(function (b) { return text(b).indexOf('转盘') >= 0; })[0];
    check('有票时按钮文案含 ×N', !!mealBtn && text(mealBtn).indexOf('×1') >= 0, mealBtn ? text(mealBtn) : '无');
    if (mealBtn) {
      click(mealBtn);
      await wait(300);
      var hub = one('.spg-hub');
      check('有票时中心按钮可用', !!hub && hub.disabled === false, hub ? 'disabled=' + hub.disabled : '无');
      check('转盘面板显示剩余饭票', /饭票\s*×\s*1/.test(text(one('.spg-wheelfoot') || document.body)), text(one('.spg-wheelfoot')));
      check('转盘有场景化标题（不是一块孤零零的木盘）',
        !!one('.spg-wheelhead') && text(one('.spg-wheelhead')).indexOf('今日吃点什么') >= 0,
        text(one('.spg-wheelhead')));

      // ---------- 转盘几何：图标必须落在扇区中线、同一半径、正向，且与 SVG 盘面同心 ----------
      var ring = one('.spg-wheelring');
      if (ring) {
        var disc = one('.spg-wheeldisc');
        var svg = ring.querySelector('svg');
        var rr = ring.getBoundingClientRect();
        var cx = rr.left + rr.width / 2, cy = rr.top + rr.height / 2;
        var scale = rr.width / (ring.clientWidth || 190);
        var discRot = rotOf(disc ? getComputedStyle(disc).transform : '');
        var wraps = all('.spg-segwrap');
        var seg = 360 / Math.max(1, wraps.length);
        var geoItems = wraps.map(function (w, i) {
          var el = w.querySelector('.spg-segpos');
          var b = el ? el.getBoundingClientRect() : { left: cx, top: cy, width: 0, height: 0 };
          var ix = b.left + b.width / 2, iy = b.top + b.height / 2;
          return {
            i: i, ang: Math.atan2(ix - cx, -(iy - cy)) * 180 / Math.PI,
            r: Math.sqrt(Math.pow(ix - cx, 2) + Math.pow(iy - cy, 2)),
            net: normAng(discRot + rotOf(getComputedStyle(w).transform) + rotOf(getComputedStyle(el).transform))
          };
        });
        var radii = geoItems.map(function (t) { return t.r; });
        check('转盘图标同一半径', radii.length > 0 && maxAbs(radii.map(function (r) { return r - 65 * scale; })) <= 0.6,
          'r=' + radii.map(function (r) { return r.toFixed(1); }).join('/') + ' 期望=' + (65 * scale).toFixed(1));
        var angErrs = geoItems.map(function (t) { return normAng(t.ang - (t.i * seg + seg / 2 + discRot)); });
        check('转盘图标落在扇区中线', angErrs.length > 0 && maxAbs(angErrs) <= 0.6, 'err=' + maxAbs(angErrs).toFixed(2) + '°');
        check('转盘图标静止正向（无残留旋转）', geoItems.length > 0 && maxAbs(geoItems.map(function (t) { return t.net; })) <= 0.6,
          'net=' + geoItems.map(function (t) { return t.net.toFixed(1); }).join('/'));
        var ctm = svg ? svg.getScreenCTM() : null;
        var lineEls = svg ? svg.querySelectorAll('line[stroke="#3d230d"]') : [];
        var lineAngs = [];
        if (ctm) {
          Array.prototype.forEach.call(lineEls, function (l) {
            var pt = new DOMPoint(+l.getAttribute('x2'), +l.getAttribute('y2')).matrixTransform(ctm);
            lineAngs.push(Math.atan2(pt.x - cx, -(pt.y - cy)) * 180 / Math.PI);
          });
        }
        var midErrs = geoItems.map(function (t) {
          return lineAngs[t.i] === undefined ? 999 : normAng(t.ang - (lineAngs[t.i] + seg / 2));
        });
        check('转盘图标与扇区分隔线同圆心', midErrs.length === geoItems.length && maxAbs(midErrs) <= 0.6,
          'lines=' + lineAngs.length + ' err=' + maxAbs(midErrs).toFixed(2) + '°');
        check('转盘 SVG 铺满木盒（190 不是 200）', !!svg && svg.clientWidth === ring.clientWidth && svg.clientHeight === ring.clientHeight,
          svg ? svg.clientWidth + 'x' + svg.clientHeight + ' / ' + ring.clientWidth + 'x' + ring.clientHeight : '无 svg');
        var sb = svg ? svg.getBoundingClientRect() : null;
        check('木外圈与盘面同心', !!sb && Math.abs(sb.left + sb.width / 2 - cx) <= 0.6 && Math.abs(sb.top + sb.height / 2 - cy) <= 0.6,
          sb ? 'svg中心=' + (sb.left + sb.width / 2 - cx).toFixed(2) + ',' + (sb.top + sb.height / 2 - cy).toFixed(2) : '无 svg');
        var ptr = one('.spg-pointer'), hubEl = one('.spg-hub');
        var pr = ptr ? ptr.getBoundingClientRect() : null, hr = hubEl ? hubEl.getBoundingClientRect() : null;
        check('指针与中心钮对齐圆心', !!pr && !!hr && Math.abs(pr.left + pr.width / 2 - cx) <= 0.6 && Math.abs(hr.left + hr.width / 2 - cx) <= 0.6 && Math.abs(hr.top + hr.height / 2 - cy) <= 0.6,
          pr && hr ? '指针dx=' + (pr.left + pr.width / 2 - cx).toFixed(2) + ' 钮dx=' + (hr.left + hr.width / 2 - cx).toFixed(2) + ' 钮dy=' + (hr.top + hr.height / 2 - cy).toFixed(2) : '无');
      } else {
        check('转盘几何（找到 .spg-wheelring）', false, 'no ring');
      }

      if (hub && !hub.disabled) {
        click(hub);
        await wait(3600);
        check('点击转盘触发 POST /meal', calls('/meal').length === 1, JSON.stringify(calls('/meal')[0] ? calls('/meal')[0].body : null));
        check('中奖时只显示气泡（单层，转盘隐藏）', !!one('.spg-prize') && !one('.spg-wheelring'), 'prize=' + !!one('.spg-prize') + ' ring=' + !!one('.spg-wheelring'));
        var pz = one('.spg-prize');
        var pzPos = pz ? getComputedStyle(pz).position : 'none';
        check('气泡在木板内', !!pz && !!one('.spg-wheelboard'), 'inBoard=' + !!(pz && one('.spg-wheelboard')));
        check('气泡显示食材图片', !!(one('.spg-prize') && one('.spg-prize').querySelector('img')), 'img=' + !!(one('.spg-prize') && one('.spg-prize').querySelector('img')));
        check('中奖卡有稀有度/效果/风味（不只是一张图）',
          !!one('.spg-prize-kicker') && !!one('.spg-prize-meta') && /(普通|稀有|史诗|传说)/.test(text(one('.spg-prize-meta')))
            && !!one('.spg-prize-desc') && text(one('.spg-prize-desc')).length > 0,
          'meta=' + text(one('.spg-prize-meta')) + ' desc=' + text(one('.spg-prize-desc')));
        var pzBtns = one('.spg-prize') ? one('.spg-prize').querySelectorAll('button') : [];
        check('气泡只有一个按钮且是「收下」', pzBtns.length === 1 && text(pzBtns[0]).indexOf('收下') >= 0, 'btns=' + pzBtns.length + ' txt=' + (pzBtns[0] ? text(pzBtns[0]) : '-'));
        var pzClose = one('.spg-prize') ? one('.spg-prize').querySelector('button') : null;
        if (pzClose) { click(pzClose); await wait(300); }
        else if (one('.spg-wheelclose')) { click(one('.spg-wheelclose')); await wait(300); }
        check('点收下后转盘还在（只关弹窗）', !!one('.spg-wheelring') && !one('.spg-prize'), 'ring=' + !!one('.spg-wheelring') + ' prize=' + !!one('.spg-prize'));
        check('转完票数扣除（饭票 ×0）', /饭票\s*×\s*0/.test(text(one('.spg-wheelfoot') || document.body)), text(one('.spg-wheelfoot')));
      }
    } else {
      fail('饭点状态下的领饭按钮');
    }

    // ---------- 番茄钟 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 40, openPanel: 'pomodoro' });
    poke();
    await wait(1600);
    check('番茄钟面板出现', !!one('.spg-stepper'), text(one('.spg-title')));
    var startBtn = all('.spg-actions .spg-btn')[0];
    check('找到开始专注按钮', !!startBtn);
    if (startBtn) {
      click(startBtn);
      await wait(500);
      check('点击开始专注触发 POST /start', calls('/start').length === 1, JSON.stringify(calls('/start')[0] ? calls('/start')[0].body : null));
    }

    // ---------- 步进器不被轮询打回 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 60, openPanel: 'pomodoro' });
    poke();
    await wait(2800);
    var step = all('.spg-step')[1];
    check('找到步进器按钮', !!step, 'step=' + all('.spg-step').length);
    if (step) {
      click(step);
      await wait(200);
      var afterClick = text(one('.spg-stepval'));
      await wait(1600);
      var afterPoll = text(one('.spg-stepval'));
      check('步进器点击后生效', afterClick.indexOf('30') >= 0, afterClick);
      check('步进器不被轮询打回', afterClick === afterPoll, afterClick + ' → ' + afterPoll);
      // 下限 25 分：从 30 连点三次「−」也只到 25，不许出现「1 分」这种
      var minusBtn = all('.spg-step')[0];
      if (minusBtn) {
        for (var mi = 0; mi < 3; mi += 1) { click(minusBtn); await wait(120); }
        await wait(300);
        var floored = text(one('.spg-stepval'));
        check('步进器下限是 25 分', floored.indexOf('25') >= 0, floored);
      }
    }

    // ---------- 专注中环形进度 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 80, openPanel: 'pomodoro', phase: 'focus', endsAt: Date.now() + 600000, remainMs: 600000 });
    poke();
    await wait(1600);
    check('专注中显示环形进度', !!one('.spg-dial'));
    check('环形盘有百分比变量', !!one('.spg-dial') && /--p:\s*\d+/.test(one('.spg-dial').getAttribute('style') || ''));

    // ---------- 喂食失败要能看到原因 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 100, openPanel: 'canteen' });
    poke();
    window.__failFeed = true;
    await wait(2800);
    var stockedSlot = all('.spg-slot').filter(function (el) { return el.querySelector('.spg-count'); })[0];
    if (stockedSlot) {
      click(stockedSlot);
      await wait(250);
      if (!one('.spg-detail')) { click(stockedSlot); await wait(250); }
      check('失败用例已选中食材', !!one('.spg-detail'));
      var fb = all('.spg-actions .spg-btn').filter(function (b) { return text(b).indexOf('喂给它') >= 0; })[0];
      if (fb) {
        click(fb);
        await wait(700);
        check('喂食失败后提示可见', !!one('.spg-note'), 'note=' + text(one('.spg-note')) + ' toast=' + text(one('.spg-toastfixed')) + ' calls=' + JSON.stringify(window.__calls.slice(-2)) + ' panel=' + text(one('.spg')).slice(0, 60));
        check('喂食失败后面板不关闭', !!one('.spg'));
      } else {
        fail('找到喂给它按钮（失败用例）');
      }
    }
    window.__failFeed = false;

    // ---------- 空库存 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 120, openPanel: 'canteen' });
    poke();
    window.__state.inventory = {};
    window.__state.canteen.satiety = 0;
    window.__state.canteen.thirst = 0;
    deselect();
    poke();
    await wait(2800);
    check('空库存时面板仍渲染', !!one('.spg'));
    check('空库存显示提示文案', !!one('.spg-empty-d'), text(one('.spg-empty-d')));
    check('空库存显示引导卡', !!one('.spg-empty'), text(one('.spg-empty-t')));
    var emptyMenuBtn = one('.spg-empty-menu');
    if (emptyMenuBtn) { click(emptyMenuBtn); await wait(450); }
    check('空店菜单：未解锁的全部隐藏，显示空菜单引导（不再摆 12 张「未见过」）',
      !!one('.spg-allwrap') && all('.spg-slot').length === 0 && all('.spg-slot.unseen').length === 0
        && !!one('.spg-menu-empty') && text(one('.spg-menu-empty')).indexOf('菜单还是空的') >= 0
        && !!one('.spg-menu-empty .spg-empty-btn') && !!one('.spg-all-x'),
      'wrap=' + !!one('.spg-allwrap') + ' slots=' + all('.spg-slot').length + ' empty=' + !!one('.spg-menu-empty'));
    if (one('.spg-all-x')) { click(one('.spg-all-x')); await wait(350); }
    check('合上菜单回到空店', !one('.spg-allwrap') && !!one('.spg-empty') && !!one('.spg-empty-btn'),
      'wrap=' + !!one('.spg-allwrap') + ' empty=' + !!one('.spg-empty'));
    if (one('.spg-empty-btn')) {
      click(one('.spg-empty-btn'));
      await wait(500);
      check('空状态按钮能切到番茄钟', !!one('.spg-stepper') || !!one('.spg-big') || text(one('.spg-title')).indexOf('番茄钟') >= 0, text(one('.spg-title')));
    } else {
      fail('空状态有引导按钮');
    }
    window.__state = window.__mkState({ openAt: Date.now() + 130, openPanel: 'canteen' });
    poke();
    window.__state.inventory = {};
    window.__state.canteen.satiety = 0;
    window.__state.canteen.thirst = 0;
    await wait(2800);
    check('0 值进度条不报错', all('.spg-fill').length === 2);
    check('未选中时只剩转盘入口（无喂食按钮）', all('.spg-actions .spg-btn').length === 1 && !all('.spg-actions .spg-btn').some(function (b) { return text(b).indexOf('喂给它') >= 0; }), String(all('.spg-actions .spg-btn').length));
    if (false) check('喂给它按钮被禁用', (all('.spg-actions .spg-btn')[0] || {}).disabled === true);

    // ---------- 脏数据 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 140, openPanel: 'canteen' });
    poke();
    window.__state.inventory = { 'snack.ghost': 3, 'snack.corn': 1 };
    deselect();
    poke();
    await wait(2800);
    check('脏库存 key 被过滤', all('.spg-sign').length === 1, '木牌=' + all('.spg-sign').length);
    check('页面上只有一个面板', all('.spg').length === 1, String(all('.spg').length));

    // ---------- 宠物在上半屏时面板不出视口 ----------
    var petEl = document.querySelector('.dsh-pet-root');
    petEl.style.top = '6px';
    window.__state = window.__mkState({ openAt: Date.now() + 160, openPanel: 'canteen' });
    poke();
    await wait(2800);
    var box = one('.spg') ? one('.spg').getBoundingClientRect() : null;
    check('面板顶部不出视口', !!box && box.top >= -1, box ? 'top=' + Math.round(box.top) : '无面板');
    check('面板底部不出视口', !!box && box.bottom <= window.innerHeight + 2, box ? 'bottom=' + Math.round(box.bottom) + ' vh=' + window.innerHeight : '无面板');
    petEl.style.top = '420px';


    // ---------- 无票倒计时文案 ----------
    deselect();
    window.__state = window.__mkState({ openAt: Date.now() + 180, openPanel: 'canteen' });
    window.__state.canteen.meal.tokens = 0;
    poke();
    await wait(2800);
    var chipBtn = all('.spg-actions .spg-btn')[0];
    check('无票提示含发放时间（不写倒计时）', !!chipBtn && /\d{1,2}:\d{2}/.test(text(chipBtn)) && /发饭票/.test(text(chipBtn)), chipBtn ? text(chipBtn) : '无');

    // ---------- 关闭后重开：转盘不应自动展开 ----------
    if (one('.spg-close')) {
      click(one('.spg-close'));
      await wait(300);
      window.__state = window.__mkState({ openAt: Date.now() + 200, openPanel: 'canteen' });
    poke();
      await wait(2800);
      check('重开后不残留转盘', !one('.spg-wheelring'));
    } else {
      fail('找到关闭按钮（关闭重开用例）');
    }

    // ---------- 脏 canteen：缺字段不崩 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 220, openPanel: 'canteen' });
    poke();
    window.__state.canteen = { satiety: undefined, thirst: undefined, meal: { wheel: WHEEL } };
    await wait(2800);
    check('canteen 缺字段仍渲染', !!one('.spg'));
    check('缺字段不显示 NaN', text(one('.spg')).indexOf('NaN') < 0, text(one('.spg')).slice(0, 40));


    // ---------- 空闲入口角标（没用过番茄钟时）----------
    try { localStorage.removeItem('sharkpig-games:used-pomo'); } catch (e) { /* ignore */ }
    if (one('.spg-close')) { click(one('.spg-close')); await wait(300); }
    window.__state = window.__mkState({ openAt: 0, openPanel: 'pomodoro', phase: 'idle' });
    poke();
    await wait(2800);
    check('空闲时出现入口角标', !!one('.spg-idlechip'), text(one('.spg-idlechip')));
    if (one('.spg-idlechip')) {
      click(one('.spg-idlechip'));
      await wait(400);
      check('点角标能打开番茄钟', !!one('.spg-stepper') || !!one('.spg-big'));
    }

    // ---------- 统计信息区已删除（2026-11-28 用户要求）：面板只留 标题 / 计时 / 操作 ----------
    // 以前这里有：本轮奖励卡、最近获得、7 天柱状图、两条脚注、保底进度、安静开关、吃一口/喝一口。
    // 现在全部不渲染；这条断言防它们被"顺手加回来"。
    window.__state = window.__mkState({ openAt: Date.now() + 240, openPanel: 'pomodoro' });
    poke();
    window.__state.lastReward = { type: 'item', key: 'snack.noodle', item: CATALOG['snack.noodle'], at: Date.now() };
    await wait(2800);
    var goneSelectors = ['.spg-reward', '.spg-hist', '.spg-spark', '.spg-pity', '.spg-supervise', '.spg-quickfeed'];
    var leftovers = goneSelectors.filter(function (sel) { return !!one(sel); });
    check('番茄钟不再渲染统计信息区', leftovers.length === 0, '残留=' + leftovers.join(','));

    // ---------- 完成一轮：奖励改用一次性 toast（勿扰时宠物气泡会被拦，客户端必须自己提示） ----------
    window.__state = window.__mkState({ openAt: Date.now() + 250, openPanel: 'pomodoro', phase: 'focus' });
    poke();
    await wait(1400);
    window.__state = window.__mkState({
      openAt: Date.now() + 250, openPanel: 'pomodoro', phase: 'break',
      lastReward: { type: 'item', key: 'snack.noodle', item: CATALOG['snack.noodle'], at: Date.now() },
    });
    poke();
    await wait(1400);
    var rwToast = one('.spg-toastfixed');
    check('完成一轮奖励有 toast 提示', !!rwToast && text(rwToast).indexOf('方便面') >= 0,
      rwToast ? text(rwToast) : '没有 toast');


    // ---------- 钉住 / 撤销 / 奖励历史 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 260, openPanel: 'pomodoro' });
    poke();
    window.__state.rewardHistory = [
      { key: 'snack.corn', at: Date.now() - 2000 },
      { key: 'snack.noodle', at: Date.now() - 1000 },
    ];
    await wait(2800);
    check('面板有勿扰按钮', !!one('.spg-dnd'));
    check('面板有钉住按钮', !!one('.spg-pin'));
    var pinBtn = one('.spg-pin');
    if (pinBtn) {
      click(pinBtn);
      await wait(200);
      var pinAfter = one('.spg-pin');
      check('钉住后状态切换', !!pinAfter && pinAfter.className.indexOf('on') >= 0, pinAfter ? pinAfter.className : '无');
    }

    // 撤销条：模拟放弃后出现
    window.__state = window.__mkState({ openAt: Date.now() + 280, openPanel: 'pomodoro', phase: 'focus', endsAt: Date.now() + 300000, remainMs: 300000 });
    poke();
    await wait(2800);
    var giveUp = all('.spg-linkbtn')[0];
    if (giveUp) {
      click(giveUp);
      await wait(250);
      var giveUp2 = all('.spg-linkbtn')[0];
      click(giveUp2 || giveUp);
      await wait(700);
      check('放弃后出现撤销条', !!one('.spg-undo'), text(one('.spg-undo')));
      var undoBtn = one('.spg-undo-btn');
      if (undoBtn) {
        click(undoBtn);
        await wait(500);
        check('点撤销会调 /undo', calls('/undo').length === 1, JSON.stringify(calls('/undo')[0] ? calls('/undo')[0].body : null));
      } else {
        fail('找到撤销按钮');
      }
    } else {
      fail('找到放弃按钮');
    }


    // ---------- 可领饭时头顶角标 ----------
    if (one('.spg-close')) { click(one('.spg-close')); await wait(300); }
    window.__state = window.__mkState({ openAt: 0, openPanel: 'pomodoro', phase: 'idle' });
    poke();
    window.__state.canteen.meal.tokens = 1;
    deselect();   // 先取消选中，底部才会出现「领饭」而不是「喂给它」
    poke();
    await wait(2800);
    var mealChip = all('.spg-idlechip').filter(function (el) { return text(el).indexOf('领饭') >= 0; })[0];
    if (!mealChip) { poke(); await wait(3000); mealChip = all('.spg-idlechip').filter(function (el) { return text(el).indexOf('领饭') >= 0; })[0]; }
    check('关闭后面板不再渲染', !one('.spg'), one('.spg') ? '面板仍在' : 'ok');
    check('可领时头顶挂领饭角标', !!mealChip, mealChip ? mealChip.className : '无');
    if (mealChip) {
      click(mealChip);
      await wait(400);
      check('点领饭角标打开食堂', text(one('.spg-title')).indexOf('猪猪食堂') >= 0, text(one('.spg-title')));
    }


    // ---------- 合成 & 成就 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 300, openPanel: 'canteen' });
    poke();
    window.__state.inventory['snack.corn'] = 3;
    await wait(2800);
    var cornSlot = all('.spg-sign')[0];
    if (cornSlot) {
      click(cornSlot);
      await wait(250);
      if (!one('.spg-detail')) { click(cornSlot); await wait(250); }
      check('三合一面板按钮出现（在详情卡里，不是被场景挡住的死按钮）',
        !!one('.spg-exchange') && !!one('.spg-detail .spg-exchange') && !!one('.spg-detail .spg-exrow'),
        'btn=' + !!one('.spg-exchange') + ' inDetail=' + !!one('.spg-detail .spg-exchange') + ' txt=' + text(one('.spg-exchange')));
      if (one('.spg-exchange')) {
        click(one('.spg-exchange'));
        await wait(500);
        check('点击合成调用 /exchange', calls('/exchange').length === 1, JSON.stringify(calls('/exchange')[0] ? calls('/exchange')[0].body : null));
      }
    } else {
      fail('找到有库存的格子（合成用例）');
    }

    // 成就横幅
    window.__state = window.__mkState({ openAt: Date.now() + 320, openPanel: 'canteen' });
    poke();
    window.__state.achievedAll = Date.now();
    try { localStorage.removeItem('sharkpig-games:achieved-seen'); } catch (e) { /* ignore */ }
    await wait(2800);
    check('集齐成就横幅出现', !!one('.spg-achieve'), text(one('.spg-achieve-t')));


    // ---------- 宠物消失：计时不能一起消失 ----------
    window.__state = window.__mkState({ openAt: 0, openPanel: 'pomodoro', phase: 'focus', endsAt: Date.now() + 600000 });
    poke();
    await wait(2800);
    var petRoot = document.querySelector('.dsh-pet-root');
    if (petRoot) petRoot.style.display = 'none';
    await wait(3000);
    var noPetUI = one('.spg-mini-fixed') || one('.spg');
    check('宠物消失时计时仍可见', !!noPetUI, noPetUI ? text(noPetUI).slice(0, 40) : '无');
    if (petRoot) petRoot.style.display = '';
    await wait(600);


    // ---------- 断网：面板给出明确提示 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 340, openPanel: 'canteen' });
    poke();
    await wait(3000);
    window.__failState = true;
    await wait(4200);
    check('断网时出现离线提示', !!one('.spg-offline'), text(one('.spg-offline')));
    window.__failState = false;
    await wait(1600);
    check('恢复后离线提示消失', !one('.spg-offline'));


    // ---------- 数据可视化区已删除（2026-11-28）：7 天趋势 / 断签文案 / 脚注都不再渲染 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 360, openPanel: 'pomodoro', phase: 'idle' });
    poke();
    window.__state.dayStats7 = [
      { d: '2026-11-14', n: 3 }, { d: '2026-11-15', n: 0 }, { d: '2026-11-16', n: 5 },
      { d: '2026-11-17', n: 2 }, { d: '2026-11-18', n: 4 }, { d: '2026-11-19', n: 1 },
      { d: '2026-11-20', n: 2 },
    ];
    window.__state.streakDays = 0;
    window.__state.streakLast = 5;
    window.__state.streakRange = { from: '11/13', to: '11/17' };
    await wait(2800);
    var vizGone = ['.spg-spark', '.spg-spark-bar', '.spg-foot'].filter(function (sel) { return !!one(sel); });
    check('番茄钟不再渲染趋势图/脚注', vizGone.length === 0, '残留=' + vizGone.join(','));


    // ---------- 可访问性 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 400, openPanel: 'pomodoro', phase: 'idle' });
    poke();
    await wait(2800);
    var dlg = one('.spg');
    check('面板有 dialog 语义', !!dlg && dlg.getAttribute('role') === 'dialog', dlg ? dlg.getAttribute('role') : '无');
    check('面板有可读名称', !!dlg && !!dlg.getAttribute('aria-label'), dlg ? dlg.getAttribute('aria-label') : '无');
    check('关闭按钮有 aria-label', !!one('.spg-close') && !!one('.spg-close').getAttribute('aria-label'), one('.spg-close') ? one('.spg-close').getAttribute('aria-label') : '无');
    check('图标按钮都可聚焦', all('.spg-close, .spg-pin, .spg-dnd').every(function (b) { return b.tabIndex >= 0; }));
    // Esc 关面板
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(400);
    check('Esc 能关闭面板', !one('.spg'));


    // ---------- 键盘入口 / 焦点 / 语义 ----------
    if (one('.spg-close')) { click(one('.spg-close')); await wait(300); }
    window.__state = window.__mkState({ openAt: 0, openPanel: 'pomodoro', phase: 'idle' });
    poke();
    await wait(3000);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, altKey: true, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, altKey: true, bubbles: true }));
    await wait(600);
    check('Ctrl+Alt+P 能打开面板', !!one('.spg'));
    var actEl = document.activeElement;
    check('打开后焦点在面板内', !!actEl && !!actEl.closest && !!actEl.closest('.spg'), actEl ? (actEl.className || actEl.tagName) : '无');
    // 状态条 / 小字号要看食堂面板
    window.__state = window.__mkState({ openAt: Date.now() + 600, openPanel: 'canteen', phase: 'idle' });
    poke();
    await wait(2800);
    check('状态条有 progressbar 语义', all('.spg-track[role="progressbar"]').length >= 2, String(all('.spg-track[role="progressbar"]').length));
    var tinyEl = one('.spg-stat-top');
    var fs2 = tinyEl ? parseFloat(getComputedStyle(tinyEl).fontSize) : 0;
    check('最小字号不低于 10px', fs2 >= 10, String(fs2));


    // ---------- 木牌跟随 settings.mealIssueAt ----------
    window.__state = window.__mkState({ openAt: Date.now() + 800, openPanel: 'canteen', phase: 'idle' });
    window.__state.settings.mealIssueAt = ['08:00', '20:00'];
    window.__state.canteen.meal.issueAt = ['08:00', '20:00'];
    window.__state.canteen.meal.tokens = 0;
    deselect();
    poke();
    await wait(2800);
    var mealLine = text(one('.spg-meal-sign'));
    check('木牌显示发放时间点（跟随 mealIssueAt）', mealLine.indexOf('08:00') >= 0 && mealLine.indexOf('20:00') >= 0, mealLine);


    // ---------- P4 状态徽章 / 昏迷按钮 / 好饱可喂 ----------
    function moodState(code, label, sat, thi) {
      window.__state = window.__mkState({ openAt: Date.now() + 900, openPanel: 'canteen', phase: 'idle' });
      window.__state.canteen.satiety = sat;
      window.__state.canteen.thirst = thi;
      window.__state.canteen.mood = { code: code, label: label, forced: code === 'full' || code === 'faint', sinceAt: Date.now() };
      poke();
    }
    deselect();
    moodState('faint', '昏迷', 10, 50);
    await wait(3000);
    var fbadge = one('.spg-mood');
    check('昏迷：食堂显示状态徽章', !!fbadge && text(fbadge).indexOf('昏迷') >= 0, fbadge ? fbadge.className + ' / ' + text(fbadge) : '无');
    check('昏迷徽章配色 class', !!fbadge && fbadge.className.indexOf('spg-mood-faint') >= 0, fbadge ? fbadge.className : '无');
    check('昏迷：状态属于鲨猪——厨师不跟着晕，只给鲨猪提醒',
      !!one('.spg-chef') && !one('.spg-chef.mood-faint')
        && !!one('.spg-chefsay') && text(one('.spg-chefsay')).indexOf('鲨猪') >= 0 && text(one('.spg-chefsay')).indexOf('饿') >= 0,
      'chef=' + (one('.spg-chef') ? one('.spg-chef').className : '无') + ' say=' + text(one('.spg-chefsay')));
    check('真实点击可达：鲨猪状态气泡（命中自身，不是 scene 吞掉）', hitOk('.spg-chefsay'),
      'say=' + (one('.spg-chefsay') ? one('.spg-chefsay').className : '无') + ' hit=' + hitOk('.spg-chefsay'));
    var sayBtn = one('.spg-chefsay.act');
    if (sayBtn) { click(sayBtn); await wait(400); }
    check('点鲨猪状态气泡 → 直接给鲨猪选中一份能吃的', !!one('.spg-detail') && text(one('.spg-name')).length > 0,
      'detail=' + !!one('.spg-detail') + ' name=' + text(one('.spg-name')));
    deselect();
    await wait(250);
    if (!one('.spg-detail')) { var fsig = all('.spg-sign')[0]; if (fsig) { click(fsig); await wait(400); } }
    var faintBtn = all('.spg-actions .spg-btn').filter(function (b) { return text(b).indexOf('喂它醒过来') >= 0; })[0];
    check('昏迷时主按钮文案为「喂它醒过来」', !!faintBtn, faintBtn ? text(faintBtn) : all('.spg-actions .spg-btn').map(text).join('/'));
    if (faintBtn) {
      var fBefore = calls('/feed').length;
      click(faintBtn);
      await wait(700);
      check('昏迷按钮仍走 /feed（行为不变）', calls('/feed').length === fBefore + 1, 'calls=' + calls('/feed').length);
    }
    // 好饱：允许喂食（不新增任何 mood 拦截）
    deselect();
    moodState('full', '好饱', 100, 50);
    await wait(3000);
    var fullBadge = one('.spg-mood');
    check('好饱：徽章为橙色 class', !!fullBadge && fullBadge.className.indexOf('spg-mood-full') >= 0, fullBadge ? fullBadge.className + ' / ' + text(fullBadge) : '无');
    check('好饱：厨师不跟着吃撑，只提醒「鲨猪吃不下啦」',
      !!one('.spg-chef') && !one('.spg-chef.mood-full')
        && !!one('.spg-chefsay') && text(one('.spg-chefsay')).indexOf('鲨猪') >= 0 && text(one('.spg-chefsay')).indexOf('吃不下') >= 0,
      'chef=' + (one('.spg-chef') ? one('.spg-chef').className : '无') + ' say=' + text(one('.spg-chefsay')));
    if (!one('.spg-detail')) { var gsig = all('.spg-sign')[0]; if (gsig) { click(gsig); await wait(400); } }
    var fullBtn = all('.spg-actions .spg-btn').filter(function (b) { return text(b).indexOf('喂给它') >= 0 && b.disabled !== true; })[0];
    check('好饱时喂食按钮可用（不拦截）', !!fullBtn, fullBtn ? text(fullBtn) : '无可用按钮');
    if (fullBtn) {
      var gBefore = calls('/feed').length;
      click(fullBtn);
      await wait(700);
      check('好饱时点击仍发 /feed', calls('/feed').length === gBefore + 1, 'calls=' + calls('/feed').length);
    }
    // ok 不显示徽章
    deselect();
    window.__state = window.__mkState({ openAt: Date.now() + 950, openPanel: 'canteen', phase: 'idle' });
    window.__state.canteen.mood = { code: 'ok', label: '正常', forced: false, sinceAt: Date.now() };
    poke();
    await wait(3000);
    check('正常状态不显示徽章', !one('.spg-mood'));
    // 番茄钟显示同一个徽章
    window.__state = window.__mkState({ openAt: Date.now() + 980, openPanel: 'pomodoro', phase: 'focus', endsAt: Date.now() + 600000, remainMs: 600000 });
    window.__state.canteen.mood = { code: 'thirsty', label: '好渴', forced: false, sinceAt: Date.now() };
    poke();
    await wait(3000);
    check('番茄钟显示同一个状态徽章', !!one('.spg-mood.spg-mood-thirsty'), one('.spg-mood') ? one('.spg-mood').className + ' / ' + text(one('.spg-mood')) : '无');

    // ---------- 委托页签 / 三张纸条 / 对话纸（QUEST-IMPLEMENTATION §7.1） ----------
    // 用 mock 注入真实投影字段（text/how/where/doneLine/reward/needs），包括一张 grow 纸条。
    function qItem(id, dim, txt, need, prog, done, claimed, foot, reward, needs, extra) {
      return Object.assign({
        id: id, dim: dim, text: txt, need: need, prog: prog,
        reward: reward === undefined ? 'common' : reward,
        done: done, claimed: claimed, needs: needs || 'none', foot: foot || '',
        how: '做完这张就算过', where: 'none', doneLine: '',
      }, extra || {});
    }
    // mock 与 live 三条纸条逐字一致；grow 只用于对话纸，不放进对外展示的 board 截图。
    var LIVE_EXCHANGE = qItem('q_exchange', 'body', '凑三份同款，换份好的', 1, 0, false, false, '', 'common', 'none',
      { how: '同种食材集齐 3 份，去置换', where: 'canteen', doneLine: '你居然真凑齐了' });
    var LIVE_WATER = qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 0, false, false, '', 'common', 'none',
      { how: '三段 10 分钟以上的离席', where: 'none', doneLine: '你喝了吗，我当你喝了' });
    var LIVE_NOGIVEUP = qItem('q_nogiveup', 'focus', '跑完一轮，中途不放弃', 1, 0, false, false, '', 'ticket', 'none',
      { how: '', where: 'focus', doneLine: '你没放弃，我记着' });
    var GROW = qItem('q_teach', 'grow', '都江堰为什么还在用', 1, 0, false, false, '讲讲看 ›', { kind: 'knowledge' }, 'text',
      { how: '', where: 'none', doneLine: '我记下了，讲得挺好' });
    var Q_LIVE = [LIVE_EXCHANGE, LIVE_WATER, LIVE_NOGIVEUP];
    var Q_TALK = [LIVE_EXCHANGE, LIVE_WATER, GROW];
    function qState(list, extra) {
      var s = window.__mkState({ openAt: Date.now() + 1100, openPanel: 'canteen', phase: 'idle' });
      s.unlocked = {};
      Object.keys(CATALOG).forEach(function (k, i) { s.unlocked[k] = Date.now() - (i + 1) * 60000; });
      s.canteen.meal.tokens = 1;
      s.quests = { day: '2026-11-29', allDone: false, claimable: 0, streakAll: 0, list: list };
      if (extra) Object.keys(extra).forEach(function (k) { s.quests[k] = extra[k]; });
      return s;
    }
    function qResp(extra) {
      var out = Object.assign({}, window.__state || {}, { ok: true }, extra || {});
      return Promise.resolve({ ok: true, json: function () { return Promise.resolve(out); } });
    }
    var qRealFetch = window.fetch;
    var qSleepyNext = false;
    window.fetch = function (url, opts) {
      var u = String(url);
      var body = null;
      try { body = opts && opts.body ? JSON.parse(opts.body) : null; } catch (e) { body = null; }
      if (u.indexOf('/quests/teach') >= 0) {
        return qResp({
          line: '那它为什么不干脆修个大坝呢', move: 'probe', close: false, closeReason: '',
          convo: { questId: body && body.id, turns: [], closeReason: '' },
        });
      }
      if (u.indexOf('/quests/chat') >= 0) {
        if (body && body.close) {
          return qResp({ line: '行，我记住了：鱼嘴分水', move: 'wrap', close: true, closeReason: 'user-stop' });
        }
        if (qSleepyNext) {
          qSleepyNext = false;
          return qResp({ line: '…（它歪在一边睡着了）', move: 'sleepy', close: true, closeReason: 'sleepy' });
        }
        return qResp({ line: '鱼嘴把岷江分成两股', move: 'probe', close: false, closeReason: '' });
      }
      return qRealFetch(url, opts);
    };
    function setVal(el, v) {
      if (!el) return false;
      var desc = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
      if (desc && desc.set) desc.set.call(el, v); else el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    // 清场后重新打开食堂：默认必须是像素场景
    if (one('.spg-close')) { click(one('.spg-close')); await wait(250); }
    window.__state = qState(Q_LIVE);
    poke();
    await wait(1600);
    var tabs0 = all('.spg-tab');
    var tabWidths = tabs0.map(function (t) { return t.getBoundingClientRect().width; });
    var tabWMin = tabWidths.length ? Math.min.apply(null, tabWidths) : 0;
    var tabWMax = tabWidths.length ? Math.max.apply(null, tabWidths) : 0;
    check('委托页签 · 1：食堂顶部有「食堂」「委托」「日记」三枚木牌，默认停在食堂；三块等宽且都不被压缩',
      tabs0.length === 3 && text(tabs0[0]).indexOf('食堂') >= 0 && text(tabs0[1]).indexOf('委托') >= 0
        && text(tabs0[2]).indexOf('日记') >= 0
        && tabs0[0].className.indexOf('on') >= 0 && !!one('.spg-scene') && !one('.spg-board') && !one('.spg-diary-date')
        && tabWMin > 40 && tabWMax - tabWMin <= 0.5,
      'tabs=' + tabs0.map(text).join('/') + ' scene=' + !!one('.spg-scene') + ' board=' + !!one('.spg-board')
        + ' widths=' + tabWidths.map(function (w) { return Math.round(w * 10) / 10; }).join('/'));
    var sceneBox = one('.spg') ? one('.spg').getBoundingClientRect() : null;
    var sceneW = sceneBox ? sceneBox.width : 0;
    var sceneH = sceneBox ? sceneBox.height : 0;
    var sceneSigns = all('.spg-sign').length;
    click(tabs0[1]);
    await wait(500);
    check('委托页签 · 2：切到委托后像素场景消失、三张纸条出现',
      !one('.spg-scene') && all('.spg-qnote').length === 3 && !!one('.spg-board'),
      'scene=' + !!one('.spg-scene') + ' notes=' + all('.spg-qnote').length + ' board=' + !!one('.spg-board'));
    var questBox = one('.spg') ? one('.spg').getBoundingClientRect() : null;
    var questW = questBox ? questBox.width : 0;
    var questH = questBox ? questBox.height : 0;
    check('委托页签 · 3：与食堂同宽同高（切页签面板不跳尺寸）',
      Math.abs(questW - sceneW) <= 1 && Math.abs(questH - sceneH) <= 1 && questW >= 338,
      'scene=' + Math.round(sceneW) + 'x' + Math.round(sceneH) + ' quests=' + Math.round(questW) + 'x' + Math.round(questH));
    var rewardTxt = all('.spg-reward').map(text).join('|');
    check('委托页签 · 奖励用真实 reward 字段（普通食材 / 饭票）',
      all('.spg-reward').length === 3
        && rewardTxt.indexOf('普通') >= 0 && rewardTxt.indexOf('食材') >= 0
        && rewardTxt.indexOf('饭票') >= 0,
      'rewards=' + rewardTxt);
    var howTxt = all('.spg-note-how').map(text);
    var noHowNote = all('.spg-qnote').filter(function (n) { return text(n).indexOf('中途不放弃') >= 0; })[0];
    check('委托页签 · how 非空时才有第二行（与 live 文案逐字一致）',
      howTxt.length === 2
        && howTxt.join('|') === '同种食材集齐 3 份，去置换|三段 10 分钟以上的离席'
        && !!noHowNote && !noHowNote.querySelector('.spg-note-howrow'),
      'how=' + howTxt.join('|') + ' rows=' + all('.spg-note-howrow').length);
    check('委托页签 · where 按钮：canteen / focus 有，none 没有',
      all('.spg-note-where').length === 2 && !!one('.spg-note-where.canteen')
        && !!one('.spg-note-where.focus') && !one('.spg-note-where.none'),
      'where=' + all('.spg-note-where').map(function (b) { return b.className + ':' + text(b); }).join('|'));
    var boardScroll = one('.spg-board-scroll');
    var questPanel = one('.spg');
    var forcedH = questPanel ? { h: questPanel.style.height, min: questPanel.style.minHeight, max: questPanel.style.maxHeight } : null;
    if (questPanel) {
      // 无头窗口只有 430px 高，maxH 到不了 470；这里临时把面板钉到 320×470 再量，
      // 证明契约上限下三张纸条也不溢出，量完立刻还原。
      questPanel.style.height = '470px';
      questPanel.style.minHeight = '470px';
      questPanel.style.maxHeight = '470px';
    }
    var boardScrollRect = boardScroll ? boardScroll.getBoundingClientRect() : null;
    var noteEls = all('.spg-qnote');
    var lastNoteRect = noteEls.length ? noteEls[noteEls.length - 1].getBoundingClientRect() : null;
    var questPanelRect = questPanel ? questPanel.getBoundingClientRect() : null;
    var fitsAt470 = !!boardScroll && !!lastNoteRect && !!boardScrollRect && !!questPanelRect
      && questPanelRect.width >= 318 && questPanelRect.height >= 470
      && boardScroll.scrollHeight <= boardScroll.clientHeight + 1
      && lastNoteRect.bottom <= boardScrollRect.bottom + 1;
    if (questPanel && forcedH) {
      questPanel.style.height = forcedH.h;
      questPanel.style.minHeight = forcedH.min;
      questPanel.style.maxHeight = forcedH.max;
    }
    check('委托页签 · 320×470 面板里三张纸条完整可见（无溢出裁剪）',
      fitsAt470,
      'panel=' + (questPanelRect ? Math.round(questPanelRect.width) + 'x' + Math.round(questPanelRect.height) : '-')
        + ' scroll=' + (boardScroll ? boardScroll.clientHeight + '/' + boardScroll.scrollHeight : '-')
        + ' lastBottom=' + (lastNoteRect && boardScrollRect ? Math.round(lastNoteRect.bottom - boardScrollRect.bottom) : '-'));
    // 固定高度契约：纸条区不被内容拉长；内容超出时内部滚动；footer 永远贴板底（不再随内容高度跳动）。
    var footEl = one('.spg-board-foot');
    var lastNoteAfter = all('.spg-qnote').slice(-1)[0];
    var scrollAfter = one('.spg-board-scroll');
    var boardAfter = one('.spg-board');
    var footR = footEl ? footEl.getBoundingClientRect() : null;
    var boardR = boardAfter ? boardAfter.getBoundingClientRect() : null;
    var noBlank = !!scrollAfter && !!footEl && !!lastNoteAfter && !!boardR && !!footR
      && scrollAfter.scrollHeight - scrollAfter.clientHeight <= 4
      && footR.bottom <= boardR.bottom + 1 && footR.bottom >= boardR.bottom - 2
      && footR.top >= lastNoteAfter.getBoundingClientRect().bottom - 1;
    check('委托页签 · 面板高度固定：纸条区不溢出，footer 贴板底（不再被内容拉长）',
      noBlank,
      'scroll=' + (scrollAfter ? scrollAfter.clientHeight + '/' + scrollAfter.scrollHeight : '-')
        + ' footBottomGap=' + (footR && boardR ? Math.round(boardR.bottom - footR.bottom) : '-')
        + ' footGap=' + (footEl && lastNoteAfter ? Math.round(footEl.getBoundingClientRect().top - lastNoteAfter.getBoundingClientRect().bottom) : '-'));

    // where='canteen'：切回食堂页签
    var goCanteen = one('.spg-note-where.canteen');
    click(goCanteen);
    await wait(500);
    check('委托页签 · where=canteen 点「去食堂」→ 食堂页签',
      !!goCanteen && !!one('.spg-scene') && text(one('.spg-tab.on')).indexOf('食堂') >= 0
        && window.__state.openPanel === 'canteen',
      'scene=' + !!one('.spg-scene') + ' tab=' + text(one('.spg-tab.on')) + ' openPanel=' + window.__state.openPanel);

    // where='focus'：打开番茄钟面板
    click(all('.spg-tab')[1]);
    await wait(400);
    var goFocus = one('.spg-note-where.focus');
    click(goFocus);
    await wait(600);
    check('委托页签 · where=focus 点「去专注」→ 番茄钟面板',
      !!goFocus && !!one('.spg-stepper') && text(one('.spg-title')).indexOf('番茄钟') >= 0,
      'stepper=' + !!one('.spg-stepper') + ' title=' + text(one('.spg-title')));

    // 回到食堂/委托，切到含 grow 的 mock，继续验证缎带和对话纸
    window.__state = qState(Q_TALK);
    poke();
    await wait(1400);
    click(all('.spg-tab')[1]);
    await wait(400);
    check('委托页签 · 4：三张纸条里最多一张带「要动脑」缎带',
      all('.spg-note-flag').length <= 1 && all('.spg-note-flag').length === 1
        && text(one('.spg-note-flag')).indexOf('要动脑') >= 0 && text(one('.spg-note-flag')).indexOf('3 分钟') >= 0,
      'ribbons=' + all('.spg-note-flag').length + ' text=' + text(one('.spg-note-flag')));

    // grow 的 how 留空（第三次文案反馈）：和 q_touch 一样只有一行，
    // 「讲讲看 ›」入口并进标题行，不能因为少一行就丢按钮。
    var growNote = one('.spg-qnote.grow');
    check('委托页签 · grow（how 为空）没有第二行，且「讲讲看 ›」按钮仍在',
      !!growNote && !growNote.querySelector('.spg-note-howrow') && !growNote.querySelector('.spg-note-how')
        && text(growNote).indexOf('讲讲看 ›') >= 0,
      'howrow=' + !!(growNote && growNote.querySelector('.spg-note-howrow'))
        + ' txt=' + (growNote ? text(growNote) : '无'));

    // 点开「要动脑」那张：另外两张收成一行，原地展开对话纸
    click(growNote);
    await wait(300);
    check('委托页签 · 5：点那张纸条后，另外两张收成一行（32px 标题条）',
      all('.spg-strip').length === 2 && !!one('.spg-sheet') && all('.spg-note-flag').length === 0,
      'strips=' + all('.spg-strip').length + ' sheet=' + !!one('.spg-sheet'));
    check('委托页签 · 6a：展开后有题面 + 输入框',
      text(one('.spg-sheet-q')).indexOf('都江堰') >= 0 && !!one('.spg-inp') && !!one('.spg-send'),
      'q=' + text(one('.spg-sheet-q')) + ' input=' + !!one('.spg-inp') + ' send=' + !!one('.spg-send'));

    // 门槛只拦空：空输入发送键不可用；1~4 字给灰字软提示但不拦；5 字直接能发。
    var sendBtn = one('.spg-send');
    check('委托页签 · 6b：空输入时发送键不可用（只拦空）',
      !!sendBtn && sendBtn.disabled === true,
      sendBtn ? 'disabled=' + sendBtn.disabled : '无发送键');

    setVal(one('.spg-inp'), '蓝');
    await wait(120);
    sendBtn = one('.spg-send');
    check('委托页签 · 6c：首轮 1 个字出现灰字软提示，发送键仍可用',
      !!one('.spg-sheet-hint') && text(one('.spg-sheet-hint')).indexOf('就几个字也行') >= 0
        && !!sendBtn && sendBtn.disabled === false,
      'hint=' + (one('.spg-sheet-hint') ? text(one('.spg-sheet-hint')) : '无') +
        ' disabled=' + (sendBtn ? sendBtn.disabled : '-'));

    setVal(one('.spg-inp'), '蓝天炒白');
    await wait(120);
    check('委托页签 · 6d：首轮 4 个字仍显示软提示，发送键仍可用',
      !!one('.spg-sheet-hint') && !!one('.spg-send') && one('.spg-send').disabled === false,
      'hint=' + (one('.spg-sheet-hint') ? text(one('.spg-sheet-hint')) : '无') +
        ' disabled=' + (one('.spg-send') ? one('.spg-send').disabled : '-'));

    setVal(one('.spg-inp'), '蓝天炒白云');
    await wait(120);
    check('委托页签 · 6e：首轮 5 个字软提示消失，发送键可用',
      !one('.spg-sheet-hint') && !!one('.spg-send') && one('.spg-send').disabled === false,
      'hint=' + !!one('.spg-sheet-hint') + ' disabled=' + (one('.spg-send') ? one('.spg-send').disabled : '-'));

    click(one('.spg-send'));
    await wait(80);
    check('委托页签 · 7：它说话前有「…」思考态', !!one('.spg-thinking') && text(one('.spg-thinking')).indexOf('…') >= 0,
      'thinking=' + !!one('.spg-thinking') + ' txt=' + text(one('.spg-thinking')));
    await wait(1300);
    var pigLines = all('.spg-turn-pig .spg-turn-txt').map(text);
    check('委托页签 · 6f：首轮 5 个字（蓝天炒白云）能提交，并出现它的一句',
      pigLines.some(function (t) { return t.indexOf('大坝') >= 0; }),
      'pig=' + pigLines.join(' / '));

    // 开聊后（started=true）不再管长短：1 个字也能发，且不显示软提示。
    setVal(one('.spg-inp'), '嗯');
    await wait(120);
    check('委托页签 · 6g：开聊后 1 个字也能提交，且不再显示软提示',
      !one('.spg-sheet-hint') && !!one('.spg-send') && one('.spg-send').disabled === false,
      'hint=' + !!one('.spg-sheet-hint') + ' disabled=' + (one('.spg-send') ? one('.spg-send').disabled : '-'));
    click(one('.spg-send'));
    await wait(1000);
    var pigLines2 = all('.spg-turn-pig .spg-turn-txt').map(text);
    check('委托页签 · 6h：1 个字提交后出现它的一句',
      pigLines2.length > pigLines.length && pigLines2[pigLines2.length - 1].indexOf('岷江') >= 0,
      'pig=' + pigLines2.join(' / '));

    // 睡着态：下一句让它以 sleepy 收场
    qSleepyNext = true;
    setVal(one('.spg-inp'), '然后呢');
    await wait(80);
    click(one('.spg-send'));
    await wait(1300);
    check('委托页签 · 9：closeReason=sleepy 时出现「戳醒它」按钮',
      !!one('.spg-wake') && text(one('.spg-wake')).indexOf('戳醒它') >= 0,
      'wake=' + !!one('.spg-wake'));
    check('委托页签 · 8a：结束态出现印章与「收下」',
      !!one('.spg-seal') && !!one('.spg-accept') && text(one('.spg-accept')).indexOf('收下') >= 0,
      'seal=' + !!one('.spg-seal') + ' accept=' + text(one('.spg-accept')));
    click(one('.spg-accept'));
    await wait(400);
    check('委托页签 · 8b：点「收下」后纸条回到已完成样式',
      !!one('.spg-qnote.grow.done') && !one('.spg-sheet') && all('.spg-strip').length === 0,
      'done=' + !!one('.spg-qnote.grow.done') + ' sheet=' + !!one('.spg-sheet'));

    // doneLine：完成未领时板底临时显示（3 秒），领完立即收回
    var doneBodyList = [
      qItem('q_exchange', 'body', '凑三份同款，换份好的', 1, 1, true, false, '', 'common', 'none',
        { how: '同种食材集齐 3 份，去置换', where: 'canteen', doneLine: '你居然真凑齐了' }),
      qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 0, false, false, '', 'common', 'none',
        { how: '三段 10 分钟以上的离席', where: 'none', doneLine: '你喝了吗，我当你喝了' }),
      qItem('q_nogiveup', 'focus', '跑完一轮，中途不放弃', 1, 0, false, false, '', 'ticket', 'none',
        { how: '', where: 'focus', doneLine: '你没放弃，我记着' }),
    ];
    window.__state = qState(doneBodyList);
    poke();
    await wait(2400);
    var bodyDone = all('.spg-qnote.done').filter(function (n) { return text(n).indexOf('凑三份') >= 0; })[0];
    check('委托页签 · 13：已完成未领 → 勾选框变绿 + 「领取」按钮',
      !!bodyDone && !!bodyDone.querySelector('.spg-note-box.done') && !!bodyDone.querySelector('.spg-note-claim'),
      'doneBox=' + !!bodyDone + ' claim=' + !!one('.spg-note-claim'));
    check('委托页签 · doneLine 在 done && !claimed 时出现在板底',
      text(one('.spg-board-foot')).indexOf('你居然真凑齐了') >= 0,
      'foot=' + text(one('.spg-board-foot')));

    // 已领取：纸条变灰 + 红章；doneLine 收回
    var claimedList = [
      qItem('q_exchange', 'body', '凑三份同款，换份好的', 1, 1, true, true, '', 'common', 'none',
        { how: '同种食材集齐 3 份，去置换', where: 'canteen', doneLine: '你居然真凑齐了' }),
      qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 0, false, false, '', 'common', 'none',
        { how: '三段 10 分钟以上的离席', where: 'none', doneLine: '你喝了吗，我当你喝了' }),
      qItem('q_nogiveup', 'focus', '跑完一轮，中途不放弃', 1, 0, false, false, '', 'ticket', 'none',
        { how: '', where: 'focus', doneLine: '你没放弃，我记着' }),
    ];
    window.__state = qState(claimedList);
    poke();
    await wait(1400);
    check('委托页签 · 14：已领取 → 纸条变灰 + 红章',
      !!one('.spg-qnote.claimed') && !!one('.spg-qnote.claimed .spg-stamp'),
      'claimed=' + !!one('.spg-qnote.claimed') + ' stamp=' + !!one('.spg-qnote.claimed .spg-stamp'));
    check('委托页签 · claimed 后 doneLine 消失',
      text(one('.spg-board-foot')).indexOf('你居然真凑齐了') < 0,
      'foot=' + text(one('.spg-board-foot')));

    // 空态：三张全领完
    var doneList = [
      qItem('q_exchange', 'body', '凑三份同款，换份好的', 1, 1, true, true, '', 'common', 'none',
        { how: '同种食材集齐 3 份，去置换', where: 'canteen', doneLine: '你居然真凑齐了' }),
      qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 1, true, true, '', 'common', 'none',
        { how: '三段 10 分钟以上的离席', where: 'none', doneLine: '你喝了吗，我当你喝了' }),
      qItem('q_nogiveup', 'focus', '跑完一轮，中途不放弃', 1, 1, true, true, '', 'ticket', 'none',
        { how: '', where: 'focus', doneLine: '你没放弃，我记着' }),
    ];
    window.__state = qState(doneList, { allDone: true, claimable: 0 });
    poke();
    await wait(1400);
    var emptyTxt = text(one('.spg'));
    check('委托页签 · 11：空态换成「今日的三件事都做完了」，且无「暂无/undefined/NaN」',
      text(one('.spg-board-t')).indexOf('今日的三件事都做完了') >= 0
        && emptyTxt.indexOf('暂无') < 0 && emptyTxt.indexOf('undefined') < 0 && emptyTxt.indexOf('NaN') < 0,
      'emptyT=' + text(one('.spg-board-t')) + ' bad=' + (emptyTxt.indexOf('暂无') >= 0 || emptyTxt.indexOf('undefined') >= 0 || emptyTxt.indexOf('NaN') >= 0));

    // 切回食堂：12 格图鉴仍在、转盘仍能打开
    window.__state = qState(Q_LIVE);
    poke();
    await wait(1400);
    click(all('.spg-tab')[0]);
    await wait(500);
    var sceneBack = !!one('.spg-scene') && all('.spg-sign').length === sceneSigns && sceneSigns === 12;
    var wheelBtn = all('.spg-actions .spg-btn')[0];
    if (wheelBtn) { click(wheelBtn); await wait(500); }
    check('委托页签 · 10：切回食堂后 12 格图鉴仍在、转盘仍能打开',
      sceneBack && !!one('.spg-wheelring'),
      'scene=' + !!one('.spg-scene') + ' signs=' + all('.spg-sign').length + '/' + sceneSigns + ' wheel=' + !!one('.spg-wheelring'));

    // needs:'text' 独立于 dim 也能展开；reward 带 key；多步进度；desktop 只在副行加字
    var textOnlyList = [
      qItem('q_exchange', 'body', '凑三份同款，换份好的', 3, 2, false, false, '', { kind: 'item', rarity: 'epic', key: 'snack.corn' }, 'none',
        { how: '同种食材集齐 3 份，去置换', where: 'canteen' }),
      qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 0, false, false, '', 'common', 'none',
        { how: '三段 10 分钟以上的离席', where: 'desktop' }),
      qItem('q_mind', 'mind', '你最近在琢磨什么', 1, 0, false, false, '讲讲看 ›', { kind: 'knowledge' }, 'text',
        { how: '说完就算', where: 'none' }),
    ];
    window.__state = qState(textOnlyList);
    poke();
    await wait(1400);
    click(all('.spg-tab')[1]);
    await wait(500);
    check('委托页签 · 多步委托显示数字进度 2/3（need=1 不显示 0/1）',
      all('.spg-prog-num').length === 1 && text(one('.spg-prog-num')) === '2/3'
        && text(one('.spg-board')).indexOf('0/1') < 0,
      'progress=' + all('.spg-prog-num').map(text).join('|'));
    var deskNote = all('.spg-qnote').filter(function (n) { return text(n).indexOf('起来三次') >= 0; })[0];
    var deskHow = deskNote ? deskNote.querySelector('.spg-note-how') : null;
    check('委托页签 · where=desktop 只决定按钮，不往 how 尾巴拼「在桌面上」',
      !!deskHow && text(deskHow) === '三段 10 分钟以上的离席' && !deskNote.querySelector('.spg-note-where'),
      'how=' + text(deskHow) + ' btn=' + !!(deskNote && deskNote.querySelector('.spg-note-where')));
    var keyImg = one('.spg-qnote .spg-reward img');
    var keyTxt = text(one('.spg-qnote .spg-reward'));
    var mindNote = all('.spg-qnote').filter(function (n) { return text(n).indexOf('琢磨') >= 0; })[0];
    click(mindNote);
    await wait(300);
    check('委托页签 · needs=text 的 mind 纸条也能展开',
      !!one('.spg-sheet') && text(one('.spg-sheet-q')).indexOf('琢磨') >= 0,
      'sheet=' + !!one('.spg-sheet') + ' q=' + text(one('.spg-sheet-q')));
    check('委托页签 · reward 带 key 时用 foodImg',
      !!keyImg && keyTxt.indexOf('史诗') >= 0,
      'img=' + !!keyImg + ' reward=' + keyTxt);

    // how 可空：q_touch（标题已说清）只留单行；下一张 how 非空仍是两行。
    // 单行卡的高度必须按内容收，不许留空/塌陷；混排时进度与奖励的相对位置不许错位。
    var singleList = [
      qItem('q_touch', 'body', '点我五下', 5, 0, false, false, '', 'common', 'none',
        { how: '', where: 'desktop' }),
      qItem('q_exchange', 'body', '凑三份同款，换份好的', 3, 2, false, false, '', 'common', 'none',
        { how: '同种食材集齐 3 份，去置换', where: 'canteen' }),
      qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 0, false, false, '', 'common', 'none',
        { how: '三段 10 分钟以上的离席', where: 'none' }),
    ];
    window.__state = qState(singleList);
    poke();
    await wait(1400);
    var touchNote = all('.spg-qnote').filter(function (n) { return text(n).indexOf('点我五下') >= 0; })[0];
    var line2Note = all('.spg-qnote').filter(function (n) { return text(n).indexOf('凑三份') >= 0; })[0];
    var touchH = touchNote ? touchNote.getBoundingClientRect().height : 0;
    var line2H = line2Note ? line2Note.getBoundingClientRect().height : 0;
    check('委托页签 · q_touch（how 为空）没有第二行，且高度不塌陷',
      !!touchNote && !touchNote.querySelector('.spg-note-howrow') && !touchNote.querySelector('.spg-note-how')
        && touchH >= 30 && touchH < line2H - 4,
      'howrow=' + !!(touchNote && touchNote.querySelector('.spg-note-howrow'))
        + ' h=' + Math.round(touchH) + ' twoLine=' + Math.round(line2H));
    check('委托页签 · how 为空的卡片文字里不出现「在桌面上」（尾巴已删）',
      !!touchNote && text(touchNote).indexOf('在桌面上') < 0,
      'txt=' + (touchNote ? text(touchNote) : '无'));
    var touchProg = touchNote ? touchNote.querySelector('.spg-prog-num') : null;
    var touchReward = touchNote ? touchNote.querySelector('.spg-reward') : null;
    var line2Prog = line2Note ? line2Note.querySelector('.spg-prog-num') : null;
    var line2Reward = line2Note ? line2Note.querySelector('.spg-reward') : null;
    var relTop = function (el, card) {
      return el && card ? el.getBoundingClientRect().top - card.getBoundingClientRect().top : -999;
    };
    check('委托页签 · 单行/两行混排时进度与奖励仍在同一水平线',
      !!touchProg && !!touchReward && !!line2Prog && !!line2Reward
        && Math.abs(relTop(touchProg, touchNote) - relTop(line2Prog, line2Note)) <= 1
        && Math.abs(relTop(touchReward, touchNote) - relTop(line2Reward, line2Note)) <= 1,
      'prog=' + relTop(touchProg, touchNote).toFixed(1) + '/' + relTop(line2Prog, line2Note).toFixed(1)
        + ' reward=' + relTop(touchReward, touchNote).toFixed(1) + '/' + relTop(line2Reward, line2Note).toFixed(1));

    // ---------- 日记页签（DIARY-DESIGN §8：一页一天 / 空页 / 惰性生成 / 不提醒） ----------
    // 后端由别人实现，这里按冻结契约打桩：/diary/compose 只返回 { ok, entry }，不返回整份 /state。
    var diaryComposeCalls = 0;
    var diaryPrevFetch = window.fetch;
    window.fetch = function (url, opts) {
      var u = String(url);
      if (u.indexOf('/diary/compose') >= 0) {
        var dbody = null;
        try { dbody = opts && opts.body ? JSON.parse(opts.body) : null; } catch (e) { dbody = null; }
        diaryComposeCalls += 1;
        window.__calls.push({ url: u, method: 'POST', body: dbody });
        return Promise.resolve({ ok: true, json: function () {
          return Promise.resolve({ ok: true, entry: {
            day: dbody && dbody.day, style: 'log', source: 'template',
            text: '你走了以后，它把碗舔干净了。\n然后趴在窗边等你。', at: Date.now(),
          } });
        } });
      }
      return diaryPrevFetch(url, opts);
    };
    function dState(entries, firstDay) {
      var s = qState(Q_LIVE);
      s.diary = { today: '2026-12-02', entries: entries };
      // firstDay 是左翻边界（DIARY-DESIGN §8）；不传 = 旧行为（latest-365），老用例继续有效。
      if (firstDay) s.diary.firstDay = firstDay;
      s.openAt = Date.now() + 1200;
      return s;
    }
    var D_NORMAL = [
      { day: '2026-11-30', style: 'log', source: 'ai', text: '上午十点来了，点了两下。\n中午吃饭去了四十分钟。', at: 1 },
      { day: '2026-12-01', style: 'one', source: 'ai', text: '你来了，又走了。', at: 2 },
    ];

    // 1) 三枚木牌都在，默认仍停在食堂
    if (one('.spg-close')) { click(one('.spg-close')); await wait(300); }
    window.__state = dState(D_NORMAL);
    poke();
    await wait(1600);
    var dTabs = all('.spg-tab');
    check('日记页签 · 1：食堂顶部三枚木牌（食堂/委托/日记），默认停在食堂',
      dTabs.length === 3 && dTabs[0].className.indexOf('on') >= 0
        && text(dTabs[0]).indexOf('食堂') >= 0 && text(dTabs[2]).indexOf('日记') >= 0
        && !!one('.spg-scene') && !one('.spg-diary-date'),
      'tabs=' + dTabs.map(text).join('/') + ' on=' + (dTabs[0] ? text(dTabs[0]) : '-') + ' scene=' + !!one('.spg-scene'));

    // 2) 切到日记：场景消失、日期刻度出现；面板与食堂首页同宽同高
    var dSceneBox = one('.spg') ? one('.spg').getBoundingClientRect() : null;
    var dSceneW = dSceneBox ? dSceneBox.width : 0;
    var dSceneH = dSceneBox ? dSceneBox.height : 0;
    click(dTabs[2]);
    await wait(500);
    var dPanel = one('.spg');
    var dPanelBox = dPanel ? dPanel.getBoundingClientRect() : null;
    var dPanelW = dPanelBox ? dPanelBox.width : 0;
    var dPanelH = dPanelBox ? dPanelBox.height : 0;
    var dTabsW = one('.spg-tabs') ? one('.spg-tabs').getBoundingClientRect().width : 0;
    check('日记页签 · 2：切到日记后场景消失、出现日期刻度；与食堂同宽同高、三枚木牌不挤',
      !one('.spg-scene') && !!one('.spg-diary-date') && !!dPanel && dPanel.className.indexOf('spg-diary') >= 0
        && Math.abs(dPanelW - dSceneW) <= 1 && Math.abs(dPanelH - dSceneH) <= 1 && dPanelW >= 338
        && dTabsW > 0 && dTabsW <= dPanelW,
      'scene=' + !!one('.spg-scene') + ' date=' + text(one('.spg-diary-date'))
        + ' sceneBox=' + Math.round(dSceneW) + 'x' + Math.round(dSceneH)
        + ' diary=' + Math.round(dPanelW) + 'x' + Math.round(dPanelH) + ' tabs=' + Math.round(dTabsW)
        + ' 木牌宽=' + all('.spg-tab').map(function (t) { return Math.round(t.getBoundingClientRect().width * 10) / 10; }).join('/'));

    // 3) 默认就是昨天（今天还没过完，不写）
    check('日记页签 · 3：默认显示昨天（today=2026-12-02 → 刻度 12/01）',
      text(one('.spg-diary-date')) === '12/01'
        && text(one('.spg-diary-body')).indexOf('你来了，又走了。') >= 0,
      'date=' + text(one('.spg-diary-date')) + ' body=' + text(one('.spg-diary-body')));

    // 4) 翻到前一天：日期变、正文跟着变；text 里的换行按段渲染（一个 block 一段）
    click(one('.spg-diary-arrow.prev'));
    await wait(400);
    check('日记页签 · 4：翻到前一天，日期变化、内容跟着变（按段渲染）',
      text(one('.spg-diary-date')) === '11/30'
        && text(one('.spg-diary-body')) === '上午十点来了，点了两下。中午吃饭去了四十分钟。'
        && diaryComposeCalls === 0,
      'date=' + text(one('.spg-diary-date')) + ' body=' + JSON.stringify(text(one('.spg-diary-body'))) + ' compose=' + diaryComposeCalls);

    // 5) 正文是多个 .spg-diary-p 节点，数量 = mock 文本的段数（DIARY-DESIGN §8）
    var dParas = all('.spg-diary-p');
    check('日记页签 · 5：正文渲染成多个段落节点（.spg-diary-p 数量 = 文本段数）',
      dParas.length === 2
        && text(dParas[0]) === '上午十点来了，点了两下。'
        && text(dParas[1]) === '中午吃饭去了四十分钟。',
      'paras=' + dParas.length + ' [' + dParas.map(text).join(' | ') + ']');

    // 6) 段间距 > 0：靠 margin 撑，不是靠空行
    var dParaGap = dParas.length ? parseFloat(getComputedStyle(dParas[0]).marginBottom) : 0;
    check('日记页签 · 6：段间距 > 0（.spg-diary-p 的 marginBottom）',
      dParaGap > 0,
      'marginBottom=' + dParaGap + 'px');

    // 7) 空页：只有日期，正文空白，不出现任何占位文案
    if (one('.spg-close')) { click(one('.spg-close')); await wait(300); }
    window.__state = dState([{ day: '2026-12-01', style: 'none', source: 'ai', text: '', at: 3 }]);
    poke();
    await wait(1600);
    click(all('.spg-tab')[2]);
    await wait(500);
    var dPaper = one('.spg-diary-paper');
    var dBody = text(one('.spg-diary-body'));
    var dAllTxt = text(one('.spg'));
    var dDateTxt = text(one('.spg-diary-date'));
    var dRest = dPaper ? text(dPaper).replace(dDateTxt, '').replace('‹', '').replace('›', '').trim() : 'NOT-PAPER';
    check('日记页签 · 7：空页纸面只有日期/正文空白（纸外一张摸鱼贴纸），DOM 不含「暂无/undefined/NaN」',
      dDateTxt === '12/01' && !!dPaper && dBody === '' && dRest === ''
        && !one('.spg-diary-writing')
        && !!one('.spg-diary-blanknote') && text(one('.spg-diary-blanknote')).indexOf('摸鱼') >= 0
        && dAllTxt.indexOf('暂无') < 0 && dAllTxt.indexOf('undefined') < 0 && dAllTxt.indexOf('NaN') < 0,
      'date=' + dDateTxt + ' body=' + JSON.stringify(dBody) + ' rest=' + JSON.stringify(dRest)
        + ' note=' + (one('.spg-diary-blanknote') ? text(one('.spg-diary-blanknote')) : '无')
        + ' bad=' + (dAllTxt.indexOf('暂无') >= 0 || dAllTxt.indexOf('undefined') >= 0 || dAllTxt.indexOf('NaN') >= 0));

    // 8) 空页仍然没有任何段落节点（不渲染空 div，也不出现占位字）
    check('日记页签 · 8：空页没有任何 .spg-diary-p',
      all('.spg-diary-p').length === 0,
      'paras=' + all('.spg-diary-p').length);

    // 9) 翻到缺失的日子 → 惰性生成 → 渲染出来（不弹窗、不报错）
    if (one('.spg-close')) { click(one('.spg-close')); await wait(300); }
    diaryComposeCalls = 0;
    window.__state = dState([{ day: '2026-12-01', style: 'one', source: 'ai', text: '你来了，又走了。', at: 2 }]);
    poke();
    await wait(1600);
    click(all('.spg-tab')[2]);
    await wait(500);
    var composeBefore = diaryComposeCalls;
    click(one('.spg-diary-arrow.prev'));
    await wait(1800);
    check('日记页签 · 9：翻到缺失的日子 → 调 /diary/compose → 渲染生成结果',
      composeBefore === 0 && diaryComposeCalls === 1
        && text(one('.spg-diary-date')) === '11/30'
        && text(one('.spg-diary-body')).indexOf('碗舔干净') >= 0
        && !one('.spg-diary-writing'),
      'compose=' + diaryComposeCalls + ' date=' + text(one('.spg-diary-date')) + ' body=' + text(one('.spg-diary-body')));

    // 10) 左边界：firstDay 到了以后箭头置灰，再点左箭头日期不变、且不再发生成请求
    if (one('.spg-close')) { click(one('.spg-close')); await wait(300); }
    diaryComposeCalls = 0;
    window.__state = dState([
      { day: '2026-11-30', style: 'log', source: 'ai', text: '十一月最后一天。', at: 1 },
      { day: '2026-12-01', style: 'one', source: 'ai', text: '你来了，又走了。', at: 2 },
    ], '2026-11-30');
    poke();
    await wait(1600);
    click(all('.spg-tab')[2]);
    await wait(500);
    click(one('.spg-diary-arrow.prev'));   // 12/01 → 11/30（= firstDay，已有条目）
    await wait(300);
    var dBoundBefore = text(one('.spg-diary-date'));
    var dBoundCalls = diaryComposeCalls;
    var dPrevBtn = one('.spg-diary-arrow.prev');
    click(dPrevBtn);                        // 到边界后继续点左箭头
    click(one('.spg-diary-edge.prev'));     // 纸边的左翻也一样
    await wait(300);
    check('日记页签 · 10：到 firstDay 后箭头置灰、日期不变、且不再发 compose',
      dBoundBefore === '11/30' && text(one('.spg-diary-date')) === '11/30'
        && !!dPrevBtn && dPrevBtn.disabled === true
        && dBoundCalls === 0 && diaryComposeCalls === dBoundCalls,
      'date=' + text(one('.spg-diary-date')) + ' disabled=' + (dPrevBtn ? dPrevBtn.disabled : '-')
        + ' calls=' + dBoundCalls + '→' + diaryComposeCalls);

    // 11) 打开已有条目的日子：全程不该出现「鲨猪正在咬笔头…」
    if (one('.spg-close')) { click(one('.spg-close')); await wait(300); }
    diaryComposeCalls = 0;
    var dWritingSeen = 0;
    var dWritingObs = new MutationObserver(function () {
      if (one('.spg-diary-writing')) dWritingSeen += 1;
    });
    dWritingObs.observe(document.body, { childList: true, subtree: true });
    window.__state = dState([{ day: '2026-12-01', style: 'one', source: 'ai', text: '你来了，又走了。', at: 2 }]);
    poke();
    await wait(1600);
    click(all('.spg-tab')[2]);
    await wait(900);
    dWritingObs.disconnect();
    check('日记页签 · 11：打开已有条目的日子不出现「鲨猪正在咬笔头…」',
      dWritingSeen === 0 && !one('.spg-diary-writing') && diaryComposeCalls === 0
        && text(one('.spg-diary-body')).indexOf('你来了') >= 0,
      'seen=' + dWritingSeen + ' node=' + !!one('.spg-diary-writing') + ' compose=' + diaryComposeCalls);

    // 12) 生成在 400ms 内返回：「鲨猪正在咬笔头…」全程不出现（mock 立即返回 + 10ms 采样）
    if (one('.spg-close')) { click(one('.spg-close')); await wait(300); }
    diaryComposeCalls = 0;
    window.__state = dState([{ day: '2026-12-01', style: 'one', source: 'ai', text: '你来了，又走了。', at: 2 }]);
    poke();
    await wait(1600);
    click(all('.spg-tab')[2]);
    await wait(500);
    var dFastSeen = 0;
    var dFastSamples = 0;
    var dFastObs = new MutationObserver(function () {
      if (one('.spg-diary-writing')) dFastSeen += 1;
    });
    dFastObs.observe(document.body, { childList: true, subtree: true });
    var dFastIv = setInterval(function () {
      dFastSamples += 1;
      if (one('.spg-diary-writing')) dFastSeen += 1;
    }, 10);
    click(one('.spg-diary-arrow.prev'));     // 11/30 没条目 → 发 compose（mock 立即返回）
    await wait(600);
    clearInterval(dFastIv);
    dFastObs.disconnect();
    check('日记页签 · 12：400ms 内返回的生成不出现「鲨猪正在咬笔头…」（延迟显示生效）',
      dFastSeen === 0 && dFastSamples >= 20 && diaryComposeCalls === 1
        && text(one('.spg-diary-body')).indexOf('碗舔干净') >= 0,
      'seen=' + dFastSeen + ' samples=' + dFastSamples + ' compose=' + diaryComposeCalls
        + ' body=' + text(one('.spg-diary-body')));

    // 13) 切回食堂：12 格图鉴仍在，面板回到像素场景
    click(all('.spg-tab')[0]);
    await wait(600);
    check('日记页签 · 13：切回食堂后 12 格图鉴仍在（老功能没被改坏）',
      !!one('.spg-scene') && all('.spg-sign').length === 12 && !one('.spg-diary-paper'),
      'scene=' + !!one('.spg-scene') + ' signs=' + all('.spg-sign').length + ' diary=' + !!one('.spg-diary-paper'));

    finish();
  }

  main().catch(function (e) { fail('测试异常', String((e && e.message) || e)); finish(); });
})();
