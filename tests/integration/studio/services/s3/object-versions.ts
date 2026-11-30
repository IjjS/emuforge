

import { startStack, type Ctx } from "../../support";
import { checkPrefix } from "../../support/service-screens";
import { objectVersionsDirect, Seeded } from "./s3";
import { getObjectDirect } from "./s3-object-page";

export async function versionFixture(ctx: Ctx, tag: string) {
  const { emulatorPort: port } = await startStack(ctx);
  const bucket = checkPrefix(ctx, tag);
  const filename = bucket + "-history.txt";
  const key = "reports/" + filename;
  const seeded = new Seeded(ctx, port, { listed: true });
  await seeded.bucket(bucket);
  return {
    bucket,
    key,
    filename,
    port,
    seeded,
    mode: (versioning: "Enabled" | "Suspended") =>
      seeded.configure(bucket, { versioning }),
    put: async (bytes: string) =>
      (await seeded.object(bucket, key, bytes)) ?? "null",
    current: () => getObjectDirect(ctx, port, bucket, key),
    history: async () => {
      const entries = await objectVersionsDirect(ctx, port, bucket);
      if (!entries) throw new Error("Fixture bucket disappeared");
      return entries;
    },
  };
}
