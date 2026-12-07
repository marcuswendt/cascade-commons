"""Year stream stages (launch film scene 2, "The year passes", 7 Dec 2026).

A year of Observatory moments as one continuous stream of light. Every moment gives its own colour: the
vertical colour profile of its photos (the mean colour of each row band, so no picture survives, only the
fall of light from top to bottom). The stream's pace follows how many moments each month holds.

  obs_year_colours   moments list + small previews -> per-moment OKLab row profiles (json)
  year_colour_grade  amplify and calm the profiles toward the Winter Skies colour space; fill photo-less moments
  year_pace          month counts -> stream layout and a smooth camera path, one sample per frame (json)
  year_stream_frame  one frame of the stream: a soft far field, a near ribbon of light, photon specks that streak with speed
  margin_label       a small quiet line of text in a frame margin, cross-fading between values
"""
from __future__ import annotations

import concurrent.futures as cf
import json
import os
import subprocess

import numpy as np

MONTHS = ["Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"]
MONTH_NAMES = ["December", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November"]


# ------------------------------------------------------------------ colour helpers (OKLab, numpy)
def _srgb_to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _lin_to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def _lin_to_oklab(rgb):
    M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
    M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])
    lms = np.cbrt(np.maximum(rgb @ M1.T, 0))
    return lms @ M2.T


def _oklab_to_lin(lab):
    M2i = np.array([[1.0, 0.3963377774, 0.2158037573], [1.0, -0.1055613458, -0.0638541728], [1.0, -0.0894841775, -1.2914855480]])
    M1i = np.array([[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965], [-0.0041960863, -0.7034186147, 1.7076147010]])
    lms = (lab @ M2i.T) ** 3
    return lms @ M1i.T


def _smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def _read_json(path, _cache={}):
    """Parsed json, kept per (path, mtime) for the life of the warm worker."""
    key = (path, os.path.getmtime(path))
    if key not in _cache:
        _cache.clear() if len(_cache) > 8 else None
        with open(path) as f:
            _cache[key] = json.load(f)
    return _cache[key]


# ------------------------------------------------------------------ obs_year_colours
def _month_index(instant):
    """Dec 2025 = 0 … Nov 2026 = 11, by month of year (a stray older capture lands in its own month)."""
    m = int(instant[5:7])
    return 0 if m == 12 else m


def _profile_of(paths, rows):
    """Mean linear colour of each of `rows` horizontal bands across a moment's photos, as OKLab."""
    from PIL import Image, ImageOps
    acc, n = np.zeros((rows, 3)), 0
    for p in paths:
        try:
            with Image.open(p) as im:
                im = ImageOps.exif_transpose(im).convert("RGB").resize((48, rows), Image.BOX)
        except Exception:
            continue
        lin = _srgb_to_lin(np.asarray(im, np.float64) / 255.0)
        acc += lin.mean(axis=1)
        n += 1
    if not n:
        return None
    return _lin_to_oklab(acc / n).round(5).tolist()


def obs_year_colours(args):
    out = args.get("out") or "renders/launch-scene2/moments.json"
    thumbs = args.get("thumbs") or "renders/launch-scene2/thumbs"
    rows, width = int(args.get("rows", 24)), int(args.get("width", 320))
    if os.path.exists(out) and not args.get("refresh"):
        d = _read_json(out)
        return {"json": out, "count": len(d["moments"]), "withColour": sum(1 for m in d["moments"] if m["profile"])}
    r = subprocess.run(["observatory", "moments", "list", "--limit", "5000", "--json"], capture_output=True, text=True, check=True, stdin=subprocess.DEVNULL)
    moments = json.loads(r.stdout)["data"]["moments"]
    os.makedirs(thumbs, exist_ok=True)

    def fetch(m):
        d = os.path.join(thumbs, m["id"])
        have = os.path.isdir(d) and any(f.lower().endswith((".jpg", ".jpeg", ".png")) for f in os.listdir(d))
        if not have and (m.get("photoCount") or m.get("videoCount")):
            kind = "photo" if m.get("photoCount") else "video"
            subprocess.run(["observatory", "captures", "download", m["id"], "--moment", "--previews", "--width", str(width),
                            "--kind", kind, "--out", d], capture_output=True, text=True, stdin=subprocess.DEVNULL)
        files = [os.path.join(d, f) for f in sorted(os.listdir(d))] if os.path.isdir(d) else []
        files = [f for f in files if f.lower().endswith((".jpg", ".jpeg", ".png"))]
        return {"id": m["id"], "instant": m["instant"], "month": _month_index(m["instant"]),
                "photos": len(files), "profile": _profile_of(files, rows)}

    with cf.ThreadPoolExecutor(8) as ex:
        rec = list(ex.map(fetch, moments))
    rec.sort(key=lambda m: (m["month"], m["instant"]))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w") as f:
        json.dump({"rows": rows, "moments": rec}, f)
    return {"json": out, "count": len(rec), "withColour": sum(1 for m in rec if m["profile"])}


# ------------------------------------------------------------------ year_colour_grade
def year_colour_grade(args):
    """Amplify each profile's chroma under a soft ceiling, lift lightness into a range with a deep but never black base,
    pull the year's mean hue part-way to a cool-neutral anchor. Moments without a photo take their neighbours' light, paled."""
    src, out = args["json"], args.get("out") or "renders/launch-scene2/moments-graded.json"
    d = _read_json(src)
    ms = d["moments"]
    gain, cmax = float(args.get("gain", 1.6)), float(args.get("chromaCeiling", 0.11))
    lo, hi = float(args.get("lightLow", 0.3)), float(args.get("lightHigh", 0.93))
    balance, ah, ac = float(args.get("balance", 0.3)), np.radians(float(args.get("anchorHue", 250))), float(args.get("anchorChroma", 0.01))
    known = [i for i, m in enumerate(ms) if m["profile"]]
    P = {i: np.array(ms[i]["profile"]) for i in known}
    if args.get("sortByLight", True):  # each moment's own bands, re-ordered brightest first: a fall of light, no horizon left
        P = {i: p[np.argsort(-p[:, 0], kind="stable")] for i, p in P.items()}
    mean_ab = np.mean([P[i][:, 1:].mean(0) for i in known], axis=0)
    shift = balance * (np.array([ac * np.cos(ah), ac * np.sin(ah)]) - mean_ab)
    graded = []
    for i, m in enumerate(ms):
        if m["profile"]:
            lab, filled = P[i].copy(), False
        else:  # no photo: the light of the moments either side, paled toward white
            prev = max([k for k in known if k < i], default=None)
            nxt = min([k for k in known if k > i], default=None)
            parts = [P[k] for k in (prev, nxt) if k is not None]
            lab = np.mean(parts, axis=0)
            lab[:, 0] = lab[:, 0] * 0.6 + 0.4 * 0.9
            lab[:, 1:] *= 0.35
            filled = True
        ab = lab[:, 1:] + shift
        c = np.hypot(ab[:, 0], ab[:, 1])
        c2 = cmax * np.tanh(gain * c / cmax)
        ab *= (c2 / np.maximum(c, 1e-6))[:, None]
        L = lo + (hi - lo) * np.clip(lab[:, 0], 0, 1) ** 0.85
        g = np.concatenate([L[:, None], ab], axis=1)
        graded.append({**{k: m[k] for k in ("id", "instant", "month")}, "filled": filled, "profile": g.round(5).tolist()})
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w") as f:
        json.dump({"rows": d["rows"], "moments": graded}, f)
    return {"json": out, "filled": sum(1 for g in graded if g["filled"])}


# ------------------------------------------------------------------ year_pace
def year_pace(args):
    """Each month gets the same screen time; a moment's width in the stream shrinks with its month's count
    (width = k / count^exponent), so a busy month both crowds and rushes. The camera path through the month
    boundaries is a monotone cubic, so the speed eases from month to month instead of jumping."""
    from scipy.interpolate import PchipInterpolator
    src, out = args["json"], args.get("out") or "renders/launch-scene2/pace.json"
    ms = _read_json(src)["moments"]
    dur, fps = float(args.get("seconds", 60)), float(args.get("fps", 30))
    expo, peak = float(args.get("widthExponent", 0.45)), float(args.get("peakSpeed", 0.4))
    counts = np.bincount([m["month"] for m in ms], minlength=12).astype(float)
    T = dur / 12
    # k so the busiest month crosses `peak` frame widths per second
    k = peak * T / (counts.max() ** (1 - expo))
    widths = np.array([k / counts[m["month"]] ** expo for m in ms])
    edges = np.concatenate([[0], np.cumsum(widths)])
    centres = (edges[:-1] + edges[1:]) / 2
    total = float(edges[-1])
    bounds = [float(edges[np.searchsorted([m["month"] for m in ms], mo)]) for mo in range(12)] + [total]
    # the stream is a loop (Nov runs into Dec), so the path continues one month either side for smooth ends
    tk = np.arange(-1, 14) * T
    xk = np.concatenate([[bounds[0] - (bounds[12] - bounds[11])], bounds, [total + bounds[1] - bounds[0]]])
    path = PchipInterpolator(tk, xk)
    n = int(round(dur * fps))
    t = np.arange(n) / fps
    X, V = path(t), path.derivative()(t)
    with open(out, "w") as f:
        json.dump({"seconds": dur, "fps": fps, "frames": n, "total": total, "centres": centres.round(6).tolist(),
                   "widths": widths.round(6).tolist(), "monthBounds": bounds, "counts": counts.tolist(),
                   "x": X.round(6).tolist(), "speed": V.round(6).tolist()}, f)
    spd = {MONTHS[m]: round(float(V[int((m + 0.5) * T * fps)]), 3) for m in range(12)}
    return {"json": out, "frames": n, "total": round(total, 3), "speedMidMonth": spd}


# ------------------------------------------------------------------ year_stream_frame
def _vnoise1(x, seed):
    """Smooth 1D value noise in [-1, 1]."""
    i = np.floor(x).astype(np.int64)
    f = x - i
    h = lambda k: (np.sin((k * 127.1 + seed * 311.7)) * 43758.5453) % 1.0
    u = f * f * (3 - 2 * f)
    return (h(i) * (1 - u) + h(i + 1) * u) * 2 - 1


def _column_profiles(s, centres, widths, prof, total, soft):
    """Per screen column at stream position s, the Gaussian blend of nearby moments' profiles (the stream loops)."""
    d = (s[:, None] - centres[None, :] + total / 2) % total - total / 2
    w = np.exp(-0.5 * (d / (soft * widths[None, :])) ** 2) + 1e-12
    w /= w.sum(1, keepdims=True)
    return np.einsum("cm,mrk->crk", w, prof)  # (cols, rows, 3)


def _fill(cols, ys, rows):
    """Sample per-column profiles at fractional row positions ys (H, C) in 0..1 -> (H, C, 3)."""
    r = np.clip(ys, 0, 1) * (rows - 1)
    i0 = np.floor(r).astype(int)
    i1 = np.minimum(i0 + 1, rows - 1)
    f = (r - i0)[..., None]
    C = np.arange(cols.shape[0])[None, :]
    return cols[C, i0] * (1 - f) + cols[C, i1] * f


_TILES = {}


def _speck_tile(h, w, seed, density):
    key = (h, w, seed, density)
    if key not in _TILES:
        rng = np.random.default_rng(seed)
        t = np.zeros((h, w), np.float32)
        n = int(h * w * density)
        t[rng.integers(0, h, n), rng.integers(0, w, n)] = rng.uniform(0.3, 1.0, n).astype(np.float32)
        _TILES.clear()
        _TILES[key] = t
    return _TILES[key]


def _box_x(a, n):
    """Horizontal box blur of width n (>=1) with wrap, via cumulative sums."""
    n = max(1, int(n))
    if n == 1:
        return a
    p = np.concatenate([a[:, -n:], a], axis=1)
    c = np.cumsum(p, axis=1, dtype=np.float64)
    return ((c[:, n:] - c[:, :-n]) / n).astype(np.float32)


def year_stream_frame(args):
    from PIL import Image
    from scipy.ndimage import gaussian_filter
    pace, moments = _read_json(args["pace"]), _read_json(args["json"])
    W, H = int(args.get("width", 1920)), int(args.get("height", 1080))
    frame = int(args.get("frame", 1)) - 1
    frame = max(0, min(frame, pace["frames"] - 1))
    rows = moments["rows"]
    prof = np.array([m["profile"] for m in moments["moments"]])  # (N, rows, 3) OKLab
    centres, widths, total = np.array(pace["centres"]), np.array(pace["widths"]), pace["total"]
    X, V = pace["x"][frame], pace["speed"][frame]
    t = frame / pace["fps"]
    seed = int(args.get("seed", 7))
    w, h = int(args.get("workWidth", 480)), int(args.get("workWidth", 480)) * H // W
    u = (np.arange(w) + 0.5) / w - 0.5          # -0.5..0.5 frame widths
    y = (np.arange(h) + 0.5) / h                 # 0..1 top to bottom
    aspect = W / H

    shear = float(args.get("shear", 0.22))

    def layer(sp, soft):
        """Per-pixel blended profile lookup at stream positions sp (h, w): columns on a fine grid, linear between them."""
        lo_, hi_ = float(sp.min()) - 0.01, float(sp.max()) + 0.01
        n = max(8, int((hi_ - lo_) * w) + 2)
        grid = np.linspace(lo_, hi_, n)
        cols = _column_profiles(grid % total, centres, widths, prof, total, soft)
        return cols, (sp - lo_) / (hi_ - lo_) * (n - 1)

    def sample(cols, ci, ys):
        c0 = np.clip(np.floor(ci).astype(int), 0, cols.shape[0] - 2)
        f = (ci - c0)[..., None]
        r = np.clip(ys, 0, 1) * (rows - 1)
        r0 = np.clip(np.floor(r).astype(int), 0, rows - 2)
        g = (r - r0)[..., None]
        v = lambda c, rr: cols[c, rr]
        top = v(c0, r0) * (1 - f) + v(c0 + 1, r0) * f
        bot = v(c0, r0 + 1) * (1 - f) + v(c0 + 1, r0 + 1) * f
        return top * (1 - g) + bot * g

    U, Y = u[None, :] + 0 * y[:, None], y[:, None] + 0 * u[None, :]
    # far field: the same stream seen deeper, slower and softer, darker and calmer. Pale above, the deep base below (never black)
    par = float(args.get("parallax", 0.55))
    sf = X * par + U * 1.4 + shear * 0.6 * (0.5 - Y)
    fcols, fci = layer(sf, float(args.get("farSoft", 2.2)))
    far = sample(fcols, fci, Y + 0.05 * _vnoise1(sf * 1.3 + Y * 0.7 + t * 0.03, seed + 3))
    far[..., 0] = far[..., 0] * float(args.get("farLight", 0.72)) + 0.06
    far[..., 1:] *= 0.9

    # near: the stream itself on a slant, like high cirrus streaming across the sky. Each moment's bands, brightest first,
    # run from the ribbon's core out to its edges, so the stream glows at its centre with the moment's own light
    sp = X + U + shear * (0.5 - Y)
    ncols, nci = layer(sp, float(args.get("soft", 0.7)))
    yc = 0.5 + 0.07 * _vnoise1(sp * 1.1, seed) + 0.03 * _vnoise1(sp * 3.1 + 5, seed + 1)
    half = float(args.get("ribbon", 0.3)) * (1 + 0.18 * _vnoise1(sp * 0.9 + 11, seed + 2))
    yy = (Y - yc) / half                                          # -1..1 across the ribbon
    near = sample(ncols, nci, np.abs(yy) + 0.05 * _vnoise1(sp * 2.0 + Y * 2.5, seed + 4))
    feather = float(args.get("feather", 0.55))
    a = 1 - _smoothstep(1 - feather, 1 + feather, np.abs(yy))
    lab = far * (1 - a[..., None]) + near * a[..., None]
    # a soft light along the ribbon's core, as if light gathers where the stream is thickest
    lab[..., 0] += np.exp(-0.5 * (yy / 0.55) ** 2) * float(args.get("glow", 0.05))

    # diffuse at work res, then up to full size
    lab = np.stack([gaussian_filter(lab[..., k], (float(args.get("diffuse", 3.5)), 1.2 + 6 * abs(V)), mode="nearest") for k in range(3)], -1)
    rgb = _lin_to_srgb(_oklab_to_lin(lab))
    img = np.asarray(Image.fromarray((rgb * 255 + 0.5).astype(np.uint8)).resize((W, H), Image.BICUBIC), np.float32) / 255

    # photons: specks fixed in the stream (they travel with it, so nothing flickers), drawn out into streaks by the speed
    dens = float(args.get("specks", 0.006))
    if dens > 0:
        tw = W * 2
        tile = _speck_tile(H, tw, seed, dens)
        off = X * W
        i0 = int(np.floor(off))
        fr = off - i0
        idx = (np.arange(W) + i0) % tw
        sp = tile[:, idx] * (1 - fr) + tile[:, (idx + 1) % tw] * fr
        streak = 1 + abs(V) * W / pace["fps"] * float(args.get("streak", 4.0))
        sp = _box_x(sp, streak) * streak ** 0.6
        sp = gaussian_filter(sp, 0.9) * 5.0   # a soft dot about 2 px across, peak near 1
        band = 0.35 + 0.65 * np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((W, H), Image.BILINEAR), np.float32)[..., None] / 255
        lift = np.clip(sp, 0, 1)[..., None] * band * float(args.get("speckLight", 0.55))
        img = img + (1 - img) * lift
    # a fine dither so the gradients never band on the projector
    rng = np.random.default_rng(seed * 100003 + frame)
    img = img + (rng.random((H, W, 1), dtype=np.float32) - 0.5) / 255
    out = args.get("out") or f"renders/launch-scene2/_work/stream.{frame + 1:04d}.png"
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)).save(out, compress_level=1)
    return {"image": _ref(out, W, H), "x": X, "speed": V, "time": t}


def _ref(path, w, h):
    return {"path": os.path.relpath(path), "size": [w, h], "channels": "rgb", "depth": "u8", "space": "srgb"}


# ------------------------------------------------------------------ margin_label
def year_month_label(args):
    """The month under the frame's centre and its opacity, easing across each month boundary."""
    pace = _read_json(args["pace"])
    frame = max(0, min(int(args.get("frame", 1)) - 1, pace["frames"] - 1))
    t = frame / pace["fps"]
    T = pace["seconds"] / 12
    m = int(t // T) % 12
    ease = float(args.get("fade", 0.9))
    into, left = t - m * T, (m + 1) * T - t
    alpha = float(min(_smoothstep(0, ease, into), _smoothstep(0, ease, left)))
    year = "2025" if m == 0 else "2026"
    return {"text": f"{MONTH_NAMES[m]} {year}", "alpha": alpha, "month": m}


def margin_label(args):
    from PIL import Image, ImageDraw, ImageFont
    src = args["image"]["path"]
    im = Image.open(src).convert("RGB")
    W, H = im.size
    text, alpha = str(args.get("text", "")), float(args.get("alpha", 1))
    out = args.get("out") or os.path.join(os.path.dirname(src), "label." + os.path.basename(src).split(".", 1)[1])
    if text and alpha > 0.003:
        size = max(8, round(H * float(args.get("size", 0.017))))
        font = ImageFont.truetype(args.get("font") or "assets/void-opener/HelveticaNowDisplayMedium.otf", size)
        track = float(args.get("tracking", 0.12)) * size
        layer = Image.new("L", (W, H), 0)
        d = ImageDraw.Draw(layer)
        x, yb = round(W * float(args.get("x", 0.045))), round(H * (1 - float(args.get("y", 0.06))))
        for ch in text.upper() if args.get("upper", True) else text:
            d.text((x, yb), ch, font=font, fill=255, anchor="ls")
            x += font.getlength(ch) + track
        col = np.array([float(v) for v in str(args.get("colour", "0.95,0.95,0.93")).split(",")], np.float32)
        a = np.asarray(layer, np.float32)[..., None] / 255 * alpha * float(args.get("opacity", 0.6))
        px = np.asarray(im, np.float32) / 255
        px = px * (1 - a) + col * a
        im = Image.fromarray((np.clip(px, 0, 1) * 255 + 0.5).astype(np.uint8))
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    im.save(out, compress_level=1)
    return {"image": _ref(out, W, H)}


STAGES = {"obs_year_colours": obs_year_colours, "year_colour_grade": year_colour_grade, "year_pace": year_pace,
          "year_stream_frame": year_stream_frame, "year_month_label": year_month_label, "margin_label": margin_label}
