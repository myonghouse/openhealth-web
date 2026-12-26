import { createRoot } from "react-dom/client";
import "./index.css";
import { Access } from "@/auth/Access";
import { Routes } from "./routes";

createRoot(document.getElementById("root")!).render(
  <Access>
    <Routes />
  </Access>,
);
