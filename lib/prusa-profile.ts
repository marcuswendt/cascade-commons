// prusa-profile: a named PrusaSlicer profile as one flat config, from the profiles PrusaSlicer ships (a vendor .ini
// with inheritance), a bundle exported from its window (File > Export > Export Config Bundle) or a plain exported config.
// Pure text in, text out.

type Section = Map<string, string>;
export interface PresetNames { readonly printer: string; readonly print: string; readonly filament: string }

// About presets rather than printing; the slicer's command line does not take them.
const NOT_SETTINGS = /^(inherits|inherits_cummulative|alias|renamed_from|family|compatible_print(er)?s(_condition(_cummulative)?)?|thumbnails_from|vendor|default_(print|filament|sla_print|sla_material)_profile)$/;
// Settings that reach a printer or run a program. A slice only ever writes a file.
const REACHES_OUT = /^(post_process|print_?host.*|printhost_.*|host_type|serial_.*|octoprint_.*|physical_printer.*)$/;

function parse(text: string): { flat: Section; sections: Map<string, Section> } {
  const flat: Section = new Map();
  const sections = new Map<string, Section>();
  let current = flat;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*([#;]|$)/.test(line)) continue;
    const head = /^\[(.+)\]\s*$/.exec(line);
    if (head) {
      current = new Map();
      sections.set(head[1], current);
      continue;
    }
    const eq = line.indexOf('=');
    if (eq > 0) current.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return { flat, sections };
}

function resolve(sections: Map<string, Section>, kind: string, name: string, trail: readonly string[] = []): Section {
  const own = sections.get(`${kind}:${name}`);
  if (!own) throw new Error(notFound(sections, kind, name));
  if (trail.includes(name)) throw new Error(`The ${kind} profile "${name}" inherits from itself.`);
  const out: Section = new Map();
  for (const parent of (own.get('inherits') ?? '').split(';').map((s) => s.trim()).filter(Boolean)) {
    // A bundle exported from the window holds complete presets and names a parent it does not include.
    if (!sections.has(`${kind}:${parent}`) && !sections.has('vendor')) continue;
    for (const [k, v] of resolve(sections, kind, parent, [...trail, name])) out.set(k, v);
  }
  for (const [k, v] of own) out.set(k, v);
  return out;
}

function notFound(sections: Map<string, Section>, kind: string, name: string): string {
  const words = name.toLowerCase().split(/\s+/).filter(Boolean);
  const names = [...sections.keys()].filter((k) => k.startsWith(`${kind}:`) && !k.includes(':*')).map((k) => k.slice(kind.length + 1));
  const score = (n: string) => words.filter((w) => n.toLowerCase().includes(w)).length;
  const close = names.sort((a, b) => score(b) - score(a)).slice(0, 5);
  return `There is no ${kind} profile "${name}". ${close.length ? `Closest: ${close.join('; ')}.` : `The profile file has no ${kind} profiles.`}`;
}

/** `overrides` is one `key = value` per line, applied last. */
export function flatConfig(text: string, names: PresetNames, overrides = ''): string {
  const { flat, sections } = parse(text);
  const out: Section = new Map(flat);
  if (sections.size) for (const kind of ['print', 'filament', 'printer'] as const)
    for (const [k, v] of resolve(sections, kind, names[kind])) out.set(k, v);
  if (!out.size) throw new Error('The profile file has no settings in it.');
  if (sections.size) {
    out.set('print_settings_id', names.print);
    out.set('filament_settings_id', names.filament);
    out.set('printer_settings_id', names.printer);
  }
  out.set('binary_gcode', '0');
  for (const [k, v] of parse(overrides).flat) {
    if (REACHES_OUT.test(k)) throw new Error(`"${k}" is not allowed: this node writes a file and sends nothing.`);
    out.set(k, v);
  }
  return [...out].filter(([k]) => !NOT_SETTINGS.test(k) && !REACHES_OUT.test(k)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k} = ${v}\n`).join('');
}

export interface SliceTotals { readonly printTime: string; readonly seconds: number; readonly filamentMm: number; readonly filamentCm3: number; readonly filamentG: number }

/** Print time and filament from the comments PrusaSlicer writes at the end of its G-code. */
export function sliceTotals(gcode: string): SliceTotals {
  const value = (label: string) => new RegExp(`^; ${label.replace(/[[\]()]/g, '\\$&')} = (.+)$`, 'm').exec(gcode)?.[1].trim();
  const sum = (label: string) => (value(label) ?? '0').split(/[,;]/).reduce((n, v) => n + (Number(v) || 0), 0);
  const printTime = value('estimated printing time (normal mode)');
  if (!printTime) throw new Error('The G-code has no print time in it, so the slice did not finish.');
  const unit: Record<string, number> = { d: 86400, h: 3600, m: 60, s: 1 };
  const seconds = [...printTime.matchAll(/(\d+)\s*([dhms])/g)].reduce((n, [, v, u]) => n + Number(v) * unit[u], 0);
  return { printTime, seconds, filamentMm: sum('filament used [mm]'), filamentCm3: sum('filament used [cm3]'), filamentG: sum('filament used [g]') };
}
