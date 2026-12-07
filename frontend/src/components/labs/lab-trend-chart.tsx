import type { TrendSeries } from "../../lib/types/lab-trend";
import { formatLabValue } from "../../lib/types/lab-trend";
import { cn, formatDate } from "../../lib/utils";

const FLAG_FILL: Record<string, string> = {
  high: "fill-danger",
  low: "fill-warning",
};

function describe(series: TrendSeries): string {
  const unit = series.unit ? ` ${series.unit}` : "";
  const first = series.points[0];
  const last = series.latest;
  if (series.points.length === 1) {
    return `${series.name}: ${formatLabValue(last.value)}${unit} on ${last.date}`;
  }
  return (
    `${series.name}: ${series.points.length} results from ${first.date} to ${last.date}, ` +
    `latest ${formatLabValue(last.value)}${unit}` +
    (last.flag && last.flag !== "normal" ? ` (${last.flag})` : "")
  );
}

/**
 * Dependency-free SVG line chart: time on x (spaced by real dates), value
 * on y, the latest reference range as a shaded band, out-of-range points
 * coloured. `compact` renders a sparkline without labels.
 */
export function LabTrendChart({
  series,
  compact = false,
  className,
}: {
  series: TrendSeries;
  compact?: boolean;
  className?: string;
}) {
  const width = compact ? 120 : 640;
  const height = compact ? 36 : 200;
  const pad = compact
    ? { top: 4, right: 4, bottom: 4, left: 4 }
    : { top: 12, right: 16, bottom: 28, left: 48 };
  const points = series.points;
  const times = points.map((p) => new Date(p.date).getTime());
  const band = {
    low: series.latest.ref_low,
    high: series.latest.ref_high,
  };

  const values = points.map((p) => p.value);
  const domain = [...values];
  if (band.low != null) domain.push(band.low);
  if (band.high != null) domain.push(band.high);
  const lo = Math.min(...domain);
  const hi = Math.max(...domain);
  let yMin = lo;
  let yMax = hi;
  if (yMin === yMax) {
    yMin -= Math.abs(yMin) * 0.1 || 1;
    yMax += Math.abs(yMax) * 0.1 || 1;
  }
  const margin = (yMax - yMin) * 0.08;
  // Pad the range, but never below zero for all-positive measurements.
  yMin = domain.every((v) => v >= 0)
    ? Math.max(0, yMin - margin)
    : yMin - margin;
  yMax += margin;

  const tMin = Math.min(...times);
  const tMax = Math.max(...times);
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const x = (t: number) =>
    pad.left +
    (tMax === tMin ? innerW / 2 : ((t - tMin) / (tMax - tMin)) * innerW);
  const y = (v: number) =>
    pad.top + innerH - ((v - yMin) / (yMax - yMin)) * innerH;

  const path = points
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${x(times[i]).toFixed(1)},${y(p.value).toFixed(1)}`,
    )
    .join(" ");
  const bandTop = band.high != null ? y(band.high) : pad.top;
  const bandBottom = band.low != null ? y(band.low) : pad.top + innerH;
  const hasBand = band.low != null || band.high != null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={describe(series)}
      className={cn("w-full overflow-visible", className)}
      preserveAspectRatio={compact ? "none" : "xMidYMid meet"}
    >
      {hasBand && (
        <rect
          x={pad.left}
          width={innerW}
          y={Math.min(bandTop, bandBottom)}
          height={Math.abs(bandBottom - bandTop)}
          className="fill-primary/10"
        />
      )}
      {!compact && (
        <g className="fill-muted-foreground text-[11px]">
          <text x={pad.left - 6} y={y(hi) + 4} textAnchor="end">
            {formatLabValue(hi)}
          </text>
          {lo !== hi && (
            <text x={pad.left - 6} y={y(lo) + 4} textAnchor="end">
              {formatLabValue(lo)}
            </text>
          )}
          <text x={pad.left} y={height - 8}>
            {formatDate(points[0].date)}
          </text>
          {points.length > 1 && (
            <text x={width - pad.right} y={height - 8} textAnchor="end">
              {formatDate(series.latest.date)}
            </text>
          )}
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={pad.top + innerH}
            y2={pad.top + innerH}
            className="stroke-border"
          />
        </g>
      )}
      {points.length > 1 && (
        <path
          d={path}
          fill="none"
          strokeWidth={compact ? 1.5 : 2}
          strokeLinejoin="round"
          className="stroke-primary"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {points.map((p, i) => (
        <circle
          key={p.lab_id}
          cx={x(times[i])}
          cy={y(p.value)}
          r={compact ? (i === points.length - 1 ? 2.5 : 0) : 4}
          className={FLAG_FILL[p.flag ?? ""] ?? "fill-primary"}
        >
          {!compact && (
            <title>
              {`${formatDate(p.date)}: ${formatLabValue(p.value)}${series.unit ? ` ${series.unit}` : ""}`}
            </title>
          )}
        </circle>
      ))}
    </svg>
  );
}
