/**
 * Extracts token usage (and cost, where the CLI reports a real one) from the JSON event
 * streams of agent CLIs, so CLI-backed employees appear in usage reports alongside
 * API-key employees.
 *
 *  - claude  (--output-format=stream-json): final {"type":"result","usage":{...},"total_cost_usd":n}
 *            Claude runs on a subscription, so total_cost_usd is a notional API price and is NOT recorded as spend.
 *  - gemini  (--output-format=stream-json): final {"type":"result","stats":{input_tokens,output_tokens,total_tokens}}
 *  - opencode (--format json): one {"type":"step_finish","part":{"tokens":{...},"cost":n}} per step; summed.
 */

export type CliRunUsage = {
  input: number;
  output: number;
  /** Real spend in USD reported by the tool, or null when unknown / subscription-covered. */
  costUsd: number | null;
};

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function createCliUsageAccumulator(provider: string) {
  let buffer = "";
  let input = 0;
  let output = 0;
  let cost = 0;
  let sawCost = false;
  let sawUsage = false;

  function handleEvent(e: any): void {
    if (!e || typeof e !== "object") return;
    if (provider === "claude" && e.type === "result" && e.usage) {
      const u = e.usage;
      input = num(u.input_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens);
      output = num(u.output_tokens);
      sawUsage = true;
      return;
    }
    if (provider === "gemini" && e.type === "result" && e.stats) {
      const s = e.stats;
      input = num(s.input_tokens);
      output = num(s.output_tokens) || Math.max(0, num(s.total_tokens) - num(s.input_tokens));
      sawUsage = true;
      return;
    }
    if (provider === "opencode" && e.type === "step_finish" && e.part?.tokens) {
      const t = e.part.tokens;
      input += num(t.input) + num(t.cache?.read) + num(t.cache?.write);
      output += num(t.output) + num(t.reasoning);
      if (typeof e.part.cost === "number") {
        cost += e.part.cost;
        sawCost = true;
      }
      sawUsage = true;
    }
  }

  function processLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) return;
    try {
      handleEvent(JSON.parse(trimmed));
    } catch {
      /* not a complete JSON event */
    }
  }

  return {
    feed(text: string): void {
      buffer += text;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) processLine(line);
      // Guard against unbounded growth if a CLI never emits a newline.
      if (buffer.length > 2_000_000) buffer = "";
    },
    finish(): CliRunUsage | null {
      if (buffer) processLine(buffer);
      buffer = "";
      if (!sawUsage || (!input && !output)) return null;
      return { input, output, costUsd: sawCost ? cost : null };
    },
  };
}
