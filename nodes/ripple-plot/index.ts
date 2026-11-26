// ripple-plot — plotted sound-wave ripples for the Resonant Spaces animation (New Conditions,
// Human First). Rings of felt-pen dashes travel out from one or more sources, thin out and break
// into loose dashes and dots toward the edge, the way the plotter scans do. Same ink model as the
// plotter node (bleed, dry tooth, edge darkening) and the same paper, plus paper fibres, so a
// frame reads as a scanned sheet. `boil` re-plots every drawing with fresh pen jitter, tooth and
// fibres: a stop-motion stack of separately scanned sheets.
//
// Loops: rings travel exactly `ringsPerLoop` wavelengths in `loopSeconds`, and every per-ring random
// choice keys on the ring's id modulo `ringsPerLoop`, so the last drawing leads into the first.
// Drive `frame` with $F; `fps` is drawings per second (12 = on twos at 24).
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { cachePath, saveImage } from 'cascade/io';
import { canvas, clamp01, fbm, hash1, hex, oklch, paperSheet, smoothstep, srgbToOklab, vn, vnoise1 } from '../../lib/plotter-kit';

export const definition = {
  apiVersion: 1,
  label: 'Ripple Plot',
  description: 'Draws looping sound-wave ripples as felt-pen plotter dashes on paper: rings travel out from one or more sources and break into dashes and dots toward the edge, like a scanned plot.',
  category: 'generate',
  tags: ['ripples', 'waves', 'rings', 'plotter', 'pen', 'dashes', 'ink', 'paper', 'boil', 'loop', 'animation', 'new conditions'],
  icon: 'Waves',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The plotted frame as a PNG at width x height (paper or transparent background).' },
  },
  props: {
    concept: { type: 'string', control: 'select', options: ['drop', 'interference', 'boil', 'layers'], default: 'drop', label: 'Concept preset (drop · interference · boil · layers)', description: 'Preset that fills in only the props its concept is about while they sit at their defaults: drop (pulsed rings), interference (two sources), boil (re-plotted every drawing), layers (out-of-phase layers).' },
    // frame + time
    width: { type: 'int', default: 540, label: 'Width (px)', description: 'Frame width in pixels.' },
    height: { type: 'int', default: 960, label: 'Height (px)', description: 'Frame height in pixels.' },
    frame: { type: 'float', default: 0, label: 'Frame (drive with $F)', description: 'Timeline frame; drive with $F.' },
    fps: { type: 'float', default: 12, label: 'Drawings per second (12 = on twos)', description: 'New drawings per second (12 at a 24 fps timeline = on twos).' },
    loopSeconds: { type: 'float', default: 12, label: 'Loop length (s)', description: 'Loop length in seconds; the last drawing leads into the first.' },
    // sources
    sources: { type: 'string', default: '0.5,0.45', label: 'Sources: x,y pairs (0..1 of the frame) separated by ;', description: 'Ring centres as "x,y" pairs in 0..1 of the frame, separated by ";".' },
    // wave
    wavelength: { type: 'float', default: 38, label:'Wavelength (px per 1000 px short side)', description: 'Ring spacing in pixels per 1000 px of the short side.' },
    ringsPerLoop: { type: 'int', default: 24, label: 'Rings travelled per loop (sets speed; keeps the loop seamless)', description: 'Wavelengths the rings travel in one loop; sets the speed and keeps the loop seamless.' },
    reach: { type: 'float', default: 0.8, label: 'Reach (radius where rings have broken up, × frame diagonal / 2)', description: 'Radius where rings have fully broken up, as a multiple of half the frame diagonal.' },
    damping: { type: 'float', default: 1.2, label: 'Damping (how fast rings lose ink with distance)', description: 'How fast rings lose ink with distance; 0 = no loss.' },
    dropEvery: { type: 'int', default: 0, label: 'Drop: rings per pulse cycle (0 = continuous train)', description: 'Rings per pulse cycle; 0 is a continuous train of rings.' },
    pulseRings: { type: 'int', default: 9, label: 'Drop: rings in each pulse', description: 'Rings drawn in each pulse when Drop is on.' },
    interference: { type: 'float', default: 0, label: 'Interference gate (0 = off; 1 = keep only crests)', description: 'Gate on summed waves from several sources, 0..1: 0 = off, 1 = keep only crests.' },
    layers: { type: 'int', default: 1, label: 'Layers (1..4, out of phase)', description: 'Number of ring layers, 1..4, each out of phase with the others.' },
    layerShift: { type: 'float', default: 0.018, label: 'Layer centre drift (× short side)', description: 'How far each layer centre drifts, as a share of the short side.' },
    // the ring shape
    facets: { type: 'float', default: 9, label: 'Ring facets (the polygonal plotter ring)', description: 'Number of flat facets around a ring (the polygonal plotter look).' },
    facetDepth: { type: 'float', default: 0.025, label: 'Facet depth', description: 'How strongly the facets show, as a share of the ring radius; 0 = round.' },
    wobble: { type: 'float', default: 0.05, label: 'Ring wobble (slow noise)', description: 'Slow noise on the ring radius, as a share of the radius.' },
    // dashes
    dash: { type: 'float', default: 120, label: 'Dash length (px per 1000)', description: 'Mean dash length in pixels per 1000 px of the short side.' },
    gap: { type: 'float', default: 10, label: 'Dash gap (px per 1000)', description: 'Gap between dashes in pixels per 1000 px of the short side.' },
    dashJitter: { type: 'float', default: 0.8, label: 'Dash length variation', description: 'Random variation of dash length, 0 = even dashes.' },
    breakup: { type: 'float', default: 1, label: 'Break-up toward the edge (dashes drop out, shrink to dots)', description: 'How much dashes drop out and shrink to dots toward the reach, 0 = none.' },
    scatter: { type: 'float', default: 0.5, label: 'Edge scatter (dashes drift off the ring)', description: 'How far dashes drift off their ring near the edge, 0 = none.' },
    strays: { type: 'float', default: 0.5, label: 'Stray dots outside the rings', description: 'Amount of stray dots outside the rings, 0 = none.' },
    // pen + paper (felt pen matched to the scans, pass 2, 5 Nov 2026)
    pen: { type: 'float', default: 27, label: 'Pen width (px per 1000)', description: 'Pen width in pixels per 1000 px of the short side.' },
    penByEnergy: { type: 'float', default: 0.25, label: 'Pen width follows wave energy', description: 'How much pen width follows wave energy, 0..1.' },
    stutter: { type: 'float', default: 0.6, label: 'Pen stutter (serrated felt-tip edge)', description: 'Serrated felt-tip edge along a stroke, 0 = smooth.' },
    jitter: { type: 'float', default: 1.2, label: 'Pen jitter (px per 1000, re-rolled when boiling)', description: 'Hand jitter of the pen path in pixels per 1000 px; re-rolled every drawing when boiling.' },
    boil: { type: 'float', default: 1, label: 'Boil (0 = same plot every drawing, 1 = full re-plot)', description: 'How much each drawing is re-plotted, 0..1: 0 = same jitter, tooth and fibres every drawing, 1 = a fresh sheet.' },
    ink: { type: 'string', default: '#1a1815', label: 'Ink (hex)', description: 'Ink colour as a hex string.' },
    paper: { type: 'string', default: '#f1efe9', label: 'Paper (hex)', description: 'Paper colour as a hex string.' },
    invert: { type: 'bool', default: false, label: 'Invert (grey ink on black, like the scan cut-outs)', description: 'Draw grey ink on black instead, like the scan cut-outs.' },
    bleed: { type: 'float', default: 0.5, label: 'Ink bleed (soaks into the paper, rounds ends, joins near dashes)', description: 'Ink soaking into the paper, 0..1: rounds ends and joins near dashes.' },
    ragged: { type: 'float', default: 0.85, label: 'Ragged edge (fibrous felt-tip edge)', description: 'Fibrous roughness of the stroke edge, 0..1.' },
    pool: { type: 'float', default: 0.6, label: 'Pooling (darker ink where dashes overlap and at pen stops)', description: 'Extra darkness where dashes overlap and at pen stops, 0..1.' },
    blobs: { type: 'float', default: 0.35, label: 'Blobs (pen rests at dash ends)', description: 'Chance and size of ink blobs where the pen rests at dash ends, 0..1.' },
    density: { type: 'float', default: 0.5, label: 'Ink density variation inside a stroke', description: 'Variation of ink density inside a stroke, 0 = flat.' },
    tooth: { type: 'float', default: 0.08, label: 'Dry tooth (paper specks inside the ink)', description: 'Paper specks showing through the ink, 0..1.' },
    // output
    layerOnly: { type: 'int', default: -1, label: 'Layer only (-1 = all layers composited; 0..3 = that layer alone, full ink)', description: '-1 composites all layers; 0..3 renders only that layer at full ink.' },
    background: { type: 'string', control: 'select', options: ['paper', 'transparent'], default: 'paper', label: 'Background (paper · transparent)', description: 'paper draws the sheet; transparent leaves only the ink with alpha.' },
    grain: { type: 'float', default: 0.5, label: 'Paper grain', description: 'Paper grain strength, 0 = flat.' },
    fibres: { type: 'float', default: 0.5, label: 'Paper fibres (scan texture)', description: 'Paper fibre texture strength (scan look), 0 = none.' },
    seed: { type: 'int', default: 7, label: 'Seed', description: 'Random seed for every per-ring and per-dash choice.' },
  },
} as const satisfies NodeDefinition;

type Props = NodeExecutionContext<typeof definition>['props'];
type Dash = { pts: number[]; w: number; a: number; L: number; e: number };

/** Concept presets fill in only what the concept is about; every other prop stays as set. */
function preset(P: Props): Props {
  const q = { ...P } as Record<string, unknown>;
  switch (P.concept) {
    case 'drop':
      if (P.dropEvery === 0) q.dropEvery = 12;
      break;
    case 'interference':
      if (P.sources === '0.5,0.45') q.sources = '0.32,0.36;0.7,0.62';
      if (P.interference === 0) q.interference = 0.85;
      if (P.penByEnergy === 0.25) q.penByEnergy = 0.65; // crests where rings meet plot fatter
      if (P.breakup === 1) q.breakup = 0.7; // keep ink out to the crossing zone
      if (P.dash === 120) q.dash = 50; // short dashes, so the gate can draw the crest lines
      if (P.gap === 10) q.gap = 5;
      q.dropEvery = 0;
      break;
    case 'boil':
      q.ringsPerLoop = Math.max(1, Math.round(P.ringsPerLoop / 8)); // near-still: the rings breathe one or two wavelengths a loop
      q.dropEvery = 0;
      q.jitter = Math.max(P.jitter, 1.8);
      q.stutter = Math.max(P.stutter, 0.8);
      q.boil = 1;
      break;
    case 'layers':
      if (P.layers === 1) q.layers = 4;
      q.dropEvery = 0;
      break;
  }
  return q as Props;
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = preset(context.props);
  const W = Math.max(16, P.width), H = Math.max(16, P.height);
  const short = Math.min(W, H), u = short / 1000; // tool sizes are per 1000 px of the short side
  const half = Math.hypot(W, H) / 2;
  const frames = Math.max(1, Math.round(P.loopSeconds * P.fps));
  const f = ((Math.round(P.frame) % frames) + frames) % frames;
  const t = f / frames; // 0..1 through the loop
  const nLayers = Math.max(1, Math.min(4, Math.round(P.layers)));
  // layers interleave: each layer carries every nLayers-th ring, so stacking keeps the density
  // of one plot and each layer can take its own colour later
  const lam = Math.max(4, P.wavelength * u) * nLayers;
  const K = Math.max(1, Math.round(P.ringsPerLoop / nLayers));
  const travel = t * K; // wavelengths travelled
  const boilSeed = P.boil > 0 ? f * 17.17 * P.boil : 0;
  const sd = P.seed * 31.7;

  const srcs = (P.sources || '0.5,0.5').split(';').map((s) => s.split(',').map(Number)).filter((a) => a.length >= 2 && a.every(Number.isFinite)).map(([x, y]) => [x * W, y * H]);
  if (!srcs.length) srcs.push([W / 2, H / 2]);
  const R = P.reach * half;

  // the combined field, for the interference gate: sum of cosines over every source
  const field = (x: number, y: number) => {
    let s = 0;
    for (const [sx, sy] of srcs) {
      const r = Math.hypot(x - sx, y - sy);
      // barely damped, so the crest lines between the sources (where two rings meet) carry the ink
      s += Math.cos(2 * Math.PI * (r / lam - travel)) * Math.exp(-P.damping * (r / R) * 0.15);
    }
    return s / srcs.length;
  };

  const dashes: Dash[] = [];
  for (let L = 0; L < nLayers; L++) {
    const layerPhase = L / nLayers; // out of phase by an even share of a wavelength
    const lk = sd + L * 101.3;
    const layerTone = nLayers > 1 ? [1, 0.62, 0.8, 0.45][L] : 1;
    const layerPen = nLayers > 1 ? [1, 0.72, 0.86, 0.62][L] : 1;
    for (let si = 0; si < srcs.length; si++) {
      let [cx, cy] = srcs[si];
      if (nLayers > 1) { cx += (hash1(lk + 3) - 0.5) * 2 * P.layerShift * short; cy += (hash1(lk + 5) - 0.5) * 2 * P.layerShift * short; }
      const maxR = Math.max(Math.hypot(cx, cy), Math.hypot(W - cx, cy), Math.hypot(cx, H - cy), Math.hypot(W - cx, H - cy));
      const frac = (travel + layerPhase) % 1;
      const nRings = Math.ceil(maxR / lam) + 1;
      for (let n = 0; n < nRings; n++) {
        const r0 = (n + frac) * lam;
        if (r0 < lam * 0.35) continue;
        // the ring's identity travels with it; random choices key on it modulo K so the loop closes
        const id = n - Math.floor(travel + layerPhase);
        const idm = ((id % K) + K) % K;
        const rk = lk + si * 977.1 + idm * 13.37;
        // pulse envelope (drop): rings belong to a pulse by id, so the pulse travels as a group
        let amp = 1;
        if (P.dropEvery > 0) {
          const cyc = ((id % P.dropEvery) + P.dropEvery) % P.dropEvery;
          const w = Math.max(1, P.pulseRings);
          if (cyc >= w) continue;
          amp = Math.sin(Math.PI * (cyc + 0.5) / w) ** 0.7;
        }
        const rn = r0 / R; // 0 at the source, 1 where the rings have broken up
        amp *= Math.exp(-P.damping * Math.max(0, rn - 0.15));
        const keepBase = 1 - P.breakup * smoothstep(0.25, 1.05, rn);
        if (keepBase <= 0.02 && P.strays <= 0) continue;
        const phase0 = hash1(rk + 1) * 6.283;
        const facetPhase = hash1(lk + si * 3.1) * 6.283; // facets hold their angle so rings nest like the scan
        const circ = 2 * Math.PI * r0;
        const dashLen = Math.max(1.5 * u, P.dash * u * (1 - 0.55 * P.breakup * smoothstep(0.2, 1.1, rn)));
        const gapLen = P.gap * u * (1 + 2.5 * P.breakup * smoothstep(0.3, 1.1, rn));
        let s = hash1(rk + 2) * (dashLen + gapLen);
        let di = 0;
        while (s < circ) {
          const k = rk + di * 7.31;
          const len = dashLen * (1 + (hash1(k + 1) - 0.5) * 2 * P.dashJitter * 0.5);
          const th0 = phase0 + s / r0, th1 = phase0 + (s + len) / r0;
          s += len + gapLen * (0.5 + hash1(k + 2));
          di++;
          // drop-out toward the edge, per dash, stable along the ring's travel
          const keep = keepBase * amp + 0.06;
          const tm = (th0 + th1) / 2;
          const radAt = (th: number) => r0 * (1 + P.facetDepth * Math.cos(P.facets * th + facetPhase) + P.wobble * (vnoise1(th * 2.2 + rk * 0.13) - 0.5) * 2 * Math.min(1, rn * 1.5 + 0.2));
          const mx = cx + Math.cos(tm) * radAt(tm), my = cy + Math.sin(tm) * radAt(tm);
          if (mx < -40 || my < -40 || mx > W + 40 || my > H + 40) continue;
          let energy = amp;
          if (P.interference > 0) {
            const fv = field(mx, my);
            const gate = (fv * 0.5 + 0.5);
            if (gate < P.interference * 0.75 + hash1(k + 9) * 0.15) continue;
            energy = 0.35 + 0.75 * smoothstep(0.6, 1, gate);
          }
          if (hash1(k + 3) > keep) {
            // a stray: some dropped dashes survive as a lone dot scattered off the ring
            if (hash1(k + 4) < P.strays * 0.35 * smoothstep(0.35, 0.9, rn)) {
              const sc = (hash1(k + 5) - 0.5) * lam * 1.6;
              const rr = radAt(tm) + sc;
              const d = Math.max(1.2 * u, P.pen * u * 0.8);
              dashes.push({ pts: [cx + Math.cos(tm) * rr, cy + Math.sin(tm) * rr, cx + Math.cos(tm + d / rr) * rr, cy + Math.sin(tm + d / rr) * rr], w: P.pen * u * layerPen * 0.9, a: layerTone, L, e: 0.5 });
            }
            continue;
          }
          // scatter: outer dashes drift off their ring, as on the lower half of the scan
          const drift = (hash1(k + 6) - 0.5) * lam * 0.9 * P.scatter * smoothstep(0.4, 1.0, rn);
          // tilt: far dashes lose the ring tangent a little (the horizontal strokes in the scan)
          const tilt = (hash1(k + 7) - 0.5) * 0.6 * P.scatter * smoothstep(0.5, 1.1, rn);
          const steps = Math.max(2, Math.ceil(len / (3 * u)));
          const pts: number[] = [];
          const jit = P.jitter * u;
          for (let j = 0; j <= steps; j++) {
            const th = th0 + (th1 - th0) * (j / steps);
            const rr = radAt(th) + drift + (th - tm) * r0 * tilt;
            // pen jitter: re-rolled per drawing when boiling, otherwise fixed
            const jx = (hash1(k * 1.7 + j * 3.3 + boilSeed) - 0.5) * 2 * jit;
            const jy = (hash1(k * 2.3 + j * 5.9 + boilSeed + 11) - 0.5) * 2 * jit;
            pts.push(cx + Math.cos(th) * rr + jx, cy + Math.sin(th) * rr + jy);
          }
          const wv = 0.78 + vnoise1(id * 1.3 + rk) * 0.4;
          const w = Math.max(1.1 * u, P.pen * u * layerPen * wv * (1 - P.penByEnergy + P.penByEnergy * clamp01(energy * 1.15)));
          dashes.push({ pts, w, a: layerTone, L, e: clamp01(energy) });
        }
      }
    }
  }
  // stray marks across the whole sheet, held per drawing like the scan's flecks
  const nStray = Math.round(P.strays * 40 * (W * H) / (1000 * 1000));
  for (let i = 0; i < nStray; i++) {
    const k = sd + 5000 + i * 3.7 + (P.boil > 0 ? Math.floor(f / 3) * 0.37 : 0);
    const x = hash1(k) * W, y = hash1(k + 1) * H;
    let near = Infinity; for (const [sx, sy] of srcs) near = Math.min(near, Math.hypot(x - sx, y - sy));
    if (near < R * 0.55) continue;
    const a = hash1(k + 2) * 6.28, l = (2 + hash1(k + 3) * 10) * u;
    dashes.push({ pts: [x, y, x + Math.cos(a) * l, y + Math.sin(a) * l], w: P.pen * u * (0.6 + hash1(k + 4) * 0.5), a: 1, L: 0, e: 0.5 });
  }

  // ---- the sheet: paper, grain and fibres (re-laid per drawing when boiling) ----
  const transparent = P.background === 'transparent';
  const paperHex = P.invert ? '#0c0c0b' : P.paper;
  const { cv, g: out } = canvas(W, H);
  if (!transparent) {
    paperSheet(out, W, H, paperHex, P.invert ? P.grain * 0.4 : P.grain, boilSeed + sd);
    if (P.fibres > 0) fibres(out, W, H, u, P.fibres, boilSeed + sd, P.invert);
  }

  // ---- each layer is plotted and inked on its own sheet of acetate, then laid down in order ----
  const inkHex = P.invert ? (P.ink === '#1a1815' ? '#8a8883' : P.ink) : P.ink;
  const only = Math.round(P.layerOnly);
  for (let L = nLayers - 1; L >= 0; L--) {
    if (only >= 0 && L !== only) continue;
    const mine = dashes.filter((d) => d.L === L);
    if (!mine.length) continue;
    // a layer drawn alone carries full ink, so the colour pass can treat it freely
    const tone = only >= 0 ? 1 : mine[0].a;
    const layerInk = tone >= 0.999 ? hex(inkHex) : okMix(hex(paperHex), hex(inkHex), tone);
    const shape = canvas(W, H), count = canvas(W, H);
    plotDashes(shape.g, count.g, mine, P, boilSeed);
    feltShade(shape.g, count.g, W, H, u, {
      ink: layerInk, paper: hex(paperHex), bleed: P.bleed, ragged: P.ragged, pool: P.pool,
      density: P.density, tooth: P.tooth, offset: boilSeed + L * 37.1, invert: P.invert,
    });
    out.drawImage(shape.cv, 0, 0);
  }
  // Content-named through cascade/io, so `cascade render --workers N` can cook frames in parallel;
  // headless, the host keeps the pixels in memory and writes a fast PNG behind.
  const path = await saveImage(cv, cachePath(context.nodeId, '.png'));
  context.outputs.image.set({ path, size: [cv.width, cv.height], channels: 'rgba', depth: 'u8', space: 'srgb' } as unknown as ImageRef);
}

/** Two passes of the pen: `shape` holds full coverage (stroke, stutter, blobs), `count` adds 0.5 per
 * stroke so overlaps and pen rests read as pooled, darker ink. */
function plotDashes(g: Ctx2, c: Ctx2, dashes: Dash[], P: Props, boilSeed: number) {
  for (const x of [g, c]) { x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#000'; x.fillStyle = '#000'; }
  c.globalAlpha = 0.5;
  for (const d of dashes) {
    for (const x of [g, c]) {
      x.lineWidth = d.w;
      x.beginPath(); x.moveTo(d.pts[0], d.pts[1]);
      for (let k = 2; k < d.pts.length; k += 2) x.lineTo(d.pts[k], d.pts[k + 1]);
      x.stroke();
    }
    const n = d.pts.length / 2;
    // stutter: the felt tip steps along the stroke, leaving a serrated edge
    if (P.stutter > 0 && n >= 2) {
      for (let k = 0; k < n; k++) {
        const hk = d.pts[k * 2] * 0.37 + d.pts[k * 2 + 1] * 0.11 + boilSeed;
        if (hash1(hk) > P.stutter * 0.7) continue;
        const ox = (hash1(hk + 1) - 0.5) * d.w * 0.6, oy = (hash1(hk + 2) - 0.5) * d.w * 0.6;
        g.beginPath(); g.arc(d.pts[k * 2] + ox, d.pts[k * 2 + 1] + oy, d.w * (0.3 + hash1(hk + 3) * 0.22), 0, 6.283); g.fill();
      }
    }
    // blobs: where the pen rests at the start or end of a dash, ink pools into a fat round dot
    if (P.blobs > 0) {
      for (const end of [0, n - 1]) {
        const hk = d.pts[end * 2] * 0.71 + d.pts[end * 2 + 1] * 0.29 + boilSeed * 0.5 + end;
        if (hash1(hk) > P.blobs * 0.45) continue;
        const r = d.w * (0.58 + hash1(hk + 1) * 0.22);
        for (const x of [g, c]) { x.beginPath(); x.arc(d.pts[end * 2], d.pts[end * 2 + 1], r, 0, 6.283); x.fill(); }
      }
    }
  }
  c.globalAlpha = 1;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx2 = any;

/** Separable running-sum box blur, radius r, in place via a scratch buffer. */
function boxBlur(src: Float32Array, W: number, H: number, r: number) {
  if (r < 1) return src;
  const tmp = new Float32Array(W * H), dst = new Float32Array(W * H), n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    const row = y * W; let s = 0;
    for (let x = -r; x <= r; x++) s += src[row + Math.min(W - 1, Math.max(0, x))];
    for (let x = 0; x < W; x++) {
      tmp[row + x] = s / n;
      s += src[row + Math.min(W - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(H - 1, Math.max(0, y)) * W + x];
    for (let y = 0; y < H; y++) {
      dst[y * W + x] = s / n;
      s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
    }
  }
  return dst;
}

/** OKLab mix of two sRGB colours (t = 1 gives b). */
function okMix(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  const A = srgbToOklab(...a), B = srgbToOklab(...b);
  const L = A[0] + (B[0] - A[0]) * t, aa = A[1] + (B[1] - A[1]) * t, bb = A[2] + (B[2] - A[2]) * t;
  return oklch(L, Math.hypot(aa, bb), (Math.atan2(bb, aa) * 180) / Math.PI);
}

/** Felt-tip ink, matched to the scans: the pen's coverage soaks out (blur), then a noisy threshold
 * gives the fibrous ragged edge; overlaps and pen rests pool darker; the inside of a stroke varies
 * in density and shows a few dry specks of paper. Writes the inked layer back into `g`. */
function feltShade(g: Ctx2, c: Ctx2, W: number, H: number, u: number,
  o: { ink: [number, number, number]; paper: [number, number, number]; bleed: number; ragged: number; pool: number; density: number; tooth: number; offset: number; invert: boolean }) {
  const sd = g.getImageData(0, 0, W, H).data as Uint8ClampedArray;
  const cd = c.getImageData(0, 0, W, H).data as Uint8ClampedArray;
  const S = new Float32Array(W * H), K = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { S[i] = sd[i * 4 + 3] / 255; K[i] = cd[i * 4 + 3] / 255; }
  const rb = Math.max(1, Math.round((1 + o.bleed * 3) * u));
  const B = boxBlur(boxBlur(S, W, H, rb), W, H, Math.max(1, rb >> 1));
  const Kb = boxBlur(K, W, H, Math.max(1, Math.round(4 * u)));
  const off = o.offset % 997;
  const f1 = 1 / (6 * u), f2 = 1 / (1.7 * u), f3 = 1 / (0.9 * u), fd = 1 / (40 * u);
  const img = g.createImageData(W, H), p = img.data as Uint8ClampedArray;
  const lo = 0.5 - o.ragged * 0.42;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, b = B[i];
    if (b < lo - 0.06) continue;
    const gx = x + 0.5 + off * 3.1, gy = y + 0.5 + off * 2.3;
    // ragged edge: coarse bites plus fine fibres
    const n = 0.25 * vn(gx * f1, gy * f1) + 0.35 * vn(gx * f2, gy * f2) + 0.4 * vn(gx * f3, gy * f3);
    const thr = 0.5 + (n - 0.5) * o.ragged * 1.2;
    let cov = smoothstep(thr - 0.04, thr + 0.04, b);
    if (cov <= 0) continue;
    // dry tooth: a few paper specks inside the ink
    cov *= 1 - o.tooth * smoothstep(0.72, 0.92, vn(gx * f2 * 0.8 + 11, gy * f2 * 0.8 + 7));
    // pooling where strokes overlap or the pen rested; density varies slowly through a stroke
    const pooled = smoothstep(0.52, 0.85, Kb[i]) * o.pool;
    const dn = (fbm(gx * fd, gy * fd, 3) - 0.5) * 2 * o.density;
    const lift = clamp01(0.2 * (1 - pooled) + 0.09 * dn + (o.invert ? -0.05 : 0));
    const k = i * 4;
    for (let ch = 0; ch < 3; ch++) p[k + ch] = clamp01(o.ink[ch] + (o.paper[ch] - o.ink[ch]) * lift) * 255;
    p[k + 3] = clamp01(cov) * 255;
  }
  g.putImageData(img, 0, 0);
}

/** Short curled hairs and flecks in the paper, as the scans show them. */
function fibres(g: ReturnType<typeof canvas>['g'], W: number, H: number, u: number, amount: number, seed: number, invert: boolean) {
  const n = Math.round(amount * 260 * (W * H) / 1e6);
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const k = seed + i * 5.13;
    let x = hash1(k) * W, y = hash1(k + 1) * H, a = hash1(k + 2) * 6.283;
    const len = (6 + hash1(k + 3) * 22) * u, curl = (hash1(k + 4) - 0.5) * 0.5;
    const tone = invert ? 0.1 + hash1(k + 5) * 0.08 : 0.55 + hash1(k + 5) * 0.3;
    g.strokeStyle = `rgba(${Math.round(tone * 255)},${Math.round(tone * 250)},${Math.round(tone * 240)},${0.25 + hash1(k + 6) * 0.35})`;
    g.lineWidth = Math.max(0.5, 0.7 * u);
    g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 6; s++) { a += curl + (fbm(x * 0.02, y * 0.02, 2) - 0.5) * 0.4; x += Math.cos(a) * len / 6; y += Math.sin(a) * len / 6; g.lineTo(x, y); }
    g.stroke();
  }
  void hex; void vnoise1;
}
