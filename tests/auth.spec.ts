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
  | "clinic"
  | "self"
  | "desk"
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
        ...(scenario === "self"
          ? { scope: (oidc ? "openid " : "") + "emr.self.read" }
          : {}),
        ...(scenario === "clinic"
          ? {
              scope:
                (oidc ? "openid profile" : "health.read") +
                " emr.read emr.write emr.self.read",
            }
          : {}),
        ...(scenario === "desk"
          ? {
              scope:
                (oidc ? "openid profile" : "health.read") +
                " emr.desk.read emr.desk.write emr.queue.read emr.followups.read",
            }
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

test("standalone clinic desk uses explicit payer scope and records a check-in without FHIR", async ({
  page,
}) => {
  const seen = await mock(page, "desk");
  const calls: string[] = [];
  await page.route("**/api/emr/v1/desk/*", async (route) => {
    const req = route.request(),
      body = req.postDataJSON(),
      op = body.operation;
    expect(req.headers().authorization).toBe("Bearer test-access");
    expect(body.patientId).toBe("pt1");
    expect(body.payerId).toBe("owner1");
    calls.push(op ?? "READ");
    const visitId = body.visitId;
    if (op) {
      expect(body.expectedVersion).toBe(0);
      expect(op).toBe("OPEN");
    }
    await route.fulfill({
      json: {
        patientId: "pt1",
        payerId: "owner1",
        version: op ? 1 : 0,
        visits: op
          ? [
              {
                visitId,
                stage: "WAITING",
                insurance: "UNSET",
                claim: "NONE",
                serviceDate: "2026-12-28",
                gross: 0,
                benefit: 0,
                nonCovered: 0,
                patientDue: 0,
                paid: 0,
                balance: 0,
              },
            ]
          : [],
        events: op
          ? [
              {
                operation: op,
                version: 1,
                visitId,
                requestId: body.requestId,
                actor: "staff",
                recordedAt: "2026-12-28T09:00:00Z",
                fields: body.fields,
              },
            ]
          : [],
      },
    });
  });
  await start(page, "#clinical");
  await page.getByLabel("Server patient ID").fill("pt1");
  await page.getByRole("button", { name: "Clinic desk" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Payer ID (explicit entry)").fill("owner1");
  await dialog
    .getByRole("button", { name: "Read desk / manual refresh" })
    .click();
  await dialog.getByLabel("serviceDate").fill("2026-12-28");
  await dialog.getByLabel("department").fill("General");
  await dialog.getByLabel("clinician").fill("Team");
  await dialog.getByRole("button", { name: "Record on server" }).click();
  await expect(dialog).toContainText("WAITING");
  expect(calls).toEqual(["READ", "OPEN"]);
  expect(seen.patients).toEqual([]);
});

import { create, toBinary, fromBinary } from "@bufbuild/protobuf";
import {
  BodyRevisionQuerySchema,
  BodyRevisionsSchema,
  type BodyInput,
  BodyRecordResultSchema,
  BodyChangeSchema,
  BodyHistorySchema,
  BodyPanelSchema,
  VisitConfirmationRequestSchema,
  VisitConfirmationReceiptSchema,
  MyMessagesSchema,
  MyReleasesSchema,
  AssignedFollowUpQuerySchema,
  AssignedFollowUpPageSchema,
  ReceptionQuerySchema,
  ReceptionPageSchema,
  MyAppointmentsSchema,
  MyBookingRequestSchema,
  MyBookingReceiptSchema,
  MyRecordsSchema,
  MyRecordsQuerySchema,
  PatientQuerySchema,
  StudyListSchema,
  StudyDetailSchema,
  ReportListSchema,
  ReportChangeSchema,
  type ReportInput,
  type Report,
  ReportQuerySchema,
  ReportSchema,
  FramePreviewQuerySchema,
  FramePreviewSchema,
  AttachmentQuerySchema,
  ReportAttachmentSchema,
  Report_Status,
} from "../src/emr/clinic_pb";
import { dicom } from "./fixtures/dicom";
const seoulTest = test.extend({ timezoneId: "Asia/Seoul" });
seoulTest(
  "clinic gRPC panel and CT draft use the selected patient without FHIR",
  async ({ page }) => {
    const seen = await mock(page, "clinic");
    let current: ReportInput | undefined, correctedBody: BodyInput | undefined;
    const revisions: Report[] = [];
    const calls: string[] = [];
    const patientId = "pt1",
      study = {
        patientId,
        studyUid: "1.2.3",
        modality: "CT",
        accession: "CT-1",
      };
    await page.route(
      "**/api/emr/v1/openhealth.clinic.v1.*/**",
      async (route) => {
        const req = route.request();
        expect(req.headers().authorization).toBe("Bearer test-access");
        const op = req.url().split("/").pop()!;
        calls.push(op);
        const data = req.postDataBuffer()!.subarray(5);
        let payload: Uint8Array;
        switch (op) {
          case "List":
            expect(fromBinary(PatientQuerySchema, data).page?.limit).toBe(100);
            payload = toBinary(
              BodyHistorySchema,
              create(BodyHistorySchema, {
                patientId,
                panels: [
                  {
                    patientId,
                    panelId: "prior",
                    version: 1,
                    input: {
                      source: "manual",
                      measuredAt: "2020-01-01T00:00:00Z",
                      values: [{ metric: 3, unit: "%", decimalValue: "24.7" }],
                    },
                  },
                ],
              }),
            );
            break;
          case "RecordOrMatch": {
            const cmd = fromBinary(BodyChangeSchema, data);
            expect(cmd.input).toMatchObject({
              deviceId: "scale",
              testId: "external",
              source: "InBody",
            });
            expect(cmd.revision?.expectedVersion).toBe(0);
            payload = toBinary(
              BodyRecordResultSchema,
              create(BodyRecordResultSchema, {
                requestId: cmd.revision!.requestId,
                outcome: 2,
                panel: {
                  patientId,
                  panelId: "remote-panel",
                  version: 7,
                  input: {
                    ...cmd.input!,
                    values: [{ ...cmd.input!.values[0], decimalValue: "19.6" }],
                  },
                },
              }),
            );
            break;
          }
          case "ListRevisions": {
            const q = fromBinary(BodyRevisionQuerySchema, data);
            expect(q).toMatchObject({
              patientId,
              panelId: "remote-panel",
              expectedVersion: 8,
              page: { limit: 100 },
            });
            const older = q.page?.token === "older";
            payload = toBinary(
              BodyRevisionsSchema,
              create(BodyRevisionsSchema, {
                patientId,
                panelId: q.panelId,
                currentVersion: 8,
                page: {
                  number: older ? 2 : 1,
                  snapshotId: "rev",
                  previousToken: older ? "back" : "",
                  nextToken: older ? "" : "older",
                },
                prior: [
                  {
                    patientId,
                    panelId: q.panelId,
                    version: older ? 6 : 7,
                    input: {
                      ...correctedBody!,
                      values: [
                        {
                          ...correctedBody!.values[0],
                          decimalValue: older ? "0" : "19.6",
                        },
                      ],
                    },
                  },
                ],
              }),
            );
            break;
          }
          case "Correct": {
            const cmd = fromBinary(BodyChangeSchema, data);
            expect(cmd.input).toMatchObject({
              deviceId: "scale",
              testId: "external",
              source: "InBody",
            });
            expect(cmd.input?.values[0].decimalValue).toBe("21.4");
            correctedBody = cmd.input;
            expect(cmd.panelId).toBe("remote-panel");
            expect(cmd.revision).toMatchObject({
              patientId,
              expectedVersion: 7,
              reason: "rechecked",
            });
            payload = toBinary(
              BodyPanelSchema,
              create(BodyPanelSchema, {
                patientId,
                panelId: cmd.panelId,
                version: 8,
                input: cmd.input,
              }),
            );
            break;
          }
          case "Record": {
            const cmd = fromBinary(BodyChangeSchema, data);
            expect(cmd.revision?.patientId).toBe(patientId);
            expect(cmd.input?.values[0].decimalValue).toBe("22.7");
            expect(cmd.input?.weightChangeKg).toBe("-2");
            expect(cmd.input?.measuredAt).toBe("2026-01-01T00:01:00+09:00");
            payload = toBinary(
              BodyPanelSchema,
              create(BodyPanelSchema, {
                patientId,
                panelId: "m1",
                version: 1,
                input: cmd.input,
              }),
            );
            break;
          }
          case "ListStudies":
          case "ListWorklist": {
            const q = fromBinary(PatientQuerySchema, data);
            const staff = op === "ListStudies";
            expect(q.patientId).toBe(patientId);
            expect(q.studyUid).toBe(staff ? "" : study.studyUid);
            expect(q.page?.limit).toBe(100);
            const older = q.page?.token === "next";
            expect(q.page?.snapshotId).toBe(older ? op : "");
            const page = {
              number: older ? 2 : 1,
              snapshotId: op,
              nextToken: older ? "" : "next",
              previousToken: older ? "back" : "",
            };
            payload = staff
              ? toBinary(
                  StudyListSchema,
                  create(StudyListSchema, {
                    patientId,
                    page,
                    studies: [
                      older
                        ? { ...study, studyUid: "9.9", accession: "CT-2" }
                        : study,
                    ],
                  }),
                )
              : toBinary(
                  ReportListSchema,
                  create(ReportListSchema, {
                    patientId,
                    studyUid: study.studyUid,
                    page,
                    reports: [
                      {
                        patientId,
                        reportId: older ? "pre" : "latest",
                        version: 1,
                        status: 1,
                        input: {
                          studyUid: study.studyUid,
                          impression: older ? "past summary" : "first summary",
                        },
                      },
                    ],
                  }),
                );
            break;
          }
          case "ReadFramePreview": {
            const q = fromBinary(FramePreviewQuerySchema, data);
            expect(q).toMatchObject({
              patientId,
              studyUid: study.studyUid,
              frame: { seriesUid: "1.2.3.4", sopUid: "1.2.3.4.2" },
            });
            if (!q.frame) throw Error();
            payload = toBinary(
              FramePreviewSchema,
              create(FramePreviewSchema, {
                identity: q,
                frameCount: 2,
                width: 64,
                height: 32,
                gridFingerprint: "grid",
                gray8: new Uint8Array(64 * 32).fill(
                  q.frame.frameNumber === 1 ? 70 : 190,
                ),
                points:
                  q.frame.frameNumber === 1
                    ? [
                        {
                          x: 12,
                          y: 8,
                          annotation: {
                            patientId,
                            annotationId: "note1",
                            version: 1,
                            input: {
                              studyUid: q.studyUid,
                              frame: q.frame,
                              gridFingerprint: "grid",
                              label: "First frame only",
                            },
                          },
                        },
                      ]
                    : [],
              }),
            );
            break;
          }
          case "OpenStudy":
            payload = toBinary(
              StudyDetailSchema,
              create(StudyDetailSchema, {
                study,
                annotations: [
                  {
                    patientId,
                    annotationId: "roi1",
                    version: 1,
                    roiReview: 3,
                    input: {
                      studyUid: "1.2.3",
                      label: "ROI-A",
                      frame: {
                        seriesUid: "1.2.3.4",
                        sopUid: "1.2.3.4.2",
                        frameNumber: 1,
                      },
                    },
                  },
                ],
                keyImages: [
                  { seriesUid: "1.2.3.4", sopUid: "1.2.3.4.2", frameNumber: 1 },
                  { seriesUid: "1.2.3.4", sopUid: "1.2.3.4.2", frameNumber: 2 },
                ],
              }),
            );
            break;
          case "ReadHistory": {
            expect(fromBinary(ReportQuerySchema, data)).toMatchObject({
              patientId,
              studyUid: study.studyUid,
              reportId: "r1",
              expectedVersion: 5,
            });
            payload = toBinary(
              ReportListSchema,
              create(ReportListSchema, {
                patientId,
                studyUid: study.studyUid,
                reports: revisions,
              }),
            );
            break;
          }
          case "ReadAttachment": {
            const identity = fromBinary(AttachmentQuerySchema, data);
            expect(identity).toMatchObject({
              patientId,
              studyUid: study.studyUid,
              reportId: "r1",
            });
            expect([1, 4, 5]).toContain(identity.version);
            expect(identity.attachmentRef).toBe(
              identity.version === 5 ? "att2" : "att1",
            );
            payload = toBinary(
              ReportAttachmentSchema,
              create(ReportAttachmentSchema, {
                identity,
                pdf: Buffer.from(
                  identity.version === 5
                    ? "%PDF-1.7\nnew\n%%EOF"
                    : "%PDF-1.7\n%%EOF",
                ),
              }),
            );
            break;
          }
          case "SaveDraft": {
            const cmd = fromBinary(ReportChangeSchema, data);
            expect(cmd.input?.studyUid).toBe(study.studyUid);
            expect(cmd.input?.findings[0]?.text).toBe("synthetic finding");
            expect(cmd.input?.findings[0]?.frames[0]?.sopUid).toBe("1.2.3.4.2");
            expect(cmd.input?.findings[1]?.text).toBe("other finding");
            expect(Buffer.from(cmd.newPdf).toString()).toBe("%PDF-1.7\n%%EOF");
            expect(cmd.input?.recommendation).toBe("synthetic recommendation");
            if (cmd.input) current = { ...cmd.input, attachmentRefs: ["att1"] };
            payload = toBinary(
              ReportSchema,
              create(ReportSchema, {
                patientId,
                reportId: "r1",
                status: Report_Status.DRAFT,
                canPublishPreliminary: true,
                canIssue: false,
                version: 1,
                pdfRequestId: cmd.revision?.requestId,
                input: current,
              }),
            );
            break;
          }
          case "PublishPreliminary":
          case "Issue":
          case "Acknowledge":
          case "RecordNotification":
          case "AppendAddendum":
          case "Amend": {
            const cmd = fromBinary(ReportChangeSchema, data);
            expect(cmd.reportId).toBe("r1");
            expect(cmd.revision?.patientId).toBe(patientId);
            expect(cmd.revision?.expectedVersion).toBe(
              op === "PublishPreliminary"
                ? 1
                : op === "Issue"
                  ? 2
                  : op === "Acknowledge"
                    ? 3
                    : op === "Amend"
                      ? 4
                      : op === "RecordNotification"
                        ? 6
                        : 5,
            );
            if (op === "RecordNotification") {
              expect(cmd.notification).toMatchObject({
                contentVersion: 6,
                recipient: "referrer",
                channel: "phone",
                requestId: cmd.revision?.requestId,
              });
              expect(cmd.input).toBeUndefined();
            }
            if (op === "Acknowledge") expect(cmd.acknowledgeVersion).toBe(3);
            if (op === "AppendAddendum") {
              expect(cmd.input).toBeUndefined();
              expect(cmd.newPdf.length).toBe(0);
              expect(cmd.addendumText).toBe("extra finding");
            }
            if (op === "Amend") {
              expect(cmd.revision?.reason).toBe("correction");
              expect(cmd.input?.attachmentRefs).toEqual([]);
              expect(Buffer.from(cmd.newPdf).toString()).toContain("new");
              if (cmd.input)
                current = { ...cmd.input, attachmentRefs: ["att2"] };
            }
            payload = toBinary(
              ReportSchema,
              create(ReportSchema, {
                patientId,
                reportId: "r1",
                status:
                  op === "PublishPreliminary"
                    ? Report_Status.PRELIMINARY
                    : op === "Amend" ||
                        op === "AppendAddendum" ||
                        op === "RecordNotification"
                      ? Report_Status.AMENDED
                      : Report_Status.FINAL,
                pdfRequestId: op === "Amend" ? cmd.revision?.requestId : "",
                reason: cmd.revision?.reason,
                canIssue: op === "PublishPreliminary",
                canAppendAddendum: true,
                notifications: cmd.notification ? [cmd.notification] : [],
                contentVersion:
                  op === "RecordNotification"
                    ? 6
                    : op === "Acknowledge"
                      ? 3
                      : cmd.revision!.expectedVersion + 1,
                acknowledgedBy: op === "Acknowledge" ? "referrer" : "",
                acknowledgedVersion: op === "Acknowledge" ? 3 : 0,
                addenda:
                  op === "AppendAddendum" || op === "RecordNotification"
                    ? [
                        {
                          version: 6,
                          text: "extra finding",
                          signedBy: "reader",
                          signedAt: "2026-12-28T00:00:00Z",
                        },
                      ]
                    : [],
                signedBy: op === "PublishPreliminary" ? "" : "reader",
                signedAt:
                  op === "PublishPreliminary" ? "" : "2026-12-28T00:00:00Z",
                version: cmd.revision!.expectedVersion + 1,
                acknowledgedAt:
                  op === "Acknowledge" ? "2026-12-28T01:00:00Z" : "",
                input: current,
              }),
            );
            break;
          }
          default:
            throw Error(op);
        }
        if (
          [
            "SaveDraft",
            "PublishPreliminary",
            "Issue",
            "Acknowledge",
            "Amend",
          ].includes(op)
        )
          revisions.push(fromBinary(ReportSchema, payload));
        function frame(flag: number, bytes: Uint8Array) {
          const h = Buffer.alloc(5);
          h[0] = flag;
          h.writeUInt32BE(bytes.length, 1);
          return Buffer.concat([h, bytes]);
        }
        await route.fulfill({
          contentType: "application/grpc-web+proto",
          body: Buffer.concat([
            frame(0, payload),
            frame(128, Buffer.from("grpc-status: 0\r\n")),
          ]),
        });
      },
    );
    await page.route("**/dicom-web/**", async (route) => {
      const req = route.request();
      expect(req.headers().authorization).toBe("Bearer test-access");
      const path = new URL(req.url()).pathname;
      expect(path.startsWith("/dicom-web/studies/1.2.3/series")).toBe(true);
      if (path.endsWith("/series"))
        return route.fulfill({
          json: [
            {
              "0020000E": { Value: ["1.2.3.4"] },
              "00080060": { Value: ["CT"] },
            },
          ],
        });
      if (path.endsWith("/instances"))
        return route.fulfill({
          json: [1, 2, 3].map((i) => ({
            "00080018": { Value: ["1.2.3.4." + i] },
          })),
        });
      return route.fulfill({
        contentType: "application/dicom",
        body: dicom(Number(path.slice(-1))).buffer,
      });
    });
    await start(page, "#clinical");
    await page.getByLabel("Server patient ID").fill(patientId);
    await page.getByRole("button", { name: "Integrated EMR server" }).click();
    const d = page.getByRole("dialog");
    await d.getByRole("button", { name: "Body composition" }).click();
    await d
      .locator("input")
      .and(page.getByLabel(/FAT_PERCENT/))
      .fill("22.7");
    await d.getByText("Targets (kg)").click();
    await d.getByLabel("Weight adjustment").fill("-2");
    await d.locator('input[type="datetime-local"]').fill("2026-01-01T00:01");
    await d.getByRole("button", { name: "Record measurements" }).click();
    await expect(d).toContainText("22.7");
    await expect(d).toContainText("-2 %p");
    await expect(d.locator("strong").filter({ hasText: "m1" })).toContainText(
      "2026-01-01T00:01:00+09:00",
    );
    const metric = d.locator("input").and(page.getByLabel(/FAT_PERCENT/));
    await metric.fill("21.4");
    await d.getByLabel("Measurement source").fill("InBody");
    await d.getByLabel("External test ID").fill("external");
    const record = d.getByRole("button", { name: "Record measurements" });
    await expect(record).toBeDisabled();
    await d.getByLabel("Device ID", { exact: true }).fill("scale");
    await record.click();
    await expect(
      d.getByRole("region", { name: "Existing measurement" }),
    ).toContainText("19.6");
    await expect(metric).toHaveValue("21.4");
    await expect(record).toBeDisabled();
    page.once("dialog", (dialog) => dialog.accept());
    await d
      .getByRole("button", { name: "Open saved values for correction" })
      .click();
    await expect(metric).toHaveValue("19.6");
    await metric.fill("21.4");
    await d.getByPlaceholder("Reason").fill("rechecked");
    await d.getByRole("button", { name: "Correct", exact: true }).click();
    await expect(d).toContainText("remote-panel v8");
    await d
      .getByRole("button", { name: "Revision history · remote-panel" })
      .click();
    const revisionsView = d.getByRole("region", {
      name: "Measurement comparison",
    });
    await expect(revisionsView).toContainText("Previous v7");
    await expect(revisionsView).toContainText("Current saved v8");
    await expect(revisionsView).toContainText("19.6 %");
    await revisionsView.getByText("Next page").click();
    await expect(revisionsView).toContainText("Previous v6");
    await expect(revisionsView).toContainText("0 %");
    await revisionsView.getByText("Close history").click();
    await d.getByRole("button", { name: "Imaging and reports" }).click();
    await expect(d.getByRole("button", { name: /CT-1/ })).toBeVisible();
    expect(calls).not.toContain("ListWorklist");
    await d.getByRole("button", { name: /CT-1/ }).click();
    await d.getByRole("button", { name: "List DICOM series" }).click();
    await d.getByRole("button", { name: /Open in viewer/ }).click();
    await expect(
      page.locator(".iv canvas[data-rendered]").first(),
    ).toBeVisible();
    await expect(page.locator(".iv header")).toContainText("1.2.3.4");
    const priorCalls = [...calls];
    await page.locator(".iv .rv-open").click();
    await page.getByRole("button", { name: "Ellipse", exact: true }).click();
    const area = page.getByLabel("Reference study · Edit region");
    await area.scrollIntoViewIfNeeded();
    const bounds = (await area.boundingBox())!;
    await page.mouse.move(
      bounds.x + bounds.width * 0.2,
      bounds.y + bounds.height * 0.2,
    );
    await page.mouse.down();
    await page.mouse.move(
      bounds.x + bounds.width * 0.7,
      bounds.y + bounds.height * 0.7,
      { steps: 6 },
    );
    await page.mouse.up();
    await page.getByLabel("Review status").selectOption("검토 완료");
    await expect(page.locator(".rv aside")).toContainText("ROI reviewed only");
    await page
      .locator(".rv-tools")
      .getByRole("button", { name: "Viewer", exact: true })
      .click();
    await page.locator(".iv header button").first().click();
    expect(calls).toEqual(priorCalls);
    await expect(d).toContainText("ROI reviewed (annotation only)");
    await expect(d).toContainText("DRAFT v1");
    await expect(
      d.getByRole("button", { name: "Acknowledge", exact: true }),
    ).toHaveCount(0);
    const instanceResponses: string[] = [];
    page.on("response", (res) => {
      if (res.url().includes("/instances/")) instanceResponses.push(res.url());
    });
    await d
      .getByRole("button", { name: /Open referenced instance.*#1/ })
      .click();
    await expect(
      page.locator(".iv canvas[data-rendered]").first(),
    ).toBeVisible();
    expect(instanceResponses).toHaveLength(1);
    expect(instanceResponses[0]).toMatch(/instances\/1\.2\.3\.4\.2$/);
    await page.locator(".iv header button").first().click();
    await d.getByLabel("Findings").fill("synthetic finding");
    await d.getByText("Location, size and evidence").click();
    await d.getByRole("button", { name: /Link frame.*#1/ }).click();
    await d.getByRole("button", { name: /Link frame.*#2/ }).click();
    await d.getByRole("button", { name: /Preview frame.*#1/ }).click();
    const preview = d.getByRole("figure", { name: "Evidence frame" });
    await expect(preview).toContainText("First frame only");
    await expect(preview.locator("canvas")).toBeVisible();
    await d.getByRole("button", { name: /Preview frame.*#2/ }).click();
    await expect(preview).toContainText("#2/2");
    await expect(preview).not.toContainText("First frame only");
    await d.getByRole("button", { name: "Close preview" }).click();
    await expect(preview).toHaveCount(0);
    await d.getByRole("button", { name: "Add finding" }).click();
    await d.getByLabel("Finding 2").fill("other finding");
    await d.getByLabel("Recommendation").fill("synthetic recommendation");
    await d.getByLabel("Impression").fill("synthetic impression");
    await d.getByLabel(/Upload PDF on save/).setInputFiles({
      name: "test.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7\n%%EOF"),
    });
    await d
      .getByRole("navigation", { name: "Study pages" })
      .getByText("Next page")
      .click();
    await expect(d).toContainText("CT-2");
    await expect(d).toContainText("first summary");
    page.once("dialog", (dialog) => dialog.dismiss());
    await d.getByRole("button", { name: /CT-2/ }).click();
    await d
      .getByRole("navigation", { name: "Report pages" })
      .getByText("Next page")
      .click();
    await expect(d).toContainText("past summary");
    await expect(d.getByLabel("Impression")).toHaveValue(
      "synthetic impression",
    );
    await expect(d.getByLabel("Finding 2")).toHaveValue("other finding");
    await d.getByRole("button", { name: "Save draft" }).click();
    const saved = page.waitForEvent("download");
    await d.getByRole("button", { name: /PDF v1/ }).click();
    expect((await saved).suggestedFilename()).toBe("Report-v1-1.pdf");
    await expect(
      d.getByRole("button", { name: "Issue report" }),
    ).toBeDisabled();
    page.once("dialog", (dialog) => dialog.accept());
    await d.getByRole("button", { name: "Publish preliminary" }).click();
    await expect(d).toContainText("PRELIMINARY");
    await expect(d.getByLabel("Impression")).toBeDisabled();
    await expect(d.getByRole("button", { name: "Issue report" })).toBeEnabled();
    page.once("dialog", (d) => d.accept());
    await d.getByRole("button", { name: "Issue report" }).click();
    const ack = d.getByRole("button", { name: "Acknowledge" });
    await ack.click();
    await expect(ack).toBeDisabled();
    await d.getByLabel("Keep in next version").uncheck();
    await d.getByLabel(/Upload PDF on save/).setInputFiles({
      name: "replacement.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7\nnew\n%%EOF"),
    });
    await d.getByLabel("Impression").fill("corrected impression");
    await d.getByPlaceholder("Reason").fill("correction");
    await d.getByRole("button", { name: "Amend", exact: true }).click();
    await expect(ack).toBeEnabled();
    await expect(d).toContainText("corrected impression");
    await d.getByRole("button", { name: "Report history" }).click();
    const compare = d.getByRole("region", { name: "Report comparison" });
    await expect(compare).toContainText("Previous v4");
    await expect(compare).toContainText("synthetic impression");
    await expect(compare).toContainText("corrected impression");
    await expect(compare).toContainText("Kept 0 · Added 1 · Removed 1");
    for (const version of [4, 5]) {
      const download = page.waitForEvent("download");
      await compare
        .getByRole("button", { name: "PDF v" + version + " · 1" })
        .click();
      expect((await download).suggestedFilename()).toBe(
        "Report-v" + version + "-1.pdf",
      );
    }
    await compare.getByLabel("Compare revision").selectOption("3");
    await expect(compare).toContainText("Previous v1");
    await compare.getByRole("button", { name: "Close comparison" }).click();
    const append = d.getByRole("button", { name: "Append addendum" });
    await expect(append).toBeDisabled();
    await d.getByLabel("Addendum text").fill("extra finding");
    await expect(ack).toBeDisabled();
    page.once("dialog", (d) => d.accept());
    await append.click();
    await expect(d).toContainText("Addendum v6");
    await expect(d).toContainText("No current notification");
    await d.getByPlaceholder("Recipient").fill(" referrer ");
    await d.getByPlaceholder("Channel").fill("phone");
    await expect(ack).toBeDisabled();
    await d.getByRole("button", { name: "Record notification" }).click();
    await expect(d).toContainText("Current notification recorded");
    await expect(d).toContainText("v6 · referrer · phone");
    await expect(ack).toBeEnabled();
    expect(calls.slice(7, 9).sort()).toEqual(["ListWorklist", "OpenStudy"]);
    expect([...calls.slice(0, 7), ...calls.slice(9)]).toEqual([
      "List",
      "Record",
      "RecordOrMatch",
      "Correct",
      "ListRevisions",
      "ListRevisions",
      "ListStudies",
      "ReadFramePreview",
      "ReadFramePreview",
      "ListStudies",
      "ListWorklist",
      "SaveDraft",
      "ReadAttachment",
      "PublishPreliminary",
      "Issue",
      "Acknowledge",
      "Amend",
      "ReadHistory",
      "ReadAttachment",
      "ReadAttachment",
      "AppendAddendum",
      "RecordNotification",
    ]);
    expect(seen.patients).toEqual([]);
  },
);

import {
  ScreeningResultSchema,
  ScreeningQuerySchema,
  FollowUpListSchema,
  FollowUpTaskSchema,
  FollowUpChangeSchema,
  FollowUpChange_Action as Action,
} from "../src/emr/clinic_pb";
test("clinic follow-up schedule, reschedule and visit completion", async ({
  page,
}) => {
  const seen = await mock(page, "clinic");
  const patientId = "pt1",
    source = {
      patientId,
      kind: 1,
      version: 2,
      recordId: "screening1",
      title: "Screening A",
    };
  const actions: number[] = [];
  let dueDate = "";
  await page.route(
    "**/api/emr/v1/openhealth.clinic.v1.FollowUpService/*",
    async (route) => {
      const req = route.request();
      expect(req.headers().authorization).toBe("Bearer test-access");
      let data: Uint8Array;
      if (req.url().endsWith("/ReadScreeningResult")) {
        const q = fromBinary(
          ScreeningQuerySchema,
          req.postDataBuffer()!.subarray(5),
        );
        expect(q).toMatchObject({
          patientId,
          screeningId: "screening1",
          version: 2,
        });
        data = toBinary(
          ScreeningResultSchema,
          create(ScreeningResultSchema, {
            identity: q,
            screeningDate: "2026-12-27",
            summary: "Screening summary",
            bodyCitations: [
              {
                cited: {
                  patientId,
                  panelId: "b1",
                  version: 1,
                  input: {
                    source: "manual",
                    measuredAt: "2026-12-27T07:00:00Z",
                    screeningId: q.screeningId,
                    values: [{ metric: 1, unit: "kg", decimalValue: "61" }],
                  },
                },
                latest: {
                  patientId,
                  panelId: "b1",
                  version: 2,
                  reason: "corrected",
                  input: {
                    source: "manual",
                    measuredAt: "2026-12-27T07:00:00Z",
                    screeningId: q.screeningId,
                    values: [{ metric: 1, unit: "kg", decimalValue: "62" }],
                  },
                },
              },
            ],
            recommendation: "Follow-up plan",
            reports: [
              {
                study: { patientId, studyUid: "1.2.3", modality: "CT" },
                report: {
                  patientId,
                  reportId: "r1",
                  version: 6,
                  contentVersion: 4,
                  status: 4,
                  signedBy: "reader",
                  signedAt: "2026-12-27T09:00:00Z",
                  input: {
                    studyUid: "1.2.3",
                    impression: "CT result",
                    findings: [{ text: "Finding A" }],
                  },
                  addenda: [
                    {
                      text: "Review note",
                      version: 4,
                      signedBy: "reader",
                      signedAt: "2026-12-27T09:00:00Z",
                    },
                  ],
                },
              },
            ],
          }),
        );
      } else if (req.url().endsWith("/ListFollowUps"))
        data = toBinary(
          FollowUpListSchema,
          create(FollowUpListSchema, {
            patientId,
            clinicDate: "2026-12-28",
            sources: [source],
          }),
        );
      else {
        const c = fromBinary(
          FollowUpChangeSchema,
          req.postDataBuffer()!.subarray(5),
        );
        expect(c.revision?.expectedVersion).toBe(actions.length);
        expect(c.source?.version).toBe(2);
        expect(c.revision?.patientId).toBe(patientId);
        expect(c.revision?.requestId).toBeTruthy();
        if (c.action === Action.RESCHEDULE)
          expect(c.revision?.reason).toBe("later");
        actions.push(c.action);
        dueDate = c.dueDate || dueDate;
        data = toBinary(
          FollowUpTaskSchema,
          create(FollowUpTaskSchema, {
            patientId,
            taskId: "FU1",
            eligibleVisits:
              c.action === Action.COMPLETE
                ? []
                : [{ patientId, visitId: "visit1", visitDate: "2026-12-28" }],
            version: actions.length,
            source,
            assignee: "team",
            dueDate,
            state: c.action === Action.COMPLETE ? 2 : 1,
            visitId: c.visitId,
            reason: c.revision?.reason,
          }),
        );
      }
      function frame(flag: number, bytes: Uint8Array) {
        const h = Buffer.alloc(5);
        h[0] = flag;
        h.writeUInt32BE(bytes.length, 1);
        return Buffer.concat([h, bytes]);
      }
      await route.fulfill({
        contentType: "application/grpc-web+proto",
        body: Buffer.concat([
          frame(0, data),
          frame(128, Buffer.from("grpc-status: 0\r\n")),
        ]),
      });
    },
  );
  await start(page, "#clinical");
  await page.getByLabel("Server patient ID").fill(patientId);
  await page.getByRole("button", { name: "Integrated EMR server" }).click();
  const d = page.getByRole("dialog");
  const button = (name: string) => d.getByRole("button", { name, exact: true });
  await button("Follow-ups").click();
  await expect(d).not.toContainText("CT result");
  await button("View screening result").click();
  const result = d.getByRole("region", { name: "Screening result" });
  await expect(result).toContainText("CT result");
  await expect(result).toContainText("Review note");
  await expect(result).toContainText("Cited measurement v1");
  await expect(result).toContainText("Latest measurement v2");
  await expect(result).toContainText("61 kg");
  await expect(result).toContainText("62 kg");
  await expect(result).toContainText("Linked follow-ups · 0");
  await button("Schedule follow-up").click();
  await d.getByLabel("Assigned to").fill("team");
  await d.getByLabel("Due date").fill("2026-12-27");
  await button("Save follow-up").click();
  await expect(d).toContainText("Overdue 1");
  await expect(result).toContainText("Linked follow-ups · 1");
  await button("Reschedule").click();
  await expect(button("Save follow-up")).toBeDisabled();
  await d.getByLabel("Reason").fill("later");
  await d.getByLabel("Due date").fill("2026-12-29");
  await button("Save follow-up").click();
  await expect(d).toContainText("Overdue 0");
  await button("Complete").click();
  await expect(button("Save follow-up")).toBeDisabled();
  await expect(d.getByLabel("Follow-up visit")).toHaveValue("");
  await d.getByLabel("Follow-up visit").selectOption("visit1");
  await button("Save follow-up").click();
  await expect(d).toContainText("COMPLETED");
  await expect(result).toContainText("Completed visit1");
  await button("Close result").click();
  await expect(result).toHaveCount(0);
  await expect(button("Reschedule")).toHaveCount(0);
  expect(actions).toEqual([
    Action.SCHEDULE,
    Action.RESCHEDULE,
    Action.COMPLETE,
  ]);
  expect(seen.patients).toEqual([]);
});

test("clinic self records stay separate from the selected staff chart", async ({
  page,
}) => {
  await mock(page, "clinic");
  let requests = 0;
  await page.route(
    "**/openhealth.clinic.v1.PatientRecordsService/ReadMyRecords",
    async (route) => {
      const req = route.request();
      const q = fromBinary(
        MyRecordsQuerySchema,
        req.postDataBuffer()!.subarray(5),
      );
      expect(q.page?.limit).toBe(100);
      expect(q.page?.token).toBe(["", "older", "newer", ""][requests]);
      expect(q.page?.snapshotId).toBe(["", "s1", "s1", ""][requests]);
      expect(req.headers().authorization).toBe("Bearer test-access");
      requests++;
      const patientId = "self";
      const second = requests === 2;
      const payload = toBinary(
        MyRecordsSchema,
        create(MyRecordsSchema, {
          patientId,
          page: {
            number: second ? 2 : 1,
            snapshotId: "s1",
            previousToken: second ? "newer" : "",
            nextToken: second ? "" : "older",
          },
          measurements: Array.from({ length: 99 }, (_, i) => ({
            patientId,
            panelId: (second ? "old" : "own") + i,
            measuredAt: "2026-12-29T00:00:00+09:00",
            source: "manual",
            values: [
              { metric: 1, decimalValue: second ? "51.3" : "62.5", unit: "kg" },
            ],
          })),
          reports: [
            {
              patientId: requests < 4 ? patientId : "other",
              reportId: "r",
              version: 2,
              title: "Released result",
              summary: "Personal summary",
              releasedAt: "2026-12-29T01:00:00+09:00",
            },
          ],
        }),
      );
      const frame = (flag: number, bytes: Uint8Array) => {
        const header = Buffer.alloc(5);
        header[0] = flag;
        header.writeUInt32BE(bytes.length, 1);
        return Buffer.concat([header, bytes]);
      };
      await route.fulfill({
        contentType: "application/grpc-web+proto",
        body: Buffer.concat([
          frame(0, payload),
          frame(128, Buffer.from("grpc-status: 0\r\n")),
        ]),
      });
    },
  );
  await page.route(
    "**/openhealth.clinic.v1.PatientRecordsService/{ListMyAppointments,ListMyMessages,ListMyReleases,ChangeMyAppointment,RequestVisitConfirmation}",
    async (route) => {
      const req = route.request();
      expect(req.headers().authorization).toBe("Bearer test-access");
      const raw = req.postDataBuffer()!.subarray(5);
      const request = req.url().endsWith("/RequestVisitConfirmation")
        ? fromBinary(VisitConfirmationRequestSchema, raw)
        : undefined;
      const booking = req.url().endsWith("/ChangeMyAppointment")
        ? fromBinary(MyBookingRequestSchema, raw)
        : undefined;
      if (booking) {
        expect(booking.requestId).toBeTruthy();
        expect(booking.offerId).toBe("o" + booking.action);
        expect(booking.slotVersion).toBe(booking.action === 3 ? 0 : 5);
        expect(booking.appointmentVersion).toBe(booking.action === 1 ? 0 : 1);
      } else if (request) {
        expect(request.appointmentId).toBe("a2");
        expect(request.expectedVersion).toBe(4);
        expect(request.requestId).toBeTruthy();
      } else
        expect(
          raw.equals(
            Buffer.from(
              toBinary(
                MyRecordsQuerySchema,
                create(MyRecordsQuerySchema, { page: { limit: 100 } }),
              ),
            ),
          ),
        ).toBe(true);
      const patientId = "self";
      const offers = ([1, 2, 3] as const).map((action) => ({
        patientId,
        offerId: "o" + action,
        action,
        appointmentId: action === 1 ? "" : "a1",
        appointmentVersion: action === 1 ? 0 : 1,
        slotId: action === 3 ? "" : "slot",
        slotVersion: action === 3 ? 0 : 5,
        clinic: "Clinic A",
        service: "Checkup",
        startsAt:
          action === 3
            ? "2026-12-29T09:00:00+09:00"
            : "2026-12-30T10:00:00+09:00",
        endsAt:
          action === 3
            ? "2026-12-29T09:30:00+09:00"
            : "2026-12-30T10:30:00+09:00",
      }));
      const payload = booking
        ? toBinary(
            MyBookingReceiptSchema,
            create(MyBookingReceiptSchema, {
              patientId,
              request: booking,
              appointment: {
                ...offers[booking.action - 1],
                appointmentId: booking.appointmentId || "new",
                version: 2,
                state: booking.action === 3 ? 3 : 1,
              },
            }),
          )
        : request
          ? toBinary(
              VisitConfirmationReceiptSchema,
              create(VisitConfirmationReceiptSchema, {
                patientId,
                request,
                reference: "VC-100",
                receivedAt: "2026-12-29T09:00:00+09:00",
              }),
            )
          : req.url().endsWith("/ListMyReleases")
            ? toBinary(
                MyReleasesSchema,
                create(MyReleasesSchema, {
                  patientId,
                  page: { number: 1, snapshotId: "releases" },
                  events: [
                    {
                      patientId,
                      eventId: "r2",
                      action: 2,
                      kind: 2,
                      version: 3,
                      occurredAt: "2026-12-29T09:00:00Z",
                    },
                    {
                      patientId,
                      eventId: "r1",
                      action: 1,
                      kind: 1,
                      version: 1,
                      occurredAt: "2026-12-28T09:00:00Z",
                    },
                  ],
                }),
              )
            : req.url().endsWith("/ListMyMessages")
              ? toBinary(
                  MyMessagesSchema,
                  create(MyMessagesSchema, {
                    patientId,
                    page: { number: 1, snapshotId: "inbox" },
                    messages: [
                      {
                        patientId,
                        messageId: "message1",
                        sender: "Clinic A",
                        subject: "Visit details",
                        text: "<b>Reception</b> & desk",
                        releasedAt: "2026-12-29T09:00:00+09:00",
                      },
                    ],
                  }),
                )
              : toBinary(
                  MyAppointmentsSchema,
                  create(MyAppointmentsSchema, {
                    patientId,
                    page: { snapshotId: "appointments", number: 1 },
                    offers,
                    appointments: [
                      {
                        patientId,
                        appointmentId: "a1",
                        version: 1,
                        startsAt: "2026-12-29T09:00:00+09:00",
                        endsAt: "2026-12-29T09:30:00+09:00",
                        clinic: "Clinic A",
                        service: "Checkup",
                        state: 2,
                        location: "Room 2",
                      },
                      {
                        patientId,
                        appointmentId: "a2",
                        version: 4,
                        clinic: "Clinic B",
                        service: "Visit",
                        startsAt: "2026-12-20T09:00:00+09:00",
                        endsAt: "2026-12-20T09:30:00+09:00",
                        state: 4,
                        canRequestConfirmation: true,
                      },
                    ],
                  }),
                );
      const frame = (flag: number, bytes: Uint8Array) => {
        const header = Buffer.alloc(5);
        header[0] = flag;
        header.writeUInt32BE(bytes.length, 1);
        return Buffer.concat([header, bytes]);
      };
      await route.fulfill({
        contentType: "application/grpc-web+proto",
        body: Buffer.concat([
          frame(0, payload),
          frame(128, Buffer.from("grpc-status: 0\r\n")),
        ]),
      });
    },
  );
  await start(page, "#clinical");
  const staff = page.getByLabel("Server patient ID");
  await staff.fill("staff-selected");
  await page.getByRole("button", { name: "My records", exact: true }).click();
  const view = page.getByRole("region", { name: "My health records" });
  await view.getByText("Load my records").click();
  await expect(view).toContainText("62.5");
  await view.getByText(/Released result/).click();
  await staff.fill("another");
  await expect(view.getByText("Personal summary")).toBeVisible();
  expect(requests).toBe(1);
  await expect(view.locator("tbody tr")).toHaveCount(99);
  await view.getByText("Next page").click();
  await expect(view).toContainText("51.3");
  await expect(view).not.toContainText("62.5");
  await expect(view.locator("tbody tr")).toHaveCount(99);
  await view.getByText("Previous page").click();
  await expect(view).toContainText("62.5");
  expect(requests).toBe(3);
  await view.getByRole("button", { name: "My appointments" }).click();
  await expect(view).toContainText("Clinic A · Checkup · Confirmed");
  await expect(view).not.toContainText("62.5");
  await expect(staff).toHaveValue("another");
  const apply = view.getByRole("button", {
    name: "Request visit confirmation",
  });
  await expect(apply).toHaveCount(1);
  page.once("dialog", (d) => d.dismiss());
  await apply.click();
  await expect(apply).toBeEnabled();
  page.once("dialog", (d) => d.accept());
  await apply.click();
  await expect(view).toContainText("Visit confirmation requested · VC-100");
  await expect(apply).toHaveCount(0);
  for (const name of ["Book", "Reschedule", "Cancel appointment"]) {
    const button = view.getByRole("button", { name, exact: true });
    page.once("dialog", (d) => d.dismiss());
    await button.click();
    await expect(button).toBeEnabled();
    page.once("dialog", (d) => d.accept());
    await button.click();
    await expect(view.getByRole("status")).toContainText(
      name === "Cancel appointment" ? "Cancelled" : "Requested",
    );
    await expect(button).toHaveCount(0);
    await view.getByRole("button", { name: "Reload appointments" }).click();
  }
  await view.getByRole("button", { name: "My messages" }).click();
  await view.getByText(/Visit details/).click();
  await expect(view.getByText("<b>Reception</b> & desk")).toBeVisible();
  await expect(view.locator("details b")).toHaveCount(0);
  await view.getByRole("button", { name: "Release history" }).click();
  await expect(view).toContainText("Report · v3 · Withdrawn");
  await expect(view).toContainText("Measurement · v1 · Released");
  await expect(view).not.toContainText("Reception");
  await expect(view).not.toContainText("Room 2");
  await view.getByText("Clear view").click();
  await expect(view).not.toContainText("Reception");
  await expect(view).not.toContainText("Room 2");
  await view.getByText("Load my records").click();
  await expect(view.getByRole("alert")).toBeVisible();
  await expect(view).not.toContainText("62.5");
  await expect(staff).toHaveValue("another");
});

test("clinic self-only sign-in opens personal records without staff lookups", async ({
  page,
}) => {
  const seen = await mock(page, "self");
  await start(page);
  await expect(
    page.getByRole("button", { name: "Load my records" }),
  ).toBeEnabled();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByLabel("Server patient ID")).toHaveCount(0);
  expect(seen.patients).toEqual([]);
});

test("clinic reception queue uses staff scope without a selected patient", async ({
  page,
}) => {
  await mock(page, "desk");
  const scope = {
    facilityId: "clinic",
    serviceDate: "2026-12-28",
    department: "",
  };
  await page.route(
    "**/openhealth.clinic.v1.ReceptionService/ListQueue",
    async (route) => {
      const req = route.request();
      expect(req.headers().authorization).toBe("Bearer test-access");
      const q = fromBinary(
        ReceptionQuerySchema,
        req.postDataBuffer()!.subarray(5),
      );
      expect(q).toMatchObject(scope);
      expect(q.page?.limit).toBe(100);
      const next = q.page?.token === "next";
      expect(q.page?.snapshotId).toBe(next ? "snapshot" : "");
      const bytes = toBinary(
        ReceptionPageSchema,
        create(ReceptionPageSchema, {
          ...scope,
          page: {
            number: next ? 2 : 1,
            snapshotId: "snapshot",
            nextToken: next ? "" : "next",
            previousToken: next ? "back" : "",
          },
          tickets: [
            {
              ...scope,
              department: "General",
              ticketNumber: next ? 8 : 7,
              stage: next ? 2 : 1,
              checkedInAt: "2026-12-28T09:00:00+09:00",
            },
          ],
        }),
      );
      function frame(flag: number, p: Buffer) {
        const h = Buffer.alloc(5);
        h[0] = flag;
        h.writeUInt32BE(p.length, 1);
        return Buffer.concat([h, p]);
      }
      await route.fulfill({
        contentType: "application/grpc-web+proto",
        body: Buffer.concat([
          frame(0, Buffer.from(bytes)),
          frame(128, Buffer.from("grpc-status: 0\r\n")),
        ]),
      });
    },
  );
  await start(page, "#clinical");
  await page.getByRole("button", { name: "Reception queue" }).click();
  await page.getByLabel("Facility ID").fill(scope.facilityId);
  await page.getByLabel("Service date").fill(scope.serviceDate);
  await page.getByRole("button", { name: "Refresh queue" }).click();
  await expect(page.getByText("#7 · General · Waiting")).toBeVisible();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("#8 · General · In visit")).toBeVisible();
  await page.getByLabel("Department (optional)").fill("Other");
  await expect(page.getByText(/#8 ·/)).toHaveCount(0);
  await expect(page.getByLabel("Server patient ID")).toHaveValue("");
});

test("clinic assigned follow-ups show facility deadlines and discard prior filters", async ({
  page,
}) => {
  await page.clock.install();
  let completed = false;
  await mock(page, "desk");
  await page.route(
    "**/openhealth.clinic.v1.FollowUpService/ListAssignedFollowUps",
    async (route) => {
      const req = route.request();
      expect(req.headers().authorization).toBe("Bearer test-access");
      const q = fromBinary(
        AssignedFollowUpQuerySchema,
        req.postDataBuffer()!.subarray(5),
      );
      expect(q.facilityId).toBe("clinic");
      expect(q.page?.limit).toBe(100);
      const rows = (completed ? [] : ["Team A", "Team B"])
        .map((assignee, i) => ({
          facilityId: q.facilityId,
          task: {
            patientId: "p" + i,
            taskId: "t" + i,
            version: 1,
            state: 1 as const,
            assignee,
            dueDate: i ? "2026-12-28" : "2026-12-27",
            source: {
              patientId: "p" + i,
              kind: 1 as const,
              recordId: "s" + i,
              version: 2,
            },
          },
        }))
        .filter((r) => !q.assignee || q.assignee === r.task.assignee);
      const bytes = toBinary(
        AssignedFollowUpPageSchema,
        create(AssignedFollowUpPageSchema, {
          facilityId: q.facilityId,
          assignee: q.assignee,
          clinicDate: "2026-12-28",
          page: { number: 1, snapshotId: "day" },
          openCount: rows.length,
          overdueCount: q.assignee ? 0 : 1,
          todayCount: completed ? 0 : 1,
          rows,
        }),
      );
      function frame(flag: number, p: Buffer) {
        const h = Buffer.alloc(5);
        h[0] = flag;
        h.writeUInt32BE(p.length, 1);
        return Buffer.concat([h, p]);
      }
      await route.fulfill({
        contentType: "application/grpc-web+proto",
        body: Buffer.concat([
          frame(0, Buffer.from(bytes)),
          frame(128, Buffer.from("grpc-status: 0\r\n")),
        ]),
      });
    },
  );
  await start(page, "#clinical");
  await page.getByRole("button", { name: "Facility follow-ups" }).click();
  await page.getByLabel("Follow-up facility ID").fill("clinic");
  const load = page.getByRole("button", { name: "Refresh follow-ups" });
  await load.click();
  await expect(
    page.getByText(/Open 2 · Overdue 1 · Due today 1/),
  ).toBeVisible();
  await expect(page.getByText("Patient p0 · Task t0")).toBeVisible();
  await page.getByLabel("Assignee (blank for all)").fill("Team B");
  await expect(page.getByText("Patient p0 · Task t0")).toHaveCount(0);
  await load.click();
  await expect(
    page.getByText(/Open 1 · Overdue 0 · Due today 1/),
  ).toBeVisible();
  await expect(page.getByText("Patient p1 · Task t1")).toBeVisible();
  completed = true;
  await page.clock.fastForward(61_000);
  await expect(page.getByText("No open follow-ups")).toBeVisible();
  await expect(
    page.getByText(/Open 0 · Overdue 0 · Due today 0/),
  ).toBeVisible();
  await expect(page.getByText("Patient p1 · Task t1")).toHaveCount(0);
  await expect(page.getByLabel("Server patient ID")).toHaveValue("");
});
