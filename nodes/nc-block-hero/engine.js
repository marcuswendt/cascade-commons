// nc-block-hero engine: New Conditions Vol 1, The Block as the hero (Layer stack framing).
// A year of research drops onto a pile, sheet by sheet in date order: loose and scattered in the
// winter after Claude Code lands (Dec 2025), more ordered as the year goes, colour arriving as the
// topics form. The article pages land on top in late summer. Then the whole pile squares up and
// condenses, band by band from the bottom, into the book with its cover on top. Holds, then dithers
// back to nothing. One loop: u = 0..1.
//
// Plain JS with no DOM, shared by the Cascade node (nodes/nc-block-hero/index.ts) and the artifact
// (the same file with `export ` stripped). Two parts, kept apart so a GPU renderer can take over:
//   createStory({data, seed})  the data loader, timeline, per-sheet transforms, camera path and the
//                              print on every sheet (inkAt). No pixels.
//   createCpuRenderer(story, {W, H, makeCanvas})  the software z-buffer; render(u, ss) → RGBA bytes.
//   makeCanvas(w,h) returns a 2D context, used only to set the masthead type.
export function createStory(opts) {
  'use strict';
  var data = opts.data || {};
  var SEED = opts.seed || 3;

  /* ===== noise and colour ===== */
  function hash1(n) { var s = Math.sin(n) * 43758.5453123; return s - Math.floor(s); }
  function fract(x) { return x - Math.floor(x); }
  function hash2(x, y) { var px = fract(x * 123.34), py = fract(y * 456.21); var d = px * (px + 45.32) + py * (py + 45.32); px += d; py += d; return fract(px * py); }
  function vn(x, y) { var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); var a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1); return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy; }
  function fbm(x, y, o) { o = o || 5; var s = 0, a = 0.5; for (var i = 0; i < o; i++) { s += a * vn(x, y); x *= 2.03; y *= 2.03; a *= 0.5; } return s; }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smoothstep(a, b, x) { var t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
  function toGam(c) { return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }
  function okLin(L, a, b) {
    var l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3), m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3), s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  }
  function oklch(L, C, h) {
    h = h * Math.PI / 180; L = Math.min(1, Math.max(0, L)); var c = C;
    for (var i = 0; i < 10; i++) { var r = okLin(L, c * Math.cos(h), c * Math.sin(h)); if (r.every(function (v) { return v >= -1e-4 && v <= 1.0001; })) return r.map(function (v) { return toGam(Math.min(1, Math.max(0, v))); }); c *= 0.75; }
    return okLin(L, 0, 0).map(function (v) { return toGam(Math.min(1, Math.max(0, v))); });
  }
  function qz(v, s) { return Math.round(v / s) * s; }

  /* ===== the book ===== */
  var BX = 25, BZ = 18, DEG = Math.PI / 180;
  var PIECES = [
    { title: 'Human First', pen: [0.84, 0.17, 95] }, { title: 'Being Human Now', pen: [0.55, 0.2, 262] },
    { title: 'Resonant Spaces', pen: [0.64, 0.18, 150] }, { title: 'Agency', pen: [0.6, 0.22, 28] },
    { title: 'Material Library', pen: [0.6, 0.12, 115] }, { title: 'Being There', pen: [0.7, 0.18, 52] },
    { title: 'Leave More Gaps', pen: [0.66, 0.22, 355] }, { title: 'Cloud Observatory', pen: [0.72, 0.12, 228] }];
  var PAPER = [0.975, 0.004, 95], BLACK = [0.21, 0.004, 60];
  var INK = { paper: 0, pen: 1, silver: 2, black: 3, tint: 4 };

  /* ===== timeline (u = 0..1 of the loop) ===== */
  var A0 = 0.03, A1 = 0.58;          // the year's drops
  var DROP = 0.014;                  // one sheet's fall
  var CS0 = 0.6, CS1 = 0.7, CD = 0.075; // condense starts (bottom band first) and its length
  var OUT0 = 0.93, OUT1 = 0.98;      // dither back to nothing
  var BOOK_H = 1.6;                  // the finished block's height (cm)

  /* ===== the year: one function, so the real dataset swaps in =====
     Real data (data.items): [{date:'2026-01-07', kind:'research'|'page', article:1..8 or null}].
     Placeholder (data.weeks): research files per week from 1 Dec 2025, plus 8 articles of pages
     written late summer to autumn. d = 0..1 over Dec 2025 → mid Nov 2026. */
  function yearItems() {
    var start = Date.UTC(2025, 11, 1), end = Date.UTC(2026, 10, 15), span = end - start, out = [];
    if (data.items && data.items.length) {
      data.items.forEach(function (it, i) {
        var d = clamp01((Date.parse(it.date) - start) / span);
        out.push({ d: d, kind: it.kind === 'page' ? 'page' : 'research', topic: it.article ? (it.article - 1) % 8 : Math.floor(hash1(i * 7.31 + 5) * 8) });
      });
    } else {
      var weeks = data.weeks || [2, 4, 9, 22, 38, 41, 36, 30, 27, 24, 26, 22, 25, 28, 24, 21, 19, 23, 26, 22, 20, 18, 17, 19, 22, 24, 21, 18, 15, 13, 12, 14, 17, 19, 22, 24, 23, 21, 20, 18, 17, 16, 14, 12, 10, 9, 8, 6, 5, 4, 3, 2];
      weeks.forEach(function (n, w) { for (var i = 0; i < n; i++) out.push({ d: (w + (i + 0.5) / n) / weeks.length * 0.97, kind: 'research', topic: Math.floor(hash1(SEED * 3.7 + out.length * 1.917) * 8) }); });
      var pages = data.pages || [8, 10, 9, 8, 10, 9, 8, 8];
      pages.forEach(function (n, k) { var a = 0.6 + k * 0.035; for (var i = 0; i < n; i++) out.push({ d: a + 0.14 * (i + 0.5) / n, kind: 'page', topic: k }); });
    }
    out.sort(function (a, b) { return a.d - b.d; });
    return out;
  }

  /* ===== sheets ===== */
  var LAYW = [0.16, 0.16, 0.08, 0.1, 0.08, 0.2, 0.22];
  function pickLay(h) { var a = 0; for (var i = 0; i < LAYW.length; i++) { a += LAYW[i]; if (h < a) return i; } return 5; }
  var SIZES = [[10, 16, 7, 11], [5, 8, 7, 10], [7, 10, 4.5, 6.5], [3, 5, 3, 5], [12, 20, 8, 13]];
  function build() {
    var items = yearItems(), out = [], y = 0;
    items.forEach(function (it, i) {
      function hh(j) { return hash1(SEED * 19.7 + i * 3.31 + j * 11.13); }
      var page = it.kind === 'page', d = it.d;
      var chaos = page ? 0.05 : 0.18 + 0.82 * (1 - smoothstep(0.02, 0.8, d));
      var sz = SIZES[Math.min(SIZES.length - 1, Math.floor(hh(0) * SIZES.length))];
      var w = page ? BX : sz[0] + hh(1) * (sz[1] - sz[0]), dd = page ? BZ : sz[2] + hh(2) * (sz[3] - sz[2]);
      var tp = page ? 0.045 : 0.03;
      var wa = hh(9) * 12;
      out.push({
        id: i, piece: it.topic, band: it.topic, page: page, cover: false, d: d,
        a: A0 + (A1 - A0) * d, w: w, dd: dd, tp: tp, yp: y,
        ox: (hh(3) - 0.5) * 2 * chaos * 15, oz: (hh(4) - 0.5) * 2 * chaos * 10, th: qz((hh(5) - 0.5) * 2 * chaos * 70 * DEG, 2.5 * DEG), spin: (hh(6) - 0.5) * 40 * DEG,
        lay: page ? pickLay(hh(7) * 0.78) : pickLay(hh(7)), mono: !page && hh(8) > 0.06 + 0.94 * smoothstep(0.04, 0.72, d),
        tone: (hh(10) - 0.5) * (page ? 0.03 : 0.06), ox2: (hh(11) - 0.5) * 16, oz2: (hh(12) - 0.5) * 10, wa: wa, wb: Math.min(BX, wa + 7 + hh(13) * 10), cut: 4 + hh(14) * 14,
        side: hh(15) < 0.5, tintL: 0.8 + hh(16) * 0.1, hb: hh(17), wk: hh(18) * 8, cell: 2.2 + hh(19) * 3.5
      });
      y += tp;
    });
    var last = out.length ? out[out.length - 1].a : A1;
    out.push({ id: out.length, piece: -2, band: -1, page: true, cover: true, d: 1, a: Math.min(A1 + 0.008, last + 0.008), w: BX, dd: BZ, tp: 0.04, yp: y, ox: 0, oz: 0, th: 0, spin: 0, lay: 0, mono: false, tone: 0, hb: 1 });
    // the finished book: bands bottom → top are 08 … 01, then the cover; inside a band, date order
    var order = out.map(function (_, i) { return i; }).sort(function (i, j) {
      var a = out[i], b = out[j]; var ra = a.cover ? 99 : 7 - a.band, rb = b.cover ? 99 : 7 - b.band;
      return ra - rb || a.d - b.d || i - j;
    });
    var nIn = out.length - 1, tf = (BOOK_H - 0.04) / nIn, yf = 0;
    order.forEach(function (s, r) {
      var sh = out[s]; sh.tf = sh.cover ? 0.04 : tf; sh.yf = yf; yf += sh.tf;
      sh.above = r + 1 < order.length ? order[r + 1] : -1;
      var rank = sh.cover ? 8 : 7 - sh.band;
      sh.cs = CS0 + (CS1 - CS0) * rank / 8 + hash1(SEED * 5.1 + s * 0.731) * 0.015;
    });
    return out;
  }
  var sheets = build(), ns = sheets.length;

  /* ===== print on the sheets (coordinates normalised to the book page, 0..BX × 0..BZ) ===== */
  function penMark(p, x, w) {
    switch (p) {
      case 0: { var r = Math.hypot(x - 8.5, w - 2.6); return r < 13 && fract(r / 0.95) < 0.34; }
      case 1: return fbm(x * 0.28 + w * 0.16, w * 0.34 - x * 0.05, 3) > 0.6;
      case 2: { var dx = x - 16, dw = w - 2.2, r2 = Math.hypot(dx, dw); return r2 < 11 && fract(r2 / 0.8) < 0.4 && vn(Math.atan2(dw, dx) * 4 + 7, r2 * 0.9) > 0.36; }
      case 3: { var qx = Math.floor(x / 0.42), qw = Math.floor(w / 0.42), r3 = Math.hypot((qx * 0.42 - 12) * 0.95, (qw * 0.42 - 2.6) * 1.35); return r3 < 10 && fract(r3 / 0.85) < 0.55 && hash1(qx * 12.9898 + qw * 78.233) > 0.22; }
      case 4: { var v = fbm(x * 0.16 + 3, w * 0.2 + 1, 3) * 7; return fract(v) < 0.15; }
      case 5: { var a = Math.atan2(w + 4, x - 12.5), r5 = Math.hypot(x - 12.5, w + 4); return r5 > 6.2 && fract(a * 46 / Math.PI) < 0.42; }
      case 6: { var row = Math.floor(w / 0.6); if (fract(w / 0.6) > 0.5) return false; var seg = Math.floor(x / 1.5 + hash1(row * 3.7) * 4); return hash1(row * 11.3 + seg * 1.7) > 0.42; }
      case 7: return fract((w + 0.9 * Math.sin(x * 0.42 + w * 0.25)) / 0.72) < 0.32;
    }
    return false;
  }
  function coverInk(px, pz) {
    var q = 0.3, qx = Math.floor(px / q) * q, qzz = Math.floor(pz / q) * q, ex = (qx - 13.5) / 7.6, ez = (qzz - 11.6) / 4.4, rr = Math.hypot(ex * 0.9 + ez * 0.35, ez), lump = (fbm(qx * 0.22 + 4, qzz * 0.22 + 9, 3) - 0.5) * 0.7;
    if (rr < 1 + lump) { var cell = hash1(Math.floor(qx / q) * 3.1 + Math.floor(qzz / q) * 17.7); if (cell < 0.6 * smoothstep(0.42, 0.62, fbm(qx * 0.25 + 2, qzz * 0.25 + 5, 3))) return INK.silver; return INK.black; }
    return INK.paper;
  }
  function inkRaw(sh, px, pz) {
    var p = sh.piece, w = sh.wk + (BZ - pz) * 0.55, hb = sh.hb;
    if (hb < 0.42 && pz > BZ - 0.8 && hash1(Math.floor(px / 3.1) + hb * 50) > 0.2) return INK.pen;
    if (hb > 0.7 && px > BX - 0.8 && hash1(Math.floor(pz / 2.3) + hb * 70) > 0.25) return INK.pen;
    var mx = px + sh.ox2, mw = w + sh.oz2;
    switch (sh.lay) {
      case 0: return penMark(p, mx, mw) ? INK.pen : INK.paper;
      case 1: if (px > sh.wa && px < sh.wb && penMark(p, px, w)) return INK.pen; break;
      case 2: { var inB = sh.side ? px < sh.wb : px > sh.wa; if (inB) return penMark(p, mx, mw) ? INK.paper : INK.black; break; }
      case 3: if (sh.side ? pz < sh.cut : pz > sh.cut) return penMark(p, mx, mw) ? INK.pen : INK.silver; if (penMark(p, mx, mw) && px > sh.wa && px < sh.wb) return INK.pen; return INK.paper;
      case 4: return penMark(p, mx, mw) ? INK.black : INK.tint;
      case 5: { var hy = 2 + sh.cut * 0.5; if (px > 1.6 && px < 1.6 + sh.wa * 0.9 + 4 && pz > hy && pz < hy + 1.1) return INK.black; break; }
      case 6: { // a board of frames: the iterations laid side by side
        var cw = sh.cell, fx = fract(px / cw), fz = fract(pz / cw * 1.3);
        if (fx < 0.12 || fz < 0.14) return INK.paper;
        var hh = hash1(Math.floor(px / cw) * 7.1 + Math.floor(pz / cw * 1.3) * 13.7 + sh.id * 0.37);
        if (hh < 0.28) return INK.paper; if (hh < 0.56) return penMark(p, mx, mw) ? INK.pen : INK.paper;
        if (hh < 0.7) return INK.black; if (hh < 0.84) return INK.tint; return INK.silver;
      }
    }
    for (var j = 0; j < 2; j++) { var cx = 2 + hash1(SEED + p * 17.3 + j * 5.9 + sh.lay * 3.1) * 21, ddx = 1.4 * Math.sin(w * 0.2 + j * 2.1 + p) + 0.35 * Math.sin(pz * 0.3 + j); if (Math.abs(px - cx - ddx) < 0.3 + 0.08 * j) return INK.black; }
    var cz = 3 + sh.cut * 0.7 + 1.2 * Math.sin(sh.wk * 0.22 + p * 1.7) + 0.4 * Math.sin(px * 0.5); if (px > BX - 2.5 && Math.abs(pz - cz) < 0.32) return INK.black;
    if (hb > 0.55 && hb < 0.68 && px > BX - 3 && pz > 6 && pz < 13) return INK.silver;
    return INK.paper;
  }
  function inkAt(sh, px, pz) {
    if (sh.cover) return coverInk(px, pz);
    var r = inkRaw(sh, px, pz);
    if (sh.mono) { if (r === INK.pen) return INK.black; if (r === INK.tint) return INK.silver; }
    return r;
  }

  /* ===== where each sheet is at u ===== */
  function I3() { return [1, 0, 0, 0, 1, 0, 0, 0, 1]; }
  function rotY(a) { var c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; }
  function mv(M, v) { return [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]]; }
  function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function about(M, C, d) { var mc = mv(M, C); return [C[0] + d[0] - mc[0], C[1] + d[1] - mc[1], C[2] + d[2] - mc[2]]; }
  function place(s, u) {
    var sh = sheets[s]; if (u < sh.a) return null;
    var drop = 1 - clamp01((u - sh.a) / DROP), k = qz(smoothstep(sh.cs, sh.cs + CD, u), 0.125);
    var w = sh.w + (BX - sh.w) * k, d = sh.dd + (BZ - sh.dd) * k, ox = sh.ox * (1 - k), oz = sh.oz * (1 - k);
    var th = k >= 1 ? 0 : qz((sh.th + drop * drop * sh.spin) * (1 - k), 1.25 * DEG);
    var y = (sh.yp + qz(drop * drop * 2.4, 0.3)) * (1 - k) + sh.yf * k, t = sh.tp * (1 - k) + sh.tf * k;
    var M = th === 0 ? I3() : rotY(th);
    return { s: s, x0: 0, x1: w, z0: 0, z1: d, t: t, y: y, done: k >= 1, M: M, T: about(M, [w / 2, 0, d / 2], [BX / 2 - w / 2 + ox, y, BZ / 2 - d / 2 + oz]) };
  }
  function cellsAt(u) { var out = []; for (var s = 0; s < ns; s++) { var c = place(s, u); if (c) out.push(c); } return out; }
  function topAt(u) { var top = 0; for (var s = 0; s < ns; s++) { var c = place(s, u); if (c && c.y + c.t > top) top = c.y + c.t; } return top; }

  /* ===== camera path: rises with the pile, wide while the year is loose, tight on the book =====
     World framing only: look at F, with halfW world units either side of the frame's centre line,
     F placed at yFrac of the frame height. A renderer turns that into its own projection. */
  var yaw = 30 * DEG, pit = 26 * DEG;
  var view = {
    yaw: yaw, pitch: pit,
    vdir: [Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)],
    R: [Math.cos(yaw), 0, -Math.sin(yaw)],
    UP: [-Math.sin(yaw) * Math.sin(pit), Math.cos(pit), -Math.cos(yaw) * Math.sin(pit)],
    light: norm([-0.45, 0.8, 0.4])
  };
  function camera(u) {
    var top = 0; for (var j = 0; j < 6; j++) top += topAt(Math.max(0, u - j * 0.007)); top /= 6;
    var dn = clamp01((u - A0) / (A1 - A0)), loose = 0.18 + 0.82 * (1 - smoothstep(0.02, 0.8, dn));
    var settle = 1 - smoothstep(CS0, CS1 + CD, u);
    return { F: [BX / 2, Math.max(0, top - 1.2), BZ / 2], halfW: 18.5 - 1.5 * settle + 7.5 * loose * settle, yFrac: 0.44 + 0.06 * (1 - settle) };
  }
  // u → the calendar, for a scrubber's readout
  function dateAt(u) {
    if (u < A0) return 'Dec 2025'; if (u >= CS0) return 'Nov 2026';
    var d = (u - A0) / (A1 - A0), t = new Date(Date.UTC(2025, 11, 1) + d * (Date.UTC(2026, 10, 15) - Date.UTC(2025, 11, 1)));
    return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][t.getUTCMonth()] + ' ' + t.getUTCFullYear();
  }
  // the loop's end dithers back to nothing: 1 = all there, 0 = empty, in 16 held steps
  function presence(u) { return 1 - qz(smoothstep(OUT0, OUT1, u), 1 / 16); }

  return {
    BX: BX, BZ: BZ, INK: INK, PIECES: PIECES, PAPER: PAPER, BLACK: BLACK,
    sheets: sheets,           // per sheet: piece, band, page, cover, d (0..1 of the year), plus print params
    place: place,             // (s, u) → null or {x0,x1,z0,z1,t,y,done,M (3×3 row-major),T}
    cellsAt: cellsAt,         // u → every placed sheet
    camera: camera, view: view, dateAt: dateAt, presence: presence,
    inkAt: inkAt,             // (sheet, px 0..BX, pz 0..BZ) → INK id
    util: { hash1: hash1, fract: fract, clamp01: clamp01, smoothstep: smoothstep, oklch: oklch, qz: qz, mv: mv, norm: norm, dot: dot },
    count: ns, research: sheets.filter(function (s) { return !s.page; }).length, pages: sheets.filter(function (s) { return s.page && !s.cover; }).length,
    placeholder: !(data.items && data.items.length)
  };
}

/* =================================================================================================
   The CPU renderer: supersampled deferred z-buffer over the story's sheets, shaded once per sample.
   ================================================================================================= */
export function createCpuRenderer(story, opts) {
  'use strict';
  var W = opts.W || 540, H = opts.H || 676, makeCanvas = opts.makeCanvas;
  var BX = story.BX, BZ = story.BZ, INK = story.INK, PIECES = story.PIECES, PAPER = story.PAPER, BLACK = story.BLACK;
  var sheets = story.sheets, ns = sheets.length, inkAt = story.inkAt, cellsAt = story.cellsAt;
  var U8 = story.util, hash1 = U8.hash1, smoothstep = U8.smoothstep, oklch = U8.oklch, mv = U8.mv, norm = U8.norm, dot = U8.dot;
  var vdir = story.view.vdir, R = story.view.R, UP = story.view.UP, ld = story.view.light;
  function camera(u) {
    var c = story.camera(u), S = W * 0.5 / c.halfW;
    return { S: S, F: c.F, ox: W / 2 - S * dot(c.F, R), oy: H * c.yFrac + S * dot(c.F, UP) };
  }

  /* ===== print caches ===== */
  var STEP = 0.05, GRID = 0.3, GX = Math.ceil(BX / GRID), GZ = Math.ceil(BZ / GRID), CST = 0.1, CGX = Math.ceil(BX / CST), CGZ = Math.ceil(BZ / CST);
  var lineCache = {}, gridCache = {};
  function line(s, along, at) {
    var key = s + '|' + along + '|' + at, a = lineCache[key]; if (a) return a;
    var len = along === 'x' ? BX : BZ, n = Math.ceil(len / STEP); a = new Uint8Array(n);
    for (var i = 0; i < n; i++) { var uu = (i + 0.5) * STEP; a[i] = along === 'x' ? inkAt(sheets[s], uu, at ? BZ - 0.01 : 0.01) : inkAt(sheets[s], at ? BX - 0.01 : 0.01, uu); }
    return lineCache[key] = a;
  }
  function pageGrid(s) {
    var g = gridCache[s]; if (g) return g; var cov = sheets[s].cover, st = cov ? CST : GRID, nx = cov ? CGX : GX, nz = cov ? CGZ : GZ; g = new Uint8Array(nx * nz);
    for (var j = 0; j < nz; j++) for (var i = 0; i < nx; i++) g[j * nx + i] = inkAt(sheets[s], (i + 0.5) * st, (j + 0.5) * st);
    return gridCache[s] = g;
  }
  var MAST = (function () {
    var k = 40, w = Math.ceil(BX * k), h = Math.ceil(BZ * k), m = new Uint8Array(w * h); if (!makeCanvas) return m;
    var g = makeCanvas(w, h);
    g.fillStyle = '#ff0000'; g.font = 'bold ' + (3.1 * k) + 'px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.fillText('New', 1.4 * k, 3.6 * k); g.fillText('Conditions', 1.4 * k, 6.3 * k);
    g.fillStyle = '#0000ff'; g.font = (0.8 * k) + 'px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.fillText('Human First', 1.5 * k, 16.6 * k); g.fillText('Volume 01', 21.2 * k, 16.6 * k);
    var dd = g.getImageData(0, 0, w, h).data; for (var i = 0; i < w * h; i++) if (dd[i * 4 + 3] > 110) m[i] = dd[i * 4] > dd[i * 4 + 2] ? 1 : 2; return m;
  })();
  function lut(C, h) { var o = new Uint8Array(768); for (var i = 0; i < 256; i++) { var c = oklch(i / 255, C, h); o[i * 3] = c[0] * 255; o[i * 3 + 1] = c[1] * 255; o[i * 3 + 2] = c[2] * 255; } return o; }
  var LP = lut(PAPER[1], PAPER[2]), LB = lut(BLACK[1], BLACK[2]), LS = lut(0.012, 250);
  var LPEN = PIECES.map(function (p) { return lut(p.pen[1], p.pen[2]); }), LTINT = PIECES.map(function (p) { return lut(p.pen[1] * 0.45, p.pen[2]); });
  var BG = [oklch(0.93, 0.004, 95), oklch(0.912, 0.004, 95), oklch(0.89, 0.005, 95)], B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function localN(k) { return [[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0]][k]; }
  function faceLocal(kind, c, t, u, v) { switch (kind) { case 0: return [u, t, v]; case 1: return [u, 0, v]; case 2: return [u, v, c.z1]; case 3: return [u, v, c.z0]; case 4: return [c.x1, v, u]; default: return [c.x0, v, u]; } }
  function faceRange(kind, c, t) { if (kind <= 1) return [c.x0, c.x1, c.z0, c.z1]; if (kind <= 3) return [c.x0, c.x1, 0, t]; return [c.z0, c.z1, 0, t]; }

  /* ===== renderer: supersampled deferred z-buffer, shaded once per sample ===== */
  var last = null;
  function render(u, SS) {
    SS = SS || 2;
    var SW = W * SS, SH = H * SS, N = SW * SH, cam = camera(u), S = cam.S * SS, ox = cam.ox * SS, oy = cam.oy * SS;
    var lampD = 30, F = cam.F, lamp = [F[0] - vdir[0] * lampD + 6, F[1] + vdir[1] * lampD, F[2] - vdir[2] * lampD];
    var zb = new Float32Array(N).fill(-Infinity), fid = new Int32Array(N).fill(-1), U = new Float32Array(N), V = new Float32Array(N), faces = [];
    var cells = cellsAt(u), doneSet = new Uint8Array(ns);
    cells.forEach(function (cl) { if (cl.done) doneSet[cl.s] = 1; });
    function scr(p) { return [ox + S * dot(p, R), oy - S * dot(p, UP), dot(p, vdir)]; }
    function raster(A, B, C, ta, tb, tc, id) {
      var area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); if (Math.abs(area) < 1e-9) return;
      var minx = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), maxx = Math.min(SW - 1, Math.ceil(Math.max(A[0], B[0], C[0]))), miny = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), maxy = Math.min(SH - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
      if (minx > maxx || miny > maxy) return; var inv = 1 / area;
      for (var y = miny; y <= maxy; y++) {
        var py = y + 0.5;
        for (var x = minx; x <= maxx; x++) {
          var px = x + 0.5;
          var w0 = ((B[0] - px) * (C[1] - py) - (B[1] - py) * (C[0] - px)) * inv, w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) * inv, w2 = 1 - w0 - w1;
          if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue; var z = w0 * A[2] + w1 * B[2] + w2 * C[2], i = y * SW + x; if (z <= zb[i]) continue;
          zb[i] = z; fid[i] = id; U[i] = w0 * ta[0] + w1 * tb[0] + w2 * tc[0]; V[i] = w0 * ta[1] + w1 * tb[1] + w2 * tc[1];
        }
      }
    }
    cells.forEach(function (cl) {
      var th = cl.t, sh = sheets[cl.s];
      for (var kind = 0; kind < 6; kind++) {
        var Nn = norm(mv(cl.M, localN(kind))); if (dot(Nn, vdir) <= 1e-4) continue;
        if (kind === 0 && cl.done && sh.above >= 0 && doneSet[sh.above]) continue; // buried in the finished block
        var rg = faceRange(kind, cl, th);
        var wp = (function (k) { return function (a, b) { var l = mv(cl.M, faceLocal(k, cl, th, a, b)); return [l[0] + cl.T[0], l[1] + cl.T[1], l[2] + cl.T[2]]; }; })(kind);
        var O = wp(0, 0), pu = wp(1, 0), pv = wp(0, 1), id = faces.length;
        faces.push({ cell: cl, kind: kind, O: O, DU: [pu[0] - O[0], pu[1] - O[1], pu[2] - O[2]], DV: [pv[0] - O[0], pv[1] - O[1], pv[2] - O[2]], N: Nn, light: Math.max(0, dot(Nn, ld)) });
        var a = scr(wp(rg[0], rg[2])), b = scr(wp(rg[1], rg[2])), c = scr(wp(rg[1], rg[3])), d = scr(wp(rg[0], rg[3]));
        raster(a, b, c, [rg[0], rg[2]], [rg[1], rg[2]], [rg[1], rg[3]], id); raster(a, c, d, [rg[0], rg[2]], [rg[1], rg[3]], [rg[0], rg[3]], id);
      }
    });
    var col = new Uint8ClampedArray(N * 3);
    for (var i = 0; i < N; i++) {
      var id = fid[i]; if (id < 0) continue;
      var f = faces[id], cl = f.cell, sh = sheets[cl.s], uu = U[i], vv = V[i], ink, dark = 0;
      var nu = uu / cl.x1 * BX; // page coordinates, normalised to the book page
      if (f.kind <= 1) {
        var nv = vv / cl.z1 * BZ;
        if (sh.cover && f.kind === 0) {
          var mi = Math.min(CGX * 4 - 1, Math.max(0, Math.floor(nu / 0.025))) + Math.min(CGZ * 4 - 1, Math.max(0, Math.floor(nv / 0.025))) * CGX * 4;
          if (MAST[mi]) ink = MAST[mi] === 1 ? INK.silver : INK.black; else { var gc = pageGrid(cl.s); ink = gc[Math.min(CGZ - 1, Math.max(0, Math.floor(nv / CST))) * CGX + Math.min(CGX - 1, Math.max(0, Math.floor(nu / CST)))]; }
        } else if (sh.cover) ink = INK.paper;
        else { var gd = pageGrid(cl.s); ink = gd[Math.min(GZ - 1, Math.max(0, Math.floor(nv / GRID))) * GX + Math.min(GX - 1, Math.max(0, Math.floor(nu / GRID)))]; }
      } else {
        var along = f.kind <= 3 ? 'x' : 'z', at = (f.kind === 2 || f.kind === 4) ? 1 : 0, ln = line(cl.s, along, at);
        var lu = along === 'x' ? nu : uu / cl.z1 * BZ;
        ink = sh.cover ? INK.paper : ln[Math.min(ln.length - 1, Math.max(0, Math.floor(lu / STEP)))]; dark = vv < cl.t * 0.28 ? 0.075 : 0;
      }
      var k = 0.84 + 0.2 * f.light, L, T;
      if (ink === INK.silver) {
        var px2 = f.O[0] + uu * f.DU[0] + vv * f.DV[0], py2 = f.O[1] + uu * f.DU[1] + vv * f.DV[1], pz2 = f.O[2] + uu * f.DU[2] + vv * f.DV[2];
        var lv = norm([lamp[0] - px2, lamp[1] - py2, lamp[2] - pz2]), hv = norm([lv[0] + vdir[0], lv[1] + vdir[1], lv[2] + vdir[2]]), nh = Math.max(0, dot(f.N, hv));
        var ry = 2 * dot(f.N, vdir) * f.N[1] - vdir[1], envL = smoothstep(-0.3, 0.95, ry), grain = (hash1(Math.floor(nu * 22) * 1.7 + cl.s * 3.1) - 0.5) * 0.035;
        L = 0.44 + 0.08 * f.light + 0.2 * envL + 0.3 * Math.pow(nh, 60) + 0.16 * Math.pow(nh, 600) + grain; T = LS;
      } else if (ink === INK.tint) { L = sh.tintL * (0.84 + 0.16 * k); T = LTINT[Math.max(0, sh.piece)]; }
      else if (ink === INK.pen) { var pc = PIECES[Math.max(0, sh.piece)].pen; L = pc[0] * (0.62 + 0.38 * k); T = LPEN[Math.max(0, sh.piece)]; }
      else if (ink === INK.black) { L = BLACK[0] * (0.7 + 0.3 * k); T = LB; }
      else { L = (PAPER[0] + sh.tone - dark) * k; T = LP; }
      var li = Math.max(0, Math.min(255, Math.round(L * 255))) * 3; col[i * 3] = T[li]; col[i * 3 + 1] = T[li + 1]; col[i * 3 + 2] = T[li + 2];
    }
    // ground: contact shadow from a sample of sheets, three flat tones, ordered dither
    var q = 4, sw = Math.ceil(W / q), shh = Math.ceil(H / q), acc = new Float32Array(sw * shh), stride = Math.max(1, Math.round(cells.length / 160));
    for (var ci = 0; ci < cells.length; ci += stride) {
      var c2 = cells[ci], pts = [], ys = 0;
      [[c2.x0, c2.z0], [c2.x1, c2.z0], [c2.x1, c2.z1], [c2.x0, c2.z1]].forEach(function (qq) {
        var p = mv(c2.M, [qq[0], 0, qq[1]]), wx = p[0] + c2.T[0], wy = p[1] + c2.T[1], wz = p[2] + c2.T[2]; ys += wy;
        var s = wy / ld[1], sp = scr([wx - ld[0] * s, 0, wz - ld[2] * s]); pts.push([sp[0] / SS / q, sp[1] / SS / q]);
      });
      var al = 0.16 * Math.exp(-ys / 4 / 5) * Math.min(4, stride);
      fillQuad(acc, sw, shh, pts, al);
    }
    var bl = boxBlur(boxBlur(acc, sw, shh, 2), sw, shh, 1);
    var pres = story.presence(u);
    var out = new Uint8ClampedArray(W * H * 4), n2 = SS * SS;
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var sv = Math.min(1, bl[Math.min(shh - 1, (y / q) | 0) * sw + Math.min(sw - 1, (x / q) | 0)] * 1.6), th2 = (B4[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
      var bg = BG[sv * 2 > 1 + th2 ? 2 : sv * 2 > th2 ? 1 : 0], o = (y * W + x) * 4;
      var gone = ((B4[((y >> 1) & 3) * 4 + ((x >> 1) & 3)] + 0.5) / 16) >= pres; // the loop's end dithers back to nothing
      var rr = 0, gg = 0, bb = 0;
      for (var yy = 0; yy < SS; yy++) for (var xx = 0; xx < SS; xx++) {
        var ii = (y * SS + yy) * SW + x * SS + xx;
        if (!gone && fid[ii] >= 0) { rr += col[ii * 3]; gg += col[ii * 3 + 1]; bb += col[ii * 3 + 2]; } else { rr += BG[0][0] * 255; gg += BG[0][1] * 255; bb += BG[0][2] * 255; }
      }
      if (gone) { out[o] = BG[0][0] * 255; out[o + 1] = BG[0][1] * 255; out[o + 2] = BG[0][2] * 255; }
      else {
        // background samples take the shadow tone
        var cnt = 0; for (var y2 = 0; y2 < SS; y2++) for (var x2 = 0; x2 < SS; x2++) if (fid[(y * SS + y2) * SW + x * SS + x2] < 0) cnt++;
        rr += cnt * (bg[0] - BG[0][0]) * 255; gg += cnt * (bg[1] - BG[0][1]) * 255; bb += cnt * (bg[2] - BG[0][2]) * 255;
        out[o] = rr / n2; out[o + 1] = gg / n2; out[o + 2] = bb / n2;
      }
      out[o + 3] = 255;
    }
    last = { fid: fid, faces: faces, SS: SS, SW: SW };
    return out;
  }
  function fillQuad(acc, w, h, pts, al) {
    var minx = Math.max(0, Math.floor(Math.min(pts[0][0], pts[1][0], pts[2][0], pts[3][0]))), maxx = Math.min(w - 1, Math.ceil(Math.max(pts[0][0], pts[1][0], pts[2][0], pts[3][0])));
    var miny = Math.max(0, Math.floor(Math.min(pts[0][1], pts[1][1], pts[2][1], pts[3][1]))), maxy = Math.min(h - 1, Math.ceil(Math.max(pts[0][1], pts[1][1], pts[2][1], pts[3][1])));
    for (var y = miny; y <= maxy; y++) for (var x = minx; x <= maxx; x++) {
      var px = x + 0.5, py = y + 0.5, pos = 0, neg = 0;
      for (var e = 0; e < 4; e++) { var a = pts[e], b = pts[(e + 1) % 4], cr = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]); if (cr > 0) pos++; else if (cr < 0) neg++; }
      if (pos === 0 || neg === 0) acc[y * w + x] = 1 - (1 - acc[y * w + x]) * (1 - al);
    }
  }
  function boxBlur(src, w, h, r) {
    var tmp = new Float32Array(w * h), dst = new Float32Array(w * h), n = 2 * r + 1, x, y, s;
    for (y = 0; y < h; y++) { var row = y * w; s = 0; for (x = -r; x <= r; x++) s += src[row + Math.min(w - 1, Math.max(0, x))]; for (x = 0; x < w; x++) { tmp[row + x] = s / n; s += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)]; } }
    for (x = 0; x < w; x++) { s = 0; for (y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (y = 0; y < h; y++) { dst[y * w + x] = s / n; s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
    return dst;
  }
  return { render: render };
}

/* =================================================================================================
   The GPU renderer (WebGL2), same interface idea as the CPU one but it draws straight into a canvas:
   createGpuRenderer(story, {canvas, W, H, dpr, makeCanvas}) → {render(u)} or null without WebGL2.
   Every placed sheet is one instance of a unit box; the print (inkRaw/penMark/coverInk), the OKLCH
   colour and the silver sheen run per pixel in the fragment shader, held to the same 0.3 cm cells on
   the faces and 0.05 cm steps along the edges. Shadow and ground dither are two small GPU passes.
   ================================================================================================= */
export function createGpuRenderer(story, opts) {
  'use strict';
  var cv = opts.canvas, W = opts.W || 540, H = opts.H || 676, makeCanvas = opts.makeCanvas;
  var gl = cv.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  var BX = story.BX, BZ = story.BZ, PIECES = story.PIECES, sheets = story.sheets, ns = sheets.length;
  var U8 = story.util, oklch = U8.oklch, dot = U8.dot;
  var vdir = story.view.vdir, R = story.view.R, UP = story.view.UP, ld = story.view.light;

  // per-sheet print params, 16 floats: piece, lay, s, wk | ox2, oz2, wa, wb | cut, side, hb, tintL | tone, -, cell, mono
  var SD = 16, SHEETDATA = new Float32Array(ns * SD);
  for (var s = 0; s < ns; s++) {
    var sh = sheets[s], o = s * SD;
    SHEETDATA[o] = sh.cover ? -2 : sh.piece; SHEETDATA[o + 1] = sh.lay || 0; SHEETDATA[o + 2] = s; SHEETDATA[o + 3] = sh.wk || 0;
    SHEETDATA[o + 4] = sh.ox2 || 0; SHEETDATA[o + 5] = sh.oz2 || 0; SHEETDATA[o + 6] = sh.wa || 0; SHEETDATA[o + 7] = sh.wb || 0;
    SHEETDATA[o + 8] = sh.cut || 0; SHEETDATA[o + 9] = sh.side ? 1 : 0; SHEETDATA[o + 10] = sh.hb || 0; SHEETDATA[o + 11] = sh.tintL || 0.85;
    SHEETDATA[o + 12] = sh.tone || 0; SHEETDATA[o + 14] = sh.cell || 3; SHEETDATA[o + 15] = sh.mono ? 1 : 0;
  }

  var COMMON = [
    'precision highp float;precision highp int;',
    'const float BX=25.0,BZ=18.0,SEED=3.0,PI=3.14159265358979;',
    // range-reduce before sin: GPU sin loses accuracy on large arguments, which biased the hash
    'float hash1(float n){n=n-6.283185307*floor(n/6.283185307);return fract(sin(n)*43758.5453123);}',
    'float hash2(float x,float y){float px=fract(x*123.34),py=fract(y*456.21);float d=px*(px+45.32)+py*(py+45.32);px+=d;py+=d;return fract(px*py);}',
    'float vn(float x,float y){float ix=floor(x),iy=floor(y),fx=x-ix,fy=y-iy;fx=fx*fx*(3.0-2.0*fx);fy=fy*fy*(3.0-2.0*fy);',
    '  float a=hash2(ix,iy),b=hash2(ix+1.0,iy),c=hash2(ix,iy+1.0),d=hash2(ix+1.0,iy+1.0);return (a+(b-a)*fx)*(1.0-fy)+(c+(d-c)*fx)*fy;}',
    'float fbm3(float x,float y){float s=0.0,a=0.5;for(int i=0;i<3;i++){s+=a*vn(x,y);x*=2.03;y*=2.03;a*=0.5;}return s;}',
    'uniform vec3 uR,uUP,uV;uniform float uS,uOX,uOY,uW,uH,uDpr,uPres;',
    'const float B4[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);',
    'vec4 project(vec3 p){float sx=uOX+uS*dot(p,uR),sy=uOY-uS*dot(p,uUP);return vec4(sx/uW*2.0-1.0,1.0-sy/uH*2.0,-dot(p,uV)/200.0,1.0);}'
  ].join('\n');
  // fragment only: the loop's end dithers back to nothing, in 2 px blocks, as the CPU version
  var GONE = 'bool gone(){vec2 css=floor(gl_FragCoord.xy/uDpr);int x=(int(css.x)>>1)&3,y=(int(uH-1.0-css.y)>>1)&3;return (B4[y*4+x]+0.5)/16.0>=uPres;}';

  var VS_SHEET = ['#version 300 es', COMMON,
    'layout(location=0) in vec4 aC;',
    'layout(location=2) in vec3 iR0;layout(location=3) in vec3 iR1;layout(location=4) in vec3 iR2;layout(location=5) in vec3 iT;',
    'layout(location=6) in vec4 iExt;layout(location=7) in vec4 iP0;layout(location=8) in vec4 iP1;layout(location=9) in vec4 iP2;layout(location=10) in vec4 iP3;',
    'out vec3 vL;out vec3 vW;flat out vec3 vN;flat out float vF;flat out vec4 vExt;flat out vec4 vP0;flat out vec4 vP1;flat out vec4 vP2;flat out vec4 vP3;',
    'vec3 faceN(float f){if(f<0.5)return vec3(0,1,0);if(f<1.5)return vec3(0,-1,0);if(f<2.5)return vec3(0,0,1);if(f<3.5)return vec3(0,0,-1);if(f<4.5)return vec3(1,0,0);return vec3(-1,0,0);}',
    'void main(){float t=iP3.y;vec3 l=vec3(mix(iExt.x,iExt.y,aC.x),aC.y*t,mix(iExt.z,iExt.w,aC.z));',
    '  vec3 nl=faceN(aC.w);vec3 n=vec3(dot(iR0,nl),dot(iR1,nl),dot(iR2,nl));',
    '  if(dot(n,uV)<=1e-4){gl_Position=vec4(2.0,2.0,2.0,1.0);return;}',
    '  vec3 w=vec3(dot(iR0,l),dot(iR1,l),dot(iR2,l))+iT;',
    '  vL=l;vW=w;vN=n;vF=aC.w;vExt=iExt;vP0=iP0;vP1=iP1;vP2=iP2;vP3=iP3;gl_Position=project(w);}'
  ].join('\n');

  var FS_SHEET = ['#version 300 es', COMMON, GONE,
    'in vec3 vL;in vec3 vW;flat in vec3 vN;flat in float vF;flat in vec4 vExt;flat in vec4 vP0;flat in vec4 vP1;flat in vec4 vP2;flat in vec4 vP3;',
    'uniform vec3 uLD,uLamp;uniform vec3 uPen[8];uniform highp usampler2D uMast;',
    'out vec4 outC;',
    'const int PAPER=0,PEN=1,SILVER=2,BLACK=3,TINT=4;',
    'bool penMark(int p,float x,float w){',
    '  if(p==0){float r=length(vec2(x-8.5,w-2.6));return r<13.0&&fract(r/0.95)<0.34;}',
    '  if(p==1)return fbm3(x*0.28+w*0.16,w*0.34-x*0.05)>0.6;',
    '  if(p==2){float dx=x-16.0,dw=w-2.2,r2=length(vec2(dx,dw));return r2<11.0&&fract(r2/0.8)<0.4&&vn(atan(dw,dx)*4.0+7.0,r2*0.9)>0.36;}',
    '  if(p==3){float qx=floor(x/0.42),qw=floor(w/0.42),r3=length(vec2((qx*0.42-12.0)*0.95,(qw*0.42-2.6)*1.35));return r3<10.0&&fract(r3/0.85)<0.55&&hash1(qx*12.9898+qw*78.233)>0.22;}',
    '  if(p==4){float v=fbm3(x*0.16+3.0,w*0.2+1.0)*7.0;return fract(v)<0.15;}',
    '  if(p==5){float a=atan(w+4.0,x-12.5),r5=length(vec2(x-12.5,w+4.0));return r5>6.2&&fract(a*46.0/PI)<0.42;}',
    '  if(p==6){float row=floor(w/0.6);if(fract(w/0.6)>0.5)return false;float seg=floor(x/1.5+hash1(row*3.7)*4.0);return hash1(row*11.3+seg*1.7)>0.42;}',
    '  return fract((w+0.9*sin(x*0.42+w*0.25))/0.72)<0.32;}',
    'int coverInk(float px,float pz){float q=0.3,qx=floor(px/q)*q,qz=floor(pz/q)*q,ex=(qx-13.5)/7.6,ez=(qz-11.6)/4.4,rr=length(vec2(ex*0.9+ez*0.35,ez)),lump=(fbm3(qx*0.22+4.0,qz*0.22+9.0)-0.5)*0.7;',
    '  if(rr<1.0+lump){float cell=hash1(floor(qx/q)*3.1+floor(qz/q)*17.7);if(cell<0.6*smoothstep(0.42,0.62,fbm3(qx*0.25+2.0,qz*0.25+5.0)))return SILVER;return BLACK;}return PAPER;}',
    'int inkRaw(float px,float pz){',
    '  int p=int(vP0.x+0.5);int lay=int(vP0.y+0.5);float sid=vP0.z,wk=vP0.w;',
    '  float ox=vP1.x,oz=vP1.y,wa=vP1.z,wb=vP1.w,cut=vP2.x;bool side=vP2.y>0.5;float hb=vP2.z,cw=vP3.z;',
    '  float w=wk+(BZ-pz)*0.55;',
    '  if(hb<0.42&&pz>BZ-0.8&&hash1(floor(px/3.1)+hb*50.0)>0.2)return PEN;',
    '  if(hb>0.7&&px>BX-0.8&&hash1(floor(pz/2.3)+hb*70.0)>0.25)return PEN;',
    '  float mx=px+ox,mw=w+oz;',
    '  if(lay==0)return penMark(p,mx,mw)?PEN:PAPER;',
    '  if(lay==1){if(px>wa&&px<wb&&penMark(p,px,w))return PEN;}',
    '  else if(lay==2){bool inB=side?px<wb:px>wa;if(inB)return penMark(p,mx,mw)?PAPER:BLACK;}',
    '  else if(lay==3){if(side?pz<cut:pz>cut)return penMark(p,mx,mw)?PEN:SILVER;if(penMark(p,mx,mw)&&px>wa&&px<wb)return PEN;return PAPER;}',
    '  else if(lay==4)return penMark(p,mx,mw)?BLACK:TINT;',
    '  else if(lay==5){float hy=2.0+cut*0.5;if(px>1.6&&px<1.6+wa*0.9+4.0&&pz>hy&&pz<hy+1.1)return BLACK;}',
    '  else{float fx=fract(px/cw),fz=fract(pz/cw*1.3);if(fx<0.12||fz<0.14)return PAPER;',  // a board of frames
    '    float h=hash1(floor(px/cw)*7.1+floor(pz/cw*1.3)*13.7+sid*0.37);',
    '    if(h<0.28)return PAPER;if(h<0.56)return penMark(p,mx,mw)?PEN:PAPER;if(h<0.7)return BLACK;if(h<0.84)return TINT;return SILVER;}',
    '  float pf=float(p),lf=float(lay);',
    '  for(int j=0;j<2;j++){float jf=float(j);float cx=2.0+hash1(SEED+pf*17.3+jf*5.9+lf*3.1)*21.0,dx=1.4*sin(w*0.2+jf*2.1+pf)+0.35*sin(pz*0.3+jf);if(abs(px-cx-dx)<0.3+0.08*jf)return BLACK;}',
    '  float cz=3.0+cut*0.7+1.2*sin(wk*0.22+pf*1.7)+0.4*sin(px*0.5);if(px>BX-2.5&&abs(pz-cz)<0.32)return BLACK;',
    '  if(hb>0.55&&hb<0.68&&px>BX-3.0&&pz>6.0&&pz<13.0)return SILVER;return PAPER;}',
    'int inkAt(float px,float pz){int r=inkRaw(px,pz);if(vP3.w>0.5){if(r==PEN)return BLACK;if(r==TINT)return SILVER;}return r;}',
    'vec3 okLin(float L,float a,float b){float l=L+0.3963377774*a+0.2158037573*b,m=L-0.1055613458*a-0.0638541728*b,s=L-0.0894841775*a-1.291485548*b;l=l*l*l;m=m*m*m;s=s*s*s;',
    '  return vec3(4.0767416621*l-3.3077115913*m+0.2309699292*s,-1.2684380046*l+2.6097574011*m-0.3413193965*s,-0.0041960863*l-0.7034186147*m+1.707614701*s);}',
    'vec3 toGam(vec3 c){c=clamp(c,0.0,1.0);return mix(12.92*c,1.055*pow(c,vec3(1.0/2.4))-0.055,step(vec3(0.0031308),c));}',
    'vec3 oklch(float L,float C,float hd){float h=hd*PI/180.0;L=clamp(L,0.0,1.0);float c=C;',
    '  for(int i=0;i<10;i++){vec3 r=okLin(L,c*cos(h),c*sin(h));if(all(greaterThanEqual(r,vec3(-1e-4)))&&all(lessThanEqual(r,vec3(1.0001))))return toGam(r);c*=0.75;}',
    '  return toGam(okLin(L,0.0,0.0));}',
    'void main(){if(gone())discard;',
    '  float piece=vP0.x,t=vP3.y,x1=max(vExt.y,1e-3),z1=max(vExt.w,1e-3);int f=int(vF+0.5);bool cover=piece<-1.5;int ink;float dark=0.0,nu;',
    '  if(f<=1){nu=vL.x/x1*BX;float nv=vL.z/z1*BZ;',
    '    if(cover&&f==0){ivec2 mi=ivec2(clamp(floor(nu/0.025),0.0,999.0),clamp(floor(nv/0.025),0.0,719.0));uint m=texelFetch(uMast,mi,0).r;',
    '      if(m==1u)ink=SILVER;else if(m==2u)ink=BLACK;else if(m>=10u)ink=int(m-10u);else ink=coverInk((clamp(floor(nu/0.1),0.0,249.0)+0.5)*0.1,(clamp(floor(nv/0.1),0.0,179.0)+0.5)*0.1);}',
    '    else if(cover)ink=PAPER;',
    '    else ink=inkAt((clamp(floor(nu/0.3),0.0,83.0)+0.5)*0.3,(clamp(floor(nv/0.3),0.0,59.0)+0.5)*0.3);',
    '  }else{bool alongX=f<=3,far=(f==2||f==4);nu=alongX?vL.x/x1*BX:vL.z/z1*BZ;float su=(floor(nu/0.05)+0.5)*0.05;',
    '    if(cover)ink=PAPER;else ink=alongX?inkAt(clamp(su,0.0,BX),far?BZ-0.01:0.01):inkAt(far?BX-0.01:0.01,clamp(su,0.0,BZ));',
    // the dark lower edge of each sheet, box-filtered over the pixel so a thousand sub-pixel sheets read as strata, not moire
    '    float v=vL.y,fw=max(fwidth(v),1e-6),band=0.28*t;float cov=clamp((band-v)/fw+0.5,0.0,1.0);cov=mix(cov,0.28,clamp(fw/t-0.5,0.0,1.0));dark=0.075*cov;}',
    '  vec3 N=vN;float light=max(0.0,dot(N,uLD)),kk=0.84+0.2*light,L;vec3 col;',
    '  int pi=int(clamp(piece,0.0,7.0)+0.5);vec3 pen=uPen[pi];',
    '  if(ink==SILVER){vec3 lv=normalize(uLamp-vW),h=normalize(lv+uV);float nh=max(0.0,dot(N,h));',
    '    float ry=2.0*dot(N,uV)*N.y-uV.y,envL=smoothstep(-0.3,0.95,ry),grain=(hash1(floor(nu*22.0)*1.7+vP0.z*3.1)-0.5)*0.035;',
    '    L=0.44+0.08*light+0.2*envL+0.3*pow(nh,60.0)+0.16*pow(nh,600.0)+grain;col=oklch(L,0.012,250.0);}',
    '  else if(ink==TINT){L=vP2.w*(0.84+0.16*kk);col=oklch(L,pen.y*0.45,pen.z);}',
    '  else if(ink==PEN){L=pen.x*(0.62+0.38*kk);col=oklch(L,pen.y,pen.z);}',
    '  else if(ink==BLACK){L=0.21*(0.7+0.3*kk);col=oklch(L,0.004,60.0);}',
    '  else{L=(0.975+vP3.x-dark)*kk;col=oklch(L,0.004,95.0);}',
    '  outC=vec4(col,1.0);}'
  ].join('\n');

  // shadow: a sample of the sheets projected along the light onto the ground, "over"-accumulated at quarter res
  var VS_SHADOW = ['#version 300 es', COMMON,
    'layout(location=0) in vec4 aC;',
    'layout(location=2) in vec3 iR0;layout(location=3) in vec3 iR1;layout(location=4) in vec3 iR2;layout(location=5) in vec3 iT;layout(location=6) in vec4 iExt;',
    'uniform vec3 uLD;uniform float uStride;out float vA;',
    'void main(){if(mod(float(gl_InstanceID),uStride)>0.5){gl_Position=vec4(2.0,2.0,2.0,1.0);vA=0.0;return;}',
    '  vec3 l=vec3(mix(iExt.x,iExt.y,aC.x),0.0,mix(iExt.z,iExt.w,aC.z));vec3 w=vec3(dot(iR0,l),dot(iR1,l),dot(iR2,l))+iT;',
    '  vec3 c=vec3((iExt.x+iExt.y)*0.5,0.0,(iExt.z+iExt.w)*0.5);float cy=dot(iR1,c)+iT.y;',
    '  vec3 g=w-uLD*(w.y/uLD.y);g.y=0.0;vA=0.16*exp(-cy/5.0)*min(4.0,uStride);vec4 p=project(g);p.z=0.0;gl_Position=p;}'
  ].join('\n');
  var FS_SHADOW = '#version 300 es\nprecision highp float;in float vA;out vec4 o;void main(){o=vec4(0.0,0.0,0.0,vA);}';
  var VS_FULL = '#version 300 es\nvoid main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0.0,1.0);}';
  var FS_BLUR = ['#version 300 es', 'precision highp float;uniform sampler2D uT;out vec4 o;',
    'void main(){ivec2 c=ivec2(gl_FragCoord.xy),sz=textureSize(uT,0);float a=0.0,ws=0.0;',
    'for(int y=-3;y<=3;y++)for(int x=-3;x<=3;x++){float w=exp(-float(x*x+y*y)/4.5);a+=w*texelFetch(uT,clamp(c+ivec2(x,y),ivec2(0),sz-1),0).a;ws+=w;}o=vec4(0.0,0.0,0.0,a/ws);}'].join('\n');
  var FS_GROUND = ['#version 300 es', COMMON, GONE, 'uniform sampler2D uT;uniform vec3 uBG0,uBG1,uBG2;out vec4 o;',
    'void main(){if(gone()){o=vec4(uBG0,1.0);return;}vec2 css=floor(gl_FragCoord.xy/uDpr);ivec2 sz=textureSize(uT,0);',
    '  float a=texelFetch(uT,clamp(ivec2(css/4.0),ivec2(0),sz-1),0).a;float sv=min(1.0,a*1.6);',
    '  int x=int(css.x)&3,y=int(uH-1.0-css.y)&3;float th=(B4[y*4+x]+0.5)/16.0;',
    '  o=vec4(sv*2.0>1.0+th?uBG2:sv*2.0>th?uBG1:uBG0,1.0);}'].join('\n');

  function shd(type, src) { var x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; }
  function prog(vs, fs) {
    var p = gl.createProgram(); gl.attachShader(p, shd(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shd(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (var i = 0; i < n; i++) { var a = gl.getActiveUniform(p, i); u[a.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, a.name); }
    return { p: p, u: u };
  }
  var PS = prog(VS_SHEET, FS_SHEET), PSH = prog(VS_SHADOW, FS_SHADOW), PBL = prog(VS_FULL, FS_BLUR), PGR = prog(VS_FULL, FS_GROUND);

  var BOX = new Float32Array([
    0, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 0, 0, 1, 1,
    0, 0, 1, 2, 1, 0, 1, 2, 1, 1, 1, 2, 0, 1, 1, 2, 0, 0, 0, 3, 1, 0, 0, 3, 1, 1, 0, 3, 0, 1, 0, 3,
    1, 0, 0, 4, 1, 0, 1, 4, 1, 1, 1, 4, 1, 1, 0, 4, 0, 0, 0, 5, 0, 0, 1, 5, 0, 1, 1, 5, 0, 1, 0, 5]);
  var BOXI = new Uint16Array(36); for (var f = 0; f < 6; f++) { var b = f * 4; BOXI.set([b, b + 1, b + 2, b, b + 2, b + 3], f * 6); }
  var QUAD = new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0]), QUADI = new Uint16Array([0, 1, 2, 0, 2, 3]);
  var STRIDE = 32, cap = Math.ceil((ns + 8) * 1.1), INST = new Float32Array(cap * STRIDE), instBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, INST.byteLength, gl.DYNAMIC_DRAW);
  function vao(verts, idx) {
    var v = gl.createVertexArray(); gl.bindVertexArray(v);
    var vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    var ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    [[2, 3, 0], [3, 3, 3], [4, 3, 6], [5, 3, 9], [6, 4, 12], [7, 4, 16], [8, 4, 20], [9, 4, 24], [10, 4, 28]].forEach(function (a) { gl.enableVertexAttribArray(a[0]); gl.vertexAttribPointer(a[0], a[1], gl.FLOAT, false, STRIDE * 4, a[2] * 4); gl.vertexAttribDivisor(a[0], 1); });
    gl.bindVertexArray(null); return v;
  }
  var VBOX = vao(BOX, BOXI), VQUAD = vao(QUAD, QUADI), VEMPTY = gl.createVertexArray();

  // cover title mask, 40 texels per cm: 1 = silver ("New Conditions"), 2 = black (the small lines)
  var MW = Math.ceil(BX * 40), MH = Math.ceil(BZ * 40), MAST = new Uint8Array(MW * MH);
  if (makeCanvas) {
    var k = 40, g = makeCanvas(MW, MH);
    g.fillStyle = '#ff0000'; g.font = 'bold ' + (3.1 * k) + 'px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.fillText('New', 1.4 * k, 3.6 * k); g.fillText('Conditions', 1.4 * k, 6.3 * k);
    g.fillStyle = '#0000ff'; g.font = (0.8 * k) + 'px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.fillText('Human First', 1.5 * k, 16.6 * k); g.fillText('Volume 01', 21.2 * k, 16.6 * k);
    var dd = g.getImageData(0, 0, MW, MH).data; for (var i = 0; i < MW * MH; i++) if (dd[i * 4 + 3] > 110) MAST[i] = dd[i * 4] > dd[i * 4 + 2] ? 1 : 2;
  }
  // the cover's print is baked here from the story's own inkAt (one sheet, 250×180 cells), so it matches the CPU
  // version exactly; the GPU's float hash drifted the blob towards silver. Texel = INK id + 1 (title) or 10 + INK id.
  var coverSheet = null; for (var cs = 0; cs < ns; cs++) if (sheets[cs].cover) coverSheet = sheets[cs];
  var CGX = Math.ceil(BX / 0.1), CGZ = Math.ceil(BZ / 0.1), CG = new Uint8Array(CGX * CGZ);
  if (coverSheet) for (var cj = 0; cj < CGZ; cj++) for (var ci = 0; ci < CGX; ci++) CG[cj * CGX + ci] = story.inkAt(coverSheet, (ci + 0.5) * 0.1, (cj + 0.5) * 0.1);
  for (var my = 0; my < MH; my++) for (var mx = 0; mx < MW; mx++) {
    var mi = my * MW + mx; if (MAST[mi]) continue;
    MAST[mi] = 10 + CG[Math.min(CGZ - 1, (my / 4) | 0) * CGX + Math.min(CGX - 1, (mx / 4) | 0)];
  }
  var mastTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, mastTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8UI, MW, MH, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, MAST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  function target(w, h) {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t: t, fb: fb };
  }
  var SW4 = Math.ceil(W / 4), SH4 = Math.ceil(H / 4), SHA = target(SW4, SH4), SHB = target(SW4, SH4);
  var BG = [oklch(0.93, 0.004, 95), oklch(0.912, 0.004, 95), oklch(0.89, 0.005, 95)];
  var PENS = new Float32Array(24); PIECES.forEach(function (p, i) { PENS.set(p.pen, i * 3); });
  var CAM = { S: 1, ox: 0, oy: 0 }, LAMP = new Float32Array(3);

  function camUniforms(u, pres) {
    gl.uniform3fv(u.uR, R); gl.uniform3fv(u.uUP, UP); gl.uniform3fv(u.uV, vdir); gl.uniform1f(u.uS, CAM.S); gl.uniform1f(u.uOX, CAM.ox); gl.uniform1f(u.uOY, CAM.oy);
    gl.uniform1f(u.uW, W); gl.uniform1f(u.uH, H); if (u.uDpr) gl.uniform1f(u.uDpr, cv.width / W); if (u.uPres) gl.uniform1f(u.uPres, pres);
  }
  function fill(cells) {
    var n = cells.length;
    for (var i = 0; i < n; i++) {
      var cl = cells[n - 1 - i], o = i * STRIDE, M = cl.M, T = cl.T, b = cl.s * SD; // top of the pile first, so depth rejects what lies below
      INST[o] = M[0]; INST[o + 1] = M[1]; INST[o + 2] = M[2]; INST[o + 3] = M[3]; INST[o + 4] = M[4]; INST[o + 5] = M[5]; INST[o + 6] = M[6]; INST[o + 7] = M[7]; INST[o + 8] = M[8];
      INST[o + 9] = T[0]; INST[o + 10] = T[1]; INST[o + 11] = T[2]; INST[o + 12] = cl.x0; INST[o + 13] = cl.x1; INST[o + 14] = cl.z0; INST[o + 15] = cl.z1;
      for (var j = 0; j < SD; j++) INST[o + 16 + j] = SHEETDATA[b + j];
      INST[o + 29] = cl.t; // P3.y: this cell's thickness (it changes as the pile condenses)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, INST, 0, n * STRIDE); return n;
  }
  function render(u) {
    var cells = story.cellsAt(u), n = fill(cells), c = story.camera(u), pres = story.presence(u);
    CAM.S = W * 0.5 / c.halfW; CAM.ox = W / 2 - CAM.S * dot(c.F, R); CAM.oy = H * c.yFrac + CAM.S * dot(c.F, UP);
    LAMP[0] = c.F[0] - vdir[0] * 30 + 6; LAMP[1] = c.F[1] + vdir[1] * 30; LAMP[2] = c.F[2] - vdir[2] * 30;
    // 1 shadow quads
    gl.bindFramebuffer(gl.FRAMEBUFFER, SHA.fb); gl.viewport(0, 0, SW4, SH4); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(PSH.p); camUniforms(PSH.u, pres); gl.uniform3fv(PSH.u.uLD, ld); gl.uniform1f(PSH.u.uStride, Math.max(1, Math.round(n / 160)));
    gl.bindVertexArray(VQUAD); if (n) gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, n); gl.disable(gl.BLEND);
    // 2 blur
    gl.bindFramebuffer(gl.FRAMEBUFFER, SHB.fb); gl.useProgram(PBL.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, SHA.t); gl.uniform1i(PBL.u.uT, 0);
    gl.bindVertexArray(VEMPTY); gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 3 ground
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cv.width, cv.height);
    gl.useProgram(PGR.p); camUniforms(PGR.u, pres); gl.bindTexture(gl.TEXTURE_2D, SHB.t); gl.uniform1i(PGR.u.uT, 0);
    gl.uniform3fv(PGR.u.uBG0, BG[0]); gl.uniform3fv(PGR.u.uBG1, BG[1]); gl.uniform3fv(PGR.u.uBG2, BG[2]); gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 4 the sheets
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(PS.p); camUniforms(PS.u, pres); gl.uniform3fv(PS.u.uLD, ld); gl.uniform3fv(PS.u.uLamp, LAMP); gl.uniform3fv(PS.u.uPen, PENS);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, mastTex); gl.uniform1i(PS.u.uMast, 1); gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(VBOX); if (n) gl.drawElementsInstanced(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0, n); gl.bindVertexArray(null);
  }
  return { render: render, gl: gl };
}
