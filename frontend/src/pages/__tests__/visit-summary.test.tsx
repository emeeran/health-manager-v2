import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import VisitSummary from "../visit-summary";
import { jsonResponse, point, series } from "../../test/lab-fixtures";

const MEMBER = {
  id: "m1",
  name: "Asha Rao",
  relationship: "self",
  birth_date: "1980-02-03",
  sex: "female",
  blood_group: "B+",
  emergency_contact_name: "Ravi Rao",
  emergency_contact_phone: "555-0100",
};

const FUTURE = new Date(Date.now() + 7 * 86_400_000).toISOString();

const FULL: Record<string, unknown> = {
  "/members/m1": MEMBER,
  "/members/m1/emergency": {
    member: MEMBER,
    allergies: [
      { substance: "Penicillin", severity: "severe", reaction: "Hives" },
    ],
    conditions: [{ name: "Type 2 diabetes", status: "chronic" }],
    active_medications: [],
    providers: [],
  },
  "/members/m1/medications": [
    {
      id: "md1",
      medicine: "Metformin",
      dosage: "500 mg",
      timing: "after breakfast",
      status: "active",
    },
  ],
  "/members/m1/labs/trends": [
    series("hba1c", "HbA1c", "%", [point("2026-01-10", 7.8, { flag: "high" })]),
    series("hb", "Haemoglobin", "g/dL", [
      point("2026-02-10", 13.5, { flag: "normal" }),
    ]),
  ],
  "/members/m1/appointments": [
    {
      id: "a1",
      title: "Endocrinology review",
      scheduled_at: FUTURE,
      status: "scheduled",
      provider_name: "Dr Rao",
      location: null,
    },
    {
      id: "a2",
      title: "Cancelled thing",
      scheduled_at: FUTURE,
      status: "cancelled",
      provider_name: null,
      location: null,
    },
  ],
};

const EMPTY: Record<string, unknown> = {
  ...FULL,
  "/members/m1/emergency": {
    member: MEMBER,
    allergies: [],
    conditions: [],
    active_medications: [],
    providers: [],
  },
  "/members/m1/medications": [],
  "/members/m1/labs/trends": [],
  "/members/m1/appointments": [],
};

function renderPage(data: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), "http://x").pathname.replace(
        "/api/v1",
        "",
      );
      return path in data
        ? jsonResponse(data[path])
        : jsonResponse({ detail: "nf" }, 404);
    }),
  );
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={["/members/m1/visit-summary"]}>
        <Routes>
          <Route
            path="/members/:memberId/visit-summary"
            element={<VisitSummary />}
          />
        </Routes>
      </MemoryRouter>
    </SWRConfig>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("VisitSummary", () => {
  it("renders every section from API data", async () => {
    renderPage(FULL);
    expect(
      await screen.findByRole("heading", { name: "Asha Rao" }),
    ).toBeInTheDocument();
    expect(screen.getByText("B+")).toBeInTheDocument();
    expect(screen.getByText(/Ravi Rao, 555-0100/)).toBeInTheDocument();
    expect(
      within(
        screen.getByRole("region", { name: "Active conditions" }),
      ).getByText(/Type 2 diabetes/),
    ).toBeInTheDocument();
    const meds = screen.getByRole("region", { name: "Active medications" });
    expect(within(meds).getByText("Metformin")).toBeInTheDocument();
    expect(within(meds).getByText(/after breakfast/)).toBeInTheDocument();
    expect(screen.getByText("Penicillin")).toBeInTheDocument();
    expect(screen.getByText(/Hives/)).toBeInTheDocument();
    const appts = screen.getByRole("region", { name: "Upcoming appointments" });
    expect(within(appts).getByText("Endocrinology review")).toBeInTheDocument();
    expect(within(appts).queryByText("Cancelled thing")).toBeNull();
  });

  it("flags out-of-range labs and marks in-range ones", async () => {
    renderPage(FULL);
    const labs = await screen.findByRole("region", {
      name: "Recent lab results",
    });
    expect(within(labs).getByText("HIGH (out of range)")).toBeInTheDocument();
    expect(within(labs).getByText("In range")).toBeInTheDocument();
    expect(
      within(labs).getByText("g/dL", { exact: false }),
    ).toBeInTheDocument();
  });

  it("shows 'None recorded' for empty sections", async () => {
    renderPage(EMPTY);
    await screen.findByRole("heading", { name: "Asha Rao" });
    for (const name of [
      "Active conditions",
      "Active medications",
      "Allergies",
      "Recent lab results",
      "Upcoming appointments",
    ]) {
      expect(
        within(screen.getByRole("region", { name })).getByText("None recorded"),
      ).toBeInTheDocument();
    }
  });
});
