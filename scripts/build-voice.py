"""產生主持人的語音檔：讀 data/voice-lines.json，寫到 audio/*.mp3。

需求：python3、ffmpeg、pip install edge-tts
用法：
  python3 scripts/build-voice.py          只補還沒有的檔案
  python3 scripts/build-voice.py --all    全部重做（改了台詞、聲音或語速之後用）
  python3 scripts/build-voice.py --check  只檢查檔案有沒有少、總大小有沒有超過

代號裡有 _N 的，1 到 numbers 每個號碼各做一個完整的檔案，不拼接。
每個檔案都會剪掉頭尾空白、拉到一樣的音量、轉成單聲道。
"""

import asyncio
import json
import os
import re
import subprocess
import sys
import tempfile

import certifi

# 有些環境的對外連線要用自己的憑證檔（仍然會驗證憑證）
if os.environ.get("SSL_CERT_FILE"):
    certifi.where = lambda: os.environ["SSL_CERT_FILE"]

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "audio")
TARGET_LUFS = -17.0  # 每句的響度。調高（例如 -14）會更大聲但容易破音，調低會變小聲
MAX_TOTAL = 3 * 1024 * 1024
TRIES = 120  # 一句最多試幾次


def load():
    with open(os.path.join(ROOT, "data", "voice-lines.json"), encoding="utf-8") as f:
        data = json.load(f)
    items = {}
    for key, text in data["lines"].items():
        if key.endswith("_N"):
            for n in range(1, data["numbers"] + 1):
                items[f"{key[:-1]}{n}"] = text.replace("N", str(n))
        else:
            items[key] = text
    return data, items


def ff(*args):
    return subprocess.run(["ffmpeg", "-hide_banner", "-y", *args], capture_output=True, text=True, check=True).stderr


def polish(src, dest):
    trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03"
    chain = f"aformat=channel_layouts=mono,{trim},areverse,{trim},areverse"
    wav = src + ".wav"
    ff("-i", src, "-af", chain, "-ar", "24000", wav)
    # 很短的句子（例如「3 號。」）不夠長，量不到響度，所以重複幾次再量
    log = ff("-stream_loop", "4", "-i", wav, "-af", "ebur128", "-f", "null", "-")
    loud = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", log)[-1])
    ff("-i", wav, "-af", f"volume={TARGET_LUFS - loud:.2f}dB,alimiter=limit=0.9:level=false",
       "-ac", "1", "-ar", "24000", "-b:a", "48k", "-map_metadata", "-1", dest)


async def fetch(data, text, dest, tries, gate):
    """服務偶爾會在送聲音之前斷線，所以成功時通常 3 秒內就好，每次只等 4 秒，失敗就再試。成功回傳 True。"""
    import edge_tts
    for _ in range(tries):
        try:
            async with gate:
                await asyncio.wait_for(edge_tts.Communicate(text, data["voice"], rate=data["rate"]).save(dest), 4)
            if os.path.getsize(dest) > 1000:
                return True
        except Exception:
            pass
        await asyncio.sleep(1)
    return False


async def make(data, key, text, tmp, gate):
    raw = os.path.join(tmp, key + ".mp3")
    sentences = re.findall(r"[^。]+。", text)
    ok = await fetch(data, text, raw, TRIES if len(sentences) < 2 else 8, gate)
    if not ok and len(sentences) > 1:
        # 長的台詞一直失敗：一句一句產生，在句號的地方接起來（中間停 0.4 秒）
        parts = [os.path.join(tmp, f"{key}-{i}.mp3") for i in range(len(sentences))]
        ok = all(await asyncio.gather(*[fetch(data, t, f, TRIES, gate) for t, f in zip(sentences, parts)]))
        if ok:
            trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03"
            chain = "".join(f"[{i}]{trim},areverse,{trim},areverse{',apad=pad_dur=0.4' if i < len(parts) - 1 else ''}[a{i}];" for i in range(len(parts)))
            chain += "".join(f"[a{i}]" for i in range(len(parts))) + f"concat=n={len(parts)}:v=0:a=1"
            ff(*[x for f in parts for x in ("-i", f)], "-filter_complex", chain, raw)
    if ok:
        polish(raw, os.path.join(OUT, key + ".mp3"))
    print("完成" if ok else "放棄", key, text, flush=True)


def check(items):
    have = {f[:-4] for f in os.listdir(OUT) if f.endswith(".mp3")}
    missing, extra = sorted(set(items) - have), sorted(have - set(items))
    total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    print(f"台詞 {len(items)} 句，檔案 {len(have)} 個，共 {total / 1024:.0f} KB")
    if missing or extra or total > MAX_TOTAL:
        sys.exit(f"少了：{missing}　多出：{extra}　上限：{MAX_TOTAL // 1024} KB")


async def main():
    data, items = load()
    os.makedirs(OUT, exist_ok=True)
    if "--check" not in sys.argv:
        with tempfile.TemporaryDirectory() as tmp:
            gate = asyncio.Semaphore(6)  # 同時最多 6 句，太多會被服務擋
            await asyncio.gather(*[
                make(data, key, text, tmp, gate) for key, text in items.items()
                if "--all" in sys.argv or not os.path.exists(os.path.join(OUT, key + ".mp3"))
            ])
    check(items)


asyncio.run(main())
