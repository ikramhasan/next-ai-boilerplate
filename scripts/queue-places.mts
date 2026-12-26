/** Beyond this a machine is no longer the limit. */
export const MAX_PLACES = 8;

const CORES_EACH = 4;
const MEMORY_EACH = 8 * 1024 ** 3;

/**
 * How many heavy commands fit on this machine: a build or a browser suite
 * uses about four cores and, with its server and browsers, several gigabytes
 * beside the editor and the agents.
 */
export function placesFor(cores: number, memoryBytes: number): number {
  const fit = Math.min(cores / CORES_EACH, memoryBytes / MEMORY_EACH);
  return Math.min(MAX_PLACES, Math.max(1, Math.floor(fit)));
}
