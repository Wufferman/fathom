import { expect, test, type Page } from "@playwright/test";

async function boot(page: Page, hash = "/") {
  await page.goto(`./#${hash}`);
  await expect(page.getByText("Demo: data lives only in this browser.")).toBeVisible();
}

test("dashboard shows the next five things and metrics from the seeded demo", async ({ page }) => {
  await boot(page);
  await expect(page.getByRole("heading", { name: /Hello/ })).toBeVisible();
  await expect(page.getByText("Next 5 things")).toBeVisible();
  // Only what needs action, with the reason; totals are on the lists.
  const metrics = page.getByTestId("metrics");
  await expect(metrics.getByText("Risks above appetite")).toBeVisible();
  await expect(metrics.getByText(/Higher than you decided to accept/)).toBeVisible();
  await expect(page.getByText("Open risks")).toHaveCount(0);
});

test("raising a requirement to Assure reveals approval; N/A requires a justification", async ({ page }) => {
  await boot(page, "/requirements");
  const table = page.getByTestId("requirements-table");
  await table.getByRole("link", { name: /Threat intelligence/ }).click();
  await page.getByRole("radio", { name: /Assure/ }).click();
  await expect(page.getByRole("button", { name: /^(Approve|Re-approve)$/ })).toBeVisible();
  await expect(page.getByText("Maturity", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: /Not applicable/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Exclude" })).toBeDisabled();
  await dialog.getByRole("textbox").fill("No threat intelligence feeds are relevant to our scope.");
  page.once("dialog", (d) => d.accept());
  await dialog.getByRole("button", { name: "Exclude" }).click();
  await expect(page.getByText(/^Justification for exclusion: No threat intelligence feeds/)).toBeVisible();
});

test("mandatory clauses cannot be set to not applicable", async ({ page }) => {
  await boot(page, "/requirements");
  await page
    .getByTestId("requirements-table")
    .getByRole("link", { name: /Internal and external issues/ })
    .first()
    .click();
  await expect(page.getByRole("radio", { name: /Not applicable/ })).toBeDisabled();
});

test("disabling a module hides its navigation and pages; data comes back on re-enable", async ({ page }) => {
  await boot(page, "/admin/modules");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const tabs = page.getByRole("navigation", { name: "Incidents & CVEs" });
  await nav.getByRole("link", { name: "Incidents & CVEs" }).click();
  await expect(tabs.getByRole("link", { name: "Incidents" })).toBeVisible();
  await page.goto("./#/admin/modules");
  const toggle = page.getByRole("switch", { name: /Incidents: enabled/ });
  await toggle.click({ force: true });
  await expect(toggle).not.toBeChecked();
  await nav.getByRole("link", { name: "Incidents & CVEs" }).click();
  await expect(page.getByRole("heading", { name: "CVE watch" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Incidents" })).toHaveCount(0);
  await page.goto("./#/incidents");
  await expect(page.getByText("This module is switched off")).toBeVisible();
  await page.goto("./#/admin/modules");
  await toggle.click({ force: true });
  await expect(toggle).toBeChecked();
  await nav.getByRole("link", { name: "Incidents & CVEs" }).click();
  await expect(page.getByRole("table")).toBeVisible();
});

test("QMS document preview renders a pinned PDF and flags the newer version", async ({ page }) => {
  await boot(page, "/documents");
  await page.getByRole("link", { name: "Quality Manual (QMS)" }).click();
  await expect(page.getByText(/A newer version \(2\) is available/)).toBeVisible();
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.getByRole("button", { name: "Pin the newer version" }).click();
  await expect(page.getByText(/A newer version/)).toHaveCount(0);
});

test("DOCX preview is rendered inside a sandboxed iframe", async ({ page }) => {
  await boot(page, "/documents");
  await page.getByRole("link", { name: "SOP-011 CAPA" }).click();
  const frame = page.locator("iframe");
  await expect(frame).toHaveAttribute("sandbox", "");
  await expect(
    page.frameLocator("iframe").getByText("Corrective and Preventive Action").first(),
  ).toBeVisible();
});

test("SoA exports CSV and XLSX", async ({ page }) => {
  await boot(page, "/soa");
  await expect(page.getByText("A.5.1").first()).toBeVisible();
  await page.getByLabel("Export", { exact: true }).click();
  const [csv] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "CSV" }).click(),
  ]);
  expect(csv.suggestedFilename()).toMatch(/^soa-.*\.csv$/);
  await page.getByLabel("Export", { exact: true }).click();
  const [xlsx] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "XLSX" }).click(),
  ]);
  expect(xlsx.suggestedFilename()).toMatch(/\.xlsx$/);
});

test("bulk depth editor previews and applies a framework rule", async ({ page }) => {
  await boot(page, "/requirements");
  await page.getByRole("button", { name: "Bulk depth" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Scope").selectOption("framework");
  await dialog.getByLabel("Depth").selectOption("3");
  const apply = dialog.getByRole("button", { name: /^Apply to [1-9]/ });
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(dialog).toHaveCount(0);
});

test("switching to Danish translates the shell", async ({ page }) => {
  await boot(page);
  await page.getByLabel("Account and view").click();
  await page.getByRole("combobox", { name: "Language" }).selectOption("da");
  await expect(
    page.getByRole("navigation", { name: "Hovednavigation" }).getByRole("link", { name: "Overblik" }),
  ).toBeVisible();
});

test("auditor role is read-only on requirements", async ({ page }) => {
  await boot(page, "/requirements");
  const viewAs = page.getByLabel("View as");
  const auditor = await viewAs.locator("option", { hasText: "(auditor)" }).first().getAttribute("value");
  await viewAs.selectOption(auditor!);
  await page
    .getByTestId("requirements-table")
    .getByRole("link", { name: /Threat intelligence/ })
    .click();
  await expect(page.getByRole("radio", { name: /Assure/ })).toBeDisabled();
});

test("a risk says how bad it is, hides empty fields, and tells its history in words", async ({ page }) => {
  await boot(page, "/risks");
  await page.getByRole("link", { name: "Credential phishing of developers" }).click();
  await expect(page.getByTestId("summary")).toContainText("(16), down to 12 after treatment. That is above");
  await expect(page.getByText("Threat", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /Show \d+ empty fields/ }).click();
  await expect(page.getByText("Threat", { exact: true })).toBeVisible();
  await expect(page.getByText(/linked the control “MFA enforced/)).toBeVisible();
  await expect(page.getByText(/[0-9a-f]{8}-[0-9a-f]{4}-/)).toHaveCount(0);
});

test("audit chain verifies in the browser", async ({ page }) => {
  await boot(page, "/admin/audit");
  await page.getByRole("button", { name: "Verify chain" }).click();
  await expect(page.getByText(/Chain intact/)).toBeVisible();
});

test("CVE watch shows known-exploited findings and re-checks against the demo feed", async ({ page }) => {
  await boot(page, "/vulnerabilities/watch");
  await expect(page.getByRole("heading", { name: "CVE watch" })).toBeVisible();
  await expect(page.getByText("CVE-2021-44228 in org.apache.logging.log4j:log4j-core").first()).toBeVisible();
  await expect(page.getByText("KEV").first()).toBeVisible();
  await expect(page.getByText("Components are kept up to date from archlens (demo landscape)")).toBeVisible();
  await page.getByRole("button", { name: "Check now" }).click();
  // The demo architecture source adds the services' components first, then everything is checked.
  await expect(page.getByText("4 new and 0 changed components from archlens (demo landscape)")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "10 checked" })).toBeVisible();
  await expect(page.getByText("CVE-2024-10979 in postgres 16.2").first()).toBeVisible();
  await page.getByText("CVE-2021-44228 in org.apache.logging.log4j:log4j-core").first().click();
  await expect(page.getByText("Actively exploited (CISA KEV)")).toBeVisible();
  await expect(page.getByText("Fixed in 2.17.1")).toBeVisible();
});

test("CVE watch panel appears on the technical vulnerability requirement only", async ({ page }) => {
  await boot(page, "/requirements");
  await page
    .getByTestId("requirements-table")
    .getByRole("link", { name: /Technical vulnerability management/ })
    .click();
  await expect(page.getByText(/open \(\d+ known exploited/)).toBeVisible();
});

test("M5 acceptance: setup wizard to an exported SoA", async ({ page }) => {
  await boot(page, "/setup");
  await page.getByLabel("Organisation name").fill("Acme Hearing ApS");
  await page.getByLabel("Scope statement").fill("Development and operation of the Acme hearing test app.");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("radio", { name: /ISO 27001 lean/ }).click();
  await page.getByRole("button", { name: "Next" }).click(); // frameworks (template preselects ISO 27001)
  await expect(page.getByRole("checkbox", { name: /ISO\/IEC 27001:2022/ })).toBeChecked();
  await page.getByRole("button", { name: "Next" }).click(); // modules
  await page.getByRole("button", { name: "Next" }).click(); // depth
  await page.getByRole("radio", { name: /Manage/ }).click();
  await page.getByRole("button", { name: "Next" }).click(); // QMS
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page.getByRole("heading", { name: /Hello/ })).toBeVisible();
  await expect(page.getByText("Acme Hearing ApS").first()).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Requirements" })
    .click();
  await page
    .getByRole("navigation", { name: "Requirements" })
    .getByRole("link", { name: "Statement of Applicability" })
    .click();
  await expect(page.getByText("A.8.28").first()).toBeVisible();
  await page.getByLabel("Export", { exact: true }).click();
  const [xlsx] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "XLSX" }).click(),
  ]);
  expect(xlsx.suggestedFilename()).toMatch(/^soa-.*\.xlsx$/);
});

test("M7 acceptance: demo data persists across reloads and Reset demo restores the seed", async ({
  page,
}) => {
  page.on("dialog", (d) => void d.accept());
  await boot(page, "/requirements");
  await page
    .getByTestId("requirements-table")
    .getByRole("link", { name: /Threat intelligence/ })
    .click();
  await page.getByRole("radio", { name: /Not applicable/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("Persistence check exclusion.");
  await dialog.getByRole("button", { name: "Exclude" }).click();
  await expect(page.getByText("Justification for exclusion: Persistence check exclusion.")).toBeVisible();
  await page.waitForTimeout(1000); // debounced IndexedDB save
  await page.reload();
  await expect(page.getByText("Justification for exclusion: Persistence check exclusion.")).toBeVisible();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(page.getByText("Next 5 things")).toBeVisible();
  await page.goto("./#/requirements");
  await page
    .getByTestId("requirements-table")
    .getByRole("link", { name: /Threat intelligence/ })
    .click();
  await expect(page.getByRole("radio", { name: /Track|Manage|Assure/, checked: true })).toBeVisible();
  await expect(page.getByText("Justification for exclusion: Persistence check exclusion.")).toHaveCount(0);
});

test("white-labelling: name and accent colour apply across the app and survive a reload", async ({
  page,
}) => {
  await boot(page, "/admin/branding");
  await expect(page).toHaveTitle("Fathom");
  await page.getByLabel("Product name").fill("Northwind Trust");
  await page.locator("#b-accent").fill("#7c3aed");
  await expect(page.getByText(/Contrast .*:1 \(WCAG AA\)/)).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(page).toHaveTitle("Northwind Trust");
  const accentVars = () =>
    page.evaluate(() =>
      [50, 950].map((s) =>
        getComputedStyle(document.documentElement).getPropertyValue(`--color-accent-${s}`).trim(),
      ),
    );
  const vars = await accentVars();
  await page.waitForTimeout(1000); // debounced IndexedDB save
  await page.reload();
  await expect(page.getByText("Northwind Trust", { exact: true }).first()).toBeVisible();
  expect(await accentVars()).toEqual(vars);
  // The branding page loads when opened: wait for it, not only the header.
  await expect(page.getByTestId("palette").locator("span").first()).toBeVisible();
  const palette = await page
    .getByTestId("palette")
    .locator("span")
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).title));
  expect(palette.join(" ")).toContain("#7c3aed");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Reset to default" }).click();
  await expect(page).toHaveTitle("Fathom");
});

test("Ctrl+K finds pages and records and goes there", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Control+k");
  const box = page.getByRole("combobox", { name: "Search and jump" });
  await box.fill("training rec");
  await expect(page.getByRole("option", { name: /Training records/ })).toBeVisible();
  await box.fill("threat intelligence");
  await expect(page.getByRole("option", { name: /Threat intelligence/ }).first()).toBeVisible();
  await box.press("Enter");
  await expect(box).toHaveCount(0);
  await expect(page).toHaveURL(/#\/.+\/.+/);
  await page.keyboard.press("/");
  await expect(box).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
});

test("phishing training: start a round, click its link, report a mail", async ({ page }) => {
  await boot(page, "/phishing");
  await page.getByRole("link", { name: "A document is shared with you" }).click();
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("0 of 5 followed the link")).toBeVisible();
  // The mail in the demo's inbox has no marks; its link leads to a page without the menu.
  await page.getByRole("link", { name: "Demo inbox" }).click();
  await expect(page.locator("mark")).toHaveCount(0);
  await page.getByRole("button", { name: "Open the document" }).click();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "This was a training mail" })).toBeVisible();
  await expect(page.locator("mark").first()).toBeVisible();

  const report = async (subject: string) => {
    await page.evaluate(() => (location.hash = "#/report-mail"));
    await page.getByLabel("The mail's subject").fill(subject);
    await page.getByRole("button", { name: "Report the mail" }).click();
  };
  await report("Fwd: A document was shared with you: Salary adjustments Demo Audiometrics ApS");
  await expect(page.getByRole("heading", { name: /Well spotted/ })).toBeVisible();
  await page.getByRole("button", { name: "Report another mail" }).click();
  await report("You have won a prize");
  await expect(page.getByRole("heading", { name: "Thank you, the mail is reported" })).toBeVisible();
  await page.evaluate(() => (location.hash = "#/incidents"));
  await expect(page.getByText("Suspicious mail: You have won a prize").first()).toBeVisible();

  await page.evaluate(() => (location.hash = "#/phishing"));
  await page.getByRole("link", { name: "A document is shared with you" }).click();
  await expect(page.getByText("1 of 5 followed the link")).toBeVisible();
  await expect(page.getByText("1 of 5 spotted it and said so")).toBeVisible();
  await page.getByRole("button", { name: "Show names" }).click();
  await expect(page.getByRole("cell", { name: "Mette Holm" })).toBeVisible();
});
