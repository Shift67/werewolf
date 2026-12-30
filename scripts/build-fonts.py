"""重新產生 fonts/ 裡的字型和 css/fonts.css（只有在改了介面文字、出現缺字時才需要跑）。

需求：python3、pip install fonttools brotli
用法：python3 scripts/build-fonts.py

每種字型切成兩個檔案，第一次打開才不會慢：
- core：介面文字用到的字，一打開就載。
- rest：玩家名字可能用到的字（Big5 常用字 5401 個，加上常見的名字用字），畫面上出現才載。
不在裡面的罕用字，會用裝置自己的字體顯示。
"""

import glob
import os
import re
import subprocess
import sys
import urllib.request

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = os.path.join(ROOT, ".font-build")
SOURCES = {
    "LXGWWenKaiTC-Bold.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/lxgwwenkaitc/LXGWWenKaiTC-Bold.ttf",
    "LXGWWenKai-Bold.ttf": "https://raw.githubusercontent.com/lxgw/LxgwWenKai/v1.330/fonts/TTF/LXGWWenKai-Bold.ttf",
    "NotoSansTC.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/notosanstc/NotoSansTC%5Bwght%5D.ttf",
}
# (字型名稱, 原始檔, 輸出檔名, 字重, 要保留的排版功能)
FACES = [
    ("Noto Sans TC", "NotoSansTC-400-700.ttf", "noto-sans-tc", "400 700", "kern,liga,calt,locl,palt,vert,vrt2"),
    ("LXGW WenKai TC", "LXGWWenKaiTC-Fixed.ttf", "lxgw-wenkai-tc-bold", "700", "kern,liga,calt,locl,palt"),
]
# LXGW WenKai TC 的「良」上面是一長橫，「狼」看起來很像「狠」。這幾個字換成原版 LXGW WenKai 的寫法。
FIX_CHARS = "狼良浪娘琅朗郎廊"
# 台灣常見的名字用字，不在 Big5 常用字裡的
NAME_CHARS = (
    "瑄翊蓁歆珈璇蕎鈺燁煒瑋暐澔灝驊騏姵淯瑀堃翃珆晟旻旼洺溱潁灃烜燊珩珣琁琬琮瓅甯畇皜睎祤禕筱紘絜緗芃芊芮茜莛菀葳蒨詒諠"
    "鋐鍇鎧鏞鑫霈靚頎顗伃佟倢偲叡喆妘姝婕媺嬅寀"
)


def big5_common():
    chars = set()
    for hi in range(0xA4, 0xC7):
        for lo in list(range(0x40, 0x7F)) + list(range(0xA1, 0xFF)):
            if hi == 0xC6 and lo > 0x7E:
                break
            try:
                chars.add(bytes([hi, lo]).decode("big5"))
            except UnicodeDecodeError:
                pass
    return chars


def ui_chars():
    """畫面上會出現的字：程式裡的註解不算。"""
    out = set()
    for pat in ["js/*.js", "js/ui/*.js", "js/roles/*.js", "data/*.json", "index.html"]:
        for path in glob.glob(os.path.join(ROOT, pat)):
            with open(path, encoding="utf-8") as f:
                text = f.read()
            if path.endswith(".js"):
                text = re.sub(r"/\*[\s\S]*?\*/", "", text)
                text = re.sub(r"(^|\s)//.*", "", text)
            out |= {c for c in text if ord(c) >= 0x80}
    out |= {chr(c) for c in range(0x20, 0x7F)}
    out |= set("·○−＋…／「」『』，。、！？：；（）—～")
    return out


def fix_glyphs(src, donor, dest):
    """把 FIX_CHARS 的字形從 donor 搬到 src。兩個字型都是 1000 格、字寬一樣，直接換外框就好。"""
    font, other = TTFont(src), TTFont(donor)
    cmap = font.getBestCmap()
    for ch in FIX_CHARS:
        name = f"u{ord(ch):04X}"
        glyph = other["glyf"][name]
        assert not glyph.isComposite() and other["hmtx"][name][0] == font["hmtx"][cmap[ord(ch)]][0]
        font["glyf"][cmap[ord(ch)]] = glyph
        font["hmtx"][cmap[ord(ch)]] = other["hmtx"][name]
    font.save(dest)


def unicode_range(chars):
    """連續的字併成一段：U+41-5A。"""
    parts = []
    for code in sorted(ord(c) for c in chars):
        if parts and code == parts[-1][1] + 1:
            parts[-1][1] = code
        else:
            parts.append([code, code])
    return ",".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in parts)


def subset(src, out, chars, features):
    text_file = os.path.join(TMP, out + ".txt")
    with open(text_file, "w", encoding="utf-8") as f:
        f.write("".join(sorted(chars)))
    dest = os.path.join(ROOT, "fonts", out)
    return dest, subprocess.Popen([
        sys.executable, "-m", "fontTools.subset", os.path.join(TMP, src),
        "--text-file=" + text_file,
        "--flavor=woff2",
        "--layout-features=" + features,
        "--no-hinting",
        "--output-file=" + dest,
    ])


def main():
    os.makedirs(TMP, exist_ok=True)
    for name, url in SOURCES.items():
        dest = os.path.join(TMP, name)
        if not os.path.exists(dest):
            print("下載", name)
            urllib.request.urlretrieve(url, dest)
    static = os.path.join(TMP, "NotoSansTC-400-700.ttf")
    if not os.path.exists(static):
        font = TTFont(os.path.join(TMP, "NotoSansTC.ttf"))
        instancer.instantiateVariableFont(font, {"wght": (400, 700)}).save(static)

    fixed = os.path.join(TMP, "LXGWWenKaiTC-Fixed.ttf")
    if not os.path.exists(fixed):
        fix_glyphs(os.path.join(TMP, "LXGWWenKaiTC-Bold.ttf"), os.path.join(TMP, "LXGWWenKai-Bold.ttf"), fixed)

    core = ui_chars()
    rest = big5_common() | set(NAME_CHARS)
    rest |= {chr(c) for c in range(0xA1, 0x180)}  # 有重音符號的字母
    rest |= {chr(c) for c in range(0xFF01, 0xFF5F)} | {chr(c) for c in range(0x3000, 0x3130)}
    rest -= core

    # 後面的規則優先：介面用字只看 core，其他字才會去載 rest
    jobs = []
    css = ["/* 由 scripts/build-fonts.py 產生，不要手動改 */\n"]
    for family, src, out, weight, features in FACES:
        for part, chars in (("rest", rest), ("core", core)):
            jobs.append(subset(src, f"{out}-{part}.woff2", chars, features))
            css.append("@font-face {\n"
                       f'  font-family: "{family}";\n'
                       f'  src: url("../fonts/{out}-{part}.woff2") format("woff2");\n'
                       f"  font-weight: {weight};\n"
                       "  font-display: swap;\n"
                       + (f"  unicode-range: {unicode_range(chars)};\n" if part == "core" else "")
                       + "}\n")
    with open(os.path.join(ROOT, "css", "fonts.css"), "w", encoding="utf-8") as f:
        f.write("\n".join(css))
    # 四個檔案同時做
    for dest, job in jobs:
        if job.wait():
            sys.exit(f"{dest} 沒有做出來")
        print("完成", os.path.basename(dest), os.path.getsize(dest) // 1024, "KB")


if __name__ == "__main__":
    main()
