/**
 * 「敲键盘模式」场景配置 v4 —— 局部网格蒙皮 + 分层状态。
 *
 * 素材：bA2 协调主视觉；左臂+白鼠标单独成层（沿肩到手的权重连续拉伸，不是旋转裁切件）；
 * 眼睛单独成层；五个无眼、无左臂的底图共用同一张脸/头套像素。
 * 落爪底不再用「替换右半边」的整块 ROI：从一张去掉举爪的干净底开始，只贴进落下的新爪。
 * @module dsh-pet/runtime/electron-helper/bongo-scene
 */
'use strict';

const BONGO_KEY_NAMES = [
  'Alt', 'AltRight', 'Backquote', 'Backspace', 'CapsLock', 'Ctrl', 'CtrlRight', 'Delete',
  'Enter', 'Escape', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N',
  'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'Meta', '0', '1', '2', '3',
  '4', '5', '6', '7', '8', '9', 'Shift', 'ShiftRight', 'Slash', 'Space', 'Tab',
];

// 四张落爪图：按常见左右手分区（原 far-right 并入 right）。
const BONGO_PRESS_ZONE_KEYS = {
  left: [
    'Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F', 'Z', 'X', 'C', 'V', '1', '2', '3', '4', '5',
    'Tab', 'CapsLock', 'Shift', 'Ctrl', 'Alt', 'Escape', 'Backquote',
  ],
  center: ['T', 'G', 'B', '6', 'Y', 'H', 'N', '7'],
  right: [
    'U', 'J', 'M', '8', 'I', 'K', '9', 'O', 'L', '0', 'Meta', 'P', 'Enter', 'Backspace',
    'Delete', 'ShiftRight', 'CtrlRight', 'AltRight', 'Slash',
  ],
  space: ['Space'],
};
const BONGO_PRESS_ZONES = Object.fromEntries(
  Object.entries(BONGO_PRESS_ZONE_KEYS).flatMap(([zone, names]) => names.map((name) => [name, zone])),
);

window.PET_BONGO_SCENE = {
  w: 612,
  h: 354,
  // 全幅内容整体缩放 + 底部居中锚点：让键盘/鼠标/角色都比 BongoCat 收敛一点（可改）。
  displayScale: 0.86,
  anchorX: 306,
  anchorY: 354,
  // 命中区是缩放后的屏幕坐标（pointer-target.js 的 BONGO_HIT_BOX 同步）。
  // 由 (70,8)-(560,354) 经 anchor(306,354) ×0.86 算出。
  hitBox: { x0: 103.04, y0: 56.44, x1: 524.44, y1: 354 },
  layers: {
    'base-idle': 'bongo-art/states/base-idle.webp',
    'base-press-left': 'bongo-art/states/base-press-left.webp',
    'base-press-center': 'bongo-art/states/base-press-center.webp',
    'base-press-right': 'bongo-art/states/base-press-right.webp',
    'base-press-space': 'bongo-art/states/base-press-space.webp',
    arm: 'bongo-art/states/arm.webp',
    'eyes-open': 'bongo-art/states/eyes-open.webp',
    'eyes-closed': 'bongo-art/states/eyes-closed.webp',
    'mouse-left-glow': 'bongo-art/states/mouse-left-glow.webp',
    'mouse-right-glow': 'bongo-art/states/mouse-right-glow.webp',
  },
  // 局部层的逻辑 bbox（[x,y,w,h] @612×354），渲染端用它开 WebGL scissor，不重画全屏空白。
  layerRects: {
    arm: [47, 145, 189, 186],
    'eyes-open': [253, 152, 122, 44],
    'eyes-closed': [253, 152, 122, 44],
    'mouse-left-glow': [75, 266, 74, 76],
    'mouse-right-glow': [111, 270, 57, 57],
  },
  keys: Object.fromEntries(BONGO_KEY_NAMES.map((name) => [name, true])),
  pressZones: BONGO_PRESS_ZONES,
  // WebGL 顶点网格的连续形变参数（坐标均为 612×354 场景坐标）。
  motion: {
    // 头/眼/头套的椭圆权重。只影响这一块；桌子、键盘、鼠标垫在权重为 0 的区域，不会跟着晃。
    head: {
      cx: 300, cy: 123, rx: 178, ry: 125, inner: 0.80, outer: 1.08,
      pivotX: 300, pivotY: 230,
      angleX: 3.2, angleSway: 0.7, angleBreath: 0.4,
      shiftX: 5.0, shiftY: 2.8, breathY: 1.6,
    },
    // 左臂层：从肩根(225,228，权重 0)向外到手掌(权重 1)渐变，指针让它沿网格连续拉伸；
    // 没有旋转、没有整张裁切件的硬边；只影响 arm 层的像素，背景完全在它下面。
    arm: { x: 225, y: 228, inner: 10, outer: 120, dx: 16.0, dy: 7.5 },
    eyes: { dx: 3.0, dy: 2.0 },
    smoothPerFrame60: 0.75, // 指针平滑；60fps 下每帧走 25%
    breathCycle: 3.6,
    swayCycle: 6.5,
  },
  // 待机 15fps，输入后短时 30fps。只画 base 全幅 + 局部 arm / eyes / glow 小矩形。
  frameRate: { idle: 15, active: 30, boostMs: 600 },
  blink: { delayMin: 2600, delayMax: 6200, duration: 130 },
  mesh: { cols: 40, rows: 24 },
};

window.PET_BONGO_KEYS = Object.keys(window.PET_BONGO_SCENE.keys).map((name) => ({ name }));
window.PET_BONGO_VERSION = '0.16.1-arm-root';
