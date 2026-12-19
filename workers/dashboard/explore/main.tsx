import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Explore } from "./Explore";
import "./explore.css";
import "../../../apps/examples/gallery/diagram.css";
import "./dark.css";
import { setTheme, theme } from "./strings";

setTheme(theme(), false);
// The scrollbar's width, which the page keeps as room while a dialog holds it still (explore.css html:has).
document.documentElement.style.setProperty("--scrollbar", `${innerWidth - document.documentElement.clientWidth}px`);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Explore />
  </StrictMode>,
);
