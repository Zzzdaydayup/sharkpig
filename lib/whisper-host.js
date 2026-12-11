/**
 * lib/whisper-host.js —— R71 独立碎碎念时钟（从 index.js 拆出）
 *
 * 只决定“什么时候让它自己说一句”，文案/模型在 adapters/dsh/chat-llm.js。
 * 不新增实例判定；所有状态都通过 getter 现读。
 */
import { askWhisper } from '../adapters/dsh/chat-llm.js';
import { MEME_NAMES } from '../core/memes.js';
import { quietHourValue } from '../core/mood.js';

export function createWhisperHost({ ctx, getState, P, say, getOpenAt }) {
  let nextWhisperAt = 0;
  const everyMs = () => {
    const s = P();
    const min = Math.max(5, Math.min(180, Math.floor(Number(s.settings && s.settings.whisperEveryMin) || 30)));
    return min * 60_000;
  };
  nextWhisperAt = Date.now() + everyMs();

  function maybeWhisper(_moodRes, nowT) {
    const s = P();
    if (!(s.settings && s.settings.whisperEnabled)) return;
    if (nowT < nextWhisperAt) return;
    nextWhisperAt = nowT + everyMs();
    // 专注/勿扰/面板/深夜不打扰；不开动作锁，只冒一个气泡。
    if (s.phase !== 'idle' || (s.settings && s.settings.dnd) || getOpenAt()) return;
    if (quietHourValue(new Date(nowT).getHours())) return;
    const state = getState();
    void (async () => {
      const facts = {
        clock: new Date(nowT).toTimeString().slice(0, 5),
        phase: s.phase,
        dnd: false,
        satiety: state.canteen && state.canteen.satiety,
        thirst: state.canteen && state.canteen.thirst,
      };
      let text = '（嘟囔）……今天也没什么大事。';
      let image = '';
      try {
        const r = await askWhisper(ctx, { settings: s.settings, facts });
        if (r.ok) text = r.text;
      } catch { /* 模型失败就用兜底句 */ }
      if (s.settings.whisperImage && Math.random() < 0.5) {
        image = '/sharkpig-games/meme/' + encodeURIComponent(MEME_NAMES[Math.floor(Math.random() * MEME_NAMES.length)]) + '.png';
      }
      await say(text, 6000, image);
    })();
  }
  return maybeWhisper;
}
