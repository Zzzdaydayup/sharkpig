#!/usr/bin/env python3
"""出拳/出靴原画（火山方舟 Seedream 5.0 Pro）。

用法:
    $env:ARK_API_KEY = (Get-Content $env:USERPROFILE\\.ark-image-key -Raw).Trim()
    python gen.py --kind fist --out raw-fist.jpg

key 只从环境变量或本机 `~/.ark-image-key` 读，不写进仓库。
"""
import argparse
import base64
import json
import os
import pathlib
import sys
import urllib.error
import urllib.request

MODEL = "doubao-seedream-5-0-pro-260628"
URL = "https://ark.cn-beijing.volces.com/api/v3/images/generations"

PROMPTS = {
    "fist": (
        "中国武侠水墨插画风格，一只从画面左侧伸出的拳头，拳锋朝右，正侧视图，"
        "深色衣袖、朱红袖口，拳面有金色气劲与墨色描边，粗黑轮廓线，扁平矢量插画质感，"
        "纯绿色背景，无阴影无文字，主体完整不裁切"
    ),
    "boot": (
        "中国武侠水墨插画风格，一条从画面左侧踢出的腿，脚穿金色战靴，靴尖朝右，正侧视图，"
        "深色裤腿、朱红靴口，金色气劲与墨色描边，粗黑轮廓线，扁平矢量插画质感，"
        "纯绿色背景，无阴影无文字，主体完整不裁切"
    ),
}


def read_key():
    key = os.environ.get("ARK_API_KEY", "").strip()
    if not key:
        p = pathlib.Path(os.path.expanduser("~/.ark-image-key"))
        if p.exists():
            key = p.read_text(encoding="utf-8").strip()
    if not key:
        sys.exit("ARK_API_KEY 未设置，且找不到 ~/.ark-image-key")
    return key


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--kind", required=True, choices=sorted(PROMPTS))
    ap.add_argument("--out", required=True)
    ap.add_argument("--size", default="1024x1024")
    ap.add_argument("--seed", type=int, default=None)
    args = ap.parse_args()

    body = {
        "model": MODEL,
        "prompt": PROMPTS[args.kind],
        "size": args.size,
        "response_format": "b64_json",
        "watermark": False,
    }
    if args.seed is not None:
        body["seed"] = args.seed

    req = urllib.request.Request(
        URL,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + read_key()},
    )
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            data = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        sys.exit("HTTP %s: %s" % (e.code, e.read().decode("utf-8")[:600]))

    raw = base64.b64decode(data["data"][0]["b64_json"])
    out = pathlib.Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(raw)
    print("OK", out, len(raw))


if __name__ == "__main__":
    main()
