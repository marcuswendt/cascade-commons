"""Still-image look library for commons (numpy + opencv + scipy). General image operations on float32 sRGB arrays (H, W, 3, 0..1):
OKLab conversions, still-image gradient domain (method 06), region masks, tone alignment, soft-light volume, three-layer dissolve,
photograin. Ported from earlier film-sim study scripts (dissolve3, photograin, foreground, print47) and evolved-reduction (t_align_vikos).
Every operation works at any size; pixel parameters are given at a 5712 px wide reference and scale with the image width."""
from __future__ import annotations

import numpy as np
import cv2

import gradient_domain as G
from gradient_domain import srgb2lab, lab2srgb, lab2lch, lch2lab, gamut_fit, gblur, s01, rblur, dct_solve, grads

REF_W = 5712


def scale(w):
    return w / REF_W


def feather(m, px):
    return np.clip(gblur(m.astype(np.float32), px), 0, 1) if px > 0.3 else m.astype(np.float32)


# ---------------------------------------------------------------- gradient domain (method 06, one still)
def gradient_domain(rgb, W3, KC=(1.9, 3.5, 2.6), LG=1.55, Lgain=1.6, abgain=3.4, kc=0.8, core=(0.7, 3.0),
                    sig_anchor=90, sig_tex=5, lamk=5):
    """Screened Poisson in OKLab. W3 = (sky, mist, land) region weights summing to ~1. Per-region chroma gain on the anchor."""
    lab = srgb2lab(rgb)
    H, W = lab.shape[:2]
    S = scale(W)
    Wg = np.stack(W3).astype(np.float32)
    Wg = Wg / (Wg.sum(0) + 1e-6)
    L = lab[..., 0]
    med = np.array([float(np.median(L[w > 0.5])) if (w > 0.5).sum() > 100 else 0.5 for w in Wg], np.float32)
    Wp = np.stack([gblur(w, 10 * S) for w in Wg])
    Wp /= Wp.sum(0) + 1e-6
    pm = lambda v: sum(Wp[i] * v[i] for i in range(len(v)))
    low = rblur(lab, sig_anchor * S, Wg)
    Lh, Ch, hh = lab2lch(low)
    La = np.clip(pm(med) + (Lh - pm(med)) * LG, 0.10, 0.97)
    anchor = lch2lab(La, Ch * pm(KC) * kc, hh)
    del low, Lh, Ch, hh
    sm = cv2.GaussianBlur(lab, (0, 0), max(0.6, sig_tex * S))
    lam = (lamk * np.pi / W) ** 2
    out = np.zeros_like(lab)
    gx, gy = grads(sm[..., 0])
    tau = float(np.percentile(np.hypot(gx, gy)[::4, ::4], 88))
    lg = Lgain * s01(np.hypot(gx, gy), core[0] * tau, core[1] * tau)
    out[..., 0] = dct_solve(anchor[..., 0], gx * lg, gy * lg, lam)
    for ch in (1, 2):
        gx, gy = grads(sm[..., ch])
        out[..., ch] = dct_solve(anchor[..., ch], gx * abgain, gy * abgain, lam)
    Lo, Co, ho = lab2lch(out)
    return gamut_fit(np.clip(Lo, 0.08, 0.98), Co, ho)


# ---------------------------------------------------------------- region masks
def build_masks(rgb, disp, seg, feather_px=None, hz_soft=6.0, whites=(0.80, 0.90), near=(0.30, 0.55)):
    """seg: dict of coarse model masks in 0..1 at the image size (sky, cloud, fog, horizon). disp: depth (bigger = nearer), image size.
    Returns dict name -> float32 map. All pixel sizes are at 5712 px wide and scale with the image."""
    feather_px = feather_px or {}
    lab = srgb2lab(rgb)
    H, W = lab.shape[:2]
    S = scale(W)
    L = cv2.GaussianBlur(lab[..., 0], (0, 0), 2 * S)
    C = cv2.GaussianBlur(np.hypot(lab[..., 1], lab[..., 2]), (0, 0), 2 * S)
    a = cv2.GaussianBlur(lab[..., 1], (0, 0), 2 * S)
    yy = np.arange(H, dtype=np.float32)[:, None]
    hm = seg['horizon']
    colw = hm.sum(0)
    yh = (hm * yy).sum(0) / np.maximum(colw, 1e-3)
    ok = colw > 0.5 * colw.max()
    yh = np.interp(np.arange(W), np.arange(W)[ok], yh[ok]) if ok.any() else np.full(W, H * 0.5)
    yh = cv2.GaussianBlur(yh.astype(np.float32).reshape(1, -1), (0, 0), 40 * S).ravel()
    below = s01(yy - yh[None, :] - 0 * S, -hz_soft * S, hz_soft * S).astype(np.float32)
    above = 1 - below
    sky_m = np.clip(seg['sky'] * above, 0, 1)
    cloud_m = np.clip(seg['cloud'] * above, 0, 1)
    white = (s01(L, *whites) * (1 - s01(C, 0.035, 0.07))).astype(np.float32)
    warm = (s01(a, 0.008, 0.025) * s01(C, 0.03, 0.07)).astype(np.float32)
    sunrise = above * warm
    cloud_white = above * white
    gaps = np.clip(sky_m * (1 - 0.6 * cloud_m), 0, 1) * (1 - white) * (1 - sunrise)
    fogm = seg['fog']
    mist = below * np.maximum(fogm * s01(L, 0.35, 0.60), s01(L, 0.58, 0.74) * (1 - s01(C, 0.05, 0.10)))
    land = below * (1 - mist)
    # depth rank among the land pixels only (below the horizon, not mist): 0 = farthest ridge, 1 = nearest tree
    sel = ((below > 0.5) & (mist < 0.5))[::3, ::3]
    samp = np.sort(disp[::3, ::3][sel])
    rk = np.interp(disp, samp, np.linspace(0, 1, samp.size)).astype(np.float32)
    rk = cv2.GaussianBlur(rk, (0, 0), 6 * S)
    nearm = s01(rk, *near)
    out = {'depth': rk, 'sky': np.clip(above * (1 - 0.0), 0, 1), 'clouds_white': cloud_white, 'sunrise': sunrise, 'gaps': gaps,
           'mist': mist, 'ridges': land * (1 - nearm), 'forest_fg': land * nearm, 'whites': white, 'land': land}
    for k in out:
        out[k] = np.clip(feather(out[k], feather_px.get(k, 4.0) * S), 0, 1).astype(np.float32)
    return out


# ---------------------------------------------------------------- tone, warmth
def oklab_tone(rgb, M, warmth=0.0, w_mist=1.0, w_gaps=1.0, w_sunrise=0.5, chroma=1.0, hold=0.9,
               l_range=(0.382, 0.890), share=0.0, warm_hue_deg=55.0):
    """Warmth added along a warm hue where the masks say (mist, sky gaps, sunrise), chroma gain, and a share of the way to the
    Vikos L range (percentiles 1/99 -> 0.382/0.890). Whites are held: both changes fade out where the whites mask is 1 (hold = strength)."""
    lab = srgb2lab(rgb)
    keep = 1 - hold * M['whites']
    if share > 0:
        L = lab[..., 0]
        a0, a1 = np.percentile(L[::3, ::3], [1, 99])
        t0, t1 = a0 + share * (l_range[0] - a0), a1 + share * (l_range[1] - a1)
        Ln = t0 + (L - a0) * (t1 - t0) / (a1 - a0)
        lab[..., 0] = L + (Ln - L) * keep
    if warmth > 0 or chroma != 1:
        w = np.clip(w_mist * M['mist'] + w_gaps * M['gaps'] + w_sunrise * M['sunrise'], 0, 1) * keep
        ang = np.deg2rad(warm_hue_deg)
        g = 1 + (chroma - 1) * keep + 0.25 * warmth * w
        lab[..., 1] = lab[..., 1] * g + warmth * w * 0.035 * np.cos(ang)
        lab[..., 2] = lab[..., 2] * g + warmth * w * 0.035 * np.sin(ang)
    Lo, Co, ho = lab2lch(lab)
    return gamut_fit(np.clip(Lo, 0.0, 1.0), Co, ho)


# ---------------------------------------------------------------- volume layer
def soft_volume(photo, anchor, M, sigma=45, chroma=1.35, contrast=1.15):
    """The 'block of light': the region-masked low-frequency of the amplified layer, chroma lifted. No edges, no texture."""
    lab = srgb2lab(anchor)
    S = scale(lab.shape[1])
    Wg = np.stack([M['sky'] * (1 - M['mist']), M['mist'], M['land']])
    low = rblur(lab, sigma * S, Wg)
    L = low[..., 0]
    m = np.median(L[::4, ::4])
    low[..., 0] = m + (L - m) * contrast
    low[..., 1:] *= chroma
    Lo, Co, ho = lab2lch(low)
    return gamut_fit(np.clip(Lo, 0.08, 0.98), Co, ho)


# ---------------------------------------------------------------- three-layer dissolve
def smooth_noise(shape, rng, scales=((400, 1.0), (120, 0.5), (30, 0.25)), S=1.0):
    n = np.zeros(shape, np.float32)
    for s, a in scales:
        s = max(2, round(s * S))
        z = cv2.resize(rng.standard_normal((shape[0] // s + 2, shape[1] // s + 2)).astype(np.float32), shape[::-1], interpolation=cv2.INTER_CUBIC)
        n += a * z
    return n / 1.75


def dissolve_field(M, strength, k_mist=0.95, k_gaps=0.85, k_sunrise=0.22, k_forest=0.30, k_ridges=0.0, k_clouds=0.05, drift=0.10, seed=11, smooth=25):
    H, W = M['mist'].shape
    S = scale(W)
    rng = np.random.default_rng(seed)
    d = (k_mist * M['mist'] + k_gaps * M['gaps'] + k_sunrise * M['sunrise'] + k_forest * M['forest_fg'] + k_ridges * M['ridges']
         + k_clouds * M['clouds_white'])
    d = np.clip(d, 0, 1)
    d = d + drift * smooth_noise((H, W), rng, S=S) * np.clip(d * 3, 0, 1)
    d = np.clip(gblur(np.clip(d, 0, 1), smooth * S), 0, 1) * strength
    return np.clip(d, 0, 1).astype(np.float32)


def dissolve3(photo, amp, vol, d, seed=11):
    """Per pixel: d=0 the photo's own pixel, ~0.5 the amplified one, 1 the volume. Picked by dither, never blended."""
    H, W = d.shape
    rng = np.random.default_rng(seed + 1)
    u = rng.random((H, W), dtype=np.float32)
    wp = np.clip(1 - 2 * d, 0, 1)
    wv = np.clip(2 * d - 1, 0, 1)
    pick_p = (u < wp)[..., None]
    pick_v = (u > 1 - wv)[..., None]
    return np.where(pick_p, photo, np.where(pick_v, vol, amp)).astype(np.float32)


# ---------------------------------------------------------------- r06 photograin with per-region amount
def refl(v, n):
    v = np.abs(v)
    v = np.where(v > n - 1, 2 * (n - 1) - v, v)
    return np.clip(v, 0, n - 1)


GRAIN_AMOUNTS = {'mist': 0.08, 'gaps': 0.15, 'sunrise': 0.3, 'forest_fg': 1.0, 'ridges': 1.0, 'clouds_white': 0.08, 'land': 0.7}


def grain_mask(rgb, M, strength=1.0, amounts=None, white_cut=0.9, bright_from=0.55, bright_to=0.78, bright_cut=0.97):
    """Where the grain may fall, 0..1: the per-region amounts (full on forest, ridges and land shadow; a little on sunrise and gaps; almost none on
    mist and white cloud), cut again where the `whites` mask holds and where the local (blurred) lightness is high (L above bright_from..bright_to),
    then scaled by strength. This is also the inspectable grain mask."""
    amt = dict(GRAIN_AMOUNTS)
    amt.update(amounts or {})
    amount = np.clip(sum(amt[k] * M[k] for k in amt), 0, 1)
    import cv2
    H, W = amount.shape
    small = cv2.resize(np.ascontiguousarray(rgb), (W // 8, H // 8), interpolation=cv2.INTER_AREA)
    L = cv2.GaussianBlur(srgb2lab(small)[..., 0], (0, 0), 6 * scale(W) / 1.0)  # local lightness: haze and pale sky are bright over an area, shadows are not
    L = cv2.resize(L, (W, H), interpolation=cv2.INTER_LINEAR)
    amount = amount * (1 - white_cut * M['whites']) * (1 - bright_cut * s01(L, bright_from, bright_to))
    return (np.clip(amount, 0, 1) * min(1.0, strength * 1.4)).astype(np.float32)


def photograin(rgb, M, d, strength=1.0, p=0.6, dx=0.03, dy=0.01, lum_mix=0.6, amounts=None, reach=0.6, max_lum_mix=0.85,
               white_floor=0.025, seed=5, band=512, chroma=0.0, amount=None):
    """r06 colour-sampling grain, drawn at the image's own resolution. A pixel takes part of the lightness (lum_mix) from a Laplace-thrown
    neighbour; p, the throw and lum_mix grow with the dissolve field d towards the extreme (0.98, 0.22 W / 0.07 H). The per-pixel `amount`
    (grain_mask) multiplies p. `chroma` is the share of thrown colour (hue and chroma) kept: 0 = luminance-only grain, no coloured speckle.
    Ridges also get a short throw. In the sky whites the lightness never drops more than `white_floor`."""
    H, W = d.shape
    rng = np.random.default_rng(seed)
    if amount is None:
        amount = grain_mask(rgb, M, strength, amounts)
    lab = srgb2lab(rgb)
    out = np.empty_like(lab)
    for y0 in range(0, H, band):
        y1 = min(H, y0 + band)
        sl = slice(y0, y1)
        dd = d[sl]
        pe = (p + (0.98 - p) * dd) * amount[sl]
        sh = (1 - 0.85 * M['ridges'][sl])
        dxe = (dx + (0.22 - dx) * dd * reach) * sh
        dye = (dy + (0.07 - dy) * dd * reach) * sh
        lm = np.minimum(lum_mix + (1.0 - lum_mix) * dd, max_lum_mix)
        vv, uu = np.mgrid[y0:y1, 0:W].astype(np.float32)
        hit = rng.random((y1 - y0, W), dtype=np.float32) < pe
        sx = refl(uu + hit * rng.laplace(0, 1, (y1 - y0, W)).astype(np.float32) * dxe * W, W).astype(np.int32)
        sy = refl(vv + hit * rng.laplace(0, 1, (y1 - y0, W)).astype(np.float32) * dye * H, H).astype(np.int32)
        base = lab[sl]
        t = lab[sy, sx]
        o = base.copy()
        o[..., 0] = base[..., 0] + lm * (t[..., 0] - base[..., 0])
        if chroma > 0:
            o[..., 1:] = base[..., 1:] + chroma * (t[..., 1:] - base[..., 1:])
        wh = M['clouds_white'][sl]
        o[..., 0] = np.maximum(o[..., 0], base[..., 0] - white_floor - 10 * (1 - s01(wh, 0.2, 0.6)))  # sky whites: at most white_floor darker
        out[sl] = o
    Lo, Co, ho = lab2lch(out)
    return gamut_fit(np.clip(Lo, 0, 1), Co, ho)


# =================================================================== p47 recipe (25 Nov 2026): faithful port of the Vikos p47 plate
# Ported from earlier film-sim study scripts: photograin.py (OKLab, refl), foreground.py (field), horizon.py (run), print47.py (geometry),
# print46_arrival.py lines 76-103 (the round 7 F_E-tuned volume). Sizes are in SOURCE pixels (5712 x 4284 frame) so a layer at any
# resolution keeps the same stroke size; `px` = layer pixels per source pixel.
_OK1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], np.float32)
_OK2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]], np.float32)
_OK1i, _OK2i = np.linalg.inv(_OK2).T, np.linalg.inv(_OK1).T


def ok_fwd(rgb01):
    """sRGB 0-1 -> OKLab (photograin.s2l + to_lab)."""
    a = np.clip(rgb01, 0, 1).astype(np.float32)
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4).astype(np.float32)
    return np.cbrt(lin @ _OK1.T) @ _OK2.T


def ok_inv(lab, quant=False):
    """OKLab -> sRGB 0-1 (photograin.from_lab + l2s); quant=True rounds to 8 bit exactly like l2s."""
    a = np.clip(((lab @ _OK1i) ** 3) @ _OK2i, 0, 1)
    s = np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(a, 1 / 2.4) - 0.055)
    return ((s * 255 + 0.5).astype(np.uint8).astype(np.float32) / 255) if quant else s.astype(np.float32)


def ss_poly(x, a=0.0, b=1.0):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur_ds(a, sx, sy, f=4):
    """round7-window/window.py blur: area-downsample x f, gaussian (sx/f, sy/f), cubic back up."""
    s = cv2.resize(a, (a.shape[1] // f, a.shape[0] // f), interpolation=cv2.INTER_AREA)
    s = cv2.GaussianBlur(s, (0, 0), sigmaX=sx / f, sigmaY=sy / f)
    return cv2.resize(s, (a.shape[1], a.shape[0]), interpolation=cv2.INTER_CUBIC)


def block_of_light(photo, amp, disp, Lv, gs=0.7115, soft=110.0, smear=(420.0, 40.0), smear_n=None, near=(0.45, 0.35), near_blur=60.0,
                   push=1.25, l_photo=0.55, mix=0.8, lv_chroma=1.15, lv_l=0.3, lv_lift=0.05, ground=None, ref_box=None, return_parts=False, lv_lab=None):
    """The 'block of light' (round 7 F_E-tuned volume). photo, amp, Lv: sRGB 0-1 (H,W,3) on one grid; disp: (H,W) depth.
    All sizes in source px; gs = recipe-grid px per source px (0.7115 = the 2350 px grid on the 3303 px window, `px` of the layers = 1).
    Steps (OKLab): soft_n = blur(photo, soft); smear_a = blur(amp, smear); smear_n = blur(photo, smear);
    nr = smoothstep((depth(2-98%) blurred - .45)/.35); c = smear_a with L = l_photo*smear_n.L + (1-l_photo)*smear_a.L, ab * push;
    dd = c(1-nr) + soft_n nr (chroma of soft_n x1.1); t = mix(1-nr); f.ab = dd.ab(1-t) + Lv.ab t lv_chroma;
    f.L = .7 dd.L + lv_l Lv.L + lv_lift (1-nr); near ground: f = f(1-.7nr) + gg .7nr, gg = soft_n with chroma ground[0], L*ground[1]+ground[2]
    (Hellenic ground=(0.6, 0.85, 0.12); None keeps soft_n as is, the Arrival variant). ref_box (x0,y0,x1,y1) in layer px: percentiles are taken there."""
    H, W = photo.shape[:2]
    GW, GH = round(W * gs), round(H * gs)
    g = lambda a: cv2.resize(np.ascontiguousarray(a, np.float32), (GW, GH), interpolation=cv2.INTER_AREA)
    Ln, La = ok_fwd(g(photo)), ok_fwd(g(amp))
    Lvv = lv_lab if lv_lab is not None else ok_fwd(np.clip(cv2.resize(np.ascontiguousarray(Lv, np.float32), (GW, GH), interpolation=cv2.INTER_LANCZOS4), 0, 1))
    soft_n = blur_ds(Ln, soft, soft); smear_a = blur_ds(La, *smear); smear_nn = blur_ds(Ln, *(smear_n or smear))
    d = g(disp[..., None] if disp.ndim == 2 else disp)
    if d.ndim == 3: d = d[..., 0]
    if ref_box:
        x0, y0, x1, y1 = (round(v * gs) for v in ref_box); ref = d[y0:y1, x0:x1]
    else: ref = d
    lo, hi = np.percentile(ref, 2), np.percentile(ref, 98)
    d = np.clip((d - lo) / (hi - lo), 0, 1)
    d = blur_ds(d[..., None].repeat(3, 2), near_blur, near_blur)[..., 0]
    nr = ss_poly((d - near[0]) / near[1])[..., None]
    c = smear_a.copy(); c[..., 0] = smear_nn[..., 0] * l_photo + smear_a[..., 0] * (1 - l_photo); c[..., 1:] *= push
    dd = c * (1 - nr) + soft_n * nr; dd[..., 1:] = c[..., 1:] * (1 - nr) + soft_n[..., 1:] * nr * 1.1
    t = (1 - nr) * mix
    f = dd.copy(); f[..., 1:] = dd[..., 1:] * (1 - t) + Lvv[..., 1:] * t * lv_chroma
    f[..., 0] = dd[..., 0] * 0.7 + Lvv[..., 0] * lv_l + lv_lift * (1 - nr[..., 0])
    gg = soft_n.copy()
    if ground is not None:
        gg[..., 1:] *= ground[0]; gg[..., 0] = gg[..., 0] * ground[1] + ground[2]
    f = f * (1 - nr * 0.7) + gg * nr * 0.7
    out = cv2.resize(ok_inv(f), (W, H), interpolation=cv2.INTER_CUBIC)
    out = np.clip(out, 0, 1)
    if return_parts: return out, {'near': cv2.resize(nr[..., 0], (W, H)), 'dd': dd, 'nr': nr, 'gg': gg, 'gs': gs, 'mix': mix}
    return out


def block_of_light_infer_lv(target, photo, amp, disp, gs=0.7115, ground=(0.6, 0.85, 0.12), lv_chroma=1.15, lv_l=0.3, lv_lift=0.05, fill_sigma=300.0, iters=0, **kw):
    """Solve the recipe for Lv. The block-of-light colour of the Hellenic volume (a particle render) is not on disk, so find the Lv that makes
    block_of_light(photo, amp, disp, Lv) reproduce `target` (sRGB 0-1, the window L_volume): invert the final ground blend, the L and ab mixes.
    Where the colour weight t = mix(1-nr) is small (near ground) Lv is unconstrained and is filled by a weighted blur (fill_sigma, source px).
    Returns Lv as sRGB 0-1 on the input grid."""
    H, W = photo.shape[:2]
    _, P = block_of_light(photo, amp, disp, target, gs=gs, ground=ground, lv_chroma=lv_chroma, lv_l=lv_l, lv_lift=lv_lift, return_parts=True, **kw)
    dd, nr, gg, mix = P['dd'], P['nr'], P['gg'], P['mix']
    GH, GW = dd.shape[:2]
    F = ok_fwd(cv2.resize(np.ascontiguousarray(target, np.float32), (GW, GH), interpolation=cv2.INTER_AREA))
    f = (F - gg * nr * 0.7) / (1 - nr * 0.7)
    t = (1 - nr) * mix
    lv = np.zeros_like(f)
    lv[..., 1:] = (f[..., 1:] - dd[..., 1:] * (1 - t)) / np.maximum(t * lv_chroma, 1e-3)
    lv[..., 0] = (f[..., 0] - dd[..., 0] * 0.7 - lv_lift * (1 - nr[..., 0])) / lv_l
    w = np.clip((t[..., 0] - 0.05) / 0.25, 0, 1)
    sg = fill_sigma * gs / 4
    num = cv2.GaussianBlur(cv2.resize(lv * w[..., None], (GW // 4, GH // 4), interpolation=cv2.INTER_AREA), (0, 0), sg)
    den = cv2.GaussianBlur(cv2.resize(w, (GW // 4, GH // 4), interpolation=cv2.INTER_AREA), (0, 0), sg)[..., None]
    fill = cv2.resize(num / np.maximum(den, 1e-4), (GW, GH), interpolation=cv2.INTER_CUBIC)
    lv = lv * w[..., None] + fill * (1 - w[..., None])
    for _ in range(iters):   # refine: the closed-form inverse loses detail to the resample chain (L carries x1/lv_l gain); push the residual back through
        o = block_of_light(photo, amp, disp, target, gs=gs, ground=ground, lv_chroma=lv_chroma, lv_l=lv_l, lv_lift=lv_lift, lv_lab=lv, **kw)
        e = F - ok_fwd(cv2.resize(np.ascontiguousarray(o, np.float32), (GW, GH), interpolation=cv2.INTER_AREA))
        lv[..., 0] += e[..., 0] / lv_l * 0.9
        lv[..., 1:] += e[..., 1:] * w[..., None] / np.maximum(t * lv_chroma, 0.15)
    return cv2.resize(ok_inv(lv), (W, H), interpolation=cv2.INTER_CUBIC)


def depth_rank(d, ref=None):
    """Rank (argsort of argsort) of depth over the window, 0-1. With `ref` (a sub-array, the window box) the ranks are the CDF of ref's values
    looked up for every pixel of d, so a larger frame keeps exactly the window's ranks inside the window."""
    if ref is None:
        return (d.ravel().argsort().argsort() / d.size).reshape(d.shape).astype(np.float32)
    s = np.sort(ref.ravel())
    return (np.searchsorted(s, d.ravel()) / s.size).reshape(d.shape).clip(0, 1).astype(np.float32)


def dither_field(shape, lo, hi, drift, seed, d, k=1.0, ranked=True, noise_box=None):
    """foreground.field: blurred rank (sigma 6k) + 3 octaves of drift noise (400/120/30 px x k, weights 1/.5/.25), smoothstep(lo, hi).
    noise_box (x0,y0,x1,y1 in `shape` px): draw the noise on a grid of the box size with `seed` (as the window) and use it exactly inside the box,
    outside it a second independent draw (seed+101) feathered in over 300 k px, so a larger frame keeps the window's field inside the window."""
    r = d.astype(np.float32) if ranked else depth_rank(d)
    r = cv2.GaussianBlur(r, (0, 0), 6 * k)

    def noise(shp, sd):
        rng = np.random.default_rng(sd); n = np.zeros(shp, np.float32)
        for s, a in ((400, 1.0), (120, 0.5), (30, 0.25)):
            s = max(2, round(s * k))
            z = cv2.resize(rng.standard_normal((shp[0] // s + 2, shp[1] // s + 2)).astype(np.float32), shp[::-1], interpolation=cv2.INTER_CUBIC)
            n += a * z
        return n
    if noise_box is None: n = noise(shape, seed)
    else:
        x0, y0, x1, y1 = noise_box
        n = noise(shape, seed + 101)
        inner = noise((y1 - y0, x1 - x0), seed)
        # the window's own noise is exact in the box interior; it ramps to the outside draw over 600 (x) / 150 (y) px inside the box edge, so the field is
        # continuous at the box boundary (a hard step there was the visible window seam and the raw band at the top of the frame)
        ry = np.minimum(np.arange(y1 - y0), y1 - y0 - 1 - np.arange(y1 - y0))[:, None] / (150.0 * k)
        rx = np.minimum(np.arange(x1 - x0), x1 - x0 - 1 - np.arange(x1 - x0))[None, :] / (600.0 * k)
        mi = ss_poly(np.clip(ry, 0, 1)) * ss_poly(np.clip(rx, 0, 1))
        m = np.zeros(shape, np.float32); m[y0:y1, x0:x1] = mi
        full = n.copy(); full[y0:y1, x0:x1] = inner
        n = n * (1 - m) + full * m
        # inside the box the field is the window's own; the feather lives outside
    r = r + drift * n / 1.75
    t = np.clip((r - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t)


def r06_throw(base, near, rng, p_far=0.3, fg_p=0.9, dx_far=0.015, fg_dx=0.06, dy_far=0.005, fg_dy=0.14, lm_far=0.4, fg_lm=0.2, up=2.5, cell=1.0, lat=None):
    """The depth-varying r06 grain: a share p (.3 -> fg_p with `near`) of pixels takes one real OKLab colour from a Laplace-thrown position, dx (.015 -> fg_dx of W),
    dy (.005 -> fg_dy of H, vertical throw x .4, biased upward in the near field by up*near*Exp(1)); lightness moves lm (.4 -> fg_lm) of the way to the
    thrown pixel, hue and chroma are the thrown pixel's. base: OKLab (H,W,3). Thrown on the grid of `base`, nothing resampled after. Returns OKLab."""
    H, W = base.shape[:2]
    p = p_far + (fg_p - p_far) * near; dx = dx_far + (fg_dx - dx_far) * near; dy = dy_far + (fg_dy - dy_far) * near
    lm = lm_far + (fg_lm - lm_far) * near
    vv, uu = np.mgrid[0:H, 0:W].astype(np.float32)
    if cell == 1.0: hit = rng.random((H, W)) < p; lp, ll, le = rng.laplace(0, 1, (H, W)), rng.laplace(0, 1, (H, W)), rng.exponential(1, (H, W))
    else:   # grain lattice: one throw per `cell` output px (physical grain size), expanded nearest onto the output grid
        h, w = lat; iy = np.minimum((vv / cell).astype(np.int32), h - 1); ix = np.minimum((uu / cell).astype(np.int32), w - 1)
        r = rng.random((h, w)); hit = r[iy, ix] < p; lp = rng.laplace(0, 1, (h, w))[iy, ix]; ll = rng.laplace(0, 1, (h, w))[iy, ix]; le = rng.exponential(1, (h, w))[iy, ix]
    sx = refl(uu + hit * lp * dx * W, W).astype(np.int32)
    sy = refl(vv + hit * (ll * 0.4 - up * near * le) * dy * H, H).astype(np.int32)
    t = base[sy, sx]; out = t.copy(); out[..., 0] = base[..., 0] + lm * (t[..., 0] - base[..., 0])
    return out


def horizon_dissolve(vol, pho, amp, dmap, detail=1.0, photo_share=0.4, mid=(0.1, 0.6), fg=(0.62, 0.85), drift=0.1, hz=(0.51, 0.11, 0.6), up=2.5,
                     fg_lm=0.2, fg_p=0.9, fg_dx=0.06, fg_dy=0.14, seed=5, k=1.0, fpost=None, hy=(0.0, 1.0), noise_box=None, gv=0.0,
                     p_far=0.3, dx_far=0.015, dy_far=0.005, lm_far=0.4, extra=None, fields=None, return_base=False, cell=1.0, keep=0.0):
    """film-sim horizon.run, faithful (same random draws in the same order). vol, pho, amp: OKLab arrays (H,W,3); dmap: rank depth.
    Pick, never blend: per pixel band = far*(1-near)*detail (max with the horizon row window exp(-((y-hz0)/hz1)^2)*(1-near)*hz2) decides whether the
    photo (photo_share) or amplified layer replaces the volume; then the r06 throw, depth-varying: share p .3 -> fg_p, dx .015 -> fg_dx of W,
    dy .005 -> fg_dy of H, vertical throw biased upward by up*near*Exp(1); one real colour per pixel from the thrown position, lightness
    moved lm .4 -> fg_lm of the way to the thrown pixel. hy=(off, span): y_norm = off + span*y/H, so a frame larger than the window keeps the
    horizon window in window terms. fpost: build the fields on dmap's own grid and map to the layer grid (print path).
    Returns (srgb 0-1 float32, band, near)."""
    H, W = vol.shape[:2]; rng = np.random.default_rng(seed)
    fs, fk = (dmap.shape, 1.0) if fpost else ((H, W), k); fp = fpost or (lambda t: t)
    if fields is not None: near, far = fields   # precomputed on the layer grid (frame path)
    else:
        near = fp(dither_field(fs, fg[0], fg[1], drift, seed, dmap, fk, True, noise_box))
        far = 1 - fp(dither_field(fs, mid[0], mid[1], drift, seed + 3, dmap, fk, True, noise_box))
    band = np.clip(far * (1 - near), 0, 1) * detail
    yy = (hy[0] + hy[1] * np.arange(H, dtype=np.float32) / H)[:, None]
    hb = np.exp(-((yy - hz[0]) / hz[1]) ** 2) * (1 - near) * hz[2]
    band = np.clip(np.maximum(band, hb), 0, 1)
    if keep > 0: band = np.maximum(band, keep * near)   # near-field detail floor: the real forest shapes pushed through, smooth (follows the near drift field)
    if extra is not None: band = np.clip(np.maximum(band, extra * (1 - near)), 0, 1)
    if cell == 1.0: lat = None; pick = rng.random((H, W)); usephoto = rng.random((H, W)) < photo_share
    else:   # grain lattice (one cell per `cell` output px): the pick and the throw share it
        lat = (int(np.ceil(H / cell)), int(np.ceil(W / cell)))
        vv, uu = np.mgrid[0:H, 0:W]; iy = np.minimum((vv / cell).astype(np.int32), lat[0] - 1); ix = np.minimum((uu / cell).astype(np.int32), lat[1] - 1)
        pick = rng.random(lat)[iy, ix]; usephoto = rng.random(lat)[iy, ix] < photo_share
    usedetail = pick < band
    base = np.where((usedetail & usephoto)[..., None], pho, np.where(usedetail[..., None], amp, vol))
    out = r06_throw(base, near, rng, p_far, fg_p, dx_far, fg_dx, dy_far, fg_dy, lm_far, fg_lm, up, cell, lat)
    if return_base: return ok_inv(out, quant=True), band, near, ok_inv(base)
    return ok_inv(out, quant=True), band, near


def p47_plate(vol, pho, amp, disp, sky, PW=2115, PH=3024, sky_sig=90.0, xs=0, sharpen=0.6, **hz_kw):
    """print47.py geometry on the window layers. vol, pho, amp: sRGB 0-1 window arrays (WH, WW, 3); disp: window depth; sky: window sky mask 0-1.
    Cut cw = round(WH*PW/PH) columns centred, area-downsample to PW x PH, light unsharp mask (L + s (L - G(L,1.2))) on photo and amplified,
    rank depth over the window with the upper sky smoothed (sky mask blurred 30, above y .36 H, Gaussian sigma sky_sig/k), then horizon_dissolve with
    the hv9_blend parameters. Returns (srgb float 0-1, band, near)."""
    WH, WW = vol.shape[:2]; cw = round(WH * PW / PH); x0 = (WW - cw) // 2 + xs; k = PW / cw

    def layer(a, sh=0.0):
        im = cv2.resize(np.ascontiguousarray(a[:, x0:x0 + cw]), (PW, PH), interpolation=cv2.INTER_AREA)
        lab = ok_fwd(im)
        if sh: Lc = lab[..., 0]; lab[..., 0] = Lc + sh * (Lc - cv2.GaussianBlur(Lc, (0, 0), 1.2))
        return lab
    v, p, a = layer(vol), layer(pho, sharpen), layer(amp, sharpen)
    d = depth_rank(disp.astype(np.float32))
    if sky is not None and sky_sig > 0:
        sk = cv2.GaussianBlur(sky.astype(np.float32), (0, 0), 30)
        yy = np.arange(WH, dtype=np.float32)[:, None] / WH
        sk = sk * np.clip((0.36 - yy) / 0.08, 0, 1)
        d = d * (1 - sk) + cv2.GaussianBlur(d, (0, 0), sky_sig / k) * sk
    post = lambda t: cv2.resize(t[:, x0:x0 + cw], (PW, PH), interpolation=cv2.INTER_AREA)
    kw = dict(detail=1.0, photo_share=0.4, mid=(0.1, 0.6), fg=(0.62, 0.85), fg_lm=0.2, hz=(0.51, 0.11, 0.6), seed=5); kw.update(hz_kw)
    kw['fg_dx'] = kw.get('fg_dx', 0.06) * WW / cw
    return horizon_dissolve(v, p, a, d, k=k, fpost=post, **kw)


def extend_lv(lv_win, box, parts_dd, parts_nr, gs=0.7115, spread=500.0, chroma=1.15, mix=0.8):
    """Carry the window's block-of-light colour to the whole frame (the particle render only exists in the window box). lv_win: sRGB 0-1 array of the
    box (inferred Lv), box (x0,y0,x1,y1) in source px, parts_dd from block_of_light on the full frame. Inside the box Lv is exact; outside it is the
    box's nearest edge colour (streaks, continuous at the box edge so no seam) fading with distance (exp(-d/spread), source px) into the frame's own smeared
    colour (dd / chroma, so the recipe returns dd there: natural sky and forest with the supernatural push). Returns Lv as OKLab on the recipe grid."""
    GH, GW = parts_dd.shape[:2]
    x0, y0, x1, y1 = (round(v * gs) for v in box)
    inner = np.zeros((GH, GW, 3), np.float32)
    inner[y0:y1, x0:x1] = ok_fwd(cv2.resize(np.ascontiguousarray(lv_win, np.float32), (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA))
    yy = np.clip(np.arange(GH), y0, y1 - 1)[:, None]; xx = np.clip(np.arange(GW), x0, x1 - 1)[None, :]
    edge = inner[yy, xx]
    dy = np.maximum(np.maximum(y0 - np.arange(GH), np.arange(GH) - (y1 - 1)), 0)[:, None].astype(np.float32)
    dx = np.maximum(np.maximum(x0 - np.arange(GW), np.arange(GW) - (x1 - 1)), 0)[None, :].astype(np.float32)
    A = np.exp(-np.hypot(dx, dy) / (spread * gs))[..., None]
    self_ = parts_dd.copy(); self_[..., 1:] = parts_dd[..., 1:] / chroma
    return (edge * A + self_ * (1 - A)).astype(np.float32)


def frame_volume(photo, amp, disp, lv_win, box, gs=0.7115, ground=(0.6, 0.85, 0.12), window_exact=True, ramp=(600.0, 150.0), **kw):
    """The block of light over the whole frame (source-resolution arrays, box = the window in source px): window Lv exact inside, carried outward
    outside (extend_lv), then the same recipe (block_of_light) with depth percentiles taken in the box. Returns sRGB 0-1."""
    dummy = np.zeros_like(photo)
    _, P = block_of_light(photo, amp, disp, dummy, gs=gs, ground=ground, ref_box=box, return_parts=True, **kw)
    lvx = extend_lv(lv_win, box, P['dd'], P['nr'], gs=gs)
    vol = block_of_light(photo, amp, disp, None, gs=gs, ground=ground, ref_box=box, lv_lab=lvx, **kw)
    if window_exact:
        # the window's own volume (recipe on the box alone, as L_volume was made) inside the box; a ramp of `ramp` (x, y) source px at its edge meets the frame volume
        x0, y0, x1, y1 = box
        win = block_of_light(photo[y0:y1, x0:x1], amp[y0:y1, x0:x1], disp[y0:y1, x0:x1], lv_win, gs=gs, ground=ground, **kw)
        m = np.zeros(vol.shape[:2], np.float32); m[y0:y1, x0:x1] = 1
        ry = np.minimum(np.arange(y1 - y0), y1 - y0 - 1 - np.arange(y1 - y0))[:, None]; rx = np.minimum(np.arange(x1 - x0), x1 - x0 - 1 - np.arange(x1 - x0))[None, :]
        m[y0:y1, x0:x1] = ss_poly(ry / ramp[1]) * ss_poly(rx / ramp[0])
        vol = vol.copy(); vol[y0:y1, x0:x1] = win * m[y0:y1, x0:x1, None] + vol[y0:y1, x0:x1] * (1 - m[y0:y1, x0:x1, None])
    return vol


def frame_fields(disp, sky, box, seed=5, mid=(0.1, 0.6), fg=(0.62, 0.85), drift=0.1, sky_sig=90.0, k_plate=2115 / 2025, win_h=2895):
    """The p47 depth fields over the whole frame, in source px. Depth rank = the window's CDF (so the window keeps its own ranks), the upper sky
    smoothed as in print47 (sky mask blurred 30, above y .36 of the WINDOW height, Gaussian sigma sky_sig/k), then near = field(fg) and
    far = 1 - field(mid) with the window's exact drift noise inside the box (dither_field noise_box). Returns (near, far, rank)."""
    x0, y0, x1, y1 = box
    d = depth_rank(disp.astype(np.float32), disp[y0:y1, x0:x1].astype(np.float32))
    d[y0:y1, x0:x1] = depth_rank(disp[y0:y1, x0:x1].astype(np.float32))   # exact argsort ranks (ties in index order) inside the window, as print47
    if sky is not None and sky_sig > 0:
        sk = cv2.GaussianBlur(sky.astype(np.float32), (0, 0), 30)
        yy = ((np.arange(d.shape[0], dtype=np.float32) - y0) / win_h)[:, None]
        sk = sk * np.clip((0.36 - yy) / 0.08, 0, 1)
        d = d * (1 - sk) + cv2.GaussianBlur(d, (0, 0), sky_sig / k_plate) * sk
    near = dither_field(d.shape, fg[0], fg[1], drift, seed, d, 1.0, True, box)
    far = 1 - dither_field(d.shape, mid[0], mid[1], drift, seed + 3, d, 1.0, True, box)
    return near, far, d


def p47_frame(vol, pho, amp, near, far, box, src_size=(5712, 4284), seed=5, sharpen=0.6, plate_px=2115 / 2025, fpx=None, cell=None, **hz_kw):
    """The p47 dissolve on a full frame at any resolution (kitchen 7087 x 5315). vol, pho, amp: sRGB 0-1 at the output grid; near, far: fields at
    the output grid (frame_fields resized). Every size stays in SOURCE pixels: the throw shares are the plate's fractions of its width (2025 source px)
    and height (2895) re-expressed against the frame (x 2025/5712, y 2895/4284); the unsharp radius is the plate's 1.2 px scaled by px/plate_px; the
    horizon window is placed in window terms (hy). Grain is thrown on this grid after everything else. Returns (srgb with grain, band, clean base before the grain)."""
    H, W = vol.shape[:2]; SW, SH = src_size; x0, y0, x1, y1 = box; WW, WH = x1 - x0, y1 - y0
    cw = 2025.0; px = W / SW
    fx, fy = cw / SW, WH / SH
    def lab(a, sh=0.0):
        l = ok_fwd(a)
        if sh: Lc = l[..., 0]; l[..., 0] = Lc + sh * (Lc - cv2.GaussianBlur(Lc, (0, 0), 1.2 * px / plate_px))
        return l
    kw = dict(detail=1.0, photo_share=0.4, mid=(0.1, 0.6), fg=(0.62, 0.85), fg_lm=0.2, hz=(0.51, 0.11, 0.6), fg_p=0.9, fg_dy=0.14, up=2.5)
    kw.update(hz_kw)

    kw['cell'] = cell if cell is not None else px / plate_px   # grain cell in output px = one plate px (0.96 source px) in source terms
    kw['fg_dx'] = kw.get('fg_dx', 0.06) * WW / cw * fx
    kw['dx_far'] = 0.015 * fx; kw['dy_far'] = 0.005 * fy; kw['fg_dy'] = kw['fg_dy'] * fy
    img, band, _, base = horizon_dissolve(lab(vol), lab(pho, sharpen), lab(amp, sharpen), None, seed=seed, fields=(near, far),
                                          hy=(-y0 / WH, SH / WH), return_base=True, **kw)
    return img, band, base
