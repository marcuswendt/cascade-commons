"""Stages for commons, the shared Cascade project every Cairn agent can reach.

nano_banana
    One paid call to Google's Gemini image model (Nano Banana). Text prompt,
    optionally with reference images (a procedural render to dress, a sketch
    to follow, a grid to edit). Writes the image to `out` and never overwrites
    an existing file: a new prompt needs a new filename. Every call is logged
    in renders/_generated.json with prompt, model, references and time.
    Key: GOOGLE_API_KEY or GEMINI_API_KEY: environment, then ./.env (override), then the shared commons/.env.
"""
from __future__ import annotations

import base64
import json
import os
import time

from cascade_keys import resolve_key

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
DEFAULT_MODEL = "gemini-3-pro-image-preview"  # Nano Banana Pro
LOG = os.path.join("renders", "_generated.json")


def _google_key():
    """Shared by default: env, then ./.env (an override), then commons/.env (cascade_keys)."""
    found = resolve_key(["GOOGLE_API_KEY", "GEMINI_API_KEY"], ".")
    return found[1] if found else None


def _mime(path):
    ext = os.path.splitext(path)[1].lower()
    return {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}.get(ext, "image/png")


def _gemini_image(model, key, prompt, refs, aspect, timeout, size=""):
    import urllib.error
    import urllib.request
    parts = [{"text": prompt}]
    for path in refs:
        with open(path, "rb") as fh:
            parts.append({"inline_data": {"mime_type": _mime(path), "data": base64.b64encode(fh.read()).decode()}})
    config = {"responseModalities": ["IMAGE"]}
    if aspect:
        config["imageConfig"] = {"aspectRatio": aspect}
    if size:  # "1K" | "2K" | "4K" (Nano Banana Pro); empty keeps the model default
        config.setdefault("imageConfig", {})["imageSize"] = size
    body = {"contents": [{"role": "user", "parts": parts}], "generationConfig": config}
    req = urllib.request.Request(GEMINI_URL.format(model=model), data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json", "x-goog-api-key": key}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            out = json.load(resp)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Gemini {e.code}: {e.read().decode(errors='replace')[:400]}") from None
    for cand in out.get("candidates") or []:
        for part in (cand.get("content") or {}).get("parts") or []:
            blob = part.get("inlineData") or part.get("inline_data")
            if blob and blob.get("data"):
                return base64.b64decode(blob["data"])
    reason = [c.get("finishReason") for c in out.get("candidates") or []] or out.get("promptFeedback")
    raise RuntimeError(f"Gemini returned no image ({reason})")


def _image_ref(path):
    from PIL import Image
    with Image.open(path) as im:
        w, h = im.size
        channels = "rgba" if im.mode in ("RGBA", "LA") else "rgb"
    return {"path": os.path.abspath(path), "size": [w, h], "channels": channels, "depth": "u8", "space": "srgb"}


def nano_banana(args):
    import io
    from PIL import Image
    out = (args.get("out") or "").strip()
    prompt = (args.get("prompt") or "").strip()
    if not out:
        raise ValueError("set `out`, e.g. renders/pebbles/hero.png")
    if os.path.exists(out):  # never overwrite, never pay twice
        return {"image": _image_ref(out), "generated": False, "note": "exists, no call made"}
    if not args.get("enabled"):
        return {"image": None, "generated": False, "note": "off: set enabled to make the paid call"}
    if not prompt:
        raise ValueError("empty prompt")
    refs = args.get("references") or []
    if isinstance(refs, str):
        refs = [r.strip() for r in refs.replace(",", " ").split() if r.strip()]
    missing = [r for r in refs if not os.path.exists(r)]
    if missing:
        raise FileNotFoundError(f"reference images not found: {missing}")
    key = _google_key()
    if not key:
        raise RuntimeError("no Google key: set GOOGLE_API_KEY (or GEMINI_API_KEY), or put GOOGLE_API_KEY=… in the shared commons/.env")
    model = args.get("model") or DEFAULT_MODEL
    data = _gemini_image(model, key, prompt, refs, args.get("aspect") or "", float(args.get("timeout") or 180),
                         str(args.get("size") or "").strip().upper())
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    img = Image.open(io.BytesIO(data))
    img.convert("RGBA" if img.mode in ("RGBA", "LA", "P") else "RGB").save(out)
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    log = json.load(open(LOG)) if os.path.exists(LOG) else []
    log.append({"file": out, "model": model, "prompt": prompt, "references": refs,
                "by": args.get("by") or None, "at": time.strftime("%Y-%m-%dT%H:%M:%S%z")})
    with open(LOG, "w") as fh:
        json.dump(log, fh, indent=1, ensure_ascii=False)
    return {"image": _image_ref(out), "generated": True, "model": model}


STAGES = {"nano_banana": nano_banana}

from video_stages import STAGES as _VIDEO_STAGES  # noqa: E402  fal_video, video_grain, video_contact_sheet

STAGES.update(_VIDEO_STAGES)

from still_stages import STAGES as _STILL_STAGES  # noqa: E402  still_load … still_contact_sheet (kitchen print, 25 Nov 2026)

STAGES.update(_STILL_STAGES)

from print_stages import STAGES as _PRINT_STAGES  # noqa: E402  image_export_tiff, image_upscale_topaz, image_film_grain (26 Nov 2026)

STAGES.update(_PRINT_STAGES)

from pdf_stages import STAGES as _PDF_STAGES  # noqa: E402  pdf_page_render (general; the launch film stages moved to their own project, 21 Dec 2026)

STAGES.update(_PDF_STAGES)
