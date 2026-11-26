"""General print-finishing stages (26 Nov 2026, for the Vikos p47 A0 plate): a TIFF writer, a Topaz upscale and film grain at output size.

They take either image ref the commons nodes use: a native Cascade ref ({"path": ...}, a PNG/JPEG/TIFF in the project, alpha flattened) or a
still-pipeline ref ({"npy": ...}, float32 sRGB 0..1). They hand on the second kind, so they chain with still-* nodes and with each other.
  image_export_tiff   RGB TIFF, no alpha channel, sRGB ICC profile embedded, dpi, 8 or 16 bit, written by strips (no dependency, bigger than RAM is fine)
  image_upscale_topaz Topaz Image API (key TOPAZ_API_KEY), paid, gated by an approval code like image-superres' Magnific
  image_upres         one upres stage, engine off | realesrgan | gigapixel | magnific | topaz; nodes upres (master) and upres-<engine>
  image_film_grain    luminance grain generated at the image's own size (seeded, banded so it needs no full-size noise array)
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import struct
import sys
import urllib.error
import urllib.request
import uuid
import zlib

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cascade_keys  # noqa: E402
from still_stages import _abs, _cache, _cached, _key, _with_preview  # noqa: E402


# ------------------------------------------------------------------ reading
def _background(args):
    s = str(args.get('background') or 'ffffff').lstrip('#')
    return np.array([int(s[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255


def load_float(ref, args=None):
    """An image ref as float32 sRGB (H, W, 3), memory-mapped when it can be. Alpha is flattened over `background`."""
    args = args or {}
    if ref.get('npy'):
        a = np.load(ref['npy'], mmap_mode='r')
        return a if a.ndim == 3 else np.stack([a] * 3, -1)
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    with Image.open(_abs(ref['path'], args.get('base'))) as im:
        if im.mode in ('RGBA', 'LA', 'PA') or 'transparency' in im.info:
            rgba = np.asarray(im.convert('RGBA'), np.float32) / 255
            al = rgba[..., 3:4]
            return rgba[..., :3] * al + _background(args) * (1 - al)
        if im.mode in ('I;16', 'I;16B', 'I'):
            return np.stack([np.asarray(im, np.float32) / 65535] * 3, -1)
        return np.asarray(im.convert('RGB'), np.float32) / 255


def _npy_out(args, name, shape):
    """A memmapped float32 .npy under the cache, named by the stage's inputs; None when it already exists."""
    path = os.path.join(_cache(args), f'{name}_{_key(name, args)}.npy')
    if os.path.exists(path):
        return path, None
    part = path + f'.{os.getpid()}.part.npy'
    return path, (part, np.lib.format.open_memmap(part, mode='w+', dtype=np.float32, shape=shape))


def _finish(path, mm):
    if mm is not None:
        part, arr = mm
        arr.flush()
        del arr
        os.replace(part, path)
    a = np.load(path, mmap_mode='r')
    return _with_preview(path, a.shape[1], a.shape[0])


# ------------------------------------------------------------------ TIFF
def _srgb_icc():
    from PIL import ImageCms
    return ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()


def write_tiff(path, src, bits=8, dpi=300, compression='deflate', rows_per_strip=64, level=3):
    """Baseline little-endian TIFF: RGB, SamplesPerPixel 3 and no ExtraSamples (no alpha), sRGB ICC, ResolutionUnit inch. `src` is float (H, W, 3) 0..1."""
    H, W = src.shape[:2]
    full = 2 ** bits - 1
    dtype = '<u2' if bits == 16 else 'u1'
    comp = 8 if compression == 'deflate' else 1
    if W * H * 3 * (bits // 8) > 3.9e9 and comp == 1:
        raise ValueError('uncompressed TIFF would pass 4 GB (classic TIFF limit): use deflate')
    offsets, counts = [], []
    tmp = path + f'.{os.getpid()}.part'
    with open(tmp, 'wb') as f:
        f.write(b'II*\x00\x00\x00\x00\x00')
        for r0 in range(0, H, rows_per_strip):
            band = np.clip(np.asarray(src[r0:r0 + rows_per_strip], np.float32), 0, 1)
            raw = (band * full + 0.5).astype(dtype).tobytes()
            data = zlib.compress(raw, level) if comp == 8 else raw
            offsets.append(f.tell())
            counts.append(len(data))
            f.write(data)
        if f.tell() % 2:
            f.write(b'\x00')
        icc = _srgb_icc()
        extra = {}  # name -> offset of out-of-line value

        def put(blob):
            off = f.tell()
            f.write(blob)
            if f.tell() % 2:
                f.write(b'\x00')
            return off

        def entry(tag, typ, count, value_bytes):
            if len(value_bytes) <= 4:
                return struct.pack('<HHI', tag, typ, count) + value_bytes.ljust(4, b'\x00')
            return struct.pack('<HHII', tag, typ, count, put(value_bytes))

        n = len(offsets)
        tags = [
            entry(256, 4, 1, struct.pack('<I', W)),
            entry(257, 4, 1, struct.pack('<I', H)),
            entry(258, 3, 3, struct.pack('<3H', bits, bits, bits)),
            entry(259, 3, 1, struct.pack('<H', comp)),
            entry(262, 3, 1, struct.pack('<H', 2)),
            entry(273, 4, n, struct.pack(f'<{n}I', *offsets)),
            entry(277, 3, 1, struct.pack('<H', 3)),
            entry(278, 4, 1, struct.pack('<I', rows_per_strip)),
            entry(279, 4, n, struct.pack(f'<{n}I', *counts)),
            entry(282, 5, 1, struct.pack('<II', int(round(dpi * 100)), 100)),
            entry(283, 5, 1, struct.pack('<II', int(round(dpi * 100)), 100)),
            entry(284, 3, 1, struct.pack('<H', 1)),
            entry(296, 3, 1, struct.pack('<H', 2)),
            entry(34675, 7, len(icc), icc),
        ]
        ifd = f.tell()
        f.write(struct.pack('<H', len(tags)) + b''.join(tags) + b'\x00\x00\x00\x00')
        end = f.tell()
        if end >= 2 ** 32:
            raise ValueError('TIFF passed 4 GB (classic TIFF limit)')
        f.seek(4)
        f.write(struct.pack('<I', ifd))
    os.replace(tmp, path)
    return {'bytes': os.path.getsize(path)}


def image_export_tiff(args):
    """Write the image as an RGB TIFF with no alpha channel, sRGB profile embedded, `dpi`, `bits` 8 or 16. `out` is the file (a folder is made); an
    existing file is replaced. 16 bit is only finer than 8 when the image arrived as float (a still-pipeline ref or an upscale); a plain PNG is 8 bit."""
    if not args.get('image'):
        raise ValueError('no image')
    bits = int(args.get('bits', 8))
    if bits not in (8, 16):
        raise ValueError('bits must be 8 or 16')
    out = _abs(args['out'], args.get('base'))
    if not out.lower().endswith(('.tif', '.tiff')):
        out += '.tif'
    os.makedirs(os.path.dirname(out) or '.', exist_ok=True)
    src = load_float(args['image'], args)
    H, W = src.shape[:2]
    info = write_tiff(out, src, bits=bits, dpi=float(args.get('dpi', 300)), compression=args.get('compression', 'deflate'))
    r = {'file': out, 'size': [W, H], 'bits': bits, 'dpi': args.get('dpi', 300), 'channels': 3, 'alpha': False, 'icc': 'sRGB', **info}
    if args.get('image', {}).get('preview'):
        r['preview'] = args['image']['preview']
    return r


# ------------------------------------------------------------------ Topaz
TOPAZ_URL = 'https://api.topazlabs.com/image/v1/enhance'
TOPAZ_SYNC_MAX_PIXELS = 96_000_000  # documented sync ceiling


def _multipart(fields, files):
    boundary = uuid.uuid4().hex
    body = io.BytesIO()
    for k, v in fields.items():
        body.write(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    for k, (name, data, ctype) in files.items():
        body.write(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"; filename="{name}"\r\nContent-Type: {ctype}\r\n\r\n'.encode())
        body.write(data)
        body.write(b'\r\n')
    body.write(f'--{boundary}--\r\n'.encode())
    return body.getvalue(), f'multipart/form-data; boundary={boundary}'


def topaz_enhance(png_bytes, width, height, model='', timeout=900):
    key = cascade_keys.require_key('TOPAZ_API_KEY')
    fields = {'output_width': width, 'output_height': height, 'output_format': 'png'}
    if model:
        fields['model'] = model
    body, ctype = _multipart(fields, {'image': ('input.png', png_bytes, 'image/png')})
    req = urllib.request.Request(TOPAZ_URL, data=body, method='POST', headers={'X-API-Key': key, 'Content-Type': ctype, 'Accept': 'image/png'})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError(f'Topaz HTTP {e.code}: {e.read()[:300].decode("utf-8", "replace")}') from None


def image_upscale_topaz(args):
    """Topaz Image API upscale, then Lanczos/area to the exact final size. COSTS MONEY (1 credit up to 24 MP output, more above): only called when `approve`
    equals the code in the report for this image and settings; otherwise a plain Lanczos resize is returned and the code reported. The sync API caps output
    at 96 MP, so a larger final size is asked of Topaz at 96 MP and finished by resize. Results are cached by image and settings, so a re-cook is free."""
    import cv2
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    src = load_float(args['image'], args)
    h, w = src.shape[:2]
    W = int(args['width'])
    H = int(args.get('height') or 0) or round(h * W / w)
    tw, th = W, H
    if tw * th > TOPAZ_SYNC_MAX_PIXELS:
        s = (TOPAZ_SYNC_MAX_PIXELS / (tw * th)) ** 0.5
        tw, th = int(tw * s), int(th * s)
    model = str(args.get('model') or '')
    sig = hashlib.sha256(np.ascontiguousarray(src[::8, ::8]).tobytes() + f'{w}x{h}>{tw}x{th}:{model}'.encode()).hexdigest()[:10]
    topaz_npy = os.path.join(_cache(args), f'topaz_{sig}.npy')
    report = ''

    def resized(a):
        out_path, mm = _npy_out({**args, 'sig': sig, 'called': os.path.exists(topaz_npy)}, 'topaz_final', (H, W, 3))
        if mm is not None:
            arr = mm[1]
            full = cv2.resize(np.ascontiguousarray(a), (W, H), interpolation=cv2.INTER_LANCZOS4 if W > a.shape[1] else cv2.INTER_AREA)
            arr[:] = np.clip(full, 0, 1)
        return _finish(out_path, mm)

    if os.path.exists(topaz_npy):
        report = f'Topaz {w}x{h} -> {tw}x{th} (cached), final {W}x{H}'
        return {**resized(np.load(topaz_npy, mmap_mode='r')), 'report': report, 'code': sig}
    if not args.get('enabled') or str(args.get('approve', '')).strip() != sig:
        report = f'Topaz NOT called ({w}x{h} -> {tw}x{th}, costs credits). Approval code: {sig}. Plain resize used.'
        return {**resized(src), 'report': report, 'code': sig}
    buf = io.BytesIO()
    Image.fromarray((np.clip(np.asarray(src), 0, 1) * 255 + 0.5).astype(np.uint8)).save(buf, 'PNG', compress_level=3)
    data = topaz_enhance(buf.getvalue(), tw, th, model)
    with Image.open(io.BytesIO(data)) as im:
        got = np.asarray(im.convert('RGB'), np.float32) / 255
    np.save(topaz_npy, got)
    report = f'Topaz {w}x{h} -> {got.shape[1]}x{got.shape[0]} (called), final {W}x{H}'
    return {**resized(got), 'report': report, 'code': sig}


# ------------------------------------------------------------------ upres (one stage, every engine)
GIGAPIXEL_BIN = '/Applications/Topaz Gigapixel AI.app/Contents/Resources/bin/gigapixel'
PAID_ENGINES = ('magnific', 'topaz')
MAGNIFIC_OPTS = ('prompt', 'optimized_for', 'magnific_engine', 'creativity', 'hdr', 'resemblance', 'fractality')


def _upres_raw(engine, src, W, H, args, cache):
    """The engine's own output, before the exact final resize. Returns (array float32 RGB 0..1, note)."""
    import subprocess
    import cv2
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    h, w = src.shape[:2]
    if engine == 'realesrgan':
        here = os.path.dirname(os.path.abspath(__file__))
        inp = os.path.join(cache, f'upres_in_{os.getpid()}.npy')
        np.save(inp, np.ascontiguousarray(src, np.float32))
        part = inp + '.out.npy'
        py = os.environ.get('CASCADE_TORCH_PYTHON') or os.path.expanduser('~/Documents/Cascade/cloud-plots/.venv/bin/python')
        wts = _abs(args.get('weights') or 'assets/models/RealESRGAN_x2plus.pth', os.path.dirname(here))
        subprocess.run([py, os.path.join(here, 'superres_worker.py'), inp, part, wts, str(args.get('tile') or 512), '16'], check=True)
        out = np.load(part)
        os.remove(inp)
        os.remove(part)
        return out, 'Real-ESRGAN x2plus'
    if engine == 'magnific':
        import magnific
        scale = args['_scale']
        opts = {('engine' if k == 'magnific_engine' else k): args[k] for k in MAGNIFIC_OPTS if args.get(k) not in (None, '', 0, 0.0)}
        bgr = cv2.cvtColor((np.clip(np.asarray(src), 0, 1) * 255 + 0.5).astype(np.uint8), cv2.COLOR_RGB2BGR)
        out = magnific.upscale_remote(bgr, scale_factor=scale, **opts)
        return cv2.cvtColor(out, cv2.COLOR_BGR2RGB).astype(np.float32) / 255, f'Magnific {scale}'
    if engine == 'topaz':
        tw, th = W, H
        if tw * th > TOPAZ_SYNC_MAX_PIXELS:
            s = (TOPAZ_SYNC_MAX_PIXELS / (tw * th)) ** 0.5
            tw, th = int(tw * s), int(th * s)
        buf = io.BytesIO()
        Image.fromarray((np.clip(np.asarray(src), 0, 1) * 255 + 0.5).astype(np.uint8)).save(buf, 'PNG', compress_level=3)
        with Image.open(io.BytesIO(topaz_enhance(buf.getvalue(), tw, th, str(args.get('model') or '')))) as im:
            return np.asarray(im.convert('RGB'), np.float32) / 255, f'Topaz API {tw}x{th}'
    if engine == 'gigapixel':
        # Gigapixel CLI, local and free. Flags not yet checked against `gigapixel --help` on this machine; `gigapixel_args` overrides them.
        binary = str(args.get('gigapixel_bin') or GIGAPIXEL_BIN)
        work = os.path.join(cache, f'upres_gp_{os.getpid()}')
        os.makedirs(work, exist_ok=True)
        inp = os.path.join(work, 'in.tif')
        write_tiff(inp, src, bits=16)
        outdir = os.path.join(work, 'out')
        os.makedirs(outdir, exist_ok=True)
        scale = args['_scale_n']
        extra = str(args.get('gigapixel_args') or '').split()
        model = str(args.get('model') or '')
        cmd = [binary, '-i', inp, '-o', outdir, '--scale', str(scale)] + (['-m', model] if model else []) + extra
        p = subprocess.run(cmd, capture_output=True, text=True)
        files = [os.path.join(outdir, f) for f in os.listdir(outdir)]
        if p.returncode != 0 or not files:
            raise RuntimeError(f'Gigapixel failed ({p.returncode}): {" ".join(cmd)}\n{(p.stderr or p.stdout)[-600:]}')
        a = cv2.imread(max(files, key=os.path.getmtime), cv2.IMREAD_UNCHANGED)
        a = a[..., :3][..., ::-1] if a.ndim == 3 else np.stack([a] * 3, -1)
        return a.astype(np.float32) / (65535 if a.dtype == np.uint16 else 255), f'Gigapixel {scale}x'
    raise ValueError(f'unknown upres engine {engine!r}')


def image_upres(args):
    """Upres to an exact print size with a choice of engine, then Lanczos/area to width x height.
      off         plain resize
      realesrgan  Real-ESRGAN x2plus, local, free (torch Python, CASCADE_TORCH_PYTHON)
      gigapixel   Topaz Gigapixel CLI, local, free (needs the app's licence on this Mac)
      magnific    hosted, COSTS MONEY (MAGNIFIC_KEY); scale = smallest 2x/4x/8x/16x reaching the width; output side capped at 10000 px
      topaz       Topaz Image API, COSTS CREDITS (TOPAZ_API_KEY); sync output capped at 96 MP
    Paid engines only call when `enabled` is on AND `approve` equals the code in the report for this image, engine and settings; until then a plain resize
    is returned and the code reported. Every engine's raw output is cached by image and settings, so a re-cook is free."""
    import cv2
    engine = str(args.get('engine') or 'off')
    src = load_float(args['image'], args)
    h, w = src.shape[:2]
    W = int(args['width'])
    H = int(args.get('height') or 0) or round(h * W / w)
    sc = str(args.get('scale') or '')
    n = int(sc.rstrip('x')) if sc else next((s for s in (2, 4, 8, 16) if w * s >= W), 16)
    if engine == 'gigapixel':
        n = min(n, 6) if not sc else n
    args = {**args, '_scale': f'{n}x', '_scale_n': n}
    settings = {k: args.get(k) for k in ('_scale', 'model', 'gigapixel_args', 'weights') + MAGNIFIC_OPTS if args.get(k) not in (None, '', 0, 0.0)}
    if engine == 'topaz':
        settings = {'size': f'{W}x{H}', 'model': args.get('model') or ''}
    sig = hashlib.sha256(np.ascontiguousarray(src[::8, ::8]).tobytes() + f'{w}x{h}:{engine}:{sorted(settings.items())}'.encode()).hexdigest()[:10]
    cache = _cache(args)
    raw_npy = os.path.join(cache, f'upres_{engine}_{sig}.npy')

    def resized(a, state):
        out_path, mm = _npy_out({**args, 'sig': sig, 'state': state}, 'upres_final', (H, W, 3))
        if mm is not None:
            full = cv2.resize(np.ascontiguousarray(a), (W, H), interpolation=cv2.INTER_LANCZOS4 if W > a.shape[1] else cv2.INTER_AREA)
            mm[1][:] = np.clip(full, 0, 1)
        return _finish(out_path, mm)

    if engine == 'off':
        return {**resized(src, 'off'), 'report': f'Plain resize {w}x{h} -> {W}x{H}', 'code': sig}
    if os.path.exists(raw_npy):
        got = np.load(raw_npy, mmap_mode='r')
        return {**resized(got, 'raw'), 'report': f'{engine} {w}x{h} -> {got.shape[1]}x{got.shape[0]} (cached), final {W}x{H}', 'code': sig}
    if engine in PAID_ENGINES and (not args.get('enabled') or str(args.get('approve', '')).strip() != sig):
        return {**resized(src, 'unapproved'), 'report': f'{engine} NOT called ({w}x{h}, {args["_scale"] if engine == "magnific" else f"{W}x{H}"}, costs money). Approval code: {sig}. Plain resize used.', 'code': sig}
    got, note = _upres_raw(engine, src, W, H, args, cache)
    np.save(raw_npy, np.ascontiguousarray(got, np.float32))
    return {**resized(got, 'raw'), 'report': f'{note}: {w}x{h} -> {got.shape[1]}x{got.shape[0]} (called), final {W}x{H}', 'code': sig}


# ------------------------------------------------------------------ grain
BAND = 256


def _band_noise(seed, band, width):
    return np.random.default_rng([int(seed), band]).standard_normal((BAND, width), dtype=np.float32)


def _noise_rows(seed, r0, r1, width):
    """Unit-variance noise for rows [r0, r1): each band of 256 rows has its own seed, so any slice is reproducible without the rest."""
    parts = []
    for b in range(max(r0, 0) // BAND, (r1 - 1) // BAND + 1):
        n = _band_noise(seed, b, width)
        lo, hi = max(r0 - b * BAND, 0), min(r1 - b * BAND, BAND)
        parts.append(n[lo:hi])
    return np.concatenate(parts, 0)


def image_film_grain(args):
    """Luminance grain drawn at the image's own resolution (so it can follow an upscale). `amount` is the grain's standard deviation in 0..1 lightness,
    `size` its softness in px (0 = per-pixel, 1.2 is fine film), `chroma` 0..1 how much of it is coloured (0 = grey grain), `midBias` 0..1 how much it
    fades in pure shadows and highlights (0 = flat). Seeded; rows are generated in bands so a 140 MP plate needs no full-size noise array."""
    import cv2
    src = load_float(args['image'], args)
    H, W = src.shape[:2]
    amount, size = float(args.get('amount', 0.03)), float(args.get('size', 1.2))
    chroma, bias, seed = float(args.get('chroma', 0)), float(args.get('midBias', 0.5)), int(args.get('seed', 1))
    path, mm = _npy_out(args | {'_src': args['image'].get('npy') or args['image'].get('path')}, 'grain', (H, W, 3))
    if mm is not None:
        out = mm[1]
        halo = int(np.ceil(3 * size)) + 1 if size > 0 else 0
        k = max(1, int(np.ceil(size * 3)) * 2 + 1)
        norm = float(np.sum(cv2.getGaussianKernel(k, size) ** 2)) if size > 0 else 1.0  # std of a separably blurred unit white field

        def field(sd, r0, r1):
            lo, hi = max(r0 - halo, 0), min(r1 + halo, H)
            n = _noise_rows(sd, lo, hi, W)
            if size > 0:
                n = cv2.GaussianBlur(n, (k, k), size)
                n /= norm  # restore unit variance of the blurred white field
            return n[r0 - lo:r1 - lo]

        for r0 in range(0, H, 512):
            r1 = min(r0 + 512, H)
            a = np.clip(np.asarray(src[r0:r1], np.float32), 0, 1)
            lum = (a @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
            weight = (1 - bias) + bias * 4 * lum * (1 - lum)
            g = field(seed, r0, r1)[..., None]
            if chroma > 0:
                c = np.stack([field(seed + 101 + i, r0, r1) for i in range(3)], -1)
                g = (1 - chroma) * g + chroma * c
            out[r0:r1] = np.clip(a + amount * weight * g, 0, 1)
    r = _finish(path, mm)
    r['report'] = f'grain {amount} size {size}px chroma {chroma} seed {seed} at {W}x{H}'
    return r


STAGES = {
    'image_export_tiff': image_export_tiff,
    'image_upscale_topaz': image_upscale_topaz,
    'image_upres': image_upres,
    'image_film_grain': image_film_grain,
}
