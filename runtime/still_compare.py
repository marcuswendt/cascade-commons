"""image-compare metrics (kitchen print, 25 Nov 2026). Reference A vs test B, both float32 sRGB 0-1, same size.
Components (each 0-1, 1 = identical):
  s_dE    = 1 - min(1, mean OKLab dE / 10)         dE = 100 * euclidean OKLab distance, optional gaussian blur first (blur_sigma)
  s_ssim  = SSIM on OKLab L (gaussian window 11, sigma 1.5, K1 .01 K2 .03)
  s_reg   = 1 - mean over regions (sky, fog, ridges, forest) of the total-variation distance (0.5 * sum |h1-h2|) of the L histogram
            (64 bins, 0-1) and of the chroma histogram (64 bins, 0-0.4); each region by mask > 0.5
  s_grain = 1 - min(1, mean |log10 P_A(f) - log10 P_B(f)| over 24 log-spaced radial bins) of the radial power spectrum of
            L - gauss(L, 2) (hann window, 4 patches 512 px)   [only when grain=True]
Composite (percent): grain=True: 100*(0.30 s_dE + 0.30 s_ssim + 0.20 s_reg + 0.20 s_grain); grain=False: 100*(0.40 s_dE + 0.40 s_ssim + 0.20 s_reg).
"""
from __future__ import annotations
import numpy as np, cv2

M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], np.float32)
M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]], np.float32)


def oklab(rgb):
    a = np.clip(rgb, 0, 1).astype(np.float32)
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4).astype(np.float32)
    return np.cbrt(lin @ M1.T) @ M2.T


def ssim(a, b, sigma=1.5):
    a = a.astype(np.float64); b = b.astype(np.float64)
    g = lambda x: cv2.GaussianBlur(x, (0, 0), sigma, borderType=cv2.BORDER_REFLECT)
    mu_a, mu_b = g(a), g(b)
    saa, sbb, sab = g(a * a) - mu_a ** 2, g(b * b) - mu_b ** 2, g(a * b) - mu_a * mu_b
    c1, c2 = 0.01 ** 2, 0.03 ** 2
    s = ((2 * mu_a * mu_b + c1) * (2 * sab + c2)) / ((mu_a ** 2 + mu_b ** 2 + c1) * (saa + sbb + c2))
    return float(s.mean()), s.astype(np.float32)


def _tv(x, y, rng, bins=64):
    if x.size < 50: return 0.0
    h1 = np.histogram(x, bins, rng)[0].astype(np.float64); h2 = np.histogram(y, bins, rng)[0].astype(np.float64)
    return 0.5 * float(np.abs(h1 / max(h1.sum(), 1) - h2 / max(h2.sum(), 1)).sum())


def radial_psd(L, nb=24, patch=512, n=4):
    h, w = L.shape; p = min(patch, h, w) // 2 * 2
    ys = np.linspace(0, h - p, 2).astype(int); xs = np.linspace(0, w - p, 2).astype(int)
    win = np.outer(np.hanning(p), np.hanning(p)).astype(np.float32)
    fy = np.fft.fftfreq(p)[:, None]; fx = np.fft.fftfreq(p)[None, :]; fr = np.sqrt(fx ** 2 + fy ** 2)
    edges = np.geomspace(0.03, 0.5, nb + 1); idx = np.digitize(fr.ravel(), edges) - 1
    acc = np.zeros(nb); k = 0
    for y in ys:
        for x in xs:
            t = L[y:y + p, x:x + p]; t = (t - t.mean()) * win
            P = np.abs(np.fft.fft2(t)) ** 2
            acc += np.array([P.ravel()[idx == i].mean() if (idx == i).any() else 1e-12 for i in range(nb)]); k += 1
    return acc / k


def compare(A, B, regions=None, blur_sigma=0.0, grain=True, grain_ref=None):
    """A, B float32 sRGB 0-1 (H,W,3). regions {name: float mask (H,W)}. blur_sigma: gaussian applied to both for dE/SSIM/regions
    (grain is random, so compare blurred); the grain spectrum is always taken from the unblurred pair. Returns dict + heatmap."""
    A = np.ascontiguousarray(A, np.float32); B = np.ascontiguousarray(B, np.float32)
    la, lb = oklab(A), oklab(B)
    LA, LB = la, lb
    if blur_sigma > 0:
        LA = cv2.GaussianBlur(la, (0, 0), blur_sigma); LB = cv2.GaussianBlur(lb, (0, 0), blur_sigma)
    dE = 100 * np.sqrt(((LA - LB) ** 2).sum(-1))
    sdE = 1 - min(1.0, float(dE.mean()) / 10)
    sm, smap = ssim(LA[..., 0], LB[..., 0])
    reg = {}
    ca = np.hypot(LA[..., 1], LA[..., 2]); cb = np.hypot(LB[..., 1], LB[..., 2])
    for n, m in (regions or {}).items():
        mk = m > 0.5
        if mk.sum() < 50: continue
        reg[n] = {'L': _tv(LA[..., 0][mk], LB[..., 0][mk], (0, 1)), 'C': _tv(ca[mk], cb[mk], (0, 0.4)), 'frac': float(mk.mean())}
    sreg = 1 - (float(np.mean([v for r in reg.values() for v in (r['L'], r['C'])])) if reg else 0.0)
    out = {'dE': float(dE.mean()), 's_dE': sdE, 'ssim': sm, 's_reg': sreg, 'regions': reg}
    if grain:
        gr = lambda l: l[..., 0] - cv2.GaussianBlur(l[..., 0], (0, 0), 2)
        pa, pb = radial_psd(gr(la)), radial_psd(gr(lb))
        d = float(np.mean(np.abs(np.log10(pa + 1e-12) - np.log10(pb + 1e-12))))
        out['grain_dlog'] = d; out['s_grain'] = 1 - min(1.0, d)
        out['score'] = 100 * (0.30 * sdE + 0.30 * sm + 0.20 * sreg + 0.20 * out['s_grain'])
    else:
        out['score'] = 100 * (0.40 * sdE + 0.40 * sm + 0.20 * sreg)
    # structural-only score (the gate for 'blurred/structural')
    out['structural'] = 100 * (0.40 * sdE + 0.40 * sm + 0.20 * sreg)
    heat = np.clip(dE / 10, 0, 1) * 0.6 + (1 - np.clip(smap, 0, 1)) * 0.4
    return out, heat.astype(np.float32)


def heat_rgb(h):
    h = np.clip(h, 0, 1)
    return cv2.applyColorMap((h * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)[..., ::-1].astype(np.float32) / 255
