// print-slice: a 3MF or STL to G-code with PrusaSlicer and a named profile; returns the G-code, print time and filament.
// It only ever writes files: settings that upload to a printer or run a program afterwards are stripped from the profile.
// The profile is resolved here (lib/prusa-profile.ts) and passed as one flat .ini, saved beside the G-code, so a slice
// does not depend on how PrusaSlicer is set up on this Mac and leaves that setup alone.
// PrusaSlicer reads the model first (--info); a model it would have to repair is refused.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { abs } from '../../lib/plotter-kit';
import { flatConfig, sliceTotals } from '../../lib/prusa-profile';

export const definition = {
  apiVersion: 1,
  label: 'Print Slice (PrusaSlicer)',
  description: 'Slices a 3MF or STL to G-code with a named PrusaSlicer profile; reports print time and filament. Sends nothing to a printer.',
  category: 'export',
  tags: ['3d', 'print', 'printing', 'slice', 'slicer', 'gcode', 'prusa', '3mf', 'stl', 'filament'],
  icon: 'Layers',
  runsOn: 'server',
  // `files` keeps the result out of the node cache: a cached cook would not write the G-code.
  capabilities: ['files'],
  inputs: {
    model: { kind: 'data', type: 'string', description: 'Path of the 3MF or STL to slice, as Print Export gives it; absolute or relative to the project.' },
  },
  outputs: {
    gcode: { kind: 'data', type: 'string', description: 'Absolute path of the G-code; empty when Slice is off.' },
    seconds: { kind: 'data', type: 'float', description: 'Estimated print time in seconds.' },
    grams: { kind: 'data', type: 'float', description: 'Filament used in grams.' },
    info: { kind: 'data', type: 'object', description: 'G-code and config paths, profile names, print time, filament in mm, cm³ and g, size and slicer warnings.' },
  },
  props: {
    printer: { type: 'string', default: 'Original Prusa MK4S HF0.4 nozzle', label: 'Printer profile', description: 'Printer profile name as PrusaSlicer shows it, nozzle included.' },
    print: { type: 'string', default: '0.20mm SPEED @MK4S HF0.4', label: 'Print profile', description: 'Print settings profile name; it must be one made for the printer.' },
    filament: { type: 'string', default: 'Generic PLA @MK4S HF0.4', label: 'Filament profile', description: 'Filament profile name; it must be one made for the printer.' },
    settings: { type: 'string', default: '', label: 'Changed settings', control: 'textarea', description: 'Settings changed from the profile, one key = value per line, such as fill_density = 20%.' },
    out: { type: 'string', default: 'renders/print/model.gcode', label: 'Output file (.gcode)', description: 'G-code path, absolute or relative to the project; the config used is saved beside it as .ini. Existing files are replaced.' },
    profiles: { type: 'string', default: '', label: 'Profile file', description: 'PrusaSlicer .ini holding the profiles: a vendor file, an exported bundle or an exported config. Empty uses the Prusa profiles inside the app.' },
    app: { type: 'string', default: '/Applications/PrusaSlicer.app/Contents/MacOS/PrusaSlicer', label: 'PrusaSlicer program', description: 'Full path of the PrusaSlicer program.' },
    slice: { type: 'bool', default: true, label: 'Slice', description: 'Run PrusaSlicer. Off only writes the resolved config, to read before slicing.' },
    timeout: { type: 'float', default: 10, min: 0.01, label: 'Longest slice (minutes)', description: 'Stop PrusaSlicer and fail when slicing takes longer than this; reading the model first gets at most 1 minute.' },
  },
} as const satisfies NodeDefinition;

/** `doing` says in the error which of the two steps hung or failed. */
function run(app: string, args: string[], doing: string, minutes: number, signal: AbortSignal | undefined): Promise<string> {
  return new Promise((done, fail) => {
    const started = Date.now();
    execFile(app, args, { timeout: Math.ceil(minutes * 60_000), killSignal: 'SIGKILL', signal, maxBuffer: 64 << 20 }, (error, stdout, stderr) => {
      const said = `${stdout}\n${stderr}`.trim();
      const last = said.split('\n').slice(-6).join(' ');
      if (!error) return done(said);
      if (signal?.aborted) return fail(new Error(`print-slice: cancelled while ${doing}.`));
      if (error.killed && Date.now() - started >= minutes * 60_000 - 50) {
        const limit = minutes >= 1 ? `${minutes} min` : `${Number((minutes * 60).toFixed(1))} s`;
        return fail(new Error(`print-slice: PrusaSlicer hung while ${doing}: it was not finished after ${limit} and was stopped. ${last ? `Last output: ${last}` : 'It printed nothing. Open PrusaSlicer once by hand to see whether it or macOS is waiting for an answer.'}`));
      }
      fail(new Error(`print-slice: PrusaSlicer failed while ${doing}. ${last || error.message}`));
    });
  });
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const gcode = `${abs(P.out).replace(/\.gcode$/i, '')}.gcode`;
  const config = gcode.replace(/gcode$/, 'ini');
  const profiles = P.profiles ? abs(P.profiles) : join(dirname(P.app), '../Resources/profiles/PrusaResearch.ini');
  if (!existsSync(profiles)) throw new Error(`print-slice: no profile file at ${profiles}`);
  const names = { printer: P.printer, print: P.print, filament: P.filament };
  const text = flatConfig(readFileSync(profiles, 'utf8'), names, P.settings);
  mkdirSync(dirname(gcode), { recursive: true });
  writeFileSync(config, text);
  if (!P.slice) {
    context.outputs.gcode.set('');
    context.outputs.seconds.set(0);
    context.outputs.grams.set(0);
    context.outputs.info.set({ config, profile: names, gcode: null });
    return;
  }

  if (!context.inputs.model) throw new Error('print-slice: wire a model file into model');
  const model = abs(context.inputs.model);
  if (!existsSync(model)) throw new Error(`print-slice: no model at ${model}`);
  if (!existsSync(P.app)) throw new Error(`print-slice: PrusaSlicer is not at ${P.app}`);
  const signal = context.signal as AbortSignal | undefined;
  // A data folder of its own: the user's PrusaSlicer settings are neither read nor written.
  const scratch = mkdtempSync(join(tmpdir(), 'print-slice-'));
  try {
    const facts = await run(P.app, ['--datadir', scratch, '--info', model], 'reading the model', Math.min(1, P.timeout), signal);
    const fact = (key: string) => new RegExp(`^${key} = (.+)$`, 'm').exec(facts)?.[1].trim();
    const size = { width: Number(fact('size_x')), depth: Number(fact('size_y')), height: Number(fact('size_z')) };
    if (fact('manifold') !== 'yes') throw new Error(`print-slice: PrusaSlicer says the model needs repair. ${facts.split('\n').filter((l) => /manifold|edges|facets|repair/i.test(l)).join('; ')}`);

    const draft = join(scratch, 'model.gcode');
    const said = await run(P.app, ['--datadir', scratch, '--load', config, '--export-gcode', '--output', draft, model], 'slicing', P.timeout, signal);
    if (!existsSync(draft)) throw new Error(`print-slice: PrusaSlicer wrote no G-code. ${said.split('\n').slice(-6).join(' ')}`);
    const body = readFileSync(draft);
    const totals = sliceTotals(body.toString('utf8'));
    writeFileSync(`${gcode}.part`, body);
    renameSync(`${gcode}.part`, gcode);

    context.outputs.gcode.set(gcode);
    context.outputs.seconds.set(totals.seconds);
    context.outputs.grams.set(totals.filamentG);
    context.outputs.info.set({
      gcode, config, profile: names, ...totals, size,
      bytes: statSync(gcode).size,
      warnings: said.split('\n').map((l) => l.trim()).filter((l) => /warning|repair|error/i.test(l)),
    });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
