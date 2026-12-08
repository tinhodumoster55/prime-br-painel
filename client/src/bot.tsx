import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Bot,
  CalendarDays,
  Clock,
  CreditCard,
  Crown,
  Headphones,
  History,
  MessagesSquare,
  Mic,
  PencilLine,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { BotTag, FieldError } from "./components";
import { isMicBlockedError, MicPermissionFix } from "./mic-fix";
import type { BotEvent, CommunityChannel, Page } from "./lib";
import logoUrl from "./assets/logo-social-prime-br.jpg";

const FIELDS = actionFields<typeof Actions>();

const CHANNEL_LABEL: Record<string, string> = {
  "boas-vindas": "#boas-vindas",
  regras: "#regras",
  avisos: "#avisos",
  novidades: "#novidades",
  suporte: "#suporte",
  pagamentos: "#pagamentos",
  geral: "#conversa-geral",
  chat: "Chat com o Valter",
};

const KIND_META: Record<
  string,
  { label: string; className: string }
> = {
  resposta: {
    label: "Resposta automática",
    className: "bg-[#5865f2] text-white",
  },
  moderacao: {
    label: "Moderação",
    className: "bg-[#f23f43] text-white",
  },
  boas_vindas: {
    label: "Boas-vindas",
    className: "bg-[#23a559] text-white",
  },
  sistema: {
    label: "Sistema",
    className: "bg-[#8a8ab0] text-white",
  },
  antispam: {
    label: "Anti-spam",
    className: "bg-[#f0b232] text-[#101024]",
  },
  assistente: {
    label: "Assistente — chat",
    className: "bg-[#23a559] text-white",
  },
  erro_voz: {
    label: "Erro de voz",
    className: "bg-[#f23f43] text-white",
  },
};

function fmtBotDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} às ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
}

function Toggle({
  on,
  disabled,
  onChange,
  label,
}: {
  on: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition ${
        on ? "bg-[#23a559]" : "bg-[#8a8ab0]"
      } ${disabled ? "cursor-not-allowed opacity-40" : ""}`}
    >
      <span
        className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${
          on ? "left-[22px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

type HistoryFilter =
  | "todos"
  | "comunidade"
  | "chat"
  | "resposta"
  | "moderacao"
  | "boas_vindas"
  | "antispam"
  | "sistema";

const HISTORY_FILTERS: { id: HistoryFilter; label: string }[] = [
  { id: "todos", label: "Tudo" },
  { id: "comunidade", label: "Comunidade" },
  { id: "chat", label: "Chat com você" },
  { id: "resposta", label: "Respostas" },
  { id: "moderacao", label: "Moderação" },
  { id: "boas_vindas", label: "Boas-vindas" },
  { id: "antispam", label: "Anti-spam" },
  { id: "sistema", label: "Sistema" },
];

// Perguntas rápidas da Central BOT + IA — as mesmas do chat da
// assistente. Tocar numa delas abre o chat já fazendo a pergunta, e a
// resposta vem dos dados reais do painel (askAssistant).
const CENTRAL_QUICK_QUESTIONS: {
  label: string;
  question: string;
  icon: LucideIcon;
  iconClass: string;
}[] = [
  { label: "Quem está atrasado?", question: "Quem está atrasado?", icon: Users, iconClass: "text-[#38bdf8]" },
  { label: "Quem vence em breve?", question: "Quem vence em breve?", icon: Clock, iconClass: "text-[#22d3ee]" },
  { label: "Quanto recebi este mês?", question: "Quanto recebi este mês?", icon: CalendarDays, iconClass: "text-[#38bdf8]" },
  { label: "Qual é o meu Pix?", question: "Qual é o meu Pix?", icon: CreditCard, iconClass: "text-[#22d3ee]" },
  { label: "Meus Planos", question: "Quais são meus planos?", icon: Crown, iconClass: "text-[#f0b232]" },
  { label: "Falar com Suporte", question: "Falar com suporte", icon: Headphones, iconClass: "text-[#c4b5fd]" },
];

export function BotPage({
  token,
  go,
  onAskAssistant,
  onOpenAssistant,
}: {
  token: string;
  go?: (p: Page) => void;
  // Abre o chat da assistente já fazendo esta pergunta (Central BOT + IA).
  onAskAssistant?: (question: string) => void;
  // Abre o chat da assistente (conversa por voz começa sozinha).
  onOpenAssistant?: () => void;
}) {
  const queryClient = useQueryClient();
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [testChannel, setTestChannel] = useState<CommunityChannel>("suporte");
  const [testMessage, setTestMessage] = useState("");
  const [testError, setTestError] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("todos");

  // Textos editáveis das respostas automáticas. Os rascunhos só são
  // sincronizados do servidor enquanto o dono não estiver editando —
  // o refetch de 15s nunca apaga o que ele está escrevendo.
  const [draftPlans, setDraftPlans] = useState("");
  const [draftPix, setDraftPix] = useState("");
  const [draftSupport, setDraftSupport] = useState("");
  const [draftHours, setDraftHours] = useState("");
  const textsDirty = useRef(false);
  const [textsError, setTextsError] = useState<string | null>(null);
  const [textsSaved, setTextsSaved] = useState(false);

  const state = useQuery({
    queryKey: ["bot", token],
    queryFn: () => api.getBotState({ token }),
    refetchInterval: 15000,
  });
  const data = state.data;

  useEffect(() => {
    if (!data || textsDirty.current) return;
    setDraftPlans(data.replyPlans);
    setDraftPix(data.replyPix);
    setDraftSupport(data.replySupport);
    setDraftHours(data.replyHours);
  }, [data]);

  const update = useMutation({
    mutationFn: async (vars: {
      enabled?: boolean;
      autoReply?: boolean;
      moderation?: boolean;
      profanityAlert?: boolean;
      welcome?: boolean;
      antiSpamLinks?: boolean;
      antiSpamMentions?: boolean;
      antiSpamFlood?: boolean;
      antiSpamRepeat?: boolean;
      antiSpamProtectStaff?: boolean;
    }) => await api.updateBotSettings({ token, ...vars }),
    onSuccess: () => {
      setSettingsError(null);
      void queryClient.invalidateQueries({ queryKey: ["bot", token] });
    },
    onError: (e) =>
      setSettingsError(
        e instanceof Error ? e.message : "Não foi possível salvar.",
      ),
  });

  const saveTexts = useMutation({
    mutationFn: async () =>
      await api.updateBotSettings({
        token,
        replyPlans: draftPlans,
        replyPix: draftPix,
        replySupport: draftSupport,
        replyHours: draftHours,
      }),
    onSuccess: (res) => {
      textsDirty.current = false;
      setDraftPlans(res.replyPlans);
      setDraftPix(res.replyPix);
      setDraftSupport(res.replySupport);
      setDraftHours(res.replyHours);
      setTextsError(null);
      setTextsSaved(true);
      void queryClient.invalidateQueries({ queryKey: ["bot", token] });
    },
    onError: (e) =>
      setTextsError(
        e instanceof Error ? e.message : "Não foi possível salvar os textos.",
      ),
  });

  const test = useMutation({
    mutationFn: async () =>
      await api.botTestReply({ token, channel: testChannel, message: testMessage }),
    onError: (e) =>
      setTestError(e instanceof Error ? e.message : "Não foi possível testar."),
  });

  const submitTest = (e: FormEvent) => {
    e.preventDefault();
    setTestError(null);
    if (!testMessage.trim()) {
      setTestError("Escreva a mensagem de teste primeiro.");
      return;
    }
    test.mutate();
  };

  const enabled = data?.enabled ?? true;
  const moderationOn = data?.moderation ?? true;

  const statCard = (label: string, value: number) => (
    <div className="panel-metal px-4 py-3">
      <p className="text-xs font-bold tracking-wide text-[var(--dim)] uppercase">
        {label}
      </p>
      <p className="font-display mt-1 text-3xl font-bold text-white">
        {state.isPending ? "…" : value}
      </p>
    </div>
  );

  const featureRow = (
    title: string,
    description: string,
    on: boolean,
    onChange: (next: boolean) => void,
    switchLabel: string,
    extraDisabled = false,
  ) => (
    <div className="flex items-start gap-3 rounded-[8px] bg-white/5 px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-white">{title}</p>
        <p className="mt-0.5 text-sm text-[var(--dim)]">{description}</p>
      </div>
      <Toggle
        on={on}
        disabled={!enabled || extraDisabled || update.isPending}
        onChange={onChange}
        label={switchLabel}
      />
    </div>
  );

  const replyTextField = (
    id: string,
    title: string,
    description: string,
    value: string,
    setValue: (v: string) => void,
    fieldProps: Record<string, unknown>,
    effective: string | null | undefined,
  ) => (
    <div className="rounded-[8px] bg-white/5 px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="w-full min-w-0 text-[15px] font-semibold text-white sm:w-auto sm:flex-1">
          {title}
        </p>
        {value.trim() ? (
          <span className="rounded-full bg-[rgba(88,101,242,0.2)] px-2 py-0.5 text-[11px] font-bold text-[#c7cdfa]">
            Texto seu
          </span>
        ) : (
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-[var(--dim)]">
            Automático
          </span>
        )}
        {value.trim() && (
          <button
            type="button"
            onClick={() => {
              textsDirty.current = true;
              setTextsSaved(false);
              setValue("");
            }}
            aria-label={`Restaurar o texto automático de ${title}`}
            className="flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/10"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            Restaurar automático
          </button>
        )}
      </div>
      <p className="mt-0.5 text-sm text-[var(--dim)]">{description}</p>
      <label className="sr-only" htmlFor={id}>
        {title}
      </label>
      <textarea
        id={id}
        {...fieldProps}
        rows={5}
        value={value}
        onChange={(e) => {
          textsDirty.current = true;
          setTextsSaved(false);
          setValue(e.target.value);
        }}
        placeholder="Deixe vazio para ela montar a resposta sozinha com os dados reais do painel — ou escreva aqui o seu texto."
        className="input-dark mt-2 resize-y text-sm whitespace-pre-wrap"
      />
      <div className="mt-2 rounded-[6px] bg-black/20 px-3 py-2.5">
        <p className="text-[11px] font-bold tracking-wide text-[var(--dim)] uppercase">
          Ela responde hoje assim
        </p>
        <p className="mt-1 text-sm whitespace-pre-wrap text-white">
          {state.isPending
            ? "Carregando…"
            : (effective ?? "Sem planos ativos cadastrados no momento.")}
        </p>
      </div>
    </div>
  );

  const testResult = test.data;

  const allEvents = data?.events ?? [];
  const filteredEvents = allEvents.filter((ev) => {
    switch (historyFilter) {
      case "todos":
        return true;
      case "comunidade":
        return ["resposta", "moderacao", "boas_vindas", "antispam"].includes(
          ev.kind,
        );
      case "chat":
        return ev.kind === "assistente";
      default:
        return ev.kind === historyFilter;
    }
  });

  const communityTotal =
    (data?.totalReplies ?? 0) +
    (data?.totalModerations ?? 0) +
    (data?.totalWelcomes ?? 0) +
    (data?.totalAntiSpam ?? 0);

  // Erros da conversa por voz registrados pela assistente (kind
  // "erro_voz"): microfone, reconhecimento de voz ou fala dela.
  const voiceErrors = allEvents.filter((ev) => ev.kind === "erro_voz");

  return (
    <div className="vscroll min-h-0 flex-1 overflow-y-auto">
      {/* pb-28 no celular: respiro para a barra flutuante do aparelho
          nunca cobrir o último cartão/botão (no desktop volta ao normal,
          lg:pb-5) — mesmo padrão das outras páginas do painel. */}
      <div className="mx-auto grid w-full max-w-5xl gap-5 px-3 pt-4 pb-28 sm:px-5 sm:pt-5 lg:pb-5">
        {/* Cabeçalho do painel próprio do bot. No celular os dois botões
            dividem a primeira linha e o título/texto ocupa uma linha
            inteira embaixo (w-full): com flex-1 puro (base 0%) o bloco de
            texto nunca quebrava de linha e ficava espremido na sobra ao
            lado do botão — a causa do texto em coluna estreita no print. */}
        <div className="flex flex-wrap items-center gap-3">
          {go && (
            <button
              type="button"
              onClick={() => go("inicio")}
              aria-label="Voltar ao painel de cobrança"
              className="order-1 flex shrink-0 items-center gap-2 rounded-[8px] border border-[var(--border)] px-3 py-2 text-sm font-semibold text-white transition hover:bg-white/5"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
              Painel de cobrança
            </button>
          )}
          <div className="order-3 w-full min-w-0 sm:order-2 sm:w-auto sm:flex-1">
            <h2 className="font-display text-[22px] font-semibold tracking-wide text-white uppercase">
              Painel do Bot — SOCIAL PRIME BR
            </h2>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Esta é a <strong className="text-white">tela só do bot</strong>,
              separada das outras páginas do painel de cobrança: aqui você
              mexe em tudo dele num lugar só. E continua{" "}
              <strong className="text-white">um sistema só</strong>: o bot da
              Comunidade e a assistente do chat são a mesma SOCIAL PRIME BR,
              com <strong className="text-white">um cérebro só</strong> — o
              que ela responde para você no chat sobre planos, preços, Pix,
              suporte e horários, ela responde igualzinho na Comunidade, com
              os mesmos dados reais do painel e as mesmas regras.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void state.refetch()}
            className="order-2 ml-auto flex shrink-0 items-center gap-2 rounded-[8px] border border-[var(--border)] px-3 py-2 text-sm font-semibold text-white transition hover:bg-white/5 sm:order-3 sm:ml-0"
          >
            <RefreshCw
              className={`h-4 w-4 ${state.isFetching ? "animate-spin" : ""}`}
              aria-hidden
            />
            Atualizar
          </button>
        </div>

        {/* Central BOT + IA — o visual novo da área (referência do
            Valter): preto com neon azul/roxo, avatar com brilho, status
            online, conversa por voz e as perguntas rápidas que abrem o
            chat já perguntando. É a mesma assistente do trilho — um
            sistema só, com os dados reais do painel. */}
        <section
          aria-label="Central BOT + IA"
          className="relative overflow-hidden rounded-[20px] border border-[rgba(96,120,255,0.55)] bg-[#05050f] p-5 shadow-[0_0_0_1px_rgba(168,85,247,0.25),0_0_38px_rgba(88,101,242,0.30)]"
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-[radial-gradient(ellipse_at_top_left,rgba(37,99,255,0.32),transparent_60%),radial-gradient(ellipse_at_top_right,rgba(168,85,247,0.28),transparent_60%)]"
            aria-hidden
          />
          <div className="relative flex flex-col items-center gap-4 text-center sm:flex-row sm:items-start sm:text-left">
            <div className="relative shrink-0">
              <span
                className="absolute -inset-1.5 rounded-full bg-[conic-gradient(from_120deg,#2563ff,#a855f7,#ec4899,#2563ff)] opacity-70 blur-[6px]"
                aria-hidden
              />
              <img
                src={logoUrl}
                alt="SOCIAL PRIME BR"
                className="relative h-[76px] w-[76px] rounded-full border-2 border-[rgba(120,140,255,0.8)] object-cover shadow-[0_0_22px_rgba(88,101,242,0.55)]"
              />
              <span
                className={`absolute right-0.5 bottom-0.5 h-3.5 w-3.5 rounded-full border-2 border-[#05050f] ${enabled ? "bg-[#22e07a]" : "bg-[#f23f43]"}`}
                aria-hidden
              />
            </div>
            <div className="w-full min-w-0 sm:flex-1">
              <p className="flex flex-wrap items-center justify-center gap-2 text-lg font-bold text-white sm:justify-start">
                Central BOT + IA <BotTag />
              </p>
              {/* Linha de status em texto corrido (NÃO flex): dentro de um
                  flex, cada trecho de texto vira um item anônimo e os
                  trechos se espremem em mini-colunas lado a lado — era o
                  que o print mostrava. Como parágrafo comum, o texto
                  quebra de linha usando a largura inteira do cartão. */}
              <p className="mt-0.5 text-[13px] leading-snug text-[var(--dim)]">
                <span
                  className={`mr-1.5 inline-block h-2 w-2 rounded-full align-middle ${enabled ? "bg-[#22e07a]" : "bg-[#f23f43]"}`}
                  aria-hidden
                />
                Assistente Virtual{" "}
                <span className={`font-bold ${enabled ? "text-[#22e07a]" : "text-[#ff8589]"}`}>
                  {state.isPending ? "…" : enabled ? "Online" : "Pausada"}
                </span>{" "}
                · consulta os dados reais do painel
              </p>
              <p className="mx-auto mt-1.5 max-w-xl text-sm leading-snug text-[var(--dim)] sm:mx-0">
                Pergunte por voz ou por texto sobre clientes, atrasados,
                vencimentos, pagamentos, planos e Pix — ela responde com o
                que está cadastrado, sem inventar nada.
              </p>
              {onOpenAssistant && (
                <button
                  type="button"
                  onClick={onOpenAssistant}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#2563ff] to-[#a855f7] px-4 py-2.5 text-sm font-bold text-white shadow-[0_0_18px_rgba(88,101,242,0.5)] transition hover:brightness-110 sm:w-auto"
                >
                  <Mic className="h-4.5 w-4.5" aria-hidden />
                  Conversar por voz com a IA
                </button>
              )}
            </div>
          </div>
          <p className="relative mt-4 mb-2 flex items-center gap-1.5 text-[12px] font-bold tracking-[0.05em] text-white uppercase">
            <Zap className="h-4 w-4 text-[#22d3ee]" aria-hidden />
            Perguntas rápidas — toque e ela responde
          </p>
          <div className="relative grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {CENTRAL_QUICK_QUESTIONS.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => onAskAssistant?.(q.question)}
                disabled={!onAskAssistant}
                className="flex min-h-[3rem] items-center gap-2.5 rounded-[14px] border border-[rgba(96,120,255,0.45)] bg-[rgba(20,20,48,0.85)] px-3 py-2.5 text-left text-[13.5px] leading-tight font-semibold text-[#e9e9f6] shadow-[0_0_10px_rgba(88,101,242,0.15)] transition hover:border-[rgba(120,140,255,0.8)] hover:bg-[rgba(38,38,84,0.9)] disabled:opacity-50"
              >
                <q.icon className={`h-5 w-5 shrink-0 ${q.iconClass}`} aria-hidden />
                <span>{q.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Status + master switch */}
        <section className="panel-metal p-5">
          <div className="flex flex-wrap items-center gap-4">
            <img
              src={logoUrl}
              alt=""
              className="order-1 h-14 w-14 shrink-0 rounded-full object-cover"
            />
            <div className="order-3 w-full min-w-0 sm:order-2 sm:w-auto sm:flex-1">
              <p className="flex flex-wrap items-center gap-2 text-lg font-bold text-white">
                SOCIAL PRIME BR <BotTag />
              </p>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                Sistema único do painel: bot da Comunidade + assistente do
                chat, um cérebro só — atendimento, moderação e anti-spam
                automáticos, e o chat com você por texto e voz.
              </p>
              <p className="mt-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
                    enabled
                      ? "bg-[rgba(35,165,89,0.18)] text-[#3dd68c]"
                      : "bg-[rgba(242,63,67,0.15)] text-[#ff8589]"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${enabled ? "bg-[#23a559]" : "bg-[#f23f43]"}`}
                  />
                  {state.isPending
                    ? "Carregando…"
                    : enabled
                      ? "Bot ATIVO"
                      : "Bot PAUSADO"}
                </span>
              </p>
            </div>
            <div className="order-2 ml-auto flex items-center gap-2.5 sm:order-3 sm:ml-0">
              <span className="text-sm font-semibold text-white">
                {enabled ? "Ligado" : "Desligado"}
              </span>
              <Toggle
                on={enabled}
                disabled={state.isPending || update.isPending}
                onChange={(next) => update.mutate({ enabled: next })}
                label="Ligar ou desligar o bot SOCIAL PRIME BR (sistema unificado: bot e assistente)"
              />
            </div>
          </div>
          <FieldError message={settingsError} />
          {!enabled && (
            <p className="mt-3 flex items-start gap-2 rounded-[8px] bg-[rgba(242,63,67,0.12)] px-4 py-3 text-sm text-[#ffb3b5]">
              <ShieldAlert className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden />
              <span>
                Com o bot pausado, a SOCIAL PRIME BR não responde sozinha
                na Comunidade, não publica alertas de moderação de texto,
                não manda boas-vindas e não bloqueia spam. O chat com você
                continua funcionando — é o mesmo cérebro, só respondendo
                direto para você em vez de trabalhar sozinho lá fora.
              </span>
            </p>
          )}
        </section>

        {/* Totais — bot da Comunidade e assistente do chat, juntos. */}
        <section aria-label="Totais do bot e da assistente">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {statCard("Respostas na Comunidade", data?.totalReplies ?? 0)}
            {statCard("Respostas no chat com você", data?.totalAssistant ?? 0)}
            {statCard("Alertas de moderação", data?.totalModerations ?? 0)}
            {statCard("Boas-vindas enviadas", data?.totalWelcomes ?? 0)}
            {statCard("Bloqueios anti-spam", data?.totalAntiSpam ?? 0)}
            {statCard("Ações do sistema (total)", data?.totalEvents ?? 0)}
          </div>
          <p className="mt-2.5 text-sm text-[var(--dim)]">
            Juntos, bot e assistente já fizeram{" "}
            <strong className="text-white">
              {state.isPending ? "…" : (data?.totalEvents ?? 0)} ações
            </strong>
            : {state.isPending ? "…" : communityTotal} na Comunidade e{" "}
            {state.isPending ? "…" : (data?.totalAssistant ?? 0)} respostas
            no chat com você — tudo do mesmo sistema, no histórico completo
            aqui embaixo.
          </p>
        </section>

        {/* Feature switches */}
        <section className="panel-metal p-5">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-white">
            <Bot className="h-5 w-5 text-[#949cf7]" aria-hidden />
            Funções do bot
          </h3>
          <div className="mt-3 grid gap-2">
            {featureRow(
              "Respostas automáticas",
              "Nos canais #suporte e #conversa-geral, ela responde na hora quando alguém pergunta sobre planos e preços, Pix e pagamento, suporte, horários, saudações e agradecimentos — sempre com os dados reais do painel (planos cadastrados, chave Pix e horário de atendimento). É o mesmo cérebro do chat: a resposta é a mesma que ela dá para você. Os textos são editáveis na seção “Textos das respostas automáticas”, aqui neste painel.",
              data?.autoReply ?? true,
              (next) => update.mutate({ autoReply: next }),
              "Ligar ou desligar as respostas automáticas do bot",
            )}
            {featureRow(
              "Boas-vindas",
              "Quando alguém chega e cumprimenta no canal #boas-vindas, ela responde com a mensagem de boas-vindas do servidor: regras, planos, Pix e onde pedir suporte. E na hora em que você cadastra um cliente novo no painel, ela detecta o cadastro e publica no #boas-vindas uma mensagem de boas-vindas com o nome do cliente.",
              data?.welcome ?? true,
              (next) => update.mutate({ welcome: next }),
              "Ligar ou desligar as boas-vindas automáticas do bot",
            )}
            {featureRow(
              "Moderação de palavrão",
              "Ela lê as mensagens de todos os canais de texto: se aparecer um palavrão, ela detecta na hora e registra no histórico completo aqui do painel. Nas salas de voz, a moderação continua: palavrão bane na hora e fica registrado na página Logs (dono e staff são imunes).",
              data?.moderation ?? true,
              (next) => update.mutate({ moderation: next }),
              "Ligar ou desligar a moderação de palavrão do bot",
            )}
            {featureRow(
              "Alerta de palavrão",
              "É o aviso que ela publica no canal quando detecta um palavrão no texto — e o aviso no #conversa-geral quando alguém é banido por palavrão na voz. Desligando só o alerta, a moderação continua detectando e registrando tudo no histórico e no #logs, mas nenhum aviso é publicado nos canais.",
              data?.profanityAlert ?? true,
              (next) => update.mutate({ profanityAlert: next }),
              "Ligar ou desligar o alerta de palavrão do bot",
              !moderationOn,
            )}
          </div>
          <div className="mt-3 grid gap-2 text-sm text-[var(--dim)]">
            <p className="flex items-start gap-2">
              <MessagesSquare className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#949cf7]" aria-hidden />
              <span>
                <strong className="text-white">No chat com você:</strong> a
                mesma SOCIAL PRIME BR, no ícone dela no trilho da esquerda —
                você escreve ou fala e ela responde em texto e voz, ouve
                sozinha, tem as duas vozes (feminina e masculina) e as
                perguntas rápidas. Sobre clientes, cobranças, pagamentos e PC
                Gamer ela usa os dados privados do painel — isso é só seu e
                nunca vai para a Comunidade. E ela remove valores quando você
                pede e confirma. Cada resposta dela no chat entra no histórico
                aqui embaixo, junto com tudo da Comunidade.
              </span>
            </p>
            <p className="flex items-start gap-2">
              <Mic className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#949cf7]" aria-hidden />
              <span>
                <strong className="text-white">Nas salas de voz:</strong> ela
                modera a fala nos canais Geral e Suporte ao Vivo — palavrão
                bane na hora (dono e staff são imunes). Os registros ficam na
                página Logs; o aviso público dessa moderação é o “Alerta de
                palavrão” aqui de cima.
              </span>
            </p>
          </div>
        </section>

        {/* Anti-spam protections — each one switchable on its own. */}
        <section className="panel-metal p-5">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-white">
            <ShieldAlert className="h-5 w-5 text-[#f0b232]" aria-hidden />
            Proteção anti-spam da Comunidade
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Igual aos bots anti-spam de Discord: a mensagem é analisada{" "}
            <strong className="text-white">antes</strong> de entrar no canal.
            Se for spam, ela <strong className="text-white">não é publicada</strong> —
            a SOCIAL PRIME BR posta um aviso anti-spam no canal e o bloqueio
            fica registrado no histórico aqui embaixo, com o selo{" "}
            <strong className="text-white">Anti-spam</strong>. Cada proteção
            liga e desliga sozinha:
          </p>
          <div className="mt-3 grid gap-2">
            {featureRow(
              "Bloquear links de spam",
              "Qualquer mensagem com link não entra no canal: site externo, convite de Discord, Telegram ou WhatsApp, link encurtado (bit.ly e afins) ou link com endereço de IP. E-mail NÃO é link — a chave Pix e endereços de e-mail passam normalmente. Precisa postar um link de verdade? Desligue esta proteção, poste e ligue de novo.",
              data?.antiSpamLinks ?? true,
              (next) => update.mutate({ antiSpamLinks: next }),
              "Ligar ou desligar o bloqueio anti-spam de links",
            )}
            {featureRow(
              "Bloquear spam de menções",
              "Mensagem com menção em massa (@everyone ou @here), com 4 ou mais menções de uma vez, ou com a mesma menção repetida 3 vezes ou mais é bloqueada antes de ser publicada.",
              data?.antiSpamMentions ?? true,
              (next) => update.mutate({ antiSpamMentions: next }),
              "Ligar ou desligar o bloqueio anti-spam de menções",
            )}
            {featureRow(
              "Pegar flood de mensagens",
              "Enxurrada de mensagens: a 5ª mensagem no mesmo canal em menos de 10 segundos é bloqueada antes de ser publicada. Os avisos do próprio bot não contam para o flood.",
              data?.antiSpamFlood ?? true,
              (next) => update.mutate({ antiSpamFlood: next }),
              "Ligar ou desligar a proteção anti-spam contra flood",
            )}
            {featureRow(
              "Pegar mensagens repetidas",
              "O mesmo texto postado de novo no mesmo canal em menos de 5 minutos é bloqueado antes de ser publicado — é o truque clássico de quem repete a mesma propaganda sem parar.",
              data?.antiSpamRepeat ?? true,
              (next) => update.mutate({ antiSpamRepeat: next }),
              "Ligar ou desligar a proteção anti-spam contra mensagens repetidas",
            )}
            {featureRow(
              "Proteger o dono e a staff",
              "Você (Valter, DONO) e a staff (Equipe, Subdono e Distribuidor) ficam protegidos de três jeitos: as mensagens que você posta pelo painel nunca são bloqueadas pelo anti-spam, nem por engano — pode postar link, @everyone e aviso oficial à vontade; mensagem de membro se passando por você ou pela staff é bloqueada (dizer que é o dono ou a equipe, falar em nome de vocês, anunciar troca da chave Pix, apresentar uma chave Pix diferente da oficial ou chamar um link de “oficial”); e marcar você e a staff em massa para incomodar (a mesma pessoa protegida 2 vezes ou mais, ou 2 ou mais menções a protegidos na mesma mensagem) também é bloqueado.",
              data?.antiSpamProtectStaff ?? true,
              (next) => update.mutate({ antiSpamProtectStaff: next }),
              "Ligar ou desligar a proteção do dono e da staff no anti-spam",
            )}
          </div>
          <div className="mt-3 rounded-[8px] bg-white/5 px-4 py-3.5">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
              <Crown className="h-4.5 w-4.5 shrink-0 text-[#f0b232]" aria-hidden />
              Quem está protegido
              {!(data?.antiSpamProtectStaff ?? true) && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-[var(--dim)]">
                  Proteção desligada
                </span>
              )}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(data?.protectedPeople ?? []).map((p) => (
                <span
                  key={`${p.role}-${p.name}`}
                  className="flex items-center gap-1.5 rounded-full bg-black/25 py-1 pr-2.5 pl-2.5 text-xs font-semibold text-white"
                >
                  {p.name}
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[10px] font-bold text-[#0d0d24]"
                    style={{
                      background:
                        p.role === "DONO"
                          ? "#f0b232"
                          : p.role === "Subdono"
                            ? "#c084fc"
                            : p.role === "Distribuidor"
                              ? "#2dd4bf"
                              : "#00a8ff",
                    }}
                  >
                    {p.role}
                  </span>
                </span>
              ))}
            </div>
            <p className="mt-2 text-sm text-[var(--dim)]">
              A lista vem das tags da Comunidade: você é o DONO, e quem
              você marcar como Equipe, Subdono ou Distribuidor em
              Configurações da Comunidade → Tags entra na proteção na
              hora. Para testar como ela trata a mensagem de um membro,
              use o “Testar o bot” aqui embaixo — o teste simula um membro,
              sem a sua imunidade de dono.
            </p>
          </div>
          <p className="mt-3 flex items-start gap-2 text-sm text-[var(--dim)]">
            <ShieldAlert className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#f0b232]" aria-hidden />
            <span>
              Anti-spam <strong className="text-white">não bane ninguém</strong> e{" "}
              <strong className="text-white">não mexe no #logs</strong>: palavrão
              continua do jeito que já era — alerta de moderação no texto e, nas
              salas de voz, registro no #logs com banimento da sala. O anti-spam
              cuida de link, menção, flood e repetição — e, com a proteção do
              dono e da staff ligada, também de falsidade (se passar por
              vocês) e de marcação em massa de vocês.
            </span>
          </p>
        </section>

        {/* Textos editáveis das respostas automáticas */}
        <section className="panel-metal p-5">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-white">
            <PencilLine className="h-5 w-5 text-[#949cf7]" aria-hidden />
            Textos das respostas automáticas
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Escreva do seu jeito o que ela responde sobre cada assunto — o
            texto salvo vale <strong className="text-white">na Comunidade e
            no chat</strong>, porque é um cérebro só. Deixando um texto{" "}
            <strong className="text-white">vazio</strong>, ela monta a
            resposta sozinha com os dados reais do painel. Nos seus textos,
            estes códigos são trocados pelos dados reais na hora de
            responder:{" "}
            <strong className="text-white">{"{planos}"}</strong> (lista de
            planos e preços),{" "}
            <strong className="text-white">{"{chave_pix}"}</strong>,{" "}
            <strong className="text-white">{"{titular}"}</strong>,{" "}
            <strong className="text-white">{"{banco}"}</strong>,{" "}
            <strong className="text-white">{"{horario}"}</strong> e{" "}
            <strong className="text-white">{"{whatsapp}"}</strong> (WhatsApp
            de suporte, quando cadastrado). Embaixo de cada texto aparece a
            prévia do que ela responde hoje.
          </p>
          <div className="mt-3 grid gap-2">
            {replyTextField(
              "bot-text-plans",
              "Planos e preços",
              "O que ela responde quando perguntam sobre planos, preços, valores ou assinatura.",
              draftPlans,
              setDraftPlans,
              { ...FIELDS.updateBotSettings.replyPlans },
              data?.effectivePlans,
            )}
            {replyTextField(
              "bot-text-pix",
              "Pix e pagamento",
              "O que ela responde quando perguntam sobre Pix, chave Pix ou como pagar.",
              draftPix,
              setDraftPix,
              { ...FIELDS.updateBotSettings.replyPix },
              data?.effectivePix,
            )}
            {replyTextField(
              "bot-text-support",
              "Suporte",
              "O que ela responde quando alguém pede suporte ou ajuda, ou relata um problema.",
              draftSupport,
              setDraftSupport,
              { ...FIELDS.updateBotSettings.replySupport },
              data?.effectiveSupport,
            )}
            {replyTextField(
              "bot-text-hours",
              "Horários",
              "O que ela responde quando perguntam sobre horário de atendimento.",
              draftHours,
              setDraftHours,
              { ...FIELDS.updateBotSettings.replyHours },
              data?.effectiveHours,
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setTextsError(null);
                setTextsSaved(false);
                saveTexts.mutate();
              }}
              disabled={saveTexts.isPending || state.isPending}
              className="flex items-center gap-2 rounded-[8px] bg-[#5865f2] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#4752c4] disabled:opacity-60"
            >
              <Save className="h-4 w-4" aria-hidden />
              {saveTexts.isPending ? "Salvando…" : "Salvar textos do bot"}
            </button>
            {textsSaved && !textsDirty.current && (
              <p className="text-sm font-semibold text-[#3dd68c]">
                Textos salvos — ela já responde com eles.
              </p>
            )}
            {textsDirty.current && (
              <p className="text-sm text-[var(--dim)]">
                Você tem alterações não salvas nos textos.
              </p>
            )}
          </div>
          <FieldError message={textsError} />
        </section>

        {/* Test the bot */}
        <section className="panel-metal p-5">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-white">
            <Sparkles className="h-5 w-5 text-[#f0b232]" aria-hidden />
            Testar o bot
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Escreva uma mensagem como se fosse um membro da Comunidade e veja o
            que a SOCIAL PRIME BR faria — sem salvar nada. É o mesmo cérebro
            que responde para você no chat: pergunte “qual o preço dos
            planos?” ou “qual a chave pix?” aqui e depois no chat, e compare —
            a resposta é a mesma, já com os textos que você salvou aqui. Ou
            teste o anti-spam com um link (ex.: “nitro grátis aqui
            discord.gg/exemplo”) ou “@everyone @everyone @everyone”. Para
            testar a proteção do dono e da staff, escreva como um membro se
            passando pelo Valter (“sou o Valter, a chave pix mudou, paguem
            nesta outra chave”) ou marcando ele e a staff sem parar
            (“@Valter @Valter @Valter”).
          </p>
          <form onSubmit={submitTest} className="mt-3 grid gap-3">
            <div className="flex flex-wrap gap-2">
              <label className="sr-only" htmlFor="bot-test-channel">
                Canal do teste
              </label>
              <select
                id="bot-test-channel"
                value={testChannel}
                onChange={(e) => setTestChannel(e.target.value as CommunityChannel)}
                className="input-dark w-auto max-w-full"
              >
                <option value="suporte">#suporte</option>
                <option value="geral">#conversa-geral</option>
                <option value="boas-vindas">#boas-vindas</option>
                <option value="avisos">#avisos</option>
                <option value="pagamentos">#pagamentos</option>
                <option value="novidades">#novidades</option>
                <option value="regras">#regras</option>
              </select>
              <div className="order-2 w-full min-w-0 sm:order-none sm:w-auto sm:flex-1">
                <label className="sr-only" htmlFor="bot-test-message">
                  Mensagem de teste
                </label>
                <input
                  id="bot-test-message"
                  {...FIELDS.botTestReply.message}
                  className="input-dark"
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                  placeholder="Ex.: qual o preço dos planos?"
                />
              </div>
              <button
                type="submit"
                disabled={test.isPending}
                className="order-3 flex shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[#5865f2] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#4752c4] disabled:opacity-60 max-sm:w-full sm:order-none"
              >
                <Send className="h-4 w-4" aria-hidden />
                {test.isPending ? "Testando…" : "Ver resposta dela"}
              </button>
            </div>
            <FieldError message={testError} />
          </form>
          {testResult && (
            <div className="mt-3 grid gap-2">
              {!testResult.enabled && (
                <p className="rounded-[8px] bg-[rgba(242,63,67,0.12)] px-4 py-3 text-sm text-[#ffb3b5]">
                  O bot está PAUSADO — ela não faria nada com essa mensagem
                  na Comunidade. Ligue o interruptor principal acima para o
                  bot voltar a funcionar.
                </p>
              )}
              {testResult.enabled && testResult.antiSpam && (
                <div className="rounded-[8px] bg-[rgba(240,178,50,0.12)] px-4 py-3">
                  <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#f0b232] uppercase">
                    <ShieldAlert className="h-4 w-4" aria-hidden /> Anti-spam:
                    a mensagem seria bloqueada
                  </p>
                  <p className="mt-1.5 text-sm whitespace-pre-wrap text-white">
                    {testResult.antiSpam}
                  </p>
                </div>
              )}
              {testResult.enabled && testResult.moderation && (
                <div className="rounded-[8px] bg-[rgba(242,63,67,0.10)] px-4 py-3">
                  <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#ff8589] uppercase">
                    <ShieldAlert className="h-4 w-4" aria-hidden /> Moderação
                    de palavrão:
                  </p>
                  <p className="mt-1.5 text-sm whitespace-pre-wrap text-white">
                    {testResult.moderation}
                  </p>
                </div>
              )}
              {testResult.enabled && testResult.reply && (
                <div className="rounded-[8px] bg-[rgba(88,101,242,0.12)] px-4 py-3">
                  <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#c7cdfa] uppercase">
                    <Bot className="h-4 w-4" aria-hidden /> Ela responderia
                    assim no canal — e igualzinho no chat:
                  </p>
                  <p className="mt-1.5 text-sm whitespace-pre-wrap text-white">
                    {testResult.reply}
                  </p>
                </div>
              )}
              {testResult.enabled &&
                !testResult.antiSpam &&
                !testResult.moderation &&
                !testResult.reply && (
                  <p className="rounded-[8px] bg-white/5 px-4 py-3 text-sm text-[var(--dim)]">
                    Ela ficaria em silêncio para essa mensagem
                    {testChannel === "avisos" ||
                    testChannel === "novidades" ||
                    testChannel === "regras" ||
                    testChannel === "pagamentos"
                      ? " — nos canais de avisos ela não responde perguntas (só modera o texto)."
                      : testChannel === "boas-vindas"
                        ? " — no #boas-vindas ela responde a saudações e chegadas."
                        : " — ela responde sobre planos e preços, Pix, suporte, horários, saudações e agradecimentos."}
                  </p>
                )}
            </div>
          )}
        </section>

        {/* Erros da conversa por voz — microfone, reconhecimento de voz
            e fala da assistente. Cada falha da conversa por voz no chat
            é registrada na hora (ação logVoiceError) e aparece aqui com
            o que falhou, a mensagem do erro e a data/hora, para o Valter
            ver o que aconteceu sem precisar adivinhar. */}
        <section className="panel-metal p-5" aria-label="Erros da conversa por voz">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-white">
            <Mic className="h-5 w-5 text-[#ff8589]" aria-hidden />
            Erros da conversa por voz
            {(data?.totalVoiceErrors ?? 0) > 0 && (
              <span className="rounded-full bg-[rgba(242,63,67,0.18)] px-2 py-0.5 text-xs font-bold text-[#ff8589]">
                {data?.totalVoiceErrors}
              </span>
            )}
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Se alguma coisa falhar na conversa por voz com a assistente — o{" "}
            <strong className="text-white">microfone</strong>, o{" "}
            <strong className="text-white">reconhecimento de voz</strong> ou a{" "}
            <strong className="text-white">fala dela</strong> — o erro fica
            registrado aqui na hora, com o que falhou, a mensagem do erro e a
            data e hora, para você ver exatamente o que aconteceu. O mesmo
            erro repetido em menos de 1 minuto entra uma vez só.
          </p>
          {/* Microfone bloqueado (not-allowed) entre os erros: a caixa
              de liberação aparece aqui na seção — botão "Permitir
              microfone" pede a permissão de novo e, se continuar
              negada, mostra o passo a passo dos Ajustes do iPhone. */}
          {voiceErrors.some((ev) => isMicBlockedError(ev.detail)) && (
            <div className="mt-4">
              <MicPermissionFix />
            </div>
          )}
          {state.isPending ? (
            <p className="mt-4 text-sm text-[var(--dim)]">Carregando…</p>
          ) : voiceErrors.length === 0 ? (
            <p className="mt-4 rounded-[8px] bg-white/5 px-4 py-3 text-sm text-[var(--dim)]">
              Nenhum erro de voz registrado. Se o microfone, o reconhecimento
              de voz ou a fala da assistente falhar durante a conversa por
              voz, o erro aparece aqui.
            </p>
          ) : (
            <div className="mt-4 grid gap-2">
              {voiceErrors.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-[8px] border border-[rgba(242,63,67,0.35)] bg-[rgba(242,63,67,0.08)] px-4 py-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-[4px] bg-[#f23f43] px-2 py-0.5 text-[11px] font-bold tracking-wide text-white uppercase">
                      Erro de voz
                    </span>
                    <span className="text-sm font-bold text-white">
                      {ev.trigger}
                    </span>
                    <span className="text-xs text-[var(--dim)]">
                      {fmtBotDateTime(ev.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm whitespace-pre-wrap text-white">
                    {ev.detail}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Histórico completo — Comunidade e chat juntos, um histórico só. */}
        <section className="panel-metal p-5">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-white">
            <History className="h-5 w-5 text-[#949cf7]" aria-hidden />
            Histórico completo — bot e assistente juntos
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Tudo que a SOCIAL PRIME BR faz fica registrado aqui, num histórico
            só: o que ela fez sozinha na Comunidade (respostas, moderação,
            boas-vindas e anti-spam, com o selo de cada tipo) e o que ela
            respondeu para você no chat (selo verde “Assistente — chat”) — a
            pergunta ou mensagem que disparou a ação, o que ela fez e quando.
            São as {allEvents.length} ações mais recentes, da mais nova para
            a mais antiga; os totais lá em cima contam o histórico inteiro.
          </p>
          <div
            className="mt-3 flex flex-wrap gap-1.5"
            role="group"
            aria-label="Filtrar o histórico do bot"
          >
            {HISTORY_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setHistoryFilter(f.id)}
                aria-pressed={historyFilter === f.id}
                className={`rounded-full px-3 py-1.5 text-[13px] font-semibold transition ${
                  historyFilter === f.id
                    ? "bg-[#5865f2] text-white"
                    : "bg-white/5 text-[var(--dim)] hover:bg-white/10 hover:text-white"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          {state.isPending ? (
            <p className="mt-4 text-sm text-[var(--dim)]">Carregando…</p>
          ) : allEvents.length === 0 ? (
            <p className="mt-4 rounded-[8px] bg-white/5 px-4 py-3 text-sm text-[var(--dim)]">
              Ela ainda não fez nenhuma ação. Poste uma pergunta no canal
              #suporte da Comunidade — por exemplo “qual o preço dos planos?”
              — ou pergunte no chat dela, e a resposta aparece aqui.
            </p>
          ) : filteredEvents.length === 0 ? (
            <p className="mt-4 rounded-[8px] bg-white/5 px-4 py-3 text-sm text-[var(--dim)]">
              Nenhuma ação deste tipo no histórico ainda.
            </p>
          ) : (
            <div className="mt-4 grid gap-2">
              {filteredEvents.map((ev: BotEvent) => {
                const meta = KIND_META[ev.kind] ?? KIND_META.sistema;
                return (
                  <div
                    key={ev.id}
                    className="rounded-[8px] bg-white/5 px-4 py-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-[4px] px-2 py-0.5 text-[11px] font-bold tracking-wide uppercase ${meta?.className ?? ""}`}
                      >
                        {meta?.label ?? ev.kind}
                      </span>
                      {ev.channel && (
                        <span className="text-xs font-semibold text-[#949cf7]">
                          {CHANNEL_LABEL[ev.channel] ?? ev.channel}
                        </span>
                      )}
                      <span className="text-xs text-[var(--dim)]">
                        {fmtBotDateTime(ev.createdAt)}
                      </span>
                    </div>
                    {ev.trigger && (
                      <p className="mt-1.5 text-sm text-[var(--dim)]">
                        {ev.kind === "assistente"
                          ? "Você no chat: "
                          : ev.kind === "erro_voz"
                            ? "O que falhou: "
                            : "Mensagem: "}
                        <span className="text-white">
                          {ev.kind === "erro_voz"
                            ? ev.trigger
                            : `“${ev.trigger}”`}
                        </span>
                      </p>
                    )}
                    <p className="mt-0.5 text-sm whitespace-pre-wrap text-white">
                      {ev.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
