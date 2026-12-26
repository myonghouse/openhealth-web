export function number(n: number, length = 2) {
  const b = Buffer.alloc(length);
  b.writeUIntLE(n, 0, length);
  return b;
}
export function tag(g: number, e: number, vr: string, value: string | Buffer) {
  let data = typeof value === "string" ? Buffer.from(value) : value;
  if (data.length % 2)
    data = Buffer.concat([data, Buffer.from([vr === "UI" ? 0 : 32])]);
  const wide = ["OB", "OW", "SQ"].includes(vr);
  return Buffer.concat([
    number(g),
    number(e),
    Buffer.from(vr),
    ...(wide ? [number(0), number(data.length, 4)] : [number(data.length)]),
    data,
  ]);
}
