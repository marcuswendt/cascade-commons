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


def pebble_form(args):
    """A seeded, shaded pebble silhouette on paper: the procedural form for nano_banana to dress.
    Superellipse outline with low-frequency radial noise, lit from the top left, soft contact shadow."""
    import numpy as np
    from PIL import Image, ImageFilter
    size = int(args.get("size") or 1024)
    seed = int(args.get("seed") or 0)
    out = args.get("out") or f"renders/pebbles/form-{seed}.png"
    rng = np.random.default_rng(seed)
    aspect = float(args.get("aspect") or 0.72)
    rough = float(args.get("rough") or 0.06)
    k = 2.0 + 1.5 * float(args.get("squareness") if args.get("squareness") is not None else 0.4)
    yy, xx = (np.mgrid[0:size, 0:size] + 0.5) / size * 2 - 1
    ang = np.arctan2(yy, xx)
    wobble = np.zeros_like(ang)
    for f in range(2, 6):  # low-frequency outline noise, seeded
        wobble += rng.normal(0, rough / f) * np.cos(f * ang + rng.uniform(0, 2 * np.pi))
    rot = rng.uniform(-0.5, 0.5)
    xr, yr = xx * np.cos(rot) + yy * np.sin(rot), -xx * np.sin(rot) + yy * np.cos(rot)
    rx, ry = 0.62, 0.62 * aspect
    d = (np.abs(xr / rx) ** k + np.abs(yr / ry) ** k) ** (1 / k) - wobble  # <1 inside
    inside = d < 1
    h = np.sqrt(np.clip(1 - np.minimum(d, 1) ** 2, 0, 1))  # dome height
    gy, gx = np.gradient(h)
    n = np.stack([-gx * size * 0.35, -gy * size * 0.35, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    light = np.array([-0.5, -0.6, 0.62]); light /= np.linalg.norm(light)
    shade = np.clip((n @ light) * 0.75 + 0.25, 0, 1)
    paper = np.array([245, 241, 234], float)
    shadow = Image.fromarray((inside * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(size * 0.03))
    s = np.roll(np.roll(np.asarray(shadow, float) / 255, int(size * 0.025), 0), int(size * 0.02), 1)
    img = paper * (1 - 0.28 * s)[..., None]
    stone = (70 + 150 * shade)[..., None] * np.array([1.0, 0.98, 0.95])
    img = np.where(inside[..., None], stone, img)
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(out)
    return {"image": _image_ref(out)}


def _fetch(url, path):
    import urllib.request
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "cascade-commons"})
    with urllib.request.urlopen(req, timeout=60) as r, open(path, "wb") as fh:
        fh.write(r.read())
    return path


def _font(sources, size):
    from PIL import ImageFont
    last = None
    for url, path in sources:
        try:
            return ImageFont.truetype(_fetch(url, path), size)
        except Exception as e:  # try the next source
            last = e
    raise RuntimeError(f"no font loaded: {last}")


def _plot(mask, rnd, s):
    """The staging site's #plot SVG filter plus its 2.2/1.0 px scanline mask, at scale s (PIL only).
    shaky = mesh warp, wet = dilate, frayed = pixel spread, bite = thresholded paper noise."""
    from PIL import Image, ImageChops, ImageDraw, ImageFilter
    w, h = mask.size
    cell, amp = 24 * s, 1.6 * s
    nx, ny = w // cell + 2, h // cell + 2
    off = [[(rnd.uniform(-amp, amp), rnd.uniform(-amp, amp)) for _ in range(nx)] for _ in range(ny)]
    mesh = []
    for j in range(ny - 1):
        for i in range(nx - 1):
            x0, y0, x1, y1 = i * cell, j * cell, (i + 1) * cell, (j + 1) * cell
            p = lambda a, b, x, y: (x + off[b][a][0], y + off[b][a][1])
            quad = (*p(i, j, x0, y0), *p(i, j + 1, x0, y1), *p(i + 1, j + 1, x1, y1), *p(i + 1, j, x1, y0))
            mesh.append(((x0, y0, x1, y1), quad))
    m = mask.transform((w, h), Image.MESH, mesh, Image.BILINEAR)  # shaky
    m = m.filter(ImageFilter.MaxFilter(2 * s + 1))  # wet
    m = m.effect_spread(max(1, round(1.2 * s)))  # frayed
    noise = Image.effect_noise((w // (2 * s) + 1, h // (2 * s) + 1), 64).resize((w, h), Image.BILINEAR).filter(ImageFilter.GaussianBlur(s))
    bite = noise.point(lambda v: max(0, min(255, (v - 172) * 10)))
    m = ImageChops.subtract(m, bite)
    lines = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(lines)
    y = 0.0
    while y < h:
        d.rectangle((0, round(y), w, round(y + 2.2 * s) - 1), fill=255)
        y += 3.2 * s
    return ImageChops.multiply(m, lines)


def nc_header(args):
    """New Conditions website header mock (5 Nov review): bigger centred wordmark, Human First as a
    plotted second line, intro plotted, then the small lines. variant 'hand' uses the handwritten face
    (heavier) for every secondary line; 'plain' drops it."""
    import random
    from PIL import Image, ImageDraw
    variant = (args.get("variant") or "hand").strip()
    s = int(args.get("scale") or 2)
    out = args.get("out") or f"renders/nc-header/header-{variant}.png"
    cache = "renders/nc-header/_assets"
    site = "https://419-new-conditions-website.vercel.app"
    display = [("https://new-conditions.io/fonts/HelveticaNowDisplay-Md.otf", f"{cache}/display.otf"),
               (f"{site}/_next/static/media/helvetica_now_display_medium-s.p.0gx8nkcpuau5p.woff2", f"{cache}/display.woff2")]
    hand = [("https://raw.githubusercontent.com/google/fonts/main/apache/reeniebeanie/ReenieBeanie.ttf", f"{cache}/hand.ttf"),
            ("https://raw.githubusercontent.com/google/fonts/main/ofl/reeniebeanie/ReenieBeanie.ttf", f"{cache}/hand-ofl.ttf"),
            (f"{site}/_next/static/media/reenie_beanie_regular-s.p.3v86p-n-2uad-.woff2", f"{cache}/hand.woff2")]
    W, H = 1440, int(args.get("height") or 560)
    ink, paper_c, grey = (23, 21, 19), (239, 236, 227), (107, 102, 94)
    cx = W * s // 2
    rnd = random.Random(int(args.get("seed") or 1))

    # plotted layer: Human First + intro
    plot = Image.new("L", (W * s, H * s), 0)
    d = ImageDraw.Draw(plot)
    logo_w, logo_y = 880, 48
    logo_h = round(logo_w * 328 / 2816)
    y = logo_y + logo_h + 30
    d.text((cx, y * s), "Human First", font=_font(display, 76 * s), fill=255, anchor="mt")
    y += 76 + 34
    intro = _font(display, 28 * s)
    for line in ("Conversations about what stays human", "while everything around us changes."):
        d.text((cx, y * s), line, font=intro, fill=255, anchor="mt")
        y += 34
    m = _plot(plot, rnd, s)
    canvas = Image.new("RGB", (W * s, H * s), paper_c)
    canvas.paste(Image.new("RGB", canvas.size, ink), (0, 0), m)

    # the wordmark as shipped (alpha mask), centred and larger
    # The staging site's hashed asset URL changes on each deploy (404 by 9 Nov), so prefer the
    # wordmark commons already keeps for plotter-social; fetch only when neither copy exists.
    local_mark = "renders/plotter-social/_assets/wordmark.webp"
    mark_path = local_mark if os.path.exists(local_mark) and os.path.getsize(local_mark) > 1000 else _fetch(f"{site}/_next/static/media/new-conditions-wordmark.2o44vphrga3uu.webp", f"{cache}/wordmark.webp")
    mark = Image.open(mark_path).convert("RGBA")
    a = mark.getchannel("A").resize((logo_w * s, logo_h * s), Image.LANCZOS)
    canvas.paste(Image.new("RGB", a.size, ink), (cx - logo_w * s // 2, logo_y * s), a)
    d = ImageDraw.Draw(canvas)
    y += 26
    contents = "8 pieces   4 essays   1 editorial   1 conversation   1 project   1 research piece   2 to listen to"
    if variant == "hand":
        f = _font(hand, 34 * s)
        for line in ("Volume 01", "by FIELD.IO"):
            d.text((cx, y * s), line, font=f, fill=ink, anchor="mt", stroke_width=s, stroke_fill=ink)
            y += 34
        y += 22
        d.text((cx, y * s), contents, font=_font(hand, 28 * s), fill=ink, anchor="mt", stroke_width=s, stroke_fill=ink)
    else:
        f = _font(display, 15 * s)
        for line in ("Volume 01", "by FIELD.IO ↗"):
            d.text((cx, y * s), line, font=f, fill=ink, anchor="mt")
            y += 20
        y += 22
        d.text((cx, y * s), contents.replace("   ", "  ·  "), font=_font(display, 14 * s), fill=grey, anchor="mt")
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    canvas.save(out)
    return {"image": _image_ref(out)}


STAGES = {"nano_banana": nano_banana, "pebble_form": pebble_form, "nc_header": nc_header}

from video_stages import STAGES as _VIDEO_STAGES  # noqa: E402  fal_video, video_grain, video_contact_sheet

STAGES.update(_VIDEO_STAGES)

from view_stages import STAGES as _VIEW_STAGES  # noqa: E402  vikos_views_spec, vikos_view_guide, views_contact_sheet, video_scale

STAGES.update(_VIEW_STAGES)

from still_stages import STAGES as _STILL_STAGES  # noqa: E402  still_load … still_contact_sheet (kitchen print, 25 Nov 2026)

STAGES.update(_STILL_STAGES)

from print_stages import STAGES as _PRINT_STAGES  # noqa: E402  image_export_tiff, image_upscale_topaz, image_film_grain (26 Nov 2026)

STAGES.update(_PRINT_STAGES)

from year_stream_stages import STAGES as _YEAR_STAGES  # noqa: E402  obs_year_colours … margin_label (launch film scene 2, 7 Dec 2026)

STAGES.update(_YEAR_STAGES)

from film_stages import STAGES as _FILM_STAGES  # noqa: E402  film_moments … perimeter_frame (launch film skeleton, 9 Dec 2026)

STAGES.update(_FILM_STAGES)

from study_grainsky import STAGES as _SG_STAGES  # noqa: E402  grain_sky (launch film study timelapse, 9 Dec 2026)
from study_timelapse import STAGES as _STL_STAGES  # noqa: E402  timelapse_plan, centred_fact

STAGES.update(_SG_STAGES)
STAGES.update(_STL_STAGES)
from study_stripes import STAGES as _SST_STAGES  # noqa: E402  time_slices, stripe_scroll, stripes_readout (launch film study stripes, 9 Dec 2026)

STAGES.update(_SST_STAGES)
from study_sort import STAGES as _SSO_STAGES  # noqa: E402  stripe_sort_orders, stripe_reorder, sort_readout (launch film study sort, 9 Dec 2026)

STAGES.update(_SSO_STAGES)
from study_cloud import STAGES as _SCL_STAGES  # noqa: E402  point_chart, cloud_plan (launch film study cloud, 9 Dec 2026)

STAGES.update(_SCL_STAGES)
from study_sky import STAGES as _SSK_STAGES  # noqa: E402  sky_bands, sky_wall (launch film study sky, 9 Dec 2026)

STAGES.update(_SSK_STAGES)
from study_table import STAGES as _STB_STAGES  # noqa: E402  type_table_sheet, table_scroll (launch film study table, 9 Dec 2026)

STAGES.update(_STB_STAGES)
from study_calendar import STAGES as _SCA_STAGES  # noqa: E402  calendar_grid, calendar_plan (launch film study calendar, 9 Dec 2026)

STAGES.update(_SCA_STAGES)
from study_clock import STAGES as _SCK_STAGES  # noqa: E402  clock_plan, clock_frame (launch film study clock, 9 Dec 2026)

STAGES.update(_SCK_STAGES)
from study_map import STAGES as _SMP_STAGES  # noqa: E402  route_plot, map_plan (launch film study map, 9 Dec 2026)

STAGES.update(_SMP_STAGES)

from sequence_conform import STAGES as _SQC_STAGES  # noqa: E402  sequence_conform (general: stills + clips on one timeline, 9 Dec 2026)
from sequence_timelapse import STAGES as _SQT_STAGES  # noqa: E402  sequence_timelapse_plan, sequence_timelapse_type (launch film sequence)

STAGES.update(_SQC_STAGES)
STAGES.update(_SQT_STAGES)

from sequence_book import STAGES as _SQB_STAGES  # noqa: E402  sequence_book_look, sequence_book_type, pdf_page_render, image_sample_ink (book look, 9 Dec 2026)

STAGES.update(_SQB_STAGES)
