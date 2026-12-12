import { expect, test } from "@playwright/test";
import { createMember, freshSession } from "./helpers";

test("deleting a member asks for confirmation and removes them", async ({
  page,
}) => {
  const session = await freshSession(page, `e2e-del-${Date.now()}`);
  const name = `Doomed Person ${Date.now() % 100000}`;
  await createMember(session, name);

  await page.goto("/members");
  const row = page.getByRole("link", { name: new RegExp(name) });
  await expect(row).toBeVisible();

  // Cancelling the confirm dialog keeps the member.
  await page.getByRole("button", { name: `Delete ${name}` }).click();
  const confirm = page.getByRole("dialog", { name: `Remove ${name}?` });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  await expect(row).toBeVisible();

  // Confirming deletes the member; the list revalidates without them.
  await page.getByRole("button", { name: `Delete ${name}` }).click();
  await confirm.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(
    0,
    { timeout: 10_000 },
  );

  // And the API agrees they are gone.
  await page.reload();
  await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(
    0,
  );
});
