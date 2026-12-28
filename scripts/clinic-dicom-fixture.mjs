// Node with TypeScript stripping. Local synthetic DICOMweb for the opt-in macOS test.
import { createServer } from "node:http";
import { dicom } from "../tests/fixtures/dicom.ts";
const root = "/dicom-web/studies/1.2.3/series";
const base = root + "/1.2.3.4/instances";
const server = createServer((req, res) => {
  if (req.headers.authorization !== "Bearer synthetic" || req.method !== "GET")
    return res.writeHead(403).end();
  res.setHeader("Content-Type", "application/dicom+json");
  if (req.url === root)
    return res.end(JSON.stringify([{ "0020000E": { Value: ["1.2.3.4"] } }]));
  if (req.url === base)
    return res.end(
      JSON.stringify(
        [1, 2, 3].map((i) => ({ "00080018": { Value: ["1.2.3.4." + i] } })),
      ),
    );
  for (const i of [1, 2, 3])
    if (req.url === base + "/1.2.3.4." + i) {
      res.setHeader(
        "Content-Type",
        'multipart/related; type="application/dicom"; boundary="CT"',
      );
      return res.end(
        Buffer.concat([
          Buffer.from("--CT\r\nContent-Type: application/dicom\r\n\r\n"),
          dicom(i).buffer,
          Buffer.from("\r\n--CT--\r\n"),
        ]),
      );
    }
  res.writeHead(404).end();
});
server.listen(0, "127.0.0.1", () => console.log(server.address().port));
