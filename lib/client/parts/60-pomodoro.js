      // ---------- 番茄钟面板 ----------
      if (which === 'pomodoro') {
        const cls = phase === 'break' ? 'break' : phase === 'paused' ? 'pausd' : phase === 'focus' ? 'focus' : 'idle';

      return root([
          head('🍅', '番茄钟', null, moodBadgeNode),
          offlineBar,
          phase === 'paused'
            ? h('div', { className: 'spg-resume' },
                h('span', null, '已暂停 · 还剩 ' + fmt(ms)),
                h('button', { className: 'spg-resume-btn', onClick: () => act('/resume') }, '继续'),
              )
            : null,
          phase === 'idle'
            ? h('div', { className: 'spg-stepper' },
                h('button', { className: 'spg-step', onClick: () => { minutesTouched.current = true; setMinutes((m) => Math.max(25, m - 5)); } }, '−'),
                h('div', { className: 'spg-stepval' }, minutes + ' 分'),
                h('button', { className: 'spg-step', onClick: () => { minutesTouched.current = true; setMinutes((m) => Math.min(120, m + 5)); } }, '+'),
              )
            : (() => {
                const total = Math.max(1, Number(st.totalMs) || (Number(st.focusSec) || 1500) * 1000);
                const pct = Math.max(0, Math.min(100, Math.round((1 - Math.max(0, ms) / total) * 1000) / 10));
                // 标签放在圆环外面，否则会压在弧线上
                return h(React.Fragment, null,
                  h('div', { className: 'spg-diallabel' },
                    phase === 'break' ? '休息中 · 还剩' : phase === 'paused' ? '已暂停 · 还剩' : '专注中 · 还剩'),
                  h('div', { className: 'spg-dial ' + cls, style: { '--p': pct } },
                    h('div', { className: 'spg-dial-in' }, h('div', { className: 'spg-big ' + cls }, fmt(ms))),
                  ),
                );
              })(),
          h('div', { className: 'spg-actions' },
            phase === 'idle'
              ? actionBtn('play', busy ? '…' : '开始专注', async () => {
                  const res = await act('/start', { focusSec: minutes * 60 });
                  if (res && res.ok === false) {
                    setToast(res.reason === 'busy' ? '已经在专注啦' : '现在开不了新的');
                  } else {
                    minutesTouched.current = false;
                    setToast('已开始 ' + minutes + ' 分钟，它会站着陪你');
                  }
                  window.setTimeout(() => setToast(''), 3200);
                }, { primary: true, disabled: busy })
              : null,
            phase === 'focus' ? actionBtn('pause', '暂停', () => act('/pause')) : null,
            phase === 'paused' ? actionBtn('play', busy ? '…' : '继续', () => act('/resume'), { primary: true, disabled: busy }) : null,
            phase === 'break'
              ? actionBtn('play', st.breakLong ? '长休息 · 开始下一轮' : '开始下一轮', () => act('/start', { focusSec: minutes * 60 }), { primary: true })
              : null,
            phase === 'break' ? actionBtn('skip', '跳过休息', () => act('/skip')) : null,
            phase === 'focus' || phase === 'paused'
              ? h('button', {
                  className: 'spg-linkbtn' + (confirmAbandon ? ' danger' : ''),
                  onClick: () => {
                    if (!confirmAbandon) {
                      setConfirmAbandon(true);
                      window.setTimeout(() => setConfirmAbandon(false), 4000);
                      setNotice('放弃这一轮没有奖励，确定吗？再点一次确认');
                      return;
                    }
                    setConfirmAbandon(false);
                    void act('/abandon').then((r) => {
                      const left = (r && r.undoAbandon && r.undoAbandon.remainMs) || 0;
                      setUndoMs(left);
                      setUndoShow(true);
                      window.setTimeout(() => setUndoShow(false), 6000);
                    });
                  },
                }, confirmAbandon ? '真的放弃' : '放弃本轮')
                : null,
          ),
        ], 252);
      }

