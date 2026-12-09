"""Time-lapse sequence (launch film, 9 Dec 2026): the archive as plain images and clips, hard cuts, with the constant clock and
the four-edge perimeter. No effects of any kind (no grain, shake, blur, fade, zoom, dimming or scrim).

Stages
  sequence_timelapse_plan   film-moments json -> edl json (see sequence_conform.py) + the type slots of one frame.
  sequence_timelapse_type   image + slots json -> the clock (large, centred, always on) and the perimeter (date top centre,
                            GPS . place up the left edge, weather up the right edge, age . distance bottom centre), sentence case,
                            silver Helvetica Now Display Medium, no halo, no shadow.
The pacing is a plan, all of it params: arrival hold, frames a still, frames a clip, dense-stretch overrides, final hold, and
how many stills / clips of each moment are used.
"""
from __future__ import annotations

import datetime as dt
import glob
import hashlib
import json
import os
import re
import subprocess
import sys
from collections import Counter

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import film_stages as FS  # noqa: E402  read only: _read_json, _compass, _font, _text_strip, _blit
from sequence_conform import load_edl, item_at  # noqa: E402

ARRIVAL = "58396979-99ad-439a-b1cb-990f7439b2a6"
MEDIA = "/Volumes/CairnScratch/Observatory/launch-film-media"
WORK = os.path.join("renders", "launch-film-sequence", "_work")
DEFAULTS = {"w": 960, "h": 540, "fps": 30, "arrivalFrames": 120, "stillFrames": 10, "denseStillFrames": 7, "videoFrames": 36,
            "denseVideoFrames": 24, "endFrames": 90, "denseMonthMin": 40, "stillsPerMoment": 1, "videosPerMoment": 1,
            "stillsWithVideo": 0, "from": ARRIVAL}


def _stamp(p):
    m = re.match(r"(\d{4}-\d{2}-\d{2}) (\d{2})\.(\d{2})\.(\d{2})", os.path.basename(p))
    return m.group(0) if m else os.path.basename(p)


def _probe(paths):
    """Duration (s) of each clip, cached in the work folder."""
    cache = os.path.join(WORK, "video-durations.json")
    c = json.load(open(cache)) if os.path.exists(cache) else {}
    new = False
    for p in paths:
        if p not in c:
            o = subprocess.run(["/opt/homebrew/bin/ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p],
                               capture_output=True, text=True).stdout.strip()
            c[p] = float(o) if o else 0.0
            new = True
    if new:
        os.makedirs(WORK, exist_ok=True)
        json.dump(c, open(cache, "w"))
    return c


_CACHE = {}


def build(moments_path, **kw):
    P = dict(DEFAULTS)
    P.update({k: v for k, v in kw.items() if v is not None})
    key = json.dumps([moments_path, P], sort_keys=True)
    if key in _CACHE:
        return _CACHE[key]
    M = FS._read_json(moments_path)["moments"]
    ids = [m["id"] for m in M]
    start = ids.index(P["from"])
    M2 = [(i, m) for i, m in enumerate(M) if i >= start]
    media, vids = {}, []
    for i, m in M2:
        ph = sorted(glob.glob(os.path.join(MEDIA, "photos", m["id"], "*.jpg")), key=_stamp)
        vd = sorted((f for f in glob.glob(os.path.join(MEDIA, "video", m["id"], "*")) if f.lower().endswith((".mov", ".mp4", ".m4v"))), key=_stamp)
        media[i] = (ph, vd)
        vids += vd
    dur = _probe(vids)
    cnt = Counter(m["month"] for i, m in M2 if media[i][0] or media[i][1])
    items, skipped, f = [], [], 0
    for i, m in M2:
        ph, vd = media[i]
        if not ph and not vd:
            skipped.append(i)
            continue
        dense = cnt[m["month"]] >= P["denseMonthMin"]
        sf = P["denseStillFrames"] if dense else P["stillFrames"]
        vf = P["denseVideoFrames"] if dense else P["videoFrames"]
        use_ph = ph[: P["stillsPerMoment"]] if (not vd or P["stillsWithVideo"]) else []
        use_vd = vd[: P["videosPerMoment"]]
        parts = sorted([(_stamp(p), "still", p) for p in use_ph] + [(_stamp(p), "video", p) for p in use_vd])
        for _, kind, p in parts:
            if i == start and kind == "still":
                d = P["arrivalFrames"]
            elif kind == "still":
                d = sf
            else:
                d = vf
            it = {"s": f, "d": d, "kind": kind, "src": p, "m": i}
            if kind == "video":
                n = min(d, int(dur[p] * P["fps"]))
                it["n"] = n
                it["t0"] = round(max(0.0, dur[p] / 2 - n / P["fps"] / 2), 3)
            items.append(it)
            f += d
    # the last moment ends on a hold: its last item stretches to endFrames
    last = items[-1]
    last["d"] = max(last["d"], P["endFrames"])
    f = last["s"] + last["d"]
    edl = {"w": P["w"], "h": P["h"], "fps": P["fps"], "total": f, "items": items, "params": P, "skippedMoments": skipped}
    h = hashlib.sha1(json.dumps([items, P["w"], P["h"]]).encode()).hexdigest()[:10]
    os.makedirs(WORK, exist_ok=True)
    path = os.path.join(WORK, "edl.%s.json" % h)
    if not os.path.exists(path):
        json.dump(edl, open(path, "w"))
    _CACHE.clear()
    _CACHE[key] = (path, edl, M)
    return _CACHE[key]


_GR = dict(zip("αβγδεζηθικλμνξοπρσςτυφχψω", ["a", "v", "g", "d", "e", "z", "i", "th", "i", "k", "l", "m", "n", "x", "o", "p", "r", "s", "s", "t", "y", "f", "ch", "ps", "o"]))
_GRD = [("ου", "ou"), ("αυ", "av"), ("ευ", "ev"), ("γγ", "ng"), ("γκ", "g"), ("μπ", "b"), ("ντ", "d")]


def translit(s):
    """The font has no Greek: place names in Greek script are set in Latin letters (ELOT 743, simplified, accents dropped)."""
    import unicodedata
    if not any(0x370 <= ord(c) <= 0x3ff for c in s):
        return s
    out, word = [], ""
    for tok in re.split(r"(\W+)", s):
        w = "".join(c for c in unicodedata.normalize("NFD", tok) if not unicodedata.combining(c))
        low = w.lower()
        if not any(0x370 <= ord(c) <= 0x3ff for c in low):
            out.append(tok)
            continue
        for a, b in _GRD:
            low = low.replace(a, b)
        r = "".join(_GR.get(c, c) for c in low)
        out.append(r[:1].upper() + r[1:])
    return "".join(out)


def slots_for(M, m):
    """Sentence-case perimeter values of one moment."""
    d = dt.datetime.strptime(m["local"], "%Y-%m-%d %H:%M")
    lat, lon = m["lat"], m["lon"]
    ll = f"{abs(lat):.2f}°{'N' if lat >= 0 else 'S'} {abs(lon):.2f}°{'E' if lon >= 0 else 'W'}"
    place = ", ".join(translit(x) for x in (m.get("name"), m.get("country")) if x)
    yrs, mo, dy = m["age"]
    pl = lambda n, w: f"{n} {w}{'' if n == 1 else 's'}"  # noqa: E731
    return {"time": d.strftime("%H:%M"), "date": d.strftime("%A %-d %B %Y"), "left": f"{ll} · {place}",
            "right": f"{m['temp']:.1f}°C · {m['hum']:.0f}% humidity · {m['wind']:.0f} km/h {FS._compass(m['wdir'])}",
            "bottom": f"{pl(yrs, 'year')}, {pl(mo, 'month')}, {pl(dy, 'day')} · {m['km']:,.0f} km",
            # book caption (sequence-book-type): event · place, and the weather line
            "place": place, "event": f"{m['title']} · {place}" if m.get("title") else place, "gps": ll}


def sequence_timelapse_plan(args):
    P = {k: args.get(k) for k in DEFAULTS if k in args}
    path, edl, M = build(args["moments"], **P)
    edl = load_edl(path)
    f = max(0, min(edl["total"] - 1, int(args["frame"])))
    i, it = item_at(edl, f)
    return {"edl": path, "slots": json.dumps(slots_for(M, M[it["m"]]), ensure_ascii=False)}


def sequence_timelapse_type(args):
    from PIL import Image, ImageDraw
    src = args["image"]["path"]
    img = np.asarray(Image.open(src).convert("RGB"), np.float32) / 255
    H, W = img.shape[:2]
    S = json.loads(args["slots"])
    font = args["font"]
    col = np.array([float(v) for v in str(args.get("colour", "0.94,0.96,0.99")).split(",")], np.float32)
    m = float(args.get("margin", 0.05)) * H
    mask = np.zeros((H, W), np.float32)
    # the clock: HH:MM, tabular digits, steady colon, optical centre of the digits on the frame centre
    f = FS._font(font, round(float(args.get("clockSize", 0.114)) * H))
    dw = max(f.getlength(str(d)) for d in range(10))
    cw = f.getlength(":")
    kern = 0.04 * f.size
    txt = S["time"]
    adv = [dw if ch.isdigit() else cw for ch in txt]
    total = sum(adv) - kern * (len(txt) - 1)
    bb = f.getbbox("0", anchor="ls")                 # (x0, top, x1, bottom) about the baseline
    cap = -bb[1]
    im = Image.new("L", (W, H), 0)
    dr = ImageDraw.Draw(im)
    x = W / 2 - total / 2
    base = H / 2 + cap / 2
    for ch, a in zip(txt, adv):
        dr.text((x + (a - f.getlength(ch)) / 2, base), ch, font=f, fill=255, anchor="ls")
        x += a - kern
    mask = np.maximum(mask, np.asarray(im, np.float32) / 255)
    size = float(args.get("edgeSize", 0.027))
    fe = FS._font(font, round(size * H))

    def strip(text, rot=None):
        s = FS._text_strip(text, fe, 0.05 * fe.size)
        return s if rot is None else s.transpose(rot)

    FS._blit(mask, np.asarray(strip(S["date"]), np.float32) / 255, W / 2, m * 0.85, 1.0)
    FS._blit(mask, np.asarray(strip(S["bottom"]), np.float32) / 255, W / 2, H - m * 0.85, 1.0)
    maxlen = float(args.get("edgeMax", 0.86)) * H
    for key, cx, rot in (("left", m * 0.75, Image.ROTATE_90), ("right", W - m * 0.75, Image.ROTATE_270)):
        px = fe.size
        while True:
            fx = FS._font(font, px)
            s = FS._text_strip(S[key], fx, 0.05 * px)
            if s.width <= maxlen or px <= 8:
                break
            px -= 1
        FS._blit(mask, np.asarray(s.transpose(rot), np.float32) / 255, cx, H / 2, 1.0)
    out = img * (1 - mask[..., None]) + col * mask[..., None]
    path = args.get("out") or os.path.join("renders", "launch-film-sequence", "_work", "typed.%05d.png" % int(args.get("frame", 0)))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, compress_level=1)
    return {"image": FS._ref(path, W, H)}


STAGES = {"sequence_timelapse_plan": sequence_timelapse_plan, "sequence_timelapse_type": sequence_timelapse_type}

if __name__ == "__main__":
    kw = {}
    for a in sys.argv[2:]:
        k, v = a.split("=")
        kw[k] = int(v)
    path, edl, M = build(sys.argv[1], **kw)
    it = edl["items"]
    ns = sum(1 for x in it if x["kind"] == "still")
    nv = len(it) - ns
    print(path, "frames", edl["total"], "sec", round(edl["total"] / 30, 1), "stills", ns, "videos", nv,
          "moments", len({x["m"] for x in it}), "skipped(no media)", len(edl["skippedMoments"]))
