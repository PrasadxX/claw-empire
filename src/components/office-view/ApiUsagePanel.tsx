import { useCallback, useEffect, useState } from "react";
import {
  getApiModelPricing,
  getApiUsage,
  saveApiModelPricing,
  type ApiModelPricing,
  type ApiUsageReport,
} from "../../api";

const RANGE_OPTIONS = [1, 7, 30] as const;
const POLL_MS = 30_000;

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatUsd(n: number | null): string {
  if (n == null) return "—";
  if (n > 0 && n < 0.01) return "<$0.01";
  return `$${n.toFixed(2)}`;
}

/**
 * Token consumption and estimated spend per employee, for every run the office makes:
 * CLI employees (Claude, Gemini, OpenCode) and API-key employees alike. Subscription runs
 * show "plan" because their per-run price is not real spend.
 */
export default function ApiUsagePanel() {
  const [days, setDays] = useState<(typeof RANGE_OPTIONS)[number]>(30);
  const [report, setReport] = useState<ApiUsageReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingPrices, setEditingPrices] = useState(false);
  const [pricing, setPricing] = useState<ApiModelPricing>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setReport(await getApiUsage(days));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [days]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const openPricing = async () => {
    try {
      const res = await getApiModelPricing();
      const next: ApiModelPricing = { ...res.pricing };
      // Pre-fill rows for every model seen in usage so the user only has to type numbers.
      for (const item of report?.items ?? []) {
        if (!next[item.model]) next[item.model] = { input: 0, output: 0 };
      }
      setPricing(next);
      setEditingPrices(true);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const savePricing = async () => {
    setSaving(true);
    try {
      // Drop rows left at zero so "unpriced" stays visible instead of showing a false $0.
      const cleaned = Object.fromEntries(
        Object.entries(pricing).filter(([, p]) => p.input > 0 || p.output > 0),
      ) as ApiModelPricing;
      await saveApiModelPricing(cleaned);
      setEditingPrices(false);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const items = report?.items ?? [];
  const totalIn = items.reduce((s, i) => s + i.input_tokens, 0);
  const totalOut = items.reduce((s, i) => s + i.output_tokens, 0);

  return (
    <div className="mt-4 px-2">
      <div className="rounded-2xl border border-slate-700/60 bg-slate-900/80 p-4 backdrop-blur-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300">
              $
            </span>
            Usage &amp; cost by employee
          </h3>
          <div className="flex items-center gap-2">
            {RANGE_OPTIONS.map((d) => (
              <button
                key={d}
                onClick={() => setDays(d)}
                className={`rounded-full px-2 py-0.5 text-[10px] ${
                  d === days ? "bg-emerald-500/25 text-emerald-200" : "bg-slate-800 text-slate-400 hover:text-slate-200"
                }`}
              >
                {d}d
              </button>
            ))}
            <button
              onClick={() => (editingPrices ? setEditingPrices(false) : void openPricing())}
              className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400 hover:text-slate-200"
            >
              {editingPrices ? "Close prices" : "Set prices"}
            </button>
          </div>
        </div>

        {error && <p className="mb-2 text-xs text-rose-300">{error}</p>}

        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-slate-800/60 p-2">
            <div className="text-[10px] text-slate-400">Input tokens</div>
            <div className="text-sm font-semibold text-slate-100">{formatTokens(totalIn)}</div>
          </div>
          <div className="rounded-lg bg-slate-800/60 p-2">
            <div className="text-[10px] text-slate-400">Output tokens</div>
            <div className="text-sm font-semibold text-slate-100">{formatTokens(totalOut)}</div>
          </div>
          <div className="rounded-lg bg-slate-800/60 p-2">
            <div className="text-[10px] text-slate-400">Est. cost</div>
            <div className="text-sm font-semibold text-emerald-300">{formatUsd(report?.total_cost_usd ?? 0)}</div>
          </div>
        </div>

        {report && report.unpriced_runs > 0 && (
          <p className="mb-2 text-[10px] text-amber-300/80">
            {report.unpriced_runs} run(s) have no price set and are excluded from the cost total.
          </p>
        )}

        {editingPrices ? (
          <div className="space-y-1">
            <p className="text-[10px] text-slate-400">
              USD per 1M tokens (input / output). OpenRouter reports cost itself.
            </p>
            {Object.entries(pricing).map(([model, p]) => (
              <div key={model} className="flex items-center gap-2 text-xs">
                <span className="min-w-0 flex-1 truncate text-slate-300" title={model}>
                  {model}
                </span>
                {(["input", "output"] as const).map((field) => (
                  <input
                    key={field}
                    type="number"
                    min={0}
                    step="0.01"
                    value={p[field]}
                    aria-label={`${model} ${field} price`}
                    onChange={(e) =>
                      setPricing((prev) => ({
                        ...prev,
                        [model]: { ...prev[model], [field]: Math.max(0, Number(e.target.value) || 0) },
                      }))
                    }
                    className="w-20 rounded bg-slate-800 px-1.5 py-0.5 text-right text-slate-100"
                  />
                ))}
              </div>
            ))}
            {Object.keys(pricing).length === 0 && (
              <p className="text-xs text-slate-500">No models used yet. Prices can be set after the first API run.</p>
            )}
            <button
              onClick={() => void savePricing()}
              disabled={saving}
              className="mt-2 rounded-lg bg-emerald-600/80 px-3 py-1 text-xs text-white hover:bg-emerald-600 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save prices"}
            </button>
          </div>
        ) : items.length === 0 ? (
          <p className="text-xs text-slate-500">No employee runs in this period.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] text-slate-400">
                <tr>
                  <th className="py-1 pr-2 font-normal">Employee</th>
                  <th className="py-1 pr-2 font-normal">Model</th>
                  <th className="py-1 pr-2 text-right font-normal">Runs</th>
                  <th className="py-1 pr-2 text-right font-normal">Tokens</th>
                  <th className="py-1 text-right font-normal">Cost</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={`${item.agent_id}-${item.provider_type}-${item.model}`}
                    className="border-t border-slate-800"
                  >
                    <td className="py-1 pr-2 text-slate-200">{item.agent_name ?? "—"}</td>
                    <td className="py-1 pr-2 text-slate-400">
                      <span className="text-slate-500">{item.provider_type}/</span>
                      {item.model}
                    </td>
                    <td className="py-1 pr-2 text-right tabular-nums text-slate-300">{item.runs}</td>
                    <td className="py-1 pr-2 text-right tabular-nums text-slate-300">
                      {formatTokens(item.input_tokens + item.output_tokens)}
                    </td>
                    <td className="py-1 text-right tabular-nums text-emerald-300">
                      {item.billing === "subscription" ? (
                        <span className="text-slate-500">plan</span>
                      ) : (
                        formatUsd(item.estimated_cost_usd)
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
