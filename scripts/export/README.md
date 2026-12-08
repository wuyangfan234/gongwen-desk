# 出件脚本（第 5 期）

把 `draft.md` 按仓库根的 `layout.yaml` 出成统一公文版式的 Word，逐项校验，并生成写作说明。
排版不经模型；同稿同配置出件逐字节一致。要求 Python 3.9+、python-docx、PyYAML。

插件「导出 Word」按钮（RPC `export.docx`，#20）用自动探测到的 Python（#58：`GONGWEN_PYTHON` → 插件数据目录 venv → PATH → 常见安装位置，取第一个装有 python-docx 与 PyYAML 的 3.9+）依次调用这三个脚本，md2docx 带 `--doc-dir <稿件目录> --json`；见 docs/CONTRACTS.md「出件」。

## 三条命令

```bash
# 1. 出件
python3 scripts/export/md2docx.py --in scripts/export/sample/draft.md --layout layout.yaml --out out/稿件.docx

# 2. 校验（输出 PASS/FAIL 表；--out-json 另存 JSON）
python3 scripts/export/verify_docx.py --docx out/稿件.docx --layout layout.yaml --md scripts/export/sample/draft.md --out-json out/校验.json

# 3. 写作说明（来源清单 + 待核定事项）
python3 scripts/export/notes.py --dir scripts/export/sample --out out/写作说明.md
```

## 参数

| 脚本 | 参数 | 说明 |
|---|---|---|
| md2docx.py | `--in` | 输入稿件 |
| | `--layout` / `-l` | 版式文件 |
| | `--out` / `-o` | 输出 .docx |
| | `--preset` | 按文体覆盖，取 `layout.yaml` 里 `overrides` 的键 |
| | `--strict-fonts` | 缺字体直接失败（退出码 3），默认只告警 |
| | `--doc-dir` | 稿件目录：图片解析后必须在其内，绝对路径、`../`、指向目录外的软链接一律 rc=2。插件调用必传；命令行不传时不限制（旧行为） |
| | `--json` | 成功时把结果（`out`、`sha256`、`bytes`、`blocks`、`missing_fonts`、`warnings`、`fonts`、`preview_fonts`，预览件另有 `font_substitutions`）以 JSON 打到标准输出 |
| | `--preview-fonts` | 预览件：按 `layout.yaml` 的 `font_fallback` 把本机没装的字体换成本机字体，只供本机看效果；正式件不要加 |
| verify_docx.py | `--docx` | 待校验文件 |
| | `--layout` / `-l`、`--preset` | 与出件时一致 |
| | `--md` | 原稿；给出后增加段落数、逐字保真、数字串比对 |
| | `--json` | 结果以 JSON 打到标准输出，代替表格 |
| | `--out-json` | 另把 JSON 写入文件，表格照常输出 |
| notes.py | `--dir` | 稿件目录（含 sources.yaml、review/*.yaml） |
| | `--out` / `-o` | 输出路径，默认 `<稿件目录>/out/写作说明.md` |
| | `--title` | 指定稿件标题 |

兼容旧写法：三个脚本仍接受位置参数（`md2docx.py draft.md -l layout.yaml -o out.docx` 等）。
长参数与位置参数同时给出且路径不一致时，以长参数为准，并在 stderr 输出【参数告警】。

## 退出码

坏输入（版式 YAML 语法错、图片损坏或无法识别、docx 缺正文或节属性）一律 rc=2，stderr 给出原因，不打 Traceback。


- md2docx.py：0 成功；2 输入或版式错误（含 `--doc-dir` 下图片越界）；3 `--strict-fonts` 下缺字体。
- verify_docx.py：0 全部 PASS；1 有 FAIL；2 无法校验。WARN（如本机缺字体）不影响退出码。
- notes.py：0 成功；2 输入错误。

## 已知限制

- 图片目录限制只在传 `--doc-dir` 时生效（插件 RPC 一律传，#20 已接入）；命令行不传时仍可写绝对路径或 `../`，只适合本人使用。
- #58 起字体检测 = `fc-list`（有就用）∪ 扫描系统字体目录（读 name 表）∪ Windows 注册表；三者都拿不到时才无法检测：md2docx 只提示“未核对”，verify_docx 记一项 WARN，不会判缺失。
- 图片只校验“能否被 python-docx 解析”；只有文件头、像素数据残缺但头部完整的图片仍可能出件成功，打开 Word 时显示为破图。

## 字体

缺字体时 stderr 输出【字体告警】（并写明预览件用哪个字体替代），另输出一行【字体】本机字体可用性摘要；docx 内仍写版式指定的字体名，不做替换。
`--preview-fonts` 才按 `font_fallback` 替换（#58 起值可写候选列表，取第一个本机已装的）。有缺失字体时另输出一行【字体指引】（怎么装，按平台）。
只看本机缺哪些字体、不出件：`python3 scripts/export/fonts.py --layout layout.yaml`（加 `--json` 输出一行 JSON，设置页「运行环境」用它）。插件界面不出预览件（告警里只写「X 将用 Y 替代」），要看本机效果在终端跑：

```bash
/usr/bin/python3 scripts/export/md2docx.py --in <稿件目录>/draft.md --layout layout.yaml \
  --out <稿件目录>/out/预览.docx --preview-fonts
```

预览件只换字体名、不改版式；不要当正式件发。

## 公文版式（#40）

GB/T 9704-2012 正文部分的规则（表标题、表注、主送、落款识别，表格、页码、去粗体、包级清理）见 docs/CONTRACTS.md「公文版式标准化（#40）」。
固定样稿 `sample/gbt9704.md` 覆盖全部要素，`tests/export` 出件后直接断言 XML。
本机缺公文字体、LibreOffice 渲染中文为空白，中文视觉版式未在本机渲染验证。

## 自测

```bash
/usr/bin/python3 -m unittest discover -s tests/export -v
```
