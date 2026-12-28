import { inboxPage, releasePage } from "./patientServices";
import { appointmentPage } from "./appointments";
import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { BodyPanelSchema, type MyRecords as Reply } from "../clinic_pb";
import { unique } from "../clinicCollections";
import { check, clinicClients, owned, validValues } from "../clinicRpc";
import { accessToken, unauthorized } from "@/auth/session";
import { useQuery } from "@tanstack/react-query";
import { useReducer } from "react";
import { useChartClient } from "../queryState";
import { pageLinks, pageRequest, type PageTarget } from "../paging";

export function releasedRecords({ patientId, measurements, reports }: Reply) {
  check(patientId.trim());
  owned(patientId, measurements);
  owned(patientId, reports);
  unique(measurements, (m) => m.panelId);
  unique(reports, (r) => r.reportId);
  const dated = (value: string) =>
    /(Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
  check(
    reports.every(
      (r) =>
        r.version > 0 &&
        r.title.trim() &&
        r.summary.trim() &&
        dated(r.releasedAt),
    ),
  );
  const panels = measurements.map((m) => {
    check(dated(m.measuredAt) && validValues(m.values));
    return create(BodyPanelSchema, {
      patientId,
      panelId: m.panelId,
      input: {
        measuredAt: m.measuredAt,
        deviceId: m.deviceLabel,
        source: m.source,
        values: m.values,
      },
    });
  });
  return { panels, reports };
}

type Request = {
  kind?: "appointments" | "records" | "messages" | "releases";
  version: number;
  enabled: boolean;
  target?: PageTarget;
};
export function useMyRecords() {
  const client = useChartClient();
  // Keep cursors and identifiers out of the query key, even during refresh.
  const [request, dispatch] = useReducer(
    (state: Request, action: Omit<Request, "version">): Request => ({
      ...action,
      version: state.version + 1,
    }),
    { version: 0, enabled: false },
  );
  const query = useQuery(
    {
      queryKey: ["my-records", request.version],
      enabled: request.enabled,
      staleTime: Infinity,
      structuralSharing: false,
      queryFn: async ({ signal }) => {
        const token = accessToken("patient");
        check(token);
        try {
          const c = clinicClients(
            location.origin + "/api/emr/v1",
            token,
            signal,
          );
          const q = { page: pageRequest(request.target) };
          async function checked<T>(pending: Promise<T>) {
            const reply = await pending;
            signal.throwIfAborted();
            check(token === accessToken("patient"));
            return reply;
          }
          if (request.kind === "releases")
            return releasePage(
              await checked(c.patient.listMyReleases(q, c.options)),
              request.target,
            );
          if (request.kind === "messages")
            return inboxPage(
              await checked(c.patient.listMyMessages(q, c.options)),
              request.target,
            );
          if (request.kind === "appointments")
            return appointmentPage(
              await checked(c.patient.listMyAppointments(q, c.options)),
              request.target,
            );
          const reply = await checked(c.patient.readMyRecords(q, c.options));
          const links = pageLinks(
            reply.patientId,
            reply.measurements.length + reply.reports.length,
            reply.page,
            request.target,
          );
          return { kind: "records" as const, ...releasedRecords(reply), links };
        } catch (error) {
          if (
            !signal.aborted &&
            ConnectError.from(error).code === Code.Unauthenticated
          )
            unauthorized(token);
          throw error;
        }
      },
    },
    client,
  );
  return {
    data: query.data,
    busy: query.isFetching,
    failed: query.isError,
    clear: () => dispatch({ enabled: false }),
    load: (target?: PageTarget) =>
      dispatch({ enabled: true, target, kind: "records" }),
    releases: (target?: PageTarget) =>
      dispatch({ enabled: true, target, kind: "releases" }),
    messages: (target?: PageTarget) =>
      dispatch({ enabled: true, target, kind: "messages" }),
    appointments: (target?: PageTarget) =>
      dispatch({ enabled: true, target, kind: "appointments" }),
  };
}
