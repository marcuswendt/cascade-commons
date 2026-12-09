"""Book look for image sequences (launch film, 9 Dec 2026): the colour treatment and caption layout of the Human First
p46 Arrival / p47 Vikos plates, ported for 540p video frames.

Stages
  sequence_book_look   image (+ edl, frame) -> image. The p46 Arrival chain, cheap per frame:
                         1 align: L 1-99% moved `alignK` of the way to the Vikos plate's range (0.382-0.890), chroma x alignChroma
                           (t_align_vikos.py); dark frames move less (nightK) so night stays night; stretch is capped.
                         2 tint: a partial pull of the frame's mean colour at each lightness toward the Vikos plate's, only in
                           smooth, lit areas (skies), capped (tintMax); moments keep their own colour.
                         3 tamed gradient domain: method 06 (gradient_domain.GD) blended under the photo in OKLab: lightness at
                           gdStrength over sky and smooth lower areas, colour at gdStrength in sky only, clouds stay white,
                           smooth lower areas (sea) keep their own colour, texture (land, faces, detail) stays the photo
                           (t_gd_tamed.py).
                         4 grain by region (t_smart_grain.py + t_grain_field.py): weights clouds 1, horizon haze 0.7, sky 0.45,
                           smooth lower 0.35, texture 0, modulated by an fbm field (grainAmt, grainVar), drawn as the r06
                           colour-sampling throw (photograin.py): a share of pixels takes hue/chroma from a pixel a few px away
                           with a chroma gain; lightness mostly kept and never darkened by more than darkClamp. Throws are
                           short and random per pixel, so nothing warps or drifts; the hit pattern refreshes every frame,
                           the density field is fixed per item.
                       All statistics (percentiles, region medians, gradient threshold, colour bins) are measured once per EDL
                       item on its reference frame (still: the still; clip: its middle frame) and cached, so tone holds
                       steady within a shot and every worker gets the same numbers. No blur, no lens effect, no motion.
  sequence_book_type   image + slots json -> the book caption: the time small and centred on the image, a three-line caption at
                       bottom left (date in white Medium; event . place and weather in silver Regular). layout=perimeter sets
                       the same subtle type in the four-edge perimeter positions instead (for comparison).
  pdf_page_render      pdf + page -> png (pdftoppm), general.
  image_sample_ink     image + box -> the colour of the ink inside the box (pixels that differ most from the box's paper),
                       general; used to measure on-screen silver from the book preview.
"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cv2  # noqa: E402
import gradient_domain as GDM  # noqa: E402
import film_stages as FS  # noqa: E402  _font, _ref
from sequence_conform import load_edl, item_at, frame_array  # noqa: E402

WORK = os.path.join("renders", "launch-film-sequence-book", "_work")
VIKOS = "/Users/marcus/Cairn/Work/Projects/Observatory/_attachments/human-first-print/final-v16/p47_hellenic_bleed_RGB_300ppi.png"

LOOK = {"alignK": 0.35, "alignChroma": 0.9, "vikosLo": 0.382, "vikosHi": 0.890, "nightK": 0.3, "nightLo": 0.22, "nightHi": 0.45,
        "maxStretch": 1.35, "tint": 0.35, "tintMax": 0.035, "gdStrength": 0.5, "gdLowColour": 0.0, "hz": 0.55, "texLo": 0.006,
        "texHi": 0.02, "grain": 1.0, "grainAmt": 1.5, "grainVar": 1.3, "grainShare": 0.55, "throwMin": 0.002, "throwVar": 0.012,
        "lumMix": 0.5, "darkClamp": 0.025, "cloudChroma": 1.15, "mono": 0.012, "wCloud": 1.0, "wHaze": 0.7, "wSky": 0.45,
        "wLow": 0.35, "wTex": 0.0, "seed": 46}


def s01(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def _lab(rgb):
    return GDM.srgb2lab(np.clip(rgb, 0, 1).astype(np.float32))


def _rgb(lab):
    L, C, h = GDM.lab2lch(lab)
    return GDM.gamut_fit(np.clip(L, 0, 1), C, h, it=6)


BINS = np.linspace(0, 1, 11)


def _bins(lab, wmask=None):
    """Mean (a, b) of pixels in 10 lightness bins, and the pixel count."""
    L = lab[..., 0].ravel()
    a, b = lab[..., 1].ravel(), lab[..., 2].ravel()
    w = np.ones_like(L) if wmask is None else wmask.ravel()
    idx = np.clip(np.digitize(L, BINS) - 1, 0, 9)
    n = np.bincount(idx, w, 10)
    ma = np.bincount(idx, a * w, 10) / np.maximum(n, 1e-6)
    mb = np.bincount(idx, b * w, 10) / np.maximum(n, 1e-6)
    return np.stack([ma, mb], 1), n


def _vikos_bins():
    p = os.path.join(WORK, "vikos-bins.json")
    if os.path.exists(p):
        d = json.load(open(p))
        return np.array(d["ab"], np.float32), np.array(d["n"], np.float32)
    from PIL import Image
    im = Image.open(VIKOS).convert("RGB")
    im.thumbnail((800, 800))
    lab = _lab(np.asarray(im, np.float32) / 255)
    ab, n = _bins(lab)
    os.makedirs(WORK, exist_ok=True)
    json.dump({"ab": ab.tolist(), "n": n.tolist(), "src": VIKOS}, open(p, "w"))
    return ab.astype(np.float32), n.astype(np.float32)


def _regions(lab, P):
    """Cheap per-frame regions: texture (land, faces, detail), smooth sky above hz, smooth lower area, cloud, horizon haze."""
    H, W = lab.shape[:2]
    L = lab[..., 0]
    Ls = cv2.GaussianBlur(L, (0, 0), 1.5)
    gx = cv2.Sobel(Ls, cv2.CV_32F, 1, 0, ksize=3) / 8
    gy = cv2.Sobel(Ls, cv2.CV_32F, 0, 1, ksize=3) / 8
    e = cv2.GaussianBlur(np.hypot(gx, gy), (0, 0), 4)
    tex = s01(e, P["texLo"], P["texHi"])
    tex = np.clip(cv2.GaussianBlur(cv2.dilate(tex, np.ones((5, 5), np.uint8)), (0, 0), 3), 0, 1)
    sm = 1 - tex
    yy = (np.arange(H, dtype=np.float32)[:, None] / H) * np.ones((1, W), np.float32)
    up = 1 - s01(yy, P["hz"] - 0.04, P["hz"] + 0.06)
    C = cv2.GaussianBlur(np.hypot(lab[..., 1], lab[..., 2]), (0, 0), 2)
    cl = s01(Ls, 0.70, 0.82) * s01(0.09 - C, 0, 0.04)
    cl = np.clip(cv2.GaussianBlur(cv2.dilate(cl, np.ones((5, 5), np.uint8)), (0, 0), 4) * 1.3, 0, 1)
    sky = sm * up
    low = sm * (1 - up)
    haze = np.exp(-((yy - P["hz"]) / 0.05) ** 2) * sm
    return {"tex": tex, "sky": sky, "low": low, "cloud": cl, "haze": haze}


def _align(lab, st, P):
    L = lab[..., 0]
    a0, a1, p50 = st["p1"], st["p99"], st["p50"]
    K = P["alignK"] * (P["nightK"] + (1 - P["nightK"]) * float(s01(np.float32(p50), P["nightLo"], P["nightHi"])))
    t0, t1 = a0 + K * (P["vikosLo"] - a0), a1 + K * (P["vikosHi"] - a1)
    sc = min((t1 - t0) / max(a1 - a0, 1e-3), P["maxStretch"])
    mid0, mid1 = (a0 + a1) / 2, (t0 + t1) / 2
    o = lab.copy()
    o[..., 0] = mid1 + (L - mid0) * sc
    o[..., 1:] *= P["alignChroma"]
    return o


def _tint(lab, R, st, P):
    if P["tint"] <= 0:
        return lab
    vab, vn = _vikos_bins()
    fab, fn = np.array(st["bins_ab"], np.float32), np.array(st["bins_n"], np.float32)
    ok = (vn > 200) & (fn > 200)
    d = np.where(ok[:, None], vab - fab, 0).astype(np.float32)                     # per-bin shift toward the plate
    centres = (BINS[:-1] + BINS[1:]) / 2
    L = lab[..., 0]
    da = np.interp(L, centres, d[:, 0]).astype(np.float32)
    db = np.interp(L, centres, d[:, 1]).astype(np.float32)
    n = np.hypot(da, db)
    k = np.minimum(1, P["tintMax"] / np.maximum(n, 1e-6))
    w = P["tint"] * (R["sky"] + 0.5 * R["low"]) * s01(L, 0.2, 0.5)
    o = lab.copy()
    o[..., 1] += da * k * w
    o[..., 2] += db * k * w
    return o


def _gd(lab, R, st, P):
    s = P["gdStrength"]
    if s <= 0:
        return lab
    g = GDM.GD(ema=0.0, flow=0.0, hz=P["hz"])
    g.med = np.array(st["gd_med"], np.float32)
    g.tau = st["gd_tau"]
    G = _lab(g.frame(np.clip(_rgb(lab), 0, 1).astype(np.float32)))
    keep = 1 - R["tex"]
    sL = s * np.clip(R["sky"] + R["low"], 0, 1) * keep
    sC = s * (R["sky"] * (1 - R["cloud"]) + P["gdLowColour"] * R["low"]) * keep
    o = lab.copy()
    o[..., 0] += (G[..., 0] - lab[..., 0]) * sL
    o[..., 1:] += (G[..., 1:] - lab[..., 1:]) * sC[..., None]
    return o


def _fbm(rng, H, W, octs=((10, 3), (28, 3.5), (70, 4)), wts=(0.25, 0.35, 0.4)):
    """Low-frequency horizontal fbm in 0..1 (t_grain_field.py), drawn at quarter size (its sigmas are in plate px at ~1630 wide)."""
    h, w = max(8, H // 4), max(8, W // 4)
    sc = W / 1630 / 4                                     # plate-px sigmas to quarter-size px of this frame
    acc = np.zeros((h, w), np.float32)
    for (sg, stv), wt in zip(octs, wts):
        n = rng.standard_normal((h, w)).astype(np.float32)
        n = cv2.GaussianBlur(n, (0, 0), sigmaX=max(0.5, sg * stv * sc), sigmaY=max(0.5, sg * sc))
        acc += wt * n / (n.std() + 1e-6)
    acc /= acc.std() + 1e-6
    return cv2.resize(np.clip(0.5 + 0.22 * acc, 0, 1), (W, H), interpolation=cv2.INTER_CUBIC)


def _grain(lab, R, P, item_seed, frame_seed):
    if P["grain"] <= 0:
        return lab
    H, W = lab.shape[:2]
    fr = np.random.default_rng(item_seed)
    F1, F2, F3 = _fbm(fr, H, W), _fbm(fr, H, W), _fbm(fr, H, W, ((6, 2), (20, 3), (50, 3)))
    cl = R["cloud"]
    w = P["wSky"] * R["sky"] + P["wLow"] * R["low"] + P["wTex"] * R["tex"]
    w = np.maximum(w * (1 - cl) + P["wCloud"] * cl * (1 - R["tex"]), P["wHaze"] * R["haze"])
    w = cv2.GaussianBlur(w.astype(np.float32), (0, 0), 3)
    D = np.clip(w * (1 + P["grainVar"] * 2 * (F1 - 0.5)) * P["grainAmt"] * P["grain"], 0, 1)
    p = np.clip(P["grainShare"] * D ** 1.3, 0, 0.97)
    rng = np.random.default_rng(frame_seed)
    hit = rng.random((H, W), dtype=np.float32) < p
    vv, uu = np.mgrid[0:H, 0:W].astype(np.float32)
    dx = (P["throwMin"] + P["throwVar"] * F2 ** 1.5) * W
    dy = dx * 0.3
    from photograin import refl
    sx = refl(uu + hit * rng.laplace(0, 1, (H, W)).astype(np.float32) * dx, W).astype(np.int32)
    sy = refl(vv + hit * rng.laplace(0, 1, (H, W)).astype(np.float32) * dy, H).astype(np.int32)
    t = lab[sy, sx]
    L = lab[..., 0]
    lm = P["lumMix"] * (1 - 0.4 * cl)
    g = (0.85 + 0.65 * F3) * (1 + (P["cloudChroma"] - 1) * cl)
    o = lab.copy()
    o[..., 0] = np.where(hit, np.maximum(L + lm * (t[..., 0] - L), L - P["darkClamp"]), L)
    o[..., 1] = np.where(hit, t[..., 1] * g, lab[..., 1])
    o[..., 2] = np.where(hit, t[..., 2] * g, lab[..., 2])
    o[..., 0] += rng.standard_normal((H, W), dtype=np.float32) * P["mono"] * P["grain"] * np.sqrt(D)
    return o


def _stats(ref_rgb, P):
    lab = _lab(ref_rgb)
    L = lab[..., 0]
    st = {"p1": float(np.percentile(L, 1)), "p99": float(np.percentile(L, 99)), "p50": float(np.median(L))}
    a = _align(lab, st, P)
    R = _regions(a, P)
    ab, n = _bins(a, R["sky"] + 0.5 * R["low"])
    st["bins_ab"], st["bins_n"] = ab.tolist(), n.tolist()
    t = _tint(a, R, st, P)
    Wg = GDM.regions(t, P["hz"], (0.66, 0.78))
    st["gd_med"] = [float(np.median(t[..., 0][w > 0.5])) if (w > 0.5).sum() > 100 else 0.5 for w in Wg]
    sm = cv2.GaussianBlur(t, (0, 0), max(0.6, 5 * t.shape[1] / 5712))
    gx, gy = GDM.grads(sm[..., 0])
    st["gd_tau"] = float(np.percentile(np.hypot(gx, gy), 88))
    return st


def _item_stats(edl_path, edl, i, it, P, cy):
    keys = ("alignK", "alignChroma", "vikosLo", "vikosHi", "nightK", "nightLo", "nightHi", "maxStretch", "tint", "tintMax", "hz", "texLo", "texHi")
    h = hashlib.sha1(json.dumps([it["src"], it.get("t0"), it.get("n"), edl["w"], edl["h"], cy, [P[k] for k in keys]]).encode()).hexdigest()[:14]
    p = os.path.join(WORK, "stats", h + ".json")
    if os.path.exists(p):
        return json.load(open(p))
    ref = it["s"] + (min(it["d"], it.get("n", it["d"])) // 2 if it["kind"] == "video" else 0)
    a, _, _ = frame_array(edl, ref, cy)
    st = _stats(a.astype(np.float32) / 255, P)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + ".%d.tmp" % os.getpid()
    json.dump(st, open(tmp, "w"))
    os.replace(tmp, p)
    return st


def book_look(rgb, st, P, item_seed, frame_seed):
    lab = _align(_lab(rgb), st, P)
    R = _regions(lab, P)
    lab = _tint(lab, R, st, P)
    lab = _gd(lab, R, st, P)
    lab = _grain(lab, R, P, item_seed, frame_seed)
    return _rgb(lab)


def sequence_book_look(args):
    from PIL import Image
    P = dict(LOOK)
    P.update({k: float(args[k]) for k in LOOK if args.get(k) is not None})
    src = args["image"]["path"]
    rgb = np.asarray(Image.open(src).convert("RGB"), np.float32) / 255
    f = int(args.get("frame", 0))
    cy = float(args.get("centreY", 0.5))
    if args.get("edl"):
        edl = load_edl(args["edl"])
        ff = max(0, min(edl["total"] - 1, f))
        i, it = item_at(edl, ff)
        st = _item_stats(args["edl"], edl, i, it, P, cy)
        item_seed = int(P["seed"]) * 100003 + i
    else:                                   # a single image: its own statistics
        st = _stats(rgb, P)
        item_seed = int(P["seed"])
    out = _look_out(args, f)
    res = book_look(rgb, st, P, item_seed, int(P["seed"]) * 7919 + f)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray((np.clip(res, 0, 1) * 255 + 0.5).astype(np.uint8)).save(out, compress_level=1)
    return {"image": FS._ref(out, rgb.shape[1], rgb.shape[0])}


def _look_out(args, f):
    return args.get("out") or os.path.join(WORK, "look.%05d.png" % f)


# ============================================================================================ type
def _col(s):
    s = str(s).strip().lstrip("#")
    if "," in s:
        return np.array([float(v) for v in s.split(",")], np.float32)
    return np.array([int(s[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)


def _draw(layer, text, font, x, y, anchor="ls", track=0.0, tabular=False):
    """Text into an L mask (antialiased) at baseline anchor; optional tracking (share of size) and tabular digits."""
    from PIL import ImageDraw
    d = ImageDraw.Draw(layer)
    if not track and not tabular:
        d.text((x, y), text, font=font, fill=255, anchor=anchor)
        return
    dw = max(font.getlength(str(k)) for k in range(10))
    adv = [dw if (tabular and ch.isdigit()) else font.getlength(ch) for ch in text]
    tr = track * font.size
    total = sum(adv) + tr * (len(text) - 1)
    if anchor[0] == "m":
        x -= total / 2
    for ch, a in zip(text, adv):
        d.text((x + (a - font.getlength(ch)) / 2, y), ch, font=font, fill=255, anchor="l" + anchor[1])
        x += a + tr


def sequence_book_type(args):
    from PIL import Image
    src = args["image"]["path"]
    img = np.asarray(Image.open(src).convert("RGB"), np.float32) / 255
    H, W = img.shape[:2]
    S = json.loads(args["slots"])
    root = args.get("fontDir", "assets/void-opener")
    fR = os.path.join(root, args.get("fontRegular") or "HelveticaNowDisplay.otf")
    fM = os.path.join(root, args.get("fontMedium") or "HelveticaNowDisplayMedium.otf")
    white = _col(args.get("white") or "0.96,0.97,0.98")
    silver = _col(args.get("silver") or "#a7abb0")
    ts = round(float(args.get("timeSize", 0.026)) * H)
    cs = round(float(args.get("captionSize", 0.022)) * H)
    track = float(args.get("tracking", 0.0))
    mw = Image.new("L", (W, H), 0)          # white layer
    ms = Image.new("L", (W, H), 0)          # silver layer
    # the time: centred on the image, cap height centred on timeY
    ft = FS._font(fM if args.get("timeWeight", "regular") == "medium" else fR, ts)
    cap = -ft.getbbox("0", anchor="ls")[1]
    _draw(mw, S["time"], ft, W / 2, float(args.get("timeY", 0.5)) * H + cap / 2, "ms", track, tabular=True)
    fd, fl = FS._font(fM, cs), FS._font(fR, cs)
    lead = float(args.get("leading", 1.2)) * cs
    layout = args.get("layout", "book")
    if layout == "book":
        x = float(args.get("captionX", 0.06)) * W
        yb = float(args.get("captionBottom", 0.92)) * H          # baseline of the last line
        lines = [(S["date"], fd, mw), (S.get("event") or S.get("place", ""), fl, ms), (S["right"], fl, ms)]
        for k, (t, f, lay) in enumerate(lines):
            _draw(lay, t, f, x, yb - (len(lines) - 1 - k) * lead, "ls", track)
    else:                                   # the four-edge perimeter, same subtle sizes (comparison)
        m = float(args.get("margin", 0.05)) * H
        _draw(mw, S["date"], fd, W / 2, m * 0.85 + cs * 0.35, "ms", track)
        _draw(ms, S.get("bottom", ""), fl, W / 2, H - m * 0.85 + cs * 0.35, "ms", track)
        for key, cx, rot in ((S.get("left", ""), m * 0.75, Image.ROTATE_90), (S["right"], W - m * 0.75, Image.ROTATE_270)):
            tw = int(fl.getlength(key)) + 8
            strip = Image.new("L", (tw, cs * 2), 0)
            _draw(strip, key, fl, 4, cs * 1.35, "ls", track)
            strip = strip.transpose(rot)
            x0, y0 = int(cx - strip.width / 2), int(H / 2 - strip.height / 2)
            base = np.asarray(ms).copy()
            sub = np.asarray(strip)
            X0, Y0 = max(0, x0), max(0, y0)
            X1, Y1 = min(W, x0 + strip.width), min(H, y0 + strip.height)
            base[Y0:Y1, X0:X1] = np.maximum(base[Y0:Y1, X0:X1], sub[Y0 - y0:Y1 - y0, X0 - x0:X1 - x0])
            ms = Image.fromarray(base)
    aw = np.asarray(mw, np.float32)[..., None] / 255
    as_ = np.asarray(ms, np.float32)[..., None] / 255
    out = img * (1 - aw) + white * aw
    out = out * (1 - as_) + silver * as_
    f = int(args.get("frame", 0))
    od = args.get("outDir") or os.path.join("renders", "launch-film-sequence-book", "_work")
    path = args.get("out") or os.path.join(od, "%s.%05d.png" % (args.get("prefix") or "book", f))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    pim = Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8))
    pim.save(path, compress_level=1)
    if args.get("copyDir"):                 # a second copy outside the project (Cascade outputs must stay inside it)
        os.makedirs(args["copyDir"], exist_ok=True)
        pim.save(os.path.join(args["copyDir"], os.path.basename(path)), compress_level=1)
    return {"image": {"path": os.path.relpath(path), "size": [W, H], "channels": "rgb", "depth": "u8", "space": "srgb"}}


# ============================================================================================ general helpers
def pdf_page_render(args):
    pdf, page, dpi = args["pdf"], int(args.get("page", 1)), int(args.get("dpi", 100))
    out = args.get("out") or os.path.join("renders", "pdf-pages", "%s-p%02d-%ddpi.png" % (os.path.splitext(os.path.basename(pdf))[0], page, dpi))
    if not os.path.exists(out):
        os.makedirs(os.path.dirname(out), exist_ok=True)
        stem = out[:-4]
        subprocess.run(["/opt/homebrew/bin/pdftoppm", "-f", str(page), "-l", str(page), "-r", str(dpi), "-png", "-singlefile", pdf, stem],
                       check=True, capture_output=True)
    from PIL import Image
    with Image.open(out) as im:
        w, h = im.size
    return {"image": {"path": os.path.relpath(out), "size": [w, h], "channels": "rgb", "depth": "u8", "space": "srgb"}}


def image_sample_ink(args):
    """Median colour of the 'ink' in a box: pixels whose lightness differs most from the box median (top `share`)."""
    from PIL import Image
    im = np.asarray(Image.open(args["image"]["path"]).convert("RGB"), np.float32) / 255
    H, W = im.shape[:2]
    x0, y0, x1, y1 = [float(v) for v in str(args.get("box", "0,0,1,1")).split(",")]
    c = im[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)].reshape(-1, 3)
    Y = c @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    d = np.abs(Y - np.median(Y))
    k = d >= np.quantile(d, 1 - float(args.get("share", 0.03)))
    ink = np.median(c[k], 0)
    paper = np.median(c, 0)
    hx = lambda v: "#" + "".join("%02x" % int(round(x * 255)) for x in v)  # noqa: E731
    rep = {"ink": hx(ink), "paper": hx(paper), "pixels": int(k.sum()), "box": [x0, y0, x1, y1]}
    return {"hex": hx(ink), "report": json.dumps(rep)}


STAGES = {"sequence_book_look": sequence_book_look, "sequence_book_type": sequence_book_type, "pdf_page_render": pdf_page_render,
          "image_sample_ink": image_sample_ink}
