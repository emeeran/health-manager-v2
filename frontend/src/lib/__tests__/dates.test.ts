import { describe, expect, it } from "vitest";
import { formatDate, formatYearMonthDay, parseIsoDate } from "../utils";

// West of UTC, `new Date("2026-01-05")` lands on 4 Jan local time. Force such
// a zone (Node honours runtime TZ changes; vitest isolates files) so this
// test catches the regression even on a UTC CI runner.
process.env.TZ = "America/Sao_Paulo";

describe("parseIsoDate", () => {
  it("treats YYYY-MM-DD as a local calendar day", () => {
    const d = parseIsoDate("2026-01-05");
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 0, 5]);
    expect(d.getHours()).toBe(0);
  });

  it("parses datetimes with a time part unchanged", () => {
    const iso = "2026-01-05T10:30:00Z";
    expect(parseIsoDate(iso).getTime()).toBe(new Date(iso).getTime());
  });

  it("returns an Invalid Date for junk", () => {
    expect(Number.isNaN(parseIsoDate("not-a-date").getTime())).toBe(true);
  });
});

describe("date formatters", () => {
  it("keep the calendar day for date-only values", () => {
    expect(formatDate("2026-01-05")).toMatch(/05/);
    expect(formatYearMonthDay("2026-01-05")).toMatch(/\b5\b/);
  });

  it("fall back to the raw input when unparseable", () => {
    expect(formatDate("garbage")).toBe("garbage");
    expect(formatDate(null)).toBe("—");
  });
});
