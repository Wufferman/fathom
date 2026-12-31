import { expect, test, type Page } from "@playwright/test";
import { totpAt, totpStep } from "../packages/core/src/totp.ts";

/** Server runtime: Fastify + SQLite (demo seed) + mock OpenID provider. Tests share one database and run in order. */
test.describe.configure({ mode: "serial" });

const PASSWORD = "demo-password-2026";
const IDP = "http://localhost:4176";

/** Signs in with the password; waits for the dashboard, or for the code prompt when two-step verification is on. */
async function signIn(page: Page, email: string, expectCode = false) {
  await page.goto("./");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (expectCode) await expect(page.getByLabel("Verification code")).toBeVisible();
  else await expect(page.getByRole("heading", { name: /^Hello/ })).toBeVisible();
}

async function signOut(page: Page) {
  await page.getByLabel("Account and view").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
}

test("M2 acceptance (server mode): sign in, create a record, it persists; wrong password is refused", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Email").fill("lars@demo.example");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Invalid email or password");
  await signIn(page, "lars@demo.example");
  await expect(page.getByRole("heading", { name: /Hello Lars/ })).toBeVisible();
  await page.goto("./risks");
  await page.getByRole("button", { name: /New/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Risk *" }).fill("Server-mode e2e risk");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Server-mode e2e risk").first()).toBeVisible();
  await page.reload();
  await page.goto("./risks");
  await expect(page.getByText("Server-mode e2e risk").first()).toBeVisible();
  await signOut(page);
});

test("two-step verification: enrol in the profile, then sign in with a code", async ({ page }) => {
  await signIn(page, "sofie@demo.example");
  await page.goto("./profile");
  const card = page.getByTestId("mfa-card");
  await card.getByLabel("Confirm with your password").fill(PASSWORD);
  await card.getByRole("button", { name: "Set up" }).click();
  await expect(card.getByRole("img", { name: "QR code" })).toBeVisible();
  const secret = (await card.getByTestId("mfa-secret").innerText()).replace(/\s/g, "");
  await card.getByLabel("Enter the 6-digit code the app shows").fill(await totpAt(secret, totpStep() - 1));
  await card.getByRole("button", { name: "Turn on" }).click();
  const codes = card.getByRole("list", { name: "Save your recovery codes" }).getByRole("listitem");
  await expect(codes).toHaveCount(10);
  const recovery = await codes.first().innerText();
  await card.getByRole("button", { name: "I have saved them" }).click();
  await expect(page.getByText("On", { exact: true })).toBeVisible(); // status badge in the card title
  await signOut(page);

  await signIn(page, "sofie@demo.example", true);
  await page.getByLabel("Verification code").fill(await totpAt(secret, totpStep()));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: /Hello Sofie/ })).toBeVisible();
  await signOut(page);

  await signIn(page, "sofie@demo.example", true);
  await page.getByLabel("Verification code").fill(recovery);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: /Hello Sofie/ })).toBeVisible();
  await signOut(page);

  // An administrator resets it (lost phone)
  await signIn(page, "mette@demo.example");
  await page.goto("./admin/users");
  const row = page.getByRole("row", { name: /Sofie Nielsen/ });
  await expect(row.getByText("2FA")).toBeVisible();
  await row.getByRole("button", { name: "Edit" }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("dialog").getByRole("button", { name: "Reset two-step verification" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(row.getByText("2FA")).toHaveCount(0);
});

test("single sign-on provisions a user from the identity provider", async ({ page, request }) => {
  await request.post(`${IDP}/_next`, {
    data: { sub: "e2e-1", email: "nina@demo.example", email_verified: true, name: "Nina Sso" },
  });
  await page.goto("./");
  await page.getByRole("link", { name: "Sign in with Demo SSO" }).click();
  await expect(page.getByRole("heading", { name: /Hello Nina/ })).toBeVisible();
  await page.goto("./profile");
  await expect(page.getByText("You sign in with single sign-on.")).toBeVisible();
  await signOut(page);

  await request.post(`${IDP}/_next`, {
    data: { sub: "e2e-2", email: "nope@demo.example", email_verified: false, name: "Nope" },
  });
  await page.getByRole("link", { name: "Sign in with Demo SSO" }).click();
  await expect(page.getByRole("alert")).toContainText("did not confirm your email address");
});

test("no Content-Security-Policy violations or console errors across pages and document previews", async ({
  page,
}) => {
  await signIn(page, "mette@demo.example"); // (the signed-out page's session probe answers 401 by design)
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));
  for (const path of [
    "./",
    "./requirements",
    "./soa",
    "./risks",
    "./assets",
    "./documents",
    "./tasks",
    "./reports",
    "./vulnerabilities",
    "./admin/modules",
    "./admin/users",
    "./admin/audit",
    "./profile",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("main")).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
  await page.goto("./documents");
  await page.getByRole("link", { name: "Quality Manual (QMS)" }).click();
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.goto("./documents");
  await page
    .getByRole("link", { name: /Document Control/ })
    .first()
    .click();
  await expect(page.locator("iframe[sandbox='']")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});

test("an administrator sets up the mail server; the link in a training mail works without signing in", async ({
  page,
}) => {
  await page.goto("./m/00000000000000000000000000000000");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toContainText("This link is no longer in use");

  await signIn(page, "mette@demo.example");
  await page.goto("./admin/mail");
  await expect(page.getByText("Mail is not set up yet")).toBeVisible();
  await page.getByLabel("Mail server", { exact: true }).fill("127.0.0.1");
  await page.getByLabel("Port").fill("9");
  await page.getByLabel("Username").fill("ann");
  await page.getByLabel("Password").fill("smtp-secret");
  await page.getByLabel("Sender").fill("Fathom <isms@demo.example>");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByLabel("Password")).toHaveValue("");
  await expect(page.getByLabel("Password")).toHaveAttribute("placeholder", /Saved/);
  // Nothing listens there: the reason is shown.
  await page.getByRole("button", { name: /Send a test to mette@demo.example/ }).click();
  await expect(page.getByRole("alert")).toContainText(/ECONNREFUSED|127\.0\.0\.1/);
  // Another server never gets the saved password.
  await page.getByLabel("Mail server", { exact: true }).fill("127.0.0.2");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert").first()).toContainText("Type the password again");
});
