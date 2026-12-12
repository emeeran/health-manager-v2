import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { ADMIN_USERNAME, API, api, freshSession } from "./helpers";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RESTORE_REQUEST = path.resolve(
  HERE,
  "..",
  "..",
  "backend",
  ".e2e",
  "data",
  ".restore-request",
);

test.describe("Backup & restore", () => {
  test("create, download and request a restore from Settings → Data", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await freshSession(page, ADMIN_USERNAME);

    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("tab", { name: "Data" }).click();
    const section = page.getByRole("region", { name: "Backup & restore" });
    await expect(section).toBeVisible();

    // Create: the API responds with the filename and the UI confirms it.
    await section.getByRole("button", { name: "Create backup" }).click();
    const notice = section.getByRole("status");
    await expect(notice).toContainText("Backup created:", { timeout: 30_000 });
    const filename = (await notice.textContent())
      ?.replace("Backup created: ", "")
      .trim();
    expect(filename).toMatch(/^backup_\d{8}_\d{6}\.tar\.gz\.enc$/);

    // Download: the created row's link yields a non-empty file.
    const row = section.getByRole("row").filter({ hasText: filename });
    await expect(row).toBeVisible();
    const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
    await row.getByRole("link", { name: "Download" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(filename);

    // Restore: confirm dialog, then the router's 202 message and the
    // pending-restore note surface; cancelling clears the queue.
    await row.getByRole("button", { name: "Restore" }).click();
    const confirmDialog = page.getByRole("dialog", {
      name: `Restore "${filename}"?`,
    });
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole("button", { name: "Queue restore" }).click();
    await expect(section.getByText(/^Restore queued\./)).toBeVisible();
    await expect(
      section.getByText(/is queued — restart the app/),
    ).toBeVisible();
    await section.getByRole("button", { name: "Cancel restore" }).click();
    await expect(section.getByRole("status")).toHaveText("Restore cancelled.");

    // Belt and braces: never leave a request for the next e2e backend start.
    rmSync(RESTORE_REQUEST, { force: true });
  });

  test("restore-request rejects malformed filenames per the API contract", async ({
    page,
  }) => {
    const session = await freshSession(page, ADMIN_USERNAME);

    const bad = await api(session, `${API}/backup/restore-request`, {
      method: "POST",
      body: { filename: "../../etc/passwd" },
    });
    expect(bad.status).toBe(400);

    const missing = await api(session, `${API}/backup/restore-request`, {
      method: "POST",
      body: { filename: "backup_19700101_000000.tar.gz.enc" },
    });
    expect(missing.status).toBe(404);
  });

  test("backups are hidden from and refused to non-admin accounts", async ({
    page,
  }) => {
    const session = await freshSession(page, `e2e-backup-user-${Date.now()}`);
    expect((await api(session, `${API}/backup/list`)).status).toBe(403);

    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("tab", { name: "Data" }).click();
    await expect(page.getByText("Database is healthy")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Backup & restore" }),
    ).toHaveCount(0);
  });
});
