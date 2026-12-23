import OBR from "@owlbear-rodeo/sdk";
import { createRoot } from "react-dom/client";
import App from "./App";
import { startBackground } from "./background";
import "./index.css";

const view = new URLSearchParams(location.search).get("view");
OBR.onReady(() => {
  if (view === "action" || view === "queue") createRoot(document.getElementById("root")!).render(<App view={view} />);
  else void startBackground().catch(error => console.error("GM Hand Raise", error));
});
