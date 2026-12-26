import {
  Activity,
  ArrowRight,
  Globe2,
  LoaderCircle,
  LogOut,
} from "lucide-react";
import { type ReactNode, useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { tr, setLocale, useLocale } from "@/i18n";
import { enabled, login, logout, snapshot, subscribe } from "./session";
import "./access.css";

export function Language() {
  const current = useLocale();
  return (
    <label className="oh-language" title={tr("언어")}>
      <Globe2 aria-hidden="true" size={16} />
      {current.toUpperCase()}
      <select
        aria-label={tr("언어")}
        value={current}
        onChange={(e) => setLocale(e.target.value === "en" ? "en" : "ko")}
      >
        <option lang="ko" value="ko">
          한국어
        </option>
        <option lang="en" value="en">
          English
        </option>
      </select>
    </label>
  );
}
export function Account() {
  return (
    <div className="oh-account">
      <Language />
      {enabled && (
        <button
          className="oh-logout"
          aria-label={tr("로그아웃")}
          title={tr("로그아웃")}
          onClick={() => {
            if (
              confirm(
                tr(
                  "로그아웃하면 저장하지 않은 작업을 잃게 됩니다. 계속할까요?",
                ),
              )
            )
              void logout();
          }}
        >
          <LogOut size={17} />
        </button>
      )}
    </div>
  );
}
export function Access({ children }: { children: ReactNode }) {
  const phase = useSyncExternalStore(subscribe, snapshot);
  const language = useLocale();
  useEffect(() => {
    if (phase !== "disabled" && phase !== "ready")
      document.title = tr("로그인") + " · OpenHealth";
  }, [phase, language]);
  if (phase === "disabled" || phase === "ready") return children;
  const message =
    phase === "failed"
      ? tr("로그인할 수 없습니다. 다시 시도하세요.")
      : phase === "expired"
        ? tr("세션이 만료되었습니다. 다시 로그인하세요.")
        : phase === "configuration"
          ? tr("인증 설정을 확인하세요.")
          : "";
  const busy = phase === "busy";
  return (
    <main className="oh-access">
      <section aria-labelledby="login-heading">
        <header>
          <div className="brand">
            <Activity />
            OpenHealth
          </div>
          <Language />
        </header>
        <h1 id="login-heading">{tr("조직 계정으로 계속")}</h1>
        <p>{tr("로그인 후 환자 기록과 의료 영상을 열 수 있습니다.")}</p>
        {message && <p role="alert">{message}</p>}
        <Button disabled={busy || phase === "configuration"} onClick={login}>
          {busy ? (
            <>
              <LoaderCircle className="animate-spin" />
              {tr("로그인 중…")}
            </>
          ) : (
            <>
              {import.meta.env.VITE_AUTH_MODE === "oauth2"
                ? tr("로그인")
                : tr("SSO 로그인")}
              <ArrowRight />
            </>
          )}
        </Button>
      </section>
    </main>
  );
}
