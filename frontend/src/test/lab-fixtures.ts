import type { TrendPoint, TrendSeries } from "../lib/types/lab-trend";

export function point(
  date: string,
  value: number,
  extra: Partial<TrendPoint> = {},
): TrendPoint {
  return {
    date,
    value,
    flag: null,
    ref_low: null,
    ref_high: null,
    lab_id: `${date}-${value}`,
    record_id: null,
    ...extra,
  };
}

export function series(
  key: string,
  name: string,
  unit: string | null,
  points: TrendPoint[],
): TrendSeries {
  const latest = points[points.length - 1];
  const previous = points.length > 1 ? points[points.length - 2] : null;
  return {
    key,
    name,
    unit,
    points,
    latest,
    previous,
    change: previous ? latest.value - previous.value : null,
  };
}

export function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}
