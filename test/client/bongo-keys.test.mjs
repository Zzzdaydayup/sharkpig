// 89b-bongo 的纯函数：键码映射、视口指针归一化（不需要 DOM / WebGL）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../../lib/client/parts/89b-bongo.js', import.meta.url), 'utf8');
const sandbox = { console, globalThis: null };
sandbox.globalThis = sandbox;
vm.runInNewContext(SOURCE, sandbox, { filename: '89b-bongo.js' });
const B = sandbox.SPG_BONGO;

test('bongo keyName：只映射 bongo-scene 支持的 52 键，未知键返回空串', () => {
  assert.equal(B.keyName('KeyQ'), 'Q');
  assert.equal(B.keyName('Digit5'), '5');
  assert.equal(B.keyName('Space'), 'Space');
  assert.equal(B.keyName('ShiftLeft'), 'Shift');
  assert.equal(B.keyName('ControlRight'), 'CtrlRight');
  assert.equal(B.keyName('MetaLeft'), 'Meta');
  assert.equal(B.keyName('F1'), '');
  assert.equal(B.keyName('Numpad1'), '');
});

test('bongo pointer：视口坐标映射到 [-1,1]，右为正 x、下为正 y；坏值夹到 0', () => {
  assert.deepEqual({ ...B.pointer(0, 0, 1000, 500) }, { x: -1, y: -1 });
  assert.deepEqual({ ...B.pointer(500, 250, 1000, 500) }, { x: 0, y: 0 });
  assert.deepEqual({ ...B.pointer(1000, 500, 1000, 500) }, { x: 1, y: 1 });
  assert.deepEqual({ ...B.pointer(2000, -500, 1000, 500) }, { x: 1, y: -1 });
  assert.deepEqual({ ...B.pointer('x', undefined, 1000, 500) }, { x: 0, y: 0 });
});
