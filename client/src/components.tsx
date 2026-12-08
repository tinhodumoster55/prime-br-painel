import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
AlarmClock,
BadgeCheck,
Bell,
CalendarClock,
Check,
Clock3,
Copy,
Download,
FileText,
FlaskConical,
Gamepad2,
MessageCircle,
QrCode,
Tag,
TriangleAlert,
X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { downloadComprovantePdf, shareComprovantePdf } from "./comprovante";
import logoUrl from "./assets/logo-social-prime-br.jpg";
import {
centsToInput,
fmtBRL,
fmtDateBR,
fmtDateTimeBR,
fmtRemaining,
parseMoneyBR,
todayISO,
type Client,
type Comprovante,
type Plan,
type Receipt,
type Settings,
} from "./lib";

const FIELDS = actionFields<typeof Actions>();

// Emoji de cada tag (pedido do Valter): aparece junto com o nome da tag
// em todos os lugares onde ela aparece — lista de Clientes, Detalhes,
// Cobranças, Cobrar agora, Membros da Comunidade e Configurações da
// Comunidade → Tags. Cores, nomes e funções das tags não mudam.
export const TAG_EMOJI = {
  dono: "👑",
  bot: "🤖",
  subdono: "💎",
  distribuidor: "📦",
  equipe: "⭐",
  em_dia: "✅",
  vence_em_breve: "⏰",
  atrasados: "⚠️",
  aguardando_pagamento: "⏳",
  tag_liberada: "✅",
} as const;

export function tagEmojiForId(id: string): string {
  switch (id) {
    case "dono":
      return TAG_EMOJI.dono;
    case "bot":
      return TAG_EMOJI.bot;
    case "subdono":
      return TAG_EMOJI.subdono;
    case "distribuidor":
      return TAG_EMOJI.distribuidor;
    case "equipe":
      return TAG_EMOJI.equipe;
    case "em_dia":
      return TAG_EMOJI.em_dia;
    case "proximo":
    case "vence_em_breve":
      return TAG_EMOJI.vence_em_breve;
    case "atrasado":
    case "atrasados":
      return TAG_EMOJI.atrasados;
    case "aguardando_pagamento":
      return TAG_EMOJI.aguardando_pagamento;
    case "tag_liberada":
    case "liberada":
      return TAG_EMOJI.tag_liberada;
    default:
      return "";
  }
}

// ---------------------------------------------------------------------------
// Official WhatsApp logo (green speech bubble with phone), drawn as an SVG
// so every button that opens WhatsApp is instantly recognizable.
// ---------------------------------------------------------------------------

export function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// BOT tag — Discord-style badge for the assistant, whose name IS
// SOCIAL PRIME BR (renamed by Valter, 2026-12-05). Blurple, bold and
// high-contrast so everyone sees at a glance that she is a bot. Shown
// right next to her name — SOCIAL PRIME BR — in the Community, the
// members lists, the chat header, her messages and the voice room.
// ---------------------------------------------------------------------------

export function BotTag({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-[5px] bg-[#5865f2] px-2 py-[3px] align-middle text-[11px] leading-none font-extrabold tracking-[0.06em] whitespace-nowrap text-white uppercase shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_2px_8px_rgba(88,101,242,0.65)] ${className}`}
      aria-label="Bot — SOCIAL PRIME BR"
      title="Bot — SOCIAL PRIME BR"
    >
      <span aria-hidden>{TAG_EMOJI.bot}</span> BOT
    </span>
  );
}

// ---------------------------------------------------------------------------
// SUBDONO tag — Discord-style badge for the sub-owner of the Clube
// SOCIAL PRIME (Valter's request: Aislan is Subdono). Violet with a
// diamond (💎), right below the gold DONO in hierarchy. Shown next to
// his name in the Community members list, the panel members sidebar
// and in Configurações da Comunidade → Tags.
// ---------------------------------------------------------------------------

export function SubdonoTag({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-[#d8b4fe] bg-[#a855f7] px-2 py-[3px] align-middle text-[11px] leading-none font-extrabold tracking-[0.05em] whitespace-nowrap text-white uppercase shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_2px_8px_rgba(168,85,247,0.55)] ${className}`}
      aria-label="Subdono do servidor"
      title="Subdono do servidor"
    >
      <span aria-hidden>{TAG_EMOJI.subdono}</span> Subdono
    </span>
  );
}

// ---------------------------------------------------------------------------
// DISTRIBUIDOR tag — Discord-style badge for the distributors of the
// Clube SOCIAL PRIME (Valter's request). Teal with a package (📦),
// hand-managed like Subdono and Equipe. Shown next to the member's
// name in the Community members list, the panel members sidebar and
// in Configurações da Comunidade → Tags.
// ---------------------------------------------------------------------------

export function DistribuidorTag({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-[#5eead4] bg-[#0d9488] px-2 py-[3px] align-middle text-[11px] leading-none font-extrabold tracking-[0.05em] whitespace-nowrap text-white uppercase shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_2px_8px_rgba(13,148,136,0.55)] ${className}`}
      aria-label="Distribuidor do servidor"
      title="Distribuidor do servidor"
    >
      <span aria-hidden>{TAG_EMOJI.distribuidor}</span> Distribuidor
    </span>
  );
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Tag do perfil do cliente — a tag que nasce no cadastro e só é liberada
// com o pagamento confirmado. Aguardando: âmbar, com relógio, tracejada
// para deixar claro que ainda NÃO vale. Liberada: verde, com selo.
// ---------------------------------------------------------------------------

export function ClientTagBadge({
  client,
  className = "",
}: {
  client: Pick<Client, "tagStatus" | "planName" | "name">;
  className?: string;
}) {
  if (client.tagStatus === "liberada") {
    return (
      <span
        className={`inline-flex items-center justify-center gap-2.5 rounded-full bg-[rgba(35,165,89,0.16)] px-4 py-1.5 text-xs font-bold whitespace-nowrap text-[#7be495] ring-1 ring-[rgba(35,165,89,0.45)] ${className}`}
        title={`Tag de ${client.name} liberada — pagamento confirmado${client.planName ? ` · plano ${client.planName}` : ""}`}
        aria-label={`Tag liberada de ${client.name}`}
      >
        <span aria-hidden>{TAG_EMOJI.tag_liberada}</span>
        Tag liberada
        <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center justify-center gap-2.5 rounded-full border border-dashed border-[rgba(240,178,50,0.65)] bg-[rgba(240,178,50,0.12)] px-4 py-1.5 text-xs font-bold whitespace-nowrap text-[#ffd97a] ${className}`}
      title={`Tag de ${client.name} aguardando pagamento — só é liberada quando o pagamento for confirmado`}
      aria-label={`Tag de ${client.name} aguardando pagamento`}
    >
      <span aria-hidden>{TAG_EMOJI.aguardando_pagamento}</span>
      Aguardando pagamento
      <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden />
    </span>
  );
}

// ---------------------------------------------------------------------------
// Teste do cliente — selo e controles do teste gratuito (1h, 3h ou 6h).
// O teste fica registrado no cliente com início e término; o selo mostra
// o tempo restante enquanto vale e "teste encerrado" depois que acaba.
// O teste NÃO é pagamento: não muda vencimento nem a tag do perfil.
// PRAZO DE 5 DIAS ÚTEIS: quando o teste termina sem pagamento
// confirmado, começa o prazo de 5 dias úteis para o cliente responder e
// pagar (o servidor calcula deadlineDate/businessDaysRemaining). O selo
// vira o prazo — âmbar enquanto há tempo, vermelho quando faltam 2 dias
// úteis ou menos — e, passado o prazo sem pagamento, o painel exclui
// esse cliente de teste automaticamente. Quem já pagou (tag liberada)
// nunca é excluído: o selo dele segue o cinza de "teste encerrado".
// ---------------------------------------------------------------------------

export function ClientTestBadge({
  client,
  className = "",
}: {
  client: Pick<Client, "test" | "name" | "tagStatus">;
  className?: string;
}) {
  const [, setTick] = useState(0);
  const test = client.test;
  useEffect(() => {
    if (!test?.active) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 30000);
    return () => window.clearInterval(id);
  }, [test?.active]);
  if (!test) return null;
  const remaining = new Date(test.endsAt).getTime() - Date.now();
  const active = remaining > 0;
  if (active) {
    return (
      <span
        className={`inline-flex items-center justify-center gap-2 rounded-full bg-[rgba(56,189,248,0.14)] px-3.5 py-1.5 text-xs font-bold whitespace-nowrap text-[#7dd3fc] ring-1 ring-[rgba(56,189,248,0.45)] ${className}`}
        title={`Teste de ${test.hours}h de ${client.name}: começou ${fmtDateTimeBR(test.startedAt)} e termina ${fmtDateTimeBR(test.endsAt)}. Quando terminar, começa o prazo de 5 dias úteis para responder e pagar — até ${fmtDateBR(test.deadlineDate)}.`}
        aria-label={`Teste de ${test.hours} horas em andamento para ${client.name}, faltam ${fmtRemaining(remaining)}`}
      >
        <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden />
        Teste de {test.hours}h · faltam {fmtRemaining(remaining)}
      </span>
    );
  }
  if (client.tagStatus !== "liberada") {
    const days = test.businessDaysRemaining;
    const urgent = days <= 2;
    const daysText =
      days === 1 ? "falta 1 dia útil" : `faltam ${days} dias úteis`;
    return (
      <span
        className={`inline-flex items-center justify-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-bold whitespace-nowrap ring-1 ${
          urgent
            ? "bg-[rgba(242,63,67,0.16)] text-[#ff8a94] ring-[rgba(242,63,67,0.55)]"
            : "bg-[rgba(240,178,50,0.14)] text-[#ffc531] ring-[rgba(240,178,50,0.5)]"
        } ${className}`}
        title={`O teste de ${test.hours}h de ${client.name} terminou ${fmtDateTimeBR(test.endsAt)} e ele ainda não pagou. Prazo de 5 dias úteis para responder e pagar: até ${fmtDateBR(test.deadlineDate)} (${daysText}). Passado o prazo sem pagamento, o painel exclui este cliente de teste automaticamente.`}
        aria-label={`Prazo do teste de ${client.name}: responder e pagar até ${fmtDateBR(test.deadlineDate)}, ${daysText}`}
      >
        {urgent ? (
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
        ) : (
          <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
        )}
        Prazo do teste: até {fmtDateBR(test.deadlineDate)} · {daysText}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center justify-center gap-2 rounded-full bg-[rgba(148,163,184,0.12)] px-3.5 py-1.5 text-xs font-bold whitespace-nowrap text-[#a5b4c8] ring-1 ring-[rgba(148,163,184,0.35)] ${className}`}
      title={`O teste de ${test.hours}h de ${client.name} terminou ${fmtDateTimeBR(test.endsAt)}`}
      aria-label={`Teste de ${test.hours} horas de ${client.name} já encerrado`}
    >
      <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden />
      Teste de {test.hours}h encerrado
    </span>
  );
}

// Caixa de teste nos Detalhes do cliente: mostra o teste registrado
// (qual, início, término, tempo restante ou encerrado) e os botões para
// liberar um teste de 1h, 3h ou 6h — ou encerrar/limpar o registro.
export function ClientTestControls({
  token,
  client,
}: {
  token: string;
  client: Client;
}) {
  const queryClient = useQueryClient();
  const [, setTick] = useState(0);
  const test = client.test;
  useEffect(() => {
    if (!test) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 30000);
    return () => window.clearInterval(id);
  }, [test]);

  const start = useMutation({
    mutationFn: async (hours: 1 | 3 | 6) =>
      await api.startClientTest({ token, clientId: client.id, hours }),
    onSuccess: () => void queryClient.invalidateQueries(),
  });
  const end = useMutation({
    mutationFn: async () => await api.endClientTest({ token, clientId: client.id }),
    onSuccess: () => void queryClient.invalidateQueries(),
  });

  const remaining = test ? new Date(test.endsAt).getTime() - Date.now() : 0;
  const active = remaining > 0;
  const busy = start.isPending || end.isPending;

  return (
    <div className="mt-4 rounded-[10px] border border-[rgba(56,189,248,0.4)] bg-[rgba(56,189,248,0.07)] px-4 py-3.5">
      <p className="flex items-center gap-2 text-base font-bold text-white">
        <FlaskConical className="h-5 w-5 text-[#7dd3fc]" aria-hidden />
        Teste para o cliente
      </p>
      {test ? (
        <div className="mt-2 text-sm text-[#d6ecfa]">
          <p>
            <strong className="text-white">Teste de {test.hours}h</strong>{" "}
            {active ? (
              <>
                em andamento — faltam{" "}
                <strong className="text-white">{fmtRemaining(remaining)}</strong>.
              </>
            ) : (
              <>já encerrado.</>
            )}
          </p>
          <p className="mt-1">
            Início: {fmtDateTimeBR(test.startedAt)} · Término:{" "}
            {fmtDateTimeBR(test.endsAt)}
          </p>
          {/* Prazo de 5 dias úteis depois do teste (regra do dono) */}
          {client.tagStatus === "liberada" ? (
            <p className="mt-2 rounded-[8px] bg-[rgba(35,165,89,0.14)] px-3 py-2 text-[13px] font-semibold text-[#4ade80] ring-1 ring-[rgba(35,165,89,0.4)]">
              Pagamento confirmado — a tag deste cliente está liberada, então
              o prazo do teste NÃO exclui ele do painel.
            </p>
          ) : active ? (
            <p className="mt-2 rounded-[8px] bg-[rgba(240,178,50,0.1)] px-3 py-2 text-[13px] text-[#ffe1a1] ring-1 ring-[rgba(240,178,50,0.35)]">
              Quando o teste terminar, começa o prazo de{" "}
              <strong className="text-white">5 dias úteis</strong> para este
              cliente responder e pagar:{" "}
              <strong className="text-white">
                até {fmtDateBR(test.deadlineDate)}
              </strong>
              . Se o prazo acabar sem pagamento confirmado, o painel exclui
              este cliente de teste automaticamente.
            </p>
          ) : (
            <div
              className={`mt-2 rounded-[8px] px-3 py-2 text-[13px] ring-1 ${
                test.businessDaysRemaining <= 2
                  ? "bg-[rgba(242,63,67,0.13)] text-[#ffb3ba] ring-[rgba(242,63,67,0.5)]"
                  : "bg-[rgba(240,178,50,0.1)] text-[#ffe1a1] ring-[rgba(240,178,50,0.35)]"
              }`}
              role={test.businessDaysRemaining <= 2 ? "alert" : undefined}
            >
              <p className="font-semibold">
                {test.businessDaysRemaining <= 2 ? "⚠️ " : ""}Prazo para
                responder e pagar:{" "}
                <strong className="text-white">
                  até {fmtDateBR(test.deadlineDate)}
                </strong>{" "}
                —{" "}
                {test.businessDaysRemaining === 1
                  ? "falta 1 dia útil"
                  : `faltam ${test.businessDaysRemaining} dias úteis`}
                .
              </p>
              <p className="mt-1">
                {test.businessDaysRemaining <= 2
                  ? "O prazo está acabando: se ele não responder e não pagar até essa data, o painel exclui este cliente de teste automaticamente."
                  : "Se ele não responder e não pagar até essa data, o painel exclui este cliente de teste automaticamente."}
              </p>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-1 text-sm text-[#d6ecfa]">
          Nenhum teste registrado para este cliente.
        </p>
      )}
      <p className="mt-2 text-xs text-[#9fc6e8]">
        O teste não é pagamento: não muda o vencimento nem a tag do perfil — o
        cliente continua como Aguardando pagamento até pagar. Depois que o
        teste termina, ele tem 5 dias úteis para responder e pagar; sem
        pagamento nesse prazo, o cliente de teste é excluído
        automaticamente. Quem já pagou ou nunca fez teste nunca é excluído
        por essa regra.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {([1, 3, 6] as const).map((h) => (
          <button
            key={h}
            type="button"
            disabled={busy}
            onClick={() => start.mutate(h)}
            aria-label={`Liberar teste de ${h} hora${h > 1 ? "s" : ""} para ${client.name}`}
            className="inline-flex items-center gap-1.5 rounded-[9px] bg-gradient-to-b from-[#38bdf8] to-[#0369a1] px-3 py-2 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-50"
          >
            <FlaskConical className="h-4 w-4" aria-hidden />
            Teste de {h}h
          </button>
        ))}
        {test && (
          <button
            type="button"
            disabled={busy}
            onClick={() => end.mutate()}
            aria-label={`Encerrar e limpar o teste de ${client.name}`}
            className="inline-flex items-center gap-1.5 rounded-[9px] border border-[rgba(148,163,184,0.5)] px-3 py-2 text-sm font-semibold text-[#dbe7f3] transition hover:bg-white/5 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden />
            {active ? "Encerrar teste" : "Limpar registro"}
          </button>
        )}
      </div>
      {(start.isError || end.isError) && (
        <p role="alert" className="mt-2 text-sm text-[#ff8a94]">
          Não foi possível salvar o teste. Tente de novo.
        </p>
      )}
    </div>
  );
}

export function StatusBadge({ client }: { client: Client }) {
  if (client.status === "em_dia") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[rgba(34,224,122,0.14)] px-2.5 py-1 text-xs font-semibold text-[#22e07a]">
        <span className="h-2 w-2 shrink-0 rounded-full bg-[#22e07a] shadow-[0_0_6px_rgba(34,224,122,0.9)]" aria-hidden /> Em Dia
      </span>
    );
  }
  if (client.status === "proximo") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[rgba(255,140,66,0.15)] px-2.5 py-1 text-xs font-semibold text-[#ffa25e]">
        <span className="h-2 w-2 shrink-0 rounded-full bg-[#ff8c42] shadow-[0_0_6px_rgba(255,140,66,0.9)]" aria-hidden />
        {client.daysUntilDue === 0 ? "Vence hoje" : `Vence em ${client.daysUntilDue}d`}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[rgba(255,71,87,0.14)] px-2.5 py-1 text-xs font-semibold text-[#ff6b7a]">
      <span className="h-2 w-2 shrink-0 rounded-full bg-[#f23f43] shadow-[0_0_6px_rgba(242,63,67,0.9)]" aria-hidden />
      Atrasado {client.daysLate}d
    </span>
  );
}

// ---------------------------------------------------------------------------
// Situação visual do cliente — as 4 cores pedidas pelo Valter para a área
// de Clientes: 🟢 Em dia (verde), 🟡 Aguardando pagamento (amarelo),
// 🟠 Vence em breve (laranja), 🔴 Atrasado (vermelho). Derivada SÓ dos
// dados reais do cliente: o status da assinatura (em_dia/proximo/
// atrasado, calculado do vencimento) e a tag do perfil
// (aguardando_pagamento/liberada). Prioridade: atrasado vence tudo;
// aguardando pagamento (tag ainda não liberada) vem antes de vence em
// breve/em dia, porque é a pendência que o dono precisa resolver.
// ---------------------------------------------------------------------------

export type ClientVisualStatus = "em_dia" | "aguardando" | "proximo" | "atrasado";

export function visualStatusOf(
  client: Pick<Client, "status" | "tagStatus">,
): ClientVisualStatus {
  if (client.status === "atrasado") return "atrasado";
  if (client.tagStatus === "aguardando_pagamento") return "aguardando";
  if (client.status === "proximo") return "proximo";
  return "em_dia";
}

export const VISUAL_STATUS_META: Record<
  ClientVisualStatus,
  { label: string; dot: string; text: string; bg: string; ring: string }
> = {
  em_dia: {
    label: "Em dia",
    dot: "#22e07a",
    text: "text-[#22e07a]",
    bg: "bg-[rgba(34,224,122,0.13)]",
    ring: "ring-[rgba(34,224,122,0.4)]",
  },
  aguardando: {
    label: "Aguardando pagamento",
    dot: "#f0b232",
    text: "text-[#ffd97a]",
    bg: "bg-[rgba(240,178,50,0.13)]",
    ring: "ring-[rgba(240,178,50,0.45)]",
  },
  proximo: {
    label: "Vence em breve",
    dot: "#ff8c42",
    text: "text-[#ffa25e]",
    bg: "bg-[rgba(255,140,66,0.14)]",
    ring: "ring-[rgba(255,140,66,0.45)]",
  },
  atrasado: {
    label: "Atrasado",
    dot: "#f23f43",
    text: "text-[#ff6b7a]",
    bg: "bg-[rgba(242,63,67,0.13)]",
    ring: "ring-[rgba(242,63,67,0.45)]",
  },
};

/** Selo da situação visual (4 cores) usado nos cartões da área de Clientes. */
export function VisualStatusBadge({ client }: { client: Client }) {
  const vs = visualStatusOf(client);
  const meta = VISUAL_STATUS_META[vs];
  const detail =
    vs === "proximo"
      ? client.daysUntilDue === 0
        ? " · hoje"
        : ` · em ${client.daysUntilDue}d`
      : vs === "atrasado"
        ? ` · ${client.daysLate}d`
        : "";
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-bold whitespace-nowrap ring-1 ${meta.bg} ${meta.text} ${meta.ring}`}
      aria-label={`Situação de ${client.name}: ${meta.label}${detail}`}
    >
      <span
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ background: meta.dot, boxShadow: `0 0 6px ${meta.dot}` }}
        aria-hidden
      />
      {meta.label}
      {detail}
    </span>
  );
}

// ---------------------------------------------------------------------------

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 px-0 pt-0 pb-28 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={`panel-metal mx-2 max-h-[calc(100dvh-8rem)] w-full vscroll overflow-y-auto rounded-[var(--radius)] p-5 sm:mx-0 sm:max-h-[92vh] ${
          wide ? "sm:max-w-2xl" : "sm:max-w-md"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-semibold tracking-wide text-white uppercase">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg p-2 text-[var(--dim)] transition hover:bg-white/5 hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="text-sm text-[var(--dim)]">{message}</p>
      <div className="mt-5 flex gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 rounded-[10px] border border-[var(--border)] px-4 py-2.5 font-semibold text-white transition hover:bg-white/5"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="flex-1 rounded-[10px] bg-[#ff4757] px-4 py-2.5 font-semibold text-white transition hover:bg-[#e03347]"
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function FieldError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-3 rounded-[10px] bg-[rgba(255,71,87,0.12)] px-3 py-2 text-sm text-[#ff8a94]">
      {message}
    </p>
  );
}

export function PrimaryButton({
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="w-full rounded-[10px] bg-gradient-to-b from-[#5865f2] to-[#4752c4] px-4 py-2.5 font-semibold text-white shadow-[0_0_16px_rgba(88,101,242,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// WhatsApp actions for one client
// ---------------------------------------------------------------------------

type WaKind =
  | "lembrete"
  | "vencimento"
  | "cobranca"
  | "vencida"
  | "atraso"
  | "tres_dias"
  | "quatro_dias"
  | "vence_hoje"
  | "conversa";

export function WhatsAppActions({
  token,
  client,
  compact,
  rowOnMobile,
}: {
  token: string;
  client: Client;
  compact?: boolean;
  // On phones the two buttons sit side by side in a full-width row
  // (instead of a squeezed column at the right edge); from sm up the
  // stacked column layout is kept.
  rowOnMobile?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
  } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  const toggle = () => {
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      const menuHeight = 472;
      const menuWidth = 256;
      const left = Math.max(
        8,
        Math.min(rect.left, window.innerWidth - menuWidth - 8),
      );
      if (rect.bottom + 8 + menuHeight <= window.innerHeight) {
        setMenuPos({ top: rect.bottom + 8, left });
      } else {
        setMenuPos({ bottom: window.innerHeight - rect.top + 8, left });
      }
    }
    setOpen((v) => !v);
  };

  const send = useMutation({
    mutationFn: async (kind: WaKind) =>
      await api.sendReminder({ token, clientId: client.id, kind }),
    onError: (e) => setError(e instanceof Error ? e.message : "Erro ao gerar a mensagem."),
  });

  const sendPixMut = useMutation({
    mutationFn: async () => await api.sendPix({ token, clientId: client.id }),
    onError: (e) => setError(e instanceof Error ? e.message : "Erro ao gerar a mensagem."),
  });

  const handlePix = () => {
    setError(null);
    const win = window.open("about:blank", "_blank");
    sendPixMut.mutate(undefined, {
      onSuccess: (res) => {
        if (win) win.location.href = res.url;
        else window.open(res.url, "_blank");
        setOpen(false);
      },
      onError: () => {
        if (win) win.close();
      },
    });
  };

  const handle = (kind: WaKind) => {
    setError(null);
    const win = window.open("about:blank", "_blank");
    send.mutate(kind, {
      onSuccess: (res) => {
        if (win) win.location.href = res.url;
        else window.open(res.url, "_blank");
        setOpen(false);
      },
      onError: () => {
        if (win) win.close();
      },
    });
  };

  const itemCls =
    "flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm font-medium text-white transition hover:bg-[rgba(88,101,242,0.14)] disabled:opacity-50";

  return (
    <div
      className={
        rowOnMobile
          ? "flex w-full flex-row gap-2 sm:w-auto sm:flex-col sm:items-stretch sm:gap-1.5"
          : "flex flex-col items-stretch gap-1.5"
      }
    >
      {/* "Vence Hoje" has its own separate button, above Cobrar — it is the
          only message that does not live inside the Cobrar menu. */}
      <button
        type="button"
        onClick={() => handle("vence_hoje")}
        disabled={send.isPending}
        aria-label={`Enviar mensagem Vence Hoje no WhatsApp para ${client.name}`}
        className={`inline-flex items-center justify-center gap-2 rounded-[10px] bg-gradient-to-b from-[#ffc531] to-[#e09c00] font-bold whitespace-nowrap text-[#101024] shadow-[0_0_12px_rgba(255,197,49,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 ${
          compact ? "px-3 py-1.5 text-sm" : "px-3.5 py-2 text-sm"
        } ${rowOnMobile ? "min-w-0 flex-1 sm:flex-none" : ""}`}
      >
        <WhatsAppIcon className={compact ? "h-5 w-5 shrink-0" : "h-5.5 w-5.5 shrink-0"} />
        Vence Hoje
      </button>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={`Enviar mensagem no WhatsApp para ${client.name}`}
        className={`inline-flex items-center justify-center gap-2 rounded-[10px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] font-semibold whitespace-nowrap text-white shadow-[0_0_12px_rgba(34,224,122,0.3)] transition hover:brightness-110 ${
          compact ? "px-3 py-1.5 text-sm" : "px-3.5 py-2 text-sm"
        } ${rowOnMobile ? "min-w-0 flex-1 sm:flex-none" : ""}`}
      >
        <WhatsAppIcon className={compact ? "h-5 w-5 shrink-0" : "h-5.5 w-5.5 shrink-0"} />
        Cobrar
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />
          <div
            className="panel-metal fixed z-50 w-64 overflow-hidden py-1.5"
            style={
              menuPos
                ? {
                    top: menuPos.top,
                    bottom: menuPos.bottom,
                    left: menuPos.left,
                  }
                : undefined
            }
          >
            <button type="button" className={itemCls} disabled={send.isPending} onClick={() => handle("lembrete")}>
              <Bell className="h-4 w-4 text-[#ffc531]" aria-hidden /> Enviar lembrete
              <WhatsAppIcon className="ml-auto h-4.5 w-4.5 shrink-0 text-[#25d366]" />
            </button>
            <button type="button" className={itemCls} disabled={send.isPending} onClick={() => handle("vencimento")}>
              <CalendarClock className="h-4 w-4 text-[#ffc531]" aria-hidden /> Aviso de vencimento
              <WhatsAppIcon className="ml-auto h-4.5 w-4.5 shrink-0 text-[#25d366]" />
            </button>
            <button type="button" className={itemCls} disabled={send.isPending} onClick={() => handle("cobranca")}>
              <MessageCircle className="h-4 w-4 text-[#949cf7]" aria-hidden /> Enviar cobrança
              <WhatsAppIcon className="ml-auto h-4.5 w-4.5 shrink-0 text-[#25d366]" />
            </button>
            <button type="button" className={itemCls} disabled={send.isPending} onClick={() => handle("vencida")}>
              <TriangleAlert className="h-4 w-4 text-[#ff4757]" aria-hidden /> Assinatura vencida
              <WhatsAppIcon className="ml-auto h-4.5 w-4.5 shrink-0 text-[#25d366]" />
            </button>
            <button type="button" className={itemCls} disabled={send.isPending} onClick={() => handle("atraso")}>
              <AlarmClock className="h-4 w-4 text-[#ff4757]" aria-hidden /> Pagamento atrasado
              <WhatsAppIcon className="ml-auto h-4.5 w-4.5 shrink-0 text-[#25d366]" />
            </button>
            <button type="button" className={itemCls} disabled={send.isPending} onClick={() => handle("tres_dias")}>
              <CalendarClock className="h-4 w-4 text-[#ffc531]" aria-hidden /> Vence em 3 dias
              <WhatsAppIcon className="ml-auto h-4.5 w-4.5 shrink-0 text-[#25d366]" />
            </button>
            <button type="button" className={itemCls} disabled={send.isPending} onClick={() => handle("quatro_dias")}>
              <CalendarClock className="h-4 w-4 text-[#ffc531]" aria-hidden /> Vence em 4 dias
              <WhatsAppIcon className="ml-auto h-4.5 w-4.5 shrink-0 text-[#25d366]" />
            </button>
            <button type="button" className={itemCls} disabled={sendPixMut.isPending} onClick={handlePix}>
              <QrCode className="h-4 w-4 text-[#22e07a]" aria-hidden /> Enviar Pix
              <WhatsAppIcon className="ml-auto h-4.5 w-4.5 shrink-0 text-[#25d366]" />
            </button>
            <div className="my-1 border-t border-[var(--border)]" />
            <button type="button" className={itemCls} disabled={send.isPending} onClick={() => handle("conversa")}>
              <WhatsAppIcon className="h-5 w-5 shrink-0 text-[#25d366]" /> Abrir conversa no WhatsApp
            </button>
            {error && (
              <p role="alert" className="px-3.5 py-2 text-xs text-[#ff8a94]">
                {error}
              </p>
            )}
          </div>
        </>
      )}
      {error && !open && (
        <p role="alert" className="max-w-64 px-0.5 text-xs text-[#ff8a94]">
          {error}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Client create / edit form
// ---------------------------------------------------------------------------

export function ClientFormModal({
  token,
  plans,
  client,
  onClose,
}: {
  token: string;
  plans: Plan[];
  client?: Client;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const editing = Boolean(client);
  const [name, setName] = useState(client?.name ?? "");
  const [whatsapp, setWhatsapp] = useState(client?.whatsapp ?? "");
  const [planId, setPlanId] = useState<string>(
    client?.planId ? String(client.planId) : "",
  );
  const [planName, setPlanName] = useState(client?.planName ?? "");
  const [amount, setAmount] = useState(
    client ? centsToInput(client.amountCents) : "",
  );
  const [previousAmount, setPreviousAmount] = useState(
    client?.previousAmountCents != null
      ? centsToInput(client.previousAmountCents)
      : "",
  );
  const [periodDays, setPeriodDays] = useState(String(client?.periodDays ?? 30));
  const [startDate, setStartDate] = useState(client?.startDate ?? todayISO());
  const [dueDate, setDueDate] = useState(client?.dueDate ?? "");
  const [notes, setNotes] = useState(client?.notes ?? "");
  const [error, setError] = useState<string | null>(null);

  const activePlans = plans.filter((p) => p.active);

  const pickPlan = (id: string) => {
    setPlanId(id);
    const plan = plans.find((p) => String(p.id) === id);
    if (plan) {
      setPlanName(plan.name);
      setAmount(centsToInput(plan.priceCents));
      setPeriodDays(String(plan.periodDays));
    }
  };

  const save = useMutation({
    mutationFn: async (payload: {
      amountCents: number;
      period: number;
      planIdNum: number | null;
      prevCents: number | null;
    }) => {
      const base = {
        token,
        name: name.trim(),
        whatsapp: whatsapp.trim(),
        planId: payload.planIdNum,
        planName: planName.trim(),
        amountCents: payload.amountCents,
        previousAmountCents: payload.prevCents,
        periodDays: payload.period,
        startDate,
        notes,
      };
      return editing && client
        ? await api.updateClient({ ...base, id: client.id, dueDate })
        : await api.createClient({
            ...base,
            ...(dueDate ? { dueDate } : {}),
          });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Erro ao salvar o cliente."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Informe o nome completo do cliente.");
      return;
    }
    if (whatsapp.replace(/\D/g, "").length < 8) {
      setError("Informe o número de WhatsApp do cliente.");
      return;
    }
    const amountCents = parseMoneyBR(amount);
    if (amountCents === null) {
      setError("Informe o valor da assinatura (ex.: 35,00).");
      return;
    }
    const period = Number(periodDays);
    if (!Number.isInteger(period) || period < 1) {
      setError("Informe o período da assinatura em dias.");
      return;
    }
    let prevCents: number | null = null;
    if (previousAmount.trim()) {
      prevCents = parseMoneyBR(previousAmount);
      if (prevCents === null) {
        setError("Informe o valor anterior ao reajuste (ex.: 60,00) ou deixe o campo vazio.");
        return;
      }
      if (prevCents === amountCents) prevCents = null;
    }
    if (editing && !dueDate) {
      setError("Informe a data de vencimento.");
      return;
    }
    save.mutate({
      amountCents,
      period,
      planIdNum: planId ? Number(planId) : null,
      prevCents,
    });
  };

  const labelCls = "mb-1.5 block text-sm font-medium text-[var(--dim)]";

  return (
    <Modal title={editing ? "Editar cliente" : "Novo cliente"} onClose={onClose} wide>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="cf-name" className={labelCls}>Nome completo</label>
          <input
            id="cf-name"
            {...FIELDS.createClient.name}
            className="input-dark"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex.: Maria Silva"
            autoComplete="name"
          />
        </div>
        <div>
          <label htmlFor="cf-whats" className={labelCls}>WhatsApp</label>
          <input
            id="cf-whats"
            {...FIELDS.createClient.whatsapp}
            className="input-dark"
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            placeholder="(11) 99999-9999"
            inputMode="tel"
            autoComplete="tel"
          />
        </div>
        <div>
          <label htmlFor="cf-plan" className={labelCls}>Plano cadastrado</label>
          <select
            id="cf-plan"
            className="input-dark"
            value={planId}
            onChange={(e) => pickPlan(e.target.value)}
          >
            <option value="">Plano manual / avulso</option>
            {activePlans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {fmtBRL(p.priceCents)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="cf-planname" className={labelCls}>Nome do plano</label>
          <input
            id="cf-planname"
            {...FIELDS.createClient.planName}
            className="input-dark"
            value={planName}
            onChange={(e) => setPlanName(e.target.value)}
            placeholder="Ex.: STARPLAY"
          />
        </div>
        <div>
          <label htmlFor="cf-amount" className={labelCls}>Valor da assinatura (R$)</label>
          <input
            id="cf-amount"
            className="input-dark"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="35,00"
            inputMode="decimal"
          />
        </div>
        <div>
          <label htmlFor="cf-period" className={labelCls}>Período (dias)</label>
          <input
            id="cf-period"
            {...FIELDS.createClient.periodDays}
            className="input-dark"
            value={periodDays}
            onChange={(e) => setPeriodDays(e.target.value)}
          />
        </div>
        {editing && (
          <div className="sm:col-span-2">
            <label htmlFor="cf-prev-amount" className={labelCls}>
              Valor anterior ao reajuste (R$) — opcional
            </label>
            <input
              id="cf-prev-amount"
              className="input-dark"
              value={previousAmount}
              onChange={(e) => setPreviousAmount(e.target.value)}
              placeholder="Ex.: 60,00"
              inputMode="decimal"
            />
            <p className="mt-1 text-xs text-[var(--dim)]">
              Preenchido, as mensagens de cobrança e lembrete deste cliente mostram o
              aviso de reajuste: “o valor passa de valor anterior para o valor atual”.
              O aviso some sozinho quando o próximo pagamento é registrado. Deixe
              vazio para não mostrar aviso.
            </p>
          </div>
        )}
        <div>
          <label htmlFor="cf-start" className={labelCls}>Data de contratação</label>
          <input
            id="cf-start"
            className="input-dark"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="cf-due" className={labelCls}>
            Data de vencimento{editing ? "" : " (vazio = contratação + período)"}
          </label>
          <input
            id="cf-due"
            className="input-dark"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="cf-notes" className={labelCls}>Observações</label>
          <textarea
            id="cf-notes"
            {...FIELDS.createClient.notes}
            className="input-dark min-h-20"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Aparelho, usuário, login, preferências…"
          />
        </div>
        {/* Tag do perfil — nasce Aguardando pagamento no cadastro e só
            é liberada quando o pagamento é confirmado. */}
        <div className="sm:col-span-2">
          {editing && client ? (
            <div
              className={`rounded-[10px] border px-4 py-3 ${
                client.tagStatus === "liberada"
                  ? "border-[rgba(35,165,89,0.5)] bg-[rgba(35,165,89,0.1)]"
                  : "border-dashed border-[rgba(240,178,50,0.55)] bg-[rgba(240,178,50,0.08)]"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-white">Tag do perfil</span>
                <ClientTagBadge client={client} />
              </div>
              <p className="mt-1.5 text-sm text-[var(--dim)]">
                {client.tagStatus === "liberada"
                  ? "Esta tag já está liberada porque o pagamento deste cliente foi confirmado no painel."
                  : "Esta tag ainda está aguardando: ela só é liberada quando você confirmar o pagamento deste cliente em Registrar pagamento."}
              </p>
            </div>
          ) : (
            <div className="rounded-[10px] border border-dashed border-[rgba(240,178,50,0.55)] bg-[rgba(240,178,50,0.08)] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-white">Tag do perfil</span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-[rgba(240,178,50,0.65)] bg-[rgba(240,178,50,0.12)] px-2.5 py-1 text-xs font-bold whitespace-nowrap text-[#ffd97a]">
                  <span aria-hidden>{TAG_EMOJI.aguardando_pagamento}</span>
                  Aguardando pagamento
                  <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                </span>
              </div>
              <p className="mt-1.5 text-sm text-[var(--dim)]">
                Ao salvar este cadastro, a tag entra no perfil do cliente como{" "}
                <strong className="text-[#ffd97a]">Aguardando pagamento</strong> — ela
                ainda não fica liberada. Só depois que o pagamento dele for
                confirmado no painel é que a tag é liberada e passa a valer no
                perfil.
              </p>
            </div>
          )}
        </div>
        <div className="sticky bottom-0 z-10 -mx-5 -mb-5 border-t border-[var(--border)] bg-[#232348] px-5 pt-3 pb-5 sm:col-span-2">
          <FieldError message={error} />
          <div className="mt-2 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-[10px] border border-[var(--border)] px-4 py-2.5 font-semibold text-white transition hover:bg-white/5"
            >
              Cancelar
            </button>
            <div className="flex-1">
              <PrimaryButton type="submit" disabled={save.isPending}>
                {save.isPending ? "Salvando…" : editing ? "Salvar alterações" : "Cadastrar cliente"}
              </PrimaryButton>
            </div>
          </div>
          {client && (
            <p className="mt-3 text-xs text-[var(--dim)]">
              Vencimento atual: {fmtDateBR(client.dueDate)} · Status calculado automaticamente pela data.
            </p>
          )}
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// PC Gamer transfer — the transfer function that lives inside each client.
// Moves ONE payment's amount into Valter's PC Gamer cofrinho. Used in the
// client detail (per payment) and on the payment confirmation screen.
// ---------------------------------------------------------------------------

export function PcGamerTransferButton({
  token,
  paymentId,
  amountCents,
  clientName,
  inPcGamer,
  size = "normal",
}: {
  token: string;
  paymentId: number;
  amountCents: number;
  clientName: string;
  inPcGamer: boolean;
  size?: "normal" | "large" | "card";
}) {
  const queryClient = useQueryClient();
  const [newTotal, setNewTotal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const transfer = useMutation({
    mutationFn: async () => await api.transferToPcGamer({ token, paymentId }),
    onSuccess: (res) => {
      setNewTotal(res.pcGamerTotalCents);
      setError(null);
      void queryClient.invalidateQueries();
    },
    onError: (e) =>
      setError(
        e instanceof Error
          ? e.message
          : "Não foi possível transferir. Tente novamente.",
      ),
  });

  if (inPcGamer || newTotal !== null) {
    if (size === "card") {
      return (
        <p
          className="inline-flex h-10 items-center justify-center gap-2.5 rounded-[9px] bg-[rgba(35,165,89,0.18)] px-4 text-[12.5px] font-bold whitespace-nowrap text-[#7be495]"
          title={`${fmtBRL(amountCents)} de ${clientName} já está no PC Gamer`}
        >
          <Check className="h-4.5 w-4.5 shrink-0 text-[#23a559]" aria-hidden />
          No PC Gamer
        </p>
      );
    }
    return (
      <p
        className={`flex items-center gap-2 rounded-[10px] bg-[rgba(35,165,89,0.15)] font-medium text-[#7be495] ${
          size === "large" ? "w-full px-4 py-3 text-[15px]" : "px-3 py-2 text-sm"
        }`}
      >
        <Check className="h-5 w-5 shrink-0 text-[#23a559]" aria-hidden />
        <span>
          <strong className="text-white">{fmtBRL(amountCents)}</strong> já está
          no <strong className="text-white">PC Gamer</strong>
          {newTotal !== null && (
            <>
              {" "}— total no cofrinho agora:{" "}
              <strong className="text-white">{fmtBRL(newTotal)}</strong>
            </>
          )}
        </span>
      </p>
    );
  }

  if (size === "card") {
    return (
      <span className="grid gap-1.5">
        <button
          type="button"
          onClick={() => transfer.mutate()}
          disabled={transfer.isPending}
          aria-label={`Transferir ${fmtBRL(amountCents)} de ${clientName} para o PC Gamer`}
          title={`Transferir ${fmtBRL(amountCents)} para o PC Gamer`}
          className="inline-flex h-10 items-center justify-center gap-2.5 rounded-[9px] bg-gradient-to-b from-[#1a7ef5] to-[#0b2a4a] px-4 text-[12.5px] font-bold whitespace-nowrap text-white shadow-[0_0_14px_rgba(0,87,201,0.55)] ring-1 ring-[#7cc7ff]/60 transition hover:brightness-125 disabled:opacity-60"
        >
          <Gamepad2 className="h-4.5 w-4.5 shrink-0" aria-hidden />
          {transfer.isPending ? "Transferindo…" : "PC Gamer"}
        </button>
        <FieldError message={error} />
      </span>
    );
  }

  return (
    <div className={size === "large" ? "grid w-full gap-1.5" : "grid gap-1.5"}>
      <button
        type="button"
        onClick={() => transfer.mutate()}
        disabled={transfer.isPending}
        aria-label={`Transferir ${fmtBRL(amountCents)} de ${clientName} para o PC Gamer`}
        className={
          size === "large"
            ? "inline-flex w-full items-center justify-center gap-2 rounded-[10px] bg-gradient-to-b from-[#0057c9] to-[#0b2a4a] px-4 py-3.5 text-base font-bold text-white shadow-[0_0_18px_rgba(0,87,201,0.45)] transition hover:brightness-125 disabled:opacity-60"
            : "inline-flex items-center justify-center gap-1.5 rounded-[9px] bg-gradient-to-b from-[#0057c9] to-[#0b2a4a] px-3 py-2 text-[13px] font-bold whitespace-nowrap text-white transition hover:brightness-125 disabled:opacity-60"
        }
      >
        <Gamepad2 className={size === "large" ? "h-5.5 w-5.5" : "h-4.5 w-4.5"} aria-hidden />
        {transfer.isPending
          ? "Transferindo…"
          : `Transferir ${fmtBRL(amountCents)} para o PC Gamer`}
      </button>
      <FieldError message={error} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Nota fiscal / recibo — generated automatically for every confirmed
// payment. View it in the panel, download it as a file, or send it to the
// client on WhatsApp (same wa.me pattern as the panel's other messages).
// ---------------------------------------------------------------------------

/** Downloads the receipt text as a .txt file named after its number. */
export function downloadReceipt(receipt: Receipt) {
  const slug = receipt.clientName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const blob = new Blob([receipt.text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `nota-fiscal-${receipt.number.toLowerCase()}${slug ? `-${slug}` : ""}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Green WhatsApp button that sends the payment's receipt to the client. */
export function SendReceiptWhatsAppButton({
  token,
  paymentId,
  clientName,
  receiptNumber,
  large,
}: {
  token: string;
  paymentId: number;
  clientName: string;
  receiptNumber?: string | null;
  large?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: async () => await api.sendReceipt({ token, paymentId }),
    onError: (e) =>
      setError(
        e instanceof Error ? e.message : "Erro ao preparar o envio da nota.",
      ),
  });

  const handle = () => {
    setError(null);
    const win = window.open("about:blank", "_blank");
    send.mutate(undefined, {
      onSuccess: (res) => {
        if (win) win.location.href = res.url;
        else window.open(res.url, "_blank");
      },
      onError: () => {
        if (win) win.close();
      },
    });
  };

  return (
    <span className={large ? "grid w-full gap-1.5" : "inline-grid gap-1"}>
      <button
        type="button"
        onClick={handle}
        disabled={send.isPending}
        aria-label={`Enviar nota fiscal${receiptNumber ? ` ${receiptNumber}` : ""} no WhatsApp para ${clientName}`}
        className={
          large
            ? "inline-flex w-full items-center justify-center gap-2 rounded-[10px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] px-4 py-3 text-base font-bold text-white shadow-[0_0_16px_rgba(34,224,122,0.35)] transition hover:brightness-110 disabled:opacity-60"
            : "inline-flex items-center justify-center gap-1.5 rounded-[9px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] px-3 py-2 text-[13px] font-bold whitespace-nowrap text-white transition hover:brightness-110 disabled:opacity-60"
        }
      >
        <WhatsAppIcon className={large ? "h-5.5 w-5.5" : "h-4.5 w-4.5"} />
        {send.isPending ? "Preparando…" : "Enviar nota no WhatsApp"}
      </button>
      <FieldError message={error} />
    </span>
  );
}

/**
 * Green WhatsApp button that sends the Comprovante de Renovação — the
 * payment-confirmation MESSAGE (client name, renewal date, amount paid,
 * plan, status "Assinatura ativa" and next due date at 23:55, filled
 * from the payment's real data; model editable in Configurações).
 */
export function SendRenewalWhatsAppButton({
  token,
  paymentId,
  clientName,
  large,
}: {
  token: string;
  paymentId: number;
  clientName: string;
  large?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: async () =>
      await api.sendRenewalConfirmation({ token, paymentId }),
    onError: (e) =>
      setError(
        e instanceof Error
          ? e.message
          : "Erro ao preparar o Comprovante de Renovação.",
      ),
  });

  const handle = () => {
    setError(null);
    const win = window.open("about:blank", "_blank");
    send.mutate(undefined, {
      onSuccess: (res) => {
        if (win) win.location.href = res.url;
        else window.open(res.url, "_blank");
      },
      onError: () => {
        if (win) win.close();
      },
    });
  };

  return (
    <span className={large ? "grid w-full gap-1.5" : "inline-grid gap-1"}>
      <button
        type="button"
        onClick={handle}
        disabled={send.isPending}
        aria-label={`Enviar Comprovante de Renovação no WhatsApp para ${clientName}`}
        className={
          large
            ? "inline-flex w-full items-center justify-center gap-2 rounded-[10px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] px-4 py-3 text-base font-bold text-white shadow-[0_0_16px_rgba(34,224,122,0.35)] transition hover:brightness-110 disabled:opacity-60"
            : "inline-flex items-center justify-center gap-1.5 rounded-[9px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] px-3 py-2 text-[13px] font-bold whitespace-nowrap text-white transition hover:brightness-110 disabled:opacity-60"
        }
      >
        <WhatsAppIcon className={large ? "h-5.5 w-5.5" : "h-4.5 w-4.5"} />
        {send.isPending
          ? "Preparando…"
          : "Enviar Comprovante de Renovação no WhatsApp"}
      </button>
      <FieldError message={error} />
    </span>
  );
}

/** Modal that shows one payment's nota fiscal/recibo, with download + WhatsApp send. */
export function ReceiptModal({
  token,
  paymentId,
  onClose,
}: {
  token: string;
  paymentId: number;
  onClose: () => void;
}) {
  const receiptQuery = useQuery({
    queryKey: ["receipt", token, paymentId],
    queryFn: () => api.getReceipt({ token, paymentId }),
  });
  const receipt = receiptQuery.data?.receipt;

  return (
    <Modal
      title={receipt ? `Nota fiscal ${receipt.number}` : "Nota fiscal / recibo"}
      onClose={onClose}
    >
      {receiptQuery.isPending && <div className="panel-metal h-56 animate-pulse" />}
      {receiptQuery.isError && (
        <p role="alert" className="rounded-[10px] bg-[rgba(255,71,87,0.12)] px-3 py-2 text-sm text-[#ff8a94]">
          Não foi possível carregar a nota deste pagamento.{" "}
          <button type="button" className="underline" onClick={() => void receiptQuery.refetch()}>
            Tentar novamente
          </button>
        </p>
      )}
      {receipt && (
        <div className="grid gap-4">
          {/* The receipt itself, on a light "paper" card: exactly the text
              that is downloaded and sent on WhatsApp. */}
          <div className="rounded-[10px] bg-[#f4f4f0] px-4 py-4 text-[#101024] shadow-[0_2px_10px_rgba(0,0,0,0.35)]">
            <pre className="text-[14px] leading-relaxed whitespace-pre-wrap">{receipt.text}</pre>
          </div>
          <p className="text-xs text-[var(--dim)]">
            Nota gerada automaticamente quando o pagamento foi confirmado, com
            os dados do cliente, do plano e da {receipt.companyName}.
          </p>
          <div className="grid gap-2">
            <SendReceiptWhatsAppButton
              token={token}
              paymentId={receipt.paymentId}
              clientName={receipt.clientName}
              receiptNumber={receipt.number}
              large
            />
            <SendRenewalWhatsAppButton
              token={token}
              paymentId={receipt.paymentId}
              clientName={receipt.clientName}
              large
            />
            <button
              type="button"
              onClick={() => downloadReceipt(receipt)}
              aria-label={`Baixar a nota fiscal ${receipt.number} de ${receipt.clientName}`}
              className="inline-flex w-full items-center justify-center gap-2 rounded-[10px] border border-[var(--border)] px-4 py-3 font-semibold text-white transition hover:bg-white/5"
            >
              <Download className="h-5 w-5" aria-hidden /> Baixar nota (arquivo)
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Small "Nota" button used in payment lists — opens the ReceiptModal. */
export function ReceiptViewButton({
  paymentId,
  clientName,
  receiptNumber,
  onOpen,
}: {
  paymentId: number;
  clientName: string;
  receiptNumber?: string | null;
  onOpen: (paymentId: number) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(paymentId)}
      aria-label={`Ver nota fiscal${receiptNumber ? ` ${receiptNumber}` : ""} do pagamento de ${clientName}`}
      title={receiptNumber ? `Nota fiscal ${receiptNumber}` : "Nota fiscal / recibo"}
      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[9px] border border-[rgba(88,101,242,0.55)] bg-[rgba(88,101,242,0.14)] px-2.5 text-[12.5px] font-bold whitespace-nowrap text-[#c7ccff] transition hover:bg-[rgba(88,101,242,0.28)]"
    >
      <FileText className="h-4.5 w-4.5 shrink-0" aria-hidden />
      {receiptNumber ?? "Nota"}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Corrigir a data do pagamento — when a payment was registered with the
// wrong date, the owner fixes it here and the payment, its nota fiscal and
// the comprovante all pass to show the real payment/contract date.
// ---------------------------------------------------------------------------

export type PaymentDateTarget = {
  paymentId: number;
  clientName: string;
  amountCents: number;
  paidAt: string;
};

/** Small "Data" button used in payment lists — opens the EditPaymentDateModal. */
export function EditPaymentDateButton({
  target,
  onOpen,
}: {
  target: PaymentDateTarget;
  onOpen: (target: PaymentDateTarget) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(target)}
      aria-label={`Corrigir a data do pagamento de ${target.clientName}, hoje em ${fmtDateBR(target.paidAt)}`}
      title="Corrigir a data do pagamento"
      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[9px] border border-[var(--border)] px-2.5 text-[12.5px] font-bold whitespace-nowrap text-[#e9e9f6] transition hover:bg-white/5 hover:text-white"
    >
      <CalendarClock className="h-4.5 w-4.5 shrink-0" aria-hidden />
      Data
    </button>
  );
}

/** Modal to correct a payment's date; the comprovante follows the new date. */
export function EditPaymentDateModal({
  token,
  target,
  onClose,
}: {
  token: string;
  target: PaymentDateTarget;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [paidAt, setPaidAt] = useState(target.paidAt);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () =>
      await api.updatePaymentDate({
        token,
        paymentId: target.paymentId,
        paidAt,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: (e) =>
      setError(
        e instanceof Error ? e.message : "Não foi possível corrigir a data.",
      ),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!paidAt) {
      setError("Escolha a data correta do pagamento.");
      return;
    }
    save.mutate();
  };

  const labelCls =
    "mb-2 block text-xs font-bold tracking-[0.02em] text-[#b3b3d1] uppercase";

  return (
    <Modal title="Corrigir data do pagamento" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <p className="text-sm text-[var(--dim)]">
          Pagamento de{" "}
          <strong className="text-white">{fmtBRL(target.amountCents)}</strong>{" "}
          de <strong className="text-white">{target.clientName}</strong>, hoje
          marcado como pago em{" "}
          <strong className="text-white">{fmtDateBR(target.paidAt)}</strong>.
          Escolha a data em que o pagamento foi feito de verdade — o
          comprovante e a nota fiscal passam a mostrar essa data.
        </p>
        <div>
          <label htmlFor="fix-payment-date" className={labelCls}>
            Data do pagamento
          </label>
          <input
            id="fix-payment-date"
            {...FIELDS.updatePaymentDate.paidAt}
            className="input-dark"
            type="date"
            value={paidAt}
            onChange={(e) => setPaidAt(e.target.value)}
          />
        </div>
        <FieldError message={error} />
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-[10px] border border-[var(--border)] px-4 py-2.5 font-semibold text-white transition hover:bg-white/5"
          >
            Cancelar
          </button>
          <div className="flex-1">
            <PrimaryButton type="submit" disabled={save.isPending}>
              {save.isPending ? "Salvando…" : "Salvar data correta"}
            </PrimaryButton>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Comprovante de pagamento — generated from the Clients tab for the
// client's most recent CONFIRMED payment. It is NOT a boleto to pay: the
// client already paid, and this is the proof of that payment. It is a
// REAL formatted document (comprovante layout with the SOCIAL PRIME BR
// data, client, plan, amount paid, payment date, payment method and the
// renewed due date), rendered below exactly as it goes into the PDF file
// (client/src/comprovante.ts) that is downloaded and SENT AS A FILE on
// WhatsApp — never as plain text.
// ---------------------------------------------------------------------------

/**
 * The comprovante document itself, on a light "paper" card — the same
 * layout the PDF file carries: header with the company, the green
 * "Pagamento Confirmado" band, the amount paid in big type, the payment
 * fields (client, plan, date, method, renewed due date) and the company
 * data.
 */
export function ComprovanteDocument({ comprovante }: { comprovante: Comprovante }) {
  const company = comprovante.companyName.trim() || "SOCIAL PRIME BR";
  // The comprovante's date is the REAL payment date (paidAt), not the day
  // the document happened to be generated in the panel — the client may
  // have paid/contracted on an earlier day than the registration.
  const emission = fmtDateBR(comprovante.paidAt);
  const labelCls =
    "text-[9px] font-semibold tracking-[0.06em] text-neutral-500 uppercase";
  const valueCls = "mt-0.5 truncate text-[13px] text-neutral-900";
  return (
    <div className="overflow-hidden rounded-[10px] bg-white text-neutral-900 shadow-[0_2px_10px_rgba(0,0,0,0.35)]">
      {/* Logo strip — the panel's registered SOCIAL PRIME BR logo
          COVERS the whole black band at the very top of the comprovante:
          the image spans the band's full width, edge to edge, with no
          black borders on the sides and its height following the real
          aspect ratio — never cropped, never stretched — exactly as it
          goes into the PDF. */}
      <div className="bg-black">
        <img
          src={logoUrl}
          alt={`Logo ${company}`}
          className="block h-auto w-full"
        />
      </div>

      {/* Header */}
      <div className="flex items-start justify-between gap-3 bg-gradient-to-r from-[#0b2a4a] to-[#0057c9] px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-[17px] leading-tight font-bold text-white">
            {company}
          </p>
          <p className="mt-0.5 text-xs text-[#bfe6ff]">Comprovante de Pagamento</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[8.5px] font-semibold tracking-[0.06em] text-[#bfe6ff] uppercase">
            Documento
          </p>
          <p className="text-[15px] leading-tight font-bold text-white">
            {comprovante.number}
          </p>
          <p className="text-[10px] text-[#bfe6ff]">Emitido em {emission}</p>
        </div>
      </div>

      {/* Confirmed band */}
      <div className="bg-[#149552] px-4 py-2.5 text-center">
        <p className="flex items-center justify-center gap-1.5 text-[15px] font-extrabold tracking-[0.04em] text-white uppercase">
          <BadgeCheck className="h-5 w-5" aria-hidden /> Pagamento confirmado
        </p>
        <p className="mt-0.5 text-[11px] text-[#d2f5e0]">
          Recebemos o pagamento descrito abaixo
        </p>
      </div>

      {/* Amount paid */}
      <div className="px-4 pt-3 text-center">
        <p className="text-[9px] font-semibold tracking-[0.08em] text-neutral-500 uppercase">
          Valor pago
        </p>
        <p className="mt-0.5 text-[26px] leading-tight font-extrabold text-[#0d6633]">
          {fmtBRL(comprovante.amountCents)}
        </p>
      </div>

      {/* Payment fields */}
      <div className="px-4 pt-2">
        <div className="grid grid-cols-5 gap-x-3 border-t border-neutral-300 py-1.5">
          <div className="col-span-3 min-w-0">
            <p className={labelCls}>Recebido de (cliente)</p>
            <p className={`${valueCls} font-bold`}>{comprovante.clientName}</p>
          </div>
          <div className="col-span-2 min-w-0">
            <p className={labelCls}>Tag do perfil</p>
            <p className={`${valueCls} font-bold`}>
              {comprovante.tagStatus === "liberada"
                ? "✅ Tag liberada"
                : "⏳ Aguardando pagamento"}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-5 gap-x-3 border-t border-neutral-300 py-1.5">
          <div className="col-span-3 min-w-0">
            <p className={labelCls}>Plano</p>
            <p className={valueCls}>{comprovante.planName || "Assinatura"}</p>
          </div>
          <div className="col-span-2 min-w-0">
            <p className={labelCls}>Data do pagamento</p>
            <p className={`${valueCls} font-bold`}>
              {fmtDateBR(comprovante.paidAt)}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-5 gap-x-3 border-t border-b border-neutral-300 py-1.5">
          <div className="col-span-3 min-w-0">
            <p className={labelCls}>Forma de pagamento</p>
            <p className={valueCls}>{comprovante.method}</p>
          </div>
          <div className="col-span-2 min-w-0">
            <p className={labelCls}>Assinatura renovada até</p>
            <p className={`${valueCls} font-bold`}>
              {fmtDateBR(comprovante.newDueDate)}
            </p>
          </div>
        </div>
      </div>

      {/* Company data */}
      <div className="mx-4 mt-3 rounded-[4px] border border-neutral-300 px-3 py-2.5 text-[12.5px] leading-relaxed text-neutral-800">
        <p className="font-bold text-neutral-900">Dados da {company}:</p>
        <p>
          Empresa: <span className="font-semibold">{company}</span>
        </p>
        {comprovante.pixKey && (
          <p>
            Pix: <span className="font-semibold">{comprovante.pixKey}</span>
          </p>
        )}
        {comprovante.pixHolder && <p>Titular: {comprovante.pixHolder}</p>}
        {comprovante.pixBank && <p>Banco: {comprovante.pixBank}</p>}
      </div>

      <p className="px-4 pt-3 pb-1 text-center text-[10.5px] text-neutral-500">
        Este comprovante prova que o pagamento acima foi recebido e confirmado.
      </p>
      <p className="pb-3 text-center text-[10px] text-neutral-500">
        {company} — Obrigado pela preferência!
      </p>
    </div>
  );
}

/**
 * Green WhatsApp button that sends the client's comprovante AS A FILE:
 * the comprovante PDF goes through the device share sheet, so picking
 * WhatsApp there delivers the comprovante as a document (not as text).
 * On browsers without file sharing, the PDF is downloaded and the
 * client's WhatsApp chat opens with the caption, ready for the owner to
 * attach the file. Either way the send is logged in the history by the
 * sendComprovante action.
 */
export function SendComprovanteWhatsAppButton({
  token,
  comprovante,
  large,
}: {
  token: string;
  comprovante: Comprovante;
  large?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = useMutation({
    mutationFn: async () =>
      await api.sendComprovante({ token, clientId: comprovante.clientId }),
    onError: (e) =>
      setError(
        e instanceof Error ? e.message : "Erro ao registrar o envio do comprovante.",
      ),
  });

  const handle = async () => {
    setError(null);
    setNote(null);
    setBusy(true);
    // 1) Share the PDF file first (keeps the tap's user activation, which
    //    the share sheet requires). Choosing WhatsApp sends the document.
    const result = await shareComprovantePdf(comprovante);
    if (result === "shared") {
      send.mutate();
      setNote("Comprovante compartilhado como arquivo PDF. ✅");
      setBusy(false);
      return;
    }
    if (result === "cancelled") {
      setNote("Compartilhamento cancelado — o comprovante não foi enviado.");
      setBusy(false);
      return;
    }
    // 2) Fallback: download the PDF and open the client's WhatsApp chat
    //    with the caption, so the owner attaches the downloaded file.
    const win = window.open("about:blank", "_blank");
    void downloadComprovantePdf(comprovante);
    send.mutate(undefined, {
      onSuccess: (res) => {
        if (win) win.location.href = res.url;
        else window.open(res.url, "_blank");
        setNote(
          "O arquivo do comprovante (PDF) foi baixado e a conversa do cliente abriu no WhatsApp — é só anexar o arquivo do comprovante na conversa e enviar.",
        );
      },
      onError: () => {
        if (win) win.close();
        setNote(
          "O arquivo do comprovante (PDF) foi baixado. Abra o WhatsApp do cliente e anexe o arquivo na conversa.",
        );
      },
      onSettled: () => setBusy(false),
    });
  };

  return (
    <span className={large ? "grid w-full gap-1.5" : "inline-grid gap-1"}>
      <button
        type="button"
        onClick={() => void handle()}
        disabled={busy || send.isPending}
        aria-label={`Enviar comprovante de pagamento ${comprovante.number} como arquivo no WhatsApp para ${comprovante.clientName}`}
        className={
          large
            ? "inline-flex w-full items-center justify-center gap-2 rounded-[10px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] px-4 py-3 text-base font-bold text-white shadow-[0_0_16px_rgba(34,224,122,0.35)] transition hover:brightness-110 disabled:opacity-60"
            : "inline-flex items-center justify-center gap-1.5 rounded-[9px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] px-3 py-2 text-[13px] font-bold whitespace-nowrap text-white transition hover:brightness-110 disabled:opacity-60"
        }
      >
        <WhatsAppIcon className={large ? "h-5.5 w-5.5" : "h-4.5 w-4.5"} />
        {busy || send.isPending ? "Preparando…" : "Enviar comprovante no WhatsApp"}
      </button>
      {note && (
        <span role="status" className="text-xs text-[var(--dim)]">
          {note}
        </span>
      )}
      <FieldError message={error} />
    </span>
  );
}

/**
 * Modal that shows one client's comprovante de pagamento document, with
 * PDF download + WhatsApp file send. When the client has no confirmed
 * payment yet, there is no comprovante — the modal says so plainly.
 */
export function ComprovanteModal({
  token,
  clientId,
  clientName,
  onClose,
}: {
  token: string;
  clientId: number;
  clientName: string;
  onClose: () => void;
}) {
  const comprovanteQuery = useQuery({
    queryKey: ["comprovante", token, clientId],
    queryFn: () => api.getComprovante({ token, clientId }),
  });
  const comprovante = comprovanteQuery.data?.comprovante;
  const [fixDate, setFixDate] = useState(false);

  return (
    <>
    <Modal
      title={comprovante ? `Comprovante ${comprovante.number}` : "Comprovante de pagamento"}
      onClose={onClose}
    >
      {comprovanteQuery.isPending && <div className="panel-metal h-56 animate-pulse" />}
      {comprovanteQuery.isError && (
        <p role="alert" className="rounded-[10px] bg-[rgba(255,71,87,0.12)] px-3 py-2 text-sm text-[#ff8a94]">
          Não foi possível carregar o comprovante deste cliente.{" "}
          <button type="button" className="underline" onClick={() => void comprovanteQuery.refetch()}>
            Tentar novamente
          </button>
        </p>
      )}
      {comprovanteQuery.data && !comprovante && (
        <div className="grid gap-3">
          <p className="rounded-[10px] bg-[rgba(240,178,50,0.12)] px-3 py-2.5 text-sm font-medium text-[#ffd97a]">
            {clientName} ainda não tem nenhum pagamento confirmado no painel.
          </p>
          <p className="text-sm text-[var(--dim)]">
            O comprovante é a prova de um pagamento que o cliente já fez —
            ele é gerado a partir do pagamento mais recente registrado dele.
            Assim que o pagamento for registrado, o comprovante fica
            disponível aqui para ver, baixar e enviar no WhatsApp.
          </p>
        </div>
      )}
      {comprovante && (
        <div className="grid gap-4">
          {/* The comprovante document itself — the same layout the PDF file carries. */}
          <ComprovanteDocument comprovante={comprovante} />
          <p className="text-xs text-[var(--dim)]">
            Este é o comprovante do pagamento mais recente de{" "}
            {comprovante.clientName} — {comprovante.planName || "Assinatura"},{" "}
            {fmtBRL(comprovante.amountCents)} pagos em{" "}
            {fmtDateBR(comprovante.paidAt)} via {comprovante.method}. Ao
            enviar, o comprovante vai como <strong>arquivo PDF</strong>{" "}
            (documento), não como texto: no celular, escolha o WhatsApp na
            tela de compartilhar; no computador, o PDF é baixado e a
            conversa do cliente abre para você anexar o arquivo.
          </p>
          <div className="grid gap-2">
            <SendComprovanteWhatsAppButton token={token} comprovante={comprovante} large />
            <button
              type="button"
              onClick={() => void downloadComprovantePdf(comprovante)}
              aria-label={`Baixar o comprovante de pagamento ${comprovante.number} de ${comprovante.clientName} em PDF`}
              className="inline-flex w-full items-center justify-center gap-2 rounded-[10px] border border-[var(--border)] px-4 py-3 font-semibold text-white transition hover:bg-white/5"
            >
              <Download className="h-5 w-5" aria-hidden /> Baixar comprovante (PDF)
            </button>
            <button
              type="button"
              onClick={() => setFixDate(true)}
              aria-label={`Corrigir a data do pagamento do comprovante ${comprovante.number} de ${comprovante.clientName}`}
              className="inline-flex w-full items-center justify-center gap-2 rounded-[10px] border border-[rgba(240,178,50,0.55)] px-4 py-3 font-semibold text-[#ffd97a] transition hover:bg-[rgba(240,178,50,0.12)]"
            >
              <CalendarClock className="h-5 w-5" aria-hidden /> Data errada? Corrigir a data do pagamento
            </button>
          </div>
        </div>
      )}
    </Modal>
    {fixDate && comprovante && (
      <EditPaymentDateModal
        token={token}
        target={{
          paymentId: comprovante.paymentId,
          clientName: comprovante.clientName,
          amountCents: comprovante.amountCents,
          paidAt: comprovante.paidAt,
        }}
        onClose={() => setFixDate(false)}
      />
    )}
    </>
  );
}

/**
 * "Comprovante" button on each client (Clients list card/row and client
 * detail): opens the ComprovanteModal with the proof of that client's
 * most recent confirmed payment — ver, baixar e enviar no WhatsApp.
 */
export function ComprovanteButton({
  token,
  client,
  size = "card",
}: {
  token: string;
  client: Client;
  size?: "card" | "large";
}) {
  const [show, setShow] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setShow(true)}
        aria-label={`Ver e enviar o comprovante de pagamento de ${client.name}`}
        title={`Comprovante de ${client.name} — prova do pagamento já feito: ver, baixar e enviar no WhatsApp`}
        className={
          size === "large"
            ? "inline-flex items-center justify-center gap-2.5 rounded-[10px] border border-[rgba(35,165,89,0.6)] bg-[rgba(35,165,89,0.13)] px-5 py-2.5 text-sm font-semibold text-[#4ade80] transition hover:bg-[rgba(35,165,89,0.25)]"
            : "inline-flex h-10 items-center justify-center gap-2.5 rounded-[9px] border border-[rgba(35,165,89,0.6)] bg-[rgba(35,165,89,0.13)] px-4 text-[12.5px] font-bold whitespace-nowrap text-[#4ade80] transition hover:bg-[rgba(35,165,89,0.25)]"
        }
      >
        <BadgeCheck className={size === "large" ? "h-4 w-4 shrink-0" : "h-4.5 w-4.5 shrink-0"} aria-hidden />
        Comprovante
      </button>
      {show && (
        <ComprovanteModal
          token={token}
          clientId={client.id}
          clientName={client.name}
          onClose={() => setShow(false)}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Payment registration form
// ---------------------------------------------------------------------------

export function PaymentModal({
  token,
  client,
  clients,
  onClose,
}: {
  token: string;
  client?: Client;
  clients?: Client[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [clientId, setClientId] = useState<string>(
    client ? String(client.id) : "",
  );
  const selected =
    client ?? clients?.find((c) => String(c.id) === clientId);
  const [amount, setAmount] = useState(
    client ? centsToInput(client.amountCents) : "",
  );
  const [method, setMethod] = useState<string>("Pix");
  const [paidAt, setPaidAt] = useState(todayISO());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{
    newDue: string;
    name: string;
    paymentId: number;
    amountCents: number;
    inPcGamer: boolean;
    pcGamerTotalCents: number;
    receipt: Receipt;
    tagStatus: Client["tagStatus"];
    planName: string;
  } | null>(null);
  const [showReceipt, setShowReceipt] = useState(false);

  const pickClient = (id: string) => {
    setClientId(id);
    const c = clients?.find((x) => String(x.id) === id);
    if (c) setAmount(centsToInput(c.amountCents));
  };

  const save = useMutation({
    mutationFn: async (payload: { amountCents: number; clientIdNum: number }) =>
      await api.registerPayment({
        token,
        clientId: payload.clientIdNum,
        amountCents: payload.amountCents,
        method: method as "Pix" | "Dinheiro" | "Cartão" | "Boleto" | "Outro",
        paidAt,
        notes,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries();
      setDone({
        newDue: res.client.dueDate,
        name: res.client.name,
        paymentId: res.payment.id,
        amountCents: res.payment.amountCents,
        inPcGamer: res.payment.inPcGamer,
        pcGamerTotalCents: res.pcGamerTotalCents,
        receipt: res.receipt,
        tagStatus: res.client.tagStatus,
        planName: res.client.planName,
      });
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Erro ao registrar o pagamento."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const clientIdNum = selected?.id ?? (clientId ? Number(clientId) : NaN);
    if (!Number.isInteger(clientIdNum)) {
      setError("Selecione o cliente.");
      return;
    }
    const amountCents = parseMoneyBR(amount);
    if (amountCents === null || amountCents <= 0) {
      setError("Informe o valor recebido (ex.: 35,00).");
      return;
    }
    if (!paidAt) {
      setError("Informe a data do pagamento.");
      return;
    }
    save.mutate({ amountCents, clientIdNum });
  };

  const labelCls = "mb-1.5 block text-sm font-medium text-[var(--dim)]";

  if (done) {
    return (
      <Modal title="Pagamento confirmado" onClose={onClose}>
        <div className="flex flex-col items-center py-2 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-[rgba(34,224,122,0.15)]">
            <Check className="h-7 w-7 text-[#22e07a]" aria-hidden />
          </span>
          <p className="mt-4 text-white">
            Pagamento de <strong>{done.name}</strong> registrado com sucesso.
          </p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Novo vencimento: <strong className="text-white">{fmtDateBR(done.newDue)}</strong> — o status do cliente já foi atualizado.
          </p>
          {done.tagStatus === "liberada" && (
            <div className="mt-4 w-full rounded-[10px] border-2 border-[#23a559] bg-[rgba(35,165,89,0.14)] px-4 py-3.5 text-left">
              <p className="flex flex-wrap items-center gap-2 text-base font-bold text-white">
                <Tag className="h-5.5 w-5.5 text-[#22e07a]" aria-hidden />
                Tag do perfil liberada
                <ClientTagBadge
                  client={{
                    tagStatus: done.tagStatus,
                    planName: done.planName,
                    name: done.name,
                  }}
                />
              </p>
              <p className="mt-1 text-sm text-[#bfe9cd]">
                Com este pagamento confirmado, a tag de{" "}
                <strong className="text-white">{done.name}</strong> saiu de
                Aguardando pagamento e agora está{" "}
                <strong className="text-white">liberada</strong> no perfil dele(a).
              </p>
            </div>
          )}
          <div className="mt-4 w-full rounded-[10px] border-2 border-[#f0b232] bg-[rgba(240,178,50,0.1)] px-4 py-3.5 text-left">
            <p className="flex items-center gap-2 text-base font-bold text-white">
              <BadgeCheck className="h-5.5 w-5.5 text-[#f0b232]" aria-hidden />
              Comprovante de Renovação — confirmação do pagamento
            </p>
            <p className="mt-1 text-sm text-[#f3e3bb]">
              Envie ao cliente a mensagem de confirmação: nome, data da
              renovação, valor pago, plano, status{" "}
              <strong className="text-white">Assinatura ativa</strong>, a tag
              do perfil dele(a) e próximo vencimento{" "}
              <strong className="text-white">
                {fmtDateBR(done.newDue)} às 23:55
              </strong>{" "}
              — tudo preenchido com os dados reais deste pagamento.
            </p>
            <div className="mt-3">
              <SendRenewalWhatsAppButton
                token={token}
                paymentId={done.paymentId}
                clientName={done.name}
                large
              />
            </div>
          </div>
          <div className="mt-4 w-full rounded-[10px] border-2 border-[#23a559] bg-[rgba(35,165,89,0.12)] px-4 py-3.5 text-left">
            <p className="flex items-center gap-2 text-base font-bold text-white">
              <FileText className="h-5.5 w-5.5 text-[#22e07a]" aria-hidden />
              Nota fiscal {done.receipt.number} gerada automaticamente
            </p>
            <p className="mt-1 text-sm text-[#bfe9cd]">
              A nota de <strong className="text-white">{done.name}</strong> —{" "}
              {done.receipt.planName || "Assinatura"},{" "}
              <strong className="text-white">{fmtBRL(done.receipt.amountCents)}</strong>{" "}
              via {done.receipt.method} em {fmtDateBR(done.receipt.paidAt)} — já
              está pronta. Envie ao cliente no WhatsApp ou veja e baixe a nota:
            </p>
            <div className="mt-3 grid gap-2">
              <SendReceiptWhatsAppButton
                token={token}
                paymentId={done.paymentId}
                clientName={done.name}
                receiptNumber={done.receipt.number}
                large
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowReceipt(true)}
                  aria-label={`Ver a nota fiscal ${done.receipt.number} de ${done.name}`}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-[10px] border border-[rgba(34,224,122,0.5)] px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-[rgba(35,165,89,0.18)]"
                >
                  <FileText className="h-4.5 w-4.5" aria-hidden /> Ver nota
                </button>
                <button
                  type="button"
                  onClick={() => downloadReceipt(done.receipt)}
                  aria-label={`Baixar a nota fiscal ${done.receipt.number} de ${done.name}`}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-[10px] border border-[rgba(34,224,122,0.5)] px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-[rgba(35,165,89,0.18)]"
                >
                  <Download className="h-4.5 w-4.5" aria-hidden /> Baixar nota
                </button>
              </div>
            </div>
          </div>
          <div className="mt-4 w-full rounded-[10px] border-2 border-[#0057c9] bg-[rgba(0,87,201,0.16)] px-4 py-3.5 text-left">
            <p className="flex items-center gap-2 text-base font-bold text-white">
              <Gamepad2 className="h-5.5 w-5.5 text-[#7cc7ff]" aria-hidden />
              PC Gamer — transfira este pagamento
            </p>
            <p className="mt-1 text-sm text-[#bfe6ff]">
              Quer guardar os <strong className="text-white">{fmtBRL(done.amountCents)}</strong> de{" "}
              {done.name} no seu PC Gamer? Toque no botão abaixo — hoje o
              cofrinho tem{" "}
              <strong className="text-white">{fmtBRL(done.pcGamerTotalCents)}</strong>.
            </p>
            <div className="mt-3">
              <PcGamerTransferButton
                token={token}
                paymentId={done.paymentId}
                amountCents={done.amountCents}
                clientName={done.name}
                inPcGamer={done.inPcGamer}
                size="large"
              />
            </div>
          </div>
          <div className="mt-5 w-full">
            <PrimaryButton onClick={onClose}>Concluir</PrimaryButton>
          </div>
        </div>
        {showReceipt && (
          <ReceiptModal
            token={token}
            paymentId={done.paymentId}
            onClose={() => setShowReceipt(false)}
          />
        )}
      </Modal>
    );
  }

  return (
    <Modal title="Registrar pagamento" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        {!client && clients && (
          <div>
            <label htmlFor="pf-client" className={labelCls}>Cliente</label>
            <select
              id="pf-client"
              className="input-dark"
              value={clientId}
              onChange={(e) => pickClient(e.target.value)}
            >
              <option value="">Selecione o cliente…</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — vence {fmtDateBR(c.dueDate)}
                </option>
              ))}
            </select>
          </div>
        )}
        {selected && (
          <div className="rounded-[10px] bg-[rgba(88,101,242,0.1)] px-3 py-2.5 text-sm text-[#e9e9f6]">
            <p>
              {selected.name} · {selected.planName || "Assinatura"} · vence em {fmtDateBR(selected.dueDate)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--dim)]">Tag do perfil:</span>
              <ClientTagBadge client={selected} />
              {selected.tagStatus === "aguardando_pagamento" && (
                <span className="text-xs text-[#ffd97a]">
                  Confirmar este pagamento libera a tag.
                </span>
              )}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="pf-amount" className={labelCls}>Valor recebido (R$)</label>
            <input
              id="pf-amount"
              className="input-dark"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="35,00"
              inputMode="decimal"
            />
          </div>
          <div>
            <label htmlFor="pf-method" className={labelCls}>Forma de pagamento</label>
            <select
              id="pf-method"
              className="input-dark"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              <option>Pix</option>
              <option>Dinheiro</option>
              <option>Cartão</option>
              <option>Boleto</option>
              <option>Outro</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="pf-date" className={labelCls}>Data do pagamento</label>
          <input
            id="pf-date"
            className="input-dark"
            type="date"
            value={paidAt}
            onChange={(e) => setPaidAt(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="pf-notes" className={labelCls}>Observações</label>
          <input
            id="pf-notes"
            {...FIELDS.registerPayment.notes}
            className="input-dark"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Opcional"
          />
        </div>
        <div className="sticky bottom-0 z-10 -mx-5 -mb-5 border-t border-[var(--border)] bg-[#232348] px-5 pt-3 pb-5">
          <FieldError message={error} />
          <div className="mt-2 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-[10px] border border-[var(--border)] px-4 py-2.5 font-semibold text-white transition hover:bg-white/5"
            >
              Cancelar
            </button>
            <div className="flex-1">
              <PrimaryButton type="submit" disabled={save.isPending}>
                {save.isPending ? "Registrando…" : "Confirmar pagamento"}
              </PrimaryButton>
            </div>
          </div>
          <p className="mt-3 text-xs text-[var(--dim)]">
            Ao confirmar, o vencimento é renovado pelo período do plano do
            cliente, a <strong className="text-white">tag do perfil é liberada</strong>{" "}
            (sai de Aguardando pagamento) e a{" "}
            <strong className="text-white">nota fiscal/recibo é
            gerada automaticamente</strong> — na confirmação você envia a nota
            ao cliente no WhatsApp, vê e baixa o arquivo dela. Também aparece
            o botão{" "}
            <strong className="text-[#7cc7ff]">Transferir para o PC Gamer</strong>{" "}
            para guardar o valor deste pagamento no cofrinho.
          </p>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Enviar Pix para clientes novos
// ---------------------------------------------------------------------------

export function PixButton({
  onClick,
  className = "",
}: {
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-[10px] bg-gradient-to-b from-[#2bd95e] to-[#0f9d58] px-4 py-2.5 font-semibold text-white shadow-[0_0_18px_rgba(34,224,122,0.4)] ring-1 ring-[#7be495]/50 transition hover:brightness-110 ${className}`}
    >
      <QrCode className="h-4.5 w-4.5" aria-hidden /> Enviar Pix
    </button>
  );
}

/** Mirrors the server-side Pix block: saved message, or key/holder/bank lines. */
function pixBlockPreview(s: Settings): string {
  const raw = s.pixMessage.trim();
  if (raw) {
    return raw
      .replaceAll("{pix}", s.pixKey)
      .replaceAll("{titular}", s.pixHolder)
      .replaceAll("{banco}", s.pixBank);
  }
  const lines: string[] = [];
  if (s.pixKey) lines.push(`💳 Pix: ${s.pixKey}`);
  if (s.pixHolder) lines.push(`Titular: ${s.pixHolder}`);
  if (s.pixBank) lines.push(`Banco: ${s.pixBank}`);
  return lines.join("\n");
}

export function SendPixModal({
  token,
  client,
  onClose,
}: {
  token: string;
  client?: Client;
  onClose: () => void;
}) {
  const settings = useQuery({
    queryKey: ["settings", token],
    queryFn: () => api.getSettings({ token }),
  });
  const clientsQuery = useQuery({
    queryKey: ["clients", token, "todos"],
    queryFn: () =>
      api.listClients({ token, search: "", status: "todos", sort: "vencimento" }),
    enabled: !client,
  });
  const plansQuery = useQuery({
    queryKey: ["plans", token],
    queryFn: () => api.listPlans({ token }),
    enabled: !client,
  });
  const queryClient = useQueryClient();

  const [mode, setMode] = useState<"novo" | "cadastrado">("novo");
  const [selectedId, setSelectedId] = useState("");
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [planName, setPlanName] = useState("");
  const [amount, setAmount] = useState("");
  // "Cliente novo" here used to ONLY send the Pix message — the person
  // never became a registered client and never appeared in the Clientes
  // tab, even though the owner had typed their name, WhatsApp, plan and
  // amount exactly like a registration. Now the send also registers the
  // client (checked by default), so they show up in Clientes right away.
  const [register, setRegister] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const s = settings.data;
  const registered = clientsQuery.data?.clients ?? [];
  const selectedClient = registered.find((c) => String(c.id) === selectedId);

  const previewName = client?.name ?? (mode === "cadastrado" ? selectedClient?.name ?? "" : name.trim());
  const previewPlan = client?.planName ?? (mode === "cadastrado" ? selectedClient?.planName ?? "" : planName.trim());
  const previewAmountCents =
    client?.amountCents ??
    (mode === "cadastrado"
      ? selectedClient?.amountCents ?? 0
      : parseMoneyBR(amount) ?? 0);

  const preview = s
    ? [
        previewName
          ? `👋 Olá, ${previewName}! Bem-vindo(a) à ${s.companyName}! 👑`
          : `👋 Olá! Bem-vindo(a) à ${s.companyName}! 👑`,
        `💳 Ative sua assinatura${previewPlan ? ` ${previewPlan}` : ""}${
          previewAmountCents > 0 ? ` (${fmtBRL(previewAmountCents)})` : ""
        } via Pix:`,
        pixBlockPreview(s),
        "🧾 Pague e envie o comprovante aqui. Obrigado!",
      ].join("\n\n")
    : "";

  const send = useMutation({
    mutationFn: async (payload: {
      clientId?: number;
      whatsapp?: string;
      name?: string;
      planName?: string;
      amountCents?: number;
    }) => await api.sendPix({ token, ...payload }),
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Erro ao preparar o envio do Pix."),
  });

  const handleSend = async () => {
    setError(null);
    let payload: Parameters<typeof send.mutate>[0];
    // When registering a new client, the plan typed here is matched to a
    // registered plan by name so price and period come from the plan.
    let registerPlan: Plan | undefined;
    let registerAmountCents = 0;
    if (client) {
      payload = { clientId: client.id };
    } else if (mode === "cadastrado") {
      if (!selectedClient) {
        setError("Selecione o cliente cadastrado.");
        return;
      }
      payload = { clientId: selectedClient.id };
    } else {
      if (whatsapp.replace(/\D/g, "").length < 8) {
        setError("Informe o WhatsApp do cliente novo.");
        return;
      }
      const amountCents = amount.trim() ? parseMoneyBR(amount) : null;
      if (amount.trim() && amountCents === null) {
        setError("Informe o valor da assinatura (ex.: 35,00) ou deixe o campo vazio.");
        return;
      }
      if (register) {
        if (!name.trim()) {
          setError(
            "Informe o nome do cliente para cadastrar no painel — ou desmarque a opção “Cadastrar este cliente no painel”.",
          );
          return;
        }
        registerPlan = (plansQuery.data?.plans ?? []).find(
          (p) =>
            p.active &&
            planName.trim() !== "" &&
            p.name.trim().toLowerCase() === planName.trim().toLowerCase(),
        );
        registerAmountCents = registerPlan
          ? registerPlan.priceCents
          : (amountCents ?? 0);
      }
      payload = {
        whatsapp: whatsapp.trim(),
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(planName.trim() ? { planName: planName.trim() } : {}),
        ...(amountCents ? { amountCents } : {}),
      };
    }
    const win = window.open("about:blank", "_blank");
    // Register first, then send the Pix as that (now registered) client:
    // the client is saved in Clientes and the send lands in his history.
    if (!client && mode === "novo" && register) {
      setRegistering(true);
      try {
        const created = await api.createClient({
          token,
          name: name.trim(),
          whatsapp: whatsapp.trim(),
          planId: registerPlan?.id ?? null,
          planName: registerPlan ? registerPlan.name : planName.trim(),
          amountCents: registerAmountCents,
          periodDays: registerPlan?.periodDays ?? 30,
          startDate: todayISO(),
          notes: "",
        });
        void queryClient.invalidateQueries();
        payload = { clientId: created.client.id };
      } catch (e) {
        if (win) win.close();
        setRegistering(false);
        setError(
          e instanceof Error
            ? e.message
            : "Não foi possível cadastrar o cliente no painel.",
        );
        return;
      }
      setRegistering(false);
    }
    send.mutate(payload, {
      onSuccess: (res) => {
        if (win) win.location.href = res.url;
        else window.open(res.url, "_blank");
        onClose();
      },
      onError: () => {
        if (win) win.close();
      },
    });
  };

  const copyKey = async () => {
    if (!s?.pixKey) return;
    try {
      await navigator.clipboard.writeText(s.pixKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Não foi possível copiar automaticamente. Copie a chave Pix manualmente.");
    }
  };

  const labelCls = "mb-1.5 block text-sm font-medium text-[var(--dim)]";

  return (
    <Modal title="Enviar Pix — cliente novo" onClose={onClose} wide>
      <div className="grid gap-4">
        {settings.isPending && <div className="panel-metal h-28 animate-pulse" />}
        {s && !s.pixKey && (
          <p role="alert" className="rounded-[10px] bg-[rgba(255,71,87,0.12)] px-3 py-2 text-sm text-[#ff8a94]">
            Nenhuma chave Pix cadastrada. Cadastre em Configurações antes de enviar.
          </p>
        )}
        {s && s.pixKey && (
          <div className="rounded-[10px] border border-[rgba(34,224,122,0.4)] bg-[rgba(34,224,122,0.07)] p-3.5">
            <p className="text-xs font-semibold tracking-wide text-[#22e07a] uppercase">
              Seu Pix para receber
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <p className="font-semibold break-all text-white">{s.pixKey}</p>
              <button
                type="button"
                onClick={() => void copyKey()}
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-[rgba(34,224,122,0.5)] px-2.5 py-1 text-xs font-semibold text-[#22e07a] transition hover:bg-[rgba(34,224,122,0.12)]"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                )}
                {copied ? "Chave copiada!" : "Copiar chave"}
              </button>
            </div>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Titular: <strong className="text-white">{s.pixHolder}</strong> · Banco:{" "}
              <strong className="text-white">{s.pixBank}</strong>
            </p>
          </div>
        )}

        {!client && (
          <>
            <div className="flex rounded-[10px] border border-[var(--border)] bg-[#101024] p-1">
              <button
                type="button"
                onClick={() => setMode("novo")}
                aria-pressed={mode === "novo"}
                className={`flex-1 rounded-[8px] px-3 py-1.5 font-semibold transition ${
                  mode === "novo" ? "bg-[#0f9d58] text-white" : "text-[var(--dim)] hover:text-white"
                }`}
              >
                Cliente novo
              </button>
              <button
                type="button"
                onClick={() => setMode("cadastrado")}
                aria-pressed={mode === "cadastrado"}
                className={`flex-1 rounded-[8px] px-3 py-1.5 font-semibold transition ${
                  mode === "cadastrado" ? "bg-[#0f9d58] text-white" : "text-[var(--dim)] hover:text-white"
                }`}
              >
                Cliente cadastrado
              </button>
            </div>

            {mode === "novo" ? (
              <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="pix-name" className={labelCls}>Nome do cliente (opcional)</label>
                  <input
                    id="pix-name"
                    {...FIELDS.createClient.name}
                    className="input-dark"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex.: Maria Silva"
                    autoComplete="name"
                  />
                </div>
                <div>
                  <label htmlFor="pix-whats" className={labelCls}>WhatsApp do cliente novo</label>
                  <input
                    id="pix-whats"
                    {...FIELDS.createClient.whatsapp}
                    className="input-dark"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="(11) 99999-9999"
                    inputMode="tel"
                    autoComplete="tel"
                  />
                </div>
                <div>
                  <label htmlFor="pix-plan" className={labelCls}>Plano (opcional)</label>
                  <input
                    id="pix-plan"
                    {...FIELDS.createClient.planName}
                    className="input-dark"
                    value={planName}
                    onChange={(e) => setPlanName(e.target.value)}
                    placeholder="Ex.: STARPLAY"
                  />
                </div>
                <div>
                  <label htmlFor="pix-amount" className={labelCls}>Valor da assinatura (R$, opcional)</label>
                  <input
                    id="pix-amount"
                    className="input-dark"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="35,00"
                    inputMode="decimal"
                  />
                </div>
              </div>
              <label
                htmlFor="pix-register"
                className="flex cursor-pointer items-start gap-2.5 rounded-[10px] border border-[rgba(34,224,122,0.4)] bg-[rgba(34,224,122,0.07)] p-3"
              >
                <input
                  id="pix-register"
                  type="checkbox"
                  checked={register}
                  onChange={(e) => setRegister(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[#0f9d58]"
                />
                <span>
                  <span className="font-semibold text-white">
                    Cadastrar este cliente no painel
                  </span>
                  <span className="mt-0.5 block text-xs text-[var(--dim)]">
                    Marcado, o cliente fica salvo na aba Clientes (contratação
                    hoje, vencimento pelo período do plano) com a tag do perfil
                    como Aguardando pagamento — ela só é liberada quando o
                    pagamento dele for confirmado — e o Pix sai no nome
                    dele. Desmarcado, o Pix é enviado mas o cliente NÃO fica
                    cadastrado.
                  </span>
                </span>
              </label>
              </>
            ) : (
              <div>
                <label htmlFor="pix-client" className={labelCls}>Cliente cadastrado</label>
                <select
                  id="pix-client"
                  className="input-dark"
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                >
                  <option value="">Selecione o cliente…</option>
                  {registered.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {c.whatsapp}
                    </option>
                  ))}
                </select>
                {clientsQuery.isSuccess && registered.length === 0 && (
                  <p className="mt-1.5 text-xs text-[var(--dim)]">
                    Nenhum cliente cadastrado ainda — use a aba “Cliente novo”.
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {client && (
          <p className="rounded-[10px] bg-[rgba(88,101,242,0.1)] px-3 py-2 text-sm text-[#e9e9f6]">
            Enviar para <strong className="text-white">{client.name}</strong> · {client.whatsapp}
            {client.planName ? ` · ${client.planName}` : ""} · {fmtBRL(client.amountCents)}
          </p>
        )}

        {s && s.pixKey && (
          <div className="rounded-[10px] border border-[var(--border)] bg-[#101024] p-3">
            <p className="text-xs font-semibold tracking-wide text-[#e9e9f6] uppercase">
              Mensagem que será enviada
            </p>
            <pre className="mt-2 text-sm whitespace-pre-wrap text-white">{preview}</pre>
          </div>
        )}

        <div className="sticky bottom-0 z-10 -mx-5 -mb-5 border-t border-[var(--border)] bg-[#232348] px-5 pt-3 pb-5">
          <FieldError message={error} />
          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={send.isPending || registering || !s?.pixKey}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-[10px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] px-4 py-3 font-semibold text-white shadow-[0_0_16px_rgba(34,224,122,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <WhatsAppIcon className="h-6 w-6" />
            {registering
              ? "Cadastrando o cliente…"
              : send.isPending
                ? "Preparando…"
                : "Enviar Pix no WhatsApp"}
          </button>
          <p className="mt-3 text-center text-xs text-[var(--dim)]">
            Abre o WhatsApp com a mensagem do Pix já preenchida — é só tocar em enviar na conversa.
          </p>
        </div>
      </div>
    </Modal>
  );
}
