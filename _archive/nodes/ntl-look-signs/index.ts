// ntl-look-signs — the sign layer of the tunnel look tests (P371, 16 Nov 2026). The same placed signs
// as v2 (ntl-tunnel-layout-v2), but composited back to front with normal "over" blending: every sign
// is an opaque shape (a plate, letters, or both), so a near sign hides what is behind it. No glow, no
// light trails. Depth comes from scale, from colour going toward the street with distance (stepped in
// the print look, a ramp in the atmos look), and from edges: a dark offset shadow (print), real panel
// thickness (enamel). A sign is lit or unlit, on or off, never half-glowing; strike-ups stutter.
// Two images out, split at the next gate ahead, so the finish can put the bridge between them.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';
import { fog, hashN, makeCam, signLight, type Cam } from '../../lib/ntl-tunnel';
import { fillPoly, signZ, sstep, type Score } from '../../lib/ntl-tunnel-v2';
import { css, drawPanelOver, lookOf, mix, panelBox, ramp, rgbOf, STARGLOW, type LookSign, type LookSpec, type RGB } from '../../lib/ntl-tunnel-look';

export const definition = {
  apiVersion: 1,
  label: 'NTL Look Signs',
  icon: 'PanelsTopLeft',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    signs: { kind: 'data', type: 'any' },
    ride: { kind: 'data', type: 'any' },
  },
  outputs: {
    far: { kind: 'data', type: 'image' },
    near: { kind: 'data', type: 'image' },
  },
  props: {
    look: { type: 'string', default: 'print', label: 'Look: print, enamel, riso, tube, atmos' },
    focal: { type: 'float', default: 0.5, label: 'Focal length (x width)' },
    horizon: { type: 'float', default: 0.56, label: 'Horizon (x height from the top)' },
    far: { type: 'float', default: 95, label: 'Draw distance (m)' },
    on: { type: 'float', default: 0.3, label: 'Lit above this light level (else the unlit colours)' },
    shadow: { type: 'float', default: 0.13, label: 'Offset shadow (m, print look)' },
    thickness: { type: 'float', default: 0.22, label: 'Panel thickness (m, enamel look)' },
    gateDepth: { type: 'float', default: 7, label: 'Gate depth along the street (m): the split stays until the camera is through' },
    subframes: { type: 'int', default: 1, label: 'Motion-blur sub-frames (1 = crisp)' },
    shutter: { type: 'float', default: 0.5, label: 'Shutter (x frame)' },
  },
} as const satisfies NodeDefinition;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Img = any;
const texCache = new Map<string, Img>();
const remember = (k: string, v: Img) => { if (texCache.size > 500) texCache.clear(); texCache.set(k, v); return v; };

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const L = lookOf(P.look);
  const ride = context.inputs.ride as Score;
  if (!ride?.W) throw new Error('ntl-look-signs: wire an NTL Ride Score into ride');
  const W = ride.W, H = ride.H;
  const signs = (context.inputs.signs ?? []) as LookSign[];
  const files = new Map<string, Img>();
  const file = async (p: string) => { let t = files.get(p); if (!t) { t = await readImage(context, p); files.set(p, t); } return t; };
  const outs = { far: surface(W, H), near: surface(W, H) };
  for (const o of Object.values(outs)) o.context.clearRect(0, 0, W, H);
  const n = Math.max(1, P.subframes);
  // the next gate not yet passed: signs beyond it go under the gate layers, the rest over
  const k = Math.max(0, Math.ceil((ride.z - P.gateDepth - ride.archZ0) / ride.archSpacing));
  const splitZ = ride.archZ0 + k * ride.archSpacing;
  for (let sf = 0; sf < n; sf++) {
    const dt = n === 1 ? 0 : ((sf / (n - 1)) - 0.5) * P.shutter / ride.fps;
    const r: Score = { ...ride, t: ride.t + dt, z: ride.z + dt * ride.speed };
    const cam = makeCam(W, H, P.focal, P.horizon, r.z);
    const subs = { far: surface(W, H), near: surface(W, H) };
    for (const o of Object.values(subs)) { o.context.clearRect(0, 0, W, H); o.context.imageSmoothingEnabled = true; o.context.imageSmoothingQuality = 'high'; }
    const live = signs
      .map((s) => ({ s, z: signZ(s, r.t) }))
      .filter(({ s, z }) => z - r.z > -s.w && z - r.z < P.far && s.lookMask)
      .sort((a, b) => b.z - a.z);
    for (const { s, z } of live) {
      const dist = z - r.z;
      const g = (z > splitZ ? subs.far : subs.near).context;
      const light = signLight({ ...s, z }, r) * r.signGain;
      const lit = light > P.on;
      let fogT = 1 - fog(Math.max(0, dist), L.clear, L.depth);
      if (L.steps > 0) fogT = Math.round(fogT * L.steps) / L.steps;
      else fogT = Math.round(fogT * 24) / 24;
      let alpha = 1;
      if (s.layer === 'ghost') alpha = sstep(0.5, 4, dist) * sstep(19, 12, dist);
      if (alpha <= 0.01) continue;
      const look = colours(L, s, lit, fogT);
      const mask = await file(look.kind === 'tube' ? s.lookTube! : s.lookMask!);
      const tex = build(`${s.lookMask}|${look.key}`, mask, look);
      const placed = { ...s, z };
      // print: a dark offset shadow, down and right, its size following the sign's distance
      if (L.id === 'print' && s.layer !== 'ghost') {
        const sil = build(`${s.lookMask}|sil|${look.plate ? 'p' : 'l'}|${look.shadowKey}`, mask, { ...look, letters: look.shadow, plate: look.plate ? look.shadow : null, halo: false, edge: null, falloff: false, key: '' });
        const off = (cam.f / Math.max(0.4, dist)) * P.shadow;
        g.save(); g.translate(off, off);
        drawPanelOver(g, cam, placed, z, sil, alpha);
        g.restore();
      }
      // enamel: the panel's thickness, its side faces darker than its face
      if (L.id === 'enamel' && look.plate && s.layer !== 'ghost') box(g, cam, placed, z, P.thickness, look.plate);
      if (L.id === 'enamel' && !look.plate && s.layer !== 'ghost') {
        const sil = build(`${s.lookMask}|ext|${look.shadowKey}`, mask, { ...look, letters: look.shadow, plate: null, halo: false, edge: null, falloff: false, key: '' });
        const step = (cam.f / Math.max(0.4, dist)) * 0.025;
        for (let j = 5; j >= 1; j--) { g.save(); g.translate(step * j, step * j); drawPanelOver(g, cam, placed, z, sil, alpha); g.restore(); }
      }
      drawPanelOver(g, cam, placed, z, tex, alpha);
    }
    for (const key of ['far', 'near'] as const) {
      const og = outs[key].context;
      og.globalAlpha = 1 / (sf + 1);
      og.drawImage(subs[key].canvas, 0, 0);
      og.globalAlpha = 1;
    }
  }
  context.outputs.far.set(await writeImage(context, outs.far.canvas, `${context.nodeId}.far.png`));
  context.outputs.near.set(await writeImage(context, outs.near.canvas, `${context.nodeId}.near.png`));
}

type SignLook = {
  key: string; shadowKey: string;
  kind: 'mask' | 'tube';
  plate: RGB | null; letters: RGB; shadow: RGB;
  halo: boolean; falloff: boolean; edge: RGB | null;
};

/** What one sign looks like in a look, at its fog level, lit or not. */
function colours(L: LookSpec, s: LookSign, lit: boolean, f: number): SignLook {
  const street = rgbOf(L.street);
  const pick = <T,>(xs: T[], salt: number) => xs[Math.floor(hashN(s.seed, salt) * xs.length) % xs.length];
  const lettersOnly = s.style === 'fill' || s.layer === 'ghost';
  const fogged = (c: RGB) => mix(c, street, f);
  const shadow = fogged(rgbOf(L.shadow));
  let plate: RGB | null = null, letters: RGB, kind: 'mask' | 'tube' = 'mask', halo = false, falloff = false, edge: RGB | null = null;
  if (L.id === 'atmos') {
    const t = Math.min(1, f + (s.layer === 'ghost' ? 0.35 : 0));
    if (s.accent) {
      plate = ramp(Math.min(1, t + 0.45));
      letters = lit ? rgbOf(STARGLOW) : ramp(Math.min(1, t + 0.2));
    } else {
      plate = lettersOnly ? null : ramp(lit ? t : Math.min(1, t + 0.3));
      const cream = rgbOf(L.inks[6]);
      letters = lit ? mix(cream, ramp(t), Math.min(1, t * 1.15)) : ramp(Math.min(1, t + 0.12));
      if (lettersOnly) letters = lit ? mix(rgbOf(L.inks[5]), ramp(t), t) : ramp(Math.min(1, t + 0.15));
    }
    if (s.layer === 'ghost') kind = 'tube';
  } else if (L.id === 'tube') {
    const [pl, tu] = pick(L.pairs, 61);
    plate = s.layer === 'ghost' ? null : fogged(rgbOf(pl));
    edge = s.layer === 'ghost' ? null : fogged(rgbOf([pl[0] + 0.1, pl[1] + 0.02, pl[2]]));
    const tube = rgbOf(tu);
    letters = fogged(lit ? tube : rgbOf([0.33, 0.03, tu[2]]));
    kind = 'tube';
    halo = lit;
  } else {
    const [pl, le] = pick(L.pairs, 61);
    if (lettersOnly) {
      letters = rgbOf(pick(L.solo, 67));
      plate = null;
    } else {
      plate = rgbOf(pl);
      letters = rgbOf(le);
    }
    if (!lit) {
      // unlit: the plate drops toward the street, the letters with it
      const k = L.id === 'print' ? 0.62 : 0.55;
      if (plate) plate = mix(plate, street, k);
      letters = mix(letters, street, k);
    }
    if (L.id === 'enamel') {
      falloff = !!plate && lit;
      halo = lit && (letters[0] + letters[1] + letters[2]) > 2.4;
    }
    if (s.layer === 'ghost') { kind = 'tube'; letters = mix(letters, street, 0.35); }
    if (plate) plate = fogged(plate);
    letters = fogged(letters);
  }
  const q = (c: RGB | null) => (c ? c.map((v) => Math.round(v * 255)).join(',') : '-');
  return {
    key: `${kind}|${q(plate)}|${q(letters)}|${q(edge)}|${halo ? 1 : 0}${falloff ? 1 : 0}`,
    shadowKey: q(shadow), kind, plate, letters, shadow, halo, falloff, edge,
  };
}

/** A sign texture: plate (flat, or with an internal falloff), edge line, letters tinted, tight halo. */
function build(key: string, mask: Img, look: SignLook) {
  const hit = texCache.get(key);
  if (hit) return hit;
  const TW = Math.min(512, mask.width), TH = Math.max(8, Math.round((mask.height * TW) / mask.width));
  const c = surface(TW, TH);
  const g = c.context;
  g.clearRect(0, 0, TW, TH);
  if (look.plate) {
    if (look.falloff) {
      const gr = g.createRadialGradient(TW / 2, TH / 2, TH * 0.1, TW / 2, TH / 2, TW * 0.6);
      gr.addColorStop(0, css(mix(look.plate, [1, 1, 1], 0.2)));
      gr.addColorStop(1, css(mix(look.plate, [0, 0, 0], 0.18)));
      g.fillStyle = gr;
    } else g.fillStyle = css(look.plate);
    g.fillRect(0, 0, TW, TH);
    if (look.edge) { g.strokeStyle = css(look.edge); g.lineWidth = Math.max(2, TH * 0.025); g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, TW - g.lineWidth, TH - g.lineWidth); }
  }
  const tint = surface(TW, TH);
  const tg = tint.context;
  tg.clearRect(0, 0, TW, TH);
  tg.drawImage(mask, 0, 0, TW, TH);
  tg.globalCompositeOperation = 'source-in';
  tg.fillStyle = css(look.letters);
  tg.fillRect(0, 0, TW, TH);
  tg.globalCompositeOperation = 'source-over';
  if (look.halo) {
    // a tight halo: the letters at a quarter size, scaled back, under the letters, part opacity
    const sw = Math.max(4, Math.round(TW / 5)), sh = Math.max(2, Math.round(TH / 5));
    const sm = surface(sw, sh);
    sm.context.clearRect(0, 0, sw, sh);
    sm.context.imageSmoothingQuality = 'high';
    sm.context.drawImage(tint.canvas, 0, 0, sw, sh);
    g.imageSmoothingQuality = 'high';
    g.globalAlpha = 0.55;
    g.drawImage(sm.canvas, 0, 0, TW, TH);
    g.globalAlpha = 1;
  }
  g.drawImage(tint.canvas, 0, 0);
  return remember(key, c.canvas);
}

/** The panel's back and visible side faces, darker than its face (back face first, then sides). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function box(g: any, cam: Cam, s: LookSign, z: number, t: number, plate: RGB) {
  const { F, B, dx, dz } = panelBox(s, z, cam.camZ, t);
  const side = css(mix(plate, [0, 0, 0], 0.62));
  const top = css(mix(plate, [0, 0, 0], 0.4));
  const bottom = css(mix(plate, [0, 0, 0], 0.78));
  const camP = [0, 0, cam.camZ];
  const vis = (n: number[], p: number[]) => n[0] * (camP[0] - p[0]) + n[1] * (camP[1] - p[1]) + n[2] * (camP[2] - p[2]) > 0;
  // ends
  const e0 = F(0, 1), e1 = F(1, 1);
  if (vis([-dx, 0, -dz], e0)) fillPoly(g, cam, [F(0, 1), F(0, -1), B(0, -1), B(0, 1)], side);
  if (vis([dx, 0, dz], e1)) fillPoly(g, cam, [F(1, 1), F(1, -1), B(1, -1), B(1, 1)], side);
  const tp = F(0.5, 1), bt = F(0.5, -1);
  if (vis([0, 1, 0], tp)) fillPoly(g, cam, [F(0, 1), F(1, 1), B(1, 1), B(0, 1)], top);
  if (vis([0, -1, 0], bt)) fillPoly(g, cam, [F(0, -1), F(1, -1), B(1, -1), B(0, -1)], bottom);
}
