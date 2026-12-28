import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { create, toBinary, fromBinary } from "@bufbuild/protobuf";
import { Code } from "@connectrpc/connect";
import {
  BodyHistorySchema,
  PatientQuerySchema,
  BodyChangeSchema,
  BodyPanelSchema,
} from "../src/emr/clinic_pb";
import { clinicClients, validValues, owned } from "../src/emr/clinicRpc";

const frame = (flag: number, data: Uint8Array) => {
  const head = Buffer.alloc(5);
  head[0] = flag;
  head.writeUInt32BE(data.length, 1);
  return Buffer.concat([head, data]);
};
test("binary gRPC-Web reads and records a panel, surfaces conflicts without retry", async () => {
  const calls: { path?: string; token?: string; bytes: Buffer }[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({
      path: req.url,
      token: req.headers.authorization,
      bytes: Buffer.concat(chunks),
    });
    res.writeHead(200, { "content-type": "application/grpc-web+proto" });
    if (calls.length === 1)
      res.write(
        frame(
          0,
          toBinary(
            BodyHistorySchema,
            create(BodyHistorySchema, { patientId: "p6" }),
          ),
        ),
      );
    if (calls.length === 2)
      res.write(
        frame(
          0,
          toBinary(
            BodyPanelSchema,
            create(BodyPanelSchema, {
              patientId: "p6",
              panelId: "m1",
              version: 1,
            }),
          ),
        ),
      );
    res.end(
      frame(
        128,
        Buffer.from("grpc-status: " + (calls.length > 2 ? "10" : "0") + "\r\n"),
      ),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error();
    const { body, options } = clinicClients(
      "http://127.0.0.1:" + addr.port + "/api/emr/v1",
      "synthetic",
      new AbortController().signal,
    );
    expect((await body.list({ patientId: "p6" }, options)).patientId).toBe(
      "p6",
    );
    expect([...calls[0].bytes]).toEqual([0, 0, 0, 0, 4, 10, 2, 112, 54]);
    expect(calls[0].token).toBe("Bearer synthetic");
    expect(
      fromBinary(PatientQuerySchema, calls[0].bytes.subarray(5)).patientId,
    ).toBe("p6");
    const cmd = {
      revision: { patientId: "p6", requestId: "r1" },
      input: {
        source: "manual",
        measuredAt: "2026-12-28T00:00:00Z",
        values: [{ metric: 3, unit: "%", decimalValue: "22.7" }],
      },
    };
    expect((await body.record(cmd, options)).panelId).toBe("m1");
    expect(
      fromBinary(BodyChangeSchema, calls[1].bytes.subarray(5)).input?.values[0]
        .decimalValue,
    ).toBe("22.7");
    await expect(
      body.correct({ ...cmd, panelId: "m1" }, options),
    ).rejects.toMatchObject({ code: Code.Aborted });
    expect(calls.map((c) => c.path)).toEqual(
      ["List", "Record", "Correct"].map(
        (m) => "/api/emr/v1/openhealth.clinic.v1.BodyCompositionService/" + m,
      ),
    );
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
test("rejects mixed patients, invalid areas, duplicates, missing values and ratios", () => {
  expect(() => owned("a", [{ patientId: "a" }, { patientId: "b" }])).toThrow();
  const v = { metric: 3, region: 0, decimalValue: "22.7", unit: "%" };
  expect(validValues([v])).toBe(true);
  for (const rows of [
    [],
    [v, v],
    [{ ...v, decimalValue: "101" }],
    [{ ...v, region: 2 }],
    [{ ...v, metric: 10, unit: "1" }],
    [{ ...v, decimalValue: "" }],
  ])
    expect(validValues(rows)).toBe(false);
});
