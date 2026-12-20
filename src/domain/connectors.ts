import type { ConnectorSpec } from './catalog';

/** Two connectors can be mated at a joint only if type, voltage and current match. */
export function connectorsCompatible(a: ConnectorSpec, b: ConnectorSpec): boolean {
  return (
    a.family === b.family &&
    a.voltage === b.voltage &&
    a.phases === b.phases &&
    a.poles === b.poles &&
    a.ratedCurrent === b.ratedCurrent
  );
}
