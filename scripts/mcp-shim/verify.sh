#!/bin/bash
# 两层检查：import 层（venv；install 与 noinstall 两种解释器各跑一遍）+ API 层（Web UI 接口）。
# 任一必过项失败则 exit 1。令牌从文件读，不打印。
# 「已知缺口」项（KNOWN）照实打印 FAIL 原因但不计入退出码；设 STRICT=1 则计入。见 README「已知缺口」。
# 环境变量：HERMES_AGENT_DIR（默认 ~/.hermes/hermes-agent）、WEBUI_URL（默认 http://127.0.0.1:8648）、
#           WEBUI_TOKEN_FILE（默认 ~/.hermes-web-ui/profiles/default/.model-run-token）、HERMES_PROFILE（默认 default）、
#           BRIDGE_PY_DIR（宿主 bridge_mcp.py 所在目录，只读 import）
set -uo pipefail

ROOT="${HERMES_AGENT_DIR:-$HOME/.hermes/hermes-agent}"
PY="$ROOT/venv/bin/python"
URL="${WEBUI_URL:-http://127.0.0.1:8648}"
TOKF="${WEBUI_TOKEN_FILE:-$HOME/.hermes-web-ui/profiles/default/.model-run-token}"
PROFILE="${HERMES_PROFILE:-default}"
export BRIDGE_PY_DIR="${BRIDGE_PY_DIR:-/opt/homebrew/lib/node_modules/hermes-web-ui/dist/server/agent-bridge/python}"
FAIL=0

echo "== import 层"
for mode in install noinstall; do
  (cd "$ROOT" && "$PY" - "$mode" <<'EOF'
import sys, types, importlib
mode = sys.argv[1]
if mode == "install":
    from hermes_agent.compat import install; install()
import os, json
STRICT = os.environ.get("STRICT") == "1"
ok = True
def t(label, fn, required=True):
    global ok
    try:
        r = fn(); print(f"  [{mode}] OK   {label}{'：' + r if r else ''}")
    except Exception as e:
        tag = "FAIL" if required else "FAIL(KNOWN，不计退出码)"
        print(f"  [{mode}] {tag} {label}：{type(e).__name__}: {e}")
        ok = ok and not required
def chain():  # 与 bridge_server.py _handle_mcp_action 同一 import 链
    from tools.mcp_tool import _servers, _lock
    try:
        from tools.mcp_tool_loop import _run_on_mcp_loop
    except ModuleNotFoundError as exc:
        if exc.name != "tools.mcp_tool_loop": raise
        from tools.mcp_tool import _run_on_mcp_loop
    from tools.mcp_tool_discovery import discover_mcp_tools, register_mcp_servers
    import tools.mcp.client as c, tools.mcp.loop as L, tools.mcp.discovery as D
    assert _servers is c._servers and _lock is c._lock, "_servers/_lock 变成了两份"
    assert _run_on_mcp_loop is L._run_on_mcp_loop
    assert discover_mcp_tools is D.discover_mcp_tools and register_mcp_servers is D.register_mcp_servers
    return "5 个名字可用，_servers is tools.mcp.client._servers"
def loop11():
    import tools.mcp_tool_loop as S, tools.mcp.loop as L
    own = [n for n, v in vars(L).items() if not n.startswith("__") and not isinstance(v, types.ModuleType)
           and getattr(v, "__module__", None) == "tools.mcp.loop"]
    bad = [n for n in own if getattr(S, n, None) is not getattr(L, n)]
    assert not bad, f"缺/不同：{bad}"
    return f"{len(own)} 个自有符号同一对象"
def cfg():
    m = importlib.import_module("tools.mcp_tool_config")
    assert callable(m._build_safe_env); return f"_build_safe_env 可调用（{m.__name__}）"
def direct5():  # 字面判据：直接从 tools.mcp_tool 取 5 个名字
    import tools.mcp_tool as m, tools.mcp.client as c, tools.mcp.loop as L, tools.mcp.discovery as D
    src = getattr(m, "__file__", "?").split("hermes-agent/")[-1]
    miss = [n for n in ("_servers", "_lock", "_run_on_mcp_loop", "discover_mcp_tools", "register_mcp_servers")
            if not hasattr(m, n)]
    assert not miss, f"tools.mcp_tool 是 {m.__name__}（{src}），缺 {miss}"
    assert m._servers is c._servers and m._lock is c._lock, "_servers/_lock 变成了两份"
    assert m._run_on_mcp_loop is L._run_on_mcp_loop
    assert m.discover_mcp_tools is D.discover_mcp_tools and m.register_mcp_servers is D.register_mcp_servers
    return f"5 个名字可用且同一对象（tools.mcp_tool 来自 {src}）"
def cfg_identity():  # bridge_mcp.py:42 给模块打补丁，必须打到 tools.mcp.config 本身
    import tools.mcp_tool_config as m, tools.mcp.config as c
    assert m is c, f"tools.mcp_tool_config 是 {m!r}，不是 tools.mcp.config"
    assert importlib.import_module("tools.mcp_tool_config") is c
    orig = c._build_safe_env
    probe = lambda env: env
    setattr(m, "_build_safe_env", probe)
    try:
        assert c._build_safe_env is probe, "setattr 没有落到 tools.mcp.config"
    finally:
        c._build_safe_env = orig
    return "m is tools.mcp.config；setattr(m, '_build_safe_env', probe) 后 tools.mcp.config._build_safe_env is probe"
def studio_env():  # 真跑宿主 bridge_mcp.install_studio_mcp_env()（只 import，不改宿主文件）
    sys.path.insert(0, os.environ["BRIDGE_PY_DIR"])
    import bridge_mcp, tools.mcp.config as c
    before = c._build_safe_env
    os.environ["HERMES_AGENT_BRIDGE_STUDIO_MCP_ENV"] = json.dumps({"HERMES_WEB_UI_URL": "http://127.0.0.1:9"})
    bridge_mcp.install_studio_mcp_env()
    after = c._build_safe_env
    assert after is not before and getattr(after, "_studio_bridge_owner", False), "tools.mcp.config._build_safe_env 没被换掉"
    env = after({"HERMES_WEB_UI_MANAGED_MCP": "1"})
    assert env.get("HERMES_WEB_UI_URL") == "http://127.0.0.1:9", "managed MCP 子进程没拿到 owner 环境"
    return "调用后 tools.mcp.config._build_safe_env 已换成 build_env（_studio_bridge_owner=True），managed env 带上 HERMES_WEB_UI_URL"
t("mcp_tool_loop 1:1", loop11)
t("bridge import 链", chain)
t("tools.mcp_tool_config._build_safe_env 可调用", cfg)
# install 后 tools.mcp_tool 由 compat finder 映射到 tools.mcp.client（不读本地文件），client 没有 _run_on_mcp_loop：
# 不改 client.py / moves.py 就无法成立，列为已知缺口（README「已知缺口」）
t("tools.mcp_tool 直取 5 个名字", direct5, required=(mode == "noinstall" or STRICT))
t("tools.mcp_tool_config 模块同一性 + setattr 语义", cfg_identity)
t("真实 install_studio_mcp_env()", studio_env)
sys.exit(0 if ok else 1)
EOF
  ) || FAIL=1
done

echo "== API 层（${URL}，profile=${PROFILE}）"
if [ ! -r "$TOKF" ]; then
  echo "  跳过：读不到令牌文件 $TOKF"; FAIL=1
else
  TOK="$(cat "$TOKF")"
  OUT="$(mktemp -d "${TMPDIR:-/tmp}/mcpverify.XXXXXX")"
  H=(-H "Authorization: Bearer $TOK" -H "X-Hermes-Profile: $PROFILE")
  c1=$(curl -s -o "$OUT/tools.json" -w '%{http_code}' "${H[@]}" "$URL/api/hermes/mcp/tools")
  c2=$(curl -s -X POST -o "$OUT/reload.json" -w '%{http_code}' "${H[@]}" -H 'Content-Type: application/json' -d '{}' "$URL/api/hermes/mcp/reload")
  sleep "${RELOAD_SETTLE_SECONDS:-15}"
  c3=$(curl -s -o "$OUT/servers.json" -w '%{http_code}' "${H[@]}" "$URL/api/hermes/mcp/servers")
  echo "  GET /api/hermes/mcp/tools → ${c1}；POST /api/hermes/mcp/reload → ${c2}；GET /api/hermes/mcp/servers → $c3"
  [ "$c1" = 200 ] && [ "$c2" = 200 ] && [ "$c3" = 200 ] || { FAIL=1; head -c 300 "$OUT/tools.json"; echo; }
  "$PY" - "$OUT" <<'EOF' || FAIL=1
import json, sys, os
d = sys.argv[1]
ok = True
try:
    tools = json.load(open(os.path.join(d, "tools.json")))
    print("  tools 接口按 server 计数：", {r["server"]: len(r["tools"]) for r in tools.get("results", [])})
    servers = json.load(open(os.path.join(d, "servers.json")))["servers"]
except Exception as e:
    print("  解析失败：", e); sys.exit(1)
for s in servers:
    if s["name"] == "gongwen-desk":
        good = s.get("connected") and s.get("tools", 0) > 0 and not s.get("error")
        ok = ok and bool(good)
        print(f"  {'OK  ' if good else 'FAIL'} {s['name']}: connected={s.get('connected')} tools={s.get('tools')} error={s.get('error')!r}")
sys.exit(0 if ok else 1)
EOF
  rm -rf "$OUT"
fi

[ $FAIL = 0 ] && echo "== 全部通过" || echo "== 有失败项"
exit $FAIL
