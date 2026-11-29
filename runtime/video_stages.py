"""Video stages for commons: fal_video (paid image-to-video via the fal queue), video_grain, video_contact_sheet.

fal_video
    One image-to-video call to any fal endpoint (`endpoint`): submit to queue.fal.run, poll the status
    URL, download the mp4. Never overwrites `out`; results are cached by a hash of endpoint + image +
    request body in renders/_fal_cache/, so a re-cook with new `out` but the same inputs is free.
    Every paid call is logged in renders/_generated.json. Key: FAL_KEY via cascade_keys.require_key
    (env, project .env, shared commons/.env). Never printed.
video_grain
    Per-frame photograin (r06 colour-sampling throw, OKLab) over a clip: ffmpeg -> frames -> grain -> mp4.
video_contact_sheet
    One row per clip, n evenly spaced frames per row, labelled.
poster_sheet
    One poster per clip or still (frame at a fraction of the duration), cover-cropped, packed as one JPEG grid.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import shutil
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

from cascade_keys import require_key

QUEUE = "https://queue.fal.run/"
LOG = os.path.join("renders", "_generated.json")
CACHE = os.path.join("renders", "_fal_cache")


def _http(method, url, key, body=None, timeout=120):
    import urllib.error
    import urllib.request
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Authorization": "Key " + key, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"fal {e.code} {method} {url.split('?')[0]}: {e.read().decode(errors='replace')[:600]}") from None


def _mime(path):
    return {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}.get(os.path.splitext(path)[1].lower(), "image/png")


def _pricing(endpoint, key):
    try:
        d = _http("GET", "https://api.fal.ai/v1/models/pricing?endpoint_id=" + endpoint, key, timeout=30)
        rows = d.get("prices") or []
        if rows:
            return {"unit_price": rows[0].get("unit_price"), "unit": rows[0].get("unit"), "currency": rows[0].get("currency")}
    except Exception:
        pass
    return None


def fal_video(args):
    import urllib.request
    out = (args.get("out") or "").strip()
    endpoint = (args.get("endpoint") or "fal-ai/veo3.1/image-to-video").strip().strip("/")
    image = (args.get("image") or "").strip()
    if not out:
        raise ValueError("set `out`, e.g. renders/vikos-veo/veo31-ambient.mp4")
    if os.path.exists(out):
        return {"video": out, "generated": False, "note": "exists, no call made"}
    video_in = (args.get("video") or "").strip()  # extend endpoints take a source clip (video_url) instead of an image
    if video_in:
        if not os.path.exists(video_in):
            raise FileNotFoundError(f"video not found: {video_in!r}")
        image = video_in
    elif not image or not os.path.exists(image):
        raise FileNotFoundError(f"image not found: {image!r}")
    body = {"prompt": (args.get("prompt") or "").strip()}
    if not body["prompt"]:
        raise ValueError("empty prompt")
    if args.get("negative_prompt"):
        body["negative_prompt"] = args["negative_prompt"]
    for k in ("aspect_ratio", "duration", "resolution", "seed"):
        v = args.get(k)
        if v not in (None, "", 0):
            body[k] = v
    extra = args.get("params") or {}
    if isinstance(extra, str):
        extra = json.loads(extra) if extra.strip() else {}
    body.update(extra)
    with open(image, "rb") as fh:
        raw = fh.read()
    if not video_in:
        body[args.get("image_field") or "image_url"] = f"data:{_mime(image)};base64," + base64.b64encode(raw).decode()
    digest = hashlib.sha256(json.dumps([endpoint, hashlib.sha256(raw).hexdigest(),
                                         {k: v for k, v in body.items() if not k.endswith("image_url")}],
                                        sort_keys=True).encode()).hexdigest()[:20]
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    os.makedirs(CACHE, exist_ok=True)
    cached = os.path.join(CACHE, digest + ".mp4")
    if os.path.exists(cached):
        shutil.copyfile(cached, out)
        return {"video": out, "generated": False, "note": "cache hit, no call made", "hash": digest}
    if not args.get("enabled"):
        return {"video": None, "generated": False, "note": "off: set enabled to make the paid call", "hash": digest}
    key = require_key("FAL_KEY", ".")
    if video_in or endpoint.startswith("luma/") or args.get("upload"):  # these reject data: URIs; host the file on fal storage
        field = "video_url" if video_in else (args.get("image_field") or "image_url")
        mime = "video/mp4" if video_in else _mime(image)
        init = _http("POST", "https://rest.alpha.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3", key,
                     {"content_type": mime, "file_name": os.path.basename(image)})
        put = urllib.request.Request(init["upload_url"], data=raw, method="PUT", headers={"Content-Type": mime})
        urllib.request.urlopen(put, timeout=120).read()
        body[field] = init["file_url"]
    sub =_http("POST", QUEUE + endpoint, key, body)
    status_url, response_url = sub["status_url"], sub["response_url"]
    deadline = time.time() + float(args.get("timeout") or 1200)
    while True:
        st = _http("GET", status_url, key)
        if st.get("status") == "COMPLETED":
            break
        if time.time() > deadline:
            raise RuntimeError(f"fal job {sub.get('request_id')} still {st.get('status')} after timeout")
        time.sleep(6)
    res = _http("GET", response_url, key)
    url = ((res.get("video") or {}).get("url")) or next((v.get("url") for v in res.values() if isinstance(v, dict) and v.get("url")), None)
    if not url:
        raise RuntimeError("fal returned no video url: " + json.dumps(res)[:400])
    with urllib.request.urlopen(url, timeout=300) as resp, open(cached, "wb") as fh:
        shutil.copyfileobj(resp, fh)
    shutil.copyfile(cached, out)
    price = _pricing(endpoint, key)
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    log = json.load(open(LOG)) if os.path.exists(LOG) else []
    log.append({"file": out, "endpoint": endpoint, "prompt": body["prompt"], "image": image, "request_id": sub.get("request_id"),
                "price": price, "seed": res.get("seed"), "by": args.get("by") or None, "at": time.strftime("%Y-%m-%dT%H:%M:%S%z")})
    with open(LOG, "w") as fh:
        json.dump(log, fh, indent=1, ensure_ascii=False)
    return {"video": out, "generated": True, "endpoint": endpoint, "request_id": sub.get("request_id"), "price": price, "hash": digest}


def _probe(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate",
                        "-of", "json", path], capture_output=True, text=True, check=True)
    s = json.loads(r.stdout)["streams"][0]
    n, d = s["r_frame_rate"].split("/")
    return s["width"], s["height"], float(n) / float(d)


def video_grain(args):
    """Per-frame colour-sampling grain (photograin r06). Seed changes every frame, so the grain moves."""
    import sys
    import numpy as np
    from PIL import Image
    src, out = args["src"], args["out"]
    p, dx, dy, lum_mix = float(args.get("p", 0.6)), float(args.get("dx", 0.03)), float(args.get("dy", 0.01)), float(args.get("lum_mix", 0.6))
    if os.path.exists(out):
        return {"video": out, "generated": False, "note": "exists"}
    sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
    import photograin
    w, h, fps = _probe(src)
    tmp = os.path.join("renders", "_grain_tmp", hashlib.sha1(out.encode()).hexdigest()[:10])
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    subprocess.run(["ffmpeg", "-v", "error", "-i", src, os.path.join(tmp, "in.%04d.png")], check=True)
    names = sorted(f for f in os.listdir(tmp) if f.startswith("in."))
    for i, name in enumerate(names):
        img = np.array(Image.open(os.path.join(tmp, name)).convert("RGB"))
        g = photograin.run(img, p=p, dx=dx, dy=dy, lum_mix=lum_mix, seed=str(args.get("seed", "")) + f"f{i}")
        Image.fromarray(g).save(os.path.join(tmp, "g.%04d.png" % (i + 1)))
        os.remove(os.path.join(tmp, name))
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", str(fps), "-i", os.path.join(tmp, "g.%04d.png"), "-i", src,
                    "-map", "0:v", "-map", "1:a?", "-c:v", "libx264", "-crf", str(args.get("crf", 14)), "-pix_fmt", "yuv420p",
                    "-c:a", "copy", "-shortest", out], check=True)
    shutil.rmtree(tmp, ignore_errors=True)
    return {"video": out, "generated": True, "frames": len(names)}


def _workers():
    """Threads for independent ffmpeg/ffprobe calls: a few, not a stampede on a busy machine."""
    return max(2, min(6, (os.cpu_count() or 4) // 2))


def video_contact_sheet(args):
    """clips: [{label, path}], one row each, `frames` evenly spaced stills per row."""
    from PIL import Image, ImageDraw, ImageFont
    clips, n, out = args["clips"], int(args.get("frames", 4)), args["out"]
    tw = int(args.get("thumb_w", 480))
    rows = []
    tmp = os.path.join("renders", "_sheet_tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    # The ffprobe and ffmpeg calls are independent processes: run them on a small thread pool (the order
    # of the results, and so every pixel of the sheet, is the same as running them one after another).
    def duration(c):
        return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", c["path"]],
                                    capture_output=True, text=True, check=True).stdout.strip())

    def still(job):
        ci, k, dur = job
        t = dur * (k + 0.5) / n if n > 1 else dur / 2
        f = os.path.join(tmp, f"{ci}_{k}.png")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.3f}", "-i", clips[ci]["path"], "-frames:v", "1", f], check=True)
        im = Image.open(f).convert("RGB")
        return im.resize((tw, round(im.height * tw / im.width)))

    with ThreadPoolExecutor(max_workers=_workers()) as pool:
        durs = list(pool.map(duration, clips))
        stills = list(pool.map(still, [(ci, k, durs[ci]) for ci in range(len(clips)) for k in range(n)]))
    for ci, c in enumerate(clips):
        rows.append((c["label"], stills[ci * n:(ci + 1) * n]))
    th = max(im.height for _, ims in rows for im in ims)
    lab_w, gap = 230, 6
    W = lab_w + n * (tw + gap)
    sheet = Image.new("RGB", (W, len(rows) * (th + gap)), (18, 18, 18))
    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 16)
    except Exception:
        font = ImageFont.load_default()
    for r, (label, ims) in enumerate(rows):
        y = r * (th + gap)
        d.text((10, y + 10), label, fill=(230, 230, 230), font=font)
        for k, im in enumerate(ims):
            sheet.paste(im, (lab_w + k * (tw + gap), y))
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    sheet.save(out)
    shutil.rmtree(tmp, ignore_errors=True)
    return {"image": out, "size": list(sheet.size)}


def poster_sheet(args):
    """items: [{label, path, at}] (video: frame at `at` of its duration, default 0.5; image: the picture), each
    cover-cropped to thumb_w x thumb_w/aspect and packed in a grid of `columns` with no gap, row-major.
    Tile i sits at ((i % columns) * tw, (i // columns) * th). Saved as JPEG when `out` ends .jpg."""
    from PIL import Image
    items, tw = args["items"], int(args.get("thumb_w", 240))
    aspect, cols, out = float(args.get("aspect", 0.8)), int(args.get("columns", 8)), args["out"]
    th = round(tw / aspect)
    tmp = os.path.join("renders", "_poster_tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    rows = (len(items) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * tw, rows * th), (24, 24, 24))
    for i, it in enumerate(items):
        src = it["path"]
        if src.lower().endswith((".mp4", ".mov", ".gif", ".m4v")):
            dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src],
                                       capture_output=True, text=True, check=True).stdout.strip())
            f = os.path.join(tmp, f"{i}.png")
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{dur * float(it.get('at', 0.5)):.3f}", "-i", src,
                            "-frames:v", "1", f], check=True)
            src = f
        im = Image.open(src)
        if im.mode in ("RGBA", "LA", "P"):
            im = im.convert("RGBA")
            bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
            im = Image.alpha_composite(bg, im)
        im = im.convert("RGB")
        k = max(tw / im.width, th / im.height)
        im = im.resize((max(tw, round(im.width * k)), max(th, round(im.height * k))), Image.LANCZOS)
        l, t = (im.width - tw) // 2, (im.height - th) // 2
        sheet.paste(im.crop((l, t, l + tw, t + th)), ((i % cols) * tw, (i // cols) * th))
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    if out.lower().endswith((".jpg", ".jpeg")):
        sheet.save(out, quality=int(args.get("quality", 70)), optimize=True)
    else:
        sheet.save(out)
    shutil.rmtree(tmp, ignore_errors=True)
    return {"image": out, "size": list(sheet.size), "tile": [tw, th], "columns": cols, "count": len(items)}


def gradient_domain_video(args):
    """Method 06 gradient domain on every frame (runtime/gradient_domain.py; scipy + opencv imported lazily)."""
    import sys
    sys.path.insert(0, os.path.dirname(__file__))
    import gradient_domain
    return gradient_domain.gradient_domain_video(args)


def video_flow(args):
    """Optical-flow check per region and an A/B contact sheet (scripts/vikos-flow.py; opencv imported lazily).
    args: clips [path], out_json, contact_out, contact [labelA, pathA, labelB, pathB]"""
    import importlib.util
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    spec = importlib.util.spec_from_file_location("vikos_flow", os.path.join(here, "scripts", "vikos-flow.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    res = [mod.flow(p) for p in args.get("clips", [])]
    if args.get("out_json"):
        with open(args["out_json"], "w") as f:
            json.dump(res, f, indent=1)
    c = args.get("contact")
    if c and args.get("contact_out"):
        mod.contact(args["contact_out"], c[1], c[0], c[3], c[2])
    return {"flow": [r["overall_px_per_s"] for r in res]}


def video_drift_correct(args):
    """Replace a clip's net cloud drift by the motion spec's vectors (scripts/vikos-drift.py).
    args: src, out, bank [vx,vy], near, fog, report, mask_dump, contact [labelA, pathA, labelB, pathB], contact_out"""
    import importlib.util
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    spec = importlib.util.spec_from_file_location("vikos_drift", os.path.join(here, "scripts", "vikos-drift.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    info = {}
    if args.get("src") and args.get("out"):
        if args.get("mask"):
            info["geometry"] = mod.set_geometry(args["mask"], int(args.get("skyMargin") or 24))
        info.update(mod.correct(args["src"], args["out"], tuple(args["bank"]), tuple(args["near"]), tuple(args["fog"]),
                           report=args.get("report") or None, mask_dump=args.get("mask_dump") or None,
                           static_terrain=bool(args.get("static_terrain"))))
    c = args.get("contact")
    if c and args.get("contact_out"):
        mod.contact_times(args["contact_out"], c[1], c[0], c[3], c[2])
    return info


STAGES = {"fal_video": fal_video, "video_grain": video_grain, "video_contact_sheet": video_contact_sheet, "poster_sheet": poster_sheet,
          "gradient_domain_video": gradient_domain_video, "video_flow": video_flow,
          "video_drift_correct": video_drift_correct}
