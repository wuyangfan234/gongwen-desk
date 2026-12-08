#!/bin/bash
# 写入 hermes-agent 的三个手写垫片（纯转发，无逻辑），每个文件独立幂等：
#   tools/mcp_tool_loop.py    → re-export tools.mcp.loop（真正的断点，bridge_server.py 首选它）
#   tools/mcp_tool.py         → re-export bridge 用的 5 个名字（compat finder 未安装时的兜底）
#   tools/mcp_tool_config.py  → sys.modules 自我替换成 tools.mcp.config（bridge_mcp.py 要给模块打补丁）
# 用法：bash apply.sh            （默认 HERMES_AGENT_DIR=~/.hermes/hermes-agent）
# 每个文件：布局守卫 → 「非本垫片不覆盖」→ 「已一致则跳过」→ 备份 → 写入 → 自检（失败即撤回该文件）。
# 不重启任何进程（见 README「为什么不用重启」）。
set -euo pipefail

ROOT="${HERMES_AGENT_DIR:-$HOME/.hermes/hermes-agent}"
PY="$ROOT/venv/bin/python"
MOVES="$ROOT/hermes_agent/compat/moves.py"
MARK="Replayable from gongwen-desk docs/evidence/mcp-shim/"
TS="$(TZ=Asia/Shanghai date +%Y%m%d-%H%M%S)"
WROTE=0

[ -x "$PY" ] || { echo "停：找不到 ${PY}"; exit 2; }
[ -f "$MOVES" ] || { echo "停：${MOVES} 不存在，上游 compat 布局已变，先人工核对"; exit 2; }

# 备份（若存在）并把 $2 写到 $1。只做文件操作，守卫都在各文件段里。
put_file() {
  local target="$1" tmp="$2"
  if [ -f "$target" ]; then
    cp -p "$target" "$target.bak-$TS"
    echo "  备份：$target.bak-$TS sha256 $(shasum -a 256 "$target.bak-$TS" | cut -d' ' -f1)"
  else
    echo "  原文件不存在（新增），无需备份"
  fi
  chmod 644 "$tmp"
  mv "$tmp" "$target"
  echo "  写入：$target sha256 $(shasum -a 256 "$target" | cut -d' ' -f1)"
  WROTE=$((WROTE + 1))
}

# 自检失败时撤回本次对 $1 的写入
undo_file() {
  local target="$1"
  echo "  自检失败，撤回本次写入：${target}"
  if [ -f "$target.bak-$TS" ]; then mv "$target.bak-$TS" "$target"; else rm -f "$target"; fi
}

############################################################################
# 1/3 tools/mcp_tool_loop.py
############################################################################
T1="$ROOT/tools/mcp_tool_loop.py"
echo "== 1/3 ${T1}"
if [ ! -f "$ROOT/tools/mcp/loop.py" ]; then
  echo "  停：tools/mcp/loop.py 不存在，上游布局已变，先人工核对"; exit 2
elif grep -q '"tools.mcp_tool_loop"' "$MOVES"; then
  echo "  跳过：上游 moves.py 已登记 tools.mcp_tool_loop（上游已修），不再需要本垫片"
elif [ -f "$T1" ] && ! grep -qF "$MARK" "$T1"; then
  echo "  跳过：文件已存在且不是本垫片（上游自带），不覆盖"
else
  TMP1="$(mktemp "${TMPDIR:-/tmp}/mcp_tool_loop.XXXXXX")"
  cat > "$TMP1" <<'PYEOF'
"""``tools.mcp_tool_loop`` moved to ``tools.mcp.loop`` (775a797e2a9); hand-written shim, not generated.

hermes_agent/compat/moves.py has no entry for this old name, so the compat finder cannot serve it;
Hermes Web UI bridge_server.py imports ``_run_on_mcp_loop`` from here first. Pure re-export of the
same objects (no logic, no state of its own). Replayable from gongwen-desk docs/evidence/mcp-shim/.
"""
from tools.mcp.loop import (  # noqa: F401
    _LockCookie,
    _acquire_lock_on_fh,
    _try_acquire_mcp_discovery_lock,
    _mcp_loop_exception_handler,
    _running_loop,
    _run_on_mcp_loop,
    _signal_reconnect,
    reconnect_mcp_server,
    _wait_for_server_session_ready,
    _signal_reconnect_and_wait,
    _ensure_mcp_loop,
    _stop_mcp_loop,
)
PYEOF
  if [ -f "$T1" ] && cmp -s "$TMP1" "$T1"; then
    rm -f "$TMP1"; echo "  已打，跳过：内容一致（sha256 $(shasum -a 256 "$T1" | cut -d' ' -f1)）"
  else
    put_file "$T1" "$TMP1"
    if ! (cd "$ROOT" && "$PY" - <<'EOF'
from hermes_agent.compat import install; install()
import types, tools.mcp.loop as L, tools.mcp_tool_loop as S
own = [n for n, v in vars(L).items() if not n.startswith("__") and not isinstance(v, types.ModuleType)
       and getattr(v, "__module__", None) == "tools.mcp.loop"]
bad = [n for n in own if getattr(S, n, None) is not getattr(L, n)]
extra = [n for n in vars(S) if not n.startswith("__") and n not in own]
assert not bad and not extra, f"不一致 missing={bad} extra={extra}"
print(f"  自检 OK：tools.mcp_tool_loop 与 tools.mcp.loop 的 {len(own)} 个自有符号逐一同一对象")
EOF
    ); then undo_file "$T1"; exit 1; fi
  fi
fi

############################################################################
# 2/3 tools/mcp_tool.py
############################################################################
T2="$ROOT/tools/mcp_tool.py"
echo "== 2/3 ${T2}"
if [ ! -f "$ROOT/tools/mcp/client.py" ] || [ ! -f "$ROOT/tools/mcp/loop.py" ] || [ ! -f "$ROOT/tools/mcp/discovery.py" ]; then
  echo "  停：tools/mcp/{client,loop,discovery}.py 不齐，上游布局已变，先人工核对"; exit 2
elif [ -f "$T2" ] && ! grep -qF "$MARK" "$T2"; then
  echo "  跳过：文件已存在且不是本垫片（上游自带），不覆盖"
else
  TMP2="$(mktemp "${TMPDIR:-/tmp}/mcp_tool.XXXXXX")"
  cat > "$TMP2" <<'PYEOF'
"""``tools.mcp_tool`` moved to ``tools.mcp.client`` (775a797e2a9); hand-written fallback shim, not generated.

While the compat finder is installed (hermes_agent.compat.install(), which most Hermes modules call
on import), this file is NEVER loaded: moves.py maps ``tools.mcp_tool`` to ``tools.mcp.client`` and
the finder sits first on sys.meta_path without checking for a local file. It only matters in a
process that imports ``tools.mcp_tool`` before anything installed the finder. It re-exports exactly
the five names Hermes Web UI's agent bridge imports from here; same objects, no logic, no state.
Replayable from gongwen-desk docs/evidence/mcp-shim/.
"""
from tools.mcp.client import _servers, _lock  # noqa: F401
from tools.mcp.loop import _run_on_mcp_loop  # noqa: F401
from tools.mcp.discovery import discover_mcp_tools, register_mcp_servers  # noqa: F401
PYEOF
  if [ -f "$T2" ] && cmp -s "$TMP2" "$T2"; then
    rm -f "$TMP2"; echo "  已打，跳过：内容一致（sha256 $(shasum -a 256 "$T2" | cut -d' ' -f1)）"
  else
    put_file "$T2" "$TMP2"
    # 不调 install()：只有 compat finder 未安装时本文件才会被加载，自检就测这种情况
    if ! (cd "$ROOT" && "$PY" - <<'EOF'
import tools.mcp_tool as m, tools.mcp.client as c, tools.mcp.loop as L, tools.mcp.discovery as D
assert m.__file__.endswith("tools/mcp_tool.py"), m.__file__
assert m._servers is c._servers and m._lock is c._lock
assert m._run_on_mcp_loop is L._run_on_mcp_loop
assert m.discover_mcp_tools is D.discover_mcp_tools and m.register_mcp_servers is D.register_mcp_servers
print("  自检 OK：未 install 时 tools.mcp_tool 加载本文件，5 个名字与原模块同一对象")
EOF
    ); then undo_file "$T2"; exit 1; fi
  fi
fi

############################################################################
# 3/3 tools/mcp_tool_config.py
############################################################################
T3="$ROOT/tools/mcp_tool_config.py"
echo "== 3/3 ${T3}"
if [ ! -f "$ROOT/tools/mcp/config.py" ] || ! grep -q "^def _build_safe_env" "$ROOT/tools/mcp/config.py"; then
  echo "  停：tools/mcp/config.py 不存在或不再定义 _build_safe_env，上游布局已变，先人工核对"; exit 2
elif [ -f "$T3" ] && ! grep -qF "$MARK" "$T3"; then
  echo "  跳过：文件已存在且不是本垫片（上游自带），不覆盖"
else
  TMP3="$(mktemp "${TMPDIR:-/tmp}/mcp_tool_config.XXXXXX")"
  cat > "$TMP3" <<'PYEOF'
"""``tools.mcp_tool_config`` moved to ``tools.mcp.config`` (775a797e2a9); hand-written fallback shim, not generated.

This file replaces itself in sys.modules with the real ``tools.mcp.config`` module (the same trick
as ``os.path`` -> ``posixpath``), instead of re-exporting values. Reason: Hermes Web UI's
bridge_mcp.py patches the module (``module._build_safe_env = build_env``) to inject the Studio MCP
owner environment, and tools/mcp/transport.py reads ``_config._build_safe_env`` at call time. A
value re-export would take that patch on this shim while ``tools.mcp.config`` stayed unchanged, so
the owner injection would silently stop working. With the replacement, ``import tools.mcp_tool_config``
and ``importlib.import_module("tools.mcp_tool_config")`` both return ``tools.mcp.config`` itself.
While the compat finder is installed (moves.py maps this name too), this file is never loaded.
Replayable from gongwen-desk docs/evidence/mcp-shim/.
"""
import sys

from tools.mcp import config as _config

sys.modules[__name__] = _config
PYEOF
  if [ -f "$T3" ] && cmp -s "$TMP3" "$T3"; then
    rm -f "$TMP3"; echo "  已打，跳过：内容一致（sha256 $(shasum -a 256 "$T3" | cut -d' ' -f1)）"
  else
    put_file "$T3" "$TMP3"
    if ! (cd "$ROOT" && "$PY" - <<'EOF'
import importlib, tools.mcp_tool_config as m, tools.mcp.config as c
assert m is c and importlib.import_module("tools.mcp_tool_config") is c, "不是同一个模块对象"
orig = c._build_safe_env
probe = lambda env: env
m._build_safe_env = probe
assert c._build_safe_env is probe, "补丁没有落到 tools.mcp.config"
c._build_safe_env = orig
print("  自检 OK：tools.mcp_tool_config is tools.mcp.config，给它打补丁即打到真模块")
EOF
    ); then undo_file "$T3"; exit 1; fi
  fi
fi

echo "== 完成：本次写入 ${WROTE} 个文件"
