# -*- coding: utf-8 -*-
"""出件链路自测（unittest，Python 3.9 可跑）。

运行：python3 -m unittest discover -s tests/export -v
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
import xml.etree.ElementTree as ET

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
EXPORT = os.path.join(ROOT, "scripts", "export")
SAMPLE = os.path.join(EXPORT, "sample")
LAYOUT = os.path.join(ROOT, "layout.yaml")
DRAFT = os.path.join(SAMPLE, "draft.md")
DASHES = ("\u2014", "\u2013", "-")   # 一字线 —、短横 –、连字符 -：页码两侧都不许有（#41）
sys.path.insert(0, EXPORT)

import gw_common  # noqa: E402
import md2docx  # noqa: E402
import notes  # noqa: E402
import verify_docx  # noqa: E402


def _rows_by_prefix(res, prefix):
    return [r for r in res["rows"] if r["item"].startswith(prefix)]


class ExportTestBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="gw-export-")
        self.log = io.StringIO()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def export(self, md=DRAFT, layout=LAYOUT, name="out.docx", preset=None):
        out = os.path.join(self.tmp, name)
        res = md2docx.export(md, layout, out, preset=preset, log=self.log)
        return out, res

    def write_layout(self, mutate, name="layout.yaml"):
        with open(LAYOUT, "r", encoding="utf-8") as f:
            data = yaml.safe_load(f)
        mutate(data)
        path = os.path.join(self.tmp, name)
        with open(path, "w", encoding="utf-8") as f:
            yaml.safe_dump(data, f, allow_unicode=True)
        return path


class TestLayout(ExportTestBase):
    def test_layout_values_match_spec_8_4(self):
        L = gw_common.load_layout(LAYOUT)
        self.assertEqual(L["page"]["size"], "A4")
        self.assertEqual((L["page"]["width_mm"], L["page"]["height_mm"]), (210, 297))
        self.assertEqual(L["page"]["margin_mm"], {"top": 37, "bottom": 35, "left": 28, "right": 26})
        self.assertEqual((L["title"]["font"], L["title"]["size_pt"], L["title"]["align"]),
                         ("方正小标宋简体", 22, "center"))
        self.assertTrue(L["title"]["blank_line_after"])
        self.assertEqual((L["body"]["font"], L["body"]["size_pt"]), ("仿宋_GB2312", 16))
        self.assertEqual(L["body"]["first_line_indent_chars"], 2)
        self.assertEqual(L["body"]["line_spacing_pt"], 28.9)
        self.assertEqual(L["heading1"]["font"], "黑体")
        self.assertEqual(L["heading2"]["font"], "楷体_GB2312")
        self.assertEqual(L["latin_font"], "Times New Roman")
        self.assertTrue(L["footer"]["page_number"])
        self.assertEqual(L["footer"]["align"], "center")
        self.assertEqual(L["footer"]["format"], "{PAGE}")   # #41：页码只写数字（用户指定）

    def test_overrides_structure_and_merge(self):
        with open(LAYOUT, "r", encoding="utf-8") as f:
            raw = yaml.safe_load(f)
        self.assertIsInstance(raw.get("overrides"), dict)
        path = self.write_layout(lambda d: d["overrides"].update(
            {"zhoubao": {"body": {"line_spacing_pt": 28}, "page": {"margin_mm": {"top": 30}}}}))
        L = gw_common.load_layout(path, "zhoubao")
        self.assertEqual(L["body"]["line_spacing_pt"], 28)
        self.assertEqual(L["page"]["margin_mm"]["top"], 30)
        self.assertEqual(L["page"]["margin_mm"]["bottom"], 35)  # 未覆盖的保持
        self.assertEqual(L["body"]["font"], "仿宋_GB2312")
        with self.assertRaises(ValueError):
            gw_common.load_layout(path, "不存在的文体")

    def test_missing_required_key_rejected(self):
        path = self.write_layout(lambda d: d["page"]["margin_mm"].pop("left"))
        with self.assertRaises(ValueError):
            gw_common.load_layout(path)

    def test_unit_conversion(self):
        self.assertEqual(gw_common.mm_to_twips(210), 11906)
        self.assertEqual(gw_common.mm_to_twips(297), 16838)
        self.assertEqual(gw_common.mm_to_twips(37), 2098)
        self.assertEqual(gw_common.pt_to_twips(28.9), 578)
        self.assertEqual(gw_common.pt_to_half_points(22), 44)


class TestParser(unittest.TestCase):
    def test_block_kinds(self):
        md = ("# 标题\n\n正文一行\n续行\n\n## 一、甲\n\n### （一）乙\n\n#### 1. 丙\n\n"
              "1. 第一\n2. 第二\n\n- 甲\n- 乙\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n![图](x.png)\n\n含 **粗体** 字\n")
        blocks, warnings = gw_common.parse_markdown(md)
        self.assertEqual([b["kind"] for b in blocks],
                         ["title", "body", "h1", "h2", "h3", "olist", "olist", "ulist", "ulist",
                          "table", "image", "body"])
        self.assertEqual(blocks[1]["text"], "正文一行续行")
        self.assertEqual(blocks[5]["text"], "1. 第一")
        self.assertEqual(blocks[-1]["runs"], [("含 ", False), ("粗体", True), (" 字", False)])
        self.assertEqual(warnings, [])


class TestExport(ExportTestBase):
    def test_sample_export_passes_all_checks(self):
        out, res = self.export()
        v = verify_docx.verify(out, LAYOUT, md_path=DRAFT)
        fails = [r for r in v["rows"] if r["result"] == "FAIL"]
        self.assertEqual(fails, [], verify_docx.render(fails))
        self.assertTrue(v["ok"])
        # 每类断言都在
        items = " ".join(r["item"] for r in v["rows"])
        for key in ("纸张宽", "纸张高", "页边距·上", "页边距·下", "页边距·左", "页边距·右",
                    "正文字体", "正文字号", "正文行距", "正文首行缩进", "标题字体", "标题字号", "标题对齐",
                    "一级标题字体", "二级标题字体", "全文西文字体", "页脚 PAGE 域", "段落数·合计",
                    "正文逐字一致", "数字串一致"):
            self.assertIn(key, items)
        self.assertEqual(v["chars"]["md"], v["chars"]["docx"])

    def test_deterministic_bytes(self):
        a, ra = self.export(name="a.docx")
        b, rb = self.export(name="b.docx")
        with open(a, "rb") as fa, open(b, "rb") as fb:
            self.assertEqual(hashlib.sha256(fa.read()).hexdigest(), hashlib.sha256(fb.read()).hexdigest())
        self.assertEqual(ra["sha256"], rb["sha256"])

    def test_headings_not_indented_body_indented(self):
        out, _ = self.export()
        v = verify_docx.verify(out, LAYOUT, md_path=DRAFT)
        by = dict((r["item"], r) for r in v["rows"])
        self.assertEqual(by["正文首行缩进（字符×100 / twips）"]["actual"], "200 / 640")
        for lab in ("标题", "一级标题", "二级标题", "三级标题"):
            self.assertEqual(by["%s首行缩进（字符×100 / twips）" % lab]["actual"], "0 / 0")

    def test_layout_change_flows_into_output(self):
        """设计文档第 5 期验收：改一项版式后重新出件随之变化。"""
        path = self.write_layout(lambda d: d["page"]["margin_mm"].update({"top": 30}))
        out, _ = self.export(layout=path, name="changed.docx")
        self.assertTrue(verify_docx.verify(out, path, md_path=DRAFT)["ok"])
        v_old = verify_docx.verify(out, LAYOUT, md_path=DRAFT)
        self.assertFalse(v_old["ok"])
        failed = [r["item"] for r in v_old["rows"] if r["result"] == "FAIL"]
        self.assertEqual(failed, ["页边距·上（twips，37mm）"])

    def test_body_font_change_detected(self):
        path = self.write_layout(lambda d: d["body"].update({"size_pt": 14, "line_spacing_pt": 26}))
        out, _ = self.export(layout=path, name="small.docx")
        v = verify_docx.verify(out, LAYOUT, md_path=DRAFT)
        failed = [r["item"] for r in v["rows"] if r["result"] == "FAIL"]
        self.assertIn("正文字号（半磅，16 磅）", failed)
        self.assertIn("正文行距（固定值 28.9 磅）", failed)

    def test_preset_override_applied(self):
        path = self.write_layout(lambda d: d["overrides"].update({"zhoubao": {"heading1": {"font": "楷体_GB2312"}}}))
        out, _ = self.export(layout=path, name="p.docx", preset="zhoubao")
        self.assertTrue(verify_docx.verify(out, path, preset="zhoubao", md_path=DRAFT)["ok"])
        v = verify_docx.verify(out, path, md_path=DRAFT)
        self.assertIn("一级标题字体（中文，3 段）", [r["item"] for r in v["rows"] if r["result"] == "FAIL"])

    def test_tampered_docx_fails(self):
        """把正文里一个数字改掉、把 PAGE 域删掉，校验器必须报 FAIL。"""
        out, _ = self.export()
        bad = os.path.join(self.tmp, "bad.docx")
        with zipfile.ZipFile(out) as zin, zipfile.ZipFile(bad, "w", zipfile.ZIP_DEFLATED) as zout:
            for info in zin.infolist():
                data = zin.read(info.filename)
                if info.filename == "word/document.xml":
                    data = data.replace("观展人次 ".encode("utf-8"), "观展人次 1".encode("utf-8"), 1)
                if info.filename.startswith("word/footer"):
                    data = data.replace(b" PAGE ", b" DATE ")
                zout.writestr(info, data)
        v = verify_docx.verify(bad, LAYOUT, md_path=DRAFT)
        failed = [r["item"] for r in v["rows"] if r["result"] == "FAIL"]
        self.assertIn("页脚 PAGE 域", failed)
        self.assertIn("正文逐字一致（去空白）", failed)
        self.assertTrue(any(i.startswith("数字串一致") for i in failed))

    def test_missing_fonts_warned_not_substituted(self):
        path = self.write_layout(lambda d: d["body"].update({"font": "不存在的字体XYZ"}))
        out, res = self.export(layout=path, name="f.docx")
        self.assertIn("不存在的字体XYZ", res["missing_fonts"])
        self.assertIn("【字体告警】本机未安装字体：不存在的字体XYZ", self.log.getvalue())
        with zipfile.ZipFile(out) as z:
            styles = z.read("word/styles.xml").decode("utf-8")
        self.assertIn('w:eastAsia="不存在的字体XYZ"', styles)
        with self.assertRaises(SystemExit) as cm:
            md2docx.export(DRAFT, path, os.path.join(self.tmp, "g.docx"), strict_fonts=True, log=self.log)
        self.assertEqual(cm.exception.code, 3)

    def test_missing_image_is_error(self):
        md = os.path.join(self.tmp, "d.md")
        with open(md, "w", encoding="utf-8") as f:
            f.write("# 标题\n\n正文。\n\n![图](nope.png)\n")
        with self.assertRaises(md2docx.ExportError):
            self.export(md=md, name="x.docx")

    def test_no_theme_fonts_left(self):
        out, _ = self.export()
        with zipfile.ZipFile(out) as z:
            styles = z.read("word/styles.xml").decode("utf-8")
        self.assertNotRegex(styles.split("</w:docDefaults>")[0], r"(ascii|hAnsi|eastAsia)Theme=")

    def test_cli_roundtrip(self):
        out = os.path.join(self.tmp, "cli.docx")
        p = subprocess.run([sys.executable, os.path.join(EXPORT, "md2docx.py"), "--in", DRAFT,
                            "--layout", LAYOUT, "--out", out], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(p.returncode, 0, p.stderr.decode("utf-8"))
        p = subprocess.run([sys.executable, os.path.join(EXPORT, "verify_docx.py"), "--docx", out,
                            "--layout", LAYOUT, "--md", DRAFT], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        text = p.stdout.decode("utf-8")
        self.assertEqual(p.returncode, 0, text)
        self.assertIn("FAIL 0", text)

    def test_cli_long_options_export_and_verify(self):
        """验收第 1 条的命令形态：--in/--layout/--out 出件，--docx/--layout/--out-json 校验全部 PASS。"""
        out = os.path.join(self.tmp, "long.docx")
        rj = os.path.join(self.tmp, "verify.json")
        p = subprocess.run([sys.executable, os.path.join(EXPORT, "md2docx.py"), "--in", DRAFT,
                            "--layout", LAYOUT, "--out", out], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(p.returncode, 0, p.stderr.decode("utf-8"))
        self.assertIn("出件完成", p.stdout.decode("utf-8"))
        self.assertNotIn("参数告警", p.stderr.decode("utf-8"))
        p = subprocess.run([sys.executable, os.path.join(EXPORT, "verify_docx.py"), "--docx", out,
                            "--layout", LAYOUT, "--md", DRAFT, "--out-json", rj],
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(p.returncode, 0, p.stdout.decode("utf-8"))
        with open(rj, "r", encoding="utf-8") as f:
            data = json.load(f)
        self.assertTrue(data["ok"])
        self.assertEqual([r for r in data["rows"] if r["result"] == "FAIL"], [])
        self.assertEqual(data["chars"]["md"], data["chars"]["docx"])

    def test_cli_in_overrides_conflicting_positional(self):
        """--in 与位置参数同时给出且不一致：按 --in 出件，并在 stderr 告警。"""
        other = os.path.join(self.tmp, "other.md")
        with open(other, "w", encoding="utf-8") as f:
            f.write("# 另一份稿件\n\n只有一段正文。\n")
        out = os.path.join(self.tmp, "conflict.docx")
        p = subprocess.run([sys.executable, os.path.join(EXPORT, "md2docx.py"), other, "--in", DRAFT,
                            "--layout", LAYOUT, "--out", out], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        err = p.stderr.decode("utf-8")
        self.assertEqual(p.returncode, 0, err)
        self.assertIn("【参数告警】--in", err)
        self.assertIn("以 --in 为准", err)
        # 生成件与 --in 指向的样例稿逐字一致，证明用的是 --in
        v = verify_docx.verify(out, LAYOUT, md_path=DRAFT)
        self.assertTrue(v["ok"], verify_docx.render([r for r in v["rows"] if r["result"] == "FAIL"]))
        # 同一路径同时给两次不告警
        p = subprocess.run([sys.executable, os.path.join(EXPORT, "md2docx.py"), DRAFT, "--in", DRAFT,
                            "--layout", LAYOUT, "--out", out], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(p.returncode, 0)
        self.assertNotIn("参数告警", p.stderr.decode("utf-8"))
        # 两者都不给：argparse 报错退出 2
        p = subprocess.run([sys.executable, os.path.join(EXPORT, "md2docx.py"), "--layout", LAYOUT,
                            "--out", out], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(p.returncode, 2)


class TestNotes(ExportTestBase):
    def test_sample_notes(self):
        text = notes.build_notes(SAMPLE)
        self.assertIn("稿件：关于文化节相关资源联动合作有关情况的汇报", text)
        self.assertIn("## 一、来源清单", text)
        self.assertIn("## 二、待核定事项", text)
        self.assertIn("共 5 条：原话 3 条，归纳 1 条，新增建议 1 条。", text)
        self.assertIn("| 1 | s1 | 本地资料 | 历届数据表.xlsx#第2表 | 观展人次 118 万 | 第 3 段、第 13 段 | 原话 |", text)
        self.assertIn("待核定 2 条，已处理 1 条", text)
        self.assertIn("同比增长 12.5%", text)
        self.assertNotIn("与数据表核对一致", text)  # resolved 不进待核定
        self.assertEqual(text, notes.build_notes(SAMPLE))  # 可重复

    def test_source_labels_cover_http_kb_and_legacy_zzk(self):
        # #59 HTTP 知识库的来源类型 http 记作「HTTP 知识库」；老稿件的 zzk 仍是「知识库」。
        d = os.path.join(self.tmp, "kb")
        os.makedirs(d)
        with open(os.path.join(d, "sources.yaml"), "w", encoding="utf-8") as f:
            yaml.safe_dump([
                {"id": "s1", "type": "http", "source": "http", "ref": "制度汇编 · 第 1 条", "quote": "差旅标准", "layer": "fact"},
                {"id": "s2", "type": "zzk", "source": "zzk", "ref": "年报 · 第 2 块", "quote": "营收", "layer": "fact"},
            ], f, allow_unicode=True)
        text = notes.build_notes(d, title="知识库稿")
        self.assertIn("| s1 | HTTP 知识库 | 制度汇编 · 第 1 条 |", text)
        self.assertIn("| s2 | 知识库 | 年报 · 第 2 块 |", text)

    def test_empty_doc_dir(self):
        d = os.path.join(self.tmp, "empty")
        os.makedirs(d)
        text = notes.build_notes(d, title="空稿")
        self.assertIn("本稿未登记来源（未找到 sources.yaml）。", text)
        self.assertIn("| 序号 | 编号 | 来源类型 | 出处 | 引文 | 用于段落 | 分层 |", text)
        self.assertIn("本稿暂无核实记录", text)
        self.assertIn("| 序号 | 段落 | 原文 | 问题 | 建议 | 关联来源 | 轮次 |", text)

    def test_cli_writes_file(self):
        out = os.path.join(self.tmp, "写作说明.md")
        p = subprocess.run([sys.executable, os.path.join(EXPORT, "notes.py"), "--dir", SAMPLE, "--out", out],
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(p.returncode, 0, p.stderr.decode("utf-8"))
        self.assertTrue(os.path.isfile(out))

    def test_non_dict_issue_skipped_with_warning(self):
        d = os.path.join(self.tmp, "doc")
        os.makedirs(os.path.join(d, "review"))
        with open(os.path.join(d, "review", "001.yaml"), "w", encoding="utf-8") as f:
            f.write("round: 1\nissues:\n  - 这是一条纯字符串\n  - 42\n"
                    "  - {para: 2, quote: 甲, problem: 乙, status: open}\n")
        out = os.path.join(self.tmp, "n.md")
        p = subprocess.run([sys.executable, os.path.join(EXPORT, "notes.py"), "--dir", d, "--out", out],
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        err = p.stderr.decode("utf-8")
        self.assertEqual(p.returncode, 0, err)
        self.assertNotIn("Traceback", err)
        self.assertIn("第 1 条 issue 不是键值表", err)
        self.assertIn("第 2 条 issue 不是键值表", err)
        with open(out, encoding="utf-8") as f:
            text = f.read()
        self.assertIn("待核定 1 条", text)


class TestBadInput(ExportTestBase):
    """坏输入必须 rc=2、stderr 是人话、没有 Traceback（审查实测问题）。"""

    def run_cli(self, script, *args):
        p = subprocess.run([sys.executable, os.path.join(EXPORT, script)] + list(args),
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        return p.returncode, p.stderr.decode("utf-8")

    def bad_layout(self):
        path = os.path.join(self.tmp, "bad.yaml")
        with open(path, "w", encoding="utf-8") as f:
            f.write("page: [A4,\n  margin_mm: {top: 37\n")
        return path

    def test_md2docx_bad_layout_rc2(self):
        rc, err = self.run_cli("md2docx.py", "--in", DRAFT, "--layout", self.bad_layout(),
                               "--out", os.path.join(self.tmp, "o.docx"))
        self.assertEqual(rc, 2, err)
        self.assertIn("出件失败", err)
        self.assertNotIn("Traceback", err)

    def test_verify_bad_layout_rc2(self):
        out, _ = self.export()
        rc, err = self.run_cli("verify_docx.py", "--docx", out, "--layout", self.bad_layout(), "--md", DRAFT)
        self.assertEqual(rc, 2, err)
        self.assertIn("校验无法进行", err)
        self.assertNotIn("Traceback", err)

    def test_verify_missing_sectpr_rc2(self):
        out, _ = self.export()
        bad = os.path.join(self.tmp, "nosect.docx")
        with zipfile.ZipFile(out) as zin, zipfile.ZipFile(bad, "w", zipfile.ZIP_DEFLATED) as zout:
            for info in zin.infolist():
                data = zin.read(info.filename)
                if info.filename == "word/document.xml":
                    data = re.sub(rb"<w:sectPr.*?</w:sectPr>", b"", data, flags=re.S)
                zout.writestr(info, data)
        rc, err = self.run_cli("verify_docx.py", "--docx", bad, "--layout", LAYOUT)
        self.assertEqual(rc, 2, err)
        self.assertIn("sectPr", err)
        self.assertNotIn("Traceback", err)

    def test_md2docx_unrecognized_image_rc2(self):
        md = os.path.join(self.tmp, "d.md")
        with open(os.path.join(self.tmp, "notimg.txt"), "w", encoding="utf-8") as f:
            f.write("这不是图片")
        with open(md, "w", encoding="utf-8") as f:
            f.write("# 标题\n\n正文。\n\n![x](notimg.txt)\n")
        rc, err = self.run_cli("md2docx.py", "--in", md, "--layout", LAYOUT,
                               "--out", os.path.join(self.tmp, "o.docx"))
        self.assertEqual(rc, 2, err)
        self.assertIn("不是可识别的图片", err)
        self.assertNotIn("Traceback", err)

    def _bad_image_rc(self, name, payload):
        img = os.path.join(self.tmp, name)
        with open(img, "wb") as f:
            f.write(payload)
        md = os.path.join(self.tmp, "img.md")
        with open(md, "w", encoding="utf-8") as f:
            f.write("# 标题\n\n正文。\n\n![x](%s)\n" % name)
        return self.run_cli("md2docx.py", "--in", md, "--layout", LAYOUT,
                            "--out", os.path.join(self.tmp, "o.docx"))

    def test_truncated_png_rc2(self):
        rc, err = self._bad_image_rc("trunc.png", bytes.fromhex("89504e470d0a1a0a0000000d49484452") + b"\x00" * 17)
        self.assertEqual(rc, 2, err)
        self.assertIn("图片文件损坏或无法识别", err)
        self.assertIn("UnexpectedEndOfFileError", err)
        self.assertNotIn("Traceback", err)

    def test_empty_image_rc2(self):
        rc, err = self._bad_image_rc("empty.png", b"")
        self.assertEqual(rc, 2, err)
        self.assertIn("图片文件损坏或无法识别", err)
        self.assertNotIn("Traceback", err)

    def test_text_with_png_suffix_rc2(self):
        rc, err = self._bad_image_rc("text.png", "我是纯文本\n".encode("utf-8"))
        self.assertEqual(rc, 2, err)
        self.assertIn("图片文件损坏或无法识别", err)
        self.assertNotIn("Traceback", err)

    def test_truncated_jpeg_and_gif_rc2(self):
        """python-docx 对截断 JPEG 抛裸 Exception、对截断 GIF 抛 struct.error，同样要 rc=2。"""
        for name, payload in (("t.jpg", b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"),
                              ("t.gif", b"GIF89a\x10")):
            rc, err = self._bad_image_rc(name, payload)
            self.assertEqual(rc, 2, (name, err))
            self.assertIn("图片文件损坏或无法识别", err)
            self.assertNotIn("Traceback", err)


class TestPipeInBody(ExportTestBase):
    def test_body_pipe_kept_and_verify_passes(self):
        """正文里的竖线不是表格，必须原样保留，校验全 PASS；表格竖线照常剥掉。"""
        md = os.path.join(self.tmp, "pipe.md")
        with open(md, "w", encoding="utf-8") as f:
            f.write("# 标题\n\n费用 a | b 两项，合计 3 | 4 万元。\n\n"
                    "| 项目 | 数量 |\n| --- | --- |\n| 展位 | 12 |\n\n结尾 x|y。\n")
        out, _ = self.export(md=md, name="pipe.docx")
        v = verify_docx.verify(out, LAYOUT, md_path=md)
        fails = [r for r in v["rows"] if r["result"] == "FAIL"]
        self.assertEqual(fails, [], verify_docx.render(fails))
        with zipfile.ZipFile(out) as z:
            doc = z.read("word/document.xml").decode("utf-8")
        self.assertIn("费用 a | b 两项", doc)
        with open(md, encoding="utf-8") as f:
            want = gw_common.squash(gw_common.visible_text_independent(f.read()))
        self.assertIn("a|b", want)
        self.assertIn("项目数量展位12", want)


class TestImageConfinement(ExportTestBase):
    """--doc-dir：图片必须位于稿件目录内（插件 RPC 调用时必传）。"""

    def make_doc(self, img_ref):
        doc = os.path.join(self.tmp, "doc")
        os.makedirs(os.path.join(doc, "assets"))
        shutil.copy(os.path.join(SAMPLE, "assets", "chart.png"), os.path.join(doc, "assets", "chart.png"))
        shutil.copy(os.path.join(SAMPLE, "assets", "chart.png"), os.path.join(self.tmp, "outside.png"))
        md = os.path.join(doc, "draft.md")
        with open(md, "w", encoding="utf-8") as f:
            f.write("# 标题\n\n正文。\n\n![图](%s)\n" % img_ref)
        return doc, md

    def cli(self, doc, md):
        return self.run_cli("md2docx.py", "--in", md, "--layout", LAYOUT, "--doc-dir", doc,
                            "--out", os.path.join(doc, "out", "o.docx"))

    def run_cli(self, script, *args):
        p = subprocess.run([sys.executable, os.path.join(EXPORT, script)] + list(args),
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        return p.returncode, p.stderr.decode("utf-8")

    def test_inside_assets_ok(self):
        doc, md = self.make_doc("assets/chart.png")
        rc, err = self.cli(doc, md)
        self.assertEqual(rc, 0, err)
        self.assertTrue(os.path.isfile(os.path.join(doc, "out", "o.docx")))

    def test_absolute_path_rejected(self):
        doc, md = self.make_doc(os.path.join(self.tmp, "outside.png"))
        rc, err = self.cli(doc, md)
        self.assertEqual(rc, 2, err)
        self.assertIn("不允许写绝对路径", err)
        self.assertNotIn("Traceback", err)

    def test_dotdot_rejected(self):
        for ref in ("../outside.png", "assets/../../outside.png", "assets\\..\\..\\outside.png"):
            doc, md = self.make_doc(ref)
            rc, err = self.cli(doc, md)
            self.assertEqual(rc, 2, (ref, err))
            self.assertIn("不允许用 ../", err)
            shutil.rmtree(doc)

    def test_symlink_escape_rejected(self):
        doc, md = self.make_doc("assets/link.png")
        os.symlink(os.path.join(self.tmp, "outside.png"), os.path.join(doc, "assets", "link.png"))
        rc, err = self.cli(doc, md)
        self.assertEqual(rc, 2, err)
        self.assertIn("不在稿件目录内", err)

    def test_without_doc_dir_keeps_old_behaviour(self):
        """不传 --doc-dir：命令行旧行为不变，绝对路径照常可用。"""
        doc, md = self.make_doc(os.path.join(self.tmp, "outside.png"))
        rc, err = self.run_cli("md2docx.py", "--in", md, "--layout", LAYOUT, "--out", os.path.join(self.tmp, "o.docx"))
        self.assertEqual(rc, 0, err)

    def test_json_output(self):
        doc, md = self.make_doc("assets/chart.png")
        out = os.path.join(doc, "out", "o.docx")
        p = subprocess.run([sys.executable, os.path.join(EXPORT, "md2docx.py"), "--in", md, "--layout", LAYOUT,
                            "--doc-dir", doc, "--out", out, "--json"], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(p.returncode, 0, p.stderr.decode("utf-8"))
        res = json.loads(p.stdout.decode("utf-8"))
        with open(out, "rb") as f:
            self.assertEqual(res["sha256"], hashlib.sha256(f.read()).hexdigest())
        self.assertEqual(res["blocks"].get("image"), 1)


# ====================================================================== #40 GB/T 9704-2012 标准化
GBT = os.path.join(SAMPLE, "gbt9704.md")
WNS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
FAKE_FONTS = {"Times New Roman", "Songti SC", "STFangsong", "Heiti SC", "Kaiti SC"}


def _wv(el, name):
    return None if el is None else el.get(WNS + name)


def _parts(path):
    with zipfile.ZipFile(path) as z:
        return dict((n, z.read(n)) for n in z.namelist())


def _rewrite(src, dst, fn):
    """把 src 的每个部件交给 fn(name, data) → data / None（None=删掉该部件），写成 dst。"""
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
        for info in zin.infolist():
            data = fn(info.filename, zin.read(info.filename))
            if data is not None:
                zout.writestr(info, data)
    return dst


class TestRootCauseTemplate(unittest.TestCase):
    """根因 1 的证据锁：python-docx 自带模板确实带一份未改过的 stylesWithEffects（标题粗体 + 主题字体 + 蓝色）。

    这条用例变红说明 python-docx 换了模板，清理逻辑需要重新核对。
    """

    def test_template_ships_polluted_styles_with_effects(self):
        from docx import Document
        buf = io.BytesIO()
        Document().save(buf)
        with zipfile.ZipFile(buf) as z:
            swe = z.read("word/stylesWithEffects.xml").decode("utf-8")
            self.assertEqual(z.read("[Content_Types].xml").decode("utf-8").count("stylesWithEffects"), 2)
            self.assertEqual(z.read("word/_rels/document.xml.rels").decode("utf-8").count("stylesWithEffects"), 2)
        h1 = re.search(r'<w:style [^>]*w:styleId="Heading1".*?</w:style>', swe, re.S).group(0)
        self.assertIn("<w:b/>", h1)
        self.assertIn('w:eastAsiaTheme="majorEastAsia"', h1)
        self.assertIn('w:val="365F91"', h1)
        h2 = re.search(r'<w:style [^>]*w:styleId="Heading2".*?</w:style>', swe, re.S).group(0)
        self.assertIn("<w:b/>", h2)
        self.assertIn('w:val="4F81BD"', h2)


class TestGbt9704Parse(unittest.TestCase):
    def kinds(self, md):
        return [(b["kind"], b["text"]) for b in gw_common.parse_markdown(md)[0]]

    def test_fixture_block_kinds(self):
        with open(GBT, encoding="utf-8") as f:
            ks = [k for k, _ in self.kinds(f.read())]
        self.assertEqual(ks, ["title", "addressee", "body", "h1", "body", "body", "h2", "body", "h3", "body",
                              "h1", "table_caption", "table", "table_note", "ulist", "ulist", "olist", "olist",
                              "h1", "body", "signature", "signature"])

    def test_table_caption_rules(self):
        tbl = "\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n"
        for cap in ("表1 项目成本构成（单位：万元）", "表 2 收入测算", "附表 经费明细", "表三 分工", "**表1 加粗的表标题**"):
            self.assertEqual(self.kinds("# 题\n\n" + cap + tbl)[1][0], "table_caption", cap)
        for not_cap in ("表格如下", "表示同意以下安排", "表1" + "长" * 80):
            self.assertEqual(self.kinds("# 题\n\n" + not_cap + tbl)[1][0], "body", not_cap[:10])
        # 不紧贴表格的「表1」不算
        self.assertEqual(self.kinds("# 题\n\n表1 甲\n\n正文。" + tbl)[1][0], "body")

    def test_table_note_rules(self):
        tbl = "# 题\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n"
        for note in ("注：数据为测算值。", "注1：以合同为准。", "注 2: 半角冒号。", "说明：二。"):
            self.assertEqual(self.kinds(tbl + note)[-1][0], "table_note", note)
        ks = self.kinds(tbl + "注：一。\n\n注2：二。\n\n注：三不紧跟表注后？\n\n正文。\n\n注：正文后的注不算。")
        self.assertEqual([k for k, _ in ks[2:]], ["table_note", "table_note", "table_note", "body", "body"])
        self.assertEqual(self.kinds("# 题\n\n注：没有表格。")[1][0], "body")

    def test_signature_rules(self):
        ks = self.kinds("# 题\n\n正文。\n\n某市体育发展中心\n2026年12月3日\n")
        self.assertEqual(ks[-2:], [("signature", "某市体育发展中心"), ("signature", "2026年12月3日")])
        ks = self.kinds("# 题\n\n正文。\n\n综合业务部\n\n二〇二六年十二月三日")
        self.assertEqual(ks[-2:], [("signature", "综合业务部"), ("signature", "二〇二六年十二月三日")])
        ks = self.kinds("# 题\n\n正文。\n\n2026年1月20日")
        self.assertEqual(ks[-2:], [("body", "正文。"), ("signature", "2026年1月20日")])
        # 署名行以标点结尾：只认日期
        ks = self.kinds("# 题\n\n妥否，请批示。\n\n2026年1月20日")
        self.assertEqual([k for k, _ in ks], ["title", "body", "signature"])
        # 署名行过长（41 字、无标点）：只认日期，前段仍是正文；40 字仍算署名
        ks = self.kinds("# 题\n\n" + "甲" * 41 + "\n\n2026年1月20日")
        self.assertEqual([k for k, _ in ks], ["title", "body", "signature"])
        ks = self.kinds("# 题\n\n" + "甲" * 41 + "\n2026年1月20日")
        self.assertEqual(ks, [("title", "题"), ("body", "甲" * 41), ("signature", "2026年1月20日")])
        ks = self.kinds("# 题\n\n" + "甲" * 40 + "\n\n2026年1月20日")
        self.assertEqual([k for k, _ in ks], ["title", "signature", "signature"])
        # 日期须锚定行尾：以「2026年1月20日召开」结尾的段不是落款
        self.assertNotIn("signature", [k for k, _ in self.kinds("# 题\n\n正文。\n\n2026年1月20日召开")])
        self.assertNotIn("signature", [k for k, _ in self.kinds("# 题\n\n综合业务部\n2026年1月20日召开")])
        # 日期不在文末 / 日期混在长句里：不认
        self.assertNotIn("signature", [k for k, _ in self.kinds("# 题\n\n2026年1月20日\n\n正文。")])
        self.assertNotIn("signature", [k for k, _ in self.kinds("# 题\n\n会议于2026年1月20日召开")])
        self.assertNotIn("signature", [k for k, _ in self.kinds("# 题\n\n第一行\n第二行\n2026年1月20日")])

    def assert_only_date_signs(self, line):
        """line + 日期在文末：line 仍是正文，只有日期进落款（日期独立成段、同段两行两种写法）。"""
        for sep in ("\n\n", "\n"):
            ks = self.kinds("# 题\n\n正文。\n\n" + line + sep + "2026年1月20日")
            self.assertEqual(ks[-2:], [("body", line), ("signature", "2026年1月20日")], (line, sep))
            self.assertEqual(len([k for k, _ in ks if k == "signature"]), 1, line)

    def test_signature_excludes_closing_tebi(self):
        """公文固定结尾语「特此…」不是署名。"""
        self.assert_only_date_signs("特此报告")
        self.assert_only_date_signs("特此函告")

    def test_signature_excludes_closing_tuofou(self):
        """「妥否，请批示」「以上…」「请…」不是署名（「妥否」开头、含「，」、「以上」「请」开头）。"""
        self.assert_only_date_signs("妥否，请批示")
        self.assert_only_date_signs("妥否请批示")
        self.assert_only_date_signs("以上报告")
        self.assert_only_date_signs("请审议")

    def test_signature_excludes_attachment(self):
        """附件说明不是署名（「附件」开头，含不含冒号都算）。"""
        self.assert_only_date_signs("附件：项目预算表")
        self.assert_only_date_signs("附件1")

    def test_signature_excludes_colon_comma(self):
        """含全角「：」或「，」的短行不是署名。"""
        self.assert_only_date_signs("甲，乙")
        self.assert_only_date_signs("主办：甲")
        # 对照：普通机关名仍认作署名
        ks = self.kinds("# 题\n\n正文。\n\n某市体育发展中心\n\n2026年1月20日")
        self.assertEqual(ks[-2:], [("signature", "某市体育发展中心"), ("signature", "2026年1月20日")])

    def test_addressee_rules(self):
        self.assertEqual(self.kinds("# 题\n\n集团公司：\n\n正文。")[1][0], "addressee")
        self.assertEqual(self.kinds("# 题\n\n各部门、各单位：\n\n正文。")[1][0], "addressee")
        self.assertEqual(self.kinds("# 题\n\n现将情况汇报如下：\n\n正文。")[1][0], "addressee")  # ≤40 且以「：」结尾
        self.assertEqual(self.kinds("# 题\n\n" + "长" * 41 + "：\n\n正文。")[1][0], "body")
        self.assertEqual(self.kinds("# 题\n\n集团公司:\n\n正文。")[1][0], "body")  # 半角冒号不算
        self.assertEqual(self.kinds("# 题\n\n正文。\n\n集团公司：")[2][0], "body")  # 不在标题下第一段

    def test_underscore_blanks_kept(self):
        md = "# 题\n\n拟于2027年__月__日至__日举办，收益____万元，含 __粗体__ 字。"
        b = gw_common.parse_markdown(md)[0][1]
        self.assertEqual("".join(t for t, _ in b["runs"]), "拟于2027年__月__日至__日举办，收益____万元，含 粗体 字。")
        self.assertEqual([t for t, bold in b["runs"] if bold], ["粗体"])
        self.assertIn("2027年__月__日至__日", gw_common.visible_text_independent(md))
        self.assertIn("含粗体字", gw_common.squash(gw_common.visible_text_independent(md)))

    def test_table_separator_single_dash(self):
        ks = self.kinds("# 题\n\n| 序号 | 项目 |\n| :- | -: |\n| 1 | 甲 |\n")
        self.assertEqual([k for k, _ in ks], ["title", "table"])
        # 单独一行「-」不当分隔行（格数与表头不同）
        ks = self.kinds("# 题\n\n甲 | 乙\n-\n")
        self.assertNotIn("table", [k for k, _ in ks])
        self.assertEqual(gw_common.squash(gw_common.visible_text_independent("| 序号 | 项目 |\n| :- | -: |\n| 1 | 甲 |")),
                         "序号项目1甲")


class TestTableWidths(unittest.TestCase):
    def test_weighted_widths(self):
        rows = [["序号", "项目", "金额", "说明"], ["1", "场地租赁", "100", "含主场馆、训练室、媒体中心及配套公共区域的全部租赁费用"]]
        ws = gw_common.table_col_widths(rows, 8845, 800, 280, 216)
        self.assertEqual(sum(ws), 8845)
        self.assertEqual(ws[0], 800)                      # 序号列最窄（取下限）
        self.assertEqual(ws[1], 4 * 280 + 216)            # 短列给足自然宽，不折行
        self.assertEqual(max(ws), ws[3])                  # 长文本列最宽
        self.assertTrue(all(x >= 800 for x in ws))
        self.assertEqual(ws, gw_common.table_col_widths(rows, 8845, 800, 280, 216))  # 确定性

    def test_fit_scales_up_and_edge_cases(self):
        ws = gw_common.table_col_widths([["项目", "2023 年", "2024 年"], ["观展人次（万）", "105", "118"]], 8845, 800)
        self.assertEqual(sum(ws), 8845)
        self.assertEqual(ws[1], ws[2])
        self.assertGreater(ws[0], ws[1])
        self.assertEqual(gw_common.table_col_widths([["甲"]], 8845, 800), [8845])
        self.assertEqual(sum(gw_common.table_col_widths([list("abcdefghijklm")], 8845, 800)), 8845)
        same = gw_common.table_col_widths([["甲", "乙", "丙"]], 9000, 800)
        self.assertEqual(same, [3000, 3000, 3000])         # 内容等宽时等宽是合理的

    def test_col_long_text_boundary(self):
        """CONTRACTS：某列最长单元格 ≥ long_text_chars 字左对齐（等于阈值也算长列）。"""
        self.assertEqual(gw_common.col_long_text([["甲" * 19, "乙"]], 20), [False, False])
        self.assertEqual(gw_common.col_long_text([["甲" * 20, "乙"]], 20), [True, False])
        self.assertEqual(gw_common.col_long_text([["短", "乙"], ["甲" * 21]], 20), [True, False])

    def test_text_width(self):
        L = gw_common.load_layout(LAYOUT)
        self.assertEqual(gw_common.text_width_twips(L), 11906 - 1587 - 1474)


class TestGbt9704Export(ExportTestBase):
    def gbt(self, layout=LAYOUT, name="gbt.docx", **kw):
        out = os.path.join(self.tmp, name)
        res = md2docx.export(GBT, layout, out, log=self.log, **kw)
        return out, res

    def styles_root(self, parts):
        return ET.fromstring(parts["word/styles.xml"])

    def test_package_clean(self):
        out, _ = self.gbt()
        parts = _parts(out)
        self.assertNotIn("word/stylesWithEffects.xml", parts)
        self.assertNotIn(b"stylesWithEffects", parts["[Content_Types].xml"])
        self.assertNotIn(b"stylesWithEffects", parts["word/_rels/document.xml.rels"])
        th = parts["word/theme/theme1.xml"].decode("utf-8")
        for blk in ("majorFont", "minorFont"):
            seg = re.search(r"<a:%s>(.*?)</a:%s>" % (blk, blk), th, re.S).group(1)
            self.assertIn('<a:latin typeface="Times New Roman"', seg)
            self.assertIn('<a:ea typeface="仿宋_GB2312"', seg)
            self.assertIn('<a:font script="Hans" typeface="仿宋_GB2312"', seg)
        st = parts["word/styles.xml"].decode("utf-8")
        self.assertNotIn("Theme=", st)
        self.assertNotIn("numPr", st)
        doc = parts["word/document.xml"].decode("utf-8")
        self.assertNotIn("numPr", doc)
        used = set(re.findall(r'<w:pStyle w:val="([^"]+)"', doc))
        # 正文段用默认样式 Normal，python-docx 不写 pStyle
        self.assertEqual(used, {"Title", "GWAddressee", "Heading1", "Heading2", "Heading3", "GWTableCaption",
                                "GWTableText", "GWTableNote", "ListBullet", "GWListNumber", "GWSignature"})
        ids = set(re.findall(r'w:styleId="([^"]+)"', st))
        self.assertTrue(used <= ids)
        self.assertNotIn("Heading4", ids)   # 没用到的模板样式（带 <w:b/> 与主题字体）不留
        # 被裁样式的 link / next 引用一并去掉：剩下的每个引用都能解析（模板 Heading1 原 link 到 Heading1Char）
        refs = re.findall(r'<w:(link|next|basedOn) w:val="([^"]+)"', st)
        self.assertTrue(refs)
        self.assertEqual([r for r in refs if r[1] not in ids], [])
        self.assertNotIn("Heading1Char", ids)
        # numbering.xml 里不留指向样式的 pStyle（模板原有 ListBullet/ListNumber 1-3，裁样式后会悬空）
        nb = parts["word/numbering.xml"].decode("utf-8")
        self.assertEqual([v for v in re.findall(r'<w:pStyle w:val="([^"]+)"', nb) if v not in ids], [])
        self.assertNotIn("<w:pStyle", nb)
        # 模板缩略图不带
        self.assertNotIn("docProps/thumbnail.jpeg", parts)
        self.assertNotIn(b"thumbnail", parts["_rels/.rels"])
        self.assertNotIn(b"thumbnail", parts["[Content_Types].xml"])
        for sid in ("Title", "Heading1", "Heading2"):
            blk = re.search(r'<w:style [^>]*w:styleId="%s".*?</w:style>' % sid, st, re.S).group(0)
            self.assertNotRegex(blk, r'<w:b/>|<w:b w:val="(1|true)"/>', sid)
        h3 = re.search(r'<w:style [^>]*w:styleId="Heading3".*?</w:style>', st, re.S).group(0)
        self.assertIn('<w:b w:val="1"/>', h3)  # 三级标题按 layout 加粗

    def test_fixed_sample_document_xml(self):
        """验收第 7 条：固定 md 出件后直接读 XML 断言（不经 verify_docx）。"""
        out, _ = self.gbt()
        parts = _parts(out)
        doc = ET.fromstring(parts["word/document.xml"])
        st = self.styles_root(parts)
        sty = dict((s.get(WNS + "styleId"), s) for s in st.findall(WNS + "style"))

        def rpr(sid, tag, attr="val"):
            return _wv(sty[sid].find(WNS + "rPr/" + WNS + tag), attr)

        def ppr(sid, tag, attr):
            return _wv(sty[sid].find(WNS + "pPr/" + WNS + tag), attr)

        body = doc.find(WNS + "body")
        first = body.find(WNS + "p")
        self.assertEqual(_wv(first.find(WNS + "pPr/" + WNS + "pStyle"), "val"), "Title")
        self.assertEqual((rpr("Title", "rFonts", "eastAsia"), rpr("Title", "sz"), rpr("Title", "b"),
                          ppr("Title", "jc", "val")), ("方正小标宋简体", "44", "0", "center"))
        self.assertEqual((rpr("Heading1", "rFonts", "eastAsia"), rpr("Heading1", "sz"), rpr("Heading1", "b")),
                         ("黑体", "32", "0"))
        self.assertEqual((rpr("Heading2", "rFonts", "eastAsia"), rpr("Heading2", "sz"), rpr("Heading2", "b")),
                         ("楷体_GB2312", "32", "0"))
        self.assertEqual((rpr("Heading3", "rFonts", "eastAsia"), rpr("Heading3", "b")), ("仿宋_GB2312", "1"))
        for sid in ("Heading1", "Heading2", "Heading3"):
            self.assertIsNone(sty[sid].find(WNS + "pPr/" + WNS + "keepNext"), sid)  # 小黑块来源已关
        self.assertEqual((rpr("Normal", "rFonts", "eastAsia"), rpr("Normal", "rFonts", "ascii"), rpr("Normal", "sz"),
                          ppr("Normal", "ind", "firstLineChars"), ppr("Normal", "spacing", "line"),
                          ppr("Normal", "spacing", "lineRule")),
                         ("仿宋_GB2312", "Times New Roman", "32", "200", "578", "exact"))
        # 主送机关顶格
        self.assertEqual((ppr("GWAddressee", "ind", "firstLineChars"), rpr("GWAddressee", "sz")), ("0", "32"))
        # 表标题 / 表注 / 落款
        self.assertEqual((ppr("GWTableCaption", "jc", "val"), ppr("GWTableCaption", "ind", "firstLineChars"),
                          rpr("GWTableCaption", "sz")), ("center", "0", "24"))
        self.assertIsNotNone(sty["GWTableCaption"].find(WNS + "pPr/" + WNS + "keepNext"))
        self.assertEqual((ppr("GWTableNote", "jc", "val"), ppr("GWTableNote", "ind", "firstLineChars"),
                          rpr("GWTableNote", "sz"), ppr("GWTableNote", "spacing", "lineRule")),
                         ("left", "0", "21", "auto"))
        self.assertEqual((ppr("GWSignature", "jc", "val"), ppr("GWSignature", "ind", "rightChars"),
                          ppr("GWSignature", "ind", "right"), ppr("GWSignature", "ind", "firstLineChars"),
                          rpr("GWSignature", "sz"), rpr("GWSignature", "rFonts", "eastAsia")),
                         ("right", "400", "1280", "0", "32", "仿宋_GB2312"))
        # 落款是最后两段、文字不变
        ps = body.findall(WNS + "p")
        tail = [("".join(t.text or "" for t in p.iter(WNS + "t")), _wv(p.find(WNS + "pPr/" + WNS + "pStyle"), "val"))
                for p in ps[-2:]]
        self.assertEqual(tail, [("某市体育发展中心", "GWSignature"), ("2026年12月3日", "GWSignature")])
        # 表格
        tbl = body.find(WNS + "tbl")
        tw = tbl.find(WNS + "tblPr/" + WNS + "tblW")
        self.assertEqual((_wv(tw, "type"), _wv(tw, "w")), ("dxa", str(11906 - 1587 - 1474)))
        self.assertEqual(_wv(tbl.find(WNS + "tblPr/" + WNS + "tblLayout"), "type"), "fixed")
        self.assertEqual(_wv(tbl.find(WNS + "tblPr/" + WNS + "tblStyle"), "val"), "TableGrid")
        grid = [int(_wv(g, "w")) for g in tbl.findall(WNS + "tblGrid/" + WNS + "gridCol")]
        self.assertEqual(sum(grid), 8845)
        self.assertGreater(len(set(grid)), 1)
        self.assertEqual(grid[0], 800)            # 序号列
        self.assertEqual(max(grid), grid[3])      # 说明列
        rows = tbl.findall(WNS + "tr")
        self.assertIsNotNone(rows[0].find(WNS + "trPr/" + WNS + "tblHeader"))
        self.assertTrue(all(r.find(WNS + "trPr/" + WNS + "cantSplit") is not None for r in rows))
        mar = tbl.find(WNS + "tblPr/" + WNS + "tblCellMar")
        self.assertEqual([_wv(mar.find(WNS + s), "w") for s in ("top", "bottom", "left", "right")],
                         ["28", "28", "108", "108"])
        for r in rows:
            self.assertEqual([(_wv(tc.find(WNS + "tcPr/" + WNS + "tcW"), "w"), _wv(tc.find(WNS + "tcPr/" + WNS + "tcW"), "type"))
                              for tc in r.findall(WNS + "tc")], [(str(g), "dxa") for g in grid])
        jc_row2 = [_wv(tc.find(WNS + "p/" + WNS + "pPr/" + WNS + "jc"), "val") for tc in rows[1].findall(WNS + "tc")]
        self.assertEqual(jc_row2, ["center", "center", "center", "left", "center"])
        # 正文没有加粗 run；表头加粗
        for p in ps:
            sid = _wv(p.find(WNS + "pPr/" + WNS + "pStyle"), "val")
            for r in p.findall(WNS + "r"):
                self.assertIsNone(r.find(WNS + "rPr/" + WNS + "b"), sid)
        self.assertIsNotNone(rows[0].find(".//" + WNS + "b"))
        self.assertIsNone(rows[1].find(".//" + WNS + "b"))
        # 页码
        footer = ET.fromstring(parts["word/footer1.xml"])
        self.assertIn("PAGE", "".join(t.text or "" for t in footer.iter(WNS + "instrText")))
        self.assertEqual("".join(t.text or "" for t in footer.iter(WNS + "t")), "1")
        frp = footer.find(".//" + WNS + "pStyle")
        self.assertEqual(_wv(frp, "val"), "Footer")
        self.assertEqual((rpr("Footer", "rFonts", "eastAsia"), rpr("Footer", "sz"), ppr("Footer", "jc", "val")),
                         ("宋体", "28", "center"))

    def test_gbt_sample_verifies_and_is_deterministic(self):
        a, ra = self.gbt(name="a.docx")
        b, rb = self.gbt(name="b.docx")
        self.assertEqual(ra["sha256"], rb["sha256"])
        v = verify_docx.verify(a, LAYOUT, md_path=GBT)
        fails = [r for r in v["rows"] if r["result"] == "FAIL"]
        self.assertEqual(fails, [], verify_docx.render(fails))
        self.assertEqual(v["chars"]["md"], v["chars"]["docx"])
        items = " ".join(r["item"] for r in v["rows"])
        for key in ("不含 stylesWithEffects", "主题字体", "样式不带编号", "正文无非层级加粗", "表格1·表宽",
                    "表格1·表头跨页重复", "表格1·行不跨页断开", "表格1·列宽按内容分配", "页码格式",
                    "一级标题样式加粗", "表标题与表格同页", "落款右空", "主送机关首行缩进", "表注字号"):
            self.assertIn(key, items)

    def test_strip_bold_toggle(self):
        out, _ = self.gbt()
        doc = _parts(out)["word/document.xml"].decode("utf-8")
        body_part = doc.split("<w:tbl>")[0]
        self.assertNotIn("<w:b/>", body_part)
        path = self.write_layout(lambda d: d["body"].update({"strip_bold": False}))
        out2, _ = self.gbt(layout=path, name="keep.docx")
        doc2 = _parts(out2)["word/document.xml"].decode("utf-8")
        self.assertEqual(doc2.split("<w:tbl>")[0].count("<w:b/>"), 2)   # 「1.举办时间。」「2.参赛队伍。」
        self.assertTrue(verify_docx.verify(out2, path, md_path=GBT)["ok"])
        # 正式版式（strip_bold 开）去校验保留粗体的件：报 FAIL
        v = verify_docx.verify(out2, LAYOUT, md_path=GBT)
        self.assertIn("正文无非层级加粗（body.strip_bold）", [r["item"] for r in v["rows"] if r["result"] == "FAIL"])

    def test_header_bold_false(self):
        """表头粗细只读 table.header_bold：关掉后表头没有 <w:b/>，校验仍通过。"""
        path = self.write_layout(lambda d: d["table"].update({"header_bold": False}))
        out, _ = self.gbt(layout=path, name="hb.docx")
        doc = ET.fromstring(_parts(out)["word/document.xml"])
        tbl = doc.find(".//" + WNS + "tbl")
        head = tbl.findall(WNS + "tr")[0]
        self.assertIsNone(head.find(".//" + WNS + "b"))
        v = verify_docx.verify(out, path, md_path=GBT)
        self.assertTrue(v["ok"], verify_docx.render([r for r in v["rows"] if r["result"] == "FAIL"]))
        self.assertIn(("表头加粗", "PASS"), [(r["item"], r["result"]) for r in v["rows"]])
        # 正式版式（header_bold 开）校验这份件：表头加粗 FAIL
        self.assertIn("表头加粗", [r["item"] for r in verify_docx.verify(out, LAYOUT, md_path=GBT)["rows"]
                                if r["result"] == "FAIL"])

    def test_heading_md_bold_ignored(self):
        md = os.path.join(self.tmp, "h.md")
        with open(md, "w", encoding="utf-8") as f:
            f.write("# **标题**\n\n## 一、**甲**\n\n正文。\n")
        path = self.write_layout(lambda d: d["body"].update({"strip_bold": False}))
        out, _ = self.export(md=md, layout=path, name="h.docx")
        doc = _parts(out)["word/document.xml"].decode("utf-8")
        self.assertNotIn("<w:b/>", doc)
        self.assertTrue(verify_docx.verify(out, path, md_path=md)["ok"])

    def test_list_bullet_none_and_dot(self):
        out, _ = self.gbt()
        doc = _parts(out)["word/document.xml"].decode("utf-8")
        self.assertNotIn("\u2022", doc)
        self.assertNotIn("\u00b7", doc)
        path = self.write_layout(lambda d: d["list"].update({"bullet": "dot"}))
        out2, _ = self.gbt(layout=path, name="dot.docx")
        doc2 = ET.fromstring(_parts(out2)["word/document.xml"])
        ul = [p for p in doc2.iter(WNS + "p") if _wv(p.find(WNS + "pPr/" + WNS + "pStyle"), "val") == "ListBullet"]
        self.assertEqual(len(ul), 2)
        self.assertEqual([p.find(WNS + "r/" + WNS + "t").text for p in ul], ["\u00b7", "\u00b7"])
        v = verify_docx.verify(out2, path, md_path=GBT)
        self.assertTrue(v["ok"], verify_docx.render([r for r in v["rows"] if r["result"] == "FAIL"]))
        bad = self.write_layout(lambda d: d["list"].update({"bullet": "star"}), name="bad.yaml")
        with self.assertRaises(ValueError):
            gw_common.load_layout(bad)

    def test_keep_with_next_configurable(self):
        path = self.write_layout(lambda d: d["heading1"].update({"keep_with_next": True}))
        out, _ = self.gbt(layout=path, name="kn.docx")
        st = _parts(out)["word/styles.xml"].decode("utf-8")
        h1 = re.search(r'<w:style [^>]*w:styleId="Heading1".*?</w:style>', st, re.S).group(0)
        self.assertIn("<w:keepNext/>", h1)
        self.assertTrue(verify_docx.verify(out, path, md_path=GBT)["ok"])
        v = verify_docx.verify(out, LAYOUT, md_path=GBT)
        self.assertEqual([r["item"] for r in v["rows"] if r["result"] == "FAIL"],
                         ["一级标题与下段同页 keepNext（编辑标记小黑块）"])

    def test_footer_odd_even(self):
        path = self.write_layout(lambda d: d["footer"].update({"odd_even": True}))
        out, _ = self.gbt(layout=path, name="oe.docx")
        parts = _parts(out)
        self.assertIn(b"evenAndOddHeaders", parts["word/settings.xml"])
        doc = ET.fromstring(parts["word/document.xml"])
        refs = dict((fr.get(WNS + "type"), fr) for fr in doc.iter(WNS + "footerReference"))
        self.assertEqual(sorted(refs), ["default", "even"])
        footers = [n for n in parts if n.startswith("word/footer")]
        self.assertEqual(len(footers), 2)
        jcs = {}
        for n in footers:
            root = ET.fromstring(parts[n])
            text = "".join(t.text or "" for t in root.iter(WNS + "t"))
            self.assertEqual(text, "1")
            for ch in DASHES:
                self.assertNotIn(ch, text, n)
            p = root.find(WNS + "p")
            jcs[_wv(p.find(WNS + "pPr/" + WNS + "jc"), "val")] = p.find(WNS + "pPr/" + WNS + "ind")
        self.assertEqual(sorted(jcs), ["left", "right"])
        self.assertEqual(_wv(jcs["right"], "rightChars"), "100")   # 单页居右空一字
        self.assertEqual(_wv(jcs["left"], "leftChars"), "100")     # 双页居左空一字
        v = verify_docx.verify(out, path, md_path=GBT)
        self.assertTrue(v["ok"], verify_docx.render([r for r in v["rows"] if r["result"] == "FAIL"]))
        v_old = verify_docx.verify(out, LAYOUT, md_path=GBT)
        failed = [r["item"] for r in v_old["rows"] if r["result"] == "FAIL"]
        self.assertIn("奇偶页不同页脚（evenAndOddHeaders）", failed)

    def test_footer_plain_number_no_dashes(self):
        """#41：页脚只有页码数字，第 1 页是「1」，不带一字线 / 破折号 / 连字符。"""
        for md, name in ((GBT, "gbt.docx"), (DRAFT, "draft.docx")):
            out = os.path.join(self.tmp, name)
            md2docx.export(md, LAYOUT, out, log=self.log)
            parts = _parts(out)
            footers = [n for n in parts if n.startswith("word/footer")]
            self.assertEqual(len(footers), 1, name)
            root = ET.fromstring(parts[footers[0]])
            self.assertIn("PAGE", "".join(t.text or "" for t in root.iter(WNS + "instrText")))
            texts = [t.text or "" for t in root.iter(WNS + "t")]
            self.assertEqual(texts, ["1"], name)          # 只有 PAGE 域结果一个文字节点
            # 前后文字为空时不写多余的 run：段里只剩 PAGE 域的 5 个 run（begin / instrText / separate / 结果 / end）
            runs = root.find(WNS + "p").findall(WNS + "r")
            self.assertEqual([[c.tag[len(WNS):] for c in r if c.tag != WNS + "rPr"] for r in runs],
                             [["fldChar"], ["instrText"], ["fldChar"], ["t"], ["fldChar"]], name)
            for ch in DASHES:
                self.assertNotIn(ch, "".join(texts), (name, ch))
            v = verify_docx.verify(out, LAYOUT, md_path=md)
            row = [r for r in v["rows"] if r["item"] == "页码格式（footer.format，域结果按第 1 页）"]
            self.assertEqual([(r["expect"], r["actual"], r["result"]) for r in row], [("1", "1", "PASS")], name)

    def test_old_dash_footer_fails_plain_layout(self):
        """反向验证：#40 旧样式「— 1 —」的件拿新版式校验，「页码格式」必须 FAIL（证明不是恒 PASS）。"""
        for odd_even in (False, True):
            old = self.write_layout(lambda d: d["footer"].update({"format": "— {PAGE} —", "odd_even": odd_even}),
                                    name="old-%s.yaml" % odd_even)
            out, _ = self.gbt(layout=old, name="old-%s.docx" % odd_even)
            parts = _parts(out)
            footers = sorted(n for n in parts if n.startswith("word/footer"))
            self.assertEqual(["".join(t.text or "" for t in ET.fromstring(parts[n]).iter(WNS + "t")) for n in footers],
                             ["— 1 —"] * (2 if odd_even else 1))
            self.assertTrue(verify_docx.verify(out, old, md_path=GBT)["ok"])
            new = self.write_layout(lambda d: d["footer"].update({"odd_even": odd_even}), name="new-%s.yaml" % odd_even)
            v = verify_docx.verify(out, new, md_path=GBT)
            want = ["页码格式（footer.format，域结果按第 1 页）"] + (["双页页码格式"] if odd_even else [])
            self.assertEqual([r["item"] for r in v["rows"] if r["result"] == "FAIL"], want)
            row = [r for r in v["rows"] if r["item"] == want[0]][0]
            self.assertEqual((row["expect"], row["actual"]), ("1", "— 1 —"))

    def test_new_fields_defaults(self):
        """旧版式文件没有 #40 新字段：按默认值补齐（CONTRACTS 写明的那组）。"""
        def strip(d):
            d.pop("theme_font")
            d.pop("font_fallback")
            d.pop("addressee")
            d.pop("signature")
            d["body"].pop("strip_bold")
            for k in ("heading1", "heading2", "heading3"):
                d[k].pop("keep_with_next")
            d["list"].pop("bullet")
            d["footer"].pop("odd_even")
            for k in ("header_align", "long_text_chars", "min_col_twips", "cell_margin_twips", "caption_font",
                      "caption_size_pt", "note_font", "note_size_pt"):
                d["table"].pop(k)
        L = gw_common.load_layout(self.write_layout(strip))
        self.assertIs(L["body"]["strip_bold"], True)
        self.assertEqual([L[k]["keep_with_next"] for k in ("heading1", "heading2", "heading3")], [False] * 3)
        self.assertEqual(L["list"]["bullet"], "none")
        self.assertIs(L["footer"]["odd_even"], False)
        self.assertEqual(L["theme_font"], {"east_asia": "仿宋_GB2312", "latin": "Times New Roman"})
        self.assertEqual(L["addressee"], {"font": "仿宋_GB2312", "size_pt": 16})
        self.assertEqual(L["signature"], {"font": "仿宋_GB2312", "size_pt": 16, "right_indent_chars": 4})
        tb = L["table"]
        self.assertEqual((tb["header_align"], tb["long_text_chars"], tb["min_col_twips"], tb["caption_font"],
                          tb["caption_size_pt"], tb["note_font"], tb["note_size_pt"]),
                         ("center", 20, 800, "仿宋_GB2312", 12, "仿宋_GB2312", 10.5))
        self.assertEqual(tb["cell_margin_twips"], {"top": 28, "bottom": 28, "left": 108, "right": 108})
        self.assertEqual(L["font_fallback"], {})
        # 旧版式 footer.format 不写时仍是 {PAGE}（已有字段语义不变；仓库 layout.yaml 自 #41 起也显式写 {PAGE}，纯数字）
        L2 = gw_common.load_layout(self.write_layout(lambda d: d["footer"].pop("format"), name="f.yaml"))
        self.assertEqual(L2["footer"]["format"], "{PAGE}")

    def test_clean_package_keeps_based_on_chain(self):
        """父样式不是默认样式时也保留（模板样式都 basedOn Normal，不造一层测不出来）。"""
        from docx import Document
        from docx.enum.style import WD_STYLE_TYPE
        doc = Document()
        child = doc.styles.add_style("GW Test Child", WD_STYLE_TYPE.PARAGRAPH)
        child.base_style = doc.styles["List Bullet 2"]
        doc.add_paragraph("甲", style="GW Test Child")
        md2docx.clean_package(doc, gw_common.load_layout(LAYOUT))
        by = dict((s.get(WNS + "styleId"), s) for s in doc.styles.element.findall(WNS + "style"))
        self.assertIn("GWTestChild", by)
        self.assertIn("ListBullet2", by)          # 父样式：不是默认样式、正文也没直接用
        self.assertNotIn("ListBullet3", by)
        for sid, s in by.items():
            b = s.find(WNS + "basedOn")
            if b is not None:
                self.assertIn(b.get(WNS + "val"), by, sid)

    def test_clean_package_strips_numpr_from_used_styles(self):
        """被用到的模板样式（如 List Number）也不能带编号。"""
        from docx import Document
        doc = Document()
        doc.add_paragraph("甲", style="List Number")
        self.assertIn("numPr", doc.styles["List Number"].element.xml)
        md2docx.clean_package(doc, gw_common.load_layout(LAYOUT))
        self.assertNotIn("numPr", doc.styles["List Number"].element.xml)
        ids = [s.get("{%s}styleId" % WNS[1:-1]) for s in doc.styles.element.findall(WNS + "style")]
        self.assertIn("ListNumber", ids)
        self.assertNotIn("Heading4", ids)

    def test_preview_fonts(self):
        out, res = self.gbt(name="pv.docx", preview_fonts=True, have_fonts=FAKE_FONTS)
        self.assertEqual(res["font_substitutions"], {"方正小标宋简体": "Songti SC", "仿宋_GB2312": "STFangsong",
                                                     "黑体": "Heiti SC", "楷体_GB2312": "Kaiti SC", "宋体": "Songti SC"})
        parts = _parts(out)
        st = parts["word/styles.xml"].decode("utf-8")
        self.assertEqual(sorted(set(re.findall(r'w:eastAsia="([^"]+)"', st)) - {"zh-CN"}),
                         ["Heiti SC", "Kaiti SC", "STFangsong", "Songti SC"])
        self.assertIn(b'<a:ea typeface="STFangsong"', parts["word/theme/theme1.xml"])
        self.assertIn("【预览件】", self.log.getvalue())
        # 只换字体、不改版式：把预览件里的字体名换回官方名，document.xml 与正式件逐字节相同
        formal, _ = self.gbt(name="formal.docx", have_fonts=FAKE_FONTS)
        fp = _parts(formal)
        self.assertEqual(fp["word/document.xml"], parts["word/document.xml"])
        back = st
        for official, local in (("STFangsong", "仿宋_GB2312"), ("Heiti SC", "黑体"), ("Kaiti SC", "楷体_GB2312")):
            back = back.replace('"%s"' % official, '"%s"' % local)
        self.assertEqual(re.sub(r'"Songti SC"', '"X"', back),
                         re.sub(r'"(方正小标宋简体|宋体)"', '"X"', fp["word/styles.xml"].decode("utf-8")))
        # 正式件仍写官方字体名
        self.assertIn('w:eastAsia="方正小标宋简体"', fp["word/styles.xml"].decode("utf-8"))

    def test_preview_target_not_installed(self):
        """映射目标本机也没有：不换，正式名保留并告警。"""
        have = FAKE_FONTS - {"Heiti SC"}
        out, res = self.gbt(name="pv3.docx", preview_fonts=True, have_fonts=have)
        self.assertNotIn("黑体", res["font_substitutions"])
        self.assertIn("楷体_GB2312", res["font_substitutions"])
        st = _parts(out)["word/styles.xml"].decode("utf-8")
        self.assertIn('w:eastAsia="黑体"', st)
        self.assertNotIn('w:eastAsia="Heiti SC"', st)

    def test_preview_unresolved_fallback(self):
        path = self.write_layout(lambda d: d["font_fallback"].pop("黑体"))
        out, res = self.gbt(layout=path, name="pv2.docx", preview_fonts=True, have_fonts=FAKE_FONTS)
        self.assertNotIn("黑体", res["font_substitutions"])
        self.assertIn('w:eastAsia="黑体"', _parts(out)["word/styles.xml"].decode("utf-8"))
        self.assertIn("本机未安装字体：黑体", self.log.getvalue())
        self.assertIn("本机未安装字体：黑体。Word 文件里仍写该字体名；没装该字体的电脑会用替代字体显示，版式可能与预期不同。"
                      "本机没有可用的替代字体。", self.log.getvalue())

    def test_font_messages_and_report(self):
        _, res = self.gbt(name="fm.docx", have_fonts=FAKE_FONTS)
        log = self.log.getvalue()
        self.assertIn("【字体告警】本机未安装字体：仿宋_GB2312", log)
        self.assertIn("本机预览可用替代字体：仿宋_GB2312 将用 STFangsong 替代", log)
        # 界面告警不出现用户点不了的命令行参数
        self.assertNotIn("--preview-fonts", "".join(l for l in log.splitlines() if l.startswith("【字体")))
        self.assertIn("方正小标宋简体 将用 Songti SC 替代", log)
        self.assertIn("【字体】本机字体可用性：已装 1/6（Times New Roman）；缺 5", log)
        rep = dict((r["name"], r) for r in res["fonts"])
        self.assertEqual(rep["仿宋_GB2312"], {"name": "仿宋_GB2312", "installed": False, "preview": "STFangsong"})
        self.assertTrue(rep["Times New Roman"]["installed"])
        self.assertEqual(res["missing_fonts"], ["方正小标宋简体", "仿宋_GB2312", "黑体", "楷体_GB2312", "宋体"])
        self.assertFalse(res["preview_fonts"])
        self.log = io.StringIO()
        _, res = self.gbt(name="fn.docx", have_fonts=None)
        self.assertIn("【字体告警】本机无法检测字体", self.log.getvalue())
        self.assertEqual(res["missing_fonts"], [])

    def test_cli_preview_flag(self):
        out = os.path.join(self.tmp, "cli-pv.docx")
        p = subprocess.run([sys.executable, os.path.join(EXPORT, "md2docx.py"), "--in", GBT, "--layout", LAYOUT,
                            "--out", out, "--preview-fonts", "--json"], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(p.returncode, 0, p.stderr.decode("utf-8"))
        res = json.loads(p.stdout.decode("utf-8"))
        self.assertTrue(res["preview_fonts"])
        self.assertIn("font_substitutions", res)


class TestVerifierCatchesRegressions(ExportTestBase):
    """校验器新检查项：把出件改坏一处，对应项必须 FAIL。"""

    def setUp(self):
        super(TestVerifierCatchesRegressions, self).setUp()
        self.good = os.path.join(self.tmp, "good.docx")
        md2docx.export(GBT, LAYOUT, self.good, log=self.log)

    def failed(self, fn):
        bad = _rewrite(self.good, os.path.join(self.tmp, "bad.docx"), fn)
        v = verify_docx.verify(bad, LAYOUT, md_path=GBT)
        return [r["item"] for r in v["rows"] if r["result"] == "FAIL"]

    def on(self, part, old, new, count=1):
        def fn(name, data):
            if name == part:
                self.assertIn(old, data, (part, old))
                return data.replace(old, new, count)
            return data
        return fn

    def test_styles_with_effects_back(self):
        from docx import Document
        buf = io.BytesIO()
        Document().save(buf)
        with zipfile.ZipFile(buf) as z:
            swe = z.read("word/stylesWithEffects.xml")

        def fn(name, data):
            return data
        bad = _rewrite(self.good, os.path.join(self.tmp, "swe.docx"), fn)
        with zipfile.ZipFile(bad, "a") as z:
            z.writestr("word/stylesWithEffects.xml", swe)
        v = verify_docx.verify(bad, LAYOUT, md_path=GBT)
        self.assertIn("不含 stylesWithEffects.xml（部件 / 类型登记 / 关系引用）",
                      [r["item"] for r in v["rows"] if r["result"] == "FAIL"])

    def test_theme_font_reverted(self):
        self.assertIn("主题字体 major/minor（latin/ea/Hans）", self.failed(
            self.on("word/theme/theme1.xml", b'<a:latin typeface="Times New Roman"', b'<a:latin typeface="Calibri"')))

    def test_style_numpr(self):
        self.assertIn("样式不带编号（numPr）", self.failed(self.on(
            "word/styles.xml", b'w:styleId="Heading1"><w:name w:val="heading 1"/>',
            b'w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr>')))

    def test_theme_attr_in_styles(self):
        self.assertIn("样式表无主题字体引用（*Theme=）", self.failed(self.on(
            "word/styles.xml", b'w:eastAsia="\xe9\xbb\x91\xe4\xbd\x93"', b'w:eastAsiaTheme="majorEastAsia"')))

    def test_heading_style_bold(self):
        f = self.failed(self.on("word/styles.xml", b'w:eastAsia="\xe9\xbb\x91\xe4\xbd\x93" w:cs="Times New Roman" w:hint="eastAsia"/><w:b w:val="0"/>',
                                b'w:eastAsia="\xe9\xbb\x91\xe4\xbd\x93" w:cs="Times New Roman" w:hint="eastAsia"/><w:b w:val="1"/>'))
        self.assertIn("一级标题样式加粗（styles.xml Heading1）", f)

    def test_body_bold_run(self):
        f = self.failed(self.on("word/document.xml", "<w:r><w:t>训练营".encode("utf-8"),
                                "<w:r><w:rPr><w:b/></w:rPr><w:t>训练营".encode("utf-8")))
        self.assertIn("正文无非层级加粗（body.strip_bold）", f)

    def test_paragraph_numpr(self):
        f = self.failed(self.on("word/document.xml", b'<w:pStyle w:val="ListBullet"/>',
                                b'<w:pStyle w:val="ListBullet"/><w:numPr><w:numId w:val="1"/></w:numPr>'))
        self.assertIn("段落无编号 / 项目符号（numPr）", f)

    def test_table_regressions(self):
        self.assertIn("表格1·表宽（dxa，版心宽）", self.failed(
            self.on("word/document.xml", b'<w:tblW w:w="8845" w:type="dxa"/>', b'<w:tblW w:type="auto" w:w="0"/>')))
        self.assertIn("表格1·表头跨页重复（首行 tblHeader）", self.failed(
            self.on("word/document.xml", b"<w:tblHeader/>", b"")))
        self.assertIn("表格1·只有首行是表头", self.failed(
            self.on("word/document.xml", b"<w:cantSplit/></w:trPr>", b"<w:cantSplit/><w:tblHeader/></w:trPr>")))
        self.assertIn("表格1·行不跨页断开（每行 cantSplit）", self.failed(
            self.on("word/document.xml", b"<w:cantSplit/>", b"")))
        self.assertIn("表格1·单元格宽 tcW = 列宽（dxa）", self.failed(
            self.on("word/document.xml", b'<w:tcW w:w="800" w:type="dxa"/>', b'<w:tcW w:w="0" w:type="auto"/>')))
        self.assertIn("表格1·固定布局（tblLayout）", self.failed(
            self.on("word/document.xml", b'<w:tblLayout w:type="fixed"/>', b"")))
        self.assertIn("表格1·单元格边距 上/下/左/右（twips）", self.failed(
            self.on("word/document.xml", b'<w:top w:w="28" w:type="dxa"/>', b'<w:top w:w="0" w:type="dxa"/>')))
        self.assertIn("表格1·单元格对齐（表头 center；≥20 字的列左对齐，其余居中）", self.failed(
            self.on("word/document.xml", b'<w:jc w:val="left"/>', b'<w:jc w:val="center"/>')))

        def equal_grid(name, data):
            if name != "word/document.xml":
                return data
            g = re.search(rb"<w:tblGrid>.*?</w:tblGrid>", data, re.S).group(0)
            n = g.count(b"<w:gridCol")
            eq = b"<w:tblGrid>" + b"".join(b'<w:gridCol w:w="%d"/>' % (8845 // n) for _ in range(n)) + b"</w:tblGrid>"
            return data.replace(g, eq)
        f = self.failed(equal_grid)
        self.assertIn("表格1·列宽按内容分配（twips）", f)
        self.assertIn("表格1·列宽不全等", f)

    def test_package_reference_regressions(self):
        self.assertIn("编号定义不指向不存在的样式（numbering.xml pStyle）", self.failed(self.on(
            "word/numbering.xml", b"<w:lvl ", b'<w:lvl ><w:pStyle w:val="ListBullet3"/></w:lvl><w:lvl ')))
        self.assertIn("样式引用都能解析（link / next / basedOn）", self.failed(self.on(
            "word/styles.xml", b'<w:name w:val="heading 1"/>', b'<w:name w:val="heading 1"/><w:link w:val="Heading1Char"/>')))

        def thumb(name, data):
            if name == "_rels/.rels":
                return data.replace(b"</Relationships>", b'<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/'
                                    b'package/2006/relationships/metadata/thumbnail" Target="docProps/thumbnail.jpeg"/>'
                                    b"</Relationships>")
            return data
        self.assertIn("不含模板缩略图（docProps/thumbnail.jpeg）", self.failed(thumb))

    def test_footer_text_changed(self):
        """页脚数字两侧被加上任一种横线（— – -），「页码格式」都 FAIL。"""
        for ch in DASHES:
            self.assertIn("页码格式（footer.format，域结果按第 1 页）",
                          self.failed(self.on("word/footer1.xml", b"<w:t>1</w:t>",
                                              ("<w:t>%s 1 %s</w:t>" % (ch, ch)).encode("utf-8"))), ch)

    def test_signature_and_caption_regressions(self):
        f = self.failed(self.on("word/document.xml", b'<w:pStyle w:val="GWSignature"/>', b'<w:pStyle w:val="GWSignature"/><w:ind w:right="0" w:rightChars="0"/>'))
        self.assertIn("落款右空（字符×100 / twips，4 字）", f)
        f = self.failed(self.on("word/styles.xml", b'w:styleId="GWTableCaption"><w:name w:val="GW Table Caption"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/>',
                                b'w:styleId="GWTableCaption"><w:name w:val="GW Table Caption"/><w:basedOn w:val="Normal"/><w:pPr>'))
        self.assertIn("表标题与表格同页（keepNext）", f)


class TestPy39Compat(unittest.TestCase):
    def test_no_310_syntax(self):
        for root in (EXPORT, os.path.dirname(os.path.abspath(__file__))):
            for name in os.listdir(root):
                if not name.endswith(".py"):
                    continue
                with open(os.path.join(root, name), "r", encoding="utf-8") as f:
                    src = f.read()
                self.assertIsNone(re.search(r"^\s*match\s+\S.*:\s*$", src, re.M), name)
                compile(src, name, "exec")


# ---------------------------------------------------------------- #58 跨平台字体检测
def _name_table(names):
    """造一个 name 表：names = [(platformID, encodingID, nameID, 文本)]。"""
    import struct
    recs, pool = b"", b""
    for pid, eid, nid, text in names:
        raw = text.encode("utf-16-be") if pid in (0, 3) else text.encode("mac_roman" if eid == 0 else "gb2312")
        recs += struct.pack(">HHHHHH", pid, eid, 0x804 if pid == 3 else 0, nid, len(raw), len(pool))
        pool += raw
    return struct.pack(">HHH", 0, len(names), 6 + len(recs)) + recs + pool


def _sfnt(names, base=0):
    """最小 sfnt：表目录只有 name 一张表。base 为它在文件里的起点（TTC 用）。"""
    import struct
    tbl = _name_table(names)
    head = b"\x00\x01\x00\x00" + struct.pack(">HHHH", 1, 16, 0, 0)
    rec = b"name" + struct.pack(">III", 0, base + 12 + 16, len(tbl))
    return head + rec + tbl


class TestFontDetection58(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="gd58-fonts-")

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def write(self, rel, data):
        p = os.path.join(self.tmp, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f:
            f.write(data)
        return p

    def test_ttf_name_table_all_languages(self):
        """nameID 1 与 16、Windows UTF-16 与 Mac 编码都收；其他 nameID 不收。"""
        p = self.write("a/仿宋.ttf", _sfnt([(3, 1, 1, "FangSong"), (3, 1, 1, "仿宋"), (1, 0, 16, "FangSong Family"),
                                         (1, 25, 1, "仿宋体"), (3, 1, 4, "FangSong Regular Full")]))
        self.assertEqual(gw_common.font_file_families(p), {"FangSong", "仿宋", "FangSong Family", "仿宋体"})

    def test_ttc_collection(self):
        import struct
        a = _sfnt([(3, 1, 1, "SimSun")], base=20)
        b_off = 20 + len(a)
        b = _sfnt([(3, 1, 1, "NSimSun"), (3, 1, 1, "新宋体")], base=b_off)
        ttc = b"ttcf" + struct.pack(">HHI", 1, 0, 2) + struct.pack(">II", 20, b_off) + a + b
        p = self.write("simsun.ttc", ttc)
        self.assertEqual(gw_common.font_file_families(p), {"SimSun", "NSimSun", "新宋体"})

    def test_garbage_files_are_ignored(self):
        self.assertEqual(gw_common.font_file_families(self.write("x.ttf", b"not a font at all")), set())
        self.assertEqual(gw_common.font_file_families(self.write("y.otf", b"OTTO" + b"\xff" * 8)), set())
        self.assertEqual(gw_common.font_file_families(os.path.join(self.tmp, "missing.ttf")), set())

    def test_scan_dirs_recursive_and_missing_dirs(self):
        self.write("fonts/sub/kai.otf", _sfnt([(3, 1, 1, "KaiTi")]))
        self.write("fonts/readme.txt", b"x")
        names, count = gw_common.scan_font_families([os.path.join(self.tmp, "fonts"), os.path.join(self.tmp, "nope")])
        self.assertEqual((names, count), ({"KaiTi"}, 1))
        self.assertEqual(gw_common.scan_font_families([os.path.join(self.tmp, "nope")]), (None, 0))
        # 上限：读到 limit 个就停
        self.write("fonts/b.ttf", _sfnt([(3, 1, 1, "B")]))
        self.assertEqual(gw_common.scan_font_families([os.path.join(self.tmp, "fonts")], limit=1)[1], 2)

    def test_detection_without_fc_list(self):
        """普通 macOS / Windows 没有 fc-list：靠扫描字体目录也能检测（旧实现在这里返回 None）。"""
        self.write("lib/heiti.ttf", _sfnt([(3, 1, 1, "SimHei"), (3, 1, 1, "黑体")]))
        have, method = gw_common.font_detection(platform="darwin", dirs=[os.path.join(self.tmp, "lib")], use_fc=False)
        self.assertEqual(have, {"SimHei", "黑体"})
        self.assertEqual(method, "扫描字体目录（1 个文件）")
        self.assertEqual(gw_common.font_detection(platform="linux", dirs=[os.path.join(self.tmp, "none")], use_fc=False), (None, ""))
        # 能检测到的话，缺失清单照实给出
        L = gw_common.load_layout(LAYOUT)
        rep = dict((r["name"], r) for r in gw_common.font_report(L, have))
        self.assertTrue(rep["黑体"]["installed"])
        self.assertEqual(rep["仿宋_GB2312"], {"name": "仿宋_GB2312", "installed": False, "preview": None})

    def test_font_dirs_per_platform(self):
        win = gw_common.font_dirs("win32", {"WINDIR": "C:\\Windows", "LOCALAPPDATA": "C:\\Users\\u\\AppData\\Local"}, "C:\\Users\\u")
        self.assertEqual(win, [os.path.join("C:\\Windows", "Fonts"), os.path.join("C:\\Users\\u\\AppData\\Local", "Microsoft", "Windows", "Fonts")])
        lin = gw_common.font_dirs("linux", {"XDG_DATA_HOME": "/x"}, "/home/u")
        self.assertEqual(lin, ["/usr/share/fonts", "/usr/local/share/fonts", "/x/fonts", "/home/u/.fonts"])
        mac = gw_common.font_dirs("darwin", {}, "/Users/u")
        self.assertEqual(mac[:4], ["/System/Library/Fonts", "/Library/Fonts", "/Users/u/Library/Fonts", "/Network/Library/Fonts"])
        self.assertEqual(gw_common.windows_registry_families() if not sys.platform.startswith("win") else set(), set())

    def test_fallback_candidate_lists(self):
        """font_fallback 的值可以是候选列表：取第一个本机已装的；旧的单字符串写法照样有效。"""
        fb = {"仿宋_GB2312": ["STFangsong", "FangSong", "Noto Serif CJK SC"], "黑体": "Heiti SC"}
        self.assertEqual(gw_common.pick_fallback(fb, "仿宋_GB2312", {"FangSong", "Noto Serif CJK SC"}), "FangSong")
        self.assertEqual(gw_common.pick_fallback(fb, "仿宋_GB2312", {"Noto Serif CJK SC"}), "Noto Serif CJK SC")
        self.assertIsNone(gw_common.pick_fallback(fb, "仿宋_GB2312", set()))
        self.assertEqual(gw_common.pick_fallback(fb, "仿宋_GB2312", None), "STFangsong")
        self.assertEqual(gw_common.pick_fallback(fb, "黑体", {"Heiti SC"}), "Heiti SC")
        self.assertEqual(gw_common.fallback_candidates(fb, "宋体"), [])
        # 出厂版式：Windows 常见字体名也在候选里
        L = gw_common.load_layout(LAYOUT)
        win_have = {"SimSun", "FangSong", "SimHei", "KaiTi", "Times New Roman"}
        out, mapping, unresolved = gw_common.preview_layout(L, win_have)
        self.assertEqual(mapping, {"方正小标宋简体": "SimSun", "仿宋_GB2312": "FangSong", "黑体": "SimHei", "楷体_GB2312": "KaiTi", "宋体": "SimSun"})
        self.assertEqual(unresolved, [])
        linux_have = {"Noto Serif CJK SC", "Noto Sans CJK SC", "Times New Roman"}
        self.assertEqual(gw_common.preview_layout(L, linux_have)[1]["黑体"], "Noto Sans CJK SC")

    def test_bad_fallback_value_rejected(self):
        p = os.path.join(self.tmp, "layout.yaml")
        with open(LAYOUT, encoding="utf-8") as f:
            d = yaml.safe_load(f)
        d["font_fallback"]["黑体"] = [1, 2]
        with open(p, "w", encoding="utf-8") as f:
            yaml.safe_dump(d, f, allow_unicode=True)
        with self.assertRaisesRegex(ValueError, "font_fallback.黑体 应为字体名或字体名列表"):
            gw_common.load_layout(p)

    def test_formal_docx_keeps_official_fonts_when_fonts_missing(self):
        """缺公文字体时正式件仍写 GB/T 9704 规定字体名，告警里给出预览替代与安装指引。"""
        log = io.StringIO()
        out = os.path.join(self.tmp, "formal.docx")
        res = md2docx.export(DRAFT, LAYOUT, out, log=log, have_fonts={"Times New Roman", "SimSun", "FangSong"})
        with zipfile.ZipFile(out) as z:
            st = z.read("word/styles.xml").decode("utf-8")
        for official in ("方正小标宋简体", "仿宋_GB2312", "黑体"):
            self.assertIn('w:eastAsia="%s"' % official, st)
        self.assertNotIn('w:eastAsia="SimSun"', st)
        text = log.getvalue()
        self.assertIn("本机预览可用替代字体：仿宋_GB2312 将用 FangSong 替代", text)
        self.assertIn("【字体指引】正式件仍按 GB/T 9704 写规定字体名", text)
        self.assertEqual(res["missing_fonts"], ["方正小标宋简体", "仿宋_GB2312", "黑体", "楷体_GB2312", "宋体"])
        # 全部已装：没有指引行
        log2 = io.StringIO()
        md2docx.export(DRAFT, LAYOUT, os.path.join(self.tmp, "all.docx"), log=log2,
                       have_fonts=set(gw_common.layout_fonts(gw_common.load_layout(LAYOUT))))
        self.assertNotIn("【字体指引】", log2.getvalue())
        # 无法检测：说明原因，不再只说「缺少 fc-list」
        log3 = io.StringIO()
        md2docx.export(DRAFT, LAYOUT, os.path.join(self.tmp, "none.docx"), log=log3, have_fonts=None)
        self.assertIn("没有 fc-list，系统字体目录也读不到", log3.getvalue())

    def test_install_hint_per_platform(self):
        self.assertIn("字体册", gw_common.font_install_hint("darwin"))
        self.assertIn("为所有用户安装", gw_common.font_install_hint("win32"))
        self.assertIn("fc-cache -f", gw_common.font_install_hint("linux"))

    def test_fonts_py_check(self):
        sys.path.insert(0, os.path.join(ROOT, "scripts", "export"))
        import fonts
        res = fonts.check(LAYOUT, detection=({"Times New Roman", "STFangsong"}, "扫描字体目录（2 个文件）"))
        self.assertTrue(res["detectable"])
        self.assertEqual(res["method"], "扫描字体目录（2 个文件）")
        rows = dict((r["name"], r) for r in res["rows"])
        self.assertEqual(rows["仿宋_GB2312"], {"name": "仿宋_GB2312", "installed": False, "preview": "STFangsong"})
        self.assertIn("正版渠道", res["hint"])
        self.assertEqual(fonts.check(LAYOUT, detection=(None, ""))["detectable"], False)
        full = fonts.check(LAYOUT, detection=(set(gw_common.layout_fonts(gw_common.load_layout(LAYOUT))), "x"))
        self.assertEqual(full["hint"], "")
        # 命令行：一行 JSON
        out = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "export", "fonts.py"), "--layout", LAYOUT, "--json"],
                             stdout=subprocess.PIPE, check=True).stdout.decode("utf-8")
        data = json.loads(out)
        self.assertEqual(sorted(data), ["detectable", "hint", "method", "platform", "rows"])
        self.assertEqual(len(data["rows"]), 6)


if __name__ == "__main__":
    unittest.main()
