import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SafeAreaTopScrim,
  setFailureNoticeText,
} from "@hatch/space-sdk/client";
import {
  BarChart3,
  Bell,
  BellRing,
  Bot,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Download,
  Gamepad2,
  Gem,
  Hash,
  Headset,
  HelpCircle,
  Home,
  Lock,
  LogOut,
  Maximize,
  Menu,
  MessagesSquare,
  Monitor,
  PartyPopper,
  Play,
  Plus,
  QrCode,
  Scale,
  ScrollText,
  Search,
  Settings,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { BotTag, DistribuidorTag, FieldError, PrimaryButton, SendPixModal, SubdonoTag } from "./components";
import { getStoredToken, storeToken, type Page } from "./lib";
import { Assistant } from "./Assistant";
import { CommunityPage } from "./community";
import { VoiceChannelList } from "./voice";
import logoUrl from "./assets/logo-social-prime-br.jpg";
import { AppInstallModal, handleInstallRequest } from "./app-install";
import { BotPage } from "./bot";
import { RulesChannelPage, WelcomeChannelPage } from "./panel-channels";
import { ChargesPage, ClientsPage, DashboardPage } from "./pages";
import { LogsPage, PaymentsPage, PcGamerPage, ReportsPage, SettingsPage, SupportPage } from "./pages2";

// Portuguese wording for the fallback failure notice.
setFailureNoticeText((error) => {
  const e = error as { issues?: unknown; message?: string };
  if (Array.isArray(e?.issues) && e.issues.length > 0) {
    return "Verifique os dados informados e tente novamente.";
  }
  return e?.message || "Algo deu errado. Tente novamente.";
});

const FIELDS = actionFields<typeof Actions>();

// Discord palette, shared by the whole panel shell.
const C = {
  rail: "#101024",
  sidebar: "#232348",
  sidebarDark: "#14142e",
  chat: "#15152f",
  hover: "#2c2c55",
  active: "#3a3a68",
  text: "#e9e9f6",
  dim: "#b3b3d1",
  muted: "#8a8ab0",
  blurple: "#5865f2",
  green: "#23a559",
};

type NavItem = {
  id: Page;
  channel: string;
  label: string;
  topic: string;
  icon: typeof Home;
};

const NAV: NavItem[] = [
  { id: "inicio", channel: "visão-geral", label: "Início", topic: "Visão geral — clientes, vencimentos e faturamento do servidor", icon: Home },
  { id: "clientes", channel: "clientes", label: "Clientes", topic: "Cadastro de clientes e planos da SOCIAL PRIME BR", icon: Users },
  { id: "cobrancas", channel: "cobranças", label: "Cobranças", topic: "Cobranças e vencimentos — envie pelo WhatsApp", icon: BellRing },
  { id: "pagamentos", channel: "pagamentos", label: "Pagamentos", topic: "Pagamentos recebidos e histórico", icon: CreditCard },
  { id: "pcgamer", channel: "pc-gamer", label: "PC Gamer", topic: "Cofrinho do PC Gamer — cada pagamento confirmado entra aqui", icon: Gamepad2 },
  { id: "relatorios", channel: "relatórios", label: "Relatórios", topic: "Relatórios, faturamento e inadimplência", icon: BarChart3 },
  { id: "suporte", channel: "suporte", label: "Suporte", topic: "Canais de suporte e perguntas frequentes", icon: Headset },
  { id: "boasvindas", channel: "boas-vindas", label: "Boas-vindas", topic: "Boas-vindas aos novos clientes da SOCIAL PRIME BR — a mensagem de cada cliente novo aparece aqui", icon: PartyPopper },
  { id: "regras", channel: "regras", label: "Regras", topic: "Regras da Comunidade e do Clube SOCIAL PRIME", icon: Scale },
  { id: "comunidade", channel: "comunidade", label: "Comunidade", topic: "Canais da comunidade SOCIAL PRIME BR", icon: MessagesSquare },
  { id: "logs", channel: "logs", label: "Logs", topic: "Logs de palavrões das salas de voz — quem falou, qual palavrão, quando e se foi banido", icon: ScrollText },
  { id: "bot", channel: "painel-do-bot", label: "Painel do Bot", topic: "Painel próprio do bot SOCIAL PRIME BR — configurações, textos das respostas, testes e histórico do sistema unificado (bot + assistente, um cérebro só)", icon: Bot },
  { id: "configuracoes", channel: "configurações", label: "Configurações", topic: "Configurações do servidor e do painel", icon: Settings },
];

const NAV_BY_ID: Record<Page, NavItem> = Object.fromEntries(
  NAV.map((n) => [n.id, n]),
) as Record<Page, NavItem>;

// Sidebar sections in the layout of the reference Valter sent (Discord
// mobile server view): Informações / Canais de texto / Canais de voz.
// Every panel page stays reachable — only the grouping changed.
const CATEGORIES: { label: string; pages: Page[] }[] = [
  { label: "Informações", pages: ["boasvindas", "regras", "suporte"] },
  {
    label: "Canais de texto",
    pages: [
      "inicio",
      "clientes",
      "cobrancas",
      "pagamentos",
      "pcgamer",
      "relatorios",
      "comunidade",
      "logs",
      "configuracoes",
    ],
  },
  // O bot tem categoria própria na barra lateral: o Painel do Bot é uma
  // tela separada só dele, fora dos canais do painel de cobrança.
  { label: "Bot SOCIAL PRIME BR", pages: ["bot"] },
];

const RAIL_PAGES: Page[] = [
  "clientes",
  "cobrancas",
  "pagamentos",
  "pcgamer",
  "relatorios",
  "suporte",
  "boasvindas",
  "regras",
  "logs",
  "bot",
  "configuracoes",
];

// Owner tag — gold highlight badge shown in ONE place only, by Valter's
// request: next to his name in the bottom user panel of the sidebar.
// Kept large and high-contrast so it stays readable at a glance.
export function OwnerTag({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-[#ffd97a] bg-[#f0b232] px-2 py-[3px] align-middle text-[11px] leading-none font-extrabold tracking-[0.05em] whitespace-nowrap text-[#101024] uppercase shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_2px_8px_rgba(240,178,50,0.55)] ${className}`}
      aria-label="Dono do servidor"
      title="Dono do servidor"
    >
      <span aria-hidden>👑</span> Dono
    </span>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

// ---------------------------------------------------------------------------
// Auth — Discord-style login card
// ---------------------------------------------------------------------------

function AuthScreen({
  mode,
  onAuthed,
}: {
  mode: "setup" | "login";
  onAuthed: (token: string) => void;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  const auth = useMutation({
    mutationFn: async () =>
      mode === "setup"
        ? await api.setupPassword({ password })
        : await api.login({ password }),
    onSuccess: (res) => onAuthed(res.token),
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível entrar."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === "setup") {
      if (password.length < 4) {
        setError("A senha precisa de ao menos 4 caracteres.");
        return;
      }
      if (password !== confirm) {
        setError("A confirmação não bate com a senha.");
        return;
      }
    }
    auth.mutate();
  };

  const labelCls =
    "mb-2 block text-xs font-bold tracking-[0.02em] text-[#b3b3d1] uppercase";

  return (
    <div className="grid min-h-dvh place-items-center px-4 py-10" style={{ background: C.rail }}>
      <div
        className="w-full max-w-[480px] rounded-[8px] p-8 shadow-[0_8px_32px_rgba(0,0,0,0.45)]"
        style={{ background: C.chat }}
      >
        <div className="flex flex-col items-center text-center">
          <img
            src={logoUrl}
            alt="SOCIAL PRIME BR — TV Ao Vivo"
            className="w-full max-w-[280px] rounded-[8px] object-contain"
          />
          <p className="mt-5 text-2xl font-bold text-white">
            {mode === "setup" ? "Criar senha de acesso" : "Bem-vindo de volta!"}
          </p>
          <p className="mt-1 text-[15px]" style={{ color: C.dim }}>
            SOCIAL PRIME BR — Painel de Cobrança. Mantenha seus clientes sempre em dia!
          </p>
        </div>

        <form onSubmit={submit} className="mt-6 grid gap-4">
          <div>
            <label htmlFor="auth-password" className={labelCls}>
              {mode === "setup" ? "Crie a senha de acesso" : "Senha de acesso"}
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4.5 w-4.5 -translate-y-1/2" style={{ color: C.muted }} aria-hidden />
              {mode === "setup" ? (
                <input
                  id="auth-password"
                  {...FIELDS.setupPassword.password}
                  className="input-dark pl-10"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="••••••••"
                />
              ) : (
                <input
                  id="auth-password"
                  {...FIELDS.login.password}
                  className="input-dark pl-10"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="••••••••"
                />
              )}
            </div>
          </div>
          {mode === "setup" && (
            <div>
              <label htmlFor="auth-confirm" className={labelCls}>
                Confirmar senha
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-4.5 w-4.5 -translate-y-1/2" style={{ color: C.muted }} aria-hidden />
                <input
                  id="auth-confirm"
                  {...FIELDS.setupPassword.password}
                  className="input-dark pl-10"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  placeholder="••••••••"
                />
              </div>
            </div>
          )}
          <FieldError message={error} />
          <PrimaryButton type="submit" disabled={auth.isPending}>
            {auth.isPending
              ? "Aguarde…"
              : mode === "setup"
                ? "Criar senha e entrar"
                : "Entrar no painel"}
          </PrimaryButton>
          {mode === "setup" && (
            <p className="text-center text-xs" style={{ color: C.muted }}>
              Esta senha protege o acesso ao painel neste dispositivo. Você pode
              trocá-la depois em Configurações.
            </p>
          )}
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Desktop start screen — "Iniciar" (computer only)
// On desktop/laptop widths the panel opens first on this simple start
// screen: logo + one big "Iniciar Painel" button. Tapping it opens the
// full panel and asks the browser for fullscreen. On phones/tablets
// (below the lg breakpoint) this screen never appears — the panel opens
// straight away, exactly as before.
// ---------------------------------------------------------------------------

function DesktopStartScreen({ onStart }: { onStart: () => void }) {
  return (
    <div
      className="grid min-h-dvh place-items-center px-6 py-10"
      style={{ background: C.rail }}
    >
      <SafeAreaTopScrim backgroundColor={C.rail} />
      <div className="flex w-full max-w-[600px] flex-col items-center text-center">
        <span
          className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#2a2a52] bg-[#232348] px-3.5 py-1.5 text-[13px] font-semibold tracking-wide text-[#b3b3d1] uppercase"
          aria-label="Versão para computador"
        >
          <Monitor className="h-4 w-4" aria-hidden />
          No computador
        </span>
        <img
          src={logoUrl}
          alt="SOCIAL PRIME BR — TV Ao Vivo"
          className="w-full max-w-[440px] rounded-[12px] object-contain shadow-[0_16px_48px_rgba(0,0,0,0.55)]"
        />
        <p className="mt-7 text-[28px] leading-tight font-bold text-white sm:text-[32px]">
          Painel de Cobrança
        </p>
        <p
          className="mt-2 max-w-[440px] text-[16px] leading-relaxed"
          style={{ color: C.dim }}
        >
          Toque em Iniciar para abrir o painel completo, em tela cheia no
          seu computador.
        </p>
        <button
          type="button"
          onClick={onStart}
          autoFocus
          aria-label="Iniciar Painel — abrir o painel completo em tela cheia"
          className="mt-9 inline-flex min-h-[64px] w-full max-w-[440px] items-center justify-center gap-3 rounded-[14px] bg-[#5865f2] px-8 py-4 text-[22px] font-bold text-white shadow-[0_10px_32px_rgba(88,101,242,0.55)] transition hover:bg-[#4752c4] focus:outline-none focus-visible:ring-4 focus-visible:ring-[#5865f2]/50 active:scale-[0.99]"
        >
          <Play className="h-7 w-7 fill-white" aria-hidden />
          Iniciar Painel
        </button>
        <p
          className="mt-5 inline-flex items-center gap-1.5 text-[13px]"
          style={{ color: C.muted }}
        >
          <Maximize className="h-4 w-4" aria-hidden />
          Abre em tela cheia — todas as funções do painel, sem tirar nada.
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Members sidebar — same grouping as the Community members list
// ---------------------------------------------------------------------------

function MemberRow({
  name,
  subtitle,
  color,
  isLogo,
  isBot,
  isSubdono,
  isDistribuidor,
  offline,
  onClick,
}: {
  name: string;
  subtitle?: string;
  color?: string;
  isLogo?: boolean;
  isBot?: boolean;
  isSubdono?: boolean;
  isDistribuidor?: boolean;
  offline?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Ver ${name} em Clientes`}
      className={`flex w-full items-center gap-3 rounded-[4px] px-2 py-[5px] text-left hover:bg-[#2c2c55] ${offline ? "opacity-40" : ""}`}
    >
      <span className="relative shrink-0">
        {isLogo ? (
          <img src={logoUrl} alt="" className="h-8 w-8 rounded-full object-cover" />
        ) : (
          <span className="grid h-8 w-8 place-items-center rounded-full bg-[#3a3a68] text-[11px] font-bold text-white">
            {initials(name)}
          </span>
        )}
        <span
          className="absolute -right-0.5 -bottom-0.5 h-[14px] w-[14px] rounded-full border-[3px]"
          style={{ background: offline ? "#8a8ab0" : C.green, borderColor: C.sidebar }}
        />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="flex flex-wrap items-center gap-1.5 text-[15px] font-medium" style={{ color: color ?? C.text }}>
          <span className="truncate">{name}</span>
          {isBot && <BotTag />}
          {isSubdono && <SubdonoTag />}
          {isDistribuidor && <DistribuidorTag />}
        </span>
        {subtitle && (
          <span className="block truncate text-xs" style={{ color: C.muted }}>
            {subtitle}
          </span>
        )}
      </span>
    </button>
  );
}

function MembersSidebar({
  token,
  go,
}: {
  token: string;
  go: (p: Page) => void;
}) {
  const clients = useQuery({
    queryKey: ["clients", token, "todos"],
    queryFn: () =>
      api.listClients({ token, search: "", status: "todos", sort: "nome" }),
  });
  const tagsQuery = useQuery({
    queryKey: ["communityTags", token],
    queryFn: () => api.getCommunityTags({ token }),
  });
  const subdonoIds = new Set(
    (tagsQuery.data?.clients ?? []).filter((c) => c.subdono).map((c) => c.id),
  );
  const distribuidorIds = new Set(
    (tagsQuery.data?.clients ?? []).filter((c) => c.distribuidor).map((c) => c.id),
  );
  const list = clients.data?.clients ?? [];
  const subdono = list.filter((c) => subdonoIds.has(c.id));
  const distribuidor = list.filter((c) => distribuidorIds.has(c.id) && !subdonoIds.has(c.id));
  const online = list.filter((c) => !subdonoIds.has(c.id) && !distribuidorIds.has(c.id) && c.status !== "atrasado");
  const offline = list.filter((c) => !subdonoIds.has(c.id) && !distribuidorIds.has(c.id) && c.status === "atrasado");
  const toClients = () => go("clientes");

  return (
    <div className="min-h-0 flex-1 vscroll overflow-y-auto px-2 pt-5 pb-4" style={{ background: C.sidebar }}>
      <p className="px-2 pt-1 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
        👑 Administrador — 1
      </p>
      <MemberRow name="Valter" subtitle="SOCIAL PRIME BR 👑" color="#f0b232" isLogo onClick={toClients} />
      <p className="px-2 pt-4 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
        🤖 Bot — 1
      </p>
      <MemberRow name="SOCIAL PRIME BR" subtitle="Assistente do painel" color="#949cf7" isLogo isBot onClick={toClients} />
      {subdono.length > 0 && (
        <>
          <p className="px-2 pt-4 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: "#c084fc" }}>
            💎 Subdono — {subdono.length}
          </p>
          {subdono.map((c) => (
            <MemberRow key={c.id} name={c.name} subtitle={`💎 Subdono · ${c.planName || "Assinatura"} · ${c.tagStatus === "liberada" ? "✅ Tag liberada" : "⏳ Aguardando pagamento"}`} color="#c084fc" isSubdono onClick={toClients} />
          ))}
        </>
      )}
      {distribuidor.length > 0 && (
        <>
          <p className="px-2 pt-4 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: "#2dd4bf" }}>
            📦 Distribuidor — {distribuidor.length}
          </p>
          {distribuidor.map((c) => (
            <MemberRow key={c.id} name={c.name} subtitle={`📦 Distribuidor · ${c.planName || "Assinatura"} · ${c.tagStatus === "liberada" ? "✅ Tag liberada" : "⏳ Aguardando pagamento"}`} color="#2dd4bf" isDistribuidor onClick={toClients} />
          ))}
        </>
      )}
      <p className="px-2 pt-4 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
        ✅ Em dia — {online.length}
      </p>
      {online.length === 0 && (
        <p className="px-2 text-[13px]" style={{ color: C.muted }}>
          Nenhum cliente em dia.
        </p>
      )}
      {online.map((c) => (
        <MemberRow key={c.id} name={c.name} subtitle={`${c.planName || "Assinatura"} · ${c.tagStatus === "liberada" ? "✅ Tag liberada" : "⏳ Aguardando pagamento"}`} onClick={toClients} />
      ))}
      {offline.length > 0 && (
        <>
          <p className="px-2 pt-4 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
            ⚠️ Atrasados — {offline.length}
          </p>
          {offline.map((c) => (
            <MemberRow key={c.id} name={c.name} subtitle={`${c.planName || "Assinatura"} · ${c.tagStatus === "liberada" ? "✅ Tag liberada" : "⏳ Aguardando pagamento"}`} offline onClick={toClients} />
          ))}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// App shell — Discord layout: server rail / channel sidebar / main / members
// ---------------------------------------------------------------------------

export function App() {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string>(() => getStoredToken());
  const [page, setPage] = useState<Page>("inicio");
  const [showPix, setShowPix] = useState(false);
  const [showInstall, setShowInstall] = useState(false);
  // Taps on the assistant's icon in the server rail: each tap bumps this
  // counter and the Assistant opens her chat (she lives in the rail now,
  // not in a floating button over the content).
  const [assistantSignal, setAssistantSignal] = useState(0);
  // Pergunta rápida tocada na Central BOT + IA (página do Bot): abre o
  // chat da assistente já fazendo a pergunta. O nonce muda a cada toque.
  const [assistantAsk, setAssistantAsk] = useState<{
    text: string;
    nonce: number;
  } | null>(null);
  const [showMembers, setShowMembers] = useState<boolean>(
    () => typeof window !== "undefined" && window.innerWidth >= 1280,
  );
  const [showSidebarMobile, setShowSidebarMobile] = useState(false);
  // Desktop start screen ("Iniciar"): only on computer widths (>= lg,
  // 1024px — the same breakpoint where the panel shows its full desktop
  // layout). Phones/tablets keep opening straight into the panel.
  const [isDesktop, setIsDesktop] = useState<boolean>(
    () =>
      typeof window !== "undefined" && window.innerWidth >= 1024,
  );
  const [desktopStarted, setDesktopStarted] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setIsDesktop(window.innerWidth >= 1024);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const [serverMenu, setServerMenu] = useState(false);
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(new Set());
  const [sidebarSearch, setSidebarSearch] = useState("");

  const authState = useQuery({
    queryKey: ["auth", token],
    queryFn: () => api.getAuthState({ token }),
  });

  // Shared dashboard query — feeds the #cobranças pending-charge badge
  // in the sidebar and the server rail.
  const dashboardQ = useQuery({
    queryKey: ["dashboard", token],
    queryFn: () => api.getDashboard({ token }),
    enabled: authState.data?.authenticated === true,
  });

  const logout = useMutation({
    mutationFn: async () => await api.logout({ token }),
    onSettled: () => {
      storeToken("");
      setToken("");
      setPage("inicio");
      setDesktopStarted(false);
      void queryClient.invalidateQueries();
    },
  });

  const handleAuthed = (newToken: string) => {
    storeToken(newToken);
    setToken(newToken);
    void queryClient.invalidateQueries();
  };

  const handleStartDesktop = () => {
    // Ask for fullscreen inside the tap gesture (browsers only allow it
    // there). If the browser/iframe refuses, the panel still opens
    // normally — fullscreen is a bonus, never a blocker.
    try {
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (!document.fullscreenElement) {
        if (typeof el.requestFullscreen === "function") {
          void el.requestFullscreen().catch(() => undefined);
        } else if (typeof el.webkitRequestFullscreen === "function") {
          void el.webkitRequestFullscreen();
        }
      }
    } catch {
      // Fullscreen unavailable in this context — open the panel anyway.
    }
    setDesktopStarted(true);
  };

  // Computer only: the desktop start screen is the FIRST screen on open.
  // One tap on "Iniciar Painel" requests fullscreen and lets the normal
  // flow continue (login if needed, then the full panel). On phones this
  // branch never renders — the panel opens directly, as before.
  if (isDesktop && !desktopStarted) {
    return <DesktopStartScreen onStart={handleStartDesktop} />;
  }

  if (authState.isPending) {
    return (
      <div className="grid min-h-dvh place-items-center" style={{ background: C.chat }}>
        <div className="flex flex-col items-center gap-3">
          <img
            src={logoUrl}
            alt="SOCIAL PRIME BR — TV Ao Vivo"
            className="w-44 animate-pulse rounded-[8px] object-contain"
          />
          <p className="text-sm" style={{ color: C.dim }}>Carregando o painel…</p>
        </div>
      </div>
    );
  }

  if (authState.isError || !authState.data) {
    return (
      <div className="grid min-h-dvh place-items-center px-4" style={{ background: C.chat }}>
        <div className="panel-metal max-w-sm p-6 text-center">
          <p className="font-medium text-white">Não foi possível abrir o painel.</p>
          <p className="mt-2 text-sm" style={{ color: C.dim }}>
            Verifique a conexão e tente novamente.
          </p>
          <div className="mt-4">
            <PrimaryButton onClick={() => void authState.refetch()}>
              Tentar novamente
            </PrimaryButton>
          </div>
        </div>
      </div>
    );
  }

  if (!authState.data.hasPassword) {
    return <AuthScreen mode="setup" onAuthed={handleAuthed} />;
  }
  if (!authState.data.authenticated) {
    return <AuthScreen mode="login" onAuthed={handleAuthed} />;
  }

  const go = (p: Page) => {
    setPage(p);
    setShowSidebarMobile(false);
    setServerMenu(false);
  };

  const meta = NAV_BY_ID[page];
  const isCommunity = page === "comunidade";
  // O Painel do Bot é uma tela separada só do bot: sem a barra de canais
  // do painel de cobrança e sem a lista de membros — a tela inteira é
  // dele (o trilho de ícones continua, com a entrada própria do bot).
  const isBotPanel = page === "bot";

  const toggleCat = (label: string) =>
    setCollapsedCats((prev) => {
      const n = new Set(prev);
      if (n.has(label)) n.delete(label);
      else n.add(label);
      return n;
    });

  const searchQ = sidebarSearch.trim().toLowerCase();
  const searchResults = searchQ
    ? NAV.filter(
        (n) =>
          n.label.toLowerCase().includes(searchQ) ||
          n.channel.includes(searchQ),
      )
    : [];

  // Red count on the #cobranças channel: how many clients need a charge
  // right now (overdue + due today), from the shared dashboard query.
  const cobrancasBadge = dashboardQ.data
    ? dashboardQ.data.atrasados + dashboardQ.data.venceHoje
    : 0;

  const channelRow = (item: NavItem) => {
    const active = item.id === page;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => go(item.id)}
        aria-current={active ? "page" : undefined}
        className="group flex w-full items-center gap-2 rounded-[10px] px-2.5 py-[7px] text-left transition hover:bg-[#2c2c55]"
        style={{
          background: active ? C.active : undefined,
          color: active ? "#fff" : C.dim,
        }}
      >
        <Hash className="h-6 w-6 shrink-0" style={{ color: active ? C.dim : C.muted }} aria-hidden />
        <span className={`flex-1 truncate text-[16px] ${active ? "font-semibold" : ""}`}>
          {item.channel}
        </span>
        {item.id === "cobrancas" && cobrancasBadge > 0 && (
          <span
            className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[#f23f43] px-1 text-[11px] font-bold text-white"
            aria-label={`${cobrancasBadge} clientes para cobrar agora`}
            title={`${cobrancasBadge} clientes para cobrar agora`}
          >
            {cobrancasBadge}
          </span>
        )}
      </button>
    );
  };

  // Channel sidebar — reused on desktop and in the mobile drawer. The
  // rounded top-left corner over the deep-navy background mirrors the
  // reference image's floating server panel.
  const channelSidebar = (
    <div className="flex h-full flex-col rounded-tl-[24px]" style={{ background: C.sidebar }}>
      {/* Server header */}
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => setServerMenu((v) => !v)}
          aria-expanded={serverMenu}
          aria-label="Menu do servidor Clube SOCIAL PRIME"
          className="flex h-12 w-full items-center justify-between px-4 shadow-[0_1px_0_rgba(0,0,0,0.25)] transition hover:bg-[#2c2c55]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <img src={logoUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
            <span className="truncate text-[17px] font-bold text-white">Clube SOCIAL PRIME</span>
          </span>
          <ChevronRight
            className={`h-5 w-5 shrink-0 transition-transform ${serverMenu ? "rotate-90" : ""}`}
            style={{ color: C.dim }}
            aria-hidden
          />
        </button>
        {serverMenu && (
          <div className="absolute inset-x-2 top-14 z-40 overflow-hidden rounded-[8px] bg-[#101024] py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
            <button type="button" onClick={() => go("configuracoes")} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-[#e9e9f6] hover:bg-[#5865f2] hover:text-white">
              <Settings className="h-4 w-4" aria-hidden /> Configurações do servidor
            </button>
            <button type="button" onClick={() => { setShowPix(true); setServerMenu(false); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-[#e9e9f6] hover:bg-[#5865f2] hover:text-white">
              <QrCode className="h-4 w-4" aria-hidden /> Enviar Pix
            </button>
            <button type="button" onClick={() => { setServerMenu(false); void handleInstallRequest(() => setShowInstall(true)); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-[#e9e9f6] hover:bg-[#5865f2] hover:text-white">
              <Download className="h-4 w-4" aria-hidden /> Baixar aplicativo
            </button>
            <div className="my-1 border-t border-[#2c2c55]" />
            <button type="button" onClick={() => logout.mutate()} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-[#ff6b7a] hover:bg-[#f23f43] hover:text-white">
              <LogOut className="h-4 w-4" aria-hidden /> Sair do painel
            </button>
          </div>
        )}
      </div>

      {/* Buscar — search pill + quick actions, like the reference */}
      <div className="flex shrink-0 items-center gap-2 px-3 pt-3">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2" style={{ color: C.dim }} aria-hidden />
          <input
            value={sidebarSearch}
            onChange={(e) => setSidebarSearch(e.target.value)}
            placeholder="Buscar"
            aria-label="Buscar canais do painel"
            className="h-11 w-full rounded-[10px] bg-[#2c2c55] pr-2 pl-10 text-[15px] text-[#e9e9f6] outline-none placeholder:text-[#b3b3d1]"
          />
        </div>
        <button
          type="button"
          onClick={() => go("clientes")}
          aria-label="Adicionar cliente — abrir Clientes"
          title="Adicionar cliente"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-[#2c2c55] text-[#e9e9f6] transition hover:bg-[#3a3a68] hover:text-white"
        >
          <UserPlus className="h-5 w-5" aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => go("cobrancas")}
          aria-label="Vencimentos — abrir Cobranças"
          title="Vencimentos"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-[#2c2c55] text-[#e9e9f6] transition hover:bg-[#3a3a68] hover:text-white"
        >
          <CalendarDays className="h-5 w-5" aria-hidden />
        </button>
      </div>

      {/* Baixar aplicativo — um toque instala direto quando o navegador
          já liberou a instalação; senão abre a janela de instalação */}
      <div className="shrink-0 px-3 pt-3">
        <button
          type="button"
          onClick={() => void handleInstallRequest(() => setShowInstall(true))}
          aria-label="Baixar aplicativo — instalar o painel no celular"
          className="flex w-full items-center gap-3 rounded-[12px] bg-[#5865f2] px-4 py-3.5 text-left shadow-[0_4px_16px_rgba(88,101,242,0.45)] transition hover:bg-[#4752c4]"
        >
          <Download className="h-6 w-6 shrink-0 text-white" aria-hidden />
          <span className="min-w-0 flex-1 leading-snug">
            <span className="block text-[16px] font-bold text-white">
              Baixar aplicativo
            </span>
            <span className="block text-[13px] text-[#d5d8ff]">
              Instalar no celular — iPhone e Android
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-[#d5d8ff]" aria-hidden />
        </button>
      </div>

      {/* Impulsos de servidor */}
      <div className="shrink-0 px-3 pt-2">
        <button
          type="button"
          onClick={() => go("relatorios")}
          aria-label="Impulsos de servidor — ver relatórios do servidor"
          className="flex w-full items-center gap-2.5 border-b border-[#2a2a52] px-1 pt-1 pb-3 text-left transition hover:text-white"
          style={{ color: C.dim }}
        >
          <Gem className="h-5 w-5 shrink-0" aria-hidden />
          <span className="flex-1 truncate text-[15px] font-medium">Impulsos de servidor</span>
          <ChevronRight className="h-4 w-4 shrink-0" style={{ color: C.muted }} aria-hidden />
        </button>
      </div>

      {/* Channels scroll */}
      <div className="min-h-0 flex-1 vscroll overflow-y-auto px-2 pt-2 pb-2">
        {searchQ ? (
          <nav className="grid gap-[2px] pt-2" aria-label="Resultado da busca de canais">
            {searchResults.length === 0 && (
              <p className="px-2 text-[13px]" style={{ color: C.muted }}>
                Nenhum canal encontrado.
              </p>
            )}
            {searchResults.map(channelRow)}
          </nav>
        ) : (
          <>
            {CATEGORIES.map((cat) => {
              const collapsed = collapsedCats.has(cat.label);
              return (
                <div key={cat.label} className="pt-5 first:pt-2">
                  <div className="group flex items-center pr-1">
                    <button
                      type="button"
                      onClick={() => toggleCat(cat.label)}
                      className="flex flex-1 items-center gap-1 text-left text-[15px] font-medium hover:text-[#e9e9f6]"
                      style={{ color: C.dim }}
                      aria-expanded={!collapsed}
                    >
                      {cat.label}
                      <ChevronDown className={`h-4 w-4 transition-transform ${collapsed ? "-rotate-90" : ""}`} aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => go(cat.pages[0] ?? "inicio")}
                      aria-label={`Abrir primeiro canal de ${cat.label}`}
                      className="grid h-5 w-5 place-items-center rounded text-[#b3b3d1] hover:text-white"
                    >
                      <Plus className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                  {!collapsed && (
                    <nav className="mt-1 grid gap-[2px]" aria-label={`Canais de ${cat.label}`}>
                      {cat.pages.map((id) => channelRow(NAV_BY_ID[id]))}
                    </nav>
                  )}
                </div>
              );
            })}

            {/* Voice channels — live rooms with SOCIAL PRIME BR moderation */}
            <VoiceChannelList token={token} />
          </>
        )}
      </div>

      {/* User panel — floating pill bar like the reference image: avatar,
          name + DONO tag, "Disponível" status and a bell button. Lifted on
          phones (.user-panel-lift) so the shell's floating bottom bar never
          covers it. The mic/headphone toggles that used to sit here were
          decorative only (they never controlled a real audio device), so
          the pill keeps the real actions: profile, notifications
          (Cobranças) and settings. */}
      <div className="user-panel-lift shrink-0 px-2.5 pt-2">
        <div
          className="flex items-center gap-1.5 rounded-[16px] px-2 py-2 shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
          style={{ background: "linear-gradient(135deg, #34346e 0%, #26265a 100%)" }}
        >
          <button
            type="button"
            onClick={() => go("clientes")}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[12px] px-1 py-0.5 text-left transition hover:bg-white/5"
            aria-label="Perfil de Valter — ver clientes"
          >
            <span className="relative shrink-0">
              <img src={logoUrl} alt="" className="h-10 w-10 rounded-full object-cover" />
              <span className="absolute -right-0.5 -bottom-0.5 h-[14px] w-[14px] rounded-full border-[3px] bg-[#23a559]" style={{ borderColor: "#2b2b64" }} />
            </span>
            <span className="min-w-0 leading-tight">
              <span className="flex items-center gap-1.5 text-[15px] font-semibold text-white">
                <span className="truncate">Valter</span>
                <OwnerTag />
              </span>
              <span className="block truncate text-[13px]" style={{ color: C.dim }}>Disponível</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => go("cobrancas")}
            aria-label="Notificações — abrir Cobranças"
            title="Notificações — Cobranças"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-white/10 text-[#e9e9f6] transition hover:bg-white/20 hover:text-white"
          >
            <Bell className="h-5 w-5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => go("configuracoes")}
            aria-label="Configurações do usuário"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] text-[#b3b3d1] transition hover:bg-white/10 hover:text-white"
          >
            <Settings className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );

  // Server rail button for a page.
  const railButton = (item: NavItem) => {
    const active = item.id === page;
    const Icon = item.icon;
    return (
      <div key={item.id} className="relative flex w-full justify-center">
        <span
          className={`absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full bg-white transition-all ${active ? "h-10 opacity-100" : "h-2 opacity-0"}`}
        />
        <button
          type="button"
          onClick={() => go(item.id)}
          aria-label={item.label}
          aria-current={active ? "page" : undefined}
          title={item.label}
          className={`grid h-12 w-12 place-items-center rounded-[16px] transition-all hover:bg-[#5865f2] hover:text-white ${
            active
              ? "bg-[#5865f2] text-white"
              : "bg-[#232348] text-[#e9e9f6]"
          }`}
        >
          <Icon className="h-5.5 w-5.5" aria-hidden />
        </button>
        {item.id === "cobrancas" && cobrancasBadge > 0 && (
          <span
            className="absolute -top-0.5 right-1 grid h-5 min-w-5 place-items-center rounded-full border-2 border-[#0d0d24] bg-[#f23f43] px-1 text-[10px] font-bold text-white"
            aria-hidden
          >
            {cobrancasBadge}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="relative flex h-dvh overflow-hidden" style={{ background: C.chat, color: C.text }}>
      <SafeAreaTopScrim backgroundColor={C.rail} />

      {/* ── Server rail (far left, Discord 72px) ── */}
      <nav aria-label="Servidores e páginas do painel" className="rail-lift flex w-[72px] shrink-0 flex-col items-center gap-2 vscroll overflow-y-auto pt-3" style={{ background: C.rail }}>
        {/* Home / DM — brand logo */}
        <div className="relative flex w-full justify-center">
          <span className={`absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full bg-white transition-all ${page === "inicio" ? "h-10 opacity-100" : "h-2 opacity-0"}`} />
          <button
            type="button"
            onClick={() => go("inicio")}
            aria-label="Início — SOCIAL PRIME BR"
            aria-current={page === "inicio" ? "page" : undefined}
            title="Início"
            className={`grid h-12 w-12 place-items-center overflow-hidden rounded-[16px] transition-all ${page === "inicio" ? "" : "bg-[#15152f]"}`}
          >
            <img src={logoUrl} alt="" className="h-full w-full object-cover" />
          </button>
        </div>
        <div className="h-[2px] w-8 shrink-0 rounded-full bg-[#35363c]" />
        {/* Server — Clube SOCIAL PRIME (opens the Community) */}
        <div className="relative flex w-full justify-center">
          <span className={`absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full bg-white transition-all ${isCommunity ? "h-10 opacity-100" : "h-2 opacity-0"}`} />
          <button
            type="button"
            onClick={() => go("comunidade")}
            aria-label="Servidor Clube SOCIAL PRIME — abrir Comunidade"
            aria-current={isCommunity ? "page" : undefined}
            title="Clube SOCIAL PRIME — Comunidade"
            className={`h-12 w-12 overflow-hidden rounded-[16px] transition-all ${isCommunity ? "shadow-[0_0_0_2px_rgba(88,101,242,0.4)]" : ""}`}
          >
            <img src={logoUrl} alt="Clube SOCIAL PRIME" className="h-full w-full object-cover" />
          </button>
        </div>
        <div className="h-[2px] w-8 shrink-0 rounded-full bg-[#35363c]" />
        {RAIL_PAGES.map((id) => railButton(NAV_BY_ID[id]))}
        <div className="h-[2px] w-8 shrink-0 rounded-full bg-[#35363c]" />
        {/* Assistente SOCIAL PRIME BR — mora aqui no trilho, junto dos
            ícones estilo Discord (pedido do Valter): nada de botão
            flutuante por cima do conteúdo. Tocar abre o chat dela. */}
        <div className="relative flex w-full justify-center">
          <button
            type="button"
            onClick={() => setAssistantSignal((n) => n + 1)}
            aria-label="Abrir assistente virtual SOCIAL PRIME BR"
            title="Assistente SOCIAL PRIME BR"
            className="relative grid h-12 w-12 place-items-center overflow-hidden rounded-[16px] ring-2 ring-[rgba(88,101,242,0.65)] transition-all hover:ring-[#5865f2] hover:brightness-110"
          >
            <img src={logoUrl} alt="" className="h-full w-full object-cover" />
            <span className="absolute right-0.5 bottom-0.5 h-3 w-3 rounded-full border-2 border-[#101024] bg-[#22e07a]" aria-hidden />
          </button>
        </div>
        <div className="mt-auto flex w-full flex-col items-center gap-2 pt-2">
          <div className="h-[2px] w-8 shrink-0 rounded-full bg-[#35363c]" />
          <button
            type="button"
            onClick={() => void handleInstallRequest(() => setShowInstall(true))}
            aria-label="Baixar aplicativo — instalar o painel no celular"
            title="Baixar aplicativo"
            className="grid h-12 w-12 place-items-center rounded-[16px] bg-[#5865f2] text-white shadow-[0_4px_14px_rgba(88,101,242,0.5)] transition-all hover:bg-[#4752c4]"
          >
            <Download className="h-5.5 w-5.5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => setShowPix(true)}
            aria-label="Enviar Pix para cliente novo"
            title="Enviar Pix"
            className="grid h-12 w-12 place-items-center rounded-[16px] bg-[#232348] text-[#23a559] transition-all hover:bg-[#23a559] hover:text-white"
          >
            <QrCode className="h-5.5 w-5.5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => logout.mutate()}
            aria-label="Sair do painel"
            title="Sair"
            className="grid h-12 w-12 place-items-center rounded-[16px] bg-[#232348] text-[#b3b3d1] transition-all hover:bg-[#f23f43] hover:text-white"
          >
            <LogOut className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </nav>

      {/* ── Channel sidebar (desktop, hidden for Community which has its
          own, and for the Painel do Bot, que é uma tela separada) ── */}
      {!isCommunity && !isBotPanel && (
        <aside className="hidden w-60 shrink-0 lg:block">{channelSidebar}</aside>
      )}

      {/* ── Main area ── */}
      {isBotPanel ? (
        <main className="flex min-w-0 flex-1 flex-col" style={{ background: C.chat }}>
          <BotPage
            token={token}
            go={go}
            onOpenAssistant={() => setAssistantSignal((n) => n + 1)}
            onAskAssistant={(question) =>
              setAssistantAsk({ text: question, nonce: Date.now() })
            }
          />
        </main>
      ) : isCommunity ? (
        <main className="flex min-w-0 flex-1 flex-col">
          <CommunityPage token={token} hideServerRail />
        </main>
      ) : (
        <main className="flex min-w-0 flex-1 flex-col" style={{ background: C.chat }}>
          {/* Channel header — Discord 48px */}
          <header className="flex h-12 shrink-0 items-center gap-2 px-4 shadow-[0_1px_0_rgba(0,0,0,0.25)]">
            <button
              type="button"
              onClick={() => setShowSidebarMobile(true)}
              aria-label="Abrir canais do painel"
              className="mr-1 grid h-8 w-8 place-items-center rounded text-[#b3b3d1] hover:text-white lg:hidden"
            >
              <Menu className="h-6 w-6" aria-hidden />
            </button>
            <Hash className="hidden h-6 w-6 shrink-0 md:block" style={{ color: C.muted }} aria-hidden />
            <p className="shrink-0 text-[16px] font-bold text-white">{meta.channel}</p>
            <span className="mx-1 hidden h-6 w-px bg-[#2e2e5c] sm:block" />
            <p className="hidden min-w-0 flex-1 truncate text-[14px] sm:block" style={{ color: C.dim }}>
              {meta.topic}
            </p>
            <span className="flex-1 sm:hidden" />
            <div className="flex shrink-0 items-center gap-4" style={{ color: C.dim }}>
              <button type="button" onClick={() => setShowPix(true)} aria-label="Enviar Pix para cliente novo" className="text-[#23a559] hover:text-white">
                <QrCode className="h-6 w-6" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => setShowMembers((v) => !v)}
                aria-label="Mostrar lista de membros"
                aria-pressed={showMembers}
                className={showMembers ? "text-white" : "hover:text-white"}
              >
                <Users className="h-6 w-6" aria-hidden />
              </button>
              <button type="button" onClick={() => go("suporte")} aria-label="Ajuda — abrir Suporte" className="hidden hover:text-white sm:block">
                <HelpCircle className="h-6 w-6" aria-hidden />
              </button>
            </div>
          </header>

          {/* Page content */}
          <div className="min-h-0 flex-1 vscroll overflow-y-auto">
            <div className="mx-auto max-w-6xl px-3 py-4 sm:px-5 sm:py-5">
              {page === "inicio" && <DashboardPage token={token} go={go} />}
              {page === "clientes" && <ClientsPage token={token} />}
              {page === "cobrancas" && <ChargesPage token={token} />}
              {page === "pagamentos" && <PaymentsPage token={token} />}
              {page === "pcgamer" && <PcGamerPage token={token} />}
              {page === "relatorios" && <ReportsPage token={token} />}
              {page === "configuracoes" && <SettingsPage token={token} />}
              {page === "suporte" && <SupportPage token={token} go={go} />}
              {page === "boasvindas" && <WelcomeChannelPage token={token} />}
              {page === "regras" && <RulesChannelPage token={token} />}
              {page === "logs" && <LogsPage token={token} />}
            </div>
          </div>
        </main>
      )}

      {/* ── Members sidebar (desktop) ── */}
      {!isCommunity && !isBotPanel && showMembers && (
        <aside className="hidden w-60 shrink-0 flex-col xl:flex" style={{ background: C.sidebar }}>
          <div className="h-12 shrink-0 shadow-[0_1px_0_rgba(0,0,0,0.25)]" />
          <MembersSidebar token={token} go={go} />
        </aside>
      )}
      {/* Members overlay (smaller screens) */}
      {!isCommunity && !isBotPanel && showMembers && (
        <div className="absolute inset-0 z-50 flex justify-end xl:hidden">
          <button type="button" onClick={() => setShowMembers(false)} aria-label="Fechar membros" className="flex-1 bg-black/50" />
          <div className="flex w-[260px] max-w-[85vw] flex-col shadow-[-12px_0_32px_rgba(0,0,0,0.5)]" style={{ background: C.sidebar }}>
            <div className="flex h-12 shrink-0 items-center justify-between px-4 shadow-[0_1px_0_rgba(0,0,0,0.25)]">
              <p className="text-[15px] font-bold text-white">Membros</p>
              <button type="button" onClick={() => setShowMembers(false)} aria-label="Fechar membros" className="grid h-9 w-9 place-items-center rounded text-[#b3b3d1] hover:text-white">
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <MembersSidebar token={token} go={go} />
          </div>
        </div>
      )}

      {/* Channels drawer (mobile/tablet) — slides in from the left edge
          OVER the server rail instead of starting after it, so the panel
          itself is the only covered strip: 300px at most (85vw on very
          narrow phones), with the rest of the screen left as a visible,
          tappable backdrop over the main content. Inside, the wider
          panel keeps every label on one readable line — nothing cramped
          and no card floating over the content. */}
      {!isCommunity && !isBotPanel && showSidebarMobile && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="w-[300px] max-w-[85vw] shrink-0 shadow-[12px_0_32px_rgba(0,0,0,0.5)]"
            style={{ background: C.sidebar }}
          >
            {channelSidebar}
          </div>
          <button type="button" onClick={() => setShowSidebarMobile(false)} aria-label="Fechar canais" className="min-w-10 flex-1 bg-black/60" />
        </div>
      )}

      {showPix && <SendPixModal token={token} onClose={() => setShowPix(false)} />}

      {showInstall && <AppInstallModal onClose={() => setShowInstall(false)} />}

      <Assistant token={token} openSignal={assistantSignal} askRequest={assistantAsk} />
    </div>
  );
}
