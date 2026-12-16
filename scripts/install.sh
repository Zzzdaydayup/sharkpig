#!/usr/bin/env bash
# 一键安装 dsh-pet-games 到 DSH profile（macOS / Linux）
# 用法:
#   bash scripts/install.sh                                  # 用当前仓库本地路径
#   bash scripts/install.sh --source github --repo owner/dsh-pet-games
#   bash scripts/install.sh --with-dsh-pet                   # 额外装旧回退渲染（dsh-pet）
set -euo pipefail

SOURCE=file
REPO=""
PROFILE=web
WITH_PET=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --source) SOURCE="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --profile) PROFILE="$2"; shift 2 ;;
    --with-dsh-pet) WITH_PET=1; shift ;;
    --skip-pet) WITH_PET=0; shift ;;
    *) echo "未知参数: $1"; exit 1 ;;
  esac
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "=== 环境检查 ==="
command -v dsh >/dev/null || { echo "找不到 dsh，请先安装 DeepSeek Harness"; exit 1; }
command -v node >/dev/null || { echo "找不到 node"; exit 1; }
NODE_MAJOR=$(node -v | sed -E 's/^v([0-9]+).*/\1/')
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "node 版本过低：$(node -v)，需要 >= 22"; exit 1
fi
echo "  OK   node $(node -v) / dsh 可用"

echo "=== 检查 dsh-pet（桌宠本体）==="
if dsh --profile "$PROFILE" --dump-config 2>/dev/null | grep -Eq '^[[:space:]]*-?[[:space:]]*id:[[:space:]]*dsh-pet[[:space:]]*$'; then
  echo "  OK   dsh-pet 已安装"
elif [[ $WITH_PET -eq 1 ]]; then
  dsh plugin --profile "$PROFILE" add dsh-pet
else
  echo "  OK   不需要 dsh-pet（默认使用自带 Canvas2D 运行时 + 图集；要旧回退再加 --with-dsh-pet）"
fi

echo "=== 安装 dsh-pet-games ==="
if [[ "$SOURCE" == "github" ]]; then
  [[ -n "$REPO" ]] || { echo "--source github 需要 --repo <owner/name>"; exit 1; }
  SPEC="github:$REPO"
else
  SPEC="file:$ROOT"
fi
echo "  spec = $SPEC"
dsh plugin --profile "$PROFILE" add "$SPEC"

echo "=== 验证配置 ==="
dsh --profile "$PROFILE" --dump-config 2>/dev/null | grep -q 'dsh-pet-games' \
  && echo "  OK   配置树里已有 dsh-pet-games" \
  || { echo "  配置树里没找到 dsh-pet-games"; exit 1; }

cat <<'EOF'

=== 下一步（要你手动做）===
  1. 重启 dsh web
  2. 刷新 DSH 页面，右键点小猪，应看到十项：
     🍅 番茄钟 / 🐷 猪猪食堂 / 🍀 旅行 / 🥊 打鲨猪 / 💬 对话 / ⚙ 设置
     🔔 勿扰：关 / 🌀 碎碎念 / 🎬 动作 / ⌨️ 敲键盘模式
     出门（away）时只有「🐷 猪猪食堂 / 🍀 旅行」两项
  3. 验证接口：GET /sharkpig-games/state（DSH Web 有登录鉴权，未带会话返回 401 属正常）
EOF
