#!/usr/bin/env node
/**
 * 安装角色包时顺带修复 dsh-pet 的已知问题（幂等，可重复运行）。
 *
 *  1. 切换动画时整只角色白闪
 *     根因（2026-12-02 审计）：dsh-pet 客户端确实做了 A/B 双缓冲，但上游是「先给新层加
 *     is-front（不透明）、再摘旧层」，中间没有空窗；而本仓库 2026-11-27 的第一版补丁把
 *     「加 is-front」推迟到 rAF×2，却让「摘 is-front」同步执行 —— 于是有 2~3 帧
 *     两个 <video> 的 opacity 都是 0，露出的就是页面底色（浅色主题下=白闪）。
 *     而且旧检查只认 marker 存在，所以补丁器会一直报"已就位"，把 bug 藏起来。
 *     修法（v2）：**先加新层、旧层留着垫底**（同时给两层显式 z-index），等新层
 *     requestVideoFrameCallback 报出首帧后再撤旧层 —— 任何一帧都至少有一层有画面。
 *
 *  2. 工作状态卡死（气泡常驻 + 动画无限循环）
 *  3. 点击打不断工作状态（点了它，动作做完又被拉回"忙起来了"）
 *  4. 第三方菜单项被塞进「更多」
 *
 * 只改本机的 node_modules 内文件，不动 npm 包本身；插件更新后重跑本脚本即可。
 *
 * 用法：
 *   node tools/patch-client.mjs                # 自动定位 DSH_HOME 下的 dsh-pet
 *   node tools/patch-client.mjs <client.js>    # 指定文件
 *   node tools/patch-client.mjs --check        # 只检查（不通过退出码 2），可当门禁
 *   node tools/patch-client.mjs --list         # 逐条显示命中情况
 *   node tools/patch-client.mjs --restore      # 从备份回滚
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ────────────────────────────── 白闪（v2）：先加后撤 + 首帧门控 + 垫底层 ──────────────────────────────

/** 补丁标记。同时作为「v3 已就位」的判据（但 --check 还会复核顺序，不只看标记）。 */
const REVEAL_MARK = '/* [sharkpig] reveal-v3 */';
/** 旧版的 helper（v2：先加新层、首帧后再撤旧层）——会有 1~3 帧两层同时不透明=拖影，升级时整段替换 */
const OLD_HELPER_RE = /\/\* \[sharkpig\] reveal-v2 \*\/\(\(\) => \{[\s\S]*?\n\}\)\(\);\n/;
/** 旧层的「立即摘 is-front」——只认"整行就是这一句"的形态（helper 里的 try{...} 不算） */
const IMMEDIATE_REMOVE_RE = /^[ \t]*outgoing\.classList\.remove\("is-front"\);[ \t]*$/m;
const REVEAL_CALL = /__spgReveal\(\s*([A-Za-z_$][\w$]*)\s*,\s*outgoing\s*\)/;

/**
 * 注入的双缓冲揭示函数。放在 bundle 的 IIFE 开头（与调用点同作用域）。
 *
 * 不变式：**切换的同一帧里完成「加新层 + 撤旧层」**。
 *   · 只加新层不撤旧 → 两层都不透明，姿态不同时就是**拖影**（2026-12-02 用户反馈）；
 *   · 只撤旧层不加新 → 露页面底色，就是**白闪**（上一版修过的那个 bug）；
 *   · 所以在同一个 requestVideoFrameCallback 里两件事一起做：那一刻新层已有画面，
 *     旧层同时消失，既不空窗也不重影。没有 rVFC 就退化成 rAF×2，兜底 400ms。
 */
function revealHelperSource() {
  return `${REVEAL_MARK}(() => {
	const spgReveal = (el, outgoing) => {
		try {
			if (!el) return;
			const hasOut = !!outgoing && outgoing !== el;
			let done = false;
			const swap = () => {
				if (done) return;
				done = true;
				try { el.style.zIndex = "1"; if (hasOut) outgoing.style.zIndex = "0"; } catch {}
				try { el.classList.add("is-front"); } catch {}
				if (hasOut) {
					try { outgoing.classList.remove("is-front"); } catch {}
					try { outgoing.style.zIndex = ""; } catch {}
				}
				try { el.style.zIndex = ""; } catch {}
			};
			if (typeof el.requestVideoFrameCallback === "function") {
				el.requestVideoFrameCallback(() => swap());
				setTimeout(swap, 400);
			} else if (typeof requestAnimationFrame === "function") {
				requestAnimationFrame(() => requestAnimationFrame(swap));
				setTimeout(swap, 400);
			} else {
				setTimeout(swap, 32);
			}
		} catch {
			try { if (el) el.classList.add("is-front"); } catch {}
		}
	};
	if (typeof window !== "undefined") window.__spgReveal = spgReveal;
	globalThis.__spgReveal = spgReveal;
})();
`;
}

/** 上游/旧补丁的「加 is-front」形态 → __spgReveal(新层, 旧层) */
function applyRevealSwap(text) {
  const notes = [];
  // 旧版 v2 helper：整段移除，稍后注入 v3（否则文件里两份 spgReveal 定义，行为取决于注入顺序，太脆）
  if (OLD_HELPER_RE.test(text)) {
    text = text.replace(OLD_HELPER_RE, '');
    notes.push('reveal: 移除旧版 v2 helper（先加后撤 → 同帧交换）');
  }
  if (REVEAL_CALL.test(text)) {
    notes.push('reveal: 调用点已是 v2');
  } else {
    // (a) 第一版补丁留下的延迟加类（rAF×2 的 promise）
    const v1 = /\/\* \[sharkpig\] wait-first-frame \*\/[^\n]*?\.then\(\(\) => ([A-Za-z_$][\w$]*)\.classList\.add\("is-front"\)\);/;
    const m1 = v1.exec(text);
    if (m1) {
      text = text.replace(v1, '__spgReveal($1, outgoing);');
      notes.push('reveal: 拆掉旧补丁的 rAF×2 延迟');
    } else {
      // (b) 上游形态：紧跟在 `const outgoing = elementOf(front);` 之后的那次加类
      const v0 = /const outgoing = elementOf\(front\);([\s\S]{0,600}?)\b([A-Za-z_$][\w$]*)\.classList\.add\("is-front"\);/;
      const m0 = v0.exec(text);
      if (!m0) return { text, status: 'miss', notes };
      text = text.replace(m0[0], m0[0].replace(`${m0[2]}.classList.add("is-front");`, `__spgReveal(${m0[2]}, outgoing);`));
      notes.push('reveal: 上游形态 → 先加后撤');
    }
  }

  // 旧层的「立即摘 is-front」必须去掉：改由 reveal 在新层首帧后撤销
  if (IMMEDIATE_REMOVE_RE.test(text)) {
    text = text.replace(IMMEDIATE_REMOVE_RE, '/* [sharkpig] 旧层由 __spgReveal 在新层首帧后撤下（本行原为同步摘除，会造成 2~3 帧全空） */');
    notes.push('reveal: 去掉旧层同步摘除');
  }

  // 注入 helper（放在 IIFE 开头，与调用点同作用域）
  if (!text.includes(REVEAL_MARK)) {
    const head = /^(;?\(\(\)=>\{\s*\n)/.exec(text);
    if (!head) return { text, status: 'miss', notes: [...notes, 'reveal: 找不到 bundle IIFE 开头，无法注入 helper'] };
    text = head[1] + revealHelperSource() + text.slice(head[1].length);
    notes.push('reveal: 注入 helper');
  }
  return { text, status: 'applied', notes };
}

/** CSS：切前台时不要交叉淡入（半透明叠加会让整只角色变淡） */
const FADE_MARK = '/* [sharkpig] no-crossfade */';
function applyNoCrossfade(text) {
  if (text.includes(FADE_MARK)) return { text, status: 'already' };
  const i = text.indexOf('.dsh-pet-video{');
  if (i < 0) return { text, status: 'miss' };
  const end = text.indexOf('}', i);
  if (end < 0) return { text, status: 'miss' };
  const seg = text.slice(i, end + 1);
  if (seg.includes('transition:none')) return { text, status: 'already' };
  if (!/transition:opacity/.test(seg)) return { text, status: 'miss' };
  const fixed = seg.replace(/transition:opacity[^;}]*;/, `${FADE_MARK}transition:none;`);
  return { text: text.slice(0, i) + fixed + text.slice(end + 1), status: 'applied' };
}

// ────────────────────────────── 其它结构型补丁（与白闪无关，保持原样） ──────────────────────────────

const OLD_WS = `\t\t\tconst rotating = !terminal && Array.isArray(slot) && slot.length > 1;
\t\t\tsetOnce(terminal || rotating);
\t\t\tsetAnim(name);
\t\t}, [workStatusTick]);`;

const NEW_WS = `\t\t\tconst rotating = !terminal && Array.isArray(slot) && slot.length > 1;
\t\t\tsetOnce(terminal || rotating);
\t\t\tsetAnim(name);
\t\t\t// [sharkpig patch] 非终态卡住 60s 就收起气泡并回落待机
\t\t\tif (window.__dshPetWsWatch) {
\t\t\t\twindow.clearTimeout(window.__dshPetWsWatch);
\t\t\t\twindow.__dshPetWsWatch = null;
\t\t\t}
\t\t\tif (!terminal) {
\t\t\t\tconst watched = workStatus.state;
\t\t\t\twindow.__dshPetWsWatch = window.setTimeout(() => {
\t\t\t\t\twindow.__dshPetWsWatch = null;
\t\t\t\t\tconst cur = workStatusRef.current;
\t\t\t\t\tif (!cur || cur.state !== watched) return;
\t\t\t\t\tif (cur.state === "success" || cur.state === "error") return;
\t\t\t\t\twindow.__dshPetWsHold = Date.now();
\t\t\t\t\tsetWorkBubbleOn(false);
\t\t\t\t\tsetOnce(true);
\t\t\t\t\tif (animations.idle.length) setAnim(pick(animations.idle, animRef.current));
\t\t\t\t\tsetSeq((s) => s + 1);
\t\t\t\t}, 60000);
\t\t\t}
\t\t}, [workStatusTick]);`;

const OLD_HOLD_RESUME = `\t\tconst resumeWorkStatusAnim = () => {
\t\t\tif (frozenRef.current) return false;`;
const NEW_HOLD_RESUME = `\t\tconst resumeWorkStatusAnim = () => {
\t\t\tif (frozenRef.current) return false;
\t\t\t// [sharkpig patch] 用户刚点过：5 分钟内不让工作状态抢回动画
\t\t\tif (window.__dshPetWsHold && Date.now() - window.__dshPetWsHold < 300000) return false;`;

const OLD_HOLD_CLICK = `\t\t\tstopMove();
\t\t\tsetOnce(true);
\t\t\tif (!petAnims.clicks.length) return;`;
const NEW_HOLD_CLICK = `\t\t\tstopMove();
\t\t\tsetOnce(true);
\t\t\twindow.__dshPetWsHold = Date.now(); // [sharkpig patch] 互动优先
\t\t\tif (!petAnims.clicks.length) return;`;

const OLD_HOLD_CLEAR = `\t\t\tconst stateChanged = prevWorkStateRef.current !== workStatus.state;
\t\t\tprevWorkStateRef.current = workStatus.state;`;
const NEW_HOLD_CLEAR = `\t\t\tconst stateChanged = prevWorkStateRef.current !== workStatus.state;
\t\t\tprevWorkStateRef.current = workStatus.state;
\t\t\tif (stateChanged) window.__dshPetWsHold = 0; // [sharkpig patch] 状态真变了，恢复接管`;

const OLD_HOLD_WATCH = `\t\t\t\t\tif (cur.state === "success" || cur.state === "error") return;
\t\t\t\t\tsetWorkBubbleOn(false);`;
const NEW_HOLD_WATCH = `\t\t\t\t\tif (cur.state === "success" || cur.state === "error") return;
\t\t\t\t\twindow.__dshPetWsHold = Date.now();`;

const OLD_MENU_MORE = `\t\tconst handleContextMenu = (e) => {
\t\t\tconst more = buildMoreBranch(menuItemsRef.current);`;
const NEW_MENU_MORE = `\t\tconst handleContextMenu = (e) => {
\t\t\tconst more = buildMoreBranch(menuItemsRef.current);
\t\t\t// [sharkpig patch] 鲨猪自己注册的项提到根级，不再藏在「更多」里
\t\t\tconst hoisted = (menuItemsRef.current ?? []).filter((it) => it.owner === "🐷 鲨猪").map((it) => ({ label: it.label, action: "third-party", owner: it.owner }));`;

const OLD_MENU_TREE = `\t\t\tconst tree = [
\t\t\t\t...tools,
\t\t\t\t...buildMenuTree(cfgRef.current.animations),
\t\t\t\t...tail,
\t\t\t\t...more ? [more] : []
\t\t\t];`;
const NEW_MENU_TREE = `\t\t\tconst tree = [
\t\t\t\t...tools,
\t\t\t\t...buildMenuTree(cfgRef.current.animations),
\t\t\t\t...tail,
\t\t\t\t...hoisted,
\t\t\t\t...more ? [more] : []
\t\t\t];`;

const OLD_MORE_SKIP = `\tfor (const item of items) {
\t\tif ((labelCount.get(item.label) ?? 0) === 1) {`;
const NEW_MORE_SKIP = `\tfor (const item of items) {
\t\tif (item.owner === "🐷 鲨猪") continue; // [sharkpig patch] 已在根级
\t\tif ((labelCount.get(item.label) ?? 0) === 1) {`;

const OLD_DROP_MORE = `\t\t\t\t...hoisted,
\t\t\t\t...more ? [more] : []`;
const NEW_DROP_MORE = `\t\t\t\t...hoisted // [sharkpig patch] 隐藏「更多」`;

const PATCHES = [
  ['工作状态卡死（60s 看门狗）', OLD_WS, NEW_WS],
  ['点击打断（互动优先）', OLD_HOLD_RESUME, NEW_HOLD_RESUME],
  ['点击打断（记录点击时间）', OLD_HOLD_CLICK, NEW_HOLD_CLICK],
  ['点击打断（状态变化时恢复）', OLD_HOLD_CLEAR, NEW_HOLD_CLEAR],
  ['点击打断（看门狗回落时保持）', OLD_HOLD_WATCH, NEW_HOLD_WATCH],
  ['菜单项提到根级（处理右键菜单）', OLD_MENU_MORE, NEW_MENU_MORE],
  ['菜单项提根级（组装菜单树）', OLD_MENU_TREE, NEW_MENU_TREE],
  ['菜单项提根级（从更多里排除）', OLD_MORE_SKIP, NEW_MORE_SKIP],
  ['去掉「更多」菜单分支', OLD_DROP_MORE, NEW_DROP_MORE],
];

/**
 * 白闪是否真的修好了：只看"顺序不变式"，不看 marker。
 *
 * 三个条件必须同时成立：
 *   ① helper 已注入；
 *   ② 调用点确实走 __spgReveal(新层, outgoing)（不是旧的 rAF×2 延迟）；
 *   ③ 旧层没有同步摘除 is-front；
 *   ④ 没有残留旧补丁的 wait-first-frame。
 * 这样 2026-11-27 那版"标记在、bug 也在"的假绿就复现不了。
 */
function flashState(text) {
  const helper = text.includes(REVEAL_MARK);
  const call = REVEAL_CALL.test(text);
  const deferred = text.includes('wait-first-frame');
  const immediateRemove = IMMEDIATE_REMOVE_RE.test(text);
  const ok = helper && call && !deferred && !immediateRemove;
  return { helper, call, deferred, immediateRemove, ok };
}

function layerState(text) {
  const noCrossfade = applyNoCrossfade(text).status === 'already';
  return { noCrossfade, ok: noCrossfade };
}

function findClient() {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('-'));
  if (arg) return path.resolve(arg);

  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  const profiles = path.join(home, 'profiles');
  if (fs.existsSync(profiles)) {
    for (const name of fs.readdirSync(profiles)) {
      const p = path.join(profiles, name, 'node_modules', 'dsh-pet', 'lib', 'client.js');
      if (fs.existsSync(p)) return p;
    }
  }
  const globalGuess = path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'dsh-pet', 'lib', 'client.js');
  return fs.existsSync(globalGuess) ? globalGuess : null;
}

function main() {
  const checkOnly = process.argv.includes('--check');
  const listMode = process.argv.includes('--list');
  const restore = process.argv.includes('--restore');
  const target = findClient();
  if (!target || !fs.existsSync(target)) {
    console.log('[sharkpig] 没找到 dsh-pet（未安装？），跳过插件修复。');
    return 0;
  }
  const backup = target + '.bak-sharkpig';

  if (restore) {
    if (!fs.existsSync(backup)) {
      console.log('[sharkpig] 没有备份可回滚。');
      return 1;
    }
    fs.copyFileSync(backup, target);
    console.log('[sharkpig] 已从备份回滚插件文件。');
    return 0;
  }

  let text = fs.readFileSync(target, 'utf8');
  const before = flashState(text);

  if (listMode) {
    console.log(`[sharkpig] dsh-pet 客户端：${target}`);
    const st = flashState(text);
    console.log(`[sharkpig] 白闪 v2：${st.ok ? '已就位' : '未就位'}`);
    console.log(`  ${st.helper ? 'OK  ' : 'MISS'} helper 已注入`);
    console.log(`  ${st.call ? 'OK  ' : 'MISS'} 调用点走 __spgReveal(新层, outgoing)`);
    console.log(`  ${st.deferred ? 'BAD ' : 'OK  '} 没有旧补丁的 rAF×2 延迟`);
    console.log(`  ${st.immediateRemove ? 'BAD ' : 'OK  '} 没有旧层同步摘除`);
    PATCHES.forEach(([label, from], i) => {
      const hit = text.includes(from);
      const done = text.includes(PATCHES[i][2]);
      console.log(`  ${done ? 'OK  ' : hit ? 'TODO' : 'MISS'} ${String(i + 1).padStart(2)}. ${label}`);
    });
    return 0;
  }

  if (checkOnly) {
    console.log(`[sharkpig] 白闪 v2：${before.ok ? '已就位' : '未就位（会被判红）'}`);
    if (!before.ok) {
      if (before.deferred) console.log('  · 仍是被推迟的 rAF×2 加类（旧补丁），会露 2~3 帧空白');
      if (before.immediateRemove) console.log('  · 旧层仍在同步摘 is-front（与新层不同步）');
      if (!before.call) console.log('  · 调用点没有走 __spgReveal');
      if (!before.helper) console.log('  · reveal helper 未注入');
    }
    return before.ok ? 0 : 2;
  }

  const version = (() => {
    try {
      const pkg = path.join(path.dirname(path.dirname(target)), 'package.json');
      return JSON.parse(fs.readFileSync(pkg, 'utf8')).version || '?';
    } catch {
      return '?';
    }
  })();

  const applied = [];
  const missed = [];

  const fade = applyNoCrossfade(text);
  if (fade.status === 'applied') { text = fade.text; applied.push('白闪（去掉 video 的 opacity 过渡）'); }
  if (fade.status === 'miss') missed.push('白闪（找不到 .dsh-pet-video 的 transition）');

  const reveal = applyRevealSwap(text);
  text = reveal.text;
  if (reveal.status === 'applied') applied.push('白闪 v2（先加新层、首帧后撤旧层、旧层垫底）');
  if (reveal.status === 'miss') missed.push('白闪 v2（找不到加/摘 is-front 的调用形状）');

  for (const [label, from, to] of PATCHES) {
    if (text.includes(to)) continue;
    if (!text.includes(from)) { missed.push(label); continue; }
    text = text.replace(from, to);
    applied.push(label);
  }

  const after = flashState(text);
  if (!after.ok) {
    console.log('[sharkpig] ✗ 白闪 v2 没有落到文件里（拒绝写半成品）：');
    for (const n of reveal.notes || []) console.log('  · ' + n);
    for (const m of missed) console.log('  · 未命中：' + m);
    return 1;
  }

  if (!applied.length) {
    console.log('[sharkpig] 没有需要应用的改动。');
    if (missed.length) console.log('[sharkpig] 跳过（版本不匹配）：' + missed.join('、'));
    return missed.length ? 1 : 0;
  }

  if (!fs.existsSync(backup)) fs.copyFileSync(target, backup);
  fs.writeFileSync(target, text, 'utf8');
  console.log(`[sharkpig] 已修复 dsh-pet ${version}：`);
  for (const a of applied) console.log('  · ' + a);
  for (const n of reveal.notes || []) console.log('    - ' + n);
  if (missed.length) console.log('[sharkpig] 未应用（插件版本可能变了）：' + missed.join('、'));
  console.log('[sharkpig] 刷新 DSH 页面生效（桌面模式右键宠物 → 重载配置）。');
  return 0;
}

process.exit(main());
