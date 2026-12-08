import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
AlarmClock,
Banknote,
CalendarClock,
CheckCircle2,
Clock3,
Download,
Eye,
Gamepad2,
Pencil,
Phone,
Plus,
RefreshCw,
Search,
Trash2,
TriangleAlert,
UserPlus,
Users,
Wallet,
X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { AppInstallModal, handleInstallRequest } from "./app-install";
import { ChartsSection } from "./charts";
import {
ClientTagBadge,
ClientTestBadge,
ClientTestControls,
ComprovanteButton,
ClientFormModal,
ConfirmDialog,
EditPaymentDateButton,
EditPaymentDateModal,
FieldError,
Modal,
PaymentModal,
PcGamerTransferButton,
PixButton,
PrimaryButton,
ReceiptModal,
ReceiptViewButton,
SendPixModal,
StatusBadge,
VISUAL_STATUS_META,
VisualStatusBadge,
WhatsAppActions,
visualStatusOf,
type ClientVisualStatus,
type PaymentDateTarget,
} from "./components";
import {
KIND_LABEL,
centsToInput,
fmtBRL,
fmtDateBR,
parseMoneyBR,
periodLabel,
type Client,
type Page,
type Plan,
} from "./lib";

const FIELDS = actionFields<typeof Actions>();

function usePlans(token: string) {
  return useQuery({
    queryKey: ["plans", token],
    queryFn: () => api.listPlans({ token }),
  });
}

function useAllClients(token: string) {
  return useQuery({
    queryKey: ["clients", token, "todos"],
    queryFn: () =>
      api.listClients({ token, search: "", status: "todos", sort: "vencimento" }),
  });
}

function SectionTitle({ children }: { children: string }) {
  return (
    <h2 className="font-display text-[22px] font-semibold tracking-wide text-white uppercase">
      {children}
    </h2>
  );
}

// ===========================================================================
// INÍCIO (dashboard)
// ===========================================================================

// One group of the "Cobrar agora" area on the Início page: a colored
// header (title + how many clients + total to collect) and the clients in
// that situation, each with the WhatsApp charge buttons one tap away.
function UrgencyGroup({
  token,
  title,
  color,
  icon: Icon,
  clients,
  detail,
  emptyText,
  onSeeAll,
}: {
  token: string;
  title: string;
  color: string;
  icon: typeof Clock3;
  clients: Client[];
  detail: (c: Client) => string;
  emptyText: string;
  onSeeAll: () => void;
}) {
  const total = clients.reduce((s, c) => s + c.amountCents, 0);
  const shown = clients.slice(0, 4);
  return (
    <div className="min-w-0">
      {/* Header: icon + title (never breaks mid-phrase) + count + total,
          all clustered on the left and allowed to wrap to a second line —
          nothing sits at the far right edge, where the floating
          assistant button hovers on phones. */}
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full"
          style={{ background: `${color}22`, color }}
        >
          <Icon className="h-4.5 w-4.5" aria-hidden />
        </span>
        <h3 className="font-display text-lg font-semibold tracking-wide whitespace-nowrap uppercase" style={{ color }}>
          {title}
        </h3>
        <span
          className="rounded-full px-2 py-0.5 text-xs font-bold"
          style={{ background: `${color}22`, color }}
        >
          {clients.length}
        </span>
        {clients.length > 0 && (
          <span className="text-sm font-semibold whitespace-nowrap text-white">
            · {fmtBRL(total)}
          </span>
        )}
      </div>
      {clients.length === 0 ? (
        <p className="py-3 text-sm text-[var(--dim)]">{emptyText}</p>
      ) : (
        <>
          <ul className="divide-y divide-[var(--border)]">
            {shown.map((c) => (
              <li key={c.id} className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-medium text-white">{c.name}</p>
                    <ClientTagBadge client={c} />
                    <ClientTestBadge client={c} />
                  </div>
                  <p className="text-xs text-[var(--dim)]">
                    {c.planName || "Assinatura"} · {fmtBRL(c.amountCents)} · {detail(c)}
                  </p>
                </div>
                <WhatsAppActions token={token} client={c} compact rowOnMobile />
              </li>
            ))}
          </ul>
          {clients.length > shown.length && (
            <button
              type="button"
              onClick={onSeeAll}
              className="mt-1 text-sm font-medium text-[#949cf7] hover:underline"
            >
              e mais {clients.length - shown.length} — ver todos em Cobranças
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function DashboardPage({
  token,
  go,
}: {
  token: string;
  go: (p: Page) => void;
}) {
  const dash = useQuery({
    queryKey: ["dashboard", token],
    queryFn: () => api.getDashboard({ token }),
  });
  const plans = usePlans(token);
  const allClients = useAllClients(token);
  const [showNewClient, setShowNewClient] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [showPix, setShowPix] = useState(false);
  const [showInstall, setShowInstall] = useState(false);

  const d = dash.data;

  // "Cobrar agora" groups — every client who needs a charge, split by
  // urgency and sorted worst-first, from the real client list.
  const allList = allClients.data?.clients ?? [];
  const overdueList = allList
    .filter((c) => c.status === "atrasado")
    .sort((a, b) => b.daysLate - a.daysLate);
  const dueTodayList = allList
    .filter((c) => c.status === "proximo" && c.daysUntilDue === 0)
    .sort((a, b) => a.name.localeCompare(b.name));
  const dueSoonList = allList
    .filter((c) => c.status === "proximo" && c.daysUntilDue > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const urgentCount =
    overdueList.length + dueTodayList.length + dueSoonList.length;
  const urgentTotal =
    overdueList.reduce((s, c) => s + c.amountCents, 0) +
    dueTodayList.reduce((s, c) => s + c.amountCents, 0) +
    dueSoonList.reduce((s, c) => s + c.amountCents, 0);
  const pctEmDia =
    d && d.totalClients > 0
      ? Math.round((d.emDia / d.totalClients) * 1000) / 10
      : 0;
  const pctAtrasados =
    d && d.totalClients > 0
      ? Math.round((d.atrasados / d.totalClients) * 1000) / 10
      : 0;

  const stats = d
    ? [
        {
          label: "Total de Clientes",
          value: String(d.totalClients),
          sub: "cadastrados",
          icon: Users,
          color: "#949cf7",
          goTo: undefined as Page | undefined,
        },
        {
          label: "✅ Em Dia",
          value: String(d.emDia),
          sub: `${String(pctEmDia).replace(".", ",")}% da base`,
          icon: CheckCircle2,
          color: "#22e07a",
          goTo: undefined as Page | undefined,
        },
        {
          label: "Vence Hoje",
          value: String(d.venceHoje),
          sub: "cobrar hoje",
          icon: AlarmClock,
          color: "#ff8c42",
          goTo: "cobrancas" as Page | undefined,
        },
        {
          label: "Em Breve",
          value: String(d.proximos - d.venceHoje),
          sub: "vencem nos próximos dias",
          icon: CalendarClock,
          color: "#ffc531",
          goTo: "cobrancas" as Page | undefined,
        },
        {
          label: "⚠️ Atrasados",
          value: String(d.atrasados),
          sub: `${String(pctAtrasados).replace(".", ",")}% da base`,
          icon: Clock3,
          color: "#ff4757",
          goTo: "cobrancas" as Page | undefined,
        },
        {
          label: "Faturamento do Mês",
          value: fmtBRL(d.monthRevenueCents),
          sub: `${fmtBRL(d.pendingCents)} pendente`,
          icon: Wallet,
          color: "#22e07a",
          goTo: undefined as Page | undefined,
        },
      ]
    : [];

  return (
    <div className="grid gap-5 pb-24 lg:pb-0">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">
        {dash.isPending &&
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="panel-metal h-28 animate-pulse" />
          ))}
        {stats.map((s) => {
          const inner = (
            <>
              <div className="flex items-start justify-between gap-2">
                <p className="text-[13px] font-medium text-[var(--dim)]">{s.label}</p>
                <span
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full"
                  style={{ background: `${s.color}22`, color: s.color }}
                >
                  <s.icon className="h-5 w-5" aria-hidden />
                </span>
              </div>
              <p className="font-display mt-1 text-2xl font-bold whitespace-nowrap text-white min-[420px]:text-3xl">{s.value}</p>
              <p className="text-xs text-[var(--dim)]">{s.sub}</p>
            </>
          );
          return s.goTo ? (
            <button
              key={s.label}
              type="button"
              onClick={() => go(s.goTo as Page)}
              aria-label={`${s.label}: ${s.value} — abrir Cobranças`}
              className="panel-metal p-4 text-left transition hover:brightness-125"
            >
              {inner}
            </button>
          ) : (
            <div key={s.label} className="panel-metal p-4">
              {inner}
            </div>
          );
        })}
      </div>

      {dash.isError && (
        <p role="alert" className="rounded-[10px] bg-[rgba(255,71,87,0.12)] px-4 py-3 text-sm text-[#ff8a94]">
          Não foi possível carregar o painel.{" "}
          <button type="button" className="underline" onClick={() => void dash.refetch()}>
            Tentar novamente
          </button>
        </p>
      )}

      {/* Quick actions: on phones each button takes the full row width so
          nothing is ever squeezed or cut at the screen edge; from sm up
          they flow side by side as before. */}
      <div className="grid grid-cols-1 gap-2.5 sm:flex sm:flex-wrap sm:gap-3">
        <button
          type="button"
          onClick={() => setShowNewClient(true)}
          className="inline-flex w-full items-center justify-center gap-2 rounded-[10px] bg-gradient-to-b from-[#5865f2] to-[#4752c4] px-4 py-2.5 font-semibold whitespace-nowrap text-white transition hover:brightness-110 sm:w-auto"
        >
          <UserPlus className="h-4.5 w-4.5 shrink-0" aria-hidden /> Novo cliente
        </button>
        <button
          type="button"
          onClick={() => setShowPayment(true)}
          className="inline-flex w-full items-center justify-center gap-2 rounded-[10px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] px-4 py-2.5 font-semibold whitespace-nowrap text-white transition hover:brightness-110 sm:w-auto"
        >
          <Banknote className="h-4.5 w-4.5 shrink-0" aria-hidden /> Registrar pagamento
        </button>
        <button
          type="button"
          onClick={() => go("cobrancas")}
          className="inline-flex w-full items-center justify-center gap-2 rounded-[10px] bg-gradient-to-b from-[#5865f2] to-[#4752c4] px-4 py-2.5 font-semibold whitespace-nowrap text-white transition hover:brightness-110 sm:w-auto"
        >
          <CalendarClock className="h-4.5 w-4.5 shrink-0" aria-hidden /> Ver cobranças
        </button>
        <PixButton onClick={() => setShowPix(true)} className="w-full justify-center sm:w-auto" />
        <button
          type="button"
          onClick={() => void handleInstallRequest(() => setShowInstall(true))}
          aria-label="Baixar aplicativo — instalar o painel no celular"
          className="inline-flex w-full items-center justify-center gap-2 rounded-[10px] bg-gradient-to-b from-[#f0b232] to-[#d99a1f] px-4 py-2.5 font-bold whitespace-nowrap text-[#101024] transition hover:brightness-110 sm:w-auto"
        >
          <Download className="h-4.5 w-4.5 shrink-0" aria-hidden /> Baixar aplicativo
        </button>
      </div>

      {d && d.totalClients > 0 && (
        <section className="panel-metal-accent p-4 sm:p-5" aria-label="Cobrar agora">
          <div className="mb-2">
            <div className="flex items-center justify-between gap-3">
              <SectionTitle>Cobrar agora</SectionTitle>
              <button
                type="button"
                onClick={() => go("cobrancas")}
                className="shrink-0 text-sm font-medium whitespace-nowrap text-[#949cf7] hover:underline"
              >
                Abrir Cobranças
              </button>
            </div>
            {allClients.isSuccess && urgentCount > 0 && (
              <p className="mt-1 text-sm text-[var(--dim)]">
                {urgentCount} {urgentCount === 1 ? "cliente para cobrar" : "clientes para cobrar"} ·{" "}
                <strong className="whitespace-nowrap text-white">{fmtBRL(urgentTotal)}</strong> a receber
              </p>
            )}
          </div>
          {allClients.isPending && <div className="h-40 animate-pulse rounded-[10px] bg-white/5" />}
          {allClients.isSuccess && urgentCount === 0 && (
            <p className="flex items-center gap-2 py-3 text-sm font-medium text-[#22e07a]">
              <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
              Ninguém vencendo nem atrasado — todo mundo em dia.
            </p>
          )}
          {allClients.isSuccess && urgentCount > 0 && (
            <div className="grid gap-x-6 gap-y-2 lg:grid-cols-3">
              <UrgencyGroup
                token={token}
                title="⚠️ Atrasados"
                color="#ff4757"
                icon={TriangleAlert}
                clients={overdueList}
                detail={(c) => `${c.daysLate} dia(s) de atraso · venceu ${fmtDateBR(c.dueDate)}`}
                emptyText="Nenhum cliente atrasado."
                onSeeAll={() => go("cobrancas")}
              />
              <UrgencyGroup
                token={token}
                title="⏰ Vence hoje"
                color="#ff8c42"
                icon={AlarmClock}
                clients={dueTodayList}
                detail={(c) => `vence hoje, ${fmtDateBR(c.dueDate)}`}
                emptyText="Ninguém vence hoje."
                onSeeAll={() => go("cobrancas")}
              />
              <UrgencyGroup
                token={token}
                title="⏰ Vence em breve"
                color="#ffc531"
                icon={Clock3}
                clients={dueSoonList}
                detail={(c) => `vence em ${c.daysUntilDue} dia(s) · ${fmtDateBR(c.dueDate)}`}
                emptyText="Ninguém vencendo nos próximos dias."
                onSeeAll={() => go("cobrancas")}
              />
            </div>
          )}
        </section>
      )}

      {d && d.totalClients === 0 && (
        <div className="panel-metal-accent p-6 text-center">
          <p className="font-display text-2xl font-semibold text-white uppercase">
            Nenhum cliente cadastrado ainda
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">
            Cadastre seu primeiro cliente para começar a controlar vencimentos,
            cobranças e pagamentos aqui no painel.
          </p>
          <div className="mx-auto mt-4 max-w-55">
            <PrimaryButton onClick={() => setShowNewClient(true)}>
              Cadastrar primeiro cliente
            </PrimaryButton>
          </div>
        </div>
      )}

      <ChartsSection token={token} />

      <section className="panel-metal p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <SectionTitle>Pagamentos recentes</SectionTitle>
          <button
            type="button"
            onClick={() => go("pagamentos")}
            className="text-sm font-medium text-[#949cf7] hover:underline"
          >
            Ver todos
          </button>
        </div>
        {d && d.recentPayments.length === 0 && (
          <p className="py-4 text-sm text-[var(--dim)]">
            Nenhum pagamento registrado ainda.
          </p>
        )}
        <ul className="divide-y divide-[var(--border)]">
          {d?.recentPayments.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[rgba(34,224,122,0.14)] text-[#22e07a]">
                <Banknote className="h-4.5 w-4.5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-white">{p.clientName}</p>
                <p className="text-xs text-[var(--dim)]">
                  {p.method} · {fmtDateBR(p.paidAt)} · novo venc. {fmtDateBR(p.newDueDate)}
                </p>
              </div>
              <p className="font-semibold text-[#22e07a]">{fmtBRL(p.amountCents)}</p>
            </li>
          ))}
        </ul>
      </section>

      {showNewClient && (
        <ClientFormModal
          token={token}
          plans={plans.data?.plans ?? []}
          onClose={() => setShowNewClient(false)}
        />
      )}
      {showPayment && (
        <PaymentModal
          token={token}
          clients={allClients.data?.clients ?? []}
          onClose={() => setShowPayment(false)}
        />
      )}
      {showPix && <SendPixModal token={token} onClose={() => setShowPix(false)} />}
      {showInstall && <AppInstallModal onClose={() => setShowInstall(false)} />}
    </div>
  );
}

// ===========================================================================
// CLIENTES (+ planos)
// ===========================================================================

const PAGE_SIZE = 10;

export function ClientsPage({ token }: { token: string }) {
  const [tab, setTab] = useState<"clientes" | "planos">("clientes");
  const [search, setSearch] = useState("");
  // Situação visual (4 cores): em_dia 🟢 · aguardando 🟡 · proximo 🟠 ·
  // atrasado 🔴 — derivada de status + tagStatus reais (visualStatusOf).
  const [visualFilter, setVisualFilter] = useState<"todos" | ClientVisualStatus>("todos");
  const [tagFilter, setTagFilter] = useState<
    "todas" | Client["tagStatus"]
  >("todas");
  const [dueFilter, setDueFilter] = useState<
    "todos" | "hoje" | "7d" | "30d" | "vencidos"
  >("todos");
  const [sort, setSort] = useState<"vencimento" | "nome" | "valor">("vencimento");
  const [page, setPage] = useState(1);
  const [showNew, setShowNew] = useState(false);
  const [showPix, setShowPix] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [detail, setDetail] = useState<Client | null>(null);
  const [paying, setPaying] = useState<Client | null>(null);
  const [deleting, setDeleting] = useState<Client | null>(null);

  const queryClient = useQueryClient();
  const plans = usePlans(token);
  // A lista vem SEM filtro de status do servidor: a situação visual de 4
  // cores mistura status da assinatura + tag do perfil, então ela (e os
  // filtros de tag e de vencimento) é aplicada aqui no cliente, sobre a
  // lista real. Busca e ordenação continuam no servidor, como antes.
  const clients = useQuery({
    queryKey: ["clients", token, search, sort],
    queryFn: () => api.listClients({ token, search, status: "todos", sort }),
    // Always reload the list from the server when the page opens, so a
    // client registered on another visit/device can never be hidden by a
    // stale cached list kept alive in the phone's webview.
    staleTime: 0,
    refetchOnMount: "always",
  });
  // Unfiltered total of registered clients. The visible list is filtered
  // by the search box / status select; comparing the two lets the page
  // warn when a filter is hiding registered clients (and offer one tap to
  // show everyone again) instead of silently "losing" a client.
  const clientsTotal = useQuery({
    queryKey: ["clients", token, "total"],
    queryFn: () =>
      api.listClients({ token, search: "", status: "todos", sort: "nome" }),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const totalRegistered = clientsTotal.data?.clients.length;
  const allRegistered = clientsTotal.data?.clients ?? [];
  // Resumo no topo — contagens reais da situação visual de todos os
  // clientes cadastrados (não só dos que o filtro está mostrando).
  const summary = useMemo(() => {
    const counts: Record<ClientVisualStatus, number> = {
      em_dia: 0,
      aguardando: 0,
      proximo: 0,
      atrasado: 0,
    };
    for (const c of allRegistered) counts[visualStatusOf(c)] += 1;
    return counts;
  }, [allRegistered]);
  // Payments drive the PC Gamer transfer button on each client card: the
  // button transfers that client's latest payment that is not in the
  // cofrinho yet (same per-payment rule as the client detail).
  const payments = useQuery({
    queryKey: ["payments", token],
    queryFn: () => api.listPayments({ token, limit: 200 }),
  });

  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteClient({ token, id }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      setDeleting(null);
    },
  });

  const allFetched = clients.data?.clients ?? [];
  const all = allFetched.filter((c) => {
    if (visualFilter !== "todos" && visualStatusOf(c) !== visualFilter) return false;
    if (tagFilter !== "todas" && c.tagStatus !== tagFilter) return false;
    if (dueFilter === "hoje" && !(c.status === "proximo" && c.daysUntilDue === 0)) return false;
    if (dueFilter === "7d" && !(c.status !== "atrasado" && c.daysUntilDue >= 0 && c.daysUntilDue <= 7)) return false;
    if (dueFilter === "30d" && !(c.status !== "atrasado" && c.daysUntilDue >= 0 && c.daysUntilDue <= 30)) return false;
    if (dueFilter === "vencidos" && c.status !== "atrasado") return false;
    return true;
  });
  // Prazo do teste acabando: clientes que fizeram o teste (1h, 3h ou 6h),
  // ainda não pagaram e estão a 2 dias úteis ou menos do limite de
  // 5 dias úteis — depois do limite, sem pagamento, o painel exclui o
  // cliente de teste automaticamente (regra aplicada no servidor).
  const testDeadlineUrgent = allRegistered
    .filter(
      (c) =>
        c.test != null &&
        !c.test.active &&
        c.tagStatus !== "liberada" &&
        c.test.businessDaysRemaining <= 2,
    )
    .sort(
      (a, b) =>
        (a.test?.businessDaysRemaining ?? 0) -
        (b.test?.businessDaysRemaining ?? 0),
    );
  const pageCount = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageItems = all.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const hasFilters =
    search.trim() !== "" ||
    visualFilter !== "todos" ||
    tagFilter !== "todas" ||
    dueFilter !== "todos";
  const clearFilters = () => {
    setSearch("");
    setVisualFilter("todos");
    setTagFilter("todas");
    setDueFilter("todos");
    setPage(1);
  };

  const iconBtn =
    "grid h-10 w-10 shrink-0 place-items-center rounded-[9px] border border-[var(--border)] bg-[rgba(255,255,255,0.02)] text-[var(--dim)] transition hover:border-[#949cf7] hover:text-white";

  // PC Gamer transfer on each client card — on its own row under the
  // view/payment/Comprovante row, next to the edit and delete icons, so
  // every action keeps the same height and comfortable spacing even on a
  // narrow phone card. Transfers that client's latest payment that is
  // not in the cofrinho yet; shows the green "No PC Gamer" state when
  // everything is already transferred.
  const pcGamerCardAction = (c: Client) => {
    if (payments.isPending) {
      return (
        <span className="flex h-10 w-full items-center justify-center gap-2.5 rounded-[9px] bg-[#2c2c55] px-4 text-[12.5px] font-bold whitespace-nowrap text-[var(--dim)]">
          <Gamepad2 className="h-4.5 w-4.5 shrink-0" aria-hidden /> PC Gamer
        </span>
      );
    }
    const myPayments = (payments.data?.payments ?? []).filter(
      (p) => p.clientId === c.id,
    );
    const latestPending = myPayments.find((p) => !p.inPcGamer);
    if (latestPending) {
      return (
        <PcGamerTransferButton
          token={token}
          paymentId={latestPending.id}
          amountCents={latestPending.amountCents}
          clientName={c.name}
          inPcGamer={false}
          size="card"
        />
      );
    }
    const latest = myPayments[0];
    if (latest) {
      return (
        <PcGamerTransferButton
          token={token}
          paymentId={latest.id}
          amountCents={latest.amountCents}
          clientName={c.name}
          inPcGamer
          size="card"
        />
      );
    }
    // No payment registered yet: the money only moves after a payment is
    // confirmed, so this button opens that client's payment form — the
    // confirmation screen then offers the transfer itself.
    return (
      <button
        type="button"
        onClick={() => setPaying(c)}
        aria-label={`Transferir para o PC Gamer — registrar o pagamento de ${c.name} para transferir o valor`}
        title="Registrar o pagamento para transferir o valor ao PC Gamer"
        className="inline-flex h-10 items-center justify-center gap-2.5 rounded-[9px] bg-gradient-to-b from-[#1a7ef5] to-[#0b2a4a] px-4 text-[12.5px] font-bold whitespace-nowrap text-white shadow-[0_0_14px_rgba(0,87,201,0.55)] ring-1 ring-[#7cc7ff]/60 transition hover:brightness-125"
      >
        <Gamepad2 className="h-4.5 w-4.5 shrink-0" aria-hidden /> PC Gamer
      </button>
    );
  };

  const statusChips: {
    id: "todos" | ClientVisualStatus;
    label: string;
    count: number;
    dot?: string;
  }[] = [
    { id: "todos", label: "Todos", count: allRegistered.length },
    { id: "em_dia", label: "Em dia", count: summary.em_dia, dot: VISUAL_STATUS_META.em_dia.dot },
    { id: "aguardando", label: "Aguardando", count: summary.aguardando, dot: VISUAL_STATUS_META.aguardando.dot },
    { id: "proximo", label: "Vence em breve", count: summary.proximo, dot: VISUAL_STATUS_META.proximo.dot },
    { id: "atrasado", label: "Atrasados", count: summary.atrasado, dot: VISUAL_STATUS_META.atrasado.dot },
  ];

  const summaryCards: {
    id: "todos" | ClientVisualStatus;
    label: string;
    count: number;
    icon: ReactNode;
    accent: string;
  }[] = [
    {
      id: "todos",
      label: "Total de clientes",
      count: allRegistered.length,
      icon: <Users className="h-5 w-5" aria-hidden />,
      accent: "text-[#949cf7] bg-[rgba(88,101,242,0.16)] ring-[rgba(88,101,242,0.45)]",
    },
    {
      id: "em_dia",
      label: "Em dia",
      count: summary.em_dia,
      icon: <CheckCircle2 className="h-5 w-5" aria-hidden />,
      accent: "text-[#22e07a] bg-[rgba(34,224,122,0.12)] ring-[rgba(34,224,122,0.4)]",
    },
    {
      id: "aguardando",
      label: "Aguardando pagamento",
      count: summary.aguardando,
      icon: <Clock3 className="h-5 w-5" aria-hidden />,
      accent: "text-[#ffd97a] bg-[rgba(240,178,50,0.12)] ring-[rgba(240,178,50,0.4)]",
    },
    {
      id: "proximo",
      label: "Vencendo em breve",
      count: summary.proximo,
      icon: <CalendarClock className="h-5 w-5" aria-hidden />,
      accent: "text-[#ffa25e] bg-[rgba(255,140,66,0.12)] ring-[rgba(255,140,66,0.4)]",
    },
    {
      id: "atrasado",
      label: "Atrasados",
      count: summary.atrasado,
      icon: <TriangleAlert className="h-5 w-5" aria-hidden />,
      accent: "text-[#ff6b7a] bg-[rgba(242,63,67,0.12)] ring-[rgba(242,63,67,0.4)]",
    },
  ];

  const dueHint = (c: Client): { text: string; cls: string } => {
    if (c.status === "atrasado")
      return { text: `há ${c.daysLate}d`, cls: "text-[#ff6b7a]" };
    if (c.daysUntilDue === 0) return { text: "hoje", cls: "text-[#ffa25e]" };
    if (c.daysUntilDue === 1) return { text: "amanhã", cls: "text-[#ffa25e]" };
    if (c.daysUntilDue <= 7)
      return { text: `em ${c.daysUntilDue}d`, cls: "text-[#ffa25e]" };
    return { text: `em ${c.daysUntilDue}d`, cls: "text-[var(--dim)]" };
  };

  const initials = (name: string) =>
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join("") || "?";

  return (
    <div className="grid gap-4 pb-28 lg:pb-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-[10px] border border-[var(--border)] bg-[#101024] p-1">
          <button
            type="button"
            onClick={() => setTab("clientes")}
            aria-pressed={tab === "clientes"}
            className={`rounded-[8px] px-4 py-1.5 font-semibold transition ${
              tab === "clientes" ? "bg-[#4752c4] text-white" : "text-[var(--dim)] hover:text-white"
            }`}
          >
            Clientes
          </button>
          <button
            type="button"
            onClick={() => setTab("planos")}
            aria-pressed={tab === "planos"}
            className={`rounded-[8px] px-4 py-1.5 font-semibold transition ${
              tab === "planos" ? "bg-[#4752c4] text-white" : "text-[var(--dim)] hover:text-white"
            }`}
          >
            Planos
          </button>
        </div>
        {tab === "clientes" && (
          <div className="ml-auto flex flex-wrap gap-2">
            <PixButton onClick={() => setShowPix(true)} />
            <button
              type="button"
              onClick={() => setShowNew(true)}
              aria-label="Cadastrar novo cliente"
              className="inline-flex items-center gap-2 rounded-[10px] bg-gradient-to-b from-[#5865f2] to-[#4752c4] px-4 py-2.5 font-semibold text-white shadow-[0_0_18px_rgba(88,101,242,0.45)] ring-1 ring-[#949cf7]/50 transition hover:brightness-110"
            >
              <UserPlus className="h-4.5 w-4.5" aria-hidden /> Novo cliente
            </button>
          </div>
        )}
      </div>

      {tab === "planos" ? (
        <PlansSection token={token} />
      ) : (
        <>
          {/* Resumo — indicadores reais; tocar num cartão filtra a lista */}
          <div
            className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5"
            role="group"
            aria-label="Resumo dos clientes — tocar para filtrar por situação"
          >
            {summaryCards.map((s) => {
              const active = visualFilter === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setVisualFilter(s.id);
                    setPage(1);
                  }}
                  aria-pressed={active}
                  aria-label={`${s.label}: ${s.count} — filtrar clientes`}
                  className={`panel-metal flex items-center gap-3 px-3.5 py-3 text-left transition hover:border-[#949cf7]/60 ${
                    active ? "ring-2 ring-[#5865f2]" : ""
                  } ${s.id === "todos" ? "col-span-2 sm:col-span-1" : ""}`}
                >
                  <span
                    className={`grid h-10 w-10 shrink-0 place-items-center rounded-[10px] ring-1 ${s.accent}`}
                    aria-hidden
                  >
                    {s.icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xl leading-6 font-extrabold text-white tabular-nums">
                      {clientsTotal.isPending ? "…" : s.count}
                    </span>
                    <span className="block truncate text-xs font-semibold text-[var(--dim)]">
                      {s.label}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Aviso: prazo de 5 dias úteis do teste acabando */}
          {testDeadlineUrgent.length > 0 && (
            <div
              role="alert"
              className="rounded-[10px] border border-[rgba(242,63,67,0.55)] bg-[rgba(242,63,67,0.12)] px-4 py-3"
            >
              <p className="flex items-center gap-2 text-sm font-extrabold text-[#ff8a94]">
                <TriangleAlert className="h-5 w-5 shrink-0" aria-hidden />
                Prazo do teste acabando —{" "}
                {testDeadlineUrgent.length === 1
                  ? "1 cliente pode ser excluído"
                  : `${testDeadlineUrgent.length} clientes podem ser excluídos`}
              </p>
              <ul className="mt-1.5 grid gap-1 text-sm text-[#ffd7db]">
                {testDeadlineUrgent.map((c) => (
                  <li key={c.id}>
                    <strong className="text-white">{c.name}</strong> — teste
                    encerrado sem pagamento; prazo até{" "}
                    {c.test ? fmtDateBR(c.test.deadlineDate) : ""} (
                    {c.test?.businessDaysRemaining === 1
                      ? "falta 1 dia útil"
                      : `faltam ${c.test?.businessDaysRemaining ?? 0} dias úteis`}
                    ). Sem pagamento até lá, o painel exclui este cliente de
                    teste automaticamente.
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Busca + filtros compactos */}
          <div className="panel-metal grid gap-2.5 p-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4.5 w-4.5 -translate-y-1/2 text-[var(--dim)]" aria-hidden />
                <input
                  aria-label="Buscar cliente por nome ou WhatsApp"
                  {...FIELDS.listClients.search}
                  className="input-dark pr-10 pl-10"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Buscar por nome, WhatsApp ou plano…"
                />
                {search.trim() !== "" && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setPage(1);
                    }}
                    aria-label="Limpar busca"
                    className="absolute top-1/2 right-2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-[var(--dim)] transition hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  void clients.refetch();
                  void clientsTotal.refetch();
                }}
                aria-label="Atualizar lista de clientes"
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-[8px] border border-[var(--border)] px-3 py-2 font-semibold text-white transition hover:bg-white/5"
              >
                <RefreshCw
                  className={`h-4.5 w-4.5 ${clients.isFetching || clientsTotal.isFetching ? "animate-spin" : ""}`}
                  aria-hidden
                />
                Atualizar
              </button>
            </div>

            {/* Filtro por situação — chips com a cor de cada status */}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por situação do cliente">
              {statusChips.map((chip) => {
                const active = visualFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => {
                      setVisualFilter(chip.id);
                      setPage(1);
                    }}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-bold whitespace-nowrap transition ${
                      active
                        ? "bg-[#4752c4] text-white shadow-[0_0_12px_rgba(88,101,242,0.45)]"
                        : "border border-[var(--border)] text-[var(--dim)] hover:border-[#949cf7]/60 hover:text-white"
                    }`}
                  >
                    {chip.dot && (
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ background: chip.dot, boxShadow: `0 0 6px ${chip.dot}` }}
                        aria-hidden
                      />
                    )}
                    {chip.label}
                    <span className={`tabular-nums ${active ? "text-white/85" : "text-[#949cf7]"}`}>
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
              <select
                aria-label="Filtrar pela tag do perfil"
                className="input-dark"
                value={tagFilter}
                onChange={(e) => {
                  setTagFilter(e.target.value as typeof tagFilter);
                  setPage(1);
                }}
              >
                <option value="todas">Todas as tags</option>
                <option value="aguardando_pagamento">⏳ Aguardando pagamento</option>
                <option value="liberada">✅ Tag liberada</option>
              </select>
              <select
                aria-label="Filtrar por vencimento"
                className="input-dark"
                value={dueFilter}
                onChange={(e) => {
                  setDueFilter(e.target.value as typeof dueFilter);
                  setPage(1);
                }}
              >
                <option value="todos">Todos os vencimentos</option>
                <option value="hoje">Vence hoje</option>
                <option value="7d">Próximos 7 dias</option>
                <option value="30d">Próximos 30 dias</option>
                <option value="vencidos">Vencidos</option>
              </select>
              <select
                aria-label="Ordenar clientes"
                className="input-dark"
                value={sort}
                onChange={(e) => setSort(e.target.value as typeof sort)}
              >
                <option value="vencimento">Vencimento</option>
                <option value="nome">Nome (A–Z)</option>
                <option value="valor">Maior valor</option>
              </select>
            </div>
          </div>

          {hasFilters &&
            totalRegistered !== undefined &&
            clients.isSuccess &&
            all.length < totalRegistered && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-2 rounded-[10px] border border-[rgba(240,178,50,0.45)] bg-[rgba(240,178,50,0.08)] px-4 py-3 text-sm text-[#ffd97a]"
              >
                <p className="min-w-0 flex-1">
                  A busca ou o filtro está escondendo clientes: você está vendo{" "}
                  {all.length} de {totalRegistered}{" "}
                  {totalRegistered === 1 ? "cliente cadastrado" : "clientes cadastrados"}.
                </p>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="shrink-0 rounded-[8px] bg-[#f0b232] px-3 py-1.5 font-bold text-[#101024] transition hover:brightness-110"
                >
                  Ver todos os clientes
                </button>
              </div>
            )}

          {clients.isPending && <div className="panel-metal h-64 animate-pulse" />}
          {clients.isError && (
            <p role="alert" className="rounded-[10px] bg-[rgba(255,71,87,0.12)] px-4 py-3 text-sm text-[#ff8a94]">
              Não foi possível carregar os clientes.{" "}
              <button type="button" className="underline" onClick={() => void clients.refetch()}>
                Tentar novamente
              </button>
            </p>
          )}
          {clients.isSuccess && all.length === 0 && (
            <div className="panel-metal p-8 text-center">
              <p className="font-display text-2xl font-semibold text-white uppercase">
                Nenhum cliente encontrado
              </p>
              <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">
                {hasFilters
                  ? "Ajuste a busca ou os filtros para ver outros clientes."
                  : "Cadastre o primeiro cliente para começar a controlar as assinaturas."}
              </p>
              {hasFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-4 rounded-[8px] bg-[#4752c4] px-4 py-2 font-bold text-white transition hover:brightness-110"
                >
                  Ver todos os clientes
                </button>
              )}
            </div>
          )}

          {all.length > 0 && (
            <>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Lista de clientes">
                {pageItems.map((c) => {
                  const hint = dueHint(c);
                  return (
                    <li
                      key={c.id}
                      className="panel-metal flex flex-col gap-3 p-3.5 transition hover:border-[rgba(88,101,242,0.55)] hover:shadow-[0_6px_20px_rgba(0,0,0,0.35)]"
                    >
                      {/* Cabeçalho do cartão: avatar, nome, WhatsApp e situação */}
                      <div className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => setDetail(c)}
                          aria-label={`Ver detalhes de ${c.name}`}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <span
                            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#5865f2] to-[#7b3ff2] text-sm font-extrabold text-white ring-2 ring-[rgba(88,101,242,0.35)]"
                            aria-hidden
                          >
                            {initials(c.name)}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[15px] leading-5 font-bold text-white">
                              {c.name}
                            </span>
                            <span className="mt-0.5 flex items-center gap-1 text-xs text-[var(--dim)]">
                              <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden />
                              {c.whatsapp}
                            </span>
                          </span>
                        </button>
                        <VisualStatusBadge client={c} />
                      </div>

                      {/* Plano · Valor · Vencimento */}
                      <div className="grid grid-cols-3 gap-2 rounded-[10px] bg-[#101024] px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-[10.5px] font-bold tracking-wide text-[var(--dim)] uppercase">Plano</p>
                          <p className="mt-0.5 truncate text-[13px] font-bold text-white uppercase" title={c.planName || undefined}>
                            {c.planName || "—"}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10.5px] font-bold tracking-wide text-[var(--dim)] uppercase">Valor</p>
                          <p className="mt-0.5 truncate text-[13px] font-extrabold text-[#22e07a]">
                            {fmtBRL(c.amountCents)}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10.5px] font-bold tracking-wide text-[var(--dim)] uppercase">Vencimento</p>
                          <p className="mt-0.5 truncate text-[13px] font-bold text-white">
                            {fmtDateBR(c.dueDate)}{" "}
                            <span className={`text-[11px] font-bold ${hint.cls}`}>{hint.text}</span>
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <ClientTagBadge client={c} />
                        <ClientTestBadge client={c} />
                      </div>
                      {c.previousAmountCents != null && (
                        <p className="text-xs font-medium text-[#ffc531]">
                          Reajuste: era {fmtBRL(c.previousAmountCents)} — aviso ativo nas mensagens
                        </p>
                      )}

                      {/* Ações: cobrança no WhatsApp + botões em duas fileiras
                          uniformes (todas com 40px de altura e 10px de espaço).
                          Fileira 1: ver, pagamento e Comprovante — o Comprovante
                          fica na MESMA linha, ocupando o espaço que sobra, sem
                          cair para baixo nem espremer os ícones. Fileira 2:
                          PC Gamer (largo, à esquerda) + editar + excluir. */}
                      <div className="mt-auto grid gap-2.5 border-t border-[var(--border)] pt-3">
                        <WhatsAppActions token={token} client={c} compact rowOnMobile />
                        <div className="flex items-center gap-2.5">
                          <button type="button" className={iconBtn} aria-label={`Detalhes de ${c.name}`} title={`Detalhes de ${c.name}`} onClick={() => setDetail(c)}>
                            <Eye className="h-4.5 w-4.5" aria-hidden />
                          </button>
                          <button type="button" className={iconBtn} aria-label={`Registrar pagamento de ${c.name}`} title={`Registrar pagamento de ${c.name}`} onClick={() => setPaying(c)}>
                            <Banknote className="h-4.5 w-4.5" aria-hidden />
                          </button>
                          <div className="min-w-0 flex-1 [&>button]:w-full">
                            <ComprovanteButton token={token} client={c} />
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <div className="min-w-0 flex-1 [&>p]:w-full [&>p]:justify-center [&>span]:w-full [&_button]:w-full">
                            {pcGamerCardAction(c)}
                          </div>
                          <button type="button" className={iconBtn} aria-label={`Editar ${c.name}`} title={`Editar ${c.name}`} onClick={() => setEditing(c)}>
                            <Pencil className="h-4.5 w-4.5" aria-hidden />
                          </button>
                          <button type="button" className={`${iconBtn} hover:border-[#f23f43]/70 hover:text-[#ff6b7a]`} aria-label={`Excluir ${c.name}`} title={`Excluir ${c.name}`} onClick={() => setDeleting(c)}>
                            <Trash2 className="h-4.5 w-4.5" aria-hidden />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="panel-metal flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-[var(--dim)]">
                <p>
                  Mostrando {(safePage - 1) * PAGE_SIZE + 1} a{" "}
                  {Math.min(safePage * PAGE_SIZE, all.length)} de {all.length} clientes
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Página anterior"
                    disabled={safePage <= 1}
                    onClick={() => setPage(safePage - 1)}
                    className="rounded-[8px] border border-[var(--border)] px-2.5 py-1.5 text-white disabled:opacity-40"
                  >
                    «
                  </button>
                  {Array.from({ length: pageCount }).map((_, i) => (
                    <button
                      key={i}
                      type="button"
                      aria-label={`Página ${i + 1}`}
                      aria-current={safePage === i + 1 ? "page" : undefined}
                      onClick={() => setPage(i + 1)}
                      className={`rounded-[8px] px-3 py-1.5 font-semibold ${
                        safePage === i + 1
                          ? "bg-[#4752c4] text-white"
                          : "border border-[var(--border)] text-white"
                      }`}
                    >
                      {i + 1}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-label="Próxima página"
                    disabled={safePage >= pageCount}
                    onClick={() => setPage(safePage + 1)}
                    className="rounded-[8px] border border-[var(--border)] px-2.5 py-1.5 text-white disabled:opacity-40"
                  >
                    »
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {showNew && (
        <ClientFormModal token={token} plans={plans.data?.plans ?? []} onClose={() => setShowNew(false)} />
      )}
      {showPix && <SendPixModal token={token} onClose={() => setShowPix(false)} />}
      {editing && (
        <ClientFormModal token={token} plans={plans.data?.plans ?? []} client={editing} onClose={() => setEditing(null)} />
      )}
      {paying && (
        <PaymentModal token={token} client={paying} onClose={() => setPaying(null)} />
      )}
      {detail && (
        <ClientDetailModal
          token={token}
          client={detail}
          onClose={() => setDetail(null)}
          onEdit={() => {
            setEditing(detail);
            setDetail(null);
          }}
          onPay={() => {
            setPaying(detail);
            setDetail(null);
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Excluir cliente"
          message={`Excluir ${deleting.name}? Os pagamentos e cobranças já registrados continuam nos relatórios, mas o cadastro sai da lista de clientes.`}
          confirmLabel="Excluir cliente"
          onCancel={() => setDeleting(null)}
          onConfirm={() => del.mutate(deleting.id)}
        />
      )}
    </div>
  );
}

function ClientDetailModal({
  token,
  client,
  onClose,
  onEdit,
  onPay,
}: {
  token: string;
  client: Client;
  onClose: () => void;
  onEdit: () => void;
  onPay: () => void;
}) {
  const [showPix, setShowPix] = useState(false);
  const [receiptPaymentId, setReceiptPaymentId] = useState<number | null>(null);
  const [dateTarget, setDateTarget] = useState<PaymentDateTarget | null>(null);
  const payments = useQuery({
    queryKey: ["payments", token],
    queryFn: () => api.listPayments({ token, limit: 200 }),
  });
  const reminders = useQuery({
    queryKey: ["reminders", token],
    queryFn: () => api.listReminders({ token, limit: 200 }),
  });
  const pcGamer = useQuery({
    queryKey: ["pcgamer", token],
    queryFn: () => api.getPcGamer({ token }),
  });
  // Versão viva do cliente (a prop é um retrato do momento em que o modal
  // abriu): o teste liberado/encerrado aqui dentro aparece na hora, sem
  // precisar fechar e reabrir os Detalhes.
  const allClients = useAllClients(token);
  const liveClient =
    allClients.data?.clients.find((c) => c.id === client.id) ?? client;
  const myPayments = (payments.data?.payments ?? []).filter((p) => p.clientId === client.id);
  const myReminders = (reminders.data?.reminders ?? []).filter((r) => r.clientId === client.id);
  const transferredFromClient = myPayments
    .filter((p) => p.inPcGamer)
    .reduce((sum, p) => sum + p.amountCents, 0);
  const pendingTransfers = myPayments.filter((p) => !p.inPcGamer);
  const latestPending = pendingTransfers[0];

  const row = (label: string, value: string) => (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className="text-sm text-[var(--dim)]">{label}</span>
      <span className="text-right font-medium text-white">{value}</span>
    </div>
  );

  return (
    <Modal title={client.name} onClose={onClose} wide>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <div className="divide-y divide-[var(--border)]">
            {row("WhatsApp", client.whatsapp)}
            {row("Plano", client.planName || "—")}
            {row("Valor", fmtBRL(client.amountCents))}
            {client.previousAmountCents != null &&
              row(
                "Reajuste",
                `De ${fmtBRL(client.previousAmountCents)} para ${fmtBRL(client.amountCents)} — aviso nas mensagens`,
              )}
            {row("Contratação", fmtDateBR(client.startDate))}
            {row("Vencimento", fmtDateBR(client.dueDate))}
            {row("Período", periodLabel(client.periodDays))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className="text-sm text-[var(--dim)]">Status</span>
            <StatusBadge client={client} />
            {client.status === "atrasado" && (
              <span className="text-sm text-[#ff8a94]">{client.daysLate} dia(s) de atraso</span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-sm text-[var(--dim)]">Tag do perfil</span>
            <ClientTagBadge client={client} />
          </div>
          <p className="mt-1.5 text-xs text-[var(--dim)]">
            {client.tagStatus === "liberada"
              ? "Tag liberada: o pagamento deste cliente já foi confirmado, então a tag vale no perfil dele(a)."
              : "Tag ainda não liberada: ela entrou no perfil no cadastro como Aguardando pagamento e só é liberada quando o pagamento for confirmado."}
          </p>
          <ClientTestControls token={token} client={liveClient} />
          {client.notes && (
            <p className="mt-3 rounded-[10px] bg-[rgba(88,101,242,0.08)] px-3 py-2 text-sm text-[#e9e9f6]">
              {client.notes}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <WhatsAppActions token={token} client={client} />
            <PixButton onClick={() => setShowPix(true)} />
            <ComprovanteButton token={token} client={client} size="large" />
            <button
              type="button"
              onClick={onPay}
              className="inline-flex items-center gap-2 rounded-[10px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] px-3.5 py-2 text-sm font-semibold text-white transition hover:brightness-110"
            >
              <Banknote className="h-4 w-4" aria-hidden /> Registrar pagamento
            </button>
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-2 rounded-[10px] border border-[var(--border)] px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-white/5"
            >
              <Pencil className="h-4 w-4" aria-hidden /> Editar
            </button>
          </div>

          {/* PC Gamer — a função de transferir mora dentro do cliente */}
          <div className="mt-4 rounded-[10px] border-2 border-[#0057c9] bg-[rgba(0,87,201,0.14)] px-4 py-3.5">
            <p className="flex items-center gap-2 text-base font-bold text-white">
              <Gamepad2 className="h-5.5 w-5.5 text-[#7cc7ff]" aria-hidden />
              PC Gamer — transferir o dinheiro
            </p>
            <p className="mt-1 text-sm text-[#bfe6ff]">
              Deste cliente,{" "}
              <strong className="text-white">{fmtBRL(transferredFromClient)}</strong>{" "}
              já foram para o PC Gamer
              {pcGamer.data && (
                <>
                  {" "}· total no cofrinho:{" "}
                  <strong className="text-white">{fmtBRL(pcGamer.data.totalCents)}</strong>
                </>
              )}
              .
            </p>
            {latestPending ? (
              <>
                <p className="mt-2 text-sm font-semibold text-white">
                  ⚠️ Pagamento de {fmtBRL(latestPending.amountCents)} de{" "}
                  {fmtDateBR(latestPending.paidAt)} ainda não foi transferido:
                </p>
                <div className="mt-2">
                  <PcGamerTransferButton
                    token={token}
                    paymentId={latestPending.id}
                    amountCents={latestPending.amountCents}
                    clientName={client.name}
                    inPcGamer={false}
                    size="large"
                  />
                </div>
                {pendingTransfers.length > 1 && (
                  <p className="mt-2 text-xs text-[#bfe6ff]">
                    Tem mais {pendingTransfers.length - 1} pagamento(s) sem
                    transferir — use o botão de cada um na lista de pagamentos
                    ao lado.
                  </p>
                )}
              </>
            ) : myPayments.length > 0 ? (
              <p className="mt-2 text-sm font-medium text-[#7be495]">
                ✓ Todos os pagamentos deste cliente já estão no PC Gamer.
              </p>
            ) : (
              <p className="mt-2 text-sm text-[#bfe6ff]">
                Quando este cliente pagar, o botão de transferir o valor para o
                PC Gamer aparece aqui e na lista de pagamentos.
              </p>
            )}
          </div>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold tracking-wide text-[#e9e9f6] uppercase">
            Pagamentos do cliente
          </h3>
          {myPayments.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">Nenhum pagamento registrado.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {myPayments.slice(0, 6).map((p) => (
                <li key={p.id} className="py-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[#e9e9f6]">
                      {fmtDateBR(p.paidAt)} · {p.method}
                    </span>
                    <span className="font-semibold text-[#22e07a]">{fmtBRL(p.amountCents)}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-start gap-2">
                    <PcGamerTransferButton
                      token={token}
                      paymentId={p.id}
                      amountCents={p.amountCents}
                      clientName={client.name}
                      inPcGamer={p.inPcGamer}
                    />
                    <ReceiptViewButton
                      paymentId={p.id}
                      clientName={client.name}
                      receiptNumber={p.receiptNumber}
                      onOpen={setReceiptPaymentId}
                    />
                    <EditPaymentDateButton
                      target={{
                        paymentId: p.id,
                        clientName: client.name,
                        amountCents: p.amountCents,
                        paidAt: p.paidAt,
                      }}
                      onOpen={setDateTarget}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mt-5 mb-2 text-sm font-semibold tracking-wide text-[#e9e9f6] uppercase">
            Cobranças enviadas
          </h3>
          {myReminders.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">Nenhuma cobrança enviada.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {myReminders.slice(0, 6).map((r) => (
                <li key={r.id} className="py-2 text-sm">
                  <span className="text-[#e9e9f6]">
                    {new Date(r.sentAt).toLocaleDateString("pt-BR")} ·{" "}
                    {KIND_LABEL[r.kind] ?? r.kind}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {showPix && (
        <SendPixModal token={token} client={client} onClose={() => setShowPix(false)} />
      )}
      {receiptPaymentId !== null && (
        <ReceiptModal
          token={token}
          paymentId={receiptPaymentId}
          onClose={() => setReceiptPaymentId(null)}
        />
      )}
      {dateTarget && (
        <EditPaymentDateModal
          token={token}
          target={dateTarget}
          onClose={() => setDateTarget(null)}
        />
      )}
    </Modal>
  );
}

// ===========================================================================
// PLANOS
// ===========================================================================

function PlansSection({ token }: { token: string }) {
  const plans = usePlans(token);
  const queryClient = useQueryClient();
  const [showNew, setShowNew] = useState(false);
  const [editing, setEditing] = useState<Plan | null>(null);
  const [deleting, setDeleting] = useState<Plan | null>(null);

  const del = useMutation({
    mutationFn: async (id: number) => await api.deletePlan({ token, id }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      setDeleting(null);
    },
  });
  const toggle = useMutation({
    mutationFn: async (p: Plan) =>
      await api.updatePlan({
        token,
        id: p.id,
        name: p.name,
        priceCents: p.priceCents,
        periodDays: p.periodDays,
        active: !p.active,
      }),
    onSuccess: () => void queryClient.invalidateQueries(),
  });

  const list = plans.data?.plans ?? [];

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-[var(--dim)]">
          Planos usados para preencher valor e período ao cadastrar um cliente.
        </p>
        <button
          type="button"
          onClick={() => setShowNew(true)}
          className="inline-flex shrink-0 items-center gap-2 rounded-[10px] bg-gradient-to-b from-[#5865f2] to-[#4752c4] px-4 py-2.5 font-semibold text-white transition hover:brightness-110"
        >
          <Plus className="h-4.5 w-4.5" aria-hidden /> Novo plano
        </button>
      </div>

      {plans.isPending && <div className="panel-metal h-40 animate-pulse" />}
      {list.length === 0 && plans.isSuccess && (
        <div className="panel-metal p-8 text-center">
          <p className="font-display text-2xl font-semibold text-white uppercase">Nenhum plano cadastrado</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">
            Crie planos como STARPLAY, SUPER MAX ou PREMIUM com valor e período
            para agilizar o cadastro de clientes.
          </p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((p) => (
          <div key={p.id} className="panel-metal p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="font-display text-[22px] font-semibold tracking-wide text-white uppercase">{p.name}</p>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                  p.active
                    ? "bg-[rgba(34,224,122,0.14)] text-[#22e07a]"
                    : "bg-white/10 text-[var(--dim)]"
                }`}
              >
                {p.active ? "Ativo" : "Inativo"}
              </span>
            </div>
            <p className="mt-1 text-2xl font-bold text-white">{fmtBRL(p.priceCents)}</p>
            <p className="text-sm text-[var(--dim)]">{periodLabel(p.periodDays)}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setEditing(p)}
                className="inline-flex items-center gap-1.5 rounded-[9px] border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-white transition hover:bg-white/5"
              >
                <Pencil className="h-4 w-4" aria-hidden /> Editar
              </button>
              <button
                type="button"
                onClick={() => toggle.mutate(p)}
                className="rounded-[9px] border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-white transition hover:bg-white/5"
              >
                {p.active ? "Desativar" : "Ativar"}
              </button>
              <button
                type="button"
                onClick={() => setDeleting(p)}
                aria-label={`Excluir plano ${p.name}`}
                className="grid h-8.5 w-9 place-items-center rounded-[9px] border border-[var(--border)] text-[var(--dim)] transition hover:border-[#ff4757] hover:text-[#ff6b7a]"
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>
        ))}
      </div>

      {showNew && <PlanFormModal token={token} onClose={() => setShowNew(false)} />}
      {editing && <PlanFormModal token={token} plan={editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog
          title="Excluir plano"
          message={`Excluir o plano ${deleting.name}? Clientes já cadastrados com esse plano mantêm os dados salvos no cadastro deles.`}
          confirmLabel="Excluir plano"
          onCancel={() => setDeleting(null)}
          onConfirm={() => del.mutate(deleting.id)}
        />
      )}
    </div>
  );
}

function PlanFormModal({
  token,
  plan,
  onClose,
}: {
  token: string;
  plan?: Plan;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(plan?.name ?? "");
  const [price, setPrice] = useState(plan ? centsToInput(plan.priceCents) : "");
  const [period, setPeriod] = useState(String(plan?.periodDays ?? 30));
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async (payload: { priceCents: number; periodDays: number }) =>
      plan
        ? await api.updatePlan({
            token,
            id: plan.id,
            name: name.trim(),
            priceCents: payload.priceCents,
            periodDays: payload.periodDays,
            active: plan.active,
          })
        : await api.createPlan({
            token,
            name: name.trim(),
            priceCents: payload.priceCents,
            periodDays: payload.periodDays,
          }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Erro ao salvar o plano."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Informe o nome do plano.");
      return;
    }
    const priceCents = parseMoneyBR(price);
    if (priceCents === null) {
      setError("Informe o valor do plano (ex.: 35,00).");
      return;
    }
    const periodDays = Number(period);
    if (!Number.isInteger(periodDays) || periodDays < 1) {
      setError("Informe o período em dias.");
      return;
    }
    save.mutate({ priceCents, periodDays });
  };

  const labelCls = "mb-1.5 block text-sm font-medium text-[var(--dim)]";

  return (
    <Modal title={plan ? "Editar plano" : "Novo plano"} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <div>
          <label htmlFor="pl-name" className={labelCls}>Nome do plano</label>
          <input
            id="pl-name"
            {...FIELDS.createPlan.name}
            className="input-dark"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex.: STARPLAY"
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="pl-price" className={labelCls}>Valor (R$)</label>
            <input
              id="pl-price"
              className="input-dark"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="35,00"
              inputMode="decimal"
            />
          </div>
          <div>
            <label htmlFor="pl-period" className={labelCls}>Período</label>
            <select
              id="pl-period"
              className="input-dark"
              value={["30", "90", "180", "365"].includes(period) ? period : "custom"}
              onChange={(e) => {
                if (e.target.value !== "custom") setPeriod(e.target.value);
                else setPeriod("30");
              }}
            >
              <option value="30">Mensal (30 dias)</option>
              <option value="90">Trimestral (90 dias)</option>
              <option value="180">Semestral (180 dias)</option>
              <option value="365">Anual (365 dias)</option>
              <option value="custom">Personalizado…</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="pl-days" className={labelCls}>Período em dias</label>
          <input
            id="pl-days"
            {...FIELDS.createPlan.periodDays}
            className="input-dark"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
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
                {save.isPending ? "Salvando…" : plan ? "Salvar alterações" : "Criar plano"}
              </PrimaryButton>
            </div>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ===========================================================================
// COBRANÇAS
// ===========================================================================

export function ChargesPage({ token }: { token: string }) {
  const [filter, setFilter] = useState<"todos" | "vence_hoje" | Client["status"]>("todos");
  const [search, setSearch] = useState("");
  const [paying, setPaying] = useState<Client | null>(null);
  const [showPix, setShowPix] = useState(false);
  const clients = useAllClients(token);

  const ordered = useMemo(() => {
    const list = [...(clients.data?.clients ?? [])];
    const rank = (c: Client) =>
      c.status === "atrasado" ? 0 : c.status === "proximo" ? 1 : 2;
    list.sort((a, b) => {
      const r = rank(a) - rank(b);
      if (r !== 0) return r;
      if (a.status === "atrasado") return b.daysLate - a.daysLate;
      return a.dueDate.localeCompare(b.dueDate);
    });
    return list;
  }, [clients.data]);

  const q = search.trim().toLowerCase();
  const matchesFilter = (c: Client) => {
    if (filter === "todos") return true;
    // "Vence hoje" and "Em breve" split the "proximo" status in two, so
    // each chip shows exactly its own clients.
    if (filter === "vence_hoje")
      return c.status === "proximo" && c.daysUntilDue === 0;
    if (filter === "proximo")
      return c.status === "proximo" && c.daysUntilDue > 0;
    return c.status === filter;
  };
  const visible = ordered.filter((c) => {
    if (!matchesFilter(c)) return false;
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.whatsapp.replace(/\D/g, "").includes(q.replace(/\D/g, ""))
    );
  });

  const counts = {
    atrasado: ordered.filter((c) => c.status === "atrasado").length,
    hoje: ordered.filter((c) => c.status === "proximo" && c.daysUntilDue === 0).length,
    proximo: ordered.filter((c) => c.status === "proximo" && c.daysUntilDue > 0).length,
    em_dia: ordered.filter((c) => c.status === "em_dia").length,
  };
  const pendingTotal = ordered
    .filter((c) => c.status !== "em_dia")
    .reduce((s, c) => s + c.amountCents, 0);

  const chip = (key: typeof filter, label: string, color: string) => (
    <button
      key={key}
      type="button"
      onClick={() => setFilter(key)}
      aria-pressed={filter === key}
      className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
        filter === key ? "text-[#15152f]" : "border border-[var(--border)] text-white hover:bg-white/5"
      }`}
      style={filter === key ? { background: color } : undefined}
    >
      {label}
    </button>
  );

  return (
    <div className="grid gap-5">
      <div className="panel-metal flex flex-wrap items-center gap-x-8 gap-y-2 p-4">
        <p className="text-sm text-[var(--dim)]">
          ⚠️ Atrasados: <strong className="text-[#ff6b7a]">{counts.atrasado}</strong>
        </p>
        <p className="text-sm text-[var(--dim)]">
          ⏰ Vence hoje: <strong className="text-[#ff8c42]">{counts.hoje}</strong>
        </p>
        <p className="text-sm text-[var(--dim)]">
          ⏰ Vencendo em breve: <strong className="text-[#ffc531]">{counts.proximo}</strong>
        </p>
        <p className="text-sm text-[var(--dim)]">
          ✅ Em dia: <strong className="text-[#22e07a]">{counts.em_dia}</strong>
        </p>
        <p className="text-sm text-[var(--dim)] sm:ml-auto">
          Total a cobrar: <strong className="text-white">{fmtBRL(pendingTotal)}</strong>
        </p>
        <PixButton onClick={() => setShowPix(true)} className="w-full justify-center sm:w-auto" />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-2">
          {chip("todos", "Todos", "#949cf7")}
          {chip("atrasado", "⚠️ Atrasados", "#ff4757")}
          {chip("vence_hoje", "⏰ Vence Hoje", "#ff8c42")}
          {chip("proximo", "⏰ Em Breve", "#ffc531")}
          {chip("em_dia", "✅ Em Dia", "#22e07a")}
        </div>
        <div className="relative sm:ml-auto sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4.5 w-4.5 -translate-y-1/2 text-[var(--dim)]" aria-hidden />
          <input
            aria-label="Buscar cliente na cobrança"
            className="input-dark pl-10"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome ou WhatsApp…"
          />
        </div>
      </div>

      {clients.isPending && <div className="panel-metal h-64 animate-pulse" />}
      {clients.isSuccess && visible.length === 0 && (
        <div className="panel-metal p-8 text-center">
          <p className="font-display text-2xl font-semibold text-white uppercase">
            Ninguém nesta lista
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">
            {ordered.length === 0
              ? "Cadastre clientes para acompanhar as cobranças aqui."
              : "Nenhum cliente corresponde ao filtro e à busca atuais."}
          </p>
        </div>
      )}

      {(() => {
        const clientCard = (c: Client) => (
          <li key={c.id} className="panel-metal flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-white">{c.name}</p>
                <StatusBadge client={c} />
                <ClientTagBadge client={c} />
                <ClientTestBadge client={c} />
              </div>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                {c.planName || "Assinatura"} · {fmtBRL(c.amountCents)} · vence {fmtDateBR(c.dueDate)}
                {c.previousAmountCents != null && (
                  <span className="text-[#ffc531]"> · reajuste de {fmtBRL(c.previousAmountCents)}</span>
                )}
                {c.status === "atrasado" && (
                  <span className="text-[#ff8a94]"> · {c.daysLate} dia(s) de atraso</span>
                )}
                {c.status === "proximo" && c.daysUntilDue > 0 && (
                  <span className="text-[#ffc531]"> · vence em {c.daysUntilDue} dia(s)</span>
                )}
                {c.status === "proximo" && c.daysUntilDue === 0 && (
                  <span className="font-semibold text-[#ff8c42]"> · vence hoje</span>
                )}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <WhatsAppActions token={token} client={c} />
              <button
                type="button"
                onClick={() => setPaying(c)}
                className="inline-flex items-center gap-1.5 rounded-[10px] border border-[rgba(34,224,122,0.5)] px-3.5 py-2 text-sm font-semibold text-[#22e07a] transition hover:bg-[rgba(34,224,122,0.12)]"
              >
                <Banknote className="h-4 w-4" aria-hidden /> Pagamento
              </button>
            </div>
          </li>
        );

        // In the "Todos" view (no search), the list is grouped by urgency
        // — Atrasados, Vence hoje, Vence em breve, Em dia — each group with
        // its count and the total to collect, so who needs a charge is
        // visible at a glance. Filtered/searched views stay a flat list.
        const grouped = filter === "todos" && !q;
        if (!grouped) {
          return <ul className="grid gap-3">{visible.map(clientCard)}</ul>;
        }
        const buckets = [
          {
            key: "atrasados",
            title: "⚠️ Atrasados",
            color: "#ff4757",
            items: visible.filter((c) => c.status === "atrasado"),
          },
          {
            key: "hoje",
            title: "⏰ Vence hoje",
            color: "#ff8c42",
            items: visible.filter(
              (c) => c.status === "proximo" && c.daysUntilDue === 0,
            ),
          },
          {
            key: "breve",
            title: "⏰ Vence em breve",
            color: "#ffc531",
            items: visible.filter(
              (c) => c.status === "proximo" && c.daysUntilDue > 0,
            ),
          },
          {
            key: "emdia",
            title: "✅ Em dia",
            color: "#22e07a",
            items: visible.filter((c) => c.status === "em_dia"),
          },
        ];
        return (
          <div className="grid gap-7">
            {buckets
              .filter((b) => b.items.length > 0)
              .map((b) => (
                <section key={b.key} aria-label={b.title}>
                  <div className="mb-2 flex items-center gap-2 px-1">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: b.color }}
                      aria-hidden
                    />
                    <h3
                      className="font-display text-lg font-semibold tracking-wide uppercase"
                      style={{ color: b.color }}
                    >
                      {b.title}
                    </h3>
                    <span
                      className="rounded-full px-2 py-0.5 text-xs font-bold"
                      style={{ background: `${b.color}22`, color: b.color }}
                    >
                      {b.items.length}
                    </span>
                    <span className="ml-auto text-sm font-semibold whitespace-nowrap text-white">
                      {fmtBRL(b.items.reduce((s, c) => s + c.amountCents, 0))}
                    </span>
                  </div>
                  <ul className="grid gap-3">{b.items.map(clientCard)}</ul>
                </section>
              ))}
          </div>
        );
      })()}

      {paying && <PaymentModal token={token} client={paying} onClose={() => setPaying(null)} />}
      {showPix && <SendPixModal token={token} onClose={() => setShowPix(false)} />}
    </div>
  );
}
