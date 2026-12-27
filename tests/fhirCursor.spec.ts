import { expect, test } from "@playwright/test";
import { nextFhirPath } from "../src/lib/fhir";

test("FHIR cursor accepts relative and same-base search links only", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", {
    value: new URL("https://clinic.example/"),
    configurable: true,
  });
  try {
    const path = (url: string) =>
      nextFhirPath(
        { link: [{ relation: "next", url }] },
        "Observation",
        "Observation?patient=a",
        "a",
      );
    expect(path("?patient=a&_page=2")).toBe("Observation?patient=a&_page=2");
    expect(
      path("https://clinic.example/api/fhir/Observation?cursor=A%2BB%3D"),
    ).toBe("Observation?cursor=A%2BB%3D");
    expect(path("/api/fhir/?_getpages=server-cursor")).toBe(
      "?_getpages=server-cursor",
    );
    for (const invalid of [
      "https://other.example/api/fhir/Observation?patient=a",
      "/api/fhir/Condition?page=3",
      "?patient=b",
      "?subject=Patient/b",
      "?patient=a",
      "?access_token=not-a-grant",
      "/other/path?cursor=1",
    ]) {
      expect(() => path(invalid)).toThrow("invalid_page");
    }
    expect(nextFhirPath({}, "Patient", "Patient")).toBeUndefined();
  } finally {
    if (original) Object.defineProperty(globalThis, "location", original);
    else Reflect.deleteProperty(globalThis, "location");
  }
});
