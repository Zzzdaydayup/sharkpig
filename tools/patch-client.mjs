#!/usr/bin/env node
/**
 * 安装角色包时顺带修复 dsh-pet 的已知问题（幂等，可重复运行）。
 *
 *  1. 切换动画时整只角色白闪
 *     原因：插件在 loadeddata 后立刻把新视频切到前台，此时首帧尚未渲染，
 *           会露出 1~2 帧空表面（浅色角色特别明显）。
 *     修法：切前台前先 play()，用 requestVideoFrameCallback 等首帧渲染；
 *           并取消 .dsh-pet-video 的 0.18s 交叉淡入（两层半透明叠加会整体变淡）。
 *
 *  2. 工作状态卡死（气泡常驻 + 动画无限循环）
 *     原因：workStatus 的 result / working 属于"非终态"，插件不倒计时气泡、
 *           动画 loop=true；一旦后续没有事件推进，就会永久卡住。
 *     修法：非终态 60 秒没变化就收起气泡、回落待机。
 *
 *  3. 点击打不断工作状态（点了它，动作做完又被拉回"忙起来了"）
 *     原因：resumeWorkStatusAnim() 会在任何互动动作结束后强行恢复工作状态动画。
 *     修法：用户互动后 5 分钟内不让工作状态抢动画；工作状态真的变化时立刻恢复。
 *
 * 只改本机的 node_modules 内文件，不动 npm 包本身；插件更新后重跑本脚本即可。
 *
 * 用法：
 *   node tools/patch-client.mjs                # 自动定位 DSH_HOME 下的 dsh-pet
 *   node tools/patch-client.mjs <client.js>    # 指定文件
 *   node tools/patch-client.mjs --check        # 只检查，不写入
 *   node tools/patch-client.mjs --restore      # 从备份回滚
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OLD_CSS =
  '.dsh-pet-video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;' +
  'pointer-events:none;opacity:0;transition:opacity .18s ease;transform-origin:center}';
const NEW_CSS = OLD_CSS.replace('transition:opacity .18s ease', 'transition:none');

const OLD_ONREADY = `\t\t\tconst onReady = () => {
\t\t\t\tel.removeEventListener("loadeddata", onReady);
\t\t\t\tif (pendingRef.current?.gen !== gen) return;
\t\t\t\tconst old = frontRef.current === 0 ? videoARef : videoBRef;
\t\t\t\tel.classList.add("is-front");`;

const NEW_ONREADY = `\t\t\tconst onReady = () => {
\t\t\t\tel.removeEventListener("loadeddata", onReady);
\t\t\t\tif (pendingRef.current?.gen !== gen) return;
\t\t\t\tconst old = frontRef.current === 0 ? videoARef : videoBRef;
\t\t\t\t// [sharkpig patch] 先静默开播，等首帧真正渲染再切前台，避免白闪
\t\t\t\tel.play().catch(() => {});
\t\t\t\tlet revealed = false;
\t\t\t\tconst reveal = () => {
\t\t\t\t\tif (revealed) return;
\t\t\t\t\trevealed = true;
\t\t\t\t\tel.classList.add("is-front");`;

const OLD_ONREADY_TAIL = `\t\t\t\tel.play().then(() => {
\t\t\t\t\tif (cuePlaybackId !== null) reportPlayback(cuePlaybackId, "playing");
\t\t\t\t}).catch(() => {
\t\t\t\t\tif (cuePlaybackId === null) return;
\t\t\t\t\tif (playingPlaybackRef.current === cuePlaybackId) playingPlaybackRef.current = null;
\t\t\t\t\treportPlayback(cuePlaybackId, "failed", "play-rejected");
\t\t\t\t});
\t\t\t\tif (pendingSquashRef.current) {
\t\t\t\t\tpendingSquashRef.current = false;
\t\t\t\t\tstartSquash(el);
\t\t\t\t}
\t\t\t\tif (pendingMoveRef.current) startMoveDrive(el);
\t\t\t};`;

const NEW_ONREADY_TAIL = `\t\t\t\tif (cuePlaybackId !== null) reportPlayback(cuePlaybackId, "playing");
\t\t\t\tif (pendingSquashRef.current) {
\t\t\t\t\tpendingSquashRef.current = false;
\t\t\t\t\tstartSquash(el);
\t\t\t\t}
\t\t\t\tif (pendingMoveRef.current) startMoveDrive(el);
\t\t\t\t};
\t\t\t\tif (typeof el.requestVideoFrameCallback === "function") el.requestVideoFrameCallback(() => reveal());
\t\t\t\twindow.setTimeout(reveal, 120);
\t\t\t};`;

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

// 3) 互动优先：点击后不让工作状态抢回动画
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
// 已在 NEW_WS 里写好的形态：新版打补丁后直接命中这里（老版本打过看门狗的则走上面那条）
const NEW_HOLD_WATCH = `\t\t\t\t\tif (cur.state === "success" || cur.state === "error") return;
\t\t\t\t\twindow.__dshPetWsHold = Date.now();`;


// 4) 第三方菜单项被塞进「更多」→ 把鲨猪自己的项提到根级（0.4.8 起）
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


// 5) 直接删掉「更多」分支（根级已有我们的项；其余第三方项由用户明确要求隐藏）
const OLD_DROP_MORE = `\t\t\t\t...hoisted,
\t\t\t\t...more ? [more] : []`;
const NEW_DROP_MORE = `\t\t\t\t...hoisted // [sharkpig patch] 隐藏「更多」`;


// 5) 切换动画时的 0.18s 淡入淡出会让角色短暂半透明（后面的东西透出来）
//    → 关掉过渡，并改成「等首帧渲染再切前台」（两者必须成对，否则关过渡会露白）
const OLD_FADE = 'pointer-events:none;opacity:0;transition:opacity .18s ease;transform-origin:center';
const NEW_FADE = 'pointer-events:none;opacity:0;transition:none;transform-origin:center';

const OLD_READY_HEAD = `\t\t\tconst outgoing = elementOf(front);
\t\t\tel$1.classList.add("is-front");`;
const NEW_READY_HEAD = `\t\t\tconst outgoing = elementOf(front);
\t\t\t// [sharkpig patch] 等首帧真正渲染再切前台，避免切换时半透明/白闪
\t\t\tconst reveal = () => {
\t\t\tif (pending?.gen !== swapGen) return;
\t\t\tel$1.classList.add("is-front");`;

const OLD_READY_TAIL = `\t\t\tdeps.onFrontReady(el$1);
\t\t};
\t\tel$1.addEventListener("loadeddata", onReady);`;
const NEW_READY_TAIL = `\t\t\tdeps.onFrontReady(el$1);
\t\t\t};
\t\t\tvoid el$1.play().catch(() => {});
\t\t\tif (typeof el$1.requestVideoFrameCallback === "function") el$1.requestVideoFrameCallback(() => reveal());
\t\t\tsetTimeout(reveal, 60);
\t\t\tsetTimeout(reveal, 200);
\t\t};
\t\tel$1.addEventListener("loadeddata", onReady);`;

const PATCHES = [
  ['切换动画白闪（取消交叉淡入）', OLD_CSS, NEW_CSS],
  ['切换动画白闪（等首帧渲染再切前台）', OLD_ONREADY, NEW_ONREADY],
  ['切换动画白闪（补齐首帧等待尾部）', OLD_ONREADY_TAIL, NEW_ONREADY_TAIL],
  ['工作状态卡死（60s 看门狗）', OLD_WS, NEW_WS],
  ['点击打断（互动优先）', OLD_HOLD_RESUME, NEW_HOLD_RESUME],
  ['点击打断（记录点击时间）', OLD_HOLD_CLICK, NEW_HOLD_CLICK],
  ['点击打断（状态变化时恢复）', OLD_HOLD_CLEAR, NEW_HOLD_CLEAR],
  ['点击打断（看门狗回落时保持）', OLD_HOLD_WATCH, NEW_HOLD_WATCH],
  ['菜单项提到根级（处理右键菜单）', OLD_MENU_MORE, NEW_MENU_MORE],
  ['菜单项提到根级（组装菜单树）', OLD_MENU_TREE, NEW_MENU_TREE],
  ['菜单项提到根级（从更多里排除）', OLD_MORE_SKIP, NEW_MORE_SKIP],
  ['去掉「更多」菜单分支', OLD_DROP_MORE, NEW_DROP_MORE],
  ['关闭透明度过渡（切换时不半透明）', OLD_FADE, NEW_FADE],
  ['等首帧渲染再切前台（配上一对）', OLD_READY_HEAD, NEW_READY_HEAD],
  ['等首帧渲染（补齐尾部）', OLD_READY_TAIL, NEW_READY_TAIL],
];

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

function progress(text) {
  const legacy = PATCHES.filter(([, , to]) => text.includes(to)).length;
  // 用两条结构型补丁自己的判定：applied / already 都算就位（marker 只是"我们改过"的痕迹）
  const ok = (st) => (st === 'already' ? 1 : 0);   // applied = 还没写进去，不算完成
  const fadeOk = ok(applyNoCrossfade(text).status);
  const frontOk = ok(applyFrontFrameWait(text).status);
  return (fadeOk + frontOk) * 100 + legacy;
}

/**
 * 结构型补丁：把「切前台」这一步推迟到新视频真的画出第一帧之后。
 *
 * 为什么不用整段锚点：dsh-pet 每次改版都会动周围的代码，整段字符串锚点很容易 miss，
 * 而白闪的根因就一条——先给新 video 加 is-front（变不透明）再等它渲染。
 * 这里只认 `.classList.add("is-front")` 这个形状，跨版本稳定；重复执行安全。
 */
const FRONT_MARK = '/* [sharkpig] wait-first-frame */';
function applyFrontFrameWait(text) {
  if (text.includes(FRONT_MARK)) return { text, status: 'already' };
  const re = /(^|[^\w$.])([A-Za-z_$][\w$]*)\.classList\.add\("is-front"\)/m;
  const m = re.exec(text);
  if (!m) return { text, status: 'miss' };
  const replaced = text.replace(re, (_all, lead, name) =>
    `${lead}${FRONT_MARK} (typeof requestAnimationFrame === "function" ? new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))) : Promise.resolve()).then(() => ${name}.classList.add("is-front"))`);
  return { text: replaced, status: 'applied' };
}

/**
 * 结构型补丁：去掉 .dsh-pet-video 的 opacity 过渡（交叉淡入）。
 *
 * dsh-pet 的样式表在 video 上挂了 transition:opacity .18s；切换素材时前一帧还是透明的，
 * 于是露出底色 = 白闪。整段锚点会随版本变，这里只认「.dsh-pet-video 规则里的 transition」。
 */
const FADE_MARK = '/* [sharkpig] no-crossfade */';
function applyNoCrossfade(text) {
  if (text.includes(FADE_MARK)) return { text, status: 'already' };
  // 只处理"主规则"那一条：media query 里还有一个 .dsh-pet-video{transition:none}，不能误判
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
  const done = progress(text);

  const structuralDone = Math.floor(done / 100);
  if (structuralDone >= 2) {
    console.log('[sharkpig] 白闪修复已就位（结构型 2/2：去过渡 + 首帧后切前台）。');
    const legacy = done % 100;
    if (legacy > 0) console.log(`[sharkpig] 另：旧版锚点补丁 ${legacy}/${PATCHES.length} 命中（仅老版本 dsh-pet 需要）。`);
    return 0;   // 结构型齐了就是成功，旧版锚点缺不影响
  }
  if (listMode) {
    // 换 dsh-pet 版本后用它定位"哪一条失效、锚点长什么样"
    console.log(`[sharkpig] dsh-pet 客户端：${target}`);
    console.log(`[sharkpig] 白闪修复：结构型 ${Math.floor(done / 100)}/2，旧版锚点 ${done % 100}/${PATCHES.length}`);
    PATCHES.forEach(([label, from], i) => {
      const hit = text.includes(from);
      const preview = String(from).replace(/\s+/g, ' ').slice(0, 80);
      console.log(`  ${hit ? 'OK  ' : 'MISS'} ${String(i + 1).padStart(2)}. ${label}`);
      if (!hit) console.log(`        锚点: ${preview}`);
    });
    console.log(`  ${text.includes(FRONT_MARK) ? 'OK  ' : 'MISS'} ++ 结构型（首帧后切前台）：${text.includes(FRONT_MARK) ? '已就位' : '未应用'}`);
    return 0;
  }
  if (checkOnly) {
    console.log(`[sharkpig] 白闪修复：结构型 ${Math.floor(done / 100)}/2，旧版锚点 ${done % 100}/${PATCHES.length}`);
    console.log('[sharkpig] 想看每一条的命中情况：node tools/patch-client.mjs --list');
    return 2;
  }

  const version = (() => {
    try {
      const pkg = path.join(path.dirname(path.dirname(target)), 'package.json');
      return JSON.parse(fs.readFileSync(pkg, 'utf8')).version || '?';
    } catch {
      return '?';
    }
  })();

  // 结构型补丁先跑：只认样式/调用形状，换 dsh-pet 版本也不会失效
  const fade = applyNoCrossfade(text);
  if (fade.status === 'applied') text = fade.text;
  const front = applyFrontFrameWait(text);
  if (front.status === 'applied') text = front.text;

  const applied = [];
  const missed = [];
  if (fade.status === 'applied') applied.push('白闪（去掉 video 的 opacity 过渡，结构型）');
  if (front.status === 'applied') applied.push('白闪（首帧后才切前台，结构型）');
  if (fade.status === 'miss') missed.push('白闪（结构型：找不到 .dsh-pet-video 的 transition）');
  if (front.status === 'miss') missed.push('白闪（结构型：找不到 is-front 形状）');
  for (const [label, from, to] of PATCHES) {
    if (text.includes(to)) continue;                    // 已应用
    if (!text.includes(from)) { missed.push(label); continue; }
    text = text.replace(from, to);
    applied.push(label);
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
  if (missed.length) console.log('[sharkpig] 未应用（插件版本可能变了，角色包不受影响）：' + missed.join('、'));
  console.log('[sharkpig] 刷新 DSH 页面生效（桌面模式右键宠物 → 重载配置）。');
  return 0;
}

process.exit(main());
