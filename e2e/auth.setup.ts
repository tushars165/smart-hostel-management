import { test as setup } from "@playwright/test";
import { OWNER, signIn } from "./helpers";

setup("sign in as the demo organization owner", async ({ page }) => {
  setup.skip(!OWNER.email || !OWNER.password, "Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD in .env");
  await signIn(page, OWNER.email, OWNER.password);
  await page.context().storageState({ path: "e2e/.auth/owner.json" });
});
