import { equals } from "@bufbuild/protobuf";
import {
  FrameSchema,
  FramePreviewQuerySchema,
  type FramePreviewQuery,
  type FramePreview,
} from "./clinic_pb";
import { check } from "./clinicRpc";

function uid(s: string) {
  return s.length <= 64 && /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))+$/.test(s);
}
export function validatePreviewRequest(q: FramePreviewQuery) {
  check(
    q.patientId.trim() &&
      uid(q.studyUid) &&
      q.frame &&
      uid(q.frame.seriesUid) &&
      uid(q.frame.sopUid) &&
      q.frame.frameNumber > 0,
  );
}
export function validatePreview(q: FramePreviewQuery, row: FramePreview) {
  validatePreviewRequest(q);
  check(
    row.identity &&
      equals(FramePreviewQuerySchema, row.identity, q) &&
      row.frameCount >= q.frame!.frameNumber &&
      row.gridFingerprint.trim() &&
      row.width > 0 &&
      row.width <= 1024 &&
      row.height > 0 &&
      row.height <= 1024 &&
      row.gray8.length === row.width * row.height &&
      row.points.length <= 256,
  );
  const ids = new Set<string>();
  for (const p of row.points) {
    const a = p.annotation,
      input = a?.input;
    check(
      a &&
        a.patientId === q.patientId &&
        a.annotationId.trim() &&
        !ids.has(a.annotationId) &&
        a.version &&
        input &&
        input.studyUid === q.studyUid &&
        input.frame &&
        equals(FrameSchema, input.frame, q.frame!) &&
        input.gridFingerprint === row.gridFingerprint &&
        input.label.trim() &&
        p.x !== undefined &&
        p.y !== undefined &&
        p.x < row.width &&
        p.y < row.height,
    );
    ids.add(a.annotationId);
  }
  return row;
}
