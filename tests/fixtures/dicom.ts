import { readFileSync } from "node:fs";
export function dicom(frame: number, codec?: "jls" | "j2k", group = 4) {
  const word = (v: number) => {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(v);
    return b;
  };
  const long = (v: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(v);
    return b;
  };
  function tag(g: number, e: number, vr: string, value: Buffer | string) {
    let b = typeof value === "string" ? Buffer.from(value) : value;
    if (b.length % 2)
      b = Buffer.concat([b, Buffer.from([vr === "UI" ? 0 : 32])]);
    return Buffer.concat([
      word(g),
      word(e),
      Buffer.from(vr),
      ...(["OB", "OW"].includes(vr)
        ? [word(0), long(b.length)]
        : [word(b.length)]),
      b,
    ]);
  }
  const sop = "1.2.840.10008.5.1.4.1.1.2",
    uid = "1.2.3." + group + "." + frame;
  const meta = Buffer.concat([
    tag(2, 1, "OB", word(256)),
    tag(2, 2, "UI", sop),
    tag(2, 3, "UI", uid),
    tag(
      2,
      16,
      "UI",
      "1.2.840.10008.1.2." +
        (codec === "jls" ? "4.80" : codec === "j2k" ? "4.90" : "1"),
    ),
    tag(2, 18, "UI", "1.2.3.4"),
  ]);
  const px = Buffer.alloc(32 * 32 * 2);
  for (let i = 0; i < 1024; i++)
    px.writeInt16LE(i % 32 < 16 ? -900 : 100 * frame, 2 * i);
  const compressed = codec
    ? readFileSync("tests/fixtures/steps." + codec)
    : null;
  const pixels = compressed
    ? Buffer.concat([
        word(0x7fe0),
        word(16),
        Buffer.from("OB"),
        word(0),
        long(0xffffffff),
        word(0xfffe),
        word(0xe000),
        long(4),
        long(0),
        word(0xfffe),
        word(0xe000),
        long(compressed.length),
        compressed,
        word(0xfffe),
        word(0xe0dd),
        long(0),
      ])
    : tag(32736, 16, "OW", px);
  const buffer = Buffer.concat([
    Buffer.alloc(128),
    Buffer.from("DICM"),
    tag(2, 0, "UL", long(meta.length)),
    meta,
    tag(8, 22, "UI", sop),
    tag(8, 24, "UI", uid),
    tag(8, 96, "CS", "CT"),
    tag(16, 16, "PN", "PRIVATE^FIXTURE"),
    tag(32, 13, "UI", "1.2.3"),
    tag(32, 14, "UI", "1.2.3." + group),
    tag(32, 50, "DS", "0\\0\\" + frame),
    tag(32, 55, "DS", "1\\0\\0\\0\\1\\0"),
    tag(40, 2, "US", word(1)),
    tag(40, 4, "CS", "MONOCHROME2"),
    tag(40, 16, "US", word(32)),
    tag(40, 17, "US", word(32)),
    tag(40, 48, "DS", "1\\1"),
    ...[16, 16, 15, codec ? 0 : 1].map((v, i) =>
      tag(40, 256 + i, "US", word(v)),
    ),
    tag(40, 4176, "DS", "0"),
    tag(40, 4177, "DS", "2000"),
    pixels,
  ]);
  return { name: frame + ".dcm", mimeType: "application/dicom", buffer };
}
