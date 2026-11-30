import { expect, test } from "./support";
import { formField, openSelect } from "./support/form-choices";
import { fixture, localKey } from "./services/ssm/fixture";
import {
  button,
  detail,
  field,
  expectPair,
  list,
  success,
} from "./services/ssm/screen";

test("studio.ssm-parameter-save", async ({ ctx, page }) => {
  const f = await fixture(ctx, true);
  const key = await localKey(ctx, f.emulatorPort);
  await page.goto(list + "/create");
  await field(page, "Name").fill(f.name);
  const main = page.getByRole("main");
  for (const [label, value] of [
    ["Type", "SecureString"],
    ["Tier", "Advanced"],
  ] as const)
    await (await openSelect(formField(main, label))).choose(value);
  await (await openSelect(formField(main, "KMS key"))).choose(key);
  for (const version of [1, 2]) {
    const editing = version === 2;
    if (editing) await page.getByRole("link", { name: "Edit parameter", exact: true }).click();
    const value = "synthetic-" + version;
    const description = "Integration version " + version;
    const pattern = "^synthetic-" + version + "$";
    const policy = {
      Type: "Expiration",
      Version: "1.0",
      Attributes: { Timestamp: "2099-01-0" + version + "T00:00:00Z" },
    };
    await field(page, editing ? "New value" : "Value").fill(value);
    await field(page, "Description").fill(description);
    await field(page, "Allowed pattern").fill(pattern);
    await field(page, "Parameter policies").fill(JSON.stringify([policy]));
    await button(page, editing ? "Save changes" : "Create parameter").click();
    await expect(page).toHaveURL(detail(f.name));
    await expect(success(page)).toHaveText(
      "Parameter " + f.name + (editing ? " updated." : " created."),
    );
    const metadata = await f.metadata();
    expect(metadata).toMatchObject({
      Name: f.name,
      Version: version,
      KeyId: key,
      Type: "SecureString",
      Tier: "Advanced",
      DataType: "text",
      Description: description,
      AllowedPattern: pattern,
    });
    expect(
      metadata.Policies?.map((entry) => JSON.parse(entry.PolicyText!)),
    ).toEqual([policy]);
    await expectPair(page, 2, "Type", metadata.Type!);
    await expectPair(page, 3, "Version", String(metadata.Version));
    await expectPair(page, 6, "Tier", metadata.Tier!);
    await expectPair(page, 7, "Data type", metadata.DataType!);
    await expectPair(page, 8, "Description", metadata.Description!);
    await expectPair(page, 9, "KMS key ID", metadata.KeyId!);
    await expectPair(page, 10, "Allowed pattern", metadata.AllowedPattern!);
    await expect(
      page.getByText(JSON.stringify(policy, null, 2), { exact: true }),
    ).toBeVisible();
    expect(await f.read()).toMatchObject({
      Name: f.name,
      Version: version,
      Value: value,
    });
  }
  for (const version of [1, 2])
    expect(await f.read(f.name + ":" + version)).toMatchObject({
      Version: version,
      Value: "synthetic-" + version,
    });
});
