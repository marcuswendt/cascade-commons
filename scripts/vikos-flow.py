"""Optical-flow check and contact sheet for the Vikos motion clips.
usage: vikos-flow.py flow <clip.mp4> ; vikos-flow.py contact <out.png> <clipA> <labelA> <clipB> <labelB>
Flow: Farneback on 1280x720 grey, pairs 0.5 s apart, median dx,dy (px/s) per region, per 4 s window.
"""
import sys, json
import cv2, numpy as np
from PIL import Image, ImageDraw

REGIONS = {  # y0,y1,x0,x1 at 1280x720
    "fog": (480, 720, 0, 1280),
    "mid_bank": (180, 390, 520, 1280),
    "near_top_left": (0, 200, 0, 440),
}


def frames(path):
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 24
    out = []
    while True:
        ok, f = cap.read()
        if not ok:
            break
        out.append(cv2.resize(f, (1280, 720)))
    return out, fps


def flow(path):
    fr, fps = frames(path)
    step = int(round(fps * 0.5))
    n = len(fr)
    dur = n / fps
    res = {"clip": path, "fps": fps, "seconds": round(dur, 1), "windows": []}
    allv = {k: [] for k in REGIONS}
    for w0 in np.arange(0, dur - 0.5, 4.0):
        vs = {k: [] for k in REGIONS}
        i = int(w0 * fps)
        while i + step < min(n, int((w0 + 4) * fps)):
            a = cv2.cvtColor(fr[i], cv2.COLOR_BGR2GRAY)
            b = cv2.cvtColor(fr[i + step], cv2.COLOR_BGR2GRAY)
            f = cv2.calcOpticalFlowFarneback(a, b, None, 0.5, 4, 31, 3, 7, 1.5, 0)
            for k, (y0, y1, x0, x1) in REGIONS.items():
                r = f[y0:y1, x0:x1]
                vs[k].append((np.median(r[..., 0]) / 0.5, np.median(r[..., 1]) / 0.5))
            i += step * 2
        row = {"t": f"{w0:.0f}-{w0+4:.0f}s"}
        for k in REGIONS:
            if vs[k]:
                m = np.median(np.array(vs[k]), axis=0)
                row[k] = [round(float(m[0]), 2), round(float(m[1]), 2)]
                allv[k].append(m)
        res["windows"].append(row)
    res["overall_px_per_s"] = {k: [round(float(x), 2) for x in np.median(np.array(v), axis=0)] for k, v in allv.items() if v}
    # whole-frame drift of the ridge line (camera stability): ridge band y 560-640, first vs last frame
    a = cv2.cvtColor(fr[0], cv2.COLOR_BGR2GRAY)[560:640]
    b = cv2.cvtColor(fr[-1], cv2.COLOR_BGR2GRAY)[560:640]
    sh, _ = cv2.phaseCorrelate(np.float32(a), np.float32(b))
    res["ridge_shift_first_to_last_px"] = [round(sh[0], 2), round(sh[1], 2)]
    return res


def contact(out, a, la, b, lb):
    cols = None
    rows = []
    for path, label in ((a, la), (b, lb)):
        fr, fps = frames(path)
        dur = len(fr) / fps
        ts = [t for t in np.arange(0, dur, 4.0)]
        rows.append((label, [cv2.cvtColor(fr[min(int(t * fps), len(fr) - 1)], cv2.COLOR_BGR2RGB) for t in ts], ts))
    cols = max(len(r[1]) for r in rows)
    tw, th = 320, 180
    W = 90 + cols * tw
    H = 20 + len(rows) * (th + 4)
    img = Image.new("RGB", (W, H), (20, 20, 20))
    d = ImageDraw.Draw(img)
    for r, (label, ims, ts) in enumerate(rows):
        y = 20 + r * (th + 4)
        d.text((4, y + 4), label, fill=(230, 230, 230))
        for c, (im, t) in enumerate(zip(ims, ts)):
            img.paste(Image.fromarray(im).resize((tw, th)), (90 + c * tw, y))
            if r == 0:
                d.text((90 + c * tw + 4, 4), f"{t:.0f}s", fill=(230, 230, 230))
    img.save(out)


if __name__ == "__main__":
    if sys.argv[1] == "flow":
        print(json.dumps(flow(sys.argv[2]), indent=1))
    else:
        contact(*sys.argv[2:7])
