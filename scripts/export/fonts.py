# -*- coding: utf-8 -*-
"""#58 本机公文字体检查（设置页「运行环境」用）：只读，不出件、不改任何文件。

用法：python3 fonts.py --layout layout.yaml [--preset 名] --json
输出一行 JSON：{"detectable", "method", "platform", "rows": [{name, installed, preview}], "hint"}
- detectable：能否检测（fc-list、字体目录、注册表三者都拿不到时为 false）；
- rows：版式里每个字体是否已装，没装时 preview 为本机可用的预览替代字体（按 layout.yaml 的 font_fallback）；
- hint：有缺失字体时的中文安装指引，否则为空字符串。
兼容 Python 3.9。
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from gw_common import font_detection, font_install_hint, font_report, load_layout  # noqa: E402


def check(layout_path, preset=None, detection=None):
    """返回检查结果字典；detection=(族名集合或 None, 方式) 供测试注入。"""
    layout = load_layout(layout_path, preset)
    have, method = font_detection() if detection is None else detection
    rows = font_report(layout, have)
    missing = [r for r in rows if r["installed"] is False]
    return {
        "detectable": have is not None,
        "method": method,
        "platform": sys.platform,
        "rows": rows,
        "hint": font_install_hint() if missing else "",
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description="本机公文字体检查")
    ap.add_argument("--layout", required=True)
    ap.add_argument("--preset")
    ap.add_argument("--json", action="store_true", help="输出 JSON（插件用）")
    a = ap.parse_args(argv)
    res = check(a.layout, a.preset)
    if a.json:
        print(json.dumps(res, ensure_ascii=False))
        return 0
    if not res["detectable"]:
        print("本机无法检测字体")
        return 0
    for r in res["rows"]:
        print("%s：%s" % (r["name"], "已装" if r["installed"] else "未装" + ("（预览用 %s）" % r["preview"] if r["preview"] else "")))
    if res["hint"]:
        print(res["hint"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
