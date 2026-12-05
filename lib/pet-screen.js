/**
 * 从宠物 /state 的返回里读出「屏幕上是什么」（R2 拆分：director.js 有 450 行棘轮）。
 * 形状来自 dsh-pet：pets.<id>.anim.data.url + sections.workStatus.data.state。
 */
export function readPetScreen(j, pid) {
  const leaf = j && j.pets && j.pets[pid];
  const d = (leaf && leaf.anim && leaf.anim.data) || {};
  const url = d.url ? String(d.url) : '';
  const clip = url ? decodeURIComponent(url).split('/').pop().replace(/\.webm.*/, '') : String(d.name || '');
  // 「工作」的判据是屏幕上真的在演：既认 workStatus 段，也认宠物本体直接投的「工作状态-*」片段。
  // （测试/第三方插件会绕过 workStatus 直接 /anim；只读段会把这段让路漏掉。）
  const working = String(j?.sections?.workStatus?.data?.state || '') === 'working'
    || clip.startsWith('工作状态');
  return { clip: clip || null, working };
}
