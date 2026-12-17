      // ---------- V5 慢日子：TravelWorld（菜单「🍀 旅行」）----------
      if (which === 'travel') {
        return h(React.Fragment, null, root([
          head('🏡', '鲨猪的慢日子', '', moodBadgeNode),
          h(TravelWorld, { key: 'travel', st: st, act: act, setToast: setToast }),
        ], 720), flyNode);
      }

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
      // V5.2：日记搬到 V5 家，食堂只剩「食堂 / 委托」；旧的 diary 状态一律当食堂页处理。
      if (canteenTab === 'diary') { try { setCanteenTab('scene'); } catch (e) { /* ignore */ } }
      const canteenTabNow = canteenTab === 'diary' ? 'scene' : canteenTab;
      // 它出门时（V5 旅行 away）不能走 /feed；食堂显示寄便当入口（V7 BentoV7 见 39；旧 CanteenBento 见 89a 兜底）。
      // awayNow 由 50-panels-core 统一给出，顶部状态/奶蛙台词/委托页都吃同一个判断。
      // 状态可能缺字段（旧档/损坏），统一兜底，避免面板显示 NaN
      const sat = Number.isFinite(Number(c.satiety)) ? Number(c.satiety) : 80;
      const thi = Number.isFinite(Number(c.thirst)) ? Number(c.thirst) : 80;
      const fullGuard = Number.isFinite(Number(c.fullGuard)) ? Number(c.fullGuard) : 95;
      const allKeys = Object.keys(stCat || {});
      // 按目录顺序排列（不是存档 JSON 的键序）：木牌 / 图鉴 / 合成目标的位置永远稳定。
      const owned = allKeys.map((k) => [k, Number(stInv[k]) || 0]).filter(([k, n]) => n > 0 && stCat[k]);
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

      // 12 格图鉴（V4：不再是死代码。菜单按钮 / 空店都能翻开；所有食材都有名有图有状态）
      let lastSeen = 0;
      try { lastSeen = Number(window.localStorage.getItem('sharkpig-games:lastseen') || 0) || 0; } catch { /* ignore */ }
      const unlockedMap = st.unlocked || {};
      const unlockedCount = allKeys.filter((k) => !!unlockedMap[k]).length;
      // 菜单只摆「拥有过」的菜：现在有库存，或解锁过（吃完了也留着）；从没见过的不显示。
      const menuKeys = allKeys.filter((k) => (Number(stInv[k]) || 0) > 0 || Number(unlockedMap[k] || 0) > 0);
      const slots = menuKeys.map((k) => {
        const it2 = stCat[k] || {};
        const n = Number(stInv[k]) || 0;
        const r2 = rarOf(it2);
        const unlockedAt = Number(unlockedMap[k] || 0);
        const isNew = unlockedAt > lastSeen && Date.now() - unlockedAt < 7 * 24 * 3600 * 1000;
        // 菜单不渲染未见过的卡：只有 owned / seen 两态
        const stateCls = n > 0 ? ' owned' : ' seen';
        const meta = n > 0 ? '在架上' : '解锁了 · 吃完了';
        return h('button', {
          key: k,
          type: 'button',
          className: 'spg-slot ' + r2.cls + stateCls + (selected === k ? ' sel' : ''),
          title: it2.name + (n > 0 ? ' × ' + n : '（已解锁，现在没有）'),
          'aria-label': it2.name + '，' + r2.label + '，' + (n > 0 ? '有 ' + n + ' 份' : '解锁了但吃完了'),
          onClick: () => {
            setNotice('');
            setSelected(k);
            setShowAll(false);
          },
        },
          h('span', { className: 'spg-slot-rar ' + r2.cls, 'aria-hidden': 'true' }),
          h('span', { className: 'spg-slot-art' }, foodImg(k, 48, it2.emoji)),
          h('span', { className: 'spg-slot-name' }, it2.name),
          h('span', { className: 'spg-slot-meta' }, meta),
          n > 0 ? h('span', { className: 'spg-count', 'aria-hidden': 'true' }, '×' + n) : null,
          n <= 0 ? h('span', { className: 'spg-slot-seen', 'aria-hidden': 'true' }, '吃完了') : null,
          !dnd && isNew ? h('span', { className: 'spg-new' }, 'NEW') : null,
        );
      });

      // 合成：3 份同类 → 1 份同类更高一档（与 core/wheel.js 的 exchangePlan 同一规则；只做展示与触发）
      const exchangeInfo = (() => {
        if (!sel) return null;
        const order = ['common', 'rare', 'epic', 'legendary'];
        const ri = order.indexOf(sel.rarity);
        const ownedN = Number(stInv[selected]) || 0;
        if (ownedN < 3 || ri < 0 || ri >= order.length - 1) return null;
        const nextRarity = order[ri + 1];
        const targets = allKeys.filter((k) => stCat[k] && stCat[k].kind === sel.kind
          && stCat[k].rarity === nextRarity && (Number(stInv[k]) || 0) < 99);
        if (!targets.length) return null;
        return {
          ownedN,
          nextRarity,
          nextLabel: RAR[nextRarity].label,
          targetNames: targets.slice(0, 2).map((k) => stCat[k].name),
          targetCount: targets.length,
        };
      })();
      const doExchange = async () => {
        if (!exchangeInfo) return;
        const res = await act('/exchange', { key: selected });
        setToast(res && res.ok ? '合成成功：' + res.got.item.name : '合不了');
        window.setTimeout(() => setToast(''), 3000);
      };

      // —— 详情卡：大图 + 风味 + 图鉴进度 + 合成入口（合成不再是藏在流程里的死按钮）——
      const detail = sel
        ? h('div', { className: 'spg-detail pop rarity-' + rarOf(sel).cls },
            h('button', {
              className: 'spg-detailback',
              type: 'button',
              'aria-label': '返回食材列表',
              onClick: () => setSelected(null),
            }, '‹'),
            h('span', { className: 'spg-ribbon ' + rarOf(sel).cls }, rarOf(sel).label),
            h('div', { className: 'spg-frame' }, foodImg(selected, 72, sel.emoji)),
            h('div', { style: { minWidth: 0, flex: 1 } },
              h('div', { className: 'spg-name' }, sel.name),
              h('div', { className: 'spg-chips' },
                h('span', { className: 'spg-chip ghost' },
                  (sel.kind === 'snack' ? '零食' : '饮料') + ' · ' +
                  ((Number(stInv[selected]) || 0) > 0 ? '有 ' + (Number(stInv[selected]) || 0) + ' 份' : ((st.unlocked || {})[selected] ? '解锁了但吃完了' : '还没见过'))),
                h('span', { className: 'spg-effpill' + (sel.kind === 'drink' ? ' drink' : '') },
                  Ico(sel.kind === 'drink' ? 'drop' : 'bowl', { size: 11, color: '#fff' }),
                  (sel.kind === 'snack' ? '饱食' : '水分') + ' +' + (sel.value != null ? sel.value : 18),
                ),
              ),
              h('div', { className: 'spg-desc' }, sel.desc || CANTEEN_FLAVOR[selected] || '热乎乎的一份，刚好垫垫肚子。'),
              h('div', { className: 'spg-detail-foot' },
                h('span', null, '食材图鉴 '),
                h('b', null, unlockedCount + ' / ' + allKeys.length),
                h('span', null, ' · ' + ((st.unlocked || {})[selected] ? '已解锁' : '还没见过')),
              ),
              exchangeInfo
                ? h('div', { className: 'spg-exrow' },
                    h('button', {
                      className: 'spg-exchange',
                      type: 'button',
                      disabled: !!inflightRef.current['/exchange'],
                      title: '消耗 3 份同类，合成 1 份更高稀有度',
                      onClick: () => { void doExchange(); },
                    }, '3 份换 1 份 → ' + exchangeInfo.nextLabel),
                    h('span', { className: 'spg-exnote' },
                      '有 ' + exchangeInfo.ownedN + ' 份 · 可换 ',
                      h('b', null, exchangeInfo.nextLabel),
                      '（' + exchangeInfo.targetNames.join(' / ') + (exchangeInfo.targetCount > exchangeInfo.targetNames.length ? ' 等' : '') + '）',
                    ),
                  )
                : null,
            ),
          )
        : null;

      // ---------- 手绘小店 V4：整幅底图 + 前景柜台分层 + 主厨 + 贴在柜台上的有货木牌 ----------
      // 面板高度由 root() 的内联样式决定（340~500）；场景坐标/柜台线用同一公式算，底图 cover 后不跑位。
      const sceneH = Math.min(500, Math.max(340, maxH));
      // 底图 800x1000：按面板实际尺寸铺满（100% 100%），柜台线在图高 ≈61.7% 处，
      // 这样无论面板 340~470 高，柜台/木牌/操作栏的相对关系都成立，不会在矮屏上只剩 24px 柜台。
      const counterY = Math.round(sceneH * 0.617);
      const sceneVars = { '--spg-counter-y': counterY + 'px' };
      // 奶蛙厨师 4 款样式统一 520×600 画布（宽高比 0.867）：按「顶栏下沿 → 柜台顶」可用高度定高，
      // 高屏约 170×196，矮屏收小，帽顶永远不被顶栏切掉，脚被前景柜台自然挡住；换装不跳位。
      const chefH = Math.max(116, Math.min(196, Math.round(counterY - 98)));
      const chefW = Math.round(chefH * 520 / 600);

      const moodCodeRaw = (moodNow && moodNow.code) || 'ok';
      const moodCode = (moodCodeRaw === 'faint' || moodCodeRaw === 'hungry' || moodCodeRaw === 'thirsty'
        || moodCodeRaw === 'full' || moodCodeRaw === 'ok') ? moodCodeRaw : 'ok';
      // 出门时奶蛙只说「出门专属」的随机台词（不含状态/动作）；回家才按 mood 说原来的状态提醒。
      const moodSay = awayNow ? { text: awaySay, action: '', pick: '' } : (CANTEEN_MOOD_SAY[moodCode] || null);
      // 点鲨猪状态气泡：按它想吃的类型挑一份有货的（渴了先拿饮料，饿了先拿零食）
      const moodFood = (() => {
        if (!owned.length || !moodSay || !moodSay.pick) return null;
        const hit = owned.find(([k]) => stCat[k] && stCat[k].kind === moodSay.pick);
        return (hit || owned[0])[0];
      })();
      const openMoodFood = () => {
        if (!moodFood) return;
        setNotice('');
        setSelected(moodFood);
        setShowAll(false);
      };
      const sayClickable = !!(moodSay && moodSay.action && moodFood);

      const signBoard = (k, it2, cnt) => {
        const r = rarOf(it2);
        const lines = canteenNameLines(it2.name);
        const unlockedAt = Number(unlockedMap[k] || 0);
        const isNew = unlockedAt > lastSeen && Date.now() - unlockedAt < 7 * 24 * 3600 * 1000;
        return h('button', {
          key: k,
          type: 'button',
          className: 'spg-sign' + (selected === k ? ' sel' : '') + (r.cls !== 'common' ? ' ' + r.cls : ''),
          title: it2.name + ' × ' + cnt + '（' + r.label + '）',
          'aria-label': it2.name + '，' + r.label + '，有 ' + cnt + ' 份',
          'aria-pressed': selected === k,
          onClick: () => {
            setNotice('');
            setSelected(selected === k ? null : k);
          },
        },
          h('span', { className: 'spg-sign-board' },
            h('span', { className: 'spg-sign-pic' }, foodImg(k, 30, it2.emoji)),
            h('span', { className: 'spg-sign-stack' },
              ...lines.map((line, j) => h('span', { key: j, className: 'spg-sign-ch' }, line)),
            ),
            // 数量用明确的 ×N 药丸：比裸数字一眼能懂，也不遮食物图
            h('span', { className: 'spg-sign-n', 'aria-hidden': 'true' }, '×' + cnt),
          ),
          !dnd && isNew ? h('span', { className: 'spg-new' }, 'NEW') : null,
        );
      };

      // 发饭票时间：只写发放时间点（不再有"可领窗口"）
      const mealIssueText = (() => {
        const list = (c.meal && Array.isArray(c.meal.issueAt) && c.meal.issueAt.length)
          ? c.meal.issueAt
          : ((st.settings && Array.isArray(st.settings.mealIssueAt)) ? st.settings.mealIssueAt : []);
        const clean = list.map((x) => String(x || '')).filter(Boolean);
        return clean.length ? clean.join(' / ') : '12:00 / 17:30';
      })();
      const mealSignNode = h('div', { className: 'spg-meal-sign', title: '每天的发饭票时间' },
        h('span', { className: 'spg-meal-ico' }, Ico('ticket', { size: 11 })),
        h('span', { className: 'spg-meal-line' }, '发饭票：' + mealIssueText),
      );

      const menuBtnNode = h('button', {
        className: 'spg-allbtn',
        type: 'button',
        onClick: () => { setSelected(null); setNotice(''); setShowAll(true); },
        'aria-label': '翻开食材图鉴，已解锁 ' + unlockedCount + ' / ' + allKeys.length,
        'aria-haspopup': 'dialog',
        title: '翻开食材图鉴：12 道菜都在里面',
      },
        h('span', { className: 'spg-allbtn-ico' }, Ico('book', { size: 12 })),
        h('span', null, '菜单'),
      );

      // 背景整图 → 暗角/光点 → 主厨 → 前景柜台（同图裁切，盖住主厨下半身）→ 木牌
      const sceneView = h('div', {
        className: 'spg-scene mood-' + moodCode + (fly ? ' spg-biting' : ''),
        style: sceneVars,
      },
        h('div', { className: 'spg-bg', style: { backgroundImage: 'url("' + CANTEEN_BG_URL + '")' }, 'aria-hidden': 'true' }),
        h('div', { className: 'spg-vignette', 'aria-hidden': 'true' }),
        h('div', { className: 'spg-ambient', 'aria-hidden': 'true' },
          h('i'), h('i'), h('i'), h('i'), h('i'),
          h('i', { className: 'stm' }), h('i', { className: 'stm' }), h('i', { className: 'stm' }),
        ),
        // 空店时厨师退场（否则帽尖会从空店卡上方露一截）；有货才站柜台
        // 厨师是奶蛙（4 款样式），不承载 mood-*：饿晕/吃撑是鲨猪的状态，不画在厨师脸上
        owned.length
          ? h('div', {
              className: 'spg-chef' + (fly ? ' bite' : ''),
              'data-chef-style': chefStyle,
              style: { width: chefW + 'px', height: chefH + 'px' },
            },
              h(CanteenChef, { style: chefStyle, bite: !!fly }),
            )
          : null,
        h('div', { className: 'spg-counterfg', style: { backgroundImage: 'url("' + CANTEEN_BG_URL + '")' }, 'aria-hidden': 'true' }),
        // 空店时这两块让位给空店卡（卡里已有「先翻翻菜单」入口），避免半截按钮从卡片后露出来
        owned.length ? menuBtnNode : null,
        owned.length ? mealSignNode : null,
        // 鲨猪状态提醒：明确写“鲨猪”，不是厨师自己的心情；可点的照旧直接选中对应食物
        moodSay
          ? h(sayClickable ? 'button' : 'div', {
              className: 'spg-chefsay' + (sayClickable ? ' act' : ''),
              type: sayClickable ? 'button' : undefined,
              onClick: sayClickable ? openMoodFood : undefined,
              'data-v5-chef-away': awayNow ? '1' : undefined,
              'aria-label': awayNow ? moodSay.text : (sayClickable ? ('状态提醒：' + moodSay.text + '，' + moodSay.action) : ('状态提醒：' + moodSay.text)),
              title: sayClickable ? '点一下，给鲨猪挑一份' : undefined,
            },
              h('span', { className: 'spg-chefsay-t' }, moodSay.text),
              sayClickable ? h('span', { className: 'spg-chefsay-a' }, moodSay.action) : null,
            )
          : null,
        owned.length
          ? h('div', { className: 'spg-signs' }, ...owned.map(([k, cnt]) => signBoard(k, stCat[k], cnt)))
          : null,
      );

      const detailNode = sel
        ? h('div', { className: 'spg-detailwrap spg-detailwrap-float' }, detail)
        : null;

      // 空店：不换掉场景，只在柜台前放一张奶油纸卡；主角仍是同一间店
      const emptyNode = (!owned.length && !sel && !showAll)
        ? h('div', { className: 'spg-empty', role: 'region', 'aria-label': '食堂空空的' },
            h('div', { className: 'spg-empty-emoji', 'aria-hidden': 'true' }, '🥣'),
            h('div', { className: 'spg-empty-t' }, '食堂空空的'),
            h('div', { className: 'spg-empty-d' }, '做一轮番茄钟就能换来第一份食材；也可以先翻翻菜单，看看以后能吃到什么。'),
            h('button', {
              className: 'spg-empty-btn',
              type: 'button',
              onClick: () => setWhich('pomodoro'),
            }, '去赚第一份 →'),
            h('button', {
              className: 'spg-empty-menu',
              type: 'button',
              onClick: () => setShowAll(true),
            }, '先翻翻菜单'),
          )
        : null;

      // 食材图鉴 / 今日菜单：12 道菜全部可翻看（含没见过的）。没解锁也能看，不再靠"挂满木牌"才见得到。
      const menuNode = showAll
        ? h('div', {
            className: 'spg-allwrap',
            role: 'dialog',
            'aria-label': '食材图鉴',
            'aria-modal': 'false',
            onClick: (e) => { if (e.target === e.currentTarget) setShowAll(false); },
          },
            h('div', { className: 'spg-menubook' },
              h('div', { className: 'spg-all-head' },
                h('span', { className: 'spg-all-kicker' }, '今日菜单'),
                h('span', { className: 'spg-all-cnt' }, '已解锁 ' + unlockedCount + ' / ' + allKeys.length),
                h('button', {
                  className: 'spg-all-x',
                  type: 'button',
                  onClick: () => setShowAll(false),
                  'aria-label': '合上菜单',
                }, '合上'),
              ),
              slots.length
                ? h(React.Fragment, null,
                    h('div', { className: 'spg-all-sub' },
                      h('span', null, '点一道看看'),
                      ...['common', 'rare', 'epic', 'legendary'].map((r) => h('span', { key: r, className: 'spg-legend-i' },
                        h('i', { className: 'spg-legend-dot ' + r, 'aria-hidden': 'true' }),
                        RAR[r].label,
                      )),
                      h('span', { className: 'spg-all-tip' }, '只摆解锁过的菜'),
                    ),
                    h('div', { className: 'spg-grid' }, ...slots),
                    h('div', { className: 'spg-all-foot' }, '吃过的、见过的都在这儿；没解锁的，等端上来再算'),
                  )
                : h('div', { className: 'spg-menu-empty' },
                    h('div', { className: 'spg-menu-empty-emoji', 'aria-hidden': 'true' }, '🍽️'),
                    h('div', { className: 'spg-menu-empty-t' }, '菜单还是空的'),
                    h('div', { className: 'spg-menu-empty-d' }, '还没解锁任何菜。去做一轮番茄钟，或等它端上第一道菜。'),
                    h('button', {
                      className: 'spg-empty-btn',
                      type: 'button',
                      onClick: () => { setShowAll(false); setSelected(null); setWhich('pomodoro'); },
                    }, '去做一轮番茄钟 ›'),
                  ),
            ),
          )
        : null;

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
        className: 'spg-tab' + (canteenTabNow === key ? ' on' : ''),
        'aria-selected': canteenTabNow === key,
        onClick: () => {
          if (canteenTabNow === key) return;
          if (key === 'scene') resetTalk();   // 切回食堂：收掉对话纸，避免下次打开残留
          setCanteenTab(key);
        },
      },
        h('span', { className: 'spg-tab-t' }, label),
        badge ? h('span', { className: 'spg-tab-badge' }, String(badge)) : null,
      );

      // 页签条紧贴标题栏下方：食堂页签里绝对定位挂上去，不改像素场景的任何坐标。
      // 两枚木牌（食堂 / 委托）：日记搬到 V5 家（床边日记本），这里不再有第三枚。
      const canteenTabs = h('div', { className: 'spg-tabs', role: 'tablist', 'aria-label': '食堂页签' },
        tabBtn('scene', '食堂'),
        tabBtn('quests', '委托', !awayNow && questBadge > 0 ? questBadge : ''),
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
          h('div', { className: 'spg-sheet-head' },
            h('span', { className: 'spg-sheet-kicker' }, '鲨猪想听你讲'),
            h('span', { className: 'spg-sheet-dot', 'aria-hidden': 'true' }, '●'),
          ),
          h('div', { className: 'spg-sheet-q' }, String(q.text || '讲给我听')),
          h('div', { className: 'spg-sheet-turns' },
            turns.map((turn, i) => h('div', {
              key: i,
              className: 'spg-turn ' + (turn && turn.who === 'user' ? 'spg-turn-me' : 'spg-turn-pig'),
            },
              h('span', { className: 'spg-who' }, turn && turn.who === 'user' ? '你' : '鲨猪'),
              h('span', { className: 'spg-turn-txt' }, String((turn && turn.text) || '')),
            )),
            t.thinking
              ? h('div', { className: 'spg-turn spg-turn-pig spg-thinking' },
                  h('span', { className: 'spg-who' }, '鲨猪'),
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
        const boardHead = (label, cnt, pct) => h('div', { className: 'spg-board-head' },
          h('span', { className: 'spg-board-pin', 'aria-hidden': 'true' }),
          h('span', { className: 'spg-board-lbl' }, label),
          h('span', { className: 'spg-board-cnt' }, cnt),
          typeof pct === 'number'
            ? h('span', { className: 'spg-board-bar', 'aria-hidden': 'true' },
                h('i', { style: { width: Math.max(0, Math.min(100, pct)) + '%' } }))
            : null,
        );
        const boardFoot = (text) => h('div', { className: 'spg-board-foot', 'aria-live': 'polite' },
          h('span', { className: 'spg-board-foot-star', 'aria-hidden': 'true' }, '✦'),
          h('span', null, text),
        );
        if (awayNow) {
          return h('div', { className: 'spg-board spg-board-blank spg-board-away', role: 'region', 'aria-label': '委托布告栏', 'data-v5-quests-away': '1' },
            boardHead('今日委托', '0 张', null),
            h('div', { className: 'spg-board-scroll spg-board-scroll-empty' },
              h('div', { className: 'spg-board-empty' },
                h('div', { className: 'spg-board-emoji', 'aria-hidden': 'true' }, '🧳'),
                h('div', { className: 'spg-board-t' }, '鲨猪不在家，暂无委托'),
                h('div', { className: 'spg-board-d' }, '它出门旅行了，等回来再看新的委托吧。'),
                h('button', {
                  className: 'spg-board-go', type: 'button',
                  onClick: () => { resetTalk(); setCanteenTab('scene'); },
                }, '回食堂看看 ›'))),
            boardFoot('等它回家就贴新委托'),
          );
        }
        if (!questList.length) {
          return h('div', { className: 'spg-board spg-board-blank', role: 'region', 'aria-label': '委托布告栏' },
            boardHead('今日委托', '0 张', 0),
            h('div', { className: 'spg-board-scroll spg-board-scroll-empty' },
              h('div', { className: 'spg-board-empty' },
                h('div', { className: 'spg-board-emoji' }, '📌'),
                h('div', { className: 'spg-board-t' }, '布告栏还空着'),
                h('div', { className: 'spg-board-d' }, '过一会儿再来看看，猪还在写。'),
                h('button', {
                  className: 'spg-board-go', type: 'button',
                  onClick: () => { resetTalk(); setCanteenTab('scene'); },
                }, '回食堂看看 ›'))),
            boardFoot(footText));
        }
        if (questAllClaimed || (questsData.allDone && !questList.some((q) => !q.claimed))) {
          return h('div', { className: 'spg-board spg-board-blank', role: 'region', 'aria-label': '委托布告栏' },
            boardHead('今日委托', questClaimed + '/' + questList.length + ' 已盖章', 100),
            h('div', { className: 'spg-board-scroll spg-board-scroll-empty' },
              h('div', { className: 'spg-board-empty spg-board-empty-done' },
                h('div', { className: 'spg-board-emoji' }, '🐷'),
                h('div', { className: 'spg-board-t' }, '今日的三件事都做完了'),
                h('div', { className: 'spg-board-d' }, '去喝口水吧，剩下的时间随你。'),
                h('button', {
                  className: 'spg-board-go', type: 'button',
                  onClick: () => { resetTalk(); setCanteenTab('scene'); },
                }, '回食堂看看 ›'))),
            boardFoot(footText));
        }
        const expandedQuest = questOpen ? questList.filter((q) => q.id === questOpen)[0] : null;
        const expanded = !!(expandedQuest && talk && talk.id === questOpen);
        const nodes = expanded
          ? questList.filter((q) => q.id !== questOpen).map(questStrip).concat([talkSheet(expandedQuest)])
          : questList.map(questNote);
        const pct = questList.length ? Math.round((questList.filter((q) => questIsDone(q)).length / questList.length) * 100) : 0;
        return h('div', { className: 'spg-board' + (expanded ? ' spg-board-open' : ''), role: 'region', 'aria-label': '委托布告栏' },
          boardHead('今日委托', questClaimed + '/' + questList.length + ' 已盖章', pct),
          h('div', { className: 'spg-board-scroll' }, ...nodes),
          boardFoot(footText),
        );
      };

      const headNode = head('🐷', '猪猪食堂', '图鉴 ' + unlockedCount + '/' + allKeys.length, moodBadgeNode);
      // 两页共用同一条 V4 木梁：标题 / 两条状态 / 两枚页签；尺寸完全一致，只换下方内容。
      // 出门时不再显示“现在的它”的饱食/水分（数值仍留在存档里，归来结算照旧）。
      const gaugesNode = awayNow ? null : h('div', { className: 'spg-gauges' },
        statRow('饱食', sat, 'bowl'),
        statRow('水分', thi, 'drop'),
      );
      const questHeadNode = head('🐷', '猪猪食堂', awayNow ? '委托' : (questList.length ? ('委托 ' + questClaimed + '/' + questList.length) : '委托'), moodBadgeNode);

      // 委托页签：场景、转盘、食材详情全部不渲染；同一条木梁 + 顶部页签 + 布告栏。
      if (canteenTabNow === 'quests') {
        return h(React.Fragment, null, root([
          offlineBar,
          h('div', { className: 'spg-top' }, questHeadNode, gaugesNode, canteenTabs),
          questBoard(),
        ], 340), flyNode);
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
              h('div', null, '🍅 做番茄钟赚食材 · 🐷 饭点转盘 · 📖 菜单翻 12 道菜'),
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
        h('div', { className: 'spg-top' },
          headNode,
          gaugesNode,
          canteenTabs,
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

          // 面板矮时整体缩小木牌，避免上下被裁（V4：顶栏 92 + 操作栏 50 + 底部标签约 30）
          const availH = Math.max(120, sceneH - 92 - 50 - 30);
          const boardScale = Math.min(1, availH / 246);
          const prizeKey = (window.__lastMeal && window.__lastMeal.got ? window.__lastMeal.got.key : '');
          const winNow = wheelMsg.indexOf('领到') === 0 && !!prizeKey;
          const wheelHeadText = wheelSpin ? '转盘正在转…'
            : winNow ? '抽到啦'
              : (canSpin ? '今日吃点什么？' : nextMealText());
          const wheelHeadSub = wheelSpin ? '转到哪道，就带走哪道'
            : winNow ? '已经放进背包，慢慢吃'
              : (canSpin ? '点中间开转 · 12 道拿手菜' : '饭票发下来就能转');
          return h('div', { className: 'spg-wheelwrap' },
            h('div', { className: 'spg-wheelboard', style: boardScale < 0.999 ? { transform: 'scale(' + boardScale.toFixed(3) + ')', transformOrigin: 'center center' } : null },
              winNow ? null : h('div', { className: 'spg-wheelhead' },
                h('div', { className: 'spg-wheelhead-t' }, wheelHeadText),
                h('div', { className: 'spg-wheelhead-s' }, wheelHeadSub),
              ),
              (!winNow) ? h('div', { className: 'spg-wheelring' + (wheelSpin ? ' busy' : ''), style: { width: WHEEL_BOX + 'px', height: WHEEL_BOX + 'px' } },
                disc,
                h('div', { className: 'spg-pointer' }),
                h('button', {
                  className: 'spg-hub' + (wheelSpin ? ' busy' : ''),
                  onClick: spinWheel,
                  disabled: wheelSpin || !canSpin,
                }, wheelSpin ? '…' : canSpin ? '转' : '×'),
              ) : null,
              // 中奖卡片：只留下这一张卡（转盘隐藏），卡片在木板内、只有一个「收下」
              winNow
                ? (() => {
                    const pk = prizeKey;
                    const it = (st && st.catalog && st.catalog[pk]) || {};
                    const col = { common: '普通', rare: '稀有', epic: '史诗', legendary: '传说' }[it.rarity] || '普通';
                    return h('div', { className: 'spg-prize' },
                      h('div', { className: 'spg-prize-kicker' }, '抽到啦'),
                      h('div', { className: 'spg-prize-pic' }, foodImg(pk, 82, it.emoji)),
                      h('div', { className: 'spg-prize-name' }, it.name),
                      h('div', { className: 'spg-prize-meta ' + (it.rarity || 'common') },
                        col + ' · ' + (it.kind === 'snack' ? '饱食' : '水分') + ' +' + (it.value || 0)),
                      h('div', { className: 'spg-prize-desc' }, it.desc || CANTEEN_FLAVOR[pk] || '已经放进背包，慢慢吃。'),
                      h('button', {
                        className: 'spg-prize-btn',
                        type: 'button',
                        onClick: () => { window.__lastMeal = null; setWheelMsg(''); },   // 只关弹窗，转盘留着
                      }, '收下'),
                    );
                  })()
                : null,
            ),
            // 底部标签条：提示文字 + 收起（挂在木牌下方）
              winNow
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
        sceneView,
        emptyNode,
        detailNode,
        menuNode,
        // V7「后厨木桌小仪式」：39-bento-v7.js 的 BentoV7 接管寄便当/空饭盒回执（away 入口与回执锚点不变）。
        // 89a 旧 CanteenBento 保留作兜底；新组件缺失时照旧可寄。
        h(typeof BentoV7 === 'function' ? BentoV7 : CanteenBento, { key: 'bento', st: st, act: act, setToast: setToast, away: awayNow }),
        h('div', { className: 'spg-actions' },
          actionBtn('bowl',
            awayNow && sel ? '它出门了'
              : (!sel ? (canSpinNow
                ? ('饭点转盘' + (unlimitedWheel ? '' : ' ×' + mealTokens))
                : nextMealText())
                : (moodNow && moodNow.code === 'faint' ? '喂它醒过来'
                  : (sel.rarity === 'legendary' && !confirmLegend ? '喂给它（传说）' : '喂给它'))),
            async () => {
              if (awayNow && sel) { setNotice('它出门了，给它寄一份便当吧。'); return; }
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
              // 用户 2026-12-17：点「喂给它」就开始喂，食堂立刻关闭（SPEC-A3 的「关闭食堂面板」）。
              // 先关面板再起叠层/发请求；后面若 /feed 失败，再把食堂重新打开并显示原因。
              setWhich(null);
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
                try { window.__spgDomFly = false; } catch { /* ignore */ }
                setWhich('canteen');
                setNotice(
                  res.reason === 'too-full' ? '它已经吃不下了，等会儿再喂'
                    : res.reason === 'busy-eating' ? '它还在嚼上一口，等一下'
                      : res.reason === 'out-of-stock' ? '这份已经吃完了'
                        : '现在喂不了，等它闲下来',
                );
                return;
              }
              // 成功：保持关闭（点击时已经关掉食堂）；失败路径已在上面重新打开食堂并显示原因。
              setSelected(null);
              const ap = (res && res.applied) || {};
              setToast(
                '饱食 +' + (ap.food || 0) + (ap.drink ? ' · 水分 +' + ap.drink : '') +
                (ap.overflow > 0 ? '（溢出 ' + ap.overflow + '）' : ''),
              );
              window.setTimeout(() => setToast(''), 3200);
            },
            { primary: true, disabled: (awayNow && !!sel) || (sel ? selOwned <= 0 : !canSpinNow) }),   // 未选中时是转盘入口，没票就禁用；away 时不能喂
          sel ? actionBtn('pin', placing ? '点桌面放下 →' : '放桌上', () => {
            if (!sel) return;
            if (awayNow) { setNotice('它出门了，给它寄一份便当吧。'); return; }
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
          }, { disabled: awayNow || !sel || selOwned <= 0 }) : null,
        ),
        notice ? h('div', { className: 'spg-note' }, notice) : null,
          placing ? h('div', { className: 'spg-note' }, '现在点桌面任意位置放下食物（按 Esc 取消）') : null,
      ], 340), flyNode);
    }
