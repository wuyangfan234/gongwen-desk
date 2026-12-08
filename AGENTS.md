# 插件开发指引

先读 README.md、docs/ARCHITECTURE.md、docs/STUDIO_CTX.md、docs/STUDIO_RETURNS.md、
docs/FIELD_REFERENCE.md、docs/HOST_API.md、docs/DEVELOPMENT.md 和 docs/CONTRACTS.md。
精确宿主类型见 sdk/src/index.ts 及其导出的模块；可选 JSON 字段不用时省略，不传 undefined。

- 跨边界及持久化数据结构声明在 contracts/plugin.json，写清每个字段及操作的含义。
- 使用契约校验实际输入、输出和存储，不在 handler 中另定义未登记的公开结构。
- 数据结构变化时直接修改相关 Markdown 和字段说明，解释默认值及兼容/迁移行为，并补充测试。
- 文档可直接编辑，与代码一起提交；无需生成命令或修改哈希记录。
- 完成前运行 npm run harness:check 和 npm test；存在 build 时也运行它。
- 宿主指南由 Studio 维护；升级 SDK 时一起更新，不修改宿主类型来绕过契约。
- 使用真实 run.identity 分区数据；登记资源清理并响应 signal。
- UI、工具及 Agent 使用已声明的 Studio 通道；不依赖宿主源码、数据库或登录凭证。

- 新版插件必须在 manifest.i18n 中为 PLUGIN_LOCALES 列出的每种语言提供名称、描述、页面及显式导航标题；界面按 ctx.locale 国际化。保留 fallback 字符串及稳定 ID，升级 SDK 时补齐翻译。

## 本插件约定（公文写作台）

- 只做中文：插件只服务中国公文场景，界面与文档只做中文、不做英文。`manifest.i18n` 里各语言条目只为满足宿主校验，统一写中文，不做多语言翻译。
- `tests/server.test.mjs` 加载的是 `dist/server.mjs`（存在时）：改了 `src/**` 必须先 `npm run build` 再 `npm test`，否则测的是旧产物。
- 工具返回的 `content` 会原样显示在用户的工具卡片里，模型也只收到这段文字（收不到 `error`/`data`）：只写给人看的话；给模型的处理规则写进 `chatInstructions`，按 `REFUSAL_MARK` 开头标记识别（见 docs/CONTRACTS.md「工具返回文字只写给人看」）。
- 段号口径：`[n]` 不含 Markdown 标题行；助手回复、修改条、`para` 共用这一套（见 docs/CONTRACTS.md「修改」）。
