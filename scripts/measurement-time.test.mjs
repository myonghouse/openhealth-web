import assert from "node:assert/strict";
import test from "node:test";
import { measurementTime } from "../src/emr/trends/measurementTime.ts";

test("local measurement offsets follow the selected day", () => {
  const original = process.env.TZ;
  try {
    process.env.TZ = "Asia/Seoul";
    for (const minute of ["2026-12-28T23:59", "2026-12-29T00:00"]) {
      assert.equal(measurementTime(minute), minute + ":00+09:00");
    }
    assert.equal(measurementTime("2026-02-29T01:00"), "");
    process.env.TZ = "America/New_York";
    assert.equal(measurementTime("2026-03-08T02:30"), "");
    assert.equal(
      measurementTime("2026-01-10T00:00"),
      "2026-01-10T00:00:00-05:00",
    );
    assert.equal(
      measurementTime("2026-07-10T00:00"),
      "2026-07-10T00:00:00-04:00",
    );
    process.env.TZ = "Asia/Kathmandu";
    assert.equal(
      measurementTime("2026-01-10T00:00"),
      "2026-01-10T00:00:00+05:45",
    );
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});
