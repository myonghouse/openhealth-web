import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { allowed } from "@/auth/session";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useLocale } from "@/i18n";
import { series, retrieve, type Remote } from "@/imaging/dicomweb";
import type { RemoteSeries } from "@/imaging/workstation/useStudy";
import type { Frame } from "./clinic_pb";
const Viewer = lazy(() => import("@/imaging/Viewer"));
export function ClinicViewer({
  uid,
  frames,
}: {
  uid: string;
  frames: Frame[];
}) {
  const [items, setItems] = useState<Remote[]>([]);
  const [source, setSource] = useState<RemoteSeries>();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const pending = useRef<AbortController | null>(null);
  const ko = useLocale() === "ko";
  useEffect(() => () => pending.current?.abort(), []);
  async function open(item?: Remote, sop?: string) {
    if (pending.current) return;
    const c = (pending.current = new AbortController());
    setBusy(true);
    setMessage("");
    try {
      if (!allowed("pacs")) throw Error();
      if (!item) {
        const rows = await series(uid, c.signal);
        if (c.signal.aborted) return;
        setItems(rows);
        if (!rows.length) setMessage(ko ? "시리즈가 없습니다" : "No series");
      } else {
        const result = await retrieve(uid, item.uid, c.signal, setMessage, sop);
        if (c.signal.aborted) return;
        setMessage("");
        setSource(result);
      }
    } catch {
      if (!c.signal.aborted)
        setMessage(
          ko
            ? "DICOMweb 연결 및 열람 권한을 확인하세요."
            : "Check DICOMweb access and permissions.",
        );
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        disabled={busy || !allowed("pacs")}
        variant="outline"
        onClick={() => void open()}
      >
        {ko ? "DICOM 시리즈 조회" : "List DICOM series"}
      </Button>
      {[
        ...new Map(
          frames
            .filter((f) => f.frameNumber && f.seriesUid && f.sopUid)
            .map((f) => [
              f.seriesUid + ":" + f.sopUid + ":" + f.frameNumber,
              f,
            ]),
        ).entries(),
      ].map(([key, f]) => (
        <Button
          key={key}
          disabled={busy || !allowed("pacs")}
          variant="outline"
          onClick={() => void open({ uid: f.seriesUid, info: "" }, f.sopUid)}
        >
          {ko ? "근거 영상 열기" : "Open referenced instance"} · {f.sopUid} #
          {f.frameNumber}
        </Button>
      ))}
      {frames.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {ko
            ? "다중 프레임 영상에서는 뷰어에서 표시한 번호의 프레임을 선택하세요."
            : "For multi-frame images, select the cited frame in the viewer."}
        </p>
      )}
      {items.map((item) => (
        <Button
          disabled={busy}
          key={item.uid}
          variant="secondary"
          onClick={() => void open(item)}
        >
          {ko ? "뷰어에서 열기" : "Open in viewer"} · {item.info} · {item.uid}
        </Button>
      ))}
      {busy && (
        <Button
          variant="ghost"
          onClick={() => {
            pending.current?.abort();
            setMessage("");
          }}
        >
          {ko ? "취소" : "Cancel"}
        </Button>
      )}
      {message && <p role="status">{message}</p>}
      {source && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) setSource(undefined);
          }}
        >
          <DialogContent
            className="h-dvh w-screen max-w-none overflow-auto rounded-none border-0 p-0 sm:max-w-none"
            showCloseButton={false}
            onPointerDownOutside={(e) => e.preventDefault()}
          >
            <DialogTitle className="sr-only">DICOM</DialogTitle>
            <DialogDescription className="sr-only">{uid}</DialogDescription>
            <Suspense
              fallback={<p>{ko ? "뷰어 여는 중" : "Loading viewer"}</p>}
            >
              <Viewer source={source} close={() => setSource(undefined)} />
            </Suspense>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
