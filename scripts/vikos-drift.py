"""Drift correction for the Vikos clips: keep Veo's shape development and light, replace its net cloud drift by the spec's.

Layers: sky (above the ridge polyline, sheared in y: near cloud vector at the top, bank vector from y=400 down),
fog (below the ridge, bright pixels only), terrain (everything else, pixel-locked).
Per layer: offset(t) = spec_vec * t - D_veo(t), D_veo = time-smoothed cumulative Farneback translation of Veo's own clip.
Exposed edges come from reflected texture. Terrain pixels are filled out of each layer before it is warped.
"""
import json, subprocess
import cv2, numpy as np

W, H = 1280, 720
# ridge top y(x) read off the 1920x1080 frame, scaled to 1280x720
_RP = [(0, 600), (300, 600), (500, 615), (700, 640), (720, 622), (1000, 620), (1100, 588), (1300, 628),
       (1500, 628), (1600, 645), (1700, 590), (1800, 545), (1919, 528)]
RIDGE = np.interp(np.arange(W), [p[0] * 2 / 3 for p in _RP], [p[1] * 2 / 3 for p in _RP]).astype(np.float32)
# sky polyline sits above the highest terrain seen in the clip (distant peaks rise 20 px above the first-frame ridge)
_SP = [(0, 390), (300, 390), (420, 385), (1000, 382), (1070, 382), (1150, 360), (1279, 345)]
RIDGE_SKY = np.interp(np.arange(W), [p[0] for p in _SP], [p[1] for p in _SP]).astype(np.float32)
YY, XX = np.mgrid[0:H, 0:W].astype(np.float32)
M_SKY = np.clip((RIDGE_SKY[None, :] - YY) / 24.0, 0, 1)
M_BELOW = np.clip((YY - RIDGE[None, :]) / 10.0, 0, 1)
REG = {"near": (0, 135, 0, 300), "bank": (180, 390, 520, 1280), "fog": (440, 720, 0, 1280)}  # y0,y1,x0,x1 at 1280x720
Y_NEAR, Y_BANK = 140.0, 260.0 # shear: near vector at/above Y_NEAR, bank vector at/below Y_BANK


def set_geometry(mask_path, sky_margin=24, regions=None):
    """Rebuild RIDGE, RIDGE_SKY, M_SKY, M_BELOW, REG for another camera from a guide mask (R sky, G fog, B terrain above fog).
    RIDGE = first non-sky row per column; RIDGE_SKY = RIDGE - sky_margin (smoothed). No sky at all: M_SKY = 0, M_BELOW = 1."""
    global RIDGE, RIDGE_SKY, M_SKY, M_BELOW, REG
    m = cv2.imread(mask_path, cv2.IMREAD_UNCHANGED)
    m = cv2.resize(m, (W, H), interpolation=cv2.INTER_NEAREST)
    sky = m[..., 2] > 127  # OpenCV is BGR: channel 2 is R (sky)
    fog = m[..., 1] > 127
    if sky.mean() < 0.01:
        RIDGE = np.zeros(W, np.float32)
        RIDGE_SKY = np.zeros(W, np.float32)
        M_SKY = np.zeros((H, W), np.float32)
        M_BELOW = np.ones((H, W), np.float32)
    else:
        rows = np.where(sky.any(axis=0), H - 1 - np.argmax(sky[::-1], axis=0) + 1, 0).astype(np.float32)  # first row below the sky
        k = 61
        rows = np.convolve(np.pad(rows, (k // 2, k // 2), mode="edge"), np.ones(k) / k, mode="valid").astype(np.float32)
        RIDGE = rows
        RIDGE_SKY = np.maximum(rows - sky_margin, 0).astype(np.float32)
        M_SKY = np.clip((RIDGE_SKY[None, :] - YY) / 24.0, 0, 1)
        M_BELOW = np.clip((YY - RIDGE[None, :]) / 10.0, 0, 1)
    if regions:
        REG = {k2: tuple(v) for k2, v in regions.items()}
    else:
        ys = np.where(fog.any(axis=1))[0]
        fy = int(ys[0]) + 40 if len(ys) else 440
        sy = int(RIDGE.max()) if sky.mean() >= 0.01 else 0
        REG = {"near": (0, max(40, sy // 3), 0, W // 2) if sy else (fy, H, 0, W),
               "bank": (max(40, sy // 3), max(80, sy - 20), 0, W) if sy else (fy, H, 0, W),
               "fog": (min(fy, H - 100), H, 0, W)}
    return {"ridge_mean": float(RIDGE.mean()), "reg": REG, "sky_frac": float(sky.mean())}


def _gray_small(path):
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 24
    g = []
    while True:
        ok, f = cap.read()
        if not ok:
            break
        g.append(cv2.cvtColor(cv2.resize(f, (640, 360)), cv2.COLOR_BGR2GRAY))
    return g, fps


def veo_series(path, sigma_s=2.0):
    """Per frame velocity (px/s at 1280x720) per layer from Farneback pairs 0.5 s apart, median, smoothed; and its cumulative D(t)."""
    g, fps = _gray_small(path)
    n = len(g)
    step = int(round(fps * 0.5))
    v = {k: np.zeros((n, 2), np.float32) for k in REG}
    for i in range(0, n - step, 2):
        f = cv2.calcOpticalFlowFarneback(g[i], g[i + step], None, 0.5, 4, 21, 3, 7, 1.5, 0) * 2.0  # to 1280 px
        for k, (y0, y1, x0, x1) in REG.items():
            r = f[y0 // 2:y1 // 2, x0 // 2:x1 // 2]
            v[k][i] = np.median(r.reshape(-1, 2), axis=0) / 0.5
            if i + 1 < n:
                v[k][i + 1] = v[k][i]
    # fill the tail and smooth in time (gaussian, sigma seconds)
    for k in v:
        last = max(0, n - step - 1)
        v[k][last:] = v[k][last - 1] if last > 0 else 0
        s = int(sigma_s * fps)
        ker = np.exp(-0.5 * (np.arange(-3 * s, 3 * s + 1) / s) ** 2)
        ker /= ker.sum()
        for c in range(2):
            pad = np.pad(v[k][:, c], (3 * s, 3 * s), mode="edge")
            v[k][:, c] = np.convolve(pad, ker, mode="valid")
    D = {k: np.cumsum(v[k], axis=0) / fps for k in v}
    return v, D, n, fps


def _smooth01(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def _fog_fill(frame, w):
    """Replace non-fog pixels (w small) by normalised-blur fog colour so terrain does not travel with the fog."""
    sm = cv2.resize(frame, (320, 180), interpolation=cv2.INTER_AREA).astype(np.float32)
    ws = cv2.resize(w, (320, 180), interpolation=cv2.INTER_AREA)
    out = np.zeros_like(sm)
    den_total = np.zeros_like(ws)
    for sg in (6, 20, 60):
        num = cv2.GaussianBlur(sm * ws[..., None], (0, 0), sg)
        den = cv2.GaussianBlur(ws, (0, 0), sg)
        fill = num / np.maximum(den[..., None], 1e-4)
        take = ((den > 0.02) & (den_total == 0))
        out[take] = fill[take]
        den_total[take] = 1
    fill = cv2.resize(out, (W, H), interpolation=cv2.INTER_CUBIC)
    return w[..., None] * frame + (1 - w[..., None]) * fill


def _sky_fill(frame):
    # rows below the sky polyline repeat a horizontally smoothed row just above it (no streaks, no terrain)
    base = cv2.GaussianBlur(frame, (0, 0), 25)
    yy = np.minimum(np.arange(H)[:, None], (RIDGE_SKY[None, :] - 2).astype(np.int32))
    keep = np.clip((RIDGE_SKY[None, :] - 2 - np.arange(H)[:, None]) / 6.0, 0, 1)[..., None]
    return (frame * keep + base[yy, np.arange(W)[None, :]] * (1 - keep)).astype(np.float32)


def _soft_remap(img, mx, my, sigma=40, alt=None):
    """Warp with replicated edges, then crossfade over a long feather from the shifted content to a heavily blurred
    copy of its own upstream edge, so exposed strips are smooth continuation, never mirrored copies."""
    warped = cv2.remap(img, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    valid = cv2.remap(np.ones((H, W), np.float32), mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    a = _smooth01(cv2.GaussianBlur(valid, (0, 0), sigma), 0.35, 0.95)
    # smooth continuation: long in x, short in y, so each row keeps its own sky/fog colour instead of a grey haze
    # (blurred before warping so no cloud body is streaked out to the frame edge)
    if alt is not None:
        # alt: the same frame's own unwarped layer (real sky texture and colour) fills the exposed strip, no grey wall
        soft = alt.astype(np.float32)
    else:
        base = cv2.GaussianBlur(img, (0, 0), sigmaX=150, sigmaY=30)
        soft = cv2.remap(base, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return warped * a[..., None] + soft * (1 - a[..., None])


def terrain_alpha(frame):
    """1 on terrain (dark, below ridge), 0 in fog: speckle removed, dilated a few px into the terrain, feathered."""
    gray = cv2.GaussianBlur(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 1.5)
    t = ((1 - _smooth01(gray, 100, 150)) * M_BELOW)
    b = (t > 0.5).astype(np.uint8)
    b = cv2.morphologyEx(b, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))  # drop dark fog speckle
    b = cv2.dilate(b, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))  # a few px into the terrain
    return cv2.GaussianBlur(b.astype(np.float32), (0, 0), 2.0) * M_BELOW


def fog_mask(frame):
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).astype(np.float32)
    gray = cv2.GaussianBlur(gray, (0, 0), 1.5)
    return (M_BELOW * _smooth01(gray, 100, 150)).astype(np.float32)


def correct(src, out, bank, near, fog, sigma_s=2.0, report=None, mask_dump=None, static_terrain=False):
    """bank/near/fog: (vx, vy) px/s at 1280x720 (+x right, +y down).
    static_terrain: take the terrain mask once from frame 0 (views where thin fog over forest reads dark in later frames)."""
    v, D, n, fps = veo_series(src, sigma_s)
    ta0 = None
    if static_terrain:
        c0 = cv2.VideoCapture(src)
        ok0, f0 = c0.read()
        ta0 = terrain_alpha(cv2.resize(f0, (W, H)))
    wy = _smooth01(np.arange(H).astype(np.float32), Y_NEAR, Y_BANK)  # 0 near .. 1 bank, smooth shear
    cap = cv2.VideoCapture(src)
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}",
                           "-r", str(fps), "-i", "-", "-c:v", "libx264", "-crf", "15", "-pix_fmt", "yuv420p", "-an", out],
                          stdin=subprocess.PIPE)
    offs = []
    for i in range(n):
        ok, frame = cap.read()
        if not ok:
            break
        frame = cv2.resize(frame, (W, H))
        t = i / fps
        # sky: row-dependent offset
        spec_n = np.array(near) * t - D["near"][i]
        spec_b = np.array(bank) * t - D["bank"][i]
        off_x = (1 - wy) * spec_n[0] + wy * spec_b[0]
        off_y = (1 - wy) * spec_n[1] + wy * spec_b[1]
        mx = (XX - off_x[:, None]).astype(np.float32)
        my = (YY - off_y[:, None]).astype(np.float32)
        skyf = _sky_fill(frame)
        # exposed strip: this frame's own sky, but cloud-free (per-row median colour mixed with a local blur), so no
        # duplicate cloud appears at the edge and no grey wall either
        rowmed = np.median(skyf, axis=1, keepdims=True).astype(np.float32)
        rowmed = cv2.GaussianBlur(np.repeat(rowmed, W, axis=1), (0, 0), sigmaX=1, sigmaY=6)
        alt = 0.55 * rowmed + 0.45 * cv2.GaussianBlur(skyf, (0, 0), sigmaX=90, sigmaY=10)
        sky = _soft_remap(skyf, mx, my, 70, alt=alt)
        # fog: clean plate first (terrain filled out, broad smooth fill), warp only that, lock terrain over it
        ta = ta0 if ta0 is not None else terrain_alpha(frame)
        mf = 1 - ta
        fl = _fog_fill(frame.astype(np.float32), np.clip(1 - ta, 0, 1) * M_BELOW)
        of = np.array(fog) * t - D["fog"][i]
        fogw = _soft_remap(fl.astype(np.float32), (XX - of[0]).astype(np.float32), (YY - of[1]).astype(np.float32), 40)
        res = frame.astype(np.float32)
        res = res * (1 - M_SKY[..., None]) + sky.astype(np.float32) * M_SKY[..., None]
        res = fogw * (1 - ta[..., None]) * M_BELOW[..., None] + res * (1 - (1 - ta[..., None]) * M_BELOW[..., None])
        ff.stdin.write(np.clip(res, 0, 255).astype(np.uint8).tobytes())
        offs.append([round(float(spec_n[0]), 1), round(float(spec_b[0]), 1), round(float(of[0]), 1)])
        if mask_dump and i in (0, 360):
            cv2.imwrite(mask_dump.replace(".png", f"-{i}.png"), (mf * 255).astype(np.uint8))
    ff.stdin.close()
    ff.wait()
    info = {"frames": n, "veo_mean_px_per_s": {k: [round(float(x), 2) for x in v[k].mean(axis=0)] for k in v},
            "offset_x_px_at_0_8_16_24s": {k: [offs[min(int(s * fps), len(offs) - 1)][j] for s in (0, 8, 16, 24)] for j, k in enumerate(("near", "bank", "fog"))}}
    if report:
        json.dump(info, open(report, "w"), indent=1)
    return info


def contact_times(out, a, la, b, lb, times=(0, 8, 16, 24), tw=480):
    from PIL import Image, ImageDraw
    th = tw * 9 // 16
    rows = []
    for path, label in ((a, la), (b, lb)):
        cap = cv2.VideoCapture(path)
        fps = cap.get(cv2.CAP_PROP_FPS) or 24
        ims = []
        for t in times:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
            ok, f = cap.read()
            ims.append(cv2.cvtColor(cv2.resize(f, (tw, th)), cv2.COLOR_BGR2RGB))
        rows.append((label, ims))
    img = Image.new("RGB", (120 + len(times) * tw, 22 + 2 * (th + 4)), (20, 20, 20))
    d = ImageDraw.Draw(img)
    for r, (label, ims) in enumerate(rows):
        y = 22 + r * (th + 4)
        d.text((4, y + 4), label, fill=(230, 230, 230))
        for c, im in enumerate(ims):
            img.paste(Image.fromarray(im), (120 + c * tw, y))
            if r == 0:
                d.text((124 + c * tw, 6), f"{times[c]}s", fill=(230, 230, 230))
    img.save(out)
