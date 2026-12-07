// Widget: a glanceable summary of the billing panel — overdue count front
// and center, plus clients up to date and the month's revenue. Reads the
// same actions as the app; if the owner is not logged in on this device it
// shows a short prompt instead of data.

import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { fmtBRL, getStoredToken } from "./lib";
import { widgetId, widgetSize } from "./spaceTarget";

export function Widget() {
  const token = getStoredToken();
  const auth = useQuery({
    queryKey: ["widget-auth", token],
    queryFn: () => api.getAuthState({ token }),
  });
  const loggedIn = Boolean(auth.data?.authenticated);
  const dash = useQuery({
    queryKey: ["widget-dashboard", token],
    queryFn: () => api.getDashboard({ token }),
    enabled: loggedIn,
  });

  const size = widgetSize ?? "small";
  const d = dash.data;

  return (
    <div
      className="flex h-screen w-screen flex-col justify-center gap-1 p-4"
      data-widget={widgetId ?? "default"}
      data-widget-size={size}
      style={{
        color: "#ffffff",
        background:
          "linear-gradient(160deg, #232348 0%, #232348 60%, #101024 100%)",
      }}
    >
      <p className="text-[11px] font-semibold tracking-[0.16em] uppercase" style={{ color: "#b3b3d1" }}>
        Social Prime BR · Cobranças
      </p>

      {!loggedIn && (
        <p className="text-sm" style={{ color: "#b3b3d1" }}>
          {auth.isPending
            ? "Carregando…"
            : "Abra o painel e faça login para ver o resumo."}
        </p>
      )}

      {loggedIn && dash.isPending && (
        <p className="text-sm" style={{ color: "#b3b3d1" }}>
          Carregando resumo…
        </p>
      )}

      {loggedIn && d && (
        <>
          <div className="flex items-baseline gap-2">
            <span
              className="font-display text-5xl font-bold"
              style={{ color: d.atrasados > 0 ? "#ff4757" : "#22e07a" }}
            >
              {d.atrasados}
            </span>
            <span className="text-sm font-medium">
              {d.atrasados === 1 ? "cliente atrasado" : "clientes atrasados"}
            </span>
          </div>
          {size !== "small" && (
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm" style={{ color: "#b3b3d1" }}>
              <span>
                <strong style={{ color: "#22e07a" }}>{d.emDia}</strong> em dia
              </span>
              <span>
                <strong style={{ color: "#ff8c42" }}>{d.venceHoje}</strong> vence hoje
              </span>
              <span>
                <strong style={{ color: "#ffc531" }}>{d.proximos - d.venceHoje}</strong> em breve
              </span>
              <span>
                <strong style={{ color: "#ffffff" }}>{d.totalClients}</strong> clientes
              </span>
            </div>
          )}
          {(size === "large" || size === "medium") && (
            <p className="mt-1 text-sm" style={{ color: "#b3b3d1" }}>
              Faturamento do mês:{" "}
              <strong style={{ color: "#22e07a" }}>{fmtBRL(d.monthRevenueCents)}</strong>
            </p>
          )}
          {size === "large" && (
            <p className="mt-1 text-sm" style={{ color: "#b3b3d1" }}>
              Agora o painel também é aplicativo: instale no computador,
              Android ou iPhone em Configurações → Aplicativo do painel.
            </p>
          )}
        </>
      )}
    </div>
  );
}
