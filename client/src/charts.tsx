// Sistema de gráficos do painel — gráficos de tamanho médio e simples, um
// por vez em largura total, com os valores escritos direto no gráfico
// (sem grade, sem eixo de valores, sem porcentagens). Dados reais
// de getReports (faturamento por mês, situação dos clientes, recebido x
// pendente). As queries usam a chave ["reports", token], que todas as
// mutações do painel invalidam, então os gráficos atualizam sozinhos ao
// cadastrar cliente, registrar pagamento ou mudar um vencimento.

import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from "recharts";
import { api } from "./api";
import { fmtBRL } from "./lib";

const GREEN = "#22e07a";
const YELLOW = "#ffc531";
const RED = "#ff4757";
const BLURPLE = "#949cf7";

const TOOLTIP_STYLE = {
  background: "#232348",
  border: "1px solid #2a2a52",
  borderRadius: 10,
  color: "#ffffff",
  fontSize: 15,
} as const;

function ChartTitle({ children }: { children: string }) {
  return (
    <h2 className="font-display text-xl font-semibold tracking-wide text-white uppercase sm:text-2xl">
      {children}
    </h2>
  );
}

type Slice = { name: string; value: number; color: string };

// Legenda simples: cor, nome e o número em destaque. Sem porcentagens.
function SliceLegend({
  slices,
  format,
}: {
  slices: Slice[];
  format: (v: number) => string;
}) {
  return (
    <ul className="grid w-full gap-3">
      {slices.map((s) => (
        <li key={s.name} className="flex items-center gap-3">
          <span
            className="h-4 w-4 shrink-0 rounded-[4px]"
            style={{ background: s.color }}
            aria-hidden
          />
          <span className="min-w-0 flex-1 truncate text-sm text-[var(--dim)] sm:text-base">
            {s.name}
          </span>
          <span className="text-xl font-bold text-white sm:text-2xl">
            {format(s.value)}
          </span>
        </li>
      ))}
    </ul>
  );
}

// Pizza de tamanho médio, com o total em destaque no centro.
function BigDonut({
  slices,
  centerValue,
  centerLabel,
  ariaLabel,
  formatTooltip,
}: {
  slices: Slice[];
  centerValue: string;
  centerLabel: string;
  ariaLabel: string;
  formatTooltip: (v: number) => string;
}) {
  const visible = slices.filter((s) => s.value > 0);
  return (
    <div className="flex flex-col items-center gap-4 lg:flex-row lg:gap-8">
      <div
        className="relative h-56 w-full max-w-[320px] shrink-0 sm:h-64"
        role="img"
        aria-label={ariaLabel}
      >
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip
              formatter={(value) => [formatTooltip(Number(value ?? 0)), ""]}
              contentStyle={TOOLTIP_STYLE}
            />
            <Pie
              data={visible}
              dataKey="value"
              nameKey="name"
              innerRadius="62%"
              outerRadius="92%"
              paddingAngle={2}
              stroke="#232348"
              strokeWidth={2}
            >
              {visible.map((s) => (
                <Cell key={s.name} fill={s.color} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="text-center">
            <p className="text-3xl font-bold text-white sm:text-4xl">
              {centerValue}
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {centerLabel}
            </p>
          </div>
        </div>
      </div>
      <div className="w-full min-w-0 flex-1">
        <SliceLegend slices={slices} format={formatTooltip} />
      </div>
    </div>
  );
}

export function ChartsSection({ token }: { token: string }) {
  const reports = useQuery({
    queryKey: ["reports", token],
    queryFn: () => api.getReports({ token }),
  });
  const r = reports.data;

  if (reports.isPending) {
    return (
      <div className="grid gap-5">
        <div className="panel-metal h-[300px] animate-pulse" />
        <div className="panel-metal h-[300px] animate-pulse" />
        <div className="panel-metal h-[300px] animate-pulse" />
      </div>
    );
  }

  if (reports.isError || !r) {
    return (
      <p role="alert" className="rounded-[10px] bg-[rgba(255,71,87,0.12)] px-4 py-3 text-sm text-[#ff8a94]">
        Não foi possível carregar os gráficos.{" "}
        <button type="button" className="underline" onClick={() => void reports.refetch()}>
          Tentar novamente
        </button>
      </p>
    );
  }

  const barData = r.monthly.map((m) => ({
    name: m.label,
    total: m.totalCents / 100,
    pagamentos: m.count,
  }));
  const noRevenue = barData.every((m) => m.total === 0);
  const totalPeriodCents = r.monthly.reduce((s, m) => s + m.totalCents, 0);

  const statusSlices: Slice[] = [
    { name: "Em dia", value: r.emDia, color: GREEN },
    { name: "Próximos do vencimento", value: r.proximos, color: YELLOW },
    { name: "Atrasados", value: r.atrasados, color: RED },
  ];

  const dueSoonCents = Math.max(r.pendingCents - r.overdueCents, 0);
  const moneySlices: Slice[] = [
    { name: "Recebido", value: r.totalReceivedCents, color: GREEN },
    { name: "A vencer", value: dueSoonCents, color: YELLOW },
    { name: "Em atraso", value: r.overdueCents, color: RED },
  ];
  const moneyTotal = moneySlices.reduce((s, x) => s + x.value, 0);

  return (
    <div className="grid gap-5">
      {/* Faturamento — barras de tamanho médio, valor em cima de cada barra */}
      <section className="panel-metal p-4 sm:p-5">
        <ChartTitle>Faturamento — últimos 6 meses</ChartTitle>
        {noRevenue ? (
          <p className="py-6 text-base text-[var(--dim)]">
            Ainda não há pagamentos registrados. O gráfico passa a mostrar o
            faturamento assim que os pagamentos forem lançados.
          </p>
        ) : (
          <>
            <p className="mt-2 text-3xl font-bold text-white sm:text-4xl">
              {fmtBRL(totalPeriodCents)}
              <span className="ml-3 align-middle text-sm font-medium text-[var(--dim)] sm:text-base">
                recebidos no período
              </span>
            </p>
            <div
              className="mt-3 h-56 w-full sm:h-64"
              role="img"
              aria-label="Gráfico de barras do faturamento dos últimos seis meses"
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={{ top: 24, right: 4, left: 4, bottom: 0 }}>
                  <XAxis
                    dataKey="name"
                    tick={{ fill: "#e9e9f6", fontSize: 14, fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                    dy={8}
                  />
                  <Tooltip
                    formatter={(value) => [fmtBRL(Math.round(Number(value ?? 0) * 100)), "Recebido"]}
                    contentStyle={TOOLTIP_STYLE}
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                  />
                  <Bar dataKey="total" fill={BLURPLE} radius={[8, 8, 0, 0]} maxBarSize={64}>
                    <LabelList
                      dataKey="total"
                      position="top"
                      formatter={(value: unknown) => {
                        const v = Number(value ?? 0);
                        return v > 0 ? fmtBRL(Math.round(v * 100)) : "";
                      }}
                      fill="#ffffff"
                      fontSize={13}
                      fontWeight={700}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </section>

      {/* Situação dos clientes — pizza de tamanho médio, um gráfico por vez */}
      <section className="panel-metal p-4 sm:p-5">
        <ChartTitle>Clientes por situação</ChartTitle>
        {r.totalClients === 0 ? (
          <p className="py-6 text-base text-[var(--dim)]">
            Nenhum cliente cadastrado ainda. Cadastre o primeiro cliente
            para ver a divisão entre em dia, próximos do vencimento e
            atrasados.
          </p>
        ) : (
          <div className="mt-3">
            <BigDonut
              slices={statusSlices}
              centerValue={String(r.totalClients)}
              centerLabel={r.totalClients === 1 ? "cliente" : "clientes"}
              ariaLabel={`Gráfico de pizza da situação dos clientes: ${r.emDia} em dia, ${r.proximos} próximos do vencimento e ${r.atrasados} atrasados`}
              formatTooltip={(v) => `${v} cliente(s)`}
            />
          </div>
        )}
      </section>

      {/* Recebido x pendente — pizza de tamanho médio, um gráfico por vez */}
      <section className="panel-metal p-4 sm:p-5">
        <ChartTitle>Recebido x pendente</ChartTitle>
        {moneyTotal === 0 ? (
          <p className="py-6 text-base text-[var(--dim)]">
            Ainda não há valores recebidos nem pendentes. Eles aparecem
            aqui assim que houver clientes e pagamentos.
          </p>
        ) : (
          <div className="mt-3">
            <BigDonut
              slices={moneySlices}
              centerValue={fmtBRL(moneyTotal)}
              centerLabel="no total"
              ariaLabel={`Gráfico de pizza de valores: ${fmtBRL(r.totalReceivedCents)} recebidos, ${fmtBRL(dueSoonCents)} a vencer e ${fmtBRL(r.overdueCents)} em atraso`}
              formatTooltip={(v) => fmtBRL(v)}
            />
          </div>
        )}
      </section>
    </div>
  );
}
