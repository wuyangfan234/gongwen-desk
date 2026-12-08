# Hermes MCP 垫片：`tools/mcp_tool_loop.py` 等三个文件（#56）

这个目录（0.10.0 起从开发证据 `docs/evidence/mcp-shim/` 复制到 `scripts/mcp-shim/`，随插件分发）保存的是 **Hermes 运行时**（`~/.hermes/hermes-agent`）的环境补丁（三个新增的手写垫片文件，不改任何已有文件），不是写作台业务代码。写作台的 4 个工具要靠它才能在 Hermes 里被调到。hermes-agent 每升级一次，就按下面的「升级后重放」重放一次。

| 文件 | 作用 |
|---|---|
| `apply.sh` | 分三段写入三个垫片。每段各有自己的布局守卫、「非本垫片不覆盖」、「已一致则跳过」，写完立刻做该文件的自检，自检失败只撤回该文件。原文件存在且内容不同时，先备份成 `*.bak-<北京时间>` 再覆盖 |
| `verify.sh` | import 层（install 与 noinstall 两种解释器各一遍）加 API 层（`/api/hermes/mcp/tools`、`/reload`、`/servers`）检查，失败时 exit 1。「已知缺口」一项照实打印 FAIL 但默认不计退出码，`STRICT=1` 时计入 |
| `rollback.sh` | 三个文件分别处理：有备份就恢复最新一份；没有备份（原本是新增的）就删掉垫片。只处理带本垫片标记的文件 |

三个垫片：

| 文件 | 内容 | 什么时候被加载 |
|---|---|---|
| `tools/mcp_tool_loop.py` | 从 `tools.mcp.loop` re-export 12 个自有符号 | 总是（moves.py 没有这个名字）。**这是真正修好 503 的那个文件** |
| `tools/mcp_tool.py` | 只 re-export bridge 用的 5 个名字：`_servers`、`_lock`（client）、`_run_on_mcp_loop`（loop）、`discover_mcp_tools`、`register_mcp_servers`（discovery） | 仅当 compat finder 还没装时。装了之后 moves.py:93 把 `tools.mcp_tool` 映射到 `tools.mcp.client`，finder 在 `sys.meta_path` 最前面、不看本地文件，本文件不会被读 |
| `tools/mcp_tool_config.py` | `sys.modules[__name__] = tools.mcp.config`，自我替换成真模块 | 同上，仅当 compat finder 还没装时（moves.py:95） |

`tools/mcp_tool_config.py` 为什么必须自我替换、不能 re-export 值：宿主 `bridge_mcp.py:18` 用 `importlib.import_module("tools.mcp_tool_config")` 拿到模块，`:42` 执行 `module._build_safe_env = build_env`，这是在**给模块打补丁**，用来给 Studio 托管的 MCP 子进程注入 owner 环境；`tools/mcp/transport.py:129` 在调用时读 `_config._build_safe_env`。如果只 re-export 值，补丁会落在垫片上，`tools.mcp.config` 不变，owner 注入就静默失效。自我替换后 `import_module` 返回的就是 `tools.mcp.config` 本身（与 stdlib `os.path → posixpath` 同一手法）。verify.sh 有三条断言锁住这一点：`m is tools.mcp.config`、`setattr(m, '_build_safe_env', probe)` 后真模块上 `is probe`、真跑一次 `install_studio_mcp_env()` 后真模块上的 `_build_safe_env` 已被换成带 `_studio_bridge_owner` 的 `build_env`。

## 症状

`GET /api/hermes/mcp/tools` 和 `POST /api/hermes/mcp/reload` 都返回 HTTP 503 `{"error":"Hermes Runtime MCP module is unavailable; update Hermes Runtime"}`。`GET /api/hermes/mcp/servers` 里每个 server 的 `error` 都是这同一句。

## 根因（只有一个断点）

Hermes Web UI 的 `bridge_server.py`（`_handle_mcp_action` 与 `_shutdown_all_mcp_servers`，约 :385–417）按下面的顺序 import。任一处抛 ImportError，就退回到降级分支，接口返回 503。

1. `from tools.mcp_tool import _servers, _lock`：`hermes_agent/compat/moves.py:93` 把它映射到 `tools.mcp.client`，调过 `install()` 后可用。
2. `from tools.mcp_tool_loop import _run_on_mcp_loop`：**这一步断了。** `moves.py` 里没有 `tools.mcp_tool_loop` 这一条，本地也没有这个文件。
3. 第 2 步失败后回落到 `from tools.mcp_tool import _run_on_mcp_loop`：`tools.mcp.client` 里没有这个名字，抛 ImportError，于是返回 503。
4. `from tools.mcp_tool_discovery import discover_mcp_tools, register_mcp_servers`：有现成的生成 shim，本来就能用。

`tools/mcp_tool_loop.py` 在上游重构提交 `775a797e2a9`（refactor(tools): move the MCP client files into the package tools/mcp/）之前是存在的。它的继任者是 `tools/mcp/loop.py`，两者的函数表连行号都一样（_LockCookie:23、_acquire_lock_on_fh:46 … _stop_mcp_loop:220）。上游遗漏的是 moves.py 少了这一条。`origin/main`（2026-12-04 查到 `1bcc04596f6`）仍然没有这个文件，也没有这条映射。

修好 503 的是新增的 `tools/mcp_tool_loop.py`，从 `tools.mcp.loop` 原样 re-export 它的 12 个自有符号（11 个函数加 `_LockCookie` 类）：
- 没有逻辑，也没有自己的状态。事件循环和锁的状态在 `tools.mcp.common._core` 里，导出的是同一批对象。
- 不改 `moves.py`、`tools/mcp/client.py`，也不改 bridge。

另外两个（`tools/mcp_tool.py`、`tools/mcp_tool_config.py`）是第二轮按卡主要求补的兜底：在 compat finder 没装的解释器里，让 `tools.mcp_tool` 与 `tools.mcp_tool_config` 也能 import。桥进程里 finder 是装着的，所以它们对线上行为没有影响（写入前后接口都是 200）。

**为什么不用重启**：新增文件以后，Python 的 FileFinder 会因为目录 mtime 变化刷新缓存。正在运行的桥进程下一次执行 `from tools.mcp_tool_loop import ...` 时，能直接找到这个新文件。

## 与原始方案的偏离及理由

原始任务书（候选 A）要求：新建 `tools/mcp_tool.py`、在 `tools/mcp/client.py:133` 的 `__getattr__` 里补 3 个名字、新建 `tools/mcp_tool_config.py`。实际施工与它不同，每一处都经过卡主批复：

1. **第一轮只新增 `tools/mcp_tool_loop.py`，不动 `client.py`，不建另外两个文件。** 卡主在 confirm_plan 的追加要求里原话：「不要把 `mcp_tool_loop.py` 当条件项，升级为必做」「不要动 client.py」「不要新建 mcp_tool.py 与 mcp_tool_config.py」，结论是「这一卡的正确形态是『新增 1 个 11 行 re-export 文件 + 可重放四件套 + 三层验证』，不是铺开 5 个名字 3 个文件」。
   理由（实测）：`bridge_server.py:387` 与 `:403` **首选** `from tools.mcp_tool_loop import _run_on_mcp_loop`，失败才在 `:391/:407` 回落到 `from tools.mcp_tool import _run_on_mcp_loop`。`hermes_agent/compat/moves.py` 有 `tools.mcp_tool`（:93）和 `tools.mcp_tool_config`（:95），**唯独没有 `tools.mcp_tool_loop`**，本地也没有这个文件，于是首选失败、回落又因 `tools.mcp.client` 没有 `_run_on_mcp_loop` 而失败，整个 `_handle_mcp_action` 进入降级分支返回 503。补上 `tools/mcp_tool_loop.py`，首选路径直接成功，回落分支不再执行，所以 `client.py` 不用改。旧版 `tools/mcp_tool_loop.py`（`775a797e2a9^`）与 `tools/mcp/loop.py` 函数表连行号都一样，这是一对一的继任关系。
2. **第二轮补 `tools/mcp_tool.py`、`tools/mcp_tool_config.py`。** 卡主追加要求原话：「现在补两个文件，让它在两种情况下都成立」，并指定 `mcp_tool_config.py`「必须用 sys.modules 自我替换，不能只 re-export 值」。仍然不改 `client.py`、`moves.py`（卡主原话：「`moves.py`、`tools/mcp/client.py` 一律不改」）。

## 已知缺口：install 后 `tools.mcp_tool` 直取 5 个名字

验收第 2 条字面要求「install 后与不 install 时 tools.mcp_tool 的 5 个名字都可用」。不 install 时成立（加载的是本地 `tools/mcp_tool.py`）。**install 后不成立**：finder 把 `tools.mcp_tool` 映射到 `tools.mcp.client`，`import tools.mcp_tool` 拿到的是 client 模块，它没有 `_run_on_mcp_loop`、`discover_mcp_tools`、`register_mcp_servers`。本地文件写什么都不会被读，这是 compat finder 的设计（只在目标模块不存在时才让路给 PathFinder）。

让它成立只有两条路，都要改本轮禁止改的文件：
- 在 `tools/mcp/client.py` 的 `__getattr__` 里惰性补这 3 个名字（原候选 A 的一半）；
- 或从 `moves.py` 删掉 `"tools.mcp_tool"` 一条，让 PathFinder 读本地文件（原候选 B）。

bridge 实际走的 import 链在 install 后完全成立（verify.sh「bridge import 链」项，5 个名字都可用且是同一对象），所以这个缺口不影响线上。verify.sh 把这一项标成 `FAIL(KNOWN，不计退出码)`，照实打印原因；`STRICT=1 bash verify.sh` 会把它计入失败。

**已裁决（2026-12-04，用户经 ask_user 回复原文）**：「接受现状：按 bridge 实际 import 链判定，直取一项记为已知缺口，不改 client.py/moves.py」。所以验收第 2 条按 bridge 实际 import 链（verify.sh「bridge import 链」项，install 与 noinstall 都 OK）判定；「直取 5 个名字」一项保留为 `FAIL(KNOWN)`，不再补。

## 有意没做的

- **不给 `tools.mcp.client` 补 `_run_on_mcp_loop` 等名字**：有了 `mcp_tool_loop.py`，bridge 的回落分支就不会再执行；而且已经加载的 client 模块在不重启的进程里也拿不到新加的 `__getattr__`。
- **不补其他缺失的旧名**：`moves.py` 里登记了、但 `tools/` 下没有对应文件的一级旧名共 30 个（统计口径：`tools.X` 一级名、本地既没有 `X.py` 也没有 `X/` 目录）：approval_detection, approval_floors, approval_prompt, approval_smart, async_delegation, browser_session_cdp, browser_session_lifecycle, delegate_tool, delegate_tool_config, delegate_tool_registry, delegation_live_log, hook_output_spill, interrupt, mcp_oauth_manager, mcp_tool, mcp_tool_common, mcp_tool_config, mcp_tool_handlers, mcp_tool_schema, mcp_tool_scope, send_message_targets, send_message_tool, threat_patterns, transcription_cloud, transcription_tools, tts_text_normalize, tts_tool_providers, voice_live, voice_mode, voice_mode_transcript。这些都由 finder 处理，属于上游「删文件、靠 compat finder 兜底」的既定设计。`tools.mcp_tool_loop` 不在这张表里，是因为它连 moves 都没登记，这正是本补丁要补的缺口。
- `scripts/move/generate_shims.py --check` 在三个文件都写入后退出码为 0，没有被判成 stray（它们没有生成器的 shim 头）。
- `tests/test_managed_runtime_resolution.py:104` 的白名单里有一条 `("tools/mcp_tool_config.py", "node")`，是重构前遗留的；新的 `mcp_tool_config.py` 不调 `which()`，不会触发它。

## 升级后重放

```bash
cd <写作台插件目录>/scripts/mcp-shim
bash apply.sh      # 已打会输出「已打，跳过」；上游已修（moves 登记了，或自带同名文件）会输出「跳过：上游…」
bash verify.sh     # 期望末行「== 全部通过」
```

- 如果 `hermes update` 报「untracked working tree file tools/mcp_tool*.py would be overwritten」，说明上游自己加回了同名文件：先 `bash rollback.sh`，再更新，然后 `bash apply.sh`（上游自带的文件会被识别为「不是本垫片」而跳过）、`bash verify.sh`。
- 如果 apply.sh 报某段「上游布局已变」（`tools/mcp/{loop,client,discovery,config}.py` 不齐，或 `config.py` 不再定义 `_build_safe_env`），要人工核对，不要硬套。
- 回滚：`bash rollback.sh`。已经 import 进运行中桥进程的模块不会因为删了文件就卸载，回滚要彻底生效，需要择机重启桥进程。

## 验证记录

垫片首次打上时的验证原文（时间线、进程号、接口前后对比）与未触碰清单属内部开发证据，留在开发仓库的 `docs/evidence/mcp-shim/README.md`，不随公开包分发。

## 给上游的建议（未提交）

> `hermes_agent/compat/moves.py` is missing `"tools.mcp_tool_loop": "tools.mcp.loop"`. 775a797e2a9 moved `tools/mcp_tool_loop.py` to `tools/mcp/loop.py` (identical function table) but did not register the old name, so external callers doing `from tools.mcp_tool_loop import _run_on_mcp_loop` (e.g. Hermes Web UI's agent bridge) fail and fall back to `tools.mcp_tool._run_on_mcp_loop`, which `tools.mcp.client` does not export. Suggest adding the moves entry (and the required_names entry so `generate_shims.py` covers it).

> 三个脚本里的垫片标记文字 `Replayable from gongwen-desk docs/evidence/mcp-shim/` 保持旧路径不改：`apply.sh` / `rollback.sh` 靠这串文字认出「是本垫片写的文件」，改了就认不出已经打过的旧垫片。
