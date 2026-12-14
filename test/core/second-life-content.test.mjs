/**
 * test/core/second-life-content.test.mjs —— 内容库契约（TRAVEL-V3-SPEC §6）
 *
 * 只测纯数据与纯选择函数：不联网、不读存档、不启动宿主、不写文件。
 * 覆盖：
 *   - 固定表：16 物件 / 16 朋友 / 22 习惯 / 12 口味 / 首趟深度城；friendForCity 映射；
 *   - SL_CITY_MOMENTS：12 个深度城 × 3 个 stage 的专属内容与 stage 语义；
 *   - 100 城 × 3 stage：buildReturnMaterial / buildMidMaterial 全覆盖、确定性、结构/长度/id 合法；
 *   - 标准城：标题/前提/见闻/标签都被用上；深度城：小吃/NPC/标签都在；
 *   - 旧物呼应（takenKeepsakeId）：原样回传、短句与便条呼应、坏值不出错；
 *   - 坏入参/未知城市不抛错；
 *   - 禁用文案：AI/模型/提示词、鸡汤/建议、你/用户、归期/倒计时、失败/属性/奖励、英文引号/感叹号、
 *     以及未授权数字（只允许城市事实里的「28 路」）；
 *   - 素材路径：friend-<id>.jpg / object-<id>.jpg；v3 素材与 100 城底图存在则检查，未生成则跳过；
 *   - 纯函数源码守卫：不读时钟/文件/随机数；
 *   - 可达性：16 物件、16 朋友、22 习惯、100 条承诺都能被真实跑到。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CITY_LIST, CITY_BY_ID, DEEP_IDS } from '../../core/cities.js';
import { CATALOG } from '../../core/economy.js';
import {
  SL_OBJECTS, SL_FRIENDS, SL_HABITS, SL_TASTES, SL_STARTER_CITIES, SL_CITY_MOMENTS,
  friendForCity, buildMidMaterial, buildReturnMaterial,
} from '../../core/second-life-content.js';

/* ── 测试常量 ─────────────────────────────────────────────────────────────── */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SEEDS = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'];
const STAGES = [1, 2, 3];
const ALL_IDS = CITY_LIST.map((c) => c.id);
const DEEP = CITY_LIST.filter((c) => DEEP_IDS.includes(c.id));
const STD = CITY_LIST.filter((c) => !DEEP_IDS.includes(c.id));

const OBJECT_IDS = [
  'ticket', 'key', 'pressed_leaf', 'shell', 'button', 'ribbon', 'postcard',
  'bus_ticket', 'receipt', 'paper_bag', 'chipped_cup', 'toy_cat', 'feather',
  'coin', 'map_scrap', 'lunchbox',
];
const FRIEND_IDS = [
  'grandma', 'tea_owner', 'tram_cat', 'ferry_clerk', 'dock_fisher', 'spice_seller',
  'market_auntie', 'bookstore_owner', 'lima_fisher', 'beach_vendor', 'barista',
  'ferry_captain', 'station_cat', 'pigeon', 'little_dog', 'old_traveler',
];
const GUEST_IDS = ['station_cat', 'pigeon', 'little_dog', 'old_traveler'];
const LOCAL_FRIEND = {
  chengdu: 'grandma', kyoto: 'tea_owner', lisbon: 'tram_cat', istanbul: 'ferry_clerk',
  capetown: 'dock_fisher', marrakech: 'spice_seller', mexicocity: 'market_auntie',
  newyork: 'bookstore_owner', lima: 'lima_fisher', rio: 'beach_vendor',
  melbourne: 'barista', sydney: 'ferry_captain',
};
const CITY_HABIT = {
  chengdu: 'h_chengdu', kyoto: 'h_kyoto', lisbon: 'h_lisbon', istanbul: 'h_istanbul',
  capetown: 'h_capetown', marrakech: 'h_marrakech', mexicocity: 'h_mexicocity',
  newyork: 'h_newyork', lima: 'h_lima', rio: 'h_rio', melbourne: 'h_melbourne', sydney: 'h_sydney',
};
const GENERIC_HABIT_IDS = [
  'h_sniff_first', 'h_share_bite', 'h_save_ticket', 'h_extra_ask', 'h_check_bag',
  'h_paper_bag', 'h_count_stairs', 'h_hold_umbrella', 'h_slow_at_water', 'h_return_thing',
];
const FILTERS = ['none', 'warm', 'rain', 'dusk', 'faded'];
const TASTE_WORDS = ['sweet', 'savory', 'warm', 'spicy', 'cool', 'bitter'];
/** 里约热内卢在内容里按城市事实的简称写「里约」（cities.js 的见闻也写「里约的山」）。 */
const NAME_TOKENS = { rio: ['里约热内卢', '里约'] };

function nameTokens(city) {
  return NAME_TOKENS[city.id] || [city.name];
}

function hasName(text, city) {
  return nameTokens(city).some((t) => text.includes(t));
}

/* ── 禁用文案（用户可见文本；id / 文件名不参与 AI 正则）───────────────────── */

const BANNED_TEXT = [
  ['AI/模型/提示词', /\bAI\b|AIGC|LLM|GPT|prompt|人工智能|大模型|语言模型|模型|提示词|系统提示|机器学习|算法/i],
  ['鸡汤/建议/总结', /治愈|意义|成长|勇敢|梦想|远方|心灵|人生|答案|热爱|温柔|陪伴|幸福|美好|加油|相信自己|未来可期|慢慢来|一切都会|世界很大|生活|岁月|时光|情怀|仪式感|小确幸|人间|烟火|和解|拥抱|值得|应该|建议|希望|未来|坚持|努力|学会|懂得|明白|珍惜|相信/],
  ['用户/你', /用户|玩家|主人|你|您|咱们|亲爱的|铲屎官/],
  ['归期/倒计时/时间', /回来|回家|到家|回到|回去|回程|返程|归期|倒计时|剩余|还剩|只剩|几天|小时后|分钟后|过几天|过两天|明天|后天|今晚|明早|改天|快回|马上回|等我回|什么时候回|多久|(?:[0-9零〇一二三四五六七八九十百千万亿两几]+)?(?:天|小时|分钟|周|年|月)(?:后|之后|以后)/],
  ['失败/属性/奖励/领取', /失败|体力|属性|好感|进度|奖励|领取|任务|签到|打卡|必去|攻略/],
  ['标点/格式', /!|！|\.\.\.|……|["“”]/],
];

const DIGIT_RE = /[0-9]/;

/** 文本干净：无禁用词、无未授权数字（只剩城市事实里的「28 路」）。 */
function assertClean(where, text) {
  assert.equal(typeof text, 'string', `${where} 必须是字符串`);
  for (const [name, re] of BANNED_TEXT) {
    assert.equal(re.test(text), false, `${where} 命中禁用文案[${name}]：${text}`);
  }
  const stripped = text.replace(/28 路/g, '');
  assert.equal(DIGIT_RE.test(stripped), false, `${where} 出现未授权数字：${text}`);
}

function assertLen(where, text, max) {
  const n = Array.from(text).length;
  assert.ok(n > 0, `${where} 不能为空`);
  assert.ok(n <= max, `${where} 超长（${n} > ${max}）：${text}`);
}

/** 对外的“可展示物”：每趟至少要有一件合法物件。 */
function assertMaterialShape(r, where) {
  assert.equal(typeof r, 'object');
  assert.equal(typeof r.title, 'string');
  assert.ok(Array.isArray(r.lines));
  assert.ok(r.lines.length >= 2 && r.lines.length <= 3, `${where} 短句应为 2~3 条，实际 ${r.lines.length}`);
  const uniq = new Set(r.lines);
  assert.equal(uniq.size, r.lines.length, `${where} 短句不能重复`);
  for (const [i, line] of r.lines.entries()) {
    assert.equal(typeof line, 'string', `${where} lines[${i}]`);
    assertClean(`${where} lines[${i}]`, line);
    assertLen(`${where} lines[${i}]`, line, 100);
  }
  assert.equal(typeof r.note, 'string');
  assertClean(`${where} note`, r.note);
  assertLen(`${where} note`, r.note, 160);
  assert.ok(r.photo && typeof r.photo === 'object', `${where} 缺 photo`);
  assert.ok(FILTERS.includes(r.photo.filter), `${where} photo.filter 非法：${r.photo.filter}`);
  assert.equal(typeof r.photo.tilt, 'number');
  assert.ok(Number.isFinite(r.photo.tilt), `${where} photo.tilt 非有限数`);
  assert.ok(r.photo.tilt !== 0, `${where} photo.tilt 不应为 0（要像它拍的，轻微歪斜）`);
  assert.ok(Math.abs(r.photo.tilt) <= 3, `${where} photo.tilt 太歪：${r.photo.tilt}`);
  assert.equal(typeof r.photo.caption, 'string');
  assertClean(`${where} photo.caption`, r.photo.caption);
  assertLen(`${where} photo.caption`, r.photo.caption, 80);

  assert.equal(typeof r.objectId, 'string', `${where} 缺 objectId`);
  assert.ok(Object.prototype.hasOwnProperty.call(SL_OBJECTS, r.objectId), `${where} objectId 不在 SL_OBJECTS：${r.objectId}`);
  assert.ok(SL_OBJECTS[r.objectId].name, `${where} 物件缺名字`);

  assert.ok('friendId' in r, `${where} 必须给 friendId（可为 null）`);
  if (r.friendId !== null) {
    assert.ok(Object.prototype.hasOwnProperty.call(SL_FRIENDS, r.friendId), `${where} friendId 非法：${r.friendId}`);
    assert.equal(SL_FRIENDS[r.friendId].guest, false, `${where} friendId 应是本地朋友，不是客人：${r.friendId}`);
  }
  if ('guestId' in r) {
    assert.ok(Object.prototype.hasOwnProperty.call(SL_FRIENDS, r.guestId), `${where} guestId 非法：${r.guestId}`);
    assert.equal(SL_FRIENDS[r.guestId].guest, true, `${where} guestId 应是客人：${r.guestId}`);
    assert.notEqual(r.guestId, r.friendId, `${where} 同一位不能既当本地朋友又当客人`);
    assert.equal(r.photo.guestId, r.guestId, `${where} photo.guestId 应与 guestId 一致`);
  } else {
    assert.equal(r.photo.guestId, undefined, `${where} 没有 guestId 时 photo 不应带 guestId`);
  }
  if (r.friendId !== null) assertEqualsPhotoFriend(r, where);
  else assert.equal('friendId' in r.photo, false, `${where} 标准城 photo 不应带 friendId`);

  if ('habitId' in r) {
    assert.ok(SL_HABITS.some((h) => h.id === r.habitId), `${where} habitId 非法：${r.habitId}`);
  }
  if ('promise' in r) {
    assert.ok(r.promise && typeof r.promise === 'object', `${where} promise 应是 {id,text}`);
    assert.equal(typeof r.promise.id, 'string');
    assert.ok(r.promise.id.length > 0, `${where} promise.id 不能为空`);
    assert.equal(typeof r.promise.text, 'string');
    assertClean(`${where} promise.text`, r.promise.text);
    assertLen(`${where} promise.text`, r.promise.text, 80);
  }
  if ('usedKeepsakeId' in r) {
    assert.equal(typeof r.usedKeepsakeId, 'string');
    assert.ok(r.usedKeepsakeId.length > 0, `${where} usedKeepsakeId 不能为空串`);
  }
  // 标题 / 便条 / 短句 / 图片说明 / 承诺 / 习惯都要过禁用词
  assertClean(`${where} title`, r.title);
  assertLen(`${where} title`, r.title, 60);
}

function assertEqualsPhotoFriend(r, where) {
  assert.equal(r.photo.friendId, r.friendId, `${where} photo.friendId 应与 friendId 一致`);
}

function assertNoKeepsakeEcho(r, where) {
  const blob = [...r.lines, r.note].join('\n');
  assert.equal(blob.includes('门口放着的'), false, `${where} 没带旧物却出现了旧物呼应`);
  assert.equal(blob.includes('没丢'), false, `${where} 没带旧物却出现了「没丢」`);
}

/* ══════════════════════════════════════════════════════════════════════════
 * 1. 固定表
 * ══════════════════════════════════════════════════════════════════════════ */

test('固定表：16 物件 / 16 朋友 / 12 口味 / 首趟城，id 与素材文件名固定', () => {
  // 物件
  assert.deepEqual(Object.keys(SL_OBJECTS).sort(), OBJECT_IDS.slice().sort());
  assert.equal(Object.keys(SL_OBJECTS).length, 16);
  for (const id of OBJECT_IDS) {
    const o = SL_OBJECTS[id];
    assert.equal(o.id, id);
    assert.equal(typeof o.name, 'string');
    assert.ok(o.name.length > 0);
    assert.equal(o.image, 'object-' + id + '.jpg', `物件图名应为 object-<id>.jpg：${id}`);
    assert.equal(typeof o.kind, 'string');
    assert.ok(o.kind.length > 0);
    assert.equal(typeof o.emoji, 'string');
    assert.ok(o.emoji.length > 0, `物件 ${id} 缺 emoji 回退`);
    assert.equal(typeof o.note, 'string');
    assertClean(`SL_OBJECTS.${id}.note`, o.note);
    assertLen(`SL_OBJECTS.${id}.note`, o.note, 160);
  }
  assert.equal(Object.isFrozen(SL_OBJECTS), true);

  // 朋友
  assert.deepEqual(Object.keys(SL_FRIENDS).sort(), FRIEND_IDS.slice().sort());
  assert.equal(Object.keys(SL_FRIENDS).length, 16);
  for (const id of FRIEND_IDS) {
    const f = SL_FRIENDS[id];
    assert.equal(f.id, id);
    assert.equal(typeof f.name, 'string');
    assert.ok(f.name.length > 0);
    assert.equal(typeof f.role, 'string');
    assert.ok(f.role.length > 0);
    assert.equal(f.image, 'friend-' + id + '.jpg', `朋友图名应为 friend-<id>.jpg：${id}`);
    assert.equal(typeof f.guest, 'boolean');
    assertClean(`SL_FRIENDS.${id}.name`, f.name);
    assertClean(`SL_FRIENDS.${id}.role`, f.role);
    assertLen(`SL_FRIENDS.${id}.role`, f.role, 40);
    if (GUEST_IDS.includes(id)) {
      assert.equal(f.guest, true, `${id} 应是客人`);
      assert.equal(f.cityId, undefined, `客人 ${id} 不该绑定城市`);
      assert.equal(typeof f.line, 'string');
      assert.ok(f.line.length > 0, `客人 ${id} 缺一句 line`);
      assertClean(`SL_FRIENDS.${id}.line`, f.line);
      assertLen(`SL_FRIENDS.${id}.line`, f.line, 80);
    } else {
      assert.equal(f.guest, false, `${id} 应是本地朋友`);
      assert.equal(f.cityId, Object.keys(LOCAL_FRIEND).find((c) => LOCAL_FRIEND[c] === id), `${id} 的 cityId 不对`);
    }
  }
  assert.equal(Object.isFrozen(SL_FRIENDS), true);

  // 本地朋友与客人数量
  const locals = Object.values(SL_FRIENDS).filter((f) => !f.guest);
  assert.equal(locals.length, 12);
  assert.equal(Object.values(SL_FRIENDS).filter((f) => f.guest).length, 4);
  assert.deepEqual(locals.map((f) => f.cityId).sort(), DEEP_IDS.slice().sort());

  // 习惯：id 唯一、文案干净
  assert.ok(Array.isArray(SL_HABITS));
  assert.ok(SL_HABITS.length >= 12);
  const habitIds = SL_HABITS.map((h) => h.id);
  assert.equal(new Set(habitIds).size, habitIds.length, '习惯 id 不能重复');
  for (const h of SL_HABITS) {
    assert.equal(typeof h.id, 'string');
    assert.ok(h.id.length > 0);
    assert.equal(typeof h.text, 'string');
    assertClean(`SL_HABITS.${h.id}`, h.text);
    assertLen(`SL_HABITS.${h.id}`, h.text, 80);
  }
  for (const id of [...Object.values(CITY_HABIT), ...GENERIC_HABIT_IDS]) {
    assert.ok(habitIds.includes(id), `习惯表缺 ${id}`);
  }

  // 口味：键 = CATALOG 的 12 个食材 key；值在口味词表内
  assert.deepEqual(Object.keys(SL_TASTES).sort(), Object.keys(CATALOG).sort());
  for (const [key, word] of Object.entries(SL_TASTES)) {
    assert.ok(TASTE_WORDS.includes(word), `SL_TASTES[${key}] 口味词非法：${word}`);
  }
  assert.ok(new Set(Object.values(SL_TASTES)).size >= 4, '口味词太单一，至少要覆盖甜/咸/热/辣/凉/苦里的多数');
  assert.ok(Object.values(SL_TASTES).includes('warm'), '应包含 warm（热乎的）这一档');
  assert.equal(Object.isFrozen(SL_TASTES), true);

  // 首趟城：都是深度城、都是 tier 1（首趟不该被送去跨洲远行）
  assert.ok(Array.isArray(SL_STARTER_CITIES));
  assert.ok(SL_STARTER_CITIES.length >= 2 && SL_STARTER_CITIES.length <= 12);
  assert.equal(new Set(SL_STARTER_CITIES).size, SL_STARTER_CITIES.length, 'SL_STARTER_CITIES 不能重复');
  for (const id of SL_STARTER_CITIES) {
    const city = CITY_BY_ID[id];
    assert.ok(city, `SL_STARTER_CITIES 含未知城：${id}`);
    assert.equal(city.deep, true, `${id} 应是深度城`);
    assert.equal(city.tier, 1, `${id} 应是 tier 1（首趟优先）`);
  }
  assert.equal(Object.isFrozen(SL_STARTER_CITIES), true);
});

test('friendForCity：12 个深度城各归本地朋友；标准城/未知城/坏值一律 null', () => {
  for (const city of DEEP) {
    const f = friendForCity(city.id);
    assert.ok(f, `${city.id} 应有本地朋友`);
    assert.equal(f, SL_FRIENDS[LOCAL_FRIEND[city.id]], '应返回 SL_FRIENDS 里的同一个对象');
    assert.equal(f.cityId, city.id);
    assert.equal(f.guest, false);
  }
  for (const id of STD.map((c) => c.id)) {
    assert.equal(friendForCity(id), null, `标准城 ${id} 没有本地朋友`);
  }
  for (const bad of ['', '  ', null, undefined, 123, {}, [], '__proto__', 'constructor', 'toString', 'atlantis']) {
    assert.equal(friendForCity(bad), null, `坏 cityId 应返回 null：${String(bad)}`);
  }
  // 客人不是任何城市的“本地朋友”
  for (const g of GUEST_IDS) {
    assert.equal(Object.values(LOCAL_FRIEND).includes(g), false);
  }
});

/* ══════════════════════════════════════════════════════════════════════════
 * 2. SL_CITY_MOMENTS（深度城专属）
 * ══════════════════════════════════════════════════════════════════════════ */

test('SL_CITY_MOMENTS：12 个深度城 × 3 个 stage，结构完整、字段合法、stage 间不同', () => {
  assert.equal(Object.isFrozen(SL_CITY_MOMENTS), true);
  assert.deepEqual(Object.keys(SL_CITY_MOMENTS).sort(), DEEP_IDS.slice().sort());
  for (const city of DEEP) {
    const byStage = SL_CITY_MOMENTS[city.id];
    assert.ok(byStage, `${city.id} 缺 SL_CITY_MOMENTS`);
    assert.deepEqual(Object.keys(byStage).map(Number).sort(), STAGES, `${city.id} 必须正好有 stage 1/2/3`);
    const seenTitles = new Set();
    const seenNotes = new Set();
    for (const stage of STAGES) {
      const m = byStage[stage];
      const where = `SL_CITY_MOMENTS.${city.id}.${stage}`;
      assert.equal(typeof m.title, 'string');
      assertClean(`${where}.title`, m.title);
      assertLen(`${where}.title`, m.title, 60);
      assert.ok(hasName(m.title, city), `${where}.title 应带城市名：${m.title}`);
      seenTitles.add(m.title);

      assert.ok(Array.isArray(m.lines));
      assert.equal(m.lines.length, 4, `${where}.lines 应为 4 条（build 时去掉 1 条）`);
      assert.equal(new Set(m.lines).size, 4, `${where}.lines 不能重复`);
      for (const [i, line] of m.lines.entries()) {
        assertClean(`${where}.lines[${i}]`, line);
        assertLen(`${where}.lines[${i}]`, line, 100);
      }

      assert.equal(typeof m.note, 'string');
      assertClean(`${where}.note`, m.note);
      assertLen(`${where}.note`, m.note, 160);
      assert.ok(hasName(m.note, city), `${where}.note 应带城市名`);
      seenNotes.add(m.note);

      assert.equal(typeof m.caption, 'string');
      assertClean(`${where}.caption`, m.caption);
      assertLen(`${where}.caption`, m.caption, 80);
      assert.ok(FILTERS.includes(m.filter), `${where}.filter 非法：${m.filter}`);

      assert.ok(Object.prototype.hasOwnProperty.call(SL_OBJECTS, m.objectId), `${where}.objectId 非法：${m.objectId}`);
      assert.equal(m.friendId, LOCAL_FRIEND[city.id], `${where}.friendId 应是该城本地朋友`);

      // stage 语义：1 只有本地朋友；2/3 再遇一位客人
      if (stage === 1) {
        assert.equal(m.guestId, null, `${where}.guestId 首访应为 null`);
        assert.equal(m.habitId, CITY_HABIT[city.id], `${where}.habitId 首访应带回该城专属习惯`);
        assert.equal(m.promise, null, `${where}.promise 首访不应许诺`);
      } else if (stage === 2) {
        assert.ok(GUEST_IDS.includes(m.guestId), `${where}.guestId 应是 4 位客人之一`);
        assert.equal(m.habitId, null, `${where}.habitId 二访不应再给新习惯`);
        assert.ok(m.promise && typeof m.promise === 'object', `${where}.promise 二访应有一个约定`);
        assert.equal(m.promise.id, 'promise-' + city.id);
        assertClean(`${where}.promise.text`, m.promise.text);
        assertLen(`${where}.promise.text`, m.promise.text, 80);
        assert.ok(hasName(m.promise.text, city), `${where}.promise.text 应带城市名`);
      } else {
        assert.ok(GUEST_IDS.includes(m.guestId), `${where}.guestId 应是 4 位客人之一`);
        assert.ok(GENERIC_HABIT_IDS.includes(m.habitId), `${where}.habitId 三访应从通用习惯里挑`);
        assert.notEqual(m.habitId, CITY_HABIT[city.id], `${where}.habitId 三访不应重复首访习惯`);
        assert.equal(m.promise, null, `${where}.promise 三访不应再给约定`);
      }

      // 中途明信片素材：2 条可选文案 + 图片说明
      assert.ok(m.mid && typeof m.mid === 'object');
      assert.ok(Array.isArray(m.mid.texts));
      assert.equal(m.mid.texts.length, 2, `${where}.mid.texts 应有 2 条`);
      assert.equal(new Set(m.mid.texts).size, 2);
      for (const [i, t] of m.mid.texts.entries()) {
        assertClean(`${where}.mid.texts[${i}]`, t);
        assertLen(`${where}.mid.texts[${i}]`, t, 160);
      }
      assert.equal(typeof m.mid.caption, 'string');
      assertClean(`${where}.mid.caption`, m.mid.caption);
      assertLen(`${where}.mid.caption`, m.mid.caption, 80);
      assert.ok(hasName(m.mid.caption, city), `${where}.mid.caption 应带城市名`);
    }
    assert.equal(seenTitles.size, 3, `${city.id} 三个 stage 的标题应各不相同`);
    assert.equal(seenNotes.size, 3, `${city.id} 三个 stage 的便条应各不相同`);
    // 三趟带回来的物件各不相同（同城三 stage 不重复）
    const objs = STAGES.map((s) => SL_CITY_MOMENTS[city.id][s].objectId);
    assert.equal(new Set(objs).size, 3, `${city.id} 三个 stage 应带不同的物件：${objs.join(',')}`);
  }
});

/* ══════════════════════════════════════════════════════════════════════════
 * 3. 深度城输出：stage 语义 / 本地朋友 / 客人 / 习惯 / 约定
 * ══════════════════════════════════════════════════════════════════════════ */

test('深度城 12 城 × 3 stage：本地朋友、客人、习惯、约定、物件都按 stage 落位', () => {
  for (const city of DEEP) {
    const localId = LOCAL_FRIEND[city.id];
    const r1 = buildReturnMaterial({ cityId: city.id, stage: 1, seed: 'deep-1' });
    const r2 = buildReturnMaterial({ cityId: city.id, stage: 2, seed: 'deep-1' });
    const r3 = buildReturnMaterial({ cityId: city.id, stage: 3, seed: 'deep-1' });
    for (const [stage, r] of [[1, r1], [2, r2], [3, r3]]) {
      const where = `deep ${city.id} s${stage}`;
      assertMaterialShape(r, where);
      assert.ok(hasName(r.title, city), `${where} 标题应带城市名`);
      assert.ok(hasName(r.note, city), `${where} 便条应带城市名`);
      assert.equal(r.friendId, localId, `${where} 本地朋友不对`);
      assert.equal(r.photo.friendId, localId, `${where} photo.friendId 不对`);
      assert.equal(SL_FRIENDS[localId].cityId, city.id);
      assert.ok(SL_OBJECTS[r.objectId], `${where} 物件非法`);
      assertNoKeepsakeEcho(r, where);
    }
    // 首访：没有客人、有专属习惯、没有承诺
    assert.equal('guestId' in r1, false, `${city.id} 首访不应带客人`);
    assert.equal(r1.habitId, CITY_HABIT[city.id], `${city.id} 首访应带回专属习惯`);
    assert.equal('promise' in r1, false, `${city.id} 首访不应许诺`);
    // 二访：有客人、有承诺、不再给习惯
    assert.ok(GUEST_IDS.includes(r2.guestId), `${city.id} 二访应遇一位客人`);
    assert.equal(r2.photo.guestId, r2.guestId);
    assert.equal('habitId' in r2, false, `${city.id} 二访不应再给习惯`);
    assert.ok(r2.promise, `${city.id} 二访应许下约定`);
    assert.equal(r2.promise.id, 'promise-' + city.id);
    // 三访：有客人、有通用习惯、没有承诺
    assert.ok(GUEST_IDS.includes(r3.guestId), `${city.id} 三访应遇一位客人`);
    assert.ok(GENERIC_HABIT_IDS.includes(r3.habitId), `${city.id} 三访应带回一个通用习惯`);
    assert.equal('promise' in r3, false, `${city.id} 三访不应再给约定`);
    // 三趟标题/便条不同、物件互不相同
    assert.equal(new Set([r1.title, r2.title, r3.title]).size, 3);
    assert.equal(new Set([r1.note, r2.note, r3.note]).size, 3);
    assert.equal(new Set([r1.objectId, r2.objectId, r3.objectId]).size, 3);
  }
});

test('深度城：小吃、NPC、标签都被写进内容；每城首访有小吃', () => {
  for (const city of DEEP) {
    let all = '';
    let stage1 = '';
    for (const stage of STAGES) {
      for (const seed of SEEDS) {
        const r = buildReturnMaterial({ cityId: city.id, stage, seed });
        const blob = [r.title, ...r.lines, r.note, r.photo.caption, r.promise ? r.promise.text : ''].join('\n');
        all += '\n' + blob;
        if (stage === 1) stage1 += '\n' + [r.title, ...r.lines, r.note, r.photo.caption].join('\n');
      }
    }
    assert.ok(stage1.includes(city.snack.name), `${city.id} 首访内容应写到城市小吃「${city.snack.name}」`);
    assert.ok(all.includes(city.npc.name), `${city.id} 内容应写到本地 NPC「${city.npc.name}」`);
    for (const tag of city.tags) {
      assert.ok(all.includes(tag), `${city.id} 内容应写到标签「${tag}」`);
    }
    // 标题与便条里至少出现一次城市全名（里约允许简称）
    const r1 = buildReturnMaterial({ cityId: city.id, stage: 1, seed: 'cov' });
    assert.ok(hasName(r1.title, city));
    assert.ok(hasName(r1.note, city));
  }
});

/* ══════════════════════════════════════════════════════════════════════════
 * 4. 标准城派生：100 城全覆盖
 * ══════════════════════════════════════════════════════════════════════════ */

test('标准城 88 城 × 3 stage：标题带城名、短句带前提与见闻、标签被用上、便条按 stage 不同', () => {
  for (const city of STD) {
    const premiseShown = city.premises[0].replace(/回来了/g, '回港了');
    const fact = city.facts[0];
    const notes = new Set();
    for (const stage of STAGES) {
      for (const seed of SEEDS) {
        const r = buildReturnMaterial({ cityId: city.id, stage, seed });
        const where = `std ${city.id} s${stage} seed=${seed}`;
        assertMaterialShape(r, where);
        assert.ok(r.title.includes(city.name), `${where} 标题应带城市全名：${r.title}`);
        assert.ok(r.note.includes(city.name), `${where} 便条应带城市全名`);
        assert.ok(r.lines.some((l) => l.includes(premiseShown)), `${where} 短句应写到城市前提：${premiseShown}`);
        assert.ok(r.lines.some((l) => l.includes(fact)), `${where} 短句应写到城市见闻：${fact}`);
        // 标准城：没有本地朋友，改成必有 4 位客人之一
        assert.equal(r.friendId, null, `${where} 标准城 friendId 必须为 null`);
        assert.ok(GUEST_IDS.includes(r.guestId), `${where} 标准城应遇一位客人`);
        assert.equal(r.photo.guestId, r.guestId);
        assert.equal('friendId' in r.photo, false);
        assertNoKeepsakeEcho(r, where);
        if (stage === 2) {
          assert.ok(r.promise, `${where} 二访应有约定`);
          assert.equal(r.promise.id, 'promise-' + city.id);
          assert.ok(r.promise.text.includes(city.name), `${where} 约定应带城市名`);
        } else {
          assert.equal('promise' in r, false, `${where} 非二访不应有约定`);
        }
        if (stage === 3) assert.ok(GENERIC_HABIT_IDS.includes(r.habitId), `${where} 三访应给一个通用习惯`);
        if ('habitId' in r) assert.ok(GENERIC_HABIT_IDS.includes(r.habitId), `${where} 标准城习惯只能来自通用池`);
      }
      notes.add(buildReturnMaterial({ cityId: city.id, stage, seed: SEEDS[0] }).note);
    }
    assert.equal(notes.size, 3, `${city.id} 三个 stage 的便条应各不相同`);

    // 每个标签都要在某个 seed 的标题/短句里出现过（类型模板没有漏标签）
    const seen = new Set();
    for (const stage of STAGES) {
      for (const seed of SEEDS) {
        const r = buildReturnMaterial({ cityId: city.id, stage, seed });
        const blob = [r.title, ...r.lines, r.note, r.photo.caption].join('\n');
        for (const tag of city.tags) if (blob.includes(tag)) seen.add(tag);
      }
    }
    for (const tag of city.tags) {
      assert.ok(seen.has(tag), `${city.id} 的标签「${tag}」没有被派生模板用上（检查 TAG_TYPE / TAG_PHRASE / TYPE_TITLE）`);
    }
  }
});

test('标准城：promise 文案逐城不同且不编新地名；habit 只来自通用池', () => {
  const promises = new Map();
  for (const city of STD) {
    const r2 = buildReturnMaterial({ cityId: city.id, stage: 2, seed: 'promise-1' });
    const p = r2.promise;
    assert.ok(p, `${city.id} 缺 promise`);
    assert.equal(p.id, 'promise-' + city.id);
    assert.ok(p.text.includes(city.name), `${city.id} 的 promise 应带城名`);
    // 不编新地名：文案里除了城名与自身标签（或通用词），不应出现别的城市名
    for (const other of CITY_LIST) {
      if (other.id === city.id) continue;
      if (other.name.length < 2) continue;
      if (other.name === city.name) continue;
      // 包含关系不算（如「都柏林」里天然有「柏林」）
      if (city.name.includes(other.name) || other.name.includes(city.name)) continue;
      assert.equal(p.text.includes(other.name), false, `${city.id} 的 promise 出现了别的城市名「${other.name}」：${p.text}`);
    }
    assert.equal(promises.has(p.text), false, `两座城的 promise 文案重复：${p.text}`);
    promises.set(p.text, city.id);
  }
  assert.equal(promises.size, STD.length);
});

/* ══════════════════════════════════════════════════════════════════════════
 * 5. 100 城 × 3 stage 全量：确定性、结构、返回新对象
 * ══════════════════════════════════════════════════════════════════════════ */

test('100 城 × 3 stage × 多种子：材料合法、确定、每次返回新对象', () => {
  let checked = 0;
  for (const city of CITY_LIST) {
    const isDeep = DEEP_IDS.includes(city.id);
    for (const stage of STAGES) {
      for (const seed of SEEDS) {
        const where = `all ${city.id} s${stage} seed=${seed}`;
        const a = buildReturnMaterial({ cityId: city.id, stage, seed });
        const b = buildReturnMaterial({ cityId: city.id, stage, seed });
        assert.deepEqual(a, b, `${where} 同参必须完全确定`);
        assert.notEqual(a, b, `${where} 每次应返回新对象`);
        assert.notEqual(a.lines, b.lines, `${where} lines 不能共用引用`);
        assert.notEqual(a.photo, b.photo, `${where} photo 不能共用引用`);
        assertMaterialShape(a, where);
        if (isDeep) {
          assert.equal(a.friendId, LOCAL_FRIEND[city.id]);
          assert.equal(a.photo.friendId, LOCAL_FRIEND[city.id]);
          assert.ok(hasName(a.title, city));
        } else {
          assert.equal(a.friendId, null);
          assert.ok(GUEST_IDS.includes(a.guestId));
        }
        checked++;
      }
    }
  }
  assert.equal(checked, CITY_LIST.length * STAGES.length * SEEDS.length);
});

test('返回对象可被调用方修改而不污染内容库；同参重建仍一致', () => {
  const cases = [
    { cityId: 'chengdu', stage: 2, seed: 'mut' },
    { cityId: 'shanghai', stage: 2, seed: 'mut' },
    { cityId: 'atlantis', stage: 1, seed: 'mut' },
  ];
  for (const input of cases) {
    const fresh = buildReturnMaterial(input);
    const dirty = buildReturnMaterial(input);
    dirty.title = '被改了';
    dirty.lines.push('被加了');
    dirty.lines[0] = '被换了';
    dirty.note = '被改了';
    dirty.photo.tilt = 99;
    dirty.photo.caption = '被改了';
    if (dirty.promise) dirty.promise.text = '被改了';
    const again = buildReturnMaterial(input);
    assert.deepEqual(again, fresh, `${JSON.stringify(input)} 返回对象被改后不应影响下一次构建`);
    assert.notEqual(again.title, '被改了');
  }
  // SL_CITY_MOMENTS 不被 build 改动（深度城 stage2 的 promise 是拷贝）
  const p = SL_CITY_MOMENTS.chengdu[2].promise;
  const r = buildReturnMaterial({ cityId: 'chengdu', stage: 2, seed: 'mut2' });
  assert.notEqual(r.promise, p, 'promise 应返回拷贝，不能把表里的对象交出去');
  r.promise.text = '被改了';
  assert.equal(SL_CITY_MOMENTS.chengdu[2].promise.text, p.text);
});

/* ══════════════════════════════════════════════════════════════════════════
 * 6. seed / stage：变化与清洗
 * ══════════════════════════════════════════════════════════════════════════ */

test('seed 会带来变化：倾斜角、短句取舍、物件/客人/主题都会随 seed 动', () => {
  for (const city of DEEP) {
    for (const stage of STAGES) {
      const tilts = new Set();
      const outputs = new Set();
      for (const seed of SEEDS) {
        const r = buildReturnMaterial({ cityId: city.id, stage, seed });
        tilts.add(r.photo.tilt);
        outputs.add(JSON.stringify({ lines: r.lines, note: r.note, caption: r.photo.caption, tilt: r.photo.tilt }));
      }
      assert.ok(tilts.size >= 2, `${city.id} s${stage} 的 tilt 不随 seed 变化`);
      assert.ok(outputs.size >= 2, `${city.id} s${stage} 的材料完全不随 seed 变化`);
    }
  }
  for (const city of STD) {
    const tilts = new Set();
    const outputs = new Set();
    for (const stage of STAGES) {
      for (const seed of SEEDS) {
        const r = buildReturnMaterial({ cityId: city.id, stage, seed });
        tilts.add(r.photo.tilt);
        outputs.add(JSON.stringify({ title: r.title, lines: r.lines, note: r.note, objectId: r.objectId, guestId: r.guestId, tilt: r.photo.tilt }));
      }
    }
    assert.ok(tilts.size >= 2, `${city.id} 的 tilt 不随 seed 变化`);
    assert.ok(outputs.size >= 4, `${city.id} 的材料变化太少（${outputs.size} 种）`);
  }
});

test('stage 清洗：0/负数/NaN/缺省 → 1；≥3 → 3；字符串数字也认；mid 同样清洗', () => {
  for (const cityId of ['chengdu', 'shanghai']) {
    const s1 = buildReturnMaterial({ cityId, stage: 1, seed: 'norm' });
    const s2 = buildReturnMaterial({ cityId, stage: 2, seed: 'norm' });
    const s3 = buildReturnMaterial({ cityId, stage: 3, seed: 'norm' });
    for (const bad of [0, -1, -99, NaN, undefined, null, 'abc', {}]) {
      assert.deepEqual(buildReturnMaterial({ cityId, stage: bad, seed: 'norm' }), s1, `${cityId} stage=${String(bad)} 应落到 1`);
    }
    assert.deepEqual(buildReturnMaterial({ cityId, stage: '2', seed: 'norm' }), s2);
    assert.deepEqual(buildReturnMaterial({ cityId, stage: 2.9, seed: 'norm' }), s2);
    for (const big of [3, 4, 9, 99, '3', '99']) {
      assert.deepEqual(buildReturnMaterial({ cityId, stage: big, seed: 'norm' }), s3, `${cityId} stage=${String(big)} 应封顶到 3`);
    }
    // mid 同样清洗
    assert.deepEqual(buildMidMaterial({ cityId, stage: 0, seed: 'norm' }), buildMidMaterial({ cityId, stage: 1, seed: 'norm' }));
    assert.deepEqual(buildMidMaterial({ cityId, stage: 99, seed: 'norm' }), buildMidMaterial({ cityId, stage: 3, seed: 'norm' }));
    assert.deepEqual(buildMidMaterial({ cityId, stage: '2', seed: 'norm' }), buildMidMaterial({ cityId, stage: 2, seed: 'norm' }));
  }
  // stage 之间确实不同（深度城标题/便条不同；标准城便条不同）
  assert.notEqual(buildReturnMaterial({ cityId: 'chengdu', stage: 1, seed: 'd' }).title, buildReturnMaterial({ cityId: 'chengdu', stage: 2, seed: 'd' }).title);
  assert.notEqual(buildReturnMaterial({ cityId: 'shanghai', stage: 1, seed: 'd' }).note, buildReturnMaterial({ cityId: 'shanghai', stage: 2, seed: 'd' }).note);
});

/* ══════════════════════════════════════════════════════════════════════════
 * 7. 旧物呼应（takenKeepsakeId）
 * ══════════════════════════════════════════════════════════════════════════ */

test('takenKeepsakeId：原样回传；短句与便条都呼应；不改变行数；坏值不出错', () => {
  const places = [
    ['chengdu', 1],
    ['kyoto', 2],
    ['shanghai', 1],
    ['paris', 2],
    ['atlantis', 1],
  ];
  for (const taken of OBJECT_IDS) {
    const objName = SL_OBJECTS[taken].name;
    for (const [cityId, stage] of places) {
      const where = `keepsake ${taken} @ ${cityId} s${stage}`;
      const r = buildReturnMaterial({ cityId, stage, seed: 'keep-' + taken, takenKeepsakeId: taken });
      assertMaterialShape(r, where);
      assert.equal(r.usedKeepsakeId, taken, `${where} usedKeepsakeId 必须原样回传`);
      assert.equal(r.lines.length, 3, `${where} 带旧物时仍应是 3 条短句`);
      assert.ok(r.lines.some((l) => l.includes(objName)), `${where} 短句里应提到旧物「${objName}」`);
      assert.ok(r.note.includes('没丢'), `${where} 便条里应有「没丢」的呼应`);
      assert.ok(r.note.includes(objName), `${where} 便条里应提到旧物「${objName}」`);
      assert.ok(r.note.includes('门口放着的'), `${where} 便条应交代旧物来自门口`);
      assert.deepEqual(buildReturnMaterial({ cityId, stage, seed: 'keep-' + taken, takenKeepsakeId: taken }), r, `${where} 应确定`);
    }
  }
  // 带 keepsake: 前缀也能认出名字，但原样回传
  {
    const r = buildReturnMaterial({ cityId: 'kyoto', stage: 1, seed: 'k', takenKeepsakeId: 'keepsake:key' });
    assert.equal(r.usedKeepsakeId, 'keepsake:key');
    assert.ok(r.lines.some((l) => l.includes('旧钥匙')));
    assert.ok(r.note.includes('旧钥匙'));
  }
  // 不认识的旧物 id：也原样回传 + 通用呼应
  for (const weird of ['ghost_obj', 'not-a-real-object', 'ticket-2']) {
    const r = buildReturnMaterial({ cityId: 'chengdu', stage: 1, seed: 'w', takenKeepsakeId: weird });
    assertMaterialShape(r, 'weird keepsake');
    assert.equal(r.usedKeepsakeId, weird);
    assert.ok(r.lines.some((l) => l.includes('旧东西')), '未知旧物应给通用呼应');
    assert.ok(r.note.includes('没丢'));
  }
  // 标准城带旧物时依然保留前提与见闻（只把中间一条换成旧物）
  {
    const city = CITY_BY_ID.shanghai;
    const r = buildReturnMaterial({ cityId: 'shanghai', stage: 1, seed: 'stdk', takenKeepsakeId: 'ticket' });
    assert.ok(r.lines.some((l) => l.includes(city.premises[0])), '前提不能被旧物挤掉');
    assert.ok(r.lines.some((l) => l.includes(city.facts[0])), '见闻不能被旧物挤掉');
    assert.equal(r.lines.length, 3);
  }
  // 没给 / 空 / 非字符串：不产生呼应，也不出现 usedKeepsakeId
  for (const bad of [undefined, null, '', '   ', 123, {}, [], true]) {
    for (const cityId of ['chengdu', 'shanghai', 'atlantis']) {
      const r = buildReturnMaterial({ cityId, stage: 1, seed: 'nk', takenKeepsakeId: bad });
      assert.equal('usedKeepsakeId' in r, false, `takenKeepsakeId=${String(bad)} 不应回传`);
      assertNoKeepsakeEcho(r, `no-keepsake ${cityId}`);
      assertMaterialShape(r, 'no keepsake');
    }
  }
});

/* ══════════════════════════════════════════════════════════════════════════
 * 8. 中途明信片材料
 * ══════════════════════════════════════════════════════════════════════════ */

test('buildMidMaterial：100 城 × 3 stage 全覆盖、确定、不带归期；深度城逐 stage 不同', () => {
  for (const city of CITY_LIST) {
    const isDeep = DEEP_IDS.includes(city.id);
    for (const stage of STAGES) {
      const captions = new Set();
      const texts = new Set();
      for (const seed of SEEDS) {
        const where = `mid ${city.id} s${stage} seed=${seed}`;
        const m = buildMidMaterial({ cityId: city.id, stage, seed });
        const again = buildMidMaterial({ cityId: city.id, stage, seed });
        assert.deepEqual(m, again, `${where} 同参必须确定`);
        assert.notEqual(m, again, `${where} 每次应返回新对象`);
        assert.deepEqual(Object.keys(m).sort(), ['caption', 'text'], `${where} 只应有 text/caption`);
        assert.equal(typeof m.text, 'string');
        assertClean(`${where}.text`, m.text);
        assertLen(`${where}.text`, m.text, 160);
        assert.equal(typeof m.caption, 'string');
        assertClean(`${where}.caption`, m.caption);
        assertLen(`${where}.caption`, m.caption, 80);
        assert.ok(hasName(m.caption, city), `${where}.caption 应带城市名：${m.caption}`);
        // 标准城文案由城市名 + 标签派生；深度城至少 caption 带城名
        if (!isDeep) assert.ok(m.text.includes(city.name), `${where}.text 应带城市名`);
        captions.add(m.caption);
        texts.add(m.text);
      }
      assert.ok(texts.size >= 2, `${city.id} s${stage} 的中途文案不随 seed 变化`);
      if (isDeep) assert.equal(captions.size, 1, `${city.id} s${stage} 的 caption 应固定`);
    }
    if (isDeep) {
      const caps = STAGES.map((s) => buildMidMaterial({ cityId: city.id, stage: s, seed: SEEDS[0] }).caption);
      assert.equal(new Set(caps).size, 3, `${city.id} 三个 stage 的中途明信片 caption 应各不相同`);
      for (const s of STAGES) {
        const texts = new Set(SEEDS.map((seed) => buildMidMaterial({ cityId: city.id, stage: s, seed }).text));
        assert.equal(texts.size, 2, `${city.id} s${s} 应有两句不同的中途文案（seed 各取一句）`);
      }
    }
  }
});

/* ══════════════════════════════════════════════════════════════════════════
 * 9. 坏入参 / 未知城市：安全兜底
 * ══════════════════════════════════════════════════════════════════════════ */

test('未知城市与坏入参：不抛错、不返回半成品、id 仍合法', () => {
  const badInputs = [
    undefined, null, 'chengdu', 42, [], {},
    { cityId: '' }, { cityId: '   ' }, { cityId: 'atlantis' }, { cityId: '成都' },
    { cityId: 123 }, { cityId: '__proto__' }, { cityId: 'constructor' }, { cityId: 'toString' },
    { cityId: 'hasOwnProperty' }, { cityId: 'Chengdu' }, { cityId: 'chengdu ' },
  ];
  for (const input of badInputs) {
    const r = buildReturnMaterial(input);
    const where = `bad return ${JSON.stringify(input)}`;
    assert.equal(typeof r.title, 'string');
    assert.ok(r.title.length > 0);
    assertMaterialShape(r, where);
    assertNoKeepsakeEcho(r, where);
    if (r.title === '路上 · 说不清是哪') {
      assert.equal('promise' in r, false, `${where} 未知城市不应有 promise`);
      assert.equal('habitId' in r, false, `${where} 未知城市不应有 habitId`);
    }
    const m = buildMidMaterial(input);
    assert.equal(typeof m.text, 'string');
    assert.ok(m.text.length > 0);
    assert.equal(typeof m.caption, 'string');
    assert.ok(m.caption.length > 0);
    assertClean('bad mid text', m.text);
    assertClean('bad mid caption', m.caption);
    assertLen('bad mid text', m.text, 160);
    assertLen('bad mid caption', m.caption, 80);
  }
  // 未知城市的固定兜底：标题/客人/物件都稳定、无本地朋友
  for (const input of [undefined, null, {}, { cityId: 'atlantis' }, { cityId: 1 }, { cityId: '__proto__' }]) {
    const r = buildReturnMaterial(input);
    assert.equal(r.title, '路上 · 说不清是哪');
    assert.equal(r.friendId, null);
    assert.ok(GUEST_IDS.includes(r.guestId));
    assert.ok(Object.prototype.hasOwnProperty.call(SL_OBJECTS, r.objectId));
    assert.notEqual(buildReturnMaterial(input).objectId, undefined);
  }
  // 末尾有空格的城名会被 trim 后正常识别为深度城
  const trimmed = buildReturnMaterial({ cityId: '  chengdu  ', stage: 1, seed: 'trim' });
  assert.equal(trimmed.friendId, 'grandma');
  assert.equal('usedKeepsakeId' in trimmed, false);
  // 未知城市 + 旧物：仍原样回传并呼应
  const r = buildReturnMaterial({ cityId: 'atlantis', stage: 1, seed: 'x', takenKeepsakeId: 'ticket' });
  assert.equal(r.usedKeepsakeId, 'ticket');
  assert.ok(r.note.includes('票根'));
  // 极端 seed（对象/数字/布尔/NaN）不抛错且确定
  for (const seed of [{}, [], 0, 1, false, true, NaN, Infinity, '带空格 的 seed']) {
    const a = buildReturnMaterial({ cityId: 'shanghai', stage: 2, seed });
    const b = buildReturnMaterial({ cityId: 'shanghai', stage: 2, seed });
    assert.deepEqual(a, b, `seed=${String(seed)} 应确定`);
    assertMaterialShape(a, `seed ${String(seed)}`);
  }
});

/* ══════════════════════════════════════════════════════════════════════════
 * 10. 可达性：16 物件 / 16 朋友 / 22 习惯 / 100 承诺
 * ══════════════════════════════════════════════════════════════════════════ */

test('可达性：16 件物件、16 位朋友、22 个习惯、100 条承诺都能被真实跑到', () => {
  const objects = new Set();
  const friends = new Set();
  const habits = new Set();
  const promises = new Set();
  for (const city of CITY_LIST) {
    for (const stage of STAGES) {
      for (const seed of SEEDS) {
        const r = buildReturnMaterial({ cityId: city.id, stage, seed });
        assert.ok(Object.prototype.hasOwnProperty.call(SL_OBJECTS, r.objectId), `每趟都必须有一件合法物件：${city.id}`);
        objects.add(r.objectId);
        if (r.friendId) friends.add(r.friendId);
        if (r.guestId) friends.add(r.guestId);
        if (r.habitId) habits.add(r.habitId);
        if (r.promise) promises.add(r.promise.id);
      }
    }
  }
  assert.deepEqual([...objects].sort(), OBJECT_IDS.slice().sort(), '16 件物件都应能被带回来');
  assert.deepEqual([...friends].sort(), FRIEND_IDS.slice().sort(), '16 位朋友都应能出现');
  assert.deepEqual([...habits].sort(), SL_HABITS.map((h) => h.id).sort(), '22 个习惯都应能被触发');
  const expectedPromises = CITY_LIST.map((c) => 'promise-' + c.id).sort();
  assert.deepEqual([...promises].sort(), expectedPromises, '100 城各有一条可触发的约定（深度城/标准城都在二访）');
  // 深度城首访与三访各至少贡献一个非通用/通用习惯
  const deepHabits = new Set();
  const genericHabits = new Set();
  for (const city of DEEP) {
    deepHabits.add(buildReturnMaterial({ cityId: city.id, stage: 1, seed: 'h' }).habitId);
    genericHabits.add(buildReturnMaterial({ cityId: city.id, stage: 3, seed: 'h' }).habitId);
  }
  assert.deepEqual([...deepHabits].sort(), Object.values(CITY_HABIT).sort(), '12 个专属习惯都应由对应深度城首访带回');
  for (const id of genericHabits) assert.ok(GENERIC_HABIT_IDS.includes(id));
});

/* ══════════════════════════════════════════════════════════════════════════
 * 11. 纯函数源码守卫 + 素材路径
 * ══════════════════════════════════════════════════════════════════════════ */

test('纯函数守卫：内容库不读时钟/文件/网络、不用随机数；导出形状固定', () => {
  const src = readFileSync(path.join(ROOT, 'core', 'second-life-content.js'), 'utf8');
  const guards = [
    ['Math.random', /Math\.random/],
    ['时钟', /\bDate\b|performance\.now/],
    ['文件/网络 IO', /readFile|writeFile|node:fs|from ['"]fs|require\(|fetch\(|XMLHttpRequest|http:\/\/|https:\/\//],
    ['定时器/进程', /setTimeout|setInterval|process\./],
  ];
  for (const [name, re] of guards) {
    assert.equal(re.test(src), false, `内容库源码不应出现「${name}」相关调用（纯函数约束）`);
  }
  const imports = (src.match(/^import\s.+$/gm) || []).map((s) => s.trim());
  assert.deepEqual(imports, ["import { cityById } from './cities.js';"], '内容库只允许 import 纯数据层 cities.js');
  // 必须导出（§6）
  const tables = { SL_OBJECTS, SL_FRIENDS, SL_HABITS, SL_TASTES, SL_STARTER_CITIES, SL_CITY_MOMENTS };
  for (const name of Object.keys(tables)) {
    assert.ok(tables[name] !== null && typeof tables[name] === 'object', `${name} 必须是表（object/array）`);
  }
  assert.equal(typeof friendForCity, 'function');
  assert.equal(typeof buildMidMaterial, 'function');
  assert.equal(typeof buildReturnMaterial, 'function');
});

test('素材路径：文件名按约定；100 城底图存在；v3 素材未齐时跳过、齐了则全部非空', (t) => {
  // 文件名约定：裸文件名（不含路径/URL），由 view 或路由拼 /life/art/ 前缀
  for (const o of Object.values(SL_OBJECTS)) {
    assert.match(o.image, /^object-[a-z0-9_]+\.jpg$/, `物件图名不合约定：${o.image}`);
    assert.equal(o.image.includes('/'), false, 'image 应是裸文件名，不带路径');
  }
  for (const f of Object.values(SL_FRIENDS)) {
    assert.match(f.image, /^friend-[a-z0-9_]+\.jpg$/, `朋友图名不合约定：${f.image}`);
    assert.equal(f.image.includes('/'), false, 'image 应是裸文件名，不带路径');
  }
  for (const o of Object.values(SL_OBJECTS)) {
    assert.ok(o.image === 'object-' + o.id + '.jpg');
  }
  for (const f of Object.values(SL_FRIENDS)) {
    assert.ok(f.image === 'friend-' + f.id + '.jpg');
  }

  // 100 城照片底图（/travel/photo/<id>.jpg）：仓库已带；缺了就是真缺口，直接红
  const photoDir = path.join(ROOT, 'assets', 'travel', 'photos');
  if (existsSync(photoDir)) {
    for (const city of CITY_LIST) {
      const file = path.join(photoDir, city.id + '.jpg');
      assert.ok(existsSync(file), `缺少城市底图 assets/travel/photos/${city.id}.jpg（/travel/photo/${city.id}.jpg 会 404）`);
      assert.ok(statSync(file).size > 0, `城市底图是空文件：${city.id}.jpg`);
    }
  } else {
    t.diagnostic('assets/travel/photos 不存在，跳过 100 城底图检查');
  }

  // v3 素材（16 朋友 + 16 物件 + 3 场景）：由并行素材任务生成；
  // 未齐时跳过（不把别人的半成品算成自己的失败），齐了则逐个校验存在且非空。
  const v3Dir = path.join(ROOT, 'assets', 'travel', 'v3');
  if (!existsSync(v3Dir)) {
    t.skip('assets/travel/v3 尚未生成（素材任务并行中），跳过 v3 文件存在性检查');
    return;
  }
  const need = [
    ...Object.values(SL_OBJECTS).map((o) => o.image),
    ...Object.values(SL_FRIENDS).map((f) => f.image),
    'scene-home.jpg', 'scene-away.jpg', 'scene-return.jpg',
  ];
  assert.equal(need.length, 35);
  const missing = need.filter((name) => !existsSync(path.join(v3Dir, name)));
  if (missing.length) {
    t.skip(`assets/travel/v3 素材未齐（缺 ${missing.length}/35：${missing.slice(0, 5).join(', ')}…），跳过存在性检查`);
    return;
  }
  for (const name of need) {
    assert.ok(statSync(path.join(v3Dir, name)).size > 0, `v3 素材是空文件：${name}`);
  }
});
