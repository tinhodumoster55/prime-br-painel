import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
Ban,
Banknote,
BarChart3,
BellRing,
Building2,
Check,
Clock3,
Copy,
Eye,
EyeOff,
Gamepad2,
Headset,
KeyRound,
Mail,
MessageSquareText,
PiggyBank,
QrCode,
RefreshCw,
RotateCcw,
Save,
ScrollText,
Search,
ShieldAlert,
ShieldCheck,
Smartphone,
Trash2,
Wallet,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { AppInstallSection } from "./app-install";
import { ChartsSection } from "./charts";
import {
ClientTagBadge,
ConfirmDialog,
EditPaymentDateButton,
EditPaymentDateModal,
FieldError,
PaymentModal,
PrimaryButton,
ReceiptModal,
ReceiptViewButton,
StatusBadge,
WhatsAppActions,
WhatsAppIcon,
type PaymentDateTarget,
} from "./components";
import {
KIND_LABEL,
fmtBRL,
fmtDateBR,
parseMoneyBR,
type Page,
type Payment,
type VoiceLog,
} from "./lib";

const FIELDS = actionFields<typeof Actions>();

function SectionTitle({ children }: { children: string }) {
  return (
    <h2 className="font-display text-[22px] font-semibold tracking-wide text-white uppercase">
      {children}
    </h2>
  );
}

// ===========================================================================
// PAGAMENTOS
// ===========================================================================

export function PaymentsPage({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [methodFilter, setMethodFilter] = useState("todos");
  const [search, setSearch] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [deleting, setDeleting] = useState<Payment | null>(null);
  const [receiptPaymentId, setReceiptPaymentId] = useState<number | null>(null);
  const [dateTarget, setDateTarget] = useState<PaymentDateTarget | null>(null);

  const payments = useQuery({
    queryKey: ["payments", token],
    queryFn: () => api.listPayments({ token, limit: 300 }),
  });
  const clients = useQuery({
    queryKey: ["clients", token, "todos"],
    queryFn: () =>
      api.listClients({ token, search: "", status: "todos", sort: "nome" }),
  });

  const del = useMutation({
    mutationFn: async (id: number) => await api.deletePayment({ token, id }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      setDeleting(null);
    },
  });

  const all = payments.data?.payments ?? [];
  const monthPrefix = new Date().toISOString().slice(0, 7);
  const totalAll = all.reduce((s, p) => s + p.amountCents, 0);
  const totalMonth = all
    .filter((p) => p.paidAt.startsWith(monthPrefix))
    .reduce((s, p) => s + p.amountCents, 0);

  const q = search.trim().toLowerCase();
  const visible = all.filter((p) => {
    if (methodFilter !== "todos" && p.method !== methodFilter) return false;
    if (q && !p.clientName.toLowerCase().includes(q)) return false;
    return true;
  });

  const methodColor: Record<string, string> = {
    Pix: "#22e07a",
    Dinheiro: "#ffc531",
    Cartão: "#949cf7",
    Boleto: "#b78bff",
    Outro: "#b3b3d1",
  };

  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="panel-metal p-4">
          <p className="text-[13px] text-[var(--dim)]">Total recebido (geral)</p>
          <p className="font-display mt-1 text-3xl font-bold text-[#22e07a]">{fmtBRL(totalAll)}</p>
        </div>
        <div className="panel-metal p-4">
          <p className="text-[13px] text-[var(--dim)]">Recebido este mês</p>
          <p className="font-display mt-1 text-3xl font-bold text-white">{fmtBRL(totalMonth)}</p>
        </div>
        <div className="panel-metal p-4">
          <p className="text-[13px] text-[var(--dim)]">Pagamentos registrados</p>
          <p className="font-display mt-1 text-3xl font-bold text-white">{all.length}</p>
        </div>
        <div className="flex items-stretch">
          <button
            type="button"
            onClick={() => setShowNew(true)}
            className="flex w-full items-center justify-center gap-2 rounded-[12px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] px-4 py-3 font-semibold text-white transition hover:brightness-110"
          >
            <Banknote className="h-5 w-5" aria-hidden /> Registrar pagamento
          </button>
        </div>
      </div>

      <div className="panel-metal flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
        <input
          aria-label="Buscar pagamento por cliente"
          className="input-dark flex-1"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nome do cliente…"
        />
        <select
          aria-label="Filtrar por forma de pagamento"
          className="input-dark sm:w-48"
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
        >
          <option value="todos">Todas as formas</option>
          <option>Pix</option>
          <option>Dinheiro</option>
          <option>Cartão</option>
          <option>Boleto</option>
          <option>Outro</option>
        </select>
      </div>

      {payments.isPending && <div className="panel-metal h-56 animate-pulse" />}
      {payments.isSuccess && visible.length === 0 && (
        <div className="panel-metal p-8 text-center">
          <p className="font-display text-2xl font-semibold text-white uppercase">
            Nenhum pagamento encontrado
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">
            {all.length === 0
              ? "Registre o primeiro pagamento para ele aparecer aqui e renovar o vencimento do cliente."
              : "Ajuste a busca ou o filtro de forma de pagamento."}
          </p>
        </div>
      )}

      {visible.length > 0 && (
        <div className="panel-metal overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[rgba(88,101,242,0.08)] text-[13px] tracking-wide text-[#e9e9f6] uppercase">
                  <th className="px-4 py-3 font-semibold">Cliente</th>
                  <th className="px-4 py-3 font-semibold">Data</th>
                  <th className="px-4 py-3 font-semibold">Forma</th>
                  <th className="px-4 py-3 font-semibold">Valor</th>
                  <th className="px-4 py-3 font-semibold">Novo vencimento</th>
                  <th className="px-4 py-3 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {visible.map((p) => (
                  <tr key={p.id} className="transition hover:bg-[rgba(88,101,242,0.05)]">
                    <td className="px-4 py-3 font-medium text-white">{p.clientName}</td>
                    <td className="px-4 py-3 text-[#e9e9f6]">{fmtDateBR(p.paidAt)}</td>
                    <td className="px-4 py-3">
                      <span
                        className="rounded-full px-2.5 py-1 text-xs font-semibold"
                        style={{
                          color: methodColor[p.method] ?? "#b3b3d1",
                          background: `${methodColor[p.method] ?? "#b3b3d1"}22`,
                        }}
                      >
                        {p.method}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#22e07a]">{fmtBRL(p.amountCents)}</td>
                    <td className="px-4 py-3 text-[#e9e9f6]">{fmtDateBR(p.newDueDate)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <ReceiptViewButton
                          paymentId={p.id}
                          clientName={p.clientName}
                          receiptNumber={p.receiptNumber}
                          onOpen={setReceiptPaymentId}
                        />
                        <EditPaymentDateButton
                          target={{
                            paymentId: p.id,
                            clientName: p.clientName,
                            amountCents: p.amountCents,
                            paidAt: p.paidAt,
                          }}
                          onOpen={setDateTarget}
                        />
                        <button
                          type="button"
                          aria-label={`Excluir pagamento de ${p.clientName}`}
                          onClick={() => setDeleting(p)}
                          className="grid h-9 w-9 place-items-center rounded-[9px] border border-[var(--border)] text-[var(--dim)] transition hover:border-[#ff4757] hover:text-[#ff6b7a]"
                        >
                          <Trash2 className="h-4.5 w-4.5" aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-[var(--border)] md:hidden">
            {visible.map((p) => (
              <li key={p.id} className="min-w-0 p-4">
                <p className="font-medium break-words text-white">{p.clientName}</p>
                <p className="mt-1 text-base font-semibold whitespace-nowrap text-[#22e07a]">
                  {fmtBRL(p.amountCents)}
                </p>
                <p className="mt-1 text-xs break-words text-[var(--dim)]">
                  {p.method} · {fmtDateBR(p.paidAt)} · novo venc. {fmtDateBR(p.newDueDate)}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <ReceiptViewButton
                    paymentId={p.id}
                    clientName={p.clientName}
                    receiptNumber={p.receiptNumber}
                    onOpen={setReceiptPaymentId}
                  />
                  <EditPaymentDateButton
                    target={{
                      paymentId: p.id,
                      clientName: p.clientName,
                      amountCents: p.amountCents,
                      paidAt: p.paidAt,
                    }}
                    onOpen={setDateTarget}
                  />
                  <button
                    type="button"
                    aria-label={`Excluir pagamento de ${p.clientName}`}
                    onClick={() => setDeleting(p)}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] border border-[var(--border)] text-[var(--dim)]"
                  >
                    <Trash2 className="h-4.5 w-4.5" aria-hidden />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {showNew && (
        <PaymentModal
          token={token}
          clients={clients.data?.clients ?? []}
          onClose={() => setShowNew(false)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Excluir pagamento"
          message={`Excluir o pagamento de ${fmtBRL(deleting.amountCents)} de ${deleting.clientName}? Se o vencimento atual do cliente for o que este pagamento gerou, ele volta para ${fmtDateBR(deleting.previousDueDate)}.`}
          confirmLabel="Excluir pagamento"
          onCancel={() => setDeleting(null)}
          onConfirm={() => del.mutate(deleting.id)}
        />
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
    </div>
  );
}

// ===========================================================================
// PC GAMER — cofrinho/meta do Valter
// ===========================================================================

export function PcGamerPage({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [goalInput, setGoalInput] = useState("");
  const [goalError, setGoalError] = useState<string | null>(null);
  const [goalSaved, setGoalSaved] = useState(false);

  const pc = useQuery({
    queryKey: ["pcgamer", token],
    queryFn: () => api.getPcGamer({ token }),
  });

  const saveGoal = useMutation({
    mutationFn: async (goalCents: number) =>
      await api.setPcGamerGoal({ token, goalCents }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      setGoalError(null);
      setGoalSaved(true);
    },
    onError: (e) =>
      setGoalError(
        e instanceof Error ? e.message : "Não foi possível salvar a meta.",
      ),
  });

  const submitGoal = (e: FormEvent) => {
    e.preventDefault();
    setGoalSaved(false);
    const cents = parseMoneyBR(goalInput);
    if (cents === null || cents <= 0) {
      setGoalError("Informe o valor da meta (ex.: 3.500,00).");
      return;
    }
    saveGoal.mutate(cents);
  };

  const data = pc.data;
  const total = data?.totalCents ?? 0;
  const goal = data?.goalCents ?? 0;
  const entries = data?.entries ?? [];
  const pct = goal > 0 ? Math.min(100, Math.round((total / goal) * 100)) : 0;
  const remaining = Math.max(0, goal - total);
  const reached = goal > 0 && total >= goal;

  // Remover um valor do cofrinho (sem excluir o pagamento): cada valor
  // do histórico tem o botão de lixeira, com confirmação.
  const [removing, setRemoving] = useState<{
    id: number;
    clientName: string;
    amountCents: number;
  } | null>(null);
  const removeEntry = useMutation({
    mutationFn: async (id: number) => await api.removePcGamerEntry({ token, id }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      setRemoving(null);
    },
  });

  return (
    <div className="grid gap-5">
      {/* Cofrinho — total acumulado e meta */}
      <div className="panel-metal-accent overflow-hidden">
        <div className="bg-gradient-to-r from-[#0b2a4a] to-[#0057c9] px-5 py-6 sm:px-6">
          <p className="flex items-center gap-2 text-[15px] font-bold text-white">
            <Gamepad2 className="h-6 w-6 text-[#7cc7ff]" aria-hidden />
            PC Gamer — cofrinho do Valter
          </p>
          <p className="mt-1 text-sm text-[#bfe6ff]">
            Toque em{" "}
            <strong className="text-white">Transferir para o PC Gamer</strong>{" "}
            no cliente ou na confirmação do pagamento para guardar o valor
            aqui.
          </p>
          <p className="mt-6 text-[13px] tracking-wide text-[#bfe6ff] uppercase">
            Total acumulado
          </p>
          <p className="font-display mt-1 text-6xl leading-none font-bold text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)]">
            {pc.isPending ? "…" : fmtBRL(total)}
          </p>
          {/* Barra de progresso da meta — SEMPRE VISÍVEL no topo do cartão,
              mesmo sem meta definida. Porcentagem calculada na hora:
              total guardado ÷ meta × 100 (pct já vem 0 quando goal = 0),
              atualiza a cada transferência, remoção ou troca de meta
              (dados vivos da query getPcGamer). Nunca fica dentro de um
              condicional de goal > 0 — sem meta, aparece vazia em 0%. */}
          <div className="mt-6 max-w-xl" data-testid="pc-gamer-progress">
            {/* Barra e porcentagem na mesma linha: a % fica alinhada
                verticalmente com a barra, à direita dela. */}
            <div className="flex items-center gap-3">
              <div
                className="h-5 flex-1 overflow-hidden rounded-full bg-[#0b0b12] shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)] ring-1 ring-white/20"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                aria-label="Progresso da meta do PC Gamer"
              >
                <div
                  className={`h-full min-w-0 rounded-full transition-all duration-700 ${
                    reached
                      ? "bg-gradient-to-r from-[#1d9e4b] to-[#2fe07a] shadow-[0_0_14px_rgba(47,224,122,0.85)]"
                      : "bg-gradient-to-r from-[#0077ff] to-[#00e5ff] shadow-[0_0_14px_rgba(0,229,255,0.85)]"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p
                className={`font-display w-16 shrink-0 text-right text-3xl leading-none font-bold tabular-nums ${
                  reached
                    ? "text-[#2fe07a] drop-shadow-[0_0_10px_rgba(47,224,122,0.65)]"
                    : "text-[#38e1ff] drop-shadow-[0_0_10px_rgba(56,225,255,0.65)]"
                }`}
                aria-label={`Progresso da meta: ${pct} por cento`}
              >
                {pct}%
              </p>
            </div>
            {/* Uma linha só embaixo da barra: meta/falta ou o selo de
                meta concluída — sem repetir o que já está no cartão. */}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-[#bfe6ff]">
              {reached ? (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#23a559] px-3 py-1 text-sm font-bold tracking-wide text-white shadow-[0_0_14px_rgba(35,165,89,0.7)]">
                    🏆 META CONCLUÍDA
                  </span>
                  <span>
                    Meta de{" "}
                    <strong className="text-white">{fmtBRL(goal)}</strong>{" "}
                    atingida 🎉
                  </span>
                </>
              ) : goal > 0 ? (
                <p>
                  Meta{" "}
                  <strong className="text-white">{fmtBRL(goal)}</strong>
                  {" · "}faltam{" "}
                  <strong className="text-white">{fmtBRL(remaining)}</strong>
                </p>
              ) : (
                <p>Sem meta definida — defina abaixo para acompanhar o progresso.</p>
              )}
            </div>
          </div>
        </div>

        {/* Definir / trocar a meta — campo e botão na mesma linha */}
        <form onSubmit={submitGoal} className="px-5 py-4 sm:px-6">
          <label
            htmlFor="pc-goal"
            className="mb-2 block text-[13px] font-medium tracking-wide text-[var(--dim)] uppercase"
          >
            {goal > 0 ? "Trocar a meta (R$)" : "Definir a meta (R$)"}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="pc-goal"
              className="input-dark min-w-0 flex-1 sm:max-w-xs"
              inputMode="decimal"
              placeholder="Ex.: 3.500,00"
              value={goalInput}
              onChange={(e) => {
                setGoalInput(e.target.value);
                setGoalSaved(false);
              }}
            />
            <PrimaryButton type="submit" disabled={saveGoal.isPending}>
              {saveGoal.isPending ? "Salvando…" : goal > 0 ? "Salvar nova meta" : "Definir meta"}
            </PrimaryButton>
            {goal > 0 && (
              <button
                type="button"
                onClick={() => {
                  setGoalSaved(false);
                  saveGoal.mutate(0);
                }}
                disabled={saveGoal.isPending}
                className="rounded-[10px] border border-[var(--border)] px-4 py-2.5 font-semibold text-white transition hover:bg-white/5"
              >
                Remover meta
              </button>
            )}
          </div>
          {(goalError || goalSaved) && (
            <div className="mt-3">
              {goalError ? (
                <FieldError message={goalError} />
              ) : (
                <p className="text-sm text-[#22e07a]">Meta salva! 🎯</p>
              )}
            </div>
          )}
        </form>
      </div>

      {/* Resumo */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="panel-metal p-4">
          <p className="text-[13px] text-[var(--dim)]">Pagamentos transferidos</p>
          <p className="font-display mt-1 text-3xl font-bold text-white">
            {entries.length}
          </p>
        </div>
        <div className="panel-metal p-4">
          <p className="text-[13px] text-[var(--dim)]">Última transferência</p>
          <p className="font-display mt-1 text-3xl font-bold text-[#22e07a]">
            {entries[0] ? fmtBRL(entries[0].amountCents) : "—"}
          </p>
          {entries[0] && (
            <p className="mt-0.5 truncate text-xs text-[var(--dim)]">
              de {entries[0].clientName}
            </p>
          )}
        </div>
        <div className="panel-metal p-4 max-lg:col-span-2">
          <p className="text-[13px] text-[var(--dim)]">Como funciona</p>
          <p className="mt-1 text-sm text-[#e9e9f6]">
            Abra o cliente em <strong>Clientes</strong> e toque em{" "}
            <strong>Transferir para o PC Gamer</strong> no pagamento dele — o
            botão também aparece na confirmação do pagamento. Se o pagamento
            for excluído, o valor sai do cofrinho também. Para tirar um valor
            do cofrinho <strong>sem excluir o pagamento</strong>, toque na
            lixeira ao lado dele no histórico abaixo — ou peça para a
            assistente SOCIAL PRIME BR no chat.
          </p>
        </div>
      </div>

      {/* Histórico de transferências */}
      <div>
        <SectionTitle>Histórico do cofrinho</SectionTitle>
        {pc.isPending && <div className="panel-metal mt-3 h-40 animate-pulse" />}
        {pc.isSuccess && entries.length === 0 && (
          <div className="panel-metal mt-3 p-8 text-center">
            <p className="font-display text-2xl font-semibold text-white uppercase">
              Cofrinho vazio
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">
              Abra um cliente em Clientes e toque em Transferir para o PC
              Gamer no pagamento dele — o valor aparece aqui na hora.
            </p>
          </div>
        )}
        {entries.length > 0 && (
          <ul className="panel-metal mt-3 divide-y divide-[var(--border)] overflow-hidden">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[rgba(35,165,89,0.15)]">
                  <PiggyBank className="h-4.5 w-4.5 text-[#23a559]" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-white">{e.clientName}</p>
                  <p className="text-xs text-[var(--dim)]">
                    Transferido para o PC Gamer ·{" "}
                    {new Date(e.createdAt).toLocaleDateString("pt-BR")}
                  </p>
                </div>
                <p className="font-semibold text-[#22e07a]">+ {fmtBRL(e.amountCents)}</p>
                <button
                  type="button"
                  aria-label={`Remover valor de ${e.clientName} do PC Gamer`}
                  title="Remover do cofrinho (o pagamento não é excluído)"
                  onClick={() => setRemoving(e)}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] border border-[var(--border)] text-[var(--dim)] transition hover:border-[#ff4757] hover:text-[#ff6b7a]"
                >
                  <Trash2 className="h-4.5 w-4.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {removing && (
        <ConfirmDialog
          title="Remover valor do PC Gamer"
          message={`Tirar ${fmtBRL(removing.amountCents)} de ${removing.clientName} do cofrinho? O pagamento NÃO é excluído: ele continua registrado em Pagamentos e pode ser transferido para o PC Gamer de novo quando você quiser.`}
          confirmLabel="Remover do cofrinho"
          onCancel={() => setRemoving(null)}
          onConfirm={() => removeEntry.mutate(removing.id)}
        />
      )}
    </div>
  );
}

// ===========================================================================
// RELATÓRIOS
// ===========================================================================

export function ReportsPage({ token }: { token: string }) {
  const [historyTab, setHistoryTab] = useState<"pagamentos" | "cobrancas">("pagamentos");
  const reports = useQuery({
    queryKey: ["reports", token],
    queryFn: () => api.getReports({ token }),
  });
  const payments = useQuery({
    queryKey: ["payments", token],
    queryFn: () => api.listPayments({ token, limit: 300 }),
  });
  const reminders = useQuery({
    queryKey: ["reminders", token],
    queryFn: () => api.listReminders({ token, limit: 300 }),
  });

  const r = reports.data;

  const cards = r
    ? [
        { label: "Faturamento do mês", value: fmtBRL(r.monthReceivedCents), icon: Wallet, color: "#22e07a" },
        { label: "Total recebido", value: fmtBRL(r.totalReceivedCents), icon: PiggyBank, color: "#949cf7" },
        { label: "Total pendente", value: fmtBRL(r.pendingCents), icon: BarChart3, color: "#ffc531" },
        { label: "Em atraso", value: fmtBRL(r.overdueCents), icon: Clock3, color: "#ff4757" },
      ]
    : [];

  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {reports.isPending &&
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="panel-metal h-24 animate-pulse" />
          ))}
        {cards.map((c) => (
          <div key={c.label} className="panel-metal p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[13px] font-medium text-[var(--dim)]">{c.label}</p>
              <span
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full"
                style={{ background: `${c.color}22`, color: c.color }}
              >
                <c.icon className="h-4.5 w-4.5" aria-hidden />
              </span>
            </div>
            <p className="font-display mt-1 text-3xl font-bold text-white">{c.value}</p>
          </div>
        ))}
      </div>

      <ChartsSection token={token} />

      <section className="panel-metal p-4 sm:p-5">
        <SectionTitle>Clientes inadimplentes</SectionTitle>
        {r && r.defaulters.length === 0 && (
          <p className="py-3 text-sm text-[var(--dim)]">
            Nenhum cliente inadimplente no momento. 🎉
          </p>
        )}
        <ul className="divide-y divide-[var(--border)]">
          {r?.defaulters.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-white">{c.name}</p>
                  <ClientTagBadge client={c} />
                </div>
                <p className="text-xs text-[var(--dim)]">
                  {c.planName || "Assinatura"} · venceu {fmtDateBR(c.dueDate)} · {c.daysLate} dia(s) de atraso
                </p>
              </div>
              <p className="font-semibold text-[#ff6b7a]">{fmtBRL(c.amountCents)}</p>
              <StatusBadge client={c} />
              <WhatsAppActions token={token} client={c} compact />
            </li>
          ))}
        </ul>
      </section>

      <section className="panel-metal p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <SectionTitle>Histórico</SectionTitle>
          <div className="ml-auto flex rounded-[10px] border border-[var(--border)] bg-[#101024] p-1">
            <button
              type="button"
              onClick={() => setHistoryTab("pagamentos")}
              aria-pressed={historyTab === "pagamentos"}
              className={`rounded-[8px] px-3.5 py-1.5 text-sm font-semibold transition ${
                historyTab === "pagamentos" ? "bg-[#4752c4] text-white" : "text-[var(--dim)] hover:text-white"
              }`}
            >
              Pagamentos
            </button>
            <button
              type="button"
              onClick={() => setHistoryTab("cobrancas")}
              aria-pressed={historyTab === "cobrancas"}
              className={`rounded-[8px] px-3.5 py-1.5 text-sm font-semibold transition ${
                historyTab === "cobrancas" ? "bg-[#4752c4] text-white" : "text-[var(--dim)] hover:text-white"
              }`}
            >
              Cobranças
            </button>
          </div>
        </div>

        {historyTab === "pagamentos" && (
          <>
            {(payments.data?.payments ?? []).length === 0 && (
              <p className="py-3 text-sm text-[var(--dim)]">Nenhum pagamento no histórico.</p>
            )}
            <ul className="divide-y divide-[var(--border)]">
              {(payments.data?.payments ?? []).slice(0, 30).map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[rgba(34,224,122,0.14)] text-[#22e07a]">
                    <Banknote className="h-4 w-4" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-white">{p.clientName}</p>
                    <p className="text-xs text-[var(--dim)]">
                      {p.method} · pago em {fmtDateBR(p.paidAt)}
                    </p>
                  </div>
                  <p className="font-semibold text-[#22e07a]">{fmtBRL(p.amountCents)}</p>
                </li>
              ))}
            </ul>
          </>
        )}

        {historyTab === "cobrancas" && (
          <>
            {(reminders.data?.reminders ?? []).length === 0 && (
              <p className="py-3 text-sm text-[var(--dim)]">
                Nenhuma cobrança enviada ainda. As mensagens enviadas pelo botão
                “Cobrar” aparecem aqui.
              </p>
            )}
            <ul className="divide-y divide-[var(--border)]">
              {(reminders.data?.reminders ?? []).slice(0, 30).map((rem) => (
                <li key={rem.id} className="py-2.5 text-sm">
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <p className="font-medium text-white">{rem.clientName}</p>
                    <span className="rounded-full bg-[rgba(88,101,242,0.14)] px-2 py-0.5 text-xs font-semibold text-[#949cf7]">
                      {KIND_LABEL[rem.kind] ?? rem.kind}
                    </span>
                    <span className="text-xs text-[var(--dim)]">
                      {new Date(rem.sentAt).toLocaleString("pt-BR", {
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[var(--dim)]">{rem.message}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

// ===========================================================================
// CONFIGURAÇÕES
// ===========================================================================

type SettingsDraft = {
  companyName: string;
  supportWhatsapp: string;
  supportEmail: string;
  supportHours: string;
  pixKey: string;
  pixHolder: string;
  pixBank: string;
  pixMessage: string;
  dueSoonDays: string;
  templates: {
    lembrete: string;
    vencimento: string;
    cobranca: string;
    vencida: string;
    atraso: string;
    tresDias: string;
    quatroDias: string;
    venceHoje: string;
    renovacao: string;
  };
};

type SettingsData = {
  companyName: string;
  supportWhatsapp: string;
  supportEmail: string;
  supportHours: string;
  dueSoonDays: number;
  pixKey: string;
  pixHolder: string;
  pixBank: string;
  pixMessage: string;
  templates: SettingsDraft["templates"];
};

function draftFromSettings(s: SettingsData): SettingsDraft {
  return {
    companyName: s.companyName,
    supportWhatsapp: s.supportWhatsapp,
    supportEmail: s.supportEmail,
    supportHours: s.supportHours,
    pixKey: s.pixKey,
    pixHolder: s.pixHolder,
    pixBank: s.pixBank,
    pixMessage: s.pixMessage,
    dueSoonDays: String(s.dueSoonDays),
    templates: { ...s.templates },
  };
}

function SettingsCard({
  id,
  icon: Icon,
  title,
  subtitle,
  dirty,
  children,
}: {
  id: string;
  icon: typeof Building2;
  title: string;
  subtitle: string;
  dirty?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className="panel-metal grid min-w-0 scroll-mt-20 content-start gap-4 p-4 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[rgba(88,101,242,0.16)] text-[#949cf7]">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xl font-semibold tracking-wide text-white uppercase">
            {title}
          </h2>
          <p className="text-sm text-[var(--dim)]">{subtitle}</p>
        </div>
        {dirty && (
          <span className="mt-1 inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[rgba(240,178,50,0.14)] px-2.5 py-1 text-xs font-bold whitespace-nowrap text-[#f0b232]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#f0b232]" aria-hidden />
            Não salvo
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

export function SettingsPage({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: ["settings", token],
    queryFn: () => api.getSettings({ token }),
  });

  const [companyName, setCompanyName] = useState("");
  const [supportWhatsapp, setSupportWhatsapp] = useState("");
  const [supportEmail, setSupportEmail] = useState("");
  const [supportHours, setSupportHours] = useState("");
  const [pixKey, setPixKey] = useState("");
  const [pixHolder, setPixHolder] = useState("Valter A Borges");
  const [pixBank, setPixBank] = useState("Mercado Pago");
  const [pixMessage, setPixMessage] = useState("");
  const [dueSoonDays, setDueSoonDays] = useState("5");
  const [tplLembrete, setTplLembrete] = useState("");
  const [tplVencimento, setTplVencimento] = useState("");
  const [tplCobranca, setTplCobranca] = useState("");
  const [tplVencida, setTplVencida] = useState("");
  const [tplAtraso, setTplAtraso] = useState("");
  const [tplTresDias, setTplTresDias] = useState("");
  const [tplQuatroDias, setTplQuatroDias] = useState("");
  const [tplVenceHoje, setTplVenceHoje] = useState("");
  const [tplRenovacao, setTplRenovacao] = useState("");
  const [saved, setSaved] = useState<SettingsDraft | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);

  const applyDraft = (d: SettingsDraft) => {
    setCompanyName(d.companyName);
    setSupportWhatsapp(d.supportWhatsapp);
    setSupportEmail(d.supportEmail);
    setSupportHours(d.supportHours);
    setPixKey(d.pixKey);
    setPixHolder(d.pixHolder);
    setPixBank(d.pixBank);
    setPixMessage(d.pixMessage);
    setDueSoonDays(d.dueSoonDays);
    setTplLembrete(d.templates.lembrete);
    setTplVencimento(d.templates.vencimento);
    setTplCobranca(d.templates.cobranca);
    setTplVencida(d.templates.vencida);
    setTplAtraso(d.templates.atraso);
    setTplTresDias(d.templates.tresDias);
    setTplQuatroDias(d.templates.quatroDias);
    setTplVenceHoje(d.templates.venceHoje);
    setTplRenovacao(d.templates.renovacao);
  };

  useEffect(() => {
    if (settings.data && !saved) {
      const d = draftFromSettings(settings.data);
      applyDraft(d);
      setSaved(d);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.data, saved]);

  const draft: SettingsDraft = {
    companyName,
    supportWhatsapp,
    supportEmail,
    supportHours,
    pixKey,
    pixHolder,
    pixBank,
    pixMessage,
    dueSoonDays,
    templates: {
      lembrete: tplLembrete,
      vencimento: tplVencimento,
      cobranca: tplCobranca,
      vencida: tplVencida,
      atraso: tplAtraso,
      tresDias: tplTresDias,
      quatroDias: tplQuatroDias,
      venceHoje: tplVenceHoje,
      renovacao: tplRenovacao,
    },
  };

  const dirtyEmpresa =
    saved !== null &&
    (draft.companyName !== saved.companyName ||
      draft.supportWhatsapp !== saved.supportWhatsapp ||
      draft.supportEmail !== saved.supportEmail ||
      draft.supportHours !== saved.supportHours);
  const dirtyPix =
    saved !== null &&
    (draft.pixKey !== saved.pixKey ||
      draft.pixHolder !== saved.pixHolder ||
      draft.pixBank !== saved.pixBank ||
      draft.pixMessage !== saved.pixMessage);
  const dirtyAvisos = saved !== null && draft.dueSoonDays !== saved.dueSoonDays;
  const dirtyMensagens =
    saved !== null &&
    (Object.keys(draft.templates) as (keyof SettingsDraft["templates"])[]).some(
      (k) => draft.templates[k] !== saved.templates[k],
    );
  const anyDirty = dirtyEmpresa || dirtyPix || dirtyAvisos || dirtyMensagens;

  const discard = () => {
    if (!saved) return;
    applyDraft(saved);
    setError(null);
    setSavedMsg(null);
  };

  const save = useMutation({
    mutationFn: async () =>
      await api.updateSettings({
        token,
        companyName: companyName.trim(),
        supportWhatsapp: supportWhatsapp.trim(),
        supportEmail: supportEmail.trim(),
        supportHours: supportHours.trim(),
        dueSoonDays: Number(dueSoonDays) || 0,
        pixKey: pixKey.trim(),
        pixHolder: pixHolder.trim(),
        pixBank: pixBank.trim(),
        pixMessage: pixMessage.trim(),
        templates: {
          lembrete: tplLembrete,
          vencimento: tplVencimento,
          cobranca: tplCobranca,
          vencida: tplVencida,
          atraso: tplAtraso,
          tresDias: tplTresDias,
          quatroDias: tplQuatroDias,
          venceHoje: tplVenceHoje,
          renovacao: tplRenovacao,
        },
      }),
    onSuccess: (data) => {
      const d = draftFromSettings(data);
      applyDraft(d);
      setSaved(d);
      void queryClient.invalidateQueries();
      setSavedMsg("Configurações salvas com sucesso.");
      setError(null);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Erro ao salvar."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    if (!companyName.trim()) {
      setError("Informe o nome da empresa.");
      document.getElementById("cfg-empresa")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    if (
      supportEmail.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail.trim())
    ) {
      setError("Confira o e-mail de suporte: ele parece incompleto.");
      document.getElementById("cfg-empresa")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    const days = Number(dueSoonDays);
    if (!Number.isInteger(days) || days < 0 || days > 60) {
      setError("A antecedência dos avisos precisa ser um número de 0 a 60 dias.");
      document.getElementById("cfg-avisos")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    setError(null);
    save.mutate();
  };

  const copyPix = async () => {
    const key = pixKey.trim();
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
      setCopiedPix(true);
      window.setTimeout(() => setCopiedPix(false), 2500);
    } catch {
      setError("Não deu para copiar automaticamente — toque na chave, selecione e copie manualmente.");
    }
  };

  const waDigits = supportWhatsapp.replace(/\D/g, "");
  const waTestUrl =
    waDigits.length >= 10
      ? `https://wa.me/${waDigits.startsWith("55") ? waDigits : `55${waDigits}`}`
      : null;

  const [activeSection, setActiveSection] = useState("cfg-empresa");
  const scrollTo = (id: string) => {
    setActiveSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Destaque automático da aba: conforme o dono rola a página, a aba da
  // seção que está na tela acende sozinha (só visual — nada muda nos dados).
  useEffect(() => {
    if (settings.isPending) return;
    const ids = ["cfg-empresa", "cfg-pix", "cfg-avisos", "cfg-mensagens", "cfg-aplicativo", "cfg-seguranca"];
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveSection(entry.target.id);
        }
      },
      { rootMargin: "-20% 0px -70% 0px" },
    );
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [settings.isPending]);

  // Change password
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);
  const changePw = useMutation({
    mutationFn: async () =>
      await api.changePassword({
        token,
        currentPassword: currentPw,
        newPassword: newPw,
      }),
    onSuccess: () => {
      setPwMsg("Senha alterada com sucesso.");
      setPwError(null);
      setCurrentPw("");
      setNewPw("");
      setConfirmPw("");
    },
    onError: (e) => setPwError(e instanceof Error ? e.message : "Erro ao trocar a senha."),
  });
  const submitPw = (e: FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    setPwError(null);
    if (newPw.length < 4) {
      setPwError("A nova senha precisa de ao menos 4 caracteres.");
      return;
    }
    if (newPw !== confirmPw) {
      setPwError("A confirmação não bate com a nova senha.");
      return;
    }
    changePw.mutate();
  };
  const pwStrength =
    newPw.length === 0 ? null : newPw.length < 6 ? 1 : newPw.length < 10 ? 2 : 3;

  const labelCls = "mb-1.5 block text-sm font-medium text-[var(--dim)]";
  const saveRow = (text: string) => (
    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4">
      <PrimaryButton type="submit" disabled={save.isPending || !anyDirty}>
        <span className="inline-flex items-center gap-2">
          {save.isPending ? (
            <RefreshCw className="h-4.5 w-4.5 animate-spin" aria-hidden />
          ) : (
            <Save className="h-4.5 w-4.5" aria-hidden />
          )}
          {save.isPending ? "Salvando…" : text}
        </span>
      </PrimaryButton>
      {anyDirty && (
        <button
          type="button"
          onClick={discard}
          disabled={save.isPending}
          className="inline-flex items-center gap-2 rounded-[10px] border border-[var(--border)] px-4 py-2.5 font-semibold text-white transition hover:bg-white/5 disabled:opacity-50"
        >
          <RotateCcw className="h-4.5 w-4.5" aria-hidden />
          Descartar alterações
        </button>
      )}
      {!anyDirty && savedMsg && (
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#22e07a]">
          <Check className="h-4.5 w-4.5" aria-hidden /> Salvo
        </span>
      )}
    </div>
  );

  const templateFields: {
    id: string;
    label: string;
    value: string;
    set: (v: string) => void;
    field: typeof FIELDS.updateSettings.templates.lembrete;
    tall?: boolean;
    note?: ReactNode;
  }[] = [
    { id: "st-tpl-lembrete", label: "Lembrete", value: tplLembrete, set: setTplLembrete, field: FIELDS.updateSettings.templates.lembrete },
    { id: "st-tpl-venc", label: "Aviso de vencimento", value: tplVencimento, set: setTplVencimento, field: FIELDS.updateSettings.templates.vencimento },
    { id: "st-tpl-cobr", label: "Cobrança", value: tplCobranca, set: setTplCobranca, field: FIELDS.updateSettings.templates.cobranca },
    { id: "st-tpl-vencida", label: "Assinatura vencida", value: tplVencida, set: setTplVencida, field: FIELDS.updateSettings.templates.vencida },
    { id: "st-tpl-atraso", label: "Pagamento atrasado", value: tplAtraso, set: setTplAtraso, field: FIELDS.updateSettings.templates.atraso },
    { id: "st-tpl-tres", label: "Vence em 3 dias", value: tplTresDias, set: setTplTresDias, field: FIELDS.updateSettings.templates.tresDias },
    { id: "st-tpl-quatro", label: "Vence em 4 dias", value: tplQuatroDias, set: setTplQuatroDias, field: FIELDS.updateSettings.templates.quatroDias },
    { id: "st-tpl-vence-hoje", label: "Vence Hoje", value: tplVenceHoje, set: setTplVenceHoje, field: FIELDS.updateSettings.templates.venceHoje },
    {
      id: "st-tpl-renovacao",
      label: "Comprovante de Renovação (confirmação de pagamento)",
      value: tplRenovacao,
      set: setTplRenovacao,
      field: FIELDS.updateSettings.templates.renovacao,
      tall: true,
      note: (
        <>
          É a mensagem enviada ao cliente quando o pagamento é confirmado (botão na tela de
          confirmação do pagamento e na nota fiscal). Neste modelo, {"{data}"} é a data da
          renovação (o dia do pagamento), {"{valor}"} é o valor pago, {"{tag}"} é só a tag de
          perfil do cliente (Tag liberada ou Aguardando pagamento), {"{vencimento}"} é o próximo
          vencimento e {"{hora}"} sai como 23:55 — então “{"{vencimento}"} às {"{hora}"}:00”
          aparece como “27/12/2026 às 23:55:00”. Ela sai exatamente como está aqui, sem bloco Pix
          e sem aviso de reajuste. Se o modelo não tiver {"{tag}"}, a linha da tag do perfil é
          incluída automaticamente antes do agradecimento final.
        </>
      ),
    },
  ];

  const navItems: { id: string; label: string; short: string; icon: typeof Building2; dirty: boolean }[] = [
    { id: "cfg-empresa", label: "Empresa e suporte", short: "Empresa", icon: Building2, dirty: dirtyEmpresa },
    { id: "cfg-pix", label: "Pix", short: "Pix", icon: QrCode, dirty: dirtyPix },
    { id: "cfg-avisos", label: "Avisos", short: "Avisos", icon: BellRing, dirty: dirtyAvisos },
    { id: "cfg-mensagens", label: "Mensagens", short: "Mensagens", icon: MessageSquareText, dirty: dirtyMensagens },
    { id: "cfg-aplicativo", label: "Aplicativo", short: "Aplicativo", icon: Smartphone, dirty: false },
    { id: "cfg-seguranca", label: "Segurança", short: "Segurança", icon: ShieldCheck, dirty: false },
  ];

  if (settings.isPending) return <div className="panel-metal h-72 animate-pulse" />;

  return (
    <div className="grid min-w-0 gap-5 pb-28 lg:pb-6">
      <form id="settings-form" onSubmit={submit} className="grid min-w-0 gap-5">
        {/* Menu de abas das configurações — uma faixa fina e fixa no topo:
            abas pequenas em pílula, ícones discretos, a seção atual acesa
            e, no celular, a faixa desliza por dentro sem ocupar altura. O
            botão de salvar saiu daqui e virou a barra de ação no fim da
            página (fixa embaixo, sempre visível ao alcance do polegar). */}
        <div className="sticky top-0 z-20 -mt-1 min-w-0 bg-[#0d0d24]/85 pt-1 pb-2 backdrop-blur">
          <div
            role="tablist"
            aria-label="Seções das configurações"
            className="tab-strip flex w-full min-w-0 items-center gap-1 rounded-full border border-[var(--border)] bg-[#1b1b3a]/95 p-1 shadow-[0_4px_14px_rgba(0,0,0,0.35)]"
          >
            {navItems.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => scrollTo(item.id)}
                  aria-label={`Ir para a seção ${item.label}`}
                  className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-semibold whitespace-nowrap transition ${
                    active
                      ? "bg-[var(--accent)] text-white shadow-[0_2px_10px_rgba(88,101,242,0.45)]"
                      : "text-[var(--dim)] hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <item.icon className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
                  <span className="sm:hidden">{item.short}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                  {item.dirty && (
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? "bg-[#ffd97a]" : "bg-[#f0b232]"}`}
                      aria-hidden
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <FieldError message={error} />
        {savedMsg && !anyDirty && (
          <p className="flex items-center gap-2 rounded-[10px] border border-[#23a559]/50 bg-[rgba(35,165,89,0.12)] px-3.5 py-2.5 text-sm font-semibold text-[#7ee2ae]">
            <Check className="h-5 w-5 shrink-0" aria-hidden />
            {savedMsg} Os novos valores já valem para o painel, as cobranças e o suporte.
          </p>
        )}

        <SettingsCard
          id="cfg-empresa"
          icon={Building2}
          title="Empresa e suporte"
          subtitle="Nome da empresa, WhatsApp e e-mail de suporte e o horário de atendimento que o painel e a SOCIAL PRIME BR informam aos clientes."
          dirty={dirtyEmpresa}
        >
          <div>
            <label htmlFor="st-company" className={labelCls}>Nome da empresa</label>
            <input id="st-company" {...FIELDS.updateSettings.companyName} className="input-dark" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="st-wa" className={labelCls}>WhatsApp de suporte</label>
              <input id="st-wa" {...FIELDS.updateSettings.supportWhatsapp} className="input-dark" value={supportWhatsapp} onChange={(e) => setSupportWhatsapp(e.target.value)} placeholder="(11) 99999-9999" inputMode="tel" autoComplete="tel" />
              {waTestUrl ? (
                <a
                  href={waTestUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#22e07a] hover:underline"
                >
                  <WhatsAppIcon className="h-3.5 w-3.5" />
                  Abrir conversa com este número
                </a>
              ) : (
                <p className="mt-1.5 text-xs text-[var(--dim)]">Com DDD — é o número que os clientes chamam no suporte.</p>
              )}
            </div>
            <div>
              <label htmlFor="st-email" className={labelCls}>E-mail de suporte</label>
              <input id="st-email" {...FIELDS.updateSettings.supportEmail} className="input-dark" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} placeholder="suporte@empresa.com.br" inputMode="email" autoComplete="email" />
              <p className="mt-1.5 text-xs text-[var(--dim)]">Aparece na página de Suporte para quem prefere escrever.</p>
            </div>
          </div>
          <div>
            <label htmlFor="st-hours" className={labelCls}>Horário de atendimento</label>
            <input id="st-hours" {...FIELDS.updateSettings.supportHours} className="input-dark" value={supportHours} onChange={(e) => setSupportHours(e.target.value)} />
            <p className="mt-1.5 text-xs text-[var(--dim)]">Texto livre — é exatamente este texto que a assistente e o suporte passam aos clientes.</p>
          </div>
          {saveRow("Salvar empresa e suporte")}
        </SettingsCard>

        <SettingsCard
          id="cfg-pix"
          icon={QrCode}
          title="Pix para recebimentos"
          subtitle="Chave, titular e banco que entram nas cobranças, no Enviar Pix e nos comprovantes dos clientes."
          dirty={dirtyPix}
        >
          <div>
            <label htmlFor="st-pix" className={labelCls}>Chave Pix para recebimentos</label>
            <div className="flex gap-2">
              <input id="st-pix" {...FIELDS.updateSettings.pixKey} className="input-dark min-w-0 flex-1" value={pixKey} onChange={(e) => setPixKey(e.target.value)} placeholder="CPF, e-mail, telefone…" />
              <button
                type="button"
                onClick={() => void copyPix()}
                disabled={!pixKey.trim()}
                aria-label="Copiar chave Pix"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 font-semibold text-white transition hover:bg-white/5 disabled:opacity-45"
              >
                {copiedPix ? <Check className="h-4.5 w-4.5 text-[#22e07a]" aria-hidden /> : <Copy className="h-4.5 w-4.5" aria-hidden />}
                {copiedPix ? "Copiada" : "Copiar"}
              </button>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="st-pix-holder" className={labelCls}>Titular do Pix</label>
              <input id="st-pix-holder" {...FIELDS.updateSettings.pixHolder} className="input-dark" value={pixHolder} onChange={(e) => setPixHolder(e.target.value)} placeholder="Nome do titular" autoComplete="name" />
            </div>
            <div>
              <label htmlFor="st-pix-bank" className={labelCls}>Banco do Pix</label>
              <input id="st-pix-bank" {...FIELDS.updateSettings.pixBank} className="input-dark" value={pixBank} onChange={(e) => setPixBank(e.target.value)} placeholder="Nome do banco" />
            </div>
          </div>
          <div>
            <label htmlFor="st-pix-message" className={labelCls}>Mensagem Pix para clientes novos (pequena)</label>
            <textarea id="st-pix-message" {...FIELDS.updateSettings.pixMessage} className="input-dark min-h-20 whitespace-pre-wrap" value={pixMessage} onChange={(e) => setPixMessage(e.target.value)} placeholder={"Pix: ...\nTitular: ...\nBanco: ..."} />
            <p className="mt-1 text-xs text-[var(--dim)]">Esta mensagem curta vai junto nas cobranças do WhatsApp com chave, titular e banco.</p>
          </div>
          <div className="rounded-[10px] border border-[var(--border)] bg-[#101024] p-3">
            <p className="text-xs font-semibold tracking-wide text-[#e9e9f6] uppercase">Pré-visualização — Pix para clientes novos</p>
            <pre className="mt-2 text-sm whitespace-pre-wrap text-white">{pixMessage || `💳 Pix: ${pixKey}\nTitular: ${pixHolder}\nBanco: ${pixBank}`}</pre>
          </div>
          {saveRow("Salvar dados do Pix")}
        </SettingsCard>

        <SettingsCard
          id="cfg-avisos"
          icon={BellRing}
          title="Avisos de vencimento"
          subtitle="Com quantos dias de antecedência um vencimento passa a ser tratado como “vence em breve” no painel inteiro."
          dirty={dirtyAvisos}
        >
          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <label htmlFor="st-soon" className={labelCls}>Avisar vencimento com (dias de antecedência)</label>
              <input id="st-soon" {...FIELDS.updateSettings.dueSoonDays} className="input-dark" value={dueSoonDays} onChange={(e) => setDueSoonDays(e.target.value)} inputMode="numeric" />
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Atalhos de antecedência">
              {[3, 5, 7, 10].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDueSoonDays(String(d))}
                  aria-pressed={dueSoonDays === String(d)}
                  className={`min-h-9 rounded-lg px-3 text-sm font-bold transition ${
                    dueSoonDays === String(d)
                      ? "bg-[var(--accent)] text-white"
                      : "border border-[var(--border)] text-[var(--dim)] hover:bg-white/5 hover:text-white"
                  }`}
                >
                  {d} dias
                </button>
              ))}
            </div>
          </div>
          <p className="text-sm leading-relaxed text-[var(--dim)]">
            Clientes com vencimento dentro desse prazo aparecem como “Em Breve” nos cartões de
            Clientes, nas Cobranças, nos relatórios e nas respostas da assistente — e é esse prazo
            que separa quem está em dia de quem vence em breve.
          </p>
          {saveRow("Salvar avisos")}
        </SettingsCard>

        <SettingsCard
          id="cfg-mensagens"
          icon={MessageSquareText}
          title="Mensagens do WhatsApp"
          subtitle="Os textos que o painel monta e envia aos clientes. Os códigos entre chaves são trocados pelos dados reais de cada cliente na hora do envio."
          dirty={dirtyMensagens}
        >
          <div className="rounded-[10px] border border-[var(--border)] bg-[#101024] p-3">
            <p className="text-xs font-semibold tracking-wide text-[#e9e9f6] uppercase">Códigos que você pode usar nos textos</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {["{nome}", "{plano}", "{valor}", "{valor_anterior}", "{novo_valor}", "{data}", "{hora}", "{dias}", "{dias_restantes}", "{tag}", "{pix}", "{titular}", "{banco}", "{vencimento}"].map((v) => (
                <code key={v} className="rounded-md bg-[rgba(88,101,242,0.16)] px-2 py-1 text-xs font-semibold text-[#c7ccff]">{v}</code>
              ))}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
              {"{valor_anterior}"} e {"{novo_valor}"} são do aviso de reajuste; {"{hora}"} sai como
              23:55, a hora do vencimento; {"{tag}"} é só a tag de perfil do cliente (Tag liberada
              ou Aguardando pagamento). Se o modelo não usar os dados do Pix, a mensagem Pix curta
              (chave, titular e banco) é acrescentada ao final da cobrança — menos na mensagem
              Vence Hoje e no Comprovante de Renovação, que saem exatamente como estão nos modelos,
              sem Pix e sem aviso de reajuste.
            </p>
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            {templateFields.map((t) => (
              <div key={t.id} className={t.tall ? "xl:col-span-2" : undefined}>
                <div className="mb-1.5 flex items-baseline justify-between gap-2">
                  <label htmlFor={t.id} className="text-sm font-medium text-[var(--dim)]">{t.label}</label>
                  <span className="text-xs text-[var(--dim)]">{t.value.length}/2000</span>
                </div>
                <textarea
                  id={t.id}
                  {...t.field}
                  className={`input-dark ${t.tall ? "min-h-44" : "min-h-24"}`}
                  value={t.value}
                  onChange={(e) => t.set(e.target.value)}
                />
                {t.note && <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">{t.note}</p>}
              </div>
            ))}
          </div>
          {saveRow("Salvar mensagens")}
        </SettingsCard>
      </form>

      <div id="cfg-aplicativo" className="scroll-mt-20">
        <AppInstallSection />
      </div>

      <section
        id="cfg-seguranca"
        aria-label="Segurança e acesso"
        className="panel-metal grid scroll-mt-20 content-start gap-4 p-4 sm:p-5"
      >
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[rgba(88,101,242,0.16)] text-[#949cf7]">
            <ShieldCheck className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-xl font-semibold tracking-wide text-white uppercase">
              Segurança e acesso
            </h2>
            <p className="text-sm text-[var(--dim)]">
              A senha protege o painel inteiro: clientes, pagamentos e configurações. Troque se
              você compartilhou a senha com alguém.
            </p>
          </div>
        </div>
        <form onSubmit={submitPw} className="grid content-start gap-4">
          <div>
            <label htmlFor="pw-current" className={labelCls}>Senha atual</label>
            <input id="pw-current" {...FIELDS.changePassword.currentPassword} className="input-dark" type={showPw ? "text" : "password"} value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pw-new" className={labelCls}>Nova senha</label>
              <input id="pw-new" {...FIELDS.changePassword.newPassword} className="input-dark" type={showPw ? "text" : "password"} value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
              {pwStrength !== null && (
                <div className="mt-2">
                  <div className="flex gap-1" aria-hidden>
                    {[1, 2, 3].map((n) => (
                      <span
                        key={n}
                        className={`h-1.5 flex-1 rounded-full ${
                          pwStrength >= n
                            ? pwStrength === 1
                              ? "bg-[#f23f43]"
                              : pwStrength === 2
                                ? "bg-[#f0b232]"
                                : "bg-[#23a559]"
                            : "bg-white/10"
                        }`}
                      />
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-[var(--dim)]">
                    Força da senha: {pwStrength === 1 ? "fraca — use ao menos 6 caracteres" : pwStrength === 2 ? "média" : "forte"}
                  </p>
                </div>
              )}
            </div>
            <div>
              <label htmlFor="pw-confirm" className={labelCls}>Confirmar nova senha</label>
              <input id="pw-confirm" {...FIELDS.changePassword.newPassword} className="input-dark" type={showPw ? "text" : "password"} value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" />
              {confirmPw && newPw !== confirmPw && (
                <p className="mt-1.5 text-xs font-semibold text-[#ff8589]">A confirmação não bate com a nova senha.</p>
              )}
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--dim)] select-none">
            <input
              type="checkbox"
              checked={showPw}
              onChange={(e) => setShowPw(e.target.checked)}
              className="h-4 w-4 accent-[#5865f2]"
            />
            {showPw ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            Mostrar senhas enquanto digito
          </label>
          <FieldError message={pwError} />
          {pwMsg && (
            <p className="flex items-center gap-2 rounded-[10px] border border-[#23a559]/50 bg-[rgba(35,165,89,0.12)] px-3 py-2 text-sm font-semibold text-[#7ee2ae]">
              <Check className="h-4.5 w-4.5 shrink-0" aria-hidden />
              {pwMsg} Use a nova senha na próxima entrada no painel.
            </p>
          )}
          <div>
            <button
              type="submit"
              disabled={changePw.isPending || !currentPw || !newPw || !confirmPw}
              className="inline-flex items-center justify-center gap-2 rounded-[10px] border border-[var(--border)] px-4 py-2.5 font-semibold text-white transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <KeyRound className="h-4.5 w-4.5" aria-hidden />
              {changePw.isPending ? "Alterando…" : "Alterar senha"}
            </button>
          </div>
        </form>
      </section>

      {/* Barra de ação das configurações — o botão Salvar alterações mora
          aqui agora: fixa na parte de baixo da área de configurações,
          acima da barra do aparelho no celular, sempre visível enquanto o
          dono mexe nas opções. Envia o mesmo formulário de sempre
          (form="settings-form"); os botões de salvar de cada cartão e o
          Descartar continuam funcionando como antes. */}
      <div className="sticky bottom-24 z-20 min-w-0 lg:bottom-4">
        <div className="flex items-center gap-2 rounded-2xl border border-[rgba(88,101,242,0.5)] bg-[#1b1b3a]/95 p-2 shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur">
          <div className="flex min-w-0 flex-1 items-center pl-1.5">
            {anyDirty && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#f0b232]">
                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[#f0b232]" aria-hidden />
                <span className="truncate">Alterações não salvas</span>
              </span>
            )}
          </div>
          {anyDirty && (
            <button
              type="button"
              onClick={discard}
              disabled={save.isPending}
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-[var(--dim)] transition hover:bg-white/5 hover:text-white disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">Descartar</span>
            </button>
          )}
          <button
            type="submit"
            form="settings-form"
            disabled={save.isPending || !anyDirty}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5865f2] to-[#7c3aed] px-5 py-2.5 text-sm font-bold text-white shadow-[0_6px_20px_rgba(88,101,242,0.5)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
          >
            {save.isPending ? (
              <RefreshCw className="h-4.5 w-4.5 animate-spin" aria-hidden />
            ) : (
              <Save className="h-4.5 w-4.5" aria-hidden />
            )}
            {save.isPending ? "Salvando…" : "Salvar alterações"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ===========================================================================
// SUPORTE
// ===========================================================================

export function SupportPage({
  token,
  go,
}: {
  token: string;
  go: (p: Page) => void;
}) {
  const settings = useQuery({
    queryKey: ["settings", token],
    queryFn: () => api.getSettings({ token }),
  });
  const s = settings.data;
  const waDigits = (s?.supportWhatsapp ?? "").replace(/\D/g, "");
  const waUrl = waDigits
    ? `https://wa.me/${waDigits.startsWith("55") ? waDigits : `55${waDigits}`}`
    : null;

  const faqs = [
    {
      q: "Como o status do cliente é calculado?",
      a: "Automaticamente pela data de vencimento: vencimento no futuro distante é “Em Dia”, dentro do prazo de antecedência das Configurações é “Em Breve” e data passada é “Atrasado”, com a contagem de dias de atraso.",
    },
    {
      q: "O que acontece quando registro um pagamento?",
      a: "O vencimento do cliente é renovado pelo período do plano dele (a partir de hoje ou do vencimento atual, o que for maior) e o pagamento entra no histórico e nos relatórios. A nota fiscal/recibo daquele pagamento é gerada automaticamente: na tela de confirmação e na página Pagamentos você vê a nota, baixa o arquivo dela e envia ao cliente pelo WhatsApp com o botão “Enviar nota no WhatsApp”.",
    },
    {
      q: "Como envio o Comprovante de Renovação para o cliente?",
      a: "O Comprovante de Renovação é a mensagem de confirmação de pagamento. Quando você confirma um pagamento, a tela de confirmação mostra o botão “Enviar Comprovante de Renovação no WhatsApp”: a mensagem vai para o WhatsApp cadastrado do cliente já preenchida com os dados reais daquele pagamento — nome do cliente, data da renovação (o dia do pagamento), valor pago, plano, status “Assinatura ativa” e próximo vencimento às 23:55. O mesmo botão aparece dentro da nota fiscal de cada pagamento, na página Pagamentos, para reenviar quando precisar. O texto da mensagem é editável em Configurações → Mensagens do WhatsApp. Ele é diferente do comprovante em PDF da aba Clientes, que é o documento do pagamento.",
    },
    {
      q: "Como envio o comprovante de pagamento para o cliente?",
      a: "Na aba Clientes, cada cliente tem o botão verde “Comprovante” no cartão dele (e dentro do detalhe). Ele não é um boleto para pagar: é a prova do pagamento que o cliente já fez e que você já confirmou no painel. Tocando nele, o painel monta o comprovante do pagamento mais recente do cliente — nome, plano, valor pago, data do pagamento, forma de pagamento, assinatura renovada até a nova data e os dados da SOCIAL PRIME BR — em formato de documento PDF. Você pode ver o comprovante, baixar o PDF e tocar em “Enviar comprovante no WhatsApp”: o comprovante vai para o cliente como arquivo/documento (no celular, escolha o WhatsApp na tela de compartilhar; no computador, o PDF é baixado e a conversa abre para anexar o arquivo). O envio fica registrado no histórico de cobranças do cliente. Se o cliente ainda não tem pagamento confirmado, o comprovante só fica disponível depois que o pagamento for registrado.",
    },
    {
      q: "Como funcionam as mensagens de cobrança?",
      a: "O botão “Cobrar” monta a mensagem com nome, plano, valor e vencimento do cliente usando os modelos das Configurações e abre a conversa no WhatsApp. A mensagem “Vence Hoje” é a única separada: ela tem um botão próprio, amarelo, com o símbolo do WhatsApp, logo acima do botão “Cobrar”. Cada envio fica registrado no histórico de cobranças.",
    },
    {
      q: "Excluí um pagamento sem querer. E agora?",
      a: "Ao excluir um pagamento, se o vencimento atual do cliente for o gerado por ele, o vencimento volta automaticamente para a data anterior.",
    },
    {
      q: "Onde vejo os palavrões falados nas salas de voz?",
      a: "Na página Logs (categoria Atendimento, no menu do painel). Quando um cliente ou convidado fala um palavrão numa sala de voz (Geral ou Suporte ao Vivo), a SOCIAL PRIME BR registra na hora no log: quem falou, qual foi o palavrão, a frase dita, a sala, a data e a hora — e a pessoa é banida do canal imediatamente, sem aviso e sem segunda chance. Na página Logs você vê todos os registros, quem está banido agora e pode perdoar um banimento. Você (dono) e a SOCIAL PRIME BR (staff) são imunes: os palavrões de vocês não entram no log nem geram banimento.",
    },
    {
      q: "Como funciona o bot do painel?",
      a: "O bot e a assistente são um sistema só: a SOCIAL PRIME BR, com um cérebro só e os mesmos dados reais do painel. Na Comunidade, ela responde sozinha nos canais #suporte e #conversa-geral quando alguém pergunta sobre planos e preços, Pix e pagamento, suporte ou horários — e a resposta é a mesma que ela dá para você no chat sobre esses assuntos —, recebe quem chega no #boas-vindas com a mensagem de boas-vindas, publica um alerta de moderação automática quando aparece um palavrão em qualquer canal de texto e bloqueia spam (links, menções em massa, flood e mensagens repetidas) antes de ele ser publicado. O anti-spam também protege o dono e a staff (Valter, Equipe, Subdono e Distribuidor): as mensagens que o Valter posta pelo painel nunca são bloqueadas por engano, quem se passa por ele ou pela staff — inclusive anunciando uma chave Pix falsa — é bloqueado, e marcar ele e a staff em massa para incomodar também é bloqueado; essa proteção liga e desliga no Painel do Bot, na seção de anti-spam, onde aparece a lista de quem está protegido. No painel, ela é a assistente do chat (texto e voz) e modera as salas de voz. Tudo que ela faz — na Comunidade e no chat — fica registrado junto no Painel do Bot, a tela separada só do bot (entrada própria na barra lateral, na categoria Bot SOCIAL PRIME BR, e no trilho de ícones), onde você liga/desliga o sistema e cada função (respostas automáticas, boas-vindas, moderação de palavrão, alerta de palavrão e cada proteção anti-spam), edita os textos das respostas automáticas de planos/preços, Pix, suporte e horários, testa o que ela responderia e vê o histórico completo.",
    },
  ];

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <section className="panel-metal p-5 lg:col-span-2">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-[rgba(88,101,242,0.15)] text-[#949cf7]">
            <Headset className="h-5.5 w-5.5" aria-hidden />
          </span>
          <div>
            <SectionTitle>Canais de suporte</SectionTitle>
            <p className="text-sm text-[var(--dim)]">{s?.supportHours || "Horário não informado"}</p>
          </div>
        </div>

        <div className="mt-5 grid gap-3">
          {waUrl ? (
            <a
              href={waUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-3 rounded-[10px] bg-gradient-to-b from-[#2bd95e] to-[#12a63c] px-4 py-3 font-semibold text-white transition hover:brightness-110"
            >
              <WhatsAppIcon className="h-6 w-6 shrink-0" />
              Falar no WhatsApp — {s?.supportWhatsapp}
            </a>
          ) : (
            <p className="rounded-[10px] bg-white/5 px-4 py-3 text-sm text-[var(--dim)]">
              Nenhum WhatsApp de suporte cadastrado.
            </p>
          )}
          {s?.supportEmail ? (
            <a
              href={`mailto:${s.supportEmail}`}
              className="flex items-center gap-3 rounded-[10px] border border-[var(--border)] px-4 py-3 font-semibold text-white transition hover:bg-white/5"
            >
              <Mail className="h-5 w-5 text-[#949cf7]" aria-hidden />
              {s.supportEmail}
            </a>
          ) : (
            <p className="rounded-[10px] bg-white/5 px-4 py-3 text-sm text-[var(--dim)]">
              Nenhum e-mail de suporte cadastrado.
            </p>
          )}
          {s?.pixKey && (
            <div className="rounded-[10px] bg-white/5 px-4 py-3 text-sm text-[var(--dim)]">
              <p>
                Chave Pix: <strong className="text-white">{s.pixKey}</strong>
              </p>
              <p className="mt-1">
                Titular: <strong className="text-white">{s.pixHolder}</strong> · Banco:{" "}
                <strong className="text-white">{s.pixBank}</strong>
              </p>
              {s.pixMessage && (
                <pre className="mt-2 text-xs whitespace-pre-wrap text-[#e9e9f6]">{s.pixMessage}</pre>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={() => go("configuracoes")}
            className="rounded-[10px] border border-[var(--border)] px-4 py-3 font-semibold text-white transition hover:bg-white/5"
          >
            Editar canais em Configurações
          </button>
        </div>
      </section>

      <section className="panel-metal p-5 lg:col-span-3">
        <SectionTitle>Perguntas frequentes</SectionTitle>
        <div className="mt-3 divide-y divide-[var(--border)]">
          {faqs.map((f) => (
            <details key={f.q} className="group py-3">
              <summary className="cursor-pointer font-medium text-white marker:text-[#949cf7]">
                {f.q}
              </summary>
              <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{f.a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

// ===========================================================================
// LOGS — palavrões falados nas salas de voz
// ===========================================================================

function fmtLogDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function LogStatusBadge({ log }: { log: VoiceLog }) {
  if (log.currentlyBanned) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[rgba(242,63,67,0.15)] px-2.5 py-1 text-xs font-bold text-[#ff8589]">
        <Ban className="h-3.5 w-3.5" aria-hidden /> Banido
      </span>
    );
  }
  if (log.banned) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold text-[#b3b3d1]">
        Banido — já perdoado
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[rgba(240,178,50,0.15)] px-2.5 py-1 text-xs font-bold text-[#f0b232]">
      Só registrado
    </span>
  );
}

export function LogsPage({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [channelFilter, setChannelFilter] = useState("todos");
  const [statusFilter, setStatusFilter] = useState("todos");
  const [pardonError, setPardonError] = useState<string | null>(null);

  const logs = useQuery({
    queryKey: ["voice-logs", token],
    queryFn: () => api.listVoiceLogs({ token }),
    refetchInterval: 15000,
  });
  const voiceState = useQuery({
    queryKey: ["voice", token],
    queryFn: () => api.getVoiceState({ token }),
    refetchInterval: 15000,
  });

  const unban = useMutation({
    mutationFn: async (banId: number) =>
      await api.unbanVoiceUser({ token, banId }),
    onSuccess: () => {
      setPardonError(null);
      void queryClient.invalidateQueries();
    },
    onError: (e) =>
      setPardonError(
        e instanceof Error ? e.message : "Não foi possível perdoar.",
      ),
  });

  const data = logs.data;
  const allLogs = data?.logs ?? [];
  const bans = voiceState.data?.bans ?? [];

  const q = search.trim().toLowerCase();
  const visible = allLogs.filter((l) => {
    if (channelFilter !== "todos" && l.channel !== channelFilter) return false;
    if (statusFilter === "banidos" && !l.currentlyBanned) return false;
    if (statusFilter === "perdoados" && !(l.banned && !l.currentlyBanned))
      return false;
    if (
      q &&
      !l.speaker.toLowerCase().includes(q) &&
      !l.word.toLowerCase().includes(q) &&
      !l.transcript.toLowerCase().includes(q)
    )
      return false;
    return true;
  });
  const filtering =
    q !== "" || channelFilter !== "todos" || statusFilter !== "todos";

  const statCard = (label: string, value: number, red?: boolean) => (
    <div className="panel-metal px-4 py-3">
      <p className="text-xs font-bold tracking-wide text-[var(--dim)] uppercase">
        {label}
      </p>
      <p
        className={`font-display mt-1 text-3xl font-bold ${red ? "text-[#ff8589]" : "text-white"}`}
      >
        {logs.isPending ? "…" : value}
      </p>
    </div>
  );

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <SectionTitle>Logs — palavrões nas salas de voz</SectionTitle>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Quando um cliente fala um palavrão numa sala de voz, a SOCIAL
            PRIME BR registra aqui na hora: quem falou, qual palavrão, a sala,
            a data e a hora — e a pessoa é banida do canal imediatamente.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void logs.refetch();
            void voiceState.refetch();
          }}
          className="flex shrink-0 items-center gap-2 rounded-[8px] border border-[var(--border)] px-3 py-2 text-sm font-semibold text-white transition hover:bg-white/5"
        >
          <RefreshCw
            className={`h-4 w-4 ${logs.isFetching ? "animate-spin" : ""}`}
            aria-hidden
          />
          Atualizar
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {statCard("Palavrões registrados", data?.totalProfanities ?? 0)}
        {statCard("Banimentos", data?.totalBanned ?? 0)}
        {statCard("Banidos agora", data?.activeBans ?? 0, (data?.activeBans ?? 0) > 0)}
      </div>

      <p className="flex items-start gap-2 rounded-[8px] bg-[rgba(88,101,242,0.12)] px-4 py-3 text-sm text-[#c7cdfa]">
        <ShieldAlert className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden />
        <span>
          Regra da casa: falou palavrão, é banido na hora — sem aviso e sem
          segunda chance. Você (dono) e a SOCIAL PRIME BR (staff) são imunes:
          os palavrões de vocês não entram no log nem geram banimento.
        </span>
      </p>

      {bans.length > 0 && (
        <section className="panel-metal p-5">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-white">
            <Ban className="h-5 w-5 text-[#ff8589]" aria-hidden />
            Banidos agora — {bans.length}
          </h3>
          <div className="mt-3 grid gap-2">
            {bans.map((b) => (
              <div
                key={b.id}
                className="flex flex-wrap items-center gap-2 rounded-[8px] bg-white/5 px-3 py-2.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-white">
                    {b.name}
                  </span>
                  <span className="block text-xs text-[var(--dim)]">
                    Canal {b.channel === "geral-voz" ? "Geral" : "Suporte ao Vivo"}
                    {b.word ? ` · palavrão: “${b.word}”` : ""} ·{" "}
                    {fmtLogDateTime(b.createdAt)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => unban.mutate(b.id)}
                  disabled={unban.isPending}
                  className="shrink-0 rounded-[6px] bg-[#23a559] px-3 py-1.5 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-50"
                >
                  Perdoar
                </button>
              </div>
            ))}
          </div>
          <FieldError message={pardonError} />
        </section>
      )}

      <section className="panel-metal p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-white">
            <ScrollText className="h-5 w-5 text-[#949cf7]" aria-hidden />
            Registro de palavrões
          </h3>
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:justify-end">
            <div className="relative sm:w-64">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-[#7d7da3]"
                aria-hidden
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome ou palavrão"
                aria-label="Buscar nos logs por nome, palavrão ou frase"
                className="input-dark pr-2 pl-8 text-sm"
              />
            </div>
            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              aria-label="Filtrar logs por sala de voz"
              className="input-dark text-sm sm:w-44"
            >
              <option value="todos">Todas as salas</option>
              <option value="geral-voz">Geral</option>
              <option value="suporte-voz">Suporte ao Vivo</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filtrar logs por situação do banimento"
              className="input-dark text-sm sm:w-44"
            >
              <option value="todos">Todas as situações</option>
              <option value="banidos">Banidos agora</option>
              <option value="perdoados">Banidos — perdoados</option>
            </select>
          </div>
        </div>

        <div className="mt-4 grid gap-2">
          {logs.isPending && (
            <p className="py-6 text-center text-sm text-[var(--dim)]">
              Carregando os logs…
            </p>
          )}
          {logs.isError && (
            <div className="py-6 text-center">
              <p className="text-sm text-[#ff8589]">
                Não foi possível carregar os logs.
              </p>
              <button
                type="button"
                onClick={() => void logs.refetch()}
                className="mt-2 rounded-[6px] border border-[var(--border)] px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/5"
              >
                Tentar novamente
              </button>
            </div>
          )}
          {!logs.isPending && !logs.isError && allLogs.length === 0 && (
            <p className="py-6 text-center text-sm text-[var(--dim)]">
              Nenhum palavrão registrado ainda. Quando alguém falar um palavrão
              numa sala de voz, o registro aparece aqui na hora.
            </p>
          )}
          {!logs.isPending && !logs.isError && allLogs.length > 0 && visible.length === 0 && (
            <p className="py-6 text-center text-sm text-[var(--dim)]">
              Nenhum registro bate com a busca/filtro.{" "}
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setChannelFilter("todos");
                  setStatusFilter("todos");
                }}
                className="font-semibold text-[#949cf7] underline"
              >
                Ver todos os logs
              </button>
            </p>
          )}
          {visible.map((l) => (
            <article
              key={l.id}
              className="rounded-[8px] border border-[var(--border)] bg-[#15152f] px-4 py-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-bold text-white">
                  {l.speaker}
                </span>
                <span className="rounded-full bg-[rgba(242,63,67,0.15)] px-2.5 py-1 text-xs font-bold text-[#ff8589]">
                  “{l.word}”
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-[#e9e9f6]">
                  Sala: {l.channelLabel}
                </span>
                <span className="ml-auto">
                  <LogStatusBadge log={l} />
                </span>
              </div>
              {l.transcript && l.transcript !== l.word && (
                <p className="mt-2 text-sm text-[var(--dim)] italic">
                  Frase dita: “{l.transcript}”
                </p>
              )}
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#7d7da3]">
                <Clock3 className="h-3.5 w-3.5" aria-hidden />
                {fmtLogDateTime(l.createdAt)}
                {l.banned
                  ? " · foi banido(a) do canal por esse palavrão"
                  : " · sem banimento"}
              </p>
            </article>
          ))}
          {filtering && visible.length > 0 && (
            <p className="pt-1 text-center text-xs text-[#7d7da3]">
              Mostrando {visible.length} de {allLogs.length} registro(s).
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
