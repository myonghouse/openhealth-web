import { expect, test } from "@playwright/test";
import { supportsR4Media } from "../src/lib/fhir";
import { patientField, resources } from "../src/lib/fhirR4";

test("FHIR R4 media accepts generic JSON but rejects explicit incompatible and conflicting versions", () => {
  for (const s of [
    "application/json",
    "application/fhir+json; charset=utf-8",
    "application/fhir+json; fhirVersion=4.0",
    'application/fhir+json; FHIRVERSION="4.0.1"',
  ])
    expect(supportsR4Media(s)).toBe(true);
  for (const s of [
    null,
    "text/html",
    "application/fhir+json; fhirVersion=5.0",
    "application/fhir+json; fhirVersion=4.3",
    "application/json; fhirVersion=4.0;fhirVersion=5.0",
  ])
    expect(supportsR4Media(s)).toBe(false);
});

test("FHIR R4 requests each registered resource with the patient parameter and reads allergy.patient", async ({
  page,
}) => {
  const seen = new Set<string>();
  const patient = {
    resourceType: "Patient",
    id: "a",
    name: [{ text: "Schema fixture" }],
  };
  await page.route("**/api/fhir/**", async (route) => {
    const url = new URL(route.request().url());
    const name = url.pathname.split("/").at(-1)!;
    const contentType = "application/fhir+json; fhirVersion=4.0";
    if (name === "a") return route.fulfill({ contentType, json: patient });
    let resource: unknown = patient;
    if (name !== "Patient") {
      expect(url.searchParams.get("patient")).toBe("a");
      seen.add(name);
      resource = {
        resourceType: name,
        id: "record-1",
        code: {
          text:
            name === "AllergyIntolerance" ? "Pollen fixture" : "Test " + name,
        },
        [name === "AllergyIntolerance" ? "patient" : "subject"]: {
          reference: "Patient/a",
        },
        extension: [{ url: "https://example.org/flag", valueBoolean: true }],
      };
    }
    await route.fulfill({
      contentType,
      json: {
        resourceType: "Bundle",
        type: "searchset",
        entry: [{ resource }],
        total: 1,
      },
    });
  });
  await page.goto("/#emr");
  await expect.poll(() => [...seen].sort()).toEqual([...resources].sort());
  expect(patientField.AllergyIntolerance).toBe("patient");
  expect(patientField.ServiceRequest).toBe("subject");
  await expect(page.getByText(/Pollen fixture/).first()).toBeVisible();
});
