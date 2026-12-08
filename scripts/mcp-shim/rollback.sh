#!/bin/bash
# 撤回 apply.sh 的三个垫片，每个文件独立处理：
#   有 *.bak-<时间戳> → 恢复最新一份；没有备份（原本就是新增）→ 删掉垫片。
# 只动带本垫片标记的文件，上游自带的同名文件不碰。
set -euo pipefail

ROOT="${HERMES_AGENT_DIR:-$HOME/.hermes/hermes-agent}"
MARK="Replayable from gongwen-desk docs/evidence/mcp-shim/"

# 1/3 tools/mcp_tool_loop.py
T1="$ROOT/tools/mcp_tool_loop.py"
B1="$(ls -1 "$T1".bak-* 2>/dev/null | sort | tail -1 || true)"
if [ -n "$B1" ]; then
  mv "$B1" "$T1"; echo "1/3 已恢复：$B1 → $T1 sha256 $(shasum -a 256 "$T1" | cut -d' ' -f1)"
elif [ -f "$T1" ] && grep -qF "$MARK" "$T1"; then
  rm -f "$T1"; echo "1/3 已删除本垫片：${T1}（原本不存在）"
else
  echo "1/3 无事可做：$T1 不存在或不是本垫片"
fi

# 2/3 tools/mcp_tool.py
T2="$ROOT/tools/mcp_tool.py"
B2="$(ls -1 "$T2".bak-* 2>/dev/null | sort | tail -1 || true)"
if [ -n "$B2" ]; then
  mv "$B2" "$T2"; echo "2/3 已恢复：$B2 → $T2 sha256 $(shasum -a 256 "$T2" | cut -d' ' -f1)"
elif [ -f "$T2" ] && grep -qF "$MARK" "$T2"; then
  rm -f "$T2"; echo "2/3 已删除本垫片：${T2}（原本不存在）"
else
  echo "2/3 无事可做：$T2 不存在或不是本垫片"
fi

# 3/3 tools/mcp_tool_config.py
T3="$ROOT/tools/mcp_tool_config.py"
B3="$(ls -1 "$T3".bak-* 2>/dev/null | sort | tail -1 || true)"
if [ -n "$B3" ]; then
  mv "$B3" "$T3"; echo "3/3 已恢复：$B3 → $T3 sha256 $(shasum -a 256 "$T3" | cut -d' ' -f1)"
elif [ -f "$T3" ] && grep -qF "$MARK" "$T3"; then
  rm -f "$T3"; echo "3/3 已删除本垫片：${T3}（原本不存在）"
else
  echo "3/3 无事可做：$T3 不存在或不是本垫片"
fi

echo "提示：已在运行的桥进程里已 import 的模块不会因删文件而卸载；回滚要彻底生效需择机重启桥进程。"
