# 本插件的数据结构

字段类型、必填项和含义定义在 `contracts/plugin.json`；这里解释调用行为与兼容方式，不复制另一套字段定义。

## 数据放在哪

- 正文和全部稿件数据只存文稿仓库文件（Git 目录），不存插件存储。仓库根目录取插件配置 `draftsRoot`，留空为 `~/Documents/gongwen-desk-drafts`；首次使用自动 `git init` 并做一次「初始化稿件仓库」提交。
- 本插件按个人使用设计：所有账号与 Profile 共用同一个稿件仓库（配置是全局的）。宿主身份只用于会话绑定校验（见工具一节），不用于分区。
- 仓库根另有全局配置：`roles.yaml` + `roles/*.md`（#21 模型分工）、`presets/<id>/`（#23 文体预设，见「文体预设」）、`sources.yaml`（#24 数据源登记，见「知识底座」；不含令牌）。
- 插件私有目录 `ctx.paths.dataDir`（#24）：本地全文索引库 `index/<数据源 ID>.sqlite` 与MCP 知识库令牌 `source-secrets.json`（0600）。二者都不进稿件仓库：索引是二进制、会污染纯文本 diff；令牌不得进任何提交。
- `contracts/plugin.json` 的 `storage` 为空：第 1 期不使用插件存储。后台任务状态只在进程内保存，宿主重载后查询返回 `unknown`。

## 文稿目录

`docs/YYYY/MM/<id>/`，`id` = 北京时间日期 + 标题短名（保留中文，去掉路径非法字符，最长 40 字），同名追加 `-2`、`-3`。

| 文件 | 内容 |
| --- | --- |
| `draft.md` | 唯一正文。只有「人保存」与「接受修改」两条路径会写它 |
| `meta.yaml` | 设计文档 3.2 节的字段；第 1 期使用 id/title/preset/project/stage/start_mode/brief/session_id/body_hash/created_at/updated_at/frozen，另起新稿另有 forked_from（`{id, commit}`，见「另起新稿」），gates/overrides/verify_session_id 先写默认值占位；#15 起对话过的稿另有 `agent`（session_id 所属执行 Agent）与 `agent_sessions`（`{ekko?, hermes?, dsh?}` 各 Agent 的会话，见「执行 Agent」） |
| `sources.yaml` | 来源清单（设计 §3.4）。建稿为 `[]`；#24 起起草/润色运行实际带入的资料按条追加（见「知识底座 / 来源清单」），另起新稿时复制 |
| `meta.yaml` 的 `overrides.roles` | #21 本稿对角色的覆盖（「本稿都用」写入）：`{<角色ID>: {agent?, model?: {provider, model, reasoning_effort}, fallback?: {provider, model}}}`；没有覆盖时不写该键。建稿时 `overrides: {}` 已占位；旧稿没有 `overrides` 或没有 `roles` 一律读作空表，不迁移 |
| `changes/NNN.yaml` | 一轮修改一个文件，三位轮次号 |
| `review/` | #25 核实台：`NNN.yaml` 核实清单（一次核实一份）、`check.yaml` 最近一次自动校验、`opinions.yaml` 领导意见，见「核实与润色」 |
| `assets/` | 占位（`.gitkeep`）；稿件引用的图片放 `assets/`，出件只认稿件目录内的图片 |
| `out/` | #20 出件产物：`<标题>.docx`、`校验.json`（XML 逐项校验结果）、`写作说明.md`。只由 `export.docx`/`export.notes` 写，冻结稿也写（R5：产物可随时从冻结稿重新生成） |
| `origin/` | 导入的原件（Markdown 原文或 Word/PDF 原件） |

每次写入（新建、另起新稿、保存、提案、接受/拒绝、阶段、冻结、绑定会话）都做一次只包含该稿目录的 Git 提交（出件只含该稿 `out/`，见「出件」），提交说明形如「保存：标题」「接受修改：标题 第 N 轮 c1,c2」。提交身份固定 `gongwen-desk <gongwen-desk@localhost>`，不读用户全局 Git 身份；所有写入在进程内串行。

## 阶段与权限

阶段：`new → draft → verify → polish → frozen`（`archived` 预留）。

| 阶段 | propose_changes | 接受修改 | 人保存 |
| --- | --- | --- | --- |
| new / draft | 允许 | 允许（new 接受或保存后转 draft） | 允许 |
| verify | `stage_forbidden` | 拒绝（核实不改稿）；拒绝修改允许 | 允许，正文变化后回到 draft |
| polish | 允许；数字或专名有变的条目记 `blocked`（#25） | 允许（`blocked` 的不能接受） | 允许，阶段不变（闸门按哈希作废，#25） |
| frozen / archived | `stage_forbidden` | 拒绝 | 拒绝（`frozen`） |

`doc.set_stage` 只接受 draft/verify/polish。#25 起按文体预设的必过闸门判定（见「核实与润色 / 闸门」）：进润色要核实闸有效，定稿要三道闸都有效（只看 `preset.yaml` 里标 `required` 的闸），不满足时返回 `gate_required` 与缺哪一道。冻结用 `doc.freeze`，不可撤销，**没有解冻**；再改用 `doc.fork` 另起新稿（见下节）。冻结做两次提交：第一次锁定阶段，第二次把第一次的 SHA 写入 `meta.frozen.commit`。

冻结稿上的每一种拒绝都写明同一条出路，不出现「解冻」暗示（`src/server/repo.mjs` 的 `FROZEN_WAY_ON`）：

| 入口 | 错误 | 文案要点 |
| --- | --- | --- |
| `propose_changes` | `stage_forbidden`，`data.stage=frozen`、`data.next=fork` | 以「【已定稿，修改未提交】」开头；正文锁定；定稿即冻结，没有解冻；要再改请点「另起新稿」 |
| `doc.save` / `doc.set_stage` / `change.decide` / 重复 `doc.freeze` | `frozen` | 同一句出路 |
| `propose_changes`（verify） | `stage_forbidden`，`data.stage=verify`，无 `next` | 以「【核实阶段，修改未提交】」开头；核实只出问题清单、不改稿；切回「起草」或「润色」 |
| `propose_changes`（当前角色只读，#21） | `role_forbidden`，`data.role`/`data.permission` | 以「【只读角色，修改未提交】」开头；当前角色在「模型分工」里是只读；要改稿把权限改成「可提修改」 |

### 工具返回文字只写给人看（#8）

宿主把工具返回的 `content` **原样显示在用户界面的工具卡片里**，同时**只把这段文字**交给模型——`error` 代码和 `data`（含 `data.next`）模型看不到（宿主限制，插件不改宿主）。所以：

- `content` 只写给用户看的话：发生了什么、出路是什么。不写给模型的约束（「请原样转告」「不要建议……」「请重新调用 get_document」之类）——#8 验收中这类句子出现在红色工具卡片里，模型又照「原样转告」在回复里贴了一遍。
- `propose_changes` 的四种「没提交」拒绝，文字一律以固定标记开头（`src/server/repo.mjs` 的 `REFUSAL_MARK`）：`【已定稿，修改未提交】`、`【核实阶段，修改未提交】`、`【正文已变化，修改未提交】`（`stale_base`）、`【原文对不上，修改未提交】`（`anchor_not_found`/`anchor_ambiguous`）。
- 给模型的处理方式全部写在运行指令第 4 条里，按标记文字识别，不依赖 `error` 代码；指令直接引用 `REFUSAL_MARK`，改标记即同步。
- `error` 与 `data.stage`/`data.next` 继续返回，供宿主日后透传或插件内测试使用。
- 测试 `tests/server.test.mjs`「propose_changes refusals are user-facing text…」逐条检查：文字以各自标记开头、不含面向模型的措辞、指令里含每个标记且不再写「返回 stage_forbidden/stale_base」。

## 角色与模型分工（#21，设计文档 §5）

稿件仓库根的 `roles.yaml`（与 `layout.yaml` 同属「仓库级配置」，随稿件仓库 Git 提交）：

```yaml
roles:
  draft:                       # draft/verify/polish/convert/extract/outline/utility 七个内置角色
    agent: hermes              # hermes | dsh（#55 起不再接受 ekko：老文件里的 ekko / ekko-agent 读成 hermes 并提示，文件不改）
    model: { provider: deepseek, model: deepseek-v4-flash, reasoning_effort: high }   # 留空＝跟随对话栏
    channel: session           # session 会话 | oneshot 一次性
    permission: propose        # read 只读 | propose 可提修改 | none 无工具
    fallback: { provider: kimi-coding, model: k3.1-pro }   # 留空＝不回退
    instructions: roles/draft.md
```

- **创建**：`roles.get`、`role.resolve`、`chat.prepare`、`propose_changes` 第一次读到仓库里没有 `roles.yaml` 时，写入内置默认值与 `roles/<id>.md`（一句话角色说明，第 3 期文体预设再充实），做一次只含这两处的提交「初始化角色配置」；之后不再自动写。默认值：三个会话角色 draft/verify/polish（`session`；权限 propose/read/propose），四个一次性角色 convert/extract/outline/utility（`oneshot`、`none`）；全部 `agent: ekko`、模型与备用模型留空。
- **校验**（`roles.mjs` `checkRole`，中文说明）：Agent ∈ ekko/hermes/dsh；模型与备用模型的 provider、model 要么同时填、要么同时空；思考强度为宿主已知等级（含 dsh 的 off）或空；备用模型不得与主模型相同；`instructions` 只能是 `roles/<文件名>.md`。组合限制：起草/核实/润色只能走 `session`（一次性调用没有工具和上下文，提不了修改）；核实只能 `read`（核实阶段只出问题清单、不改稿）；会话角色不能 `none`；一次性角色只能 `none`。文件里不合法的字段被忽略、由内置默认补上，问题随 `roles.get`/`role.resolve` 的 `problems` 返回；`roles.save` 有任何问题整批不写。
- **写回**（`roles.save`）：按 YAML 文档逐字段写七个角色的已知键（`agent`、`model.provider/model/reasoning_effort`、`channel`、`permission`、`fallback.provider/model`、`instructions`），注释、用户手写的其他键（如 `guard`）和自定义角色原样保留；内容有变才提交「更新角色配置」。
- **三层覆盖**（`resolveRole` 纯函数）：`builtin`（内置默认）→ `global`（roles.yaml）→ `preset`（文体预设 `preset.yaml` 的 `roles`，#23 起按稿件 `meta.preset` 读取、含 `extends` 继承后的逐角色逐字段合并值；没写 `roles` 的文体为空表）→ `doc`（本稿 `meta.yaml` 的 `overrides.roles`）→ `oneshot`（仅本次）。高的覆盖低的，其余逐层继承；`sources` 逐字段写来源层，`source` 是贡献了值的最高层。`model` 的 provider+model+reasoning_effort 是一个单位（上层换模型时连同思考强度一起换；只写 `reasoning_effort` 则只换强度）；上层的空模型表示「不覆盖」。`doc`/`oneshot` 两层只能改 `agent`、`model`、`fallback`，通道、权限、说明文件只在全局与文体预设里定（写了会被忽略并报告）。
- **当前角色**：按阶段取——`verify`→核实、`polish`→润色，其余（new/draft/frozen/archived）→起草。
- **模型留空＝跟随对话栏**：角色没配模型时，这个角色的 Agent 与模型都按对话栏所选（#12/#15/#18 的本机记忆，与 #21 之前完全相同）；配了模型，打开稿件时对话栏按角色切 Agent、模型与思考强度。换模型两条路径不同，各按实测：
  - **（#55 已作废）内置 Ekko：随 run 发 `provider/model/apiMode`**——#55 卸载内置 Ekko 后这条路径不存在了，角色模型只剩 Hermes（`setModel`）与 dsh（run 的 `model`）两种套用方式。下面是当时的依据，留作历史：（#12 以来的 `runOptions`；apiMode 从宿主 `models.list()` 查，查不到不套用并提示）。这**偏离了任务书 #21 事实 6**（「内置 Ekko 也走 `sessions.setModel`」，依据是 #10 的「run 参数不生效」）。偏离的依据是 #21 真宿主实测：宿主 `session_usage` 里改配置前的 run `0b1f36d1` 三次调用都是 `custom:qwen / qwen4-max-preview`，改成 ark 后的 run `0df3007d` 三次都是 `custom:ark… / ark-code-latest`（`docs/evidence/todo21-roles.md`、`todo21-12-usage.png`），审查员复核同一结论。所以 #10 那条对当前宿主（Ekko Studio 0.8.32）已不成立；宿主本来就要求内置 Ekko 每次 run 都带 provider+model+apiMode（phase-0 V3），会话没有默认模型，run 参数才是它的定模型方式。宿主若改回以会话记录为准，这里要改走 `setModel`。
  - **Hermes：发送前 `sessions.setModel`**（`syncHermesModel`，与 #18 同一函数），run 里不带 provider/model。原因是 Hermes 的模型是会话级的：宿主以会话记录的模型为准，只有 one_shot_model 才优先 run 参数（#18 实测），所以 run 参数对它无效，必须原地 switch_model。
  - 两者的思考强度都随 run 发 `reasoning_effort`。`agentRunOptions` 未改。
  角色带来的模型（角色配置、仅本次、备用模型）不写进本机记忆（`persistModel` 开头按 `modelFromRole` 跳过，`tests/roles-ui.test.mjs`「persistModel/#21」锁住）：否则在角色模型下调一次思考等级，角色的模型就会写进 `gongwen-desk:model`，之后角色改回「跟随对话栏」时拿到的是这份旧值。
- **对话栏「当前角色 · 模型」**：显示角色名与正在用的模型，旁注来源（全局 / 本稿 / 仅本次 / 跟随对话栏 / 已改用备用模型）。点它（或下方「换模型」胶囊）打开宿主模型选择器，选完再选「仅本次」或「本稿都用」：仅本次只用于下一次发送，这一轮结束（成功或失败）即回到角色配置，本机记忆不变；本稿都用调 `role.override` 写入本稿 `overrides.roles` 并提交「本稿模型分工：标题 · 角色 → 模型」；本稿有覆盖时旁边出现「恢复全局」（`role.override` `clear`）。dsh 的模型仍在下方模型下拉里选。
  **去繁为简：范围条已取消**：不论角色有没有配模型，选完都直接走「本稿都用」（`role.override`），页面上不再有「仅本次 / 本稿都用 / 取消」；上一句与下文关于范围条、「仅本次」的描述是曾经的行为。退回靠「恢复全局」。`tests/roles-ui.test.mjs`「pickRoleModel/去繁为简」锁住。
  **#30 角色没配模型时不弹范围条，选了即「本稿都用」**：角色在当前 Agent 下跟随对话栏（模型留空，或配的是别的 Agent 的模型）时，点「换模型」选完直接走「本稿都用」（`role.override` 写本稿 `overrides.roles` 并提交），不再问「仅本次 / 本稿都用」。原因：这时「仅本次」用完回到的「跟随对话栏」本身没有值，下一轮必然又弹选择器；出厂 `roles.yaml` 起草 / 核实 / 润色模型全空，新装用户第一篇稿每轮都被卡（#27 真机）。写入后本稿该角色的模型来自 doc 层，属于角色带来的模型，#21 不变式照旧：改思考等级不写本机记忆（`tests/roles-ui.test.mjs`「pickRoleModel/#30 + #21」锁住）。「以后都用（写全局）」不放对话栏，只在设置页「模型分工」：角色模型留空、且对话栏本机记着该 Agent 的模型（`modelKey(agent)`，在宿主目录里查得到）时，模型下拉旁出现「以后都用 <模型>」，点一下即把它写成该角色的全局模型并保存 `roles.yaml`（走 `roles.save`，一次提交；不写本机记忆、不碰稿件；`roles.mjs` `rememberedModel` 只认目录里有的模型，思考等级不在该模型目录里就丢弃）。备用模型接手同样算角色带来的模型（`modelFromRole = true`），之后改等级不写本机记忆（「persistModel/#30」锁住）。不想按稿固定就点「恢复全局」。角色配了本 Agent 的模型、或本稿已有覆盖时，仍弹「仅本次 / 本稿都用 / 取消」，语义不变。已定稿的稿 `role.override` 照旧拒绝（`frozen`），页面报「没有写入本稿：…」。
- **设置即用**：每次发送前页面重新 `role.resolve`，配置变了（设置页刚保存）就重新套用，不需要重开稿。
- **修改带模型**：`chat.prepare` 的输入 `by = {role, agent, provider, model}` 是本轮实际用的模型（页面算），服务端记在内存（`activeBy`，宿主重载后丢失，此时退回助手自报的 `proposeChangesInput.model`）；`propose_changes` 给每条修改写 `by`（`changes/NNN.yaml` 条目），轮次的 `by` 字符串照旧为 `assistant:<模型>`。修改卡片在「第 n 轮 · 编号 · 位置」后用小号灰字显示模型名，悬停看提供商 / Agent / 角色；#21 之前的旧条目没有 `by`，照旧显示轮次提出方。
- **备用模型回退**（§5.5）：本轮主模型 `run` 直接报错、`run.failed`、或空回复（结束时没有文字、没有流式输出、也没调用过工具）时，若角色配了与当前不同的 `fallback`，就在同一 Agent、同一会话、同一输入上改用它重试**一次**：先以新的 `by` 再调一次 `chat.prepare`（这轮修改记成备用模型），对话里插一条「主模型…，已改用备用模型「X」重试一次」，对话栏旁注变成「已改用备用模型」；备用也失败就显示「备用模型也失败了：…」，不再重试。下次发送重新套用主模型。备用模型**沿用主模型的思考强度**（`fallback` 只有 provider/model，没有自己的 `reasoning_effort`）；备用模型不支持该等级时，`runWithEffort` 照 #12 的规则去掉 `reasoning_effort` 再发一次并提示「已按默认发送」。备用模型接手一次直接报错的发送并被宿主接受后，输入框里的附件随之清空（与正常发送相同），不会在下次发送时重复带上。

  **一轮的边界**（#21 审查修正）：页面用 `state.pending` 记住本轮的会话、输入与指令，供回退重发。它只属于本轮：每次发送一开始清空；`run.completed`、`run.failed`、`run.stopped`/`run.cancelled`、`abort.completed`/`abort.timeout`（点「停止」后宿主会话通道实际发的是 `abort.started` → `abort.completed`，不发 `run.stopped`——#21 真宿主实测；此前页面不认它，停止后一直停在「运行中」）、发送抛错且没被备用模型接手、备用也失败，都清空。否则上一轮被停止后，下一次发送若在建好新 pending 之前失败（`chat.prepare` 网络错、Hermes `setModel` 失败、附件上传失败），会拿上一轮的输入走备用模型重发。「仅本次」同样在这一轮结束时撤销，不论成功还是失败（上述各结束点都调 `afterRun`）。`run.failed` 时宿主已收下那条消息，重试会在会话里多出一条相同的用户消息。没配备用模型时行为与 #21 之前相同。
- **权限**：阶段允许提修改（new/draft/polish）而当前角色权限不是 `propose` 时，`propose_changes` 返回 `role_forbidden`，文字以「【只读角色，修改未提交】」开头（运行指令第 4 条按它处理）；核实、定稿的拒绝仍由阶段闸门给出，文字不变。运行指令开头写「当前角色：起草」与 `roles/<id>.md` 的说明（只读角色另注明不提交修改）。
- **一次性通道**：convert/extract/outline/utility 本期只落配置与解析（设置页可配、`role.resolve` 可解），不接实际调用点（第 3/4 期文体预设、PPT 才有真实用途）；`models.respond` 的 100 秒超时同期实现。
- **设置页「模型分工」**：七行表格（角色与说明文件 / Agent / 模型 / 思考强度 / 备用模型 / 通道 / 权限；说明文件路径以小字写在角色名下，只读，手改 roles.yaml 才能换）。Agent 下拉按 `ctx.host.agents.list()` 与 `availableAgents`（dsh 未验证不列）；模型与备用模型下拉取自宿主 `/api/studio/person/models`（Hermes 只列 `profile=default` 的组），dsh 取它自己的目录；思考强度按所选模型的 `model_meta.reasoning_efforts`。保存前页面先按目录检查（模型不在目录、内置 Ekko 用了没有接口模式的模型、思考强度不受支持、备用与主模型相同），再由服务端查组合；任何问题整批不保存，原因用中文显示在保存按钮旁。

## 正文配图（`asset.add` / `asset.list` / `asset.get`）

用户原话：「我需要能插入图片数据」（助手此前回复「写作台只能提交文字修改，图片文件插不进去」）。出件脚本本来就认 `![说明](assets/文件名)`（`md2docx.py` `resolve_image`，只许稿件目录内的相对路径），缺的是把图放进稿件、让助手知道、在稿纸上显示。`tests/images.test.mjs` 锁住。

- **`asset.add {id, name, media_base64}` → `{path, bytes, reused, commit}`**：写入该稿 `assets/`，一次只含该稿目录的提交「图片：标题 ← 文件名」，不改正文。只收文件头是 PNG / JPG / GIF / BMP 的（`sniffImage`，其余 `invalid_input`），扩展名以文件头为准；原件 ≤1,400,000 字节（`too_large`）；冻结稿 `frozen`。同名同内容复用（`reused: true`、不提交），同名不同内容加 `-2`、`-3`…。
- **`asset.list {id}` → `{assets:[{path, bytes}]}`**：`assets/` 下一层的图片，按文件名排序。**`asset.get {id, path}` → `{path, bytes, media_type, data_base64}`**：`path` 只接受 `assets/<文件名>.(png|jpg|jpeg|gif|bmp)`，不含子目录与 `..`；超过 1.4MB 报 `too_large`（稿纸显示不了，出件不受影响）。
- **助手怎么知道**：`chat.prepare` 的指令多一条「插图」规则（工具模式第 10 条、无工具模式第 8 条，`imageRule`；冻结稿与不能提修改时没有），列出本稿现有图片与写法，并明说不要回「插不了图」。直接调 `chatInstructions` 不传 `opts.images` 时没有这一条（#45 快照不变）。对话里随消息附的图片，页面发送前另调 `asset.add` 存进发起那篇稿，并在消息开头加一行「图片已存入本稿：assets/…」（`imagesNote`）；存不进不拦发送。
- **稿纸显示**：`editor.mjs` 给 commonmark 的 `image` 节点挂节点视图（`imageView`），把 `assets/…` 经 `asset.get` 换成 blob URL 显示（`AssetUrls` 按「稿件 + 路径」缓存，卸载时回收）；只换显示、不动节点属性，存回的 Markdown 不变。读不到画「图片找不到：路径」。非 `assets/` 的地址（网址、绝对路径）一律按找不到画——出件也不认它们。
- **人直接插**：工具条「插图」（`[data-act=insert-image]`）、稿纸上粘贴 / 拖放图片（捕获阶段拦下，无图片的粘贴照常给编辑器）→ `fitImage`（格式不认或超 1.3MB 时画布重编码为白底 JPG、最长边 ≤2400、仍超限每次 ×0.75）→ `asset.add` → 在光标所在顶层块之后插入只含该图的段落（稿纸没获得过焦点时放文末）。插入后正文为未保存，照常 `doc.save`。
- **没做**：图注样式（alt 只写进 Word 图片的替代文字，图注要另起一段）、删除 `assets/` 里不再引用的文件、图片缩放 / 对齐设置。

## 一个对话框：右栏只有对话，修改是 Word 式批注

用户原话：「步骤复杂，提高人使用成本，一个会话框解决所有步骤，核实和引用内容不需要了……最好 agent 修改能和 Word 批注一样」。全部只在页面，RPC、工具、稿件目录没动；`tests/onechat.test.mjs` 锁住。

- **右栏只挂对话面板**：页签行与「修改 / 引用内容 / 核实」三个面板不进 DOM（对象与渲染函数留着，`setTab` 不论参数一律落在对话）。本文其他小节里关于这三个页签的描述是曾经的界面；对应 RPC（`context.preview`、`verify.*`、`gate.pass`、`check.run`…）原样保留、页面不再有入口。上下文包照常由 `chat.prepare` 拼好下发（`context_off` 恒为空）。
- **批注栏**（`annotate.mjs` `drawRail`）：稿纸滚动区 `clientWidth ≥ 800` 且有待处理 / 被拦截条目时，`.gd-paper-wrap` 加 `has-rail`（右内边距 272px 给批注让位；同时 `.gd-root` 加 `rail-on`，对话栏从 420 收到 360 让给稿纸），每个有修改的块一张常驻批注线程，放在稿纸外右侧（`left = 稿纸宽 + 12`，宽 232），顶对齐所批的块，量完高度后顺次下推（`stack`）；被批的块铺 `gd-anno-band`，悬停 / 聚焦线程时加深。对不上原文位置的条目（`looseItems`）单列在最上面（块号 -2）。放不下时退回 #37 的圆标 + 气泡，对不上位置的条目挂一个顶部圆标。
- **批注卡片**（`commentCard`）：助手 · 段号 · 模型 → 理由 → 原文 → 改后 →「接受 / 拒绝 / 回复」。接受 / 拒绝走原来的 `change.decide`；「回复」把原文片段挂成引用（#38 同一条 `addQuoteToComposer`）、输入框为空时预填一句开头，不发任何请求。稿纸上方一行汇总带「全部接受 / 全部拒绝」（只管待处理的）。
- **阶段不再由人切**：阶段下拉不显示。稿件停在核实 / 润色时，发送前页面先 `doc.set_stage → draft`（`backToDraft`，否则核实阶段拒收修改、润色阶段拦数字改动）。工具条闸门只在文体把某道设成必过时出现，点一下对没过的逐道过（`check` 跑 `check.run`，`verify` / `polish` 调 `gate.pass`，服务端照常把关）。

## 去繁为简：少点一步的五处（`src/client/flow.mjs`）

全部只在页面，RPC、稿件目录与闸门语义一个字没动；`tests/simplify.test.mjs` 锁住。

- **自动取标题**：标题还是「未命名稿」、且正文第一个非空行是 `# 标题` 时，接受修改（单条、全部、首稿自动写入）之后页面直接调 `doc.rename`，不弹框。用户起过名的稿不动；改名期间换了稿，结果只写回原稿对象；失败不提示（小笔仍可手改）。
- **空白稿的首稿直接写入**：一轮结束刷新稿件后、或打开一篇稿、稿纸画完之后（助手写初稿时切走了；在接对话之前，对话接不上也不耽误），正文为空（只有空白也算）、阶段是新建 / 起草、有待处理修改、没有未保存编辑、没有正在跑的一轮时，页面对这些待处理条目走与「全部接受」相同的 `change.decide`（被拦截的条目不在内），提示「初稿已写入稿纸」。每篇稿每次打开页面只自动一次：接受失败或条目失效后不再重试，回到逐条处理。稿纸上已有任何文字时照旧由人逐条定。
- **核实清单「全部已解决」**：最新一份清单里未标「已解决」的条目多于一条时，清单标题右侧出现该按钮，一次 `verify.ack`（`issue_ids` 为全部剩余 id，`status: resolved`）。旧清单、定稿稿不出现。不自动过闸，「核实通过」仍要人点。
- **换模型不问范围**：见「角色与模型分工」。
- **工具条降噪**：保存状态只写「已保存 / 未保存」，正文版本号在悬停里；工具条上的闸门只画已过、需重过或文体要求必过的（`toolbarGates`），一颗都没有时整组收起，右栏「核实」页签的闸门行不过滤；执行 Agent 只有一个可选时下拉隐藏。

## 改标题（`doc.rename`，#28）

「新建」得到的空白稿标题是「未命名稿」，起草后要能定正式标题（导出 Word 文件名 `docxNameOf(title)`、归档页、检索结果都显示标题）。

- 输入 `{id, title}`：`title` 去首尾空白、连续空白并成一个空格，超过 200 字截断；处理后为空返回 `invalid_input`（「标题不能为空」）。
- 只改 `meta.yaml` 的 `title`（同时刷新 `updated_at`），一次提交，说明「改标题：旧标题 → 新标题」，提交只含该稿 `meta.yaml`；正文、`changes/`、闸门都不动。
- **稿件 ID 与目录名不变**：会话绑定（`session_id` / `agent_sessions`）、另起新稿的 `forked_from`、稿库索引（`docindex`）、`git log -- <目录>` 的历史都按 ID / 目录认稿，跟着改名会把它们全部断开；ID 只是建稿当天的标签，界面显示的一律是 `title`。
- 与原标题相同返回 `{status: 'unchanged', commit: ''}`，不写文件、不提交、不发消息。改了返回 `{status: 'renamed', meta, commit}`，发 `doc.updated`（`reason=rename`），排队更新稿库索引（检索结果显示新标题）。
- **定稿 / 归档稿同样可以改标题**（阶段不变）：R5 锁的是 `draft.md`，标题不是正文。改 `title` 不动 `body_hash`，闸门按 `body_hash` 判定仍有效；`frozen` / `archived` 记录、`changes/` 都不动。出件用的就是定稿稿，定稿时还叫「未命名稿」的稿只能靠它修出件文件名；「另起新稿」会回到 draft、三道闸重走，为改文件名不值得。
- 不改宿主会话的标题（建会话时写的「公文写作台 · 未命名稿」）：写作台的会话都已归档、不进 Studio 会话列表，用户看不到它。
- 已出件的 `out/<旧标题>.docx` 不删、不改名；改名后再导出生成 `out/<新标题>.docx`（出件只往 `out/` 加文件，见「出件」）。
- 界面：标题旁一个小笔按钮（`data-act="rename"`，各阶段都显示，含定稿 / 归档）。改名后左栏树 / 归档页随列表刷新，有检索词时重搜一次让检索结果显示新标题，对话空态的稿件引用卡片就地改成新标题。点开对话框：正文第一个非空行是 `# 标题` 且与现标题不同时，提示「留空则用正文标题「…」」，留空即用它（起草后一键改名）；否则留空＝不改。取消不调用。未保存的正文先保存再改名。纯逻辑在 `src/client/newdoc.mjs`（`bodyTitle` / `renamePrompt` / `renameTarget`）。

## 删除稿件（`doc.delete`，#54）

用户原话「文档没有删除的快捷方式」：0.9.2 及以前，稿件只能新建、改、归档，RPC 与界面都没有删稿入口；唯一使用者手里删不掉的废稿比误删更糟。

- 输入 `{id}`，返回 `{ok: true, id, title, commit}`（`docDeleteOutput`）。**任何阶段都能删**：未定稿、已定稿、已归档都不拒绝——R5 的冻结是「正文锁定」，不是「不许删」。`doc.archive` 的语义不变（未定稿仍不能归档）。
- **只删该稿目录** `docs/YYYY/MM/<id>/`（`draft.md`、`meta.yaml`、`changes/`、`review/`、`origin/`、`out/`、`sources.yaml`……全部），目录外一个文件都不碰（`presets/`、`layout.yaml`、`roles.yaml`、`sources.yaml`、`ledger/`、`lexicon/`、别的稿）。在仓库写锁里**一次提交**，说明「删除稿件：<标题>」，`git show --stat HEAD` 只有该稿目录下的删除；提交的 pathspec 只含该目录，目录外哪怕有未提交的改动也不会被带进这次提交。
- **没有回收站、没有 `_trash/`、没有软删除**（不做影子 / 双轨）。恢复靠 Git 历史，在稿件仓库根目录照着敲（`<删除提交>` 是返回值里的 `commit`，也可以 `git log --oneline --grep 删除稿件` 找）：

  ```
  cd ~/Documents/gongwen-desk-drafts
  git checkout <删除提交>^ -- docs/<年>/<月>/<稿件ID>
  git commit -m "恢复稿件：<标题>"
  ```

  恢复后刷新写作台即可在左栏看到它（检索前的增量同步会把它重新收进稿库索引）。界面没有恢复入口（《已知限制》60）。
- 做法（`DraftRepo.remove`）：先把整个目录挪进 `.git/` 下的临时位置（不在工作区，`git status` 看不到），再按该目录路径提交删除；**提交失败**（如 pre-commit 钩子拒绝、磁盘满）时把索引复位、目录原样挪回——逐字节，连 `.DS_Store` 这类未跟踪 / 被忽略的文件一起——HEAD 不变、`git status` 仍干净、`doc.list` 与删除前相同，然后返回 `internal_error`「删除稿件失败（出错原因已记入插件日志）」（#26 口径，原始 git 报错进插件日志）。提交成功后才真删临时目录。
- 稿不存在（目录或 `meta.yaml` 没了，含删过一次再删、只剩空目录残留）返回 `not_found`「这篇稿已经不在文稿库里」，什么都不写。
- **宿主会话**：删之前把本稿绑过的宿主会话——`session_id`、`agent_sessions` 的每个值、核实会话 `verify_session_id`，去重——逐个 `sessions.archive`（与 `scripts/archive-sessions.mjs` 同一个宿主接口），每个最多等 5 秒；失败或超时只记插件日志，不影响删除。
- **稿库索引**：删后立即排队 `DocIndex.update`（目录已不在就从库里删掉）；检索前的增量同步与「重建索引」也只收仓库里还在的稿。被删的稿不会再出现在 `doc.search` 里，`doc.reindex` 之后也不会复活。
- 发 `doc.updated`（`reason=delete`，`body_hash` 为空串）。
- **迟到写入**：删除与别的写操作共用一把写锁；凡是往稿件目录写文件的路径，都在锁里先 `readMeta`（稿已删则 `not_found`），不会把删掉的目录写回来。#54 补了两处原来「先写后读 / 锁外读」的：`ppt.save`（锁里先复核 `readMeta` 再 `mkdir out/`）与 `recordDocSources`（`readMeta` 挪到写 `sources.yaml` 之前）。
- 界面（`src/client/index.mjs` 的 `delBtn` / `deleteDoc` / `forgetDoc` / `resetToEmpty`；文案 `src/client/deletedoc.mjs`）：
  1. 左栏文稿树与「归档」页的**每一行**行尾一个垃圾桶按钮（`data-act="doc-delete"`，`aria-label`「删除《标题》」）。平时透明，行悬停或行内有焦点时显出（`opacity`，不用 `display:none`——那样 Tab 到不了）；触屏（`hover: none`）常显。按钮是真 `<button>`，Tab 能到、Enter / 空格触发。按钮在 `<li>` 里：**click 与 keydown 都 `stopPropagation`**，否则在按钮上按 Enter 会冒泡到行的 `onkeydown` 顺带打开这篇。不合并进行内菜单，一次点击可达；不做批量删除，不加 Delete 快捷键（误触）。
  2. 点后先 `ctx.ui.confirm`：「删除《标题》？正文、附件与历史轮次会一并删除，并从文稿库移除。可从 Git 历史找回。」；已定稿再补「这篇已定稿：定稿正文与定稿记录一并删除。」，已归档再补「这篇已归档：删除后归档页不再列出它，归档记录随稿一并删除。」。取消不调用。删除进行中再点不重复发。
  3. 成功：提示「已删除《标题》」，`loadList()`（在归档视图时同时刷新归档），有检索词时重搜一次。失败：只提示「删除失败：…」，页面状态与列表都不动。
  4. 本页忘掉这篇的一切（`forgetDoc`，删的不是当前稿也做）：停放的对话栏作废并关订阅（`ChatCache.take`）、输入框草稿与附件（`ComposerDrafts.forget`：文字 / 文件名 / 引用 / 丢失提示，内存附件 `clear()`）、这篇的核实运行（关订阅、清计时器）、派生 PPT（中止）、换模型重写面板。切回该 id 不复活草稿与附件。
  5. **删的是当前打开的稿**（`resetToEmpty`）：作废进行中的 `openDoc` / `openChat`（`openSeq`、`chatSeq` 递增），关当前对话订阅；稿纸、标题（「未打开文稿」）、工具条按钮、出件 / 逐页稿 / 范文 / 历史面板、修改条、核实页、引用内容、输入区（清空并禁用）、对话栏（问候语）全部回到页面刚打开、没有稿时的样子；`state.id` 清空，左栏不再高亮。未保存的正文随稿删除，不再保存。
  6. 别的页面删了某篇（收到 `doc.updated` `reason=delete`）：本页同样 `forgetDoc`，正开着就 `resetToEmpty`；列表照常刷新。

| 规则 | 用例（`tests/todo54.test.mjs`） |
| --- | --- |
| 任何阶段可删、一次提交只含该稿目录的删除、status 干净 | `doc.delete: draft / frozen / archived all deletable…` |
| 目录外零改动 | `doc.delete: files outside the doc dir are never touched…` |
| not_found | `doc.delete: a missing doc returns not_found…`、`late writes: recordDocSources…`（`repo.remove` 自身） |
| 提交失败原样恢复 | `doc.delete: git commit fails (pre-commit hook)…` |
| 宿主会话尽力归档 | `doc.delete: archives every bound host session…` |
| 检索不复活 | `doc.delete: the doc drops out of the index right away…` |
| 迟到写入 | `late writes: ppt.save…`、`late writes: recordDocSources…` |
| 界面 1 | `page: every left-tree row and every archive row ends with a delete button…`、`page: clicking the delete button, or pressing Enter / Space on it…`、`page: CSS keeps the button focusable…` |
| 界面 2–3 | `confirm text: differs per stage…`、`page: confirm text follows the row stage…`、`page: a failed delete changes nothing…`、`page: a second click while a delete is in flight…` |
| 界面 4–5 | `ComposerDrafts.forget…`、`page: deleting the open doc → …`、`page: deleting another doc leaves the open one alone…` |
| 界面 6 | `page: a doc.updated reason=delete from another page…` |

变异 `docs/evidence/todo54_mutate.py`（结果 `docs/evidence/todo54-mutations.json`）。

## 另起新稿（`doc.fork`）

设计文档 R5 与 §9.2：定稿即冻结，再改须以冻结稿为底另起新稿。原定第 7 期，因 #5 验收发现冻结稿没有出路，提前实现最小版本（不含「设为范文」、归档检索）。

- 输入 `{id, title?}`：`id` 必须是 frozen/archived，否则 `not_frozen`；`title` 省略或空白时为「底稿标题（新稿）」。新稿 ID 按新标题与当天日期生成，同名追加 `-2`。
- 新稿：`draft.md` 与底稿冻结正文逐字相同（先核对底稿正文哈希等于 `meta.body_hash`，不符返回 `conflict`，不复制被改动过的文件）；`sources.yaml` 复制；`stage=draft`、`start_mode=fork`、`session_id` 为空（第一次对话时新建会话）、没有修改轮次、`frozen` 为空；`preset`/`project` 沿用底稿；`brief` **不沿用、置空**（见下条）；`meta.yaml` 写 `forked_from: {id, commit}`（commit 为底稿 `frozen.commit`）。
- `brief` 策略（#8）：`brief` 是 brief/outline 起稿时的「起稿要求」，运行指令会把它写成「起稿要求：…」。另起新稿时正文已经是完整定稿，再带着旧要求会让模型按旧需求重写，而不是按用户这次的修改要求改，所以新稿 `brief` 为空字符串；来历由 `forked_from` 记录，运行指令改写一句「本稿是以定稿 <底稿 ID> 为底另起的新稿，正文是那份定稿的全文；按用户这次的要求在本稿上改」。底稿自己的 `brief` 不动，需要时可打开底稿查看。
- 底稿只读：不写它的任何文件，不产生它目录下的提交，仍是 frozen；产物可随时从它重新生成。
- 一次提交，只含新稿目录，说明形如「另起新稿：新标题（底稿 <id> @ <冻结提交前 7 位>）」；发 `doc.updated`，`reason=fork`，`doc_id` 为新稿。
- 对外视图 `docMeta` 新增 `forked_from`、`forked_from_commit`（不是另起的稿为空字符串），`start_mode` 枚举新增 `fork`。
- 界面：冻结稿的标题栏只显示「历史」与「另起新稿」（主按钮），输入区提示「已定稿，正文只读；要再改请点「另起新稿」」；点后让用户输入新标题（可留空），成功后打开新稿。新稿状态栏悬停显示「另起自 <底稿> @ <提交>」。

## 修改（changes）

- `quote` 是要替换的连续原文，必须在正文中逐字存在；`quote` 为空字符串表示在文末追加 `after`（用于空稿起草与补写）。
- 段号：`get_document` 给每个正文段落标 `[n]`，Markdown 标题行（`#`～`######` 开头）标 `[标题]`、**不计段号**——与用户数「第几段」的习惯一致，助手回复、修改条上的「第 n 段」、`para` 是同一套编号。引用标题里的原文时 `para` 填 0（标题不能用段号消歧）。修改条上 `quote` 为空显示「文末追加」，`para=0` 且有原文显示「标题」。
- 提案时定位：在提案所依据的正文（`base_hash`）上，唯一出现即用；多次出现时只取位于 `para` 段内的那一处；仍不唯一或找不到则整轮拒绝（`anchor_not_found` / `anchor_ambiguous`）。
- 接受时定位（不猜）：`para` 只对提案时的正文有效，前面条目接受后段号会偏，所以不再拿 `para` 对最新正文定位。做法：从该稿 Git 历史里按 `base_hash` 取回提案时的正文，若「提案时正文 + 本轮已接受条目」恰好等于当前正文，就把该条在提案时正文里的位置按前面已接受条目的长度变化平移，得到精确位置并逐字核对；否则（人保存过、别的轮次先接受、历史里找不到）只认在当前正文中**唯一**出现的片段，不唯一或找不到即标 `stale`。该条原文已被本轮其他已接受条目改写的，也标 `stale`。一次接受多条与分几次接受、接受顺序不同，结果一致。
- 接受后、人保存后，按同一规则检查其余待处理条目，定位不了的标 `stale`；保存时的数量在 `doc.save` 的 `stale_items` 里返回。
- `status`：`pending`、`accepted`、`rejected`、`blocked`（#25 润色阶段被自动校验拦截，另带 `blocked_by`=`number_changed`/`name_changed` 与 `block_reason`；不能接受，「拒绝」=「知道了」只记 `decided_at`、状态仍是 `blocked`）、`stale`。设计文档原枚举无 `stale`，此处新增，用于「片段找不到则标记为失效」。
- `by` 记录提出方；工具入参带 `model` 时写成 `assistant:<model>`，为按模型统计采纳率留数据。换模型重写的轮次写成 `rewrite:<model>`（#22）。
- 条目可选 `via`（#22）：`rewrite` 表示来自「换模型重写」；`no_tools`（#45）表示来自无工具模式——助手把修改写在回复的 `gongwen-changes` 代码块里、页面经 `change.adopt` 落成（见「无工具模式」）；经 `propose_changes` 工具提出的条目没有该键。修改卡片上分别标「换模型重写」「无工具模式」。

### 稿纸上的行内批注（#37，只在页面）

来源：用户原话「修改内容条在最上方，而不是在文档里以侧边批注条的形式展示，我无法看原文是什么样，在什么位置」。#37 之前修改卡片整列画在稿纸上方（`changesEl`）与右栏「修改」Tab，卡片上只有一行文字段号，正文里没有任何标记。#37 不改数据：`changes/NNN.yaml`、`change.decide`、工具与 RPC 的输入输出都不变，批注不持久化（每次读稿现算）。代码 `src/client/annotate.mjs`，接线在 `index.mjs` 的 `renderChanges` / `renderPaper` / `annoPop`。

- **画哪些**：`annoItems(pending_changes)`——`pending`，加上 `blocked` 且没有 `decided_at` 的（#25 被润色校验拦截、还没点「知道了」）。`accepted` / `rejected` / `stale` 与点过「知道了」的拦截条不画。右栏「修改」Tab 角标与稿纸上方的条数用同一份（待处理 + 被拦截未「知道了」）。**左栏稿件行的「N 条修改」口径不同，是有意的**：它来自 `doc.list` 的 `pending`（服务端只数 `status: pending`，即还能接受的），不含被拦截的；所以有被拦截条目时左栏比右栏角标少（真机：左 5、右 6 = 5 待处理 + 1 被拦截），稿纸上方汇总写成「5 条待处理修改 · 被拦截 1 条」把两者对上。#37 不改服务端列表口径。
- **挂在哪一段**：与 `locatePara` 同一套——稿纸顶层块取 `paperBlocks()`（剔除 ProseMirror 首个虚拟光标装饰等非正文节点，否则按段号会整体偏一段），块号由 `paraTarget` 算：先按原文片段（去空白后前 24 字）找第一个包含它的块，找不到再按段号（标题不计，`para 0` = 第一个标题）；`quote` 为空（文末追加）挂在最后一个非标题块。都找不到的条目不画圆标，仍在右栏列表里。
- **同段合并**：同一块的多条只画一个圆标，圆标里的数字是**这一块的条数**；全是被拦截的条目时圆标为红色，否则为强调色。
- **画在哪、不挡字**：批注是 `paperHost` 里另叠的一层 `.gd-anno-layer`（与 `locatePara` 的 2.4 秒闪框 `.gd-flash-ov` 是两层），绝对定位、`pointer-events: none`，不往编辑器节点加 class 或子元素、不引起重排；只有圆标与气泡接收点击。圆标 20px，横向放在稿纸右内边距（版心右侧页边距，宽屏 64px、窄屏 36px）的正中，右内边距放不下时贴稿纸右缘内侧；纵向对齐该块第一行（行高按 38px 算，块矮于一行时按块高居中），标题（全部是 `para 0` 的组）放在标题右上方（块顶上提半个圆标，最少离稿纸顶 4px）。相邻两块的圆标纵向会叠时，后一个往下推到至少间隔 2px。
- **气泡**：点圆标打开（再点、点气泡里的 ×、在气泡里按 Esc 关闭；关掉即从 DOM 移除，不留痕迹）。内容是「<位置> · N 条修改」加这一块的全部修改卡片——与右栏「修改」Tab **同一个 `changeCard`**：第几轮、编号、位置、模型名（#21）、「换模型重写」（#22）、原文（删除线）→ 改后、理由（依据），按钮走同一个 `deciding` + `decide`；被拦截的条目是同一个 `blockedCard`（拦截原因 + 只有「知道了」）。冻结 / 归档稿接受与拒绝都禁用，核实阶段接受禁用（与右栏相同）。滚动区在稿纸外右侧还有 ≥ 320px 时气泡放在稿纸外（不挡字）；否则右对齐放在**这一块的下方**（被改的这一段整段露着，开着的气泡会盖住其后几段的右半边）。处理中（#19 `deciding`）气泡里的按钮与右栏一起禁用、被点的卡片淡出；处理完按新稿重画：重画（`openDoc` → `renderPaper` 先 `detach()`）会关掉气泡，`deciding` 在处理前记下气泡里条目的键（`轮次:编号`，`openKeys()`）与稿纸所属稿，重画后若稿纸仍是同一篇、且有圆标还含这些条目之一，就在**那个圆标**上重新打开（`reopen()`：按条目找回块，不用旧块号——接受后正文变了，块号可能移位），气泡只列剩下的；这一块清空了、或处理途中换了稿就保持关闭。从右栏处理时若稿纸上开着气泡，同理。关掉的气泡不会因为之后那一块又有修改而自己弹开。重摆（窗口变化、打字、收起右栏）时开着的气泡跟着圆标按新矩形重放、不关。
- **位置重算**：`set(items)` 立即重摆；`ResizeObserver`（稿纸与编辑区尺寸变化：内容增删行、窗口 resize、收起右栏）、`MutationObserver`（编辑区内容变化）与 `window resize` 合并到下一帧重摆一次，每次重新读块的 `getBoundingClientRect()`，不用固定像素。滚动不重算：层在稿纸里随稿纸一起滚。
- **只画在这份稿纸所属的那篇上**：`renderPaper` 重建稿纸前先 `detach()`（清圆标、气泡、停止观察旧编辑区），稿纸建好后记 `state.paperFor = 稿件 id` 再按这篇的修改画；`renderChanges` 经 `annoFor(items, state.paperFor, state.doc.meta.id)`，稿纸还是上一篇时（切稿途中 `state.doc` 已换、稿纸未换）一律不画。页面卸载时 `dispose()` 断开观察器、摘掉 resize 监听。
- **稿纸上方**：不再罗列卡片，只留一行「N 条待处理修改 · 被拦截 M 条 · 点稿纸右侧标记处理」和「逐条列表」（打开右栏「修改」Tab）。没有待处理修改时整条隐藏。右栏「修改」Tab 的完整列表与「全部接受」不变。

## 换模型重写（#22，设计文档 §5.4）

划线工具条「换模型重写」：同一段让另一个模型再出一版，两版并排，选一版。

- **入口**：稿纸里划选文字（同一段之内），选区下方浮出工具条；标题行、对不上正文的块（如表格）不做，界面说明原因。一次只改一整段：选区所在顶层块按可见文字对回 `draft.md` 的段落（与 `get_document` 同一套段号，重复的段按在稿纸里的先后取），`quote` 是该段在 `draft.md` 里的完整 Markdown 原文。有未保存的改动先保存。
- **先问服务端**：`change.rewrite_with {id, para, quote, check:true}` 只做闸门与定位检查、不写任何文件；被拒（`status:'refused'`）或这段已对不上（`status:'stale'`）时界面原样显示 `message`，不调模型。
- **调模型在页面**：插件后端没有 `host`，重写走页面 `ctx.host.models.respond({model, input, reasoning?})`（一次性、非流式）。`model` 取宿主 `models.list()` 里 `owned_by`+`display_name` 对上的那条 `id`（查不到按 `<provider 去掉 custom:>/<model>` 拼）；模型下拉用 `bots.models.list()`（与设置页「模型分工」同源），默认选目录里第一个**不是**当前角色在用的模型（角色配了模型取它，否则取对话栏所选）。思考强度可留「默认」（不带 `reasoning`）；宿主拒绝该强度时去掉重试一次。提示词要求只输出这一段改写后的正文，不解释、不加引号、不包围栏，事实、数字、日期、人名、单位名、专名、口径不变。
- **解析要健壮**：`output` 是内容数组，只取 `type:'message'`（或无 type）、`role:'assistant'` 块里的 `output_text`/`text`/字符串内容，跳过 `reasoning` 等块；都没有再看顶层 `output_text`；`refusal` 块按拒绝报出。取不到正文、与原文一字不差、超过 100 秒（`REWRITE_TIMEOUT_MS`，设计 §5.5）都按失败处理：角色配了备用模型（`fallback`）且还没试过，就改用它重试一次并提示；否则把失败原因显示在面板里并 notify，不静默。超时后迟到的结果丢弃。
- **两版并排**：段落下方浮出面板（稿纸列内绝对定位，段落本身不动），「原文」「新版（模型名）」两栏，稿纸够宽左右并排、窄了上下叠（每栏至少 260px）。整段选一版：选原文＝关掉、什么都不写；也可「换个模型再写」。
- **落成修改**：选新版 → `change.rewrite_with {id, para, quote, after, model:{provider, model}}`。不写正文（R1）：在 `changes/NNN.yaml` 新开一轮，只有一条 `c1`：`para`、`quote`、`after`、`reason: 换模型重写（<模型>）`、`basis: ''`、`status: pending`、`by: {role, agent, provider, model}`、**`via: rewrite`**（本期新增的条目来源字段；对话里助手提出的条目没有该键）。`by.role` 按稿件阶段取当前角色，`by.agent` 记 `ekko`（`REWRITE_AGENT`：走的是宿主自带的模型服务，不经执行 Agent 的会话），`by.model` 是实际出新版的模型（改用备用模型时为备用模型）。轮次的 `by` 写成 `rewrite:<模型>`。提交说明「换模型重写：标题 第 N 轮 · 第 n 段 · 模型」，并发 `changes.added`。之后接受/拒绝走现有 `change.decide`，没有第二套流程。修改卡片在模型名后标「换模型重写」。
- **润色拦截（#25）**：润色阶段落库时与 `propose_changes` 过同一个拦截函数，数字或专名有变返回 `status:'blocked'`，条目记 `status: blocked`、不能接受（见「核实与润色 / 润色拦截」）。
- **闸门（服务端，不靠藏按钮）**：与 `propose_changes` 同一口径（`repo.mjs` `rewriteRefusal`），检查与落库两次都判：已定稿 → `【已定稿，修改未提交】…另起新稿`（`error: stage_forbidden`）；不在 `PROPOSE_STAGES`（核实）→ `【核实阶段，修改未提交】`（`stage_forbidden`）；当前角色权限不是 `propose`（在「模型分工」里改成只读的会话角色）→ `【只读角色，修改未提交】`（`role_forbidden`）。被拒什么都不写。
- **锚点失效**：模型在写的时候正文可能被改过。落库时重新定位（`text.mjs` `relocate`）：先看段号 `para` 那一段里是否恰好出现一次 `quote`；否则全文查 `quote`，恰好命中一处即用它（`para` 随之更新为实际段号）；再不行（找不到或不唯一）把这条以 `status: stale`、带 `decided_at` 写入（提交说明「换模型重写（失效）：…」），返回 `status:'stale'` 并告诉用户「选段之后正文改过…已记为失效、没有写入正文」，不猜位置。
- 宿主的 `models.respond` 走 `/api/ekko-studio/models/v1/responses`，SDK 强制 `stream=false`；与对话无关，不进任何宿主会话。

## 用量与采纳（#22，设计文档 §5.4、§13 建议五）

- `usage.stats`（无参数）扫稿件仓库每篇稿的 `changes/*.yaml`，按「模型（`by.provider` + `by.model`）× 文体（`meta.preset`，缺省 `blank`）」聚合：`total` 修改条数、`accepted`、`rejected`、`pending`、`stale`（`stale` 与 `blocked`）、`rewrite`（其中 `via: rewrite`）、`rate` = `accepted ÷ (accepted + rejected)`，一条都没决定时省略 `rate`，页面显示「—」。
- **不另存一本账**：数字每次从 `changes/*.yaml` 现算。为免每次全量读 YAML，按每篇稿 `meta.yaml` 与各轮次文件的（文件名, inode, 大小, mtime）签名在进程内存缓存该稿的计数；所有写入都是写临时文件后改名（inode 必变），签名一变即重算该稿；删掉的稿从缓存里去掉。宿主重载后缓存为空，首次统计全量读。
- **历史形态**：条目没有 `by`、`by` 是字符串（#21 之前轮次级 `by: assistant`，条目无 `by`）或 `by` 里模型名为空的，一律归 `model: ''` 的「未知模型」行（排在最后），不报错、不丢弃。
- 设置页「用量与采纳」在「模型分工」下方；打开设置页、点「刷新」、页面重新可见（从写作台切回）时重新读，所以接受/拒绝后数字随之变化。
- 本期不做：token 用量（插件读不到宿主按模型的 token）、「被你改回的比例」（需跨轮 diff，归第 6 期）、按时间趋势与导出。

## 文体预设（#23，设计文档 §6）

### 落盘

- 稿件仓库根 `presets/<id>/`：`preset.yaml`（配置）、`samples/`（范文）、`extracted.yaml`（上次「提取」生效时的机器结果，「重新提取」的比对底，只由保存写，不要手改）。`<id>` 为小写字母、数字、连字符，1–40 位（`PRESET_ID_RE`）；稿件 `meta.yaml` 的 `preset` 写它。
- `presets/blank/preset.yaml` 不存在时（第一次 `preset.list` / `preset.get` / `preset.save` / `preset.add_samples` / `preset.extract`）按内置模板建「空白」并提交一次「初始化文体预设」；之后再调不再提交。**#57 出厂文种预设**：`presets/` 目录整个不存在（新仓库）时，同一次提交里再写入 `qing-shi` 请示、`bao-gao` 报告、`tong-zhi` 通知、`han` 函、`ji-yao` 会议纪要（骨架、规则、标题句式取自 `src/server/preset-builtin.mjs`，依据《党政机关公文处理工作条例》与 GB/T 9704，不带范文）；`presets/` 已存在（老仓库、手建过）时只补「空白」、不写文种预设，已存在的同名目录不覆盖。文种预设与用户自建预设一样可改可删，删掉后不会再建。**只读路径不初始化**：`chat.prepare`、`context.preview`、角色解析读不到预设库时在内存里按出厂预设（空白 + 文种预设，`presets/` 不存在时）处理，不往仓库写提交（打开对话、看「引用内容」不会多出提交）。
- 写入与 `roles.yaml` 同一模式：写临时文件后改名、全部写入走仓库写锁、一次操作一个只含 `presets/<id>/` 的提交。提交说明：「新建文体预设：名称（id）」「更新文体预设：…」「文体预设生效：…· 提取结果已确认」（带 `baseline` 的保存，`preset.yaml` 与 `extracted.yaml` 同一提交）、「文体预设范文：名称（id）← 文件…」「删除文体预设：…」。
- **统计结果存哪**（任务书开放问题 1）：每篇范文一份旁路 `samples/<名>.md.stats.json`（程序生成、可重算），预设级汇总写进 `preset.yaml` 的 `style.measured`（范围与合计，范文入库时程序重算并覆盖；人不该手改这一项）。

### preset.yaml 字段

模板含 §6.3 全部字段：`id / name / extends / skeleton / rules / title_patterns / style{params_ref, measured} / skills / samples / sample_policy{pick, by, excerpt_chars} / sources / gates / roles / ppt_rules / output`。

- **本期消费**：`name`、`extends`、`skeleton[{title, level 1–3, note?, basis?}]`、`rules[{id, text, level must|should, check program|model, basis?}]`、`title_patterns[{text, example?, basis?}]`（§6.2 的「标题句式」，§6.3 示例里没有，本期新增）、`style.measured`、`samples`（只认 `samples/*.md`）、`sample_policy`、`roles`（文体预设层的角色覆盖，见「角色与模型分工」的三层覆盖）。
- **只存不消费**：`skills`、`sources`（第 4 期）、`gates`（第 6 期）、`ppt_rules`（第 8 期）、`output`、`style.params_ref`（参数卡引用只登记、不读取）、`rules[].check`（第 6 期 `check.run` 才跑）。保存时只改 `name/extends/skeleton/rules/title_patterns/sample_policy`（范文入库另改 `samples`、`style.measured`），其余键与注释原样保留——手改的 YAML 照样能活。
- `basis`（依据）：`{sample: samples/<名>.md, at: 第 n 段 | 标题「…」, quote: 原文片段, verified?}`，每项最多 5 条。`verified` 是页面核对的结果（见「提取」），人工添加的条目可以没有依据。
- 读出时逐项规范化（`preset-core.mjs` `normalizePreset`）：缺 `title`/`text` 的条目丢弃并报问题；规则缺 `id` 自动编 `rule-n`、重复 id 加后缀；`level` 不认识按 `should`，`check` 不认识按 `model`；`extends` 指向自己或不合法时忽略。问题列在设置页（`problems`），不阻断读取。

### 继承（`extends`）

`resolvePresetChain`：从本预设沿 `extends` 往上解出整条链，根在前、本预设在后，逐层叠加，高的盖低的：

- `skeleton` 按顺序合并，父的条目在前；子里与父同名（`title` 相同）的条目就地替换父的那条。
- `rules` 按 `id` 覆盖：同 id 子盖父、位置不变；新 id 追加。
- `title_patterns` 按句式去重合并。
- `roles` 逐角色、逐字段覆盖：子写了 `draft.model` 只换 `model`，`draft.fallback` 等仍继承父（`fields['roles.draft.model']` 记来自哪一层）。合并结果作为 `resolveRole` 的 `presetRoles`（文体预设层），位于全局 `roles.yaml` 与本稿 `overrides.roles` 之间。
- `style.measured`、`style.params_ref`、`sample_policy`：最近一层有值的生效。`name` 永远是本预设自己的。
- `samples`：本预设自己的在前，再依次是父的（路径带所属预设 ID）。
- 每条骨架、规则、句式带 `from`（来自哪个预设），`preset.get` 的 `resolved` 返回，设置页「继承后生效」按它显示。
- **禁止成环**：A→B→A 解析时报「文体预设继承成环：a → b → a」；`preset.save` 改 `extends` 前先按改后的值解一次链，成环整批不写（`extends_cycle`）。父预设不存在时从那里停止继承并报问题。出厂「空白」不能继承别的预设，也不可删除；被别的预设继承的预设不可删除（`in_use`）。

### 范文入库（`preset.add_samples`）

- 输入 `{id, files:[{name, data_base64}]}`，最多 5 个文件、base64 合计受宿主 2MB JSON 限（页面按 1.8MB 分批，单个原件 ≤1,400,000 字节）。立即返回任务号，后台跑（`task.get` 的 `kind:'samples'`、`samples` 字段给结果，结束发 `task.done`，`kind:'samples'`）。与导入、出件同样只挂插件级 `importAbort` 信号，**不挂调用级 `ctx.signal`/`ctx.lifecycle`**；插件卸载时杀掉 anydoc、任务记「范文入库已中止」。
- `.md/.markdown/.txt` 直接落 `samples/<名>.md`；`.docx/.doc/.pdf/.rtf/.odt`（#58 起另收 `.xlsx/.pptx/.csv`）经 `src/server/convert.mjs` 转 Markdown（见「文档转换（#58）」：docx/xlsx/pptx/odt/rtf/csv 内置解析，pdf/doc 用本机工具），原件 `samples/<原名>.<ext>` 与转出的 `samples/<原名>.<ext>.md` **同一次提交**（与 #11 对话附件同口径）。重名加 `-2`、`-3`。
- 每篇写 `<md>.stats.json`；`preset.yaml` 的 `samples` 追加新路径、`style.measured` 按全部范文重算。`samples` 在写锁里按文件现值重读后再追加（两个标签页同时往同一文体上传，两次的范文都计入，不会后一次覆盖前一次）。
- 单个文件失败（格式不支持、转换失败、转出为空、超限）记进 `errors`、不影响其余文件；一篇都没入库时任务 `failed`、不提交。

### 范文统计（程序计算，不调模型）

`preset-core.mjs` `sampleStats(md)`，`tests/presets.test.mjs` 用一份手写夹具逐数字断言：

| 字段 | 口径 |
| --- | --- |
| `chars` | 可见字符数：去掉 Markdown 标记（`#`、列表符、引用符、表格竖线与分隔行、强调符、链接语法）与一切空白后的字符个数；标题文字、表格单元格文字都算 |
| `paragraphs` | 空行分块的文字块数，不含 Markdown 标题行与表格 |
| `sentences` / `sentence_len` | 正文（不含 Markdown 标题行与表格）按 `。！？；!?;` 与换行切句；句长 = 去空白字符数；平均保留 1 位小数 |
| `headings` | `{h1, h2, h3, h4}`：Markdown `#`/`##`/`###` 标题行数，`h4` 含 4–6 级 |
| `outline` | `{l1, l2}`：公文序号标题行数——50 字以内、以「一、」开头的整行为 `l1`，以「（一）」开头的为 `l2`。从 Word 转出的范文（不用标题样式时）没有 `#`，结构全在这里；这些行仍算正文段落与句子 |
| `table` / `tables` | 有 `| … |` 行即为表格，`tables` 为表格块数 |
| `list` / `bullets` / `ordered` | 无序列表行（`- * +`）与有序列表行（`1.` `1)`）数 |
| `numbers` | `arabic`：阿拉伯数字串个数（`12`、`3.5`、`1,000` 各算一个）；`chinese`：汉字数字串后紧跟量词/单位字（个 年 月 日 号 项 人 次 元 届 条 家 场 名 位 天 期 批 类 所 座 台 种 篇 份 成 倍 % 万 亿 千 百）才算，前面紧挨阿拉伯数字的不算（「12万人次」的「万」是单位）；正文与标题都数，表格不数。`style`：阿拉伯 ≥ 汉字 2 倍为 `arabic`，反之 `chinese`，都有为 `mixed`，都没有为 `none` |
| `openers` | 常用起句：每句开头连续汉字取 2、3、4 字前缀计数，出现 ≥2 次的留下；同次数时被更长前缀覆盖的短前缀不列；按次数降序，最多 8 个 |

`style.measured`（`aggregateMeasured`）：`samples` 篇数，`chars`/`sentence_len` 取各篇的 `[最小, 最大]`，`headings`、`outline` 各级同样取范围，`table`/`list` 为用了的篇数，`numbers` 按全部范文合计判定，`openers` 合计后前 8 个。

### 提取（`preset.extract` + 页面 `models.respond`）

- 插件后端没有宿主 `host`，**模型调用在页面**：`preset.extract {id}` 只返回准备好的范文分块与 `extract` 角色的生效值（全局 `roles.yaml` → 本预设 `roles`）。页面逐块调 `ctx.host.models.respond({model, input})`；角色配了模型用角色的（含思考强度与备用模型），没配用设置页「提取」旁边下拉选的模型（宿主模型目录）。
- **分块**（任务书开放问题 4，设计 §5.5）：每篇范文按段编号（与稿件同一口径：`[n]` 段落不含标题行，Markdown 标题记 `[标题]`）；超过 12,000 字的按一级标题切块——Markdown `# ` 行，或 Word 转出范文的公文序号「一、」行（50 字以内）；单节仍超长的截断并报「后半未参与提取」；一次最多 8 块，其余逐条报「未参与提取」。每块一次调用、100 秒超时（`EXTRACT_TIMEOUT_MS`）；失败或超时改用角色的备用模型重试一次；两次都失败的块记进「部分范文未参与提取」，其余块照常出结果；所有块都失败才判提取失败。这些原因都显示在设置页，不静默。
- 提示词要求只输出 JSON：`skeleton`（通用化的各级标题）、`rules`（硬规则候选，`level`、`check`）、`title_patterns`（句式与范文实例），每条带 `basis{at, quote}`，`quote` 必须逐字摘自范文。回复解析容忍代码围栏与前后多余文字，不是 JSON 按失败报出。
- **合并**（不止一块时）：各块各自提出的骨架是「那一篇的结构」，按标题去重只会把几篇的结构首尾相接（真机：两篇范文得出 26 项、「项目可行性分析」出现两次）。所以再调一次模型（同样 100 秒、失败改用备用模型），把候选并成这一类材料的一套通用结构（骨架 ≤15 项、只要一二级；规则 ≤15 条；句式 ≤8 条）。每条输出必须用 `from` 指回候选编号（`S1`、`R3`、`T2`），依据从被指回的候选继承（仍是核对过的范文原文）；指不回任何候选的输出丢弃并计数（模型只能合并、改写，不能凭空加）。合并失败就用按标题去重的结果，并在设置页写明「合并失败（原因），以下按标题去重列出」。
- **依据核对**（页面 `verifyBasis`）：`quote` 在该块原文里（忽略空白）找得到 → `verified: true`，并按实际位置改写 `at`（模型写错段号时以原文为准）、`sample` 填这一块所属范文；找不到 → `verified: false`，照样列出、界面标「依据对不上原文」，由人删改。多块的同键条目（骨架按标题、规则按文字、句式按句式，去空白与标点比）合并成一条，依据并起来（核对通过的在前，最多 5 条），规则任一块说 `must` 即 `must`。
- **只是草稿**：结果先以差异表给出（见下），勾选后「并入草稿」只改设置页里的编辑区（标「草稿，未生效」）；人可以继续删改骨架、规则、句式，点「保存」才经 `preset.save` 写入 `preset.yaml`，同时把这次的机器结果作为 `baseline` 写入 `extracted.yaml`。模型输出从不直接写成正式预设。

### 重新提取（差异）

追加范文后按钮变「重新提取」，结果与 `preset.yaml` 现值（含没保存的草稿）、`extracted.yaml`（上次生效时的机器结果）三方比对（`diffExtraction`），逐条：

- **新增**（`added`）：这次有、现值里没有。若上次的机器结果里有（= 人删掉过），标「曾删除，默认不加回」，默认不勾。
- **修改**（`modified`）：同键但内容不同（骨架比标题+层级+说明，规则比文字+级别+检查方式，句式比句式+实例）。若现值与上次机器结果不同（= 人改过，或是人手加的），标「已手改，默认保留」，默认不勾；人没动过的默认采用新的。
- **未变**（`unchanged`）：同键同内容，不可勾。
- 现值里有、这次没提取到的条目不列、不删。并入时（`applyExtraction`）采用的新增追加在末尾，修改就地替换（规则保留原 id），没勾的一律不动。

### 上下文包（设计 §7.4）与「引用内容」

- `chat.prepare` 与 `context.preview` 调同一个函数（`index.mjs` `contextPack` → `preset-core.mjs` `buildContextPack`），面板与运行指令同出一份数据。顺序固定：
  1. **角色指令**：`chatInstructions(meta, role)` 全文（本稿 ID、当前角色与说明、8 条规则），锁定，不可取消（取消后助手不会用工具）；
  2. **文体骨架**：继承后的 `skeleton`，按层级缩进编号；
  3. **硬规则**：`must` 在前标「必须」，`should` 在后标「建议」；
  4. **文风参数**：`style.measured` 的人话描述（篇幅、句长、标题与序号标题、表格列表、数字写法、常用起句）+ 标题句式；`params_ref` 只在面板注明「本期只登记、不读取」；
  5. **范文节选**（§6.4）：按 `sample_policy.pick`（默认 2）挑篇——稿件标题、项目名、起稿要求切成关键字（中文二字、英文数字成词，去掉「关于」「情况」「汇报」等虚词），在每篇范文的文件名与结构行（`#` 标题与公文序号标题）里命中几个打几分，同分按范文顺序（本预设自己的在前）；不整篇塞，每篇只给结构（最多 30 行）+ 开头节选（按段截到 `excerpt_chars`，默认 1500 字），单篇不超过 4000 字；
  6. **口径条目**：占位，内容为空、不可勾选，标「口径库（未接入起草）」：口径库（`lexicon/*.yaml`）目前只用于自动校验的专名口径，没有接入起草上下文包（#27 把原来过期的「第 6 期接入」字样改成现状）；
  7. **资料**（#24）：每个启用的数据源一块（`materials:<数据源 ID>`，按 `sources.yaml` 顺序），见「知识底座」；核实、定稿等阶段不检索，出一块空占位 `materials` 并注明原因；
  8. **检索工具说明**：`search_local` 能查什么；本地库与MCP 知识库的命中已在「资料」块，本次不能再自行检索。
- 总长两道上限：角色指令之外的启用块合计 ≤ 14,000 字（`CONTEXT_MAX_CHARS`）；**`base`（角色指令全文）+ 包装文字 + 全部启用块 ≤ 20,000 字**（`INSTRUCTIONS_MAX`，= 契约 `chatPrepareOutput.instructions` 上限，超了 `chat.prepare`/`context.preview` 会被契约校验拒绝、对话与面板都打不开）。超了按顺序删减，直到两道都满足：⓪ #24 资料块先自行封顶 6,000 字（`MATERIALS_MAX_CHARS`），从优先级最低的数据源的最后一条往前逐条去掉；① 范文节选从最后一篇往前截短、再不够本次不带入；①b 仍超时资料块继续从最低优先级的最后一条往前去，某块去空即本次不带入；② 「建议」规则从后往前逐条停用；③ 去掉骨架各项说明；④ 骨架从尾部逐项截去，直到骨架块 ≤ 4,000 字；⑤ 「必须」规则从后往前逐条截去；⑥ 骨架继续截尾；⑦ 文风参数截短、再不够停用；⑧ 检索工具说明停用。每处都在该块的 `note` 写明（如「超出上下文上限，已截去 40 条「建议」规则、末尾 3 条「必须」规则」），面板照显，不静默。只剩角色指令仍超（起稿要求极长）时截短到 20,000 并在角色块注明。单块 `text` 也 ≤ 20,000（`ITEM_TEXT_MAX`，契约 `contextItem.text` 上限）：被用户临时取消、因而没参与删减的大块，面板只列前 20,000 字并注明。顶格配置（父子各 80 条 × 500 字「必须」规则 + 各 60 项带说明的骨架）有用例锁住，经 `preset.save` → `chat.prepare` 实跑。
- 文体只看稿件 `meta.preset`；预设已删除、继承成环时按「空白」拼装，`preset.problems` 写明原因，面板顶部红字显示，不让运行失败。`doc.create` / `doc.import_file` 不校验 preset 是否存在（兼容旧稿与手写 ID）。
- **临时增减只对这一次运行**：右栏第三个 Tab「引用内容」逐块列出类型、来源文件、字数、说明、前 300 字预览，「全文」展开整块；取消勾选后页面以 `context.preview {id, off}` 重拼、显示新的总字数。发送时 `chat.prepare {…, context_off}` 按它拼这一次的指令，**拼好即复位**，面板改显示「这是刚才那一次运行实际带入的内容」（`chat.prepare` 返回的 `context_items`）；下一次发送又是完整上下文包。换稿或阶段换了角色也复位。整个过程不写任何文件、不提交。
- 新建与导入：左栏「文体」下拉（`preset.list`，记在本机 `localStorage` 的 `gongwen-desk:preset`，默认空白），「新建」「导入」都按它传 `preset`。

## RPC

| 名称 | 行为 |
| --- | --- |
| `doc.list` | 按 updated_at 倒序，`cursor` 为偏移量字符串；返回 `root` 供界面显示 |
| `doc.create` | 三种起稿方式；import 必须带 `import_markdown`，原文另存 `origin/` |
| `doc.get` | meta、正文、哈希与仍含待处理条目的轮次。绑定的宿主会话已被删除（`sessions.get` 返回 404）时先解绑（见「宿主会话」），返回空 `session_id` |
| `doc.save` | `base_hash` 不符返回 `conflict` 不写入；内容未变返回 `unchanged` |
| `doc.history` | 该稿目录的提交，最多 200 条 |
| `doc.rename` | #28 改标题，见「改标题」 |
| `doc.set_stage` / `doc.freeze` | 见上节 |
| `doc.fork` | 见「另起新稿」 |
| `doc.attach` | 对话附件回退，见「对话附件」 |
| `asset.add` / `asset.list` / `asset.get` | 正文配图，见「正文配图」 |
| `doc.import_file` | 原件 base64（≤1.9M 字符）；立即返回任务号，后台经 `convert.mjs` 转换（#58：.md/.txt/.csv 解码、docx/xlsx/pptx/odt/rtf 内置解析、pdf/doc 用本机工具，见「文档转换（#58）」；转出为空报「转换结果为空」），完成后发 `task.done`；前端同时轮询 `task.get`。转换跟随**插件**寿命，不跟本次 RPC：RPC 回调里读到的 `ctx.signal`/`ctx.lifecycle` 属于这一次调用，RPC 一返回宿主就中止该信号并执行调用级清理（#16 真宿主实测：返回后约 0 ms 即中止，.docx 必然判为「导入已中止」）。因此插件级信号与唯一一条清理登记在 `apply()` 时取得；插件禁用/重载/卸载时杀掉转换子进程（anydoc / pdftotext 等）、不写入稿件、任务记为 `failed`（`error`=「导入已中止」），不再发 `task.done`，清理等进行中的任务收尾后才返回。「导入已中止」只用于这种真中止；转换失败等其它错误原样写进 `error` |
| `task.get` | 查询后台任务（导入、出件、#23 范文入库）。范文入库任务带 `kind: 'samples'` 与 `samples`（入库结果与逐个失败原因）。已结束的任务保留 10 分钟（`TASK_TTL_MS`）后清除，最多保留 50 条已结束任务；过期、清除或宿主重载后返回 `unknown`。出件任务带 `kind: 'export'`，完成时带 `export`（出件结果）；导入任务不带这两个字段 |
| `export.docx` / `export.notes` / `export.download` | #20 出件，见「出件」 |
| `change.list` / `change.decide` | 见上节。`change.decide` 发出的 `doc.updated` 的 `reason` 按决定区分：接受为 `accept`，拒绝为 `reject` |
| `chat.prepare` | 输入 `{id, agent?}`（#15；#55 起 `agent` 只收 `hermes`/`dsh`，省略即 Hermes）。取本稿该 Agent 的会话；没有、或该会话已在宿主被删除（#14）时调用 `host.sessions.create` 新建，随即 `host.sessions.archive(id, true)` 归档（已有会话未归档的补归档）。该会话成为本稿当前绑定会话（`session_id`/`agent`）并记入 `agent_sessions`，有变化才写 meta 并提交（新绑定「绑定会话：标题（agent）」（#55 起每条新绑定都带 Agent 名）；切回已有会话「切换执行 Agent：标题（agent）」）。返回 `{session_id, agent, instructions, created, archived, role, context_items, preset}`，替换过失效会话时另有 `replaced_session_id`。#23：`instructions` 是上下文包拼好的全文，输入可带 `context_off`（本次临时取消的块），见「文体预设 / 上下文包」。#21：输入可带 `by`（本轮实际模型），输出 `role` 为本稿当前阶段角色的生效值（全局 → 本稿），指令开头带角色说明。见「宿主会话」「执行 Agent」；指令内容见「运行指令」 |
| `roles.get` / `roles.save` / `role.resolve` / `role.override` | #21，见「角色与模型分工」 |
| `change.rewrite_with` | #22 换模型重写的检查（`check:true`）与落库，见「换模型重写」 |
| `usage.stats` | #22 用量与采纳统计，见「用量与采纳」 |
| `preset.list` / `preset.get` / `preset.save` / `preset.remove` | #23 文体预设的列表、读取（本身、继承生效值、范文与统计、上次提取结果、问题）、新建 / 重命名 / 保存、删除，见「文体预设」 |
| `preset.add_samples` | #23 范文入库（后台任务，`kind:'samples'`），见「范文入库」 |
| `preset.extract` | #23 提取准备（分块 + extract 角色），模型调用在页面，见「提取」 |
| `context.preview` | #23 「引用内容」：本稿本次运行的上下文包（与 `chat.prepare` 同一份拼装），`off` 为临时取消的块，只读 |
| `source.list` / `source.save` / `source.test` / `source.reindex` | #24 数据源登记、令牌、测试、重建本地索引（后台任务，`kind:'reindex'`），见「知识底座」 |
| `source.mcp_discover` | #59 探测 MCP 端点的工具（只发 `initialize` + `tools/list`，不调工具），标出每个工具能否作只读检索绑定，见「通用 MCP」 |
| `verify.start` / `verify.get` / `verify.ack` / `verify.sources` / `gate.pass` / `check.run` / `doc.diff` / `ledger.get` / `ledger.save` / `opinion.list` / `opinion.add` / `opinion.adopt` / `opinion.dismiss` | #25 核实与润色，见「核实与润色」 |
| `doc.archive` / `doc.search` / `doc.reindex` | #26 归档、稿库全文检索、重建稿库索引，见「归档与稿库检索」 |
| `sample.from_doc` | #26 设为范文，见「设为范文」 |
| `ppt.prepare` / `ppt.save` / `ppt.download` | #26 派生 PPT（逐页稿），见「派生 PPT」 |
| `source.exclude` | #26 「不再从这个文件取」：加一条排除规则，见「检索召回调优」 |
| `env.info` | Node、node:sqlite（含 FTS5 trigram 自检）、导出用 Python（逐个候选的结论）、各格式文档转换走什么、本机公文字体、anydoc（可选）、git，缺什么时附中文安装指引；见「运行环境自检（#58）」 |

正文上限 600,000 字符：中文按 UTF-8 3 字节计不超过宿主 2,000,000 字节 JSON 上限；契约与落盘两处一致（`src/server/text.mjs` 的 `BODY_MAX_CHARS`）。

## 对话附件（#11）

对话输入区的回形针按钮（`data-act=attach`）选图片或文件（`accept`：`image/*,.docx,.doc,.pdf,.md,.txt,.xlsx,.pptx,.rtf,.odt`，可多选），在输入框上方显示附件条：名称、体积，图片带 32px 缩略图（`URL.createObjectURL`），每条可移除。冻结稿不显示按钮，已选附件随之清空。发送中按钮与移除键禁用。移除、发送成功、冻结与页面卸载时都 `revokeObjectURL`。

- **选取时拒绝**（不发任何请求，`notify` 说明原因）：类型不在上表、单个超过 50MB（宿主 `maxUploadBytes` = 52,428,800）、空文件。代码在 `src/client/attach.mjs` 的 `rejectReason`。
- **上传**：SDK 没有上传 API（`docs/HOST_API.md`），插件页与宿主同源，直接 `POST /api/studio/uploads`（multipart，字段名 `file`，一次请求带全部附件），请求头与宿主自己的聊天框一致：`Authorization: Bearer <localStorage.hermes_api_key>`（有才带）、`X-Hermes-Profile`（取 `ctx.identity.profile`，没有则取 `localStorage.hermes_active_profile_name`）。宿主返回 `{files:[{name,path}]}`，`path` 是宿主授权的上传路径。
- **运行输入**：无附件时仍传字符串；有附件时传宿主内容块数组 `[{type:'text',text}, …]`，图片为 `{type:'image',name,path,media_type}`、其余为 `{type:'file',name,path,media_type}`（`media_type` 取浏览器给的 `File.type`，为空则省略）；文字为空时不放 text 块。只用宿主返回的 `path`，不传本地路径。宿主把图片直接交给模型；`file` 块只给路径，模型要用宿主的只读文件工具读取，所以运行指令加第 8 条（见「运行指令」）。
- **回退 `doc.attach`**：上传返回非 2xx、网络错误或回包不合格式时，逐个文件调 `doc.attach {id, name, media_base64}`：写入该稿 `origin/`，每个文件一次只含该稿目录的提交「附件：标题 ← 文件名」，返回 `{path:'origin/<文件名>', commit}`。文件名只取最后一段，主体按稿件 ID 同一规则清洗（`slugify`），扩展名转小写，重名加 `-2`、`-3`。不改 `draft.md`，冻结稿返回 `frozen`（附带「另起新稿」出路），超过 1,400,000 字节返回 `too_large`（base64 须装进宿主 2,000,000 字节 JSON 上限；与 `doc.import_file` 同一口径）。回退成功后运行输入为字符串，文字前加两行：「附件已存入稿件目录：origin/a、origin/b（模型可用工具读取）」与「稿件目录：<该稿绝对路径>」。
- **回退也做不到**：上传失败且有文件超过 1.4MB 时不调用 `doc.attach`，对话里报错「…超过 1.4MB，也无法存入稿件目录。附件仍在输入区，可稍后重试」，附件与输入文字都保留。附件只在 `run` 被宿主接受后才从输入区清掉，任何一步失败都不丢文件。
- **办公文档转 Markdown**（第 3 轮）：docx/doc/pdf/xlsx/pptx/rtf/odt 是二进制，宿主把 `file` 块只当路径交给模型，模型的 `read_file` 只返回文本，读不出内容。所以这些文件（≤1.4MB）**不走宿主上传**，一律调 `doc.attach`：服务端写入原件后转出 `origin/<文件名>.md`（#58 起经 `convert.mjs`：docx/xlsx/pptx/odt/rtf 内置解析、不需要 anydoc；pdf/doc 用本机工具）（如 `origin/领导改稿.docx.md`），原件与 `.md` 同一次提交（说明「附件：标题 ← 文件名（含 文件名.md）」），返回 `markdown` 字段。发给模型的文字前加「附件已存入稿件目录：origin/领导改稿.docx.md（由 领导改稿.docx 转换）」与「Markdown 路径：<绝对路径>」，模型用 `read_file` 读这个 `.md`。客户端 `CONVERT_EXTS`（`src/client/attach.mjs`）与服务端 `ATTACH_CONVERT_EXTS`（`src/server/repo.mjs`）同一份清单，测试对账。图片、`.txt`、`.md` 仍走宿主上传，不转换。
- **转换失败**（内置解析失败、本机没有 pdf/doc 可用的工具、外部工具报错或超时 100 秒、输出为空如扫描件）：原件照样存入并提交，返回 `convert_error`；界面以错误提示弹出、发给模型的文字前也加同一句「「x.docx」这个文件我暂时读不了，已存进稿件目录 origin/x.docx（转换失败：…）」，不静默。
- **超过 1.4MB 的办公文档**：`doc.attach` 走 RPC JSON，装不下，转不了。按原件走宿主上传成 `file` 块，并提示「「x.pdf」超过 1.4MB，暂时转不了 Markdown，已按原件发给模型，模型可能读不了」。
- 混合附件（如图片 + docx）：图片照常上传成 `image` 块，docx 的说明并进同一个 text 块；只有办公文档时运行输入是字符串。

### 粘贴附件（#39，只在页面）

输入框（`textarea.gd-textarea`）接 `paste`：`attach.mjs` 的 `pastedFiles(clipboardData)` 取出剪贴板里的文件，交给与「+」**同一个** `addAttachments`（逐个 `rejectReason`，不通过的 `notify`「未添加：…」，通过的进附件条：图片带缩略图、可移除、随消息发送、记进 #29 草稿）。不另建附件通道：`state.attachments.add(` 在 `index.mjs` 里只出现在 `addAttachments` 一处（用例锁住）。

- **取哪些**：`items` 里 `kind === 'file'` 的项（`getAsFile()`），一项都没有时退回 `files`。不在这里按类型过滤——不支持的类型由 `rejectReason` 提示，不静默丢。
- **不拦文字**：剪贴板只有文字时原样粘进输入框；同时带非空 `text/plain` 与 `text/html` 或 `text/rtf`（从 Word / 网页复制的带格式文字，常附一张图片渲染）也按文字处理，不变成附件。网页「复制图片」只带 `text/html` + 图片、没有 `text/plain`，按图片收。
- **改名**：截图粘进来的名字是 `image.png`（或为空），改成「粘贴图片-YYYYMMDD-HHMMSS.png」（北京时间；一次多张加 `-1`、`-2`；扩展名取原名，没有就取 MIME 子类型）。已有真实名字的文件不改。
- **拿到文件就 `preventDefault`**（包括全部被拒的情况），浏览器不会去打开文件或跳转。定稿 / 归档稿（「+」隐藏）提示「未添加：定稿 / 归档稿的对话不带附件」；运行中（「+」禁用）提示「未添加：这一轮还在运行，结束后再粘贴」，都不加。

### 输入框跨稿（#29）

选定方案（主管拍板）：**每篇稿各存一份输入框草稿（文字 + 附件），切走时存、切回来恢复**。不采用「切稿时非空先提示、确认后清空」：会丢正在写的内容，且多一次确认。来源：#27 真机取证，在 A 稿写字并加 `.docx` 后切到 B 稿，文字与附件都还在，发送后附件经 `doc.attach` 存进了 B 稿 `origin/`。

规则（实现 `src/client/composer.mjs` 的 `ComposerDrafts` + `src/client/index.mjs` 的 `swapComposer` / `recordComposer` / `renderLost` / `composerSent` / `send`；用例 `tests/composer.test.mjs`）：

1. **切稿即换出**：`openDoc` 在把 `state.id` 换成目标稿**之前**调 `swapComposer(原稿, 目标稿)`：输入框文字与附件列表记到原稿名下，换上目标稿的；目标稿没有就是空文字 + 新的空附件列表。重新打开同一篇稿（阶段切换、`keepChat` 刷新）什么都不动。**铁则：A 稿的附件只会在 A 稿的输入框里，绝不进 B 稿的 `origin/`。**
2. **存在哪**：文字与附件文件名存页面 `localStorage` 键 `gongwen-desk:composer`：`{v: 1, drafts: {<doc_id>: {text, files: [文件名], at: 毫秒时间, quotes?: [{para, text}]}}}`（`quotes` 是 #38 的引用，没有时不写，见「引用到对话（#38）」），打字（`input` 事件）、加 / 删附件与引用、切走时写；最多留最近修改的 200 篇。附件本身（浏览器 `File`）只按稿存页面内存，不写 `localStorage`。坏值或不认识的结构当空表；`localStorage` 不可用时只在内存里照常工作。
3. **空输入框不算草稿**：文字去掉空白为空、没有附件、也没有待确认的丢失附件时删掉该稿这条；只有附件没有文字也照存。页面刚打开、还没有当前稿时不记。
4. **切回 / 刷新后恢复**：文字从草稿表恢复（刷新后也在）；附件在内存里就原样恢复（同一批 `File` 与缩略图）。**刷新后拿不回来的附件要明示**：存下的文件名里内存没有的（同名按个数抵消）算丢失，输入区上方显示「刷新页面后，上次没发出的附件已丢失：…。需要的话请重新添加。」（`data-role=attach-lost`），点「知道了」（`data-act=dismiss-lost`）才收起；没点就切走或再刷新，回来仍提示。
5. **交接中换稿先等**：从点「发送」到宿主受理 `run`（或这一轮失败）叫「交接中」（`state.handoff`）。`openDoc` 换到别的稿前先等交接完再换；交接中再点发送不重复发。原因（#29 真机第 1 轮实测）：换稿会把会话连接换成另一篇的，交接中换稿时 A 稿这一轮的附件已存进 A 的 `origin/`，`run` 却没发到宿主，报错画进 B 的对话。交接通常几秒；受理后模型回复期间换稿不等。
6. **一轮发送属于发起时的那篇稿**：`send()` 开头锁定 `docId`、该稿目录与附件列表；`chat.prepare` 的 `id`、`doc.attach` 的 `id`、附件说明里的稿件目录都用锁定值。
7. **清空时机**：该稿这一轮被宿主受理后（正常发出或备用模型接手）清它的草稿（`composerSent`：文字、文件名、丢失提示）；若此时仍在这篇稿，按输入框现状重记（受理前又打的字不丢）。附件只清锁定的那份列表，别的稿不受影响。发送失败不清。删除稿件（#54，见「删除稿件」）时由 `forgetDoc` → `ComposerDrafts.forget` 清掉该稿的草稿（文字、文件名、引用、丢失提示，内存附件 `clear()`），切回不复活；草稿表仍靠 200 篇上限封顶。页面卸载时对内存里每份附件列表 `clear()`（`revokeObjectURL`），`localStorage` 的文字保留。
8. **定稿 / 归档稿**：沿用现有逻辑——正文只读、对话照常可发（助手只能回答，提修改会被拒）、不收附件（回形针隐藏）。草稿**不静默丢**：文字保留并恢复；输入框里原有的附件移出，同时在输入区明示「本稿已定稿，对话不能带附件，已从输入框移出：…」，点「知道了」收起；提示只画在移出附件的那篇稿上，换到别的稿不显示。

| 规则 | 用例（`tests/composer.test.mjs`） |
| --- | --- |
| 1 | `openDoc swaps the composer before switching state.id…`、`swapComposer puts B's (empty) composer in place…`、`switching A→B records A…`、`B keeps its own draft independently of A` |
| 2 | `text + file names go to localStorage…`、`typing / adding / removing attachments records…`、`storage — bad JSON / bad entries ignored, size capped…`、`the textarea records on input` |
| 3 | `emptying the composer drops the stored draft…`、`attachments alone (no text) are kept…`、`same doc → null…` |
| 4 | `text + file names go to localStorage; a fresh page … reports the attachments as lost`、`after a refresh the lost attachments are shown … until 知道了`、`lost counts duplicates…` |
| 5 | `openDoc swaps …`（先等交接再保存、换输入框）、`while a send is handing off…`、`handoff is released even when the send fails` |
| 6 | `switched to B while the send is in flight…`、`switched to B before chat.prepare…`、`no switch — the .docx goes to doc A's origin/…` |
| 7 | `sent clears the stored draft…`、`composerSent clears the stored draft…`、`no switch…`、`a failed send keeps the draft…`、`fallback model takes over…`、`clearAll revokes the object URLs…` |
| 8 | `a frozen draft moves its attachments out with a visible note and keeps the text` |

每条规则的变异（删掉 / 撤回该行后上表用例变红）见 `docs/evidence/todo29-mutations.json`；真机记录见 `docs/evidence/todo29-acceptance.md`。

### 引用到对话（#38，只在页面）

来源：用户原话「我想把一个段落选择，然后交给 AI 对话框，这个功能没有。」#38 之前选区工具条只有「换模型重写」。引用不改任何 RPC、工具与稿件文件：引用只拼进发给宿主的那条消息（`chat.prepare` 不带新字段），草稿存在页面 `localStorage`。代码 `src/client/quotes.mjs`（段号、引用条文字、消息拼接、加入规则）+ `src/client/composer.mjs`（草稿里的 `quotes`）+ `src/client/index.mjs` 的 `quoteSelection` / `addQuoteToComposer` / `renderQuotes` / `removeQuote` / `quotesSent` / `sendNow`；用例 `tests/todo38.test.mjs`。

1. **入口**：选区工具条（`data-role=rewrite-bar`，与「换模型重写」同一条、同一套定位）里的第二个按钮「引用到对话」（`data-act=quote-to-chat`）；`mousedown` 时 `preventDefault`，点击前选区不丢。点了先收起工具条。
2. **段号**：选区起点所在的稿纸顶层块在 `paperBlocks()`（剔除 ProseMirror 首个虚拟光标装饰等非正文节点）里的位置，按 `paraOfBlock` 算——标题块 = 0，正文块 = 它之前（含它）的非标题块个数，并用 `paraTarget` 按段号反查必须回到同一块；与 `get_document` 的 `[n]`、修改条、批注同一套口径。所有标题块都是 `para 0`；只在给人 / 给模型看的文字上区分：一级标题（`H1`）写「标题」，二级及以下（`H2`～`H6`）写「小标题」（引用里记 `sub: true`），免得模型把「【引用标题】下一步工作」当成文章总标题。对不上（块不在列表里）提示「这一块对不上段号，没有引用」，不加。
3. **原文**：选区文字去掉首尾空白。**选区跨段时只引用起始那一段在选区里的部分**（从选区起点到该段末尾），并提示「选区跨了几段，只引用了起始的第 n 段；其余段请分别划选引用」；终点落在下一段开头、下一段一个字都没选到（如三击选整段）不算跨段。选「拆成多条」没采用：一次划选多出几条引用，用户不容易看出哪条是哪段，且容易一下子顶满 5 条。
4. **引用条**：输入区里、附件条上方的独立一层（`data-role=quotes`，样式沿用 `gd-chip`），每条一个 chip：「第 n 段 · 原文前 20 字…」（不足 20 字不加省略号；一级标题写「标题 · …」，小标题写「小标题 · …」），悬停看全文，× 移除（`data-act=remove-quote`）。引用**不进** `state.attachments`，附件的上传、`attachRefusal`、`clearAttachments` 都不碰它。发送时引用已拷贝锁定，运行中移除不影响这一轮，所以 × 不随运行禁用。
5. **加入规则**（`addQuote`）：每篇稿最多 5 条（`QUOTES_MAX`），第 6 条不加并提示「最多引用 5 段：先移除一条再引用」；同一段同一原文已在引用里的不重复加（提示）；原文为空不加。加进后焦点回到输入框、光标放在末尾。
6. **发送**：`sendNow` 开头与稿件 id、附件一起锁定一份引用拷贝。发出的消息 = 每条引用一行「【引用第 n 段】原文」（一级标题为「【引用标题】原文」，小标题为「【引用小标题】原文」）、按加入顺序，空一行，再接输入框里的要求；**只有引用、输入框为空也能发**（只发引用行）。对话里的用户气泡、`chat.prepare` 的检索词 `query` 用的是这整条。预设指令（起草、核实等按钮发出的 `send(preset)`）不带引用、也不清引用。
7. **清空时机**：这一轮被宿主受理（正常发出或备用模型接手）后，若仍在发起那篇稿，从它的引用里去掉本轮发出的那几条（发送途中新加的留着），再按 #29 `composerSent` 清该稿存着的草稿；已切到别的稿时只清发起那篇存着的草稿，当前稿的引用不动。**没发出去（`connect` 返回 null、`run` 抛错、模型未选等）一条都不清**，引用条与草稿原样留着，可直接重发。
8. **按稿隔离、刷新后仍在**：引用是纯文本，存进 #29 的草稿表（`localStorage` 键 `gongwen-desk:composer`，该稿条目的可选 `quotes: [{para, text, sub?}]`（`sub: true` 只出现在 `para 0` 的小标题引用上），最多 5 条，没有引用时不写这个键）；加 / 删引用、打字、切走时记。切稿 A→B：A 的引用记在 A 名下，B 显示 B 自己的（没有就为空），A 的引用不会出现在 B 的引用条、也不会被 B 发出；切回 A、刷新页面后 A 的引用都还在。只有引用、没有文字与附件也算一份草稿。
9. **不干扰换模型重写**：「换模型重写」照旧走 `startRewrite()`，不读、不清引用；有引用时照样能划选重写。

| 规则 | 用例（`tests/todo38.test.mjs`） |
| --- | --- |
| 1 | `用例8：工具条两个按钮…`、`用例1：选中一段…` |
| 2 | `用例2：段号——选中第 3 段得「第 3 段」…`、`paraOfBlock — heading = 0…`、`小标题写「小标题」、一级标题写「标题」…`、`跨段且起点在小标题…`、`选区起点落在非正文块（虚拟光标装饰）上…` |
| 3 | `选区跨段：只引用起始那一段…`、`用例1` |
| 4 | `用例1`、`chip text = 「第 n 段 · 前 20 字…」…`、`用例7`（× 移除）、`用例8`（引用条在附件条之上） |
| 5 | `用例7：最多 5 条，第 6 条被拒并提示…`、`addQuote — trims, rejects empty / duplicate / the 6th…`、`用例1`（焦点） |
| 6 | `用例3：发送时 run 的 input 以「【引用第 n 段】原文」开头…`、`用例4：只有引用、没有文字也能发送…`、`composeQuoted…`、`预设指令（preset）发送不带、也不清引用`、`引用 + 附件一起发…` |
| 7 | `用例5：发送成功清空引用…；connect 返回 null 或 run 抛错时引用保留`、`用例5b：发送途中又加了一条引用…`、`用例5c：发送时锁定的是引用的拷贝…`、`用例6b：A 发送途中切到 B…`、`主模型报错、备用模型接手（retried）＝已发出：引用清空` |
| 8 | `用例6：切稿隔离…`、`quotes are recorded per doc, survive a refresh…`、`parseQuotes keeps only…`、`点「知道了」（丢失附件提示）重记草稿时引用不丢` |
| 9 | `用例8`（`startRewrite` 不读写引用；真机 S4：有引用时打开换模型重写，引用条与草稿不变） |

每条规则的变异（删掉 / 撤回该行后上表用例变红）见 `docs/evidence/todo38-mutations.json`；真机记录见 `docs/evidence/todo38-acceptance.md`。

### 切稿（#34）

来源：用户真机「我再打开别的文档，会到之前的文档，会话状态直接中断」。根因有两条，互相独立（真机复现与时序见 `docs/evidence/todo34-acceptance.md`）：

- **跳回旧稿＝迟到的异步结果把页面画回旧稿**。`openDoc` 一开头就把 `state.id` 换成目标稿（左栏高亮随之换），稿件内容要等 `doc.get` 回来才画；中间没有「这还是不是最后一次打开」的判断。先点的那篇的 `doc.get`（或稿纸、角色、会话历史）晚回，就把 `state.doc`、稿纸、标题、对话栏引用卡全部画成它——左栏高亮是 B、其余三处是 A。同类迟到路径还有：一轮结束后 `refreshAfterRun` 重读当前稿（一轮刚结束就切稿必现）、「开核实」与「归档」等宿主回来后再 `openDoc(原稿)`、`save` 回来写 `state.doc`、`loadRole` 回来套用角色。`doc.updated` 消息只刷新左栏（`loadListSoon`），不会重开稿件。
- **会话中断＝切稿一律重建对话栏**。切到 B 时关掉 A 的会话订阅；切回 A 时 `openChat` 清空对话栏、`setRunning(false)`、按宿主历史重画：A 这一轮还在跑的话，页面显示「没在跑」，切走期间的增量丢了，切回后的气泡只从切回那一刻接着画（回复缺开头），一轮结束时也不补全。宿主会话本身（`meta.session_id`）一直没变。

规则（实现 `src/client/index.mjs` 的 `openDoc` / `renderPaper` / `openChat` / `connect` / `parkChat` / `parkedEvent` / `onEvent` / `refreshAfterRun` / `save` / `loadRole` / `startVerify` / `archiveDoc`，与 `src/client/chatcache.mjs` 的 `ChatCache`；用例 `tests/todo34.test.mjs`）：

1. **最后一次打开胜出**：每次 `openDoc` 记一个递增序号（`state.openSeq`）；交接等待、换稿前保存、`doc.get`、建稿纸、解析角色、画对话栏这六个 `await` 回来先查序号，已不是最后一次打开就整段丢弃，不碰任何界面状态（不设 `state.doc`、不画标题 / 稿纸 / 对话栏、不套角色、不连会话）。`keepChat` 只对「对话栏里正画着的这篇」（`state.chatDoc === id`）生效，换到别的稿一律按换稿处理。
2. **其余迟到路径同样丢弃**：建稿纸期间换了稿，晚到的那张稿纸销毁、不挂到 `state.paper`（否则保存会把旧稿正文写进新稿）；`refreshAfterRun` 读回来时稿件或序号变了就丢弃；`loadRole` 解析回来稿件变了就不套用；`save` 存的是稿纸所属那篇（`state.doc.meta.id`），回来时已换稿就只写回原稿对象；「开核实」「归档」等宿主回来时已切到别的稿，就不再打开原稿（核实照常在后台跑；归档也不把左栏切到「归档」视图；切视图本身要等取归档稿，等完再判一次，这期间切走了也不重开原稿）。读稿、建稿纸迟到且失败时同样不报错（用户已在别的稿上）。`connect` 因对话栏重画而作废时返回 `null`，发送据此报「这一轮没有发出，请重发」（《已知限制》31）。`openChat` 的探测、连接、拉历史三步回来已换稿（`state.chatSeq` 变了或 `state.id` 变了）就停手，`connect` 连上时已换稿就关掉这条订阅、不挂到 `state.live`。
3. **切走即停放，切回整段取回**：`openDoc` 换稿时（改 `state.id` 之前）把对话栏停放到原稿名下（`parkChat`）：DOM 节点、流式气泡、运行中与否、进行中这一轮的 `pending`，键为（稿件 id, Agent, 宿主会话 id）。对话栏随即清空、运行态复位（目标稿读回来之前不显示原稿的消息与「停止」）。切回同一篇、同一 Agent、同一宿主会话时取回原节点，不重建、不重拉历史；键对不上（换了 Agent、会话被删后新建）就不取，按新会话重画，同稿其余停放条目作废，作废条目上还开着的订阅一并关掉（否则旧会话的增量按稿件路由会画进新会话的对话栏）。历史还没拉完（且没在跑）就切走的不停放，切回时照常重拉。
4. **还在跑的一轮不断**：停放时这一轮还在跑，就不关它的订阅；之后收到的事件（`message.delta` / `tool.*` / `run.*` / `abort.*`）画进停放的节点（`parkedEvent`；`tool.started` 计入停放的 `pending.tools`，切回后空输出不会被误判为空回复；`run.failed` 画「运行失败」；`run.started` 只记在停放条目上），不碰当前对话栏与按钮；一轮结束就关订阅。切回时还在跑：直接接上原订阅、显示运行中，后续增量续在同一个气泡里；已跑完：显示完整回复，再重连一次会话（`sessions.connect`）。事件按「对话栏里画的是哪篇」（`state.chatDoc`）路由，不按 `state.id`。后台跑的这一轮主模型失败不自动改用备用模型（见《已知限制》28）。
5. **停放有上限、随页面释放**：最多停放 8 篇（`CHAT_CACHE_LIMIT`），超出时挤掉最早停放的并关它的订阅；页面卸载时关掉全部停放订阅。停放只在页面内存里，刷新后照旧按宿主历史重画。

| 规则 | 用例（`tests/todo34.test.mjs`） |
| --- | --- |
| 1 | `A 的 doc.get 慢、先点 A 再点 B…`、`连点 A→B→C…`、`带 keepChat 的迟到调用指向别的稿时按换稿处理…`、`页面接线：openDoc 每个 await 后查序号…` |
| 2 | `稿纸建到一半换稿…`、`A 的稿纸晚到且加载失败…`、`A 的 doc.get 晚回且失败…`、`一轮结束刷新稿件（refreshAfterRun）期间切到 B…`、`A 的对话栏画到「探测会话 / 连会话 / 拉历史」时切到 B…`（三条）、`保存途中换了稿…`、`loadRole 解析期间换了稿…`、`开核实 / 归档等待期间切到别的稿…`、`归档等待期间切到别的稿 → 不打开原稿、左栏也不跳到「归档」视图…` |
| 3 | `A 有对话历史 → 切 B → 切回 A…`、`切走后等目标稿读回来的这段时间…`（含 `pending` 随停放走）、`切回时换了 Agent / 会话…`、`切回时该稿已换了宿主会话…`、`A 还在跑时切到 B，换了 Agent / 会话 id 变了后切回 A → 作废的停放条目关掉旧订阅…`（两条）、`ChatCache：…` |
| 4 | `A 流到一半切 B，后台跑完再切回 A…`、`A 还在跑时切回 A…`、`A 后台跑的这一轮调了工具 → pending.tools 计上了…`、`A 后台这一轮失败…`、`A 后台收到 run.started…` |
| 5 | `ChatCache：…超上限挤掉最早停放的`、`页面接线：…卸载时关停放订阅` |

每条规则的变异见 `docs/evidence/todo34-mutations.json`（`tests_not_killed_by_any_mutation` 为空）；真机记录见 `docs/evidence/todo34-acceptance.md`。

### 运行态与思考框（#35）

来源：用户真机「我在对话框发送消息后运行中没有正在运行状态和思考框折叠，对进度了解是黑箱」；用户对思考框的既有要求「思考内容正文里不出现，但要有默认折叠、可展开查看的思考框——目的是让用户有控制感；展开状态不许被流式更新自动改回」。#35 之前 `setRunning` 只禁用按钮、显隐停止键，`onEvent` 不处理任何思考事件，工具调用只画一行「调用 xxx」。

**宿主会话通道实际推给插件的事件**（隔离宿主真机抓取，`docs/evidence/todo35_events.py` → `docs/evidence/todo35-log-events.json`，内置 Ekko · qwen4-max 与 ark-code-latest 各一轮「先 get_document 再一句话回答」）：

| 事件 | 字段（实测） | 本卡怎么用 |
| --- | --- | --- |
| `run.started` | `run_id`、`model`、`provider`、`queue_length`、`autonomous` | 运行态「思考中…」；清掉上一条结束标记（备用模型重试） |
| `reasoning.delta` | `delta`、`run_id` | **思考内容增量**：画进折叠的思考块 |
| `tool.started` | `name`/`tool`（如 `gongwen-desk__get_udocument`）、`tool_call_id`、`arguments`、`preview` | 运行态「调用工具：<名>」；画工具条目 |
| `tool.completed` | `name`/`tool`、`tool_call_id`、`output`（工具返回的全文）、`preview`、`duration`（秒） | 工具条目变 ✓（工具自己报错则 ✗「未成功」）；运行态回到「思考中…」 |
| `message.delta` | `delta`、`run_id` | 运行态「生成中…」（正文气泡照旧） |
| `run.completed` | `output`、`usage`、`run_usage`、`contextTokens` 等 | 运行态「已完成」后隐藏 |
| `usage.updated`、`context.estimated`、`context.updated`、`session.activity`、`session.workspace.updated`、`transport.connected`、`resumed` | 见日志 | 不用（token 用量展示是本卡非目标） |

两轮都没出现 `tool.failed`（插件工具返回 `ok:false` 时宿主怎么发未实测，见下条规则 4 的兜底）；点停止仍是 `abort.started → abort.completed`（#21）。Hermes / dsh 下是否发 `reasoning.delta` 未实测（《已知限制》38）。

规则（实现 `src/client/runstatus.mjs` 的 `RunStatus` / `RunTrace` / `toolSummary`，`src/client/index.mjs` 的 `setRunning` / `onEvent` / `parkChat` / `parkedEvent` / `openChat` / 卸载函数；用例 `tests/todo35.test.mjs`）：

1. **运行态条**：对话区与输入区之间一条运行态条（`[data-role=run-status]`），不靠动效也能读到文字；其中只有阶段文字（`[data-role=run-phase]`）是 `role="status"`、`aria-live="polite"` 的播报区，每秒刷新的秒数（`[data-role=run-secs]`）在播报区外，读屏只在阶段变化时播报。点发送后 `setRunning(true)`（在 `chat.prepare` 之前）即出现「思考中… · 已用 0 秒」，此后每秒刷新整数秒（向下取整）；阶段随事件切换：`reasoning.delta` / `run.started` / `tool.completed` →「思考中…」，`tool.started` →「调用工具：<工具名>」，`message.delta` →「生成中…」。条上带一个「停止」（与输入区停止键同一动作）。`setRunning(false)` 时停表并按最后一个结束事件显示「已完成 / 运行失败 / 已停止」（没收到结束事件的，如发送报错，显示「已结束」）与「用时 N 秒」，隐藏条上的「停止」，成功 800 毫秒后隐藏（<1 秒），失败 3 秒、停止 2 秒后隐藏；期间又开一轮就取消隐藏、另起计时。主模型失败改用备用模型时不收尾（`run.failed` 后没调 `setRunning(false)`），备用的 `run.started` 清掉「失败」标记，按备用这一轮的结果收尾。主模型**空回复**转备用时，`onEvent` 在调 `tryFallback('空回复')` 之前先清掉主模型那条 `run.completed` 记下的「已完成」标记：备用在受理前就失败（`resolveApiMode` / `chat.prepare` 抛错，`tryFallback` 的 `catch` 直接 `setRunning(false)`，不会有 `run.*` 事件）时显示「已结束」，不显示绿色「已完成」（只加这一句，`tryFallback` 的控制流不变）。已收尾的一轮不再接事件，下一轮另起记录。
2. **思考框**：`reasoning.delta` 画成对话里的折叠块（`.gd-think`：标题按钮 `[data-act=think-toggle]` + 正文 `[data-role=think-body]`），**默认收起**（只占一行，正文 `hidden`），标题流式时「思考中 · N 秒」、收尾后「思考过程 · N 秒」（不到 1 秒写「不到 1 秒」）。展开与否只在用户点标题时改（记在块自己的 `open` 上，`aria-expanded` 跟随）；流式追加、每秒刷新、正文开始流、这一轮结束都只改正文与标题秒数，**不改 `open`**。工具开始、正文开始流、一轮结束时这一段思考收尾；之后再来 `reasoning.delta` 另起一块（按事件先后排在工具条目之后），新块沿用本轮用户最后一次的展开选择，新一轮默认收起。思考文字用 `textContent` 写进思考块，**不进助手气泡、不进 `state.bubble.dataset.raw`**；宿主没发 `reasoning.delta` 就不画框。思考块与气泡一样只在页面内存，刷新 / 重开后按宿主历史重画时不显示思考（《已知限制》37）。
3. **计时器不泄漏**：一轮结束（`setRunning(false)`）停表；切稿时 `parkChat` 先 `take()` 取走这一轮的记录（停表、立即隐藏条），还在跑的随停放条目走（`entry.trace`），后台收到的思考增量、工具条目记进停放的记录与节点（`parkedEvent`）；切回同一会话且仍在跑时 `put()` 接上，计时从原开始时刻接着算；页面卸载时 `dispose()` 清掉计时与隐藏定时。
4. **工具条目**（**现行显示已精简**，用户原话「就显示工具名称，以及让用户知道没有中断就可以了」：一行只有状态图标 + 名称——进行中是 CSS 转圈、名称带流光，完成 ✓，没成功 ✗ 加「未成功」；结果摘要、原始工具名、参数、耗时都不上屏，失败原因只进悬停 `title`。`tool.completed` 的输出是 `{"error": …}` 也算没成功（`outputFailed`）。Hermes 包在 `tool_call` 里的调用按 `arguments.calls[].name` 显示里面那个工具（`toolNameOf`，包了不同工具时显示「调用工具」）。新条目、思考块、运行态条淡入，`prefers-reduced-motion` 下全部停掉。本条余下的「结果摘要 · 耗时」「中文名（工具名）」是 #35 当时的显示。）`tool.started` 把原来的「调用 xxx」行换成「⋯ 调用 中文名（工具名）」（`get_document` 读取稿件、`propose_changes` 提交修改、`search_local` 检索本地资料、`submit_review` 提交核实清单），`tool.completed` 按 `tool_call_id`（没有就按最近一条同名）找到这一行，改成「✓ 中文名（工具名）」下一行「结果摘要 · 耗时」：`get_document` 写「已读取 N 段，待处理修改 M 条」，其余取工具返回文字的首行（去掉句末句号，超过 80 字截断加「…」），悬停看前 600 字原文。返回文字以拒绝标记【…未提交】开头（`REFUSAL_MARK`）的记为失败、整行标红（`✗`）；`tool.failed` 标在原行上并写「失败：<原因>」，找不到原行时照旧另画一行红字。紧挨着的同名调用（中间没有别的节点）合并成一行「×N」，这一行里有过一次失败就保持红色；合并只影响显示，`pending.tools` 照旧每次 +1，`state.bubble` 照旧置空（#21 空回复判定不变）。没在跑（没有当前一轮，或这一轮已收尾）时收到的 `tool.started` 照旧画纯文字行。
5. **不改的语义**：`onEvent` 对 `pending` / `tryFallback` / `afterRun` 的处理与 #34 的路由不变；运行态条的调用都挂在 `state.status?.` 上，切片测试里没有 `state.status` 时整段短路。

| 规则 | 用例（`tests/todo35.test.mjs`） |
| --- | --- |
| 1 | `运行态：发送即出现「思考中」…`、`运行态：调用工具时显示「调用工具：<名>」…`、`运行态：运行态条上的「停止」…`、`运行态：主模型失败改用备用模型时不收尾…`、`运行态：没收到结束事件（如发送报错）收尾为「已结束」…`、`运行态：空回复改用备用模型后…写「已结束」…`、`运行态：空回复转备用模型、备用在受理前就失败…不显示绿色「已完成」`、`运行态：主模型报错转备用，备用受理后没收到结束事件就收尾…`、`RunTrace：已收尾的一轮不再接事件…`、`布局：运行态条在对话区与输入区之间，只有阶段文字是 role=status 播报区…`、`runstatus：phaseText / endKind / toolSummary / secsText` |
| 2 | `思考块：默认收起；点开后后续 reasoning.delta / message.delta 都不把它收回去；思考不进助手气泡`、`思考块：标题流式时「思考中 · N 秒」…`、`思考块：正文开始流（message.delta）即收尾…`、`思考块：宿主没发 reasoning.delta 时不画空框` |
| 3 | `计时器：结束、切稿（停放）、页面卸载都清掉 interval`、`停放：后台这一轮的思考增量进停放的节点…` |
| 4 | `工具条目：tool.started 画…，tool.completed 补结果摘要与耗时`、`工具条目：同名紧挨着连续调用合并成一行 ×N…`、`工具条目：没在跑（无当前一轮、或这一轮已收尾）时退回旧的纯文字行`、`工具条目：按 tool_call_id 认行；同名但中间隔了别的节点不合并`、`停放：后台这一轮的思考增量进停放的节点…`（后台工具条目）、`runstatus：…toolSummary…` |
| 5 | `tests/roles-ui.test.mjs`、`tests/todo34.test.mjs` 原有用例全部照旧通过 |

每条规则的变异见 `docs/evidence/todo35-mutations.json`（`tests_not_killed_by_any_mutation` 为空）；真机记录见 `docs/evidence/todo35-acceptance.md`。

## 宿主会话（#14）

写作台的对话借用宿主单聊会话，但这些会话不该出现在用户的 Studio 会话列表里。

- **新建即归档**：`chat.prepare` 新建会话（标题仍为「公文写作台 · <稿名>」，万一露出能认出来）后立刻调用 `sessions.archive(id, true)`（`HOST_API.md` 签名，宿主 `POST /api/studio/sessions/:id/archive`）。归档只是附加动作：失败时记 `ctx.log.warn`、返回 `archived:false`，会话照常可用，不阻断对话。归档不影响 `run`/`connect`/`messages`（宿主自己的后台会话同样是归档态运行；#14 真宿主实测见 docs/evidence/todo14-verification.md）。在 Studio「已归档」视图里能看到这些会话，属预期。
- **旧绑定补归档**：`chat.prepare` 遇到已有绑定时先 `sessions.get` 探测：会话在且未归档 → 补归档一次；已归档 → 不重复调用。
- **失效自愈**：探测得到 HTTP 404（用户在 Studio 删了该会话）时，`doc.get` 与 `chat.prepare` 都会先把 `meta.yaml` 的 `session_id` 清空并提交「解绑失效会话：<标题>（<旧 ID>）」（`DraftRepo.unbindSession`，只在仍绑定该旧 ID 时清空）。页面打开稿件时拿到空 `session_id`，对话栏从空白开始，不再去连失效会话（#14 之前顶部报「Session is unavailable in this plugin context」）；下一次发送时 `chat.prepare` 新建并归档，返回 `created:true`，页面据此改用新 ID（页面若仍拿着旧 ID 直接发送，`chat.prepare` 自己完成替换并在 `replaced_session_id` 里给出旧 ID）。404 以外的探测失败（宿主忙、权限等）一律不动绑定，只记日志。
- **存量清理**：`node scripts/archive-sessions.mjs [--root <稿件库>] [--base http://127.0.0.1:8648] [--profile default] [--dry-run]`。只读各稿 `meta.yaml`（`DraftRepo.boundSessions`，不初始化、不写稿件库），对每个绑定会话调宿主 `POST /api/studio/sessions/:id/archive`；每条一行，最后打印「归档 N 条 / 跳过 M 条」，跳过 = 宿主返回 404（会话已不存在），其他失败另计「失败 K 条」、退出码 1。令牌取环境变量 `GONGWEN_HOST_TOKEN`，未设时读 `~/.hermes-web-ui/profiles/<Profile>/.model-run-token`，只在进程内使用、不打印。不删除、不修改任何稿件文件；失效绑定留给上面的自愈处理。
- **#15 执行 Agent**：每个 Agent 的会话都按上面处理——新建即归档（Hermes/dsh 会话同样调 `sessions.archive`）；`chat.prepare` 探测、补归档、自愈的是**所选 Agent** 的会话（`agent_sessions[agent]`）；`doc.get` 仍只探测当前绑定会话（`session_id`），免得每次读稿多打几次宿主；`unbindSession` 同时把失效 ID 从 `agent_sessions` 去掉。切到某个会话已被删的非当前 Agent 时，页面打开某 Agent 的对话时先 `sessions.get` 探测一次（打开稿件之后才被删的当前绑定会话也覆盖），宿主回 404 `Session not found` 就不再去连、不报「读取对话历史失败」，对话栏改为提示「「<Agent>」在本稿的原会话已在 Studio 被删除；下一次发送会新建一条」，下一次发送由 `chat.prepare` 重建。存量脚本只看 `session_id`：#15 起新增的 Hermes/dsh 会话都是新建即归档，不需要存量处理。

## MCP 工具

插件清单 `mcp.name = gongwen-desk`，工具由宿主经该独立 MCP 服务暴露。

**注册名与模型看到的名字不同（#42）**：下面四个是注册名（`contracts/plugin.json`、页面映射、调用方都依赖，不改）。宿主给模型的名字**把 `_` 编码成 `_u`**，并加前缀：内置 Ekko 为 `gongwen-desk__get_udocument`，Hermes 为 `mcp__gongwen_desk__gongwen_desk__get_udocument`（#42 隔离宿主 `hermes mcp test gongwen-desk` 与模型自列的工具名，`docs/evidence/todo42-mcp-test.txt`、`todo42-log-before.json`）。所以运行指令里**不写死原名**，一律按「功能 + 名字片段 + 原名与编码名」引用（见「运行指令」第 0 条）；页面显示仍还原成原名（`src/client/format.mjs` 的 `toolLabel`）。

- `get_document`（只读）：带 `[n]` 段号的正文、阶段、`body_hash`、待处理条数。
- `propose_changes`：按阶段判权限 → 校验 `base_hash`（不符 `stale_base`）→ 校验全部片段可定位 → 写 `changes/NNN.yaml` 并提交 → 发 `changes.added`。不改正文。
- `submit_review`（#25）：只在核实阶段、由本稿独立核实会话调用，写一份核实清单 `review/NNN.yaml` 并发 `review.updated`；不改正文。见「核实与润色」。
- `search_local`（只读）：在所有 `draft.md` 中按子串查找，返回片段与稿件 ID（只查稿件仓库）。#24 起本地文件库与MCP 知识库的检索在起草前由后端完成、拼进上下文包「资料」块，助手不能自行再查这两处（本期不新增工具）。
- 会话绑定：调用身份带 `sessionId` 且本稿已绑定其他会话时返回 `session_mismatch`；身份不带会话 ID 时不拦截（宿主是否传入见第 0 期 V2 记录）。#15 起「已绑定会话」= 当前所选执行 Agent 的会话（`chat.prepare` 切换），所以同一时刻只有一个 Agent 的会话能调工具。
- #15 实测：Hermes 经插件 MCP 服务调用工具（模型看到的名字是 `mcp__gongwen_desk__gongwen_desk__get_udocument` 等，`_` 编码成 `_u`；#42 更正，早先这里误写成 `…__get_document`），宿主给的调用身份只有 `{surface:'ui'}`、**没有 `sessionId`**，上面的绑定校验对 Hermes 放行（与下一条已知缺口同一原因）；内置 Ekko 的调用身份带 `sessionId` 与 `runtime:'ekko-agent'`。
- 已知缺口（如实记录，第 1 期不改逻辑）：宿主从页面一路发起的调用（`surface=ui`）拿不到 `sessionId`，上面的绑定校验对它**直接放行**；页面 RPC（`doc.save`、`change.decide` 等）本身也不做会话校验。本插件按单人单机使用设计，第 1 期接受这一点。**TODO（第 2 期）**：`chat.prepare` 为「稿 ID + 会话 ID」签发一次性令牌，助手工具调用必须带回令牌，缺令牌或令牌不符即拒绝，不再依赖宿主是否传 `sessionId`。
- 已知缺口：**助手的工具范围只靠提示词约束，不是硬隔离。** 宿主运行接口 `POST /api/studio/chat-run/runs`（Ekko Studio 0.8.32 OpenAPI「Chat Run」；SDK `docs/HOST_API.md` 列出的 run 选项也只有 agent_id/mode/provider/model/reasoning_effort/workspace/instructions 等）的字段是 input/session_id/profile/provider/model/model_groups/source/instructions/workspace/reasoning_effort/agent_id/mode/apiMode/timeout_ms/wait/include_events 等，**没有按次限定或屏蔽工具的字段**。宿主注入的 `list_session_tasks`、`update_session_tasks`、`update_plan` 等工具在写作台会话里仍然可见（#6 实测 run 估算 toolCount=75），插件只能靠运行指令第 7 条（见「运行指令」）要求模型不用——**模型仍可能违反**。#6 用 qwen4-max 跑 2 次未再调用，样本小，不代表保证。宿主日后提供按次工具白名单时，应改为白名单。
- 失败一律 `ok:false` + `error` 代码，不返回假成功。`data.caller` 回显宿主给出的调用身份字段（sessionId/runId/runtime/surface），便于核对。

## 运行指令（`chatInstructions`）

`chat.prepare` 返回、页面随每次 `run` 传给宿主的 `instructions`：本稿 ID/标题/阶段/起稿要求（另起的新稿改为一句「以定稿 <id> 为底另起」），加 9 条规则（第 0 条认工具 → 读稿 → 改动只能走提修改工具 → 不输出整篇 → 错误处理 → 检索工具 → 段号口径 → 工具范围 → 附件）；起草角色（阶段 new / draft，`roleForStage` 为 `draft`）再加第 9 条起草格式（#28）。

- **认工具（第 0 条，#42）**：宿主显示的工具名可能带前缀、`_` 可能被编码成 `_u`（`get_document` 显示为 `get_udocument`，完整名可能是 `gongwen-desk__get_udocument` 或 `mcp__gongwen_desk__gongwen_desk__get_udocument`）；按 `document`（读稿）/ `changes`（提修改）/ `local`（检索）片段认工具，**不要因为找不到一字不差的名字就认为工具缺失**；确实一个都对不上时只对用户说一句「本轮没拿到写作台工具：写作台会改用无工具模式，请点「用无工具模式重发本轮」；原因见设置页「Hermes 运行时」」（#44 改：#43 实测同一执行进程里重发照样没有工具，旧话术「请再发一次」是错的指引；#55 改：内置 Ekko 已卸载，「等宿主重启 Hermes 执行进程」也被 #56 证伪——宿主 MCP 模块缺文件时重启救不回来，所以只说写作台接下来做什么与去哪看原因），不给用户布置任何排查步骤（不提检查连接、重启服务、改配置；可执行的自查路径只在设置页「Hermes 运行时」里给）。其余各条引用工具时一律写「功能 + 片段 + 原名与编码名」三件套，如「读稿工具（名字含 `document`，如 `get_document` 或 `get_udocument`）」，由 `src/server/toolnames.mjs` 的 `toolRef` / `toolNameRule` 生成；`TOOL_NAMES` 仍是注册名，不直接拼进指令。核实会话指令（`verifyInstructions`）、上下文包的检索工具说明、核实提示词 `VERIFY_PROMPT` 同一口径。用例 `tests/todo42.test.mjs` 对起草 / 冻结 / 归档 / 核实阶段 / 润色 / 新建 / 只读角色 / `verify.start` / `chat.prepare` 各分支断言：原名与编码名都在、去掉三件套与总则后不剩裸原名、无推卸话术。
  - 原因与实测（`docs/evidence/todo42-acceptance.md`）：工具正常注册时，旧指令下 qwen4-max 与 ark-code-latest 都自己认出了编码名并读到稿（强模型模糊匹配，弱模型不保证）；用户那次「找不到工具」更可能是 Hermes 启动时插件工具发现超时、写作台工具根本没注册（《已知限制》44），那种情况下改指令只能让模型说那一句兜底而不是让用户去查连接；页面据此给「用无工具模式重发本轮」（见下条）。
  - **没拿到工具的一轮（#44 追加，#55 改出口）**：页面在 `run.completed` 时判两条同时成立——这一轮 `tool.started` 里没有名字含 `document` / `changes` / `local` 的（`isDeskTool`，片段取自 `TOOL_ROLES`；Hermes 的编码名 `mcp__gongwen_desk__gongwen_desk__get_udocument` 也算），且回复（流式文字或 `output`）里有兜底话术开头「本轮没拿到写作台工具」（`TOOL_MISSING_MARK`）；#55 起**任何执行 Agent 都判**（原先内置 Ekko 下不判的豁免随它卸载）。成立就把本稿的该 Agent 标记为无工具（见「无工具模式」），在对话里画一条错误提示（`gd-refusal`）：「这一轮执行 Agent「Hermes」没拿到写作台工具，在它这里原样重发也拿不到。本稿已改用无工具模式：……」+ 设置页诊断给出的一句原因（`runtimeNote`，见「Hermes 运行时诊断」），挂两个按钮：「用无工具模式重发本轮」（`data-act=missing-notools-resend`，同一个 Agent、同一个 `send()`，重发**这一轮原样**——发起时的文字、附件、引用，不读也不清输入框；标记已过期也先续上，保证这一轮真走无工具模式；认发起时的稿件与 Agent，已换稿 / 换了 Agent / 正在跑 / 交接中都不动、按钮不作废，只用一次）与「查看 Hermes 运行时」（`data-act=open-runtime`，打开设置并滚到那一栏）。**不给「原样重发」**（#43 实测无效），#55 起也**没有任何「切到另一个执行者」的出口**。宿主插件发现超时 / MCP 模块缺失本身插件侧修不了（用户要求「插件兼容上游，不要改上游」）。后台停放着的稿（#34）那一轮没工具时只标记、不给按钮。用例 `tests/todo44.test.mjs` 末段（#55 改写）。

- **错误处理（第 4 条）**：按工具文字开头的 `REFUSAL_MARK` 标记识别（见「工具返回文字只写给人看」）：已定稿 → 不再提修改，告诉用户点「另起新稿」，不提解冻；核实阶段 → 不再提修改，告诉用户切回起草或润色；正文已变化 / 原文对不上 → 重新读稿后重提。并要求模型用一两句自己的话说明，不整段复述工具文字（用户已在工具卡片里看到），不把规则讲给用户。

- **工具范围（第 7 条）**：只用本插件的读稿、提修改、检索三个工具（注册名 `get_document`、`propose_changes`、`search_local`；指令里按第 0 条的三件套写）；宿主注入的会话任务、任务账本、任务计划要求在写作台不适用，点名不调用 `list_session_tasks`、`update_session_tasks`、`update_plan`（`HOST_BOOKKEEPING_TOOLS`），不为本稿建任务、记目标、写计划。原因：#5 验收中模型在写作台会话里调用 `list_session_tasks`，一次还用 `update_session_tasks` 往该会话的任务账本写了一条目标。宿主的 run 选项（`/api/studio/chat-run/runs` 契约：provider/model/instructions/workspace/reasoning_effort 等）**没有按次限定工具的字段**，插件无法在宿主侧关掉这些工具，只能在指令里约束；这是约束而不是硬隔离，模型仍可能违反——若宿主日后提供工具白名单，应改用白名单。
- **附件（第 8 条，#11）**：图片已随消息直接给模型，**不要再调用 `view_image` 或任何图片读取工具**；`file` 块与「附件已存入稿件目录」给出的路径（办公文档读转出的 `.md`）用 `read_file` 读；这是第 7 条唯一的例外，除此之外不读、不改任何文件；提示某文件读不了时照实告诉用户，不设法读原件。禁 `view_image` 的原因：#11 第 2 轮实测模型对已内联的图片又调 `view_image`，宿主以 `Path is outside workspaceRoot` 拒绝，用户看到一张红色「工具失败」卡片；第 3 轮改指令后重跑无此调用。原因：宿主只把 `file` 块的路径交给模型，不内联内容——#11 实测在禁止用工具时 qwen4-max 回答「文本附件的内容没有随消息直接展示给我」，放开后调用 `read_file` 逐字抄出了附件里的暗号。文字常量 `ATTACHMENT_RULE`（`src/server/index.mjs`）。同第 7 条，这是指令约束，不是硬隔离。
- **起草格式（第 9 条，#28）**：只在起草角色的运行指令里（核实、润色、定稿 / 归档都没有）：正文第一行写成一级标题「# 标题」，全文只有这一行用一个 `#`；文中「一、」「（一）」小标题写成 `## 一、……`、`### （一）……`；段落之间空一行（`after` 里两段之间两个换行）。原因：出件取第一个 `#` 为文件标题（`layout.yaml` 文首对应表），#27 真机 qwen4-max 第一次起草把标题写成普通段落，导出校验 FAIL「标题段数：期望 1，实际 0」；两次把全文作为一条追加修改、段落之间只用单换行，接受后整篇算「第 1 段」，之后的修改都定位在第 1 段。文字常量 `DRAFT_FORMAT_RULE`（`src/server/index.mjs`）。同第 7 条，这是指令约束，模型仍可能不照做（导出校验会报出来）。
- **冻结稿**：阶段为 frozen/archived 时，指令开头直接写明「已定稿冻结、没有解冻、要改点「另起新稿」，不要提解冻」，模型不必先撞一次 `stage_forbidden`。

## 无工具模式（#45，插件侧兜底，不改上游）

来源：用户原话「工具拒绝的原因，修改整个插件的逻辑，不要改上游，只有插件兼容上游，哪有上游来兼容插件的」。#43 查明 Hermes 执行进程启动时插件工具发现会超时、同一进程里重发也拿不到工具（《已知限制》44）；#43 建议的「打宿主补丁 / 回退 Hermes 运行时」作废。#45 让插件在**拿不到工具时自己还能读稿、提修改**：正文随运行指令下发，助手把修改写成文本格式，页面解析后交服务端按与工具**同一段闸门**落成修改。不碰 `~/.hermes/**`、宿主安装目录、`bridge_server.py`、`~/.hermes/config.yaml`，不新增依赖。

- **与任务书字面的两处有意偏离**（#45 审查确认）：① 任务书 C.1 写的检测片段是 `document` / `changes` / `local` / `review` 四个，实现复用 #44 的 `isDeskTool`，只认前三个——`review`（交核实清单工具）只在独立的核实会话里用，核实本来就不走无工具模式（被标记时「开核实」直接拒），对话会话里不会出现它，不是漏了（#55 起核实有自己的无工具变体，见「独立核实会话」一节「无工具核实（#55）」）。② 任务书 B.3 写 `by: 'assistant'`，实现走与 `propose_changes` 共用的 `gatedPropose`，`by` 按同一规则记成 `assistant:<模型>`（`chat.prepare` 报过本轮模型时）与条目 `by`，来源另记条目 `via: 'no_tools'`——与工具路径同口径，用量统计按模型分组也不会把无工具的修改归到「未知模型」，不是漏实现。
- **无工具轮不自激**：无工具那一轮的回复若仍是兜底话术，页面走的是无工具分支（`adoptReply`，没有修改块就什么都不做），不再走 #44 的「没拿到工具」判据，标记不清不重设；模式没变，不翻转、不重开会话（用例「无工具轮反复回兜底话术」锁住，变异 I1–I3）。
- **什么时候进入**：只在页面已认定「这个 Agent 在本稿拿不到写作台工具」时。认定条件与 #44 的兜底按钮完全同一个判据（`toolMissingRound`）：一轮 `run.completed` 时，这一轮 `tool.started` 里没有名字含 `document` / `changes` / `local` 的，且回复（流式文字或 `output`）含「本轮没拿到写作台工具」；#55 起任何 Agent 都判。成立就标记（`NoToolsMarks.mark(稿件, Agent)`），对话里那条提示后加一句「本稿已改用无工具模式：之后的每一轮正文随指令下发、修改按文本格式回传。」与宿主侧原因，按钮是「用无工具模式重发本轮」（`data-act=missing-notools-resend`：同一个 Agent、同一个 `send()`，重发这一轮原样并带 `no_tools`；认发起时的稿件与 Agent，换了稿、换了 Agent、正在跑、交接中都不动，按钮只用一次）与「查看 Hermes 运行时」（#55）。调过任何写作台工具的一轮不标记。
- **标记存哪、何时失效**（代码 `src/client/notools.mjs`）：存本机 `localStorage` 一个键 `gongwen-desk:notools`，值是 JSON 对象「`<Agent>\u0001<稿件 ID>` → 标记时刻（毫秒）」；**不写 `meta.yaml`**——「执行进程有没有工具」是宿主此刻的运行状态，不是稿件属性，写进 `meta.yaml` 会给稿件仓库添提交、还会被带到别的机器。按（稿件，Agent）分开记；#55 起**任何 Agent 都可标记**（原先「内置 Ekko 永不标记」的豁免随它卸载；存储里残留的 `ekko` 键照常按键读，页面不会再以 ekko 身份发送，等于闲置）。**切 Agent 不清标记**（切回 Hermes 时它的执行进程多半仍没有工具）。**有效期 30 分钟**（`NO_TOOLS_TTL_MS`）：插件看不到宿主何时重启 Hermes 执行进程，过期后下一轮自动回工具模式试一次，若仍没有工具会再次被认出、重新标记；写标记时顺手清掉过期的。无工具那一轮若真调到了写作台工具（工具回来了），立即清掉本稿该 Agent 的标记。存储坏了按没有标记处理。
- **运行指令**（`chat.prepare` 输入 `no_tools: true`；`context.preview` 同名可选字段让「引用内容」面板与这一轮指令同一份）：开头几行（本稿 ID、标题、阶段、起稿要求、角色、派生、冻结）与工具模式相同（`instructionHead` 共用），随后一句 `NO_TOOLS_LEAD`「本轮宿主没有给你写作台工具，正文已随本指令下发（见文末【正文】）：不要去找工具，不要说你做不到……」，规则改为：1 正文就是文末【正文】（`[n]` 段号、`[标题]` 不计段号）；2 改动写进回复里的 `gongwen-changes` 代码块（下条）；3 不输出整篇、全部修改放进同一个代码块、块外一两句说明；4 段号口径；5 本轮不调写作台工具（读稿、提修改、检索都没有下发，上下文包里的检索工具也用不了），不调宿主会话任务类工具；6 附件规则（同 `ATTACHMENT_RULE`，「第 7 条的唯一例外」改成「第 5 条」）；起草角色另有 7 起草格式。**没有「先调用读稿工具」，也没有兜底话术**。定稿 / 归档稿、核实阶段、只读角色的第 2 条分别改成「不提修改、不要输出代码块」（定稿写明出路是另起新稿）。文末 `【正文】（带段号）` + 与读稿工具同一口径的正文（`text.mjs` 的 `paragraphs`，同 `numbered`）；正文为空时写明「用 quote 为空字符串、para 为 0 的修改在文末追加初稿」。上下文包的「可用检索工具」块本次不带入（面板里显示为未带入）。输出多回 `body_hash`（随指令下发的那份正文的 SHA-256），页面落修改时原样作 `base_hash`。**不传 `no_tools`（或传 `false`）时指令与 #45 之前逐字相同**，输出不带 `body_hash`（用例用 cd07361 的快照逐字比对：`tests/fixtures/todo45-*-golden.json`）。
- **这一轮的用户消息也带上说明与正文**（#45 真机查明）：Hermes 续接会话时**沿用第一轮存下的系统提示**（Hermes `agent/conversation_loop.py` `_restore_or_build_system_prompt`：「Continuing session — reuse the exact system prompt from the previous turn so the Anthropic cache prefix matches」），之后各轮 run 传的 `instructions` 不生效。第 1 次真机运行即栽在这里：`chat.prepare` 已带 `no_tools` 回了含正文的指令，Hermes 仍按第一轮旧规则去 `tool_search` 找工具、又回兜底话术；隔离 Hermes `state.db` 里该会话在用的系统提示（hash `a39fbca7…`）含旧规则 1「先调用写作台的读稿工具」、不含正文（`docs/evidence/todo45-acceptance.md`）。所以 `chat.prepare`（`no_tools`）另回 `no_tools_turn`——无工具说明 + 带段号正文（即角色块，不含上下文包）——页面把它包成「`【写作台无工具说明】`\n…\n`【/写作台无工具说明】`\n\n<用户要求>」放进这一轮用户消息（`wrapNoToolsTurn`，有附件时同样在文字部分）；`instructions` 照样带（首轮或认 `instructions` 的 Agent 用）。对话里只显示用户自己的话；重画对话历史时 `openChat` 按 `NO_TOOLS_TURN_RE` 去掉这段（页面内联的正则与 `notools.mjs` 常量逐字相同，用例锁住）。代价：每个无工具轮次的用户消息多一份正文，会话上下文随之变长（《已知限制》53）。工具模式不包。
- **模式翻转必须换会话（#45 追加）**：上一条的推论——一条 Hermes 会话「生下来」是哪种模式，之后就一直是那种系统提示。若不换会话会留下静默死胡同：首轮就是无工具（系统提示里写着「不要去找工具」、带着当时的正文快照，且没有兜底话术），之后工具回来、标记过期回工具模式，服务端给的正常指令被 Hermes 忽略，模型继续按无工具说明回 `gongwen-changes` 块，而工具模式页面不解析它——修改永远不出现、也没有任何提示。规则：
  - **出生模式**：页面在本机 `localStorage` 键 `gongwen-desk:session-mode` 记「会话 ID → `tools` | `notools`」（`SessionModes`，`src/client/notools.mjs`）；`chat.prepare` 回 `created: true` 时按这一轮的模式记下；没有记录的会话按 `tools`（#45 之前建的会话都是工具模式出生）；最多记 300 条，超出丢最早的。
  - **翻转判据**（`sessionFlip`，在**页面**判，发送前）：该 Agent 在本稿已有会话（`meta.agent_sessions[agent]`），且它的出生模式 ≠ 这一轮的模式（这一轮的模式 = 标记是否有效）。于是「无标记→有标记」「标记被清（无工具那一轮调到了工具）」「标记过期后的第一次工具模式轮」都算翻转；切 Agent 不算（标记按稿件 × Agent 存，Hermes 的会话与出生模式都不动）；#55 起没有「不判」的执行者；没有会话时不判（这一轮新建的会话按这一轮的模式出生）。用户点「重开会话并重发本轮」时强制重开。
  - **翻转时做什么**（在 **`chat.prepare`** 执行）：页面带 `reset_session: true`；服务端把该 Agent 的现有会话 `repo.unbindSession`（提交说明「模式切换重开会话：<标题>（<旧会话 ID>）」），按「没有会话」新建并归档，回 `replaced_session_id`。页面在对话里加一行「本篇在「Hermes」下的会话已重开（无工具模式 → 工具模式）：Hermes 一条会话只认第一轮的运行指令，换模式必须换会话。之前在 Hermes 里的对话不再带给助手（宿主里仍保留）。」（消息 class `session-reset`），不静默清上下文。代价：该 Agent 在本稿此前的对话上下文不再带给模型（《已知限制》54）。
  - **无工具说明里再压一句**：用户消息包装的第一行是「以本条消息里的【正文】为准；此前消息或系统提示里出现过的正文副本已过期，不要引用。」（`NO_TOOLS_TURN_NOTE`）——同一条无工具会话连续多轮时，系统提示里的正文是首轮快照。
  - **兜底信号**：工具模式（这一轮没带 `no_tools`）的回复里若出现了 `gongwen-changes` 块（`parseChangesReply(...).found`，说明助手以为自己在无工具模式），不采用，但在对话里明说「本轮是工具模式，回复里的修改块（gongwen-changes）没有被采用……」；#55 起任何 Agent 都给「重开会话并重发本轮」（`data-act=unadopted-reset`：认发起时的稿件与 Agent，换了稿 / 换了 Agent / 正在跑 / 交接中都不动，只用一次；强制 `reset_session`，重发这一轮原样）。后台停放的那一轮同样在停放的节点里明说（不带按钮）。兜底话术那一轮（#44 判据成立）优先走无工具标记，不重复提示。
  - 出生记录丢了（换浏览器、清浏览器数据）时，无工具出生的会话会被当成工具模式出生，不会自动重开；这时上面的兜底信号会出现，点一下即重开。
- **开头部分的上限（#45 审查退回）**：开头几行里有两处用户内容没有上界——起稿要求（契约允许 20000 字，提纲稿常见）与角色说明（`roleNote` 读出时已截到 2000 字）。无工具分支给它们设上限 `NO_TOOLS_HEAD_LIMITS`：起稿要求 4000 字、角色说明 2000 字，超了截短并注明「…（起稿要求过长，只给了前 4000 字）」。只在无工具分支截（`instructionHead` 的可选参数 `limits`，省略＝不截），工具模式输出逐字不变（golden 快照）。整段拼好仍超 20000（如标题极长）时兜底整体截到上限并在末尾注明「（运行指令超出 20000 字，已截短；宿主 Hermes 的 MCP 恢复后改走工具模式即可读全文）」（#55 改：原话指向已卸载的内置 Ekko）——不靠把正文篇幅夹到 0 来回避。修之前：起稿要求 19000 字的提纲稿一旦标记无工具，`no_tools_turn` 超契约 20000、`chat.prepare` 抛校验错误，30 分钟内每轮都发不出去；修之后同一输入 7208 字、带进全部正文。
- **篇幅**：正文占「`INSTRUCTIONS_MAX`（20000）− 开头与规则 − `NO_TOOLS_PACK_ROOM`（2000，至少留给上下文包）」，放得下就整篇；放不下**按整段截**（`noToolsBody`），只给前 N 段并在标题注明「正文过长只给了前 N 段，后面的段落没有下发，不要对它们提修改；宿主 Hermes 的 MCP 恢复后改走工具模式即可读全文」（#55 改，常量 `NO_TOOLS_FULL_HINT`；`noToolsBody` 挪到 `text.mjs`，`index.mjs` 原名再导出，核实的无工具变体共用）（N 只数正文段，不含标题行）；第一段就放不下时给它的开头若干字并注明。上下文包照 `buildContextPack` 既有顺序挤进剩下的篇幅；整段指令不超过 20000，也不触发最后那道「运行指令超出 20000 字，已截短」的硬切。
- **回传格式（写死在指令里，给模型看）**：围栏代码块，第一行 ` ```gongwen-changes `（标签常量 `CHANGES_FENCE`，`src/server/toolnames.mjs`，服务端指令与页面解析共用），最后一行 ` ``` `；中间一个 JSON 数组，每项 `{"para": 段号, "quote": "要替换的原文", "after": "修改后文本", "reason": "一句话理由"}`（可选 `basis`）；`quote` 逐字照抄【正文】（不带 `[n]` 前缀），在正文里只出现一次；文末追加 `quote` 空、`para` 0；删除 `after` 空；不要输出整篇改写稿。
- **页面解析**（`parseChangesReply`）：无工具那一轮 `run.completed` 后，取回复（有流式文字用流式文字，没有才用 `output`，同一块不算两遍），抽出全部 ` ```gongwen-changes ` 块按顺序合并（容忍块外的解释文字、`\r\n`、标签后空格）。逐条校验形状与上限（与 `proposeChangesInput.items` 同口径：`para` 非负整数；`quote`/`after`/`reason` 是字符串且不超 20000 / 100000 / 2000 字；`basis` 可省、是 ≤500 字的字符串；1–50 条），只把这几个已知字段交出去。**任何一处不合格整块都不交**（不挑着交合格的）。回复里根本没有这个标签＝普通回答，什么都不做；提到了标签却没有成对围栏算格式坏。
- **落库**：新 RPC `change.adopt`（`changeAdoptInput {id, base_hash, items}` → `changeAdoptOutput`）。实现只走 `gatedPropose`——与 `propose_changes` 工具**同一段**代码：角色权限（`role_forbidden`）在这里，阶段（定稿 / 归档 / 核实 → `stage_forbidden`）、`base_hash`（→ `stale_base`）、原文唯一命中（→ `anchor_not_found` / `anchor_ambiguous`，`problems` 逐条）、润色阶段数字专名拦截（记 `blocked`）都在 `repo.propose` 里，**一条不少**；空条目 → `invalid_input`。被拒返回 `ok:false`、`error`、`message`（与工具同一套 `REFUSAL_MARK` 开头文字），什么都不写。成功写一轮 pending 修改（每条 `via: no_tools`；`by` 与工具路径同一规则：`chat.prepare` 报过本轮模型时记 `assistant:<模型>` 与条目 `by`，否则 `assistant`），发 `changes.added`，返回 `round`/`count`/`commit`/`blocked`/`items`（与 `change.list` 同形）与说明。页面在对话里加一条说明「已按无工具模式落成第 N 轮修改……」并重读稿件（#61：当前打开的正是这篇、且它是空白稿——正文为空、阶段 new / draft、本页还没给它自动写过初稿，与 `acceptFirstDraft` 同一判据——时，这一版初稿随后会直接写进稿纸，说明里服务端那句「在修改条上逐条接受或拒绝。正文尚未改变。」改写成「这是空白稿的第一版初稿，直接写进稿纸、不用逐条接受（写不进时照常留在修改条上）……」，`src/client/flow.mjs` `adoptedNote`；停放稿、有正文、已自动写过、服务端换了说法时一律照原话；`tests/todo45.test.mjs`「#61 无工具落成修改」），修改卡、稿纸圆标、接受 / 拒绝与工具路径**完全同一套**（`renderChanges` / `changeCard` / `change.decide`）。
- **失败不静默**：格式坏、`change.adopt` 被拒或报错、这一轮没拿到 `body_hash` 时，对话里加一条错误说明（原因 + 被拒时服务端原文与对不上的条目 +「助手的原文保留在上面的回复里，可点「复制原文」留存；也可点「用无工具模式重发本轮」让助手按最新正文重提。」），挂「复制原文」（`data-act=copy-reply`，写剪贴板，浏览器不允许时提示手工选取）与「用无工具模式重发本轮」（`data-act=adopt-resend`，#55 取代原「切到内置 Ekko 并重发本轮」：同一个 Agent、仍走无工具模式、重发这一轮原样），并 `notify`。助手原文一直在对话里。
- **提示条**：稿纸上方（修改汇总之前）一条常驻提示 `data-role=notools-bar`：「本轮 <Agent> 没有写作台工具，已改用无工具模式：正文随指令下发，修改按文本格式回传。」+ 宿主侧原因（`runtimeNote`，与设置页「Hermes 运行时」同一条结论），右侧「查看 Hermes 运行时」（`data-act=notools-runtime`，#55 取代原「切到内置 Ekko 用工具模式」）。当前所选 Agent 在本稿有有效标记时显示；打开稿件（`renderHeader`）、切 Agent / 重画对话栏（`openChat`）、标记变化（`NoToolsMarks` 的 `onChange`）、运行时诊断回来（`setRuntime`）时重画。
- **后台停放的稿**（#34）：无工具那一轮在后台跑完，照样按发起那篇落库，说明 / 失败画进停放的节点；切回时 `openDoc` 重读稿件带出修改条。
- **落修改期间切稿（#45 审查退回，同 #34 一类）**：前台那一轮 `await change.adopt` 回来时先判对话栏画的还是不是这篇（`(state.chatDoc ?? state.id) === docId`）：是就照常画；不是就画进这篇停放的节点（`state.chats.find(docId)`，`parkedAdd`），连停放记录都没有就不画——**绝不画进别的稿的对话栏**；失败时的通知（`notify`）照发，不静默。重读稿件也只在 `state.id === docId` 时做。
- **核实**：#45 时核实不走无工具模式（被标记时「开核实」直接拒）；#55 起核实有自己的无工具变体——正文随核实指令下发，清单写进回复里的 `gongwen-review` 代码块，页面解析后经 `verify.submit_text` 交给与工具同一个 `submitReview`，见「独立核实会话」一节「无工具核实（#55）」。思考内容、工具卡片等仍缺（《已知限制》50）。对话不解析 `gongwen-changes` 以外的格式。
- **落成修改的入口矩阵**（凡能产生「pending 修改」副作用的入口）：`propose_changes` 工具 → `gatedPropose` → `repo.propose`；`change.adopt` → `gatedPropose` → `repo.propose`；`change.rewrite_with` → 自己的 `rewriteRefusal`（阶段 + 角色）+ `repo.proposeRewrite`（#22，未改）。前两条共用同一段闸门，用例 `tests/todo45.test.mjs` 用例 4a–4f 与润色拦截各一条、工具路径由 `tests/roles.test.mjs` / `tests/server.test.mjs` 守住；变异 A1（`change.adopt` 绕过 `gatedPropose`）、A2、A8、R1–R4 逐一打红。
- 用例 `tests/todo45.test.mjs`（52 条），变异 `docs/evidence/todo45_mutate.py`（结果 `todo45-mutations.json`）。

## 模型与思考等级（页面，#12）

宿主模型选择器（`ctx.ui.selectModel`）只返回 provider/model/apiMode，不带思考等级，所以对话栏在模型标签旁自带一个等级下拉框（`data-act=effort`）。

- **存储**：与模型同存在页面 `localStorage` 键 `gongwen-desk:model`：`{provider, model, apiMode, reasoningEffort?}`。`reasoningEffort` 缺省或不是宿主已知值时视为「默认」；选「默认」时不写该字段。
- **发送**：「默认」时 `live.run` 的选项与改动前完全一样（不带 `reasoning_effort`）；选了等级才加 `reasoning_effort: <值>`。
- **可选项来源**：宿主模型目录 `ctx.host.bots.models.list()`（`/api/studio/person/models`，与宿主主聊天选择器同源），按 provider 找分组，取 `model_meta[model].reasoning_efforts`；`reasoning === false` 时下拉框禁用、按默认运行；目录没列该模型或 meta 为空时用宿主默认阶梯 `low/medium/high/xhigh/max`。实际来源写在控件 `data-source`（`catalog` / `default`）和悬停提示里。未采用的来源（#12 实测）：`agents.models('ekko-agent')` 返回 404（该接口只列 qwen/kimi/codex 等编码 Agent），`models.list()` 的行没有任何等级字段。
- **换模型**：当前等级不在新模型的可选范围内时回到「默认」。
- **文案**：默认/无/最小/低/中/高/超高/Max/Ultra，与宿主一致（`src/client/reasoning.mjs` `EFFORT_LABEL`）。
- **被拒降级**：`live.run` 直接抛错且错误像等级问题（含 reasoning/effort/unsupported/400）时，去掉 `reasoning_effort` 重试一次并提示「已按默认发送」；重试仍失败按原错误路径显示。宿主接受后才以 `run.failed` 事件失败的运行不重试（消息已进会话）。**#12 实测宿主不校验等级**：给 deepseek-flash 发目录里没有的 `ultra`，宿主照常接受并完成运行，没有报错，所以这条降级路径在真宿主上没有被触发过，只由 `tests/reasoning.test.mjs` 覆盖。
- **禁用**：没打开稿、未选模型、运行中时禁用，与发送按钮一致（冻结稿仍可对话，等级也可选）。

## 执行 Agent（页面 + `chat.prepare`，#15；#55 只留 Hermes）

**唯一的执行者是 Hermes**（#55，用户原话「彻底加强由 hermes 执行的能力，卸载 ekkoagent，必须要用成熟的 agent 来写文章」）。对话栏顶部的「执行」下拉（`data-act=agent`）里只有 Hermes；dsh 的接线保留，但 `DSH_TOOLS_VERIFIED=false` 时不进下拉（见下）。内置 Ekko 已从写作台卸载——不是删宿主的运行时，是写作台不再提供它：下拉、默认值、各处「切到内置 Ekko」的出口、无工具标记的豁免都去掉了。**Hermes 拿不到写作台工具时走无工具模式的围栏协议**（起草 / 润色：`gongwen-changes`，见「无工具模式」；核实：`gongwen-review`，见「独立核实会话」一节「无工具核实（#55）」），拿不到的原因在设置页「Hermes 运行时」里看（见「Hermes 运行时诊断」）。代码：`src/client/agents.mjs`（纯函数，`DEFAULT_AGENT='hermes'`）、`src/client/index.mjs`（接线）、`src/server/index.mjs` 的 `chat.prepare` 与 `sessionCreateInput`。

- **为什么一个 Agent 一条会话**：宿主会话的 agent 在 `sessions.create` 时固定，run 的分派按会话来源走（宿主 0.8.32：source 为 builtin_agent/coding_agent 时走编码 Agent，否则走 Hermes bridge）。所以每篇稿每个 Agent 各一条会话，`meta.yaml` 的 `agent_sessions` 记全部，`session_id`/`agent` 记当前绑定的那条（只有它能调工具）。切换 Agent 只改页面显示的历史，下一次发送时 `chat.prepare` 才改绑定。#55 起每条新会话都显式带 agent（`sessionCreateInput` 默认 `hermes`），不再用宿主的隐式默认运行时。
- **两种调用形态**（宿主实测，见 `docs/evidence/agent-verification.md`）：

| Agent | `sessions.create` 输入 | 宿主会话记录 | `live.run` 选项（不含 instructions） | 模型 / 等级来源 |
| --- | --- | --- | --- | --- |
| Hermes（默认、唯一） | `{title, agent:'hermes'}` | source=cli, agent=hermes, agent_mode='' | `{reasoning_effort?}`：只有 instructions 与可选 `reasoning_effort`（`hermesRunOptions`；所选等级在该模型目录里才发，「默认」不发）。**不带** `agent_id`/`coding_agent_id`/`apiMode`/`provider`/`model`：模型走会话级 `sessions.setModel`（#18） | 能力开关 `AGENT_CAPS.hermes` = `{pickModel:true, effort:true, modelRequired:false}`。模型来自宿主「换模型」选择器（`/api/studio/person/models` 的 default profile 组，只取 `{provider, model}`，#55 起不再查接口模式），发送前若与会话记录不同就调 `setModel`；未选时胶囊显示「Hermes 默认」、按 Hermes 自己配置的默认模型运行。核实会话同样在开跑前 `setModel` 到核实角色（或对话栏）的模型（#55，清单 `by` 记的就是真跑的模型）。详见下一节 |
| dsh（未开放） | `{title, agent:'dsh', mode:'global'}` | source=coding_agent, agent=dsh, agent_mode=global | `{agent_id:'dsh', mode:'global', model?:<目录 id>, reasoning_effort?}` | 只用 `ctx.host.agents.models('dsh')`（`/api/studio/agents/dsh/models`）：模型下拉（`data-act=agent-model`）列目录模型，「默认」= `isDefault` 那个；等级只认该模型的 `reasoningEfforts`，目录没列就禁用 |

- **能力开关（`AGENT_CAPS`，`src/client/agents.mjs`）**：模型与思考等级控件按开关驱动，不按 Agent 硬编码显示 / 隐藏。页面切 Agent 时把 `agentCaps(agent)` 存进 `state.agentCaps`（不认识的 Agent 按 Hermes 的开关），以下都只看它：`pickModel`、`effort`、`modelSource`（`host`＝宿主「换模型」选择器，Hermes；`agent`＝Agent 自己的目录下拉，dsh）、`offReason`。`modelRequired` 现在全为 `false`（#55 前只有内置 Ekko 为 `true`），没有「不选模型不能发」的执行者了。
  - **#18 的验证结果**：开关结构保留，只改了取值；但 #13 里「开关打开后 Hermes run 带 `provider/model/apiMode`」的设想经实测不成立（宿主 cli 运行以会话记录的模型为准，除非 `one_shot_model:true`），所以 `agentRunOptions` 的 Hermes 分支改为调 `hermesRunOptions`，模型改走 `setModel`。若将来需要再关，把 `AGENT_CAPS.hermes` 的两个值改回 `false` 并填 `offReason` 即可，控件会照旧置灰并显示原因。
- **哪些 Agent 进下拉**：Hermes 恒在。dsh 要同时满足：`/api/studio/agents` 里有且 `status.installed !== false`；**工具已验证开关** `DSH_TOOLS_VERIFIED` 为 `true`；**并且**运行预检 `GET /api/coding-agents/dsh/session-presets`（经 `ctx.host.request`）成功。存储值是不可用的 Agent 时，页面提示「…，已改用「Hermes」」后切到 Hermes；选 dsh 时发送会先等目录与预检结束；**选 Hermes 时不等**（它恒在下拉里，目录或预检挂住也不能拖住发送）。
- **`DSH_TOOLS_VERIFIED` 当前为 `false`**：dsh 下能否调用写作台工具（`get_document`/`propose_changes`）从未在真宿主验证过（本机 dsh 跑不起来），所以即使将来预检通过，dsh 也不进下拉，悬停提示为「还没在真宿主验证 dsh 下能调用写作台工具，先不开放」；开关为 `false` 时页面也不发预检请求（控制台不再有 422）。在真宿主跑通「读稿 + 提修改 + 接受落盘」并把证据补进 `docs/evidence` 后，才把它改成 `true`。
- **本机现状（2026-12-02）**：dsh 0.2.2-rc.5 来自 DeepSeek Harness 桌面 App（`~/.local/bin/dsh` → `/Applications/DeepSeek Harness.app/…/runtime/cli/bin/dsh`，实际入口在 `app.asar` 的 `dsh-desktop-host`），没有 npm 包 `@deepseek-ai/dsh`，预检 422，dsh 不在下拉里。第一轮实测（预检加入前）真宿主 run 返回 `Unable to locate the installed DSH package`，见 `docs/evidence/agent-log-run1-dsh-failed.json`。装上 npm 版 dsh（或宿主改为认桌面 App）后预检会通过，但还要先完成上一条的工具验证、把开关改成 `true`，dsh 才会出现。
- **附件（#44 改，#55 去掉切换出口）**：附件分两类，判据只有一处——`src/client/attach.mjs` 的 `becomesBlock(file)`，`prepareRunInput` 与拦截共用它：
  - **转成 .md 的**：≤1.4MB（`FALLBACK_MAX_BYTES`）的办公文档（`CONVERT_EXTS`：docx/doc/pdf/xlsx/pptx/rtf/odt）走 `doc.attach` 存进 `origin/` 并转出 `origin/<名>.md`，运行输入是**纯字符串**。任何 Agent 都读得到，**从不拦**。
  - **内容块的**：图片、`.txt`、`.md`、以及超 1.4MB 的办公文档走宿主上传，运行输入是内容块数组。只有 `ATTACH_AGENTS` 里的 Agent 收得到：**Hermes**（#44 在隔离宿主复验：qwen4-max 与 kiro/claude-opus-5.5 都读出图里的「ZQ-8842」，`docs/evidence/todo44-acceptance.md`；读图取决于所选模型有没有视觉能力，《已知限制》48）。dsh 没验证过，不在表里。
  - **拦（现在只剩 dsh）**：不在 `ATTACH_AGENTS` 里的 Agent，只有**会变成内容块**的附件才拦；只带 ≤1.4MB 办公文档时照常发。拦的时候整条不发、什么都不存，文字、附件、引用都留在输入框；对话里画一条错误提示（`gd-msg error gd-refusal`），写明哪几个文件、为什么拦，同文 `notify`（error）。#55 起**不挂任何按钮**（原「切回内置 Ekko 并发送」随内置 Ekko 卸载取消），不写「请把 Agent 切回…」这种让用户自己动手的话。切到 dsh 时输入框里有会被拦的附件，先 `notify`（info）一次原因，末尾写「这些附件发不出去。」。
  - 用例：`tests/todo44.test.mjs`、`tests/agents.test.mjs` 的附件用例。
- **存储与老值兼容（#55）**：`localStorage` 键 `gongwen-desk:agent`（`hermes`/`dsh`）；没有、不认识、或存着已卸载的 `ekko` 时一律读成 Hermes（`savedAgent`）——**只改读出的值，不改写、不清理存储，不弹窗**；之后用户自己切一次 Agent 才会写新值。模型分键：Hermes 为 `gongwen-desk:model:hermes`（`{provider?, model?, reasoningEffort?}`，由 `savedHermesModel` 解析），dsh 为 `gongwen-desk:model:dsh`（`{id?, reasoningEffort?}`）；内置 Ekko 用过的 `gongwen-desk:model` 不再读写，也不删。`modelKey` 不认识的 Agent 按 Hermes 的键。
- **服务端老值兼容（#55）**：`chat.prepare` / `verify.start` / `role.override` 的输入不再接受 `agent: 'ekko'`（契约枚举里去掉，旧页面传来会被校验挡下）；`chat.prepare` 省略 `agent` 即 Hermes。存储类结构（`docMeta.agent`、`agent_sessions.ekko`、清单与修改的 `by.agent`、`roles.yaml` 的读出）继续认 `ekko`：旧稿里的 Ekko 会话 ID 照常读出、保留在 `agent_sessions` 里，但不再续用、不再新绑（`repo.bindSession` 拒绝 ekko）；没有 `agent` 键的旧稿有 `session_id` 时读作 `ekko`，连会话都没有的稿读作 `hermes`。`roles.yaml` / 文体预设 / 本稿覆盖里写着 `ekko` 或 `ekko-agent` 的，**读出时按 Hermes 运行并在 problems 里明说**（「「核实」的 Agent 写的是 ekko：内置 Ekko 已从写作台卸载，本次按 Hermes 运行；全局 roles.yaml没有改动，到设置页「模型分工」保存一次即写成 hermes」），**不静默改用户的文件**；设置页保存时若行里仍是 ekko，整批拒绝（同一句说明）。出厂 `roles.yaml` 的默认 Agent 与注释都改成 `hermes`。
- **运行中**：Agent、dsh 模型、换模型都禁用，与发送按钮一致。
- **事件**：两种 Agent 的流事件同一套（`message.delta`、`tool.*`、`run.completed`/`run.failed`）；工具卡片名用 `toolLabel` 去掉 `gongwen-desk__` 与 Hermes 的 `mcp__gongwen_desk__gongwen_desk__` 前缀。
- **作废的旧口径**（#15–#53，留作对照）：「内置 Ekko（默认）」「任何 Agent 出问题切回内置 Ekko 即回到原会话（回退保障）」「内置 Ekko 下不判没拿到工具 / 不进无工具模式」「切到内置 Ekko 再核实」——#55 全部取消；原因与取代它们的出路见本节开头与「无工具模式」「独立核实会话」。

## Hermes 运行时诊断（#55，设置页「Hermes 运行时」）

Hermes 拿不拿得到写作台工具，取决于宿主 Hermes 运行时的 MCP 子系统——不是写作台的问题，插件也不改上游。#55 写卡时宿主 `GET /api/hermes/mcp/tools` 回 503 `{"error":"Hermes Runtime MCP module is unavailable; update Hermes Runtime"}`，所有插件工具（写作台及其他插件）一起消失；#56 查明根因是 hermes-agent 升级把 MCP 客户端搬进 `tools/mcp/`，宿主桥 `bridge_server.py` 首选 `from tools.mcp_tool_loop import _run_on_mcp_loop`，而 `hermes_agent/compat/moves.py` 漏登记这个旧名、本地也没有这个文件；补一个 `~/.hermes/hermes-agent/tools/mcp_tool_loop.py` 转发文件后**免重启**恢复（重启并不解决问题），可重放的补丁在插件目录 `scripts/mcp-shim/`（`apply.sh` / `verify.sh` / `rollback.sh`，见那里的 README；#61 起从开发证据 `docs/evidence/mcp-shim/` 复制到这里随插件分发，两份除 `verify.sh` 只核对写作台一个服务（#62 去掉了开发者本机的其他服务名）外逐字相同，`tests/todo55.test.mjs` 锁住）。诊断一栏就是把这件事说给人听。

- **探测**：页面打开时、打开设置时、点「重新探测」时各做一次只读 `ctx.host.request('/api/hermes/mcp/tools')`（GET，插件已有 `api.read`；不调 `/api/hermes/mcp/reload`，不改宿主任何东西）。代码 `src/client/hermes-runtime.mjs`（纯函数 `classifyMcpProbe` / `runtimeView` / `runtimeNote`）、`src/client/settings-runtime.mjs`（分区挂载）。
- **三态**（`classifyMcpProbe`）：
  - **可用**：200 `{ok:true, results:[{server, tools:[…]}]}` → 写「宿主 Hermes 运行时的 MCP 可用：N 个服务、共 M 个工具，其中写作台工具 K 个」；K 为 0 时另写「写作台的工具一个都没注册上（多半是 Hermes 启动时插件工具发现超时）」。
  - **MCP 模块不可用**：请求失败或 `ok:false`，且宿主原文含 `Hermes Runtime MCP module is unavailable` → 写人话与影响：「宿主的 Hermes 运行时 MCP 模块不可用（宿主接口原文：…）。影响：Hermes 拿不到任何 MCP 工具（不只写作台）。写作台会改用无工具模式，起草、核实、润色仍可用，但无法调用检索工具。这是宿主侧问题，插件不改上游。重启宿主不能解决；按下面两条自查，补齐后点「重新探测」即可（不必重启）。」，自查清单两条（`MCP_SELF_CHECK`）：① `~/.hermes/hermes-agent/tools/mcp_tool_loop.py` 在不在——不在就是 #56 的情形，在插件目录 `scripts/mcp-shim/` 里跑 `apply.sh` 补回、`verify.sh` 验证（补上即生效、不必重启）；② 文件在、仍不可用时，看 `hermes_agent/compat/moves.py` 是否已登记 `tools.mcp_tool_loop`（上游自己修好时会登记或自带同名文件，`apply.sh` 会跳过），再跑 `verify.sh` 看是哪一步 import 失败。#56 的修法不改 `moves.py`（它至今没有这条登记），所以只看 `moves.py` 会误判。
  - **探不到**：其余失败（网络错、宿主不让插件读、返回形状不认识）→ 原因照写，不猜；写作台照常按每一轮实际有没有拿到工具来判断。
- **同一条结论用在三处**（`runtimeNote`）：稿纸上方的无工具提示条、对话里「没拿到写作台工具」那条提示、核实面板 `no_tools` 终态的说明。**不再猜「重启执行进程」这类出路**（#55 取消：缺文件时重启救不回来）。
- **不做**：不按探测结果提前进入无工具模式——何时进入仍由 #45 的判据（这一轮真没拿到工具）决定，探测只负责解释原因（代价见《已知限制》62）。
- 设置抽屉的分区顺序：文体预设 → 数据源 → 模型分工 → **Hermes 运行时** → 用量与采纳。用例 `tests/todo55.test.mjs`。

## Hermes 的模型与思考等级（#18，真宿主实测）

代码：`src/client/hermes-model.mjs`（纯函数 `hermesSetModelInput` / `hermesRunOptions` / `savedHermesModel`，`tests/hermes-model.test.mjs`），页面接线在 `src/client/index.mjs` 的 `syncHermesModel` / `pickHermesModel` 与 `agents.mjs` 的 `agentRunOptions`（`tests/agents.test.mjs`、`tests/modelpicker.test.mjs` 的 #18 用例）。证据：`docs/evidence/todo18-plugin-setmodel.json` 与 `todo18-agent-log.txt`（换模型）、`todo18-run-effort.json`（思考等级，探针）、`todo18-ui-*`（界面接线后的真宿主取证，见本节末）；复现脚本 `todo18-probe.py`，默认跑 `todo18-probe-client.mjs`，`PROBE=todo18-effort-probe-client.mjs` 跑等级探针。两个探针都只在 Playwright 里把插件前端换掉，调用的是插件真实的 `ctx.host.sessions.*` 通道，不安装。

- **模型可以换，走 `ctx.host.sessions.setModel(sessionId, {provider, model})`**，不走 run 参数：宿主 cli 运行以会话记录的模型为准，run 里的 `provider/model` 只有带 `one_shot_model:true` 才优先。插件通道放行：前端 `ctx.host` 的请求经 `POST /api/studio/plugins/gongwen-desk/api` 转发到 `POST /api/studio/sessions/{id}/model`，宿主只做 profile 与会话归属校验。实测返回原文 `{"ok":true}`，随后 `sessions.get` 显示 `provider=custom:relay-jp model=claude/claude-haiku-5-5`（之前是 `kimi-coding / k3.1-pro`）。
- **原地切换、历史保留**：换模型前后 `session_id` 都是同一个（create、两次 run 的返回、四条消息的 `session_id` 全部一致），`message_count` 2→4 连续增加。第一轮让模型记暗号 QX-1842（k3.1-pro 回答 `kimi-coding/k3.1-pro`），换模型后第二轮回答 `1) claude-haiku-5-5；2) 暗号是 QX-1842。`。Hermes 日志：`Model switched in-place: kimi-coding/k3.1-pro (custom) -> relay-jp/claude/claude-haiku-5-5 (custom)`，下一轮 `history=2`。UI 文案写「原地切换，对话历史保留」，不需要「开启新对话」，也不需要删会话重建。
- **setModel 入参只有 `provider` 与 `model`**：宿主 `/model` 只认 `model/provider/apiMode`，body 里的 `reasoning_effort` 被忽略，而且每次换模型都会把会话记录里的 `reasoning_effort` 置空；Hermes 会话的 `apiMode` 宿主一律当空处理。所以不带 `reasoning_effort`、不带 `apiMode`（`hermesSetModelInput`）。
- **模型目录**：`ctx.host.bots.models.list()`（`/api/studio/person/models`）里 `profile=default` 的分组，即 Hermes 配置的提供商；`/api/studio/agents/hermes/models` 是 404。等级按所选模型的 `model_meta.reasoning_efforts` 裁剪。
- **思考等级按 run 传 `reasoning_effort`**（宿主 run 的通用字段，`hermesRunOptions`），**临时覆盖 Hermes 自身配置，跑完还原**。链路：宿主 cli 运行取 `run.reasoning_effort ?? 会话记录.reasoning_effort`，随 `chat` 交给 Hermes bridge（`bridge_server.py` 读 `req.reasoning_effort`）；bridge 在本次 run 把 `session.agent.reasoning_config` 换成 `parse_reasoning_effort(值)`，`finally` 里还原（`bridge_pool.py` 的 Local patch reasoning-effort）。选「默认」或所选等级不在模型目录里时不发，落回 `~/.hermes/config.yaml` 的 `agent.reasoning_effort`（本机当前 `max`）。不走 `setModel`，也不打 `/reasoning-effort`。
- **等级生效的证据看 Hermes 的 `reasoning_tokens`**（`~/.hermes/state.db` 的 `sessions` 表，每会话一次 API 调用；`todo18-run-effort.json`）。同一道题（正确答案 663），deepseek-v4-pro：`none` 两次 `reasoning_tokens=0`、`output_tokens=1`，答案 942 / 672（错）；`max` 两次 `reasoning_tokens=178 / 203`，答案 663；不发（落回配置 max）134，答案 663。kimi k3.1-pro 的 `low/max/不发` 是 59/70/50，这道题上看不出差别，不作为证据。
- **宿主会话记录不反映按 run 的等级**：上面 8 次运行后，宿主 `sessions.get` 的 `reasoning_effort` 全是 `""`。不能拿它判断生效，也不能拿 `switch_model` 日志的 `reasoning_config resolved … 'effort': 'max'` 判断——那一行只是换模型时重读配置，与按 run 覆盖无关。#18 第一轮据这两样得出的「等级只认全局配置、不可按会话设」是错的；那轮还拿回复长短比较，同样不算证据。
- **页面行为（#18 已接线）**：
  - Hermes 下「换模型」胶囊显示所选模型名，未选显示「Hermes 默认」；点开是宿主「换模型」选择器，Hermes 不要求选择器返回 `apiMode`。选中后存 `{provider, model}`；本稿已有 Hermes 会话时立刻 `setModel`，否则在下一次发送前（`chat.prepare` 拿到会话后、run 之前）对齐：先 `sessions.get` 看会话记录，与所选不同才调 `setModel`，避免每轮都让 Hermes 重新 `switch_model`。
  - `setModel` 失败时整条不发：对话里显示「发送失败：Hermes 换模型失败（宿主 setModel 返回）：<宿主原文>」并 `notify`，文字留在输入框，不静默按旧模型发出。选模型时立即对齐失败也照样把原文写进对话，选择保留，下次发送前再试。
  - 思考等级下拉在 Hermes 下始终可选（不因未选模型而禁用），选项按所选模型的 `reasoning_efforts` 裁剪；未选模型时用默认阶梯并在悬停里说明。选「默认」= run 不带 `reasoning_effort`，落回 Hermes 自身配置。
  - 选回「Hermes 默认」没有入口：宿主选择器只能选具体模型；会话一旦 `setModel` 过就保持该模型。要回到 Hermes 默认模型，在选择器里选回它（本机为 Kimi for Coding / k3.1-pro）。
- **界面接线后的真宿主取证（#18 第三轮）**：只把插件前端换成分支 `dist/client.mjs`（Playwright route），服务端为已装 main（含 #13）；稿件仓库经插件配置 `draftsRoot` 临时指向副本，取证后改回 `{}`，日常稿件仓库未写入。脚本 `todo18-ui-run.py` / `todo18-ui-frames.py`（`todo18-ui-common.py`、`todo18-hostapi.py`），原始记录 `todo18-ui-evidence.json`、`todo18-ui-run-frames.json`。
  - 换模型：界面选 DeepSeek / deepseek-v4-pro，插件通道请求 `{"path":"/api/studio/sessions/8888adad-…/model","options":{"method":"POST","body":{"provider":"deepseek","model":"deepseek-v4-pro"}}}`，返回 `{"result":{"ok":true}}`；宿主会话记录 `provider=deepseek model=deepseek-v4-pro`，Hermes `state.db` 记 `deepseek/deepseek-v4-pro`（`todo18-ui-g1-hermes-picked.png`）。
  - 等级：同一会话同一道题，`max` 一轮 `reasoning_tokens` +286（api 调用 +1），`none` 一轮 +0（`output_tokens` +1），再一轮 `max` +225。socket 抓到的 run 载荷为 `{"input":…,"options":{"instructions":…,"reasoning_effort":"max"}}`，没有 `provider/model/apiMode`（`todo18-ui-run-frames.json`；截图 `todo18-ui-g1-g2-max-reply.png`、`todo18-ui-g2-none-reply.png`、`todo18-ui-g2-max-again.png`）。宿主会话记录的 `reasoning_effort` 始终为 `""`，与上一条一致。
  - 刷新后仍在：reload 后 Hermes / deepseek-v4-pro / 思考：无（`todo18-ui-g3-after-reload.png`）。
  - 切 Agent 互不污染：Ekko 选 qwen4-max + 高 → 切 Hermes（仍为 deepseek-v4-pro + 无，改成 低）→ 切回 Ekko 仍为 qwen4-max + 高 → 再切 Hermes 仍为 deepseek-v4-pro + 低（`todo18-ui-g4-*.png`）；两个 localStorage 键各自独立。

## 出件（#20）

「导出 Word」= 稿件 `draft.md` + 插件根目录 `layout.yaml` → `scripts/export` 三个脚本，**不经模型**，同稿同版式出的 `.docx` 逐字节一致。

- **`export.docx {id, preset?}`**：立即返回 `{task, stage, draft}`（`draft=true` 表示尚未定稿，导出的是过程稿）。后台依次跑
  1. `md2docx.py --in draft.md --layout layout.yaml --out out/<标题>.docx --doc-dir <稿件目录> --json`：`--doc-dir` 让图片只能取稿件目录内的文件，绝对路径、`../` 越界、指向目录外的软链接一律 rc=2，任务失败并给人话原因；
  2. `verify_docx.py --docx … --md draft.md --json --out-json out/校验.json`：纸张、页边距、字体、字号、行距、页码域、段落数、逐字保真、数字串逐项比对；rc=1（有 FAIL）不算任务失败，FAIL 项随结果返回并在界面标红；
  3. `notes.py --dir <稿件目录> --out out/写作说明.md`：来源清单 + 待核定事项。

  然后做一次**只含该稿 `out/`** 的提交「出件：标题 → out/标题.docx」（过程稿另带「（过程稿）」）；产物与上次逐字节相同时不提交，`commit` 为空字符串。不改 `draft.md`、`meta.yaml`、阶段，所以**冻结稿照常可出件**（R5）。`<标题>` 按稿件 ID 同一规则清洗（`slugify`）。`preset` 取 `layout.yaml` 的 `overrides` 键；省略时用稿件 `preset`（登记过才生效），否则用全局版式；传了未登记的值任务失败。正文为空任务失败。
- **结果**（`task.get` 的 `export`，结构 `exportResult`）：`name`/`file`/`path`/`bytes`/`sha256`、`notes`（`out/写作说明.md`）、`check`（`out/校验.json`）、`preset`、`stage`、`draft`、`commit`、`downloadable`、`verify {ok,total,pass,warn,fail,failed_items,warn_items,chars?}`、`warnings`（`【字体告警】` 等）。完成后发 `task.done`，`kind: 'export'`、`doc_id` 为该稿。
- **`export.download {id, name}`**：读回 `out/<name>`（只接受不含路径的 `.docx` 文件名）返回 base64。原件上限 1,300,000 字节（base64 ≈1.73MB，留足宿主 2,000,000 字节 JSON 上限的余量）；超过返回 `too_large` 并在原因里给出绝对路径，结果里 `downloadable=false`，界面提示到稿件目录取件。
- **`export.notes {id}`**：只重写 `out/写作说明.md`（在 RPC 内同步完成，约 1 秒），提交「写作说明：标题」，返回 `{path, commit, markdown}`。
- **解释器**：#58 起不再写死，出件前按「出件 Python 自动探测（#58）」取第一个可用的（≥3.9 且能 import `docx`、`yaml`）；一个都没有时任务失败（`export_failed`），错误里列出查过哪些、各缺什么、按平台怎么装。仍显式传 `HOME`（用户 site-packages 才可见），另设 `PYTHONDONTWRITEBYTECODE=1`，不往插件目录写 `__pycache__`。
- **生命周期**：与导入相同，任务挂 `apply()` 时取得的插件级信号，不挂调用级 `ctx.signal`；插件禁用/重载/卸载时杀掉 Python 子进程，任务记 `failed`（`error`=「出件已中止」），不发 `task.done`。出件全程持有仓库写锁，期间的保存会排队，不会出到半新半旧的正文。
- **页面**：中栏工具条「定稿 / 另起新稿」左边的「导出 Word」按钮。未打开稿或正文为空时禁用（悬停说明原因）；定稿与过程稿都可点，过程稿只提示「当前稿尚未定稿，导出为过程稿」，不弹确认。点击后先保存未保存的编辑，按钮变「导出中…」并禁用，轮询 `task.get`（800ms 一次，最多 150 次）；完成后调 `export.download` 用 `Blob` + `<a download>` 触发浏览器下载（插件 iframe 不设 sandbox，见 docs/STUDIO_CTX.md），稿纸上方显示结果条：路径、PASS/WARN/FAIL 计数、写作说明路径、字符数对比、FAIL/WARN 明细与「再次下载」。导出期间切到别的稿，结果只发通知、不画到别的稿上。逻辑在 `src/client/export.mjs`。
- 设计文档 §8.4 的「复制一份到同步盘当月目录」本期不做（无配置项），以 `out/` 落盘 + 浏览器下载为准。

### 公文版式标准化（#40，GB/T 9704-2012 正文部分）

排版仍只由 `layout.yaml` + `scripts/export/*.py` 决定（R3）。用户提过「md 不能直接渲染 word，可能要经过 LLM 处理」，**不采用**：排版一经模型就不可复现、不可逐项校验。做法是「Markdown → 结构化块 → 按版式生成」，缺的公文语义用规则识别（`gw_common.classify_elements`），规则认不出的照旧按正文出。

- **包级清理**（`md2docx.clean_package`）：①删掉 python-docx 模板自带的 `word/stylesWithEffects.xml`（438KB，模板原样：标题 `<w:b/>` + `majorEastAsia` 主题字体 + 蓝色 `365F91`/`4F81BD`；`[Content_Types].xml` 与 `document.xml.rels` 各 2 处引用一并消失）；②`word/theme/theme1.xml` 的 `a:majorFont`/`a:minorFont` 的 `latin`、`ea` 与 `script="Hans"` 改成 `theme_font`；③`styles.xml` 只留正文/页脚里用到的样式及其 `basedOn` 链和各类默认样式，删掉的样式的 `w:link`/`w:next` 引用随之去掉；保留下的样式一律去掉 `w:numPr`（无序列表不再挂 Word 项目符号）；④`numbering.xml` 里 `w:lvl/w:pStyle`（模板原有 ListBullet/ListNumber 1-3 六处，样式裁掉后悬空，是 Word 提示「需要修复」的典型来源）全部去掉——样式不带编号，编号到样式的反向关联也没有意义；⑤不带模板原样缩略图 `docProps/thumbnail.jpeg`（QuickLook / Finder 预览会显示与正文无关的内容），`_rels/.rels` 与 `[Content_Types].xml` 里的登记随之消失。
- **标题小黑块**：用户说的「标题有黑点」= Word / WPS 显示编辑标记时给带「与下段同页 / 段中不分页 / 段前分页」的段落左侧画的不打印小方块。导出件标题段与标题样式都没有 `numPr`、没用列表样式，唯一触发项是标题样式的 `w:keepNext`（stylesWithEffects 里还有 `keepLines`）。`heading1-3.keep_with_next` 默认 `false`；改 `true` 防标题孤悬页末，代价是编辑视图里出现该标记。表标题按要求带 `keepNext`（与表格同页），编辑视图里表标题左侧会有同样的标记。
- **公文要素**（只换块类型，文字一个字不改）：`addressee` 主送机关（标题后第一段，以全角「：」结尾、≤40 字）；`table_caption` 表标题（紧贴表格上方，以「表N」「表 N」「附表」开头、≤80 字）；`table_note` 表注（表格或表注之后，以「注：」「注N：」「说明：」开头，半角冒号也认）；`signature` 落款（文末一段末行是成文日期「2026年12月3日」/「二〇二六年十二月三日」，日期须独占整行、锚定行尾：同一段两行时拆成「署名 + 日期」，首行不像署名时拆成「正文 + 日期」；单独一段日期时它是落款，前一段若为单行且像署名也算署名。「像署名」= ≤40 字、不以标点结尾、不含全角「：」「，」、不以「附件」「特此」「妥否」「以上」「请」开头——「特此报告」「妥否，请批示」「附件：…」这类结尾语与附件说明照正文排）。对应样式 `GW Addressee` / `GW Table Caption` / `GW Table Note` / `GW Signature`。
- **去粗体**：`body.strip_bold`（默认 `true`）开时，标题类以外的块（正文、列表、主送、表标题、表注、落款、表体）里 Markdown 的 `**粗体**` 不生效；标题类块里的 `**` 一律不生效，粗细只由 `title/heading*.bold` 决定；表头粗细只由 `table.header_bold` 决定。`__粗体__` 按 CommonMark 不能在词中间：`2027年__月__日`、`____万元` 是待填空白，原样保留（#40 之前会被当粗体吃掉下划线，真机稿件出件少了字）。
- **表格**：`tblW` = 页宽 − 左右页边距（各自先换 twips，A4 + 28/26mm = 8845 dxa），`tblLayout fixed`，`jc center`，`tblCellMar` 取 `table.cell_margin_twips`；列宽 `gw_common.table_col_widths`：每列「自然宽」= 最长单元格字宽（中文 1、半角 0.5）× 表格字号 twips + 左右边距，放得下按自然宽比例放大，放不下时短列给足自然宽、长列分剩余，每列 ≥`min_col_twips`，取整余数补给最宽列，总和恰为表宽；`gridCol` 与每格 `tcW` 同值。首行 `tblHeader`，每行 `cantSplit`，单元格垂直居中；表头按 `header_align`，表体某列最长单元格 ≥`long_text_chars` 字左对齐，否则居中。表格样式仍是 `Table Grid`。分隔行按 GFM 每格至少一个 `-`（`| :- | :-- |` 也是表格；#40 之前要 3 个 `-`，真机稿件三张表里两张被当成带竖线的正文），且分隔行格数须与表头相同。
- **页码**：`footer.format` 为 `{PAGE}`（#41 起，用户指定）：页脚只写页码数字，第 1 页显示「1」，左右不加一字线；`{PAGE}` 处插入 PAGE 域，前后文字为空时不写多余的 run。校验器「页码格式」的期望值按 `footer.format` 现取，所以 #40 时出的「— 1 —」旧件拿现行版式校验该项 FAIL（用例 `test_old_dash_footer_fails_plain_layout`）；要旧样式就把 `format` 改回 `"— {PAGE} —"`。`footer.odd_even: true` 时写 `w:evenAndOddHeaders` 与偶数页页脚：单页居右空一字、双页居左空一字（忽略 `align`）；默认 `false`，全部按 `align`（居中）。页码到版心的距离按页脚距离 15mm，没按国标「上距版心下边缘 7mm」调。
- **字体**：md2docx 出件前检测 `layout_fonts`（#58 起不只认 `fc-list`，见「跨平台字体检测（#58）」）（含新增字体字段与 `theme_font`）。stderr 每个缺失字体一行「【字体告警】本机未安装字体：X。Word 文件里仍写该字体名；没装该字体的电脑会用替代字体显示，版式可能与预期不同。本机预览可用替代字体：X 将用 Y 替代。」（没有可用替代时末句为「本机没有可用的替代字体。」；这几行原样显示在插件界面上，所以不写界面上用不了的命令行参数，`--preview-fonts` 用法只写在 scripts/export/README.md），另一行「【字体】本机字体可用性：已装 m/n（…）；缺 k（…）」；插件把以「【」开头的行放进出件结果 `warnings`（`exportResult` 结构不变）。`--json` 结果新增 `fonts [{name, installed, preview}]`、`preview_fonts`，预览件另有 `font_substitutions`（插件不读这几个字段）。`--preview-fonts` 按 `font_fallback` 把**本机没装且映射目标本机有**的字体换掉，只换字体名、不改版式（同稿的预览件与正式件 `document.xml` 逐字节相同）；插件出件不传它，正式件写官方字体名。
- **校验新增项**（`verify_docx`，失败按 FAIL 计，字体仍是 WARN）：不含 stylesWithEffects（部件/类型登记/关系）、主题字体、样式表无 `*Theme=`、样式无 `numPr`、`numbering.xml` 的 `pStyle` 都指向存在的样式、样式的 `link`/`next`/`basedOn` 都能解析、不含模板缩略图、段落无 `numPr`、Title/Heading1-3 样式粗细与 `keep_with_next`、正文无非层级加粗（`strip_bold` 开时）、表头加粗、主送/表标题/表注/落款的字体字号对齐缩进行距（表标题 `keepNext` 且紧贴表格、落款右空与位于文末）、每张表的表宽/固定布局/单元格边距/列宽合计/按内容分配（按同一函数从 docx 单元格文字重算）/每格 tcW = 列宽/列宽不全等/表头重复/只首行表头/每行 cantSplit/单元格对齐、页码格式（域结果按第 1 页拼出应为 `format` 把 `{PAGE}` 换成 `1`）、奇偶页设置与双页页脚。`list.bullet=dot` 时比对逐字前剥掉无序列表行首的「·」。
- **`layout.yaml` 新增字段与默认值**（缺省时按括号里的值，旧版式文件不改也能用）：`theme_font {east_asia (=body.font), latin (=latin_font)}`；`body.strip_bold (true)`；`heading1-3.keep_with_next (false)`；`addressee {font (=body.font), size_pt (=body.size_pt)}`；`signature {font, size_pt (同上), right_indent_chars (4)}`；`list.bullet (none；只允许 none/dot)`；`table.header_align (center)`、`long_text_chars (20)`、`min_col_twips (800)`、`cell_margin_twips {top 28, bottom 28, left 108, right 108}`、`caption_font (=table.font)`、`caption_size_pt (12)`、`note_font (=table.font)`、`note_size_pt (10.5)`；`footer.odd_even (false)`；`font_fallback ({})`。已有字段语义不变；`footer.format` 的默认值 #40 曾改成 `— {PAGE} —`，#41 起按用户要求改回 `{PAGE}`（只写数字，与上面「页码」一条一致），语义仍是「{PAGE} 处插 PAGE 域」。
- **兼容/迁移**：插件出件命令与 `exportResult` 不变。已出过的 `out/*.docx` 不动，重新导出得新版式（字节变化，会产生一次新的出件提交）。旧行为的回退：`body.strip_bold: false`、`heading*.keep_with_next: true`、`footer.format: "— {PAGE} —"`（想回 #40 那种带一字线的页码才用）；包级清理、表格版式、要素识别没有开关。
- **未在本机验证的部分**：本机缺方正小标宋简体、仿宋_GB2312、黑体、楷体_GB2312、宋体，LibreOffice 渲染中文为空白，**中文视觉版式未在本机渲染验证**；正确性靠固定样稿 `scripts/export/sample/gbt9704.md` 出件后直接断言 XML（`tests/export` 的 `TestGbt9704Export`）+ 用户在 Word 里看。

## 工作台内的设置抽屉（#39，只在页面）

中栏工具条最右的齿轮（`data-act=open-settings`）在工作台里打开设置抽屉（`data-role=settings-drawer`，右侧滑出，遮罩 / × / Esc 关闭），内容是与独立设置视图（`slot: settings`）**同一个** `mountSettingSections(box, ctx)`：文体预设、数据源、模型分工、用量与采纳四个分区，顺序不变。设置视图在它之上多一张运行环境表，抽屉里没有。

- **为什么不跳宿主设置页**：宿主有路由 `/studio/plugin-settings/:pluginId/:viewId`，`ctx.ui.navigate` 也放行 `/studio/` 开头的路径（宿主 `app-*.js` 的 `case"navigate"`），但跳过去会卸载整个工作台：输入框里还没发的附件（`File` 只在内存）丢失、在跑的一轮断开订阅、回来要重新开稿。抽屉不离开页面，这些都不受影响。
- **挂载**：每次打开现挂一份、关闭即调各分区返回的卸载函数并清空，同一时刻工作台里至多一份；挂载期间被关掉（或关了又开）时，晚到的那份落地即卸掉。四个分区对 `localStorage` 只读（「模型分工」读本机记着的模型给「以后都用」），写的都是稿件仓库里的文件（`presets/`、`sources.yaml`、`roles.yaml`），所以与另一个标签页里的设置视图也不会争同一个本机键。
- **未保存修改不静默丢（#46）**：`mountSettingSections` 返回的卸载函数带 `dirty()`，汇总各分区返回值上的 `dirty()`（文体预设 `mountPresets` 返回 `{ dirty }`，即「草稿，未生效」；数据源 `mountSources` 的卸载函数带 `dirty`，即「有未保存的修改」；模型分工没有未保存状态的概念，用量与采纳只读）。新分区把返回值放进 `sections` 并挂 `dirty()` 即被抽屉认到，`tests/todo39.test.mjs` 锁住「`sections` 收齐了所有带返回值的分区」。
  - **Esc 与点遮罩**（容易误触）走 `requestCloseSettings`：没有未保存修改 → 一次就关（与 #39 相同）；有 → 第一次不关，在标题行下亮一行提示（`data-role=settings-unsaved`，「有未保存的修改：再按一次 Esc（或再点一次遮罩）放弃；要留下请先点「保存」。」），第二次才关闭并丢弃。提示平时 `display:none`，不占行。不弹模态确认框。
  - **点 ×** 是瞄准按钮的明确动作，仍一次就关并丢弃未保存修改——给一条不经确认的直接放弃路径；要留下就先点分区里的「保存」。
  - 提示亮着时在抽屉里再编辑或点击（`input` / `change` / `click` 冒泡到抽屉，含点「保存」）即撤销「已拦过一次」、收起提示：下一次 Esc / 点遮罩重新判断（仍有未保存则再拦一次，已保存则一次就关）。关闭时复位，重开不带过去。
  - 独立设置视图（`slot: settings`）离开页面仍会丢未保存修改（宿主卸载视图时无法拦），与 #39 之前相同。
  - **分区还没挂完也拦（#60）**：`mountSettingSections` 是逐个分区 `await` 的，「Hermes 运行时」探测在隔离宿主里要 5 秒左右，这期间 `settings.stop` 还没回来，而文体预设、数据源已经能改。挂完数据源后先在 `box` 上挂 `dirtyEarly()`（只看这两个分区），`requestCloseSettings` 在 `stop` 还没回来时读它；全部挂完后仍以 `stop.dirty()` 为准。两个分区都没改时照旧一次就关。
  - **按着鼠标时不收提示（#60）**：改过的输入框在按下「保存」那一刻失焦，触发 `change` → `disarmSettings`；若此时立刻收起提示，抽屉正文上移一行，松手落到别处，这一下「保存」就点空了（真机实测）。现在按着鼠标（抽屉 `pointerdown` 起、`pointerup` / `pointercancel` 止）时只撤销「已拦过一次」，提示等这次点击派发完（`pointerup` 后 `setTimeout 0`）再收；没按着时与 #46 一样立即收。
  - **「开箱引导」一栏（#60）**：五个分区之后多一栏 `data-role=guide-settings`（`mountGuideSetting`，没有未保存状态、不进 `sections`），见「开箱引导（#60）」。
- **关闭后回写工作台**：重读左栏「文体」下拉（`preset.list`）；不在运行中时重新解析本稿角色（`role.resolve`，对话栏角色条）并重拼「引用内容」（数据源变了）。工作台卸载时抽屉开着就先卸掉其中的分区。

### 窄屏对话浮层让出工具条（#49）

**采用的做法**：窄屏（`@media (max-width: 1199px)`）下右栏浮层 `top` 取 `var(--gd-head-h)`，与中栏工具条 `height` 共用同一个变量（`:root` 定义 `--gd-head-h: 54px`）；8px 间距沿用宽屏已有的 `.gd-right { margin-top: var(--gd-gap) }`。工具条高度与浮层起点因此不可能各说各话。

**为什么不会在字号或主题变化时失效**：`--gd-head-h` 不随字号或主题变化失效：工具条本来就是固定 54px 高度（`.gd-toolbar { height: var(--gd-head-h) }`，不随字号撑高），主题只换颜色变量（暗色两处入口 `prefers-color-scheme` 与 `[data-gd-scheme="dark"]` 只改颜色，不碰 `--gd-head-h`）；两者共用同一个值，改高度只改 `:root` 一处。

**没有采用的三种做法，及理由**：
1. **加遮罩 + 点浮层外面关闭**：会把窄屏「边看稿边聊」变成模态 —— 浮层一开就再也点不到稿纸，是把限制加大而不是修 bug。
2. **窄屏下把工具条折叠成「更多」菜单**：要重新设计 6 个按钮的收纳与层级，改动面和回归风险都大，而收益只是省几十像素。
3. **抬高工具条 `z-index` 盖住浮层**：浮层顶部的「对话 / 修改 / 引用内容 / 核实」页签会被工具条压住，等于换一个东西点不到。

**有意保留的行为**：点稿纸空白处浮层不收起（同上，保住「边看稿边聊」），已写进《已知限制》第 56 条。

### 窄屏工具条让位（#50）

**问题**：插件内宽 760 时，定稿稿工具条右侧七个按钮（对话面板 / 导出 Word / 归档 / 设为范文 / 派生 PPT / 另起新稿 / 齿轮）原宽 480px，整条中栏只有 492px，「另起新稿」与齿轮被挤出视口；标题区里的保存状态、闸门胶囊（186px）还会漏到右侧按钮底下。这不是 #49 的遮挡，是工具条自身放不下。

**口径**：窄屏下先保「能点的按钮」，只读的状态文字先让位。只改 `src/client/styles.css` 的两档媒体查询，工具条 DOM、按钮显隐条件、`index.mjs` 一行未动；宽屏（≥1200）不受影响。
- `@media (max-width: 1199px)`：工具条里的三颗闸门胶囊缩成 8px 状态圆点（`font-size: 0`，文字留在无障碍树里，不是 `display: none`；灰 未过 / 绿 `valid` / 红 `stale`），后面用 CSS 计数器画「⚠N」（N = 不是 `valid` 的道数，`:has(.gd-gate.stale)` 时变红，三道全过不画）；每颗圆点就是原来的胶囊元素，悬停显示它自己的 `title`（`gatePills` 写的完整说明），外层仍是点开「核实」页签的 `.gd-gates-btn`；`.gd-doc-id` `overflow: hidden`（标题区里的东西只会被裁，不会漏到按钮底下）；收缩顺序 = 保存状态（`flex-shrink: 1000`）先缩没 → 标题缩到保底 `3em` → 阶段标签缩成省略号。
- `@media (max-width: 959px)`：工具条 `gap 8px / padding 0 8px`、按钮组 `gap 2px`、标题区左内边距 8px；文字按钮 `padding 0 7px`、`12px`；按钮里的图标（即「导出 Word」前的下载图标）不画；阶段标签与保存状态不画；标题保底放开为 0（760 宽时只够标题旁的改标题小笔）。
- 让位的只有三类只读文字：闸门胶囊（缩成圆点，不隐藏）、阶段标签、保存状态；`display: none` 只落在阶段标签、保存状态和按钮内图标上，任何窄屏规则都不许隐藏闸门（`tests/todo50.test.mjs` 锁住，选择器碰到任何控件、或对 `.gd-gate*` 用 `display:none / visibility / opacity:0` 即红）。
- 窄屏下闸门的完整文字：悬停圆点看 `title`；点圆点打开浮层「核实」页签，顶部 `[data-role=panel-gates]` 是带字的同一份 `gatePills`。标题与阶段看左栏当前稿那一行。信息降级与仍放不下的下限写进《已知限制》第 57、58 条。

**闸门为什么做成「三颗圆点 + ⚠N」而不是「一个汇总点」或「标题条第二行」**：只放一个「⚠2」看不出是哪两道没过，必须再点开才知道；三颗圆点按固定顺序（核实 / 润色 / 校验）各带颜色和完整 `title`，一眼能分辨，⚠N 再给一个不靠颜色的计数——两者加起来约 51px，仍比原胶囊省 135px。第二行的做法要么撑高工具条（`--gd-head-h` 是 #49 浮层起点，高度一变浮层要么盖住第二行、要么宽窄之间跳动），要么把闸门挪出工具条（得改 DOM，超出「只动 styles.css」）。全部用 CSS 做到：计数用 CSS 计数器，颜色按已有的 `valid` / `stale` 类，`index.mjs` 不动。

**断点为什么是 959 而不是复用 1199 或 899**：不收紧时定稿稿要「按钮 + 改标题小笔 + 标题保底 3em + 阶段标签」放得下，插件内宽约需 960；收紧放到 1199 会让 960–1199 这段平白变挤，放到 899 则 900–959 这段定稿稿标题被挤成 0 宽（断点扫描 `todo50-sweep.json` 实测）。

**没有采用的做法，及理由**：
1. **把按钮收进「更多」折叠菜单**：任务明令不新增折叠菜单；而且藏起来的「另起新稿」正是定稿稿上唯一的出路，多点一层就是变相「点不到」。
2. **窄屏隐藏「对话面板」按钮（悬浮按钮与浮层 × 已能开关）**：能省 34px，但改了按钮的显隐，「按钮一个不少」就不成立；760 档靠收紧间距已放得下，不需要它。
3. **工具条换行成两行**：工具条高度是 `--gd-head-h`，#49 的浮层起点与它共用；换行会改变高度，浮层要么又盖住第二行、要么在宽窄之间跳动。
4. **缩窄左栏 `--gd-left-w`**：能多出几十像素，但影响的是整栏文稿列表（标题截得更短），超出「工具条」这件事的范围。

## 页面消息

`changes.added`、`doc.updated`、`task.done`、`review.updated`（#25，核实清单有新的一份），均以 `audience: plugin` 发出。`task.done` 在自动校验任务上带 `kind: 'check'`（#25）。`task.done` 在出件任务上带 `kind: 'export'`、范文入库任务上带 `kind: 'samples'`（#23），导入任务不带。`doc.updated.reason` 取值：`create`、`save`、`stage`、`freeze`、`accept`、`reject`、`fork`（`doc_id` 为新稿），在 `contracts/plugin.json` 中以 `enum` 约束，`tests/contracts.test.mjs` 对账源码里实际发出的值（工具调用方是助手会话，不是页面，按调用者发送页面收不到）。页面据此刷新修改条与列表。

## 数据源多源向导（#60，只在页面）

代码 `src/client/settings-sources.mjs`；用例 `tests/todo60.test.mjs`。只改页面：RPC、契约、`sources.yaml` 结构、服务端校验与检索都不变（字段含义见「知识底座」「通用 MCP」「HTTP 知识库」）。

- **模板**（`SOURCE_TEMPLATES`，数据源分区底部 `data-role=source-templates`）：本地办公文件夹（`fts`，`include = COMMON_DOC_INCLUDES`）、Dify / RAGFlow / FastGPT 知识库（`http-kb` 三家模板）、WeKnora MCP 知识库（`mcp`，缺省接法）、通用 MCP（`mcp_preset: generic`，空绑定）、通用 HTTP 接口（`http-kb` `custom`，带出厂模板 `HTTP_CUSTOM_DEFAULTS`）。点一个即在列表末尾多一张预填卡片（`fresh`，可改 ID），滚到它并把光标放进根目录或地址框。本地文件夹与 WeKnora 两个按钮沿用 #24 的 `data-act=source-add-fts` / `source-add-mcp`；其余为 `source-add-dify` / `-ragflow` / `-fastgpt` / `-mcp-generic` / `-rest`。
- **`addSource(rows, type, opts?)`**：不传 `opts` 与 #24/#26 逐字相同（`local-2`、`mcp-2`…，fts 只认 `**/*.md`）。`opts.include` 换 fts 的通配；`opts.preset: 'generic'` 建通用 MCP（`tool_name: ''`、`query_param: 'query'`、`limit_param: ''`、`extra_args: {}`、`wiki: false`、`exclude: []`）；`opts.provider` 建 HTTP 知识库，ID 先取 `dify` / `ragflow` / `fastgpt` / `rest`，重了再 `-2`、`-3`；`opts.label` 换名称前缀。
- **本地库**：「格式」一栏勾选「包含常见办公文档（Word / Excel / PPT / PDF / TXT / CSV 等）」= `include` 填 `COMMON_DOC_INCLUDES`，取消 = `**/*.md`；下面的通配框照样可手改，勾选框按「`include` 是否含全部 11 条」显示。含 `.pdf` / `.doc` 时提示这两种要本机转换工具。
- **MCP 卡片**：「接法」下拉 WeKnora / 通用 MCP（`setMcpPreset`）。通用接法隐藏检索模式与 wiki，显示「探测工具」（`source.mcp_discover`：已保存的行带 `id`，页面上的地址与刚粘的令牌只放进这次请求；没保存的行只带 `url` 与 `token`）。结果分两组：可绑定的只读工具（参数摘要、建议标记、「使用此工具」）与已拦截的工具（标灰、红色「已拦截」、原因，没有绑定按钮）；端点像 WeKnora 时给「改用 WeKnora 接法」。「使用此工具」（`bindTool`）填 `tool_name` 与探测猜出的 `query_param`（猜不出用 `query`）、`limit_param`（猜不出不传）；绑定工具还有没被覆盖的必填参数时提示写进「固定参数」（`extra_args`，JSON 键值表，`parseExtraArgs` 校验）。从通用切回 WeKnora 时 `rowsForSave` 显式带 `mcp_preset: weknora`，服务端据此去掉绑定；没切过的 WeKnora 行保存与 #59 前逐字相同（不带 `mcp_preset`）。
- **HTTP 卡片**：「服务」下拉四种（`setHttpProvider`，切到通用 REST 时只补缺的出厂字段、已填的不动）。三家模板只露地址（按类型给示例）、知识库 ID（逗号 / 顿号 / 空白分隔，`datasetList`）、条数（1–20）、API Key；通用 REST 另有方法、请求头（一行一个「名称: 值」，`parseHeaderLines`）、Body 模板、结果路径与标题 / 正文 / 分数字段。三家模板保存时只发基础字段（`provider` / `url` / `dataset_ids` / `top_k`），切过类型留下的通用 REST 字段不发；通用 REST 照 #59 原样带回全部字段。
- **保存前页面校验**（`rowsProblems`，服务端 `checkSourceRows` 还会再挡）：原有 ID / 名称 / 地址检查不变；本地库**启用时**才要求根目录（#60 前不管启用与否都要求，出厂停用、空根目录的「本地文件库」因此挡住了整页保存，现与服务端 #57 口径一致）；启用的 HTTP 知识库要有服务地址、三家模板要有知识库 ID；条数 1–20 的整数；通用 REST 的请求头写错的行、敏感头（`SENSITIVE_HEADERS`）写明文（不含 `{{api_key}}`）、Body 模板不是 JSON 都拒；启用的通用 MCP 要先绑定工具，参数名要合法，固定参数 JSON 要对。有问题整页不发 `source.save`，消息里逐条列出。
- **密钥**：令牌 / API Key 输入框是 `type=password`、`autocomplete=off`，值只经 `.value` 属性设置、不写进 HTML 特性 `value`，保存后随 `rowsFromList` 清空，只显示「已配置 / 未配置」；密钥只走 `tokens`，不进 `sources` 载荷。

## 开箱引导（#60，只在页面）

代码 `src/client/onboarding.mjs`（纯函数 + `mountGuide` / `mountGuideSetting`）与 `src/client/index.mjs` 的 `renderEmptyPaper` / `newFromGuide` / `openSection`；用例 `tests/todo60.test.mjs`。不新增 RPC、不写稿件仓库（「新建」按钮走原有 `doc.create`）。

- **何时出现**（`emptyMode`）：没有打开的稿时。稿库里一篇未归档的稿都没有（`deskDocs(state.docs).length === 0`）且本机没点过「不再提示」→ 空白稿纸区画引导卡（`data-role=onboarding`，稿纸改为 `gd-paper gd-paper-guide`，跟随亮 / 暗主题）；否则画常规空态「左侧选择一篇稿，或点「新建」。」并带一个「查看开箱引导」小入口（`data-act=guide-open`，点了这一次强制显示）。有稿的老用户默认不打扰。页面启动、`doc.list` 刷新、删掉当前稿回空态、关闭设置抽屉时都会问一遍；模式没变、画的那一份还在稿纸区时不重画。稿纸区被别的内容换掉（开过稿）后，强制显示随之作废。
- **三步**（`guideSteps`，四个 RPC 并发、各自失败只影响自己那一步并写「读取失败：原因」）：
  1. 稿件仓库与公文文体（`preset.list`）：仓库路径、内置文体名单；每个文体一个「新建××」按钮（先把左栏文体下拉切到该文体并记进 `gongwen-desk:preset`，再走「新建」）与「新建空白稿」。
  2. 模型与 Word 出件环境（`env.info` + `roles.get`）：导出 Python 是否就绪（路径与版本，或「还不能用」）；起草角色是否固定了模型（没固定写明「发送时用对话栏里选的模型」，记为待配置）。「设置模型分工」打开设置抽屉滚到 `roles-settings`；「查看运行环境」在卡片里展开 / 收起 `mountEnv` 的完整表与安装指引（只挂一次）。
  3. 接入自有知识库（可选，`source.list`）：已启用的外部库（`fts` / `mcp` / `http-kb`）个数与名称，没有时写明已登记几个未启用；「去接入数据源 / 管理数据源」打开设置抽屉并滚到 `sources-settings`（该栏自己的内容一画好就滚，不等后面的分区挂完）。
  每步状态 `ok` / `todo` / `bad` / `loading`，左侧圆标 ✓ / ! / ✗，右侧标签「已就绪 / 待配置 / 有问题 / 读取中」。关闭设置抽屉后引导卡重读一遍，刚配好的数据源立刻变绿。
- **跳过与重开**：「跳过引导，不再提示」写本机 `localStorage` 键 `gongwen-desk:onboarded = "1"`（`ONBOARD_KEY`），稿纸区换回常规空态，刷新后仍是常规空态。设置末尾「开箱引导」一栏显示当前状态，「重新显示开箱引导」清掉该键并冒泡事件 `gongwen-desk:guide-open`（工作台据此立刻画引导卡，有稿开着时等回到空态再显示），「不再提示」写回该键。`localStorage` 不可用时当作没点过（引导照常出现，不报错）。

## 兼容与迁移

首个版本，无旧数据。段号口径从「标题也算一段」改为「标题不计段号」，不做数据迁移：`para` 只在片段重复出现时用来消歧，所以只影响「有标题、片段在正文里重复、且仍待处理」的旧条目——这类条目会按新口径落到后一段或标为 `stale`。改动上线时默认稿件仓库里没有待处理条目（已核对）；若别处仓库有，先拒绝旧条目再让助手重新提出。`doc.fork` 新增的 `forked_from` 只出现在另起的新稿里；旧稿没有该键，读出为空字符串，不需要迁移。`start_mode` 读到未知值仍按 `import` 显示。#11 新增 `doc.attach` 只往 `origin/` 加文件（目录本来就有；办公文档另加一个 `<文件名>.md`），不改 meta 与已有文件，不需要迁移；`docAttachOutput` 的 `markdown`/`convert_error` 为可选字段；运行指令多一条第 8 条，只影响之后的运行。冻结稿拒绝文案改动只影响返回文本与 `data` 新增的 `stage`/`next` 字段（`toolResult.data` 本就是开放对象）。#8 改写 `propose_changes` 拒绝文字（加标记、去掉面向模型的句子）只影响返回文本，错误代码与 `data` 不变；已有会话的历史消息里仍是旧文字，不迁移。另起新稿不再复制 `brief`：只影响之后新另起的稿；此前已另起、`brief` 非空的新稿保持原样（指令里会多一行旧起稿要求，不影响读写），需要时人工清空 `meta.yaml` 的 `brief`。`meta.yaml` 里未使用的设计字段（gates、overrides、verify_session_id）已按默认值写入，后续各期直接启用，不需要迁移。修改轮次文件缺字段时按空字符串/`pending` 读出。#20 出件：`taskState`/`taskDoneEvent` 只新增可选字段 `kind`、`export`，导入任务不带，旧页面只读 `state`/`doc_id`/`error` 不受影响；`out/` 原本就是每篇稿的占位目录，出件只往里加文件，不需要迁移。出件 `--doc-dir` 只在插件调用时传；命令行不传时脚本行为与以前相同。 页面 `localStorage` 的 `gongwen-desk:model` 新增可选字段 `reasoningEffort`（#12）：旧值没有该字段，读出为「默认」，行为与以前相同，不需要迁移。

#14 `chatPrepareOutput` 新增必填 `archived` 与可选 `replaced_session_id`：页面只读 `session_id`/`instructions`/`created`，旧页面不受影响。已有稿件不迁移：仍有效的旧绑定在下一次 `chat.prepare` 时补归档；已被删除的旧绑定在下一次打开（`doc.get`）或发送时解绑并重建，各多一条「解绑失效会话」提交。

#15：`meta.yaml` 新增 `agent`、`agent_sessions` 两个键，只在 `chat.prepare` 绑定或切换会话时写入；旧稿没有这两个键，读出为 `agent=ekko`、`agent_sessions={ekko: session_id}`（没对话过为 `{}`），内置 Ekko 对旧稿 `chat.prepare` 不写任何文件，不需要迁移。#15 之前的已装后端读到这两个键会忽略（`view()` 只取已知字段）；`session_id` 始终是当前绑定会话，旧后端的工具绑定校验照常成立。`docMeta` 新增必填 `agent`、`agent_sessions`，`chatPrepareOutput` 新增必填 `agent`，`chat.prepare` 输入改为 `chatPrepareInput`（多一个可选 `agent`，原 `{id}` 照样合法）。页面新增 `localStorage` 键 `gongwen-desk:agent`、`gongwen-desk:model:hermes`、`gongwen-desk:model:dsh`；老用户没有这些键，按内置 Ekko 与原模型运行。 #14 的解绑（`unbindSession`）同时把失效会话从 `agent_sessions` 里去掉；旧稿没有该键时照旧只清 `session_id`。

#21：仓库根新增 `roles.yaml` 与 `roles/*.md`，第一次用到时按内置默认创建并提交一次「初始化角色配置」，之后只有设置页保存会改它。默认值里模型全部留空＝跟随对话栏，所以升级后对话行为与以前相同，直到在设置页配上模型。`meta.yaml` 的 `overrides`（建稿已写 `{}`）开始使用 `roles` 子键；旧稿没有该键读作空表，不迁移。`changes/NNN.yaml` 的条目新增可选 `by`（`changeItem`/`changeRound`/`roundList` 契约同步为可选字段）；旧条目没有 `by`，读出时不带该键。`chatPrepareInput` 新增可选 `by`、`chatPrepareOutput` 新增必填 `role`（旧页面只读 `session_id`/`instructions`/`created`，不受影响）。`propose_changes` 新增错误码 `role_forbidden`（只在把会话角色权限改成 `read` 后出现）。

#22：`changes/NNN.yaml` 条目新增可选 `via`（只有换模型重写的条目写 `rewrite`；`changeItem`/`changeRound`/`roundList` 契约同步为可选字段）；旧条目没有该键，读出时不带，不迁移。新增 RPC `change.rewrite_with`、`usage.stats`，不改已有 RPC 的输入输出。统计不落盘（内存缓存），稿件仓库不多任何文件。修改卡片新增「换模型重写」小标记，只在 `via: rewrite` 时出现。

#23：仓库根新增 `presets/`（出厂 `blank`），第一次在设置页或新建入口读文体列表时创建并提交一次「初始化文体预设」；只读路径（对话、引用内容）不建。已有稿件的 `meta.preset` 多为 `blank`，照旧；写着不存在的预设（如早期手写的 `report`）的稿件按空白拼装并在「引用内容」里注明，不迁移。`chatPrepareInput` 新增可选 `context_off`，`chatPrepareOutput` 新增可选 `context_items`、`preset`（旧页面只读 `session_id`/`instructions`/`created`，不受影响）。运行指令在原 `chatInstructions` 全文之后追加上下文包；空白文体只多一块「可用检索工具」说明（约 120 字），骨架、规则、范文都不出现，行为与以前相同。`taskState`/`taskDoneEvent` 的 `kind` 新增 `samples`、`taskState` 新增可选 `samples`。`roles.yaml` 不变；文体预设层的角色覆盖从本期起真正参与解析（以前恒为空表），`preset.yaml` 没写 `roles` 的不受影响。新增页面 `localStorage` 键 `gongwen-desk:preset`。

#57：出厂登记改为本地文件库（无根目录）与 MCP 知识库（无端点）都不启用，名称去掉私有业务名；**已有 `sources.yaml` 的仓库一律以文件为准**（`id: zzk`、`type: mcp`、`mode`、旧名称、`enabled` 照读，不迁移）。数据源 ID 与稿件来源类型沿用键名 `zzk`（令牌按 ID 存在插件私有目录，老稿件 `sources.yaml` 的 `type/source: zzk` 照读），只把显示文字改为「知识库」（出处标签〔知识库·…〕、写作说明来源类型列）。`presets/` 不存在的新仓库首次初始化时多出五个文种预设（见「文体预设」）；已有 `presets/` 的仓库不受影响。`source.test` 省略 `q` 时检索「工作」。

#59：全局 `sources.yaml` 新增类型 `http-kb` 与 `mcp` 的可选字段 `mcp_preset` / `tool_name` / `query_param` / `limit_param` / `extra_args`（见「通用 MCP」「HTTP 知识库」）。**老登记无须迁移**：没有 `mcp_preset` 的 `mcp` 读作 `weknora`（行为与 #24 起相同），`fts` 没写 `include` 仍是 `**/*.md`（多格式要在 `include` 里显式加 `**/*.docx` 等）。老稿件 `sources.yaml` 的 `type/source: zzk` 照读；新增来源类型 `http`（`materialEntry` / `sourceRecord` 的枚举、`notes.py` 的标签同步）。`sourceRow` / `sourceView` / `sourceSaveInput` 新增上述可选字段，`include` 上限 10→12；`reindexResult` 新增可选 `failures`（旧页面不读，不受影响）；新增 RPC `source.mcp_discover`。`source.save` 的 `tokens` 现在也接受 `http-kb`。设置页当时（#59）只做最小兼容：HTTP 知识库行显示现状、可改 API Key、可测试；通用 MCP 行显示绑定的工具；两者的配置字段原样带回保存——#60 起这些字段都在卡片上编辑，见「数据源多源向导（#60）」。旧页面保存不带新字段时，服务端保留文件原值。

#29：新增页面 `localStorage` 键 `gongwen-desk:composer`（输入框草稿，结构见「输入框跨稿（#29）」）；老用户没有该键，按空表处理，不需要迁移。

#60：只改页面。新增页面 `localStorage` 键 `gongwen-desk:onboarded`（值 `"1"`＝点过「不再提示」）；老用户没有该键，有稿时照常是常规空态（只多一个「查看开箱引导」小入口），稿库为空时显示引导卡，不需要迁移。RPC、契约、`sources.yaml` 结构不变；设置页保存的字段集合与 #59 相同，只是从卡片上编辑（三家 HTTP 模板不再发切类型遗留的通用 REST 字段；通用 MCP 切回 WeKnora 时显式发 `mcp_preset: weknora`）。

#38：`gongwen-desk:composer` 每条草稿新增可选 `quotes: [{para, text, sub?}]`（引用到对话；`sub: true` 只在 `para 0` 的小标题上，没有时读作一级标题）；#29 存下的旧草稿没有该键，读作没有引用，不需要迁移；没有引用的草稿写回时也不带该键，格式与 #29 逐字相同。坏的引用条目（段号不是非负整数、原文为空）读时丢弃，超过 5 条只留前 5 条。不改任何 RPC、工具、契约结构与稿件文件。

#24：仓库根 `sources.yaml` 只在第一次保存数据源时创建（之前按出厂登记读，读不写）；插件私有目录新增 `index/*.sqlite` 与 `source-secrets.json`，宿主重装插件保留（插件数据目录不随版本删）。稿件 `sources.yaml` 从本期起被追加，旧稿的 `[]` 或手写条目原样保留。`chatPrepareInput` 新增可选 `query`、`skip_materials`，`chatPrepareOutput` 新增可选 `sources_recorded`，`contextPreviewInput` 新增可选 `query`；`contextItem`（含 `chatPrepareOutput`/`contextPreviewOutput` 里的同一结构）新增可选 `status`、`entries`，资料块 ID 由占位的 `materials` 变为 `materials:<数据源 ID>`（不检索时仍为占位 `materials`）。`taskState`/`taskDoneEvent` 的 `kind` 新增 `reindex`，`taskState` 新增可选 `progress`、`reindex`。审查退回轮另加：`chatPrepareOutput.sources_recorded` 新增可选 `problem`（坏清单不覆盖时出现，此时 `added: 0`、`commit: ''`），`sourceView.index` 新增可选 `error`（索引库读不出时的中文原因）。旧页面只读 `session_id`/`instructions`/`created`，不受影响；空白文体的运行指令多出资料块（未配置时是几行「不可用」说明）。

#25：`meta.yaml` 的 `verify_session_id` 与 `gates` 从本期起被写（建稿时已占位为空 / null，旧稿读出为「未过」），不迁移。稿件 `review/` 原是占位目录，本期往里加 `NNN.yaml`、`check.yaml`、`opinions.yaml`。仓库根新增 `ledger/`（第一次保存台账时创建）与可选的手写 `lexicon/*.yaml`。`changeItem`（含 `changeRound`/`roundList` 里同一结构）新增可选 `blocked_by`、`block_reason`；旧条目没有，读出不带。`doc.get` 的 `pending_changes` 现在也包含只剩「被拦截、未点知道了」条目的轮次（旧页面只画 `pending`，不受影响）。`taskState`/`taskDoneEvent` 的 `kind` 新增 `check`，`taskState` 新增可选 `check`。`doc.set_stage`/`doc.freeze` 新增错误码 `gate_required`：只在文体预设把某道闸写成 `required` 后出现；出厂 `blank` 与已有预设都是 `optional`，升级后行为不变。审查退回轮：`meta.yaml` 新增 `verify_token_sha256`（开核实时写；旧稿没有＝交不了清单，点一次「开核实」即可）；`submitReviewInput` 新增必填 `verify_token`；`changeRewriteOutput.status` 新增 `blocked`（页面走「不是 proposed 就报错并刷新修改条」的分支，显示拦截说明）。

#26：`meta.yaml` 新增 `archived: {at, commit}`（只在归档时写；旧稿没有＝未归档，不迁移），归档时可顺手改 `project`。`docMeta` 新增可选 `archived_at`、`archived_commit`，`docSummary`（`doc.list` 的条目）新增可选 `project`、`frozen_at`、`archived_at`；`doc.updated` 的 `reason` 新增 `archive`。旧页面不读这些字段，不受影响。稿件仓库不多任何新文件；派生 PPT 往该稿 `out/` 写 `pages.yaml` 与 `逐页稿.md`（与 #20 出件同一目录，只提交 `out/`）。插件私有目录新增 `docindex/<仓库根哈希>.sqlite`（第一次检索或保存时建；删了下次自动重建，不丢数据）。全局 `sources.yaml` 的 `fts` / `mcp` 条目新增可选 `exclude`：**没写这个键的（#24 存下的都是）读作建议值**，所以升级后起草检索会立刻少掉日志与暂存碎片；想恢复 #24 的行为在设置页把排除规则清空保存（写成 `[]`）。`sourceRow` / `sourceView` / `sourceSaveInput` 新增可选 `exclude`；旧页面保存时不带它，服务端保留文件里原值（不会把建议值写死、也不会抹掉手写规则）。`search_local` 工具改走稿库索引，回复每条多了「第 n 段」，没有命中的文案不变。

#28：新增 RPC `doc.rename`（`docRenameInput` / `docRenameOutput`），`doc.updated` 的 `reason` 新增 `rename`（旧页面对别的稿的 `doc.updated` 只刷新列表、不看 `reason`，不受影响）。`meta.yaml` 不新增字段，只改已有的 `title`；稿件 ID 与目录不变，不需要迁移。运行指令在起草角色下多第 9 条，只影响之后的运行；已有会话的历史消息不变。

#45：`changes/NNN.yaml` 条目的可选 `via` 新增取值 `no_tools`（`changeItem`/`changeRound`/`roundList` 契约同步）；旧条目不变，读回时 `ITEM_VIA` 之外的值丢掉。新增 RPC `change.adopt`（`changeAdoptInput` / `changeAdoptOutput`）。`chatPrepareInput`、`contextPreviewInput` 新增可选 `no_tools`（`chatPrepareInput` 另有可选 `reset_session`），`chatPrepareOutput` 新增可选 `body_hash`、`no_tools_turn`（只在 `no_tools` 时出现）；不传时请求、指令与输出都与 #45 之前逐字相同，旧页面不受影响。新增页面 `localStorage` 键 `gongwen-desk:notools`（无工具标记）与 `gongwen-desk:session-mode`（会话出生模式），结构见「无工具模式」；老用户没有该键＝没有标记，不需要迁移。`meta.yaml` 不新增字段。

## 归档、检索、设为范文、派生 PPT（#26，设计文档 §11 第 7、8 期）

### 归档与稿库检索

- **R26-1 归档只从定稿来**：`doc.archive {id, project?}` 只接受 `frozen`；未定稿返回 `not_frozen`，已归档返回 `archived`。归档只改 `meta.yaml`（`stage: archived`、`archived.{at, commit}`、给了 `project` 就改项目），两次提交「归档：<标题>」「归档记录：<标题>」，正文与 `changes/` 一个字不动。冻结时记录的正文哈希与磁盘上的 `draft.md` 对不上（有人手改过）时拒绝（`conflict`），不把被改过的正文封存。
- **R26-2 没有解档**：与「没有解冻」同口径，不提供 `doc.unarchive`。归档稿与冻结稿一样只读（`isFrozen` 判 `frozen || archived`）：`doc.save`、`propose_changes`、`change.decide`、`change.rewrite_with`、`doc.set_stage`、`doc.attach`、`verify.start`、`role.override` 一律拒绝；要再改只能「另起新稿」（`doc.fork` 对归档稿同样可用）。设为范文、派生 PPT、导出 Word 都只读正文，对归档稿照常可用。
- **R26-3 稿库索引与数据源索引分开**：`dataDir/docindex/<稿件仓库根路径 SHA-256 前 16 位>.sqlite`（换了 `draftsRoot` 就是另一份库），表 `docs(doc_id, title, stage, preset, project, sig, segs)` + FTS5 `segs(text, doc_id, para, heading; trigram)`。索引全部 `docs/YYYY/MM/<id>/draft.md`，**含冻结与归档稿**。插件没有私有目录时库只在内存里（照样能搜，宿主重载后重建）。
- **R26-4 段落级、段号同口径**：按 `text.mjs paragraphs` 切段，`para` 就是写作台的 `[n]`（标题行 `para=0`、作为后续段的 `heading`）；超过 800 字的段按字切块，块仍记同一段号，检索结果同一段只出一条。
- **R26-5 保存即更新 + 检索前增量同步**：`doc.create`、`doc.save`（`saved`）、`change.decide`（有接受的条目）、`doc.freeze`、`doc.archive`、`doc.fork`、导入完成后立即**排队**更新那一篇——**不等结果**（审查退回轮改）：索引更新与全量同步共用一条队列，`doc.reindex` 在大仓库上要跑很久（真机 4136 个文件 / 32 万段首建 140.9 秒），若等结果，保存、定稿、归档都会被它拖住；失败只记日志，不影响保存本身。`doc.search` / `search_local` 每次检索前再按签名（`draft.md` 与 `meta.yaml` 的 inode、大小、mtime）增量同步：签名没变跳过，变了重入，仓库里没了的删掉——所以手改文件、宿主重载后也搜得到最新正文。`doc.reindex` 清库全量重建。
- **R26-6 检索**：`doc.search {q, limit?, stages?}`：`q` 按空白（含全角空格）切词，**一段里每个词都出现才算命中**；有三字以上的词走 FTS5 MATCH（bm25），全是两字词退回 `LIKE`（trigram 对不足 3 字的 MATCH 恒为 0 条，#24 同口径），`mode` 如实写 `fts` / `like` / `fts+like`。返回 `hits:[{doc_id, title, stage, preset, project, para, heading, snippet（≤160 字）}]`、`docs`（命中稿数）与这次同步的 `indexed`。**没有命中返回空列表，不报错**。`stages` 给出时只要这些阶段（归档页只搜归档稿）。
  - **取段上限**：有三字以上的词时 MATCH 最多取 2000 段，再在内存里按全部词（含两字词）过滤去重；全是两字词时**每个词各一条 `LIKE` 在 SQL 里一起 AND**，最多取 `DOC_LIKE_MAX`（4000）段——同时含全部短词的段超过 4000 段时，4000 段以后的取不到（结果最多也只返回 50 条，`DOC_SEARCH_MAX`）。不按第一个词取再在内存筛（第一个词若是常见词，前 4000 段可能全不含后面的词，真命中被挤掉）。
- **R26-7 `search_local` 工具**改走稿库索引（每条带「第 n 段」，冻结与归档稿都在内）；索引出错时退回 #7 的逐篇扫正文，工具不失败。
- **R26-8 中文报错**：#26 的 RPC（`doc.archive` / `doc.search` / `doc.reindex` / `sample.from_doc` / `ppt.*` / `source.exclude`）里非 `DeskError` 的异常（SQLite、文件系统、Git 的英文原文）一律换成「<操作>失败（出错原因已记入插件日志）」，原文只进 `ctx.log.warn`。
- 页面：左栏顶部「文稿 / 归档」两种视图。「文稿」是 #13 的年月树，**不再列归档稿**；「归档」只列归档稿（归档时间新的在前），**数据源与「文稿」不同**（审查退回轮改）：进入「归档」视图、归档成功后、以及在归档视图里收到 `doc.updated` 时，页面单独调 `doc.list {stage:'archived', limit:200}`，有 `next` 就沿游标取完（`archive.mjs listArchived`，最多 100 页＝2 万篇，超了计数后写「只列了前这些」），列表与三个筛选都从这份取。不从「文稿」视图那份 `doc.list {limit:200}`（按更新时间倒序的前 200 篇）里筛——归档稿之后不再更新，最容易被挤出前 200，挤出后会在归档页和筛选里悄悄消失。别的稿变了（`doc.updated` / `changes.added`）时，250ms 内的一串消息合并成一次列表刷新（宿主在页面接上时会补发之前的消息，真机 210 条消息曾引出 558 次 `doc.list`）。可按文体 / 年月 / 项目筛选（选项只出现归档稿里真有的值，空项目记「未填项目」），点开即只读正文（稿纸只读、工具条只有导出、设为范文、派生 PPT、另起新稿）。检索框在「文稿」视图搜全部稿、在「归档」视图只搜归档稿；命中列「《稿名》+ 阶段 + 第 n 段 · 所在标题 + 片段」，点一条打开该稿并在稿纸上定位到那一段。

### 设为范文

- **R26-9** `sample.from_doc {id, preset}`：只接受冻结或归档稿（`not_frozen`）、目标文体要存在（`not_found`）。只读正文（R1），作为 `<稿名>.md` 交给 #23 的 `addSamples`（同一套落盘、统计、`style.measured` 重算与「锁里重读 samples 再追加」），一次提交「设为范文（<稿件 ID>）：<文体>（<id>）← <文件>」。
- **R26-10 不重复入库**：`addSamples` 的 `dedupe` 选项在写锁里按 `samples/*.md` 的内容哈希（统一换行、去尾部空白后的 SHA-256）比对，内容相同的不入库、不提交、**不重写 `preset.yaml`**（提交号、`presets/<id>` 树、`preset.yaml` 与范文文件的字节和修改时间都不变，有用例），返回 `already`（那份范文的路径）与「已经在「<文体>」的范文里…」；同一篇并发点两次只入一次。已有范文不动。设置页上传范文不开 `dedupe`，行为与 #23 相同（同名加 -2）。

### 派生 PPT（逐页稿，交 PPT Master）

- **R26-11 只从定稿派生**：`ppt.prepare {id}` / `ppt.save` 只接受冻结或归档稿（`not_frozen`），且磁盘正文要与冻结记录的哈希一致（`conflict`）。模型调用只能在页面：`ppt.prepare` 给出 outline 角色的生效值（全局 → 文体 → 本稿三层覆盖）、文体 PPT 规则文字与分好块的提示词；页面用 `ctx.host.models.respond` 逐块调用（每块 100 秒超时，思考强度被拒时去掉重试一次），任何一块失败整次失败，不交半份。模型取 outline 角色配的；没配用对话栏当前模型；再没有用宿主目录第一个。
- **分页粒度**：正文按一级结构切节——`#` / `##` 标题，或单独一行的「一、」序号标题；第一个结构标题之前的内容归「<标题>（开篇）」；一节写 1 页（内容多时模型可拆 2 页）。每块不超过 10,000 字正文。
- **R26-12 只含定稿里的事实**：`ppt.save {id, body_hash, outputs[], model?}` 先比 `body_hash`（不符 `stale_base`），再解析每块输出（去代码围栏、找 JSON；`{pages:[…]}` 或裸数组；解析不出 `bad_output`），然后**逐页对回冻结稿**：
  - 数字（`check-core numbersIn`，值 + 单位，中文数字按值换算）必须在正文某段里出现过；
  - 专名：机构名（以 公司 / 集团 / 中心 / 协会 / 委员会 / 政府 / 大学 / 银行 / 博物馆 … 结尾的词，可从左削去前面的字，但削剩不少于「后缀 + 3 字」，免得「上海国际会展中心」削成「会展中心」就算对上）、书名号与引号里的名称、拉丁字母缩写（WCG、G20）、口径库 `lexicon/` 里的全称与简称，都要在正文里原样出现；
  - 对不上：**要点删那一条、讲稿删那一句、标题对不上整页删**，每处删了什么、为什么记进 `removed`；全部页都删光返回 `bad_output`。`paras` 只留正文里真有的段号。每页 `facts` 列出这页用到的数字与专名及其首次出现在正文第几段。
  - **页数上限**：模型给的页数超过 40（`PPT_LIMITS.pages`）时只处理前 40 页，其余**不静默丢**：`removed` 最前面记一条 `{page: 41, field: 'overflow', text: '第 41–N 页：<各页标题>', reason: '只处理前 40 页，其余 M 页未生成'}`，结果条标题写「逐页稿 40 页（只处理前 40 页，其余 M 页未生成）」，提交说明同样写明；这一条不算「正文外事实」的计数。
  - **程序查不了「新增结论」**：回溯只认**数字与专名**。不含数字、专名的编造（如「主要做了若干工作」「成效显著」「群众满意度明显提升」）程序拦不住，只靠提示词「不许新增结论」约束——**结论是否出自定稿由人核**。真机那次被拦下的「主要做了三件事。」是因为含数字「三件」，不是因为程序认出了它是编造的结论。
- **R26-13 文体 PPT 规则当检查项**：沿文体继承链往上，第一层写了非空 `ppt_rules` 的为准（整套，不与父合并），`rules_from` 写明出自哪个预设。规则可写字符串或 `{text, max_pages?, max_bullets?, max_bullet_chars?, max_title_chars?, notes_required?}`；字符串里认得出「不超过 N 页」「每页不超过 N 条」「标题不超过 N 字」「每条（要点）不超过 N 字」「每页都要有讲稿 / 备注」。另有两条内置检查总是跑（每页要点不超过 6 条、标题不超过 30 字）。每条结果 `pass` / `fail`（写明哪一页超了多少）/ `manual`（程序认不出，需人工对照——不当通过）。
- **R26-14 只写 `out/`、只提交 `out/`**（R1：正文、`meta.yaml`、`changes/` 都不动；R5：冻结稿只读）：`out/pages.yaml`（机器读：`doc_id, title, stage, frozen_commit, body_hash, generated_at, model, note, pages[{no, title, bullets, notes, paras, facts}], removed, checks`）与 `out/逐页稿.md`（给人看、也是交给 PPT Master 的源材料：`# 标题`、每页一节 `--- / ## 第 n 页 · 标题 / - 要点 / 讲稿：… / 出处：正文第 n 段`，末尾列未通过与需人工对照的规则）。重新派生覆盖这两个文件。
- **R26-15 交接 PPT Master，不渲染**：插件不生成 pptx、不引任何渲染库。结果条给「导出逐页稿」（`ppt.download` 取 `逐页稿.md`，`which:'yaml'` 取 `pages.yaml`，≤1.3MB 走浏览器下载）与「复制目标路径」（一句「请用 PPT Master 按这份逐页稿生成 PPTX（只用稿里的内容，不要新增事实）：<绝对路径>」，剪贴板不可用时弹出可复制的文字）。
- **拦截路径矩阵**：#26 **不新增任何写 `changes/` 的入口**（`grep -n 'writeRound(' src/server/repo.mjs` 仍只有 `markStale`、`propose`、`proposeRewrite`、`decide` 四处），#25 的润色拦截两条路径（`propose_changes`、`change.rewrite_with` 共用 `polishGuardFor`）不受影响；派生 PPT 与设为范文都不产生「修改」。

### 派生进度与中断（#36）

- **进度面板**（`src/client/pptprogress.mjs` `PptProgress`，放进原来那块结果区 `pptEl`，沿用 `.gd-export` 样式）：一行阶段文字 + 「第 i/N 块」标签 + 「已用 N 秒」+「停止」，下面一条细进度条（按已完成块数算）。阶段依次为 **准备**（`ppt.prepare` 与选模型）→ **生成：第 i/N 块（模型名）**（`runOutline` 每块开始前切）→ **校对与写入**（在发 `ppt.save` 之前先切，免得这次 RPC 期间看着像卡住）→ **完成**；或 **已中断** / 失败。秒数每秒刷新（`setInterval`，任何时候最多一个），阶段或块号一变立即刷新。`aria-live` 只挂在阶段文字上，秒数不进播报区；所以结果区 `pptEl` 本身**不再设 `role=status`**（否则读屏每秒读一次秒数）。
- **改前的真实表现**（main `f714d85`）：点下去先是一行「正在准备逐页稿…」，之后每块开始时换成「正在用 <模型> 写逐页稿（第 i/N 块）…」——块号原本就有；缺的是阶段（看不出在等模型还是在写入）、耗时与停止。
- **中断**：面板上的「停止」→ `AbortController.abort()`。① `runOutline({signal})` 每块开始前查 `signal.aborted`，后面的块不再请求；② 正在等的那一块（以及 `ppt.prepare`、选模型、`models.list` 三个 await）都经 `untilAborted(promise, signal)` 包着，**中断时立即以 `PptAborted` 失败、不等原 promise**（不会等到 100 秒超时）；原 promise 迟到的结果或报错被吞掉；③ `ppt.save` 是唯一写 `out/` 的入口，中断后**不调它**，所以该稿 `out/` 不产生任何新文件、稿件仓库不多提交；`runOutline` 返回后、发 `ppt.save` 前再查一次 `signal.aborted`（停止恰好在最后一块返回时按下也按中断处理）；④ 面板写「已中断，未写入 out/」+「停在第 i/N 块（或准备阶段），用时 N 秒；已发出的那一块请求无法取消，可能仍在宿主后台跑完，结果会被丢弃」，通知同一句（`info`，不按失败报），对话栏里留一条灰色说明（只在对话栏画的就是这篇稿时，`state.chatDoc === id`）；⑤ `finally` 复位 `state.pptBusy`、清 `state.pptRun`、停表，按钮恢复「派生 PPT」，再点从头开始。
- **已发出的请求无法真正取消**：宿主 `ctx.host.models.respond(input)` 没有取消参数（SDK `HOST_API.md`），所以中断只做到「本地不再等」，那一块的网络请求可能仍在宿主后台跑完（照样计用量），结果被丢弃。见《已知限制》55。
- **写入阶段不给停止**：发出 `ppt.save` 后「停止」置灰（悬停写「正在写入 out/，此时已不能中断」）——那一刻停下也拦不住服务端落盘，给按钮只会误导。
- **切稿**：派生进行中切到别的稿 → 进度面板收起、秒表停（`pptFollowDoc`），派生照跑，结束只发通知、结果不画到别的稿（#26 原口径不变）；切回这篇且仍在跑 → 面板接回、秒数按原开始时刻续上。中断说明同样只画进本稿。页面卸载时 `abort()` 并清秒表。
- **失败路径不变**：非中断的报错仍是红框「派生失败：…」+ 错误通知，文字与以前逐字相同。
- 服务端 `ppt.prepare` / `ppt.save` 协议与语义**未改**；`runOutline` 不传 `signal` 时行为与以前相同（仍走 `withTimeout`）。
- 用例 `tests/todo36.test.mjs`（14 条，页面部分切真 `pptFollowDoc` + `derivePpt` 接假宿主）；变异 31 条见 `docs/evidence/todo36-mutations.json`：30 条变红；**M23「中断面板画到别的稿」是等价变异**——`finally` 里 `if (state.id !== id)` 会把 `pptEl` 收起清空，最终状态相同，留着那道判断只为与失败路径同口径。

### 检索召回调优（排除规则）

- 背景：#24 真机本地 6 条命中 5 条是运行日志 `log.md` 及其同步冲突副本，MCP 知识库 9 条里 6 条是 `raw/_staging/` 的 xlsx 转 md 碎片。功能对、召回差。
- **R26-16 排除规则 `exclude`**（`sources.yaml` 的 `fts` / `mcp` 条目）：通配，与 `include` 同一套（`**` 任意层目录、`*` 不跨目录、`?` 单字符）；规则里不带 `/` 时按文件名匹配任意层目录。本地文件库按「相对根目录的路径」匹配，MCP 知识库按命中标题（知识库里的文档路径，如 `raw/_staging/…-xlsx.md`）匹配；命中任一条即不取。
- **R26-17 建议值不写死**：没写 `exclude` 键时读作建议值——本地 `**/log.md`、`**/log.sync-conflict-*`、`**/*.sync-conflict-*`、`**/_staging/**`、`**/副本*`；MCP 知识库 `**/*-xlsx.md`、`**/*.xlsx.md`（`sources-core.mjs DEFAULT_EXCLUDE`）。写了（哪怕 `[]`）就以文件为准；设置页每个本地库 / MCP 知识库下有「排除」文本框（一行一条，可增删、可清空），保存照写（清空写 `[]`）；新增的数据源带上建议值。
- **R26-18 生效位置**：本地库**遍历时不建索引**（重建索引会把已在库里的按「这次没遍历到」删掉）、**检索时再过一遍**（改了规则不用先重建也生效；被排除的不占名额，`excluded` 计数）；MCP 知识库有规则时多取一倍（`MATERIAL_PICK.zzk × 2`），滤掉再截回 6 条；没有规则时与 #24 完全相同。资料块与「测试」结果都写明「按排除规则略去 N 条」（全被略去时写「按「…」检索命中的 N 条都被排除规则略去」）。被排除的条目不进运行指令，也不记进本稿 `sources.yaml`。
- **R26-19 一键「不再从这个文件取」**：设置页「测试」结果每条本地 / MCP 知识库命中（wiki 页除外）带这个按钮，调 `source.exclude {id, path}`：本地命中的绝对路径（可带 `~`）换成相对所在根目录的路径，原样作一条规则（只排除这一个文件），写 `sources.yaml` 并提交「更新数据源配置」；已被现有规则命中的不改文件，返回 `added:false` 与那条规则。有未保存的修改时页面先要求保存。
  - **在写锁里读、判、写**（审查退回轮改，`sources.mjs addExcludeRule`）：与设置页整套保存（`saveSources`）同一把锁，锁里重读 `sources.yaml` 再改，设置页同时保存的改动不会被锁外读到的旧副本盖掉。
  - **只改这一个数据源**：这个数据源原来没写 `exclude` 键（读作建议值）时，先把建议值展开写进去再加这一条（否则加一条规则会把建议值丢掉）；**文件里其他数据源一个字不动**——其他本地库、MCP 知识库仍不带 `exclude` 键，继续按建议值。`sources.yaml` 还不存在或解析失败（读到的是出厂登记）时只能整份写出，这时也只有这一个数据源带 `exclude` 键。对比：设置页「保存」是整套保存，页面会把每个本地库 / MCP 知识库的排除规则（含建议值）都显式写进文件。

## 核实与润色（#25，设计文档 §5.2、§8、§13 建议一与二）

### 独立核实会话（`verify.start`）

- 每点一次「开核实」就新建一条宿主会话（标题「公文写作台 · <标题> · 核实」，新建即归档），**不复用起草会话，也不复用上一次的核实会话**；会话 ID 写进 `meta.yaml` 的 `verify_session_id`，阶段转 `verify`，一次提交「开核实：标题（核实会话 <id>）」。起草会话的 `session_id`/`agent_sessions` 不动。冻结稿拒绝（`frozen`），正文为空拒绝。
- **核实令牌**（审查退回轮补）：每次开核实生成一个 32 位十六进制令牌，原文只写进这条核实会话的运行指令（`verify_token：…`），`meta.yaml` 只存 `verify_token_sha256`；再开一次核实即换新令牌、旧令牌作废。`submit_review` 必须带 `verify_token` 且哈希对上，否则 `session_mismatch`。这是「独立核实会话」在 **Hermes 等拿不到会话身份（`surface=ui`，`identity.sessionId` 为空）** 时的保障：起草会话的指令里没有令牌，交不了清单。残余：令牌在核实会话的运行指令（宿主会话记录）里是明文，起草会话的模型读不到别的会话，但人看得到；它防误交，不防有意冒用。
- **开核实不经闸门、不动闸门**：润色阶段点「开核实」直接转 `verify`（重新核实本来就是为了重过核实闸），`gates` 三道记录原样保留、照当前正文哈希判定——正文没改就仍然有效，回润色不受阻；正文改过则三道都是「需重过」。用例 `tests/verify.test.mjs`「润色阶段点『开核实』（审查缺口 3）…」。
- 返回的 `instructions`（`src/server/review.mjs` 的 `verifyInstructions`）**只含**：本稿 ID / 标题 / `body_hash`、核实规则、带段号的正文、本稿 `sources.yaml`（来源清单）、本稿用的数据台账、文体硬规则（`level: must`）。**不含**起稿要求（`brief`）、起草会话的对话、修改记录、范文与「建议」级规则。各部分预算（`VERIFY_BUDGET`）：硬规则 2000、台账 2000、来源 4000 字，超出截短并写明「……（<部分>超出 N 字，以下略）」；正文占剩余篇幅，超长时只列前若干字并写明「完整正文用读稿工具读」（#42 起不写原名）；全文不超过 `INSTRUCTIONS_MAX`（20000）。起草的上下文包（`buildContextPack`、`CONTEXT_MAX_CHARS`）本期**没有加块**，截断顺序不变。
- 核实规则的工具名（#42）：同起草指令第 0 条——先有一条「认工具」总则（按 `document` / `review` / `local` 片段认，找不到原名不等于缺失，确实对不上只说「本轮没拿到写作台工具：写作台会改用无工具模式，请点「用无工具模式重发本轮」；原因见设置页「Hermes 运行时」」——#55 改，见「运行指令」第 0 条），其余各条写「读稿工具（名字含 `document`，如 `get_document` 或 `get_udocument`）」「交核实清单工具（名字含 `review`，如 `submit_review` 或 `submit_ureview`）」这类三件套；超长正文的截短注明写「完整正文用读稿工具读」。页面发的那句核实提示词 `VERIFY_PROMPT` 也不点原名（「核完用写作台的交核实清单工具提交问题清单」）。
- 核实用模型：`roles.yaml` 的 `verify` 角色配了模型就用它（可与起草不同），没配跟随对话栏。`verify` 的权限只能是 `read`（`roles.mjs` 硬校验，`roles.save` 拒绝 `propose`）；`verify.start` 输出的 `role.permission` 固定 `read`。页面把本次实际模型作为 `by` 报给 `verify.start`，清单按它记 `by`（只在内存里；宿主重载后按 `submit_review` 自报的 `model` 记）。
- 页面拿到会话与指令后自己 `sessions.connect` + `run` 一次（提示语 `VERIFY_PROMPT`），流式文字显示在核实台；运行结束或收到 `review.updated` 即重读清单。页面等待上限 10 分钟（`VERIFY_WAIT_MS`），到点只停止等待，不中断宿主会话。
- **一次核实运行的终态（#53）**：不再是「没报错就写『核实完成』」。`src/client/review.mjs` 的 `verifyOutcome(run, verify.get 结果)` 依次判：
  1. `running` 核实中；`failed` 运行报错 / 停止 / 等满 10 分钟（标题「核实运行失败：…」，原样）；
  2. `done`：`verify.get` 的 `rounds` 里有一份 `session_id` 等于**这次核实会话**的清单——只有这时才写「核实完成 · <模型> · 第 N 份清单」；那份清单提交后正文又改过（`body_hash` 不等于当前）时加一句「这份清单提交之后正文又改过…要按当前正文重开核实」。交了清单优先：交完又说了兜底话术也算完成。
  3. `no_tools`：没交清单，且这一轮**没拿到写作台工具**——判据就是对话用的 `toolMissingRound`（这一轮 `tool.started` 里没有名字含 `document`/`changes`/`local` 的写作台工具、流式文字或 `run.completed.output` 任一处含 `TOOL_MISSING_MARK`；#55 起任何 Agent 都判），不另写一份；#55 的无工具核实那一轮本来就没有工具，不判 `no_tools`。标题「核实没做成（没拿到写作台工具） · <模型>」，说明写宿主侧原因（`runtimeNote`，与设置页「Hermes 运行时」同一条结论）与出路「点『用无工具模式重开核实』——正文随指令下发，清单写在回复里由写作台代交」，按钮「用无工具模式重开核实」（`data-act=verify-restart-notools`，`startVerify({ noTools: true })`，不换 Agent）。#55 取代了原来的「切到内置 Ekko 再核实，或等宿主重启 Hermes 执行进程后再核」。同时 `state.noTools.mark(稿件, Agent)`（与对话同一份 30 分钟标记），于是下一次「开核实」**自动走无工具核实**（#53 时是被守卫拦下、不开会话；#55 起不再拦）。结束时已切到别的稿也按原稿 `verify.get` 判、标记原稿。
  4. `bad_review`（#55，只出现在无工具核实）：回复里有 `gongwen-review` 清单代码块，但写作台读不出来（`parseReviewReply` 报错：JSON 坏、字段缺失、严重度不认识、超长、写了不止一个代码块……）。标题「核实给了清单但格式不对 · <模型>」，说明「模型在回复里写了清单代码块（gongwen-review），但写作台读不出来：<哪里不对>。这份清单一条都没有交上去；闸门不受影响。可点「重开核实」再核一次。」，样式按「坏」（红）；与「只回了文字」（下一条）是两种终态、文案不同。
  5. `no_review`：流正常结束、没交清单、也不是没拿到工具（模型只回了文字，或交清单被拒——如核实中阶段被切走、正文被改、被定稿）。标题「核实跑完了，但没有交清单 · <模型>」，说明分两种：这一轮没调用过交清单工具（名字含 `review`，`isReviewTool`）写「模型只回了文字、没有调用交清单工具」，调用过但被拒（真机实测：核实中阶段被切回起草 →【不在核实阶段，清单未提交】、核实中被定稿 →【已定稿，清单未提交】）写「调用过交清单工具但没有交成（被写作台拒绝，原因见下方助手原话）」；后接「清单页仍为空（已有旧清单时写『这一轮没有新清单』）；闸门不受影响」并给「重开核实」。（#55 无工具核实那一轮：没写清单代码块写「模型只回了文字、没有写清单代码块（gongwen-review）」；按格式交了但被 `verify.submit_text` 拒绝写「按格式交了清单，但被写作台拒绝（<服务端原文>）」。）
  - **为什么按「提交清单的会话」认，不按清单份数或最新一份的 `body_hash`**：每次「开核实」都新建会话，清单记的 `session_id` 是提交它的核实会话（Hermes 不带会话身份时记 `meta.verify_session_id`，即这次 `verify.start` 新建的那条，见 `submitReview`）。按「最新一份 `body_hash` 等于当前正文」认，会把「正文没改、再开一次核实却没交」误判成完成；按份数前后对比则要在开跑前多读一次。边界：核实期间正文被改——模型照旧正文交清单会被 `stale_base` 拒（`no_review`）；若模型重读后按新正文交上来则是 `done`。不需要任何 RPC 加字段。
  - **核实实际跑在哪个 Agent**（#55 改）：`verify.start` 恒带对话栏所选的执行 Agent（唯一执行者 Hermes），不再有「页面不带 agent、服务端按核实角色建会话」的形状（契约里 `agent` 也不再收 `ekko`）。核实角色给这个 Agent 配了模型就用它（等级也取角色的），否则跟随对话栏；Hermes 在新开的核实会话上先 `setModel` 再跑，清单 `by` 记的就是真跑的模型（#53 时记下、本卡顺手修掉的旧口径：Hermes 核实会话一直按 Hermes 默认模型跑，`by` 却记对话栏的模型）。#53 的「对话栏是内置 Ekko、核实角色是 Hermes」那套改道与一次性旗标 `state.verifyForce` 随内置 Ekko 一起删除。
  - **样式**：每种终态一个类 `st-<终态>`，左边框 + 标题色区分（完成绿、没交清单琥珀、没工具与失败红，没工具与失败同时保留旧的 `bad`）；`data-outcome` 写终态名供取证。
  - **定稿后的旧记录**：面板里那条运行记录只在页面内存里（换页 / 刷新即无）。稿件已定稿或归档时保留它但标题加「定稿前的核实 · 」、末尾带「· <北京时间> 结束」、整栏变淡加虚线框，且不给任何重开出口（定稿稿不再核实）；核实运行期间被定稿的那一次照实显示「核实中」，结束后同样按上面几种判（`submit_review` 被拒，通常是 `no_review`）。
  - **清单页空态**跟着上方终态写：`no_tools` →「还没有核实清单：上方那次核实没拿到写作台工具，没有交清单。」；`bad_review` →「还没有核实清单：上方那次核实给了清单，但格式不对，没有交上。」（#55）；`no_review` →「还没有核实清单：上方那次核实跑完了，但没有交上清单。」；定稿稿没有清单 →「本稿已定稿，不再核实；要再核请另起新稿。」；其余仍是原来的「点『开核实』…」。
  - **闸门语义不变**：`passGate`、`missingGates`、`GATES_BEFORE` 一字未动（`tests/todo53.test.mjs` 按源码指纹锁住），「核实闸」仍只认按当前正文的清单，与面板写什么无关。用例与变异见 `tests/todo53.test.mjs`、`docs/evidence/todo53-mutations.json`。

### 无工具核实（#55，`gongwen-review` 围栏 + `verify.submit_text`）

宿主 Hermes 的 MCP 挂掉时（#56 就是 hermes-agent 升级挂的，以后还会再挂），核实会话连读稿工具都没有，#53 只能报「核实没做成」。#55 给核实一条不靠工具的路：**围栏是无工具时唯一的活路，不是过渡方案**。

- **什么时候走**：页面认定这个 Agent 在本稿拿不到写作台工具（`NoToolsMarks` 有效标记，与对话同一份；由对话或上一次核实的 `no_tools` 打上），或用户点了「用无工具模式重开核实」（标记过期了也续上）。开核实时提示一句「执行 Agent「Hermes」在本稿拿不到写作台工具，这次用无工具模式核实……」。
- **指令**（`verify.start` 输入 `no_tools: true` → `verifyInstructions({ noTools: true })` 的无工具变体，`src/server/review.mjs`）：开头与工具版相同（本稿 ID、标题、`body_hash`、`verify_token`），随后 `VERIFY_NO_TOOLS_LEAD`「本轮宿主没有给你任何工具（读稿、交清单、检索都没有），正文已随本指令下发……」；规则 1 只出清单不改稿（不要输出 `gongwen-changes`）；2 依据只能来自来源清单、数据台账与【正文】本身，**`VERIFY_NO_SEARCH_RULE`「本轮没有检索工具，只用下面已给的来源清单、数据台账与正文；不要声称查过网页、资料库或其他文件」**，找不到出处记「无出处」；3 清单写进回复里**一个** ` ```gongwen-review ` 代码块，内容是 JSON 对象 `{"verify_token", "summary", "issues": [{"para", "quote", "issue", "basis", "severity"}]}`——字段与 `submit_review` 入参一一对应（`doc_id`、`base_hash` 由页面补），没有问题也写、`issues` 为空数组；4 块外两三句话；5 不调任何工具、不碰宿主任务类工具。**不提任何工具名**。正文用 `noToolsBody`（与 #45 同一截短口径：整段截、注明「后面的段落没有下发，不要对它们列问题」）；来源清单、台账、硬规则三块与工具版同一份拼法与预算（`verifyBlocks`，按 `VERIFY_BUDGET` 截短，算在固定部分里，所以正文篇幅 = 20000 − 开头规则与三块 − 200，不再额外扣 `NO_TOOLS_PACK_ROOM`——那是给起草上下文包留的）。工具版输出除兜底话术那一句外逐字不变（`tests/fixtures/todo55-verify-golden.json`，快照取自 392679d）。用户消息是 `VERIFY_PROMPT_NO_TOOLS`（核实会话每次新开，第一轮的运行指令一定生效，正文不在用户消息里重复）。
- **围栏标签**：`gongwen-review`（常量 `REVIEW_FENCE`，`src/server/toolnames.mjs`）。与起草的 `gongwen-changes` 互不误认：两者共用 `fenceRe(tag)`，标签后只许空白再换行，`parseChangesReply` 不认清单块、`parseReviewReply` 不认修改块。
- **页面解析**（`parseReviewReply`，`src/client/notools.mjs`）：核实结束（`run.completed`）后取 `run.completed.output`（为空才用流式文字）。`{found:false}`＝回复里根本没提这个格式（只回了文字，终态 `no_review`）；`{found:true, error}`＝给了清单但格式不对（提到标签却没有成对围栏、不止一个清单块、JSON 坏、不是对象、缺 `verify_token`、缺 `issues` 数组、超过 100 条、`summary` 不是 ≤2000 字的文字、某条 `para` 不是非负整数 / `quote` 不是字符串或超 300 字 / `issue` 为空或超 1000 字 / `basis` 不是 ≤500 字的文字 / `severity` 不是 high·medium·low），终态 `bad_review`，**一条都不交**；`{found:true, review}`＝合格，只取已知字段。
- **代交**（`verify.submit_text`，`verifySubmitTextInput {id, session_id, base_hash, verify_token, issues, summary?}` → `verifySubmitTextOutput {ok, message, error?, body_hash?, round?, count?}`）：`base_hash` 用 `verify.start` 回的下发正文哈希，`session_id` 是这次核实会话，`verify_token` 是模型从指令里抄回的令牌（证明清单出自这次核实的运行指令，起草对话交不了）。服务端**只调 `submitReview`**——与 `submit_review` 工具同一个函数、同一份闸门（已定稿 → `stage_forbidden`、不在核实阶段 → `stage_forbidden`、会话 ID 不是本稿核实会话或令牌对不上 → `session_mismatch`、正文改过 → `stale_base`），handler 里不另写任何判定；唯一差别是给每条问题记 `via: 'no_tools'`。被拒 `ok:false`、`error`、`message`（与工具返回的文字逐字相同，以【…清单未提交】开头），什么都不写；成功写 `review/NNN.yaml`、发 `review.updated`。页面随后 `verify.get`，按 #53 原判据（清单的 `session_id` 是这次核实会话）认成 `done`，标题「核实完成 · <模型> · 第 N 份清单（无工具模式）」，说明「这份清单由无工具模式交上：模型没有工具，只核了随指令下发的正文、来源清单与台账，没有检索；条目标「无工具」」。
- **清单条目的来源**：`review/NNN.yaml` 的问题新增可选 `via`（只有 `no_tools` 一种取值，`normalizeIssue` 只认它）；工具交的与 #55 之前的旧清单没有这个键。核实台「原文对清单」里 `via=no_tools` 的条目多一个「无工具」小标签（`data-via=no_tools`）。
- **闸门语义零改动**：`passGate`、`missingGates`、`GATES_BEFORE` 一字未动（`tests/todo53.test.mjs` 源码指纹仍过）；`submitReview` 只多了一个可选参数 `via`（不传时与 #55 之前逐字相同）。
- **残余风险**：32 位核实令牌要靠模型原样抄回，抄错会被 `session_mismatch` 拒绝（终态 `no_review`，说明里带服务端原文），不会静默。用例 `tests/todo55.test.mjs`、`tests/todo53.test.mjs`（#55 接线段）、`tests/review-ui.test.mjs`。

### 核实清单（`review/NNN.yaml`，工具 `submit_review`）

- 文件：`{round, body_hash, session_id, created_at, summary, by?, issues: [{id: v1…, para, quote, issue, basis, severity: high|medium|low, status: open|ack|resolved, located, status_at?}]}`，一次核实一份，三位序号。坏文件读时跳过、不覆盖。格式选「一档一份」而不是追加单文件：每次核实对应一个正文哈希，旧清单原样留档，不会被下一次核实改写。
- `submit_review` 依次拒绝（`content` 只写给人看、以固定标记开头，核实指令第 4 条按标记处理，同 `REFUSAL_MARK` 的做法，标记在 `REVIEW_MARK`）：已定稿 `【已定稿，清单未提交】`；不在核实阶段 `【不在核实阶段，清单未提交】`；调用身份带 `sessionId` 且不是本稿 `verify_session_id`（例如起草会话来交）`【不是本稿的核实会话，清单未提交】`（`session_mismatch`）；`base_hash` 与当前正文不符 `【正文已变化，清单未提交】`（`stale_base`）。身份不带会话 ID（`surface=ui`，见「MCP 工具」已知缺口）时会话 ID 这一层放行，靠下一层核实令牌拦（见上）：令牌不对、或稿件没有令牌记录（没点过「开核实」、手动切到核实阶段）一律 `session_mismatch`，文案「【不是本稿的核实会话，清单未提交】…核实令牌对不上…」。
- 每条按 `para` + `quote` 用 `relocate` 重新定位：对上了改记真实段号；对不上照样记下、`located: false`（问题本身可能就是「这句没有出处」）。
- **R2**：`submit_review` 只写 `review/`，`draft.md`、`changes/`、`body_hash` 一字不动。核实阶段 `change.decide accept` 仍拒绝（`stage_forbidden: 核实阶段不改稿`，`repo.mjs` 原有那一行不变），`change.rewrite_with` 仍以 `【核实阶段，修改未提交】` 拒绝；另外**核实会话自己调 `propose_changes` 一律拒绝**（`stage_forbidden`，`【核实阶段，修改未提交】这是本稿的独立核实会话…`），哪怕阶段已切回起草。
- `get_document`、`search_local` 接受核实会话的调用（绑定校验对 `verify_session_id` 放行）。
- `verify.ack {id, round, issue_ids, status}`：标为已知悉 `ack` / 已解决 `resolved` / 重新打开 `open`，只改该份清单文件，一次提交；冻结稿拒绝。

### 闸门（`meta.yaml` 的 `gates`）

- 三道闸 `verify`、`polish`、`check` 各记 `{passed_at, body_hash}`：过闸时写**当时的正文哈希**。读出时按当前正文哈希判定：没记录 `none`（未过）、哈希相同 `valid`（已过）、不同 `stale`（作废，需重过）。正文一改（人保存、接受修改）所有已过的闸自动作废，不需要另写文件。
- 怎么过：
  - 核实：`gate.pass {gate:'verify'}`，要有一份 `body_hash` 等于当前正文的核实清单，且其中 `severity: high` 的问题都不是 `open`；否则 `gate_blocked` 说明原因。
  - 润色：`gate.pass {gate:'polish'}`，要在润色阶段、没有待处理修改、且校验闸有效（§8.2「润色先过校验」）。
  - 校验：`check.run` 完成时自动写——没有 `error` 级问题记为通过，有则把记录清空（`passed_at/body_hash: null`）。校验期间正文又改过的，这次结果不记闸门（`stale_base`）。
- 哪些闸必过由文体预设决定：`preset.yaml` 的 `gates.verify|polish|check: required | optional`（沿 `extends` 继承，子覆盖父；读不到按 `optional`）。`doc.set_stage` 去润色要核实闸，`doc.freeze` 要三道闸，**只拦 `required` 的**；`optional` 的闸作废了照样在界面上显示「需重过」，但不拦。**出厂「空白」预设三道闸都是 `optional`（`src/server/presets.mjs` `presetTemplate`），所以默认配置下 `doc.set_stage` / `doc.freeze` 不会因闸门作废而拒绝，只在工具条与核实台显示「需重过」；要拦，得在文体预设里把对应闸改成 `required`。**拒绝文案形如 `gate_required: 还不能进入「润色」：核实闸门已作废（正文在通过之后改过），需重过。…`。判定在写锁里、按当时正文做。
- 界面：工具条标题旁三枚小标签「核实·已过 / 润色·未过 / 校验·需重过」（需重过为红色，必过的带细框），点开右栏「核实」；核实台顶部同样一行。每次读稿、保存后都重读。

### 自动校验（`check.run`，不经模型）

- 后台任务（`task.get`，`kind: 'check'`，挂插件级中止信号），结果在 `taskState.check`，也写 `review/check.yaml`，与校验闸同一次提交「闸门通过 / 闸门未过：标题 · 校验」。冻结稿只算不写（`gate_written: false`、`commit: ''`，不提交）。
- 每条 `{id, kind: number|name|style, level: error|warn|info, para, quote(所在句子), message, basis, rule_id?}`，编号 `n1…`/`m1…`/`s1…`，按段号排序；页面点一条定位稿纸。
- **数字一致性**（`check-core.mjs` 的 `checkNumbers`）：
  - 对台账：每项的名目（`key` 与 `aliases`）在正文里出现时，取紧挨在名目前、自带单位的数字（「6 个展馆」），否则取名目后同一分句 24 字以内的第一个数字（「观展人次达 118 万」）。数值（含万/亿倍数）不同 → `error`；单位不同（「处」对「个」）→ `error`；值相同但写法不同（「六个」对台账「6 个」）→ `info`，提醒统一写法——**不因等价而静默放过**。
  - 对来源清单：正文数字前的名目（同一分句的连续汉字，剥掉「达、为、约、共…」等尾字，取后 2–6 字），在来源 `quote` 里找它的后缀（从长到短，至少 4 字；名目不足 4 字则只用全名目），后面跟着的数字值不同 → `error`，依据写来源编号、出处与原文；说明里的名目写同一处能对上的最短后缀（「观展人次」，不写「漫节观展人次」）。单位不同的不比（口径不同）。名目前不带单位的数字（「2025 年观展人次」里的 2025）不算名目的数字。
  - 汉字数字：「六」「十二」「一百零五」「三万」「三亿五千万」按值换算；年份式「二〇二六」逐位读；只有「万/百」没有数字字的（「数万人」）不是确数；单个「一」紧跟在汉字后（「统一部署」）不当数字。
- **专名口径**（`checkNames`）：一组说法在全文出现两种以上写法时，把少数写法（次数少的；口径库给了全称就以全称为准）的每一处报 `warn`，说明里列出全文各写法次数。组的来源：口径库 `lexicon/*.yaml` 的 `names`（`[{name: 全称, aliases: [简称…]}]`，文件是列表或含 `names` 列表的映射；读不出的文件跳过并报）、内置「本单位自称」（我司 / 我公司 / 本公司）、自动识别同一主干的「××有限公司」与「××公司」。长说法先占位，落在长说法里的短说法不重复计。
- **文体规则 `check: program`**（`checkStyle`）：按规则文字认检查器——不用表格与列表符号（表格行、`- `/`1.` 行）、数字用阿拉伯数字（带单位的汉字数字；「一个」「两个」这类定型短语除外）、金额统一万元两位小数（单位为「元」的金额必须写成 `x.xx万元`）、不用第一人称（我们 / 咱们 / 「我」；「我国」「我省」「我司」等除外）、不用感叹号。`must` → `error`，`should` → `warn`。认不出的规则进 `skipped` 并写明原因，**不静默**。`check: model` 的不跑。
- 结果另有 `ledger_file`（用了哪份台账）与 `problems`（台账、来源清单、口径库读不出的中文说明）。

### 润色拦截（§8.3 第 1 条）

润色阶段两条能产生修改的入口都过同一个拦截函数（`src/server/index.mjs` 的 `polishGuardFor`，内部调 `check-core.mjs` 的 `polishGuard`，不复制逻辑）：`propose_changes` 逐条比；`change.rewrite_with`（落库，`check:false`）比那一条，被拦时返回 `status:'blocked'`、`message`「新版被自动校验拦截（…）」，条目照样写进 `changes/`、`status: blocked`。比的是 `quote` 与 `after`：数字（值 + 单位）的多重集合不同 → `blocked_by: number_changed`；口径库与内置自称各说法的出现次数不同 → `name_changed`。只改写法（「六个」→「6 个」）不拦。被拦的条目照样写进本轮（`status: blocked`、`block_reason` 写原文与修改后各是哪些数字 / 专名），工具返回文字末尾写明「其中 N 条被自动校验拦截、不会写入正文：…」；起草阶段不拦。**专名口径**：拦截用的说法组 = 口径库 `lexicon/*.yaml` 的 `names` + **内置「本单位自称」（我司 / 我公司 / 本公司，`BUILTIN_NAME_GROUPS`）**，所以口径库为空时「我司 ↔ 本公司」互换在润色阶段照样拦；口径库之外、也不是本单位自称的专名（没登记的人名、项目名等）润色阶段不拦，只由 `check.run` 报（「××有限公司 / ××公司」自动识别）。页面「修改」把被拦的条目画成红框卡片，只有「知道了」；「全部接受」只接受待处理的条目。

拦截路径（能产生「修改」的入口，审查退回轮自检）：

| 入口 | 润色阶段是否过拦截 | 由谁拦 | 用例 |
| --- | --- | --- | --- |
| `propose_changes`（Hermes / dsh 同一工具） | 是 | `polishGuardFor` → `repo.propose(guard)` | `verify.test`「润色拦截：润色阶段改了数字或专名的修改记 blocked…」「口径库 lexicon/*.yaml…」 |
| `change.rewrite_with`（`check:false` 落库） | 是 | 同一个 `polishGuardFor` → `repo.proposeRewrite(guard)` | `verify.test`「换模型重写（审查必改）…」 |
| `change.rewrite_with`（`check:true`） | 不需要：不写任何文件 | — | 同上（断言 `status:'ok'`） |
| `change.decide accept` | 不另判：只认 `pending`，`blocked` 接受不了 | `repo.decide` | 「润色拦截…」「换模型重写…」（接受后正文不变） |
| 起草阶段提出、仍 `pending` 的修改，切到润色后再接受 | **不拦**：拦截按提出时的阶段判，起草阶段的修改按起草规则 | — | 设计如此，记在这里 |
| 人在稿纸上直接改并保存（`doc.save`） | **不拦**：人工改稿由人负责；正文一变闸门作废，`check.run` 会报数字不一致 | — | 「自动校验 check.run…」 |
| `submit_review` / `opinion.*` / `ledger.save` | 不产生修改，不碰 `draft.md` | — | 「核实清单…一字不动（R2）」等 |

### 三种对照视图（右栏「核实」）

- **原文对清单**：中栏稿纸、右栏清单；点一条定位稿纸对应段（`paraTarget`：先按原文片段去空白后前 24 字找块，再按段号，标题不计）并闪一下。不是按当前正文做的清单标「正文已改过（这份清单对应旧版）」。
- **本稿对来源**（`verify.sources`，`matchSources`）：每条来源在正文里对上的段落——名目与数字一致 `number`、名目对上数字不同 `conflict`、原文重合 ≥10 字 `text`、来源条目自己记了段号 `used_in`；对不上的来源编号列 `unmatched`。`sources.yaml` 读不出时返回 `problem`，不当空表。
- **本轮对上一版**（`doc.diff {id, from?}`）：从该稿 `draft.md` 的 Git 历史取正文有变化的版本（按哈希去重，新的在前，最多 30 个；`from` 省略取最近一个与当前不同的），按段最长公共子序列对齐（删与增配成「改」），最多 300 段；页面段内逐字比较，**红删绿增**（设计 §10.3）。说明：任务书称 `@codemirror/merge` 已在依赖里，核对 `node_modules/@codemirror/` 与 `package-lock.json` 均没有；本期不新增依赖，改用 `src/client/review.mjs` 的 `charDiff` 自绘（即设计 §12 V4 写的替代路径）。

### 数据台账（仓库根 `ledger/`，§13 建议一）

- 一个项目一份：本稿 `meta.project` 不空用 `ledger/<项目短名>.yaml`，为空用 `ledger/common.yaml`。放仓库根是为了跨稿复用：同一项目的汇报、总结、投审会材料对同一本账。
- 文件：`items: [{key, value, unit, source_ref, note, aliases?, confirmed_at?}]`；`value` 配 `unit` 必须能读成一个数字（「118」+「万人次」）。`ledger.save` 整表替换 `items`，同名目条目保留文件里的其他自定义字段，`items` 以外的键原样保留；名目重复、数值读不成数字整批不写；文件存在但不是合法的 YAML 映射时拒绝、不覆盖。原子写，一次提交「数据台账：<文件>（N 项）」。
- 用在：核实会话指令（「数据台账」一段）、自动校验的数字一致性。本期不进起草上下文包。

### 领导意见回流（`review/opinions.yaml`，§13 建议一、二）

- `opinion.add {id, before, after, note?, para?}`：记一条 `{id: o<n>, para, before, after, note, created_at, status: open, candidate: {text, level: should, check: model}, dup}`。候选文字：有说明用说明；原文与改后都不超过 30 字写成「用「改后」，不用「原文」」；只删不改写成「不写「原文」这类内容」；其余「参照领导改法：原「…」改为「…」」。`dup` 是重复提示（设计 §13「规则保鲜」）：与本稿文体（继承后）的现有规则、以及其他待定候选比，字符二元组相似度 ≥0.5 或互相包含的，最多 3 条。
- **只提案**：`opinion.add` 不碰 `preset.yaml`。人点「加入文体规则」（`opinion.adopt`，可改文字与级别）才把规则追加进本稿文体 `presets/<id>/preset.yaml` 的 `rules`（在写锁里按文件现值追加，id 为 `op-<n>`，带 `basis: [{at: 领导意见, quote}]`，其余键与注释不动），再把意见标 `adopted` 并记下规则编号与提交。`opinion.dismiss` 标 `dismissed`。已处理的不能重复处理。
- 意见列表在写锁里按文件现值改（并发两次记录都在）；文件读不出时拒绝写入，不覆盖。冻结稿也能记（只写 `review/opinions.yaml`，正文与 `meta.yaml` 不动）——批回的意见通常在定稿送审之后。入口：核实台「领导意见」，原文可从稿纸划选后点「带入划选」。

### 中文报错

本期 13 个 RPC 统一包一层（`rpc25`）：非 `DeskError` 的异常（文件系统、Git、YAML 的英文原文）换成「<操作>失败（出错原因已记入插件日志）」，原文只进 `ctx.log.warn`（`humanError`）。自动校验任务的失败同样处理。

## 知识底座（#24，设计文档 §7）

### 数据源登记（仓库根 `sources.yaml`）

- 列表，**顺序即优先级**（§7.1）。字段：`id`（小写字母、数字、连字符）、`type`、`name`、`enabled`；`fts` 另有 `roots`（可写 `~/…`）、`include`（只认 `**` / `*` / `?`，默认 `**/*.md`）；`mcp` 另有 `url`、`mode`（`hybrid`/`semantic`/`keyword`，默认 hybrid）、`wiki`（起草前是否同时查 wiki，默认 true）。设计稿写法 `always: true` / `default: false` 读作 `enabled`，保存时统一写成 `enabled`。
- 六类：`folder-of-doc` 本稿资料（总是启用、不能删）、`fts` 本地文件库、`mcp` MCP 知识库等 MCP 数据源、`http-kb` HTTP 知识库（#59：Dify / RAGFlow / FastGPT / 通用 REST）、`preset-samples` 范文（#23 范文节选负责，这里只登记）、`host-tool` 联网（本期只登记、不启用）。本稿资料、范文、联网各只能一个；`fts`、`mcp`、`http-kb` 可增删多个。
- #59 新增字段（全部可选，缺省值见下）：`mcp` 另有 `mcp_preset`（`weknora` 缺省 / `generic`）与 generic 专用的 `tool_name`、`query_param`（缺省 `query`）、`limit_param`（缺省空＝不传条数）、`extra_args`（固定参数键值表，JSON ≤ 2000 字）；`http-kb` 有 `provider`（`dify` / `ragflow` / `fastgpt` / `custom`，缺省或不认识读作 `custom` 并记问题）、`url`、`dataset_ids`（手写的单个 `dataset_id` 也认）、`top_k`（1–20，缺省 6），`custom` 另有 `method`（GET/POST，缺省 POST）、`headers`、`body_template`、`result_path`（缺省 `results`）、`title_field`（`title`）、`content_field`（`content`）、`score_field`（`score`）。字段说明逐条见契约 `sourceRow`。
- **不存在时不建文件**：按出厂登记读（doc / local〔#57 起无根目录、不启用〕/ zzk〔名称「MCP 知识库」，端点空、不启用〕/ sample / web〔关〕；不启用的不检索、资料块里不出现），第一次在设置页保存才写入并提交「更新数据源配置」。保存整表校验（ID、重复、单例类型、启用的本地文件库要有根目录、端点 http(s)），有问题整批不写；只改上面这些已知字段，同 ID 条目的其他手写键原样保留（注释不保留）。
- 读到的问题（ID 不合法、类型不认识、重复、缺本稿资料……）按规则忽略或补齐，并在 `source.list.problems` 里写明，设置页红字显示。

### 令牌（只写不读）

- MCP 知识库令牌与 #59 HTTP 知识库的 API Key 只存插件私有目录 `source-secrets.json`（`{数据源 ID: 令牌}`，原子写、0600），**不进 `sources.yaml`、不进任何提交、不打进日志、不经 RPC 回传**：`source.list` / `source.save` 只给 `token_set` 布尔，界面只显示「已配置 / 未配置」。`source.save` 的 `tokens` 只接受登记里的 `mcp` 与 `http-kb` 数据源（别的类型报「令牌只能配给 MCP 数据源或 HTTP 知识库」）；`clear_tokens` 清除；从登记里删掉的数据源，令牌一并删。`sourceRow` 契约没有令牌字段，带了即被拒。
- 令牌只放进请求头 `Authorization: Bearer …`；`McpReadClient` 不把令牌挂成实例属性（闭包），错误文案全部由插件拼成中文，不含令牌与请求头。客户端缓存的键是「端点 + 令牌」的 SHA-256，不存令牌原文。
- **宿主侧未核实**：令牌经 `source.save` 的 RPC 入参（`tokens[].token`）从页面传到后端。宿主会不会把 RPC 入参记进它自己的日志（请求日志、调试日志、错误日志），插件这边管不到、也**没有核实过**；#24 真机取证只扫了隔离宿主 `server.log` 与插件侧文件，没有在其中找到令牌，但这不等于证明宿主任何情况下都不记入参。在宿主文档或源码确认之前，按「可能被宿主记下」对待：令牌泄露风险评估时把宿主日志算进去，换令牌后旧令牌应在MCP 知识库后台作废。

### 本地文件库（`fts`）

- `node:sqlite` 内置模块（不加依赖），每个 `fts` 数据源一个库 `dataDir/index/<id>.sqlite`：`files(path, root, mtime, size, segs)` + FTS5 `segs(text, path, line, para, heading; tokenize='trigram')`。
- 遍历：只认 `include` 命中的文件，不跟随软链接，跳过隐藏目录（`.git`、`.venv`、`.obsidian`…）与 `node_modules`；`.md` 超过 4 MB、其他格式原件超过 20 MB（`DOC_FILE_MAX_BYTES`）的不建（计入 `too_large`）。
- **多格式（#59）**：`.md` / `.markdown` 按 UTF-8 原文切段（与 #24 逐字相同，标题结构保留）；其余命中的文件交 `src/server/convert.mjs` 的 `extractPlainText` 抽纯文本再切段——`.docx .xlsx .pptx .odt .rtf .txt .csv` 内置抽取（零外部依赖），`.pdf .doc` 按本机工具链（与导入同一套，缺工具即失败）。抽出的文字超过 200 万字截断（`TEXT_MAX_CHARS`）。**单个文件抽取失败只跳过它**：计入 `failed`，`reindexResult.failures` 记前 20 条「相对路径：中文原因」，不中断整次重建；库里该文件的旧段（如有）保留，下次重建再试。抽取过程挂 `AbortSignal`，中止即报「重建索引已中止」。`include` 缺省仍是 `**/*.md`，老仓库的 `sources.yaml` 不改就只索引 Markdown；`COMMON_DOC_INCLUDES`（`sources-core.mjs`）给设置页一键勾选常用办公文档用（11 条，`include` 上限因此由 10 提到 12）。根目录不存在不抛错，记「文件夹不存在：<路径>」，其余根照常建；设置页逐个根目录显示「可索引 N 个文件」或该中文原因。
- 切段：按空行分块；YAML 头跳过；标题行单独成段、段号 0（与写作台段号口径一致：标题不算一段），并作为后续段的 `heading`；超过 800 字的块按行再切、单行超长按 800 字硬切（行号不变）。每段记文件、起始行号、段号、所在标题。
- 增量：`mtime` 与大小都没变的跳过；变了的删旧段重入；这次没遍历到的（删了、移出根目录、不再命中 include）从库里删。`source.reindex` 是后台任务（`task.get` 给 `progress {done,total}`，完成给 `reindex` 结果，`task.done` 带 `kind:'reindex'`），挂插件级 `importAbort.signal`，插件卸载即中止；同一数据源重建中再点返回 `busy`。DatabaseSync 是同步的、插件后端在宿主主线程：逐个文件 `setImmediate` 让出事件循环（真实 4,136 个文件实测最长一次阻塞 281 ms）。
- 查询：**三个字符以上的词合成一条 MATCH（`"a" OR "b"`，bm25）；不足三个字符的词 trigram 查不到（MATCH 返回 0 条），逐个改走 `LIKE '%词%'` 全表扫**。结果 `mode` 如实写 `fts` / `like` / `fts+like`；一段命中的不同词越多越靠前，同数按 bm25。返回 `{path（~/…）, rel, line, para, heading, snippet（≤300 字，围绕第一处命中，去掉图片标记）, score, matched}`。不假装能分词：起草前的检索词由 `extractTerms` 从要求里抽——按标点、空白、虚词切开，2–4 字整段作词，更长的切成首尾相接的三字窗口（trigram 的近似），去掉「起草」「汇报」等无检索价值的词，最多 12 个。

### MCP 知识库（`mcp`，WeKnora 预设，只读）

- 插件拿不到宿主的 MCP 工具，后端自己做最小 MCP over HTTP 客户端：`initialize` → `notifications/initialized`（每个客户端一次）→ `tools/call`；响应 `application/json` 或 `text/event-stream` 都解析；服务端给 `mcp-session-id` 就带上（WeKnora 端点实测无状态，不给）。
- **只读白名单写死**：`ZZK_READ_TOOLS` = `list_knowledge_bases`、`search_knowledge`、`grep_chunks`、`list_documents`、`read_document`、`wiki_search`、`wiki_read_page`、`wiki_index`（冻结数组）。白名单外的名字（`add_document` / `update_document` / `delete_document` / `ask` …）在**发任何请求之前**抛 `forbidden_tool`。WeKnora 端点本身开着写与问答组、令牌有写权限，所以这道闸在插件里，不依赖端点配置。
- 超时：单次调用 ≤ 100 秒（§5.5，构造时封顶）；起草前顺带检索每次调用 20 秒（`PREFETCH_TIMEOUT_MS`，经调用参数 `timeoutMs` 传入）。**整段资料检索另有总时限 25 秒**（`MATERIALS_DEADLINE_MS`，含所有数据源，一个计时器）：到点中止进行中的远端请求，还没轮到的 MCP 数据源不再发请求，这些块标「检索超时（资料检索总时限 25 秒已用完）」，状态 `unavailable`。所以最坏情况下发送前等资料约 25 秒，不会串行累加每个数据源的握手与检索超时。
- 客户端按数据源 ID 缓存（插件进程内）：`initialize` 每个数据源只做一次，之后直接 `tools/call`；端点或令牌变了自动换新客户端，`source.save` 后整体清空，插件卸载时清空。失败文案（不含令牌）：401/403「MCP 知识库鉴权失败（HTTP 401）：令牌无效、过期或没有权限…」、404「端点不存在」、429、网络「连不上 MCP 知识库（连接被拒绝，ECONNREFUSED）」、超时「MCP 知识库 N 秒内没有响应，已放弃」、JSON-RPC 错误与工具 `isError` 各一句中文。
- 结果：`search_knowledge` / `grep_chunks` 取 `structuredContent.results`（没有时解析文本里的 `<chunk>`）→ 条目 `{title: 文档标题, locator: 第 n 块（chunk_index+1）, quote}`；`wiki_search` 解析 `<page>` → `{title: 页面名, locator: wiki:<slug>, quote: 摘要}`，`mode:'wiki'`。

### 通用 MCP（`mcp_preset: generic`，#59）

- `mcp` 数据源没写 `mcp_preset`（#24 起存下的都是）读作 `weknora`：上面的 8 个工具白名单、`<chunk>` / `<page>` 解析一字未改。写成 `generic` 时接任意 MCP over HTTP 端点，只读检索只走**绑定的一个工具**（`tool_name`）。
- **探测**（`source.mcp_discover`）：只发 `initialize` → `notifications/initialized` → `tools/list`（跟随 `nextCursor` 最多 5 页、200 个），**不发任何 `tools/call`**。每个工具给出参数摘要（`inputSchema.properties`）、猜出的检索词与条数参数名，以及只读判定 `readonly` / `reason`；返回建议绑定 `suggested` 与 `preset_hint`（同时有 `search_knowledge` 与 `list_knowledge_bases` 时提示 `weknora`）。入参给 `id` 用已保存的端点与令牌；不给 `id` 可探测临时地址（`url` 必填、`token` 可省），令牌只进这次请求头，不写盘、不回传。失败 `ok:false` + 中文原因。
- **只读判定**（`classifyTool`，先拒后放）：工具名按下划线 / 连字符 / 点 / 驼峰拆词，含 `WRITE_WORDS` 任一（add / create / update / upsert / delete / remove / drop / write / exec / run / shell / upload / import / ingest / send / chat / ask / generate …）即拦截；端点标注 `destructiveHint: true` 或 `readOnlyHint: false` 拦截；标注 `readOnlyHint: true` 或名称含 `READ_WORDS`（search / query / retrieve / list / get / read / fetch / grep / recall …）才放行；其余（判断不了的）一律拦截。写入词优先于端点自报的 `readOnlyHint`。
- **执行守卫**（`GenericMcpClient`）：① 发任何请求之前，工具名必须等于绑定的 `tool_name`，且名称不含写入词；没绑定时一律拒绝（「还没有绑定检索工具」）；② 第一次 `tools/call` 之前先 `tools/list`，端点上必须真有这个工具、且整体（含端点标注）过只读判定，否则拒绝、不发 `tools/call`；核对结果随客户端缓存，`source.save` 清空缓存后重新核对。参数 = `{...extra_args, [query_param]: 检索词, [limit_param]: 条数}`（`limit_param` 为空不传）。
- 通用端点可以不配令牌（本机 / 内网自部署常见）；`weknora` 接法照旧必须有令牌。启用的 `generic` 数据源没绑定工具时保存被拒，手改文件造成的「启用却未绑定」读作问题、检索时该块 `unavailable`。
- 结果解析（`genericEntries`）：`structuredContent` 里的列表（`results` / `items` / `documents` / `chunks` / `records` / `hits` / `matches` / `list` / `data` 下一层，或第一个列表值）→ 文本里的 JSON → 文本里的 `<chunk>` → 每段文本一条。每条取标题（`title` / `name` / `document_name` / `filename` / `source` / `path` …）、正文（`content` / `text` / `snippet` / `chunk` / `page_content` …，取不到的跳过）、分数，`locator` 为「第 n 页」「第 n 块」或「第 n 条」，`mode: 'mcp'`，来源类型仍记 `zzk`（「知识库」）。
- 保存：页面给了 `mcp_preset` 才改接法与绑定（改回 `weknora` 时去掉 generic 专用键）；旧页面不带它时文件里的接法与绑定原样保留。

### HTTP 知识库（`http-kb`，#59）

- 只发检索请求，不调写入、问答、上传接口：
  - Dify：`POST {url}/v1/datasets/{dataset_id}/retrieve`，Body `{query}`（服务地址末尾没有 `/v1` 自动补上），每个知识库一个请求；结果取 `records[].segment.content`、`segment.document.name`、`segment.position`、`score`。
  - RAGFlow：`POST {url}/api/v1/retrieval`，Body `{question, dataset_ids, page: 1, page_size: 条数}`（误填的 `/api/v1` 去掉）；`code ≠ 0` 报中文；结果取 `data.chunks[].content`、`document_keyword`、`similarity`。
  - FastGPT：`POST {url}/api/core/dataset/searchTest`，Body `{datasetId, text, limit: 5000, similarity: 0, searchMode: 'embedding', usingReRank: false}`（误填的 `/api` 去掉），每个知识库一个请求；`code ≠ 200` 报中文；结果取 `data.list[]`（或 `data[]`）的 `q` + `a`、`sourceName`、`score[0].value`。
  - 通用 REST（`custom`）：`url` 是完整检索地址（可含 `{{query}}` 等占位，按 URL 编码替换；**地址里永远不替换 `{{api_key}}`**）；`POST` 时 Body 按 `body_template` 生成——先解析 JSON 再替换字符串值里的 `{{query}}` `{{top_k}}` `{{dataset_id}}` `{{dataset_ids}}`（整串恰是一个占位时换成数字 / 列表），检索词里的引号、反斜杠不会破坏 JSON；结果按 `result_path` 取列表，每条按 `title_field` / `content_field` / `score_field` 取值。取值路径只认 `a.b`、`a[0].b`，拒绝 `__proto__` / `constructor` / `prototype`，只读自有属性。
- 多个知识库并发请求，合并后按分数从高到低截到条数；部分知识库失败时用其余的，全失败才报第一个原因。三家模板必须有 API Key 与至少一个知识库 ID，缺了不发请求、块 `unavailable`（「没有配置 Dify API Key」「没有填知识库 ID」）；`custom` 可以不要 Key。
- **密钥**：API Key 只从 `source-secrets.json` 取、只进请求头——三家模板固定 `Authorization: Bearer <Key>`；`custom` 用请求头里的 `{{api_key}}` 占位，没有头引用它时默认带 `Authorization: Bearer <Key>`。`headers` 里 `Authorization` / `Cookie` / `X-API-Key` 等敏感头**只能写 `{{api_key}}` 占位**，写了明文读作问题并丢掉这个头（不会把密钥写进 `sources.yaml`）。Key 不挂实例属性；服务端回的错误原文里出现 Key 时换成 `***`。
- 地址只认 `http://` / `https://`，允许内网自部署（`http://127.0.0.1`、`http://localhost`、`http://192.168.…`）。**不跟随跳转**（`redirect: 'manual'`）：3xx 报「返回跳转（HTTP 302），为防止密钥被带到别的主机不跟随跳转：请把服务地址改成跳转后的地址」。响应超过 5 MB 放弃。
- 失败文案（中文，不含 Key 与请求头）：401/403「<服务> 鉴权失败（HTTP 401）：API Key 无效、过期或没有这个知识库的权限…」、404「地址不对或知识库不存在」、429、其他 HTTP、非 JSON「返回的不是 JSON」、结果路径取不到「按结果路径「x」没有取到列表」、网络「连不上 <服务>（连接被拒绝，ECONNREFUSED）」、超时「<服务> N 秒内没有响应，已放弃」。
- 条目 `{title, locator: 第 n 段 / 第 n 块 / 第 n 条, quote, mode: dify|ragflow|fastgpt|custom}`，来源类型 `http`，出处标签〔HTTP 知识库·<标题> · 第 n 条〕，写作说明来源类型列「HTTP 知识库」。排除规则按命中标题匹配（建议值为空）。
- `source.test`：按服务类型真查一次，`ok:true` 写「已连通 Dify：「q」命中 n 条，用时 m 毫秒」（没命中时提示换词或核对知识库 ID）；失败 `ok:false` + 上面的中文原因。

### 起草前检索与「资料」块

- 只在可提修改的阶段（new / draft / polish）检索；核实（R2：只出问题清单、不改稿）与定稿阶段不检索、不写来源清单。备用模型重试（页面传 `skip_materials:true`）沿用第一次拼好的指令，不重新检索、不写清单。
- 检索词 = 本轮修改要求（`chat.prepare` 的 `query`，页面传输入框文字）+ 标题 + 项目 + 起稿要求。按登记顺序逐个数据源：本稿资料（`origin/`、`assets/` 下 .md/.txt/.csv 逐行匹配，最多 5 条，另列资料目录）→ 本地文件库（最多 6 条）→ MCP 知识库（`search_knowledge` 按登记的模式最多 6 条 + `wiki_search` 最多 3 条，wiki 失败只在块里注明；#59 `generic` 接法只调绑定的工具，最多 6 条，没有 wiki）→ HTTP 知识库（#59，最多 `min(top_k, 6)` 条）。实际顺序以登记顺序为准。HTTP 知识库与 MCP 数据源共用 25 秒总时限：到点后还没轮到的不再发请求，块标「检索超时」；单个数据源不可用 / 超时只影响自己那一块。
- 每个数据源一块，`status`：`ok` 已命中、`empty` 没有命中、`unavailable` 不可用（未配置端点 / 令牌、没建索引、没有私有目录、连不上……原因写进 `note` 与块文字）。**不可用的块照样启用、拼进指令**，文字写明「…不可用。本次没有带入这一处的资料；这不等于『没有相关资料』」，不静默当没命中。每条带出处：`〔本地·~/…/x.md · 第 12 行（第 3 段）〕`、`〔知识库·<文档> · 第 6 块〕`、`〔知识库·wiki·<页面> · wiki:<slug>〕`、`〔本稿资料·origin/x.md · 第 2 行〕`，并要求助手用到事实时在回复里注明出处。
- 「引用内容」面板：资料块显示状态标签与每条出处（本稿 / 本地 / 知识库 / 知识库 wiki 四色区分），可临时取消（只对下一次发送生效）。`context.preview` 与 `chat.prepare` 同一检索，但预览不写来源清单。**预览带同一个 `query`**：页面把输入框里当前的修改要求（去空白、≤2000 字）作为 `query` 传给 `context.preview`，与发送时传给 `chat.prepare` 的一致；输入框为空时不带。**勾选防抖**：连续勾选 / 取消只在停手 400 毫秒（`CONTEXT_DEBOUNCE_MS`）后重拼一次，避免每勾一下都重查MCP 知识库。
- 失败文案：插件自己拼的中文（`DeskError`）原样显示；其他异常（SQLite、文件系统等的英文原文）一律换成中文提示，原文只写插件日志（`ctx.log.warn`），不展示、不回传。适用于资料块 `note`、`source.test`、重建索引任务的 `error`、`source.list`/`source.save` 里本地索引的 `index.error`（索引库损坏时设置页显示「索引库读取出错（可能已损坏，点「重建索引」…）」，不再整页报错）。
- 坏库的恢复（#27，`src/server/sqlite-reset.mjs`）：本地文件库索引与稿库索引都是插件数据目录里的派生缓存。库文件「不是 SQLite / 已损坏」（node:sqlite `errcode` 26 / 11，或同义的英文原文）时：
  - 本地文件库：检索、测试照旧报上面的中文错误（**不**把坏库当成「没命中」）；点「重建索引」（`source.reindex`）时关掉连接、删掉该库文件及其 `-wal`/`-shm`，再从原文件从头建一次，任务 `done`。
  - 稿库索引：同步（检索前的增量同步与 `doc.reindex` 的全量同步）遇到坏库同样删掉重建——内容全部来自稿件仓库，同一次调用里就补齐，检索因此自愈。
  - 其他错误（打不开、磁盘满、权限）不算损坏：不删文件，照旧中文报错、原文进日志。
  - 插件进程会一直开着已打开的库连接：运行中把库文件改坏或删掉，正在用的连接仍读旧文件；重载插件后才会按磁盘上的实际文件判断（见《已知限制》）。

### 来源清单（稿件 `sources.yaml`）

- `chat.prepare` 把**这一次真的拼进指令**的条目（启用的资料块、截断后剩下的；`buildContextPack` 资料块里保留的 `block` 是截断前的原数组，记录时只能用截断后的 `entries`，有用例锁住）追加进本稿 `sources.yaml`，按 `type + (path 或 title) + locator` 去重：已记过的不重复记、不改它的 `fetched_at`；有新增才写文件并提交「来源清单：<标题> +N 条」，返回 `sources_recorded {added, commit}`，页面提示一句。被临时取消、被截掉的不记。
- 每条（契约 `sourceRecord`）：`id`（s1、s2…）、`type` 与 `source`（同值：doc / local / zzk / http〔#59〕；`source` 是设计 §3.4 字段名，写作说明脚本按它分类）、`title` / `path`、`ref`（出处一行，写作说明「出处」列）、`locator`、`quote`（节选）、`mode`、`source_id`、`fetched_at`（首次带入，UTC ISO）、`layer: fact`。手写的旧条目原样保留，编号接着往下排。
- **坏清单不覆盖**：本稿 `sources.yaml` 存在但 YAML 解析失败、或解析出来不是列表（如手改成了映射），本次**不写、不提交**，`chat.prepare` 返回 `sources_recorded: {added: 0, commit: '', problem: '本稿 sources.yaml 无法解析，本次未记录来源'}`，页面以错误提示显示「…（文件未改动；修好 YAML 列表后下次起草再记）」，插件日志记一行。文件不存在或为空时按空列表开始。
- 写作说明（`export.notes` / 出件）直接读这份清单列表；`scripts/export/notes.py` 的 `SOURCE_LABEL` #59 加了 `http: HTTP 知识库`，其余不变。

## 真宿主测试配方（#23 实测）

测试实例的做法以 `docs/DEVELOPMENT.md`「真宿主验证」为准：`NODE_ENV=test`、`HOME` / `HERMES_HOME` / `HERMES_WEB_UI_HOME` 指到临时目录、端口另择；稿件仓库用副本；模型凭据只放需要的几条（0600），结束即删。

- 隔离 `HOME` 下，本地知识库根目录要写真实绝对路径（只读）；MCP 知识库令牌只在测试进程里读出、键入设置页密码框，不打印，结束后扫一遍仓库与日志确认未泄露（#24）。
- **要跑起草（会话里调 `get_document` / `propose_changes`）时，不要设 `HERMES_WEB_UI_DISABLE_MCP_AUTOINJECT=1`**。设了它，插件 MCP 不注入，起草会话看不到写作台工具（只剩宿主的 `ekko_studio_api_*`），模型提不了修改（#23 第 3 次真机运行实测）。只走页面一次性 `models.respond` 的取证（如 #22 换模型重写、#23 提取）设不设都行。
- 发现会话看不到写作台工具，按环境问题停下修注入，不让助手去读真实宿主配置。
- 不设 `NODE_ENV` 时测试实例与日常实例共用宿主安装目录里的插件数据（《已知限制》12），所以测完要核对日常实例的配置没有变化。

## 解除本机强依赖（#58）

公开化第二层：别人的机器上没有 anydoc、没有装在 `/usr/bin/python3` 里的 python-docx、没有 fontconfig，也要能导入、能出件、能看清缺什么。

### 文档转换（#58）

`doc.import_file`、`doc.attach`、`preset.add_samples` 共用 `src/server/convert.mjs` 的 `convertToMarkdown(buffer, name, opts)`（原 `index.mjs` 的 `convertWithAnydoc` 删除）。

| 格式 | 怎么转 | 需要装什么 |
| --- | --- | --- |
| `.docx` `.xlsx` `.pptx` `.odt` | 内置：`node:zlib` 解 zip（只认存储 / deflate；加密报「文档已加密」；单个部件解压上限 64MB 防 zip 炸弹）+ 极简 XML 解析 | 不需要 |
| `.rtf` | 内置：去控制字与跳过组，`\uN` 按 `\uc` 跳替代字符，`\'hh` 按 `\ansicpg` 代码页解码（缺省 GBK） | 不需要 |
| `.md` `.markdown` `.txt` | 内置解码：UTF-8 / 带 BOM 的 UTF-16；不是合法 UTF-8 时按 GB18030（Windows 记事本存的中文） | 不需要 |
| `.csv` | 内置：RFC 4180 双引号转义，分隔符按首行逗号 / 制表符 / 分号多者定，转成 Markdown 表 | 不需要 |
| `.pdf` | 依次找：anydoc → pdftotext（poppler）→ Python 的 fitz / pdfplumber / pypdf（与出件同一套 Python 候选） | 任一 |
| `.doc` | 依次找：anydoc → textutil（只在 macOS）→ antiword → catdoc → LibreOffice（`soffice`） | 任一 |

- **内置优先**：内置格式先走内置解析；只有内置解析抛错（坏件、非标准变体）时，本机装了 anydoc 才再给它一次机会；不用 textutil 兜底（它把坏文件当纯文本照抄，会把乱码当正文导进来）。两者都失败时报「Word 文档转换失败：<内置原因>；anydoc：<原因>」。内置成功时不调用任何外部命令。
- **docx 细则**：「标题 / Title」样式成 `#`；用了 Title 时各级「标题 N / heading N」顺延一级（`##` 起，合写作台口径：`#` 文件标题、`##` 一级标题），没用 Title 时 heading N 就是 N 个 `#`；只认样式名（含 `basedOn` 链），不认大纲级别（公文「一、」段常带大纲级别）。自动编号按 `numbering.xml` 还原（`chineseCounting` 等中文计数、带圈、全角、字母、罗马、`lvlOverride/startOverride`、样式里挂的编号；编号后默认一个空格，`suff=nothing` 或编号以「、」「）」等收尾时不加空格），`bullet` 成 `- `。不取：删除的修订（`w:del`）、域代码（`w:instrText`）、脚注引用、图片、`mc:Fallback`（与 `mc:Choice` 内容重复）。表格成 Markdown 表（首行作表头，`gridSpan` 补空列，`vMerge` 续行留空，单元格里的 `|` 转义），文本框里的段落跟在所在段后面另起一块。
- **xlsx / pptx / odt**：xlsx 每张工作表一节「## 表名」+ 表格（共享字符串、内联字符串、布尔；数字与日期按单元格原值，日期是 Excel 序号）；pptx 按 `sldIdLst` 顺序每页一节「## 第 N 页」，段落与表格依次列出；odt 的 `text:h` 按 `outline-level` 出标题（父样式为 Title 的段落成 `#`，此时标题顺延一级）、列表成 `- `、表格成 Markdown 表（`number-columns-repeated` 封顶 60 列）。表格最多 2000 行（超出注明「以下省略 N 行」）、60 列。
- **外部工具**：在 `PATH` 里按名字找（Windows 按 `PATHEXT` 试后缀；macOS 的 textutil 另认 `/usr/bin/textutil`），找不到视为「没装」、不算失败，接着找下一个；单个工具时限 100 秒（与旧 anydoc 调用同）。Python 兜底：有解释器但都没装 PDF 库（脚本退出码 3）也算没装。PDF 抽出的文字按空行分块、块内排版折行接回（上一行以「。！？；：」收尾或短于本块最长行的 80% 时另起一段；两边都是中文直接相连，否则补空格）；textutil 等逐行即逐段的输出每个非空行一段。
- **全不可用**：报中文指引并按平台写命令，如 PDF：「本机没有可转 PDF 的工具。任选其一安装后重试：① pdftotext（macOS `brew install poppler`、Linux `apt install poppler-utils`、Windows 装 poppler 并把 bin 加入 PATH）；② Python 库 pypdf（`python3 -m pip install pypdf`，Windows `py -m pip install pypdf`）。也可以在 WPS / Word 里把 PDF 另存为 .docx 再导入；扫描件要先 OCR。」`.doc` 同理（建议另存为 .docx）。其他扩展名报「不支持的格式 .x」。
- **中止**：`opts.signal` 贯穿全程：开始前、每个 zip 部件解压前后、每张工作表 / 每页之间、每个外部工具前都检查；外部工具随 `execFile` 的 `signal` 被杀。中止抛 `name=AbortError`（「转换已中止」），不再试下一个工具；`doc.import_file` / `preset.add_samples` 照旧把它记成「导入已中止」/「范文入库已中止」。
- **给 P3A 复用**：`extractPlainText(buffer, name, opts)` 同一套解析、去掉 `#`、列表符、表格竖线与分隔行，供本地多格式全文索引用；本卡不改 `fts.mjs`。
- **前端**：导入（`IMPORT_ACCEPT`）与范文上传（`SAMPLE_ACCEPT`）的选择框新增 `.xlsx .pptx .csv`；`.csv` 走 `doc.import_file`（服务端转表格）。范文入库 `SAMPLE_CONVERT_EXTS` 同步加 `xlsx / pptx / csv`。对话附件的扩展名清单不变。
- **单测注入**（不进契约）：`apply` 的 `options.convertPath`（找外部工具的 PATH，空字符串 = 什么都没装）与 `options.pythonProbe`（`pythonCandidates` 的 `env / searchPath / common`）。

### 出件 Python 自动探测（#58）

`src/server/export.mjs`：`pythonCandidates` 列候选 → `probePython` 逐个跑一段只打印一行 JSON 的探测脚本（Python 版本、`python-docx` / `PyYAML` 版本、有没有 fitz / pdfplumber / pypdf）→ `detectExportPython` 取第一个「≥3.9 且 docx、yaml 都在」的。

1. 插件配置（`apply` 的 `options.python`；给了就只用它、不探测、不回落）
2. 环境变量 `GONGWEN_PYTHON`
3. 插件数据目录 venv：`<dataDir>/venv/bin/python3`（Windows `venv\Scripts\python.exe`）
4. `PATH` 里的 `python3`、`python`（Windows 先 `python`）
5. 常见安装位置：`/usr/bin/python3`、`/opt/homebrew/bin/python3`、`/usr/local/bin/python3`；Windows 为 `%LOCALAPPDATA%\Programs\Python\Python3*\python.exe`（新版本在前）

- 同一个真实文件（解析符号链接后）只留第一次出现的那条；第 1–4 类没找到也列出（界面说明查过哪里），第 5 类不存在就略过。
- **缓存**：成功结果按候选清单缓存 `PYTHON_CACHE_MS`（5 分钟），出件一次跑三个脚本不必每次探；失败不缓存（装好后下一次就能用）；脚本因解释器本身出错（`ENOENT` 或 `No module named`）时清缓存。`env.info` 每次现探，不用缓存。单个候选探测时限 15 秒，随插件级中止信号中止（中止时出件报「出件已中止」）。
- **找不到时**：`export_failed`「没有找到可用于导出 Word 的 Python（需要 3.9 及以上，并装有 python-docx 与 PyYAML）。装法：终端运行 python3 -m pip install --user python-docx pyyaml，或到设置页「运行环境」复制安装命令。已检查：<路径>（缺 python-docx）、PATH python3（没有这个解释器）…。」（一个能跑的 Python 都没有时，「装法」一句换成「本机还没有 Python 3.9+，先装 Python，再按设置页「运行环境」的指引装依赖」；最短装法放在最前，因为工作台的失败通知只显示前 300 字）后接 `pythonInstallHint`：没有任何能跑的 Python 时先教装 Python（macOS `xcode-select --install` / `brew install python`，Windows python.org 安装包勾选加入 PATH，Linux `apt install python3 python3-pip python3-venv`）；再给 ①`python3 -m pip install --user python-docx pyyaml`（Windows `py -m …`）②`uv pip install --system python-docx pyyaml` ③插件数据目录专用 venv 的一行命令（写作台自动识别）；最后一句「装在别的位置时设 `GONGWEN_PYTHON` 后重启 Studio」。

### 跨平台字体检测（#58）

`scripts/export/gw_common.py` 的 `installed_font_families()` 改为 `font_detection()` 的结果：`fc-list`（有就用）∪ 扫描系统字体目录 ∪ Windows 注册表 `HKLM/HKCU\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts` 的显示名；三者都拿不到才返回 `None`（无法检测）。

- 目录：macOS `/System/Library/Fonts`、`/Library/Fonts`、`~/Library/Fonts`、`/Network/Library/Fonts` 与 `/System/Library/AssetsV2/com_apple_MobileAsset_Font*`（系统按需下载的字体）；Linux `/usr/share/fonts`、`/usr/local/share/fonts`、`$XDG_DATA_HOME/fonts`（缺省 `~/.local/share/fonts`）、`~/.fonts`；Windows `%WINDIR%\Fonts`、`%LOCALAPPDATA%\Microsoft\Windows\Fonts`。递归扫描 `.ttf .otf .ttc .otc`，单次最多 20000 个文件。
- 读法：纯标准库、兼容 3.9，只读文件头与 `name` 表（不整读字体文件）；收 nameID 1（族名）与 16（排版族名）的全部语言版本（Windows / Unicode 平台 UTF-16BE；Mac 平台 Roman、GB2312、Big5、Shift-JIS、EUC-KR），所以 `Songti SC` 与 `宋体-简` 都在集合里；TTC 逐个子字体读。读不了的文件跳过。
- `layout.yaml` 的 `font_fallback` 值可以是一个字体名（旧写法照用）或候选列表，`pick_fallback` 取第一个本机已装的（无法检测时取第一个候选）；出厂表按 macOS、Windows、Linux 常见族名排（如 `仿宋_GB2312: [STFangsong, FangSong, 仿宋, Noto Serif CJK SC, …]`）。值不是字符串或非空字符串列表时 `load_layout` 报「font_fallback.X 应为字体名或字体名列表」。
- **正式件不改字体名**：缺字体只影响告警与预览件，`docx` 里仍写 `layout.yaml` 规定的国标字体名。告警在原有「【字体告警】…」「【字体】本机字体可用性…」之后，有缺失时再加一行「【字体指引】正式件仍按 GB/T 9704 写规定字体名，装了这些字体的电脑打开即显示正确；要在本机看准版式，请从单位或字体厂商的正版渠道取得字体文件后安装（<按平台：macOS 字体册 / Windows 为所有用户安装 / Linux 复制到 ~/.local/share/fonts 并 fc-cache -f>），装好后重新导出。」（`font_install_hint`）；工作台导出结果条把这一行以「字体：…」放在明细最后（`exportSummary`）。无法检测时的告警改为「本机无法检测字体（没有 fc-list，系统字体目录也读不到），未核对字体是否安装。Word 文件里照常写规定字体名。」，`verify_docx` 的 WARN 实际值同步改为「没有 fc-list，系统字体目录也读不到，未检测」。
- 新增只读脚本 `scripts/export/fonts.py --layout layout.yaml [--preset 名] --json`：一行 JSON `{detectable, method, platform, rows:[{name, installed, preview}], hint}`，给 `env.info` 用。

### 运行环境自检（#58）

`env.info`（结构 `envInfo`）保留原 7 个必填字段，含义更新：`python3` / `python_docx` 报**导出实际会用的那个解释器**与它的依赖版本（一个都没有时 `error:` 后列各候选原因）；`anydoc` 没装时 `error:未安装（可选…）`。新增（均必填，`install_hint` 除外）：

- `platform`：`process.platform`，指引按它写命令。
- `export_python {ok, path, source, version, docx, yaml, candidates[≤12]{path, source, ok, note}}`：与出件同一套候选与顺序，现探；`note` 可用时为「Python x.y.z」，否则为「缺 python-docx、PyYAML」「没有这个解释器」「探测超时」等。
- `converters[{formats, via, ok}]`：第一行是内置格式（`via`「内置（无需安装）」），其后 `.pdf`、`.doc` 各一行，`via` 为第一个可用的外部工具，没有时 `ok:false`、`via` 空。Python 一栏以候选里任一装了 fitz / pdfplumber / pypdf 为准。
- `fonts {checked, method, installed[], missing[{name, preview?}], note?}`：用选中的解释器跑 `fonts.py`；没有可用的导出 Python 或本机无法检测时 `checked:false` 并给 `note`。
- `install_hint`（可选）：缺东西时的中文指引，按「【导出 Word】…」「【.pdf 转换】…」「【.doc 转换】…」「【公文字体】缺 …。…」分段、段间空一行；什么都不缺时省略。

设置页（`slot: settings` 独立视图）最上面新增「运行环境」分区（`src/client/settings-env.mjs`，取代原来那张七行表）：表格逐行列稿件仓库、Node、node:sqlite、导出 Word 用的 Python（路径、版本、来源、python-docx / PyYAML 版本）、已检查的其他候选（一行一个）、每类格式的文档转换方式、公文字体（已装 m/n、缺哪些及本机预览用什么替代、检测方式）、anydoc（可选）、git；就绪的行前绿点、缺的红点。有 `install_hint` 时下方一个框原样显示指引，右上「复制安装命令」把指引里能直接粘进终端的命令（`hintCommands`：以 `python3 / py / uv / brew / sudo / xcode-select` 开头、到中文括号或句读为止）逐行复制到剪贴板；没有可复制的命令（如只缺字体）时按钮置灰。「重新检查」再调一次 `env.info`。只读：页面不安装、不改任何东西。工作台里的设置抽屉不含本分区（抽屉复用的五个分区顺序不变）。

## 纯 Node Word 出件、跨平台字体预览与内置 PDF/.doc 解析（#64）

- **纯 Node 出件底座**：`export.docx` 与 `export.notes` 改为纯 Node 执行（`src/server/docx-gen.mjs`、`docx-verify.mjs`、`notes.mjs`、`export-layout.mjs`、`fonts.mjs`、`zip-util.mjs`），不再依赖 `python3`、`python-docx`、`PyYAML`；固定 ZIP 时间戳 `1980-01-01 00:00:00`，同稿同配置产物逐字节一致；非预览正式件的 `verifyDocx` 仍独立读取落盘 `.docx` 与 `layout.yaml`，保持与生成阶段相互独立。原 `scripts/export/*.py` 与 `tests/export/` 保留作参考实现与双向对拍基线。
- **本机预览版开关（契约增量，向后兼容）**：
  - `exportDocxInput` 新增可选字段 `preview_fonts`（boolean，默认 `false`）：为 `true` 时按 `layout.yaml` 的 `font_fallback` 将本机缺失公文字体替换为本机已装替代字体，输出 `out/<标题>-本机预览.docx` 与 `out/校验-本机预览.json`（不覆盖正式件与正式 `out/校验.json`）；省略或 `false` 仍出正式件（保留国标规定字体名，校验写 `out/校验.json`）。
  - `exportResult`（及 `taskState.export`）新增可选字段 `preview_fonts`（boolean）与 `font_substitutions`（`[{from, to}]`，最多 20 条，正式件省略）。旧前端忽略即可，无破坏性变化。
- **内置纯 JS PDF 与 `.doc` 抽取**：`convertToMarkdown` 对 `.pdf`（基于 `unpdf` 打包进 `dist/server.mjs` + `/ActualText` 补齐）与 `.doc`（纯 JS OLE2/CFB + MS-DOC FIB/PieceTable）提供内置兜底解析；本机装有外部 CLI（`anydoc`/`pdftotext`/`textutil` 等）时仍优先作可选增强，无任何外部工具时零依赖独立可用。纯扫描件或加密文件返回清晰中文提示。
- **`env.info` 与运行环境面板更新**：
  - `envInfo` 新增可选对象 `export_engine {ok, mode, layout_ok}`，默认报告「内置纯 Node（无需安装 Python）」；`fonts` 改为纯 Node 跨平台字体扫描（无需 Python / 不强依赖 `fc-list`）；`converters` 中 `.pdf`/`.doc` 恒为 `ok: true`；`python3` / `python_docx` / `anydoc` 未装时标为可选增强、不再产生误导阻断警告。
  - `src/client/settings-env.mjs` 与 `src/client/onboarding.mjs` 优先读取 `export_engine`，缺公文字体标非阻塞 `warn`（琥珀色圆点），不将缺失可选 Python 标为 `bad`。

## 范文与数据源零门槛接入（#65）

- **`preset.sample_read`（`presetSampleRef` → `presetSampleReadOutput`）**：只读读取文体预设中单篇已登记范文的 Markdown 正文与程序统计（不初始化仓库、不写提交）。`path` 须为 `samples/<文件名>.md`，拒绝 `..`、隐藏名、空字节、未登记路径及指向 `samples/` 外的符号链接；正文超过 `100000` 字符时截断并置 `truncated: true`，`chars` 返回原文总字符数。
- **`preset.sample_remove`（`presetSampleRef` → `presetSampleRemoveOutput`）**：在仓库写锁内按 `preset.yaml` 现值校验并删除单篇已登记范文，同步移除 `.md`、`.stats.json` 与未被其他条目引用的关联原件（悬空缺失条目也允许清理；删除不跟随符号链接），保留 `preset.yaml` 注释与未管理键，基于剩余范文重算 `style.measured`（删空归 `{}`），做一次只含 `presets/<id>` 的 Git 提交；若 Git 提交失败则恢复暂移文件与原 `preset.yaml` 并复位索引。`sample.from_doc` 对未定稿草稿拒 `not_frozen` 的既有契约不变。
- **`source.browse_dirs`（`sourceBrowseDirsInput` → `sourceBrowseDirsOutput`）**：只读浏览本机可见子文件夹与浅层匹配文档数预览（`path` 省略或留空时默认用户主目录；`include` 省略按 `COMMON_DOC_INCLUDES` 统计；`limit` 范围 1–200，默认 100）。拒绝空字节、相对路径、含 `..` 路径段、符号链接目录穿透及宿主基础祖先路径之下的隐藏目录 / `node_modules`；子目录枚举跳过 `.` 开头、`node_modules` 与符号链接，并用 `realpath` 复核归属；当前目录与子目录直接文件计数分别带 500 / 200 扫描上限（超限置 `doc_capped: true`）；`shortcuts` 仅返回本机真实存在且非符号链接的常用目录（主目录、文稿、桌面、下载）。
- **出厂本地文件库默认格式**：`defaultSources()` 中 `id: 'local'` 的默认 `include` 改为 `[...COMMON_DOC_INCLUDES]`，开箱即覆盖 Word / Excel / PPT / PDF / `.doc` / ODT / RTF / TXT / CSV / Markdown。`DEFAULT_INCLUDE = ['**/*.md']` 以及 `normalizeSources()` 对老仓库 `sources.yaml` 省略 `include` 时的向后兼容行为不变。
- **前端体验升级（不改现有 RPC 语义）**：
  - `src/client/settings-presets.mjs`：范文行接入只读预览浮层与二次确认删除；新增「上传范文建文体」；范文入库后给出「立即提取写法」引导条（无可用模型时展示明确中文引导）；提取差异表新增「一键并入并保存」（仍由人审阅后点击触发，保留「并入草稿」微调路径；`extract()` 本身不自动保存）。
  - `src/client/settings-sources.mjs`：本地文件库增加「浏览文件夹」弹窗（原路径打不开时自动回退主目录并提示；空停用卡片选入首个目录后自动勾选启用）；新加及未保存卡片直接提供「保存并测试」「保存并重建索引」（先校验并保存，失败阻断不发测试/重建）；为 Dify / RAGFlow / FastGPT / 通用 REST / WeKnora MCP / 通用 MCP 增加「参数去哪找？」折叠指引，并将 401/403/404/429/3xx/5xx/超时/连接拒绝/域名解析失败/证书/非协议响应等错误附中文排查建议（前端同步兜底脱敏未保存密钥与常见令牌前缀）。
  - `src/client/onboarding.mjs` 与 `src/client/index.mjs`：第 1 步增设「上传范文建文体」直达入口（经 `extraActions` 挂入 `.gd-guide-acts`，保持 `guideSteps()[0].actions` 仅含 `guide-new` 兼容既有约定）、第 2 步同步展示 `#64` 全格式内置解析就绪状态、第 3 步增设「接入本地办公文件夹」直达入口，由 `openSection(role, opts)` 滚到对应设置分区并聚焦目标控件。

## 界面颜值与写作交互升级（#66）

本卡为纯前端交互与视觉升级，**不新增或修改任何 RPC、工具、持久化仓库文件格式及 `contracts/plugin.json` 契约**，不改动 ProseMirror 内部节点与服务端代码。

- **实时字数与公文页数统计（`src/client/docstats.mjs`，纯函数）**：
  - 基准常量：`CHARS_PER_LINE = 28`、`LINES_PER_PAGE = 22`、`CHARS_PER_PAGE = 616`（28 × 22）、`CHARS_PER_MIN = 350`（字/分钟）。
  - 导出函数：`stripMarkdown(text)`（剥离注释、图片、链接地址、围栏/分隔行与行内格式符号，避免路径与语法符虚增字数）、`countDocStats(markdown)`（返回 `{ chars, cjk, words, paragraphs, headings, lines, pages, minutes, empty }`）、`formatStatsText(stats)`（空稿返回「0 字 · 0 段 · 空白稿」，非空返回「`X 字 · Y 段 · 约 Z 页 · 读约 M 分钟`」）、`formatStatsTitle(stats)`（悬停明细含汉字数、标题数、正文段数、估算行数与审读时长）。
  - 段数口径：按空行分块并跳过 Markdown 标题行（`#`–`######`），与服务端 `src/server/text.mjs` 的 `paragraphs()` 及 `[n]` 段号共用同一口径；正文行折行按每自然行加段首 2 字缩进计算，一级标题按每行 18 字并加 1 空行估算。
  - 页面接线（`src/client/index.mjs`）：挂载于稿纸底部状态栏 `[data-role="paper-foot"]`（`[data-role="doc-stats"]`）；未开稿空态时隐藏底栏，编辑输入按 `STATS_DEBOUNCE_MS = 100` 防抖刷新；定稿与归档稿在底栏右侧 `[data-role="readonly-badge"]` 分别显示「只读 · 已定稿」「只读 · 已归档」。
- **公文快捷写作指令（`src/client/prompts.mjs`，纯函数）**：
  - `PRESET_PROMPTS` 与出厂内置五文种（`qing-shi`、`bao-gao`、`tong-zhi`、`han`、`ji-yao`）对齐，自定义文体生成对应「起草`<文体名>`初稿」，空白文体回退通用公文初稿指令。
  - `quickPrompts({ stage, preset, presetName, empty, surface })`（`surface` 取 `'greet' | 'bar'`）按阶段（`draft` 空稿 / `draft` 有正文 / `verify` / `polish` / `frozen` & `archived`）返回 4 条推荐指令；核实类指令仅要求输出问题清单与出处（不改稿，守 R2），定稿 / 归档类指令仅基于定稿提炼总结（不改冻结正文，守 R5）。
  - `applyPromptText(current, prompt)` 返回 `{ value, appended, changed }`：输入框为空直接填入，已有草稿则在末尾换行追加而不覆盖，末尾已含同一指令时保持幂等。
  - 页面接线：同步渲染在对话空态欢迎区 `.gd-greet-prompts`（未开稿时隐藏）与输入区上方胶囊条 `.gd-prompt-bar`（按钮 `data-act="quick-prompt"`）；点击仅写入输入框、触发草稿持久化并将光标聚焦到末尾，**绝不自动发送**；未开稿、助手运行中或 `input.disabled` 时禁用。
- **左栏折叠与专注写作模式（`src/client/index.mjs`）**：
  - 左栏折叠偏好仅存本机浏览器 `localStorage` 键 `gongwen-desk:left-collapsed`（`'1'` / `'0'`，存储不可用时静默回退 `false`），对应根容器类名 `.left-hidden`。入口包括左栏顶部 `[data-act="toggle-left"]`（「收起侧栏」）、折叠后稿纸列常驻左边缘 `[data-act="expand-left"]`（「展开侧栏」）、底栏 `[data-act="foot-expand-left"]`（「侧栏」）以及快捷键 `⌘\` / `Ctrl+\`。
  - 专注模式（`state.focusMode`，页面内存态、不持久化，类名 `.focus-mode`）经底栏 `[data-act="toggle-focus"]`（「专注」/「退出专注」，同步 `aria-pressed`）或快捷键 `⌘⇧\` / `Ctrl+Shift+\` 切换。进入时记录 `state.focusPrev = { leftHidden, panelOpen }` 并以 `persist: false` 收起左右两栏（不覆盖左栏持久化偏好）；退出时按快照还原（若进入前双栏均已收起则恢复左栏及宽屏下右栏）；专注期间手动展开左栏或对话面板会立即退出专注并清空快照。
  - 每次栏位切换后经 `requestAnimationFrame` 调用 `state.anno?.relayout?.()` 重排页边距批注。全局快捷键 `⌘\` / `⌘⇧\` 忽略 `altKey`、`e.isComposing`、设置抽屉打开状态及 `.gd-modal-mask` 模态弹窗，不改动既有的 `⌘S` 与 `Esc` 行为。
- **视觉系统与既有布局守卫（`src/client/styles.css`、`src/client/ui/icons.mjs`）**：
  - 统一精修浅色与深色双主题视觉变量（响应系统 `prefers-color-scheme: dark` 与宿主主题桥接），新增 `sidebar`、`focus`、`unfocus` 图标。
  - 保持 `.gd-toolbar` 三组子控件结构、`role="toolbar"`（共 2 处）与 `#50` 窄屏 CSS 锁定规则不变，不在顶栏增塞侧栏/专注按钮。
- **`#65` 数据源提示三处细修（`src/client/settings-sources.mjs`）**：
  - 通用 HTTP 模板 `SOURCE_PARAM_GUIDE.custom` 的密钥位置说明修正为指向**下方**「API Key」输入框；
  - 目录浏览弹窗摘要 `[data-role="dir-summary"]` 补充「如需使用隐藏目录或符号链接，请在根目录文本框手动输入路径」；
  - 「保存并测试」「保存并重建索引」按钮文案、`title` 及新卡 / 选定目录反馈均明确告知会**一并保存当前页面全部数据源的修改**。
