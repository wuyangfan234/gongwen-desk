#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""出件 Word 的 XML 校验：直接解 zip 读 document.xml / styles.xml / sectPr / footer，逐项断言。

不依赖 python-docx，只用标准库，避免“用生成器验证生成器”。

用法：
  python3 scripts/export/verify_docx.py --docx out.docx --layout layout.yaml --md draft.md [--preset X] [--json] [--out-json r.json]
  （兼容旧写法：verify_docx.py out.docx -l layout.yaml；--docx 与位置参数不一致时以 --docx 为准并告警）

退出码：0 全部 PASS；1 有 FAIL；2 输入错误。WARN（如本机缺字体）不影响退出码。
"""
from __future__ import annotations

import argparse
import json
import os
import posixpath
import sys
import zipfile
import xml.etree.ElementTree as ET

import yaml

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import re  # noqa: E402

from gw_common import (  # noqa: E402
    digit_runs, font_report, installed_font_families, load_layout, mm_to_twips, parse_markdown, pick_path,
    pt_to_half_points, pt_to_twips, squash, table_col_widths, visible_text_independent,
)

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PR = "http://schemas.openxmlformats.org/package/2006/relationships"


def w(tag):
    return "{%s}%s" % (W, tag)


def wa(el, name):
    return None if el is None else el.get(w(name))


# 样式名 → 版式元素（与 md2docx.STYLE_NAMES 对应，此处独立写一份）
STYLE_KIND = {
    "Normal": "body", "Title": "title", "Heading 1": "h1", "Heading 2": "h2", "Heading 3": "h3",
    "List Bullet": "ulist", "GW List Number": "olist", "GW Image": "image",
    "GW Addressee": "addressee", "GW Table Caption": "table_caption", "GW Table Note": "table_note",
    "GW Signature": "signature",
}
# 标题类：加粗只由版式决定；其余都是「正文类」，body.strip_bold 开时不得有加粗
HEADING_KINDS = ("title", "h1", "h2", "h3")
BULLET_DOT = "\u00b7"
STYLE_KIND_LOWER = dict((k.lower(), v) for k, v in STYLE_KIND.items())
KIND_LABEL = {"title": "标题", "blank": "标题后空行", "body": "正文", "h1": "一级标题", "h2": "二级标题",
              "h3": "三级标题", "ulist": "无序列表", "olist": "有序列表", "image": "图片", "table": "表格",
              "addressee": "主送机关", "table_caption": "表标题", "table_note": "表注", "signature": "落款"}
JC_EXPECT = {"left": ("left", "start", None), "center": ("center",), "right": ("right", "end"),
             "justify": ("both",), "both": ("both",)}


class Styles(object):
    def __init__(self, root):
        self.by_id = {}
        self.name_of = {}
        self.default_para = None
        for st in root.findall(w("style")):
            sid = st.get(w("styleId"))
            self.by_id[sid] = st
            nm = st.find(w("name"))
            self.name_of[sid] = nm.get(w("val")) if nm is not None else sid
            if st.get(w("type")) == "paragraph" and st.get(w("default")) in ("1", "true"):
                self.default_para = sid
        dd = root.find(w("docDefaults"))
        self.def_rpr = dd.find(w("rPrDefault") + "/" + w("rPr")) if dd is not None else None
        self.def_ppr = dd.find(w("pPrDefault") + "/" + w("pPr")) if dd is not None else None

    def chain(self, sid):
        out = []
        seen = set()
        while sid and sid in self.by_id and sid not in seen:
            seen.add(sid)
            st = self.by_id[sid]
            out.append(st)
            b = st.find(w("basedOn"))
            sid = b.get(w("val")) if b is not None else None
        return out


class Para(object):
    """一个段落的有效属性（直接格式 → 样式链 → docDefaults）。"""

    def __init__(self, p, styles):
        self.p = p
        ppr = p.find(w("pPr"))
        ps = ppr.find(w("pStyle")) if ppr is not None else None
        self.style_id = ps.get(w("val")) if ps is not None else styles.default_para
        self.style_name = styles.name_of.get(self.style_id, self.style_id)
        chain = styles.chain(self.style_id)
        self.pprs = [ppr] + [s.find(w("pPr")) for s in chain] + [styles.def_ppr]
        self.style_rprs = [s.find(w("rPr")) for s in chain] + [styles.def_rpr]
        self.text = "".join(t.text or "" for t in p.iter(w("t")))
        self.runs = p.findall(w("r"))
        self.has_drawing = p.find(".//" + w("drawing")) is not None

    def p_attr(self, child, attr):
        for ppr in self.pprs:
            if ppr is None:
                continue
            c = ppr.find(w(child))
            if c is not None and c.get(w(attr)) is not None:
                return c.get(w(attr))
        return None

    def _rprs(self, run):
        direct = run.find(w("rPr")) if run is not None else None
        return [direct] + self.style_rprs

    def font(self, attr, run=None):
        for rpr in self._rprs(run):
            if rpr is None:
                continue
            f = rpr.find(w("rFonts"))
            if f is None:
                continue
            if f.get(w(attr + "Theme")) is not None:
                return "主题字体:" + f.get(w(attr + "Theme"))
            if f.get(w(attr)) is not None:
                return f.get(w(attr))
        return None

    def r_val(self, tag, run=None):
        for rpr in self._rprs(run):
            if rpr is None:
                continue
            c = rpr.find(w(tag))
            if c is not None:
                return c.get(w("val"), "1")
        return None

    def bold(self, run=None):
        v = self.r_val("b", run)
        return v is not None and v not in ("0", "false", "off")

    def text_runs(self):
        return [r for r in self.runs if r.find(w("t")) is not None] or [None]


class Checker(object):
    def __init__(self):
        self.rows = []

    def add(self, item, expect, actual, ok, level="FAIL"):
        self.rows.append({"item": item, "expect": str(expect), "actual": str(actual),
                          "result": "PASS" if ok else level})

    def eq(self, item, expect, actual):
        self.add(item, expect, actual, str(expect) == str(actual))

    @property
    def failed(self):
        return [r for r in self.rows if r["result"] == "FAIL"]


def _read_part(z, name):
    return ET.fromstring(z.read(name))


def _uniform(values):
    vals = sorted(set(values), key=str)
    return vals[0] if len(vals) == 1 else " / ".join(str(v) for v in vals)


def _cell_text(tc):
    return "".join(t.text or "" for t in tc.iter(w("t")))


def check_package(z, L, ck):
    """#40 包级清理：无 stylesWithEffects、主题字体 = 版式、样式不带编号与主题字体。"""
    names = z.namelist()
    ct = z.read("[Content_Types].xml").decode("utf-8")
    rels = z.read("word/_rels/document.xml.rels").decode("utf-8")
    refs = ct.count("stylesWithEffects") + rels.count("stylesWithEffects")
    has = "word/stylesWithEffects.xml" in names
    ck.add("不含 stylesWithEffects.xml（部件 / 类型登记 / 关系引用）", "无 / 0 / 0",
           "%s / %d / %d" % ("有" if has else "无", ct.count("stylesWithEffects"), rels.count("stylesWithEffects")),
           not has and refs == 0)
    tf = L["theme_font"]
    if "word/theme/theme1.xml" in names:
        th = z.read("word/theme/theme1.xml").decode("utf-8")
        got = []
        for blk in ("majorFont", "minorFont"):
            m = re.search(r"<a:%s>(.*?)</a:%s>" % (blk, blk), th, re.S)
            seg = m.group(1) if m else ""
            lat = re.search(r'<a:latin\s+typeface="([^"]*)"', seg)
            ea = re.search(r'<a:ea\s+typeface="([^"]*)"', seg)
            hans = re.search(r'<a:font\s+script="Hans"\s+typeface="([^"]*)"', seg)
            got.append("%s/%s/%s" % (lat.group(1) if lat else None, ea.group(1) if ea else None,
                                     hans.group(1) if hans else None))
        want = "%s/%s/%s" % (tf["latin"], tf["east_asia"], tf["east_asia"])
        ck.add("主题字体 major/minor（latin/ea/Hans）", want, " ; ".join(got), got == [want, want])
    st = z.read("word/styles.xml").decode("utf-8")
    ck.add("样式表无主题字体引用（*Theme=）", "0", st.count("Theme="), "Theme=" not in st)
    ids = set(re.findall(r'<w:style\b[^>]*w:styleId="([^"]+)"', st))
    if "word/numbering.xml" in names:
        nb = z.read("word/numbering.xml").decode("utf-8")
        dangling = sorted(set(v for v in re.findall(r'<w:pStyle\s+w:val="([^"]+)"', nb) if v not in ids))
        ck.add("编号定义不指向不存在的样式（numbering.xml pStyle）", "无", "、".join(dangling) or "无", not dangling)
    swr = [v for v in re.findall(r'<w:(?:link|next|basedOn)\s+w:val="([^"]+)"', st) if v not in ids]
    ck.add("样式引用都能解析（link / next / basedOn）", "无悬空", "、".join(sorted(set(swr))) or "无悬空", not swr)
    thumb = "docProps/thumbnail.jpeg" in names or "thumbnail" in z.read("_rels/.rels").decode("utf-8")
    ck.add("不含模板缩略图（docProps/thumbnail.jpeg）", "无", "有" if thumb else "无", not thumb)
    num_styles = re.findall(r'<w:style\b[^>]*w:styleId="([^"]+)"(?:(?!</w:style>).)*<w:numPr', st, re.S)
    ck.add("样式不带编号（numPr）", "无", "、".join(num_styles) or "无", not num_styles)


def check_tables(body, sect, L, ck):
    """#40 公文表格：tblW=版心宽（dxa）、固定布局、列宽按内容、表头重复、行不跨页、单元格边距、对齐。"""
    tbls = body.findall(w("tbl"))
    if not tbls:
        return
    pgsz, mar = sect.find(w("pgSz")), sect.find(w("pgMar"))
    try:
        width = int(wa(pgsz, "w")) - int(wa(mar, "left")) - int(wa(mar, "right"))
    except (TypeError, ValueError):
        width = None
    tb = L["table"]
    cm = tb["cell_margin_twips"]
    for ti, tbl in enumerate(tbls, 1):
        tag = "表格%d·" % ti
        tp = tbl.find(w("tblPr"))
        tw = tp.find(w("tblW")) if tp is not None else None
        ck.eq(tag + "表宽（dxa，版心宽）", "%s dxa" % width, "%s %s" % (wa(tw, "w"), wa(tw, "type")))
        lay = tp.find(w("tblLayout")) if tp is not None else None
        ck.eq(tag + "固定布局（tblLayout）", "fixed", wa(lay, "type"))
        cmar = tp.find(w("tblCellMar")) if tp is not None else None
        got_m = "/".join(str(wa(cmar.find(w(sd)) if cmar is not None else None, "w"))
                         for sd in ("top", "bottom", "left", "right"))
        ck.eq(tag + "单元格边距 上/下/左/右（twips）",
              "/".join(str(cm[sd]) for sd in ("top", "bottom", "left", "right")), got_m)
        rows = tbl.findall(w("tr"))
        texts = [[_cell_text(tc) for tc in tr.findall(w("tc"))] for tr in rows]
        grid = [int(g.get(w("w")) or 0) for g in tbl.findall(w("tblGrid") + "/" + w("gridCol"))]
        ck.eq(tag + "列宽合计 = 表宽", width, sum(grid))
        expect = table_col_widths(texts, width or 0, int(tb["min_col_twips"]), pt_to_twips(tb["size_pt"]),
                                  int(cm["left"]) + int(cm["right"])) if width else []
        ck.eq(tag + "列宽按内容分配（twips）", " ".join(map(str, expect)), " ".join(map(str, grid)))
        bad_w = []
        for ri, tr in enumerate(rows):
            for ci, tc in enumerate(tr.findall(w("tc"))):
                tcw = tc.find(w("tcPr") + "/" + w("tcW"))
                want_w = str(grid[ci]) if ci < len(grid) else None
                if wa(tcw, "type") != "dxa" or wa(tcw, "w") != want_w:
                    bad_w.append("%d行%d列=%s %s" % (ri + 1, ci + 1, wa(tcw, "w"), wa(tcw, "type")))
        ck.add(tag + "单元格宽 tcW = 列宽（dxa）", "全部一致", "全部一致" if not bad_w else "；".join(bad_w[:5]), not bad_w)
        if len(grid) > 1 and len(set(grid)) == 1 and len(set(expect)) != 1:
            ck.add(tag + "列宽不全等", "不全等", "全等 %d" % grid[0], False)
        hdr = rows[0].find(w("trPr") + "/" + w("tblHeader")) if rows else None
        ck.add(tag + "表头跨页重复（首行 tblHeader）", "有", "有" if hdr is not None else "无", hdr is not None)
        extra = [i for i, tr in enumerate(rows[1:], 2) if tr.find(w("trPr") + "/" + w("tblHeader")) is not None]
        ck.add(tag + "只有首行是表头", "首行", "首行" if not extra else "另有第 %s 行" % extra, not extra)
        nosplit = [i for i, tr in enumerate(rows, 1) if tr.find(w("trPr") + "/" + w("cantSplit")) is None]
        ck.add(tag + "行不跨页断开（每行 cantSplit）", "全部 %d 行" % len(rows),
               "全部" if not nosplit else "缺第 %s 行" % nosplit, not nosplit)
        # 对齐：表头按 header_align；表体长文本列左对齐，其余居中
        n = max(len(r) for r in texts) if texts else 0
        long_cols = [max(len(r[c]) if c < len(r) else 0 for r in texts) >= int(tb["long_text_chars"])
                     for c in range(n)]
        bad = []
        for ri, tr in enumerate(rows):
            for ci, tc in enumerate(tr.findall(w("tc"))):
                want = tb["header_align"] if ri == 0 else ("left" if long_cols[ci] else "center")
                for p in tc.findall(w("p")):
                    jc = p.find(w("pPr") + "/" + w("jc"))
                    got = wa(jc, "val")
                    if got not in JC_EXPECT.get(want, (want,)):
                        bad.append("%d行%d列=%s" % (ri + 1, ci + 1, got))
        ck.add(tag + "单元格对齐（表头 %s；≥%d 字的列左对齐，其余居中）" % (tb["header_align"], tb["long_text_chars"]),
               "全部符合", "全部符合" if not bad else "；".join(bad[:5]), not bad)


def verify(docx_path, layout_path, preset=None, md_path=None):
    L = load_layout(layout_path, preset)
    ck = Checker()
    with zipfile.ZipFile(docx_path) as z:
        doc = _read_part(z, "word/document.xml")
        styles = Styles(_read_part(z, "word/styles.xml"))
        rels = _read_part(z, "word/_rels/document.xml.rels")
        check_package(z, L, ck)
        body = doc.find(w("body"))
        if body is None:
            raise ValueError("word/document.xml 没有 w:body，不是有效的 Word 正文")
        sect = body.find(w("sectPr"))
        if sect is None:
            raise ValueError("word/document.xml 没有节属性 w:sectPr，无法校验纸张与页边距")

        # ---- 纸张与页边距
        pg = L["page"]
        pgsz = sect.find(w("pgSz"))
        ck.eq("纸张宽（twips，%smm）" % pg["width_mm"], mm_to_twips(pg["width_mm"]), wa(pgsz, "w"))
        ck.eq("纸张高（twips，%smm）" % pg["height_mm"], mm_to_twips(pg["height_mm"]), wa(pgsz, "h"))
        orient = wa(pgsz, "orient") or "portrait"
        ck.eq("纸张方向", "portrait", orient)
        mar = sect.find(w("pgMar"))
        for side, label in (("top", "上"), ("bottom", "下"), ("left", "左"), ("right", "右")):
            mm = pg["margin_mm"][side]
            ck.eq("页边距·%s（twips，%smm）" % (label, mm), mm_to_twips(mm), wa(mar, side))

        # ---- 段落分类
        paras = []
        for child in body:
            if child.tag == w("p"):
                paras.append(Para(child, styles))
            elif child.tag == w("tbl"):
                paras.append("TABLE")
        kinds = []
        for i, p in enumerate(paras):
            if p == "TABLE":
                kinds.append("table")
                continue
            # styles.xml 里内置样式名是小写（heading 1），按不区分大小写匹配
            k = STYLE_KIND_LOWER.get(str(p.style_name).lower(), "other:" + str(p.style_name))
            if k == "body" and not p.text.strip() and not p.has_drawing:
                k = "blank"
            kinds.append(k)
        latin = L["latin_font"]

        def check_group(kind, spec, label, indent_chars, line_exact=True):
            ps = [p for p, k in zip(paras, kinds) if k == kind]
            if not ps:
                return
            fe, fa, fh, sz, b, line, rule, flc, fl, jc = ([] for _ in range(10))
            for p in ps:
                for r in p.text_runs():
                    fe.append(p.font("eastAsia", r))
                    fa.append(p.font("ascii", r))
                    fh.append(p.font("hAnsi", r))
                    sz.append(p.r_val("sz", r))
                    b.append(p.bold(r))
                line.append(p.p_attr("spacing", "line"))
                rule.append(p.p_attr("spacing", "lineRule"))
                flc.append(p.p_attr("ind", "firstLineChars") or "0")
                fl.append(p.p_attr("ind", "firstLine") or "0")
                jc.append(p.p_attr("jc", "val"))
            n = len(ps)
            ck.eq("%s字体（中文，%d 段）" % (label, n), spec["font"], _uniform(fe))
            ck.eq("%s字号（半磅，%s 磅）" % (label, spec["size_pt"]), pt_to_half_points(spec["size_pt"]), _uniform(sz))
            ck.eq("%s西文字体 ascii/hAnsi" % label, latin + " / " + latin,
                  "%s / %s" % (_uniform(fa), _uniform(fh)))
            if kind in ("title", "h1", "h2", "h3"):
                # 正文里的 **粗体** 是作者标注，不算版式；只断言标题类的粗细
                ck.eq("%s加粗" % label, bool(spec.get("bold", False)), _uniform(b))
            if line_exact:
                ck.eq("%s行距（固定值 %s 磅）" % (label, spec.get("line_spacing_pt", L["body"]["line_spacing_pt"])),
                      "%d exact" % pt_to_twips(spec.get("line_spacing_pt", L["body"]["line_spacing_pt"])),
                      "%s %s" % (_uniform(line), _uniform(rule)))
            ck.eq("%s首行缩进（字符×100 / twips）" % label,
                  "%d / %d" % (round(indent_chars * 100), round(indent_chars * pt_to_twips(spec["size_pt"]))),
                  "%s / %s" % (_uniform(flc), _uniform(fl)))
            align = spec.get("align", "left")
            got = _uniform(jc)
            ok = got in JC_EXPECT.get(align, (align,)) or (got is None and None in JC_EXPECT.get(align, ()))
            ck.add("%s对齐" % label, align, got, ok)

        # ---- 标题
        tidx = [i for i, k in enumerate(kinds) if k == "title"]
        ck.eq("标题段数", 1, len(tidx))
        if tidx:
            ck.eq("标题位于首段", 0, tidx[0])
            check_group("title", L["title"], "标题", 0)
            if L["title"]["blank_line_after"]:
                nxt = kinds[tidx[0] + 1] if tidx[0] + 1 < len(kinds) else None
                ck.eq("标题后空一行", "blank", nxt)
        check_group("body", L["body"], "正文", L["body"]["first_line_indent_chars"])
        check_group("h1", L["heading1"], "一级标题", L["heading1"]["first_line_indent_chars"])
        check_group("h2", L["heading2"], "二级标题", L["heading2"]["first_line_indent_chars"])
        check_group("h3", L["heading3"], "三级标题", L["heading3"]["first_line_indent_chars"])

        # ---- #40 标题样式本身的粗细与「与下段同页」（styles.xml 层，不看段落直接格式）
        for sid, key, label in (("Title", "title", "标题"), ("Heading1", "heading1", "一级标题"),
                                ("Heading2", "heading2", "二级标题"), ("Heading3", "heading3", "三级标题")):
            st_el = styles.by_id.get(sid)
            if st_el is None:
                continue
            b_el = st_el.find(w("rPr") + "/" + w("b"))
            sb = b_el is not None and b_el.get(w("val"), "1") not in ("0", "false", "off")
            ck.eq("%s样式加粗（styles.xml %s）" % (label, sid), bool(L[key].get("bold", False)), sb)
            if key != "title":
                kn = st_el.find(w("pPr") + "/" + w("keepNext")) is not None
                ck.eq("%s与下段同页 keepNext（编辑标记小黑块）" % label, bool(L[key]["keep_with_next"]), kn)

        # ---- #40 公文要素
        def elem_group(kind, label, font, size_pt, align, ind_check, line=None):
            ps = [p for p, k in zip(paras, kinds) if k == kind]
            if not ps:
                return
            fe = [p.font("eastAsia", r) for p in ps for r in p.text_runs()]
            sz = [p.r_val("sz", r) for p in ps for r in p.text_runs()]
            jc = [p.p_attr("jc", "val") for p in ps]
            ck.eq("%s字体（中文，%d 段）" % (label, len(ps)), font, _uniform(fe))
            ck.eq("%s字号（半磅，%s 磅）" % (label, size_pt), pt_to_half_points(size_pt), _uniform(sz))
            got = _uniform(jc)
            ck.add("%s对齐" % label, align, got, got in JC_EXPECT.get(align, (align,)))
            flc = _uniform([p.p_attr("ind", "firstLineChars") or "0" for p in ps])
            fl = _uniform([p.p_attr("ind", "firstLine") or "0" for p in ps])
            ck.eq("%s首行缩进（字符×100 / twips）" % label, "0 / 0", "%s / %s" % (flc, fl))
            if line == "single":
                ck.eq("%s行距（单倍）" % label, "240 auto", "%s %s" % (
                    _uniform([p.p_attr("spacing", "line") for p in ps]),
                    _uniform([p.p_attr("spacing", "lineRule") for p in ps])))
            if ind_check:
                ind_check(ps)

        tb = L["table"]

        def caption_keep(ps):
            kn = [any(pp is not None and pp.find(w("keepNext")) is not None for pp in p.pprs) for p in ps]
            ck.add("表标题与表格同页（keepNext）", True, _uniform(kn), all(kn))
            nxt_ok = all(kinds[i + 1] == "table" if i + 1 < len(kinds) else False
                         for i, k in enumerate(kinds) if k == "table_caption")
            ck.add("表标题紧贴表格上方", True, nxt_ok, nxt_ok)

        def sign_right(ps):
            n = L["signature"]["right_indent_chars"]
            rc = _uniform([p.p_attr("ind", "rightChars") or "0" for p in ps])
            rt = _uniform([p.p_attr("ind", "right") or "0" for p in ps])
            want = "%d / %d" % (round(n * 100), round(n * pt_to_twips(L["signature"]["size_pt"])))
            ck.eq("落款右空（字符×100 / twips，%s 字）" % n, want, "%s / %s" % (rc, rt))
            last = [i for i, k in enumerate(kinds) if k == "signature"]
            tail = last == list(range(len(kinds) - len(last), len(kinds)))
            ck.add("落款位于文末", True, tail, tail)

        elem_group("addressee", "主送机关", L["addressee"]["font"], L["addressee"]["size_pt"], L["body"]["align"], None)
        elem_group("table_caption", "表标题", tb["caption_font"], tb["caption_size_pt"], "center", caption_keep)
        elem_group("table_note", "表注", tb["note_font"], tb["note_size_pt"], "left", None, line="single")
        elem_group("signature", "落款", L["signature"]["font"], L["signature"]["size_pt"], "right", sign_right,
                   line="single")

        # ---- #40 段落不带编号 / 项目符号（直接格式 numPr）
        nump = [p.text[:10] for p in paras if p != "TABLE" and p.p.find(w("pPr") + "/" + w("numPr")) is not None]
        ck.add("段落无编号 / 项目符号（numPr）", "0", len(nump) if not nump else "、".join(nump[:5]), not nump)

        # ---- #40 正文去粗体：标题类以外的段落（含表格表体）不得有加粗；表头按 table.header_bold
        if L["body"]["strip_bold"]:
            bad_b = []
            for p, k in zip(paras, kinds):
                if p == "TABLE" or k in HEADING_KINDS:
                    continue
                for r in p.runs:
                    if r.find(w("t")) is not None and p.bold(r):
                        bad_b.append("%s「%s」" % (KIND_LABEL.get(k, k), "".join(t.text or "" for t in r.iter(w("t")))[:12]))
            for tbl in body.findall(w("tbl")):
                for tr in tbl.findall(w("tr"))[1:]:
                    for p_el in tr.iter(w("p")):
                        pp = Para(p_el, styles)
                        for r in pp.runs:
                            if r.find(w("t")) is not None and pp.bold(r):
                                bad_b.append("表体「%s」" % "".join(t.text or "" for t in r.iter(w("t")))[:12])
            ck.add("正文无非层级加粗（body.strip_bold）", "0 处", "0 处" if not bad_b else "；".join(bad_b[:5]),
                   not bad_b)
        hb = []
        for tbl in body.findall(w("tbl")):
            rows_ = tbl.findall(w("tr"))
            if rows_:
                for p_el in rows_[0].iter(w("p")):
                    pp = Para(p_el, styles)
                    hb.extend(pp.bold(r) for r in pp.runs if r.find(w("t")) is not None)
        if hb:
            ck.eq("表头加粗", bool(tb["header_bold"]), _uniform(hb))

        check_tables(body, sect, L, ck)

        # ---- 全文西文字体（所有段落、表格内段落的每个文字 run）
        bad = []
        for p_el in body.iter(w("p")):
            pp = Para(p_el, styles)
            for r in pp.text_runs():
                if r is None and not pp.text:
                    continue
                for attr in ("ascii", "hAnsi"):
                    f = pp.font(attr, r)
                    if f != latin:
                        bad.append("%s[%s]=%s" % (pp.text[:8], attr, f))
        ck.add("全文西文字体", latin, "全部一致" if not bad else "；".join(bad[:5]), not bad)

        others = [k for k in kinds if k.startswith("other:")]
        ck.add("无未知样式段落", "0", len(others) if not others else ",".join(others), not others)

        # ---- 页脚页码
        ft = L["footer"]
        if ft["page_number"]:
            ref = None
            for fr in sect.findall(w("footerReference")):
                if fr.get(w("type"), "default") == "default":
                    ref = fr.get("{%s}id" % R)
            target = None
            for rel in rels.findall("{%s}Relationship" % PR):
                if rel.get("Id") == ref:
                    target = posixpath.normpath(posixpath.join("word", rel.get("Target")))
            ck.add("页脚已挂到节（default footerReference）", "存在", target or "无", target is not None)
            if target:
                froot = _read_part(z, target)
                instr = " ".join((t.text or "") for t in froot.iter(w("instrText")))
                simple = " ".join(e.get(w("instr")) or "" for e in froot.iter(w("fldSimple")))
                has_page = "PAGE" in (instr + " " + simple).upper().split()
                ck.add("页脚 PAGE 域", "PAGE", (instr or simple).strip() or "无", has_page)
                fps = [Para(p, styles) for p in froot.iter(w("p"))]
                fp = [p for p in fps if p.p.find(".//" + w("instrText")) is not None
                      or p.p.find(".//" + w("fldSimple")) is not None]
                if fp:
                    jcv = fp[0].p_attr("jc", "val")
                    want_jc = "right" if ft["odd_even"] else ft["align"]
                    ck.add("页码对齐" + ("（单页）" if ft["odd_even"] else ""), want_jc, jcv,
                           jcv in JC_EXPECT.get(want_jc, (want_jc,)))
                    ck.eq("页码字号（半磅）", pt_to_half_points(ft["size_pt"]), fp[0].r_val("sz"))
                    ck.eq("页码字体", ft["font"], fp[0].font("eastAsia"))
                    shown = "".join(t.text or "" for t in fp[0].p.iter(w("t")))
                    ck.eq("页码格式（footer.format，域结果按第 1 页）", ft["format"].replace("{PAGE}", "1"), shown)
                odd = z.read("word/settings.xml").decode("utf-8").find("evenAndOddHeaders") >= 0 \
                    if "word/settings.xml" in z.namelist() else False
                ck.eq("奇偶页不同页脚（evenAndOddHeaders）", bool(ft["odd_even"]), odd)
                if ft["odd_even"]:
                    eref = None
                    for fr in sect.findall(w("footerReference")):
                        if fr.get(w("type")) == "even":
                            eref = fr.get("{%s}id" % R)
                    etarget = None
                    for rel in rels.findall("{%s}Relationship" % PR):
                        if rel.get("Id") == eref:
                            etarget = posixpath.normpath(posixpath.join("word", rel.get("Target")))
                    ck.add("双页页脚已挂到节（even footerReference）", "存在", etarget or "无", etarget is not None)
                    if etarget:
                        eroot = _read_part(z, etarget)
                        eps = [Para(p, styles) for p in eroot.iter(w("p"))
                               if p.find(".//" + w("instrText")) is not None]
                        ejc = eps[0].p_attr("jc", "val") if eps else None
                        ck.add("页码对齐（双页）", "left", ejc, ejc in JC_EXPECT["left"])
                        etext = "".join(t.text or "" for t in eps[0].p.iter(w("t"))) if eps else ""
                        ck.eq("双页页码格式", ft["format"].replace("{PAGE}", "1"), etext)

        # ---- 段落数
        counts = {}
        for k in kinds:
            counts[k] = counts.get(k, 0) + 1
        result = {"counts": counts}
        if md_path:
            with open(md_path, "r", encoding="utf-8") as f:
                md_text = f.read()
            blocks, _ = parse_markdown(md_text)
            exp = {}
            for b in blocks:
                exp[b["kind"]] = exp.get(b["kind"], 0) + 1
            if L["title"]["blank_line_after"] and exp.get("title"):
                exp["blank"] = 1
            for k in sorted(set(exp) | set(counts)):
                ck.eq("段落数·%s" % KIND_LABEL.get(k, k), exp.get(k, 0), counts.get(k, 0))
            ck.eq("段落数·合计（含表格）", sum(exp.values()), len(kinds))

            # ---- 逐字保真
            want = squash(visible_text_independent(md_text))
            pieces = []
            for p_el in body.iter(w("p")):
                ts = [t.text or "" for t in p_el.iter(w("t"))]
                ps_el = p_el.find(w("pPr") + "/" + w("pStyle"))
                # list.bullet=dot 时无序列表行首的「·」是版式加的符号，不是稿件文字
                if L["list"]["bullet"] == "dot" and ps_el is not None and \
                        styles.name_of.get(ps_el.get(w("val")), "").lower() == "list bullet" and ts and \
                        ts[0] == BULLET_DOT:
                    ts = ts[1:]
                pieces.extend(ts)
            got = squash("".join(pieces))
            ck.add("正文逐字一致（去空白）", "%d 字" % len(want), "%d 字" % len(got), want == got)
            dw, dg = digit_runs(want), digit_runs(got)
            ck.add("数字串一致（%d 处）" % len(dw), " ".join(dw[:6]) + (" …" if len(dw) > 6 else ""),
                   "一致" if dw == dg else " ".join(dg[:6]), dw == dg)
            result["chars"] = {"md": len(want), "docx": len(got)}
        else:
            ck.add("段落数（未给 --md，只统计）", "-", json.dumps(counts, ensure_ascii=False), True)

    # ---- 字体安装（只告警）
    have = installed_font_families()
    if have is None:
        ck.add("本机字体检测", "可检测", "没有 fc-list，系统字体目录也读不到，未检测", False, "WARN")
    else:
        rep = font_report(L, have)
        miss = ["%s（本机预览可用 %s 替代）" % (r["name"], r["preview"]) if r["preview"] else
                "%s（无可用替代）" % r["name"] for r in rep if not r["installed"]]
        ck.add("本机已装版式字体", "全部已装", "缺：" + "、".join(miss) if miss else "全部已装",
               not miss, "WARN")
    result["rows"] = ck.rows
    result["ok"] = not ck.failed
    return result


def render(rows):
    out = ["| # | 检查项 | 期望 | 实际 | 结果 |", "|---|---|---|---|---|"]
    for i, r in enumerate(rows, 1):
        out.append("| %d | %s | %s | %s | %s |" % (i, r["item"], r["expect"], r["actual"], r["result"]))
    return "\n".join(out)


def main(argv=None):
    ap = argparse.ArgumentParser(description="出件 Word 的 XML 逐项校验")
    ap.add_argument("docx", nargs="?", default=None, help="待校验 .docx（兼容写法，推荐用 --docx）")
    ap.add_argument("--docx", dest="docx_opt", default=None, help="待校验 .docx；与位置参数不一致时以此为准")
    ap.add_argument("-l", "--layout", required=True)
    ap.add_argument("--preset", default=None)
    ap.add_argument("--md", default=None, help="原稿，用于段落数与逐字保真比对")
    ap.add_argument("--json", action="store_true", help="结果以 JSON 打到标准输出（代替表格）")
    ap.add_argument("--out-json", default=None, help="另把 JSON 结果写入此文件（表格照常输出）")
    a = ap.parse_args(argv)
    docx_path = pick_path(a.docx, a.docx_opt, "--docx")
    if not docx_path:
        ap.error("需要待校验文件：--docx <file.docx>")
    try:
        res = verify(docx_path, a.layout, a.preset, a.md)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile, ET.ParseError, yaml.YAMLError) as e:
        sys.stderr.write("校验无法进行：%s\n" % e)
        return 2
    if a.out_json:
        d = os.path.dirname(os.path.abspath(a.out_json))
        os.makedirs(d, exist_ok=True)
        with open(a.out_json, "w", encoding="utf-8") as f:
            json.dump(res, f, ensure_ascii=False, indent=2)
    if a.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print(render(res["rows"]))
        n = len(res["rows"])
        nf = len([r for r in res["rows"] if r["result"] == "FAIL"])
        nw = len([r for r in res["rows"] if r["result"] == "WARN"])
        print("\n合计 %d 项：PASS %d，FAIL %d，WARN %d" % (n, n - nf - nw, nf, nw))
        if "chars" in res:
            print("字符数对比（去空白）：原稿 %d，Word %d" % (res["chars"]["md"], res["chars"]["docx"]))
    return 0 if res["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
