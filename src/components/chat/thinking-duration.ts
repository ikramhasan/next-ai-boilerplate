/**
 * "Thought for <this>": under a second says so, then whole seconds, then
 * minutes and seconds. One format for durations measured live in the tab
 * and recorded by the server.
 */
export function formatThinkingDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 1000) {
    return "less than a second";
  }
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}
