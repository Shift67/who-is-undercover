"""重新產生 fonts/ 裡的兩個字型子集（只有在改了介面文字或詞庫、出現缺字時才需要跑）。

需求：python3、pip install fonttools brotli
用法：python3 scripts/build-fonts.py

字集 = Big5 常用字（A440–C67E，共 5401 字）+ 專案裡用到的所有字 + ASCII + 全形標點。
自訂詞組或玩家名字用到這之外的罕用字時，會退回系統字體顯示。
"""

import glob
import os
import subprocess
import sys
import urllib.request

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = os.path.join(ROOT, ".font-build")
SOURCES = {
    "LXGWWenKaiTC-Bold.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/lxgwwenkaitc/LXGWWenKaiTC-Bold.ttf",
    "NotoSansTC.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/notosanstc/NotoSansTC%5Bwght%5D.ttf",
}


def big5_common():
    chars = []
    for hi in range(0xA4, 0xC7):
        for lo in list(range(0x40, 0x7F)) + list(range(0xA1, 0xFF)):
            if hi == 0xC6 and lo > 0x7E:
                break
            try:
                chars.append(bytes([hi, lo]).decode("big5"))
            except UnicodeDecodeError:
                pass
    return chars


def project_chars():
    out = set()
    patterns = ["js/*.js", "js/ui/*.js", "data/*.json", "index.html", "manifest.json"]
    for pat in patterns:
        for path in glob.glob(os.path.join(ROOT, pat)):
            with open(path, encoding="utf-8") as f:
                out |= {c for c in f.read() if ord(c) >= 0x80}
    return out


def main():
    os.makedirs(TMP, exist_ok=True)
    for name, url in SOURCES.items():
        dest = os.path.join(TMP, name)
        if not os.path.exists(dest):
            print("下載", name)
            urllib.request.urlretrieve(url, dest)

    chars = set(big5_common()) | project_chars()
    chars |= set("·○−＋…／「」『』，。、！？：；（）《》〈〉—～")
    chars |= {chr(c) for c in range(0x20, 0x7F)}
    chars |= {chr(c) for c in range(0xFF01, 0xFF5F)}
    chars |= {chr(c) for c in range(0x3000, 0x3040)}
    text_file = os.path.join(TMP, "chars.txt")
    with open(text_file, "w", encoding="utf-8") as f:
        f.write("".join(sorted(chars)))

    noto_static = os.path.join(TMP, "NotoSansTC-400-700.ttf")
    font = TTFont(os.path.join(TMP, "NotoSansTC.ttf"))
    instancer.instantiateVariableFont(font, {"wght": (400, 700)}).save(noto_static)

    jobs = [
        (noto_static, "noto-sans-tc.woff2", "kern,liga,calt,locl,palt,vert,vrt2"),
        (os.path.join(TMP, "LXGWWenKaiTC-Bold.ttf"), "lxgw-wenkai-tc-bold.woff2", "kern,liga,calt,locl,palt"),
    ]
    for src, out, features in jobs:
        subprocess.run([
            sys.executable, "-m", "fontTools.subset", src,
            "--text-file=" + text_file,
            "--flavor=woff2",
            "--layout-features=" + features,
            "--no-hinting",
            "--output-file=" + os.path.join(ROOT, "fonts", out),
        ], check=True)
        print("完成", out, os.path.getsize(os.path.join(ROOT, "fonts", out)) // 1024, "KB")


if __name__ == "__main__":
    main()
