import { describe, expect, it } from "vitest";
import { createCliUsageAccumulator } from "./cli-usage-recorder.ts";

describe("createCliUsageAccumulator", () => {
  it("reads Claude result usage and does not treat subscription price as spend", () => {
    const acc = createCliUsageAccumulator("claude");
    acc.feed('{"type":"assistant"}\n{"type":"result","total_cost_usd":0.0022,"usage":{"input_tokens":2,');
    acc.feed('"cache_creation_input_tokens":100,"cache_read_input_tokens":50,"output_tokens":4}}\n');
    expect(acc.finish()).toEqual({ input: 152, output: 4, costUsd: null });
  });

  it("reads Gemini stats and derives output from total when missing", () => {
    const acc = createCliUsageAccumulator("gemini");
    acc.feed(
      '{"type":"result","status":"success","stats":{"total_tokens":14041,"input_tokens":14012,"output_tokens":0}}',
    );
    expect(acc.finish()).toEqual({ input: 14012, output: 29, costUsd: null });
  });

  it("sums OpenCode step_finish tokens and cost", () => {
    const acc = createCliUsageAccumulator("opencode");
    acc.feed(
      '{"type":"step_finish","part":{"tokens":{"input":100,"output":5,"reasoning":1,"cache":{"read":10,"write":0}},"cost":0.001}}\n',
    );
    acc.feed(
      '{"type":"step_finish","part":{"tokens":{"input":200,"output":7,"reasoning":0,"cache":{"read":0,"write":0}},"cost":0.002}}\n',
    );
    const u = acc.finish();
    expect(u?.input).toBe(310);
    expect(u?.output).toBe(13);
    expect(u?.costUsd).toBeCloseTo(0.003);
  });

  it("returns null when no usage was reported", () => {
    const acc = createCliUsageAccumulator("opencode");
    acc.feed("plain text output\n");
    expect(acc.finish()).toBeNull();
  });
});
