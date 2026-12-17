import { devices, expect, test, type Browser, type Page } from "@playwright/test";
import QRCode from "qrcode";
import { E2E_ADMIN } from "./global-setup";

const run = Date.now().toString(36);
const CAFE = `E2E Kaapi ${run}`;
const OWNER = { email: `e2e-${run}@test.local`, password: "Sup3rSecret!", phone: `98${String(Date.now()).slice(-8)}` };

const GUEST_PHONE = "9812345678";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const png = (name: string) => ({ name, mimeType: "image/png", buffer: PNG });

// Set E2E_SHOTS to a folder to keep pictures of the payment screens.
const shot = async (page: Page, name: string) => {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true });
};

const next = (page: Page) => page.getByRole("button", { name: "Continue" }).click();
const signIn = async (browser: Browser, email: string, password: string) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByLabel("Email or phone").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
};

test("a café registers, is approved, takes a table order and bills it", async ({ browser, page }) => {
  await test.step("register", async () => {
    await page.goto("/register");
    await page.getByLabel("Your full name").fill("E2E Owner");
    await page.locator("#ownerPhone").fill(OWNER.phone);
    await page.getByRole("button", { name: "Send code" }).click();
    const code = await page.getByText(/Your code is/).locator("b").innerText();
    await page.locator("#otp").fill(code);
    await page.getByRole("button", { name: "Verify", exact: true }).click();
    await expect(page.getByText("Verified", { exact: true })).toBeVisible();
    await page.locator("#ownerEmail").fill(OWNER.email);
    await page.locator("#password").fill(OWNER.password);
    await next(page);

    await page.locator("#name").fill(CAFE);
    await page.getByRole("button", { name: "South Indian" }).click();
    await page.locator('input[type="file"][aria-label="Logo"]').setInputFiles(png("logo.png"));
    await page.locator("#addressLine").fill("12, Test Road");
    await page.locator("#locality").fill("MCC B Block");
    await page.locator("#pincode").fill("577004");
    await page.getByRole("button", { name: "Add a contact number" }).click();
    await page.getByLabel("Contact number 1").fill(OWNER.phone);
    await expect(page.getByRole("button", { name: "Replace" })).toBeVisible();
    await next(page);

    await page.locator("#fssai").fill("11222333000111");
    await page.locator("#pan").fill("ABCDE1234F");
    await page.locator('input[type="file"][aria-label="Trade licence"]').setInputFiles(png("licence.png"));
    await page.locator('input[type="file"][aria-label="Owner ID proof"]').setInputFiles(png("id.png"));
    await expect(page.getByRole("button", { name: "Replace" })).toHaveCount(2);
    await next(page);

    await expect(page.getByRole("heading", { name: "How does your café run?" })).toBeVisible();
    await next(page);

    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Submit for approval" }).click();
    await page.waitForURL("**/dashboard**");
  });

  await test.step("super admin approves", async () => {
    const admin = await signIn(browser, E2E_ADMIN.email, E2E_ADMIN.password);
    await admin.goto(`/admin/cafes?q=${encodeURIComponent(CAFE)}`);
    await admin.getByRole("link", { name: CAFE }).first().click();
    await admin.getByRole("button", { name: "Approve" }).click();
    await expect(admin.getByRole("button", { name: "Suspend…" })).toBeVisible();
    await admin.context().close();
  });

  const owner = await signIn(browser, OWNER.email, OWNER.password);

  await test.step("owner adds a dish", async () => {
    await owner.goto("/dashboard/menu");
    await owner.getByRole("button", { name: "Create your first category" }).click();
    await owner.getByPlaceholder("e.g. Tiffin").fill("Tiffin");
    await owner.getByRole("button", { name: "Save", exact: true }).click();
    await owner.getByRole("button", { name: "Add item", exact: true }).first().click();
    await owner.getByPlaceholder("Masala Dosa").fill("Benne Dose");
    await owner.getByPlaceholder("90", { exact: true }).fill("80");
    await owner.getByRole("button", { name: "Add to menu" }).click();
    await expect(owner.getByText("Benne Dose").first()).toBeVisible();
  });

  await test.step("UPI payments is a paid add-on that the platform switches on", async () => {
    await owner.goto("/dashboard/settings");
    await expect(owner.getByText(/Not included in the Free, Basic or Pro plan/)).toBeVisible();
    await expect(owner.getByPlaceholder("yourcafe@okaxis")).toHaveCount(0);
    await shot(owner, "upi-locked");

    const admin = await signIn(browser, E2E_ADMIN.email, E2E_ADMIN.password);
    await admin.goto(`/admin/cafes?q=${encodeURIComponent(CAFE)}`);
    await admin.getByRole("link", { name: CAFE }).first().click();
    await admin.getByRole("switch", { name: "UPI payments" }).click();
    await expect(admin.getByRole("switch", { name: "UPI payments" })).toHaveAttribute("aria-checked", "true");
    await admin.context().close();
  });

  await test.step("owner uploads their payment scanner", async () => {
    await owner.goto("/dashboard/settings");
    const scanner = await QRCode.toBuffer("upi://pay?pa=e2ekaapi@okaxis&pn=E2E%20Kaapi", { width: 500 });
    const billing = owner.locator("section, div").filter({ has: owner.getByText("Your payment scanner", { exact: true }) }).last();
    await billing.locator('input[type="file"]').setInputFiles({ name: "scanner.png", mimeType: "image/png", buffer: scanner });
    // The UPI ID is read out of the picture, so the owner doesn't have to type it.
    await expect(owner.getByPlaceholder("yourcafe@okaxis")).toHaveValue("e2ekaapi@okaxis");
    await shot(owner, "upi-settings");
    await owner.getByRole("button", { name: "Save", exact: true }).first().click();
    await expect.poll(async () => (await (await owner.request.get("/api/v1/settings")).json()).billing.upiQrKey).toMatch(/^public\//);
  });

  await test.step("owner asks guests for their mobile number", async () => {
    await owner.goto("/dashboard/settings");
    await owner.getByRole("switch", { name: "Ask guests for their mobile number" }).click();
    await owner.locator("section").filter({ has: owner.getByRole("heading", { name: "Ordering rules" }) }).getByRole("button", { name: "Save" }).click();
    await expect.poll(async () => (await (await owner.request.get("/api/v1/settings")).json()).requirePhone).toBe(true);
  });

  // The tables asked for at registration exist as soon as the café is approved.
  const { tables } = (await (await owner.request.get("/api/v1/tables")).json()) as { tables: { number: number; token: string }[] };
  expect(tables).toHaveLength(8);

  const phone = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
  await test.step("guest orders from the table", async () => {
    await phone.goto(`/t/${tables[0].token}`);
    // The café asks for a mobile number first: the menu stays hidden until one is given.
    await expect(phone.getByRole("heading", { name: "Enter your mobile number" })).toBeVisible();
    await expect(phone.getByRole("button", { name: "Add Benne Dose" })).toHaveCount(0);
    await shot(phone, "phone-gate");
    await phone.getByLabel("Mobile number").fill("12345");
    await phone.getByRole("button", { name: "Continue" }).click();
    await expect(phone.getByText("Enter a valid 10-digit mobile number")).toBeVisible();
    await phone.getByLabel("Mobile number").fill(GUEST_PHONE);
    await phone.getByRole("button", { name: "Continue" }).click();
    await phone.getByRole("button", { name: "Add Benne Dose" }).click();
    await phone.getByRole("button", { name: /View order/ }).click();
    await phone.getByRole("button", { name: "Place order" }).click();
    await expect(phone.getByRole("heading", { name: "Your orders" })).toBeVisible();
    await expect(phone.getByRole("heading", { name: "Your bill" })).toBeVisible();
    // The café sees the number on the order itself, ready to call.
    await owner.goto("/dashboard/orders");
    await expect(owner.getByRole("link", { name: `+91${GUEST_PHONE}` })).toBeVisible();
    await shot(owner, "phone-on-order");
  });

  await test.step("guest pays by UPI and tells the staff", async () => {
    await expect(phone.getByRole("link", { name: /Pay with a UPI app/ })).toHaveAttribute("href", /^upi:\/\/pay\?pa=e2ekaapi(@|%40)okaxis.*am=/);
    await phone.getByText("Show the café's scanner").click();
    await expect(phone.getByRole("img", { name: "Payment scanner" })).toBeVisible();
    await shot(phone, "upi-guest");
    await phone.getByRole("button", { name: "I've paid by UPI" }).click();
    await expect(phone.getByRole("button", { name: /Staff told/ })).toBeDisabled();

    await owner.goto("/dashboard/orders");
    await expect(owner.getByText(/Table 1 · says they paid by UPI/)).toBeVisible();
    await shot(owner, "upi-staff");
  });

  await test.step("counter raises the bill and records the UPI payment", async () => {
    await owner.goto("/dashboard/billing");
    await expect(owner.getByText("Says they paid by UPI — check your app")).toBeVisible();
    await owner.getByRole("link", { name: /Table 1\b/ }).click();
    await owner.getByRole("button", { name: "Raise bill" }).click();
    await owner.getByRole("button", { name: "UPI", exact: true }).click();
    await owner.getByRole("button", { name: /^Received ₹/ }).click();
    await expect(owner.getByText("Paid. The table is free.")).toBeVisible();
  });

  await test.step("guest sees the receipt and rates the visit", async () => {
    await expect(phone.getByText("Your bill is settled. Thank you!")).toBeVisible({ timeout: 60_000 });
    await phone.getByRole("radio", { name: "5 stars" }).click();
    await phone.getByRole("button", { name: "Send rating" }).click();
    await expect(phone.getByText("Thanks for your feedback!")).toBeVisible();
  });

  await test.step("the number the guest gave is saved under Guests", async () => {
    await owner.goto("/dashboard/guests");
    await expect(owner.getByText(`+91${GUEST_PHONE}`)).toBeVisible();
  });
});
