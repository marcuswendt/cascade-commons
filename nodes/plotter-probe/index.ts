// plotter-probe — temporary check used while building plotter-social (which helpers the contracts
// package exports for images). Not part of any graph. Safe to delete.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import * as contracts from 'cascade/contracts';
import { writeFileSync } from 'node:fs';

export const definition = {
  apiVersion: 1,
  label: 'Plotter Probe',
  icon: 'Type',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image' },
  },
  props: {
    out: { type: 'string', default: '/Users/marcus/.field-io/cairn/agents/C-PLOTTER-TOOL/work/probe-contracts.json', label: 'Out' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const names = Object.keys(contracts);
  const c = contracts as unknown as Record<string, unknown>;
  writeFileSync(context.props.out, JSON.stringify({ names, caps: c.CAPABILITIES_BY_ENVIRONMENT, types: c.CORE_TYPES, conv: c.IMPLICIT_TYPE_CONVERSIONS }, null, 1));
}
