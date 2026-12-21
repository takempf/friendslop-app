import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Theme } from "tk-design-system";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource-variable/archivo/wdth.css";
import "tk-design-system/core.css";
import "tk-design-system/themes/bureau.css";
import "./index.css";
import App from "./app/App.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Theme name="bureau" scope="document">
      <App />
    </Theme>
  </StrictMode>,
);
