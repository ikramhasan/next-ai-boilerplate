import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CallStep } from "@/lib/mcp/calls";
import { MAX_MCP_INPUT_ROUNDS } from "@/lib/mcp/limits";
import { callServerTool } from "./mcp-call";

/*
 * The loop around the steps, with steps and sleeps that end at once: that
 * it ends, whatever the server does.
 */

const steps = vi.hoisted(() => ({
  startCall: vi.fn(),
  resumeCall: vi.fn(),
  followTask: vi.fn(),
  stopCall: vi.fn(),
}));

vi.mock("@/lib/mcp/calls", () => steps);
vi.mock("workflow", () => ({
  createHook: () =>
    Object.assign(Promise.resolve(null), { dispose: () => undefined }),
  sleep: () => Promise.resolve(),
}));
vi.mock("./run-tool", () => ({
  runTool: (
    _name: string,
    _input: unknown,
    _id: string,
    work: (context: object) => Promise<CallStep>,
  ) => work({}),
}));

const over: CallStep = { kind: "done", output: { outcome: "unknown" } };
const call = () =>
  callServerTool({ server: "Notes", tool: "x" }, { toolCallId: "call-1" });

beforeEach(() => {
  vi.resetAllMocks();
  steps.startCall.mockResolvedValue({ kind: "task", waitMs: 2000 });
});

describe("following a call", () => {
  it("gives up on a task that keeps asking something new", async () => {
    steps.resumeCall.mockResolvedValue({ kind: "task", waitMs: 0, soon: true });
    steps.followTask.mockImplementation(
      (_context: object, { expired }: { expired: boolean }) =>
        Promise.resolve(expired ? over : { kind: "input" }),
    );
    expect(await call()).toEqual({ outcome: "unknown" });
    expect(steps.resumeCall).toHaveBeenCalledTimes(MAX_MCP_INPUT_ROUNDS + 1);
  });

  it("gives up on a task that is never done", async () => {
    steps.followTask.mockImplementation(
      (_context: object, { expired }: { expired: boolean }) =>
        Promise.resolve(expired ? over : { kind: "task", waitMs: 2000 }),
    );
    expect(await call()).toEqual({ outcome: "unknown" });
    expect(steps.followTask.mock.calls.length).toBeLessThan(60);
  });
});
