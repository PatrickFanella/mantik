import { expect, expectNoToken, signIn, test, watchResponses } from "./harness";

test.describe("without a session", () => {
  test("a page request gets the sign-in page and the service is not read", async ({ page, request, harness }) => {
    const before = harness.service.requests.length;
    const captured = watchResponses(page);

    // As a browser navigation does.
    const res = await request.get("/system/health", { headers: { Accept: "text/html" } });
    expect(res.status()).toBe(401);
    expect(res.headers()["content-type"]).toContain("text/html");
    expect(await res.text()).toContain("mantik web link");

    // A forged cookie is no session either.
    const forged = await request.get("/system/health", { headers: { Accept: "text/html", Cookie: "mantik_session=forged" } });
    expect(forged.status()).toBe(401);

    // Data requests get JSON, not a page.
    const data = await request.get("/v1/operations");
    expect(data.status()).toBe(401);
    expect(await data.json()).toMatchObject({ code: "sign_in_required" });

    // And a real browser shows the sign-in page, not Health.
    await page.goto("/system/health");
    await expect(page.getByRole("heading", { name: "Mantik" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);

    expect(harness.service.requests.length, "no request reached the service").toBe(before);
    await expectNoToken(harness, [...(await captured.done()), { url: res.url(), status: res.status(), headers: res.headers(), body: await res.text() }], page);
  });
});

test.describe("signed in", () => {
  test("signs in through the sign-in link and shows System › Health from the service", async ({ page, harness }) => {
    const captured = watchResponses(page);
    await signIn(page, harness);

    // The session is an HttpOnly cookie that script cannot read.
    const cookie = (await page.context().cookies()).find((c) => c.name === "mantik_session");
    expect(cookie, "session cookie").toMatchObject({ httpOnly: true, sameSite: "Strict" });
    expect(await page.evaluate(() => document.cookie)).toBe("");

    await page.getByRole("navigation", { name: "Tabs" }).getByRole("link", { name: "System" }).click();
    await expect(page).toHaveURL(`${harness.url}/system/health`);
    const sections = page.getByRole("navigation", { name: "System sections" });
    await expect(sections.getByRole("link", { name: "Health" })).toHaveAttribute("aria-current", "page");

    // Rows from the fake service's operations snapshot (sections/testdata/operations.json).
    const row = (key: string) => page.locator(`tr[data-key="${key}"]`);
    await expect(row("daily_bars")).toContainText("Daily stock prices");
    await expect(row("daily_bars")).toContainText("stale");
    await expect(row("social_bluesky_intake")).toContainText("Bluesky posts");
    await expect(row("social_bluesky_intake")).toContainText("degraded");
    await expect(row("storage")).toContainText("working");
    await expect(row("sec_copy_intake")).toContainText("off");
    await expect(page.getByText(/^Read at /)).toBeVisible();

    // A reload keeps the session.
    await page.reload();
    await expect(row("storage")).toContainText("Storage");

    // mantik web added the token on the way to the service, and left the
    // browser's cookie behind.
    const reads = harness.service.requests.filter((r) => r.path === "/v1/operations");
    expect(reads.length).toBeGreaterThan(0);
    for (const r of reads) {
      expect(r.method).toBe("GET");
      expect(r.headers.authorization).toBe(`Bearer ${harness.token}`);
      expect(r.headers.cookie).toBeUndefined();
    }

    // The search below only means something if it saw the Health read's body.
    const seen = await captured.done();
    expect(seen.some((c) => c.url === `${harness.url}/v1/operations` && c.body.includes("daily_bars"))).toBe(true);
    await expectNoToken(harness, seen, page);
  });

  test("a sign-in link works once", async ({ page, browser, harness }) => {
    const link = await harness.signInLink();
    await page.goto(link);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(`${harness.url}/home/home`);

    const other = await browser.newContext();
    try {
      const again = await other.newPage();
      await again.goto(link);
      await again.getByRole("button", { name: "Sign in" }).click();
      await expect(again.getByText("expired, was already used")).toBeVisible();
      expect(await other.cookies()).toEqual([]);
    } finally {
      await other.close();
    }
  });
});
