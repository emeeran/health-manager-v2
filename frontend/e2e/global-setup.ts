import { ADMIN_USERNAME, newApiContext, registerViaApi } from "./helpers";

/** Register the instance admin before any spec registers its own users. */
export default async function globalSetup(): Promise<void> {
  const ctx = await newApiContext();
  try {
    await registerViaApi(ctx, ADMIN_USERNAME);
  } finally {
    await ctx.dispose();
  }
}
