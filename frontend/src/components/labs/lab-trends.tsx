import {
  ArrowDownRight,
  ArrowUpRight,
  FlaskConical,
  Loader2,
  Minus,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import useSWR from "swr";
import { getLabTrends } from "../../lib/api/lab-trends";
import {
  formatLabValue,
  type TrendPoint,
  type TrendSeries,
} from "../../lib/types/lab-trend";
import { INPUT_CLASS, cn, errorMessage, formatDate, parseIsoDate } from "../../lib/utils";
import { LabTrendChart } from "./lab-trend-chart";

const FLAG_TEXT: Record<string, string> = {
  high: "text-danger",
  low: "text-warning-foreground",
};

function rangeText(point: TrendPoint, unit: string | null): string | null {
  const u = unit ? ` ${unit}` : "";
  if (point.ref_low != null && point.ref_high != null)
    return `${formatLabValue(point.ref_low)}–${formatLabValue(point.ref_high)}${u}`;
  if (point.ref_high != null) return `< ${formatLabValue(point.ref_high)}${u}`;
  if (point.ref_low != null) return `> ${formatLabValue(point.ref_low)}${u}`;
  return null;
}

const MONTH_YEAR = new Intl.DateTimeFormat(undefined, {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "↗ +0.7 since Jan 2026" — direction only, no judgement of good/bad. */
export function ChangeSince({ series }: { series: TrendSeries }) {
  if (series.change == null || !series.previous) return null;
  const Icon =
    series.change > 0
      ? ArrowUpRight
      : series.change < 0
        ? ArrowDownRight
        : Minus;
  return (
    <span className="flex items-center gap-0.5 whitespace-nowrap text-xs text-muted-foreground">
      <Icon className="size-3.5" aria-hidden />
      {series.change > 0 ? "+" : ""}
      {formatLabValue(series.change)} since{" "}
      {MONTH_YEAR.format(parseIsoDate(series.previous.date))}
    </span>
  );
}

/** Latest value with its flag colour and unit. */
export function LatestValue({ series }: { series: TrendSeries }) {
  const { latest } = series;
  return (
    <span className="flex items-baseline gap-1">
      <span
        className={cn(
          "text-lg font-semibold tabular-nums",
          FLAG_TEXT[latest.flag ?? ""],
        )}
      >
        {formatLabValue(latest.value)}
      </span>
      {series.unit && (
        <span className="text-xs text-muted-foreground">{series.unit}</span>
      )}
      {latest.flag && latest.flag !== "normal" && (
        <span
          className={cn(
            "ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium uppercase",
            latest.flag === "high"
              ? "bg-danger/10 text-danger"
              : "bg-warning/15 text-warning-foreground",
          )}
        >
          {latest.flag}
        </span>
      )}
    </span>
  );
}

/** Full chart plus a values table (the accessible, exact view). */
export function LabTrendDetail({
  series,
  memberId,
}: {
  series: TrendSeries;
  memberId: string;
}) {
  const range = rangeText(series.latest, series.unit);
  return (
    <div className="space-y-3">
      <LabTrendChart series={series} />
      {range && (
        <p className="text-xs text-muted-foreground">
          Shaded band: latest reference range {range}
        </p>
      )}
      <table className="w-full text-sm">
        <caption className="sr-only">{series.name} results</caption>
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-1 font-medium">Date</th>
            <th className="py-1 font-medium">Result</th>
            <th className="py-1 font-medium">Reference</th>
            <th className="py-1 font-medium">
              <span className="sr-only">Source</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {[...series.points].reverse().map((point) => (
            <tr key={point.lab_id}>
              <td className="py-1.5">{formatDate(point.date)}</td>
              <td
                className={cn(
                  "py-1.5 tabular-nums",
                  FLAG_TEXT[point.flag ?? ""],
                )}
              >
                {formatLabValue(point.value)}
                {series.unit ? ` ${series.unit}` : ""}
                {point.flag && point.flag !== "normal" && ` (${point.flag})`}
              </td>
              <td className="py-1.5 text-muted-foreground">
                {rangeText(point, series.unit) ?? "—"}
              </td>
              <td className="py-1.5 text-right">
                {point.record_id && (
                  <Link
                    to={`/members/${memberId}/records/${point.record_id}`}
                    className="text-xs text-primary hover:underline"
                  >
                    Report
                  </Link>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Grid of per-test cards; one expands into the full chart + values. */
export function LabTrendGrid({
  series,
  memberId,
}: {
  series: TrendSeries[];
  memberId: string;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const cardId = (s: TrendSeries) => `${s.key}|${s.unit ?? ""}`;
  const open = series.find((s) => cardId(s) === openKey);
  return (
    <div className="space-y-3">
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {series.map((s) => {
          const id = cardId(s);
          const active = id === openKey;
          return (
            <li key={id}>
              <button
                type="button"
                aria-expanded={active}
                onClick={() => setOpenKey(active ? null : id)}
                className={cn(
                  "flex w-full flex-col gap-1 rounded-xl border bg-card px-3 py-2.5 text-left shadow-sm transition-colors hover:border-primary/50",
                  active ? "border-primary/70 bg-primary/5" : "border-border",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{s.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {s.points.length} result{s.points.length !== 1 && "s"}
                  </span>
                </span>
                <span className="flex items-end justify-between gap-3">
                  <span className="min-w-0 space-y-0.5">
                    <LatestValue series={s} />
                    <ChangeSince series={s} />
                  </span>
                  {s.points.length > 1 && (
                    <LabTrendChart series={s} compact className="h-9 w-28" />
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {open && (
        <section
          aria-label={`${open.name} trend`}
          className="rounded-xl border border-border bg-card p-4 shadow-sm"
        >
          <h3 className="mb-2 text-sm font-semibold">
            {open.name}
            {open.unit && (
              <span className="font-normal text-muted-foreground">
                {" "}
                ({open.unit})
              </span>
            )}
          </h3>
          <LabTrendDetail series={open} memberId={memberId} />
        </section>
      )}
    </div>
  );
}

/** Trends tab: every test with numeric results, repeated tests first. */
export default function LabTrendsSection({ memberId }: { memberId: string }) {
  const { data, error, isLoading } = useSWR<TrendSeries[]>(
    ["lab-trends", memberId],
    () => getLabTrends(memberId),
  );
  const [query, setQuery] = useState("");
  const [showSingles, setShowSingles] = useState(false);

  const all = data ?? [];
  const q = query.trim().toLowerCase();
  const matching = all.filter((s) => !q || s.name.toLowerCase().includes(q));
  const repeated = matching.filter((s) => s.points.length > 1);
  const singles = matching.filter((s) => s.points.length === 1);
  const shown = showSingles || q ? [...repeated, ...singles] : repeated;

  return (
    <section aria-label="Lab trends" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <FlaskConical className="size-5 text-primary" aria-hidden />
          Lab trends
        </h2>
        {all.length > 0 && (
          <input
            type="search"
            aria-label="Filter lab tests"
            placeholder="Filter tests…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`${INPUT_CLASS} w-48`}
          />
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          Could not load lab trends. {errorMessage(error, "")}
        </p>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Loading lab trends…
        </div>
      ) : all.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
          No numeric lab results yet. Results added below appear here as trends.
        </p>
      ) : (
        <>
          {shown.length > 0 ? (
            <LabTrendGrid series={shown} memberId={memberId} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {q
                ? "No tests match that filter."
                : "No test has been measured more than once yet."}
            </p>
          )}
          {!q && singles.length > 0 && (
            <button
              type="button"
              onClick={() => setShowSingles((v) => !v)}
              className="text-xs font-medium text-primary hover:underline"
            >
              {showSingles
                ? "Hide tests with a single result"
                : `Show ${singles.length} test${singles.length !== 1 ? "s" : ""} with a single result`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
