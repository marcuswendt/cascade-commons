"""Still-image stages for commons (kitchen print, 25 Nov 2026). Images travel between nodes as small dicts
{"npy": <float32 sRGB H x W x 3 file>, "size": [W, H]}; masks as {"masks": {name: npy}, "size": [W, H]}.
Every stage caches its result under `cache_dir`, keyed by its arguments, the upstream files and the source of still_lib.py,
so changing `strength` re-runs only the nodes after it. Stages: still_load, still_crop, still_upscale, still_masks,
still_gradient_domain, still_volume, still_tone, still_dissolve, still_grain, still_export, still_contact_sheet."""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
_LIB = open(os.path.join(os.path.dirname(__file__), 'still_lib.py')).read()


def _abs(path, base):
    path = os.path.expanduser(path)
    return path if os.path.isabs(path) else os.path.normpath(os.path.join(base or '.', path))


def _cache(args):
    d = args.get('cache_dir') or os.path.join('renders', 'still-cache')
    os.makedirs(d, exist_ok=True)
    return d


def _key(name, args):
    a = {k: v for k, v in args.items() if k not in ('cache_dir',)}
    return hashlib.sha1((name + json.dumps(a, sort_keys=True, default=str) + _LIB).encode()).hexdigest()[:12]


def _img(args, key):
    ref = args[key]
    if not ref.get('npy'):  # a native Cascade image ref ({"path": ...}) rather than a still-pipeline handle
        from PIL import Image, ImageOps
        with Image.open(_abs(ref['path'], args.get('base'))) as im:
            return np.asarray(ImageOps.exif_transpose(im).convert('RGB'), np.float32) / 255
    return np.load(ref['npy'], mmap_mode='r').astype(np.float32) if ref['npy'].endswith('.npy') else None


def _image_ref(path):
    """An image ref Cascade can load: paths must sit inside the project, so a file outside it is mirrored into renders/still-previews/."""
    import shutil
    from PIL import Image
    if os.path.relpath(path).startswith('..'):
        mirror = os.path.join('renders', 'still-previews', hashlib.sha1(os.path.abspath(path).encode()).hexdigest()[:8] + '_' + os.path.basename(path))
        os.makedirs(os.path.dirname(mirror), exist_ok=True)
        shutil.copyfile(path, mirror)
        path = mirror
    with Image.open(path) as im:
        w, h = im.size
    return {"path": os.path.relpath(path), "size": [w, h], "channels": "rgb", "depth": "u8", "space": "srgb"}


def _with_preview(path, w, h):
    """Every still node's result carries a `preview`: a ~1600 px wide sRGB png next to the cache file (an image ref)."""
    r = {'npy': path, 'size': [w, h]}
    pv = path[:-4] + '_preview.png'
    if not os.path.exists(pv):
        _preview_png(np.load(path, mmap_mode='r'), pv, min(1600, w))
    r['preview'] = _image_ref(pv)
    return r


def _save(args, name, arr, extra=None):
    path = os.path.join(_cache(args), f'{name}_{_key(name, args)}.npy')
    if not os.path.exists(path):
        np.save(path, arr)
    h, w = arr.shape[:2]
    r = _with_preview(path, w, h) if arr.ndim == 3 else {'npy': path, 'size': [w, h]}
    r.update(extra or {})
    return r


def _cached(name, args, fn):
    path = os.path.join(_cache(args), f'{name}_{_key(name, args)}.npy')
    if os.path.exists(path):
        a = np.load(path, mmap_mode='r')
        return _with_preview(path, a.shape[1], a.shape[0])
    return _save(args, name, fn())


def _preview_png(arr, path, width=1600):
    import cv2
    h, w = arr.shape[:2]
    a = cv2.resize(np.ascontiguousarray(arr), (width, round(h * width / w)), interpolation=cv2.INTER_AREA)
    if a.ndim == 2:
        a = np.stack([a] * 3, -1)
    cv2.imwrite(path, (np.clip(a, 0, 1)[..., ::-1] * 255 + 0.5).astype(np.uint8))


# ------------------------------------------------------------------ load / crop / upscale
def still_load(args):
    """Load a JPEG, PNG, TIFF or HEIC as float32 sRGB with the EXIF orientation applied once. HEIC: pillow-heif if installed, else macOS sips."""
    src = _abs(args['src'], args.get('base'))

    def go():
        from PIL import Image, ImageOps
        ext = os.path.splitext(src)[1].lower()
        path = src
        if ext in ('.heic', '.heif'):
            try:
                import pillow_heif
                pillow_heif.register_heif_opener()
            except ImportError:
                tmp = tempfile.mkdtemp()
                path = os.path.join(tmp, 'in.png')
                subprocess.run(['sips', '-s', 'format', 'png', src, '--out', path], check=True, capture_output=True)  # sips applies EXIF orientation
        with Image.open(path) as im:
            if path == src:
                im = ImageOps.exif_transpose(im)
            return np.asarray(im.convert('RGB'), np.float32) / 255

    a = dict(args, mtime=os.path.getmtime(src))
    return _cached('load', a, go)


def still_crop(args):
    """Crop by fractions of the frame (x0, y0, x1, y1; default the whole frame) and straighten by `level` degrees (about the centre)."""
    def go():
        import cv2
        a = _img(args, 'image')
        H, W = a.shape[:2]
        if abs(args.get('level', 0)) > 1e-6:
            M = cv2.getRotationMatrix2D((W / 2, H / 2), args['level'], 1.0)
            a = cv2.warpAffine(np.ascontiguousarray(a), M, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
        x0, y0, x1, y1 = args['box']
        return np.ascontiguousarray(a[round(y0 * H):round(y1 * H), round(x0 * W):round(x1 * W)])
    return _cached('crop', args, go)


def still_upscale(args):
    """Resize to width x height (Lanczos for enlarging, area for reducing) in float, so nothing is quantised."""
    def go():
        import cv2
        a = np.ascontiguousarray(_img(args, 'image'))
        h, w = a.shape[:2]
        W, H = args['width'], args['height']
        if not H:
            H = round(h * W / w)
        return np.clip(cv2.resize(a, (W, H), interpolation=cv2.INTER_LANCZOS4 if W > w else cv2.INTER_AREA), 0, 1)
    return _cached('upscale', args, go)


def still_superres(args):
    """General super-resolution then resize to a print size. engine: off (area/Lanczos resize only) | realesrgan (Real-ESRGAN x2plus via runtime/superres_worker.py,
    run under a torch Python because commons' python has none) | magnific (hosted, COSTS MONEY: only called when `approve` equals the code reported for this image;
    key MAGNIFIC_KEY from commons/.env). Without approval magnific falls back to the cached realesrgan/plain result and reports the code."""
    import cv2
    here = os.path.dirname(os.path.abspath(__file__))
    engine = args.get('engine', 'off')
    src = args['image']['npy']
    a0 = np.load(src, mmap_mode='r')
    h, w = a0.shape[:2]
    W, H = args['width'], args['height'] or round(h * args['width'] / w)
    report = ''
    sub = {k: v for k, v in args.items() if k != 'approve'}
    def resize(a):
        a = np.ascontiguousarray(a)
        return np.clip(cv2.resize(a, (W, H), interpolation=cv2.INTER_LANCZOS4 if W > a.shape[1] else cv2.INTER_AREA), 0, 1)
    def realesrgan():
        tmp = os.path.join(_cache(args), f'superres_x2_{_key("x2", {"s": src})}.npy')
        if not os.path.exists(tmp):
            part = tmp + f'.{os.getpid()}.part.npy'
            py = os.environ.get('CASCADE_TORCH_PYTHON') or os.path.expanduser('~/Documents/Cascade/cloud-plots/.venv/bin/python')
            wts = _abs(args.get('weights') or 'assets/models/RealESRGAN_x2plus.pth', os.path.dirname(here))
            subprocess.run([py, os.path.join(here, 'superres_worker.py'), src, part, wts, str(args.get('tile', 512)), '16'], check=True)
            os.replace(part, tmp)
        return np.load(tmp, mmap_mode='r')
    def go():
        nonlocal report
        if engine == 'off':
            return resize(a0)
        if engine == 'realesrgan':
            report = 'Real-ESRGAN x2plus, then resize'
            return resize(realesrgan())
        if engine == 'magnific':
            import magnific
            code = hashlib.sha256(np.ascontiguousarray(a0[::8, ::8]).tobytes()).hexdigest()[:10]
            cached = os.path.join(_cache(args), f'superres_magnific_{code}.npy')
            if not os.path.exists(cached):
                if str(args.get('approve', '')).strip() != code:
                    report = f'Magnific NOT called ({w}x{h} would be sent, costs money). Approval code: {code}. Using Real-ESRGAN instead.'
                    return resize(realesrgan())
                bgr = (np.clip(np.ascontiguousarray(a0), 0, 1)[..., ::-1] * 255 + 0.5).astype(np.uint8)
                out = magnific.upscale_remote(bgr, scale_factor='2x')
                np.save(cached, out[..., ::-1].astype(np.float32) / 255)
            report = 'Magnific 2x (approved), then resize'
            return resize(np.load(cached, mmap_mode='r'))
        raise ValueError(f'unknown engine {engine}')
    r = _cached('superres', sub, go)
    r['report'] = report or f'engine {engine}'
    return r


# ------------------------------------------------------------------ masks
def still_masks(args):
    """Region masks from the image, a depth map (.npy) and coarse segmentation masks (png: sky, cloud, fog, horizon), each with its own
    feather (px at 5712 wide). Writes one float16 .npy per mask and an inspectable preview png + overview sheet. `feather` is a dict."""
    import cv2
    import still_lib as L
    base = args.get('base')
    rgb = _img(args, 'image')
    H, W = rgb.shape[:2]
    names = ['depth', 'sky', 'clouds_white', 'sunrise', 'gaps', 'mist', 'ridges', 'forest_fg', 'whites', 'land']
    cache = _cache(args)
    key = _key('masks', args)
    paths = {n: os.path.join(cache, f'mask_{n}_{key}.npy') for n in names}
    if not all(os.path.exists(p) for p in paths.values()):
        disp = cv2.resize(np.load(_abs(args['depth'], base)).astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC)
        seg = {k: cv2.resize(cv2.imread(os.path.join(_abs(args['seg_dir'], base), f'mask_{k}.png'), 0).astype(np.float32) / 255, (W, H),
                             interpolation=cv2.INTER_AREA) for k in ('sky', 'cloud', 'fog', 'horizon')}
        M = L.build_masks(np.ascontiguousarray(rgb), disp, seg, args.get('feather') or {}, args.get('horizon_soft', 6.0),
                          tuple(args.get('whites', (0.80, 0.90))), tuple(args.get('near', (0.30, 0.55))))
        for n in names:
            np.save(paths[n], M[n].astype(np.float16))
        pv = os.path.join(cache, f'masks_preview_{key}')
        os.makedirs(pv, exist_ok=True)
        tiles = []
        for n in names:
            _preview_png(M[n], os.path.join(pv, f'{n}.png'), 1200)
            tiles.append(cv2.resize((M[n] * 255 + 0.5).astype(np.uint8), (600, round(600 * H / W)), interpolation=cv2.INTER_AREA))
        th = tiles[0].shape[0]
        sheet = np.zeros((th * 2, 600 * 5), np.uint8)
        for i, t in enumerate(tiles):
            sheet[(i // 5) * th:(i // 5 + 1) * th, (i % 5) * 600:(i % 5 + 1) * 600] = t
        cv2.imwrite(os.path.join(pv, '_sheet.png'), sheet)
    pv = os.path.join(cache, f'masks_preview_{key}')
    return {'masks': paths, 'size': [W, H], 'preview_dir': pv, 'sheet': os.path.join(pv, '_sheet.png'), 'preview': _image_ref(os.path.join(pv, '_sheet.png')),
            'images': {n: _image_ref(os.path.join(pv, f'{n}.png')) for n in names}}


def _masks(ref):
    return {k: np.load(p).astype(np.float32) for k, p in ref['masks'].items()}


# ------------------------------------------------------------------ gradient domain
def still_gradient_domain(args):
    import still_lib as L
    def go():
        M = _masks(args['masks'])
        rgb = np.ascontiguousarray(_img(args, 'image'))
        W3 = (M['sky'] * (1 - M['mist']), M['mist'], M['land'])
        return L.gradient_domain(rgb, W3, KC=(args['kc_sky'], args['kc_mist'], args['kc_land']), Lgain=args['lgain'], abgain=args['abgain'],
                                 kc=args['kc'], sig_anchor=args['sig_anchor'], sig_tex=args['sig_tex'], lamk=args['lamk'])
    return _cached('gd', args, go)


def still_volume(args):
    """The block of light (round 7 F_E-tuned recipe, still_lib.block_of_light) over the whole frame. Inputs: image = photo, amplified = the gradient-domain layer
    (both at source resolution), depth file. The block-of-light colour Lv comes from (1) `target` (the window volume L_volume: Lv is solved by inverting the
    recipe, then carried over the whole frame, still_lib.frame_volume) or (2) `lv` image (a full-frame colour). Outputs: image (volume at width x height),
    lv (the colour used, sRGB at source size)."""
    import still_lib as L, cv2
    box = tuple(args['box'])
    def go():
        photo = np.ascontiguousarray(_img(args, 'image')); amp = np.ascontiguousarray(_img(args, 'amplified'))
        disp = np.load(_abs(args['depth'], args.get('base'))).astype(np.float32)
        g = dict(soft=args['soft'], smear=(args['smear_x'], args['smear_y']), near=(args['near_lo'], args['near_w']), near_blur=args['near_blur'], push=args['push'],
                 l_photo=args['l_photo'], mix=args['mix'], lv_chroma=args['lv_chroma'], lv_l=args['lv_l'], lv_lift=args['lv_lift'], gs=args['gs'])
        ground = tuple(args['ground']) if args.get('ground') else None
        x0, y0, x1, y1 = box
        if args.get('target'):
            import cv2 as _c
            tgt = _c.imread(_abs(args['target'], args.get('base')))[..., ::-1].astype(np.float32) / 255
            lvw = L.block_of_light_infer_lv(tgt, photo[y0:y1, x0:x1], amp[y0:y1, x0:x1], disp[y0:y1, x0:x1], ground=ground, **{k: v for k, v in g.items() if k != 'gs'}, gs=g['gs'])
            vol = L.frame_volume(photo, amp, disp, lvw, box, ground=ground, window_exact=args['window_exact'], ramp=tuple(args['ramp']), **g)
        else:
            lv = np.ascontiguousarray(_img(args, 'lv'))
            vol = L.block_of_light(photo, amp, disp, lv, ground=ground, ref_box=box, **g)
        W, H = args['width'] or photo.shape[1], args['height'] or photo.shape[0]
        return np.clip(cv2.resize(vol, (W, H), interpolation=cv2.INTER_CUBIC), 0, 1)
    return _cached('volume', args, go)


def still_tone(args):
    import still_lib as L
    def go():
        M = _masks(args['masks'])
        return L.oklab_tone(np.ascontiguousarray(_img(args, 'image')), M, args['warmth'] * ((args.get('field') or {}).get('strength', args.get('strength', 1.0))), args['w_mist'], args['w_gaps'],
                            args['w_sunrise'], args['chroma'], args['hold'], tuple(args['l_range']), args['share'], args['warm_hue'])
    return _cached('tone', args, go)


def still_dissolve(args):
    """film-sim horizon.run on a full frame (still_lib.p47_frame): pick, never blend (photo 40 %, amplified 60 %, else the volume) by the depth band plus the
    horizon row window, the foreground melt, and, inside it, the depth-varying r06 grain thrown on this grid (grain=false leaves the clean pick).
    Inputs photo, amplified, volume (all on the output grid). Outputs: image, clean (the pick before the grain), band, near (greyscale fields)."""
    import still_lib as L, cv2
    box = tuple(args['box'])
    def go():
        pho = np.ascontiguousarray(_img(args, 'photo')); amp = np.ascontiguousarray(_img(args, 'amplified')); vol = np.ascontiguousarray(_img(args, 'volume'))
        H, W = vol.shape[:2]
        disp = np.load(_abs(args['depth'], args.get('base'))).astype(np.float32)
        sky = cv2.imread(_abs(args['sky'], args.get('base')), 0).astype(np.float32) / 255
        near, far, _ = L.frame_fields(disp, sky, box, seed=args['seed'], mid=tuple(args['mid']), fg=tuple(args['fg']), drift=args['drift'], sky_sig=args['sky_sigma'])
        up = lambda a: cv2.resize(a, (W, H), interpolation=cv2.INTER_LINEAR)
        img, band, base = L.p47_frame(vol, pho, amp, up(near), up(far), box, src_size=(disp.shape[1], disp.shape[0]), seed=args['seed'], sharpen=args['sharpen'],
                                      detail=args['detail'], photo_share=args['photo_share'], mid=tuple(args['mid']), fg=tuple(args['fg']), fg_lm=args['fg_lm'],
                                      hz=tuple(args['hz']), fg_p=args['fg_p'], fg_dy=args['fg_dy'], up=args['up'], drift=args['drift'],
                                      fg_dx=args.get('fg_dx', 0.06), keep=args.get('keep', 0.0))
        return {'image': img if args['grain'] else L.ok_inv(L.ok_fwd(base)), 'clean': base, 'band': band, 'near': up(near)}
    path = os.path.join(_cache(args), f'dissolve_{_key("dissolve", args)}.npz')
    if not os.path.exists(path):
        r = go()
        np.savez(path + '.tmp.npz', **r); os.replace(path + '.tmp.npz', path)
    z = np.load(path)
    outs = {}
    for k in ('image', 'clean', 'band', 'near'):
        a = np.ascontiguousarray(z[k]); outs[k] = _save(dict(args, which=k), f'dissolve_{k}', a if a.ndim == 3 else np.stack([a] * 3, -1).astype(np.float32))
    r = outs['image']
    r.update({'clean': outs['clean'], 'band': outs['band'], 'near': outs['near']})
    return r


def still_grain(args):
    """The r06 grain alone (still_lib.r06_throw) on any image, with the depth-varying share/throw from a `near` field (greyscale image ref, 0-1): the same
    throw still-dissolve runs inside its pick. Use it on a clean image when still-dissolve has grain=false."""
    import still_lib as L
    def go():
        img = np.ascontiguousarray(_img(args, 'image')); near = np.ascontiguousarray(_img(args, 'near'))[..., 0]
        rng = np.random.default_rng(args['seed'])
        H, W = img.shape[:2]
        out = L.r06_throw(L.ok_fwd(img), near, rng, args['p_far'], args['fg_p'], args['dx_far'], args['fg_dx'], args['dy_far'], args['fg_dy'], args['lm_far'], args['fg_lm'], args['up'])
        return L.ok_inv(out)
    return _cached('grain', args, go)


def still_compare(args):
    """image-compare: reference vs test. blur sigma applies to dE / SSIM / region histograms; grain spectrum from the unblurred pair. Optional crop boxes
    (x0,y0,x1,y1 in each image's own pixels) and a common `size` (w,h) to resample both to (area). Masks: sky, fog, ridges, forest from `mask_dir`
    (full-frame masks of the source, `mask_box` = the compared area in source px). Writes the heatmap png and report json next to `out`."""
    import still_compare as SC, cv2, json as _j
    A = np.ascontiguousarray(_img(args, 'reference')); B = np.ascontiguousarray(_img(args, 'test'))
    def cut(a, box):
        if box: x0, y0, x1, y1 = box; a = a[y0:y1, x0:x1]
        return a
    A, B = cut(A, args.get('crop_ref')), cut(B, args.get('crop_test'))
    if args.get('size'):
        sz = tuple(args['size']); rs = lambda a: cv2.resize(a, sz, interpolation=cv2.INTER_LANCZOS4 if sz[0] < a.shape[1] else cv2.INTER_AREA)   # Lanczos keeps the top octave of grain when reducing
        A, B = np.clip(rs(A), 0, 1), np.clip(rs(B), 0, 1)
    elif A.shape != B.shape:
        B = cv2.resize(B, (A.shape[1], A.shape[0]), interpolation=cv2.INTER_AREA)
    R = {}
    if args.get('mask_dir'):
        md = _abs(args['mask_dir'], args.get('base')); mb = args.get('mask_box')
        for n, fs in (('sky', ['sky']), ('fog', ['fog']), ('ridges', ['mountain', 'horizon']), ('forest', ['forest'])):
            m = None
            for f in fs:
                t = cv2.imread(os.path.join(md, f'mask_{f}.png'), 0)
                if t is None: raise FileNotFoundError(f'compare: mask_{f}.png not found in {md} (mask_dir resolves against `base`)')
                t = t.astype(np.float32) / 255
                m = t if m is None else np.maximum(m, t)
            if mb: m = m[mb[1]:mb[3], mb[0]:mb[2]]
            R[n] = cv2.resize(m, (A.shape[1], A.shape[0]), interpolation=cv2.INTER_AREA)
    out, heat = SC.compare(A, B, R, args['blur_sigma'], args['grain'])
    out = {k: v for k, v in out.items()}
    hp = _abs(args['out'], args.get('base')); os.makedirs(os.path.dirname(hp), exist_ok=True)
    cv2.imwrite(hp, (SC.heat_rgb(heat)[..., ::-1] * 255).astype(np.uint8))
    _j.dump(out, open(hp.rsplit('.', 1)[0] + '.json', 'w'), indent=1)
    stem = hp.rsplit('.', 1)[0]
    for tag, a in (('ref', A), ('test', B)):   # the two compared images, side by side material for a sheet
        cv2.imwrite(f'{stem}_{tag}.png', (np.clip(a, 0, 1)[..., ::-1] * 255 + 0.5).astype(np.uint8))
    return {'score': out['score'], 'structural': out['structural'], 'report': out, 'heatmap': _image_ref(hp), 'preview': _image_ref(hp)}


# ------------------------------------------------------------------ export
def still_export(args):
    """8-bit sRGB TIFF (LZW, ICC profile embedded, ppi), a preview jpg (long side `preview_px`), and 100% detail crops (`crops`: [name, cx, cy] as
    fractions of the frame, `crop_px` square). Files: <out_dir>/<name>.tif, <name>_preview.jpg, <name>_crop_<crop>.jpg."""
    from PIL import Image, ImageCms
    a = np.load(args['image']['npy'], mmap_mode='r')
    H, W = a.shape[:2]
    out = _abs(args['out_dir'], args.get('base'))
    os.makedirs(out, exist_ok=True)
    name = args['name']
    u8 = (np.clip(np.asarray(a), 0, 1) * 255 + 0.5).astype(np.uint8)
    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
    im = Image.fromarray(u8)
    files = {}
    if args.get('write_tiff', True):
        files['tiff'] = os.path.join(out, f'{name}.tif')
        im.save(files['tiff'], compression='tiff_lzw', dpi=(args['ppi'], args['ppi']), icc_profile=icc)
    pw = args['preview_px']
    sc = pw / max(W, H)
    files['preview'] = os.path.join(out, f'{name}_preview.jpg')
    im.resize((round(W * sc), round(H * sc)), Image.LANCZOS).save(files['preview'], quality=92, icc_profile=icc)
    s = args['crop_px']
    for cname, cx, cy in args.get('crops', []):
        x0 = int(min(max(cx * W - s / 2, 0), W - s))
        y0 = int(min(max(cy * H - s / 2, 0), H - s))
        p = os.path.join(out, f'{name}_crop_{cname}.jpg')
        im.crop((x0, y0, x0 + s, y0 + s)).save(p, quality=94, icc_profile=icc)
        files[f'crop_{cname}'] = p
    return {'files': files, 'size': [W, H], 'preview': _image_ref(files['preview'])}


def still_contact_sheet(args):
    """Contact sheet of existing images, side by side with a small label under each (paths: [[label, path], ...])."""
    from PIL import Image, ImageDraw
    import re
    def lab(l):   # {file.json:key} in a label is replaced by that value of a report written earlier (scores on a match sheet)
        def sub(m):
            f, k = m.group(1).rsplit(':', 1)
            try: v = json.load(open(_abs(f, args.get('base'))))[k]
            except Exception: return '?'
            return f'{v:.2f}' if isinstance(v, float) else str(v)
        return re.sub(r'\{([^}]+)\}', sub, l)
    pth = lambda p: p[5:] if p.startswith('@cwd:') else _abs(p, args.get('base'))   # connected images arrive as cwd-relative refs
    items = [(lab(l), pth(p)) for l, p in args['items'] if os.path.exists(pth(p))]
    tw = args['tile_w']
    def tile(p):
        im = Image.open(p)
        if im.format == 'JPEG':   # draft decode: the JPEG decoder scales by 1/2, 1/4 or 1/8 while the tile stays covered (no-op for other formats)
            im.draft('RGB', (tw, max(1, round(im.height * tw / im.width))))
        im = im.convert('RGB')
        return im.resize((tw, round(im.height * tw / im.width)), Image.LANCZOS)
    # decode and resize release the GIL, so the tiles load on a thread pool; map keeps the order
    if len(items) > 1:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=min(len(items), os.cpu_count() or 4, 8)) as ex:
            tiles = list(zip([l for l, _ in items], ex.map(tile, [p for _, p in items])))
    else:
        tiles = [(l, tile(p)) for l, p in items]
    if not tiles:
        return {'sheet': None}
    cols = min(args['columns'], len(tiles))
    rows = -(-len(tiles) // cols)
    from PIL import ImageFont
    try: font = ImageFont.load_default(size=max(14, tw // 40))
    except TypeError: font = None
    th = max(t.height for _, t in tiles) + 28 + (max(14, tw // 40) if font else 0)
    sheet = Image.new('RGB', (cols * (tw + 12) + 12, rows * th + 12), (24, 24, 24))
    dr = ImageDraw.Draw(sheet)
    for i, (l, t) in enumerate(tiles):
        x, y = 12 + (i % cols) * (tw + 12), 12 + (i // cols) * th
        sheet.paste(t, (x, y))
        dr.text((x, y + t.height + 6), l, fill=(220, 220, 220), font=font)
    out = _abs(args['out'], args.get('base'))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    sheet.save(out, quality=92)
    return {'sheet': out, 'preview': _image_ref(out)}


STAGES = {n: f for n, f in globals().items() if n.startswith('still_') and callable(f)}
