"""r06-P colour-sampling grain (from Observatory film-sim/scripts/photograin.py, same maths, numpy only).
A share p of pixels takes one real colour from a Laplace-thrown position (dx of W sideways, dy of H vertically).
In OKLab: hue and chroma come from the thrown pixel; lightness is the original's, with lum_mix of the thrown lightness."""
import hashlib

import numpy as np


def s2l(a):
    a = a.astype(np.float32) / 255
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4).astype(np.float32)


def l2s(a):
    a = np.clip(a, 0, 1)
    return (np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(a, 1 / 2.4) - 0.055) * 255 + 0.5).astype(np.uint8)


M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], np.float32)
M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]], np.float32)
M1I, M2I = np.linalg.inv(M1), np.linalg.inv(M2)


def to_lab(l):
    return np.cbrt(l @ M1.T) @ M2.T


def from_lab(o):
    return np.clip((o @ M2I.T) ** 3 @ M1I.T, 0, 1)


def refl(v, n):
    v = np.abs(v)
    v = np.where(v > n - 1, 2 * (n - 1) - v, v)
    return np.clip(v, 0, n - 1)


def run(img, p=0.6, dx=0.03, dy=0.01, lum_mix=0.6, seed=""):
    H, W = img.shape[:2]
    rng = np.random.default_rng(int(hashlib.sha1(img[::97, ::97].tobytes() + seed.encode()).hexdigest()[:12], 16))
    lab = to_lab(s2l(img))
    vv, uu = np.mgrid[0:H, 0:W].astype(np.float32)
    hit = rng.random((H, W)) < p
    sx = refl(uu + hit * rng.laplace(0, dx * W, (H, W)), W).astype(np.int32)
    sy = refl(vv + hit * rng.laplace(0, dy * H, (H, W)), H).astype(np.int32)
    t = lab[sy, sx]
    out = t.copy()
    out[..., 0] = lab[..., 0] + lum_mix * (t[..., 0] - lab[..., 0])
    return l2s(from_lab(out))
