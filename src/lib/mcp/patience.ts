import { McpError } from "./errors";
import { MCP_TIMEOUTS } from "./limits";

/**
 * How long one request may take: news extends it up to a total, and while a
 * question waits for the user no time passes.
 */
export class Patience {
  private readonly controller = new AbortController();
  private timer: NodeJS.Timeout | undefined;
  /** Of the time the server may take in all. */
  private left: number = MCP_TIMEOUTS.callTotal;
  private since = Date.now();
  private questions = 0;
  readonly signal: AbortSignal;

  constructor(outer: AbortSignal | undefined) {
    this.signal = outer
      ? AbortSignal.any([outer, this.controller.signal])
      : this.controller.signal;
    this.start();
  }

  private start() {
    this.since = Date.now();
    this.timer = setTimeout(
      () => this.controller.abort(new McpError("timeout")),
      Math.min(MCP_TIMEOUTS.call, Math.max(this.left, 0)),
    );
  }

  private stop() {
    clearTimeout(this.timer);
    this.left -= Date.now() - this.since;
  }

  extend() {
    if (this.questions === 0) {
      this.stop();
      this.start();
    }
  }

  pause() {
    this.questions++;
    if (this.questions === 1) {
      this.stop();
    }
  }

  resume() {
    this.questions--;
    if (this.questions === 0) {
      this.start();
    }
  }

  end() {
    clearTimeout(this.timer);
  }
}
