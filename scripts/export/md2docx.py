#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Markdown → 统一公文版式 Word。

用法：
  python3 scripts/export/md2docx.py --in draft.md --layout layout.yaml --out out/稿件.docx [--preset hetong] [--strict-fonts] [--doc-dir <稿件目录>] [--preview-fonts]
  （兼容旧写法：md2docx.py draft.md -l layout.yaml -o out.docx；--in 与位置参数不一致时以 --in 为准并告警）

规则：
- 排版只由 layout.yaml 决定，不经模型；同稿同配置输出逐字节一致（固定文档属性与 zip 时间戳）。
- # 为文件标题，## 一级标题，### 二级标题，#### 三级标题；首行缩进只给正文段落。
- 字体缺失只告警（stderr，带【字体告警】），docx 里仍写版式指定的字体名，不替换。
  --strict-fonts 时字体缺失直接失败（退出码 3）。
- --preview-fonts（#40）：按 layout.yaml 的 font_fallback 把本机没装的字体换成本机有的字体，
  只供本机看效果；正式件不加该参数。
- 产物清理（#40）：不带 python-docx 模板的 stylesWithEffects.xml（模板原样，标题粗体 + 主题字体 + 蓝色），
  主题字体改成版式字体，styles.xml 只留用到的样式且都不带编号（numPr）。
- --doc-dir（插件 RPC 调用时必传）：稿件引用的图片解析后必须落在该目录内，拒绝绝对路径、
  ../ 越界与指向目录外的软链接（rc=2）。不传时保持命令行旧行为（不限制）。
- 退出码：0 成功；2 输入/版式错误（含图片越界）；3 严格模式下字体缺失。
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import io
import json
import os
import re
import struct
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from gw_common import (  # noqa: E402
    col_long_text, font_install_hint, font_report, installed_font_families, layout_fonts, load_layout, mm_to_emu,
    mm_to_twips, parse_markdown, pick_path, plain_text, preview_layout, pt_to_half_points,
    pt_to_twips, table_col_widths, text_width_twips,
)

import yaml  # noqa: E402
from docx import Document  # noqa: E402
from docx.image.exceptions import UnrecognizedImageError  # noqa: E402
from docx.image.image import Image as DocxImage  # noqa: E402
from docx.oxml import OxmlElement  # noqa: E402
from docx.oxml.ns import qn  # noqa: E402
from docx.shared import Emu  # noqa: E402

ALIGN_MAP = {"left": "left", "center": "center", "right": "right", "justify": "both", "both": "both"}

# 版式元素 → Word 样式名（verify_docx.py 用同一张表）
STYLE_NAMES = {
    "body": "Normal",
    "title": "Title",
    "h1": "Heading 1",
    "h2": "Heading 2",
    "h3": "Heading 3",
    "ulist": "List Bullet",
    "olist": "GW List Number",
    "table": "GW Table Text",
    "image": "GW Image",
    "footer": "Footer",
    "addressee": "GW Addressee",
    "table_caption": "GW Table Caption",
    "table_note": "GW Table Note",
    "signature": "GW Signature",
}
# 标题类块：粗细只由版式决定，稿件里的 ** 不生效
HEADING_KINDS = ("title", "h1", "h2", "h3")
# 按段落出件的块（表格、图片另行处理）
PARA_KINDS = HEADING_KINDS + ("body", "ulist", "olist", "addressee", "table_caption", "table_note", "signature")
# list.bullet = dot 时无序列表行首加的符号（只此一个字符，verify_docx 按它剥掉再比对逐字）
BULLET_DOT = "\u00b7"


class ExportError(Exception):
    pass


# python-docx 读图会抛的异常：InvalidImageStreamError / UnexpectedEndOfFileError /
# UnrecognizedImageError 三者互不继承；gif.py 透出 struct.error；jpeg.py:224 直接
# raise Exception("unexpected end of file")。因此读图那一小段用 except Exception 兜底。


# ---------------------------------------------------------------- XML 小工具
def _el(tag, **attrs):
    e = OxmlElement(tag)
    for k, v in attrs.items():
        e.set(qn("w:" + k), str(v))
    return e


def _drop(parent, tag):
    for child in parent.findall(qn(tag)):
        parent.remove(child)


def _rpr(east, latin, size_pt, bold):
    rpr = _el("w:rPr")
    rpr.append(_el("w:rFonts", ascii=latin, hAnsi=latin, eastAsia=east, cs=latin, hint="eastAsia"))
    rpr.append(_el("w:b", val=1 if bold else 0))
    rpr.append(_el("w:bCs", val=1 if bold else 0))
    rpr.append(_el("w:i", val=0))
    rpr.append(_el("w:color", val="000000"))
    hp = pt_to_half_points(size_pt)
    rpr.append(_el("w:sz", val=hp))
    rpr.append(_el("w:szCs", val=hp))
    return rpr


def _ppr(align, line_pt=None, indent_chars=0, size_pt=16, left_chars=0,
         keep_next=False, outline=None, keep=None, right_chars=0):
    """line_pt=None 表示单倍行距（auto 240）。indent 同时写 *Chars 与 twips，两者一致。"""
    ppr = _el("w:pPr")
    if keep_next:
        ppr.append(_el("w:keepNext"))
    for k in keep or []:
        ppr.append(k)
    if line_pt is None:
        ppr.append(_el("w:spacing", before=0, after=0, line=240, lineRule="auto"))
    else:
        ppr.append(_el("w:spacing", before=0, after=0, line=pt_to_twips(line_pt), lineRule="exact"))
    char_tw = pt_to_twips(size_pt)
    # 四个属性都显式写出，避免从 Normal 继承首行缩进
    ind = {"leftChars": int(round(left_chars * 100)),
           "left": int(round(left_chars * char_tw)),
           "firstLineChars": int(round(indent_chars * 100)),
           "firstLine": int(round(indent_chars * char_tw))}
    if right_chars:
        ind["rightChars"] = int(round(right_chars * 100))
        ind["right"] = int(round(right_chars * char_tw))
    ppr.append(_el("w:ind", **ind))
    ppr.append(_el("w:jc", val=ALIGN_MAP.get(align, align)))
    if outline is not None:
        ppr.append(_el("w:outlineLvl", val=outline))
    return ppr


def _get_or_add_para_style(doc, name, based_on="Normal"):
    from docx.enum.style import WD_STYLE_TYPE
    try:
        return doc.styles[name]
    except KeyError:
        st = doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
        st.base_style = doc.styles[based_on]
        return st


def _rewrite_style(style, ppr, rpr):
    el = style.element
    _drop(el, "w:pPr")
    _drop(el, "w:rPr")
    el.append(ppr)
    el.append(rpr)


# ---------------------------------------------------------------- 样式
def apply_layout_styles(doc, L):
    latin = L["latin_font"]
    body = L["body"]

    # docDefaults：去掉主题字体，避免 *Theme 属性压过显式字体
    styles_el = doc.styles.element
    dd = styles_el.find(qn("w:docDefaults"))
    rpr_def = dd.find(qn("w:rPrDefault"))
    _drop(rpr_def, "w:rPr")
    r = _rpr(body["font"], latin, body["size_pt"], False)
    r.append(_el("w:lang", val="en-US", eastAsia="zh-CN", bidi="ar-SA"))
    rpr_def.append(r)
    ppr_def = dd.find(qn("w:pPrDefault"))
    _drop(ppr_def, "w:pPr")
    p = _el("w:pPr")
    p.append(_el("w:spacing", before=0, after=0, line=240, lineRule="auto"))
    ppr_def.append(p)

    # 正文 Normal
    _rewrite_style(doc.styles["Normal"],
                   _ppr(body["align"], body["line_spacing_pt"], body["first_line_indent_chars"], body["size_pt"]),
                   _rpr(body["font"], latin, body["size_pt"], body["bold"]))

    t = L["title"]
    _rewrite_style(doc.styles["Title"],
                   _ppr(t["align"], t["line_spacing_pt"], 0, t["size_pt"]),
                   _rpr(t["font"], latin, t["size_pt"], t["bold"]))

    for kind, key, lvl in (("h1", "heading1", 0), ("h2", "heading2", 1), ("h3", "heading3", 2)):
        h = L[key]
        _rewrite_style(doc.styles[STYLE_NAMES[kind]],
                       _ppr(h["align"], h.get("line_spacing_pt", body["line_spacing_pt"]),
                            h["first_line_indent_chars"], h["size_pt"],
                            keep_next=bool(h["keep_with_next"]), outline=lvl),
                       _rpr(h["font"], latin, h["size_pt"], h["bold"]))

    lst = L["list"]
    # 无序列表（#40）：不再保留模板的项目符号编号 numPr（公文不用「•」）；bullet=dot 时在文字前加「·」
    _rewrite_style(doc.styles["List Bullet"], _ppr(body["align"], body["line_spacing_pt"], 0, body["size_pt"],
                                                   left_chars=lst["indent_chars"]),
                   _rpr(body["font"], latin, body["size_pt"], body["bold"]))

    _rewrite_style(_get_or_add_para_style(doc, STYLE_NAMES["olist"]),
                   _ppr(body["align"], body["line_spacing_pt"], 0, body["size_pt"],
                        left_chars=lst["indent_chars"]),
                   _rpr(body["font"], latin, body["size_pt"], body["bold"]))

    tb = L["table"]
    _rewrite_style(_get_or_add_para_style(doc, STYLE_NAMES["table"]),
                   _ppr("center", None, 0, tb["size_pt"]),
                   _rpr(tb["font"], latin, tb["size_pt"], False))
    # 表标题：居中、不缩进、与表格同页
    _rewrite_style(_get_or_add_para_style(doc, STYLE_NAMES["table_caption"]),
                   _ppr("center", None, 0, tb["caption_size_pt"], keep_next=True),
                   _rpr(tb["caption_font"], latin, tb["caption_size_pt"], False))
    # 表注：左对齐、不缩进、单倍行距
    _rewrite_style(_get_or_add_para_style(doc, STYLE_NAMES["table_note"]),
                   _ppr("left", None, 0, tb["note_size_pt"]),
                   _rpr(tb["note_font"], latin, tb["note_size_pt"], False))
    ad = L["addressee"]
    # 主送机关：顶格、不缩进，行距同正文
    _rewrite_style(_get_or_add_para_style(doc, STYLE_NAMES["addressee"]),
                   _ppr(body["align"], body["line_spacing_pt"], 0, ad["size_pt"]),
                   _rpr(ad["font"], latin, ad["size_pt"], False))
    sg = L["signature"]
    # 落款：右对齐、右空四字、单倍行距
    _rewrite_style(_get_or_add_para_style(doc, STYLE_NAMES["signature"]),
                   _ppr("right", None, 0, sg["size_pt"], right_chars=sg["right_indent_chars"]),
                   _rpr(sg["font"], latin, sg["size_pt"], False))

    _rewrite_style(_get_or_add_para_style(doc, STYLE_NAMES["image"]),
                   _ppr(L["image"]["align"], None, 0, body["size_pt"]),
                   _rpr(body["font"], latin, body["size_pt"], False))

    ft = L["footer"]
    _rewrite_style(doc.styles["Footer"], _ppr(ft["align"], None, 0, ft["size_pt"]),
                   _rpr(ft["font"], latin, ft["size_pt"], False))


# ---------------------------------------------------------------- 页面与页脚
def apply_page(doc, L):
    pg = L["page"]
    sect = doc.sections[0]
    sp = sect._sectPr
    _drop(sp, "w:pgSz")
    _drop(sp, "w:pgMar")
    m = pg["margin_mm"]
    pgsz = _el("w:pgSz", w=mm_to_twips(pg["width_mm"]), h=mm_to_twips(pg["height_mm"]))
    pgmar = _el("w:pgMar", top=mm_to_twips(m["top"]), right=mm_to_twips(m["right"]),
                bottom=mm_to_twips(m["bottom"]), left=mm_to_twips(m["left"]),
                header=mm_to_twips(pg.get("header_distance_mm", 15)),
                footer=mm_to_twips(pg.get("footer_distance_mm", 15)), gutter=0)
    # sectPr 子元素顺序：headerReference/footerReference ... pgSz, pgMar, ...
    anchor = None
    for i, child in enumerate(list(sp)):
        if child.tag not in (qn("w:headerReference"), qn("w:footerReference")):
            anchor = i
            break
    if anchor is None:
        sp.append(pgsz)
        sp.append(pgmar)
    else:
        sp.insert(anchor, pgmar)
        sp.insert(anchor, pgsz)

    ft = L["footer"]
    if not ft["page_number"]:
        return
    if ft["odd_even"]:
        # GB/T 9704-2012 7.5：单页码居右空一字，双页码居左空一字
        doc.settings.odd_and_even_pages_header_footer = True
        _fill_footer(doc, sect.footer, ft, _ppr("right", None, 0, ft["size_pt"], right_chars=1))
        _fill_footer(doc, sect.even_page_footer, ft, _ppr("left", None, 0, ft["size_pt"], left_chars=1))
    else:
        _fill_footer(doc, sect.footer, ft, None)


def _fill_footer(doc, footer, ft, ppr):
    footer.is_linked_to_previous = False
    para = footer.paragraphs[0]
    para.style = doc.styles["Footer"]
    for r in list(para.runs):
        r._r.getparent().remove(r._r)
    if ppr is not None:
        own = para._p.get_or_add_pPr()
        for child in list(ppr):
            own.append(child)
    before, after = ft["format"].split("{PAGE}", 1)
    if before:
        para.add_run(before)
    _add_field(para, "PAGE")
    if after:
        para.add_run(after)


def _add_field(para, instr):
    def run_with(child):
        r = OxmlElement("w:r")
        r.append(child)
        para._p.append(r)
    run_with(_el("w:fldChar", fldCharType="begin"))
    it = OxmlElement("w:instrText")
    it.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
    it.text = " %s " % instr
    run_with(it)
    run_with(_el("w:fldChar", fldCharType="separate"))
    t = OxmlElement("w:t")
    t.text = "1"
    run_with(t)
    run_with(_el("w:fldChar", fldCharType="end"))


# ---------------------------------------------------------------- 正文
def _add_runs(para, runs, keep_bold=True):
    """keep_bold=False：稿件里的 ** 不生效（标题类块，或 body.strip_bold 开时的正文类块）。"""
    for text, bold in runs:
        r = para.add_run(text)
        if bold and keep_bold:
            r.bold = True


def _set_jc(para, align):
    ppr = para._p.get_or_add_pPr()
    _drop(ppr, "w:jc")
    ppr.append(_el("w:jc", val=ALIGN_MAP.get(align, align)))


def _layout_table(table, raw_rows, L):
    """#40 公文表格：撑满版心（dxa + 固定布局）、列宽按内容、表头跨页重复、行不跨页、单元格边距。"""
    tb = L["table"]
    total = text_width_twips(L)
    cm = tb["cell_margin_twips"]
    texts = [[plain_text({"runs": c}) for c in row] for row in raw_rows]
    widths = table_col_widths(texts, total, int(tb["min_col_twips"]), pt_to_twips(tb["size_pt"]),
                              int(cm["left"]) + int(cm["right"]))
    tbl = table._tbl
    tblPr = tbl.tblPr
    style = tblPr.find(qn("w:tblStyle"))
    look = tblPr.find(qn("w:tblLook"))
    for child in list(tblPr):
        tblPr.remove(child)
    # CT_TblPr 子元素顺序：tblStyle, tblW, jc, tblLayout, tblCellMar, tblLook
    if style is not None:
        tblPr.append(style)
    tblPr.append(_el("w:tblW", w=total, type="dxa"))
    tblPr.append(_el("w:jc", val="center"))
    tblPr.append(_el("w:tblLayout", type="fixed"))
    mar = _el("w:tblCellMar")
    for side in ("top", "left", "bottom", "right"):
        mar.append(_el("w:" + side, w=int(cm[side]), type="dxa"))
    tblPr.append(mar)
    if look is not None:
        tblPr.append(look)
    grid = tbl.tblGrid
    for gc, wd in zip(grid.findall(qn("w:gridCol")), widths):
        gc.set(qn("w:w"), str(wd))
    for ri, tr in enumerate(tbl.findall(qn("w:tr"))):
        trPr = tr.get_or_add_trPr()
        _drop(trPr, "w:cantSplit")
        _drop(trPr, "w:tblHeader")
        trPr.append(_el("w:cantSplit"))   # 顺序：cantSplit 在 tblHeader 之前
        if ri == 0:
            trPr.append(_el("w:tblHeader"))
        for ci, tc in enumerate(tr.findall(qn("w:tc"))):
            tcPr = tc.get_or_add_tcPr()
            _drop(tcPr, "w:tcW")
            _drop(tcPr, "w:vAlign")
            tcPr.insert(0, _el("w:tcW", w=widths[ci], type="dxa"))
            tcPr.append(_el("w:vAlign", val="center"))
    return widths, col_long_text(texts, int(tb["long_text_chars"]))


def _referenced_styles(doc):
    ids = set()
    roots = [doc.element]
    for rel in doc.part.rels.values():
        if rel.reltype.endswith("/footer") or rel.reltype.endswith("/header"):
            roots.append(rel.target_part.element)
    for root in roots:
        for tag in ("w:pStyle", "w:rStyle", "w:tblStyle"):
            for e in root.iter(qn(tag)):
                ids.add(e.get(qn("w:val")))
    return ids


def clean_package(doc, L):
    """#40 去模板污染：①不带 stylesWithEffects.xml；②主题字体改成版式字体；
    ③styles.xml 只留用到的样式（含 basedOn 链与各类默认样式），且一律去掉编号 numPr。"""
    part = doc.part
    for rid, rel in list(part.rels.items()):
        if rel.reltype.endswith("/stylesWithEffects"):
            # 没有 r:id 引用它，drop_rel 直接删；保存时按关系收集部件，[Content_Types].xml 随之不再登记
            part.drop_rel(rid)
    tf = L["theme_font"]
    for rel in part.rels.values():
        if rel.reltype.endswith("/theme"):
            tp = rel.target_part
            tp._blob = rewrite_theme_fonts(tp.blob, tf["latin"], tf["east_asia"])
    st = doc.styles.element
    by_id = {}
    for s in st.findall(qn("w:style")):
        by_id[s.get(qn("w:styleId"))] = s
    keep = set(i for i in _referenced_styles(doc) if i in by_id)
    keep.update(i for i, s in by_id.items() if s.get(qn("w:default")) in ("1", "true"))
    todo = list(keep)
    while todo:
        b = by_id[todo.pop()].find(qn("w:basedOn"))
        if b is not None and b.get(qn("w:val")) in by_id and b.get(qn("w:val")) not in keep:
            keep.add(b.get(qn("w:val")))
            todo.append(b.get(qn("w:val")))
    for sid, s in by_id.items():
        if sid not in keep:
            st.remove(s)
            continue
        for tag in ("w:link", "w:next"):
            e = s.find(qn(tag))
            if e is not None and e.get(qn("w:val")) not in keep:
                s.remove(e)
        ppr = s.find(qn("w:pPr"))
        if ppr is not None:
            _drop(ppr, "w:numPr")
    # numbering.xml 的 w:lvl/w:pStyle 指回列表样式（模板里是 ListBullet / ListNumber 1-3）；样式被裁掉后
    # 这些引用悬空，是 Word 打开时提示「需要修复」的典型来源。样式一律不带编号（上面已去 numPr），
    # 编号到样式的反向关联也就没有意义，全部去掉（含仍保留的 ListBullet）。
    try:
        num_el = part.numbering_part.element
    except (NotImplementedError, KeyError):
        num_el = None
    if num_el is not None:
        for lvl in num_el.iter(qn("w:lvl")):
            for ps in lvl.findall(qn("w:pStyle")):
                lvl.remove(ps)
    # docProps/thumbnail.jpeg 是模板原样的缩略图（QuickLook / Finder 预览会显示与正文无关的内容）
    pkg = part.package
    for rid, rel in list(pkg.rels.items()):
        if rel.reltype.endswith("/metadata/thumbnail"):
            pkg.rels.pop(rid)


def _xml_attr(v):
    return (str(v).replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;").replace(">", "&gt;"))


def rewrite_theme_fonts(blob, latin, east_asia):
    """theme1.xml 的 a:majorFont / a:minorFont：latin、ea 与简体中文（script=Hans）改成版式字体。"""
    text = blob.decode("utf-8")

    def fix(m):
        seg = m.group(0)
        seg = re.sub(r'(<a:latin\s+typeface=")[^"]*(")', lambda x: x.group(1) + _xml_attr(latin) + x.group(2), seg)
        seg = re.sub(r'(<a:ea\s+typeface=")[^"]*(")', lambda x: x.group(1) + _xml_attr(east_asia) + x.group(2), seg)
        seg = re.sub(r'(<a:font\s+script="Hans"\s+typeface=")[^"]*(")',
                     lambda x: x.group(1) + _xml_attr(east_asia) + x.group(2), seg)
        return seg
    text, n = re.subn(r"<a:(majorFont|minorFont)>.*?</a:\1>", fix, text, flags=re.S)
    if n != 2:
        raise ExportError("模板主题 theme1.xml 结构不认识（majorFont/minorFont 共 %d 处），无法改主题字体" % n)
    return text.encode("utf-8")


def _within(path, root):
    """path 与 root 均取 realpath（解开软链接）后，path 是否在 root 之内。"""
    real = os.path.realpath(path)
    base = os.path.realpath(root)
    return real == base or real.startswith(base.rstrip(os.sep) + os.sep)


def resolve_image(src, md_dir, doc_dir=None):
    """稿件里的图片引用 → 实际路径。给了 doc_dir 时只允许稿件目录内的相对路径。"""
    if doc_dir is None:
        return src if os.path.isabs(src) else os.path.join(md_dir, src)
    norm = src.replace("\\", "/")
    if os.path.isabs(src) or norm.startswith("/") or re.match(r"^[A-Za-z]:", norm) or norm.startswith("~"):
        raise ExportError("图片路径不允许写绝对路径：%s（请把图片放进稿件目录的 assets/，稿件里写 assets/图片名）" % src)
    if ".." in norm.split("/"):
        raise ExportError("图片路径不允许用 ../ 跳出稿件目录：%s（请把图片放进稿件目录的 assets/）" % src)
    path = os.path.join(md_dir, src)
    if not _within(path, doc_dir):
        raise ExportError("图片不在稿件目录内：%s（可能是指向目录外的链接；请把图片放进稿件目录的 assets/）" % src)
    return path


def build_document(md_text, L, md_dir, doc_dir=None):
    blocks, warnings = parse_markdown(md_text)
    if not blocks:
        raise ExportError("稿件为空")
    doc = Document()
    # 清掉模板自带的空段落
    body_el = doc.element.body
    for p in list(body_el.findall(qn("w:p"))):
        body_el.remove(p)
    apply_layout_styles(doc, L)
    apply_page(doc, L)

    text_width_mm = L["page"]["width_mm"] - L["page"]["margin_mm"]["left"] - L["page"]["margin_mm"]["right"]
    max_img_emu = mm_to_emu(text_width_mm * float(L["image"]["max_width_ratio"]))
    title_text = ""
    if not any(b["kind"] == "title" for b in blocks):
        warnings.append("稿件没有 # 文件标题，出件不含标题段")
    strip_bold = bool(L["body"]["strip_bold"])
    for b in blocks:
        kind = b["kind"]
        if kind in PARA_KINDS:
            p = doc.add_paragraph(style=doc.styles[STYLE_NAMES[kind]])
            if kind == "ulist" and L["list"]["bullet"] == "dot":
                p.add_run(BULLET_DOT)
            _add_runs(p, b["runs"], keep_bold=kind not in HEADING_KINDS and not strip_bold)
            if kind == "title":
                title_text = b["text"]
                if L["title"]["blank_line_after"]:
                    doc.add_paragraph(style=doc.styles["Normal"])
        elif kind == "table":
            rows = b["rows"]
            table = doc.add_table(rows=len(rows), cols=len(rows[0]))
            try:
                table.style = doc.styles[L["table"]["style"]]
            except KeyError:
                warnings.append("表格样式 %r 不存在，使用默认表格样式" % L["table"]["style"])
            widths, long_cols = _layout_table(table, rows, L)
            for ri, row in enumerate(rows):
                for ci, cell_runs in enumerate(row):
                    cp = table.cell(ri, ci).paragraphs[0]
                    cp.style = doc.styles[STYLE_NAMES["table"]]
                    if ri == 0:
                        _set_jc(cp, L["table"]["header_align"])
                        # 表头粗细只由 table.header_bold 决定
                        cell_runs = [(t, bool(L["table"]["header_bold"])) for t, _ in cell_runs]
                        _add_runs(cp, cell_runs)
                    else:
                        _set_jc(cp, "left" if long_cols[ci] else "center")
                        _add_runs(cp, cell_runs, keep_bold=not strip_bold)
        elif kind == "image":
            src = b["src"]
            path = resolve_image(src, md_dir, doc_dir)
            if not os.path.isfile(path):
                raise ExportError("图片不存在：%s（稿件中写作 %s）" % (path, src))
            # python-docx 的三个图片异常互不继承，须一并捕获
            try:
                img = DocxImage.from_file(path)
                native = Emu(int(img.px_width * 914400 / max(img.horz_dpi, 1)))
                width = Emu(min(int(native), max_img_emu))
                p = doc.add_paragraph(style=doc.styles[STYLE_NAMES["image"]])
                p.add_run().add_picture(path, width=width)
            except Exception as e:  # noqa: BLE001  见文件头 ExportError 下的注释
                hint = "，不是可识别的图片格式" if isinstance(e, UnrecognizedImageError) else ""
                raise ExportError("图片文件损坏或无法识别：%s（%s%s；稿件中写作 %s）"
                                  % (path, "struct.error" if isinstance(e, struct.error) else type(e).__name__,
                                     hint, src))
            if b["alt"]:
                for docpr in p._p.iter(qn("wp:docPr")):
                    docpr.set("descr", b["alt"])
        else:  # pragma: no cover
            raise ExportError("未知块类型 %s" % kind)

    cp = doc.core_properties
    fixed = dt.datetime.strptime(L["document"]["created"].replace("Z", ""), "%Y-%m-%dT%H:%M:%S")
    cp.created = fixed
    cp.modified = fixed
    cp.last_printed = fixed
    cp.author = L["document"]["author"]
    cp.last_modified_by = L["document"]["author"]
    cp.revision = 1
    cp.title = title_text
    clean_package(doc, L)
    return doc, blocks, warnings


def deterministic_bytes(doc):
    """python-docx 写 zip 时带当前时间；这里重打包，固定时间戳与顺序。"""
    buf = io.BytesIO()
    doc.save(buf)
    src = zipfile.ZipFile(io.BytesIO(buf.getvalue()))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for info in src.infolist():
            zi = zipfile.ZipInfo(info.filename, date_time=(1980, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            z.writestr(zi, src.read(info.filename))
    return out.getvalue()


def font_messages(report, preview_mapping=None):
    """字体可用性 → stderr 告警行（插件把以【开头的行放进出件结果 warnings）。"""
    msgs = []
    if any(r["installed"] is None for r in report):
        return ["【字体告警】本机无法检测字体（没有 fc-list，系统字体目录也读不到），未核对字体是否安装。"
                "Word 文件里照常写规定字体名。"]
    for r in report:
        if r["installed"]:
            continue
        # 这几行原样显示在插件界面上：只说缺什么、用什么替代，不写用户在界面上用不了的命令行参数
        tail = ("本机预览可用替代字体：%s 将用 %s 替代。" % (r["name"], r["preview"])) if r["preview"] else \
            "本机没有可用的替代字体。"
        msgs.append("【字体告警】本机未安装字体：%s。Word 文件里仍写该字体名；"
                    "没装该字体的电脑会用替代字体显示，版式可能与预期不同。%s" % (r["name"], tail))
    have = [r["name"] for r in report if r["installed"]]
    miss = [r["name"] for r in report if not r["installed"]]
    msgs.append("【字体】本机字体可用性：已装 %d/%d（%s）；缺 %d（%s）" % (
        len(have), len(report), "、".join(have) or "无", len(miss), "、".join(miss) or "无"))
    if miss:
        msgs.append("【字体指引】" + font_install_hint())
    if preview_mapping is not None:
        msgs.append("【预览件】按 font_fallback 换字体：%s。只供本机看效果，不是正式件。" % (
            "、".join("%s→%s" % kv for kv in sorted(preview_mapping.items())) or "无需替换"))
    return msgs


def export(md_path, layout_path, out_path, preset=None, strict_fonts=False, log=sys.stderr, doc_dir=None,
           preview_fonts=False, have_fonts="detect"):
    """have_fonts：本机字体族名集合；默认 "detect" 调 fc-list，测试可注入。"""
    L = load_layout(layout_path, preset)
    have = installed_font_families() if have_fonts == "detect" else have_fonts
    report = font_report(L, have)
    mapping = None
    if preview_fonts:
        L, mapping, _ = preview_layout(L, have)
    for line in font_messages(report, mapping):
        log.write(line + "\n")
    missing = [] if have is None else [n for n in layout_fonts(L) if n not in have]
    if missing and strict_fonts:
        raise SystemExit(3)
    with open(md_path, "r", encoding="utf-8") as f:
        md_text = f.read()
    doc, blocks, warnings = build_document(md_text, L, os.path.dirname(os.path.abspath(md_path)), doc_dir)
    for w in warnings:
        log.write("【提示】%s\n" % w)
    data = deterministic_bytes(doc)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(data)
    counts = {}
    for b in blocks:
        counts[b["kind"]] = counts.get(b["kind"], 0) + 1
    res = {"out": out_path, "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data),
           "blocks": counts, "missing_fonts": missing, "warnings": warnings, "fonts": report,
           "preview_fonts": bool(preview_fonts)}
    if mapping is not None:
        res["font_substitutions"] = mapping
    return res


def main(argv=None):
    ap = argparse.ArgumentParser(description="Markdown → 统一公文版式 Word")
    ap.add_argument("md", nargs="?", default=None, help="draft.md（兼容写法，推荐用 --in）")
    ap.add_argument("--in", dest="in_path", default=None, help="draft.md；与位置参数不一致时以此为准")
    ap.add_argument("-l", "--layout", required=True, help="layout.yaml")
    ap.add_argument("-o", "--out", required=True, help="输出 .docx")
    ap.add_argument("--preset", default=None, help="按文体覆盖（layout.yaml overrides 的键）")
    ap.add_argument("--strict-fonts", action="store_true", help="字体缺失即失败")
    ap.add_argument("--doc-dir", default=None,
                    help="稿件目录：图片必须位于其内（拒绝绝对路径与 ../），插件 RPC 必传")
    ap.add_argument("--json", action="store_true", help="成功时把结果以 JSON 打到标准输出")
    ap.add_argument("--preview-fonts", action="store_true",
                    help="预览件：按 font_fallback 把本机没装的字体换成本机字体（只供本机看效果，正式件不要加）")
    a = ap.parse_args(argv)
    md = pick_path(a.md, a.in_path, "--in")
    if not md:
        ap.error("需要输入稿件：--in <draft.md>")
    try:
        if a.doc_dir is not None and not os.path.isdir(a.doc_dir):
            raise ExportError("稿件目录不存在：%s" % a.doc_dir)
        res = export(md, a.layout, a.out, a.preset, a.strict_fonts, doc_dir=a.doc_dir,
                     preview_fonts=a.preview_fonts)
    except (ExportError, ValueError, OSError, yaml.YAMLError) as e:
        sys.stderr.write("出件失败：%s\n" % e)
        return 2
    if a.json:
        print(json.dumps(res, ensure_ascii=False))
        return 0
    print("出件完成：%s" % res["out"])
    print("大小 %d 字节  sha256 %s" % (res["bytes"], res["sha256"]))
    print("块统计：" + "，".join("%s=%d" % kv for kv in sorted(res["blocks"].items())))
    if res["missing_fonts"]:
        print("缺失字体（已告警，未替换）：" + "、".join(res["missing_fonts"]))
    if a.preview_fonts:
        print("预览件字体替换：" + ("、".join("%s→%s" % kv for kv in sorted(res["font_substitutions"].items()))
                                   or "无需替换"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
