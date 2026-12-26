// Deterministic fictional records. No patient data or network calls.
const names = [
  "강서윤",
  "권도현",
  "김민준",
  "김예린",
  "박시우",
  "서지안",
  "신하준",
  "오수아",
  "윤지호",
  "이서연",
  "이준우",
  "장현우",
  "정다은",
  "조유진",
  "최지민",
  "한지호",
  "홍예원",
  "황윤서",
];
const areas = [
  "서울특별시 성동구",
  "인천광역시 연수구",
  "경기도 수원시",
  "서울특별시 강남구",
  "부산광역시 해운대구",
];
const pad = (n: number) => String(n).padStart(2, "0");

export function sampleBundle() {
  const entry = names.map((name, i) => ({
    resource: {
      resourceType: "Patient",
      id: "pt-" + (10241 + i * 7),
      meta: { lastUpdated: "2026-10-" + pad(23 - i) + "T05:32:00Z" },
      identifier: [
        {
          system: "https://openhealth.myong.us/id/patient",
          value: "OH-" + (20240031 + i * 13),
        },
        {
          system: "https://example.org/hospital/mrn",
          value: "MRN-" + (820541 + i * 113),
        },
      ],
      active: i !== 5 && i !== 8,
      name: [{ use: "official", text: name }],
      gender: [0, 3, 5, 7, 9, 12, 13, 14, 16, 17].includes(i)
        ? "female"
        : "male",
      birthDate:
        1992 -
        ((i * 7) % 29) +
        "-" +
        pad(((i * 3 + 4) % 12) + 1) +
        "-" +
        pad(((i * 9 + 13) % 28) + 1),
      telecom: [
        { system: "phone", value: "010-0000-" + (1001 + i), use: "mobile" },
      ],
      address: [{ use: "home", text: areas[i % areas.length] }],
    },
  }));
  return new TextEncoder().encode(
    JSON.stringify({
      resourceType: "Bundle",
      type: "searchset",
      total: entry.length,
      entry,
    }),
  );
}
