// Local, synthetic-only cross-language gRPC-Web fixture. Compile clinic_pb.ts first.
import { createServer } from "node:http";
import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import {
  ScreeningResultSchema,
  ScreeningQuerySchema,
  FramePreviewQuerySchema,
  FramePreviewSchema,
  PatientQuerySchema,
  StudyListSchema,
  StudyQuerySchema,
  StudyDetailSchema,
  ReportSchema,
  ReportChangeSchema,
  ReportListSchema,
  ReportQuerySchema,
  AttachmentQuerySchema,
  ReportAttachmentSchema,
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
  BodyRevisionQuerySchema,
  BodyRevisionsSchema,
  BodyChangeSchema,
  BodyRecordResultSchema,
  BodyHistorySchema,
  FollowUpListSchema,
  FollowUpChangeSchema,
  FollowUpTaskSchema,
  FollowUpChange_Action as A,
} from "../node_modules/.cache/clinic-grpc/clinic_pb.js";
const root = "/api/emr/v1/openhealth.clinic.v1.FollowUpService/";
const patientId = "fixture";
const source = {
  patientId,
  recordId: "screen1",
  version: 7,
  kind: 1,
  title: "검진",
};
function frame(flag, bytes) {
  const header = Buffer.alloc(5);
  header[0] = flag;
  header.writeUInt32BE(bytes.length, 1);
  return Buffer.concat([header, bytes]);
}
const server = createServer(async (req, res) => {
  if (
    req.method !== "POST" ||
    req.headers.authorization !== "Bearer synthetic" ||
    req.headers["content-type"] !== "application/grpc-web+proto"
  )
    return res.writeHead(403).end();
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  if (
    body.length < 5 ||
    body[0] !== 0 ||
    body.readUInt32BE(1) !== body.length - 5
  )
    return res.writeHead(400).end();
  const payload = body.subarray(5);
  let reply;
  const personal =
    req.url ===
    "/api/emr/v1/openhealth.clinic.v1.PatientRecordsService/ReadMyRecords";
  const staff =
    req.url === "/api/emr/v1/openhealth.clinic.v1.BodyCompositionService/List";
  const base = "/api/emr/v1/openhealth.clinic.v1.";
  const studies = req.url === base + "ImagingService/ListStudies";
  const worklist = req.url === base + "ImagingReportService/ListWorklist";
  const open = req.url === base + "ImagingService/OpenStudy";
  const snapshotId = studies
    ? "study-snapshot"
    : worklist
      ? "report-snapshot"
      : "session-a";
  const query = personal
    ? fromBinary(MyRecordsQuerySchema, payload)
    : staff || studies || worklist
      ? fromBinary(PatientQuerySchema, payload)
      : open
        ? fromBinary(StudyQuerySchema, payload)
        : undefined;
  const cursor = query?.page;
  const second = cursor?.token === "next";
  const valid =
    cursor?.limit === 100 &&
    (cursor.token === ""
      ? cursor.snapshotId === ""
      : ["next", "back"].includes(cursor.token) &&
        cursor.snapshotId === snapshotId);
  const page = {
    snapshotId,
    number: second ? 2 : 1,
    previousToken: second ? "back" : "",
    nextToken: second ? "" : "next",
  };
  const values = [
    { metric: 1, decimalValue: second ? "60" : "62.5", unit: "kg" },
  ];
  const studyUid = "1.2.3";
  const preliminary =
    req.url === base + "ImagingReportService/PublishPreliminary";
  const append = req.url === base + "ImagingReportService/AppendAddendum";
  const notify = req.url === base + "ImagingReportService/RecordNotification";
  const offers = [1, 2, 3].map((action) => ({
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
      action === 3 ? "2026-12-29T09:00:00+09:00" : "2026-12-30T10:00:00+09:00",
    endsAt:
      action === 3 ? "2026-12-29T09:30:00+09:00" : "2026-12-30T10:30:00+09:00",
  }));
  if (req.url === base + "ReceptionService/ListQueue") {
    const q = fromBinary(ReceptionQuerySchema, payload);
    if (
      q.facilityId === "clinic" &&
      q.serviceDate === "2026-12-28" &&
      !q.department &&
      q.page?.limit === 100
    ) {
      const next = q.page.token === "next" && q.page.snapshotId === "snapshot";
      if (next || (!q.page.token && !q.page.snapshotId))
        reply = toBinary(
          ReceptionPageSchema,
          create(ReceptionPageSchema, {
            facilityId: q.facilityId,
            serviceDate: q.serviceDate,
            page: {
              number: next ? 2 : 1,
              snapshotId: "snapshot",
              previousToken: next ? "back" : "",
              nextToken: next ? "" : "next",
            },
            tickets: [
              {
                facilityId: q.facilityId,
                serviceDate: q.serviceDate,
                department: "General",
                ticketNumber: next ? 8 : 7,
                stage: next ? 2 : 1,
                checkedInAt: "2026-12-28T09:00:00+09:00",
              },
            ],
          }),
        );
    }
  } else if (req.url === base + "PatientRecordsService/ChangeMyAppointment") {
    const booking = fromBinary(MyBookingRequestSchema, payload);
    const offer = offers.find((o) => o.offerId === booking.offerId);
    if (
      offer &&
      booking.requestId &&
      [
        "action",
        "slotId",
        "slotVersion",
        "appointmentId",
        "appointmentVersion",
      ].every((k) => offer[k] === booking[k])
    )
      reply = toBinary(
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
      );
  } else if (
    req.url ===
    base + "PatientRecordsService/RequestVisitConfirmation"
  ) {
    const request = fromBinary(VisitConfirmationRequestSchema, payload);
    if (
      request.requestId &&
      request.appointmentId === "a2" &&
      request.expectedVersion === 4
    )
      reply = toBinary(
        VisitConfirmationReceiptSchema,
        create(VisitConfirmationReceiptSchema, {
          patientId,
          request,
          reference: "VC-100",
          receivedAt: "2026-12-29T09:00:00+09:00",
        }),
      );
  } else if (req.url === base + "PatientRecordsService/ListMyReleases") {
    const q = fromBinary(MyRecordsQuerySchema, payload);
    if (q.page?.limit === 100 && !q.page.token && !q.page.snapshotId)
      reply = toBinary(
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
      );
  } else if (req.url === base + "PatientRecordsService/ListMyMessages") {
    const q = fromBinary(MyRecordsQuerySchema, payload);
    if (q.page?.limit === 100 && !q.page.token && !q.page.snapshotId)
      reply = toBinary(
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
      );
  } else if (req.url === base + "PatientRecordsService/ListMyAppointments") {
    const q = fromBinary(MyRecordsQuerySchema, payload);
    if (q.page?.limit === 100 && !q.page.token && !q.page.snapshotId)
      reply = toBinary(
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
  } else if (req.url === base + "BodyCompositionService/ListRevisions") {
    const q = fromBinary(BodyRevisionQuerySchema, payload);
    const older = q.page?.token === "older";
    if (
      q.patientId === patientId &&
      q.panelId === "m" &&
      q.expectedVersion === 3 &&
      q.page?.limit === 100 &&
      (!older || q.page.snapshotId === "rev")
    ) {
      reply = toBinary(
        BodyRevisionsSchema,
        create(BodyRevisionsSchema, {
          patientId,
          panelId: q.panelId,
          currentVersion: 3,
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
              version: older ? 1 : 2,
              input: {
                source: "manual",
                measuredAt: "2026-12-28T00:00:00Z",
                values: [
                  { metric: 1, decimalValue: older ? "0" : "63", unit: "kg" },
                ],
              },
            },
          ],
        }),
      );
    }
  } else if (req.url === base + "BodyCompositionService/RecordOrMatch") {
    const cmd = fromBinary(BodyChangeSchema, payload);
    if (
      cmd.revision?.patientId === patientId &&
      cmd.revision.requestId &&
      !cmd.revision.expectedVersion &&
      !cmd.panelId &&
      cmd.input?.source === "InBody" &&
      cmd.input.deviceId === "scale" &&
      cmd.input.testId
    ) {
      const existing = cmd.input.testId === "match";
      reply = toBinary(
        BodyRecordResultSchema,
        create(BodyRecordResultSchema, {
          requestId: cmd.revision.requestId,
          outcome: existing ? 2 : 1,
          panel: {
            patientId,
            panelId: cmd.input.testId,
            version: existing ? 7 : 1,
            input: existing
              ? {
                  ...cmd.input,
                  values: [{ ...cmd.input.values[0], decimalValue: "62" }],
                }
              : cmd.input,
          },
        }),
      );
    }
  } else if (req.url === base + "ImagingReportService/ReadHistory") {
    const q = fromBinary(ReportQuerySchema, payload);
    if (
      q.patientId === patientId &&
      q.studyUid === studyUid &&
      q.reportId === "pdf" &&
      q.expectedVersion === 2
    )
      reply = toBinary(
        ReportListSchema,
        create(ReportListSchema, {
          patientId,
          studyUid,
          reports: [1, 2].map((version) => ({
            patientId,
            reportId: "pdf",
            version,
            status: 1,
            input: {
              studyUid,
              impression: "summary" + version,
              attachmentRefs: ["att" + version],
            },
          })),
        }),
      );
  } else if (req.url === base + "ImagingReportService/ReadAttachment") {
    const q = fromBinary(AttachmentQuerySchema, payload);
    if (
      q.patientId === patientId &&
      q.studyUid === studyUid &&
      q.reportId === "pdf" &&
      [1, 2].includes(q.version) &&
      q.attachmentRef === "att" + q.version
    )
      reply = toBinary(
        ReportAttachmentSchema,
        create(ReportAttachmentSchema, {
          identity: q,
          pdf: Buffer.from("%PDF-1.7\n" + q.version + "\n%%EOF"),
        }),
      );
  } else if (req.url === base + "ImagingService/ReadFramePreview") {
    const q = fromBinary(FramePreviewQuerySchema, payload);
    if (
      q.patientId === patientId &&
      q.studyUid === studyUid &&
      q.frame?.seriesUid === "1.2.3.4" &&
      q.frame.sopUid === "1.2.3.4.2" &&
      [1, 2].includes(q.frame.frameNumber)
    )
      reply = toBinary(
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
  } else if (
    notify ||
    append ||
    req.url === base + "ImagingReportService/Acknowledge"
  ) {
    const cmd = fromBinary(ReportChangeSchema, payload);
    if (
      cmd.reportId === "r1" &&
      cmd.revision?.patientId === patientId &&
      cmd.revision.requestId &&
      !cmd.input &&
      !cmd.newPdf.length &&
      (notify
        ? cmd.notification?.contentVersion === 4 &&
          cmd.notification.requestId === cmd.revision.requestId &&
          cmd.notification.channel === "phone" &&
          cmd.notification.recipient === "referrer" &&
          !!cmd.notification.sentAt
        : !cmd.notification) &&
      cmd.revision.expectedVersion === (notify ? 5 : append ? 3 : 4) &&
      cmd.addendumText === (append ? "extra" : "") &&
      cmd.acknowledgeVersion === (append || notify ? 0 : 4)
    ) {
      const signature = {
        signedBy: "reader",
        signedAt: "2026-12-28T00:00:00Z",
      };
      reply = toBinary(
        ReportSchema,
        create(ReportSchema, {
          patientId,
          reportId: "r1",
          version: notify ? 6 : append ? 4 : 5,
          notifications: notify ? [cmd.notification] : [],
          contentVersion: 4,
          status: 4,
          ...signature,
          input: {
            studyUid,
            impression: "summary",
            findings: [{ text: "finding" }],
          },
          addenda: [{ version: 4, text: "extra", ...signature }],
          canAppendAddendum: true,
          acknowledgedVersion: append ? 0 : 4,
          acknowledgedBy: append ? "" : "referrer",
          acknowledgedAt: append ? "" : "2026-12-28T01:00:00Z",
        }),
      );
    }
  } else if (preliminary || req.url === base + "ImagingReportService/Issue") {
    const cmd = fromBinary(ReportChangeSchema, payload);
    if (
      cmd.revision?.patientId === patientId &&
      cmd.revision.requestId &&
      cmd.reportId === "r1" &&
      cmd.revision.expectedVersion === (preliminary ? 1 : 2) &&
      !cmd.input &&
      !cmd.newPdf.length
    ) {
      reply = toBinary(
        ReportSchema,
        create(ReportSchema, {
          patientId,
          reportId: "r1",
          version: preliminary ? 2 : 3,
          status: preliminary ? 2 : 3,
          canIssue: preliminary,
          canAppendAddendum: !preliminary,
          contentVersion: preliminary ? 2 : 3,
          signedBy: preliminary ? "" : "reader",
          signedAt: preliminary ? "" : "2026-12-28T00:00:00Z",
          input: {
            studyUid,
            impression: "summary",
            findings: [{ text: "finding" }],
          },
        }),
      );
    }
  } else if (
    studies &&
    valid &&
    query.patientId === patientId &&
    !query.studyUid
  ) {
    reply = toBinary(
      StudyListSchema,
      create(StudyListSchema, {
        patientId,
        page,
        studies: [{ patientId, studyUid: second ? "1.2.4" : studyUid }],
      }),
    );
  } else if (
    open &&
    query.patientId === patientId &&
    query.studyUid === studyUid
  ) {
    reply = toBinary(
      StudyDetailSchema,
      create(StudyDetailSchema, {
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
        study: { patientId, studyUid },
      }),
    );
  } else if (
    worklist &&
    valid &&
    query.patientId === patientId &&
    query.studyUid === studyUid
  ) {
    reply = toBinary(
      ReportListSchema,
      create(ReportListSchema, {
        patientId,
        studyUid,
        page,
        reports: [
          {
            patientId,
            status: 1,
            reportId: second ? "old" : "latest",
            version: 1,
            input: { studyUid },
          },
        ],
      }),
    );
  } else if (staff && valid && query.patientId === patientId) {
    reply = toBinary(
      BodyHistorySchema,
      create(BodyHistorySchema, {
        patientId,
        page,
        panels: [
          {
            patientId,
            panelId: second ? "two" : "one",
            version: 1,
            input: { values, measuredAt: "2026-12-29T00:00:00+09:00" },
          },
        ],
      }),
    );
  } else if (personal && (payload.length === 0 || valid)) {
    reply = toBinary(
      MyRecordsSchema,
      create(MyRecordsSchema, {
        patientId,
        page: valid ? page : undefined,
        measurements: [
          {
            patientId,
            panelId: second ? "self2" : "self1",
            measuredAt: "2026-12-29T00:00:00+09:00",
            source: "manual",
            values,
          },
        ],
        reports: [
          {
            patientId,
            reportId: "r",
            version: 2,
            title: "공개 판독",
            summary: "공개 요약",
            releasedAt: "2026-12-29T01:00:00+09:00",
          },
        ],
      }),
    );
  } else if (req.url === root + "ReadScreeningResult") {
    const q = fromBinary(ScreeningQuerySchema, payload);
    if (
      q.patientId === patientId &&
      q.screeningId === source.recordId &&
      q.version === source.version
    )
      reply = toBinary(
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
  } else if (
    req.url === root + "ListFollowUps" &&
    fromBinary(PatientQuerySchema, payload).patientId === patientId
  ) {
    reply = toBinary(
      FollowUpListSchema,
      create(FollowUpListSchema, {
        patientId,
        clinicDate: "2026-12-28",
        sources: [source],
      }),
    );
  } else if (req.url === root + "ListAssignedFollowUps") {
    const q = fromBinary(AssignedFollowUpQuerySchema, payload);
    if (
      q.facilityId === "clinic" &&
      q.page?.limit === 100 &&
      !q.page.token &&
      !q.page.snapshotId
    ) {
      const rows = ["Team A", "Team B"]
        .map((assignee, i) => ({
          facilityId: q.facilityId,
          task: {
            patientId: "p" + i,
            taskId: "t" + i,
            version: 1,
            state: 1,
            assignee,
            dueDate: i ? "2026-12-28" : "2026-12-27",
            source: {
              patientId: "p" + i,
              kind: i ? 2 : 1,
              recordId: "s" + i,
              version: 2,
            },
          },
        }))
        .filter((r) => !q.assignee || q.assignee === r.task.assignee);
      reply = toBinary(
        AssignedFollowUpPageSchema,
        create(AssignedFollowUpPageSchema, {
          facilityId: q.facilityId,
          assignee: q.assignee,
          clinicDate: "2026-12-28",
          page: { number: 1, snapshotId: "day" },
          openCount: rows.length,
          overdueCount: rows.filter((r) => r.task.assignee === "Team A").length,
          todayCount: rows.filter((r) => r.task.assignee === "Team B").length,
          rows,
        }),
      );
    }
  } else if (req.url === root + "ChangeFollowUp") {
    const cmd = fromBinary(FollowUpChangeSchema, payload);
    if (
      cmd.revision?.patientId === patientId &&
      cmd.revision.requestId &&
      (cmd.action === A.SCHEDULE ||
        (cmd.action === A.COMPLETE &&
          cmd.taskId === "T1" &&
          cmd.revision.expectedVersion === 1 &&
          cmd.visitId === "V1")) &&
      cmd.source?.version === 7 &&
      cmd.source.recordId === source.recordId
    ) {
      reply = toBinary(
        FollowUpTaskSchema,
        create(FollowUpTaskSchema, {
          patientId,
          taskId: "T1",
          version: cmd.action === A.COMPLETE ? 2 : 1,
          state: cmd.action === A.COMPLETE ? 2 : 1,
          eligibleVisits:
            cmd.action === A.COMPLETE
              ? []
              : [{ patientId, visitId: "V1", visitDate: "2026-12-28" }],
          visitId: cmd.visitId,
          source,
          assignee: cmd.assignee || "진료실",
          dueDate: cmd.dueDate || "2027-01-02",
        }),
      );
    }
  }
  res.writeHead(200, { "Content-Type": "application/grpc-web+proto" });
  if (reply) res.write(frame(0, reply));
  res.end(frame(128, Buffer.from("grpc-status: " + (reply ? 0 : 10) + "\r\n")));
});
server.listen(0, "127.0.0.1", () => console.log(server.address().port));
