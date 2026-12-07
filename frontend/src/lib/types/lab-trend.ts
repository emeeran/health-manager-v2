import type { Appointment } from "./appointment";
import type { ConditionEpisode } from "./condition";

export interface TrendPoint {
  /** ISO date, `YYYY-MM-DD`. */
  date: string;
  value: number;
  flag: "low" | "normal" | "high" | null;
  ref_low: number | null;
  ref_high: number | null;
  lab_id: string;
  record_id: string | null;
}

/** One lab test over time; `key` is stable across name variants. */
export interface TrendSeries {
  key: string;
  name: string;
  unit: string | null;
  points: TrendPoint[];
  latest: TrendPoint;
  previous: TrendPoint | null;
  change: number | null;
}

export interface TrackedLab {
  key: string;
  name: string;
  has_data: boolean;
}

export interface ConditionOverview {
  condition: ConditionEpisode;
  records: {
    id: string;
    record_type: string;
    record_date: string;
    doctor_name: string | null;
    diagnosis: string | null;
  }[];
  medications: {
    id: string;
    medicine: string;
    dosage: string | null;
    timing: string | null;
    status: string;
    start_date: string | null;
    end_date: string | null;
  }[];
  tracked_labs: TrackedLab[];
  lab_trends: TrendSeries[];
  available_labs: TrackedLab[];
  upcoming_appointments: Appointment[];
}

/** Compact number formatting for lab values (≤ 3 significant decimals). */
export function formatLabValue(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : abs >= 1 ? 2 : 3;
  return Number(value.toFixed(digits)).toLocaleString(undefined, {
    maximumFractionDigits: digits,
  });
}
