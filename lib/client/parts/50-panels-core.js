
    function Panels() {
      const [st, setSt] = useState(null);
      const [which, setWhich] = useState(null);
      const [minutes, setMinutes] = useState(25);
      const [busy, setBusy] = useState(false);
      const [dragging, setDragging] = useState(false);
      const [selected, setSelected] = useState(null);
      const [showAll, setShowAll] = useState(false);
      // 奶蛙厨师样式（clay/ink/flat/chibi）：不设换装按钮、不写 localStorage。
      // 每次点开食堂随机固定一套，本次打开期间不变；关掉再开重新摇一次（避开上一次，免得连开两次都一样）。
      // 截图夹具可用 window.__spgChefStyle 强制。
      const [chefStyle, setChefStyle] = useState(() => {
        try {
          const forced = typeof window !== 'undefined' && window.__spgChefStyle;
          if (forced && CANTEEN_CHEF_STYLES.some((s) => s.id === forced)) return forced;
        } catch { /* ignore */ }
        return CANTEEN_CHEF_STYLES[Math.floor(Math.random() * CANTEEN_CHEF_STYLES.length)].id;
      });
      const chefFirstOpen = useRef(true);
      const chefLastStyle = useRef('');
      // 食堂内的页签：'scene'（默认，像素场景）/ 'quests'（委托布告栏）。
      // 只在食堂面板里生效；打开面板永远回到 scene，不能因为上次停在委托就改变默认形态。
      const [canteenTab, setCanteenTab] = useState('scene');
      // 出门态只有一个来源：secondLife.status === 'away'（食堂数值、顶部状态、奶蛙台词、委托页共用）。
      const awayNow = !!(st && st.secondLife && st.secondLife.status === 'away');
      // away 奶蛙台词每次打开页面抽一句；存在 state 里，后续轮询不会换句。
      const [awaySay] = useState(() => pickCanteenAwaySay());
      // 长本事那张纸条（dim === 'grow'）：展开的对话纸 + 本地对话状态。
      // 对话内容不落客户端存档，刷新后从 /state.quests 重建（只保留服务端的 done/claimed）。
      const [questOpen, setQuestOpen] = useState('');
      const [talk, setTalk] = useState(null);   // { id, turns:[{who,text}], thinking, closeReason, error, started }
      const [talkInput, setTalkInput] = useState('');
      const [talkDone, setTalkDone] = useState({});   // 本地已「收下」的 id：收起后立刻变已完成纸条
      const thinkTimer = useRef(0);
      // 截图辅助：?sel=xxx 时自动选中（仅调试用）
      useEffect(() => {
        try {
          const ww = window.__wantWheel;
          if (ww) { window.setTimeout(() => { try { setWheelOpen(true); } catch (e) {} }, 500); }
          if (window.__wantMenu) { window.setTimeout(() => { try { setShowAll(true); } catch (e) {} }, 500); }
          if (window.__forcePrize) { window.setTimeout(() => { try { window.__lastMeal = { ok: true, got: { key: window.__forcePrize, item: {} } }; setWheelOpen(true); setWheelMsg('领到 '); } catch (e) {} }, 600); }
          const w = window.__wantSel;
          if (w) { window.setTimeout(() => setSelected(w), 400); }
          // 截图夹具：?tab=quests|diary 直接落到子页（只调试用；正常打开仍默认食堂）
          if (window.__wantCanteenTab === 'quests' || window.__wantCanteenTab === 'diary') {
            const wt = window.__wantCanteenTab;
            window.setTimeout(() => { try { setCanteenTab(wt); } catch (e) {} }, 500);
          }
          // 验收/截图钩子：?spgPanel=travel|canteen|chat|settings 直接从本地面板打开，
          // 不写宿主 openAt（不会在用户的轮询里把面板弹出来）；只调试用。
          try {
            // 登录 token 跳转可能会洗掉 search；hash 会保留，所以两处都认（只验收钩子）。
            const hashParams = new URLSearchParams(String(window.location.hash || '').replace(/^#/, ''));
            const sp = hashParams.get('spgPanel') || new URLSearchParams(window.location.search || '').get('spgPanel');
            if (sp === 'travel' || sp === 'canteen' || sp === 'chat' || sp === 'settings') {
              window.setTimeout(() => { try { setWhich(sp); } catch (e) {} }, 450);
            }
          } catch { /* ignore */ }
        } catch { /* ignore */ }
      }, []);
      const [placing, setPlacing] = useState(false);

      // 换选中项时退出投放态（否则上次残留的 placing 会让"点牌子=直接投放"）
      // 注意：不能依赖 which——点「放桌上」会先把面板关掉（which=null），依赖 which 会让投放态被自己取消
      useEffect(() => { setPlacing(false); }, [selected]);

      // V7：进入旅行世界时，页面上的桌宠（自定义运行时）退场——世界里已经有一只鲨猪了，
      // 不能两只同框。关闭旅行面板/切到别的面板就恢复；只影响主页面，不动 runtime 自身渲染逻辑。
      useEffect(() => {
        const de = typeof document !== 'undefined' ? document.documentElement : null;
        if (!de) return undefined;
        try {
          if (which === 'travel') de.setAttribute('data-spg-travel-open', '1');
          else de.removeAttribute('data-spg-travel-open');
        } catch { /* ignore */ }
        return () => { try { de.removeAttribute('data-spg-travel-open'); } catch { /* ignore */ } };
      }, [which]);

      // ---------- 投放模式：不加任何覆盖层，只等下一次点击 ----------
      // （不新建全屏 div：用户明确不要遮罩；直接挂 window 捕获监听，点哪儿放哪儿）
      useEffect(() => {
        if (!placing || !selected) return;
        const item = st.catalog[selected];
        const prevCursor = document.body.style.cursor;
        document.body.style.cursor = 'crosshair';

        const doPlace = async (x0, y0) => {
          const x = Math.max(0.02, Math.min(0.98, x0 / window.innerWidth));
          const y = Math.max(0.02, Math.min(0.98, y0 / window.innerHeight));
          setPlacing(false);
          setWhich(null);
          let halfH = 0.12;
          let from = null;
          try {
            const el = (petElCache && petElCache.isConnected) ? petElCache : document.querySelector('.dsh-pet-root');
            if (el) {
              const rr = el.getBoundingClientRect();
              halfH = rr.height / 2 / window.innerHeight;
              from = {
                x: Math.max(0, Math.min(1, (rr.left + rr.width / 2) / window.innerWidth)),
                y: Math.max(0, Math.min(1, (rr.top + rr.height / 2) / window.innerHeight)),
              };
            }
          } catch { /* ignore */ }
          setFood({ emoji: item ? item.emoji : '🍽', pic: item ? foodPic(selected) : null, x: x0, y: y0, fading: false });
          const res = await act('/feed', { key: selected, mode: 'place', x, y, from, halfH });
          if (res && res.ok === false) {
            setFood(null);
            setToast(res.reason === 'away' ? '它出门了，回来再喂吧'
              : res.reason === 'pet-busy' ? '它正忙着专注，先暂停再喂吧'
                : res.reason === 'too-full' ? '它已经吃不下了' : '没喂成，等它闲下来再试');
            window.setTimeout(() => setToast(''), 3200);
            return;
          }
          setFood((f) => (f ? { ...f, fading: true } : null));
          window.setTimeout(() => setFood(null), 450);
        };

        const onDown = (e) => {
          // 点面板自己不投（否则取消/关闭按钮也被当成投放点）
          if (e.target && e.target.closest && e.target.closest('.spg')) return;
          e.preventDefault();
          e.stopPropagation();
          void doPlace(e.clientX, e.clientY);
        };
        const onKey = (e) => { if (e.key === 'Escape') setPlacing(false); };

        window.addEventListener('pointerdown', onDown, true);
        window.addEventListener('keydown', onKey, true);
        return () => {
          document.body.style.cursor = prevCursor;
          window.removeEventListener('pointerdown', onDown, true);
          window.removeEventListener('keydown', onKey, true);
        };
      }, [placing, selected]);

      const [food, setFood] = useState(null);
      // 直接喂的飞行食物：{ key, pic, t0, rect, fx }；null = 没有叠层
      const [fly, setFly] = useState(null);
      const flyRef = useRef(null);
      const [notice, setNotice] = useState('');
      const [wheelOpen, setWheelOpen] = useState(false);
      const [wheelRot, setWheelRot] = useState(0);
      const [wheelSpin, setWheelSpin] = useState(false);
      const [wheelMsg, setWheelMsg] = useState('');
      const [confirmAbandon, setConfirmAbandon] = useState(false);
      const [toast, setToast] = useState('');
      const [showGuide, setShowGuide] = useState(false);
      const [lastClaimKey, setLastClaimKey] = useState('');
      const [confirmLegend, setConfirmLegend] = useState(false);
      const [offline, setOffline] = useState(false);
      const [awayMin, setAwayMin] = useState(0);   // 离开超过 3 分钟后回来，给一条可操作的提示
      const [pinned, setPinned] = useState(() => {
        try { return window.localStorage.getItem('sharkpig-games:pinned') === '1'; } catch { return false; }
      });
      const [undoMs, setUndoMs] = useState(0);
      const [undoShow, setUndoShow] = useState(false);
      const [, setTick] = useState(0);
      const petRef = useRef(null);
      const closedAt = useRef(0);
      const lastOpenAt = useRef((() => {
        try {
          return Number(window.localStorage.getItem('sharkpig-games:last-open') || 0) || 0;
        } catch {
          return 0;
        }
      })());
      const prevPhase = useRef('');
      const lastSelfAt = useRef(0);
      const chimeRef = useRef(null);
      const minutesTouched = useRef(false);
      const whichRef = useRef(null);   // interval 里读最新面板状态
      const draggingRef = useRef(false);
      const pinnedRef = useRef(false);
      const stRef = useRef(null);
      const hiddenAtRef = useRef(0);
      const pollSkip = useRef(0);
      const offlineRef = useRef(false);
      const pollFail = useRef(0);
      const inflightRef = useRef({});
      const firstSync = useRef(false);
      const pageLoadedAt = useRef(Date.now()).current;
      const tickSkip = useRef(0);
      const lastLocalAt = useRef(0);
      const lastPullAt = useRef(0);
      const pokePull = useRef(null);
      const forcePull = useRef(null);   // 面板打开瞬间强刷（跳过 250ms 硬地板）
      const pokeUntil = useRef(0);   // 交互后 5 秒内保持 1s 轮询   // 点宠物时立刻拉一次，抵消降频带来的延迟
      const lastPosSent = useRef({ x: 0, y: 0, at: 0 });
      const mealTimer = useRef(null);
      const wheelInitN = useRef(0);
      useEffect(() => {
        ensurePanelCss();
        ensureCanteenV4Css();   // 食堂 V4 皮肤：独立 <style>，晚于 PANEL_CSS 注入，覆盖旧像素皮肤
        try {
          if (!window.localStorage.getItem('sharkpig-games:seen-guide')) setShowGuide(true);
        } catch {
          /* ignore */
        }
      }, []);

      // 离开食堂（切番茄钟/旅行/关面板）时合上图鉴，避免下次打开仍停在菜单上。
      useEffect(() => {
        if (which !== 'canteen') setShowAll(false);
      }, [which]);

      // 切到委托/日记时收起场景上的浮层（菜单/转盘），否则切回食堂会「自己又弹开」。
      useEffect(() => {
        if (canteenTab !== 'scene') {
          setShowAll(false);
          setWheelOpen(false);
          setWheelSpin(false);
          setWheelMsg('');
        }
      }, [canteenTab]);

      // 出门了：清掉只对“在家堂食”有意义的瞬时交互。转盘不关——出门也能继续转着囤食材。
      useEffect(() => {
        if (!awayNow) return;
        setPlacing(false);
        setSelected(null);
        setNotice('');
        setConfirmLegend(false);
        // 不调用 resetTalk：它定义在 which 分支之后，首屏 which=null 的 effect 会撞 TDZ。
        setQuestOpen('');
        setTalk(null);
        setTalkInput('');
        if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
      }, [awayNow]);

      // 对话纸里新增一句 / 出现思考态时，自动滚到最新一条；否则最新气泡会被输入栏挡在下面。
      useEffect(() => {
        if (!questOpen || !talk) return;
        const el = document.querySelector('.spg-sheet-turns');
        if (el) el.scrollTop = el.scrollHeight;
      }, [talk, questOpen]);

      // 每次点开食堂：随机固定一套奶蛙样式（本次打开不变；关掉再开重新摇，避开上一次）。
      // 截图夹具 window.__spgChefStyle 可强制；不再有换装按钮 / localStorage。
      useEffect(() => {
        if (which !== 'canteen') return;
        try {
          const forced = window.__spgChefStyle;
          if (forced && CANTEEN_CHEF_STYLES.some((s) => s.id === forced)) {
            chefLastStyle.current = forced;
            setChefStyle(forced);
            return;
          }
        } catch { /* ignore */ }
        if (chefFirstOpen.current) {
          chefFirstOpen.current = false;
          chefLastStyle.current = chefStyle;
          return;
        }
        const pool = CANTEEN_CHEF_STYLES.filter((s) => s.id !== chefLastStyle.current);
        const next = pool[Math.floor(Math.random() * pool.length)] || CANTEEN_CHEF_STYLES[0];
        chefLastStyle.current = next.id;
        setChefStyle(next.id);
        // 只随「是否在食堂」变化；chefStyle 用闭包读取当前套即可，不重复摇。
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [which]);

      useEffect(() => {
          // 只报"在不在"：visibilitychange 一次发一条，绝不每秒轮询。
          // /presence 是委托事件流唯一的 app.hide / app.open 来源（离席 ≥10 分钟由宿主记 awayGaps）。
          const postPresence = (payload) => {
            const body = JSON.stringify(payload);
            try {
              if (navigator.sendBeacon) {
                if (navigator.sendBeacon(API + '/presence', body)) return;
              }
            } catch { /* sendBeacon 不可用：退回 fetch */ }
            try {
              fetch(API + '/presence', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body,
                keepalive: true,
              }).catch(() => { /* 断网时静默 */ });
            } catch { /* ignore */ }
          };
          const onVis = () => {
            if (document.hidden) {
              hiddenAtRef.current = Date.now();
              postPresence({ hidden: true });
              return;
            }
            // hiddenAt 为 0（首屏可见 / 刷新后没经历过 hidden）时绝不能算 away：
            // Date.now() - 0 是 1.7e12 毫秒，写进 awayGaps 就是「三千万分钟」的脏数据。
            const hiddenAt = Number(hiddenAtRef.current) || 0;
            hiddenAtRef.current = 0;
            const away = hiddenAt > 0 ? Date.now() - hiddenAt : 0;
            // 只在真的从 hidden 回来时才报 awayMs，其余只报「我还在」
            postPresence(hiddenAt > 0 ? { hidden: false, awayMs: away } : { hidden: false });
            // 离开超过 3 分钟且正在专注：不擅自暂停（切标签查资料很常见），
            // 只在面板里给一条提示 + 一键暂停，把决定权交回用户
            if (hiddenAt > 0 && away > 180000 && stRef.current && stRef.current.phase === 'focus') {
              setAwayMin(Math.round(away / 60000));
            }
          };
          document.addEventListener('visibilitychange', onVis);
          return () => document.removeEventListener('visibilitychange', onVis);
        }, []);

      // 面板关掉/离开食堂时回到默认页签，并清掉展开的对话与思考定时器。
      // 依赖只看 which：切页签（canteenTab）时不能把正在聊的对话清掉。
      useEffect(() => {
        if (which === 'canteen') return;
        setCanteenTab('scene');
        setQuestOpen('');
        setTalk(null);
        setTalkInput('');
        if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
      }, [which]);

      useEffect(() => () => {
        if (thinkTimer.current) window.clearTimeout(thinkTimer.current);
      }, []);

      useEffect(() => {
          if (!which) return undefined;
          const panelOutside = (e) => {
            const tgt = e.target;
            if (!tgt || !tgt.closest) return;
            if (tgt.closest('.spg') || tgt.closest('.dsh-pet-root')) return;
            if (pinnedRef.current) return;   // 钉住时点外面不关
            close();
          };
          document.addEventListener('mousedown', panelOutside, true);
          return () => document.removeEventListener('mousedown', panelOutside, true);
        }, [which]);

      useEffect(() => {
        let alive = true;
        let pullSeq = 0, appliedSeq = 0;
        const pull = async () => {
          // 分档降频：面板开着 1s；关着 800ms（菜单点击后最多 1 拍就能开面板，SPEC-A3）；页面在后台 10s
          const nowQ = Date.now();
          const hot = Date.now() < pokeUntil.current;
          const gap = document.hidden ? 10000 : (whichRef.current || hot ? 1000 : 800);
          if (nowQ - lastPullAt.current < gap - 60) return;
          lastPullAt.current = nowQ;
          const seq = ++pullSeq;
          try {
            const r = await fetch(API + '/state', { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined });
            if (!r.ok) throw new Error('http ' + r.status);   // 交给 catch 计数；原来直接 return，失败被静默吞掉
            const j = await r.json();
            if (!alive || seq < appliedSeq) return;
            appliedSeq = seq;
            pollFail.current = 0;
            if (offlineRef.current) { offlineRef.current = false; setOffline(false); }
            // 本地操作后的 1.2s 内忽略轮询快照，避免旧数据把面板打回去
            stRef.current = j;                                 // 面板关着也更新：点击拦截依赖它判断强制状态
            try { window.__spgPhysicsOn = !(j && j.settings && j.settings.physics === false); } catch { /* ignore */ }
            try { window.__spgClickSoundOn = !(j && j.settings && j.settings.clickSound === false); } catch { /* ignore */ }
          // 角色档案来自宿主（换角色包时这里自动跟着变，前端不再写死名字）
          if (j && j.character && j.character.name) PET_NAME = String(j.character.name);
          if (j && j.character) window.__spgChar = j.character;
        try {
          const mf = j && j.canteen && j.canteen.mood;
          window.__spgForcedMemo = mf && mf.forced ? { at: Date.now(), code: mf.code } : null;
        } catch { /* ignore */ }
        if (Date.now() - lastLocalAt.current > 1200) setSt(j);
            // 首次同步：如果接管到一轮"进行中"的专注，明确告诉用户已恢复
            if (!firstSync.current) {
              firstSync.current = true;
              if (j.phase === 'focus' || j.phase === 'paused') {
                setToast('接上了刚才那轮，还剩 ' + Math.max(1, Math.ceil((j.phase === 'paused' ? j.remainMs : Math.max(0, j.endsAt - Date.now())) / 60000)) + ' 分钟');
                window.setTimeout(() => setToast(''), 4200);
              }
              if (j.lastExpired && j.lastExpired.at > pageLoadedAt) {
                setToast('刚才那轮隔太久了，这次不算奖励');
                window.setTimeout(() => setToast(''), 5000);
              }
            }
            // 只在用户没动过步进器时用服务端值初始化，否则 1s 轮询会把用户的选择打回去。
            // 下限钉死 25 分：settings.focusSec 可能被一次短测试轮（比如 60s）写脏，
            // 直接 round 会显示成「1 分」——2026-11-28 用户报的就是这个。
            if (!minutesTouched.current && j.settings && j.settings.focusSec) {
              setMinutes(Math.max(25, Math.min(120, Math.round(Number(j.settings.focusSec) / 60) || 25)));
            }
            if (prevPhase.current === 'focus' && j.phase === 'break') {
              try {
                if (!chimeRef.current) chimeRef.current = createChime();
                if (stRef.current && stRef.current.settings && stRef.current.settings.sound) chimeRef.current.play();
              } catch {
              // 休息结束也响一声，去接水的人不会错过下一轮
                /* ignore */
              }
              // 本轮奖励：面板里的「奖励卡」已删（2026-11-28 面板瘦身），这里用一次性 toast 兜底。
              // 必须在客户端提示：宠物的那句气泡会被勿扰(dnd)整个拦掉，那时就完全看不到拿到了什么。
              const lr = j.lastReward;
              if (lr && lr.item && lr.at && Date.now() - lr.at < 8000) {
                setToast('本轮奖励：' + (lr.item.emoji || '🍽') + ' ' + (lr.item.name || lr.key || ''));
                dbgEvent('toast', { kind: 'reward', text: (lr.item.name || lr.key || '') });
                window.setTimeout(() => setToast(''), 5000);
              }
            }
              if (prevPhase.current === 'break' && j.phase === 'idle') {
                try {
                  if (!chimeRef.current) chimeRef.current = createChime();
                  if (stRef.current && stRef.current.settings && stRef.current.settings.sound) chimeRef.current.play();
                } catch { /* ignore */ }
              }
            prevPhase.current = j.phase;
            // 每秒把宠物的真实位置报给宿主（它自己走动会偏离内部坐标，只有页面知道真实值）
            try {
              // 与面板一致：优先缓存/最后交互的那只，再按名字，最后才第一个
              const hitEl = document.querySelector('.dsh-pet-hit[aria-label="' + PET_NAME + '"]');
              const el = (petElCache && petElCache.isConnected) ? petElCache : (hitEl ? hitEl.closest('.dsh-pet-root') : (lastPetRoot && lastPetRoot.isConnected ? lastPetRoot : document.querySelector('.dsh-pet-root')));
            } catch {
              /* ignore */
            }
            if (j.selftestAt && j.selftestAt !== lastSelfAt.current) {
              lastSelfAt.current = j.selftestAt;
              void runSelfTest();
            }
            if (j.openAt && j.openAt !== lastOpenAt.current) {
            try { window.localStorage.setItem('sharkpig-games:lastseen', String(Date.now())); } catch { /* ignore */ }
              lastOpenAt.current = j.openAt;
              try {
                window.localStorage.setItem('sharkpig-games:last-open', String(j.openAt));
              } catch {
                /* ignore */
              }
            if (j.openPanel !== 'canteen' && j.openPanel !== 'travel') { try { window.localStorage.setItem('sharkpig-games:used-pomo', '1'); } catch { /* ignore */ } }
              if (j.openAt > closedAt.current) {
                const open = j.openPanel === 'canteen' || j.openPanel === 'chat' || j.openPanel === 'settings' || j.openPanel === 'travel'
                  ? j.openPanel : 'pomodoro';
                setWhich(open);
              }
            }
          } catch {
            if (!alive || seq < appliedSeq) return;
            pollFail.current = (pollFail.current || 0) + 1;
            // 连续 3 次拉不到状态：多半是宿主/宠物端断了，给用户一个明确说法
            if (pollFail.current >= 3 && !offlineRef.current) { offlineRef.current = true; setOffline(true); }
            /* 宿主未就绪 */
          }
        };
        void pull();
        const id = window.setInterval(pull, 1000);
        // 点宠物/面板时立刻拉一次：降频后点开右键菜单最多等 2.5 秒，这里补上即时性
        pokePull.current = () => {
          if (Date.now() - lastPullAt.current < 250) return;   // 硬地板：再密也不超过 4 次/秒
          lastPullAt.current = 0;
          void pull();
        };
        // 面板刚打开时强刷一次：新面板不能拿上一拍的旧快照（否则按钮 disabled 判成不可点）
        forcePull.current = () => { lastPullAt.current = 0; return pull(); };
        const onPoke = (e) => {
          const root = e.target && e.target.closest ? e.target.closest('.dsh-pet-root') : null;
          const el = e.target && e.target.closest ? e.target.closest('.dsh-pet-root, .spg') : null;
          if (el && pokePull.current) pokePull.current();
        };
        // 挂 window 捕获阶段：比 document/元素上的监听更早，确保抢在 dsh-pet 前面
        // 只要"按下/右键"这两个时刻的即时刷新；pointermove(60Hz) 之类会打爆请求量。
        // 原来 window 和 document 各挂一遍 = 每次单击 ×2，这里只挂 window。
        const POKE_EVENTS = ['pointerdown', 'contextmenu'];
        for (const ev of POKE_EVENTS) window.addEventListener(ev, onPoke, true);
        // 长轮询：菜单里点「猪猪食堂 / 番茄钟」时立刻打开面板，不再等 1 秒轮询
    const waitOpen = async () => {
      let backoff = 400;
      while (alive) {
        try {
          const r = await fetch(API + '/wait-open?since=' + (lastOpenAt.current || 0), { cache: 'no-store' });
          if (!r.ok) throw new Error('wait-open ' + r.status);
          const j = await r.json();
          backoff = 400;
          // 确认的打开事件不能被普通点击的 250ms 节流吞掉。取到该版本再续接长轮询。
          if (!alive) return;
          if (j && j.openAt && j.openAt !== lastOpenAt.current && forcePull.current) {
            await forcePull.current();
            if (lastOpenAt.current === j.openAt) continue;
          }
        } catch {
          // 旧版宿主没有这个接口 / 网络抖动：退避，靠 1 秒轮询兜底
          backoff = Math.min(1500, backoff + 300);
        }
        await new Promise((res) => setTimeout(res, backoff));
      }
    };
    void waitOpen();
    // 拖拽（dsh-pet 自己的"悬空"动画）会绕过锁把姿态顶掉：松手后立刻让宿主把姿态重新按上
    // 拖拽（dsh-pet 自己的「悬空」动画）会绕过锁顶掉姿态：只有真的拖动过，松手后才让宿主重新按上
    // 只有按下后移动超过阈值才算「拖拽」（单击不触发 resync；白盒 BUG-13）
    let dragMoved = false;
    let dragFrom = null;
    const onDragDown = (e) => {
      const el = e.target && e.target.closest ? e.target.closest('.dsh-pet-root') : null;
      if (!el) return;
      dragMoved = false;
      dragFrom = { x: e.clientX, y: e.clientY };
      window.addEventListener('pointermove', onDragMove, true);
    };
    const onDragMove = (e) => {
      if (!dragFrom) return;
      if (Math.abs(e.clientX - dragFrom.x) + Math.abs(e.clientY - dragFrom.y) > 6) dragMoved = true;
    };
    const onDrop = () => {
      window.removeEventListener('pointermove', onDragMove, true);
      dragFrom = null;
      if (!dragMoved) return;   // 单击不算拖拽
      dragMoved = false;
      window.setTimeout(() => {
        fetch(API + '/mood/resync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
          .catch(() => {});
      }, 260);
    };
    document.addEventListener('pointerdown', onDragDown, true);
    document.addEventListener('pointerup', onDrop, true);
        return () => {
          document.removeEventListener('pointerup', onDrop, true);
          window.removeEventListener('pointermove', onDragMove, true);
          document.removeEventListener('pointerdown', onDragDown, true);
          document.removeEventListener('pointerup', onDrop, true);
          window.removeEventListener('pointermove', onDragMove, true);
          alive = false;
          for (const ev of POKE_EVENTS) {
        window.removeEventListener(ev, onPoke, true);
        document.removeEventListener(ev, onPoke, true);
      }
          window.clearInterval(id);
        };
      }, []);

      useEffect(() => {
        const id = window.setInterval(() => {
          // 页面在后台、或面板关着且没有倒计时时，不必 4 次/秒重算位置（省大量强制布局）
          const st0 = stRef.current;
          const needFast = !document.hidden && (whichRef.current || (st0 && st0.phase !== 'idle'));
          if (!needFast) {
            tickSkip.current = (tickSkip.current + 1) % 4;
            if (tickSkip.current !== 0) return;
          }
          petRef.current = findPetRect();
          setTick((n) => n + 1);
        }, 250);
        return () => window.clearInterval(id);
      }, []);

      useEffect(() => {
        let start = null;
        const petRoot = () => {
          try {
            // aria-label 在 .dsh-pet-hit 上：先按名字找，再退回缓存/第一个
            const hit2 = document.querySelector('.dsh-pet-hit[aria-label="' + PET_NAME + '"]');
            if (hit2 && hit2.closest) return hit2.closest('.dsh-pet-root');
            if (petElCache && petElCache.isConnected) return petElCache;
            return document.querySelector('.dsh-pet-root');
          } catch {
            return null;
          }
        };
        const down = (e) => {
          const root = petRoot();
          if (!root || !root.contains(e.target)) return;
          start = { x: e.clientX, y: e.clientY };
        };
        const move = (e) => {
          if (!start) return;
          if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) setDragging(true);
        };
        const up = () => {
          start = null;
          setDragging(false);
        };
        window.addEventListener('pointerdown', down, true);
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', up, true);
        window.addEventListener('pointercancel', up, true);
        return () => {
          window.removeEventListener('pointerdown', down, true);
          window.removeEventListener('pointermove', move, true);
          window.removeEventListener('pointerup', up, true);
          window.removeEventListener('pointercancel', up, true);
        };
      }, []);

      useEffect(() => {
        // 输入框有焦点时，面板自己的快捷键统统让路：Esc 只清输入框的候选/不关面板，
        // Ctrl+Alt+P 也不该在打字时把面板切成番茄钟。输入框本身还会 stopPropagation，
        // 这里再按 activeElement 兜一层，防止别的路径漏事件。
        const typingInPanel = () => {
          try {
            const a = document.activeElement;
            return !!(a && a.closest && a.closest('.spg input, .spg textarea'));
          } catch {
            return false;
          }
        };
        const onKey = (e) => {
          if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || typingInPanel()) return;
          // 投递后按钮会失焦。此时让旅行的顶层浮窗消费 Esc，不能同时关掉外层。
          if (whichRef.current === 'travel' && document.querySelector('[data-v5-shell-scene][data-v5-open]')) return;
          if (placing) setPlacing(false);
          else if (whichRef.current) close();
        };
        // Ctrl+Alt+P：键盘用户的唯一入口。没开面板就开面板；开着就按相位 开始/暂停/继续
        const onHotkey = (e) => {
          if (!(e.ctrlKey && e.altKey && (e.key === 'p' || e.key === 'P'))) return;
          if (typingInPanel()) return;
          e.preventDefault();
          const cur = stRef.current;
          if (!whichRef.current) {
            setWhich('pomodoro');
            return;
          }
          const phase = cur && cur.phase;
          if (phase === 'focus') void act('/pause');
          else if (phase === 'paused') void act('/resume');
          else if (phase === 'idle') void act('/start', { focusSec: (parseInt(String(minutes), 10) || 25) * 60 });
          else if (phase === 'break') setToast('休息中，等这轮结束再开');
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('keydown', onHotkey);
        return () => {
          window.removeEventListener('keydown', onKey);
          window.removeEventListener('keydown', onHotkey);
        };
      }, [placing, minutes]);

      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

      /** 自测 v2：每 100ms 抓"用户看到的画面"（视频缩略图 + 矩形 + 视频源切换） */
      const runSelfTest = async () => {
        const out = { at: Date.now(), samples: [], events: [], feed: null };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const petRoot = () => {
          try {
            return document.querySelector('.dsh-pet-root');
          } catch {
            return null;
          }
        };
        const frontVideo = () => {
          const root = petRoot();
          if (!root) return null;
          const vids = root.querySelectorAll('video.dsh-pet-video');
          for (const v of vids) if (v.classList.contains('is-front')) return v;
          return vids[0] ?? null;
        };
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        const snap = (t0) => {
          const n = Date.now();
          const root = petRoot();
          const v = frontVideo();
          const r = root ? root.getBoundingClientRect() : null;
          let thumb = '';
          const wantThumb = (window.__selfSample = (window.__selfSample || 0) + 1) % 5 === 1;
          try {
            if (wantThumb && v && v.readyState >= 2 && v.videoWidth > 0) {
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              thumb = canvas.toDataURL('image/jpeg', 0.7);
            }
          } catch {
            /* 跨域/未就绪 */
          }
          return {
            t: n - t0,
            x: r ? Math.round(r.left) : -1,
            y: r ? Math.round(r.top) : -1,
            src: v ? String(v.currentSrc || v.src || '').slice(-24) : '',
            vtime: v ? Math.round((v.currentTime || 0) * 1000) : -1,
            thumb,
          };
        };

        const root = petRoot();
        if (!root) {
          out.error = 'no-pet-root';
        } else {
          const t0 = Date.now();
          const before = root.getBoundingClientRect();
          const TX = before.left < window.innerWidth / 2 ? 0.85 : 0.15;
          const TY = before.top < window.innerHeight / 2 ? 0.8 : 0.2;
          out.target = { TX, TY, from: [Math.round(before.left), Math.round(before.top)], vw: window.innerWidth, vh: window.innerHeight };

          // 采样跑 9 秒；第 400ms 时才真正触发投喂，观察"投放前 / 移动中 / 到达后"三段
          for (let i = 0; i < 90; i++) {
            if (i === 4) {
              // 记录食物图标出现（我们自己的 DOM 节点）
              try {
                fetch(API + '/feed', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
                  // 自测绝不能吃用户的库存：dryRun 让宿主只做数学校验
                  body: JSON.stringify({ key: 'snack.chips', mode: 'place', x: TX, y: TY, dryRun: true }),
                })
                  .then((x) => x.json())
                  .then((j) => {
                    out.feed = { ok: j.ok, reason: j.reason ?? null, at: Date.now() - t0 };
                  })
                  .catch((e) => {
                    out.feed = { ok: false, reason: String(e) };
                  });
              } catch (err) {
                out.feed = { ok: false, reason: String(err) };
              }
            }
            const s = snap(t0);
            const prev = out.samples[out.samples.length - 1];
            if (prev && s.src !== prev.src) out.events.push({ t: s.t, kind: 'src-change', from: prev.src, to: s.src });
            out.samples.push(s);
            await sleep(100);
          }
          // ---------- C. 动画探针：直接播滑行/待机，各抓 2 帧 ----------
          try {
            const grab = async () => {
              await sleep(2200); // 跳过两段动画共同的"正面站着"开头
              const v = frontVideo();
              if (!v || v.readyState < 2) return '';
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              return canvas.toDataURL('image/jpeg', 0.7);
            };
            out.animProbe = {};
            // 自检探针：路由/角色名/宠物 id 全部来自宿主下发的角色档案，别写死
            const CHAR = window.__spgChar || { route: '/dsh-pet-7340', name: '鲨猪' };
            const probePet = (window.__spgChar && window.__spgChar.petId) || 'sharkpig1';
            const petApi = CHAR.route + '/anim?pet=' + encodeURIComponent(probePet) + '&surface=web';
            const slideUrl = new URL(CHAR.route + '/thumb/' + encodeURIComponent(CHAR.name) + '/' + encodeURIComponent('移动-滑行') + '.webm', location.origin).href;
            await fetch(petApi, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ url: slideUrl }),
            });
            out.animProbe.slide = [await grab(), (await sleep(500), await grab())];
            await fetch(petApi, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ name: '待机' }),
            });
            out.animProbe.idle = [await grab(), (await sleep(500), await grab())];
          } catch (err) {
            out.animProbe = { error: String(err) };
          }

          // 位置汇总
          let maxJump = 0;
          let moved = 0;
          for (let i = 1; i < out.samples.length; i++) {
            const dx = out.samples[i].x - out.samples[i - 1].x;
            const dy = out.samples[i].y - out.samples[i - 1].y;
            const d = Math.hypot(dx, dy);
            if (d > maxJump) maxJump = d;
            moved += d;
          }
          out.summary = { moved: Math.round(moved), maxJump: Math.round(maxJump), count: out.samples.length };
        }

        // ---------- D. 面板探针（食堂开着时统计 DOM） ----------
        try {
          await sleep(300);
          const panel = document.querySelector('.spg');
          if (panel) {
            const slots = panel.querySelectorAll('.spg-slot');
            const emptySlots = panel.querySelectorAll('.spg-slot.empty');
            const btns = panel.querySelectorAll('.spg-btn');
            const nameEl = panel.querySelector('.spg-name');
            const dial = panel.querySelector('.spg-dial');
            const rect = panel.getBoundingClientRect();
            out.panel = {
              width: Math.round(rect.width),
              height: Math.round(rect.height),
              slots: slots.length,
              emptySlots: emptySlots.length,
              buttons: btns.length,
              name: nameEl ? nameEl.textContent : null,
              dial: !!dial,
              imgs: panel.querySelectorAll('img').length,
              brokenImgs: [...panel.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth === 0).length,
            };
          } else {
            out.panel = { present: false };
          }
        } catch (err) {
          out.panel = { error: String(err) };
        }

        try {
          await fetch(API + '/selftest', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },   // 缺这个头会 403，样本全丢
            body: JSON.stringify(out),
          });
        } catch {
          /* ignore */
        }
      };

      const act = async (path, body) => {
        // 同一路径在飞行中就不再发第二次：连点/两个面板同时点都不会打架
        if (inflightRef.current[path]) return { ok: false, reason: 'inflight' };   // 明确失败，调用方不会误判成功
        inflightRef.current[path] = true;
        try {
          if (!chimeRef.current) chimeRef.current = createChime();
          chimeRef.current.unlock();
        } catch {
          /* ignore */
        }
        // 拆包后的补写在后台进行，不占用其他面板的按钮。
        const background = path === '/life/voice';
        if (!background) setBusy(true);
        try {
          const r = await fetch(API + path, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body || {}),
          });
          const j = await r.json();
          // 错误响应只有 { ok:false, reason }；不能拿它替换整个 st（会让面板读不到 phase 直接崩）。
          if (j && j.phase) {
            lastLocalAt.current = Date.now();
            setSt(j);
          }
          return j;
        } catch {
          return null;
        } finally {
          inflightRef.current[path] = false;
          if (!background) setBusy(false);
        }
      };

      // ---------- 直接喂：食物落进嘴里（叠层，只碰 DOM，不碰视频） ----------
      // 时间轴来自宿主 /state 的 feedFx（素材时间，秒）；t 优先取宠物的真实播放进度
      // （dsh-pet 的客户端服务 petApi7340.progress），拿不到才退回墙钟。
      // 新运行时没有旧 `.dsh-pet-root`：向挂载层要 640×360 源帧语义的屏幕 rect；旧路径仍退回 findPetRect。
      const findFlyRect = () => {
        try {
          const getter = window.__spgRuntimePetRect;
          if (typeof getter === 'function') {
            const rr = getter();
            if (rr && rr.w >= 8 && rr.h >= 8) return rr;
          }
        } catch { /* ignore */ }
        return findPetRect();
      };

      const paintFly = (node, t, rect, fx) => {
        if (!node || !rect || !rect.w || !rect.h) return;
        const mx = rect.left + fx.mouth.u * rect.w;
        const my = rect.top + fx.mouth.v * rect.h;
        // 用户 2026-12-17：从更高处掉下来。起点放到视口顶部约 10%（不再只离嘴 120–240px），
        // 至少比嘴高 60px；宠物贴顶时从 12px 上方进入。t=appearSec 时先出现在高处，再落向嘴心。
        const vh = Math.max(200, Number(window.innerHeight) || 800);
        const topY = Math.max(12, Math.min(vh * 0.10, my - 60));
        const dist = Math.max(60, my - topY);
        const p = Math.max(0, Math.min(1, (t - fx.fallStartSec) / Math.max(0.001, fx.fallSec)));
        const ease = p * p * (3 - 2 * p);
        const k = Math.max(0, Math.min(1, (t - fx.suckStartSec) / Math.max(0.001, fx.suckSec)));
        const size = Math.max(32, Math.min(64, rect.w * 0.105));
        node.style.width = size + 'px';
        node.style.height = size + 'px';
        node.style.opacity = t < fx.appearSec ? '0' : String(1 - k);
        node.style.transform =
          'translate(' + mx + 'px,' + (my - dist * (1 - ease) + 6 * k) + 'px)' +
          ' translate(-50%,-50%) scale(' + (1 - 0.7 * k) + ')';
      };

      const startFly = (key) => {
        const fx = st && st.feedFx;
        const rect = findFlyRect();
        if (!fx || !fx.clip || !rect || !key) {
          dbgEvent('fly.skip', { key: key || null, hasFx: !!(fx && fx.clip), hasRect: !!rect });
          return;
        }
        dbgEvent('fly.start', { key, x: Math.round(rect.left), y: Math.round(rect.top), w: rect.w, h: rect.h });
        // 告诉新运行时：这次直接喂由 body 上的 .spg-fly 负责（可以飞出 canvas，从更高处落）；
        // 运行时别再用 canvas 内的 directFoodOverlay 画第二份（旧宿主无此 flag 时仍保留兜底）。
        try { window.__spgDomFly = true; } catch { /* ignore */ }
        setFly({ key, pic: foodPic(key), t0: performance.now(), rect, fx });
      };

      useEffect(() => {
        if (!fly) return;
        // 连续喂多次时旧 fly 的 cleanup 会先清 flag；新 effect 必须把它重新立起来。
        try { window.__spgDomFly = true; } catch { /* ignore */ }
        const fx = fly.fx;
        let raf = 0;
        const step = () => {
          // 纯墙钟驱动：从点击那一刻算起。
          // 不用 petApi7340.progress().currentTime —— 实测它会随视频换源/缓冲跳变（5.12s 直接跳终态），
          // 而素材的张口窗口有 0.5~3.4s 这么宽，墙钟的 ±0.3s 完全够用。
          const t = (performance.now() - fly.t0) / 1000;
          paintFly(flyRef.current, t, findFlyRect() || fly.rect, fx);
          if (t < fx.endSec) raf = requestAnimationFrame(step);
          else {
            dbgEvent('fly.end', { key: fly.key, t: Math.round(t * 100) / 100, hadNode: !!flyRef.current });
            setFly(null);
          }
        };
        raf = requestAnimationFrame(step);
        // 兜底：标签页切到后台时 Chrome 会暂停 rAF，1.5 秒的叠层会一直挂在桌面上。
        // 到点无论 rAF 有没有跑完都收掉（正常路径在 endSec 就 setFly(null)，这个 timer 会被 cleanup 清掉）。
        const failSafeMs = Math.max(1200, Math.round((Number(fx.endSec) || 3.5) * 1000) + 600);
        const failSafe = window.setTimeout(() => {
          dbgEvent('fly.failsafe', { key: fly.key, ms: failSafeMs });
          setFly(null);
        }, failSafeMs);
        return () => {
          cancelAnimationFrame(raf);
          window.clearTimeout(failSafe);
          try { window.__spgDomFly = false; } catch { /* ignore */ }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在一次飞行开始时起循环
      }, [fly]);

      const spinWheel = async () => {
        if (wheelSpin) return;
        setWheelMsg('');
        setWheelSpin(true);
      // 先空转一圈：慢网时盘也不会僵住
      setWheelRot((r) => r + 360);
        try {
          const r = await fetch(API + '/meal', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({}),
          });
          const data = await r.json();
          if (!data.ok) {
            setWheelSpin(false);
            setWheelMsg(
              data.reason === 'no-token'
                ? '饭票用完了，等下一次发放'
                : data.reason === 'empty-pool'
                  ? '奖池空了'
                  : '等一会儿再来',
            );
            return;
          }
          window.__lastMeal = data;   // 调试用：记录最近一次 /meal 响应
        const items = (data.canteen && data.canteen.meal && data.canteen.meal.wheel) || [];
          const seg = 360 / Math.max(1, items.length);
          const idx = Number(data.index) || 0;
          // 终点（对 360 取模）严格等于 -(idx*seg + seg/2)，从当前角度加 5 圈以上，逐轮不累积误差
          const mid = idx * seg + seg / 2;
          const target = ((360 - mid) % 360 + 360) % 360;
          const curMod = ((wheelRot % 360) + 360) % 360;
          const delta = 360 * 5 + (((target - curMod) % 360) + 360) % 360;
          setWheelRot(wheelRot + delta);
          if (mealTimer.current) clearTimeout(mealTimer.current);
          mealTimer.current = setTimeout(() => {
            mealTimer.current = null;
            setWheelSpin(false);
            lastLocalAt.current = Date.now();
            setSt(data);
            __lastPrizeKey = data.got.key;
        setLastClaimKey(data.got.key);
            setWheelMsg((data.ate ? '领到并吃掉了 ' : '领到 ') + data.got.item.emoji + ' ' + data.got.item.name);
          }, 2600);   // 1.8s 动画 + 0.8s 停留：让人看清中奖扇区停在上方
        } catch {
          setWheelSpin(false);
          setWheelMsg('没转成，再来一次');
        }
      };

      // 首次拿到转盘食材时，把盘面转到“扇区中线朝上”的静止姿态（指针不压分隔线）
      useEffect(() => {
        const items = st && st.canteen && st.canteen.meal ? st.canteen.meal.wheel : null;
        const nn = items && items.length ? items.length : 0;
        if (!nn || wheelInitN.current === nn) return;
        wheelInitN.current = nn;
        setWheelRot(360 - 360 / nn / 2);
      }, [st]);

      useEffect(() => {
        whichRef.current = which;
      }, [which]);

      // 面板一打开立刻强刷一次 /state：否则新面板要等下一拍，拿着旧快照把按钮判成不可点
      useEffect(() => {
        if (!which) return;
        if (forcePull.current) forcePull.current();
      }, [which]);

      useEffect(() => {
        draggingRef.current = dragging;
      }, [dragging]);

      // 打开后把焦点移进面板：否则 Tab 要穿过整个 DSH 界面才能到按钮
      useEffect(() => {
        if (!which) return;
        const id = window.setTimeout(() => {
          const el = document.querySelector('.spg .spg-primary, .spg button');
          if (el && el.focus) el.focus();
        }, 60);
        return () => window.clearTimeout(id);
      }, [which]);

      const close = () => {
      if (mealTimer.current) { clearTimeout(mealTimer.current); mealTimer.current = null; }   // 别让过期的"领到…"留到下次打开
        closedAt.current = Date.now();
        setWhich(null);
        setWheelOpen(false);
        setWheelSpin(false);
        setWheelMsg('');
        setNotice('');
        setSelected(null);
        // 下次打开必须回到像素食堂；对话纸/思考定时器也一并收掉
        setCanteenTab('scene');
        setQuestOpen('');
        setTalk(null);
        setTalkInput('');
        if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
      };

      if (dragging) return null;
      if (!st) return null;
      // 宠物不在画面上时，用右下角的"虚拟锚点"继续渲染完整面板：
      // 否则点胶囊只会 setWhich，仍落回 !pet 分支，暂停/放弃永远打不开
      let pet = petRef.current;
      // 新运行时没有旧 dsh-pet 的 .dsh-pet-root，petRef 常为 null。没有真宠物时用右下虚拟锚点，
      // 但飞食 / 投放提示不能因此被 return null 吞掉：点「喂给它」会先 setWhich(null) 再 setFly，
      // 若这里 idle 无 which 一律早退，flyNode 永远挂不上（用户只看到张嘴，没有食物掉下来）。
      let virtualPet = false;
      if (!pet) {
        if (!which && st.phase === 'idle' && !fly && !placing && !food) return null;
        pet = { top: window.innerHeight - 290, left: window.innerWidth - 140, w: 120, h: 120 };
        virtualPet = true;
      }
      // 宠物节点消失（被关掉/重挂载）时不要把计时一起弄丢：降级成右下角悬浮胶囊
      if (!pet) {
        if (st.phase === 'idle' && !which) return null;
        const msx = st.phase === 'paused' ? st.remainMs : Math.max(0, st.endsAt - Date.now());
        return h('div', { className: 'spg-mini-fixed' },
          h('button', {
            className: 'spg-mini spg-mini-inline',
            title: '宠物不在画面里，计时仍在进行',
            onClick: () => setWhich('pomodoro'),
          }, Ico(st.phase === 'paused' ? 'pause' : 'play', { size: 10 }), ' ' + fmt(msx)),
        );
      }

      // 面板宽度随内容变化（食堂/委托/日记 340、番茄钟 252、旅行按视口），定位按最宽的算，避免贴边溢出。
      // V4.3 起食堂三个页签（食堂/委托/日记）同宽同高：切页签不再横跳/拉长，像同一间店里的三块木牌。
      // 16:10 的舞台完整放进窗口，预留标题、边框和上下各 8px。
      const travelW = Math.max(240, Math.min(720, window.innerWidth - 26, Math.floor((window.innerHeight - 62) * 1.6)));
      const PANEL_MAX_W = which === 'pomodoro' ? 252
        : (which === 'travel' ? travelW : ((which === 'chat' || which === 'settings') ? 340 : 340));
      const left = clamp(pet.left + pet.w / 2 - PANEL_MAX_W / 2, 12, window.innerWidth - PANEL_MAX_W - 12);
      // 上下两侧都算一遍，哪边空间大就放哪边（原来"上方优先"在矮屏上会把面板压成一条缝）
      const petTop = pet.top + pet.h * 0.1;
      const petBottom = pet.top + pet.h * 0.9;
      const spaceAbove = Math.max(0, petTop - 10);
      const spaceBelow = Math.max(0, window.innerHeight - petBottom - 10);
      const flipDown = spaceBelow > spaceAbove;
      const avail = flipDown ? spaceBelow : spaceAbove;
      const aboveBottom = clamp(window.innerHeight - petTop + 6, 8, window.innerHeight - 8);
      const anchorTop = flipDown ? Math.min(petBottom + 8, Math.max(8, window.innerHeight - 60)) : 0;
      // 下限 240：再低吸底操作栏就会吃掉大半内容；宁可两侧取大的一边
      // 高度：先按"贴着宠物那一侧"算；那一侧实在放不下（矮窗口/宠物贴边），
      // 就退回"贴视口边"——宁可盖住宠物，也不能把操作栏裁出可视区。
      const sideCap = flipDown ? window.innerHeight - anchorTop - 22 : window.innerHeight - aboveBottom - 22;
      const fitViewport = window.innerHeight - 26;
      const tight = sideCap < 300;
      const maxH = Math.max(200, Math.min(tight ? fitViewport : sideCap, 470));
      const anchorBottom = tight ? 13 : aboveBottom;
      const anchorTopFinal = tight ? 13 : anchorTop;

      const dnd = !!(st.settings && st.settings.dnd);
      stRef.current = st;   // 供 interval / visibility 读最新状态
      const stInv = st.inventory || {};
      const stCat = st.catalog || {};
      const phase = st.phase;
      const ms = phase === 'paused' ? st.remainMs : Math.max(0, st.endsAt - Date.now());
      const color = phase === 'break' ? '#2f9e44' : phase === 'paused' ? '#9c8f86' : '#e8590c';

      const btn = (label, onClick, opts = {}) =>
        h(
          'button',
          {
            onClick,
            disabled: busy || opts.disabled,
            style: {
              flex: 1,
              padding: '6px 0',
              fontSize: 12,
              borderRadius: 8,
              border: '1px solid ' + (opts.primary ? (opts.color || color) : 'rgba(120,100,90,0.2)'),
              background: opts.primary ? opts.color || color : '#fff',
              color: opts.primary ? '#fff' : '#3a322e',
              cursor: 'pointer',
              opacity: busy || opts.disabled ? 0.5 : 1,
              fontWeight: opts.primary ? 600 : 400,
            },
          },
          label,
        );

      const header = (title, tint) =>
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 } },
          h('div', { style: { fontSize: 12, fontWeight: 700, color: tint } }, title),
          h(
            'button',
            {
              onClick: close,
              style: { border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 15, color: 'rgba(58,50,46,0.5)', padding: 0 },
            },
            '×',
          ),
        );

      const shell = (children, width = PANEL_W) =>
        h(
          'div',
          {
            style: {
              position: 'fixed',
              left,
              top,
              width,
              padding: 12,
              borderRadius: 14,
              background: 'rgba(252,250,247,0.97)',
              border: '1px solid rgba(120,100,90,0.18)',
              boxShadow: '0 10px 30px rgba(60,40,30,0.18)',
              pointerEvents: 'auto',
              color: '#3a322e',
              fontFamily: 'inherit',
              zIndex: 2147483000,
              userSelect: 'none',
            },
          },
          children,
        );


      // ---------- 桌上的食物 ----------
      const foodNode = food
        ? h(
            'div',
            {
              style: {
                position: 'fixed',
                left: food.x,
                top: food.y,
                transform: 'translate(-50%, -60%) scale(' + (food.fading ? 0.7 : 1) + ')',
                opacity: food.fading ? 0 : 1,
                transition: 'opacity .35s ease, transform .35s ease',
                fontSize: 30,
                zIndex: 39, // 低于宠物（宠物是 40）：站过去就能把它挡住
                pointerEvents: 'none',
                filter: 'drop-shadow(0 4px 6px rgba(0,0,0,0.25))',
              },
            },
            food.pic
              ? h('img', {
                  src: food.pic,
                  alt: '',
                  draggable: false,
                  style: { width: 44, height: 44, objectFit: 'contain', display: 'block' },
                })
              : food.emoji,
          )
        : null;

      // 投放态提示：点「放桌上」会立刻关掉面板（which=null），所以提示必须独立浮在桌面上
      const placingNode = placing
        ? h('div', { className: 'spg-placehint', role: 'status', 'aria-live': 'polite' }, '点桌面任意位置放下食物（Esc 取消）')
        : null;

      // 浮层挂到 body：槽位容器是个低层级上下文，写多大 z-index 都压不过宠物(40)。
      // 有 createPortal 就用它，没有就原地渲染（退化：会被宠物盖住）。
      const portal = (node) =>
        node && createPortal && typeof document !== 'undefined' && document.body
          ? createPortal(node, document.body)
          : node;

      // 直接喂的飞行食物：挂在 body 上，z-index 41 = 宠物(40) 之上、面板(2147483000) 之下
      const flyNode = fly
        ? portal(h('img', {
            ref: flyRef,
            className: 'spg-fly',
            src: fly.pic,
            // 图片取不到就留个痕迹：叠层是 1.5 秒的东西，静默失败最难查
            onError: () => console.warn('[sharkpig-games] 食物叠层图片加载失败：' + fly.pic),
            alt: '',
            draggable: false,
            style: {
              position: 'fixed',
              left: 0,
              top: 0,
              width: 44,
              height: 44,
              zIndex: 41,
              pointerEvents: 'none',
              willChange: 'transform, opacity',
              opacity: 0,
              filter: 'drop-shadow(0 4px 6px rgba(0,0,0,0.25))',
            },
          }))
        : null;

      // ---------- 收起态小胶囊 ----------
      if (!which) {
        if (phase === 'idle') {
          let used = false;
          try { used = !!window.localStorage.getItem('sharkpig-games:used-pomo'); } catch { /* ignore */ }
          // 还没用过番茄钟时，在它头顶挂一个小角标，否则用户根本不知道入口在哪
          const mealState = (st.canteen && st.canteen.meal) || {};
          const mealReady = !!(st.settings && st.settings.devUnlimitedWheel) || Number(mealState.tokens) > 0;
          return h(React.Fragment, null,
            foodNode,
            flyNode,
            placingNode,
            // 虚拟锚点只在飞食/投放的瞬间存在：不因为这次早退豁免而新露出「领饭/开始专注」chip。
            virtualPet ? null : mealReady
              ? h('button', {
                  className: 'spg-idlechip meal' + (dnd ? ' still' : ''),
                  title: '有饭票，去转一次',
                  onClick: () => setWhich('canteen'),
                  style: { left: pet.left + pet.w / 2, top: pet.top + pet.h * 0.08, transform: 'translate(-50%, -100%)' },
                }, h('span', { className: 'spg-idlechip-ico' }, '🍚'), h('span', null, '领饭'))
              : (used ? null : h('button', {
                  className: 'spg-idlechip' + (dnd ? ' still' : ''),
                  onClick: () => { try { window.localStorage.setItem('sharkpig-games:used-pomo', '1'); } catch { /* ignore */ } setWhich('pomodoro'); },
                  style: { left: pet.left + pet.w / 2, top: pet.top + pet.h * 0.08, transform: 'translate(-50%, -100%)' },
                }, h('span', { className: 'spg-idlechip-ico' }, '🍅'), h('span', null, '开始专注'))),
          );
        }
        const chipCls = phase === 'break' ? 'break' : phase === 'paused' ? 'pausd' : 'focus';
        return h(React.Fragment, null,
          h(
            'button',
            {
              className: 'spg-mini ' + chipCls,
              onClick: () => setWhich('pomodoro'),
              style: {
                left: pet.left + pet.w / 2,
                top: pet.top + pet.h * 0.08,
                transform: 'translate(-50%, -100%)',
              },
            },
            phase === 'paused'
              ? h(React.Fragment, null, Ico('pause', { size: 10 }), ' 已暂停 ' + fmt(ms))
              : h(React.Fragment, null, Ico(phase === 'break' ? 'pause' : 'play', { size: 10 }), ' ' + fmt(ms)),
          ),
          foodNode,
          flyNode,
          placingNode,
        );
      }

      // ---------- 通用小部件 ----------
      const offlineBar = offline
        ? h('div', { className: 'spg-offline' }, '⚠ 小猪没应声，我再喊两声…')
        : null;

      // ---- P4 状态徽章：只显示异常状态（ok 不显示）----
      const MOOD_UI = {
        full: { label: '好饱', cls: 'full' },
        hungry: { label: '好饿', cls: 'hungry' },
        thirsty: { label: '好渴', cls: 'thirsty' },
        faint: { label: '昏迷', cls: 'faint' },
      };
      const moodNow = (!awayNow && st && st.canteen && st.canteen.mood) || null;
      const moodUi = moodNow && MOOD_UI[moodNow.code] ? MOOD_UI[moodNow.code] : null;
      const moodBadgeNode = moodUi
        ? h('span', {
            className: 'spg-badge spg-mood spg-mood-' + moodUi.cls,
            'data-mood': moodNow.code,
            title: '当前状态：' + (moodNow.label || moodUi.label),
            'aria-label': '当前状态：' + (moodNow.label || moodUi.label),
          }, moodUi.label)
        : null;

      const head = (emoji, title, badge, moodNode) =>
        h('div', { className: 'spg-head' },
          h('div', { className: 'spg-title' }, h('span', { className: 'spg-dot' }, emoji), title),
          h('div', { className: 'spg-headright' },
            moodNode || null,
            badge ? h('span', { className: 'spg-badge' }, badge) : null,
            h('button', {
              className: 'spg-dnd' + (dnd ? ' on' : ''),
              type: 'button',
              'aria-label': dnd ? '勿扰已开启，点击恢复提醒' : '开启勿扰',
              'aria-pressed': dnd,
              title: dnd ? '勿扰已开：不出声、不弹面板' : '开启勿扰（不出声、不自动弹面板）',
              onClick: () => act('/settings', { dnd: !dnd }),
            }, Ico(dnd ? 'bellOff' : 'bell', { size: 12, color: '#8a4a12' })),
            h('button', {
              className: 'spg-pin' + (pinned ? ' on' : ''),
              type: 'button',
              'aria-label': pinned ? '已钉住面板，点击取消' : '钉住面板',
              'aria-pressed': pinned,
              title: pinned ? '已钉住：点别处不会关' : '钉住面板（点别处不关）',
              onClick: () => {
                const v = !pinned;
                pinnedRef.current = v;   // 立刻生效，别等 effect
                setPinned(v);
                try { window.localStorage.setItem('sharkpig-games:pinned', v ? '1' : '0'); } catch { /* ignore */ }
              },
            }, Ico('pin', { size: 12, color: '#8a4a12' })),
            h('button', { className: 'spg-close', type: 'button', 'aria-label': '关闭面板', onClick: close, onPointerDown: (e) => e.stopPropagation() }, Ico('close', { size: 12, color: '#8a4a12' })),
          ),
        );

      const fmtEta = (minutes) => {
        if (!Number.isFinite(minutes) || minutes <= 0) return '已空';
        if (minutes < 60) return '≈' + Math.round(minutes) + ' 分钟';
        const hh = Math.floor(minutes / 60);
        const mm = Math.round(minutes % 60);
        return '≈' + hh + ' 个' + (mm >= 30 ? '半' : '') + '小时后见底';
      };

      const statRow = (label, value, kind) => {
        const fillCls = kind === 'bowl' ? 'food' : 'drink';
        const dm = (c.decayMin || {})[kind === 'bowl' ? 'satiety' : 'thirst'] || 22;
        return h(
          'div',
          { className: 'spg-stat' },
          h('div', { className: 'spg-stat-top' },
            h('span', null, Ico(kind, { size: 12, color: kind === 'drop' ? '#2f7fc4' : '#b5651d' }), label),
            h('span', { style: { display: 'inline-flex', alignItems: 'baseline', gap: 4 } },
              // 与 core/mood 的整数阈值对齐：<15 才昏迷、<40 才饿/渴、≥90 才好饱。
              // 用 round 会把 14.998 显示成 15（却已昏迷），用 floor 后显示值 <15 才昏迷。
              h('b', null, Math.floor(value)),
            ),
          ),
          h('div', { className: 'spg-track', role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.floor(value), 'aria-valuetext': Math.floor(value) + '%' },
            h('div', { className: 'spg-fill ' + fillCls + (value < 30 ? ' low' : ''), style: { width: clamp(value, 0, 100) + '%' } }),
          ),
        );
      };

      const actionBtn = (icon, label, onClick, opts) =>
        h('button', {
          className: 'spg-btn' + (opts && opts.primary ? ' primary' : ''),
          onClick,
          disabled: !!(opts && opts.disabled),
        },
          Ico(icon, { size: 14 }),
          h('span', null, label),
        );

      // 食物要放在面板外层：.spg 有 z-index 会建层叠上下文，写在内层压不住宠物
      const root = (children, width) =>
        h(React.Fragment, null,
          h('div', {
            className: 'spg' + (which === 'canteen'
              ? (' spg-pixel' + (awayNow ? ' spg-canteen-away' : '') + (canteenTab === 'quests'
                ? ' spg-quests' + (questOpen ? ' spg-quests-expanded' : '')
                : canteenTab === 'diary' ? ' spg-diary' : ''))
              : which === 'travel' ? ' spg-travelpanel'
                : which === 'chat' ? ' spg-chatpanel'
                  : which === 'settings' ? ' spg-setpanel' : '') + (dnd ? ' dnd' : '') + ((window.innerHeight < 680 || maxH < 430) ? ' compact' : '') + (maxH < 360 ? ' tiny' : ''),
            role: 'dialog',
            'aria-label': which === 'canteen'
              ? (canteenTab === 'quests' ? '猪猪食堂 · 委托' : canteenTab === 'diary' ? '猪猪食堂 · 日记' : '猪猪食堂')
              : which === 'travel' ? '它不在家的时候'
                : which === 'chat' ? '和鲨猪说话' : which === 'settings' ? '鲨猪设置' : '番茄钟',
            'aria-modal': false,
            style: (() => {
              // 食堂 V4.3：食堂/委托/日记三页签统一 340 宽、同一高度（取可用空间，最少 340、最多 500，
              // 空间不够时由 maxH 兜底）。切页签不再变宽/变矮；三页像同一间店里的三块木牌。
              const pxH = Math.min(500, Math.max(340, maxH));
              const canteenH = Math.min(pxH, maxH);
              const base = flipDown
                ? { left, top: anchorTop, width, maxHeight: canteenH, overflowY: 'auto' }
                : { left, bottom: anchorBottom, width, maxHeight: canteenH, overflowY: which === 'pomodoro' ? 'auto' : 'hidden', display: 'flex', flexDirection: 'column' };
              if (which === 'travel') {
                const th = Math.ceil(travelW * 10 / 16) + 44;
                base.top = 8;
                base.bottom = 'auto';
                base.height = th;
                base.minHeight = th;
                base.maxHeight = th;
                base.display = 'flex';
                base.flexDirection = 'column';
                base.overflowY = 'hidden';
                base.width = travelW;
              } else if (which === 'canteen') {
                base.height = canteenH;
                base.minHeight = canteenH;
                base.maxHeight = canteenH;
                base.display = 'flex';
                base.flexDirection = 'column';
                base.overflowY = 'hidden';
              }
              return base;
            })(),
          }, children),
          foodNode,
          toast
            ? portal(h('div', { className: 'spg-toastfixed', role: 'status', 'aria-live': 'polite' }, toast))
            : null,
          undoShow
            ? h('div', { className: 'spg-undo' },
                h('span', null, '已放弃 · 已专注 ' + Math.max(1, Math.round(Math.max(0, ((st.focusSec || 0) * 1000 - undoMs)) / 60000)) + ' 分钟'),
                h('button', {
                  className: 'spg-undo-btn',
                  onClick: async () => {
                    setUndoShow(false);
                    await act('/undo', { remainMs: undoMs });
                    setToast('已恢复这一轮');
                    window.setTimeout(() => setToast(''), 3000);
                  },
                }, '撤销'),
              )
            : null,
        );
