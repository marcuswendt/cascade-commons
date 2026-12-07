"""Year stream stages (launch film scene 2, "The year passes", 7 Dec 2026).

A year of Observatory moments as one continuous stream of light. Every moment gives its own colour: the
vertical colour profile of its photos (the mean colour of each row band, so no picture survives, only the
fall of light from top to bottom). The stream's pace follows how many moments each month holds.

  obs_year_colours   moments list + small previews -> per-moment OKLab row profiles (json)
  year_colour_grade  grade the profiles into the bookmarked deep colour space; drop out-of-year captures; dim photo-less moments
  year_pace          month counts -> stream layout and a smooth camera path, one sample per frame (json)
  year_stream_frame  one frame of the stream: a soft far field and a near ribbon of light, each moment on its own slant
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
                "photos": len(files), "members": m.get("members", 1), "looking": m.get("lookingSeconds") or 0,
                "profile": _profile_of(files, rows)}

    with cf.ThreadPoolExecutor(8) as ex:
        rec = list(ex.map(fetch, moments))
    rec.sort(key=lambda m: (m["month"], m["instant"]))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w") as f:
        json.dump({"rows": rows, "moments": rec}, f)
    return {"json": out, "count": len(rec), "withColour": sum(1 for m in rec if m["profile"])}


# ------------------------------------------------------------------ year_colour_grade
def _hue_toward(h, target, k):
    """Rotate hue h (rad) toward target (rad) by share k along the shorter arc."""
    d = (target - h + np.pi) % (2 * np.pi) - np.pi
    return h + d * k


def _hour(instant):
    return int(instant[11:13]) + int(instant[14:16]) / 60


def year_colour_grade(args):
    """Grade every moment into the deep colour space of the Winter Skies bookmark (3 Dec 2026, `sky-fall`): one slow
    fall over each moment's own light rank, from a luminous top to a deep coloured base, never black. The top keeps the
    moment's own hues with chroma lifted (a floor, so no band stays grey); toward the base the hue turns along the shorter
    arc to the moment's base (plum for cool moments, magenta between, ember for warm ones), so lows never go olive or
    grey, and chroma swells through the middle so colour rises out of the base. Captures outside the year are dropped.
    Moments without a photo are a dim, low-chroma presence in the base. Each moment also gets its data for the drawing:
    slant (light contrast, leaning with the hour), weight (photos and looking time), lift (sun height from the hour)."""
    src, out = args["json"], args.get("out") or "renders/launch-scene2/moments-graded.json"
    d = _read_json(src)
    y0, y1 = args.get("since", "2025-12-01"), args.get("until", "2026-12-01")
    ms = [m for m in d["moments"] if y0 <= m["instant"] < y1]
    gain, cfloor, cmax = float(args.get("gain", 2.0)), float(args.get("chromaFloor", 0.03)), float(args.get("chromaCeiling", 0.15))
    lo, hi, fall = float(args.get("lightLow", 0.2)), float(args.get("lightHigh", 0.9)), float(args.get("curve", 1.4))
    cool, warm = np.radians(float(args.get("baseHue", 335))), np.radians(float(args.get("warmBaseHue", 38)))
    bc, swell = float(args.get("baseChroma", 0.075)), float(args.get("swell", 0.035))
    lean0, lean1 = float(args.get("leanFrom", 0.12)), float(args.get("leanTo", 0.68))
    looks = np.array([np.log1p((m.get("looking") or 0) + 4 * (m.get("photos") or 0)) for m in ms])
    lnorm = (looks - looks.min()) / max(1e-6, np.ptp(looks))
    tops = np.array([max(np.array(m["profile"])[:, 0]) if m["profile"] else np.nan for m in ms])
    tlo, thi = np.nanpercentile(tops, 5), np.nanpercentile(tops, 95)
    graded = []
    for i, m in enumerate(ms):
        hr = _hour(m["instant"])
        sun = float(np.clip(np.sin(np.pi * (hr - 5) / 15), -0.3, 1))     # a rough sun height from the hour
        if m["profile"]:
            lab = np.array(m["profile"])
            if args.get("sortByLight", True):  # brightest first: a fall of light, no horizon left
                lab = lab[np.argsort(-lab[:, 0], kind="stable")]
            L, ab = lab[:, 0], lab[:, 1:]
            contrast = float(np.ptp(L))
            t = np.clip((L.max() - L) / max(contrast, 0.08), 0, 1)        # 0 at the moment's brightest band, 1 at its darkest
            c = np.hypot(ab[:, 0], ab[:, 1])
            mean_ab = (ab * c[:, None]).sum(0) / max(c.sum(), 1e-6)
            mh = np.arctan2(mean_ab[1], mean_ab[0])
            h = np.where(c > 0.012, np.arctan2(ab[:, 1], ab[:, 0]), mh)    # grey bands take the moment's own mean hue
            warmth = float(np.clip((np.cos(mh - np.radians(70)) + 0.2) / 1.2, 0, 1)) * min(1, np.hypot(*mean_ab) / 0.02)
            base_h = _hue_toward(cool, warm, _smoothstep(0.25, 0.75, warmth))
            # the top: the moment's own light; darker moments keep a lower top
            top = lo + 0.25 + (hi - lo - 0.25) * float(np.clip((L.max() - tlo) / max(thi - tlo, 1e-3), 0, 1)) ** 0.7
            Lg = top - (top - lo) * t ** fall
            k = _smoothstep(lean0, lean1, t)
            hg = _hue_toward(h, base_h, k)
            # yellow-greens are held lower: at depth they read as olive, not light
            hcap = cmax * (1 - 0.4 * np.exp(-0.5 * (((h - np.radians(115) + np.pi) % (2 * np.pi) - np.pi) / np.radians(28)) ** 2))
            cown = np.minimum(hcap, cfloor + gain * c)
            cg = cown * (1 - k) + bc * k + swell * 4 * t * (1 - t)
            g = np.stack([Lg, cg * np.cos(hg), cg * np.sin(hg)], 1)
            # the angle from the data: steeper for a moment with more contrast in its light, leaning back through the day
            # (morning forward, evening back), a little more for warm light. Continuous, so neighbours never fold hard
            slant = 0.2 + 1.0 * min(contrast, 0.7) * float(np.clip((13 - hr) / 5, -1, 1)) + 0.15 * warmth
            filled = False
        else:  # no photo: a dim, low-chroma presence in the cool base
            r = np.linspace(0, 1, d["rows"])
            g = np.stack([lo + 0.1 - 0.08 * r, 0.03 * np.cos(cool) + 0 * r, 0.03 * np.sin(cool) + 0 * r], 1)
            slant, filled = 0.15, True
        graded.append({"id": m["id"], "instant": m["instant"], "month": m["month"], "filled": filled,
                       "slant": round(slant, 4), "weight": round(float(lnorm[i]), 4), "lift": round(sun, 4),
                       "profile": g.round(5).tolist()})
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w") as f:
        json.dump({"rows": d["rows"], "moments": graded}, f)
    return {"json": out, "count": len(graded), "filled": sum(1 for g in graded if g["filled"])}


# ------------------------------------------------------------------ year_pace
def year_pace(args):
    """Each month gets the same screen time and a stream length of k * count^(1 - exponent), so a busy month both
    crowds and rushes. Inside a month the moments sit by when they happened (blended with even spacing by `cluster`):
    a day with many moments becomes a dense knot, a quiet stretch opens out. A moment's width follows the room around it
    and its weight (photos, looking time). The camera path through the month boundaries is a monotone cubic."""
    from datetime import datetime
    from scipy.interpolate import PchipInterpolator
    src, out = args["json"], args.get("out") or "renders/launch-scene2/pace.json"
    ms = _read_json(src)["moments"]
    dur, fps = float(args.get("seconds", 60)), float(args.get("fps", 30))
    expo, peak = float(args.get("widthExponent", 0.45)), float(args.get("peakSpeed", 0.4))
    cluster = float(args.get("cluster", 0.6))
    counts = np.bincount([m["month"] for m in ms], minlength=12).astype(float)
    T = dur / 12
    k = peak * T / (counts.max() ** (1 - expo))
    mlen = np.array([k * max(c, 1) ** (1 - expo) for c in counts])
    bounds = np.concatenate([[0], np.cumsum(mlen)])
    total = float(bounds[-1])
    ts = lambda s: datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    centres, widths = np.zeros(len(ms)), np.zeros(len(ms))
    for mo in range(12):
        idx = [i for i, m in enumerate(ms) if m["month"] == mo]
        if not idx:
            continue
        n = len(idx)
        tt = np.array([ts(ms[i]["instant"]) for i in idx])
        tn = (tt - tt.min()) / max(np.ptp(tt), 1) if n > 1 else np.array([0.5])
        even = (np.arange(n) + 0.5) / n
        p = (1 - cluster) * even + cluster * (0.5 / n + tn * (1 - 1 / n))     # 0..1 within the month
        p = np.maximum.accumulate(p)
        gaps = np.diff(np.concatenate([[p[0] - 0.5 / n], p, [p[-1] + 0.5 / n]]))
        room = np.maximum((gaps[:-1] + gaps[1:]) / 2, 0.55 / n)
        wt = np.array([ms[i].get("weight", 0.5) for i in idx])
        centres[idx] = bounds[mo] + p * mlen[mo]
        widths[idx] = room * mlen[mo] * (0.6 + 0.9 * wt)
    tk = np.arange(-1, 14) * T
    xk = np.concatenate([[bounds[0] - mlen[11]], bounds, [total + mlen[0]]])
    path = PchipInterpolator(tk, xk)
    n = int(round(dur * fps))
    t = np.arange(n) / fps
    X, V = path(t), path.derivative()(t)
    with open(out, "w") as f:
        json.dump({"seconds": dur, "fps": fps, "frames": n, "total": total, "centres": centres.round(6).tolist(),
                   "widths": widths.round(6).tolist(), "slants": [m.get("slant", 0.22) for m in ms],
                   "lifts": [m.get("lift", 0) for m in ms], "weights": [m.get("weight", 0.5) for m in ms],
                   "monthBounds": bounds.tolist(), "counts": counts.tolist(), "x": X.round(6).tolist(), "speed": V.round(6).tolist()}, f)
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


def _with_chroma(lab):
    """OKLab (..., 3) -> (..., 4) with chroma carried alongside, so blends can keep it."""
    return np.concatenate([lab, np.hypot(lab[..., 1], lab[..., 2])[..., None]], -1)


def _restore_chroma(lab4):
    """Undo the grey of a blend: rescale (a, b) to the blended chroma. Mixing two hues keeps its colour, never mud."""
    c = np.hypot(lab4[..., 1], lab4[..., 2])
    s = lab4[..., 3] / np.maximum(c, 1e-5)
    s = np.minimum(s, 4.0)
    return np.stack([lab4[..., 0], lab4[..., 1] * s, lab4[..., 2] * s], -1)


def _gamut_map(lab, iters=10):
    """Reduce chroma at fixed lightness and hue until the colour is in sRGB (bisection), as the bookmark grade does."""
    lo, hi = np.zeros(lab.shape[:-1]), np.ones(lab.shape[:-1])
    ok = lambda s: np.all((_oklab_to_lin(np.stack([lab[..., 0], lab[..., 1] * s, lab[..., 2] * s], -1)) > -5e-4) &
                          (_oklab_to_lin(np.stack([lab[..., 0], lab[..., 1] * s, lab[..., 2] * s], -1)) < 1.0005), -1)
    full = ok(hi)
    for _ in range(iters):
        mid = (lo + hi) / 2
        good = ok(mid)
        lo, hi = np.where(good, mid, lo), np.where(good, hi, mid)
    s = np.where(full, 1.0, lo)
    return np.stack([lab[..., 0], lab[..., 1] * s, lab[..., 2] * s], -1)


def _column_profiles(s, centres, widths, prof, total, soft):
    """Per screen column at stream position s, the Gaussian blend of nearby moments' profiles (the stream loops)."""
    d = (s[:, None] - centres[None, :] + total / 2) % total - total / 2
    w = np.exp(-0.5 * (d / (soft * widths[None, :])) ** 2) + 1e-12
    w /= w.sum(1, keepdims=True)
    return np.einsum("cm,mrk->crk", w, prof)  # (cols, rows, 4)


def _blend_attr(s, centres, widths, vals, total, spread=1.5, floor=0.07):
    """A per-moment value (slant, lift, weight) at stream positions s, blended like the colour but never over less than
    `floor` frame widths, so the shape bends smoothly where neighbours differ instead of folding."""
    d = (s[:, None] - centres[None, :] + total / 2) % total - total / 2
    w = np.exp(-0.5 * (d / np.maximum(spread * widths[None, :], floor)) ** 2) + 1e-12
    return (w * vals[None, :]).sum(1) / w.sum(1)


def year_stream_frame(args):
    from PIL import Image
    from scipy.ndimage import gaussian_filter
    pace, moments = _read_json(args["pace"]), _read_json(args["json"])
    W, H = int(args.get("width", 1920)), int(args.get("height", 1080))
    frame = int(args.get("frame", 1)) - 1
    frame = max(0, min(frame, pace["frames"] - 1))
    rows = moments["rows"]
    prof = _with_chroma(np.array([m["profile"] for m in moments["moments"]]))  # (N, rows, 4) OKLab + chroma
    centres, widths, total = np.array(pace["centres"]), np.array(pace["widths"]), pace["total"]
    X, V = pace["x"][frame], pace["speed"][frame]
    t = frame / pace["fps"]
    seed = int(args.get("seed", 7))
    w, h = int(args.get("workWidth", 480)), int(args.get("workWidth", 480)) * H // W
    u = (np.arange(w) + 0.5) / w - 0.5          # -0.5..0.5 frame widths
    y = (np.arange(h) + 0.5) / h                 # 0..1 top to bottom
    n_m = len(centres)
    slants = np.array(pace.get("slants") or [0.22] * n_m)
    lifts = np.array(pace.get("lifts") or [0.0] * n_m)
    weights = np.array(pace.get("weights") or [0.5] * n_m)
    shear = float(args.get("shear", 1.0))

    def layer(sp, soft):
        """Per-pixel blended profile lookup at stream positions sp (h, w): columns on a fine grid, linear between them."""
        lo_, hi_ = float(sp.min()) - 0.01, float(sp.max()) + 0.01
        n = max(8, int((hi_ - lo_) * w * 1.5) + 2)
        grid = np.linspace(lo_, hi_, n)
        cols = _column_profiles(grid % total, centres, widths, prof, total, soft)
        attrs = {k: _blend_attr(grid % total, centres, widths, v, total) for k, v in (("slant", slants), ("lift", lifts), ("weight", weights))}
        return cols, (sp - lo_) / (hi_ - lo_) * (n - 1), attrs

    def at(arr, ci):
        c0 = np.clip(np.floor(ci).astype(int), 0, len(arr) - 2)
        f = ci - c0
        return arr[c0] * (1 - f) + arr[c0 + 1] * f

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

    def slanted(base, depth):
        """Stream positions on each moment's own slant, blended between neighbours."""
        sl = _blend_attr(base[0] % total, centres, widths, slants, total)[None, :]   # per column: base is the same down a column
        return base + sl * shear * depth * (0.5 - Y)

    # far field: the same stream seen deeper, slower and softer, showing each moment's deep end: its coloured base at the
    # frame edges, rising toward a little of its light in the middle. Never black, never a flat edge.
    par = float(args.get("parallax", 0.55))
    sf = slanted(X * par + U * 1.4, 0.6)
    fcols, fci, _ = layer(sf, float(args.get("farSoft", 2.2)))
    frow = 1 - float(args.get("farRise", 0.35)) * np.exp(-0.5 * ((Y - 0.5) / 0.3) ** 2) + 0.08 * _vnoise1(sf * 1.3 + Y * 0.9 + t * 0.03, seed + 3)
    far = sample(fcols, fci, frow)
    far[..., 0] *= float(args.get("farLight", 0.88))

    # near: the stream itself, each moment on its own slant, its bands (brightest first) running from the ribbon's core
    # out to its edges. The core sits higher for moments with the sun high, and the ribbon is wider for moments looked at longer
    sp = slanted(X + U, 1.0)
    ncols, nci, attrs = layer(sp, float(args.get("soft", 0.7)))
    lift, wgt = at(attrs["lift"], nci), at(attrs["weight"], nci)
    yc = 0.5 - float(args.get("liftScale", 0.09)) * lift + 0.06 * _vnoise1(sp * 1.1, seed) + 0.03 * _vnoise1(sp * 3.1 + 5, seed + 1)
    half = float(args.get("ribbon", 0.3)) * (0.7 + 0.6 * wgt) * (1 + 0.15 * _vnoise1(sp * 0.9 + 11, seed + 2))
    yy = (Y - yc) / half                                          # -1..1 across the ribbon
    near = sample(ncols, nci, np.abs(yy) + 0.05 * _vnoise1(sp * 2.0 + Y * 2.5, seed + 4))
    feather = float(args.get("feather", 0.55))
    a = (1 - _smoothstep(1 - feather, 1 + feather, np.abs(yy)))[..., None]
    lab4 = far * (1 - a) + near * a
    # a soft light along the ribbon's core, as if light gathers where the stream is thickest
    lab4[..., 0] += np.exp(-0.5 * (yy / 0.55) ** 2) * float(args.get("glow", 0.05))

    # diffuse at work res (chroma carried through, so the melt keeps its colour), then gamut-map and scale up
    sig = (float(args.get("diffuse", 3.5)), 1.2 + 6 * abs(V))
    lab4 = np.stack([gaussian_filter(lab4[..., k], sig, mode="nearest") for k in range(4)], -1)
    lab = _gamut_map(_restore_chroma(lab4))
    rgb = _lin_to_srgb(_oklab_to_lin(lab))
    img = np.asarray(Image.fromarray((rgb * 255 + 0.5).astype(np.uint8)).resize((W, H), Image.BICUBIC), np.float32) / 255

    # a fine dither so the gradients never band on the projector (sub-quantisation, invisible as texture)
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
