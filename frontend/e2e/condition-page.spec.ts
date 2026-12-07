import { expect, test } from "@playwright/test";
import { API, api, createMember, freshSession } from "./helpers";

test("condition page shows tracked lab trends, meds and visits", async ({
  page,
}) => {
  const session = await freshSession(page, `e2e-cond-${Date.now()}`);
  const memberId = await createMember(session, "Condition Patient");
  const base = `${API}/members/${memberId}`;

  // Two HbA1c results under different names, plus an unrelated test.
  for (const body of [
    {
      test_name: "HbA1c",
      value_num: 7.8,
      units: "%",
      record_date: "2026-01-10",
    },
    {
      test_name: "Glycated Hemoglobin",
      result: "7.1%",
      ref_value: "4.0 - 5.6%",
      record_date: "2026-06-10",
    },
    {
      test_name: "Hemoglobin",
      value_num: 12.9,
      units: "g/dL",
      record_date: "2026-06-10",
    },
  ]) {
    expect(
      (await api(session, `${base}/labs`, { method: "POST", body })).status,
    ).toBe(201);
  }
  const condition = await api<{ id: string }>(session, `${base}/conditions`, {
    method: "POST",
    body: { name: "Type 2 diabetes", status: "chronic" },
  });
  const med = await api<{ id: string }>(session, `${base}/medications`, {
    method: "POST",
    body: { medicine: "Metformin", dosage: "500 mg" },
  });
  await api(
    session,
    `${base}/conditions/${condition.body.id}/medications/${med.body.id}`,
    {
      method: "POST",
    },
  );

  // Trends tab: both HbA1c rows form one series.
  await page.goto(`/members/${memberId}?tab=trends`);
  const trends = page.getByRole("region", { name: "Lab trends" });
  const card = trends.getByRole("button", { name: /HbA1c/ });
  await expect(card).toContainText("2 results");
  await expect(card).toContainText("7.1");
  await card.click();
  await expect(
    page.getByRole("region", { name: "HbA1c trend" }).getByRole("row"),
  ).toHaveCount(3);

  // Conditions tab → Open → the condition page.
  await page.getByRole("tab", { name: "Conditions" }).click();
  await page.getByRole("link", { name: "Open Type 2 diabetes" }).click();
  await expect(page).toHaveURL(new RegExp(`/conditions/${condition.body.id}$`));
  await expect(
    page.getByRole("heading", { name: /Type 2 diabetes/ }),
  ).toBeVisible();
  const tracked = page.getByRole("region", { name: "Tracked tests" });
  await expect(tracked.getByRole("button", { name: /HbA1c/ })).toBeVisible();
  await expect(
    tracked.getByText(/No results yet: .*Fasting glucose/),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Medications" }).getByText("Metformin"),
  ).toBeVisible();

  // Track haemoglobin too.
  await tracked.getByRole("button", { name: "Choose tests" }).click();
  await tracked.getByRole("checkbox", { name: "Haemoglobin" }).check();
  await tracked.getByRole("button", { name: "Save" }).click();
  await expect(
    tracked.getByRole("button", { name: /Haemoglobin/ }),
  ).toBeVisible();
  await expect(tracked.getByText("(suggested)")).toHaveCount(0);
});
