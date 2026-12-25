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
      check('点「喂给它」后食堂立刻关闭（不再停留在列表/详情）', !one('.spg'), 'spg=' + !!one('.spg'));
      var flyEarly = one('.spg-fly');
      var earlyY = NaN;
      if (flyEarly) {
        var em = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(String(flyEarly.style.transform || ''));
        if (em) earlyY = parseFloat(em[2]);
      }
      check('点下就起飞行食物（面板关闭后仍在），起点在屏幕高处（不再是嘴边）',
        !!flyEarly && Number.isFinite(earlyY) && earlyY < window.innerHeight * 0.25,
        'y=' + earlyY + ' vh=' + window.innerHeight + ' transform=' + (flyEarly ? flyEarly.style.transform : '无'));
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

      // 食堂已被关掉；重新打开继续后面的用例（openAt 推进是真实宿主的弹面板信号）。
      window.__state.openAt = Date.now() + 5;
      window.__state.openPanel = 'canteen';
      poke();
      await wait(1500);
      check('重新打开食堂（后续用例前置）', !!one('.spg'));

      // ---------- 新运行时（没有旧 .dsh-pet-root）直接喂：.spg-fly 不能被 idle 早退吞掉 ----------
      // 真机上 petRef.current 恒为 null；只 hide 假宠物节点，等 petRef 250ms 刷成 null。
      var petRootEl = one('.dsh-pet-root');
      if (petRootEl) petRootEl.style.display = 'none';
      await wait(450);
      // 假 /feed 会换整份 state（mkState 没有 feedFx），再补一次；真实 /state 常带。
      window.__state.feedFx = {
        clip: '进食-张嘴接食', mouth: { u: 0.498, v: 0.52 },
        appearSec: 1.55, fallStartSec: 1.75, fallSec: 1.45,
        suckStartSec: 3.2, suckSec: 0.2, endSec: 3.5,
      };
      var signNoPet = all('.spg-sign')[0];
      if (signNoPet) { click(signNoPet); await wait(350); }
      var feedNoPet = all('.spg-actions .spg-btn').filter(function (b) { return text(b).indexOf('喂给它') >= 0; })[0];
      check('无旧宠物节点（新运行时）仍能选中并出现喂给它按钮', !!feedNoPet,
        'sign=' + !!signNoPet + ' feedBtns=' + all('.spg-actions .spg-btn').length);
      // harness 的单槽假实现不挂运行时挂载层（order 39）：直接给新运行时的 __spgRuntimePetRect 兜底，
      // 否则 findFlyRect 会因没有旧 pet 节点而 skip（那测的是另一个条件，不是 idle 早退）。
      var oldRuntimeRect = window.__spgRuntimePetRect;
      window.__spgRuntimePetRect = function () { return { left: 900, top: 300, w: 420, h: 236.25 }; };
      if (feedNoPet) {
        click(feedNoPet);
        await wait(500);
        var flyNoPet = one('.spg-fly');
        check('新运行时无 .dsh-pet-root 时 .spg-fly 仍挂上（不再被 !pet+idle 早退吞掉）',
          !!flyNoPet, flyNoPet ? ('transform=' + String(flyNoPet.style.transform || '')) : '没有 .spg-fly（直接喂无食物）');
      }
      // 等飞食收尾、恢复假宠物，重新打开食堂给后面的用例继续。
      for (var fnp = 0; fnp < 30 && one('.spg-fly'); fnp += 1) await wait(200);
      if (oldRuntimeRect === undefined) { try { delete window.__spgRuntimePetRect; } catch (e) { window.__spgRuntimePetRect = undefined; } }
      else window.__spgRuntimePetRect = oldRuntimeRect;
      if (petRootEl) petRootEl.style.display = '';
      await wait(350);
      window.__state.openAt = Date.now() + 6;
      window.__state.openPanel = 'canteen';
      poke();
      await wait(1200);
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

    // ---------- 空库存：不再弹「食堂空空的」遮挡卡；菜单/饭票/厨师照常可用 ----------
    window.__state = window.__mkState({ openAt: Date.now() + 120, openPanel: 'canteen' });
    poke();
    window.__state.inventory = {};
    window.__state.canteen.satiety = 0;
    window.__state.canteen.thirst = 0;
    deselect();
    poke();
    await wait(2800);
    check('空库存时面板仍渲染', !!one('.spg'));
    check('空库存不再显示「食堂空空的」引导弹窗', !one('.spg-empty') && text(one('.spg')).indexOf('食堂空空的') < 0,
      'empty=' + !!one('.spg-empty'));
    check('空库存仍可打开菜单/看饭票/有厨师（不再被弹窗盖住）',
      !!one('.spg-allbtn') && !!one('.spg-meal-sign') && !!one('.spg-chef'),
      'menu=' + !!one('.spg-allbtn') + ' meal=' + !!one('.spg-meal-sign') + ' chef=' + !!one('.spg-chef'));
    var emptyMenuBtn = one('.spg-allbtn');
    if (emptyMenuBtn) { click(emptyMenuBtn); await wait(450); }
    check('空店菜单：未解锁的全部隐藏，显示空菜单引导（不再摆 12 张「未见过」）',
      !!one('.spg-allwrap') && all('.spg-slot').length === 0 && all('.spg-slot.unseen').length === 0
        && !!one('.spg-menu-empty') && text(one('.spg-menu-empty')).indexOf('菜单还是空的') >= 0
        && !!one('.spg-menu-empty .spg-empty-btn') && !!one('.spg-all-x'),
      'wrap=' + !!one('.spg-allwrap') + ' slots=' + all('.spg-slot').length + ' empty=' + !!one('.spg-menu-empty'));
    if (one('.spg-all-x')) { click(one('.spg-all-x')); await wait(350); }
    check('合上菜单回到正常食堂（无遮挡弹窗，菜单入口还在）',
      !one('.spg-allwrap') && !one('.spg-empty') && !!one('.spg-allbtn'),
      'wrap=' + !!one('.spg-allwrap') + ' empty=' + !!one('.spg-empty') + ' menu=' + !!one('.spg-allbtn'));
    // 空菜单里的引导按钮仍能切番茄钟；它是「菜单」内部的空态，不再是食堂级弹窗。
    if (one('.spg-allbtn')) { click(one('.spg-allbtn')); await wait(450); }
    if (one('.spg-menu-empty .spg-empty-btn')) {
      click(one('.spg-menu-empty .spg-empty-btn'));
      await wait(500);
      check('空菜单引导按钮能切到番茄钟', !!one('.spg-stepper') || !!one('.spg-big') || text(one('.spg-title')).indexOf('番茄钟') >= 0, text(one('.spg-title')));
    } else {
      fail('空菜单有引导按钮');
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
    moodState('faint', '昏迷', 14.998805555556538, 15.566709999998254);
    await wait(3000);
    var statNums = all('.spg-stat-top b').map(text);
    check('状态条按 floor 显示，和 <15 昏迷线一致（14.998→14、15.566→15）',
      statNums.join('/') === '14/15', statNums.join('/'));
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
      { how: '同种食材凑 3 份，换 1 份更好的', where: 'canteen', doneLine: '你居然真凑齐了' });
    var LIVE_WATER = qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 0, false, false, '', 'common', 'none',
      { how: '离开电脑 10 分钟以上，共 3 次', where: 'none', doneLine: '你喝了吗，我当你喝了' });
    var LIVE_NOGIVEUP = qItem('q_nogiveup', 'focus', '今天不点放弃，跑完一轮番茄钟', 1, 0, false, false, '', 'ticket', 'none',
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
    check('委托页签 · 1：食堂顶部只有「食堂」「委托」两枚木牌（日记已搬去 V5 家），默认停在食堂；两块等宽且都不被压缩',
      tabs0.length === 2 && text(tabs0[0]).indexOf('食堂') >= 0 && text(tabs0[1]).indexOf('委托') >= 0
        && tabs0.every(function (t) { return text(t).indexOf('日记') < 0; })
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
    var noHowNote = all('.spg-qnote').filter(function (n) { return text(n).indexOf('不点放弃') >= 0; })[0];
    check('委托页签 · how 非空时才有第二行（与 live 文案逐字一致）',
      howTxt.length === 2
        && howTxt.join('|') === '同种食材凑 3 份，换 1 份更好的|离开电脑 10 分钟以上，共 3 次'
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
        { how: '同种食材凑 3 份，换 1 份更好的', where: 'canteen', doneLine: '你居然真凑齐了' }),
      qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 0, false, false, '', 'common', 'none',
        { how: '离开电脑 10 分钟以上，共 3 次', where: 'none', doneLine: '你喝了吗，我当你喝了' }),
      qItem('q_nogiveup', 'focus', '今天不点放弃，跑完一轮番茄钟', 1, 0, false, false, '', 'ticket', 'none',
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
        { how: '同种食材凑 3 份，换 1 份更好的', where: 'canteen', doneLine: '你居然真凑齐了' }),
      qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 0, false, false, '', 'common', 'none',
        { how: '离开电脑 10 分钟以上，共 3 次', where: 'none', doneLine: '你喝了吗，我当你喝了' }),
      qItem('q_nogiveup', 'focus', '今天不点放弃，跑完一轮番茄钟', 1, 0, false, false, '', 'ticket', 'none',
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
        { how: '同种食材凑 3 份，换 1 份更好的', where: 'canteen', doneLine: '你居然真凑齐了' }),
      qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 1, true, true, '', 'common', 'none',
        { how: '离开电脑 10 分钟以上，共 3 次', where: 'none', doneLine: '你喝了吗，我当你喝了' }),
      qItem('q_nogiveup', 'focus', '今天不点放弃，跑完一轮番茄钟', 1, 1, true, true, '', 'ticket', 'none',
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
        { how: '同种食材凑 3 份，换 1 份更好的', where: 'canteen' }),
      qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 0, false, false, '', 'common', 'none',
        { how: '离开电脑 10 分钟以上，共 3 次', where: 'desktop' }),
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
      !!deskHow && text(deskHow) === '离开电脑 10 分钟以上，共 3 次' && !deskNote.querySelector('.spg-note-where'),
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
        { how: '同种食材凑 3 份，换 1 份更好的', where: 'canteen' }),
      qItem('q_water', 'rhythm', '起来三次，顺便喝水', 1, 0, false, false, '', 'common', 'none',
        { how: '离开电脑 10 分钟以上，共 3 次', where: 'none' }),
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

    // ---------- V5.2：日记搬去 V5 家 → 食堂不再有日记页签 ----------
    // 旧食堂日记（默认昨天 / 翻页 / 生成 / 空页）已由 V5 家的 TwDiaryBook 承接（test/client 覆盖）；
    // 这里只守两件事：食堂不再出现第三枚「日记」木牌、也不会在 canteen 里渲染 DiaryPage。
    if (one('.spg-close')) { click(one('.spg-close')); await wait(300); }
    var noDiarySt = qState(Q_LIVE);
    noDiarySt.openAt = Date.now() + 1200;
    noDiarySt.diary = {
      today: '2026-12-02',
      entries: [
        { day: '2026-11-30', style: 'log', source: 'ai', text: '上午十点来了，点了两下。\n中午吃饭去了四十分钟。', at: 1 },
        { day: '2026-12-01', style: 'one', source: 'ai', text: '你来了，又走了。', at: 2 },
      ],
    };
    window.__state = noDiarySt;
    poke();
    await wait(1600);
    var ndTabs = all('.spg-tab');
    check('V5.2 食堂守卫 · 1：只有「食堂」「委托」两枚木牌；即便存档还有旧 diary，也不会多出「日记」页签（默认食堂）',
      ndTabs.length === 2 && text(ndTabs[0]) === '食堂' && text(ndTabs[1]) === '委托'
        && ndTabs.every(function (t) { return text(t).indexOf('日记') < 0; })
        && ndTabs[0].className.indexOf('on') >= 0 && text(one('.spg-tab.on')) === '食堂'
        && !!one('.spg-scene') && !one('.spg-board'),
      'tabs=' + ndTabs.map(text).join('/') + ' on=' + text(one('.spg-tab.on')) + ' scene=' + !!one('.spg-scene') + ' board=' + !!one('.spg-board'));
    check('V5.2 食堂守卫 · 2：canteen 不渲染 DiaryPage（无 .spg-diary-date/.spg-diary-paper/.spg-diary-body/.spg-diary-p；面板不挂 spg-diary）',
      !one('.spg-diary-date') && !one('.spg-diary-paper') && !one('.spg-diary-body') && !one('.spg-diary-p')
        && all('.spg').length === 1 && one('.spg').className.indexOf('spg-diary') < 0
        && (one('.spg').getAttribute('aria-label') || '').indexOf('日记') < 0,
      'date=' + !!one('.spg-diary-date') + ' paper=' + !!one('.spg-diary-paper') + ' body=' + !!one('.spg-diary-body')
        + ' cls=' + (one('.spg') ? one('.spg').className : '-') + ' label=' + (one('.spg') ? one('.spg').getAttribute('aria-label') : '-'));
    if (ndTabs[1]) { click(ndTabs[1]); await wait(500); }
    var ndQuestTabs = all('.spg-tab');
    var ndQuestOk = ndQuestTabs.length === 2 && text(ndQuestTabs[1]) === '委托'
      && ndQuestTabs[1].className.indexOf('on') >= 0 && !!one('.spg-board') && !one('.spg-scene') && !one('.spg-diary-date');
    if (ndQuestTabs[0]) { click(ndQuestTabs[0]); await wait(500); }
    check('V5.2 食堂守卫 · 3：委托 ↔ 食堂来回切仍只有两枚木牌，切回食堂回到像素场景（不会冒出日记页签或旧日记）',
      ndQuestOk && all('.spg-tab').length === 2 && text(one('.spg-tab.on')) === '食堂'
        && !!one('.spg-scene') && !one('.spg-board') && !one('.spg-diary-date') && !one('.spg-diary-paper'),
      'quest=' + ndQuestOk + ' after=' + all('.spg-tab').map(text).join('/') + ' scene=' + !!one('.spg-scene')
        + ' date=' + !!one('.spg-diary-date') + ' paper=' + !!one('.spg-diary-paper'));

    // ---------- V5.2：away 时食堂寄便当（POST /bento，不走 /feed；3 格 / 一趟一份 / 回执） ----------
    // 只 mock 客户端 fetch（沿用上面的 fetch 桩方式）；不碰真实宿主 / 3080。
    if (one('.spg-close')) { click(one('.spg-close')); await wait(300); }
    var bentoPrevFetch = window.fetch;
    window.fetch = function (url, opts) {
      var u = String(url);
      if (u.indexOf('/bento') >= 0) {
        var bb = null;
        try { bb = opts && opts.body ? JSON.parse(opts.body) : null; } catch (e) { bb = null; }
        window.__calls.push({ url: u, method: (opts && opts.method) || 'POST', body: bb });
        var cur = window.__state || {};
        var keys = bb && Array.isArray(bb.keys) ? bb.keys.slice() : [];
        var inv = Object.assign({}, cur.inventory || {});
        keys.forEach(function (k) { inv[k] = Math.max(0, (Number(inv[k]) || 0) - 1); });
        var sl = cur.secondLife || {};
        var tid = sl.trip && sl.trip.startedAt != null ? sl.trip.startedAt
          : (sl.awaySince != null ? sl.awaySince : (sl.startedAt != null ? sl.startedAt : ''));
        var nx = Object.assign({}, cur, {
          ok: true, phase: 'idle', inventory: inv,
          canteen: Object.assign({}, cur.canteen || {}, {
            bento: { tripId: String(tid), keys: keys, sentAt: Date.now(), gains: { food: 62, water: 44 } },
          }),
        });
        window.__state = nx;
        return Promise.resolve({ ok: true, json: function () { return Promise.resolve(nx); } });
      }
      return bentoPrevFetch(url, opts);
    };
    function bentoState(canteenExtra) {
      var s = window.__mkState({ openAt: Date.now() + 1500, openPanel: 'canteen', phase: 'idle' });
      s.secondLife = {
        status: 'away',
        trip: { startedAt: 1797300000000, cityId: 'hobart', cityName: '霍巴特' },
        awaySince: 1797300000000,
      };
      s.canteen = Object.assign({}, s.canteen, { satiety: 60, thirst: 45, bento: null, bentoReceipt: null }, canteenExtra || {});
      s.canteen.mood = { code: 'thirsty', label: '好渴', forced: false, sinceAt: Date.now() - 30000 };
      s.canteen.meal = Object.assign({}, s.canteen.meal, { tokens: 1 });
      s.quests = {
        day: '2026-12-16', allDone: false, claimable: 1, streakAll: 0,
        list: [
          qItem('q_feed', 'body', '喂我一口', 1, 0, true, false, '', 'common', 'none', { where: 'canteen', doneLine: '好吃，再来一口？' }),
          qItem('q_wheel', 'body', '转一次饭点转盘', 1, 0, false, false, '', 'common', 'none', { where: 'canteen' }),
        ],
      };
      s.inventory = { 'snack.corn': 3, 'drink.tea': 2, 'snack.noodle': 1 };
      return s;
    }
    function bentoAdd(key) {
      var b = all('[data-v5-bento-item="add"]').filter(function (el) { return el.getAttribute('data-key') === key; })[0];
      if (b) click(b);
      return !!b;
    }
    window.__state = bentoState();
    poke();
    await wait(1800);
    var bentoEntry = one('[data-v5-bento-open]');
    var canteenMenuBtn = one('.spg-scene .spg-allbtn');
    var bentoEntryBelowMenu = false;
    if (bentoEntry && canteenMenuBtn) {
      var menuRect = canteenMenuBtn.getBoundingClientRect();
      var entryRect = bentoEntry.getBoundingClientRect();
      bentoEntryBelowMenu = entryRect.width > 0 && entryRect.height > 0
        && entryRect.top >= menuRect.bottom - 0.5 && entryRect.top - menuRect.bottom < 16
        && Math.abs(entryRect.left - menuRect.left) <= 2;
    }
    check('V5.2 便当 · 1：away 时「菜单」正下方只有一个「寄便当」按钮（不再是整条横幅）；未寄出时没有已寄/回执',
      !!one('.spg-scene') && !!bentoEntry && !!one('[data-v5-bento-away]')
        && bentoEntry === one('[data-v5-bento-away]') && bentoEntry.tagName === 'BUTTON'
        && text(bentoEntry) === '寄便当' && text(canteenMenuBtn) === '菜单' && bentoEntryBelowMenu
        && !one('[data-v5-bento-sent]') && !one('[data-v5-bento-receipt]'),
      'away=' + !!one('[data-v5-bento-away]') + ' open=' + !!bentoEntry + ' txt=' + text(bentoEntry)
        + ' belowMenu=' + bentoEntryBelowMenu + ' menu=' + (canteenMenuBtn ? text(canteenMenuBtn) : '-')
        + ' sent=' + !!one('[data-v5-bento-sent]') + ' receipt=' + !!one('[data-v5-bento-receipt]'));

    var awayChef = one('.spg-chefsay');
    var awayChefTxt = text(awayChef);
    check('V5.2 出门 · 1：away 隐藏饱食/水分条与心情徽章，奶蛙改用出门专属随机台词且不可点',
      !one('.spg-gauges') && !one('.spg-mood') && !!awayChef
        && awayChef.getAttribute('data-v5-chef-away') === '1'
        && awayChefTxt.length >= 5 && !/饿|渴|昏|吃不下/.test(awayChefTxt)
        && awayChef.className.indexOf('act') < 0,
      'gauges=' + !!one('.spg-gauges') + ' mood=' + !!one('.spg-mood') + ' chef=' + awayChefTxt
        + ' awayTag=' + (awayChef ? awayChef.getAttribute('data-v5-chef-away') : '-'));

    var awayQuestTab = all('.spg-tab').filter(function (t) { return text(t).indexOf('委托') >= 0; })[0];
    if (awayQuestTab) { click(awayQuestTab); await wait(450); }
    var awayBoard = one('.spg-board');
    check('V5.2 出门 · 2：away 的委托页只写「鲨猪不在家，暂无委托」，不显示委托列表 / 数字角标 / 饱食水分',
      !!awayBoard && awayBoard.getAttribute('data-v5-quests-away') === '1'
        && text(awayBoard).indexOf('鲨猪不在家，暂无委托') >= 0
        && all('.spg-qnote').length === 0 && !one('.spg-tab-badge')
        && !one('.spg-gauges') && !one('.spg-mood')
        && text(one('.spg-tab.on')).indexOf('委托') >= 0,
      'board=' + !!awayBoard + ' away=' + (awayBoard ? awayBoard.getAttribute('data-v5-quests-away') : '-')
        + ' qnotes=' + all('.spg-qnote').length + ' badge=' + !!one('.spg-tab-badge')
        + ' gauges=' + !!one('.spg-gauges') + ' txt=' + text(awayBoard).slice(0, 80));
    var awaySceneTab = all('.spg-tab').filter(function (t) { return text(t).indexOf('食堂') >= 0; })[0];
    if (awaySceneTab) { click(awaySceneTab); await wait(450); }

    var awayWheelBtn = all('.spg-actions .spg-btn')[0];
    var awayWheelLabel = text(awayWheelBtn);
    if (awayWheelBtn) { click(awayWheelBtn); await wait(400); }
    var awayWheelOpen = !!one('.spg-wheelwrap') && !!one('.spg-wheelhead-t');
    check('V5.2 出门 · 3：转盘保留，可以继续囤食材（away 时主按钮仍可开转盘）',
      !!awayWheelBtn && awayWheelLabel.indexOf('饭点转盘') >= 0 && awayWheelOpen,
      'btn=' + awayWheelLabel + ' wheel=' + awayWheelOpen + ' txt=' + text(one('.spg-wheelhead-t')));
    if (one('.spg-wheelclose')) { click(one('.spg-wheelclose')); await wait(300); }

    // away 时不能喂：选中食材后主按钮应变成「它出门了」且禁用；点了也不发 /feed。
    var awaySign = one('.spg-sign');
    if (awaySign) { click(awaySign); await wait(350); }
    var awayPrimary = all('.spg-actions .spg-btn')[0];
    var feedBeforeAway = calls('/feed').length;
    var bentoBeforeAway = calls('/bento').length;
    var awayText = text(awayPrimary);
    var awayDisabled = !!(awayPrimary && awayPrimary.disabled);
    if (awayPrimary) { click(awayPrimary); await wait(350); }
    check('V5.2 便当 · 2：away 时选中食材 → 主按钮显示「它出门了」且禁用，点击不会 POST /feed（也不发 /bento）',
      !!awaySign && !!awayPrimary && awayText.indexOf('它出门了') >= 0 && awayDisabled
        && calls('/feed').length === feedBeforeAway && calls('/bento').length === bentoBeforeAway,
      'btn=' + awayText + ' disabled=' + awayDisabled + ' feed=' + (calls('/feed').length - feedBeforeAway) + ' bento=' + (calls('/bento').length - bentoBeforeAway));
    deselect();
    await wait(300);

    if (one('[data-v5-bento-open]')) { click(one('[data-v5-bento-open]')); await wait(450); }
    var slots0 = all('[data-v5-bento-slot]');
    var send0 = one('[data-v5-bento-send]');
    check('V5.2 便当 · 3：打开便当盒 → 3 个槽位；未选任何食材时发送按钮禁用、合计为 0，且不重复显示入口/回执',
      !!one('[data-v5-bento-box]') && !!one('.spg-bv7-veil') && slots0.length === 3
        && slots0.every(function (sl, i) { return sl.getAttribute('data-v5-bento-slot') === String(i); })
        && !!send0 && send0.disabled === true
        && text(one('[data-v5-bento-total-food]')).indexOf('+0') >= 0 && text(one('[data-v5-bento-total-drink]')).indexOf('+0') >= 0
        && !one('[data-v5-bento-open]') && !one('[data-v5-bento-receipt]') && !one('[data-v5-bento-empty]'),
      'box=' + !!one('[data-v5-bento-box]') + ' slots=' + slots0.length + ' sendDisabled=' + (send0 ? send0.disabled : '-')
        + ' totals=' + text(one('[data-v5-bento-total-food]')) + '/' + text(one('[data-v5-bento-total-drink]'))
        + ' open=' + !!one('[data-v5-bento-open]') + ' empty=' + !!one('[data-v5-bento-empty]'));

    var ba1 = bentoAdd('snack.corn');
    await wait(260);
    var ba2 = bentoAdd('snack.corn');
    await wait(260);
    var ba3 = bentoAdd('drink.tea');
    await wait(350);
    var slotsFull = all('[data-v5-bento-slot]').map(function (sl) { return sl.getAttribute('data-key') || ''; });
    var sendFull = one('[data-v5-bento-send]');
    var totalFoodEl = one('[data-v5-bento-total-food]');
    var totalDrinkEl = one('[data-v5-bento-total-drink]');
    check('V5.2 便当 · 4：选 3 件（同 key 可按库存装多件）→ 3 格填满、合计 饱食 +62 / 水分 +44、发送按钮启用',
      ba1 && ba2 && ba3 && slotsFull.join(',') === 'snack.corn,snack.corn,drink.tea'
        && !!totalFoodEl && totalFoodEl.getAttribute('data-v5-bento-total-food') === '62'
        && !!totalDrinkEl && totalDrinkEl.getAttribute('data-v5-bento-total-drink') === '44'
        && !!sendFull && sendFull.disabled === false && !one('[data-v5-bento-note]'),
      'add=' + ba1 + '/' + ba2 + '/' + ba3 + ' slots=' + slotsFull.join('|')
        + ' totals=' + text(totalFoodEl) + '/' + text(totalDrinkEl) + ' sendDisabled=' + (sendFull ? sendFull.disabled : '-'));

    var feedBeforeSend = calls('/feed').length;
    var bentoBeforeSend = calls('/bento').length;
    if (sendFull) { click(sendFull); await wait(800); }
    var bentoNew = calls('/bento').slice(bentoBeforeSend);
    var sentBody = bentoNew[0] ? bentoNew[0].body : null;
    var tieBtn = one('[data-v5-bento-tie]');
    var sendTying = one('[data-v5-bento-send]');
    check('V7 便当 · 5：点「合上盖 · 交给鸽子」→ 只 POST 一次 /bento，body 恰为 {keys:[...]}；没有 /feed；先合盖/系带、未标已寄',
      bentoNew.length === 1 && calls('/feed').length === feedBeforeSend
        && JSON.stringify(sentBody) === JSON.stringify({ keys: ['snack.corn', 'snack.corn', 'drink.tea'] })
        && !!bentoNew[0] && bentoNew[0].method === 'POST'
        && !!tieBtn && text(tieBtn).indexOf('拉紧丝带') >= 0
        && !one('[data-v5-bento-sent]') && !!sendTying && sendTying.disabled === true
        && text(sendTying).indexOf('正在系丝带') >= 0,
      'bento=' + bentoNew.length + ' feed=' + (calls('/feed').length - feedBeforeSend) + ' body=' + JSON.stringify(sentBody)
        + ' tie=' + !!tieBtn + ' sent=' + !!one('[data-v5-bento-sent]') + ' sendTxt=' + (sendTying ? text(sendTying) : '-'));

    if (tieBtn) { click(tieBtn); await wait(1850); }
    var sendAfter = one('[data-v5-bento-send]');
    var sentEl = one('[data-v5-bento-sent]');
    var pmEl = one('[data-v5-bento-postmark]');
    check('V7 便当 · 6：点「拉紧丝带」→ 鸽衔便当飞走 → 邮戳「已寄出」落下；已装食物小票 + 按钮锁好；不会走 /feed',
      !!sentEl && text(sentEl).indexOf('已寄出') >= 0 && text(sentEl).indexOf('水果玉米') >= 0 && text(sentEl).indexOf('东方树叶') >= 0
        && !!pmEl && text(pmEl).indexOf('已寄出') >= 0
        && !!sendAfter && sendAfter.disabled === true && text(sendAfter).indexOf('已寄出') >= 0
        && calls('/feed').length === feedBeforeSend && !one('[data-v5-bento-tie]'),
      'sent=' + !!sentEl + ' txt=' + text(sentEl) + ' pm=' + text(pmEl) + ' sendTxt=' + (sendAfter ? text(sendAfter) : '-')
        + ' disabled=' + (sendAfter ? sendAfter.disabled : '-'));
    if (sendAfter) { click(sendAfter); await wait(450); }
    check('V5.2 便当 · 7：已寄出后再点发送按钮 → 不产生第二个 /bento、也不回退到 /feed（一趟一份）',
      calls('/bento').length === bentoBeforeSend + 1 && calls('/feed').length === feedBeforeSend
        && !one('[data-v5-bento-tie]'),
      'bento=' + (calls('/bento').length - bentoBeforeSend) + ' feed=' + (calls('/feed').length - feedBeforeSend));

    // 关面板重开：服务端 canteen.bento 匹配 tripId = 已寄出；入口木牌应消失（不再展示已寄木桌）。
    if (one('.spg-close')) { click(one('.spg-close')); await wait(350); }
    window.__state.openAt = Date.now() + 1200;
    poke();
    await wait(1600);
    var remoteOpen = one('[data-v5-bento-open]');
    check('V7 便当 · 8：重开面板后 canteen.bento 匹配 tripId → 「寄便当」入口消失，不再展示已寄木桌、不重复请求',
      !remoteOpen && !one('[data-v5-bento-box]') && !one('[data-v5-bento-send]')
        && !one('[data-v5-bento-sent]') && !one('[data-v5-bento-tie]')
        && calls('/bento').length === bentoBeforeSend + 1 && calls('/feed').length === feedBeforeSend,
      'open=' + !!remoteOpen + ' box=' + !!one('[data-v5-bento-box]') + ' sent=' + !!one('[data-v5-bento-sent]')
        + ' bento=' + (calls('/bento').length - bentoBeforeSend) + ' feed=' + (calls('/feed').length - feedBeforeSend));

    // 回来后的空饭盒回执（在家）：食堂边角一枚回执夹（不盖菜单/主按钮/奶蛙）；点开是实体空饭盒回执。
    if (one('[data-v5-bento-close]')) { click(one('[data-v5-bento-close]')); await wait(300); }
    if (one('.spg-close')) { click(one('.spg-close')); await wait(350); }
    var receiptSt = window.__mkState({ openAt: Date.now() + 1200, openPanel: 'canteen', phase: 'idle' });
    receiptSt.inventory = { 'snack.corn': 2, 'drink.tea': 1, 'snack.noodle': 1 };
    receiptSt.canteen = Object.assign({}, receiptSt.canteen, {
      satiety: 88, thirst: 92, bento: null,
      bentoReceipt: {
        tripId: '1797300000000', keys: ['snack.corn', 'snack.corn', 'drink.tea'],
        foodNames: ['水果玉米', '水果玉米', '东方树叶'],
        sentAt: 1797300100000, returnedAt: 1797300900000,
        gains: { food: 62, water: 44 }, cityId: 'hobart', cityName: '霍巴特', state: 'returned',
      },
    });
    window.__state = receiptSt;
    poke();
    await wait(1700);
    var receiptEl = one('[data-v5-bento-receipt]');
    var rText = text(receiptEl);
    var rLabel = receiptEl ? String(receiptEl.getAttribute('aria-label') || '') : '';
    function rectsOverlap(a, b) { return !!(a && b) && !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top); }
    var receiptBtn = one('.spg-actions .spg-btn');
    var menuBtn = one('.spg-allbtn');
    var chefEl = one('.spg-chef');
    var rRect = receiptEl ? receiptEl.getBoundingClientRect() : null;
    var overlapNames = [];
    if (rectsOverlap(rRect, receiptBtn && receiptBtn.getBoundingClientRect())) overlapNames.push('actions');
    if (rectsOverlap(rRect, menuBtn && menuBtn.getBoundingClientRect())) overlapNames.push('menu');
    if (rectsOverlap(rRect, chefEl && chefEl.getBoundingClientRect())) overlapNames.push('chef');
    check('V7 便当 · 9：回执夹在食堂边角（不盖菜单/主按钮/奶蛙）；文字含空饭盒回执+霍巴特+吃光啦；在家无 away/便当入口',
      !!receiptEl && rText.indexOf('空饭盒回执') >= 0 && rText.indexOf('霍巴特') >= 0 && rText.indexOf('吃光啦') >= 0
        && rLabel.indexOf('水果玉米') >= 0 && rLabel.indexOf('东方树叶') >= 0
        && rRect && rRect.width >= 36 && rRect.height >= 36 && rRect.width <= 110 && rRect.height <= 95
        && overlapNames.length === 0
        && !!receiptBtn && receiptBtn.getBoundingClientRect().height > 0
        && !one('[data-v5-bento-away]') && !one('[data-v5-bento-open]') && !one('[data-v5-bento-send]')
        && !one('[data-v5-bento-box]') && !!one('.spg-scene'),
      'receipt=' + !!receiptEl + ' txt=' + rText + ' rect=' + JSON.stringify(rRect && [Math.round(rRect.left), Math.round(rRect.top), Math.round(rRect.width), Math.round(rRect.height)])
        + ' overlap=' + overlapNames.join(',') + ' away=' + !!one('[data-v5-bento-away]') + ' open=' + !!one('[data-v5-bento-open]'));

    // 点开实体回执：空盒 3 格 + 吃光痕迹 + 城市 + 食物名 + 吃光啦；关掉 = 收好，同一份不再提示。
    var bentoCallsBeforeReceipt = calls('/bento').length;
    if (receiptEl) { click(receiptEl); await wait(650); }
    var rv = one('[data-v5-bento-receipt-view]');
    var rvText = text(rv);
    check('V7 便当 · 10：点开「空饭盒回执」= 实体空盒（3 格吃光痕迹）+ 城市 + 食物名 + 吃光啦',
      !!rv && !!one('[data-v5-bento-receipt-empty]') && all('.spg-bv7-ecell').length === 3
        && rvText.indexOf('空饭盒回执') >= 0 && rvText.indexOf('霍巴特') >= 0 && rvText.indexOf('水果玉米') >= 0
        && rvText.indexOf('东方树叶') >= 0 && rvText.indexOf('吃光啦') >= 0 && rvText.indexOf('一粒不剩') >= 0
        && calls('/bento').length === bentoCallsBeforeReceipt,
      'view=' + !!rv + ' ecells=' + all('.spg-bv7-ecell').length + ' txt=' + rvText.slice(0, 80));
    if (one('[data-v5-bento-receipt-close]')) { click(one('[data-v5-bento-receipt-close]')); await wait(350); }
    var rvClosed = !one('[data-v5-bento-receipt-view]');
    var receiptEntryGone = !one('[data-v5-bento-receipt]');
    check('V7 便当 · 11：回执 X 关闭 = 收好；同一份回执入口同时消失，不再一直提示（不弹便当盒）',
      rvClosed && receiptEntryGone && !one('[data-v5-bento-receipt-view]') && !one('[data-v5-bento-box]'),
      'x=' + rvClosed + ' entryGone=' + receiptEntryGone + ' view=' + !!one('[data-v5-bento-receipt-view]'));

    finish();
  }

  main().catch(function (e) { fail('测试异常', String((e && e.message) || e)); finish(); });
})();
