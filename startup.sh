#!/usr/bin/env bash
# China History Atlas — 一键启动后端（FastAPI）和前端（Vite）
#
#   ./startup.sh          开发模式：后端 + 前端热更新（http://127.0.0.1:5173）
#   ./startup.sh --prod   只启动后端，由后端直接提供已构建好的前端（frontend/dist）
#
# 环境变量：API_PORT（默认 8000）、WEB_PORT（默认 5173）。端口被占用时自动顺延到下一个空闲端口。
# 按 Ctrl+C 同时停止两个服务。
set -euo pipefail
cd "$(dirname "$0")"

API_PORT=${API_PORT:-8000}
WEB_PORT=${WEB_PORT:-5173}
MODE=${1:-dev}

port_free() { ! lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
next_free() { local p=$1; while ! port_free "$p"; do p=$((p + 1)); done; echo "$p"; }

# Python：优先用项目的虚拟环境
if [ -f .venv/bin/activate ]; then set +u; source .venv/bin/activate; set -u; fi
PY=$(command -v python || command -v python3 || true)
[ -n "$PY" ] || { echo "找不到 python。请先安装 Python 3.11+。"; exit 1; }
"$PY" -c "import uvicorn, fastapi" 2>/dev/null || {
  echo "缺少后端依赖。请先运行：python3 -m venv .venv && source .venv/bin/activate && pip install -r backend/requirements.txt"
  exit 1
}

# 数据：第一次运行时构建
if [ ! -f data/validated/catalog.sqlite ]; then
  echo "▶ 首次运行，构建数据（需要联网，几分钟）…"
  "$PY" scripts/build_data.py
fi

trap 'trap - INT TERM EXIT; kill 0' INT TERM EXIT

# 后端
NEW=$(next_free "$API_PORT")
[ "$NEW" = "$API_PORT" ] || echo "端口 $API_PORT 被占用，后端改用 $NEW"
API_PORT=$NEW
echo "▶ 启动后端 http://127.0.0.1:$API_PORT"
"$PY" -m uvicorn atlas.api.main:app --app-dir backend --host 127.0.0.1 --port "$API_PORT" --log-level warning &
for _ in $(seq 1 60); do
  curl -fs "http://127.0.0.1:$API_PORT/api/health" >/dev/null 2>&1 && break
  sleep 0.5
done

URL="http://127.0.0.1:$API_PORT"

# 前端
if [ "$MODE" != "--prod" ] && [ "$MODE" != "prod" ]; then
  if node -v >/dev/null 2>&1; then
    [ -d frontend/node_modules ] || npm --prefix frontend install
    WEB_PORT=$(next_free "$WEB_PORT")
    echo "▶ 启动前端 http://127.0.0.1:$WEB_PORT"
    ATLAS_API="http://127.0.0.1:$API_PORT" npm --prefix frontend run dev -- --host 127.0.0.1 --port "$WEB_PORT" --strictPort &
    URL="http://127.0.0.1:$WEB_PORT"
  else
    echo "node 不可用（Homebrew 的 node 坏了的话：brew reinstall node），改用已构建的前端。"
  fi
fi

sleep 2
echo "✔ 已就绪：$URL    （Ctrl+C 停止）"
command -v open >/dev/null 2>&1 && open "$URL" || true
wait
