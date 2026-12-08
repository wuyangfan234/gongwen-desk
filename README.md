# 公文写作台（gongwen-desk）

Hermes Web UI（Ekko Studio）插件，面向中国公文写作：一份 Markdown 正文从起稿走到定稿、归档。左边是稿，右边是对话；助手只能提「修改」，接受与否由人定；每次保存都是一次 Git 提交；Word 按 GB/T 9704-2012 由版式配置和脚本生成，不经模型。

版本 0.10.0（公开就绪版）。界面与文档只有中文。

- 上手操作：[docs/使用说明.md](docs/使用说明.md)
- 做不到 / 有风险 / 要手动处理的事：[docs/已知限制.md](docs/已知限制.md)（65 条）
- 按版本与卡号的更新记录：[CHANGELOG.md](CHANGELOG.md)
- 接口与数据格式（开发者）：[docs/CONTRACTS.md](docs/CONTRACTS.md)

## 核心特性

- **正文只有一份**：每篇稿一个 `draft.md`。模型的输出先成为「修改」，像 Word 批注一样挂在稿纸右侧，你点「接受」才写进正文。
- **起草带资料**：起草、润色前按你登记的数据源顺序检索，命中带出处进入上下文，实际用到的条目记进本稿 `sources.yaml`，写作说明里列出。
- **自有知识库**：本地 Word / Excel / PPT / PDF / Markdown 文件夹（本机全文索引，不建向量库）、Dify / RAGFlow / FastGPT 知识库、WeKnora 或任意 MCP 端点、任意 HTTP JSON 接口，都在设置页里填表接入，只读检索。
- **内置文体**：新仓库出厂带「空白」与请示、报告、通知、函、会议纪要五个文种预设；也可以上传自己的范文，由程序统计文风、由模型提取骨架与规则（人确认后才保存）。
- **核实与校验**：核实只出问题清单与出处、不改稿；自动校验不经模型，查数字、专名口径与文体规则。
- **Word 出件**：`draft.md` + `layout.yaml` → 排版脚本 → XML 逐项校验 → 写作说明，同一稿重复导出逐字节一致。
- **定稿即冻结**：定稿后正文只读，没有解冻；要再改点「另起新稿」。

## 运行环境

| 需要什么 | 用途 | 没有会怎样 |
|---|---|---|
| Hermes Web UI（Ekko Studio）0.8.39 或兼容版本，插件 API 版本 1 | 宿主 | 装不上 |
| Hermes Agent（宿主里的执行 Agent），配好至少一个可用模型 | 起草、改稿、核实 | 能建稿、导入、导出，但对话不出结果 |
| `git` | 稿件仓库（每次保存一条提交） | 建不了稿件仓库 |
| Python 3.9 或以上，装有 `python-docx` 与 `PyYAML` | 导出 Word | 只有「导出 Word」不可用，设置页「运行环境」给出安装命令 |
| 公文字体（方正小标宋简体、仿宋_GB2312、黑体、楷体_GB2312、宋体） | 本机预览 Word 的字形 | 不影响出件：Word 里写的仍是规定字体名，导出校验多 1 条 WARN |
| 可选：`pdftotext`（poppler）或带 pypdf 的 Python；`.doc` 用 macOS 自带 textutil、antiword 或 LibreOffice | 导入 / 索引 PDF 与 Word 97-2003 | 只有这两种格式转不了，会提示怎么装或另存为 .docx |

Word、Excel、PPT、ODT、RTF、CSV、TXT、Markdown 由插件内置转换，不需要另装任何转换工具。

导出 Word 用的 Python 按顺序自动探测：环境变量 `GONGWEN_PYTHON` → 插件数据目录里的 `venv` → `PATH` 里的 `python3` / `python` → 常见安装位置，取第一个装有 python-docx 与 PyYAML 的。最省事的装法（不动系统 Python）是设置页「运行环境」里第 ③ 条「专用环境」命令，点「复制安装命令」粘到终端运行即可；也可以：

```bash
python3 -m pip install --user python-docx pyyaml
```

## 安装与启用

1. 取得插件目录（含已构建的 `dist/`，不需要自己构建）。从源码构建见文末「开发」。
2. 登记到宿主（用与正在运行的 Studio 相同的 `HERMES_WEB_UI_HOME`）：

   ```bash
   hermes-web-ui plugins link <插件目录的绝对路径>
   hermes-web-ui plugins list      # 确认 gongwen-desk 出现
   ```

3. 打开 Studio「插件中心」，找到「公文写作台」，确认信任来源并启用。
4. 在头像菜单「导航栏设置」里添加「写作工作台」入口。

稿件仓库默认在 `~/Documents/gongwen-desk-drafts`（第一次使用时自动 `git init`），要换位置在插件配置 `draftsRoot` 里改。停用或卸载在插件中心操作；`hermes-web-ui plugins unlink gongwen-desk` 只注销登记。稿件仓库是独立的 Git 目录，不随插件删除。

## 开箱 3 步

第一次打开写作工作台（稿件仓库里还没有稿）时，稿纸区显示「开箱 3 步」引导，每一步的状态都是实时查出来的：

1. **稿件仓库与公文文体**：列出内置的公文文体，点「新建通知」「新建请示」……直接建一篇该文体的稿（也有「新建空白稿」）。
2. **模型与 Word 出件环境**：写明导出 Word 用哪个 Python（没找到时写明缺什么）、起草角色有没有固定模型；按钮「设置模型分工」「查看运行环境」（安装命令在里面，可一键复制）。
3. **接入自有知识库（可选）**：点「去接入数据源」打开设置抽屉并滚到「数据源」，按下一节填表；启用后这一步变绿，写「已启用 N 个外部库」。

不需要引导时点「跳过引导，不再提示」（记在本机浏览器）；设置末尾「开箱引导」可以重新显示。

## 接入自有数据库

设置页「数据源」（工作台工具条最右的齿轮里也有同一套）底部是模板按钮，点一个就新增一张预填好的卡片。顺序即优先级，可上下调整；改完点「保存」写进稿件仓库根的 `sources.yaml` 并提交；每张卡片都有「测试」，填一个检索词真查一次。令牌与 API Key 只用密码框填写，保存后只存插件私有目录（权限 0600），`sources.yaml`、页面、日志里都不会出现，界面只显示「已配置 / 未配置」。

| 模板 | 要填什么 | 说明 |
|---|---|---|
| 本地办公文件夹 | 一个或几个文件夹的绝对路径 | 本机用 SQLite FTS5 建全文索引（填好后点「重建索引」）。「常见办公文档」勾选后索引 .md .docx .xlsx .pptx .odt .rtf .txt .csv .pdf .doc；可写排除规则（一行一条通配）。索引放插件私有目录，不进稿件仓库 |
| Dify 知识库 | 服务地址（如 `https://api.dify.ai`，自部署填自己的地址）、知识库 ID（多个用逗号）、条数、API Key | 只调数据集检索接口 |
| RAGFlow 知识库 | 服务地址、知识库 ID、条数、API Key | 只调 `/api/v1/retrieval` |
| FastGPT 知识库 | 服务地址、知识库 ID、条数、API Key | 只调数据集搜索测试接口 |
| WeKnora MCP 知识库 | MCP 端点地址、令牌 | 只调 8 个只读工具（检索、wiki 搜索与读页等），写入、删除、问答类工具在插件里拦下 |
| 通用 MCP | MCP 端点地址、令牌（可空） | 点「探测工具」列出端点的工具：能作只读检索的可点「使用此工具」绑定（自动填工具名与参数名），写入 / 删除 / 执行 / 问答类标灰拦截；运行时只调绑定的那一个 |
| 通用 HTTP 接口 | 地址、方法、请求头、Body 模板、结果路径、标题 / 正文 / 分数字段 | 任意返回 JSON 的检索接口。Body 模板里可用 `{{query}}` `{{top_k}}`；请求头里引用密钥只能写 `{{api_key}}` 占位（写明文会被拒绝保存） |

所有出站请求不跟随跳转（防止带着密钥被转到别的主机），地址可以是 `http://` 内网自部署。不通的数据源在起草时如实写「不可用」，不会假装没命中。不连关系型数据库，也不建向量库。

## 内置公文文体与 Word 出件

- 新稿件仓库第一次初始化 `presets/` 时写入「空白」与请示、报告、通知、函、会议纪要五个文种预设（骨架、硬规则、标题句式）。已有的 `presets/` 以文件为准，不补、不覆盖；预设可改可删。
- 「导出 Word」按 `layout.yaml` 排版：A4、版心与页边距、方正小标宋简体标题、仿宋_GB2312 正文三号、固定行距、黑体 / 楷体各级标题、纯数字页码、表格撑满版心、主送机关与落款按规则识别（规则见《已知限制》33）。出件后逐项校验 Word 内部 XML，结果 PASS / WARN / FAIL 显示在稿纸上方；产物写进该稿 `out/`（`<标题>.docx`、`校验.json`、`写作说明.md`），浏览器同时下载 `.docx`。
- 版式要改直接编辑插件目录的 `layout.yaml`（设置页没有界面），改完重新导出即生效。

## 常见排障

| 现象 | 处置 |
|---|---|
| 导出 Word 报「没有找到可用于导出 Word 的 Python」 | 按设置页「运行环境」的命令装 python-docx 与 PyYAML，点「重新检查」 |
| 导出校验固定有 1 条 WARN「缺字体」 | 本机没装公文字体，不影响出件；装上字体即消失 |
| 导出 FAIL「标题段数：期望 1，实际 0」 | 正文第一行不是 `# 标题`，补上后保存再导出 |
| 数据源「测试」报鉴权失败 / 连不上 | 检查地址与 Key；Key 保存后只显示「已配置」，要换就重新填一次再保存 |
| 导入 PDF 报「本机没有可转 PDF 的工具」 | 装 poppler（`pdftotext`）或 `pip install pypdf`，或另存为 .docx 再导入 |
| 新装后第一次对话，Hermes 说「本轮没拿到写作台工具」 | 宿主的临时令牌在第一次运行时才生成（《已知限制》21）：点「用无工具模式重发本轮」照常起草，方便时重启一次 Studio；之后再遇到看设置页「Hermes 运行时」 |

更多见《使用说明》第七节。

## 数据放在哪里

- 稿件仓库（默认 `~/Documents/gongwen-desk-drafts`，独立 Git）：`docs/<年>/<月>/<稿件ID>/` 下是 `draft.md`、`meta.yaml`、`sources.yaml`、`changes/`、`review/`、`assets/`、`origin/`、`out/`；根目录是 `roles.yaml`、`presets/`、`sources.yaml`、`ledger/`、`lexicon/`。
- 插件私有目录（宿主分配的 `plugin-data/gongwen-desk/`）：本地索引、稿库索引、数据源密钥 `source-secrets.json`（0600）。
- 插件不向任何外部服务发送数据，只调用你在「数据源」里登记的检索接口与宿主的模型。

## 开发

```bash
npm install
npm run build          # dist/server.mjs + dist/client.mjs（自包含）
npm run harness:check
npm test
/usr/bin/python3 -m unittest discover -s tests/export -v   # 出件脚本（需装 python-docx 的 Python）
```

源码：`src/server/`（文稿库 `repo.mjs`、插件入口 `index.mjs`、数据源 `sources*.mjs` / `fts.mjs` / `zzk.mjs` / `http-kb.mjs`），`src/client/`（页面 `index.mjs`、稿纸 `editor.mjs`、设置各分区 `settings-*.mjs`），出件脚本 `scripts/export/`。契约 `contracts/plugin.json`，说明 `docs/CONTRACTS.md`，开发约定 `docs/DEVELOPMENT.md`。

### 公开包

仓库里的 `docs/evidence/` 是内部开发期的取证截图、日志与脚本，本地保留，不进公开包。公开前先检查、再导出一棵干净的树：

```bash
npm run public:check                              # 只读：列出公开文件，查个人目录、密钥、私有字样；有命中退出码 1
node scripts/pack-public.mjs --out <仓库外的空目录>  # 检查通过才复制，附 PUBLIC_MANIFEST.txt（sha256 清单）
```

排除规则：`docs/evidence/`、`node_modules/`、`.git/`、`.agents/`、`.hermes/`、`.env` 与 `.env.*`、`*.log`、`.DS_Store`。可以用 `--terms <词表文件>` 或环境变量 `GONGWEN_PRIVATE_TERMS` 追加自己的私有词（词表放仓库外）。公开仓库应从导出的树新建，不要直接推送本仓库的 Git 历史（历史里有内部证据）。

## 许可

本插件采用 [MIT](LICENSE) 许可。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

随附 SDK（`sdk/`、`docs/` 下宿主指南）采用 [MIT](sdk/LICENSE)，署名见 [sdk/NOTICE](sdk/NOTICE)；docs/SDK-LICENSE 与 docs/SDK-NOTICE 保留许可文本与署名。
