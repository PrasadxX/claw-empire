import { describe, expect, it } from "vitest";
import { createStreamTools, type StreamUsage } from "./stream-tools.ts";

function sseBody(events: unknown[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const text = events.map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join("");
  return new ReadableStream({
    start(controller) {
      controller.enqueue(enc.encode(text));
      controller.close();
    },
  });
}

function makeTools() {
  return createStreamTools({
    db: { prepare: () => ({ get: () => undefined }) },
    broadcast: () => {},
    normalizeStreamChunk: (raw) => String(raw),
    createSubtaskFromCli: () => {},
    completeSubtaskFromCli: () => {},
  });
}

describe("stream-tools usage reporting", () => {
  it("reports OpenAI-compatible usage from the final chunk", async () => {
    const tools = makeTools();
    const out: string[] = [];
    const usage: StreamUsage[] = [];
    await tools.parseSSEStream(
      sseBody([
        { choices: [{ delta: { content: "Hello" } }] },
        { choices: [], usage: { prompt_tokens: 12, completion_tokens: 3, cost: 0.0004 } },
        "[DONE]",
      ]),
      new AbortController().signal,
      (t) => (out.push(t), true),
      undefined,
      (u) => usage.push(u),
    );
    expect(out.join("")).toBe("Hello");
    expect(usage).toEqual([{ input: 12, output: 3, costUsd: 0.0004 }]);
  });

  it("reports Gemini usageMetadata as cumulative totals", async () => {
    const tools = makeTools();
    const usage: StreamUsage[] = [];
    await tools.parseGeminiSSEStream(
      sseBody([
        {
          candidates: [{ content: { parts: [{ text: "a" }] } }],
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1 },
        },
        {
          candidates: [{ content: { parts: [{ text: "b" }] } }],
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 4, thoughtsTokenCount: 2 },
        },
      ]),
      new AbortController().signal,
      () => true,
      undefined,
      (u) => usage.push(u),
    );
    expect(usage.at(-1)).toEqual({ input: 5, output: 6, cumulative: true });
  });

  it("still works without a usage callback", async () => {
    const tools = makeTools();
    const out: string[] = [];
    await tools.parseSSEStream(
      sseBody([{ choices: [{ delta: { content: "x" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }]),
      new AbortController().signal,
      (t) => (out.push(t), true),
    );
    expect(out).toEqual(["x"]);
  });
});
