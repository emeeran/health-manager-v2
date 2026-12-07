import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import ConditionDetail from "../condition-detail";
import type { ConditionOverview } from "../../lib/types/lab-trend";
import { jsonResponse, point, series } from "../../test/lab-fixtures";

const OVERVIEW: ConditionOverview = {
  condition: {
    id: "c1",
    member_id: "m1",
    name: "Type 2 diabetes",
    icd10_code: "E11.9",
    status: "chronic",
    onset_date: "2020-03-01",
    resolution_date: null,
    notes: null,
    created_at: "2026-01-01T00:00:00Z",
    record_count: 1,
    medication_count: 2,
    tracked_labs: ["hba1c", "glucose_fasting"],
    tracked_labs_custom: false,
  },
  records: [
    {
      id: "r1",
      record_type: "doctor_visit",
      record_date: "2026-06-11",
      doctor_name: "Dr Rao",
      diagnosis: "T2DM, improving",
    },
  ],
  medications: [
    {
      id: "md1",
      medicine: "Metformin",
      dosage: "500 mg",
      timing: "after breakfast",
      status: "active",
      start_date: "2020-03-01",
      end_date: null,
    },
    {
      id: "md2",
      medicine: "Glimepiride",
      dosage: "1 mg",
      timing: null,
      status: "stopped",
      start_date: "2021-01-01",
      end_date: "2022-01-01",
    },
  ],
  tracked_labs: [
    { key: "hba1c", name: "HbA1c", has_data: true },
    { key: "glucose_fasting", name: "Fasting glucose", has_data: false },
  ],
  lab_trends: [
    series("hba1c", "HbA1c", "%", [
      point("2026-01-10", 7.8, { flag: "high" }),
      point("2026-06-10", 7.1, { flag: "high" }),
    ]),
  ],
  available_labs: [
    { key: "hba1c", name: "HbA1c", has_data: true },
    { key: "hemoglobin", name: "Haemoglobin", has_data: true },
  ],
  upcoming_appointments: [],
};

function renderPage(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("fetch", fetchMock);
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <MemoryRouter initialEntries={["/members/m1/conditions/c1"]}>
        <Routes>
          <Route
            path="/members/:memberId/conditions/:conditionId"
            element={<ConditionDetail />}
          />
        </Routes>
      </MemoryRouter>
    </SWRConfig>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("ConditionDetail", () => {
  it("brings trends, medications, visits and appointments together", async () => {
    renderPage(vi.fn(async () => jsonResponse(OVERVIEW)));

    expect(
      await screen.findByRole("heading", { name: /Type 2 diabetes/ }),
    ).toBeInTheDocument();
    const tests = screen.getByRole("region", { name: "Tracked tests" });
    expect(within(tests).getByText("(suggested)")).toBeInTheDocument();
    expect(
      within(tests).getByRole("button", { name: /HbA1c/ }),
    ).toBeInTheDocument();
    expect(
      within(tests).getByText("No results yet: Fasting glucose"),
    ).toBeInTheDocument();

    const meds = screen.getByRole("region", { name: "Medications" });
    expect(within(meds).getByText("Metformin")).toBeVisible();
    expect(within(meds).getByText("Stopped or completed (1)")).toBeVisible();

    const visits = screen.getByRole("region", { name: "Visits and records" });
    expect(
      within(visits).getByRole("link", { name: /Visit to Doctor/ }),
    ).toHaveAttribute("href", "/members/m1/records/r1");

    expect(screen.getByText("Nothing scheduled.")).toBeInTheDocument();
  });

  it("saves a custom choice of tracked tests", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === "PATCH"
          ? jsonResponse(OVERVIEW.condition)
          : jsonResponse(OVERVIEW),
    );
    renderPage(fetchMock);

    await userEvent.click(
      await screen.findByRole("button", { name: "Choose tests" }),
    );
    await userEvent.click(screen.getByRole("checkbox", { name: /Fasting/ }));
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Haemoglobin" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(
        ([, init]) => (init as RequestInit | undefined)?.method === "PATCH",
      );
      expect(patch).toBeDefined();
      expect(String(patch![0])).toContain("/members/m1/conditions/c1");
      expect(JSON.parse(String((patch![1] as RequestInit).body))).toEqual({
        tracked_labs: ["hba1c", "hemoglobin"],
      });
    });
  });
});
