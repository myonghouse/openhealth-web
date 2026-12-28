import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { allowed } from "@/auth/session";
import { tr } from "@/i18n";
import { useEffect, useRef, useState } from "react";
import { Database, X } from "lucide-react";
import { studies, series, retrieve, store, type Remote } from "./dicomweb";
export default function Archive({
  open,
  files,
  append = false,
}: {
  append?: boolean;
  open: (files: File[], ids: string[][]) => void;
  files: File[];
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    pending = useRef<AbortController | null>(null);
  const [rows, setRows] = useState<Remote[]>([]),
    [parent, setParent] = useState(""),
    [search, setSearch] = useState(""),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState("");
  useEffect(() => () => pending.current?.abort(), []);
  async function run(
    task: (signal: AbortSignal) => Promise<void>,
    write = false,
  ) {
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setStatus(tr("처리 중…"));
    try {
      await task(controller.signal);
    } catch {
      if (!controller.signal.aborted)
        setStatus(
          write
            ? tr(
                "저장 결과를 확인할 수 없습니다. 재시도 전에 PACS에서 확인하세요.",
              )
            : tr("PACS 조회 실패 · DICOMweb 연결과 권한을 확인하세요."),
        );
    } finally {
      if (pending.current === controller) setBusy(false);
    }
  }
  function list(id = "") {
    setRows([]);
    setParent(id);
    void run(async (signal) => {
      const result = id
        ? await series(id, signal)
        : await studies(search.trim(), signal);
      signal.throwIfAborted();
      setRows(result);
      setStatus(
        result.length
          ? id
            ? tr("시리즈 선택")
            : tr("검사 선택 · 최대 50건")
          : tr("결과 없음"),
      );
    });
  }
  return (
    <>
      <Button variant="ghost" data-native-control onClick={() => dialog.current?.showModal()}>
        <Database />
        {append ? tr("PACS 추가") : "PACS"}
      </Button>
      <dialog
        className="iv-archive"
        ref={dialog}
        onClose={() => {
          pending.current?.abort();
          setRows([]);
          setStatus("");
          setParent("");
          setSearch("");
        }}
      >
        <h2>
          DICOMweb · PACS
          <Button variant="ghost" data-native-control title={tr("닫기")} onClick={() => dialog.current?.close()}>
            <X />
          </Button>
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            list();
          }}
        >
          <Input data-native-control
            placeholder={tr("Study Instance UID (선택)")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button variant="ghost" data-native-control disabled={busy || !allowed("pacs")}>{tr("검사 조회")}</Button>
        </form>
        <p role="status">{status}</p>
        {rows.map((r) => (
          <Button variant="ghost" data-native-control
            disabled={busy}
            className="iv-remote"
            key={r.uid}
            onClick={() =>
              parent
                ? run(async (signal) => {
                    const result = await retrieve(
                      parent,
                      r.uid,
                      signal,
                      setStatus,
                    );
                    signal.throwIfAborted();
                    dialog.current?.close();
                    open(result.files, result.ids);
                  })
                : list(r.uid)
            }
          >
            {r.info} · {r.uid}
          </Button>
        ))}
        {!append && (
          <>
            {" "}
            <hr />
            <p>
              {tr(
                "현재 연 로컬 DICOM 원본 전체를 연결된 PACS에 전송합니다. 환자 정보가 포함될 수 있습니다. 합성 영상과 ZIP은 제외됩니다.",
              )}
            </p>
            <Button variant="ghost" data-native-control
              disabled={!files.length || busy || !allowed("store")}
              onClick={() => {
                if (
                  confirm(
                    tr(
                      "{count}개 원본을 이 서버의 /dicom-web/studies 에 저장할까요?",
                    ).replace("{count}", String(files.length)),
                  )
                )
                  void run(async (signal) => {
                    await store(files, signal);
                    setStatus(
                      tr("PACS 저장 확인 · ") + files.length + tr("개"),
                    );
                  }, true);
              }}
            >
              {tr("원본 {count}개 저장").replace(
                "{count}",
                String(files.length),
              )}
            </Button>
          </>
        )}{" "}
      </dialog>
    </>
  );
}
