#!/usr/bin/env node
/**
 * probe-api.mjs —— 实测火山方舟 Seedance「视频生成任务」接口的字段接受度。
 *
 * 目的：把「哪些参数被接受、哪些被拒、错误码长什么样」一次性测成事实，
 * 而不是照着别人的笔记猜。默认一份很短的提示词 + 很短的时长，控制成本。
 *
 *   node probe-api.mjs                        # 跑全部默认用例（会用 DELETE 立刻取消，成本≈0）
 *   node probe-api.mjs --cases duration-4,role-bogus
 *   node probe-api.mjs --dry-run              # 只打印请求体，不花钱
 *   node probe-api.mjs --wait 10              # 接受后再观察 10s 的状态变化
 *   node probe-api.mjs --no-cancel            # 不取消（会让任务真跑完，花钱）
 *
 * 每个用例的结果：HTTP 状态 / 错误 code / 是否接受 / task id / 取消结果 / 最终状态。
 * 结果同时写到 <out>/probe-<时间戳>.json。
 *
 * 成本控制：接受的用例提交后**立刻** DELETE /contents/generations/tasks/{id}
 * （2026-12-13 实测返回 200，任务状态变 cancelled）。所以「验参数」基本不花钱；
 * 注意 POST /tasks/{id}/cancel 不存在（400 解析错误），只有 DELETE 有用。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_MODEL = 'doubao-seedance-2-5-260628';
const KEY_FILE_DEFAULT = 'D:/pet/.ark-image-key';
const REF_DIR = 'D:/pet/dsh-pet-games/design/fight/ref';

// ---------------------------------------------------------------- CLI

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(n); if (i < 0) return d; const v = argv[i + 1]; return v === undefined || v.startsWith('--') ? true : v; };
const has = (n) => argv.includes(n);
const num = (n, d) => { const v = arg(n); return v === undefined || v === true ? d : Number(v); };

const OUT_DIR = String(arg('--out', path.join(os.tmpdir(), 'ark-video-probe')));
const WAIT = num('--wait', 2);
const MODEL = String(arg('--model', DEFAULT_MODEL));
const DRY = has('--dry-run');
const TEXT = String(arg('--text', '一只圆滚滚的小猪，稍微点头。'));
const WANT = String(arg('--cases', '')).split(',').filter(Boolean);

function readKey() {
  const env = (process.env.ARK_API_KEY || '').trim();
  if (env) return { key: env, from: 'env' };
  for (const f of [String(arg('--key-file', KEY_FILE_DEFAULT)), path.join(os.homedir(), '.ark-image-key')]) {
    try { const k = fs.readFileSync(f, 'utf8').trim(); if (k) return { key: k, from: f }; } catch {}
  }
  console.error('ERROR 读不到 key'); process.exit(1);
}

const imgPart = (file, role) => {
  const b = fs.readFileSync(file);
  const mime = /\.jpe?g$/i.test(file) ? 'image/jpeg' : 'image/png';
  return { type: 'image_url', image_url: { url: `data:${mime};base64,${b.toString('base64')}` }, role };
};

// ---------------------------------------------------------------- 用例表

const IDLE = path.join(REF_DIR, 'idle.png');
const PROUD = path.join(REF_DIR, 'proud.png');

/** patch 会覆盖基础 body；omit 里的字段会从 body 里删掉；roles 生成 content 数组。 */
const CASES = [
  { id: 'baseline-ref-5s', desc: 'reference_image + duration 5（主力用法）', patch: {}, roles: [['ref', 'reference_image']] },
  { id: 'duration-3', desc: 'duration 3', patch: { duration: 3 } },
  { id: 'duration-4', desc: 'duration 4', patch: { duration: 4 } },
  { id: 'duration-6', desc: 'duration 6', patch: { duration: 6 } },
  { id: 'duration-8', desc: 'duration 8', patch: { duration: 8 } },
  { id: 'duration-10', desc: 'duration 10', patch: { duration: 10 } },
  { id: 'duration-12', desc: 'duration 12', patch: { duration: 12 } },
  { id: 'duration-20', desc: 'duration 20', patch: { duration: 20 } },
  { id: 'ratio-4-3', desc: 'ratio 4:3', patch: { ratio: '4:3' } },
  { id: 'ratio-1-1', desc: 'ratio 1:1', patch: { ratio: '1:1' } },
  { id: 'ratio-9-16', desc: 'ratio 9:16', patch: { ratio: '9:16' } },
  { id: 'ratio-21-9', desc: 'ratio 21:9', patch: { ratio: '21:9' } },
  { id: 'resolution-480p', desc: 'resolution 480p', patch: { resolution: '480p' } },
  { id: 'resolution-1080p', desc: 'resolution 1080p', patch: { resolution: '1080p' } },
  { id: 'seed', desc: 'seed 字段', patch: { seed: 401 } },
  { id: 'role-first-frame', desc: "role 'first_frame'（不带 ratio）", patch: {}, roles: [['idle', 'first_frame']], omit: ['ratio'] },
  { id: 'role-first-frame-with-ratio', desc: "role 'first_frame' + ratio（验证是否必须省略 ratio）", patch: {}, roles: [['idle', 'first_frame']] },
  { id: 'role-last-frame', desc: "role 'last_frame' 单独用（不带 ratio）", patch: {}, roles: [['proud', 'last_frame']], omit: ['ratio'] },
  { id: 'role-first-and-last', desc: 'first_frame + last_frame（不带 ratio）', patch: {}, roles: [['idle', 'first_frame'], ['proud', 'last_frame']], omit: ['ratio'] },
  { id: 'role-ref-and-first', desc: 'reference_image + first_frame（不带 ratio）', patch: {}, roles: [['ref', 'reference_image'], ['idle', 'first_frame']], omit: ['ratio'] },
  { id: 'role-bogus', desc: "非法 role 'foo' 的错误码", patch: {}, roles: [['idle', 'foo']] },
  { id: 'no-image', desc: '纯文生（不带任何图）', patch: {} },
];

const selected = WANT.length ? CASES.filter((c) => WANT.includes(c.id)) : CASES;

const { key: KEY, from: KEY_FROM } = readKey();
console.error(`模型 ${MODEL}  用例 ${selected.length} 个  key=${KEY_FROM}`);
if (!fs.existsSync(IDLE)) { console.error(`ERROR 缺少 ${IDLE}`); process.exit(1); }

const api = async (p, init = {}) => {
  const r = await fetch(BASE + p, { ...init, headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json', ...(init.headers || {}) } });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = { _raw: text.slice(0, 800) }; }
  return { status: r.status, ok: r.ok, json, text: text.slice(0, 1200) };
};

const errOf = (j) => ({ code: j?.error?.code ?? j?.code ?? null, type: j?.error?.type ?? j?.type ?? null, message: j?.error?.message ?? j?.message ?? (j?._raw ?? null) });

function bodyFor(c) {
  const content = [{ type: 'text', text: TEXT }];
  for (const [which, role] of (c.roles || [])) {
    content.push(imgPart(which === 'ref' ? IDLE : which === 'idle' ? IDLE : PROUD, role));
  }
  const body = {
    model: MODEL,
    content,
    ratio: '16:9',
    duration: 5,
    resolution: '720p',
    watermark: false,
    generate_audio: false,
    ...c.patch,
  };
  for (const k of c.omit || []) delete body[k];
  return body;
}

async function tryCancel(id) {
  const attempts = [];
  for (const [method, p] of [['DELETE', `/contents/generations/tasks/${id}`], ['POST', `/contents/generations/tasks/${id}/cancel`]]) {
    try {
      const r = await api(p, { method });
      attempts.push({ method, status: r.status, body: r.json });
    } catch (e) {
      attempts.push({ method, status: 'network', body: String(e?.message || e).slice(0, 200) });
    }
  }
  return attempts;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];

for (const c of selected) {
  const body = bodyFor(c);
  const entry = { id: c.id, desc: c.desc, patch: c.patch, roles: (c.roles || []).map(([, r]) => r), httpStatus: null, accepted: false, taskId: null, error: null, cancel: null, finalStatus: null, note: null };
  if (DRY) {
    entry.note = 'dry-run: ' + JSON.stringify({ ...body, content: body.content.map((x) => (x.type === 'text' ? x : { type: 'image_url', role: x.role, bytes: x.image_url.url.length })) });
    results.push(entry); console.log(`[dry ] ${c.id}`); continue;
  }
  const r = await api('/contents/generations/tasks', { method: 'POST', body: JSON.stringify(body) });
  entry.httpStatus = r.status;
  if (r.ok && r.json?.id) {
    entry.accepted = true; entry.taskId = r.json.id;
    console.log(`[ OK ] ${c.id}  task=${r.json.id}`);
    // 接受之后立刻取消：DELETE /tasks/{id} 实测可用，能把「只想验参数」的成本压到最低
    if (!has('--no-cancel')) entry.cancel = await tryCancel(r.json.id);
    if (WAIT > 0) await sleep(WAIT * 1000);
    const t = await api(`/contents/generations/tasks/${r.json.id}`);
    entry.finalStatus = t.json?.status ?? null;
    if (t.json?.error) entry.error = errOf(t.json);
    console.log(`       取消=${JSON.stringify((entry.cancel || []).map((a) => ({ [a.method]: a.status })))}  状态=${entry.finalStatus}`);
  } else {
    entry.error = errOf(r.json);
    console.log(`[FAIL] ${c.id}  HTTP ${r.status}  code=${entry.error.code}  ${String(entry.error.message).slice(0, 220)}`);
  }
  results.push(entry);
}

await fsp.mkdir(OUT_DIR, { recursive: true });
const file = path.join(OUT_DIR, `probe-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
await fsp.writeFile(file, JSON.stringify({ model: MODEL, keyFrom: KEY_FROM, wait: WAIT, results }, null, 2) + '\n', 'utf8');
console.log(`\n结果写入 ${file}`);
console.log(`接受 ${results.filter((r) => r.accepted).length} / 拒绝 ${results.filter((r) => !r.accepted).length}`);
