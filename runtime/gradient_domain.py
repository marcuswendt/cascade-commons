"""gradient_domain: method 06 (screened Poisson / DCT gradient domain, OKLab) applied to every frame of a clip.

Ported from Observatory/_attachments/evolved-reduction/scripts/t_gdstudy_lib.py (gd06, 'method 06 generalised').
Regions are built from the frame itself (fixed horizon for a locked camera): sky / cloud-fog / sea / land.

Temporal stability (fixed parameters on every frame, plus):
  - the per-region lightness medians, the low-frequency anchor (the DC / large-scale term of the solve) and the
    gradient threshold tau are all exponential moving averages over the clip, so tone does not pump;
  - optional flow-guided blend: the previous output is warped along Farneback flow and mixed in, weighted down
    where the warped previous input disagrees with this frame (occlusions, fast edges). Shapes still move with
    the clouds because the blend follows the flow.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import time

import numpy as np
import cv2
from PIL import Image
from scipy.fft import dctn, idctn

cv2.setNumThreads(8)

M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], np.float32)
M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]], np.float32)
M2i = np.linalg.inv(M2).astype(np.float32)
M1i = np.linalg.inv(M1).astype(np.float32)


def s2l(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)
def l2s(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055).astype(np.float32)
def srgb2lab(rgb): return (np.cbrt(s2l(rgb) @ M1.T) @ M2.T).astype(np.float32)
def lab2lin(lab): return ((lab @ M2i.T) ** 3) @ M1i.T
def lab2srgb(lab): return l2s(lab2lin(lab))
def lab2lch(lab): return lab[..., 0], np.hypot(lab[..., 1], lab[..., 2]), np.arctan2(lab[..., 2], lab[..., 1])
def lch2lab(L, C, h): return np.stack([L, C * np.cos(h), C * np.sin(h)], -1).astype(np.float32)


def gamut_fit(L, C, h, it=10):
    L = np.clip(L, 0, 1).astype(np.float32)
    C = np.maximum(C, 0).astype(np.float32)
    lo = np.zeros_like(C)
    hi = np.ones_like(C)
    ch, sh = np.cos(h), np.sin(h)

    def ok(t):
        lin = lab2lin(np.stack([L, C * t * ch, C * t * sh], -1))
        return np.all((lin >= -1e-4) & (lin <= 1 + 1e-4), -1)

    good = ok(np.ones_like(C))
    for _ in range(it):
        mid = (lo + hi) / 2
        g = ok(mid)
        lo = np.where(g, mid, lo)
        hi = np.where(g, hi, mid)
    t = np.where(good, 1.0, lo)
    return lab2srgb(np.stack([L, C * t * ch, C * t * sh], -1))


def gblur(x, s):
    s = max(s, 0.3)
    if s > 12:
        f = int(s // 6)
        h, w = x.shape[:2]
        sm = cv2.resize(x, (max(1, w // f), max(1, h // f)), interpolation=cv2.INTER_AREA)
        sm = cv2.GaussianBlur(sm, (0, 0), s / f, borderType=cv2.BORDER_REFLECT)
        return cv2.resize(sm, (w, h), interpolation=cv2.INTER_CUBIC).reshape(x.shape)
    return cv2.GaussianBlur(x, (0, 0), s, borderType=cv2.BORDER_REFLECT)


def s01(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


_EV = {}


def dct_solve(A_, gx, gy, lam):
    h, w = A_.shape
    div = np.zeros_like(A_)
    div += gx
    div[:, 1:] -= gx[:, :-1]
    div += gy
    div[1:, :] -= gy[:-1, :]
    if (h, w) not in _EV:
        _EV[(h, w)] = ((2 - 2 * np.cos(np.pi * np.arange(h) / h))[:, None] + (2 - 2 * np.cos(np.pi * np.arange(w) / w))[None, :]).astype(np.float32)
    ev = _EV[(h, w)]
    u = (lam * dctn(A_, type=2, norm='ortho', workers=8) - dctn(div, type=2, norm='ortho', workers=8)) / (lam + ev)
    return idctn(u, type=2, norm='ortho', workers=8).astype(np.float32)


def grads(x):
    gx = np.zeros_like(x)
    gy = np.zeros_like(x)
    gx[:, :-1] = x[:, 1:] - x[:, :-1]
    gy[:-1, :] = x[1:, :] - x[:-1, :]
    return gx, gy


def regions(lab, hz, bright):
    """sky above the (fixed) horizon; below it, bright low-chroma = cloud/fog, dark = land; 'sea' is unused for this scene."""
    H, W = lab.shape[:2]
    yy = (np.arange(H, dtype=np.float32)[:, None] / H) * np.ones((1, W), np.float32)
    L = cv2.GaussianBlur(lab[..., 0], (0, 0), 2.0)
    below = s01(yy, hz - 0.02, hz + 0.02)
    fog = s01(L, bright[0], bright[1]) * below
    land = (1 - fog) * below
    sky = 1 - below
    Wr = np.stack([sky, fog, np.zeros_like(sky), land])
    Wr = np.stack([cv2.GaussianBlur(w, (0, 0), 1.5) for w in Wr])
    return Wr / (Wr.sum(0) + 1e-6)


def rblur(X, s, Wg):
    o = np.zeros_like(X)
    for w in Wg:
        if w.sum() < 10:
            continue
        o += gblur(X * w[..., None], s) / np.clip(gblur(w, s), 1e-4, None)[..., None] * w[..., None]
    return o


class GD:
    """Method 06 with temporal state. One instance per clip; parameters never change between frames."""

    def __init__(self, KC=(1.9, 1.9, 2.2, 1.9), LG=(1.55, 1.55, 1.6, 1.55), Lgain=1.6, abgain=3.4, kc=0.8, core=(0.7, 3.0),
                 sig_anchor=90, sig_tex=5, lamk=5, hz=0.57, bright=(0.66, 0.78), ema=0.12, flow=0.35):
        self.__dict__.update(locals())
        del self.__dict__['self']
        self.med = None
        self.anchor = None
        self.tau = None
        self.prev_in = None
        self.prev_out = None

    def _ema(self, old, new):
        return new if old is None else old + (new - old) * self.ema

    def frame(self, rgb):
        lab = srgb2lab(rgb)
        H, W = lab.shape[:2]
        S = W / 5712
        Wg = regions(lab, self.hz, self.bright)
        L = lab[..., 0]
        med = np.array([float(np.median(L[w > 0.5])) if (w > 0.5).sum() > 100 else 0.5 for w in Wg], np.float32)
        self.med = self._ema(self.med, med)
        Wp = np.stack([cv2.GaussianBlur(w, (0, 0), max(1, 10 * S)) for w in Wg])
        Wp /= Wp.sum(0) + 1e-6
        pm = lambda v: sum(Wp[i] * v[i] for i in range(len(v)))
        low = rblur(lab, self.sig_anchor * S, Wg)
        Lh, Ch, hh = lab2lch(low)
        La = np.clip(pm(self.med) + (Lh - pm(self.med)) * pm(self.LG), 0.10, 0.97)
        Ca = Ch * pm(self.KC) * self.kc
        anchor = lch2lab(La, Ca, hh)
        self.anchor = self._ema(self.anchor, anchor)   # DC / large-scale term follows a moving average
        anchor = self.anchor
        sm = cv2.GaussianBlur(lab, (0, 0), max(0.6, self.sig_tex * S))
        lam = (self.lamk * np.pi / W) ** 2
        out = np.zeros_like(lab)
        gx, gy = grads(sm[..., 0])
        mag = np.hypot(gx, gy)
        self.tau = self._ema(self.tau, float(np.percentile(mag, 88)))
        tau = self.tau
        lg = self.Lgain * s01(mag, self.core[0] * tau, self.core[1] * tau)
        out[..., 0] = dct_solve(anchor[..., 0], gx * lg, gy * lg, lam)
        for ch in (1, 2):
            gx, gy = grads(sm[..., ch])
            out[..., ch] = dct_solve(anchor[..., ch], gx * self.abgain, gy * self.abgain, lam)
        Lo, Co, ho = lab2lch(out)
        res = gamut_fit(np.clip(Lo, 0.08, 0.98), Co, ho)
        # flow-guided blend with the previous output
        if self.flow > 0 and self.prev_in is not None:
            g0 = cv2.cvtColor((self.prev_in * 255).astype(np.uint8), cv2.COLOR_RGB2GRAY)
            g1 = cv2.cvtColor((rgb * 255).astype(np.uint8), cv2.COLOR_RGB2GRAY)
            fl = cv2.calcOpticalFlowFarneback(g1, g0, None, 0.5, 4, 25, 3, 5, 1.1, 0)   # for each pixel of this frame, where it was
            gridx, gridy = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))
            mx, my = gridx + fl[..., 0], gridy + fl[..., 1]
            wprev = cv2.remap(self.prev_out, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            win = cv2.remap(self.prev_in, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            err = cv2.GaussianBlur(np.abs(win - rgb).mean(-1), (0, 0), 2)
            b = self.flow * (1 - s01(err, 0.02, 0.08))[..., None]
            res = res * (1 - b) + wprev * b
        self.prev_in = rgb
        self.prev_out = res.astype(np.float32)
        return res


def _probe(path):
    import json
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate",
                        "-of", "json", path], capture_output=True, text=True, check=True)
    s = json.loads(r.stdout)["streams"][0]
    n, d = s["r_frame_rate"].split("/")
    return s["width"], s["height"], float(n) / float(d)


def gradient_domain_video(args):
    """src mp4 -> frames_dir/gd_0001.png... and out mp4. t0/t1 trim (seconds), width resizes (0 = native)."""
    src, out = args["src"], args["out"]
    frames_dir = args["frames_dir"]
    if os.path.exists(out):
        return {"video": out, "generated": False, "note": "exists"}
    w0, h0, fps = _probe(src)
    width = int(args.get("width", 0) or 0)
    t0, t1 = float(args.get("t0", 0) or 0), float(args.get("t1", 0) or 0)
    P = {k: args[k] for k in ("Lgain", "abgain", "kc", "sig_anchor", "sig_tex", "lamk", "hz", "ema", "flow") if k in args}
    for k in ("KC", "LG", "core", "bright"):
        if k in args:
            P[k] = tuple(args[k])
    tmp = os.path.join("renders", "_gd_tmp", os.path.basename(out))
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    os.makedirs(frames_dir, exist_ok=True)
    cmd = ["ffmpeg", "-v", "error"]
    if t0:
        cmd += ["-ss", str(t0)]
    cmd += ["-i", src]
    if t1:
        cmd += ["-t", str(t1 - t0)]
    if width:
        cmd += ["-vf", f"scale={width}:-2:flags=lanczos"]
    subprocess.run(cmd + [os.path.join(tmp, "in_%04d.png")], check=True)
    names = sorted(f for f in os.listdir(tmp) if f.startswith("in_"))
    gd = GD(**P)
    times = []
    for i, name in enumerate(names):
        rgb = np.asarray(Image.open(os.path.join(tmp, name)).convert("RGB")).astype(np.float32) / 255
        t = time.time()
        res = gd.frame(rgb)
        times.append(time.time() - t)
        Image.fromarray((np.clip(res, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(frames_dir, "gd_%04d.png" % (i + 1)))
        os.remove(os.path.join(tmp, name))
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", str(fps), "-i", os.path.join(frames_dir, "gd_%04d.png"),
                    "-c:v", "libx264", "-crf", str(args.get("crf", 14)), "-pix_fmt", "yuv420p", out], check=True)
    shutil.rmtree(tmp, ignore_errors=True)
    return {"video": out, "generated": True, "frames": len(names), "sec_per_frame": round(float(np.mean(times)), 2), "fps": fps, "params": P}
