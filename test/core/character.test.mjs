import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCharacter } from '../../lib/character.js';

test('角色档案：默认值来自包内 config/character.json', () => {
  const c = loadCharacter({ dshHome: '', env: {} });
  assert.equal(c.name, '鲨猪');
  assert.equal(c.route, '/dsh-pet-7340');
  assert.ok(c.assetVersion >= 1);
  assert.equal(c.clips.eat.length > 0, true);
});

test('角色档案：用户覆盖文件会与默认值深合并（clips 只覆盖给出的键）', () => {
  const home = mkdtempSync(join(tmpdir(), 'spg-char-'));
  mkdirSync(join(home, 'dsh-pet-games'), { recursive: true });
  writeFileSync(join(home, 'dsh-pet-games', 'character.json'), JSON.stringify({
    name: '测试猪', route: 'other-route/', assetVersion: 7, clips: { eat: '吃-测试' },
  }));
  const c = loadCharacter({ dshHome: home, env: {} });
  assert.equal(c.name, '测试猪');
  assert.equal(c.route, '/other-route', '路由要补前导斜杠并去掉尾斜杠');
  assert.equal(c.assetVersion, 7);
  assert.equal(c.clips.eat, '吃-测试');
  assert.equal(c.clips.walk.length > 0, true, '没覆盖的片段要保留默认值');
  rmSync(home, { recursive: true, force: true });
});

test('角色档案：环境变量优先级最高（DSH_PET_ROUTE / DSH_PET_NAME）', () => {
  const c = loadCharacter({ dshHome: '', env: { DSH_PET_ROUTE: '/dsh-pet-9999', DSH_PET_NAME: '环境猪' } });
  assert.equal(c.route, '/dsh-pet-9999');
  assert.equal(c.name, '环境猪');
});

test('角色档案：坏文件不影响启动（回退默认值）', () => {
  const home = mkdtempSync(join(tmpdir(), 'spg-char-bad-'));
  mkdirSync(join(home, 'dsh-pet-games'), { recursive: true });
  writeFileSync(join(home, 'dsh-pet-games', 'character.json'), '{ 这不是 JSON');
  const c = loadCharacter({ dshHome: home, env: {} });
  assert.equal(c.name, '鲨猪');
  rmSync(home, { recursive: true, force: true });
});

test('角色档案 display.atlas：合法相对路径保留，空/穿越/绝对/非字符串回落默认', () => {
  assert.equal(loadCharacter({ dshHome: '', env: {} }).display.atlas, 'assets/pet/atlas', '包内默认');

  const home = mkdtempSync(join(tmpdir(), 'spg-char-atlas-'));
  const file = join(home, 'dsh-pet-games', 'character.json');
  try {
    mkdirSync(join(home, 'dsh-pet-games'), { recursive: true });

    // 非法：`..` 穿越、盘符/POSIX/UNC 绝对路径、空串、非字符串。全部回退默认目录。
    for (const bad of [
      '..', '../outside', 'assets/pet/../atlas', 'assets\\..\\outside',
      'C:\\pet\\atlas', 'D:/pet/atlas', '/tmp/atlas', '\\\\server\\share\\atlas',
      '', '   ', 42, null, true, [], {},
    ]) {
      writeFileSync(file, JSON.stringify({ display: { atlas: bad } }));
      assert.equal(
        loadCharacter({ dshHome: home, env: {} }).display.atlas,
        'assets/pet/atlas',
        '非法值必须回落默认：' + JSON.stringify(bad),
      );
    }

    // 合法：只覆盖 atlas，petWidth 保留默认；值原样保留。
    writeFileSync(file, JSON.stringify({ display: { atlas: 'assets/pet/atlas-v2' } }));
    const legal = loadCharacter({ dshHome: home, env: {} });
    assert.equal(legal.display.atlas, 'assets/pet/atlas-v2', '合法值保留');
    assert.equal(legal.display.petWidth, 420, '只给 atlas 时 petWidth 仍走默认');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
