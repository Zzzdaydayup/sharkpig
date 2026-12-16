
    // ═══════════════════════════════════════════════════════════════════════
    // 猪猪食堂 V4 · 外显层
    //   · 手绘小店底图 + 前景柜台分层（同一张图二次裁切，角色真的站在柜台后面）
    //   · 站在柜台后卖东西的「奶蛙厨师」：4 款样式（黏土 3D / 手绘绘本 / 扁平贴纸 / Q 版手绘），可换装
    //   · 「饿晕/好饿/好渴/好饱」是鲨猪的状态，只做状态提醒（徽章 + 气泡 + 场景调色），不画在厨师脸上
    //   · 12 道菜全部可翻看（图鉴/菜单），木牌只挂「当前有货」的
    //   · 食材主视觉沿用旧 12 张实拍产品抠图（/pic/<key>.png，用户指定）；V4 手绘贴纸作兜底
    //   · 详情卡、转盘、空店、升级/离线提示统一到同一套暖木+奶油纸语言
    //   · 独立 <style>（晚于 PANEL_CSS 注入），旧像素皮肤规则一律被覆盖
    // ═══════════════════════════════════════════════════════════════════════

    // 截图/本地夹具可注入 window.__spgCanteenArtBase 指向 assets/canteen（生产走宿主路由）。
    const CANTEEN_ART_BASE = (typeof window !== 'undefined' && window.__spgCanteenArtBase)
      ? String(window.__spgCanteenArtBase).replace(/\/+$/, '')
      : API + '/canteen/art';
    const CANTEEN_BG_URL = CANTEEN_ART_BASE + '/bg-dusk.jpg?v=4';

    // 奶蛙厨师：用户 2026-12-15 指定用「奶蛙」形象做厨师（不是鲨猪，也不是上一版厨师猪）。
    // 4 款样式都来自同一张奶蛙参考图（design/canteen/refs/naiwa.png）；build-chef.py 抠图后
    // 统一对齐到 520×600 画布（底边对齐），换装时不会跳位。默认 clay（最接近原图的黏土 3D）。
    const CANTEEN_CHEF_STYLES = Object.freeze([
      { id: 'clay', label: '黏土 3D' },
      { id: 'ink', label: '手绘绘本' },
      { id: 'flat', label: '扁平贴纸' },
      { id: 'chibi', label: 'Q 版手绘' },
    ]);
    const canteenChefUrl = (style) => CANTEEN_ART_BASE + '/chef/'
      + (CANTEEN_CHEF_STYLES.some((s) => s.id === style) ? style : 'clay') + '.webp?v=2';
    // V4.1 旧进程的白名单只认 ok|faint|hungry|thirsty|full；为 4 款样式各留一个旧名别名，
    // 这样「服务端还没 reload、页面先刷新」时连换装也能完整工作（见 build-chef.py 的 LEGACY）。
    const LEGACY_CHEF_ALIAS = Object.freeze({ clay: 'ok', ink: 'faint', flat: 'hungry', chibi: 'thirsty' });
    const legacyChefUrl = (style) => CANTEEN_ART_BASE + '/chef/' + (LEGACY_CHEF_ALIAS[style] || 'ok') + '.webp?v=2';

    // 旧存档 / 测试夹具的 catalog 没有 desc：前端兜底一份，与 core/economy.js 的 desc 同文。
    const CANTEEN_FLAVOR = Object.freeze({
      'snack.corn': '烤得焦香，咬下去会爆汁。',
      'snack.jianbing': '刷了两遍酱，芝麻掉了一桌。',
      'snack.noodle': '深夜的坏主意，但真的香。',
      'snack.chips': '咔嚓一声，烦恼少一半。',
      'snack.rice': '外婆灶台上的味道，油亮亮一碗。',
      'snack.chicken': '麻到舌头跳舞，还是停不下筷子。',
      'snack.hotpot': '咕嘟咕嘟，什么都能往里涮。',
      'drink.water': '最不起眼，却最解渴。',
      'drink.tea': '不甜，但回甘很长。',
      'drink.mangopomelo': '芒果和西柚，夏天装在杯子里。',
      'drink.chagee': '奶香很轻，茶味很稳。',
      'drink.luckin': '今天的续命水，冰块还没化。',
    });

    // 鲨猪的状态 → 气泡文案（不是厨师自己的状态；厨师奶蛙始终开开心心卖东西）。
    // 文案明确写「鲨猪」，避免把饿晕/吃撑画到厨师身上；ok 不冒泡；full 不催喂（仍允许喂）。
    const CANTEEN_MOOD_SAY = Object.freeze({
      faint: { text: '鲨猪饿晕了…', action: '点一份吃的 ›', pick: 'snack' },
      hungry: { text: '鲨猪肚子咕咕叫…', action: '点一份吃的 ›', pick: 'snack' },
      thirsty: { text: '鲨猪好渴呀…', action: '点一份喝的 ›', pick: 'drink' },
      full: { text: '鲨猪吃不下啦', action: '', pick: '' },
    });

    // 出门期间的奶蛙台词：与 canteen.mood 无关（它不在家，饿/渴/饱都不是“现在”的它）。
    // 每次打开页面随机抽一句（50-panels-core 的 useState 初始化只跑一次，后续轮询不换句）；
    // 没有 pick/action，避免把玩家带到已经禁用的喂食按钮。
    const CANTEEN_AWAY_SAY = Object.freeze([
      '鲨猪又出门了？真爱出去玩',
      '又出去玩了？便当可得给它备上',
      '它出门旅行啦，食堂今天只寄便当',
      '食堂不开伙，奶蛙守着灶台等它回来',
      '鲨猪不在家，便当照寄不误～',
      '出门玩的鲨猪，记得好好吃饭呀',
      '店里少了只猪，灶上还温着饭呢',
      '它去野啦！想它就来寄份便当吧',
    ]);
    function pickCanteenAwaySay(rand) {
      const n = CANTEEN_AWAY_SAY.length;
      const r = typeof rand === 'function' ? Number(rand()) : Math.random();
      const i = Math.floor((Number.isFinite(r) ? r : 0) * n);
      return CANTEEN_AWAY_SAY[Math.max(0, Math.min(n - 1, i))];
    }

    /** 木牌两行排字：2 字一行；3 字 2+1；4 字 2+2；更长的按 2 字折行。 */
    function canteenNameLines(name) {
      const chars = Array.from(String(name || ''));
      if (chars.length <= 2) return [chars.join('')];
      const out = [];
      for (let i = 0; i < chars.length; i += 2) out.push(chars.slice(i, i + 2).join(''));
      return out.slice(0, 2);
    }

    /**
     * 奶蛙厨师（手绘/3D 位图，4 款样式）：
     *   style = clay | ink | flat | chibi —— 换 assets/canteen/chef/<style>.webp，用户可点「换装」切换
     *   bite = true 时（食物飞行叠层正在演）做一下「啊呜」的缩放/前倾；图仍是当前样式。
     * 它是用户指定的「奶蛙」：黄色圆身、大绿眼、奶油肚皮，戴厨师帽/围裙、举木勺/端小盘菜，站柜台后卖东西。
     * 它不承载鲨猪的饿晕/吃撑状态；4 款共用 520×600 画布、底边对齐，换装不跳位；挂载时预加载。
     * 兼容旧进程：V4.1 服务端的白名单只认 `ok|faint|hungry|thirsty|full`；客户端先请求当前样式，
     * 404 时退到对应的旧名别名（clay→ok / ink→faint / flat→hungry / chibi→thirsty），
     * 所以「服务端还没 reload、页面先刷新」时不仅不丢厨师，连换装也能完整工作。
     */
    function CanteenChef(props) {
      const style = (props && props.style) || 'clay';
      // 0=当前样式；1=旧服务端兼容别名 ok.webp；2=都失败（保持 clay，避免反复重建）
      const [fb, setFb] = React.useState(0);
      React.useEffect(() => {
        setFb(0);
      }, [style]);
      React.useEffect(() => {
        CANTEEN_CHEF_STYLES.forEach((s) => {
          const im = new Image();
          im.src = canteenChefUrl(s.id);
        });
      }, []);
      const src = fb === 0
        ? canteenChefUrl(style)
        : (fb === 1 ? legacyChefUrl(style) : canteenChefUrl('clay'));
      return h('img', {
        className: 'spg-chef-img',
        src,
        alt: '',
        draggable: false,
        onError: () => setFb((v) => (v < 2 ? v + 1 : 2)),
      });
    }

    const CANTEEN_V4_CSS = `
/* ══════════════ 猪猪食堂 V4：暖木小店 + 手绘主厨 ══════════════ */
.spg.spg-pixel{
  height:500px;border:2px solid #2b1a0e;border-radius:14px;background:#2a1b10;
  box-shadow:0 22px 44px rgba(0,0,0,.55),0 4px 0 rgba(22,12,6,.5),inset 0 0 0 2px rgba(255,224,180,.2);
  padding:0;overflow:hidden;position:fixed;color:#3a2410}

/* —— 顶部木梁（标题 / 两条状态 / 三枚页签）—— */
.spg.spg-pixel .spg-top{
  position:absolute;left:0;right:0;top:0;height:92px;z-index:20;padding:4px 10px 0;
  display:flex;flex-direction:column;gap:3px;box-sizing:border-box;pointer-events:auto;
  background:
    radial-gradient(120% 140% at 50% -40%,rgba(255,214,150,.25),transparent 55%),
    repeating-linear-gradient(180deg,rgba(0,0,0,.10) 0 1px,transparent 1px 7px),
    linear-gradient(180deg,#7a4f2c,#5c3820 58%,#452714);
  border-bottom:2px solid #24150b;
  box-shadow:inset 0 1px 0 #a8713e,0 4px 14px rgba(0,0,0,.4)}
.spg.spg-pixel .spg-top .spg-head{
  position:relative;left:auto;right:auto;top:auto;margin:0;padding:0;height:31px;flex:0 0 31px;
  background:none;clip-path:none;box-shadow:none;border:0;display:flex;align-items:center;justify-content:space-between;
  border-bottom:0}
.spg.spg-pixel .spg-top .spg-title{
  color:#ffecc8;font-size:14px;letter-spacing:1.4px;gap:7px;text-shadow:1px 1px 0 #2a160a;font-weight:900}
.spg.spg-pixel .spg-top .spg-title .spg-dot{
  width:23px;height:23px;border-radius:8px;font-size:12px;
  background:linear-gradient(180deg,#f9b66d,#e8792b);border:1.5px solid #2a160a;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 1px 0 rgba(0,0,0,.35)}
.spg.spg-pixel .spg-top .spg-headright{gap:4px}
.spg.spg-pixel .spg-top .spg-badge{
  height:19px;padding:0 6px;border-radius:4px;font-size:9.5px;letter-spacing:.2px;
  background:linear-gradient(180deg,#fff6e4,#efdcbd);border:1.5px solid #3f2712;color:#4a2c14;
  text-shadow:none;box-shadow:inset 0 -2px 0 rgba(120,80,40,.22),0 1px 0 rgba(0,0,0,.35);
  display:inline-flex;align-items:center;gap:3px;font-weight:900}
.spg.spg-pixel .spg-top .spg-badge.spg-mood{color:#fff;border-color:#2b1a0e;text-shadow:0 1px 1px rgba(40,20,0,.45)}
.spg.spg-pixel .spg-top .spg-mood-full{background:linear-gradient(180deg,#f3a64f,#cf6a1c)}
.spg.spg-pixel .spg-top .spg-mood-hungry{background:linear-gradient(180deg,#ffe07c,#e0ad25);color:#4a3208;text-shadow:0 1px 0 rgba(255,255,255,.45)}
.spg.spg-pixel .spg-top .spg-mood-thirsty{background:linear-gradient(180deg,#82c9ef,#3888bd)}
.spg.spg-pixel .spg-top .spg-mood-faint{background:linear-gradient(180deg,#c0b0da,#7b6899)}
.spg.spg-pixel .spg-top .spg-pin,
.spg.spg-pixel .spg-top .spg-dnd,
.spg.spg-pixel .spg-top .spg-close{
  width:23px;height:23px;border-radius:5px;border:1.5px solid #24150b;margin:0;padding:0;
  background:linear-gradient(180deg,#d9b57e,#b78d55);
  box-shadow:inset 0 1px 0 rgba(255,240,210,.6),0 1.5px 0 #2a160a;color:#3a2113}
.spg.spg-pixel .spg-top .spg-pin.on,
.spg.spg-pixel .spg-top .spg-dnd.on{background:linear-gradient(180deg,#ffd98a,#e8a63c)}
.spg.spg-pixel .spg-top .spg-close:hover,
.spg.spg-pixel .spg-top .spg-pin:hover,
.spg.spg-pixel .spg-top .spg-dnd:hover{filter:brightness(1.07)}

/* 两条状态：挂在木梁下的深色小木牌 */
.spg.spg-pixel .spg-top .spg-gauges{
  position:relative;left:auto;right:auto;top:auto;display:flex;flex-direction:row;gap:7px;
  height:27px;flex:0 0 27px;z-index:auto;padding:0 1px}
.spg.spg-pixel .spg-top .spg-stat{
  flex:1 1 0;min-width:0;margin:0;padding:2px 6px 3px;border:1.5px solid #1a0e07;border-radius:6px;
  background:linear-gradient(180deg,rgba(34,20,11,.95),rgba(22,12,6,.95));
  box-shadow:inset 0 1px 0 rgba(255,214,170,.22),0 1px 0 rgba(0,0,0,.35);box-sizing:border-box}
.spg.spg-pixel .spg-top .spg-stat-top{
  color:#f4dcb4;font-size:10px;line-height:12px;margin-bottom:2px;text-shadow:1px 1px 0 #1e120a;font-weight:800}
.spg.spg-pixel .spg-top .spg-stat-top span{gap:3px}
.spg.spg-pixel .spg-top .spg-stat-top b{color:#fff6e2;font-size:11px;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-top .spg-track{
  height:5px;border-radius:99px;background:#120a05;border:1px solid #5a3a1e;margin-top:1px;
  box-shadow:inset 0 1px 0 rgba(0,0,0,.75);overflow:hidden}
.spg.spg-pixel .spg-top .spg-fill{border-radius:99px;box-shadow:none}
.spg.spg-pixel .spg-top .spg-fill.food{background:linear-gradient(90deg,#ffb35f,#e8792b)}
.spg.spg-pixel .spg-top .spg-fill.drink{background:linear-gradient(90deg,#7cc8f2,#2f7fc4)}
.spg.spg-pixel .spg-top .spg-eta{display:none}

/* 三枚木牌页签 */
.spg.spg-pixel .spg-top .spg-tabs{
  position:relative;left:auto;right:auto;top:auto;margin:0;height:23px;flex:0 0 23px;
  display:flex;gap:5px;justify-content:stretch;pointer-events:auto;z-index:auto}
.spg.spg-pixel .spg-top .spg-tab{
  flex:1 1 0;width:auto;min-width:0;height:23px;padding:0 6px;border-radius:6px 6px 0 0;
  border:1.5px solid #24150b;border-bottom:0;justify-content:center;gap:4px;
  font-size:10px;font-weight:900;letter-spacing:1.2px;color:#d8b987;
  background:linear-gradient(180deg,#4c2d18,#3a2113);
  box-shadow:inset 0 1px 0 rgba(255,220,170,.18);box-sizing:border-box}
.spg.spg-pixel .spg-top .spg-tab.on{
  color:#3a2410;background:linear-gradient(180deg,#fbecc8,#e7cc98);border-color:#8d6a3a;
  box-shadow:inset 0 1px 0 #fff8e8,0 -1px 0 rgba(0,0,0,.18)}
.spg.spg-pixel .spg-top .spg-tab:hover{filter:brightness(1.08)}
.spg.spg-pixel .spg-top .spg-tab-badge{background:#c0392b;border-color:#7a1f16;color:#fff}

/* —— 场景底板 —— */
.spg.spg-pixel .spg-scene{
  position:absolute;inset:0;z-index:0;margin:0;height:auto;border:0;border-radius:0;box-shadow:none;
  overflow:hidden;background:
    radial-gradient(120% 80% at 50% 0%,#6b4428,#3a2416 58%,#24150c);
  image-rendering:auto;isolation:isolate}
.spg.spg-pixel .spg-scene .spg-bg,
.spg.spg-pixel .spg-scene .spg-counterfg{
  position:absolute;inset:0;background-size:100% 100%;background-position:center center;background-repeat:no-repeat;pointer-events:none}
.spg.spg-pixel .spg-scene .spg-bg{z-index:0;transition:filter .5s ease}
.spg.spg-pixel .spg-scene.mood-faint .spg-bg{filter:saturate(.82) brightness(.93)}
.spg.spg-pixel .spg-scene.mood-hungry .spg-bg{filter:saturate(.94) brightness(.98)}
.spg.spg-pixel .spg-scene.mood-thirsty .spg-bg{filter:saturate(.9) brightness(.97)}
.spg.spg-pixel .spg-scene:after{display:none}
.spg.spg-pixel .spg-scene .spg-counterfg{
  z-index:6;clip-path:inset(var(--spg-counter-y,309px) 0 0 0);-webkit-clip-path:inset(var(--spg-counter-y,309px) 0 0 0)}
.spg.spg-pixel .spg-scene .spg-counterfg:after{
  content:"";position:absolute;left:0;right:0;top:var(--spg-counter-y,309px);height:3px;
  background:linear-gradient(180deg,rgba(255,236,200,.62),rgba(80,48,22,.6));
  box-shadow:0 2px 6px rgba(20,10,4,.35)}
.spg.spg-pixel .spg-scene .spg-vignette{
  position:absolute;inset:0;z-index:3;pointer-events:none;
  background:
    radial-gradient(118% 74% at 50% 42%,transparent 48%,rgba(18,10,5,.34) 100%),
    linear-gradient(180deg,rgba(24,13,6,.42) 0,rgba(24,13,6,0) 16%),
    linear-gradient(0deg,rgba(12,7,3,.62) 0,rgba(12,7,3,0) 24%)}
.spg.spg-pixel .spg-scene .spg-ambient{position:absolute;inset:0;z-index:5;pointer-events:none;overflow:hidden}
.spg.spg-pixel .spg-scene .spg-ambient:before,
.spg.spg-pixel .spg-scene .spg-ambient:after{
  content:"";position:absolute;top:84px;width:130px;height:150px;pointer-events:none;filter:blur(3px);
  background:radial-gradient(ellipse at 50% 22%,rgba(255,208,136,.34),rgba(255,190,100,.1) 44%,transparent 72%);
  animation:spgLamp 5.6s ease-in-out infinite}
.spg.spg-pixel .spg-scene .spg-ambient:before{left:-44px}
.spg.spg-pixel .spg-scene .spg-ambient:after{right:-44px;animation-delay:1.8s}
@keyframes spgLamp{0%,100%{opacity:.5}50%{opacity:1}}
.spg.spg-pixel .spg-scene .spg-ambient i{
  position:absolute;width:4px;height:4px;border-radius:50%;background:#ffe6ae;
  box-shadow:0 0 9px 3px rgba(255,204,128,.6);opacity:.3;animation:spgTwinkle 4.6s ease-in-out infinite}
.spg.spg-pixel .spg-scene .spg-ambient i.stm{
  left:calc(50% - 10px);top:calc(var(--spg-counter-y,309px) - 20px);width:10px;height:10px;border-radius:50%;
  background:radial-gradient(circle,rgba(255,246,225,.55),rgba(255,246,225,0) 70%);
  box-shadow:none;opacity:0;filter:blur(1.5px);animation:spgSteam 5.2s ease-out infinite}
.spg.spg-pixel .spg-scene .spg-ambient i.stm:nth-child(6){left:calc(50% + 4px);animation-delay:1.2s}
.spg.spg-pixel .spg-scene .spg-ambient i.stm:nth-child(7){left:calc(50% + 20px);animation-delay:2.5s}
@keyframes spgSteam{0%{opacity:0;transform:translateY(0) scale(.6)}20%{opacity:.72}100%{opacity:0;transform:translateY(-38px) scale(1.9)}}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(1){left:16%;top:25%;animation-delay:.2s}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(2){left:83%;top:34%;animation-delay:1.4s}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(3){left:72%;top:20%;animation-delay:2.3s;width:3px;height:3px}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(4){left:28%;top:44%;animation-delay:3.1s;width:3px;height:3px}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(5){left:50%;top:18%;animation-delay:.8s;width:3px;height:3px}
@keyframes spgTwinkle{0%,100%{opacity:.18;transform:scale(.8)}50%{opacity:.92;transform:scale(1.25)}}

/* 奶蛙厨师（4 款样式共用 520×600 画布、底边对齐；换装不跳位） */
.spg.spg-pixel .spg-chef{
  position:absolute;left:50%;bottom:calc(100% - var(--spg-counter-y,309px) - 14px);
  transform:translateX(-50%);z-index:4;pointer-events:none;
  transition:transform .35s ease,filter .35s ease}
.spg.spg-pixel .spg-chef:before{
  content:"";position:absolute;left:50%;top:44%;width:128%;height:74%;transform:translate(-50%,-50%);
  border-radius:50%;pointer-events:none;z-index:-1;filter:blur(2px);
  background:radial-gradient(ellipse at 50% 50%,rgba(255,222,164,.34),rgba(255,200,120,.08) 55%,transparent 74%)}
.spg.spg-pixel .spg-chef .spg-chef-img{
  display:block;width:100%;height:100%;object-fit:contain;object-position:50% 100%;
  transform-origin:50% 100%;animation:spgChefBob 4.8s ease-in-out infinite;
  filter:drop-shadow(0 5px 6px rgba(20,10,4,.34))}
@keyframes spgChefBob{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-2.2px) rotate(.35deg)}}
/* 厨师只负责卖东西；「饿晕/好饿/好渴/好饱」是鲨猪的状态，不画在厨师脸上 */
.spg.spg-pixel .spg-chef.bite .spg-chef-img{animation:spgChefBite .42s cubic-bezier(.2,.9,.3,1.4) both}
@keyframes spgChefBite{0%{transform:translateY(0) scale(1)}32%{transform:translateY(5px) scale(1.035,.97)}100%{transform:translateY(0) scale(1)}}

/* 鲨猪状态提醒气泡（不是厨师的心情；能点就直接选中对应食物） */
.spg.spg-pixel .spg-chefsay{
  position:absolute;left:calc(50% + 42px);top:132px;z-index:9;max-width:122px;
  padding:7px 9px 6px;border:1.5px solid #4a2c14;border-radius:9px;background:linear-gradient(180deg,#fffaf0,#f6e8cd);
  color:#3a2410;text-align:left;box-shadow:0 4px 10px rgba(20,10,4,.38),inset 0 1px 0 #fff;
  font-family:inherit;cursor:default;display:flex;flex-direction:column;gap:2px;align-items:flex-start;
  pointer-events:auto;animation:spgSayIn .28s cubic-bezier(.2,.9,.3,1.2) both}
.spg.spg-pixel .spg-chefsay:before{
  content:"";position:absolute;left:-7px;top:20px;width:11px;height:11px;background:#f8ecd6;
  border-left:1.5px solid #4a2c14;border-bottom:1.5px solid #4a2c14;transform:rotate(45deg);border-radius:0 0 0 2px}
.spg.spg-pixel .spg-chefsay.act{cursor:pointer;border-color:#8a5a2b}
.spg.spg-pixel .spg-chefsay.act:hover{filter:brightness(1.04);transform:translateY(-1px)}
.spg.spg-pixel .spg-chefsay-t{font-size:11px;font-weight:900;line-height:1.3;letter-spacing:.2px}
.spg.spg-pixel .spg-chefsay-a{font-size:9.5px;font-weight:900;color:#b0541a;line-height:1.2;letter-spacing:.2px}
@keyframes spgSayIn{from{opacity:0;transform:translateY(4px) scale(.94)}to{opacity:1;transform:none}}

/* 墙上的菜单入口 + 发饭票时间牌 */
.spg.spg-pixel .spg-allbtn{
  position:absolute;left:10px;top:96px;z-index:14;height:28px;padding:0 9px;border-radius:5px;
  border:1.5px solid #3a2414;background:linear-gradient(180deg,#fbf0d8,#e6cfa5);color:#3a2410;
  font-family:inherit;font-size:10px;font-weight:900;letter-spacing:.3px;cursor:pointer;pointer-events:auto;
  display:inline-flex;align-items:center;gap:4px;box-shadow:inset 0 1px 0 #fff,0 2px 0 rgba(20,10,4,.42);
  transition:filter .12s,transform .1s}
.spg.spg-pixel .spg-allbtn:hover{filter:brightness(1.05);transform:translateY(-1px)}
.spg.spg-pixel .spg-allbtn:active{transform:translateY(1px)}
.spg.spg-pixel .spg-allbtn b{font-weight:900;color:#a2531a;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-allbtn .spg-allbtn-ico{display:inline-flex;color:#7a4a20}
/* V5.2 食堂寄便当入口：away 时才是「菜单」正下方的一枚小按钮，不再用横幅挡住场景 */
.spg.spg-pixel .spg-allbtn.spg-tiffin-entry{top:130px}
.spg.spg-pixel .spg-meal-sign{
  position:absolute;right:10px;top:96px;bottom:auto;left:auto;transform:none;z-index:14;
  height:28px;padding:0 9px;display:inline-flex;align-items:center;gap:4px;border-radius:5px;
  background:linear-gradient(180deg,#e7c48c,#c9985a 64%,#ad7c42);border:1.5px solid #3a2414;
  box-shadow:inset 0 1px 0 #fff0d0,inset 0 -2px 0 rgba(74,47,24,.22),0 2px 0 rgba(20,10,4,.42);
  color:#3a2410;font-size:9.5px;font-weight:800;letter-spacing:.2px;white-space:nowrap}
.spg.spg-pixel .spg-meal-sign:before,
.spg.spg-pixel .spg-meal-sign:after{display:none}
.spg.spg-pixel .spg-meal-sign .spg-meal-ico{display:inline-flex;color:#7a3f1a}
.spg.spg-pixel .spg-meal-line{font-family:inherit;font-size:9.5px;line-height:1;color:#3a2410;white-space:nowrap;text-shadow:0 1px 0 rgba(255,236,200,.45)}

/* 墙面挂的「有货」木牌：贴在柜台正面，2 排；竖版大图 + 清晰 ×N 数量药丸 */
.spg.spg-pixel .spg-signs{
  position:absolute;left:0;right:0;top:var(--spg-counter-y,309px);bottom:50px;z-index:12;
  display:flex;flex-wrap:wrap;align-content:center;justify-content:center;gap:4px 4px;
  padding:2px 8px;margin:0;pointer-events:none;box-sizing:border-box}
.spg.spg-pixel .spg-sign{
  position:relative;width:50px;height:58px;flex:0 0 auto;padding:0;border:0;background:none;
  cursor:pointer;font-family:inherit;pointer-events:auto;border-radius:6px;
  transition:transform .13s cubic-bezier(.2,.9,.3,1.4),filter .12s;transform-origin:50% 100%}
.spg.spg-pixel .spg-sign:hover{transform:translateY(-2px);filter:brightness(1.05)}
.spg.spg-pixel .spg-sign:active{transform:translateY(0) scale(.97)}
.spg.spg-pixel .spg-sign .spg-sign-board{
  position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;
  width:100%;height:100%;box-sizing:border-box;padding:3px 2px 2px;border:1.5px solid #3a2414;border-radius:6px;
  background:
    radial-gradient(120% 80% at 50% 0%,rgba(255,238,200,.55),transparent 62%),
    linear-gradient(180deg,#efcf98,#cf9f60 58%,#b17e43);
  box-shadow:inset 0 1px 0 #ffedc8,inset 0 -2px 0 rgba(74,47,24,.22),0 2px 0 rgba(15,6,2,.58);
  overflow:visible}
.spg.spg-pixel .spg-sign .spg-sign-board:before{
  content:"";position:absolute;left:3px;bottom:2px;width:3px;height:3px;border-radius:50%;
  background:#5a3a1e;box-shadow:inset 0 1px 0 rgba(255,225,180,.45)}
.spg.spg-pixel .spg-sign .spg-sign-board:after{
  content:"";position:absolute;right:3px;bottom:2px;width:3px;height:3px;border-radius:50%;
  background:#5a3a1e;box-shadow:inset 0 1px 0 rgba(255,225,180,.45)}
/* 旧 12 张是透明底产品抠图：用「小瓷盘」（圆角方形、不裁切）承托，contain 完整保留包装 */
.spg.spg-pixel .spg-sign .spg-sign-pic{
  flex:0 0 auto;width:28px;height:28px;border-radius:8px;overflow:visible;box-sizing:border-box;padding:2px;
  background:radial-gradient(120% 100% at 50% 20%,#fffdf7,#f8ecd7 62%,#efdfc2);
  border:1px solid #7a5028;box-shadow:0 1px 2px rgba(20,10,4,.28),inset 0 1px 1px rgba(255,255,255,.85);
  display:flex;align-items:center;justify-content:center}
.spg.spg-pixel .spg-sign .spg-sign-pic > span{display:flex!important;align-items:center;justify-content:center;width:100%!important;height:100%!important}
.spg.spg-pixel .spg-sign .spg-sign-pic img{
  width:100%;height:100%;object-fit:contain;display:block;padding:0;box-sizing:border-box;
  filter:drop-shadow(0 1px 1px rgba(40,20,8,.22))}
.spg.spg-pixel .spg-sign .spg-sign-stack{
  flex:0 0 auto;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:0;margin:0;line-height:0}
.spg.spg-pixel .spg-sign .spg-sign-ch{
  display:block;font-family:'Microsoft YaHei UI','SimSun',serif;font-size:9.5px;line-height:10.5px;
  font-weight:900;letter-spacing:0;color:#33200f;white-space:nowrap;
  text-shadow:0 1px 0 rgba(255,240,210,.55);-webkit-text-stroke:0}
/* 数量：深色药丸「×2」，带奶油描边，压在木牌右上角；一眼能懂，不挡食物图 */
.spg.spg-pixel .spg-sign .spg-sign-n{
  position:absolute;right:-4px;top:-5px;bottom:auto;min-width:20px;height:15px;padding:0 4px;border-radius:8px;
  background:linear-gradient(180deg,#4a2d18,#2e1a0c);border:1px solid #f4d9a8;color:#fff2d4;
  font-size:8px;font-weight:900;line-height:13px;text-align:center;letter-spacing:.1px;
  box-shadow:0 1px 2px rgba(10,5,2,.45),inset 0 1px 0 rgba(255,235,200,.28);
  font-variant-numeric:tabular-nums;white-space:nowrap;z-index:3;pointer-events:none}
.spg.spg-pixel .spg-sign.rare .spg-sign-board{
  border-color:#8a5a22;box-shadow:inset 0 0 0 1px rgba(111,184,224,.78),inset 0 1px 0 #ffe9bd,0 2px 0 rgba(15,6,2,.58)}
.spg.spg-pixel .spg-sign.epic .spg-sign-board{
  background:linear-gradient(180deg,#edcb9a,#c99e68 58%,#aa7c4a);
  box-shadow:inset 0 0 0 1px rgba(185,140,230,.9),inset 0 1px 0 #ffe9bd,0 2px 0 rgba(15,6,2,.58)}
.spg.spg-pixel .spg-sign.legendary .spg-sign-board{
  background:linear-gradient(180deg,#f6d393,#dca75f 58%,#b58040);
  box-shadow:inset 0 0 0 1px rgba(255,172,64,.98),inset 0 0 12px rgba(255,192,96,.38),0 2px 0 rgba(15,6,2,.58)}
.spg.spg-pixel .spg-sign.sel{transform:translateY(-3px)}
.spg.spg-pixel .spg-sign.sel .spg-sign-board{
  outline:2px solid #ffe9a8;outline-offset:1px;
  box-shadow:inset 0 0 0 1px rgba(255,232,170,.9),0 0 14px rgba(255,216,140,.65),0 3px 0 rgba(15,6,2,.55)}
.spg.spg-pixel .spg-sign .spg-new{
  left:-4px;top:-5px;padding:0 3px;border-radius:4px;font-size:7.5px;line-height:11px;
  background:linear-gradient(180deg,#ff7a6e,#d9362b);border:1px solid #7a1f16;box-shadow:0 1px 0 rgba(0,0,0,.35);z-index:3}
.spg.spg-pixel .spg-sign:focus-visible{outline:2px solid #ffe9a8;outline-offset:2px;border-radius:5px}
/* 30-css.js 里旧「窄木牌」有 !important 宽度/隐藏规则：V4 木牌必须用同等优先级覆盖回来 */
.spg.spg-pixel .spg-signs .spg-sign{width:50px!important;height:60px!important;min-width:0!important}
.spg.spg-pixel .spg-signs .spg-sign .spg-sign-board{
  display:flex!important;flex-direction:column!important;width:100%!important;height:100%!important;min-width:0!important;
  padding:3px 2px 2px!important;gap:1px!important;box-sizing:border-box!important}
.spg.spg-pixel .spg-signs .spg-sign .spg-sign-pic{display:flex!important}
.spg.spg-pixel .spg-signs .spg-sign .spg-sign-n{display:block!important}

/* 紧凑高度：木牌变矮，仍保持两排完整可见 */
.spg.compact.spg-pixel .spg-chefsay{top:116px;max-width:112px;padding:5px 8px 4px}
.spg.spg-pixel.spg-canteen-away .spg-chefsay{top:132px}
.spg.compact.spg-pixel .spg-signs .spg-sign{width:46px!important;height:38px!important}
.spg.compact.spg-pixel .spg-signs .spg-sign .spg-sign-board{padding:2px 2px 1px!important;gap:0!important;border-radius:5px}
.spg.compact.spg-pixel .spg-sign .spg-sign-pic{width:16px;height:16px;border-radius:5px;padding:1px}
.spg.compact.spg-pixel .spg-sign .spg-sign-pic img{width:100%;height:100%}
.spg.compact.spg-pixel .spg-sign .spg-sign-ch{font-size:7.6px;line-height:8px}
.spg.compact.spg-pixel .spg-sign .spg-sign-n{min-width:17px;height:13px;font-size:7px;line-height:11px;padding:0 3px;right:-3px;top:-4px}
.spg.compact.spg-pixel .spg-signs{gap:4px 3px;padding:1px 8px}
/* 紧凑高度下的委托：头/脚/纸条略收紧，三张纸条尽量一屏放完（放不下就内部滚动） */
.spg.compact.spg-pixel .spg-board-head{padding:7px 9px 5px}
.spg.compact.spg-pixel .spg-board-foot{padding:6px 9px 7px}
.spg.compact.spg-pixel .spg-board-scroll{padding:4px 8px 6px;gap:6px}
.spg.compact.spg-pixel .spg-qnote{padding:8px 9px 7px;gap:7px}
.spg.compact.spg-pixel .spg-note-q{font-size:12.5px}
.spg.compact.spg-pixel .spg-note-how{font-size:10px}
.spg.compact.spg-pixel .spg-board-lbl{font-size:14px}
.spg.compact.spg-pixel .spg-diary-page{top:96px}
.spg.compact.spg-pixel .spg-board{top:96px}
.spg.compact.spg-pixel .spg-diary-kicker{font-size:15px}
.spg.compact.spg-pixel .spg-diary-paper{padding:13px 12px 8px 13px}
.spg.compact.spg-pixel .spg-diary-date{font-size:20px;padding:3px 9px 5px}
.spg.compact.spg-pixel .spg-diary-p{font-size:13px;line-height:1.75}
.spg.compact.spg-pixel .spg-diary-p:before{line-height:23px}
.spg.compact.spg-pixel .spg-diary-arrow{width:26px;height:26px;font-size:16px;bottom:7px}
.spg.compact.spg-pixel .spg-diary-body{margin-bottom:34px}
.spg.compact.spg-pixel .spg-diary-sign{bottom:9px;font-size:8.5px;padding:1px 7px}
.spg.compact.spg-pixel .spg-empty{top:110px;bottom:58px;padding:8px 12px}
.spg.compact.spg-pixel .spg-empty-emoji{font-size:22px;margin-bottom:3px}
.spg.compact.spg-pixel .spg-empty-t{font-size:15px;margin-bottom:3px}
.spg.compact.spg-pixel .spg-empty-d{font-size:10px;line-height:1.45}
.spg.compact.spg-pixel .spg-empty-btn{height:28px;margin-top:8px;font-size:11px}
.spg.compact.spg-pixel .spg-empty-menu{margin-top:4px;padding:2px 9px;font-size:9.5px}
.spg.spg-pixel.tiny .spg-chefsay{display:none}
.spg.spg-pixel.tiny .spg-signs .spg-sign{height:33px!important;width:44px!important}
.spg.spg-pixel.tiny .spg-sign .spg-sign-pic{display:none!important}
.spg.spg-pixel.tiny .spg-sign .spg-sign-ch{font-size:8.5px;line-height:9px}
.spg.spg-pixel.tiny .spg-signs{gap:3px 2px}

/* —— 详情卡：奶油纸 + 木框，盖在柜台上，不挡主厨的脸 —— */
.spg.spg-pixel .spg-detailwrap-float{
  position:absolute;left:10px;right:10px;bottom:56px;z-index:24;margin:0}
.spg.spg-pixel .spg-detail{
  position:relative;display:flex;gap:10px;align-items:flex-start;margin:0;padding:11px 11px 10px;
  border-radius:9px;border:2px solid #3a2414;
  background:
    radial-gradient(120% 90% at 20% 0%,rgba(255,255,255,.6),transparent 55%),
    linear-gradient(180deg,#fffaf0,#f5e8d1 72%,#eeddc0);
  box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,inset 0 -2px 0 rgba(150,110,60,.16);
  animation:spgDetailIn .22s cubic-bezier(.2,.9,.3,1.2) both}
@keyframes spgDetailIn{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
.spg.spg-pixel .spg-detail.rarity-rare{border-color:#6b4a24;box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,0 0 0 1px rgba(111,184,224,.55)}
.spg.spg-pixel .spg-detail.rarity-epic{border-color:#6b4a24;box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,0 0 0 1px rgba(185,140,230,.62)}
.spg.spg-pixel .spg-detail.rarity-legendary{border-color:#a46a1c;box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,0 0 0 1px rgba(245,190,80,.85),0 0 18px rgba(255,190,90,.25)}
.spg.spg-pixel .spg-detailback{
  position:absolute;left:-7px;top:-8px;width:24px;height:24px;border-radius:50%;z-index:3;
  border:1.5px solid #3a2414;background:linear-gradient(180deg,#fffaf0,#efdcbb);color:#6b3f16;
  font-family:inherit;font-size:15px;font-weight:900;line-height:1;cursor:pointer;
  display:flex;align-items:center;justify-content:center;box-shadow:0 2px 0 rgba(20,10,4,.38),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-detailback:hover{filter:brightness(1.04)}
.spg.spg-pixel .spg-detail .spg-ribbon{
  position:absolute;top:-2px;left:12px;padding:2px 9px 3px;border-radius:0 0 7px 7px;
  font-size:9.5px;font-weight:900;letter-spacing:.7px;color:#fff;
  background:linear-gradient(180deg,#bcb3a8,#8f857b);box-shadow:0 2px 4px rgba(0,0,0,.22)}
.spg.spg-pixel .spg-detail .spg-ribbon.rare{background:linear-gradient(180deg,#7cbdf0,#3b82c4)}
.spg.spg-pixel .spg-detail .spg-ribbon.epic{background:linear-gradient(180deg,#c09ae8,#8b56c9)}
.spg.spg-pixel .spg-detail .spg-ribbon.legendary{background:linear-gradient(180deg,#f9d574,#d19712);color:#4a3200}
.spg.spg-pixel .spg-detail .spg-frame{
  width:78px;height:78px;flex:0 0 78px;border-radius:16px;display:grid;place-items:center;margin-top:7px;
  background:radial-gradient(120% 120% at 50% 0%,#fffdf7,#f4e9d8 60%,#e8d5b6);
  border:2px solid #d9c39c;box-shadow:inset 0 2px 6px rgba(90,60,30,.18),0 2px 0 rgba(255,255,255,.6);
  overflow:hidden;position:relative}
.spg.spg-pixel .spg-detail .spg-frame:after{
  content:"";position:absolute;inset:4px;border-radius:12px;border:1px dashed rgba(150,110,60,.32);pointer-events:none}
.spg.spg-pixel .spg-detail .spg-frame img{width:72px;height:72px;object-fit:contain;display:block;filter:drop-shadow(0 3px 3px rgba(60,40,20,.18))}
.spg.spg-pixel .spg-detail.rarity-rare .spg-frame{border-color:#9cc4e6;box-shadow:inset 0 2px 6px rgba(90,60,30,.14),0 0 0 2px rgba(111,184,224,.25),0 2px 0 rgba(255,255,255,.6)}
.spg.spg-pixel .spg-detail.rarity-epic .spg-frame{border-color:#c8aee8;box-shadow:inset 0 2px 6px rgba(90,60,30,.14),0 0 0 2px rgba(185,140,230,.28),0 2px 0 rgba(255,255,255,.6)}
.spg.spg-pixel .spg-detail.rarity-legendary .spg-frame{border-color:#f0c26a;box-shadow:inset 0 2px 6px rgba(90,60,30,.14),0 0 0 2px rgba(245,190,80,.4),0 0 16px rgba(255,190,90,.35),0 2px 0 rgba(255,255,255,.6)}
.spg.spg-pixel .spg-detail .spg-name{
  font-size:17px;font-weight:900;color:#33261b;line-height:1.15;letter-spacing:.3px;margin:6px 0 0;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spg.spg-pixel .spg-detail .spg-chips{display:flex;gap:5px;margin-top:5px;flex-wrap:wrap;align-items:center}
.spg.spg-pixel .spg-detail .spg-chip{font-size:9.5px;font-weight:800;padding:2px 7px;border-radius:999px;color:#fff;letter-spacing:.2px}
.spg.spg-pixel .spg-detail .spg-chip.ghost{background:rgba(120,85,55,.11);color:#6b5747;box-shadow:none;border:1px solid rgba(120,85,55,.14)}
.spg.spg-pixel .spg-detail .spg-effpill{
  display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;
  font-size:10px;font-weight:900;color:#fff;background:linear-gradient(180deg,#ffa054,#e8590c);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 1px 0 rgba(120,50,10,.35)}
.spg.spg-pixel .spg-detail .spg-effpill.drink{background:linear-gradient(180deg,#6fc0f0,#2f7fc4);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 1px 0 rgba(20,70,120,.35)}
.spg.spg-pixel .spg-detail .spg-desc{
  margin:6px 0 0;font-family:'KaiTi','STKaiti','Microsoft YaHei UI',serif;font-size:11px;line-height:1.45;
  color:#6b5747;letter-spacing:.1px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.spg.spg-pixel .spg-detail .spg-detail-foot{
  margin-top:5px;font-size:9px;font-weight:800;color:#9a7a50;letter-spacing:.3px;display:flex;align-items:center;gap:5px}
.spg.spg-pixel .spg-detail .spg-detail-foot b{color:#a2531a;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-detail .spg-exrow{
  display:flex;align-items:center;gap:7px;margin:8px 0 0;padding-top:7px;
  border-top:1px dashed rgba(150,110,60,.32);flex-wrap:wrap}
.spg.spg-pixel .spg-detail .spg-exchange{
  margin:0;padding:4px 10px;border-radius:6px;cursor:pointer;font-family:inherit;
  font-size:10px;font-weight:900;color:#5a3410;letter-spacing:.2px;
  background:linear-gradient(180deg,#fde9b9,#efcf83);border:1.5px solid #b8893f;
  box-shadow:inset 0 1px 0 #fff8e2,0 2px 0 #7a4a20;transition:filter .12s,transform .08s}
.spg.spg-pixel .spg-detail .spg-exchange:hover{filter:brightness(1.04)}
.spg.spg-pixel .spg-detail .spg-exchange:active{transform:translateY(1px)}
.spg.spg-pixel .spg-detail .spg-exchange:disabled{opacity:.55;cursor:default}
.spg.spg-pixel .spg-detail .spg-exnote{font-size:9px;font-weight:700;color:#8a6a3c;line-height:1.3;flex:1 1 auto;min-width:0}
.spg.spg-pixel .spg-detail .spg-exnote b{color:#a2531a}

/* —— 空店：一张放在柜台上的奶油纸卡 —— */
.spg.spg-pixel .spg-empty{
  position:absolute;left:22px;right:22px;top:124px;bottom:66px;z-index:26;margin:0;padding:16px 14px;
  display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;
  background:
    radial-gradient(120% 90% at 50% 0%,rgba(255,255,255,.55),transparent 55%),
    linear-gradient(180deg,#fffaf0,#f4e6cd 72%,#ead8b8);
  border:2px solid #3a2414;border-radius:10px;
  box-shadow:0 8px 20px rgba(12,6,2,.5),inset 0 1px 0 #fff;
  animation:spgDetailIn .24s cubic-bezier(.2,.9,.3,1.2) both}
.spg.spg-pixel .spg-empty-emoji{font-size:30px;line-height:1;margin-bottom:7px;filter:drop-shadow(0 2px 2px rgba(80,50,20,.25));opacity:.95}
.spg.spg-pixel .spg-empty-t{font-family:'KaiTi','STKaiti','Microsoft YaHei UI',serif;font-size:17px;font-weight:900;color:#4a321c;margin-bottom:5px;letter-spacing:.6px}
.spg.spg-pixel .spg-empty-d{font-size:11px;color:#7a6248;line-height:1.6;max-width:220px}
.spg.spg-pixel .spg-empty-btn{
  margin-top:11px;height:32px;padding:0 16px;border-radius:7px;cursor:pointer;
  border:1.5px solid #6b3a12;color:#3a1c06;font-family:inherit;font-size:11.5px;font-weight:900;
  background:linear-gradient(180deg,#f6b565,#e07f26);
  box-shadow:inset 0 1px 0 rgba(255,244,220,.7),0 2px 0 #6b3a12}
.spg.spg-pixel .spg-empty-btn:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-empty-btn:active{transform:translateY(1px)}
.spg.spg-pixel .spg-empty-menu{
  margin-top:7px;padding:3px 10px;border-radius:6px;cursor:pointer;font-family:inherit;
  font-size:10px;font-weight:900;color:#7a4a20;background:transparent;border:1px dashed rgba(120,85,55,.4)}
.spg.spg-pixel .spg-empty-menu:hover{background:rgba(120,85,55,.07)}

/* —— 食材图鉴 / 菜单：翻开的一本奶油纸册 —— */
.spg.spg-pixel .spg-allwrap{
  position:absolute;left:0;right:0;top:92px;bottom:0;z-index:30;margin:0;padding:8px 10px 10px;
  display:flex;align-items:stretch;justify-content:center;
  background:linear-gradient(180deg,rgba(20,12,6,.72),rgba(12,7,3,.86));
  border-radius:0;overflow:hidden;animation:spgFadeIn .18s ease-out both}
@keyframes spgFadeIn{from{opacity:0}to{opacity:1}}
.spg.spg-pixel .spg-menubook{
  position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;box-sizing:border-box;
  padding:8px 10px 9px;border:2px solid #3a2414;border-radius:9px;
  background:
    radial-gradient(110% 70% at 50% 0%,rgba(255,255,255,.55),transparent 60%),
    linear-gradient(180deg,#fffaf0,#f6e9d2 70%,#efdfc3);
  box-shadow:0 10px 24px rgba(0,0,0,.55),inset 0 1px 0 #fff;
  overflow-y:auto;scrollbar-width:thin;scrollbar-color:#c9a875 transparent;animation:spgMenuIn .24s cubic-bezier(.2,.9,.3,1.2) both}
@keyframes spgMenuIn{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}
.spg.spg-pixel .spg-menubook::-webkit-scrollbar{width:5px}
.spg.spg-pixel .spg-menubook::-webkit-scrollbar-thumb{background:#c9a875;border-radius:9px}
.spg.spg-pixel .spg-all-head{
  display:flex;align-items:center;gap:6px;color:#3a2410;font-size:11px;font-weight:900;flex:0 0 auto;
  padding-bottom:5px;border-bottom:1px dashed rgba(150,110,60,.32)}
.spg.spg-pixel .spg-all-kicker{
  display:inline-flex;align-items:center;gap:4px;font-family:'KaiTi','STKaiti',serif;font-size:15px;
  font-weight:900;letter-spacing:1px;color:#4a2c14}
.spg.spg-pixel .spg-all-cnt{
  margin-left:2px;padding:1px 6px;border-radius:5px;background:#f3e2c0;border:1px solid #c9a96b;
  font-size:9px;font-weight:900;color:#7a5410;font-variant-numeric:tabular-nums;letter-spacing:.3px}
.spg.spg-pixel .spg-all-x{
  margin-left:auto;padding:3px 10px;border-radius:5px;border:1.5px solid #6b4526;background:linear-gradient(180deg,#fff2d6,#e8cfa0);
  color:#5a3410;font-family:inherit;font-size:9.5px;font-weight:900;cursor:pointer;
  box-shadow:0 1px 0 rgba(80,50,20,.3),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-all-x:hover{filter:brightness(1.04)}
.spg.spg-pixel .spg-all-sub{
  flex:0 0 auto;display:flex;align-items:center;gap:7px;flex-wrap:wrap;
  padding:5px 0 6px;font-size:9px;color:#8a6a3c;font-weight:700;line-height:1.3}
.spg.spg-pixel .spg-all-sub .spg-legend-i{display:inline-flex;align-items:center;gap:3px}
.spg.spg-pixel .spg-all-sub .spg-legend-dot{width:6px;height:6px;border-radius:50%;display:inline-block}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.common{background:#b0a79c}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.rare{background:#5ba3e0}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.epic{background:#a678d8}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.legendary{background:#e3ae36}
.spg.spg-pixel .spg-all-sub .spg-all-tip{margin-left:auto;color:#a08a6a;font-weight:600}
.spg.spg-pixel .spg-grid{
  display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;flex:0 0 auto;margin:0;padding:0}
.spg.spg-pixel .spg-allwrap .spg-slot{
  position:relative;aspect-ratio:auto;height:84px;min-width:0;padding:5px 3px 4px;border-radius:7px;
  display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:2px;
  background:linear-gradient(180deg,#fffdf8,#f6edda);border:1.5px solid #e2d3b8;
  box-shadow:inset 0 1px 0 #fff,0 1px 0 rgba(120,80,40,.12);
  transition:transform .12s cubic-bezier(.2,.9,.3,1.4),box-shadow .13s,border-color .13s;cursor:pointer;overflow:visible}
.spg.spg-pixel .spg-allwrap .spg-slot:hover{transform:translateY(-2px);box-shadow:0 5px 10px rgba(80,50,20,.18),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-allwrap .spg-slot:active{transform:translateY(0) scale(.97)}
.spg.spg-pixel .spg-allwrap .spg-slot-art{
  width:48px;height:48px;flex:0 0 auto;display:flex;align-items:center;justify-content:center}
.spg.spg-pixel .spg-allwrap .spg-slot-art > span{width:100%!important;height:100%!important}
.spg.spg-pixel .spg-allwrap .spg-slot-art img{
  width:100%!important;height:100%!important;object-fit:contain;display:block;pointer-events:none;filter:drop-shadow(0 2px 2px rgba(80,50,20,.18))}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-name{
  font-size:10px;font-weight:900;color:#3a2410;line-height:1.15;white-space:nowrap;letter-spacing:.1px;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-meta{
  font-size:8.5px;font-weight:800;line-height:1.1;color:#a08a6a;white-space:nowrap;letter-spacing:.1px}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-meta b{color:#b0561a;font-weight:900;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar{
  position:absolute;left:4px;top:4px;width:7px;height:7px;border-radius:50%;border:1px solid rgba(60,40,20,.25);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.5)}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.common{background:#b0a79c}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.rare{background:#5ba3e0}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.epic{background:#a678d8}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.legendary{background:#e3ae36}
.spg.spg-pixel .spg-allwrap .spg-slot.rare{border-color:#b9d6ee;background:linear-gradient(180deg,#fdfeff,#f0f6fc)}
.spg.spg-pixel .spg-allwrap .spg-slot.epic{border-color:#d4c2ee;background:linear-gradient(180deg,#fefcff,#f6f1fc)}
.spg.spg-pixel .spg-allwrap .spg-slot.legendary{border-color:#edd08d;background:linear-gradient(180deg,#fffdf5,#fdf5e3);box-shadow:inset 0 1px 0 #fff,0 0 10px rgba(245,190,80,.22)}
/* 旧的 .spg-slot:after 是像素版「斜向扫光」（left:-30%;top:-60%;宽70%高180%;rotate(8deg)）；
   V4 的「未见过 / 吃完了」标签曾直接复用这个 :after，只改了文字没重置几何 → 变成一个错位的斜灰框。
   现在：未见过不进菜单；吃完了用真实的 .spg-slot-seen 元素；旧扫光在 V4 菜单里彻底关掉。 */
.spg.spg-pixel .spg-allwrap .spg-slot:after{content:none!important;display:none!important}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-seen{
  position:absolute;right:3px;top:3px;z-index:2;padding:0 4px;border-radius:4px;
  background:rgba(160,110,60,.82);color:#fff7e6;font-size:7.5px;font-weight:800;line-height:12px;letter-spacing:.2px;
  pointer-events:none;box-shadow:0 1px 0 rgba(0,0,0,.18)}
.spg.spg-pixel .spg-menu-empty{
  flex:1 1 auto;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  text-align:center;gap:5px;padding:16px 14px}
.spg.spg-pixel .spg-menu-empty-emoji{font-size:40px;line-height:1;margin-bottom:2px;filter:drop-shadow(0 3px 4px rgba(60,40,20,.22))}
.spg.spg-pixel .spg-menu-empty-t{font-family:'KaiTi','STKaiti',serif;font-size:18px;font-weight:900;color:#4a321c;letter-spacing:.6px}
.spg.spg-pixel .spg-menu-empty-d{font-size:10.5px;line-height:1.65;color:#8a6a3c;max-width:220px}
.spg.spg-pixel .spg-menu-empty .spg-empty-btn{margin-top:6px}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-count{
  position:absolute;right:-4px;top:-5px;bottom:auto;min-width:20px;height:15px;padding:0 4px;border-radius:8px;
  background:linear-gradient(180deg,#4a2d18,#2e1a0c);border:1px solid #f4d9a8;color:#fff2d4;font-size:8px;font-weight:900;
  line-height:13px;text-align:center;box-shadow:0 1px 2px rgba(10,5,2,.45);font-variant-numeric:tabular-nums;white-space:nowrap;z-index:2}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-new{
  left:-3px;top:-4px;padding:0 3px;border-radius:4px;font-size:7.5px;line-height:11px;
  background:linear-gradient(180deg,#ff7a6e,#d9362b);border:1px solid #7a1f16}
.spg.spg-pixel .spg-all-foot{
  flex:0 0 auto;display:flex;align-items:center;justify-content:center;gap:5px;padding-top:6px;
  font-size:9px;font-weight:700;color:#a08a6a;letter-spacing:.2px}
.spg.compact.spg-pixel .spg-allwrap{padding:5px 7px 6px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot{height:62px;padding:3px 2px 2px;gap:0}
.spg.compact.spg-pixel .spg-allwrap .spg-slot-art{width:30px;height:30px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot-name{font-size:9px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot-meta{font-size:7.5px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar{width:6px;height:6px;left:3px;top:3px}
.spg.compact.spg-pixel .spg-all-sub{padding:2px 0 3px;font-size:8.5px}
.spg.compact.spg-pixel .spg-all-foot{padding-top:3px;font-size:8px}
.spg.compact.spg-pixel .spg-menubook{padding:6px 8px 7px}

/* —— 底部操作栏 —— */
.spg.spg-pixel .spg-actions{
  position:absolute;left:0;right:0;bottom:0;z-index:22;height:50px;margin:0;padding:8px 12px;
  display:flex;gap:8px;align-items:center;box-sizing:border-box;
  background:
    repeating-linear-gradient(90deg,rgba(0,0,0,.14) 0 1px,transparent 1px 22px),
    linear-gradient(180deg,#4a2e18,#2c1a0d 68%,#21130a);
  border-top:2px solid #6b4526;
  box-shadow:inset 0 1px 0 rgba(255,200,140,.22),0 -3px 8px rgba(0,0,0,.3);gap:8px}
.spg.spg-pixel .spg-actions .spg-btn{
  flex:1;height:34px;border-radius:6px;border:1.5px solid #24150b;
  background:linear-gradient(180deg,#5a3a20,#33200f);color:#ffecc8;
  font-family:inherit;font-size:12px;font-weight:900;letter-spacing:.3px;
  text-shadow:1px 1px 0 #1e120a;box-shadow:inset 0 1px 0 rgba(255,220,170,.2),0 2px 0 #150c05;
  display:flex;align-items:center;justify-content:center;gap:6px;overflow:hidden;
  transition:transform .09s,filter .12s}
.spg.spg-pixel .spg-actions .spg-btn:before{display:none}
.spg.spg-pixel .spg-actions .spg-btn.primary{
  flex:1.55;border-color:#5a2e10;
  background:linear-gradient(180deg,#f7b764,#e88528 58%,#d9761f);color:#3a1a05;
  text-shadow:0 1px 0 rgba(255,240,210,.5);
  box-shadow:inset 0 1px 0 rgba(255,246,226,.7),0 2px 0 #6b3a12,0 4px 10px rgba(120,50,10,.3)}
.spg.spg-pixel .spg-actions .spg-btn:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-actions .spg-btn.primary:active{transform:translateY(2px);box-shadow:0 1px 0 #6b3a12}
.spg.spg-pixel .spg-actions .spg-btn:disabled{opacity:.55;filter:saturate(.55);cursor:default;box-shadow:inset 0 1px 0 rgba(255,220,170,.12)}

/* 喂食失败/投放提示：贴底浮在操作栏上方，不再被场景吞掉 */
.spg.spg-pixel .spg-note{
  position:absolute;left:16px;right:16px;bottom:58px;z-index:31;margin:0;padding:7px 10px;border-radius:8px;
  text-align:center;font-size:11px;font-weight:800;line-height:1.4;color:#7a2f12;
  background:linear-gradient(180deg,#fff6e4,#fbe7c8);border:1.5px solid #c98a4b;
  box-shadow:0 4px 12px rgba(20,10,4,.42),inset 0 1px 0 #fff;pointer-events:none}
/* 成就 / 里程碑 / 离线 / 首次引导：全部抬成可读的顶部浮层 */
.spg.spg-pixel .spg-achieve,
.spg.spg-pixel .spg-milestone,
.spg.spg-pixel .spg-offline,
.spg.spg-pixel .spg-guide{
  position:absolute;left:12px;right:12px;top:98px;z-index:32;margin:0;
  border:1.5px solid #3a2414;border-radius:8px;
  background:linear-gradient(180deg,#fffaf0,#f5e7cd);color:#4a321c;
  box-shadow:0 6px 16px rgba(12,6,2,.45),inset 0 1px 0 #fff;
  animation:spgDetailIn .22s cubic-bezier(.2,.9,.3,1.2) both}
.spg.spg-pixel .spg-achieve{padding:10px 12px;text-align:center}
.spg.spg-pixel .spg-achieve-t{font-family:'KaiTi','STKaiti',serif;font-size:16px;font-weight:900;color:#8a5a10;margin-bottom:3px}
.spg.spg-pixel .spg-achieve-d{font-size:10.5px;color:#7a6248;line-height:1.55}
.spg.spg-pixel .spg-achieve-ok{margin-top:7px;padding:4px 14px;border-radius:6px;border:1.5px solid #b8893f;background:linear-gradient(180deg,#fbe3a8,#edc96f);color:#4a3200;font-family:inherit;font-size:10.5px;font-weight:900;cursor:pointer;box-shadow:inset 0 1px 0 #fff8e2,0 2px 0 #7a4a20}
.spg.spg-pixel .spg-milestone{padding:8px 10px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:11px;font-weight:900;color:#7a5410}
.spg.spg-pixel .spg-milestone-ok{padding:3px 10px;border-radius:6px;border:1.5px solid #b8893f;background:linear-gradient(180deg,#fbe3a8,#edc96f);color:#4a3200;font-family:inherit;font-size:10px;font-weight:900;cursor:pointer}
.spg.spg-pixel .spg-offline{padding:8px 10px;text-align:center;font-size:11px;font-weight:800;color:#8a4a12;background:linear-gradient(180deg,#fff4dc,#fbe3bd);border-color:#c98a4b}
.spg.spg-pixel .spg-guide{padding:10px 12px;line-height:1.65;font-size:10.5px;color:#6b5747}
.spg.spg-pixel .spg-guide-t{font-size:12px;font-weight:900;color:#8a4b12;margin-bottom:3px}
.spg.spg-pixel .spg-guide-ok{margin-top:7px;width:100%;height:28px;border-radius:6px;cursor:pointer;border:1.5px solid #b8893f;background:linear-gradient(180deg,#fbe3a8,#edc96f);color:#4a3200;font-family:inherit;font-size:11px;font-weight:900}
.spg.spg-pixel .spg-guide-ok:hover{filter:brightness(1.04)}

/* —— 饭点转盘：保留 190px 盘面几何，只升级舞台与奖品卡 —— */
.spg.spg-pixel .spg-wheelwrap{
  position:absolute;left:0;right:0;top:92px;bottom:50px;z-index:18;margin:0;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;
  background:radial-gradient(circle at 50% 44%,rgba(30,18,9,.42),rgba(10,6,3,.78) 78%);
  animation:spgFadeIn .2s ease-out both}
.spg.spg-pixel .spg-wheelboard{
  position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;
  box-sizing:content-box;width:190px;padding:10px 13px 13px;
  background:
    radial-gradient(circle at 0 0,rgba(46,25,10,.34),transparent 22px),
    radial-gradient(circle at 100% 0,rgba(46,25,10,.28),transparent 22px),
    radial-gradient(circle at 0 100%,rgba(46,25,10,.3),transparent 22px),
    radial-gradient(circle at 100% 100%,rgba(46,25,10,.34),transparent 22px),
    radial-gradient(circle at 9px 9px,#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at calc(100% - 9px) 9px,#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at 9px calc(100% - 9px),#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at calc(100% - 9px) calc(100% - 9px),#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(ellipse 120px 30px at 24% 20%,rgba(122,76,36,.18),transparent 72%),
    radial-gradient(ellipse 90px 26px at 76% 78%,rgba(110,66,28,.16),transparent 72%),
    radial-gradient(ellipse 2.4px 1.8px at 88% 30%,rgba(66,38,14,.55) 0 60%,transparent 72%),
    linear-gradient(90deg,transparent calc(33.4% - .5px),rgba(58,34,14,.38) calc(33.4% - .5px) calc(33.4% + .5px),transparent calc(33.4% + .5px),transparent calc(66.6% - .5px),rgba(58,34,14,.38) calc(66.6% - .5px) calc(66.6% + .5px),transparent calc(66.6% + .5px)),
    repeating-linear-gradient(179deg,rgba(70,42,18,.16) 0 1px,transparent 1px 4px),
    repeating-linear-gradient(178.2deg,rgba(60,35,14,.08) 0 2px,transparent 2px 9px),
    repeating-linear-gradient(180.7deg,rgba(255,236,200,.1) 0 1px,transparent 1px 7px),
    linear-gradient(125deg,rgba(255,242,214,.22),rgba(255,242,214,0) 42%,rgba(50,28,10,.2)),
    linear-gradient(180deg,#bb8b52,#a97640 55%,#8f5d2d);
  border:2px solid #3a2412;border-radius:7px;
  box-shadow:inset 0 0 0 1px rgba(255,230,190,.35),inset 2px 0 0 rgba(255,235,200,.22),
    inset 0 -3px 5px rgba(50,28,10,.35),0 9px 18px rgba(10,6,2,.55),0 1px 0 rgba(0,0,0,.4)}
.spg.spg-pixel .spg-wheelboard:before{content:"";position:absolute;inset:3px;border-radius:5px;pointer-events:none;border:1px solid rgba(255,238,206,.3);box-shadow:0 0 0 1px rgba(58,34,14,.42),inset 0 0 12px rgba(40,22,8,.16)}
.spg.spg-pixel .spg-wheelhead{
  position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;gap:1px;margin-bottom:5px;text-align:center;pointer-events:none}
.spg.spg-pixel .spg-wheelhead-t{
  font-family:'KaiTi','STKaiti','Microsoft YaHei UI',serif;font-size:14px;font-weight:900;color:#3a2410;letter-spacing:1.6px;
  text-shadow:0 1px 0 rgba(255,240,210,.6)}
.spg.spg-pixel .spg-wheelhead-s{font-size:8.5px;font-weight:800;color:#7a4a20;letter-spacing:.5px;opacity:.9}
.spg.spg-pixel .spg-wheelboard .spg-prize{
  position:relative;z-index:6;box-sizing:border-box;width:216px;padding:12px 12px 11px;margin:0;
  display:flex;flex-direction:column;align-items:center;gap:5px;text-align:center;
  background:
    radial-gradient(120% 90% at 50% 0%,rgba(255,255,255,.9),transparent 60%),
    linear-gradient(180deg,#fffdf7,#fbf0d9 58%,#f0dfc0);
  border:2px solid #4a2c14;border-radius:10px;
  box-shadow:0 0 0 1px #d8b170,0 10px 20px rgba(10,6,2,.5),inset 0 1px 0 #fff;
  animation:spgPrizeIn .36s cubic-bezier(.18,.9,.28,1.25) both}
@keyframes spgPrizeIn{0%{opacity:0;transform:translateY(10px) scale(.86) rotate(-1.4deg)}100%{opacity:1;transform:none}}
.spg.spg-pixel .spg-wheelboard .spg-prize:before{
  content:"";position:absolute;inset:-22px;z-index:-1;pointer-events:none;border-radius:50%;
  background:repeating-conic-gradient(from 0deg,rgba(255,220,140,.34) 0 7deg,transparent 7deg 19deg);
  -webkit-mask:radial-gradient(circle,transparent 38%,#000 60%,transparent 82%);
  mask:radial-gradient(circle,transparent 38%,#000 60%,transparent 82%);
  animation:spgRays 14s linear infinite}
@keyframes spgRays{to{transform:rotate(360deg)}}
.spg.spg-pixel .spg-prize-kicker{font-size:9px;font-weight:900;letter-spacing:3.4px;color:#9a6428;margin-top:-1px}
.spg.spg-pixel .spg-prize-pic{
  width:86px;height:86px;border-radius:18px;overflow:hidden;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 42% 30%,#fffefb,#fdf6e8 56%,#f1e2c4);
  border:2px solid #c09a5c;box-shadow:inset 0 1px 1px rgba(255,255,255,.95),inset 0 -2px 3px rgba(150,105,60,.14),0 2px 4px rgba(120,80,40,.14)}
.spg.spg-pixel .spg-prize-pic img{width:82px;height:82px;object-fit:contain;display:block}
.spg.spg-pixel .spg-prize-name{font-size:19px;font-weight:900;color:#3a2410;text-shadow:0 1px 0 rgba(255,255,255,.65);line-height:1.15;letter-spacing:.3px}
.spg.spg-pixel .spg-prize-meta{
  display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;
  font-size:9.5px;font-weight:900;color:#fff;letter-spacing:.3px;
  background:linear-gradient(180deg,#c9b39a,#9a8672);box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.spg.spg-pixel .spg-prize-meta.rare{background:linear-gradient(180deg,#7cbdf0,#3b82c4)}
.spg.spg-pixel .spg-prize-meta.epic{background:linear-gradient(180deg,#c09ae8,#8b56c9)}
.spg.spg-pixel .spg-prize-meta.legendary{background:linear-gradient(180deg,#f9d574,#d19712);color:#4a3200}
.spg.spg-pixel .spg-prize-desc{font-family:'KaiTi','STKaiti',serif;font-size:10.5px;color:#7a6248;line-height:1.35;max-width:190px}
.spg.spg-pixel .spg-prize-btn{
  margin-top:3px;padding:5px 22px;font-family:inherit;font-size:11.5px;font-weight:900;cursor:pointer;border-radius:5px;
  border:1.5px solid #6b4526;background:linear-gradient(180deg,#f6d79f,#d6ac69 55%,#b8893f);color:#3a2410;
  box-shadow:inset 0 1px 0 rgba(255,248,226,.7),0 2px 0 #3a2113;transition:filter .12s,transform .08s}
.spg.spg-pixel .spg-prize-btn:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-prize-btn:active{transform:translateY(2px);box-shadow:0 0 0 #3a2113}

/* 转盘原有几何（190 / 65 / 指针 / 中心钮）不动，只调表面 */
.spg.spg-pixel .spg-wheelring{width:190px;height:190px;flex:0 0 auto}
.spg.spg-pixel .spg-wheeldisc{position:absolute;inset:0}
.spg.spg-pixel .spg-wheeldisc.spinning{transition:transform 1.8s cubic-bezier(.16,1,.3,1)}
.spg.spg-pixel .spg-wheeldisc.spinning .spg-segpos{transition:transform 1.8s cubic-bezier(.16,1,.3,1)}
.spg.spg-pixel .spg-segpos{
  background:radial-gradient(circle at 42% 30%,#fffdf7,#f8ead1 56%,#e7cfa8);
  border:1px solid #b28a58;box-shadow:0 2px 3px rgba(20,10,4,.3),inset 0 1px 1px rgba(255,255,255,.95),inset 0 -2px 3px rgba(150,105,60,.22),0 0 0 1px rgba(255,250,238,.35)}
.spg.spg-pixel .spg-segpos img{width:24px;height:24px;object-fit:contain;border-radius:50%}
.spg.spg-pixel .spg-wheelfoot{
  position:relative;display:flex;align-items:center;justify-content:center;gap:9px;max-width:100%;padding:4px 17px;border-radius:5px;
  background:linear-gradient(180deg,#58391d,#37200f 62%,#241407);border:1px solid #150c05;
  box-shadow:inset 0 1px 0 rgba(255,228,184,.28),inset 0 -2px 3px rgba(0,0,0,.45),0 2px 6px rgba(0,0,0,.45)}
.spg.spg-pixel .spg-wheelmsg{color:#ffecc8;font-size:11px;font-weight:800;line-height:13px;letter-spacing:.4px;white-space:nowrap}
.spg.spg-pixel .spg-wheelmsg.dim{color:rgba(255,236,200,.68);font-weight:600}
.spg.spg-pixel .spg-wheelmsg-l1{font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-wheelclose{
  font-family:inherit;font-size:10px;font-weight:900;color:#3a2410;padding:2px 9px;border:1px solid #6b4526;border-radius:3px;
  background:linear-gradient(180deg,#f2d79f,#d6ac69 55%,#b8893f);cursor:pointer;letter-spacing:.5px;
  box-shadow:inset 0 1px 0 rgba(255,248,226,.7),0 1px 0 #3a2113}
.spg.spg-pixel .spg-wheelclose:hover{filter:brightness(1.08)}

/* 小屏 / 降动效 */
/* ══════════════ 子页：委托 / 日记（V4.3：与食堂同宽同高、同一套木梁/纸感） ══════════════ */
/* 三页签共用 .spg-top（标题/两条状态/三枚木牌），内容区从木梁下沿开始 */
.spg.spg-pixel.spg-quests,
.spg.spg-pixel.spg-diary{background:linear-gradient(180deg,#5f3c22,#412716 58%,#2c190d)}

/* —— 委托：木框布告栏 + 奶油纸条 + 手账对话纸 —— */
.spg.spg-pixel .spg-board{
  position:absolute;left:10px;right:10px;top:100px;bottom:10px;z-index:12;
  display:flex;flex-direction:column;margin:0;padding:0;border:2px solid #2e1c0e;border-radius:10px;overflow:hidden;
  background:
    radial-gradient(120% 70% at 50% 0%,rgba(255,236,200,.20),transparent 60%),
    repeating-linear-gradient(90deg,rgba(0,0,0,.045) 0 1px,transparent 1px 26px),
    linear-gradient(180deg,#7c5330,#5f3d22 52%,#4a2d18);
  box-shadow:0 8px 20px rgba(10,6,2,.5),inset 0 1px 0 rgba(255,224,180,.28),inset 0 0 0 2px rgba(255,224,180,.06)}
.spg.spg-pixel .spg-board-head{
  flex:0 0 auto;display:flex;align-items:center;gap:6px;padding:9px 10px 7px;position:relative;z-index:2}
.spg.spg-pixel .spg-board-pin{
  flex:0 0 8px;width:8px;height:8px;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#ff9a8a,#c0392b 60%,#7a1f16);
  box-shadow:0 1px 0 rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.5)}
.spg.spg-pixel .spg-board-lbl{
  font-family:'KaiTi','STKaiti',serif;font-size:15px;font-weight:900;letter-spacing:1.6px;color:#ffecc8;
  text-shadow:1px 1px 0 #2a160a}
.spg.spg-pixel .spg-board-cnt{
  margin-left:auto;font-size:9px;font-weight:800;color:#f6dfb8;background:rgba(30,18,10,.55);
  border:1px solid rgba(255,220,170,.28);padding:2px 7px;border-radius:999px;letter-spacing:.3px;
  font-variant-numeric:tabular-nums;white-space:nowrap}
.spg.spg-pixel .spg-board-bar{
  flex:0 0 44px;height:5px;border-radius:99px;background:rgba(24,14,8,.6);
  border:1px solid rgba(255,220,170,.22);overflow:hidden}
.spg.spg-pixel .spg-board-bar i{display:block;height:100%;background:linear-gradient(90deg,#ffb35f,#f08a2b);border-radius:99px;transition:width .25s ease}
.spg.spg-pixel .spg-board-scroll{
  flex:1 1 auto;min-height:0;overflow-y:auto;padding:5px 9px 8px;display:flex;flex-direction:column;gap:8px;
  scrollbar-width:thin;scrollbar-color:#c9a875 transparent}
.spg.spg-pixel .spg-board-scroll::-webkit-scrollbar{width:5px}
.spg.spg-pixel .spg-board-scroll::-webkit-scrollbar-thumb{background:#c9a875;border-radius:9px}
.spg.spg-pixel .spg-board-scroll-empty{justify-content:center;padding:6px 14px}
.spg.spg-pixel .spg-board-foot{
  flex:0 0 auto;display:flex;align-items:center;justify-content:center;gap:5px;padding:8px 10px 9px;
  font-size:9.5px;font-weight:800;color:#f6dfb8;line-height:1.35;text-align:center;
  background:rgba(30,18,10,.4);border-top:1px dashed rgba(255,225,180,.2);letter-spacing:.2px}
.spg.spg-pixel .spg-board-foot-star{color:#ffcf7a;font-size:9px;line-height:1}
.spg.spg-pixel .spg-board-empty{
  display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:4px;
  padding:14px 8px;position:relative}
.spg.spg-pixel .spg-board-empty:before{
  content:"";position:absolute;inset:8px 2px;border:1.5px dashed rgba(255,228,184,.24);border-radius:12px;pointer-events:none}
.spg.spg-pixel .spg-board-emoji{font-size:36px;line-height:1;margin-bottom:2px;filter:drop-shadow(0 3px 4px rgba(0,0,0,.35))}
.spg.spg-pixel .spg-board-t{
  font-family:'KaiTi','STKaiti',serif;font-size:17px;font-weight:900;color:#ffecc8;
  text-shadow:1px 1px 0 #2a160a;letter-spacing:.6px}
.spg.spg-pixel .spg-board-d{font-size:10.5px;line-height:1.6;color:#e3cba6;max-width:204px}
.spg.spg-pixel .spg-board-go{
  margin-top:8px;height:28px;padding:0 14px;border-radius:7px;cursor:pointer;
  border:1.5px solid #6b3a12;color:#3a1c06;font-family:inherit;font-size:10.5px;font-weight:900;
  background:linear-gradient(180deg,#f6b565,#e07f26);
  box-shadow:inset 0 1px 0 rgba(255,244,220,.7),0 2px 0 #6b3a12}
.spg.spg-pixel .spg-board-go:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-board-go:active{transform:translateY(1px)}

/* 纸条：奶油纸 + 顶部和纸胶带；勾选框/进度/奖励/按钮保持原语义 */
.spg.spg-pixel .spg-qnote{
  position:relative;display:flex;align-items:flex-start;gap:8px;flex:0 0 auto;
  padding:10px 10px 9px;border:1.5px solid #dcc59c;border-radius:9px;
  background:
    radial-gradient(120% 90% at 20% 0%,rgba(255,255,255,.7),transparent 55%),
    linear-gradient(180deg,#fffdf6,#f9eed8 70%,#f2e2c4);
  box-shadow:0 2px 0 rgba(60,38,16,.28),0 5px 12px rgba(20,10,4,.22),inset 0 1px 0 #fff;
  color:#3a2410;cursor:default;
  transition:transform .12s,box-shadow .12s,filter .12s}
.spg.spg-pixel .spg-qnote:before{
  content:"";position:absolute;left:50%;top:-5px;width:36px;height:9px;margin-left:-18px;border-radius:2px;
  background:linear-gradient(180deg,rgba(244,206,148,.94),rgba(230,185,120,.88));
  box-shadow:0 1px 2px rgba(60,38,16,.25);transform:rotate(-1.6deg);pointer-events:none}
.spg.spg-pixel .spg-qnote:hover{filter:brightness(1.02);transform:translateY(-1px)}
.spg.spg-pixel .spg-qnote:active{transform:translateY(0)}
.spg.spg-pixel .spg-qnote:not(.grow){cursor:default}
.spg.spg-pixel .spg-qnote:not(.grow):hover{filter:none;transform:none}
.spg.spg-pixel .spg-qnote.grow{cursor:pointer;background:
  radial-gradient(120% 90% at 20% 0%,rgba(255,255,255,.72),transparent 55%),
  linear-gradient(170deg,#fffaf0,#f7e8c9 68%,#f0dcb4)}
.spg.spg-pixel .spg-qnote.done{box-shadow:0 2px 0 rgba(60,38,16,.24),0 4px 10px rgba(20,10,4,.18),inset 0 0 0 1px rgba(63,122,58,.26),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-qnote.claimed{filter:saturate(.55) brightness(.96);opacity:.86;cursor:default;transform:none}
.spg.spg-pixel .spg-qnote.claimed:hover{filter:saturate(.55) brightness(.96);transform:none}
.spg.spg-pixel .spg-note-box{
  flex:0 0 18px;width:18px;height:18px;margin-top:1px;border-radius:6px;border:1.5px solid #b28a58;
  background:radial-gradient(circle at 40% 30%,#fffdf7,#f2e5cc);
  box-shadow:inset 0 1px 2px rgba(90,60,30,.18);display:flex;align-items:center;justify-content:center;
  font-size:11px;font-weight:900;color:#fff;line-height:1;box-sizing:border-box}
.spg.spg-pixel .spg-note-box.done{
  background:linear-gradient(180deg,#6fb35f,#3f7a3a);border-color:#2c5a28;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 1px 0 rgba(30,60,25,.35)}
.spg.spg-pixel .spg-note-main{flex:1 1 auto;min-width:0}
.spg.spg-pixel .spg-note-top{display:flex;align-items:center;gap:5px;min-width:0}
.spg.spg-pixel .spg-note-q{
  flex:1 1 auto;min-width:0;font-family:'Microsoft YaHei UI','SimSun',serif;font-size:13px;font-weight:900;
  line-height:1.35;color:#33210f;word-break:break-word;letter-spacing:.1px}
.spg.spg-pixel .spg-qnote.grow .spg-note-q{font-family:'KaiTi','STKaiti',serif;font-size:14.5px}
.spg.spg-pixel .spg-prog-num{
  flex:0 0 auto;font-size:9px;font-weight:900;color:#8a5a2b;font-variant-numeric:tabular-nums;
  padding:1px 5px;border-radius:999px;background:rgba(160,120,70,.12);border:1px solid rgba(160,120,70,.22);line-height:1.3}
.spg.spg-pixel .spg-note-howrow{display:flex;align-items:center;gap:6px;margin-top:4px;min-width:0}
.spg.spg-pixel .spg-note-how{
  flex:1 1 auto;min-width:0;font-size:10.5px;line-height:1.4;color:#8a6a3c;word-break:break-word;letter-spacing:.1px}
.spg.spg-pixel .spg-qnote .spg-reward{display:inline-flex;align-items:center;gap:2px;flex:0 0 auto;margin-left:0;min-width:0;white-space:nowrap}
.spg.spg-pixel .spg-qnote .spg-reward img{width:15px;height:15px;object-fit:contain;display:block}
.spg.spg-pixel .spg-qnote .spg-reward-rar{
  display:inline-block;padding:0 4px;border-radius:4px;font-size:8px;font-weight:900;line-height:13px;
  color:#fff;letter-spacing:.1px}
.spg.spg-pixel .spg-qnote .spg-reward-rar.common{background:#9b8c7c}
.spg.spg-pixel .spg-qnote .spg-reward-rar.rare{background:#5ba3e0}
.spg.spg-pixel .spg-qnote .spg-reward-rar.epic{background:#a678d8}
.spg.spg-pixel .spg-qnote .spg-reward-rar.legendary{background:#e3ae36;color:#4a3200}
.spg.spg-pixel .spg-qnote .spg-reward-rar.ticket{background:#b5651d}
.spg.spg-pixel .spg-qnote .spg-reward-rar.knowledge{background:#5b6fa8}
.spg.spg-pixel .spg-qnote .spg-reward-rar.flower{background:#c26a8a}
.spg.spg-pixel .spg-qnote .spg-reward-txt{font-size:8.5px;font-weight:700;color:#8a6a3c}
.spg.spg-pixel .spg-note-where,
.spg.spg-pixel .spg-note-claim{
  flex:0 0 auto;height:22px;padding:0 8px;border-radius:6px;cursor:pointer;font-family:inherit;
  font-size:9.5px;font-weight:900;color:#5a3410;letter-spacing:.2px;white-space:nowrap;
  background:linear-gradient(180deg,#ffe6ae,#f0c46c);border:1.5px solid #a8763a;
  box-shadow:inset 0 1px 0 #fff6dc,0 1px 0 rgba(80,50,20,.35);display:inline-flex;align-items:center;justify-content:center}
.spg.spg-pixel .spg-note-where:hover,
.spg.spg-pixel .spg-note-claim:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-note-where:active,
.spg.spg-pixel .spg-note-claim:active{transform:translateY(1px)}
.spg.spg-pixel .spg-note-where.focus{background:linear-gradient(180deg,#ffd9c2,#f3b083);border-color:#b5651d;color:#4a2208}
.spg.spg-pixel .spg-note-where.canteen{background:linear-gradient(180deg,#f8e7a8,#e7c064);border-color:#a8763a}
.spg.spg-pixel .spg-note-talkgo{
  flex:0 0 auto;font-size:9.5px;font-weight:900;color:#a2531a;letter-spacing:.2px;white-space:nowrap;
  padding:2px 3px;line-height:1.2}
.spg.spg-pixel .spg-note-claimed{
  flex:0 0 auto;font-size:8.5px;font-weight:800;color:#8a6a3c;border:1px solid #c9a96b;border-radius:999px;padding:0 5px;line-height:14px}
.spg.spg-pixel .spg-note-flag{
  position:absolute;right:8px;top:-8px;z-index:2;padding:1px 6px;border-radius:999px;
  font-size:8px;font-weight:900;color:#7a1f16;letter-spacing:.2px;white-space:nowrap;
  background:linear-gradient(180deg,#ffe0a8,#f6bd62);border:1px solid #b8893f;
  box-shadow:0 1px 0 rgba(0,0,0,.25)}
.spg.spg-pixel .spg-stamp{
  position:absolute;right:8px;bottom:6px;transform:rotate(-8deg);padding:1px 5px;border-radius:4px;
  border:1.5px solid #b3342a;color:#b3342a;background:rgba(255,242,226,.72);
  font-size:8.5px;font-weight:900;letter-spacing:1px;line-height:1.25;opacity:.9;pointer-events:none}
.spg.spg-pixel .spg-qnote.claimed .spg-note-main{padding-right:42px}

/* 展开对话：另外两张收成一行标题条，对话纸填满余下高度 */
.spg.spg-pixel .spg-board-open .spg-board-scroll{gap:6px}
.spg.spg-pixel .spg-strip{
  flex:0 0 auto;display:flex;align-items:center;gap:6px;min-height:32px;padding:4px 8px;
  border:1.5px solid #dcc59c;border-radius:8px;color:#4a321c;font-size:10.5px;
  background:linear-gradient(180deg,#fffdf6,#f6ecd8);box-shadow:0 2px 0 rgba(60,38,16,.16)}
.spg.spg-pixel .spg-strip .spg-note-box{width:13px;height:13px;flex:0 0 13px;margin:0;border-radius:5px;font-size:8px}
.spg.spg-pixel .spg-strip-t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800}
.spg.spg-pixel .spg-strip-tag{flex:0 0 auto;font-size:8px;font-weight:800;color:#8a6a3c;border:1px solid #c9a96b;border-radius:4px;padding:1px 4px;line-height:1.2}
.spg.spg-pixel .spg-strip.claimed{filter:saturate(.6);opacity:.82}
.spg.spg-pixel .spg-strip-claim{
  flex:0 0 auto;height:22px;padding:0 8px;border-radius:6px;border:1.5px solid #a8763a;cursor:pointer;
  font-family:inherit;font-size:9.5px;font-weight:900;color:#5a3410;
  background:linear-gradient(180deg,#ffe6ae,#f0c46c);box-shadow:0 1px 0 rgba(80,50,20,.35)}
.spg.spg-pixel .spg-sheet{
  flex:1 1 auto;min-height:0;display:flex;flex-direction:column;position:relative;
  padding:10px 10px 9px;border:1.5px solid #dcc59c;border-radius:10px;color:#3a2410;
  background:
    radial-gradient(120% 90% at 20% 0%,rgba(255,255,255,.72),transparent 55%),
    linear-gradient(180deg,#fffdf6,#f8eed9 72%,#f1e2c6);
  box-shadow:0 3px 0 rgba(60,38,16,.22),0 8px 18px rgba(20,10,4,.24),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-sheet-head{flex:0 0 auto;display:flex;align-items:center;gap:5px;margin-bottom:2px}
.spg.spg-pixel .spg-sheet-kicker{font-family:'KaiTi','STKaiti',serif;font-size:11px;font-weight:900;color:#a2531a;letter-spacing:.7px}
.spg.spg-pixel .spg-sheet-dot{color:#c0392b;font-size:7px;line-height:1}
.spg.spg-pixel .spg-sheet-q{
  flex:0 0 auto;font-family:'KaiTi','STKaiti',serif;font-size:17px;font-weight:900;line-height:1.35;
  color:#33210f;padding-bottom:7px;border-bottom:1px dashed rgba(150,110,60,.35);margin-bottom:7px;letter-spacing:.2px}
.spg.spg-pixel .spg-sheet-turns{
  flex:1 1 auto;min-height:0;overflow-y:auto;padding:2px 3px 2px 0;display:flex;flex-direction:column;gap:7px;
  scrollbar-width:thin;scrollbar-color:#d9b98a transparent}
.spg.spg-pixel .spg-sheet-turns::-webkit-scrollbar{width:5px}
.spg.spg-pixel .spg-sheet-turns::-webkit-scrollbar-thumb{background:#d9b98a;border-radius:9px}
.spg.spg-pixel .spg-turn{display:flex;align-items:flex-start;gap:5px;max-width:95%;margin:0}
.spg.spg-pixel .spg-turn-pig{align-self:flex-start}
.spg.spg-pixel .spg-turn-me{align-self:flex-end;flex-direction:row-reverse}
.spg.spg-pixel .spg-who{
  flex:0 0 auto;font-size:8px;font-weight:900;color:#7a3f1a;line-height:1.4;margin-top:2px;
  padding:1px 5px;border-radius:999px;background:rgba(160,120,70,.14);border:1px solid rgba(160,120,70,.24);white-space:nowrap}
.spg.spg-pixel .spg-turn-me .spg-who{color:#fff8ec;background:#b5651d;border-color:#8a4a12}
.spg.spg-pixel .spg-turn-txt{
  flex:0 1 auto;min-width:0;font-size:11.5px;line-height:1.55;color:#3a2817;word-break:break-word;
  padding:6px 8px;border-radius:9px 9px 9px 3px;background:#fffaf0;border:1px solid #e2cda6;
  box-shadow:0 1px 2px rgba(80,50,20,.12)}
.spg.spg-pixel .spg-turn-pig .spg-turn-txt{font-family:'KaiTi','STKaiti','Microsoft YaHei UI',serif;font-size:12px;color:#4a3520}
.spg.spg-pixel .spg-turn-me .spg-turn-txt{
  background:linear-gradient(180deg,#ffe9c2,#f8d59a);border-color:#d9b37a;border-radius:9px 9px 3px 9px;
  color:#3a2410;font-weight:700;box-shadow:0 1px 2px rgba(80,50,20,.14)}
.spg.spg-pixel .spg-thinking .spg-turn-txt{color:#a08a6a;letter-spacing:2px}
.spg.spg-pixel .spg-sleepy{align-self:center;font-size:11px;color:#8a6a3c;font-weight:900;letter-spacing:3px;padding:1px 0}
.spg.spg-pixel .spg-sheet-err{flex:0 0 auto;margin-top:4px;font-size:9.5px;font-weight:800;color:#b3342a;line-height:1.35}
.spg.spg-pixel .spg-sheet-hint{flex:0 0 auto;margin-top:4px;font-size:9px;line-height:1.4;color:#8a6a3c}
.spg.spg-pixel .spg-say{display:flex;align-items:center;gap:5px;flex:0 0 auto;margin-top:7px}
.spg.spg-pixel .spg-inp{
  flex:1 1 auto;min-width:0;height:32px;padding:0 9px;border-radius:8px;border:1.5px solid #c9a96b;
  background:#fffdf7;color:#3a2410;font-family:inherit;font-size:11px;outline:none;
  box-shadow:inset 0 1px 3px rgba(90,60,30,.12);box-sizing:border-box}
.spg.spg-pixel .spg-inp:focus{border-color:#b5651d;box-shadow:0 0 0 2px rgba(232,150,70,.2),inset 0 1px 3px rgba(90,60,30,.1)}
.spg.spg-pixel .spg-inp::placeholder{color:#b09a80}
.spg.spg-pixel .spg-send{
  flex:0 0 32px;width:32px;height:32px;border-radius:50%;border:1.5px solid #6b3a12;cursor:pointer;
  background:linear-gradient(180deg,#f6b565,#e07f26);color:#3a1c06;font-family:inherit;font-size:15px;font-weight:900;
  line-height:1;padding:0;box-shadow:inset 0 1px 0 rgba(255,244,220,.7),0 2px 0 #6b3a12}
.spg.spg-pixel .spg-send:hover:not(:disabled){filter:brightness(1.05)}
.spg.spg-pixel .spg-send:active:not(:disabled){transform:translateY(1px)}
.spg.spg-pixel .spg-send:disabled{opacity:.42;cursor:default;filter:saturate(.45);box-shadow:inset 0 1px 0 rgba(255,244,220,.3)}
.spg.spg-pixel .spg-closelink{
  flex:0 0 auto;background:none;border:0;padding:2px 3px;font-family:inherit;font-size:9px;font-weight:800;
  color:#8a6a3c;cursor:pointer;text-decoration:underline;white-space:nowrap}
.spg.spg-pixel .spg-closelink:hover{color:#a2531a}
.spg.spg-pixel .spg-sheet-end{display:flex;align-items:center;gap:7px;flex:0 0 auto;margin-top:7px;min-height:34px}
.spg.spg-pixel .spg-seal{
  display:inline-flex;align-items:center;justify-content:center;padding:2px 8px;border-radius:5px;
  border:1.5px solid #b3342a;color:#b3342a;font-family:'KaiTi','STKaiti',serif;font-size:11px;font-weight:900;
  letter-spacing:2px;transform:rotate(-4deg);background:rgba(255,244,228,.7);box-shadow:0 1px 0 rgba(0,0,0,.12)}
.spg.spg-pixel .spg-accept,
.spg.spg-pixel .spg-wake{
  height:28px;padding:0 12px;border-radius:7px;cursor:pointer;font-family:inherit;font-size:10.5px;font-weight:900;
  border:1.5px solid #6b3a12;color:#3a1c06;background:linear-gradient(180deg,#f6b565,#e07f26);
  box-shadow:inset 0 1px 0 rgba(255,244,220,.7),0 2px 0 #6b3a12}
.spg.spg-pixel .spg-accept{margin-left:auto}
.spg.spg-pixel .spg-wake{background:linear-gradient(180deg,#dfe9f2,#b9cfe0);border-color:#5a7186;color:#26394a;box-shadow:inset 0 1px 0 #fff,0 2px 0 #455a6b}
.spg.spg-pixel .spg-accept:hover,
.spg.spg-pixel .spg-wake:hover{filter:brightness(1.05)}

/* —— 日记：鲨猪的碎碎念（贴纸/胶带/涂鸦风；用户 2026-12-15：别矫情，有趣一点） —— */
.spg.spg-pixel .spg-diary-page{
  position:absolute;left:10px;right:10px;top:100px;bottom:10px;z-index:12;margin:0;padding:0;
  display:flex;flex-direction:column;min-height:0}
.spg.spg-pixel .spg-diary-top{
  flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 2px 7px;color:#ffecc8}
.spg.spg-pixel .spg-diary-kicker{
  display:inline-flex;align-items:center;gap:4px;font-family:'Microsoft YaHei UI','YouYuan','幼圆',sans-serif;
  font-size:16px;font-weight:900;letter-spacing:.8px;color:#fff2cc;text-shadow:1px 1px 0 #2a160a;white-space:nowrap}
.spg.spg-pixel .spg-diary-kicker-ico{font-size:17px;line-height:1;transform:rotate(-8deg);filter:drop-shadow(0 1px 1px rgba(0,0,0,.35))}
.spg.spg-pixel .spg-diary-meta{display:inline-flex;align-items:center;gap:4px;font-size:9px;font-weight:900;min-width:0;flex-wrap:nowrap}
.spg.spg-pixel .spg-diary-week{
  padding:2px 6px;border-radius:999px;background:#ffe08a;color:#5a3410;border:1px solid #8a5a22;
  line-height:1.2;box-shadow:0 1px 0 rgba(0,0,0,.25);white-space:nowrap}
.spg.spg-pixel .spg-diary-style{
  padding:2px 6px;border-radius:999px;background:#ffd3c2;color:#7a2f1a;border:1px solid #b56545;
  line-height:1.2;box-shadow:0 1px 0 rgba(0,0,0,.2);white-space:nowrap}
.spg.spg-pixel .spg-diary-count{
  padding:2px 6px;border-radius:999px;background:rgba(30,18,10,.5);border:1px solid rgba(255,220,170,.28);color:#ffefd2;
  line-height:1.2;letter-spacing:.1px;white-space:nowrap;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-diary-paper{
  position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;margin:0;
  padding:17px 16px 10px 18px;border:2px solid #5a3a1e;border-radius:14px;
  background:
    radial-gradient(rgba(205,160,90,.20) 1px,transparent 1.4px) 0 0/13px 13px,
    linear-gradient(180deg,#fffdf4,#fff7df 58%,#ffefc4);
  box-shadow:0 5px 0 rgba(60,38,16,.32),0 10px 22px rgba(10,6,2,.46),inset 0 1px 0 #fff;
  overflow:hidden;color:#3a2b1c}
/* 顶端彩色和纸胶带 + 右上角猪猪贴纸（伪元素不进入 textContent，空页契约仍是「纸上只有日期+箭头」） */
.spg.spg-pixel .spg-diary-paper:before{
  content:"";position:absolute;left:50%;top:-6px;width:64px;height:14px;margin-left:-32px;border-radius:2px;
  background:repeating-linear-gradient(90deg,#ffb35f 0 8px,#fff3d0 8px 12px,#7cc8f2 12px 20px,#fff3d0 20px 24px);
  box-shadow:0 1px 2px rgba(60,38,16,.25);transform:rotate(-2.4deg);pointer-events:none;z-index:3;opacity:.95}
.spg.spg-pixel .spg-diary-paper:after{
  content:"🐷";position:absolute;right:10px;top:7px;font-size:21px;line-height:1;transform:rotate(10deg);
  filter:drop-shadow(0 1px 1px rgba(0,0,0,.22));pointer-events:none;z-index:2;opacity:.95}
/* 日期做成撕页日历贴纸：真文字只有 12/01，『今日』是伪元素 */
.spg.spg-pixel .spg-diary-date{
  flex:0 0 auto;align-self:flex-start;display:inline-flex;flex-direction:column;align-items:flex-start;gap:0;
  margin:2px 0 2px 2px;padding:4px 11px 6px;border:2px solid #5a3a1e;border-radius:10px;
  background:linear-gradient(180deg,#ffe08a,#ffb84d);color:#4a2208;
  font-family:'Arial Rounded MT Bold','Microsoft YaHei UI','YouYuan',sans-serif;font-size:23px;font-weight:900;line-height:.98;letter-spacing:1.2px;
  box-shadow:0 2px 0 #5a3a1e,inset 0 1px 0 #fff3c4;transform:rotate(-2deg)}
.spg.spg-pixel .spg-diary-date:before{
  content:"今日";font-family:'Microsoft YaHei UI',sans-serif;font-size:8px;font-weight:900;letter-spacing:2.5px;line-height:1;color:#7a3f1a;margin-bottom:2px}
.spg.spg-pixel .spg-diary-writing{
  flex:0 0 auto;align-self:flex-start;display:inline-flex;align-items:center;gap:4px;margin-top:7px;padding:3px 9px;border-radius:999px;
  border:1.5px dashed #d9a44a;background:#fff3c4;color:#8a4a12;
  font-family:'Microsoft YaHei UI','YouYuan',sans-serif;font-size:11px;font-weight:900;letter-spacing:.4px}
.spg.spg-pixel .spg-diary-writing:before{content:"✏️";font-size:12px;line-height:1;animation:spgPenNib 1.1s ease-in-out infinite}
@keyframes spgPenNib{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-1px) rotate(-10deg)}}
.spg.spg-pixel .spg-diary-body{
  flex:1 1 auto;min-height:0;margin:8px 0 38px;padding:0 4px 0 0;overflow-y:auto;
  scrollbar-width:thin;scrollbar-color:#e0b864 transparent}
.spg.spg-pixel .spg-diary-body::-webkit-scrollbar{width:5px}
.spg.spg-pixel .spg-diary-body::-webkit-scrollbar-thumb{background:#e0b864;border-radius:9px}
.spg.spg-pixel .spg-diary-p{
  position:relative;margin:0 0 .78em;padding:0 2px 0 15px;
  font-family:'Microsoft YaHei UI','YouYuan','幼圆','SimSun',sans-serif;font-size:14px;line-height:1.82;color:#3a2b1c;
  letter-spacing:.1px;word-break:break-word}
.spg.spg-pixel .spg-diary-p:before{
  content:"▸";position:absolute;left:1px;top:0;color:#e8792b;font-size:11px;line-height:25.5px;font-weight:900}
.spg.spg-pixel .spg-diary-p:last-child{margin-bottom:0}
.spg.spg-pixel .spg-diary-body.spg-diary-fresh{animation:spgDiaryFade .2s ease-out both}
@keyframes spgDiaryFade{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}
/* 写完了的贴纸；空页不渲染（空页只有日期 + 箭头） */
.spg.spg-pixel .spg-diary-sign{
  position:absolute;left:50%;bottom:11px;transform:translateX(-50%) rotate(-3deg);z-index:2;
  padding:2px 9px;border-radius:8px;background:#fff3c4;border:1.5px dashed #d9a44a;color:#8a4a12;
  font-size:9px;font-weight:900;letter-spacing:.5px;white-space:nowrap;
  box-shadow:0 1px 0 rgba(60,38,16,.18);pointer-events:none}
/* 空页的摸鱼贴纸（纸外；不破坏纸上 textContent 的空页契约） */
.spg.spg-pixel .spg-diary-blanknote{
  position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-2.5deg);z-index:4;
  padding:10px 15px;border-radius:10px;background:linear-gradient(180deg,#fff7c9,#ffe9a1);border:2px dashed #b8893f;
  color:#5a3410;font-family:'Microsoft YaHei UI','YouYuan','幼圆',sans-serif;font-size:13px;font-weight:900;
  letter-spacing:.3px;white-space:nowrap;box-shadow:0 4px 10px rgba(60,38,16,.22);pointer-events:none}
.spg.spg-pixel .spg-diary-blanknote:before{
  content:"";position:absolute;left:50%;top:-7px;width:34px;height:10px;margin-left:-17px;border-radius:2px;
  background:repeating-linear-gradient(90deg,#ffb35f 0 6px,#fff3d0 6px 9px,#7cc8f2 9px 15px,#fff3d0 15px 18px);
  transform:rotate(-2deg);box-shadow:0 1px 2px rgba(60,38,16,.2)}
.spg.spg-pixel .spg-diary-arrow{
  position:absolute;bottom:8px;width:30px;height:30px;padding:0;z-index:3;display:flex;align-items:center;justify-content:center;
  border:2px solid #5a3a1e;border-radius:50%;background:linear-gradient(180deg,#ffe08a,#ffb84d);color:#4a2208;
  font-family:'Arial Rounded MT Bold',Georgia,serif;font-size:18px;font-weight:900;line-height:1;cursor:pointer;
  box-shadow:0 2px 0 #5a3a1e,inset 0 1px 0 #fff3c4;transition:filter .12s,transform .1s}
.spg.spg-pixel .spg-diary-arrow.prev{left:9px}
.spg.spg-pixel .spg-diary-arrow.next{right:9px}
.spg.spg-pixel .spg-diary-arrow:hover:not(:disabled){filter:brightness(1.05);transform:translateY(-1px)}
.spg.spg-pixel .spg-diary-arrow:active:not(:disabled){transform:translateY(0) scale(.96)}
.spg.spg-pixel .spg-diary-arrow:disabled{opacity:.32;cursor:default;box-shadow:0 1px 0 rgba(60,38,16,.25);filter:saturate(.5)}
.spg.spg-pixel .spg-diary-edge{
  position:absolute;top:0;bottom:0;width:22px;padding:0;border:0;z-index:1;background:transparent;cursor:pointer}
.spg.spg-pixel .spg-diary-edge.prev{left:0}
.spg.spg-pixel .spg-diary-edge.next{right:0}
.spg.spg-pixel .spg-diary-edge.prev:hover:not(:disabled){background:linear-gradient(90deg,rgba(150,110,60,.08),transparent)}
.spg.spg-pixel .spg-diary-edge.next:hover:not(:disabled){background:linear-gradient(270deg,rgba(150,110,60,.08),transparent)}
.spg.spg-pixel .spg-diary-edge:disabled{cursor:default}

@media (prefers-reduced-motion: reduce){
  .spg.spg-pixel .spg-chef .spg-chef-img,
  .spg.spg-pixel .spg-ambient i,
  .spg.spg-pixel .spg-scene .spg-ambient:before,
  .spg.spg-pixel .spg-scene .spg-ambient:after,
  .spg.spg-pixel .spg-wheelboard .spg-prize:before{animation:none!important}
  .spg.spg-pixel .spg-scene .spg-ambient i.stm{opacity:.35;transform:translateY(-10px) scale(1.15)}
  .spg.spg-pixel .spg-chef,.spg.spg-pixel .spg-chef .spg-chef-img{transition:none!important}
  .spg.spg-pixel .spg-diary-writing:before{animation:none!important}
  .spg.spg-pixel .spg-qnote,.spg.spg-pixel .spg-board-bar i{transition:none!important}
}
`;

    /** 注入食堂 V4 皮肤（页面只注入一次；必须晚于 PANEL_CSS 才能覆盖旧像素规则） */
    function ensureCanteenV4Css() {
      try {
        if (typeof document === 'undefined' || !document.head) return;
        if (document.getElementById('sharkpig-games-canteen-v4-css')) return;
        const el = document.createElement('style');
        el.id = 'sharkpig-games-canteen-v4-css';
        el.textContent = CANTEEN_V4_CSS;
        document.head.appendChild(el);
      } catch {
        /* ignore */
      }
    }
