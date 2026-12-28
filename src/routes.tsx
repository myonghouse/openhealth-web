import { config } from "@/auth/config";
import { allowed, enabled } from "@/auth/session";
import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";
import { tr, useLocale } from "./i18n";

const Patients = lazy(() => import("./App"));
const MyRecords = lazy(() => import("./emr/patient/MyRecords"));
const Clinical = lazy(() => import("./emr/StandaloneClinical"));
const Emr = lazy(() => import("./emr/Emr"));
const Viewer = lazy(() => import("./imaging/Viewer"));
const Atlas = lazy(() => import("./anatomy/Atlas"));

function screen(title: string, Component: ComponentType) {
  return function Screen() {
    const language = useLocale();
    useEffect(() => {
      document.title = tr(title) + " · OpenHealth";
    }, [language]);
    return (
      <Suspense fallback={<p role="status">{tr("화면 준비 중…")}</p>}>
        <Component />
      </Suspense>
    );
  };
}
const root = createRootRoute();
const routeTree = root.addChildren([
  createRoute({
    getParentRoute: () => root,
    path: "/my-records",
    component: screen("내 기록", MyRecords),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/clinical",
    component: screen("EMR", Clinical),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/",
    component: screen("환자 탐색", Patients),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/emr",
    component: screen("EMR", Emr),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/imaging",
    component: screen("의료 영상", Viewer),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/anatomy",
    component: screen("3D 해부학", Atlas),
  }),
]);

// Existing bookmarks and the OIDC return route use #imaging and #anatomy.
// Only public screen names belong in browser history, never search or study state.
function makeRouter() {
  const history = createBrowserHistory({
    parseLocation: () => {
      const patientHome =
        enabled &&
        allowed("patient") &&
        (!config.fhirRead?.trim() || !allowed("fhir")) &&
        !allowed("desk") &&
        !allowed("emr");
      const pathname =
        (location.hash === "#my-records" || (!location.hash && patientHome)) &&
        import.meta.env.VITE_PUBLIC_DEMO !== "true"
          ? "/my-records"
          : location.hash === "#clinical" &&
              import.meta.env.VITE_PUBLIC_DEMO !== "true"
            ? "/clinical"
            : location.hash === "#emr" ||
                (!location.hash && import.meta.env.VITE_PUBLIC_DEMO === "true")
              ? "/emr"
              : location.hash === "#imaging"
                ? "/imaging"
                : location.hash === "#anatomy"
                  ? "/anatomy"
                  : "/";
      return {
        pathname,
        href: pathname,
        search: "",
        hash: "",
        state: window.history.state,
      };
    },
    createHref: (path) =>
      location.pathname +
      (path === "/"
        ? import.meta.env.VITE_PUBLIC_DEMO === "true"
          ? "#patients"
          : ""
        : "#" + path.slice(1)),
  });
  return createRouter({
    routeTree,
    history,
    defaultPreload: false,
    defaultPendingMs: 0,
  });
}
declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
}

// The auth gate mounts this only after consuming callback parameters.
export function Routes() {
  const [router] = useState(makeRouter);
  useEffect(() => () => router.history.destroy(), [router]);
  return <RouterProvider router={router} />;
}
