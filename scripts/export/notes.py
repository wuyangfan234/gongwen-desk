#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""由稿件目录里的 sources.yaml + review/*.yaml 生成「写作说明.md」。

用法：
  python3 scripts/export/notes.py --dir <稿件目录> --out out/写作说明.md [--title 标题]
  （兼容旧写法：notes.py <稿件目录> -o out.md；--dir 与位置参数不一致时以 --dir 为准并告警）

两节：一、来源清单；二、待核定事项。没有来源 / 没有待核定事项时输出空表并写明。
标题优先取 --title，其次 meta.yaml 的 title，其次 draft.md 第一个 #。
同样的输入，输出逐字节一致（不写当前时间）。
"""
from __future__ import annotations

import argparse
import glob
import os
import re
import sys

import yaml

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from gw_common import pick_path  # noqa: E402

SOURCE_LABEL = {"doc": "文稿资料", "local": "本地资料", "zzk": "知识库", "http": "HTTP 知识库", "sample": "范文", "web": "网络"}
LAYER_LABEL = {"fact": "原话", "summary": "归纳", "proposal": "新增建议"}


def _cell(v):
    if v is None:
        return ""
    if isinstance(v, (list, tuple)):
        v = "、".join(str(x) for x in v)
    s = str(v).replace("\r", " ").replace("\n", " ").replace("|", "\\|").strip()
    return s


def _load_yaml(path):
    with open(path, "r", encoding="utf-8") as f:
        return yaml.safe_load(f)


def _title(doc_dir, override):
    if override:
        return override
    meta = os.path.join(doc_dir, "meta.yaml")
    if os.path.isfile(meta):
        m = _load_yaml(meta) or {}
        if m.get("title"):
            return str(m["title"])
    draft = os.path.join(doc_dir, "draft.md")
    if os.path.isfile(draft):
        with open(draft, "r", encoding="utf-8") as f:
            for ln in f:
                mm = re.match(r"^#\s+(.*?)\s*#*\s*$", ln)
                if mm:
                    return mm.group(1)
    return os.path.basename(os.path.abspath(doc_dir))


def load_sources(doc_dir):
    path = os.path.join(doc_dir, "sources.yaml")
    if not os.path.isfile(path):
        return [], "未找到 sources.yaml"
    data = _load_yaml(path)
    if data is None:
        return [], None
    if not isinstance(data, list):
        raise ValueError("sources.yaml 应为列表，实际为 %s" % type(data).__name__)
    return data, None


def load_reviews(doc_dir, log=None):
    log = log or sys.stderr
    files = sorted(glob.glob(os.path.join(doc_dir, "review", "*.yaml")))
    issues = []
    for fp in files:
        name = os.path.basename(fp)
        data = _load_yaml(fp) or {}
        if not isinstance(data, dict):
            log.write("【告警】%s 顶层不是键值表，已跳过整份清单\n" % name)
            continue
        rnd = data.get("round", os.path.splitext(name)[0])
        raw = data.get("issues") or []
        if not isinstance(raw, list):
            log.write("【告警】%s 的 issues 不是列表，已跳过\n" % name)
            continue
        for n, it in enumerate(raw, 1):
            if not isinstance(it, dict):
                log.write("【告警】%s 第 %d 条 issue 不是键值表（%r），已跳过\n" % (name, n, it))
                continue
            it = dict(it)
            it["_round"] = rnd
            issues.append(it)
    return files, issues


def build_notes(doc_dir, title=None):
    t = _title(doc_dir, title)
    sources, note = load_sources(doc_dir)
    review_files, issues = load_reviews(doc_dir)
    lines = ["# 写作说明", "", "稿件：%s" % t, ""]

    lines += ["## 一、来源清单", ""]
    if not sources:
        lines.append("本稿未登记来源%s。" % ("（%s）" % note if note else ""))
        lines.append("")
    else:
        layers = {}
        for s in sources:
            k = LAYER_LABEL.get(s.get("layer"), s.get("layer") or "未分层")
            layers[k] = layers.get(k, 0) + 1
        lines.append("共 %d 条：%s。" % (len(sources), "，".join(
            "%s %d 条" % (k, layers[k]) for k in ("原话", "归纳", "新增建议") if k in layers)
            + "".join("，%s %d 条" % (k, v) for k, v in layers.items() if k not in ("原话", "归纳", "新增建议"))))
        lines.append("")
    lines.append("| 序号 | 编号 | 来源类型 | 出处 | 引文 | 用于段落 | 分层 |")
    lines.append("|---|---|---|---|---|---|---|")
    for i, s in enumerate(sources, 1):
        used = s.get("used_in") or []
        lines.append("| %d | %s | %s | %s | %s | %s | %s |" % (
            i, _cell(s.get("id")), _cell(SOURCE_LABEL.get(s.get("source"), s.get("source"))),
            _cell(s.get("ref")), _cell(s.get("quote")) or "—",
            _cell(["第 %s 段" % u for u in used]) if used else "—",
            _cell(LAYER_LABEL.get(s.get("layer"), s.get("layer")))))
    lines.append("")

    lines += ["## 二、待核定事项", ""]
    pending = [it for it in issues if (it.get("status") or "open") == "open"]
    done = [it for it in issues if (it.get("status") or "open") != "open"]
    if not review_files:
        lines.append("本稿暂无核实记录（review/ 下没有清单），无待核定事项。")
    elif not pending:
        lines.append("核实清单 %d 份，共 %d 条，均已处理，无待核定事项。" % (len(review_files), len(issues)))
    else:
        lines.append("核实清单 %d 份，共 %d 条；待核定 %d 条，已处理 %d 条。" % (
            len(review_files), len(issues), len(pending), len(done)))
    lines.append("")
    lines.append("| 序号 | 段落 | 原文 | 问题 | 建议 | 关联来源 | 轮次 |")
    lines.append("|---|---|---|---|---|---|---|")
    for i, it in enumerate(pending, 1):
        lines.append("| %d | %s | %s | %s | %s | %s | %s |" % (
            i, "第 %s 段" % it["para"] if it.get("para") is not None else "—",
            _cell(it.get("quote")) or "—", _cell(it.get("problem")) or "—",
            _cell(it.get("suggestion")) or "—", _cell(it.get("source_ref")) or "—", _cell(it["_round"])))
    lines.append("")
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description="生成写作说明（来源清单 + 待核定事项）")
    ap.add_argument("doc_dir", nargs="?", default=None, help="稿件目录（兼容写法，推荐用 --dir）")
    ap.add_argument("--dir", dest="dir_opt", default=None, help="稿件目录；与位置参数不一致时以此为准")
    ap.add_argument("-o", "--out", default=None, help="默认 <稿件目录>/out/写作说明.md")
    ap.add_argument("--title", default=None)
    a = ap.parse_args(argv)
    doc_dir = pick_path(a.doc_dir, a.dir_opt, "--dir")
    if not doc_dir:
        ap.error("需要稿件目录：--dir <稿件目录>")
    try:
        text = build_notes(doc_dir, a.title)
    except (OSError, ValueError, yaml.YAMLError) as e:
        sys.stderr.write("写作说明生成失败：%s\n" % e)
        return 2
    out = a.out or os.path.join(doc_dir, "out", "写作说明.md")
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, "w", encoding="utf-8") as f:
        f.write(text)
    print("写作说明已生成：%s" % out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
