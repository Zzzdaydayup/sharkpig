#!/usr/bin/env node
/**
 * spike-llm.mjs —— 一次性模型调用探针（只读：不碰存档 / 不碰 profile / 不改产品代码）
 *
 * 结论（DSH 0.2.2-rc.5，profile=web，2026-11-29 实测）：
 *   1. 插件在 apply(ctx) 里**能**拿到 ctx.llm。它是 @deepseek-ai/dsh-llm 注册的
 *      Cordis 服务（LlmRuntime），不是 agent 会话私有物。
 *   2. 调用是**流式**的：ctx.llm.stream(options) 返回 AsyncIterable<StreamChunk>。
 *      没有 complete(prompt) 这种一次性入口；要自己收 text-delta，并看终止 finish。
 *   3. 当前 profile 已挂两条 DeepSeek 路由：deepseek-account（有账号凭据）和
 *      deepseek-official（已注册、没有 API key）。可用模型 deepseek-flash /
 *      deepseek-v4-pro；deepseek-flash 默认 reasoning effort = high。
 *   4. 所以插件侧**不需要手搓 HTTP**。本脚本也不手搓：它在普通 Node 里挂载
 *      dsh-base 的关键插件（凭据 / 授权 / 账号 / LLM / 两个 DeepSeek 适配器），
 *      拿到同一个 ctx.llm，再走 ctx.llm.stream —— 即插件将来走的那条路。
 *
 * 生产代码取路由不要硬编码：用 ctx.agentDefaultModel.currentSelection()，它读的
 * 就是 profile 的默认模型（本机为 deepseek-account / deepseek-flash / high）。
 * 下面的 --provider/--model 默认值只是对齐这台机器的 profile patch。
 *
 * 为什么脚本要自己起宿主：ctx.llm 只存在于 DSH 进程内。直接用 fetch 打
 * api.deepseek.com 只能证明"网通"，证明不了"插件能拿到 ctx.llm"。
 *
 * 依赖：只用 Node 22 内置 + 本机已安装的 DSH 运行时包；不新增 package.json 依赖。
 *
 * 用法：
 *   node scripts/spike-llm.mjs "用不超过 12 个字说一句猪会说的话"
 *   node scripts/spike-llm.mjs --json "都江堰为什么现在还能用"      # 试 v2 的 JSON 契约
 *   node scripts/spike-llm.mjs --concurrent --second "说一句关于睡觉的" "说一句关于吃饭的"
 *   node scripts/spike-llm.mjs --provider nope "..."                # 失败样例：NO_ADAPTER
 *   node scripts/spike-llm.mjs --timeout 0 "..."                    # 失败样例：调用被中止
 *
 * 可选项：
 *   --provider <id>      默认 deepseek-account
 *   --model <id>         默认 deepseek-flash
 *   --reasoning <id>     默认 off（deepseek-flash 的默认是 high，1.2s 预算下必须关）
 *   --max-tokens <n>     默认 128
 *   --timeout <ms>       默认 8000；0 = 立即中止（用于演示超时路径）
 *   --system <text>      覆盖系统提示词
 *   --no-system          完全不带系统提示词（观察中文原始输出习惯）
 *   --credentials <path> 默认 $DSH_HOME/.credentials.yaml；指向空文件可演示未登录
 *   --json               要求模型按 AI-CHAT §8 返回 {move,line,teased}
 *   --concurrent         并发两次；第二句用 --second 指定
 *   --second <text>      并发时的第二句
 *   --list               只列 provider / model（免费，不发起推理请求）
 *   --verbose            把原始 chunk 打到 stderr
 *
 * 注：--json 与 --concurrent 同时用时，stdout 是每条原始 JSON，不替你拆 line；
 * 单次 --json 才会只打印解析后的 line。
 *
 * 退出码：0 成功；1 模型/传输失败；2 用法或环境错误。
 *
 * 花钱提醒：每跑一次成功调用就是一次计费请求。本文件作者的整个调研跑了 5 次
 * 计费调用（含 1 次早跑的原型），之后只跑免费失败样例。
 *
 * 安全：凭据文件先复制成 %TEMP% 下的临时副本再挂载，挂载完成即删除（dispose
 * 再兜底删一次）。原因是 deepseek-account 在 401 时会删掉它读到的那条 token——
 * 不能让它碰到真档。
 */

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { copyFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import process from 'node:process';

const DEFAULT_PROMPT = '用不超过 12 个字说一句猪会说的话';

const SIMPLE_SYSTEM = [
  '你是一只叫鲨猪的桌宠猪。说话短、口语、不解释、不客套；比喻只用吃的和睡。',
  '只回一句话。',
].join('\n');

const JSON_SYSTEM = [
  '你是一只叫鲨猪的桌宠猪。读用户这句话，选一个动作并写一句话。',
  '只输出一个 JSON 对象，不要代码块、不要解释、不要前后缀：',
  '{"move":"probe","line":"……","teased":false}',
  'move 只能是 probe/wonder/relate/tease/drift/dumb/comfort/sleepy/hungry/wrap/refuse 之一；',
  'line 不超过 22 个字，必须含用户话里一个两字以上的片段；不要给答案、不要下结论。',
].join('\n');

/** 解析 argv。只为探针服务，不追求通用。 */
function parseArgs(argv) {
  const opts = {
    prompt: '', second: '', provider: 'deepseek-account', model: 'deepseek-flash',
    reasoning: 'off', maxTokens: 128, timeoutMs: 8000, system: SIMPLE_SYSTEM,
    credentials: path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), '.credentials.yaml'),
    json: false, concurrent: false, list: false, verbose: false,
  };
  const need = (flag, value) => {
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${flag} 需要一个值`);
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--provider': opts.provider = need(arg, argv[++i]); break;
      case '--model': opts.model = need(arg, argv[++i]); break;
      case '--reasoning': opts.reasoning = need(arg, argv[++i]); break;
      case '--max-tokens': opts.maxTokens = positiveInt(arg, argv[++i]); break;
      case '--timeout': opts.timeoutMs = nonNegativeInt(arg, argv[++i]); break;
      case '--system': opts.system = need(arg, argv[++i]); break;
      case '--no-system': opts.system = ''; break;
      case '--credentials': opts.credentials = need(arg, argv[++i]); break;
      case '--json': opts.json = true; break;
      case '--concurrent': opts.concurrent = true; break;
      case '--second': opts.second = need(arg, argv[++i]); break;
      case '--list': opts.list = true; break;
      case '--verbose': opts.verbose = true; break;
      case '--help': case '-h': throw new UsageError('');
      default:
        if (arg.startsWith('--')) throw new UsageError(`未知参数 ${arg}`);
        if (!opts.prompt) opts.prompt = arg;
        else throw new UsageError(`多余的参数 ${arg}`);
    }
  }
  if (!opts.prompt) opts.prompt = DEFAULT_PROMPT;
  if (opts.json) opts.system = JSON_SYSTEM;
  if (opts.concurrent && !opts.second) opts.second = `${opts.prompt}（换一个说法）`;
  return opts;
}

class UsageError extends Error {}
class LlmCallError extends Error {
  constructor(failure, kind) {
    super(failure.message || '模型调用失败');
    this.kind = kind;
    this.code = failure.code || 'UNKNOWN';
    this.status = failure.status;
    this.retryAfterMs = failure.providerRetryAfterMs;
  }
}

function positiveInt(flag, raw) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new UsageError(`${flag} 需要正整数`);
  return n;
}

function nonNegativeInt(flag, raw) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new UsageError(`${flag} 需要非负整数`);
  return n;
}

/** 找本机正在用的 DSH 安装目录：插件运行时包都在它下面。 */
function resolveDshDir() {
  const candidates = [
    process.env.DSH_INSTALL_DIR,
    path.join(path.dirname(process.execPath), '..', 'node_modules', '@deepseek-ai', 'dsh'),
    process.env.APPDATA && path.join(process.env.APPDATA, 'npm', 'node_modules', '@deepseek-ai', 'dsh'),
    process.env.npm_config_prefix && path.join(process.env.npm_config_prefix, 'node_modules', '@deepseek-ai', 'dsh'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, 'package.json'))) return path.resolve(candidate);
  }
  throw new Error('找不到 DSH 安装目录；请设置 DSH_INSTALL_DIR');
}

/**
 * 在普通 Node 里复刻 plugin 侧的服务图，拿到 ctx.llm。
 * 挂载顺序不重要（Cordis 按 inject 等依赖），但这里按依赖从下往上写，读起来直白。
 */
async function createHost({ credentialsPath }) {
  const requireFromDsh = createRequire(path.join(resolveDshDir(), 'package.json'));
  const load = async (id) => import(pathToFileURL(requireFromDsh.resolve(id)).href);

  const { Context } = await load('@deepseek-ai/cordis');
  const Credentials = (await load('@deepseek-ai/dsh-credentials-local')).default;
  const Authorization = (await load('@deepseek-ai/dsh-authorization')).default;
  const DeepSeekAccount = (await load('@deepseek-ai/dsh-deepseek-account')).default;
  const LlmModule = await load('@deepseek-ai/dsh-llm');
  const Llm = LlmModule.default;
  const LlmDeepSeekApiKey = await load('@deepseek-ai/dsh-llm-deepseek-api-key');
  const LlmDeepSeekAccount = await load('@deepseek-ai/dsh-llm-deepseek-account');
  const { BlockAssembler } = LlmModule;

  const ctx = new Context();
  const fibers = [];
  // 真凭据不改：复制一份到临时文件，挂载后立即删掉副本（见文件头"安全"）。
  const scratchCredentials = path.join(os.tmpdir(), `spike-llm-credentials-${process.pid}-${Date.now()}.yaml`);
  const cleanupScratch = () => {
    try { rmSync(scratchCredentials, { force: true }); } catch { /* Windows 短暂占用，忽略 */ }
  };
  try {
    if (existsSync(credentialsPath)) copyFileSync(credentialsPath, scratchCredentials);
    else writeFileSync(scratchCredentials, '', 'utf8');
    fibers.push(await ctx.plugin(Credentials, { path: scratchCredentials, watch: false }));
  } finally {
    cleanupScratch();
  }
  try {
    fibers.push(await ctx.plugin(Authorization));
    fibers.push(await ctx.plugin(DeepSeekAccount));
    fibers.push(await ctx.plugin(Llm));
    // 与 dsh-base 一致：api-key 路由（deepseek-official）和账号路由都挂上。
    // 没配 API key 时前者只是"可选但未授权"，不影响账号路由。
    fibers.push(await ctx.plugin(LlmDeepSeekApiKey, {}));
    fibers.push(await ctx.plugin(LlmDeepSeekAccount, {}));
  } catch (error) {
    for (const fiber of fibers.reverse()) await fiber.dispose();
    throw error;
  }
  return { ctx, BlockAssembler, dispose: async () => { for (const fiber of fibers.reverse()) await fiber.dispose(); cleanupScratch(); } };
}

/**
 * 走一次 ctx.llm.stream，收齐 text-delta / usage / finish。
 * 这里故意不 import 产品代码；插件侧用同样的循环即可（见文件头结论）。
 */
async function callOnce(host, opts, prompt, label) {
  const signal = opts.timeoutMs === 0 ? AbortSignal.abort() : AbortSignal.timeout(opts.timeoutMs);
  const assembler = new host.BlockAssembler();
  const startedAt = performance.now();
  let firstTextMs = null;
  let rawChunks = 0;

  const stream = host.ctx.llm.stream({
    provider: opts.provider,
    model: opts.model,
    reasoningEffort: opts.reasoning,
    system: opts.system || undefined,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    maxTokens: opts.maxTokens,
    temperature: 0.8,
    signal,
  });

  for await (const chunk of stream) {
    rawChunks++;
    if (opts.verbose) process.stderr.write(`[chunk ${label}] ${JSON.stringify(chunk)}\n`);
    if (firstTextMs === null && chunk.type === 'text-delta') firstTextMs = performance.now() - startedAt;
    assembler.push(chunk);
  }

  const latencyMs = Math.round(performance.now() - startedAt);
  const finish = assembler.finish;
  if (finish.kind === 'error' || finish.kind === 'aborted') throw new LlmCallError(finish.failure, finish.kind);

  const text = assembler.blocks()
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('');
  return {
    label,
    text,
    finish: finish.kind,
    usage: assembler.usage,
    latencyMs,
    firstTextMs: firstTextMs === null ? null : Math.round(firstTextMs),
    rawChunks,
  };
}

/** 只读诊断：列出当前宿主里已注册的 provider 路由和模型（不发起推理）。 */
async function listRoutes(host) {
  const rows = [];
  for (const provider of host.ctx.llm.listProviders()) {
    let models = [];
    try {
      models = (await host.ctx.llm.listModels(provider.id)).map((model) => model.id);
    } catch (error) {
      models = [`<listModels 失败: ${error && error.message ? error.message : String(error)}>`];
    }
    rows.push({ provider: provider.id, name: provider.name, models });
  }
  process.stdout.write(JSON.stringify(rows, null, 2) + '\n');
}

/** 成功一次就打印：stdout 只给"那句话"，指标一律走 stderr，方便管道。 */
function report(result, opts) {
  if (opts.json) {
    const parsed = tryParseJson(result.text);
    const metrics = metricsLine(result, opts);
    if (parsed === null) {
      process.stderr.write(`[json] 不是合法 JSON：${JSON.stringify(result.text)}\n`);
      process.stderr.write(metrics + '\n');
      throw new Error('模型没有返回合法 JSON');
    }
    process.stderr.write(`[json] ${JSON.stringify(parsed)}\n`);
    process.stderr.write(metrics + '\n');
    process.stdout.write(`${String(parsed.line ?? '')}\n`);
    return;
  }
  process.stderr.write(metricsLine(result, opts) + '\n');
  process.stdout.write(result.text + '\n');
}

function metricsLine(result, opts) {
  const u = result.usage;
  const usage = u
    ? `input=${u.inputTokens} output=${u.outputTokens} total=${u.totalTokens}`
    : 'input=? output=? total=?';
  return `[metrics] ${result.label} ${opts.provider}/${opts.model} reasoning=${opts.reasoning} `
    + `finish=${result.finish} latency=${result.latencyMs}ms firstText=${result.firstTextMs ?? 'n/a'}ms `
    + `${usage} chunks=${result.rawChunks}`;
}

function tryParseJson(text) {
  try {
    const value = JSON.parse(text.trim());
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function printHelp() {
  process.stdout.write([
    '用法: node scripts/spike-llm.mjs [选项] "你的话"',
    '',
    '  --json                试 AI-CHAT §8 的 {move,line,teased} 契约',
    '  --concurrent          并发两次（第二句用 --second）',
    '  --provider <id>       默认 deepseek-account',
    '  --model <id>          默认 deepseek-flash',
    '  --reasoning <id>      默认 off（模型默认 high）',
    '  --max-tokens <n>      默认 128',
    '  --timeout <ms>        默认 8000；0 = 立即中止',
    '  --no-system           不带系统提示词',
    '  --credentials <path>  默认 $DSH_HOME/.credentials.yaml',
    '  --list                只列 provider / model（免费）',
    '  --verbose             打印原始 chunk',
    '',
  ].join('\n'));
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      if (error.message) process.stderr.write(`用法错误：${error.message}\n\n`);
      printHelp();
      return 2;
    }
    throw error;
  }

  const host = await createHost({ credentialsPath: opts.credentials });
  try {
    if (opts.list) {
      await listRoutes(host);
      return 0;
    }
    if (opts.concurrent) {
      const [first, second] = await Promise.all([
        callOnce(host, opts, opts.prompt, 'A'),
        callOnce(host, opts, opts.second, 'B'),
      ]);
      for (const result of [first, second]) {
        process.stderr.write(metricsLine(result, opts) + '\n');
        process.stdout.write(`${result.label}: ${result.text}\n`);
      }
    } else {
      report(await callOnce(host, opts, opts.prompt, 'call'), opts);
    }
    return 0;
  } finally {
    await host.dispose();
  }
}

main().then((code) => {
  process.exitCode = code;
}, (error) => {
  if (error instanceof LlmCallError) {
    const extra = [
      error.status === undefined ? '' : `status=${error.status}`,
      error.retryAfterMs === undefined ? '' : `retryAfter=${error.retryAfterMs}ms`,
    ].filter(Boolean).join(' ');
    const hint = error.kind === 'aborted' && error.code === 'UNKNOWN'
      ? '（分发前中止；流中中止的 code 是 ABORTED）'
      : '';
    process.stderr.write(`[LLM 失败] kind=${error.kind} code=${error.code}: ${error.message}${extra ? ` (${extra})` : ''}${hint}\n`);
  } else {
    process.stderr.write(`[错误] ${error && error.message ? error.message : String(error)}\n`);
  }
  process.exitCode = 1;
});
