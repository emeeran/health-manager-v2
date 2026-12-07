import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import LabTrendsSection from "../lab-trends";
import { jsonResponse, point, series } from "../../../test/lab-fixtures";

const HBA1C = series("hba1c", "HbA1c", "%", [
  point("2026-01-10", 7.8, { flag: "high", ref_low: 4, ref_high: 5.6 }),
  point("2026-06-10", 7.1, {
    flag: "high",
    ref_low: 4,
    ref_high: 5.6,
    record_id: "r1",
  }),
]);
const FERRITIN = series("ferritin", "Ferritin", "ng/mL", [
  point("2025-11-15", 8, { flag: "low" }),
]);

function renderSection() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => jsonResponse([HBA1C, FERRITIN])),
  );
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <MemoryRouter>
        <LabTrendsSection memberId="m1" />
      </MemoryRouter>
    </SWRConfig>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("LabTrendsSection", () => {
  it("shows repeated tests with latest value, flag and change", async () => {
    renderSection();
    const card = await screen.findByRole("button", { name: /HbA1c/ });
    expect(within(card).getByText("7.1")).toBeInTheDocument();
    expect(within(card).getByText("high")).toBeInTheDocument();
    expect(within(card).getByText(/-0\.7 since/)).toBeInTheDocument();
    expect(
      within(card).getByRole("img", { name: /HbA1c: 2 results/ }),
    ).toBeInTheDocument();
    // Single-result tests are tucked away until asked for.
    expect(screen.queryByRole("button", { name: /Ferritin/ })).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: /Show 1 test with a single result/ }),
    );
    expect(screen.getByRole("button", { name: /Ferritin/ })).toBeVisible();
  });

  it("expands a card into the chart and a values table", async () => {
    renderSection();
    await userEvent.click(await screen.findByRole("button", { name: /HbA1c/ }));
    const detail = screen.getByRole("region", { name: "HbA1c trend" });
    const rows = within(detail).getAllByRole("row");
    expect(rows).toHaveLength(3); // header + 2 results, newest first
    expect(rows[1]).toHaveTextContent("7.1 % (high)");
    expect(rows[1]).toHaveTextContent("4–5.6 %");
    expect(
      within(rows[1]).getByRole("link", { name: "Report" }),
    ).toHaveAttribute("href", "/members/m1/records/r1");
    expect(
      within(detail).getByText(/latest reference range 4–5.6 %/),
    ).toBeInTheDocument();
  });

  it("filters by name, including single-result tests", async () => {
    renderSection();
    await screen.findByRole("button", { name: /HbA1c/ });
    await userEvent.type(screen.getByLabelText("Filter lab tests"), "ferr");
    expect(screen.getByRole("button", { name: /Ferritin/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /HbA1c/ })).toBeNull();
  });
});
