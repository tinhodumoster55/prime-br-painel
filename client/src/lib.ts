import type { ApiResponse } from "./api";
import type { api } from "./api";

const TOKEN_KEY = "spbr_token";

export function getStoredToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function storeToken(token: string): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage unavailable; session lasts only in memory
  }
}

export function fmtBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

/** "2026-12-27" -> "27/12/2026" */
export function fmtDateBR(iso: string): string {
  const [y = "", m = "", d = ""] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** ISO instant -> "07/12/2026 às 14:30" in the viewer's local time. */
export function fmtDateTimeBR(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString("pt-BR");
  const time = d.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${date} às ${time}`;
}

/** Milliseconds left -> "2h 15min", "45min" or "menos de 1 min". */
export function fmtRemaining(ms: number): string {
  if (ms <= 0) return "0 min";
  const totalMin = Math.ceil(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}min` : `${h}h`;
  if (totalMin >= 1) return `${totalMin} min`;
  return "menos de 1 min";
}

/** Device-local today as "YYYY-MM-DD" (for date input defaults). */
export function todayISO(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Parses a typed money value ("35", "35,5", "35,50", "1.234,56") into cents. */
export function parseMoneyBR(text: string): number | null {
  const t = text.trim().replace(/[^\d.,]/g, "");
  if (!t) return null;
  let normalized: string;
  if (t.includes(",")) {
    normalized = t.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    normalized = t.replace(/\./g, "");
  } else {
    normalized = t;
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

/** 3500 -> "35,00" for money inputs. */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

export type Client = ApiResponse<typeof api, "listClients">["clients"][number];
export type Plan = ApiResponse<typeof api, "listPlans">["plans"][number];
export type Payment = ApiResponse<typeof api, "listPayments">["payments"][number];
export type Reminder = ApiResponse<typeof api, "listReminders">["reminders"][number];
export type Settings = ApiResponse<typeof api, "getSettings">;

export type Page =
  | "inicio"
  | "boasvindas"
  | "regras"
  | "clientes"
  | "cobrancas"
  | "pagamentos"
  | "pcgamer"
  | "relatorios"
  | "configuracoes"
  | "suporte"
  | "comunidade"
  | "logs"
  | "bot";

export type VoiceLog =
  ApiResponse<typeof api, "listVoiceLogs">["logs"][number];

export type BotState = ApiResponse<typeof api, "getBotState">;
export type BotEvent = BotState["events"][number];

export type PcGamer = ApiResponse<typeof api, "getPcGamer">;

export type Receipt = ApiResponse<typeof api, "getReceipt">["receipt"];

export type Comprovante = NonNullable<
  ApiResponse<typeof api, "getComprovante">["comprovante"]
>;

export type CommunityMessage =
  ApiResponse<typeof api, "listCommunityMessages">["messages"][number];

export type CommunityChannel =
  | "boas-vindas"
  | "regras"
  | "avisos"
  | "novidades"
  | "suporte"
  | "pagamentos"
  | "geral";

export const STATUS_LABEL: Record<Client["status"], string> = {
  em_dia: "Em Dia",
  proximo: "Em Breve",
  atrasado: "Atrasado",
};

export const KIND_LABEL: Record<string, string> = {
  lembrete: "Lembrete",
  vencimento: "Aviso de vencimento",
  cobranca: "Cobrança",
  vencida: "Assinatura vencida",
  atraso: "Pagamento atrasado",
  tres_dias: "Vence em 3 dias",
  quatro_dias: "Vence em 4 dias",
  vence_hoje: "Vence Hoje",
  conversa: "Conversa",
  pix: "Pix p/ cliente novo",
  recibo: "Nota fiscal / recibo",
  renovacao: "Comprovante de Renovação",
  comprovante: "Comprovante de pagamento",
  boleto: "Boleto",
};

export const METHOD_OPTIONS = ["Pix", "Dinheiro", "Cartão", "Boleto", "Outro"] as const;

export function periodLabel(days: number): string {
  if (days === 30) return "Mensal (30 dias)";
  if (days === 90) return "Trimestral (90 dias)";
  if (days === 180) return "Semestral (180 dias)";
  if (days === 365) return "Anual (365 dias)";
  return `${days} dias`;
}
