import argparse, base64, json, os, pathlib, sys, urllib.request, urllib.error

MODEL = "doubao-seedream-5-0-pro-260628"
URL = "https://ark.cn-beijing.volces.com/api/v3/images/generations"

def read_key():
    k = os.environ.get("ARK_API_KEY", "").strip()
    if not k:
        p = pathlib.Path(os.path.expanduser("~/.ark-image-key"))
        if p.exists(): k = p.read_text(encoding="utf-8").strip()
    if not k: sys.exit("no key")
    return k

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prompt", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--ref", default=None)
    ap.add_argument("--size", default="1024x1024")
    ap.add_argument("--seed", type=int, default=None)
    a = ap.parse_args()
    body = {"model": MODEL, "prompt": a.prompt, "size": a.size,
            "response_format": "b64_json", "watermark": False}
    if a.seed is not None: body["seed"] = a.seed
    if a.ref:
        raw = pathlib.Path(a.ref).read_bytes()
        body["image"] = "data:image/jpeg;base64," + base64.b64encode(raw).decode()
    req = urllib.request.Request(URL, data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + read_key()})
    try:
        with urllib.request.urlopen(req, timeout=240) as r:
            data = json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        print("HTTP", e.code, e.read().decode()[:700]); return
    except Exception as e:
        print("ERR", type(e).__name__, str(e)[:300]); return
    raw = base64.b64decode(data["data"][0]["b64_json"])
    pathlib.Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    pathlib.Path(a.out).write_bytes(raw)
    print("OK", a.out, len(raw))

if __name__ == "__main__":
    main()