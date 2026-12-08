# -*- coding: utf-8 -*-
"""公文写作台出件公共件：版式加载、单位换算、字体检测、Markdown 轻量解析。

兼容 Python 3.9：不用 match/case，不用 X|Y 运行时注解。
"""
from __future__ import annotations

import copy
import os
import re
import shutil
import subprocess
import sys

import yaml

if sys.version_info < (3, 9):
    raise SystemExit("需要 Python 3.9 及以上，当前 %s" % sys.version.split()[0])

# ---------------------------------------------------------------- 单位换算
TWIPS_PER_INCH = 1440
MM_PER_INCH = 25.4
EMU_PER_MM = 36000


def mm_to_twips(mm):
    """毫米 → twips（1/20 磅），四舍五入到整数。"""
    return int(round(float(mm) * TWIPS_PER_INCH / MM_PER_INCH))


def pt_to_twips(pt):
    return int(round(float(pt) * 20))


def pt_to_half_points(pt):
    """字号 w:sz 的单位是半磅。"""
    return int(round(float(pt) * 2))


def mm_to_emu(mm):
    return int(round(float(mm) * EMU_PER_MM))


# ---------------------------------------------------------------- 命令行
def pick_path(positional, option, option_name, log=None):
    """长参数与位置参数二选一；都给且指向不同路径时以长参数为准并告警。都没给返回 None。"""
    log = log or sys.stderr
    if option and positional and os.path.realpath(option) != os.path.realpath(positional):
        log.write("【参数告警】%s %s 与位置参数 %s 不一致，以 %s 为准。\n"
                  % (option_name, option, positional, option_name))
    return option or positional


# ---------------------------------------------------------------- 版式加载
def _deep_merge(base, over):
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = copy.deepcopy(v)
    return out


REQUIRED_KEYS = [
    ("page", "width_mm"), ("page", "height_mm"), ("page", "margin_mm"),
    ("latin_font",), ("title", "font"), ("title", "size_pt"),
    ("body", "font"), ("body", "size_pt"), ("body", "line_spacing_pt"),
    ("body", "first_line_indent_chars"), ("heading1", "font"), ("heading2", "font"),
    ("footer", "page_number"),
]


def load_layout(path, preset=None):
    """读 layout.yaml，按 --preset 深合并 overrides，返回合并后的 dict（不含 overrides 键）。"""
    with open(path, "r", encoding="utf-8") as f:
        raw = yaml.safe_load(f) or {}
    if not isinstance(raw, dict):
        raise ValueError("layout.yaml 顶层应为键值表，实际为 %s" % type(raw).__name__)
    overrides = raw.pop("overrides", None) or {}
    layout = raw
    if preset:
        if preset not in overrides:
            raise ValueError("layout.yaml 的 overrides 里没有文体 %r（已有：%s）"
                             % (preset, ", ".join(sorted(overrides)) or "无"))
        layout = _deep_merge(layout, overrides[preset] or {})
    for keys in REQUIRED_KEYS:
        node = layout
        for k in keys:
            if not isinstance(node, dict) or k not in node:
                raise ValueError("layout.yaml 缺少必填项：%s" % ".".join(keys))
            node = node[k]
    for side in ("top", "bottom", "left", "right"):
        if side not in layout["page"]["margin_mm"]:
            raise ValueError("layout.yaml 缺少必填项：page.margin_mm.%s" % side)
    # 未写的元素继承正文
    body = layout["body"]
    for key in ("heading1", "heading2", "heading3"):
        h = layout.setdefault(key, {})
        h.setdefault("size_pt", body["size_pt"])
        h.setdefault("bold", False)
        h.setdefault("align", "left")
        h.setdefault("first_line_indent_chars", 0)
        h.setdefault("font", body["font"])
        h.setdefault("keep_with_next", False)
    layout["title"].setdefault("align", "center")
    layout["title"].setdefault("bold", False)
    layout["title"].setdefault("blank_line_after", True)
    layout["title"].setdefault("line_spacing_pt", body["line_spacing_pt"])
    body.setdefault("align", "justify")
    body.setdefault("bold", False)
    body.setdefault("space_before_pt", 0)
    body.setdefault("space_after_pt", 0)
    body.setdefault("strip_bold", True)
    lst = layout.setdefault("list", {})
    lst.setdefault("indent_chars", 2)
    lst.setdefault("bullet", "none")
    if lst["bullet"] not in ("none", "dot"):
        raise ValueError("list.bullet 只能是 none 或 dot，实际为 %r" % (lst["bullet"],))
    tf = layout.setdefault("theme_font", {})
    tf.setdefault("east_asia", body["font"])
    tf.setdefault("latin", layout["latin_font"])
    ad = layout.setdefault("addressee", {})
    ad.setdefault("font", body["font"])
    ad.setdefault("size_pt", body["size_pt"])
    sg = layout.setdefault("signature", {})
    sg.setdefault("font", body["font"])
    sg.setdefault("size_pt", body["size_pt"])
    sg.setdefault("right_indent_chars", 4)
    t = layout.setdefault("table", {})
    t.setdefault("font", body["font"])
    t.setdefault("size_pt", 14)
    t.setdefault("header_bold", True)
    t.setdefault("style", "Table Grid")
    t.setdefault("header_align", "center")
    t.setdefault("long_text_chars", 20)
    t.setdefault("min_col_twips", 800)
    cm = t.setdefault("cell_margin_twips", {})
    for side, v in (("top", 28), ("bottom", 28), ("left", 108), ("right", 108)):
        cm.setdefault(side, v)
    t.setdefault("caption_font", t["font"])
    t.setdefault("caption_size_pt", 12)
    t.setdefault("note_font", t["font"])
    t.setdefault("note_size_pt", 10.5)
    fb = layout.setdefault("font_fallback", {})
    if not isinstance(fb, dict):
        raise ValueError("font_fallback 应为「官方字体: 本机字体」的键值表")
    for k, v in fb.items():
        # #58 值可以是一个字体名，也可以是按优先级排的候选列表（跨平台：macOS / Windows / Linux 各写一个）
        if not (isinstance(v, str) or (isinstance(v, list) and v and all(isinstance(x, str) for x in v))):
            raise ValueError("font_fallback.%s 应为字体名或字体名列表" % k)
    layout.setdefault("image", {}).setdefault("align", "center")
    layout["image"].setdefault("max_width_ratio", 1.0)
    ft = layout["footer"]
    ft.setdefault("align", "center")
    ft.setdefault("font", "宋体")
    ft.setdefault("size_pt", 14)
    ft.setdefault("format", "{PAGE}")
    ft.setdefault("odd_even", False)
    if "{PAGE}" not in ft["format"]:
        raise ValueError("footer.format 必须含 {PAGE}")
    doc = layout.setdefault("document", {})
    doc.setdefault("created", "2000-01-01T00:00:00Z")
    doc.setdefault("author", "公文写作台")
    return layout


# 版式里所有「字体」字段的位置（layout_fonts 与 --preview-fonts 共用这一张表）
FONT_FIELDS = [
    ("latin_font",), ("title", "font"), ("body", "font"), ("heading1", "font"), ("heading2", "font"),
    ("heading3", "font"), ("addressee", "font"), ("signature", "font"), ("table", "font"),
    ("table", "caption_font"), ("table", "note_font"), ("footer", "font"),
    ("theme_font", "east_asia"), ("theme_font", "latin"),
]


def _get(layout, keys):
    node = layout
    for k in keys:
        node = node[k]
    return node


def layout_fonts(layout):
    """版式里出现的全部字体名（去重保序）。"""
    seen = []
    for keys in FONT_FIELDS:
        n = _get(layout, keys)
        if n not in seen:
            seen.append(n)
    return seen


def fallback_candidates(fb, name):
    """font_fallback 里某官方字体的替代候选（按优先级）；没写返回空列表。"""
    v = (fb or {}).get(name)
    if not v:
        return []
    return [v] if isinstance(v, str) else list(v)


def pick_fallback(fb, name, have):
    """取第一个本机已装的替代字体；have=None（无法检测）时取第一个候选；都没有返回 None。"""
    cands = fallback_candidates(fb, name)
    if have is None:
        return cands[0] if cands else None
    for c in cands:
        if c in have:
            return c
    return None


def preview_layout(layout, have):
    """--preview-fonts：按 font_fallback 把本机没装的字体换成本机有的字体。

    have 为本机字体族名集合（None 表示无法检测，此时一律按映射换）。返回 (新版式, 替换表, 无法替换的字体)。
    只换字体名，版式其他字段原样不动。
    """
    fb = layout.get("font_fallback") or {}
    out = copy.deepcopy(layout)
    mapping = {}
    unresolved = []
    for name in layout_fonts(layout):
        if have is not None and name in have:
            continue
        target = pick_fallback(fb, name, have)
        if target:
            mapping[name] = target
        elif name not in unresolved:
            unresolved.append(name)
    for keys in FONT_FIELDS:
        node = out
        for k in keys[:-1]:
            node = node[k]
        if node[keys[-1]] in mapping:
            node[keys[-1]] = mapping[node[keys[-1]]]
    return out, mapping, unresolved


def font_report(layout, have):
    """本机字体可用性：[{name, installed, preview}]。have=None 时 installed 为 None（无法检测）。"""
    fb = layout.get("font_fallback") or {}
    rows = []
    for name in layout_fonts(layout):
        installed = None if have is None else (name in have)
        preview = pick_fallback(fb, name, have) if installed is False else None
        rows.append({"name": name, "installed": installed, "preview": preview})
    return rows


def text_width_twips(layout):
    """版心宽（twips）= 纸宽 − 左边距 − 右边距，各自先换成 twips（与 sectPr 里写的整数一致）。"""
    pg = layout["page"]
    m = pg["margin_mm"]
    return mm_to_twips(pg["width_mm"]) - mm_to_twips(m["left"]) - mm_to_twips(m["right"])


def display_width(text):
    """按字宽计：中文与全角符号记 1，ASCII 半角记 0.5。"""
    w = 0.0
    for ch in text:
        w += 0.5 if ord(ch) < 0x2E80 and ch not in "—…　" else 1.0
    return w


def table_col_widths(rows_text, total, min_col, char_twips=280, pad_twips=216):
    """列宽按内容分配，总和恰为 total（twips 整数），每列至少 min_col。确定性：同样输入同样输出。

    rows_text：[[单元格文字]]（含表头）。每列「自然宽」= 最长单元格字宽 × 字宽 twips + 左右单元格边距，
    即不折行所需的宽度。全部放得下：按自然宽比例放大到总宽。放不下：自然宽不超过平均份额的列
    （序号、数字等短列）按自然宽给足，不折行；剩下的宽度由长列按自然宽比例分（长文本列折行）。
    """
    n = max(len(r) for r in rows_text)
    if n == 0:
        return []
    if n * min_col >= total:
        base = total // n
        out = [base] * n
        out[-1] += total - base * n
        return out
    natural = []
    for c in range(n):
        wmax = max(display_width(r[c]) if c < len(r) else 0 for r in rows_text)
        natural.append(max(float(min_col), max(wmax, 1.0) * char_twips + pad_twips))
    fixed = {}
    if sum(natural) > total:
        while True:
            free = [c for c in range(n) if c not in fixed]
            if not free:
                break
            share = (total - sum(fixed.values())) / float(len(free))
            newly = [c for c in free if natural[c] <= share]
            if not newly:
                break
            for c in newly:
                fixed[c] = natural[c]
    free = [c for c in range(n) if c not in fixed]
    rest = total - sum(fixed.values())
    wsum = sum(natural[c] for c in free)
    out = []
    for c in range(n):
        if c in fixed:
            out.append(int(fixed[c]))
        else:
            out.append(max(min_col, int(rest * natural[c] / wsum)) if wsum else min_col)
    # 取整余数给最宽的那列（同宽取最左），保证总和 = total
    widest = max(range(n), key=lambda c: (out[c], -c))
    out[widest] += total - sum(out)
    return out


def col_long_text(rows_text, threshold):
    """每列是否为长文本列（该列最长单元格字数 ≥ threshold，按字符数计）。"""
    n = max(len(r) for r in rows_text)
    return [max(len(r[c]) if c < len(r) else 0 for r in rows_text) >= threshold for c in range(n)]


# ---------------------------------------------------------------- 字体检测
# #58 起不只认 fc-list：普通 macOS / Windows 没有 fontconfig，改为「fc-list（有就用）∪ 扫描系统字体目录读 name 表」。
# 扫描只读 TrueType/OpenType（.ttf/.otf/.ttc/.otc）的 name 表族名（nameID 1 与 16，各语言版本都收），
# 纯标准库、兼容 Python 3.9；Windows 另读注册表 Fonts 键的显示名。
FONT_EXTS = (".ttf", ".otf", ".ttc", ".otc")
FONT_SCAN_MAX = 20000  # 单次最多读多少个字体文件（防止极端目录拖慢出件）


def fc_list_families():
    """fc-list 给出的族名集合；没有 fc-list 或运行失败返回 None。"""
    fc = shutil.which("fc-list")
    if not fc:
        return None
    try:
        out = subprocess.run([fc, ":", "family"], stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, timeout=60, check=False).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    names = set()
    for line in out.decode("utf-8", "replace").splitlines():
        for part in re.split(r"(?<!\\),", line):
            part = part.replace("\\", "").strip()
            if part:
                names.add(part)
    return names


def font_dirs(platform=None, env=None, home=None):
    """各平台的系统 / 用户字体目录（存在与否由调用方判断）。"""
    platform = platform or sys.platform
    env = os.environ if env is None else env
    home = home or os.path.expanduser("~")
    if platform.startswith("win"):
        windir = env.get("WINDIR") or env.get("SystemRoot") or r"C:\Windows"
        dirs = [os.path.join(windir, "Fonts")]
        if env.get("LOCALAPPDATA"):
            dirs.append(os.path.join(env["LOCALAPPDATA"], "Microsoft", "Windows", "Fonts"))
        return dirs
    if platform == "darwin":
        dirs = ["/System/Library/Fonts", "/Library/Fonts", os.path.join(home, "Library", "Fonts"),
                "/Network/Library/Fonts"]
        # 系统按需下载的字体（楷体-简、仿宋等）在 AssetsV2 的 Font 资源目录里
        assets = "/System/Library/AssetsV2"
        try:
            dirs += [os.path.join(assets, d) for d in sorted(os.listdir(assets)) if d.startswith("com_apple_MobileAsset_Font")]
        except OSError:
            pass
        return dirs
    xdg = env.get("XDG_DATA_HOME") or os.path.join(home, ".local", "share")
    return ["/usr/share/fonts", "/usr/local/share/fonts", os.path.join(xdg, "fonts"), os.path.join(home, ".fonts")]


_MAC_ENCODINGS = {0: "mac_roman", 1: "shift_jis", 2: "big5", 3: "euc_kr", 25: "gb2312"}


def _sfnt_names(rd, base):
    """一个 sfnt（字体集合里的一个字体）的族名集合（nameID 1 / 16）。rd(偏移, 长度) 按需读文件，不整个读进内存。"""
    import struct
    names = set()
    head = rd(base, 12)
    if len(head) < 12:
        return names
    num_tables = struct.unpack(">H", head[4:6])[0]
    recs = rd(base + 12, 16 * min(num_tables, 512))
    for i in range(len(recs) // 16):
        rec = recs[16 * i:16 * i + 16]
        if rec[:4] != b"name":
            continue
        off, length = struct.unpack(">II", rec[8:16])
        tbl = rd(off, min(length, 1 << 20))
        if len(tbl) < 6:
            break
        _fmt, count, str_off = struct.unpack(">HHH", tbl[:6])
        for j in range(count):
            r = 6 + 12 * j
            if r + 12 > len(tbl):
                break
            pid, eid, _lang, nid, ln, so = struct.unpack(">HHHHHH", tbl[r:r + 12])
            if nid not in (1, 16):
                continue
            raw = tbl[str_off + so:str_off + so + ln]
            try:
                if pid in (0, 3):
                    s = raw.decode("utf-16-be")
                elif pid == 1 and eid in _MAC_ENCODINGS:
                    s = raw.decode(_MAC_ENCODINGS[eid])
                else:
                    continue
            except (UnicodeDecodeError, LookupError):
                continue
            s = s.replace("\x00", "").strip()
            if s:
                names.add(s)
        break
    return names


def font_file_families(path):
    """读一个字体文件的全部族名（含各语言版本，如 Songti SC / 宋体-简）；读不了返回空集合。只读文件头与 name 表。"""
    import struct
    try:
        f = open(path, "rb")
    except OSError:
        return set()
    try:
        def rd(off, n):
            f.seek(off)
            return f.read(n)
        tag = rd(0, 12)
        if len(tag) < 12:
            return set()
        if tag[:4] == b"ttcf":
            n = struct.unpack(">I", tag[8:12])[0]
            offs = rd(12, 4 * min(n, 64))
            names = set()
            for i in range(len(offs) // 4):
                names |= _sfnt_names(rd, struct.unpack(">I", offs[4 * i:4 * i + 4])[0])
            return names
        if tag[:4] in (b"\x00\x01\x00\x00", b"OTTO", b"true", b"typ1"):
            return _sfnt_names(rd, 0)
        return set()
    except (OSError, struct.error):
        return set()
    finally:
        f.close()


def scan_font_families(dirs, limit=FONT_SCAN_MAX):
    """扫描若干目录（递归）里的字体文件，返回 (族名集合, 读到的文件数)。目录都不存在时返回 (None, 0)。"""
    names = set()
    seen = 0
    any_dir = False
    for d in dirs:
        if not os.path.isdir(d):
            continue
        any_dir = True
        for root, _subdirs, files in os.walk(d):
            for fn in files:
                if not fn.lower().endswith(FONT_EXTS):
                    continue
                seen += 1
                if seen > limit:
                    return names, seen
                names |= font_file_families(os.path.join(root, fn))
    return (names if any_dir else None), seen


def windows_registry_families():
    """Windows 注册表 Fonts 键里的显示名（「SimSun & NSimSun (TrueType)」→ SimSun、NSimSun）；非 Windows 返回空集合。"""
    names = set()
    try:
        import winreg  # noqa: F401  仅 Windows 有
    except ImportError:
        return names
    key_path = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts"
    for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        try:
            with winreg.OpenKey(hive, key_path) as k:
                i = 0
                while True:
                    try:
                        name = winreg.EnumValue(k, i)[0]
                    except OSError:
                        break
                    i += 1
                    name = re.sub(r"\s*\((TrueType|OpenType|All res)\)\s*$", "", name)
                    for part in name.split("&"):
                        if part.strip():
                            names.add(part.strip())
        except OSError:
            continue
    return names


def font_detection(platform=None, dirs=None, use_fc=True):
    """本机字体检测：返回 (族名集合或 None, 检测方式说明)。

    fc-list 有就用，同时扫描字体目录（fc-list 看不到 macOS 按需下载的字体）；Windows 再并上注册表显示名。
    三种都拿不到时返回 (None, "")，调用方按「无法检测」处理。
    """
    platform = platform or sys.platform
    methods = []
    have = set()
    fc = fc_list_families() if use_fc else None
    if fc is not None:
        have |= fc
        methods.append("fc-list")
    scanned, count = scan_font_families(font_dirs(platform) if dirs is None else dirs)
    if scanned is not None:
        have |= scanned
        methods.append("扫描字体目录（%d 个文件）" % count)
    if platform.startswith("win"):
        reg = windows_registry_families()
        if reg:
            have |= reg
            methods.append("注册表")
    if not methods:
        return None, ""
    return have, " + ".join(methods)


def installed_font_families():
    """返回本机已装字体的全部族名/别名集合；无法检测时返回 None。"""
    return font_detection()[0]


def font_install_hint(platform=None):
    """缺公文字体时的中文指引（出件告警与设置页「运行环境」共用）。"""
    platform = platform or sys.platform
    if platform.startswith("win"):
        how = "Windows：右键字体文件选「为所有用户安装」"
    elif platform == "darwin":
        how = "macOS：双击字体文件，在「字体册」里点「安装」"
    else:
        how = "Linux：把字体文件复制到 ~/.local/share/fonts，再运行 fc-cache -f"
    return ("正式件仍按 GB/T 9704 写规定字体名，装了这些字体的电脑打开即显示正确；"
            "要在本机看准版式，请从单位或字体厂商的正版渠道取得字体文件后安装（%s），装好后重新导出。" % how)


def check_fonts(layout):
    """返回 (missing_list, detectable)。不做任何替换。"""
    have = installed_font_families()
    if have is None:
        return [], False
    missing = [n for n in layout_fonts(layout) if n not in have]
    return missing, True


# ---------------------------------------------------------------- Markdown 解析
# 块类型：title / h1 / h2 / h3 / body / ulist / olist / table / image，
# #40 起另有公文要素：addressee（主送机关）/ table_caption（表标题）/ table_note（表注）/ signature（落款）
_RE_HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
_RE_OLIST = re.compile(r"^\s{0,3}(\d+[.)、．])\s+(.*)$")
_RE_ULIST = re.compile(r"^\s{0,3}[-*+]\s+(.*)$")
_RE_IMAGE = re.compile(r"^\s*!\[([^\]]*)\]\(\s*<?([^)>\s]+)>?(?:\s+\"[^\"]*\")?\s*\)\s*$")
# 表格分隔行：按 GFM，每格至少一个 -（「:-」「:--」都合法）。#40 之前要求 ≥3 个 -，
# 真机稿件「| :- | :-------- |」的整张表被当成带竖线的正文段出件（用户说「表格在 Word 里是错的」的来源之一）。
# 为防止把单独一行 - 当分隔行，另要求分隔行格数与表头格数相同（table_start）。
_RE_TABLE_SEP = re.compile(r"^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$")
_RE_HR = re.compile(r"^\s{0,3}([-*_])(\s*\1){2,}\s*$")
# __粗体__ 按 CommonMark 不能出现在词中间（前后紧挨文字时不算）：公文里的「2027年__月__日」「____万元」
# 是待填空白，不是粗体。#40 之前按 __(.+?)__ 匹配，会吃掉空白下划线（真机稿件「年__月__日」出件少了两个 _）。
_UNDERSCORE_BOLD = r"(?<![\w_])__(?![\s_])(.+?)(?<![\s_])__(?![\w_])"
_RE_BOLD = re.compile(r"\*\*(.+?)\*\*|" + _UNDERSCORE_BOLD)
_RE_UNDERSCORE_BOLD = re.compile(_UNDERSCORE_BOLD)

HEADING_KIND = {2: "h1", 3: "h2", 4: "h3"}


def parse_inline(text):
    """把一段文字拆成 [(text, bold)]，只识别 **粗体** / __粗体__。"""
    runs = []
    pos = 0
    for m in _RE_BOLD.finditer(text):
        if m.start() > pos:
            runs.append((text[pos:m.start()], False))
        runs.append((m.group(1) if m.group(1) is not None else m.group(2), True))
        pos = m.end()
    if pos < len(text):
        runs.append((text[pos:], False))
    return [r for r in runs if r[0]]


def table_start(lines, i):
    """lines[i] 是表头、lines[i+1] 是分隔行（格数相同）。"""
    if "|" not in lines[i] or i + 1 >= len(lines) or not _RE_TABLE_SEP.match(lines[i + 1]):
        return False
    return len(_split_row(lines[i])) == len(_split_row(lines[i + 1]))


def _split_row(line):
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return [c.strip() for c in s.split("|")]


def _join_lines(lines):
    out = ""
    for ln in lines:
        ln = ln.strip()
        if not out:
            out = ln
        elif re.match(r"[A-Za-z0-9]", ln[:1]) and re.match(r"[A-Za-z0-9,.;:]", out[-1:]):
            out += " " + ln
        else:
            out += ln
    return out


def parse_markdown(md_text):
    """返回块列表。每块 dict：kind、runs（行内）、以及 table 的 rows / image 的 alt、src。

    第一个 # 是文件标题；之后再出现的 # 按一级标题处理（并在 warnings 里提示）。
    """
    lines = md_text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    blocks = []
    warnings = []
    para = []
    seen_title = False
    i = 0

    def flush():
        if para:
            text = _join_lines(para)
            blocks.append({"kind": "body", "runs": parse_inline(text), "text": text,
                           "lines": [ln.strip() for ln in para]})
            del para[:]

    while i < len(lines):
        line = lines[i]
        if not line.strip():
            flush()
            i += 1
            continue
        m = _RE_HEADING.match(line)
        if m:
            flush()
            level = len(m.group(1))
            text = m.group(2)
            if level == 1 and not seen_title:
                kind = "title"
                seen_title = True
            elif level == 1:
                kind = "h1"
                warnings.append("第 %d 行：出现第二个 #，按一级标题处理" % (i + 1))
            else:
                kind = HEADING_KIND.get(level, "h3")
                if level > 4:
                    warnings.append("第 %d 行：%d 级标题按三级标题处理" % (i + 1, level))
            blocks.append({"kind": kind, "runs": parse_inline(text), "text": text})
            i += 1
            continue
        if _RE_HR.match(line) and not para:
            i += 1
            continue
        m = _RE_IMAGE.match(line)
        if m:
            flush()
            blocks.append({"kind": "image", "alt": m.group(1), "src": m.group(2), "runs": [], "text": ""})
            i += 1
            continue
        if table_start(lines, i):
            flush()
            rows = [_split_row(line)]
            i += 2
            while i < len(lines) and lines[i].strip() and "|" in lines[i]:
                rows.append(_split_row(lines[i]))
                i += 1
            width = max(len(r) for r in rows)
            rows = [r + [""] * (width - len(r)) for r in rows]
            blocks.append({"kind": "table", "rows": [[parse_inline(c) for c in r] for r in rows],
                           "raw_rows": rows, "runs": [], "text": ""})
            continue
        m = _RE_OLIST.match(line)
        if m:
            flush()
            text = m.group(1) + " " + m.group(2)
            i += 1
            # 续行（缩进的非列表行）并入本项
            cont = [text]
            while i < len(lines) and lines[i].strip() and lines[i].startswith((" ", "\t")) \
                    and not _RE_OLIST.match(lines[i]) and not _RE_ULIST.match(lines[i]):
                cont.append(lines[i])
                i += 1
            text = _join_lines(cont)
            blocks.append({"kind": "olist", "runs": parse_inline(text), "text": text})
            continue
        m = _RE_ULIST.match(line)
        if m:
            flush()
            i += 1
            cont = [m.group(1)]
            while i < len(lines) and lines[i].strip() and lines[i].startswith((" ", "\t")) \
                    and not _RE_OLIST.match(lines[i]) and not _RE_ULIST.match(lines[i]):
                cont.append(lines[i])
                i += 1
            text = _join_lines(cont)
            blocks.append({"kind": "ulist", "runs": parse_inline(text), "text": text})
            continue
        if line.lstrip().startswith(">"):
            line = line.lstrip()[1:]
        para.append(line)
        i += 1
    flush()
    classify_elements(blocks)
    return blocks, warnings


# ---------------------------------------------------------------- 公文要素识别（#40，规则，不经模型）
_RE_CAPTION = re.compile(r"^(附表|表\s*[0-9０-９一二三四五六七八九十]+)")
_RE_NOTE = re.compile(r"^(注\s*[0-9０-９]*\s*[：:]|说明\s*[：:])")
_CN_NUM = "〇零○一二三四五六七八九十"
_RE_DATE = re.compile(r"^(\d{4}年\d{1,2}月\d{1,2}日|[%s]{4}年[%s]{1,3}月[%s]{1,3}日)$" % (_CN_NUM, _CN_NUM, _CN_NUM))
_SIGN_END_PUNCT = "。；;：:，,！？!?、"
CAPTION_MAX = 80
ADDRESSEE_MAX = 40
SIGNER_MAX = 40


def plain_text(block):
    return "".join(t for t, _ in block.get("runs") or [])


def is_date_line(text):
    return bool(_RE_DATE.match(re.sub(r"\s+", "", text)))


# 署名行不会出现的写法：公文固定结尾语（特此报告 / 妥否，请批示 / 以上报告 / 请审议）与附件说明（附件：…）
_SIGN_NOT_PREFIX = ("附件", "特此", "妥否", "以上", "请")
_SIGN_NOT_CHARS = "：，"


def _signer_ok(text):
    t = text.strip()
    if not t or len(t) > SIGNER_MAX or t[-1] in _SIGN_END_PUNCT or is_date_line(t):
        return False
    if any(ch in t for ch in _SIGN_NOT_CHARS):
        return False
    return not t.startswith(_SIGN_NOT_PREFIX)


def _as(block, kind, text=None):
    out = dict(block)
    out["kind"] = kind
    if text is not None:
        out["text"] = text
        out["runs"] = parse_inline(text)
    out.pop("lines", None)
    return out


def classify_elements(blocks):
    """在 body 块里认出主送机关、表标题、表注、落款（原地改 kind；落款可能把一段拆成两段）。

    只认 body 块；文字一个字不改，只换块类型（拆段时按原稿的换行拆，去空白后逐字不变）。
    """
    n = len(blocks)
    for i, b in enumerate(blocks):
        if b["kind"] != "body":
            continue
        txt = plain_text(b).strip()
        nxt = blocks[i + 1]["kind"] if i + 1 < n else None
        prv = blocks[i - 1]["kind"] if i > 0 else None
        if nxt == "table" and len(txt) <= CAPTION_MAX and _RE_CAPTION.match(txt):
            blocks[i] = _as(b, "table_caption")
        elif prv in ("table", "table_note") and _RE_NOTE.match(txt):
            blocks[i] = _as(b, "table_note")
    # 主送机关：标题后的第一块
    if blocks and blocks[0]["kind"] == "title" and n > 1 and blocks[1]["kind"] == "body":
        txt = plain_text(blocks[1]).strip()
        if txt.endswith("：") and len(txt) <= ADDRESSEE_MAX:
            blocks[1] = _as(blocks[1], "addressee")
    # 落款：文末。①最后一段两行、末行是成文日期：拆成「署名 + 日期」；首行不像署名（结尾语、附件说明、
    #          过长、带标点）时拆成「正文 + 日期」，只有日期进落款
    #        ②最后一段单行是日期：它是落款；前一段是单行且像署名时也算署名（_signer_ok）
    if not blocks or blocks[-1]["kind"] != "body":
        return
    last = blocks[-1]
    lines = [ln for ln in last.get("lines") or [] if ln]
    if not lines or not is_date_line(lines[-1]):
        return
    if len(lines) == 2:
        head = "signature" if _signer_ok(lines[0]) else "body"
        blocks[-1:] = [_as(last, head, lines[0]), _as(last, "signature", lines[1])]
        return
    if len(lines) != 1:
        return
    blocks[-1] = _as(last, "signature")
    if len(blocks) >= 2 and blocks[-2]["kind"] == "body":
        prev_lines = [ln for ln in blocks[-2].get("lines") or [] if ln]
        if len(prev_lines) == 1 and _signer_ok(prev_lines[0]):
            blocks[-2] = _as(blocks[-2], "signature")


def visible_text_independent(md_text):
    """与解析器无关的另一条路：用正则剥掉 Markdown 标记，得到读者应看到的文字。

    用于逐字保真比对（去掉全部空白后比较）。
    """
    out = []
    lines = md_text.replace("\r\n", "\n").split("\n")
    sep = re.compile(r"^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$")

    def cells(ln):
        t = ln.strip()
        t = t[1:] if t.startswith("|") else t
        t = t[:-1] if t.endswith("|") else t
        return len(t.split("|"))
    # 先标出表格行：含竖线的行 + 下一行是分隔行 → 表头；其后连续的非空含竖线行 → 表体。
    # 只有表格行才剥竖线，普通正文里的竖线原样保留。
    table_rows = set()
    i = 0
    while i < len(lines):
        if "|" in lines[i] and i + 1 < len(lines) and sep.match(lines[i + 1]) \
                and cells(lines[i]) == cells(lines[i + 1]):
            table_rows.update((i, i + 1))
            i += 2
            while i < len(lines) and lines[i].strip() and "|" in lines[i]:
                table_rows.add(i)
                i += 1
            continue
        i += 1
    for idx, ln in enumerate(lines):
        s = ln.strip()
        if not s:
            continue
        if idx in table_rows and sep.match(s):
            continue
        if re.match(r"^([-*_])(\s*\1){2,}$", s):
            continue
        if re.match(r"^!\[[^\]]*\]\([^)]*\)$", s):
            continue
        s = re.sub(r"^#{1,6}\s+", "", s)
        s = re.sub(r"\s+#+$", "", s)
        s = re.sub(r"^>\s?", "", s)
        s = re.sub(r"^[-*+]\s+", "", s)
        s = s.replace("**", "")
        s = _RE_UNDERSCORE_BOLD.sub(lambda m: m.group(1), s)
        if idx in table_rows:
            s = s.replace("|", "")
        out.append(s)
    return "".join(out)


def squash(text):
    return re.sub(r"\s+", "", text)


DIGIT_RUN = re.compile(r"\d+(?:[.,．]\d+)*%?")


def digit_runs(text):
    return DIGIT_RUN.findall(text)
