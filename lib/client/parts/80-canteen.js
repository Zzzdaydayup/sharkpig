      // ---------- R71 对话 / 设置 ----------
      if (which === 'chat') {
        return h(React.Fragment, null, root([
          head('🐷', '和鲨猪说话', '', moodBadgeNode),
          h(SpgChatPage, { st: st, act: act, busy: busy }),
        ], 340), flyNode);
      }
      if (which === 'settings') {
        return h(React.Fragment, null, root([
          head('⚙️', '鲨猪设置', '', moodBadgeNode),
          h(SpgSettingsPage, { st: st, act: act, busy: busy }),
        ], 340), flyNode);
      }

      // ---------- 猪猪食堂 ----------
      const c = st.canteen || {};
      // 状态可能缺字段（旧档/损坏），统一兜底，避免面板显示 NaN
      const sat = Number.isFinite(Number(c.satiety)) ? Number(c.satiety) : 80;
      const thi = Number.isFinite(Number(c.thirst)) ? Number(c.thirst) : 80;
      const fullGuard = Number.isFinite(Number(c.fullGuard)) ? Number(c.fullGuard) : 95;
      const owned = Object.entries(stInv || {}).filter(([k, n]) => n > 0 && stCat[k]);
      // 选中的食材可能已经喂完了：只有库存里还有才算（否则详情卡残留、按钮可点但会 out-of-stock）
      const sel = selected ? stCat[selected] : null;   // 未拥有也能看详情
      const mealNow = c.meal || {};
      const unlimitedWheel = !!(st.settings && st.settings.devUnlimitedWheel);
      const mealTokens = Math.max(0, Math.round(Number(mealNow.tokens) || 0));
      const canSpinNow = unlimitedWheel || mealTokens > 0;   // 只看饭票（dev 开关不限次数）
      // 无票时按钮上的倒计时：用服务端给的 nextAt，跟随现有 tick 刷新，不额外起定时器
      // 只报"几点发"，不写"还有多久"——原来那行太长会被面板裁掉
      const nextMealText = () => {
        const at = Number(mealNow.nextAt) || 0;
        if (!at) return '饭票已发完';
        const d = new Date(at);
        const atLabel = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        return '饭点 ' + atLabel + ' 发饭票';
      };
      const selOwned = selected ? (stInv[selected] || 0) : 0;
      const RAR = {
        common: { cls: 'common', label: '普通' },
        rare: { cls: 'rare', label: '稀有' },
        epic: { cls: 'epic', label: '史诗' },
        legendary: { cls: 'legendary', label: '传说' },
      };
      const rarOf = (it) => RAR[(it && it.rarity) || 'common'] || RAR.common;

      // 固定 12 格图鉴：没获得的显示剪影，吃过也留下永久记录
      const allKeys = Object.keys(stCat || {});
      let lastSeen = 0;
      try { lastSeen = Number(window.localStorage.getItem('sharkpig-games:lastseen') || 0) || 0; } catch { /* ignore */ }
      const unlockedMap = st.unlocked || {};
      const slots = allKeys.map((k, idx) => {
        const it2 = stCat[k];
        const n = stInv[k] || 0;
        const r2 = rarOf(it2);
        const unlockedAt = Number(unlockedMap[k] || 0);
        const isNew = unlockedAt > lastSeen && Date.now() - unlockedAt < 7 * 24 * 3600 * 1000;
        if (!n) {
          // 没有库存：未解锁显示 "?"，已解锁只显示灰色剪影
          return h('button', {
            key: k,
            className: 'spg-slot locked' + (unlockedAt ? ' seen' : '') + (selected === k ? ' sel' : ''),
            title: it2.name + (unlockedAt ? '（已解锁 · 现在没有）' : '（还没见过）'),
            onClick: () => setSelected(selected === k ? null : k),
          },
            h('span', { className: 'spg-slot-emoji' }, it2.emoji),
            unlockedAt ? null : h('span', { className: 'spg-slot-q' }, '?'),
            !dnd && isNew ? h('span', { className: 'spg-new' }, 'NEW') : null,
          );
        }
        const cls = 'spg-slot pop' + (r2.cls !== 'common' ? ' ' + r2.cls : '') + (selected === k ? ' sel' : '');
        return h('button', {
          key: k,
          className: cls,
          title: it2.name + ' × ' + n + '（' + r2.label + '）',
          onClick: () => setSelected(selected === k ? null : k),
          style: { animationDelay: (idx * 22) + 'ms' },
        }, foodImg(k, 44, it2.emoji), h('span', { className: 'spg-count' }, n),
          !dnd && isNew ? h('span', { className: 'spg-new' }, 'NEW') : null);
      });

      const detail = sel
        ? h('div', { className: 'spg-detail pop' },
            h('button', {
              className: 'spg-detailback',
              'aria-label': '返回食材列表',
              onClick: () => setSelected(null),
            }, '‹'),
            h('span', { className: 'spg-ribbon ' + rarOf(sel).cls }, rarOf(sel).label),
            h('div', { className: 'spg-frame' }, foodImg(selected, 46, sel.emoji)),
            h('div', { style: { minWidth: 0, flex: 1 } },
              h('div', { className: 'spg-name' }, sel.name),
              h('div', { className: 'spg-chips' },
                h('span', { className: 'spg-chip ghost' },
                  (sel.kind === 'snack' ? '零食' : '饮料') + ' · ' +
                  ((stInv[selected] || 0) > 0 ? '有 ' + (stInv[selected] || 0) + ' 份' : ((st.unlocked || {})[selected] ? '解锁了但吃完了' : '还没见过'))),
                h('span', { className: 'spg-effpill' + (sel.kind === 'drink' ? ' drink' : '') },
                  Ico(sel.kind === 'drink' ? 'drop' : 'bowl', { size: 11, color: '#fff' }),
                  (sel.kind === 'snack' ? '饱食' : '水分') + ' +' + (sel.value != null ? sel.value : 18),
                ),
              ),
            ),
          )
        : h('div', { className: 'spg-hint' }, owned.length ? '点一个图标，看看它有多香' : '还没有食材，去做一轮番茄钟吧');

      // ---------- 像素小店：整图 SVG 场景 + 木牌 + 厨师 + 出餐台 ----------
      // 面板高度由 root() 的内联样式决定，这里用同一算法（300~400）生成场景图
      const sceneH = Math.min(400, Math.max(300, maxH));
      const chefSize = sceneH >= 392 ? 108 : sceneH >= 356 ? 96 : 80;
      const signItems = owned.slice(0, 12);   // 12 种全部挂出来（窄牌放得下）
      const moreCount = Math.max(0, owned.length - signItems.length);
      // 竖木牌：只写名字（竖排逐字），窄到能一排挂满 12 块
      const signBoard = (k, it2, cnt, i) => {
        const tilt = 0;   // 不倾斜：斜角会让文字落在半像素上，导致同字号粗细不一
        const chars = Array.from(String(it2.name));
        return h('button', {
          key: k,
          className: 'spg-sign' + (selected === k ? ' sel' : '') + (rarOf(it2).cls !== 'common' ? ' ' + rarOf(it2).cls : ''),
          title: it2.name + ' × ' + cnt,
          style: { height: (chars.length * 13 + 16) + 'px' },
          onClick: () => setSelected(selected === k ? null : k),
        },
          h('span', { className: 'spg-sign-ropes' }, h('i'), h('i')),
          h('span', { className: 'spg-sign-board' },
            ...chars.map((c, j) => h('span', { key: j, className: 'spg-sign-ch' }, c)),
          ),
        );
      };

      // 木牌只写发放时间点（不再有"可领窗口"）
      const mealIssueText = (() => {
        const list = (c.meal && Array.isArray(c.meal.issueAt) && c.meal.issueAt.length)
          ? c.meal.issueAt
          : ((st.settings && Array.isArray(st.settings.mealIssueAt)) ? st.settings.mealIssueAt : []);
        const clean = list.map((x) => String(x || '')).filter(Boolean);
        return clean.length ? clean.join(' / ') : '12:00 / 17:30';
      })();
      const mealSign = () => h('div', { className: 'spg-meal-sign' },
        h('span', { className: 'spg-meal-line' }, '发饭票：' + mealIssueText),
      );

      // 背景整图（木梁 / 纸灯笼 / 木板墙 / 两层酒架）→ 木牌 → 厨师 → 前景出餐台
      const sceneView = h('div', { className: 'spg-scene' },
        h('div', { className: 'spg-art', dangerouslySetInnerHTML: { __html: canteenArtSvg(sceneH) } }),
        h('div', { className: 'spg-signs' },
          ...signItems.map(([k, cnt], i) => signBoard(k, stCat[k], cnt, i)),
          moreCount ? h('button', {
            key: '__more',
            className: 'spg-sign-more',
            onClick: () => setShowAll(true),
            'aria-label': '查看全部食材',
            title: '还有 ' + moreCount + ' 种食材，点开看全部',
          }, '+' + moreCount) : null,
        ),
        h('div', { className: 'spg-chef' }, renderSprite(CHEF_GRID, chefSize, 'chef')),
        mealSign(),
        h('div', { className: 'spg-frontart', dangerouslySetInnerHTML: { __html: canteenCounterSvg() } }),
      );

      // 详情 / 空店时用的静态背景（不叫 spg-scene，选中态仍满足"场景被详情替换"的契约）
      const shopBackdrop = h('div', { className: 'spg-detailbg', 'aria-hidden': 'true' },
        h('div', { className: 'spg-art', dangerouslySetInnerHTML: { __html: canteenArtSvg(sceneH) } }),
        mealSign(),
        h('div', { className: 'spg-frontart', dangerouslySetInnerHTML: { __html: canteenCounterSvg() } }),
      );
      const emptyBackdrop = h('div', { className: 'spg-detailbg', 'aria-hidden': 'true' },
        h('div', { className: 'spg-art', dangerouslySetInnerHTML: { __html: canteenArtSvg(sceneH) } }),
        h('div', { className: 'spg-frontart', dangerouslySetInnerHTML: { __html: canteenCounterSvg(true) } }),
      );

      // ---------- 委托：/state.quests 投影（缺失/旧档时安全降级，绝不渲染 undefined/NaN） ----------
      const questsData = st.quests && typeof st.quests === 'object' ? st.quests : {};
      const questList = (Array.isArray(questsData.list) ? questsData.list : [])
        .filter((q) => q && typeof q === 'object' && q.id);
      const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
      const questClaimed = questList.filter((q) => !!q.claimed).length;
      const questAllClaimed = questList.length > 0 && questClaimed === questList.length;
      const questBadge = num(questsData.claimable, questList.filter((q) => q.done && !q.claimed).length);
      const questIsDone = (q) => !!q.done || !!(talkDone && talkDone[q.id]);
      // 奖励用 /state.quests.list[i].reward 的真实字段，不再按 dim 猜图标。
      // 普通纸条：'common'|'rare'|'epic'|'legendary'|'ticket'；grow：{ kind:'knowledge' }。
      const RARITY_UI = {
        common: { label: '普通', color: '#9b8c7c' },
        rare: { label: '稀有', color: '#5ba3e0' },
        epic: { label: '史诗', color: '#a678d8' },
        legendary: { label: '传说', color: '#e3ae36' },
      };
      const rewardNode = (reward) => {
        const obj = reward && typeof reward === 'object' && !Array.isArray(reward) ? reward : null;
        const raw = obj ? (obj.kind || obj.rarity || '') : String(reward || '');
        let rarity = '';
        if (obj) {
          if (RARITY_UI[obj.rarity]) rarity = obj.rarity;
          else if (RARITY_UI[obj.kind]) rarity = obj.kind;
          else if (obj.kind === 'item') rarity = 'common';
        } else if (RARITY_UI[raw]) {
          rarity = raw;
        }
        const key = obj && typeof obj.key === 'string' ? obj.key : '';
        if (rarity) {
          const ui = RARITY_UI[rarity];
          const item = key ? stCat[key] : null;
          return h('span', { className: 'spg-reward', title: '奖励：' + ui.label + '食材' },
            key
              ? foodImg(key, 15, (item && item.emoji) || '🍽')
              : h('i', { className: 'spg-reward-swatch ' + rarity, 'aria-hidden': 'true' }),
            h('b', { className: 'spg-reward-rar ' + rarity }, ui.label),
            key ? null : h('span', { className: 'spg-reward-txt' }, '食材'),
          );
        }
        if (raw === 'ticket') {
          return h('span', { className: 'spg-reward', title: '奖励：饭票' },
            Ico('ticket', { size: 12, color: '#b5651d' }),
            h('b', { className: 'spg-reward-rar ticket' }, '饭票'));
        }
        if (raw === 'knowledge') {
          return h('span', { className: 'spg-reward', title: '奖励：记进日记' },
            Ico('book', { size: 12, color: '#5b6fa8' }),
            h('b', { className: 'spg-reward-rar knowledge' }, '记进日记'));
        }
        if (raw === 'flower') {
          return h('span', { className: 'spg-reward', title: '奖励：小花' },
            Ico('gift', { size: 12, color: '#c26a8a' }),
            h('b', { className: 'spg-reward-rar flower' }, '小花'));
        }
        return h('span', { className: 'spg-reward', title: '奖励' },
          Ico('gift', { size: 12, color: '#8a6a3c' }),
          h('b', { className: 'spg-reward-rar' }, '奖励'));
      };

      const resetTalk = () => {
        if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
        setQuestOpen('');
        setTalk(null);
        setTalkInput('');
      };

      const tabBtn = (key, label, badge) => h('button', {
        key,
        type: 'button',
        role: 'tab',
        className: 'spg-tab' + (canteenTab === key ? ' on' : ''),
        'aria-selected': canteenTab === key,
        onClick: () => {
          if (canteenTab === key) return;
          if (key === 'scene') resetTalk();   // 切回食堂：收掉对话纸，避免下次打开残留
          setCanteenTab(key);
        },
      },
        h('span', { className: 'spg-tab-t' }, label),
        badge ? h('span', { className: 'spg-tab-badge' }, String(badge)) : null,
      );

      // 页签条紧贴标题栏下方：食堂页签里绝对定位挂上去，不改像素场景的任何坐标。
      // 三枚木牌（食堂 / 委托 / 日记）在 320 宽里等宽、不收缩（30-css.js 里 flex:1 均分）。
      const canteenTabs = h('div', { className: 'spg-tabs', role: 'tablist', 'aria-label': '食堂页签' },
        tabBtn('scene', '食堂'),
        tabBtn('quests', '委托', questBadge > 0 ? questBadge : ''),
        tabBtn('diary', '日记'),   // 不加红点/角标：日记不提醒，用户自己翻到才看（DIARY-DESIGN §8）
        tabBtn('travel', '旅行'),  // 100 城/属性/护照；旅行由“你离开”触发，不新增每日
      );

      const questProg = (q) => {
        const need = Math.max(1, Math.floor(num(q.need, 1)));
        const prog = Math.max(0, Math.min(need, Math.floor(num(q.prog, 0))));
        // need === 1 时勾选框已经说明一切，不再显示 0/1；多步委托用数字，比一排点好读。
        if (need <= 1) return null;
        return h('span', { className: 'spg-prog-num', 'aria-label': '进度 ' + prog + '/' + need }, prog + '/' + need);
      };

      const claimQuest = async (q) => {
        const res = await act('/quests/claim', { id: q.id });
        if (res && res.ok === false) {
          setToast(res.reason === 'quest-claimed' ? '这张已经领过了'
            : res.reason === 'quest-not-done' ? '还没做完呢'
              : res.reason === 'readonly' ? '存档只读，先领不了' : '没领成，再试一次');
        } else {
          const got = res && res.got;
          const label = got && got.type === 'ticket' ? '饭票 +1'
            : got && got.item && got.item.name ? got.item.name : '奖励';
          setToast('领到了：' + label);
        }
        window.setTimeout(() => setToast(''), 3200);
      };

      const openTalk = (q) => {
        if (!q || q.claimed || questIsDone(q) || questOpen === q.id) return;
        if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
        setQuestOpen(q.id);
        setTalk({ id: q.id, turns: [], thinking: false, closeReason: '', error: '', started: false });
        setTalkInput('');
      };

      /** 纸条的 where 按钮：canteen 切食堂页签，focus 打开番茄钟；text 型不走这里。 */
      const goWhere = (where) => {
        if (where === 'canteen') {
          resetTalk();
          setCanteenTab('scene');
          setWhich('canteen');
        } else if (where === 'focus') {
          resetTalk();
          setWhich('pomodoro');
        }
      };

      const chatErr = (res) => {
        if (!res) return '没连上，再试一次';
        const r = res.reason;
        return r === 'text-empty' ? '先写两句再发'
          : r === 'text-too-long' ? '太长了，精简一点'
            : r === 'readonly' ? '存档只读，先发不出去'
              : r === 'no-convo' ? '这场对话已经结束了'
                : r === 'convo-closed' ? '已经收场了' : '没发出去，再试一次';
      };

      const sendTalk = async (q) => {
        const cur = talk && talk.id === q.id ? talk : null;
        const txt = String(talkInput || '').trim();
        if (!txt || (cur && cur.thinking)) return;
        const first = !cur || !cur.started;
        // 门槛只拦「空」，不拦「短」：题库里大量「起个名字 / 形容一下 / 说一个词」的题，
        // 「蓝天炒白云」5 个字就是最好的答案形态；这道题奖励只有 knowledge（不发食材），
        // 没人有动机灌水。短答由 dumb（装不懂）和 probe（追问）接，连续两轮 <8 字会自己收场，
        // 规则层早就有这条——前端不再用"至少 10 个字"把最好的答案挡在门外。
        setTalkInput('');
        setTalk(Object.assign({ id: q.id, turns: [], started: false, closeReason: '', thinking: false }, cur || {}, {
          started: true,
          thinking: true,
          error: '',
          turns: ((cur && cur.turns) || []).concat([{ who: 'user', text: txt }]),
        }));
        if (thinkTimer.current) window.clearTimeout(thinkTimer.current);
        // 设计稿写的是 2 秒；后端现在要等模型（约 0.6~1.2 秒），这里仍等 700ms：思考态看得见，又不白等两秒。
        // 这里等 700ms（300~800ms 区间）：思考态看得见，又不让界面闪。
        thinkTimer.current = window.setTimeout(async () => {
          thinkTimer.current = 0;
          const res = await act(first ? '/quests/teach' : '/quests/chat', first ? { id: q.id, text: txt } : { text: txt });
          if (!res || res.ok === false) {
            // 第一段失败（没连上/只读）时把 started 退回 false：下次重试仍走 /quests/teach，
            // 而不是对一个根本没建起来的 convo 发 /quests/chat。
            setTalk((t) => (t && t.id === q.id
              ? Object.assign({}, t, { thinking: false, error: chatErr(res), started: first ? false : t.started })
              : t));
            return;
          }
          const line = String(res.line || '').trim();
          setTalk((t) => {
            if (!t || t.id !== q.id) return t;
            return Object.assign({}, t, {
              thinking: false,
              turns: line ? t.turns.concat([{ who: 'pig', text: line }]) : t.turns,
              closeReason: res.close ? String(res.closeReason || 'wrap') : '',
            });
          });
        }, 700);
      };

      const stopTalk = async () => {
        const cur = talk;
        if (!cur || cur.thinking) return;
        if (!cur.started) {
          // 还没开口（没建 convo）就点「不聊了」：直接收起，不能白送一个已完成。
          resetTalk();
          return;
        }
        setTalk(Object.assign({}, cur, { thinking: true, error: '' }));
        const res = await act('/quests/chat', { close: true });
        if (!res || res.ok === false) {
          setTalk((t) => (t ? Object.assign({}, t, { thinking: false, closeReason: 'user-stop' }) : t));
          return;
        }
        const line = String(res.line || '').trim();
        setTalk((t) => (t ? Object.assign({}, t, {
          thinking: false,
          turns: line ? t.turns.concat([{ who: 'pig', text: line }]) : t.turns,
          closeReason: String(res.closeReason || 'user-stop'),
        }) : t));
      };

      const wakeTalk = async () => {
        const cur = talk;
        if (!cur || cur.thinking) return;
        setTalk(Object.assign({}, cur, { thinking: true, error: '' }));
        const res = await act('/quests/chat', { text: '' });
        if (res && res.ok && res.line) {
          setTalk((t) => (t ? Object.assign({}, t, {
            thinking: false,
            turns: t.turns.concat([{ who: 'pig', text: String(res.line) }]),
            closeReason: res.close ? String(res.closeReason || 'wrap') : 'wrap',
          }) : t));
          return;
        }
        // 当前后端把空文本判 text-empty（没有单独的唤醒动作）。戳一下至少要有反应：
        // 本地翻个身收场，让「收下」可点，而不是按钮点下去毫无变化。
        setTalk((t) => (t ? Object.assign({}, t, {
          thinking: false,
          closeReason: 'wrap',
          turns: t.turns.concat([{ who: 'pig', text: '…（它翻了个身，哼哼两声）' }]),
        }) : t));
      };

      const acceptTalk = (q) => {
        // 只有真的开口讲过才算完成；没 started 的收下不写本地 done，避免白送。
        if (talk && talk.started) setTalkDone((prev) => Object.assign({}, prev, { [q.id]: true }));
        setQuestOpen('');
        setTalk(null);
        setTalkInput('');
        if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
      };

      const questNote = (q) => {
        const done = questIsDone(q);
        const claimed = !!q.claimed;
        const grow = q.dim === 'grow';
        // 以后 mind / trust 也会用 needs:'text' 区分输入型；两种判定都认，别只认 dim。
        const textKind = q.needs === 'text' || grow;
        const openable = textKind && !done && !claimed;
        const where = ['canteen', 'focus', 'desktop', 'none'].includes(String(q.where || 'none'))
          ? String(q.where || 'none') : 'none';
        const how = String(q.how || '').trim();
        // how 是可选补充：只有标题看不出来的判定条件才写。空串就整个省掉第二行，
        // 卡片按内容高度收成单行；where 只决定按钮，不再往文案里拼「在桌面上」。
        const action = claimed
          ? h('span', { className: 'spg-note-claimed' }, '已收下')
          : done
            ? h('button', {
                className: 'spg-note-claim',
                type: 'button',
                onClick: (e) => { e.stopPropagation(); void claimQuest(q); },
              }, '领取')
            : textKind
              ? h('span', { className: 'spg-note-talkgo' }, '讲讲看 ›')
              : (where === 'canteen' || where === 'focus')
                ? h('button', {
                    className: 'spg-note-where ' + where,
                    type: 'button',
                    onClick: (e) => { e.stopPropagation(); goWhere(where); },
                  }, where === 'canteen' ? '去食堂 ›' : '去专注 ›')
                : null;
        const cls = 'spg-qnote' + (grow ? ' grow' : '') + (done && !claimed ? ' done' : '') + (claimed ? ' claimed' : '');
        return h('div', {
          key: q.id,
          className: cls,
          role: openable ? 'button' : undefined,
          tabIndex: openable ? 0 : undefined,
          title: openable ? '点开，讲讲看' : undefined,
          onClick: openable ? () => openTalk(q) : undefined,
          onKeyDown: openable ? (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTalk(q); }
          } : undefined,
        },
          h('span', { className: 'spg-note-box' + (done ? ' done' : '') }, done ? '✓' : null),
          h('div', { className: 'spg-note-main' },
            h('div', { className: 'spg-note-top' },
              h('span', { className: 'spg-note-q' }, String(q.text || '今天的一件小事')),
              questProg(q),
              rewardNode(q.reward),
              // 没有 how 时按钮并进标题行，卡片仍是单行；进度/奖励的水平位置不变。
              how ? null : action,
            ),
            how
              ? h('div', { className: 'spg-note-howrow' },
                  h('span', { className: 'spg-note-how', title: how }, how),
                  action,
                )
              : null,
          ),
          grow && !claimed ? h('span', { className: 'spg-note-flag' }, '要动脑 · 3 分钟') : null,
          claimed ? h('span', { className: 'spg-stamp', 'aria-hidden': 'true' }, '已收下') : null,
        );
      };

      const questStrip = (q) => {
        const done = questIsDone(q);
        const claimed = !!q.claimed;
        return h('div', {
          key: q.id,
          className: 'spg-strip' + (done ? ' done' : '') + (claimed ? ' claimed' : ''),
        },
          h('span', { className: 'spg-note-box' + (done ? ' done' : '') }, done ? '✓' : null),
          h('span', { className: 'spg-strip-t' }, String(q.text || '')),
          claimed ? h('span', { className: 'spg-strip-tag' }, '已收下')
            : done ? h('span', { className: 'spg-strip-tag' }, '待领取') : null,
          done && !claimed
            ? h('button', {
                className: 'spg-strip-claim',
                type: 'button',
                onClick: (e) => { e.stopPropagation(); void claimQuest(q); },
              }, '领取')
            : null,
        );
      };

      const talkSheet = (q) => {
        const t = talk && talk.id === q.id
          ? talk
          : { id: q.id, turns: [], thinking: false, closeReason: '', error: '', started: false };
        const turns = (Array.isArray(t.turns) ? t.turns : []).slice(-6);
        const closed = !!t.closeReason;
        const sleepy = t.closeReason === 'sleepy';
        // 1~4 个字的软提示：只提示，不拦发送；开聊后（started）不再管长短。
        const typed = String(talkInput || '').trim();
        const shortHint = !t.started && typed.length > 0 && typed.length < 5;
        return h('div', { className: 'spg-sheet', key: 'sheet-' + q.id },
          h('div', { className: 'spg-sheet-q' }, String(q.text || '讲给我听')),
          h('div', { className: 'spg-sheet-turns' },
            turns.map((turn, i) => h('div', {
              key: i,
              className: 'spg-turn ' + (turn && turn.who === 'user' ? 'spg-turn-me' : 'spg-turn-pig'),
            },
              h('span', { className: 'spg-who' }, turn && turn.who === 'user' ? '你' : '它'),
              h('span', { className: 'spg-turn-txt' }, String((turn && turn.text) || '')),
            )),
            t.thinking
              ? h('div', { className: 'spg-turn spg-turn-pig spg-thinking' },
                  h('span', { className: 'spg-who' }, '它'),
                  h('span', { className: 'spg-turn-txt' }, '…'))
              : null,
            sleepy ? h('div', { className: 'spg-sleepy' }, 'Zzz') : null,
          ),
          t.error ? h('div', { className: 'spg-sheet-err' }, t.error) : null,
          closed
            ? h('div', { className: 'spg-sheet-end' },
                h('span', { className: 'spg-seal', 'aria-label': '已收下' }, '已收下'),
                sleepy
                  ? h('button', { className: 'spg-wake', type: 'button', onClick: () => void wakeTalk() }, '戳醒它')
                  : null,
                h('button', { className: 'spg-accept', type: 'button', onClick: () => acceptTalk(q) }, '收下'),
              )
            : h(React.Fragment, null,
              h('div', { className: 'spg-say' },
                h('input', {
                  className: 'spg-inp',
                  value: talkInput,
                  placeholder: t.started ? '说点什么…' : '讲讲看',
                  maxLength: 200,
                  // DSH 有全局快捷键：输入框必须自己吃掉事件，别让打字变成开关面板
                  onPointerDown: (e) => e.stopPropagation(),
                  onMouseDown: (e) => e.stopPropagation(),
                  onClick: (e) => e.stopPropagation(),
                  onKeyDown: (e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') { e.preventDefault(); void sendTalk(q); }
                  },
                  onChange: (e) => setTalkInput(e.target.value),
                }),
                h('button', {
                  className: 'spg-send',
                  type: 'button',
                  disabled: !String(talkInput || '').trim() || !!t.thinking,
                  onClick: (e) => { e.stopPropagation(); void sendTalk(q); },
                }, '↑'),
                h('button', {
                  className: 'spg-closelink',
                  type: 'button',
                  onClick: (e) => { e.stopPropagation(); void stopTalk(); },
                }, '不聊了'),
              ),
              shortHint
                ? h('div', { className: 'spg-sheet-hint' }, '就几个字也行，它自己会问')
                : null,
            ),
        );
      };

      const questBoard = () => {
        // footer 固定、不随纸条滚走。done && !claimed 时显示它的 doneLine，
        // 领完（claimed）立即回到常规文案；这符合「或直到下次操作」的口径。
        const doneHit = questList.filter((q) => q && q.done && !q.claimed && q.doneLine).slice(-1)[0] || null;
        const footText = doneHit ? String(doneHit.doneLine) : (questList.length ? '三张全领完，多给一张饭票' : '等它写完就贴上来');
        if (!questList.length) {
          return h('div', { className: 'spg-board', role: 'region', 'aria-label': '委托布告栏' },
            h('div', { className: 'spg-board-scroll spg-board-scroll-empty' },
              h('div', { className: 'spg-board-empty' },
                h('div', { className: 'spg-board-emoji' }, '📌'),
                h('div', { className: 'spg-board-t' }, '布告栏还空着'),
                h('div', { className: 'spg-board-d' }, '过一会儿再来看看，猪还在写。'))),
            h('div', { className: 'spg-board-foot' }, footText));
        }
        if (questAllClaimed || (questsData.allDone && !questList.some((q) => !q.claimed))) {
          return h('div', { className: 'spg-board', role: 'region', 'aria-label': '委托布告栏' },
            h('div', { className: 'spg-board-scroll spg-board-scroll-empty' },
              h('div', { className: 'spg-board-empty' },
                h('div', { className: 'spg-board-emoji' }, '🐷'),
                h('div', { className: 'spg-board-t' }, '今日的三件事都做完了'),
                h('div', { className: 'spg-board-d' }, '去喝口水吧，剩下的时间随你。'))),
            h('div', { className: 'spg-board-foot' }, footText));
        }
        const expandedQuest = questOpen ? questList.filter((q) => q.id === questOpen)[0] : null;
        const expanded = !!(expandedQuest && talk && talk.id === questOpen);
        const nodes = expanded
          ? questList.filter((q) => q.id !== questOpen).map(questStrip).concat([talkSheet(expandedQuest)])
          : questList.map(questNote);
        return h('div', { className: 'spg-board', role: 'region', 'aria-label': '委托布告栏' },
          h('div', { className: 'spg-board-head' },
            h('span', { className: 'spg-board-lbl' }, '布告栏'),
            h('span', { className: 'spg-board-cnt' }, questClaimed + '/' + questList.length + ' 已盖章'),
          ),
          h('div', { className: 'spg-board-scroll' }, ...nodes),
          h('div', { className: 'spg-board-foot', 'aria-live': 'polite' }, footText),
        );
      };

      const headNode = head('🐷', '猪猪食堂', Object.keys(st.unlocked || {}).length + '/' + Object.keys(stCat || {}).length, moodBadgeNode);

      if (canteenTab === 'travel') {
        return h(React.Fragment, null, root([
          head('🐷', '猪猪食堂 · 旅行', '', moodBadgeNode),
          canteenTabs,
          h(TravelPage, { key: 'travel', st: st, act: act, setToast: setToast }),
        ], 320), flyNode);
      }

      // 日记页签（第三枚木牌）：场景、转盘、食材、委托纸条全部不渲染，只留标题 + 页签 + 一页纸。
      // 页面本身在 82-diary.js；这里只做「切到哪个页签」的分支，不掺任何委托逻辑。
      // 标题栏不挂 12/12 图鉴徽章：日记页要更素，除了页签和纸不该有别的装饰（DIARY-DESIGN §8）。
      if (canteenTab === 'diary') {
        return h(React.Fragment, null, root([
          head('🐷', '猪猪食堂', '', moodBadgeNode),
          canteenTabs,
          h(DiaryPage, { key: 'diary', st: st }),
        ], 320), flyNode);
      }

      // 委托页签：场景、转盘、食材详情全部不渲染；只留标题 + 页签 + 布告栏。
      if (canteenTab === 'quests') {
        return h(React.Fragment, null, root([headNode, canteenTabs, offlineBar, questBoard(), h('div', { className: 'spg-questbar', 'aria-hidden': 'true' })], 320), flyNode);
      }

      return h(React.Fragment, null, root([
              (() => {
                if (!st.achievedAll) return null;
                let seen = 0;
                try { seen = Number(window.localStorage.getItem('sharkpig-games:achieved-seen') || 0) || 0; } catch { /* ignore */ }
                if (seen >= st.achievedAll) return null;
                return h('div', { className: 'spg-achieve' },
                  h('div', { className: 'spg-achieve-t' }, '🎉 图鉴集齐 12/12'),
                  h('div', { className: 'spg-achieve-d' }, '所有食材都见过啦，它现在是只见过世面的猪。'),
                  h('button', {
                    className: 'spg-achieve-ok',
                    onClick: () => {
                      try { window.localStorage.setItem('sharkpig-games:achieved-seen', String(st.achievedAll)); } catch { /* ignore */ }
                      setTick((v) => v + 1);
                    },
                  }, '知道了'),
                );
              })(),
        headNode,
        canteenTabs,   // 食堂页签里绝对定位挂在标题栏下沿，不参与场景布局
              (() => {
                const ms = Array.isArray(st.milestones) ? st.milestones : [];
                if (!ms.length) return null;
                const top = ms[ms.length - 1];
                let seenM = 0;
                try { seenM = Number(window.localStorage.getItem('sharkpig-games:milestone-seen') || 0) || 0; } catch { /* ignore */ }
                if (seenM >= top) return null;
                return h('div', { className: 'spg-milestone' },
                  h('span', null, '🏅 累计完成 ' + top + ' 轮'),
                  h('button', {
                    className: 'spg-milestone-ok',
                    onClick: () => {
                      try { window.localStorage.setItem('sharkpig-games:milestone-seen', String(top)); } catch { /* ignore */ }
                      setTick((v) => v + 1);
                    },
                  }, '收下'),
                );
              })(),
        offlineBar,
        showGuide && window.innerHeight >= 680
          ? h('div', { className: 'spg-guide' },
              h('div', { className: 'spg-guide-t' }, '第一次用？'),
              h('div', null, '🍅 做番茄钟赚食材 · 🐷 饭点转盘'),
              h(
                'button',
                {
                  className: 'spg-guide-ok',
                  onClick: () => {
                    try { window.localStorage.setItem('sharkpig-games:seen-guide', '1'); } catch { /* ignore */ }
                    setShowGuide(false);
                  },
                },
                '知道啦',
              ),
            )
          : null,
        h('div', { className: 'spg-gauges' },
          statRow('饱食', sat, 'bowl'),
          statRow('水分', thi, 'drop'),
        ),
        (() => {
          const items = (c.meal && c.meal.wheel) || [];
          const canSpin = canSpinNow;
          const seg = 360 / Math.max(1, items.length);
          const ICON_COLORS = ['#fdf1df', '#fbe3c4', '#fdf1df', '#fbe3c4', '#fdf1df', '#fbe3c4', '#fdf1df', '#fbe3c4'];
          const disc = h('div', {
            className: 'spg-wheeldisc' + (wheelSpin ? ' spinning' : ''),
            style: { transform: 'rotate(' + wheelRot + 'deg)' },
          },
            h('div', { style: { width: '100%', height: '100%' }, dangerouslySetInnerHTML: { __html: wheelFaceSvg(items.length) } }),
            ...items.map((k, i) =>
              h('div', { key: k, className: 'spg-segwrap', style: { transform: 'rotate(' + (i * seg + seg / 2) + 'deg)' } },
                h('div', { className: 'spg-segpos', style: { transform: 'translate(-50%,-50%) translateY(-' + WHEEL_R_ICON + 'px) rotate(' + (-(wheelRot + i * seg + seg / 2)) + 'deg)' } }, foodImg(k, 30, (stCat[k] || {}).emoji)),
              ),
            ),
          );

          if (!wheelOpen) return null;   // 领饭入口在底部按钮栏，不画在桌上

          // 面板矮时整体缩小木牌，避免上下被裁
          const availH = Math.max(120, sceneH - 54 - 84);
          const boardScale = Math.min(1, availH / 252);
          return h('div', { className: 'spg-wheelwrap' },
            h('div', { className: 'spg-wheelboard', style: boardScale < 0.999 ? { transform: 'scale(' + boardScale.toFixed(3) + ')', transformOrigin: 'center center' } : null },
              (!(wheelMsg.indexOf('领到') === 0 && (window.__lastMeal && window.__lastMeal.got ? window.__lastMeal.got.key : ''))) ? h('div', { className: 'spg-wheelring' + (wheelSpin ? ' busy' : ''), style: { width: WHEEL_BOX + 'px', height: WHEEL_BOX + 'px' } },
                disc,
                h('div', { className: 'spg-pointer' }),
                h('button', {
                  className: 'spg-hub' + (wheelSpin ? ' busy' : ''),
                  onClick: spinWheel,
                  disabled: wheelSpin || !canSpin,
                }, wheelSpin ? '…' : canSpin ? '转' : '×'),
              ) : null,
              // 中奖卡片：绝对定位盖在转盘正中
              (wheelMsg.indexOf('领到') === 0 && (window.__lastMeal && window.__lastMeal.got ? window.__lastMeal.got.key : ''))
                ? (() => {
                    const pk = (window.__lastMeal && window.__lastMeal.got ? window.__lastMeal.got.key : '');
                    const it = (st && st.catalog && st.catalog[pk]) || {};
                    const col = { common: '普通', rare: '稀有', epic: '史诗', legendary: '传说' }[it.rarity] || '普通';
                    return h('div', {
                      className: 'spg-prize',
                      style: {
                        position: 'relative', width: '176px', padding: '14px 12px 12px', zIndex: 30,
                        background: 'radial-gradient(120% 80% at 34% 18%,#fffdf7,#fbf0d9 58%,#f0dfc0)',
                        border: '2px solid #4a2c14', borderRadius: '8px',
                        boxShadow: '0 0 0 1px #d8b170,0 10px 18px rgba(10,6,2,.5),inset 0 1px 0 #fff',
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px',
                      },
                    },
                      h('div', { style: { fontSize: '10px', fontWeight: 900, letterSpacing: '3px', color: '#9a6428', marginTop: '-2px' } }, '抽到啦'),
                      h('div', {
                        style: {
                          width: '68px', height: '68px', borderRadius: '10px',
                          background: 'radial-gradient(circle at 42% 30%,#fffefb,#fdf6e8 56%,#f1e2c4)',
                          border: '2px solid #c09a5c', overflow: 'hidden', display: 'flex',
                          alignItems: 'center', justifyContent: 'center',
                          boxShadow: 'inset 0 1px 1px rgba(255,255,255,.95),inset 0 -2px 3px rgba(150,105,60,.14),0 2px 4px rgba(120,80,40,.14)',
                        },
                      }, foodImg(pk, 64, it.emoji)),
                      h('div', { style: { fontSize: '15px', fontWeight: 900, color: '#3a2410', textShadow: '0 1px 0 rgba(255,255,255,.65)' } }, it.name),
                      h('div', { style: { fontSize: '10px', fontWeight: 700, color: '#8a5a2b', letterSpacing: '.3px' } },
                        col + ' · ' + (it.kind === 'snack' ? '饱食' : '水分') + ' +' + (it.value || 0)),
                      h('button', {
                        style: {
                          marginTop: '3px', padding: '4px 18px', fontFamily: 'inherit', fontSize: '11px',
                          fontWeight: 900, cursor: 'pointer', borderRadius: '3px', border: '1px solid #6b4526',
                          background: 'linear-gradient(180deg,#f2d79f,#d6ac69 55%,#b8893f)', color: '#3a2410',
                          boxShadow: 'inset 0 1px 0 rgba(255,248,226,.7),0 2px 0 #3a2113',
                        },
                        onClick: () => { window.__lastMeal = null; setWheelMsg(''); },   // 只关弹窗，转盘留着
                      }, '收下'),
                    );
                  })()
                : null,
            ),
            // 底部标签条：提示文字 + 收起（挂在木牌下方）
              (wheelMsg.indexOf('领到') === 0 && (window.__lastMeal && window.__lastMeal.got ? window.__lastMeal.got.key : ''))
                ? null
                : h('div', { className: 'spg-wheelfoot' },
                    wheelMsg
                      ? h('div', { className: 'spg-wheelmsg' }, wheelMsg)
                      : h('div', { className: 'spg-wheelmsg dim' },
                          h('span', { className: 'spg-wheelmsg-l1' },
                            unlimitedWheel ? '不限次数（调试）' : '饭票 ×' + mealTokens),
                          h('span', { className: 'spg-wheelmsg-l2' },
                            canSpin ? '点中间转一次' : nextMealText())),
                    h('button', {
                      className: 'spg-wheelclose',
                      onClick: () => { setWheelOpen(false); setWheelMsg(''); },
                    }, '收起'),
                  ),
          );
        })(),
        sel
          ? [sceneView, h('div', { className: 'spg-detailwrap spg-detailwrap-float' }, detail)]
          : owned.length
          ? [
              sceneView,
              showAll
                ? h('div', { className: 'spg-allwrap' },
                    h('div', { className: 'spg-all-head' },
                      h('span', null, '全部食材（点一个看详情）'),
                      h('button', { className: 'spg-all-x', onClick: () => setShowAll(false) }, '收起'),
                    ),
                    h('div', { className: 'spg-grid' }, ...slots),
                  )
                : null,
            ]
          : [emptyBackdrop, h('div', { className: 'spg-empty' },
              h('div', { className: 'spg-empty-emoji' }, '🍽'),
              h('div', { className: 'spg-empty-t' }, '食堂空空的'),
              h('div', { className: 'spg-empty-d' }, '做一轮番茄钟就能换来一份食材'),
              h('button', { className: 'spg-empty-btn', onClick: () => setWhich('pomodoro') }, '去赚第一份 →'),
            )],
        (() => {
          if (!sel) return null;
          const owned2 = selOwned;
          const order = ['common', 'rare', 'epic', 'legendary'];
          // 同类里必须存在更高稀有度的目标（例如传说没有饮料，就别显示）
          const ri = order.indexOf(sel.rarity);
          const hasTarget = Object.keys(stCat).some((k) => stCat[k].kind === sel.kind && order.indexOf(stCat[k].rarity) > ri);
          if (owned2 < 3 || ri < 0 || ri >= order.length - 1 || !hasTarget) return null;
          const nextLabel = { common: '稀有', rare: '史诗', epic: '传说' }[sel.rarity];
          return h('div', { className: 'spg-exrow' },
            h('button', {
              disabled: !!inflightRef.current['/exchange'],
              style: { opacity: inflightRef.current['/exchange'] ? 0.55 : 1 },
              className: 'spg-exchange',
              title: '消耗 3 份同类，合成 1 份更高稀有度',
              onClick: async () => {
                const res = await act('/exchange', { key: selected });
                setToast(res && res.ok ? '合成成功：' + res.got.item.name : '合不了');
                window.setTimeout(() => setToast(''), 3000);
              },
            }, '3 份换 1 份 → ' + nextLabel),
            h('span', { className: 'spg-exnote' }, '有 ' + owned2 + ' 份，可合成'),
          );
        })(),
        h('div', { className: 'spg-actions' },
          actionBtn('bowl',
            !sel ? (canSpinNow
              ? ('饭点转盘' + (unlimitedWheel ? '' : ' ×' + mealTokens))
              : nextMealText())
              : (moodNow && moodNow.code === 'faint' ? '喂它醒过来'
                : (sel.rarity === 'legendary' && !confirmLegend ? '喂给它（传说）' : '喂给它')),
            async () => {
              if (!sel) { if (!canSpinNow) return; setWheelMsg(''); setWheelOpen(true); return; }   // 未选中时这个按钮是转盘入口
              if (!sel) return;
              // 传说只有一份时先确认，避免点错把收藏喂掉
              if (sel.rarity === 'legendary' && (st.inventory[selected] || 0) <= 1 && !confirmLegend) {
                setConfirmLegend(true);
                window.setTimeout(() => setConfirmLegend(false), 4000);
                setToast('这是传说食材，只有一份，确定喂掉？再点一次确认');
                window.setTimeout(() => setToast(''), 4000);
                return;
              }
              setConfirmLegend(false);
              const it = sel;
              // 用户决定（2026-11-28）：取消「95 以上不许吃喝」的限制。
              // 吃到 100 也能继续点；数值由服务端夹在 100，前端不再拦。
              setNotice('');
              // 先起叠层再发请求（SPEC-A3：点下去立刻有反馈）。快速投喂已删除：
              // 任何相位下喂食都会播动画，所以叠层无条件起。
              startFly(selected);
              const tFeed = performance.now();
              const res = await act('/feed', { key: selected, mode: 'direct' });
              dbgEvent('feed.result', {
                key: selected,
                ok: !!(res && res.ok !== false),
                reason: (res && res.reason) || null,
                applied: (res && res.applied) || null,
                ms: Math.round(performance.now() - tFeed),
              });
              if (res && res.ok === false) {
                setFly(null);
                setNotice(
                  res.reason === 'too-full' ? '它已经吃不下了，等会儿再喂'
                    : res.reason === 'busy-eating' ? '它还在嚼上一口，等一下'
                      : res.reason === 'out-of-stock' ? '这份已经吃完了'
                        : '现在喂不了，等它闲下来',
                );
                return;
              }
              // 成功才关详情回列表（SPEC-A3：用户点了「喂给它」界面立刻响应）；失败保持详情并显示原因
              setSelected(null);
              const ap = (res && res.applied) || {};
              setToast(
                '饱食 +' + (ap.food || 0) + (ap.drink ? ' · 水分 +' + ap.drink : '') +
                (ap.overflow > 0 ? '（溢出 ' + ap.overflow + '）' : ''),
              );
              window.setTimeout(() => setToast(''), 3200);
            },
            { primary: true, disabled: sel ? selOwned <= 0 : !canSpinNow }),   // 未选中时是转盘入口，没票就禁用
          sel ? actionBtn('pin', placing ? '点桌面放下 →' : '放桌上', () => {
            if (!sel) return;
            const it = sel;
              // 同上：放桌上也不再按 95 拦（用户决定 2026-11-28）
            setNotice('');
            // 唯一一份传说：放桌上也是喂掉，必须再确认一次
            if (it.rarity === 'legendary' && (stInv[selected] || 0) <= 1 && !confirmLegend) {
              setConfirmLegend(true);
              window.setTimeout(() => setConfirmLegend(false), 4000);
              setNotice('这是唯一一份传说，真要放桌上喂掉？再点一次确认');
              return;
            }
            // 同一拍就关面板并进入投放态：用户点了就得立刻看到界面响应（SPEC-A3）
            setWhich(null);
            setPlacing(true);
          }, { disabled: !sel || selOwned <= 0 }) : null,
        ),
        notice ? h('div', { className: 'spg-note' }, notice) : null,
          placing ? h('div', { className: 'spg-note' }, '现在点桌面任意位置放下食物（按 Esc 取消）') : null,
      ], 280), flyNode);
    }

