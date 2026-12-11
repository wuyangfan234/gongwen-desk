# 参与贡献

欢迎提问题、报缺陷、提改进。本插件只服务中国公文场景，界面、文档、Issue 与 PR 讨论都用中文。

参与本项目即表示同意遵守[贡献者公约](CODE_OF_CONDUCT.md)。

## 安全漏洞不要公开提

凭据可能泄露、越权读写稿件、可被利用的输入这类问题，**不要**开公开 Issue 或 PR 贴细节，请按 [SECURITY.md](SECURITY.md)「报告安全问题」一节走私密报告渠道。

## 开发环境

- Node.js 22（版本写在仓库根的 `.node-version`，nvm、fnm、Volta 等都能读它）。
- `git`：稿件仓库与测试都要用。
- 可选：Python 3.9 或以上，装 `python-docx` 与 `PyYAML`，只用于跑 `scripts/export/*.py` 参考脚本的对照测试；插件本身不依赖 Python。
- 宿主：Hermes Web UI（Ekko Studio），在真实宿主里试用插件见 [README.md](README.md)「安装与启用」。

```bash
npm ci
```

编辑器请启用 EditorConfig（仓库根有 `.editorconfig`：UTF-8、LF、文件末尾留换行、不留行尾空白、默认两空格缩进、Python 四空格）。

动手前建议读 [AGENTS.md](AGENTS.md)（本插件约定）、[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)（开发约定）与 [docs/CONTRACTS.md](docs/CONTRACTS.md)（接口与数据格式）。

## 门禁：提交前按顺序跑完

```bash
npm run build           # 1. 重建 dist/server.mjs 与 dist/client.mjs
npm run harness:check   # 2. 插件 harness 检查（manifest、契约、i18n 等）
npm run public:check    # 3. 公开包检查：个人目录、密钥、私有字样，有命中退出码 1
npm test                # 4. 单元测试
```

顺序有讲究：

- `npm test` 加载的是 `dist/server.mjs`，改了 `src/**` 不先 build 就是在测旧产物。
- `dist/` 随仓库提交。CI 会重新构建并要求 `git diff --exit-code -- dist/` 为空，所以改了源码要把重建后的 `dist/` 一起提交。
- `public:check` 有命中时改内容（换成示例路径、占位值），不要改排除规则绕过去。

可选：`python3 -m unittest discover -s tests/export -v` 跑出件参考脚本对照测试（CI 也会跑）。

CI（`.github/workflows/check.yml`）在每个 PR 上跑同一套检查，外加服务端 bundle 自包含检查与空白检查（`git diff --check`）。

## 改动的基本要求

- 只做中文：界面文案和文档只写中文。`plugin.json` 里 `manifest.i18n` 各语言条目只为满足宿主校验，统一填中文。
- 跨边界与持久化的数据结构登记在 `contracts/plugin.json`；结构变了，同一个 PR 里改契约、改 `docs/` 里对应说明、补测试。
- 改前端要在真实宿主里渲染过，PR 里附截图。
- 不提交 `.env`、密钥、个人路径或任何真实稿件内容。

## 提交信息

沿用仓库现有风格：

```
<类型>(gongwen-desk): #<编号> <一句话说明改了什么>
```

- 类型：`feat` 新功能、`fix` 修缺陷、`docs` 文档、`test` 测试、`chore` 构建与发版杂项。
- 编号：对应的 Issue 编号；没有 Issue 的小改动可以省略。
- 说明用中文，写结果而不是过程。例：`fix(gongwen-desk): #12 导出 Word 时表格跨页标题行不再丢失`。

## Issue 与 PR 流程

1. **先开 Issue**：缺陷写清版本（README 顶部或插件中心可见）、宿主版本、复现步骤、期望与实际表现，附截图或报错原文（先去掉令牌与个人路径）。新功能先说要解决的场景，讨论清楚再动手，免得做完不合。
2. **从 `main` 拉分支**，一个 PR 只做一件事。
3. **本地跑完四条门禁**，在 PR 描述里写：关联的 Issue、改了什么、怎么验证的（门禁结果、界面截图）。
4. **涉及使用方式的改动**同步改 `docs/使用说明.md`、`docs/已知限制.md` 等文档；版本号与 `CHANGELOG.md` 定版由维护者在发版时处理。
5. CI 全绿、维护者审过后合入。

## 许可

提交到本仓库的贡献按 [MIT](LICENSE) 许可发布。
