import { expect, test } from "@playwright/test";
import { createMember, freshSession } from "./helpers";

test("add an appointment, see it on home, then mark it done", async ({
  page,
}) => {
  const session = await freshSession(page, `e2e-appt-${Date.now()}`);
  const memberId = await createMember(session, "Appointment Patient");
  await page.goto(`/members/${memberId}`);

  const form = page.getByRole("form", { name: "Add appointment" });
  await form.getByLabel("Title").fill("Thyroid review");
  await form.getByLabel("Location").fill("City Clinic");
  await form.getByRole("button", { name: "Add appointment" }).click();

  const upcoming = page.getByRole("list", { name: "Upcoming appointments" });
  await expect(upcoming.getByText("Thyroid review")).toBeVisible();
  await expect(upcoming.getByText("City Clinic")).toBeVisible();

  // The household home card lists it with the member's name.
  await page.getByRole("link", { name: "Home", exact: true }).click();
  const card = page.getByRole("region", { name: "Upcoming appointments" });
  await expect(card.getByText("Thyroid review")).toBeVisible();
  await expect(card.getByText(/Appointment Patient/)).toBeVisible();

  // Completing it moves it to history.
  await page.goto(`/members/${memberId}`);
  await page
    .getByRole("button", { name: "Mark Thyroid review completed" })
    .click();
  await expect(page.getByText("No upcoming appointments.")).toBeVisible();
  await expect(page.getByText("Past & cancelled (1)")).toBeVisible();
});
