import { spaceQueryClient } from "@hatch/space-sdk/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";
// Captura o convite de instalação do aplicativo (beforeinstallprompt)
// desde a abertura — ver pwa-install.ts e a seção "Aplicativo do painel".
import "./pwa-install";
// Before rendering: stamps the device target on <html> (see spaceTarget.ts).
import { spaceView } from "./spaceTarget";
import { isStandalone } from "./pwa-install";
import { Widget } from "./Widget";

// Rodando como aplicativo instalado (janela própria), o painel avisa no
// <html> para o CSS dar o respiro da barra de status do aparelho — ver
// theme.css (.pwa-standalone). No navegador comum nada muda.
if (isStandalone()) {
  document.documentElement.classList.add("pwa-standalone");
}

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// If you edit this file: keep `<QueryClientProvider client={spaceQueryClient}>`
// wrapping the app (every space shares the SDK's QueryClient), and keep
// BOTH the `hatch-space-root` class AND the `data-hatch-space-root`
// attribute on the outer div. The SDK styles select on
// `.hatch-space-root[data-hatch-space-root]` to apply mobile safe-area
// insets (notches, gesture bars, etc.), correct viewport sizing, and the
// hosting header/chrome offsets — dropping either breaks layout silently.
//
// The host opens the widget with `#hatch_view=widget`; it renders in the same
// frame as the app, in place of it.
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={spaceQueryClient}>
      <div className="hatch-space-root" data-hatch-space-root>
        {spaceView === "widget" ? <Widget /> : <App />}
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
