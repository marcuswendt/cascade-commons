"""View stages for the Vikos "other cameras" lane (graph vikos-views.cascade).

vikos_views_spec    camera definitions (heading, pitch, position in the bake's world, FOV; all estimated) and the world wind
                    vector turned into each camera's screen vector (px/s at 1280x720, 60x time-lapse) -> views.json
vikos_view_guide    geometry guide: ray-march the baked heightfield from one camera; fog as a flat soft layer at the boundary-layer
                    height, dawn sky gradient from the photo, sun from the motion spec. Also writes a mask png (R sky, G fog, B terrain)
views_contact_sheet one row per view: guide, painted, 0/4/8 s frames of the video, gradient-domain frame
video_scale         ffmpeg scale to a width (the 640 wide copies)

World: x right, y up, z toward the as-shot camera; the as-shot camera sits at (0, 0.8, 3.3) looking -z (heading `base_heading`).
The bake's grid spans x, z in [-1.2, 1.2]; outside it the ground is the edge height plus a rising rim, so a wide lens still has a horizon.
"""
from __future__ import annotations

import json
import math
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor

import numpy as np

W, H = 1280, 720
BASE_HEADING = 80.0   # as-shot camera heading, estimated (motion-spec.json camera.heading_deg)
SUN_AZ, SUN_EL = 62.9, 0.6
FOG_TOP = 0.27       # world height of the fog surface: valley floor 0.02-0.1, mid ridges stand in it, crest 0.6
UNIT_M = 4000.0 / 3.3  # metres per world unit: the as-shot fog range (4000 m) at the as-shot camera distance (3.3)

# name -> (label, heading deg, pitch deg down, hfov deg, camera distance from the bake centre or explicit position)
CAMERAS = {
    "as-shot": dict(label="As shot (reference, guide only)", heading=80.0, pitch=-3.0, hfov=72.0, pos=[0.0, 0.8, 3.3]),
    "orthogonal": dict(label="Orthogonal: 90 deg round the valley, across Marcus's line of sight", heading=170.0, pitch=-3.0, hfov=72.0, pos=[-3.3, 0.8, 0.0]),
    "top-down": dict(label="Top-down: oblique overhead, valley fog floor with ridges", heading=80.0, pitch=65.0, hfov=38.0, pos=[0.0, 4.0, 1.9]),
    "oblique-left": dict(label="Left oblique: camera turned 45 deg left of the as-shot heading", heading=35.0, pitch=-3.0, hfov=72.0, pos=[2.33, 0.8, 2.33]),
}

WIND = {  # speed m/s, from deg, range m (as-shot estimates), vy factor (px/s per m/s toward the camera)
    "fog": dict(speed=1.3, frm=50.0, rng=4000.0, ky=1.15, cap=18.0),
    "bank": dict(speed=4.2, frm=38.0, rng=25000.0, ky=-0.29, cap=18.0),
    "near": dict(speed=4.2, frm=38.0, rng=8000.0, ky=-0.65, cap=10.0),
}


def _ss(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def _screen_vectors(cam):
    """World wind -> screen px/s at 1280x720 for one camera (60x time-lapse). +x right, +y down."""
    hf = math.radians(cam["hfov"])
    px_rad = W / hf                      # the spec's convention (1018 px/rad for 72 deg)
    pitch = math.radians(cam["pitch"])
    top = abs(cam["pitch"]) > 45
    out = {}
    for k, w in WIND.items():
        if top and k != "fog":
            continue
        to = (w["frm"] + 180.0) % 360.0
        rel = math.radians(to - cam["heading"])
        lateral = w["speed"] * math.sin(rel)           # m/s, + = to the camera's right
        toward = -w["speed"] * math.cos(rel)           # m/s, + = approaching the camera
        rng = w["rng"]
        if top:  # camera ~3.1 world units from the fog: same metres per unit as the as-shot camera
            rng = 4.3 * UNIT_M  # camera to the fog floor along the view axis, world units
        vx = lateral / rng * px_rad * 60.0
        vy = toward / rng * px_rad * 60.0 * math.sin(abs(pitch)) if top else toward * w["ky"]
        raw = [round(vx, 2), round(vy, 2)]
        s = min(1.0, w["cap"] / max(abs(vx), 1e-6))
        out[k] = {"world_to_deg": round(to, 1), "relative_bearing_deg": round(to - cam["heading"], 1),
                  "lateral_ms": round(lateral, 2), "toward_camera_ms": round(toward, 2), "range_m": round(rng),
                  "raw_px_per_s": raw, "px_per_s": [round(vx * s, 2), round(vy * s, 2)], "capped": s < 1.0}
    return out


def _horizon_y(cam):
    tan_h = math.tan(math.radians(cam["hfov"]) / 2)
    tan_v = tan_h * 9 / 16
    return round(H / 2 - math.tan(math.radians(-cam["pitch"])) / tan_v * H / 2) if abs(cam["pitch"]) < 40 else None


def vikos_views_spec(args):
    out = args["out"]
    spec = {
        "note": "Cameras are ESTIMATED, not measured. The as-shot heading (80 deg) is itself an estimate (63-100); every other heading is relative to it.",
        "world": {"bake": "capture bake 07a477b (capsule-vikos), plates in assets/vikos-views", "x": "right", "y": "up",
                  "z": "toward the as-shot camera", "grid_span": 2.4, "as_shot_camera": [0, 0.8, 3.3], "fog_top_height": FOG_TOP,
                  "metres_per_unit": round(UNIT_M)},
        "wind_world": {"surface": "1.3 m/s from 50 deg (envelope, measured)", "700hpa": "4.2 m/s from 38 deg (reanalysis)",
                       "boundary_layer": "15-30 m until 07:00; fog stays in the valleys", "timelapse": 60},
        "sun": {"azimuth_deg": SUN_AZ, "elevation_deg": SUN_EL, "source": "envelope solar, measured"},
        "screen_vector_basis": "lateral = speed*sin(wind_to - heading), toward camera = -speed*cos(...); px/s = m/s / range * (1280/hfov_rad) * 60. "
                               "Ranges as the motion spec (fog 4000 m, bank 25000 m, near 8000 m). Vertical: fog +1.15 px/s per m/s toward the camera "
                               "(spec calibration), bank -0.29, near -0.65; top-down uses sin(pitch) ground foreshortening. Magnitudes capped at 18 (fog, bank) "
                               "and 10 (near cumulus) px/s, as the as-shot spec caps the near cumulus. +x right, +y down, 1280x720.",
        "views": {},
    }
    for name, c in CAMERAS.items():
        spec["views"][name] = {**c, "confidence": "estimated", "horizon_y_px_1280x720": _horizon_y(c), "screen_vectors": _screen_vectors(c)}
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    with open(out, "w") as fh:
        json.dump(spec, fh, indent=1)
    return {"views": out, "names": list(CAMERAS)}


# ------------------------------------------------------------------ guide render
def _remap(cv2, img, u, v, border):
    """cv2.remap over a flat list of points (the op wants a 2D map under 32767 on a side)."""
    n = len(u)
    pad = (-n) % 512
    uu = np.pad(u.astype(np.float32), (0, pad)).reshape(-1, 512)
    vv = np.pad(v.astype(np.float32), (0, pad)).reshape(-1, 512)
    r = cv2.remap(img, uu, vv, cv2.INTER_LINEAR, borderMode=border)
    return r.reshape(-1, *r.shape[2:])[:n] if r.ndim == 3 else r.ravel()[:n]


class _Ground:
    def __init__(self, height_png):
        import cv2
        self.cv2 = cv2
        im = cv2.imread(height_png, cv2.IMREAD_UNCHANGED)
        self.h = ((im[..., 2].astype(np.float32) * 256 + im[..., 1]) / 65535.0).astype(np.float32)
        self.n = self.h.shape[0]
        self.tex = cv2.GaussianBlur(self.h, (0, 0), 3)
        rng = np.random.default_rng(7)
        f = np.zeros((256, 256), np.float32)
        for k, a in ((6, 0.5), (12, 0.3), (24, 0.2)):
            f += a * cv2.resize(rng.random((k, k)).astype(np.float32), (256, 256), interpolation=cv2.INTER_CUBIC)
        self.fog_noise = f

    def uv(self, x, z):
        s = (self.n - 1) / 2.4
        return ((x + 1.2) * s).astype(np.float32), ((z + 1.2) * s).astype(np.float32)

    def height(self, x, z):
        cv2 = self.cv2
        u, v = self.uv(x, z)
        base = _remap(cv2, self.h, u, v, cv2.BORDER_REPLICATE)
        d = np.hypot(np.maximum(np.abs(x) - 1.2, 0), np.maximum(np.abs(z) - 1.2, 0))
        tx = _remap(cv2, self.tex, u * 0.55, v * 0.55 + 40, cv2.BORDER_WRAP)
        return base + 0.55 * _ss(d, 0, 3.0) * (0.35 + 0.9 * tx)

    def fog_n(self, x, z):
        u = ((x * 0.3 + 0.5) * 255).astype(np.float32)
        v = ((z * 0.3 + 0.5) * 255).astype(np.float32)
        return _remap(self.cv2, self.fog_noise, u, v, self.cv2.BORDER_WRAP)


def _rays(cam, w, h):
    r = math.radians(cam["heading"] - BASE_HEADING)
    p = math.radians(cam["pitch"])
    fwd_h = np.array([math.sin(r), 0.0, -math.cos(r)])
    right = np.array([math.cos(r), 0.0, math.sin(r)])
    f = fwd_h * math.cos(p) + np.array([0, -math.sin(p), 0])
    up = np.cross(right, f)
    up = up / np.linalg.norm(up)
    th = math.tan(math.radians(cam["hfov"]) / 2)
    tv = th * h / w
    sx = (np.arange(w) + 0.5) / w * 2 - 1
    sy = 1 - (np.arange(h) + 0.5) / h * 2
    X, Y = np.meshgrid(sx, sy)
    d = f[None, None] + X[..., None] * th * right[None, None] + Y[..., None] * tv * up[None, None]
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    return d.reshape(-1, 3).astype(np.float32)


def _sun_vec():
    r = math.radians(SUN_AZ - BASE_HEADING)
    e = math.radians(SUN_EL)
    return np.array([math.sin(r) * math.cos(e), math.sin(e), -math.cos(r) * math.cos(e)], np.float32)


def vikos_view_guide(args):
    import cv2
    spec = json.load(open(args["views"]))
    cam = spec["views"][args["view"]]
    out = args["out"]
    G = _Ground(args["height"])
    alb = cv2.cvtColor(cv2.imread(args["albedo"]), cv2.COLOR_BGR2RGB).astype(np.float32) / 255 if args.get("albedo") else None
    rw, rh = 640, 360
    d = _rays(cam, rw, rh)
    N = len(d)
    o = np.array(cam["pos"], np.float32)
    S = _sun_vec()
    tmax = 40.0

    hit = np.full(N, np.inf, np.float32)
    prev_t = np.zeros(N, np.float32)
    prev_diff = np.full(N, np.nan, np.float32)
    active = np.arange(N)
    t = 0.05
    while t < tmax and len(active):
        da = d[active]
        x, y, z = o[0] + da[:, 0] * t, o[1] + da[:, 1] * t, o[2] + da[:, 2] * t
        diff = y - G.height(x, z)
        pd = prev_diff[active]
        crossed = diff < 0
        first = crossed & ~np.isnan(pd)
        idx = active[first]
        if len(idx):
            a, b = pd[first], diff[first]
            hit[idx] = prev_t[idx] + (t - prev_t[idx]) * a / np.maximum(a - b, 1e-6)
        # a hit on the very first sample means the camera is under ground: treat as hit at t
        idx0 = active[crossed & np.isnan(pd)]
        hit[idx0] = t
        prev_t[active] = t
        prev_diff[active] = diff
        keep = ~crossed & ~((y > 1.7) & (da[:, 1] > 0))
        active = active[keep]
        t += max(0.015, 0.02 * t)

    hitm = np.isfinite(hit)
    T = np.where(hitm, hit, tmax).astype(np.float32)
    hx, hy, hz = o[0] + d[:, 0] * T, o[1] + d[:, 1] * T, o[2] + d[:, 2] * T

    # sky: gradient by elevation plus a warm glow toward the sun
    el = np.degrees(np.arcsin(np.clip(d[:, 1], -1, 1)))
    zen, mid, hor = np.array([128, 158, 208]) / 255, np.array([178, 196, 224]) / 255, np.array([248, 222, 196]) / 255
    k1 = _ss(el, 0, 12)[:, None]
    k2 = _ss(el, 8, 60)[:, None]
    sky = hor * (1 - k1) + mid * k1
    sky = sky * (1 - k2) + zen * k2
    cosang = np.clip(d @ S, -1, 1)
    glow = np.exp(-((np.degrees(np.arccos(cosang)) / 28.0) ** 2))[:, None] * np.array([1.0, 0.72, 0.60]) * 0.28
    sky = np.clip(sky + glow, 0, 1)

    # terrain
    e = 0.01
    gx = (G.height(hx + e, hz) - G.height(hx - e, hz)) / (2 * e)
    gz = (G.height(hx, hz + e) - G.height(hx, hz - e)) / (2 * e)
    n = np.stack([-gx, np.ones_like(gx), -gz], 1)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    lam = np.clip(n @ S, 0, 1)[:, None]
    base = np.array([40, 56, 58]) / 255
    if alb is not None:
        u, v = G.uv(hx, hz)
        inbox = ((np.abs(hx) < 1.2) & (np.abs(hz) < 1.2))[:, None]
        al = np.stack([_remap(cv2, np.ascontiguousarray(alb[..., c]), u, v, cv2.BORDER_REPLICATE) for c in range(3)], 1)
        base = np.where(inbox, base * 0.7 + al * 0.3 * 0.6, base)
    amb = np.array([0.40, 0.46, 0.58])
    ter = base * (amb + lam * np.array([1.5, 1.05, 0.75]))
    haze_c = np.array([176, 176, 200]) / 255
    ah = (1 - np.exp(-T * 0.16))[:, None]
    ter = ter * (1 - ah) + haze_c * ah
    col = np.where(hitm[:, None], ter, sky)

    # fog: flat soft layer at FOG_TOP, optical depth along the ray inside it (terrain pokes through where it is above the top)
    dy = d[:, 1]
    with np.errstate(divide="ignore", invalid="ignore"):
        ta = np.where(o[1] > FOG_TOP, np.where(dy < 0, (o[1] - FOG_TOP) / -dy, np.inf), 0.0)
        tb = np.where(dy > 0, np.where(o[1] < FOG_TOP, (FOG_TOP - o[1]) / dy, 0.0), np.inf)
    L = np.clip(np.minimum(tb, T) - ta, 0, None)
    L = np.where(np.isfinite(L), L, 0).astype(np.float32)
    ex, ez = o[0] + d[:, 0] * np.where(np.isfinite(ta), ta, 0), o[2] + d[:, 2] * np.where(np.isfinite(ta), ta, 0)
    fn = G.fog_n(ex, ez)
    sigma = 6.0 * (0.7 + 0.6 * fn)
    alpha = 1 - np.exp(-sigma * L)
    top, deep = np.array([222, 216, 226]) / 255, np.array([172, 174, 194]) / 255
    kt = np.exp(-L * 4.0)[:, None]
    fogc = deep * (1 - kt) + top * kt
    warm = np.clip(cosang, 0, 1)[:, None] ** 2 * np.array([0.05, 0.01, -0.02]) * 2.0
    fogc = np.clip(fogc + warm, 0, 1)
    col = col * (1 - alpha[:, None]) + fogc * alpha[:, None]

    img = np.clip(col.reshape(rh, rw, 3), 0, 1)
    img = cv2.resize(img, (W, H), interpolation=cv2.INTER_CUBIC)
    img = cv2.GaussianBlur(img, (0, 0), 0.8)
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    cv2.imwrite(out, cv2.cvtColor((np.clip(img, 0, 1) * 255).astype(np.uint8), cv2.COLOR_RGB2BGR))
    if args.get("mask_out"):
        ter_above = hitm & (hy > FOG_TOP + 0.01)
        sky_m = (~hitm) & (alpha < 0.15)
        m = np.stack([sky_m, alpha, ter_above], 1).astype(np.float32).reshape(rh, rw, 3)
        m = cv2.resize(m, (W, H), interpolation=cv2.INTER_LINEAR)
        cv2.imwrite(args["mask_out"], cv2.cvtColor((np.clip(m, 0, 1) * 255).astype(np.uint8), cv2.COLOR_RGB2BGR))
    return {"image": out, "view": args["view"], "hit_share": round(float(hitm.mean()), 3), "fog_mean_alpha": round(float(alpha.mean()), 3)}


# ------------------------------------------------------------------ contact sheet and scale
def _frame(path, t):
    import cv2
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 24
    cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
    ok, f = cap.read()
    if not ok:
        return None
    return cv2.cvtColor(f, cv2.COLOR_BGR2RGB)


def views_contact_sheet(args):
    """rows: [{label, guide, painted, video, gd}]; columns: guide, painted, video 0/4/8 s, gd 4 s."""
    import cv2
    from PIL import Image, ImageDraw
    tw = int(args.get("thumb_w", 320))
    th = tw * 9 // 16
    heads = ["guide", "painted", "0 s", "4 s", "8 s", "gradient domain 4 s"]
    lab = 150
    rows = args["rows"]
    sheet = Image.new("RGB", (lab + len(heads) * (tw + 4), 20 + len(rows) * (th + 4)), (18, 18, 18))
    d = ImageDraw.Draw(sheet)
    for c, hd in enumerate(heads):
        d.text((lab + c * (tw + 4) + 4, 4), hd, fill=(230, 230, 230))
    # Every cell is an independent read (a still or one video seek); cv2 lets go of the GIL while it decodes,
    # so they run on a small thread pool. Results keep their order, so the sheet is the same as before.
    def cell_jobs(row):
        jobs = []
        for key in ("guide", "painted"):
            p = row.get(key)
            jobs.append((lambda p=p: cv2.cvtColor(cv2.imread(p), cv2.COLOR_BGR2RGB)) if p and os.path.exists(p) else None)
        for t in (0, 4, 7.9):
            jobs.append((lambda t=t: _frame(row["video"], t)) if row.get("video") and os.path.exists(row["video"]) else None)
        jobs.append((lambda: _frame(row["gd"], 4)) if row.get("gd") and os.path.exists(row["gd"]) else None)
        return jobs

    with ThreadPoolExecutor(max_workers=max(2, min(6, (os.cpu_count() or 4) // 2))) as pool:
        futures = [[pool.submit(j) if j else None for j in cell_jobs(row)] for row in rows]
        loaded = [[f.result() if f else None for f in fs] for fs in futures]
    for r, row in enumerate(rows):
        y = 20 + r * (th + 4)
        d.text((6, y + 6), row["label"], fill=(230, 230, 230))
        cells = loaded[r]
        for c, im in enumerate(cells):
            if im is not None:
                sheet.paste(Image.fromarray(cv2.resize(im, (tw, th), interpolation=cv2.INTER_AREA)), (lab + c * (tw + 4), y))
    os.makedirs(os.path.dirname(args["out"]) or ".", exist_ok=True)
    sheet.save(args["out"])
    return {"image": args["out"], "size": list(sheet.size)}


def video_scale(args):
    src, out, width = args["src"], args["out"], int(args.get("width", 640))
    if os.path.exists(out) and not args.get("overwrite"):
        return {"video": out, "generated": False, "note": "exists"}
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", src, "-vf", f"scale={width}:-2:flags=lanczos", "-c:v", "libx264",
                    "-crf", str(args.get("crf", 18)), "-pix_fmt", "yuv420p", "-an", out], check=True)
    return {"video": out, "generated": True, "width": width}


STAGES = {"vikos_views_spec": vikos_views_spec, "vikos_view_guide": vikos_view_guide,
          "views_contact_sheet": views_contact_sheet, "video_scale": video_scale}
