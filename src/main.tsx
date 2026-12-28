import { createRoot } from "react-dom/client";
import "./index.css";
import { Access } from "@/auth/Access";
import { Routes } from "./routes";

const appearance = window.matchMedia("(prefers-color-scheme: dark)");
function applyAppearance() {
  document.documentElement.classList.toggle("dark", appearance.matches);
}
applyAppearance();
appearance.addEventListener("change", applyAppearance);

createRoot(document.getElementById("root")!).render(
  <Access>
    <Routes />
  </Access>,
);
