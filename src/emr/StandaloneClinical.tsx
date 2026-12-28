import { FollowUpBoard } from "./FollowUpBoard";
import { ReceptionQueue } from "./ReceptionQueue";
import { MyRecordsPanel } from "./patient/MyRecords";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/i18n";
import { IntegratedEmr } from "./IntegratedEmr";
import { ClinicDesk } from "./ClinicDesk";

export default function Clinical() {
  const ko = useLocale() === "ko";
  const [patient, setPatient] = useState("");
  return (
    <main className="mx-auto grid max-w-lg gap-5 p-8">
      <MyRecordsPanel />
      <ReceptionQueue />
      <FollowUpBoard />
      <Link className="underline" to="/emr">
        {ko ? "환자 차트" : "Patient charts"}
      </Link>
      <h1 className="text-xl font-semibold">
        {ko ? "독립 진료실" : "Standalone clinical records"}
      </h1>
      <p>
        {ko
          ? "서버의 환자 ID를 확인한 뒤 기록을 여세요. FHIR 요청은 전송되지 않습니다."
          : "Verify the server patient ID before opening records. This page makes no FHIR requests."}
      </p>
      <label>
        {ko ? "서버 환자 ID" : "Server patient ID"}
        <Input
          autoComplete="off"
          value={patient}
          maxLength={128}
          onChange={(e) => setPatient(e.target.value)}
        />
      </label>
      {/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(patient) && (
        <div className="flex items-center gap-2">
          <IntegratedEmr key={patient} patientId={patient} />
          {ko ? "통합 EMR 서버" : "Integrated EMR server"}
          <ClinicDesk key={`desk-${patient}`} patientId={patient} />
          {ko ? "원무 데스크" : "Clinic desk"}
        </div>
      )}
    </main>
  );
}
