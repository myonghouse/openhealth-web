import { test, expect, type Page } from "@playwright/test";
import { generateKeyPairSync, createHash, sign } from "node:crypto";

const oidc = process.env.OH_TEST_AUTH === "oidc";
const issuer = "https://identity.test/realms/test";
const client = "openhealth-test";
const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const encode = (obj: object) =>
  Buffer.from(JSON.stringify(obj)).toString("base64url");
function idToken(nonce: string) {
  const now = Math.floor(Date.now() / 1000);
  const data =
    encode({ alg: "RS256", kid: "test" }) +
    "." +
    encode({
      iss: issuer,
      aud: client,
      sub: "synthetic",
      iat: now,
      exp: now + 120,
      nonce,
    });
  return (
    data +
    "." +
    sign("RSA-SHA256", Buffer.from(data), privateKey).toString("base64url")
  );
}
type Scenario =
  | "signature"
  | "ok"
  | "state"
  | "nonce"
  | "expiry"
  | "refresh"
  | "denied"
  | "persist"
  | "reduced"
  | "no-scope";
async function mock(page: Page, scenario: Scenario = "ok") {
  const requests = {
    grants: 0,
    refresh: 0,
    logout: 0,
    patients: [] as string[],
    pacs: [] as string[],
  };
  let nonce = "",
    challenge = "";
  await page.route("**/api/fhir/Patient**", (route) => {
    const auth = route.request().headers().authorization;
    requests.patients.push(auth);
    return route.fulfill({
      status: scenario === "denied" ? 401 : 200,
      json: {
        resourceType: "Bundle",
        type: "searchset",
        total: 1,
        entry: [
          {
            resource: {
              resourceType: "Patient",
              id: "example",
              name: [{ text: "Test patient" }],
            },
          },
        ],
      },
    });
  });
  await page.route("**/dicom-web/**", (route) => {
    requests.pacs.push(route.request().headers().authorization);
    return route.fulfill({ json: [] });
  });
  await page.route("https://identity.test/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      query = url.searchParams;
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (req.method() === "OPTIONS")
      return route.fulfill({ headers, status: 204 });
    if (url.pathname.includes("/.well-known/")) {
      expect(url.pathname).toBe(
        oidc
          ? "/realms/test/.well-known/openid-configuration"
          : "/.well-known/oauth-authorization-server/realms/test",
      );
      return route.fulfill({
        headers,
        json: {
          issuer,
          authorization_endpoint: issuer + "/login",
          token_endpoint: issuer + "/token",
          jwks_uri: issuer + "/keys",
          end_session_endpoint: issuer + "/logout",
        },
      });
    }
    if (url.pathname.endsWith("/keys"))
      return route.fulfill({
        headers,
        json: {
          keys: [
            {
              ...publicKey.export({ format: "jwk" }),
              kid: "test",
              alg: "RS256",
              use: "sig",
            },
          ],
        },
      });
    if (url.pathname.endsWith("/logout")) {
      requests.logout++;
      expect(query.get("client_id")).toBe(client);
      return route.fulfill({
        status: 302,
        headers: { location: query.get("post_logout_redirect_uri")! },
      });
    }
    if (url.pathname.endsWith("/login")) {
      expect(query.get("client_id")).toBe(client);
      expect(query.get("code_challenge_method")).toBe("S256");
      expect(query.get("response_type")).toBe("code");
      expect(query.get("scope")).toBe(oidc ? "openid profile" : "health.read");
      expect(query.has("nonce")).toBe(oidc);
      nonce = query.get("nonce") ?? "";
      challenge = query.get("code_challenge")!;
      const next = new URL(query.get("redirect_uri")!);
      expect(next.href).toBe("http://127.0.0.1:4286/");
      next.searchParams.set("code", "test-code");
      next.searchParams.set(
        "state",
        scenario === "state" ? "unmatched" : query.get("state")!,
      );
      return route.fulfill({ status: 302, headers: { location: next.href } });
    }
    expect(url.pathname).toBe("/realms/test/token");
    const form = new URLSearchParams(req.postData()!);
    expect(form.get("client_id")).toBe(client);
    expect(form.has("client_secret")).toBe(false);
    if (form.get("grant_type") === "refresh_token") {
      requests.refresh++;
      expect(form.get("refresh_token")).toBe(
        requests.refresh > 1 ? "rotated-refresh" : "test-refresh",
      );
      return route.fulfill({
        headers,
        json: {
          access_token: "renewed",
          refresh_token: "rotated-refresh",
          ...(scenario === "reduced"
            ? { scope: oidc ? "openid" : "other" }
            : {}),
          token_type: "Bearer",
          expires_in: 120,
        },
      });
    }
    requests.grants++;
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code")).toBe("test-code");
    expect(
      createHash("sha256")
        .update(form.get("code_verifier")!)
        .digest("base64url"),
    ).toBe(challenge);
    return route.fulfill({
      headers,
      json: {
        access_token: "test-access",
        token_type: "Bearer",
        expires_in: scenario === "expiry" || scenario === "refresh" ? 3 : 120,
        ...(["refresh", "persist", "reduced"].includes(scenario)
          ? { refresh_token: "test-refresh" }
          : {}),
        ...(scenario === "no-scope"
          ? { scope: oidc ? "openid" : "other" }
          : {}),
        ...(oidc
          ? {
              id_token:
                idToken(scenario === "nonce" ? "wrong" : nonce) +
                (scenario === "signature" ? "AA" : ""),
            }
          : {}),
      },
    });
  });
  return requests;
}
async function start(page: Page, hash = "", remember = false) {
  await page.goto("/" + hash);
  await page.getByLabel("언어").selectOption("en");
  await expect(page).toHaveTitle("Sign in · OpenHealth");
  if (remember) await page.getByRole("checkbox").check();
  await expect(page.locator(".patient,.iv")).toHaveCount(0);
  await page
    .getByRole("button", {
      name: oidc ? "Sign in with SSO" : "Sign in",
      exact: true,
    })
    .click();
}
test("PKCE login, memory-only grant, FHIR, PACS and sign out", async ({
  page,
}) => {
  const seen = await mock(page);
  await start(page);
  await expect(page.locator(".patient")).toHaveText(/Test patient/);
  expect(seen.patients).toEqual(["Bearer test-access"]);
  expect(page.url()).toBe("http://127.0.0.1:4286/");
  expect(
    await page.evaluate(() => JSON.stringify([sessionStorage, localStorage])),
  ).not.toMatch(/test-access|test-refresh|transaction|test-code/);
  await page.getByRole("link", { name: "Imaging" }).click();
  await page.getByRole("button", { name: "PACS", exact: true }).click();
  await page.getByRole("button", { name: "Find studies" }).click();
  await expect.poll(() => seen.pacs).toEqual(["Bearer test-access"]);
  await page.keyboard.press("Escape");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator(".oh-access")).toBeVisible();
  await expect(page.locator(".iv")).toHaveCount(0);
  await expect.poll(() => seen.logout).toBe(oidc ? 1 : 0);
});
test("returns to the original imaging route without a patient query", async ({
  page,
}) => {
  const seen = await mock(page);
  await start(page, "#imaging");
  await expect(page.locator(".iv")).toBeVisible();
  expect(new URL(page.url()).hash).toBe("#imaging");
  expect(seen.patients).toEqual([]);
});
for (const scenario of ["state", "nonce", "signature"] as const) {
  if (scenario !== "state" && !oidc) continue;
  test("rejects mismatched " + scenario, async ({ page }) => {
    const seen = await mock(page, scenario);
    await start(page);
    await expect(page.getByRole("alert")).toContainText("Sign-in failed");
    expect(seen.grants).toBe(scenario === "state" ? 0 : 1);
    expect(seen.patients).toEqual([]);
    expect(new URL(page.url()).search).toBe("");
  });
}
for (const scenario of ["expiry", "denied"] as const)
  test("clears protected view on " + scenario, async ({ page }) => {
    const seen = await mock(page, scenario);
    await start(page);
    if (scenario === "expiry")
      await expect(page.locator(".patient")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("expired", {
      timeout: 8000,
    });
    await expect(page.locator(".patient")).toHaveCount(0);
    expect(seen.patients).toEqual(["Bearer test-access"]);
  });
test("refresh keeps the view and rotates the bearer token", async ({
  page,
}) => {
  const seen = await mock(page, "refresh");
  await start(page);
  await expect(page.locator(".patient")).toBeVisible();
  await expect.poll(() => seen.refresh).toBe(1);
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect.poll(() => seen.patients.at(-1)).toBe("Bearer renewed");
});

test("a callback without a pending transaction never loads protected routes", async ({
  page,
}) => {
  const seen = await mock(page);
  await page.goto("/?code=synthetic&state=unknown#imaging");
  await expect(page.getByRole("alert")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
  expect(seen.grants).toBe(0);
  expect(seen.patients).toEqual([]);
  await expect(page.locator(".iv")).toHaveCount(0);
});

test("sign-in returns to the EMR and authorizes chart searches", async ({
  page,
}) => {
  const seen = await mock(page);
  const calls: string[] = [];
  await page.route("**/api/fhir/*?patient=*", (route) => {
    const req = route.request();
    expect(new URL(req.url()).searchParams.get("patient")).toBe("example");
    calls.push(req.headers().authorization);
    return route.fulfill({
      json: { resourceType: "Bundle", type: "searchset", total: 0 },
    });
  });
  await start(page, "#emr");
  await expect(page.locator(".emr-banner")).toContainText("Test patient");
  await expect.poll(() => calls.length).toBe(8);
  expect(calls).toEqual(Array(8).fill("Bearer test-access"));
  expect(seen.patients).toEqual(["Bearer test-access"]);
  expect(new URL(page.url()).hash).toBe("#emr");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator(".oh-access")).toBeVisible();
  await expect(page.locator(".emr")).toHaveCount(0);
});

test("remembered sign-in renews with the rotated token across reloads and clears on logout", async ({
  page,
}) => {
  const seen = await mock(page, "persist");
  await start(page, "", true);
  await expect(page.locator(".patient")).toBeVisible();
  const saved = () =>
    page.evaluate(() => localStorage.getItem("openhealth.oauth.v1"));
  expect(await saved()).toBeTruthy();
  expect(await saved()).not.toMatch(
    /test-access|test-refresh|synthetic|Test patient/,
  );
  for (let i = 1; i <= 2; i++) {
    await page.reload();
    await expect(page.locator(".patient")).toBeVisible();
    expect(seen.refresh).toBe(i);
    expect(seen.patients.at(-1)).toBe("Bearer renewed");
    expect(await saved()).not.toContain("rotated-refresh");
  }
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator(".oh-access")).toBeVisible();
  expect(await saved()).toBeNull();
  await expect.poll(() => seen.logout).toBe(oidc ? 1 : 0);
  await page.reload();
  await expect(page.locator(".oh-access")).toBeVisible();
  expect(seen.refresh).toBe(2);
});
test("missing read scope prevents a directory request", async ({ page }) => {
  const seen = await mock(page, "no-scope");
  await start(page, "#emr");
  await expect(page.locator(".emr-record")).toContainText("Access denied");
  expect(seen.patients).toEqual([]);
});
test("restoring a reduced grant cannot expose the old chart", async ({
  page,
}) => {
  const seen = await mock(page, "reduced");
  await start(page, "", true);
  await expect(page.locator(".patient")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page.locator(".patient")).toHaveCount(0);
  expect(seen.refresh).toBe(1);
  expect(seen.patients).toHaveLength(1);
});
test("sign out in a second tab closes the remembered patient workspace", async ({
  page,
  context,
}) => {
  const first = await mock(page, "persist");
  await start(page, "", true);
  await expect(page.locator(".patient")).toBeVisible();
  const second = await context.newPage();
  const other = await mock(second, "persist");
  await second.goto("/");
  await expect(second.locator(".patient")).toBeVisible();
  expect(other.refresh).toBe(1);
  second.once("dialog", (d) => d.accept());
  await second.getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator(".oh-access")).toBeVisible();
  await expect(page.locator(".patient")).toHaveCount(0);
  expect(first.refresh).toBe(0);
});
test("unreadable saved credentials fail closed without requesting patients", async ({
  page,
}) => {
  const seen = await mock(page, "persist");
  await start(page, "", true);
  await expect(page.locator(".patient")).toBeVisible();
  await page.evaluate(() => {
    const key = "openhealth.oauth.v1";
    const saved = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...saved, data: "AAAA" }));
  });
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("expired");
  expect(seen.refresh).toBe(0);
  expect(seen.patients).toHaveLength(1);
  expect(
    await page.evaluate(() => localStorage.getItem("openhealth.oauth.v1")),
  ).toBeNull();
});

test("providers without a refresh credential leave a tab-only session", async ({
  page,
}) => {
  const seen = await mock(page);
  await start(page, "", true);
  await expect(page.locator(".patient")).toBeVisible();
  await expect(page.locator(".oh-auth-notice")).toContainText(
    "limited to this tab",
  );
  expect(
    await page.evaluate(() => localStorage.getItem("openhealth.oauth.v1")),
  ).toBeNull();
  await page.reload();
  await expect(page.locator(".oh-access")).toBeVisible();
  expect(seen.refresh).toBe(0);
});
