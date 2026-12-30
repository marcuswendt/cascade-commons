"""Real-ESRGAN x2plus worker for the image-superres node (lifted from cloud-plots uprez.py, 25 Nov 2026).
Runs under a Python that has torch (default: the cloud-plots venv; override with $CASCADE_TORCH_PYTHON), because commons' own python has none.
The RRDBNet generator is the public, MIT-licensed Real-ESRGAN network, reimplemented so basicsr (which does not build here) is not needed; the official
RealESRGAN_x2plus.pth weights load with a strict key check. Usage: superres_worker.py in.npy out.npy weights.pth [tile] [pad]
Input float32 sRGB H x W x 3 (0..1), output the same at 2x, tiled with reflected context, on MPS when available else CPU."""
import sys
import numpy as np


def _pixel_unshuffle(x, scale):
    import torch
    b, c, h, w = x.size()
    h, w = h // scale, w // scale
    x = x.view(b, c, h, scale, w, scale)
    return x.permute(0, 1, 3, 5, 2, 4).reshape(b, c * scale * scale, h, w)


def _build_rrdbnet():
    import torch.nn as nn
    import torch.nn.functional as F

    class ResidualDenseBlock(nn.Module):
        def __init__(self, nf=64, gc=32):
            super().__init__()
            self.conv1 = nn.Conv2d(nf, gc, 3, 1, 1)
            self.conv2 = nn.Conv2d(nf + gc, gc, 3, 1, 1)
            self.conv3 = nn.Conv2d(nf + 2 * gc, gc, 3, 1, 1)
            self.conv4 = nn.Conv2d(nf + 3 * gc, gc, 3, 1, 1)
            self.conv5 = nn.Conv2d(nf + 4 * gc, nf, 3, 1, 1)
            self.lrelu = nn.LeakyReLU(0.2, inplace=True)

        def forward(self, x):
            x1 = self.lrelu(self.conv1(x))
            x2 = self.lrelu(self.conv2(_cat(x, x1)))
            x3 = self.lrelu(self.conv3(_cat(x, x1, x2)))
            x4 = self.lrelu(self.conv4(_cat(x, x1, x2, x3)))
            x5 = self.conv5(_cat(x, x1, x2, x3, x4))
            return x5 * 0.2 + x

    def _cat(*xs):
        import torch
        return torch.cat(xs, 1)

    class RRDB(nn.Module):
        def __init__(self, nf, gc=32):
            super().__init__()
            self.rdb1 = ResidualDenseBlock(nf, gc)
            self.rdb2 = ResidualDenseBlock(nf, gc)
            self.rdb3 = ResidualDenseBlock(nf, gc)

        def forward(self, x):
            out = self.rdb1(x)
            out = self.rdb2(out)
            out = self.rdb3(out)
            return out * 0.2 + x

    class RRDBNet(nn.Module):
        """scale=2 variant: pixel-unshuffle the input by 2 before the body
        (so the network operates at the same internal resolution the x4
        model does), then two unconditional 2x nearest-upsample+conv steps
        bring it back — net effect 2x the input's own H/W. This matches
        the official architecture's forward pass exactly (both upsample
        steps always run, regardless of scale — verified against the
        x2plus checkpoint's actual output size, not assumed from the
        variable name)."""
        def __init__(self, nf=64, nb=23, gc=32):
            super().__init__()
            self.conv_first = nn.Conv2d(12, nf, 3, 1, 1)  # 3ch * 2^2 (pixel-unshuffle)
            self.body = nn.Sequential(*[RRDB(nf, gc) for _ in range(nb)])
            self.conv_body = nn.Conv2d(nf, nf, 3, 1, 1)
            self.conv_up1 = nn.Conv2d(nf, nf, 3, 1, 1)
            self.conv_up2 = nn.Conv2d(nf, nf, 3, 1, 1)
            self.conv_hr = nn.Conv2d(nf, nf, 3, 1, 1)
            self.conv_last = nn.Conv2d(nf, 3, 3, 1, 1)
            self.lrelu = nn.LeakyReLU(0.2, inplace=True)

        def forward(self, x):
            feat = _pixel_unshuffle(x, 2)
            feat = self.conv_first(feat)
            feat = feat + self.conv_body(self.body(feat))
            feat = self.lrelu(self.conv_up1(F.interpolate(feat, scale_factor=2, mode="nearest")))
            feat = self.lrelu(self.conv_up2(F.interpolate(feat, scale_factor=2, mode="nearest")))
            return self.conv_last(self.lrelu(self.conv_hr(feat)))

    return RRDBNet()




def main(inp, outp, weights, tile=512, pad=16):
    import torch
    dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
    state = torch.load(weights, map_location='cpu', weights_only=True)
    params = state.get('params_ema', state.get('params', state))
    model = _build_rrdbnet()
    missing, unexpected = model.load_state_dict(params, strict=False)
    if missing or unexpected:
        raise RuntimeError(f'weights do not match RRDBNet: missing={missing} unexpected={unexpected}')
    model.eval().to(dev)
    a = np.load(inp, mmap_mode='r')
    h, w = a.shape[:2]
    if not np.isfinite(a[::16, ::16]).all() or float(np.max(a[::16, ::16])) <= 0:
        raise RuntimeError('superres input is empty or not finite (an upstream layer is black or NaN)')
    ov = max(int(pad), 32) * 2  # tiles overlap by 2*pad source px and are cross-faded with a linear ramp, so no seams
    step = tile - ov
    acc = np.zeros((h * 2, w * 2, 3), np.float32)
    wsum = np.zeros((h * 2, w * 2), np.float32)
    def starts(n):
        if n <= tile: return [0]
        v = list(range(0, n - tile, step)); v.append(n - tile); return v
    ys, xs = starts(h), starts(w)
    total, n = len(ys) * len(xs), 0
    def ramp(n_out, lo, hi, r):
        v = np.ones(n_out, np.float32)
        if lo: v[:r] = np.linspace(0, 1, r + 2, dtype=np.float32)[1:-1]
        if hi: v[-r:] = np.linspace(1, 0, r + 2, dtype=np.float32)[1:-1]
        return v
    for y0 in ys:
        y1 = min(y0 + tile, h); y0 = max(0, y1 - tile)
        for x0 in xs:
            x1 = min(x0 + tile, w); x0 = max(0, x1 - tile)
            t = torch.from_numpy(np.ascontiguousarray(a[y0:y1, x0:x1])).permute(2, 0, 1).unsqueeze(0).to(dev)
            with torch.no_grad():
                o = model(t).squeeze(0).permute(1, 2, 0).clamp(0, 1).cpu().numpy()
            if not np.isfinite(o).all():
                raise RuntimeError(f'non-finite output at tile y{y0} x{x0}')
            if float(o.max()) <= 0 and float(t.max()) > 0:
                raise RuntimeError(f'all-black output for a non-black tile y{y0} x{x0}')
            r = ov  # output px of overlap
            wy = ramp((y1 - y0) * 2, y0 > 0, y1 < h, r)
            wx = ramp((x1 - x0) * 2, x0 > 0, x1 < w, r)
            wt = wy[:, None] * wx[None, :]
            acc[y0 * 2:y1 * 2, x0 * 2:x1 * 2] += o * wt[..., None]
            wsum[y0 * 2:y1 * 2, x0 * 2:x1 * 2] += wt
            n += 1
            if n % 20 == 0:
                print(f'tile {n}/{total}', file=sys.stderr, flush=True)
    if float(wsum.min()) <= 0:
        raise RuntimeError('some output pixels were never covered by a tile')
    acc /= wsum[..., None]
    np.save(outp, acc)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3], *(int(v) for v in sys.argv[4:6]))
