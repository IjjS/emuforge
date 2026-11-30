import createWrapper from "@cloudscape-design/components/test-utils/selectors";

import { expect, test } from "./support";
import { ACTION } from "./support/frame";
import {
  versionFixture,
} from "./services/s3/object-versions";
import { s3Direct } from "./services/s3/s3";
import {
  expectBucketPage,
  openBucketPage,
  readSection,
  sectionButton,
  VERSIONING,
} from "./services/s3/s3-bucket-page";

test("studio.s3-edit-bucket-versioning", async ({ ctx, page }) => {
  const f = await versionFixture(ctx, "settings500");
  const status = async () =>
    (await readSection(page, VERSIONING, [VERSIONING]))?.fields[VERSIONING];
  await openBucketPage(page, f.bucket);
  await expect.poll(status, ACTION).toBe("Disabled");
  for (const mode of ["Enabled", "Suspended"] as const) {
    await sectionButton(page, VERSIONING, "Edit").click();
    await page
      .locator(
        createWrapper().findRadioGroup().findInputByValue(mode).toSelector(),
      )
      .check();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expectBucketPage(page, f.bucket);
    await expect.poll(status, ACTION).toBe(mode);
    const successes = createWrapper().findFlashbar().findItemsByType("success");
    await expect(
      page
        .locator(successes.toSelector())
        .filter({ hasText: "Bucket versioning updated." }),
    ).toBeVisible();
    if (mode === "Enabled") {
      await page
        .locator(successes.get(1).findDismissButton().toSelector())
        .click();
      await expect(page.locator(successes.toSelector())).toHaveCount(0);
    }
    const result = await s3Direct(ctx, f.port, {
      method: "GET",
      pathname: "/" + f.bucket,
      query: [["versioning", ""]],
    });
    if ("error" in result) throw new Error(result.error);
    expect(result.status).toBe(200);
    expect(result.body).toContain("<Status>" + mode + "</Status>");
  }
});
