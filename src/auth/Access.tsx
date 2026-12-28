import { config } from "./config";
import {
  Activity,
  ArrowRight,
  Globe2,
  LoaderCircle,
  LogOut,
} from "lucide-react";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button";
import { tr, setLocale, useLocale } from "@/i18n";
import {
  enabled,
  login,
  logout,
  snapshot,
  subscribe,
  privileges,
  storageWarning,
  dismissWarning,
} from "./session";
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
        <Button variant="ghost" data-native-control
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
        </Button>
      )}
    </div>
  );
}
export function Access({ children }: { children: ReactNode }) {
  const [remember, setRemember] = useState(false);
  const scope = useSyncExternalStore(subscribe, privileges);
  const warning = useSyncExternalStore(subscribe, storageWarning);
  const phase = useSyncExternalStore(subscribe, snapshot);
  const language = useLocale();
  useEffect(() => {
    if (phase !== "disabled" && phase !== "ready")
      document.title = tr("로그인") + " · OpenHealth";
  }, [phase, language]);
  if (phase === "disabled") return children;
  if (phase === "ready")
    return (
      <Fragment key={scope}>
        {warning && (
          <div className="oh-auth-notice" role="status">
            {language === "ko"
              ? "이 기기에 로그인을 저장하지 못했습니다. 현재 탭에서만 로그인됩니다."
              : "Sign-in could not be saved. This session is limited to this tab."}
            <Button variant="ghost" data-native-control onClick={() => dismissWarning()}>
              {language === "ko" ? "닫기" : "Dismiss"}
            </Button>
          </div>
        )}
        {children}
      </Fragment>
    );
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
        {!busy && (
          <label className="oh-remember">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            <span>
              {language === "ko"
                ? "이 기기에서 로그인 유지"
                : "Keep me signed in on this device"}
              <small>
                {language === "ko"
                  ? "개인 기기에서만 사용하세요. 최대 30일간 유지됩니다."
                  : "For personal devices only. Up to 30 days."}
              </small>
            </span>
          </label>
        )}
        <Button
          disabled={busy || phase === "configuration"}
          onClick={() => login(remember)}
        >
          {busy ? (
            <>
              <LoaderCircle className="animate-spin" />
              {tr("로그인 중…")}
            </>
          ) : (
            <>
              {config.mode === "oauth2" ? tr("로그인") : tr("SSO 로그인")}
              <ArrowRight />
            </>
          )}
        </Button>
      </section>
    </main>
  );
}
