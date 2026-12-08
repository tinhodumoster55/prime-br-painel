// Actions for SOCIAL PRIME BR — Painel de Cobrança.
//
// All data is user-entered through the panel UI and persisted in ctx.db.
// Nothing is seeded: a fresh install starts with zero clients, plans,
// payments and reminders. The only bootstrap state is the access password,
// which the owner creates on first use (stored as a salted SHA-256 hash in
// the settings table). Login issues an in-memory session token that the
// client sends with every data action.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { privileged } from "@space/privileged";
import { asc, desc, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "./schema";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TZ = "America/Sao_Paulo";

function todayStr(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}

function parseDay(s: string): Date {
  const [y = 1970, m = 1, d = 1] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fmtDay(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDays(s: string, n: number): string {
  const d = parseDay(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fmtDay(d);
}

// Calendar-month addition: keeps the SAME day of month in the target
// month (23/12/2026 + 6 months = 23/06/2027). When the target month is
// shorter, the day clamps to its last day (31/01 + 1 month = 28/02).
function addMonths(s: string, months: number): string {
  const d = parseDay(s);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return fmtDay(d);
}

// The standard plan lengths are stored as days (30/90/180/365) but mean
// whole calendar months (1/3/6/12): 180 days is NOT 6 months (it lands
// two days early, e.g. 23/12/2026 + 180d = 21/06/2027 instead of
// 23/06/2027) and 365 days is NOT 12 months. Any other (custom) period
// keeps plain day arithmetic.
function periodMonths(periodDays: number): number | null {
  switch (periodDays) {
    case 30:
      return 1;
    case 90:
      return 3;
    case 180:
      return 6;
    case 365:
      return 12;
    default:
      return null;
  }
}

// Advances a due date by a plan period: calendar months for the standard
// 1/3/6/12-month plans, plain days for custom periods.
function addPeriod(s: string, periodDays: number): string {
  const months = periodMonths(periodDays);
  return months != null ? addMonths(s, months) : addDays(s, periodDays);
}

function diffDays(from: string, to: string): number {
  return Math.round(
    (parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000,
  );
}

// ---------------------------------------------------------------------------
// Prazo do teste — 5 dias úteis para responder/pagar depois que o teste
// (1h, 3h ou 6h) termina. Regra do dono: quem fez o teste e NÃO confirmou
// pagamento tem 5 dias úteis, contados a partir do dia em que o teste
// terminou, para responder. Passado esse prazo sem pagamento, o cliente
// de teste é excluído automaticamente do painel. Quem já pagou (tag
// liberada ou qualquer pagamento registrado) NUNCA é excluído por essa
// regra, e cliente sem teste registrado também nunca é tocado.
// Dias úteis = segunda a sexta (America/Sao_Paulo). O prazo é derivado
// do término do teste — não precisa de coluna nova: a data limite é
// sempre o 5º dia útil depois da data (em São Paulo) do término.
// ---------------------------------------------------------------------------

const TEST_DEADLINE_BUSINESS_DAYS = 5;

function dateStrInTZ(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(
    new Date(ms),
  );
}

function isBusinessDay(dateStr: string): boolean {
  const dow = parseDay(dateStr).getUTCDay();
  return dow >= 1 && dow <= 5;
}

function addBusinessDays(dateStr: string, n: number): string {
  let cur = dateStr;
  let added = 0;
  while (added < n) {
    cur = addDays(cur, 1);
    if (isBusinessDay(cur)) added += 1;
  }
  return cur;
}

// Business days in [from, to] counting both ends; 0 when to < from.
function businessDaysInclusive(from: string, to: string): number {
  if (diffDays(from, to) < 0) return 0;
  let count = 0;
  let cur = from;
  for (;;) {
    if (isBusinessDay(cur)) count += 1;
    if (cur === to) break;
    cur = addDays(cur, 1);
  }
  return count;
}

type TestDeadline = {
  // "YYYY-MM-DD" — último dia do prazo (5º dia útil após o término).
  deadlineDate: string;
  // ISO instant of the end of the deadline day in America/Sao_Paulo
  // (23:59:59 at UTC-3, São Paulo has had no DST since 2019).
  deadlineAt: string;
  businessDaysRemaining: number;
  deadlineExpired: boolean;
};

function testDeadlineOf(testEndsAt: number): TestDeadline {
  const today = todayStr();
  const endDate = dateStrInTZ(testEndsAt);
  const deadlineDate = addBusinessDays(endDate, TEST_DEADLINE_BUSINESS_DAYS);
  const deadlineAt = new Date(
    parseDay(deadlineDate).getTime() + 86_400_000 + 3 * 3_600_000 - 1000,
  ).toISOString();
  let businessDaysRemaining: number;
  if (diffDays(today, endDate) >= 0) {
    // O teste ainda não terminou (ou termina hoje): o prazo inteiro
    // de 5 dias úteis ainda está por vir.
    businessDaysRemaining = TEST_DEADLINE_BUSINESS_DAYS;
  } else if (diffDays(deadlineDate, today) > 0) {
    businessDaysRemaining = 0;
  } else {
    // Contando hoje: no dia do término do prazo falta 1 dia útil.
    businessDaysRemaining = businessDaysInclusive(today, deadlineDate);
  }
  return {
    deadlineDate,
    deadlineAt,
    businessDaysRemaining,
    deadlineExpired: diffDays(deadlineDate, today) > 0,
  };
}

// Exclusão automática do cliente de teste com o prazo vencido. Roda no
// começo das leituras principais do painel (listClients, getDashboard,
// askAssistant e na ação própria cleanupExpiredTestClients): é assim que
// o painel "acorda" e aplica a regra toda vez que o dono abre o painel.
// Um cliente só é excluído quando TODAS estas condições são verdade:
//   1. tem um teste registrado (1h, 3h ou 6h) já terminado;
//   2. a tag do perfil NÃO está liberada;
//   3. não existe NENHUM pagamento registrado para ele;
//   4. hoje (America/Sao_Paulo) já passou da data limite de 5 dias úteis.
// Cliente que pagou ou que nunca fez teste nunca entra na lista.
// Cada exclusão fica registrada no histórico do sistema (bot_events,
// kind "sistema"), igual às outras ações automáticas do painel.
// Nunca lança erro para quem chamou: se algo falhar, a leitura segue e
// a exclusão é tentada de novo na próxima abertura do painel.
async function purgeExpiredTestClients(ctx: Ctx): Promise<string[]> {
  try {
    const db = ctx.db<typeof schema>();
    const rows = await db.select().from(schema.clients);
    const candidates = rows.filter(
      (r) =>
        r.testHours != null &&
        r.testStartedAt != null &&
        r.testEndsAt != null &&
        r.testEndsAt <= Date.now() &&
        r.tagStatus !== "liberada",
    );
    if (candidates.length === 0) return [];
    const paymentRows = await db.select().from(schema.payments);
    const paidClientIds = new Set(paymentRows.map((p) => p.clientId));
    const expired = candidates.filter((r) => {
      if (paidClientIds.has(r.id)) return false;
      if (r.testEndsAt == null) return false;
      return testDeadlineOf(r.testEndsAt).deadlineExpired;
    });
    const deletedNames: string[] = [];
    for (const row of expired) {
      await db.delete(schema.clients).where(eq(schema.clients.id, row.id));
      deletedNames.push(row.name);
      try {
        await logBotEvent(
          ctx,
          "sistema",
          "",
          `Prazo de teste encerrado: ${row.name}`,
          `${row.name} fez o teste de ${row.testHours ?? "?"}h, não confirmou pagamento e não respondeu no prazo de ${TEST_DEADLINE_BUSINESS_DAYS} dias úteis (limite ${row.testEndsAt != null ? fmtDateBR(testDeadlineOf(row.testEndsAt).deadlineDate) : ""}). Cliente de teste excluído automaticamente do painel.`,
        );
      } catch {
        // O registro no histórico é best-effort: a exclusão já aconteceu.
      }
    }
    if (deletedNames.length > 0) ctx.invalidateQueries();
    return deletedNames;
  } catch {
    return [];
  }
}

function fmtDateBR(s: string): string {
  const [y = "", m = "", d = ""] = s.split("-");
  return `${d}/${m}/${y}`;
}

function fmtBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

type ClientStatus = "em_dia" | "proximo" | "atrasado";

function clientStatus(
  dueDate: string,
  today: string,
  dueSoonDays: number,
): { status: ClientStatus; daysLate: number; daysUntilDue: number } {
  const daysUntilDue = diffDays(today, dueDate);
  if (daysUntilDue < 0) {
    return { status: "atrasado", daysLate: -daysUntilDue, daysUntilDue };
  }
  if (daysUntilDue <= dueSoonDays) {
    return { status: "proximo", daysLate: 0, daysUntilDue };
  }
  return { status: "em_dia", daysLate: 0, daysUntilDue };
}

function digitsOnly(s: string): string {
  return s.replace(/\D/g, "");
}

function waPhone(raw: string): string {
  const d = digitsOnly(raw);
  if (d.startsWith("55") && d.length >= 12) return d;
  return `55${d}`;
}

// Price-adjustment (reajuste) notice for a client whose value changed:
// states the old and the new value. Empty when there is no pending
// adjustment (previousAmountCents unset or equal to the current value).
function adjustmentNotice(row: {
  amountCents: number;
  previousAmountCents: number | null;
}): string {
  const prev = row.previousAmountCents;
  if (prev == null || prev === row.amountCents) return "";
  return `📢 Reajuste: sua assinatura passa de ${fmtBRL(prev)} para ${fmtBRL(row.amountCents)} neste vencimento.`;
}

// ---------------------------------------------------------------------------
// Settings (key/value) + auth
// ---------------------------------------------------------------------------

// Short, direct WhatsApp templates (owner asked for much shorter messages).
// They keep {nome}, {plano}, {valor} and {data}; the Pix block (key, holder,
// bank) is appended by sendReminder/sendPix when missing.
const DEFAULT_TEMPLATES: Record<string, string> = {
  lembrete:
    "🔔 Olá, {nome}! Sua assinatura {plano} de {valor} vence em {data}. — SOCIAL PRIME BR",
  vencimento:
    "📅 Olá, {nome}! {plano} vence em {data} — {valor}. Pague antes do vencimento para não interromper. — SOCIAL PRIME BR",
  cobranca:
    "💳 Olá, {nome}! Sua assinatura {plano} de {valor} (venc. {data}) está pendente. Pode regularizar? — SOCIAL PRIME BR",
  vencida:
    "⚠️ Olá, {nome}! Sua assinatura {plano} venceu em {data} — {valor} em aberto há {dias} dia(s). Regularize para reativar. — SOCIAL PRIME BR",
  atraso:
    "🚨 Olá, {nome}! Pagamento atrasado: {plano}, {valor}, venc. {data} ({dias} dia(s) de atraso). Regularize para evitar suspensão. — SOCIAL PRIME BR",
  tres_dias:
    "⏳ Olá, {nome}! {plano} vence em 3 dias ({data}) — {valor}. Antecipe e garanta seu acesso. — SOCIAL PRIME BR",
  quatro_dias:
    "⏰ Olá, {nome}! {plano} vence em 4 dias ({data}) — {valor}. Antecipe e garanta seu acesso. — SOCIAL PRIME BR",
  // "Vence Hoje" model sent by the owner (Cassandra example), EXACTLY as
  // he sent it: three lines only — client, due date/time and the VENCE
  // HOJE status. No plan, no value, no Pix, no reajuste notice (the
  // sendReminder handler also skips both appends for this kind).
  vence_hoje:
    "👤 Cliente: {nome}\n📅 Vencimento: {data} às {hora}\n⚠️ Status: VENCE HOJE",
  // "Comprovante de Renovação" — the payment-CONFIRMATION message the
  // owner modeled (Ribeiro example), sent to the client on WhatsApp when
  // a payment is confirmed (sendRenewalConfirmation). Filled from the
  // payment's real data: {nome} = client, {data} = renewal date (the
  // payment date), {valor} = amount paid, {plano} = plan, {vencimento} =
  // next due date and {hora} = 23:55, so "{vencimento} às {hora}:00"
  // renders "27/12/2026 às 23:55:00" exactly as in his model. Like
  // vence_hoje it goes out exactly as written: no Pix block and no
  // reajuste notice are ever appended to a confirmation.
  renovacao:
    "⭐ SOCIAL PRIME BR ⭐\n\n🧾 COMPROVANTE DE RENOVAÇÃO\n\n👤 Cliente: {nome}\n📅 Data da renovação: {data}\n💰 Valor pago: {valor}\n📦 Plano: {plano}\n✅ Status: Assinatura ativa\n🏷️ Tag do perfil: {tag}\n🗓️ Próximo vencimento: {vencimento} às {hora}:00\n\nA Social Prime BR agradece pela preferência! 🤝📺",
};

// Previous long emoji defaults. Stored settings still holding exactly one
// of these were never customized by the owner, so they are upgraded in
// place to the short defaults above; any edited text is left untouched.
const PREVIOUS_EMOJI_TEMPLATES: Record<string, string> = {
  lembrete:
    "👋 Olá, {nome}! 🔔 Passando para lembrar que sua assinatura {plano} no valor de {valor} vence em {data}. Qualquer dúvida, é só chamar por aqui. Obrigado pela preferência! 👑 — SOCIAL PRIME BR",
  vencimento:
    "👋 Olá, {nome}! 📅 Sua assinatura {plano} vence em {data} e o valor é {valor}. Para evitar a interrupção do serviço, faça o pagamento antes do vencimento. 👑 — SOCIAL PRIME BR",
  cobranca:
    "👋 Olá, {nome}! 💳 Identificamos que sua assinatura {plano} no valor de {valor}, com vencimento em {data}, está pendente. Pode nos ajudar a regularizar? Qualquer dúvida, estamos à disposição. 👑 — SOCIAL PRIME BR",
  vencida:
    "👋 Olá, {nome}! ⚠️ Sua assinatura {plano} venceu em {data} e o valor de {valor} está em aberto há {dias} dia(s). Para reativar seu acesso, regularize o pagamento o quanto antes. 👑 — SOCIAL PRIME BR",
  atraso:
    "👋 Olá, {nome}! 🚨 Seu pagamento da assinatura {plano} no valor de {valor} está atrasado — o vencimento foi em {data} e já são {dias} dia(s) de atraso. Para evitar a suspensão do serviço, regularize o quanto antes, por favor. Qualquer dúvida, é só chamar por aqui. 👑 — SOCIAL PRIME BR",
  tres_dias:
    "👋 Olá, {nome}! ⏳ Passando para avisar que sua assinatura {plano} vence em 3 dias, no dia {data}, no valor de {valor}. Antecipe o pagamento e garanta seu acesso sem interrupção. Obrigado pela preferência! 👑 — SOCIAL PRIME BR",
  quatro_dias:
    "👋 Olá, {nome}! ⏰ Passando para avisar que sua assinatura {plano} vence em 4 dias, no dia {data}, no valor de {valor}. Antecipe o pagamento e garanta seu acesso sem interrupção. Obrigado pela preferência! 👑 — SOCIAL PRIME BR",
  // First "Vence Hoje" default shipped with an extra plan/value line the
  // owner rejected; stored settings still holding it are upgraded to the
  // exact 3-line model he sent.
  vence_hoje:
    "👤 Cliente: {nome}\n📅 Vencimento: {data} às {hora}\n💳 {plano} — {valor}\n⚠️ Status: VENCE HOJE",
};

const PREVIOUS_PIX_MESSAGE =
  "💳 Pagamento via Pix:\n🔑 Chave Pix: socialprimebr12@gmail.com\n👤 Titular: Valter A Borges\n🏦 Banco: Mercado Pago";

// Previous (pre-emoji) default texts. Stored settings still holding exactly
// one of these were never customized by the owner, so they are upgraded in
// place to the emoji versions above; any edited text is left untouched.
const OLD_DEFAULT_TEMPLATES: Record<string, string> = {
  lembrete:
    "Olá, {nome}! Passando para lembrar que sua assinatura {plano} no valor de {valor} vence em {data}. Qualquer dúvida, é só chamar por aqui. Obrigado pela preferência! — SOCIAL PRIME BR",
  vencimento:
    "Olá, {nome}! Sua assinatura {plano} vence em {data} e o valor é {valor}. Para evitar a interrupção do serviço, faça o pagamento antes do vencimento. — SOCIAL PRIME BR",
  cobranca:
    "Olá, {nome}! Identificamos que sua assinatura {plano} no valor de {valor}, com vencimento em {data}, está pendente. Pode nos ajudar a regularizar? Qualquer dúvida, estamos à disposição. — SOCIAL PRIME BR",
  vencida:
    "Olá, {nome}! Sua assinatura {plano} venceu em {data} e o valor de {valor} está em aberto há {dias} dia(s). Para reativar seu acesso, regularize o pagamento o quanto antes. — SOCIAL PRIME BR",
  atraso:
    "Olá, {nome}! Seu pagamento da assinatura {plano} no valor de {valor} está atrasado — o vencimento foi em {data} e já são {dias} dia(s) de atraso. Para evitar a suspensão do serviço, regularize o quanto antes, por favor. Qualquer dúvida, é só chamar por aqui. — SOCIAL PRIME BR",
  tres_dias:
    "Olá, {nome}! Passando para avisar que sua assinatura {plano} vence em 3 dias, no dia {data}, no valor de {valor}. Antecipe o pagamento e garanta seu acesso sem interrupção. Obrigado pela preferência! — SOCIAL PRIME BR",
  quatro_dias:
    "Olá, {nome}! Passando para avisar que sua assinatura {plano} vence em 4 dias, no dia {data}, no valor de {valor}. Antecipe o pagamento e garanta seu acesso sem interrupção. Obrigado pela preferência! — SOCIAL PRIME BR",
};

const OLD_DEFAULT_PIX_MESSAGE =
  "Pagamento via Pix:\nChave Pix: socialprimebr12@gmail.com\nTitular: Valter A Borges\nBanco: Mercado Pago";

const DEFAULT_PIX_MESSAGE =
  "💳 Pix: socialprimebr12@gmail.com\nTitular: Valter A Borges\nBanco: Mercado Pago";

const SETTING_DEFAULTS: Record<string, string> = {
  company_name: "SOCIAL PRIME BR",
  support_whatsapp: "",
  support_email: "",
  support_hours: "Segunda a sábado, das 9h às 18h",
  due_soon_days: "5",
  pix_key: "socialprimebr12@gmail.com",
  pix_holder: "Valter A Borges",
  pix_bank: "Mercado Pago",
  pix_message: DEFAULT_PIX_MESSAGE,
  tpl_lembrete: DEFAULT_TEMPLATES.lembrete ?? "",
  tpl_vencimento: DEFAULT_TEMPLATES.vencimento ?? "",
  tpl_cobranca: DEFAULT_TEMPLATES.cobranca ?? "",
  tpl_vencida: DEFAULT_TEMPLATES.vencida ?? "",
  tpl_atraso: DEFAULT_TEMPLATES.atraso ?? "",
  tpl_tres_dias: DEFAULT_TEMPLATES.tres_dias ?? "",
  tpl_quatro_dias: DEFAULT_TEMPLATES.quatro_dias ?? "",
  tpl_vence_hoje: DEFAULT_TEMPLATES.vence_hoje ?? "",
  tpl_renovacao: DEFAULT_TEMPLATES.renovacao ?? "",
  // Bot system switches (SOCIAL PRIME BR is the main bot): all ON by
  // default; the owner controls them on the Bot page.
  bot_enabled: "1",
  bot_auto_reply: "1",
  bot_moderation: "1",
  bot_profanity_alert: "1",
  bot_welcome: "1",
  // Textos editáveis das respostas automáticas (Painel do Bot): vazio =
  // texto automático montado dos dados reais do painel (planos, Pix,
  // suporte e horários). Quando o dono escreve um texto, ele vira a
  // resposta — com os códigos {planos}, {chave_pix}, {titular},
  // {banco}, {horario} e {whatsapp} trocados pelos dados reais na hora
  // de responder. Vale para a Comunidade E para o chat (cérebro único).
  bot_reply_plans: "",
  bot_reply_pix: "",
  bot_reply_support: "",
  bot_reply_hours: "",
  // Anti-spam protections (Comunidade): each one switchable on the Bot
  // page, all ON by default. A blocked message is never saved.
  bot_antispam_links: "1",
  bot_antispam_mentions: "1",
  bot_antispam_flood: "1",
  bot_antispam_repeat: "1",
  // Proteção do dono e da staff no anti-spam (ligada por padrão): quem
  // posta pelo painel é o dono (Valter, autenticado), então a mensagem
  // dele NUNCA é bloqueada; e mensagem de membro se passando pelo dono
  // ou pela staff (Equipe/Subdono/Distribuidor), anunciando chave Pix
  // falsa ou marcando o dono/staff em massa é bloqueada.
  bot_antispam_protect_staff: "1",
  // Community tags (Configurações da Comunidade): the "Equipe",
  // "Subdono" and "Distribuidor" tags are hand-managed — comma-separated
  // lists of client ids the owner marked by hand (staff / sub-owner /
  // distributor). Every other tag (DONO, BOT, Em dia, Vence em breve,
  // Atrasados) is automatic, derived from the panel's real data.
  community_staff: "",
  community_subdono: "",
  community_distribuidor: "",
};

const DEFAULT_PLANS: { name: string; priceCents: number; periodDays: number }[] = [
  { name: "1 MÊS", priceCents: 3500, periodDays: 30 },
  { name: "3 MESES", priceCents: 7500, periodDays: 90 },
  { name: "6 MESES", priceCents: 12000, periodDays: 180 },
  { name: "12 MESES", priceCents: 30000, periodDays: 365 },
];

function normalizePlanKey(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase();
}

async function ensureDefaultPlans(ctx: Ctx): Promise<void> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.plans);
  const byKey = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const key = normalizePlanKey(row.name);
    if (!byKey.has(key)) byKey.set(key, row);
  }
  let changed = false;
  for (const def of DEFAULT_PLANS) {
    const key = normalizePlanKey(def.name);
    const existing = byKey.get(key);
    if (existing) {
      if (
        existing.priceCents !== def.priceCents ||
        existing.periodDays !== def.periodDays ||
        existing.active !== 1 ||
        existing.name !== def.name
      ) {
        await db
          .update(schema.plans)
          .set({
            name: def.name,
            priceCents: def.priceCents,
            periodDays: def.periodDays,
            active: 1,
          })
          .where(eq(schema.plans.id, existing.id));
        changed = true;
      }
    } else {
      await db.insert(schema.plans).values({
        name: def.name,
        priceCents: def.priceCents,
        periodDays: def.periodDays,
        active: 1,
        createdAt: Date.now(),
      });
      changed = true;
    }
  }
  if (changed) ctx.invalidateQueries();
}

async function ensurePixSettings(ctx: Ctx): Promise<void> {
  // Keep the company's Pix data registered as requested.
  await setSetting(ctx, "pix_key", "socialprimebr12@gmail.com");
  await setSetting(ctx, "pix_holder", "Valter A Borges");
  await setSetting(ctx, "pix_bank", "Mercado Pago");
  await setSetting(ctx, "pix_message", DEFAULT_PIX_MESSAGE);
}

// Upgrades stored WhatsApp templates that still hold an exact previous
// default text (pre-emoji or the long emoji version) to the current short
// defaults, and the stored Pix message when it is still a previous default.
// Templates the owner edited in Configurações are never overwritten.
// Comprovante de Renovação ANTES da linha da tag do perfil: painéis que
// ainda guardam exatamente este modelo (nunca editado pelo dono) são
// atualizados para o modelo atual, que inclui "🏷️ Tag do perfil: {tag}".
const PREVIOUS_RENOVACAO_WITHOUT_TAG =
  "⭐ SOCIAL PRIME BR ⭐\n\n🧾 COMPROVANTE DE RENOVAÇÃO\n\n👤 Cliente: {nome}\n📅 Data da renovação: {data}\n💰 Valor pago: {valor}\n📦 Plano: {plano}\n✅ Status: Assinatura ativa\n🗓️ Próximo vencimento: {vencimento} às {hora}:00\n\nA Social Prime BR agradece pela preferência! 🤝📺";

/** Rótulo da TAG DE PERFIL do cliente (só ela vai no comprovante — nunca
 *  Equipe, Subdono, Distribuidor, DONO ou BOT). */
function profileTagLabel(tagStatus: string | null | undefined): string {
  return tagStatus === "liberada" ? "Tag liberada" : "Aguardando pagamento";
}

async function ensureEmojiTemplates(ctx: Ctx): Promise<void> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.settings);
  const stored = new Map(rows.map((r) => [r.key, r.value]));
  for (const previous of [OLD_DEFAULT_TEMPLATES, PREVIOUS_EMOJI_TEMPLATES]) {
    for (const [kind, oldText] of Object.entries(previous)) {
      const key = `tpl_${kind}`;
      if (stored.get(key) === oldText) {
        await setSetting(ctx, key, DEFAULT_TEMPLATES[kind] ?? oldText);
      }
    }
  }
  if (stored.get("tpl_renovacao") === PREVIOUS_RENOVACAO_WITHOUT_TAG) {
    await setSetting(ctx, "tpl_renovacao", DEFAULT_TEMPLATES.renovacao ?? "");
  }
  if (
    stored.get("pix_message") === OLD_DEFAULT_PIX_MESSAGE ||
    stored.get("pix_message") === PREVIOUS_PIX_MESSAGE
  ) {
    await setSetting(ctx, "pix_message", DEFAULT_PIX_MESSAGE);
  }
}

async function getSettingMap(ctx: Ctx): Promise<Record<string, string>> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.settings);
  const map: Record<string, string> = { ...SETTING_DEFAULTS };
  for (const row of rows) map[row.key] = row.value;
  return map;
}

async function setSetting(ctx: Ctx, key: string, value: string): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db
    .insert(schema.settings)
    .values({ key, value })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: { value },
    });
}

async function hashPassword(
  ctx: Ctx,
  password: string,
  salt: string,
): Promise<string> {
  const { hex } = await ctx.executePrivileged(privileged.sha256, {
    text: `${salt}:${password}`,
  });
  return hex;
}

async function randomHex(ctx: Ctx, bytes: number): Promise<string> {
  const { hex } = await ctx.executePrivileged(privileged.cryptoRandom, {
    bytes,
  });
  return hex;
}

// In-memory sessions: token -> expiry (epoch ms). Tokens live 30 days.
const sessions = new Map<string, number>();
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

async function issueToken(ctx: Ctx): Promise<string> {
  const token = await randomHex(ctx, 24);
  sessions.set(token, Date.now() + SESSION_MS);
  return token;
}

function requireAuth(token: string): void {
  const exp = sessions.get(token);
  if (!exp || exp < Date.now()) {
    if (exp) sessions.delete(token);
    throw new Error("Sessão expirada. Faça login novamente.");
  }
}

// ---------------------------------------------------------------------------
// Shared response shapes
// ---------------------------------------------------------------------------

const clientOut = z.object({
  id: z.number(),
  name: z.string(),
  whatsapp: z.string(),
  planId: z.number().nullable(),
  planName: z.string(),
  amountCents: z.number(),
  previousAmountCents: z.number().nullable(),
  // Tag do perfil do cliente: "aguardando_pagamento" desde o cadastro
  // até o primeiro pagamento confirmado; depois "liberada".
  tagStatus: z.enum(["aguardando_pagamento", "liberada"]),
  startDate: z.string(),
  dueDate: z.string(),
  periodDays: z.number(),
  // Teste gratuito liberado pelo dono (1h, 3h ou 6h): qual teste foi
  // escolhido, quando começou e quando termina (ISO com hora), se ainda
  // está valendo e quanto tempo falta. Null = nenhum teste registrado.
  // O teste não é pagamento: não altera dueDate nem tagStatus.
  // Junto vai o PRAZO de 5 dias úteis que começa quando o teste termina:
  // deadlineDate ("YYYY-MM-DD") é o último dia para o cliente responder
  // e pagar, deadlineAt é o fim desse dia, businessDaysRemaining é
  // quantos dias úteis ainda faltam e deadlineExpired diz se o prazo
  // já venceu (nesse caso o cliente sem pagamento é excluído
  // automaticamente na próxima leitura do painel — ver
  // purgeExpiredTestClients). Cliente que já pagou nunca é excluído.
  test: z
    .object({
      hours: z.number(),
      startedAt: z.string(),
      endsAt: z.string(),
      active: z.boolean(),
      remainingMs: z.number(),
      deadlineDate: z.string(),
      deadlineAt: z.string(),
      businessDaysRemaining: z.number(),
      deadlineExpired: z.boolean(),
    })
    .nullable(),
  notes: z.string(),
  status: z.enum(["em_dia", "proximo", "atrasado"]),
  daysLate: z.number(),
  daysUntilDue: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

type ClientRow = typeof schema.clients.$inferSelect;

function toClientOut(
  row: ClientRow,
  today: string,
  dueSoonDays: number,
): z.infer<typeof clientOut> {
  const s = clientStatus(row.dueDate, today, dueSoonDays);
  return {
    id: row.id,
    name: row.name,
    whatsapp: row.whatsapp,
    planId: row.planId,
    planName: row.planName,
    amountCents: row.amountCents,
    previousAmountCents: row.previousAmountCents ?? null,
    tagStatus: row.tagStatus ?? "aguardando_pagamento",
    startDate: row.startDate,
    dueDate: row.dueDate,
    periodDays: row.periodDays,
    test:
      row.testHours != null && row.testStartedAt != null && row.testEndsAt != null
        ? (() => {
            const deadline = testDeadlineOf(row.testEndsAt);
            return {
              hours: row.testHours,
              startedAt: new Date(row.testStartedAt).toISOString(),
              endsAt: new Date(row.testEndsAt).toISOString(),
              active: row.testEndsAt > Date.now(),
              remainingMs: Math.max(0, row.testEndsAt - Date.now()),
              deadlineDate: deadline.deadlineDate,
              deadlineAt: deadline.deadlineAt,
              businessDaysRemaining: deadline.businessDaysRemaining,
              deadlineExpired: deadline.deadlineExpired,
            };
          })()
        : null,
    notes: row.notes,
    status: s.status,
    daysLate: s.daysLate,
    daysUntilDue: s.daysUntilDue,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

const planOut = z.object({
  id: z.number(),
  name: z.string(),
  priceCents: z.number(),
  periodDays: z.number(),
  active: z.boolean(),
});

const paymentOut = z.object({
  id: z.number(),
  clientId: z.number(),
  clientName: z.string(),
  amountCents: z.number(),
  method: z.string(),
  paidAt: z.string(),
  previousDueDate: z.string(),
  newDueDate: z.string(),
  notes: z.string(),
  createdAt: z.string(),
  // True when this payment's amount was already transferred into the
  // PC Gamer cofrinho (a pc_gamer_entries row exists for it).
  inPcGamer: z.boolean(),
  // Formatted number of the nota fiscal/recibo generated automatically
  // for this payment ("NF-0001"), or null when it has none.
  receiptNumber: z.string().nullable(),
});

// Nota fiscal / recibo of a payment — generated automatically when the
// payment is confirmed (registerPayment). The `text` is the full receipt
// exactly as it is shown in the panel, downloaded and sent on WhatsApp.
const receiptOut = z.object({
  id: z.number(),
  paymentId: z.number(),
  number: z.string(),
  clientId: z.number(),
  clientName: z.string(),
  planName: z.string(),
  amountCents: z.number(),
  method: z.string(),
  paidAt: z.string(),
  newDueDate: z.string(),
  companyName: z.string(),
  pixKey: z.string(),
  pixHolder: z.string(),
  pixBank: z.string(),
  // Tag DE PERFIL do cliente (aguardando_pagamento | liberada) — é só
  // esta tag que aparece no comprovante e na nota fiscal, junto com os
  // demais dados do pagamento. Nenhuma outra tag (Equipe, Subdono,
  // Distribuidor, DONO, BOT) entra no comprovante.
  tagStatus: z.enum(["aguardando_pagamento", "liberada"]),
  createdAt: z.string(),
  text: z.string(),
});

type ReceiptRow = typeof schema.receipts.$inferSelect;
type PaymentRow = typeof schema.payments.$inferSelect;

function receiptNumberLabel(n: number): string {
  return `NF-${String(n).padStart(4, "0")}`;
}

function buildReceiptText(r: {
  number: number;
  clientName: string;
  planName: string;
  amountCents: number;
  method: string;
  paidAt: string;
  newDueDate: string;
  companyName: string;
  pixKey: string;
  pixHolder: string;
  pixBank: string;
  tagStatus?: string | null;
}): string {
  const company = r.companyName.trim() || "SOCIAL PRIME BR";
  const lines = [
    `🧾 NOTA FISCAL / RECIBO ${receiptNumberLabel(r.number)}`,
    `👑 ${company}`,
    "",
    `👤 Cliente: ${r.clientName}`,
    `💳 Plano: ${r.planName || "Assinatura"}`,
    `💰 Valor: ${fmtBRL(r.amountCents)}`,
    `📅 Data do pagamento: ${fmtDateBR(r.paidAt)}`,
    `💵 Forma de pagamento: ${r.method}`,
    `🏷️ Tag do perfil: ${profileTagLabel(r.tagStatus)}`,
    `🔄 Novo vencimento: ${fmtDateBR(r.newDueDate)}`,
  ];
  const pixLines: string[] = [];
  if (r.pixKey) pixLines.push(`Pix: ${r.pixKey}`);
  if (r.pixHolder) pixLines.push(`Titular: ${r.pixHolder}`);
  if (r.pixBank) pixLines.push(`Banco: ${r.pixBank}`);
  if (pixLines.length > 0) lines.push("", ...pixLines);
  lines.push("", "✅ Pagamento confirmado. Obrigado pela preferência! 👑");
  return lines.join("\n");
}

function toReceiptOut(
  row: ReceiptRow,
  tagStatus: "aguardando_pagamento" | "liberada" = "liberada",
): z.infer<typeof receiptOut> {
  // A nota/comprovante só existe para um pagamento CONFIRMADO, e o
  // pagamento confirmado libera a tag de perfil — por isso o padrão é
  // "liberada"; quem tem o cliente em mãos passa o tagStatus real dele.
  return {
    id: row.id,
    paymentId: row.paymentId,
    number: receiptNumberLabel(row.number),
    clientId: row.clientId,
    clientName: row.clientName,
    planName: row.planName,
    amountCents: row.amountCents,
    method: row.method,
    paidAt: row.paidAt,
    newDueDate: row.newDueDate,
    companyName: row.companyName,
    pixKey: row.pixKey,
    pixHolder: row.pixHolder,
    pixBank: row.pixBank,
    tagStatus,
    createdAt: new Date(row.createdAt).toISOString(),
    text: buildReceiptText({ ...row, tagStatus }),
  };
}

// Creates the nota fiscal/recibo for a payment if it does not have one
// yet (idempotent — payment_id is UNIQUE). The number is the next
// sequential one. Company/Pix data is snapshotted from the settings.
async function ensureReceiptForPayment(
  ctx: Ctx,
  payment: PaymentRow,
  planName: string,
  map: Record<string, string>,
): Promise<ReceiptRow> {
  const db = ctx.db<typeof schema>();
  const existing = await db
    .select()
    .from(schema.receipts)
    .where(eq(schema.receipts.paymentId, payment.id))
    .limit(1);
  if (existing[0]) return existing[0];
  const all = await db.select({ number: schema.receipts.number }).from(schema.receipts);
  const nextNumber = all.reduce((max, r) => Math.max(max, r.number), 0) + 1;
  const inserted = await db
    .insert(schema.receipts)
    .values({
      paymentId: payment.id,
      number: nextNumber,
      clientId: payment.clientId,
      clientName: payment.clientName,
      planName,
      amountCents: payment.amountCents,
      method: payment.method,
      paidAt: payment.paidAt,
      newDueDate: payment.newDueDate,
      companyName: (map.company_name ?? "SOCIAL PRIME BR").trim() || "SOCIAL PRIME BR",
      pixKey: (map.pix_key ?? "").trim(),
      pixHolder: (map.pix_holder ?? "").trim(),
      pixBank: (map.pix_bank ?? "").trim(),
      createdAt: Date.now(),
    })
    .returning();
  const row = inserted[0];
  if (!row) throw new Error("Não foi possível gerar a nota fiscal do pagamento.");
  return row;
}

// Comprovante de pagamento — the proof of a payment the client ALREADY
// made and that is confirmed in the panel (NOT a boleto to pay). It is
// built from the receipt of the client's most recent registered payment,
// which snapshots exactly what the comprovante shows: client name, plan,
// amount paid, payment date, payment method, the renewed due date and the
// SOCIAL PRIME BR data.

// Short caption that travels WITH the comprovante PDF file when it is
// sent on WhatsApp as a document (the panel shares the PDF and this text
// together). Also the text of the wa.me fallback link and of the history
// entry.
function buildComprovanteCaption(
  r: ReceiptRow,
  tagStatus: "aguardando_pagamento" | "liberada" = "liberada",
): string {
  const company = r.companyName.trim() || "SOCIAL PRIME BR";
  const lines = [
    `✅ Comprovante de pagamento — ${company}`,
    `👤 Cliente: ${r.clientName}`,
    `💳 Plano: ${r.planName || "Assinatura"}`,
    `💰 Valor pago: ${fmtBRL(r.amountCents)}`,
    `📅 Data do pagamento: ${fmtDateBR(r.paidAt)}`,
    `💵 Forma de pagamento: ${r.method}`,
    `🏷️ Tag do perfil: ${profileTagLabel(tagStatus)}`,
    `🔄 Assinatura renovada até: ${fmtDateBR(r.newDueDate)}`,
    "Segue o comprovante em arquivo (PDF). Obrigado pela preferência! 👑",
  ];
  return lines.join("\n");
}

// The receipt of the client's most recently registered (confirmed)
// payment — the comprovante is built from it. Null when the client has
// no payment yet: sem pagamento confirmado, não há comprovante.
async function latestPaymentReceipt(
  ctx: Ctx,
  client: ClientRow,
  map: Record<string, string>,
): Promise<ReceiptRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.payments)
    .where(eq(schema.payments.clientId, client.id))
    .orderBy(desc(schema.payments.id))
    .limit(1);
  const payment = rows[0];
  if (!payment) return null;
  return ensureReceiptForPayment(ctx, payment, client.planName, map);
}

const reminderOut = z.object({
  id: z.number(),
  clientId: z.number(),
  clientName: z.string(),
  kind: z.string(),
  message: z.string(),
  sentAt: z.string(),
});

const communityReactionOut = z.object({
  emoji: z.string(),
  count: z.number(),
});

const communityMessageOut = z.object({
  id: z.number(),
  channel: z.string(),
  author: z.string(),
  body: z.string(),
  reactions: z.array(communityReactionOut),
  createdAt: z.string(),
});

type CommunityMessageRow = typeof schema.communityMessages.$inferSelect;

function parseReactions(raw: string | null | undefined): { emoji: string; count: number }[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Record<string, number>;
    return Object.entries(parsed)
      .filter(([, c]) => typeof c === "number" && c > 0)
      .map(([emoji, count]) => ({ emoji, count }));
  } catch {
    return [];
  }
}

function toCommunityMessageOut(
  row: CommunityMessageRow,
): z.infer<typeof communityMessageOut> {
  return {
    id: row.id,
    channel: row.channel,
    author: row.author,
    body: row.body,
    reactions: parseReactions((row as { reactions?: string }).reactions),
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

const communityChannelArg = z.enum([
  "boas-vindas",
  "regras",
  "avisos",
  "novidades",
  "suporte",
  "pagamentos",
  "geral",
]);

// ---------------------------------------------------------------------------
// Voice moderation (SOCIAL PRIME BR) — profanity detection on transcripts
// ---------------------------------------------------------------------------

const voiceChannelArg = z.enum(["geral-voz", "suporte-voz"]);

// Immunity (set by Valter, 2026-12-05): the owner (Valter) and the staff
// (SOCIAL PRIME BR — the panel's "Equipe") are NEVER banned from a voice
// channel. If they say a profanity, SOCIAL PRIME BR still detects it, but
// applies no ban, no moderation-log entry and no #conversa-geral alert.
// The immediate ban applies only to the other participants (clients and
// guests). Names are compared normalized (lowercase, no accents), so
// "Valter", "VALTER" and "SOCIAL PRIME BR" all match.
const VOICE_IMMUNE_NAMES = new Set([
  "valter",
  "valter a borges",
  // The assistant's name IS "SOCIAL PRIME BR" (renamed by Valter,
  // 2026-12-05); her former name stays as an alias so anything still
  // carrying it (old selections, stored rows) remains immune too.
  "social prime br",
  "assistente prime",
]);

function isVoiceImmune(speaker: string): boolean {
  const norm = speaker
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return VOICE_IMMUNE_NAMES.has(norm);
}

// Portuguese profanity list used by the SOCIAL PRIME BR voice moderation.
// Rule (set by Valter): ANY profanity, on the FIRST occurrence, bans the
// speaker from the voice channel immediately — no warning, no second
// chance — and alerts Valter. Exception: the owner and the staff are
// immune (see isVoiceImmune above) and are never banned. Phrases are
// matched as whole sequences; single words as whole tokens, so innocent
// words that merely contain a bad substring never trigger a ban.
const PROFANITY_PHRASES = [
  "filha da puta",
  "filho da puta",
  "filha de uma puta",
  "filho de uma puta",
  "puta que pariu",
  "puta merda",
  "vai se foder",
  "vai se fuder",
  "se foder",
  "vai tomar no cu",
  "tomar no cu",
  "pau no cu",
  "vai a merda",
  "vai para a puta que pariu",
  "meu pau",
  "chupa meu",
  "filha da mae",
  "vai pro inferno",
  "vai para o inferno",
];

const PROFANITY_WORDS = [
  "puta",
  "puto",
  "putas",
  "putos",
  "porra",
  "caralho",
  "merda",
  "buceta",
  "boceta",
  "cu",
  "foda",
  "fodase",
  "foder",
  "fodido",
  "arrombado",
  "arrombada",
  "cacete",
  "bosta",
  "viado",
  "veado",
  "pica",
  "piroca",
  "rola",
  "xoxota",
  "corno",
  "corna",
  "vagabunda",
  "vagabundo",
  "desgracado",
  "desgracada",
  "otario",
  "otaria",
  "babaca",
  "imbecil",
  "idiota",
  "safado",
  "safada",
  "piranha",
  "cachorra",
  "cachorro",
  "merdinha",
  "putaria",
  "caralha",
  "fudido",
  "fudida",
  "escroto",
  "escrota",
  "boquete",
  "punheta",
  "siririca",
  "grelo",
  "pentelho",
  "fode",
  "fodendo",
  "fudendo",
  "fodam",
  "putinha",
  "putinho",
  "desgraca",
  "maldito",
  "maldita",
  "canalha",
  "cretino",
  "cretina",
  "trouxa",
  "vaca",
  "bicha",
  "viadinho",
  "xereca",
  "caralhos",
  "porras",
  "fdp",
  "pqp",
  "vsf",
  "tnc",
];

function normalizeSpeech(text: string): string {
  return text
    .toLowerCase()
    // Common disguises: leetspeak digits/symbols swapped for letters
    // ("p0rra", "f1lha da puta", "c@ralho") are undone before matching.
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t")
    .replace(/@/g, "a")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    // Collapse 3+ repeated letters ("porrra" -> "pora" pattern still caught
    // by comparing collapsed forms on both sides).
    .replace(/(.)\1{2,}/g, "$1$1")
    .replace(/\s+/g, " ")
    .trim();
}

function collapseRepeats(s: string): string {
  return s.replace(/(.)\1+/g, "$1");
}

// Returns the matched profanity (display form) or null when the speech is
// clean. Checks phrases first, then whole-word tokens; also compares the
// repeat-collapsed forms so stretched spellings ("porrraaa") still match.
// Two disguise checks stay narrow on purpose so innocent words never trip
// them ("computador" contains "puta" but must NOT ban anyone):
//  - a long token that contains a whole spaceless phrase ("filhadaputa");
//  - runs of single-letter tokens joined back together ("p o r r a").
function findProfanity(transcript: string): string | null {
  const norm = normalizeSpeech(transcript);
  if (!norm) return null;
  const collapsed = collapseRepeats(norm);
  const tokens = norm.split(" ");
  const collapsedTokens = collapsed.split(" ");
  // Runs of single-letter tokens, joined ("p o r r a" -> "porra").
  const letterRuns: string[] = [];
  let run = "";
  for (const t of tokens) {
    if (t.length === 1) {
      run += t;
    } else {
      if (run.length >= 3) letterRuns.push(run);
      run = "";
    }
  }
  if (run.length >= 3) letterRuns.push(run);
  for (const phrase of PROFANITY_PHRASES) {
    const p = normalizeSpeech(phrase);
    const pJoined = p.replace(/ /g, "");
    if (norm.includes(p) || collapsed.includes(collapseRepeats(p))) {
      return phrase;
    }
    if (
      tokens.some((t) => t.length >= pJoined.length && t.includes(pJoined)) ||
      letterRuns.some((r) => r.includes(pJoined))
    ) {
      return phrase;
    }
  }
  for (const word of PROFANITY_WORDS) {
    const w = normalizeSpeech(word);
    if (tokens.includes(w) || collapsedTokens.includes(collapseRepeats(w))) {
      return word;
    }
    if (w.length >= 3 && letterRuns.some((r) => r === w || r.includes(w))) {
      return word;
    }
  }
  return null;
}

const voiceBanOut = z.object({
  id: z.number(),
  name: z.string(),
  channel: z.string(),
  word: z.string(),
  createdAt: z.string(),
});

const voiceEventOut = z.object({
  id: z.number(),
  kind: z.string(),
  speaker: z.string(),
  word: z.string(),
  channel: z.string(),
  transcript: z.string(),
  createdAt: z.string(),
});

const voiceLogOut = z.object({
  id: z.number(),
  speaker: z.string(),
  word: z.string(),
  channel: z.string(),
  channelLabel: z.string(),
  transcript: z.string(),
  banned: z.boolean(),
  currentlyBanned: z.boolean(),
  createdAt: z.string(),
});

// ---------------------------------------------------------------------------
// SISTEMA UNIFICADO — bot da Comunidade + assistente do chat = SOCIAL
// PRIME BR, um sistema só, com um cérebro só (ver "CÉREBRO ÚNICO" mais
// abaixo). Ela atende o dono no chat do painel (texto e voz, com os dados
// privados de clientes/cobranças) e trabalha sozinha na Comunidade:
//  - automatic replies in the atendimento channels (#suporte and
//    #conversa-geral) built from the panel's REAL data (plans, Pix,
//    support hours) when a message asks about prices/plans, Pix/payment,
//    support or hours, plus greetings and thanks — the SAME brain texts
//    the assistant chat gives the owner for the same topics;
//  - a welcome message in #boas-vindas when someone greets the server
//    there, and a named welcome the moment a new client is registered;
//  - text moderation in every channel: a message with a profanity gets an
//    automatic moderation alert from the bot in the same channel;
//  - anti-spam: spam links, mention spam, flood and repeated messages are
//    blocked before they are published.
// TUDO que ela faz — nos canais E no chat com o dono — é escrito em
// bot_events (kind "assistente" para as respostas do chat), e a página
// Bot mostra o histórico dos dois juntos. The bot's own Community
// messages are inserted directly in the DB, never through
// postCommunityMessage, so the bot can never trigger herself.
// Switches live in settings: bot_enabled (master), bot_auto_reply,
// bot_moderation, bot_welcome + the bot_antispam_* (links, menções,
// flood, repetidas e a proteção do dono/staff) — all default ON.
// The master switch pauses the AUTOMATIC Community work; the chat with
// the owner is the same brain answering him directly and keeps working.
// ---------------------------------------------------------------------------

const botEventOut = z.object({
  id: z.number(),
  kind: z.string(),
  channel: z.string(),
  trigger: z.string(),
  detail: z.string(),
  createdAt: z.string(),
});

type BotEventRow = typeof schema.botEvents.$inferSelect;

function toBotEventOut(row: BotEventRow): z.infer<typeof botEventOut> {
  return {
    id: row.id,
    kind: row.kind,
    channel: row.channel,
    trigger: row.trigger,
    detail: row.detail,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

const botStateOut = z.object({
  enabled: z.boolean(),
  autoReply: z.boolean(),
  moderation: z.boolean(),
  profanityAlert: z.boolean(),
  welcome: z.boolean(),
  antiSpamLinks: z.boolean(),
  antiSpamMentions: z.boolean(),
  antiSpamFlood: z.boolean(),
  antiSpamRepeat: z.boolean(),
  antiSpamProtectStaff: z.boolean(),
  // Quem a proteção do dono/staff cobre: o dono (Valter, DONO) e os
  // clientes com as tags Equipe, Subdono ou Distribuidor — nomes e
  // papéis reais do painel, para a página Bot mostrar quem está
  // protegido.
  protectedPeople: z.array(
    z.object({ name: z.string(), role: z.string() }),
  ),
  // Textos editáveis das respostas automáticas ("" = texto automático
  // dos dados reais) + a prévia do que ela realmente responde hoje.
  replyPlans: z.string(),
  replyPix: z.string(),
  replySupport: z.string(),
  replyHours: z.string(),
  effectivePlans: z.string().nullable(),
  effectivePix: z.string(),
  effectiveSupport: z.string(),
  effectiveHours: z.string(),
  totalEvents: z.number(),
  totalReplies: z.number(),
  totalModerations: z.number(),
  totalWelcomes: z.number(),
  totalAntiSpam: z.number(),
  totalAssistant: z.number(),
  // Erros da conversa por voz (kind "erro_voz" no mesmo histórico):
  // microfone, reconhecimento de voz ou fala da assistente que falhou
  // no aparelho do dono, registrados pela ação logVoiceError.
  totalVoiceErrors: z.number(),
  events: z.array(botEventOut),
});

type BotSwitches = {
  enabled: boolean;
  autoReply: boolean;
  moderation: boolean;
  profanityAlert: boolean;
  welcome: boolean;
  antiSpamLinks: boolean;
  antiSpamMentions: boolean;
  antiSpamFlood: boolean;
  antiSpamRepeat: boolean;
  antiSpamProtectStaff: boolean;
};

function botSwitchesFrom(map: Record<string, string>): BotSwitches {
  const on = (key: string) => (map[key] ?? "1") !== "0";
  return {
    enabled: on("bot_enabled"),
    autoReply: on("bot_auto_reply"),
    moderation: on("bot_moderation"),
    profanityAlert: on("bot_profanity_alert"),
    welcome: on("bot_welcome"),
    antiSpamLinks: on("bot_antispam_links"),
    antiSpamMentions: on("bot_antispam_mentions"),
    antiSpamFlood: on("bot_antispam_flood"),
    antiSpamRepeat: on("bot_antispam_repeat"),
    antiSpamProtectStaff: on("bot_antispam_protect_staff"),
  };
}

// Quem a proteção anti-spam do dono/staff cobre, dos dados reais do
// painel: o dono (Valter, DONO — fixo) e cada cliente com tag de
// Equipe, Subdono ou Distribuidor (as listas de ids gerenciadas à mão
// nas Configurações da Comunidade → Tags). Um cliente com mais de uma
// tag aparece uma vez só, pelo papel mais alto (Subdono, depois
// Distribuidor, depois Equipe).
async function loadProtectedPeople(
  ctx: Ctx,
  map: Record<string, string>,
): Promise<{ name: string; role: string }[]> {
  const db = ctx.db<typeof schema>();
  const staffIds = new Set(parseStaffIds(map.community_staff ?? ""));
  const subdonoIds = new Set(parseStaffIds(map.community_subdono ?? ""));
  const distribuidorIds = new Set(
    parseStaffIds(map.community_distribuidor ?? ""),
  );
  const rows = await db.select().from(schema.clients);
  const byId = new Map(rows.map((r) => [r.id, r.name]));
  const people: { name: string; role: string }[] = [
    { name: "Valter", role: "DONO" },
  ];
  const push = (ids: Set<number>, role: string) => {
    for (const id of ids) {
      const name = byId.get(id);
      if (name && !people.some((p) => p.name === name))
        people.push({ name, role });
    }
  };
  push(subdonoIds, "Subdono");
  push(distribuidorIds, "Distribuidor");
  push(staffIds, "Equipe");
  return people;
}

async function loadBotState(
  ctx: Ctx,
): Promise<z.infer<typeof botStateOut>> {
  const db = ctx.db<typeof schema>();
  const map = await getSettingMap(ctx);
  const switches = botSwitchesFrom(map);
  const rows = await db
    .select()
    .from(schema.botEvents)
    .orderBy(desc(schema.botEvents.createdAt), desc(schema.botEvents.id));
  return {
    ...switches,
    protectedPeople: await loadProtectedPeople(ctx, map),
    replyPlans: map.bot_reply_plans ?? "",
    replyPix: map.bot_reply_pix ?? "",
    replySupport: map.bot_reply_support ?? "",
    replyHours: map.bot_reply_hours ?? "",
    effectivePlans: await brainPlansText(ctx, map),
    effectivePix: brainPixText(map),
    effectiveSupport: brainSupportText(map),
    effectiveHours: brainHoursText(map),
    totalEvents: rows.length,
    totalReplies: rows.filter((r) => r.kind === "resposta").length,
    totalModerations: rows.filter((r) => r.kind === "moderacao").length,
    totalWelcomes: rows.filter((r) => r.kind === "boas_vindas").length,
    totalAntiSpam: rows.filter((r) => r.kind === "antispam").length,
    totalAssistant: rows.filter((r) => r.kind === "assistente").length,
    totalVoiceErrors: rows.filter((r) => r.kind === "erro_voz").length,
    // Histórico completo (Comunidade + chat juntos): as 200 ações mais
    // recentes do sistema, do mais novo para o mais antigo.
    events: rows.slice(0, 200).map(toBotEventOut),
  };
}

async function logBotEvent(
  ctx: Ctx,
  kind: string,
  channel: string,
  trigger: string,
  detail: string,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db.insert(schema.botEvents).values({
    kind,
    channel,
    trigger: trigger.slice(0, 300),
    detail: detail.slice(0, 600),
    createdAt: Date.now(),
  });
}

// ---------------------------------------------------------------------------
// Gênero da voz escolhida (Luna = feminina, Noah = masculina)
//
// O dono escolhe a voz da assistente no chat: Luna (feminina) ou Noah
// (masculina). A escolha muda a VOZ e também a GRAMÁTICA dela: quem fala
// é a Luna ou o Noah, então as formas com que ela se refere a si mesma
// acompanham a voz — "obrigada", "sozinha", "pronta" na voz feminina;
// "obrigado", "sozinho", "pronto" na masculina. Os textos automáticos
// (respostas rápidas e propostas) são escritos no feminino (a persona
// padrão) e o modelo tende ao feminino por causa do nome SOCIAL PRIME
// BR; esta função é a garantia final, aplicada a TODA resposta do
// askAssistant antes de ela ser mostrada, falada e registrada: troca os
// pares conhecidos de autorreferência para o gênero da voz escolhida.
// Só entram pares que, nas respostas dela, se referem a ela mesma —
// palavras que descrevem clientes, tags e telas nunca são tocadas.
// ---------------------------------------------------------------------------

const ASSISTANT_GENDER_PAIRS: [string, string][] = [
  // [feminina, masculina]
  ["obrigada", "obrigado"],
  ["sozinha", "sozinho"],
  ["pronta", "pronto"],
  ["grata", "grato"],
  ["preparada", "preparado"],
  ["conectada", "conectado"],
  ["ocupada", "ocupado"],
  ["cansada", "cansado"],
  ["satisfeita", "satisfeito"],
  ["atenta", "atento"],
  ["animada", "animado"],
];

function genderizeAssistantReply(
  text: string,
  gender: "feminina" | "masculina",
): string {
  let out = text;
  for (const [fem, masc] of ASSISTANT_GENDER_PAIRS) {
    const from = gender === "masculina" ? fem : masc;
    const to = gender === "masculina" ? masc : fem;
    out = out.replace(
      new RegExp(`(?<![\\p{L}])${from}(?![\\p{L}])`, "giu"),
      (m) =>
        m.charAt(0) === m.charAt(0).toUpperCase() && m.charAt(0) !== m.charAt(0).toLowerCase()
          ? to.charAt(0).toUpperCase() + to.slice(1)
          : to,
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// Community tags — Configurações da Comunidade → Tags
//
// The tags Valter sees in the Community (Discord part of the panel):
//  - DONO: Valter himself, the server owner (fixed).
//  - BOT: SOCIAL PRIME BR, the panel's bot (fixed).
//  - Subdono: clients the owner marked as sub-owner by hand — a managed
//    tag; the ids live in the `community_subdono` setting. Aislan holds
//    it (migration 0018).
//  - Distribuidor: clients the owner marked as distributor by hand — a
//    managed tag; the ids live in the `community_distribuidor` setting.
//  - Equipe: clients the owner marked as staff by hand — a managed
//    tag; the ids live in the `community_staff` setting.
//  - Em dia / Vence em breve / Atrasados: automatic, from each client's
//    real subscription status (the same status listClients computes).
// ---------------------------------------------------------------------------

const tagMemberOut = z.object({
  kind: z.enum(["dono", "bot", "cliente"]),
  clientId: z.number().nullable(),
  name: z.string(),
  subtitle: z.string(),
});

const communityTagOut = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  color: z.string(),
  managed: z.boolean(),
  members: z.array(tagMemberOut),
});

const communityTagsOut = z.object({
  tags: z.array(communityTagOut),
  clients: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      planName: z.string(),
      status: z.enum(["em_dia", "proximo", "atrasado"]),
      tagStatus: z.enum(["aguardando_pagamento", "liberada"]),
      staff: z.boolean(),
      subdono: z.boolean(),
      distribuidor: z.boolean(),
    }),
  ),
});

function parseStaffIds(raw: string): number[] {
  return raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
}

async function loadCommunityTags(
  ctx: Ctx,
): Promise<z.infer<typeof communityTagsOut>> {
  const db = ctx.db<typeof schema>();
  const map = await getSettingMap(ctx);
  const dueSoonDays = Number(map.due_soon_days ?? "5") || 5;
  const today = todayStr();
  const staffIds = new Set(parseStaffIds(map.community_staff ?? ""));
  const subdonoIds = new Set(parseStaffIds(map.community_subdono ?? ""));
  const distribuidorIds = new Set(
    parseStaffIds(map.community_distribuidor ?? ""),
  );
  const rows = await db.select().from(schema.clients);
  const outs = rows
    .map((r) => toClientOut(r, today, dueSoonDays))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const member = (c: z.infer<typeof clientOut>): z.infer<typeof tagMemberOut> => ({
    kind: "cliente",
    clientId: c.id,
    name: c.name,
    subtitle: c.planName || "Assinatura",
  });
  const byStatus = (s: "em_dia" | "proximo" | "atrasado") =>
    outs.filter((c) => c.status === s).map(member);
  return {
    tags: [
      {
        id: "dono",
        label: "DONO",
        description: "Dono do servidor — acesso total ao painel e à Comunidade.",
        color: "#f0b232",
        managed: false,
        members: [
          { kind: "dono", clientId: null, name: "Valter", subtitle: "SOCIAL PRIME BR 👑" },
        ],
      },
      {
        id: "bot",
        label: "BOT",
        description:
          "A assistente SOCIAL PRIME BR — responde, dá boas-vindas e modera a Comunidade sozinha.",
        color: "#5865f2",
        managed: false,
        members: [
          { kind: "bot", clientId: null, name: "SOCIAL PRIME BR", subtitle: "Assistente do painel" },
        ],
      },
      {
        id: "subdono",
        label: "Subdono",
        description:
          "Subdono do Clube SOCIAL PRIME — o braço direito do dono, logo abaixo do DONO. Tag colocada à mão pelo dono: adicione ou remova quem você quiser aqui embaixo. O Aislan tem esta tag.",
        color: "#a855f7",
        managed: true,
        members: outs.filter((c) => subdonoIds.has(c.id)).map(member),
      },
      {
        id: "distribuidor",
        label: "DISTRIBUIDOR",
        description:
          "Distribuidor do Clube SOCIAL PRIME — quem distribui/revende o serviço. Tag colocada à mão pelo dono: adicione ou remova quem você quiser aqui embaixo.",
        color: "#0d9488",
        managed: true,
        members: outs.filter((c) => distribuidorIds.has(c.id)).map(member),
      },
      {
        id: "equipe",
        label: "Equipe",
        description:
          "Clientes que você marcou como equipe do Clube SOCIAL PRIME. Tag colocada à mão: adicione ou remova quem você quiser aqui embaixo.",
        color: "#00a8ff",
        managed: true,
        members: outs.filter((c) => staffIds.has(c.id)).map(member),
      },
      {
        id: "em_dia",
        label: "Em dia",
        description: "Clientes com a assinatura em dia. Tag automática, pelo vencimento.",
        color: "#23a559",
        managed: false,
        members: byStatus("em_dia"),
      },
      {
        id: "proximo",
        label: "Vence em breve",
        description: "Clientes com vencimento chegando nos próximos dias. Tag automática.",
        color: "#faa81a",
        managed: false,
        members: byStatus("proximo"),
      },
      {
        id: "atrasados",
        label: "Atrasados",
        description: "Clientes com a assinatura vencida. Tag automática, pelo vencimento.",
        color: "#f23f43",
        managed: false,
        members: byStatus("atrasado"),
      },
      {
        id: "aguardando_pagamento",
        label: "Aguardando pagamento",
        description:
          "Tag do perfil de quem acabou de ser cadastrado no painel e ainda não teve o pagamento confirmado. A tag já aparece no perfil, mas só é liberada quando o pagamento é confirmado.",
        color: "#f0b232",
        managed: false,
        members: outs
          .filter((c) => c.tagStatus === "aguardando_pagamento")
          .map(member),
      },
      {
        id: "tag_liberada",
        label: "Tag liberada",
        description:
          "Clientes cuja tag do perfil já foi liberada porque o pagamento foi confirmado no painel.",
        color: "#23a559",
        managed: false,
        members: outs.filter((c) => c.tagStatus === "liberada").map(member),
      },
    ],
    clients: outs.map((c) => ({
      id: c.id,
      name: c.name,
      planName: c.planName,
      status: c.status,
      tagStatus: c.tagStatus,
      staff: staffIds.has(c.id),
      subdono: subdonoIds.has(c.id),
      distribuidor: distribuidorIds.has(c.id),
    })),
  };
}

// Channels where the bot answers questions automatically (atendimento).
// In the announcement channels (avisos, novidades, regras, pagamentos) she
// stays quiet — those are broadcast channels — but moderation runs in
// every channel, and #boas-vindas has its own welcome flow.
const BOT_REPLY_CHANNELS = new Set(["suporte", "geral"]);

const COMMUNITY_CHANNEL_LABEL: Record<string, string> = {
  "boas-vindas": "#boas-vindas",
  regras: "#regras",
  avisos: "#avisos",
  novidades: "#novidades",
  suporte: "#suporte",
  pagamentos: "#pagamentos",
  geral: "#conversa-geral",
};

function botModerationText(word: string): string {
  return `⚠️ Moderação automática: detectei o palavrão "${word}" nesta conversa. Aqui no servidor da SOCIAL PRIME BR a regra é respeito: palavrão não é permitido em nenhum canal. Conto com vocês! 🤖`;
}

// ---------------------------------------------------------------------------
// Anti-spam da Comunidade — como nos bots anti-spam de Discord (a matéria
// que o Valter citou): a mensagem é analisada ANTES de ser salva, e o que
// é spam NÃO entra no canal. Cinco proteções, cada uma com seu
// interruptor na página Bot (bot_antispam_links / _mentions / _flood /
// _repeat / _protect_staff, todas ligadas por padrão e sempre atrás do
// interruptor principal do bot):
//  - links: qualquer link na mensagem (site, convite de Discord/
//    Telegram/WhatsApp, encurtador, link com IP) — e-mails NÃO contam
//    como link, então a chave Pix (um e-mail) nunca é bloqueada;
//  - menções: @everyone/@here (menção em massa) ou 4+ menções na mesma
//    mensagem, ou a mesma menção 3+ vezes;
//  - flood: 5ª mensagem no mesmo canal dentro de 10 segundos;
//  - repetidas: o mesmo texto já postado no mesmo canal nos últimos
//    5 minutos.
// Cada bloqueio é registrado em bot_events com kind "antispam" (aparece
// no total e no histórico da página Bot) e o bot publica UM aviso no
// canal (sem repetir o conteúdo do spam e sem inundar o canal: no máximo
// um aviso a cada 20 segundos por canal). Isto é SEPARADO da moderação
// de palavrão: palavrão continua só com o alerta no canal e, na voz, com
// o registro na aba #logs e o banimento da sala — o anti-spam não cria
// registro no #logs nem banimento nenhum.
//
// PROTEÇÃO DO DONO E DA STAFF (bot_antispam_protect_staff, ligada por
// padrão — interruptor próprio na seção anti-spam do Painel do Bot):
//  - IMUNIDADE: quem posta pelo painel é o dono (Valter), autenticado
//    com a senha dele — com a proteção ligada, a mensagem dele NUNCA é
//    bloqueada pelo anti-spam, nem por engano (ele pode postar link,
//    @everyone e avisos oficiais à vontade). As mensagens do próprio
//    bot já nascem fora do anti-spam (são inseridas direto no banco).
//  - FALSIDADE: mensagem de membro se passando pelo dono ou pela staff
//    é bloqueada — dizer que é o Valter/o dono/a equipe, falar em nome
//    deles, anunciar troca da chave Pix ou apresentar uma chave Pix
//    diferente da oficial, ou chamar um link de "oficial" fingindo ser
//    a empresa.
//  - MENÇÕES À EQUIPE: marcar o dono ou a staff em massa para
//    incomodar (a mesma pessoa protegida 2+ vezes, ou 2+ menções a
//    pessoas protegidas na mesma mensagem) é bloqueado — bem antes do
//    limite genérico de menções.
// Quem está protegido vem de loadProtectedPeople: Valter (DONO) e os
// clientes com tag Equipe, Subdono ou Distribuidor.
// ---------------------------------------------------------------------------

type SpamHit = {
  type: "link" | "mencoes" | "flood" | "repetida" | "impersonacao" | "mencao_equipe";
  label: string;
  detail: string;
};

const ANTISPAM_FLOOD_WINDOW_MS = 10_000;
const ANTISPAM_FLOOD_MAX = 4; // a 5ª mensagem na janela é bloqueada
const ANTISPAM_REPEAT_WINDOW_MS = 5 * 60_000;
const ANTISPAM_WARNING_GAP_MS = 20_000;

function findSpamLink(body: string): string | null {
  // E-mails fora antes de procurar links: a chave Pix é um e-mail e
  // "nome@gmail.com" não é um link.
  const text = body.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, " ");
  const lower = text.toLowerCase();
  if (
    lower.includes("discord.gg/") ||
    lower.includes("discord.com/invite") ||
    lower.includes("discordapp.com/invite")
  )
    return "link de convite do Discord";
  if (
    lower.includes("t.me/") ||
    lower.includes("telegram.me/") ||
    lower.includes("chat.whatsapp.com/")
  )
    return "link de convite (Telegram/WhatsApp)";
  if (
    /(?:bit\.ly|tinyurl\.com|encurtador\.com\.br|is\.gd|rb\.gy|cutt\.ly|shorturl\.at|t\.co)\//i.test(
      text,
    )
  )
    return "link encurtado";
  if (/https?:\/\/\d{1,3}(?:\.\d{1,3}){3}/i.test(text))
    return "link com endereço de IP";
  if (
    /(?:https?:\/\/|www\.)[^\s]+/i.test(text) ||
    /\b[a-z0-9-]+\.(?:com\.br|com|net|org|gg|io|me|ly|gl|co|tv|br|info|biz|xyz|top|click|zip|mov|quest|live|online|site|app|dev|ai|cc|ws|to|su|pw|ru)\b(?:\/[^\s]*)?/i.test(
      text,
    )
  )
    return "link externo";
  return null;
}

function findMentionSpam(body: string): string | null {
  const lower = body.toLowerCase();
  if (lower.includes("@everyone") || lower.includes("@here"))
    return "menção em massa (@everyone/@here)";
  const mentions = body.match(/@[^\s@]+/g) ?? [];
  if (mentions.length >= 4)
    return `${mentions.length} menções numa mensagem só`;
  const counts = new Map<string, number>();
  for (const m of mentions) {
    const key = m.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const [m, n] of counts) {
    if (n >= 3) return `a menção ${m} repetida ${n} vezes`;
  }
  return null;
}

// Bot posts (avisos anti-spam e alertas de moderação) nunca contam para
// flood/repetição — senão o próprio bot travaria o canal.
function isBotNotice(body: string): boolean {
  return body.startsWith("🛡️") || body.startsWith("⚠️ Moderação automática");
}

// Primeiro nome normalizado de uma pessoa protegida ("Aislan corno" ->
// "aislan"), para casar falas e menções. Nomes curtos demais (menos de
// 3 letras) não entram — casariam com palavras comuns.
function protectedFirstName(name: string): string {
  const first = normalizeSpeech(name).split(" ")[0] ?? "";
  return first.length >= 3 ? first : "";
}

// Falsidade: a mensagem se passa pelo dono ou pela staff. Devolve a
// descrição do disfarce, ou null quando a mensagem não finge ser
// ninguém da equipe. Tudo determinístico, sobre o texto normalizado.
function findImpersonation(
  body: string,
  people: { name: string; role: string }[],
  officialPixKey: string,
): string | null {
  const norm = normalizeSpeech(body);
  // Se apresentar como dono/staff: "sou o dono", "sou da equipe",
  // "aqui é o subdono", "em nome do dono/da equipe"...
  if (
    /\bsou (o|a) (dono|dona|subdono|subdona|distribuidor|distribuidora|administrador|administradora)\b/.test(
      norm,
    ) ||
    /\bsou (da|do) (equipe|staff|social prime|suporte)\b/.test(norm) ||
    /\b(aqui e|quem fala e|quem ta falando e) (o |a )?(dono|dona|subdono|subdona|distribuidor|distribuidora)\b/.test(
      norm,
    ) ||
    /\bem nome (do|da) (dono|dona|equipe|staff|social prime)\b/.test(norm) ||
    /\bfalo (pelo|pela|em nome do|em nome da) (dono|dona|equipe|staff)\b/.test(
      norm,
    )
  )
    return "a mensagem se apresenta como sendo do dono ou da staff da SOCIAL PRIME BR";
  // Se apresentar com o nome de uma pessoa protegida ("sou o Aislan",
  // "aqui é a Dudinha", "em nome do Valter")...
  for (const person of people) {
    const fn = protectedFirstName(person.name);
    if (!fn) continue;
    const claim = new RegExp(
      `\\b(sou (o|a) ${fn}|aqui e (o |a )?${fn}|quem fala e (o |a )?${fn}|em nome (do|da) ${fn})\\b`,
    );
    if (claim.test(norm))
      return `a mensagem se passa por ${person.name} (${person.role})`;
  }
  // Chave Pix falsa / anúncio de troca de Pix: só o dono anuncia a
  // chave Pix oficial. Troca anunciada por membro é golpe clássico.
  if (
    /\b(chave pix (mudou|trocou|foi alterada|foi trocada)|mudou (a |minha )?chave pix|troquei (a |minha )?chave pix|atualizei (a |minha )?chave pix|meu pix (mudou|trocou|agora e)|novo pix e|nova chave pix e)\b/.test(
      norm,
    )
  )
    return "a mensagem anuncia uma troca da chave Pix — só o dono anuncia a chave Pix oficial da SOCIAL PRIME BR";
  if (/\bpix\b/.test(norm)) {
    const official = officialPixKey.trim().toLowerCase();
    // Só conta chave APRESENTADA como sendo a chave Pix ("a chave pix
    // é X", "pix: X", "X é a chave pix") — um membro que só informa o
    // próprio e-mail/telefone numa conversa sobre Pix não é bloqueado.
    const presentedEmail =
      body.match(
        /(?:chave\s+)?pix[\s:,-]*(?:é|eh|aqui)?[\s:,-]*([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/i,
      )?.[1] ??
      body.match(
        /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)[\s:,-]*(?:é|eh)?[\s:,-]*(?:a\s+)?(?:chave\s+)?pix/i,
      )?.[1];
    if (presentedEmail && presentedEmail.toLowerCase() !== official)
      return "a mensagem apresenta uma chave Pix diferente da chave Pix oficial cadastrada no painel";
    // A chave oficial é um e-mail: um telefone apresentado como chave
    // Pix é, por definição, uma chave que não é a oficial.
    if (
      official.includes("@") &&
      /(?:chave\s+)?pix[\s:,-]*(?:é|eh|aqui)?[\s:,-]*(?:\+?55[\s-]?)?\(?\d{2}\)?[\s-]?9?\d{4}[\s-]?\d{4}/i.test(
        body,
      )
    )
      return "a mensagem apresenta um telefone como chave Pix, mas a chave Pix oficial da SOCIAL PRIME BR é o e-mail cadastrado no painel";
  }
  // Link "oficial" falso: link apresentado como sendo da empresa.
  if (findSpamLink(body) && /\boficial\b/.test(norm))
    return "a mensagem apresenta um link como se fosse oficial da SOCIAL PRIME BR";
  return null;
}

// Menções em massa ao dono/staff: marcar as pessoas protegidas para
// incomodar. Devolve a descrição, ou null. Uma menção só a uma pessoa
// protegida é conversa normal e passa; 2+ (a mesma pessoa repetida ou
// 2+ pessoas protegidas) é marcação em massa.
function findProtectedMentionSpam(
  body: string,
  people: { name: string; role: string }[],
): string | null {
  const mentions = body.match(/@[^\s@]+/g) ?? [];
  if (mentions.length === 0) return null;
  const keys = people
    .map((p) => ({ person: p, fn: protectedFirstName(p.name) }))
    .filter((k) => k.fn);
  const counts = new Map<string, number>();
  let total = 0;
  for (const raw of mentions) {
    const token = normalizeSpeech(raw.slice(1)).replace(/\s+/g, "");
    if (!token) continue;
    for (const { person, fn } of keys) {
      const full = normalizeSpeech(person.name).replace(/\s+/g, "");
      if (token === fn || token === full || (fn.length >= 4 && token.startsWith(fn))) {
        counts.set(person.name, (counts.get(person.name) ?? 0) + 1);
        total += 1;
        break;
      }
    }
  }
  for (const [name, n] of counts) {
    if (n >= 2)
      return `a mensagem marca ${name} ${n} vezes na mesma mensagem — marcação em massa de pessoa protegida (dono/staff)`;
  }
  if (total >= 2)
    return `a mensagem marca o dono e a staff em massa (${total} menções a pessoas protegidas numa mensagem só)`;
  return null;
}

async function checkAntiSpam(
  ctx: Ctx,
  switches: BotSwitches,
  channel: string,
  body: string,
  map: Record<string, string>,
  opts?: { immune?: boolean },
): Promise<SpamHit | null> {
  if (!switches.enabled) return null;
  // IMUNIDADE do dono: quem posta pelo painel é o Valter autenticado —
  // com a proteção do dono/staff ligada, a mensagem dele nunca é
  // bloqueada pelo anti-spam, nem por engano.
  if (opts?.immune && switches.antiSpamProtectStaff) return null;
  // PROTEÇÃO DO DONO E DA STAFF: falsidade e marcação em massa deles
  // são checadas ANTES das proteções genéricas — são os bloqueios mais
  // graves e o motivo registrado precisa dizer isso.
  if (switches.antiSpamProtectStaff) {
    const people = await loadProtectedPeople(ctx, map);
    const impersonation = findImpersonation(
      body,
      people,
      map.pix_key ?? "",
    );
    if (impersonation) {
      return {
        type: "impersonacao",
        label: "Se passando pelo dono ou pela staff",
        detail: `Mensagem bloqueada antes de ser publicada: ${impersonation}. Só o Valter e a staff falam pela SOCIAL PRIME BR.`,
      };
    }
    const staffMention = findProtectedMentionSpam(body, people);
    if (staffMention) {
      return {
        type: "mencao_equipe",
        label: "Menções em massa ao dono/staff",
        detail: `Mensagem bloqueada antes de ser publicada: ${staffMention}.`,
      };
    }
  }
  if (switches.antiSpamLinks) {
    const link = findSpamLink(body);
    if (link) {
      return {
        type: "link",
        label: "Link de spam",
        detail: `Link bloqueado antes de a mensagem ser publicada: ${link}.`,
      };
    }
  }
  if (switches.antiSpamMentions) {
    const mention = findMentionSpam(body);
    if (mention) {
      return {
        type: "mencoes",
        label: "Spam de menções",
        detail: `Mensagem bloqueada antes de ser publicada: ${mention}.`,
      };
    }
  }
  if (switches.antiSpamFlood || switches.antiSpamRepeat) {
    const db = ctx.db<typeof schema>();
    const rows = await db
      .select()
      .from(schema.communityMessages)
      .where(eq(schema.communityMessages.channel, channel))
      .orderBy(desc(schema.communityMessages.createdAt), desc(schema.communityMessages.id))
      .limit(60);
    const now = Date.now();
    const human = rows.filter((r) => !isBotNotice(r.body));
    if (switches.antiSpamFlood) {
      const inWindow = human.filter(
        (r) => now - r.createdAt < ANTISPAM_FLOOD_WINDOW_MS,
      ).length;
      if (inWindow >= ANTISPAM_FLOOD_MAX) {
        return {
          type: "flood",
          label: "Flood de mensagens",
          detail: `Mensagem bloqueada antes de ser publicada: flood — já havia ${inWindow} mensagens neste canal em menos de 10 segundos.`,
        };
      }
    }
    if (switches.antiSpamRepeat) {
      const norm = normalizeSpeech(body);
      if (
        norm &&
        human.some(
          (r) =>
            now - r.createdAt < ANTISPAM_REPEAT_WINDOW_MS &&
            normalizeSpeech(r.body) === norm,
        )
      ) {
        return {
          type: "repetida",
          label: "Mensagem repetida",
          detail:
            "Mensagem bloqueada antes de ser publicada: o mesmo texto já foi postado neste canal nos últimos 5 minutos.",
        };
      }
    }
  }
  return null;
}

function antiSpamWarningText(hit: SpamHit): string {
  if (hit.type === "impersonacao")
    return `🛡️ Anti-spam: uma mensagem foi bloqueada neste canal e NÃO foi publicada — alguém tentou se passar pelo dono ou pela staff. Só o Valter e a equipe oficial falam pela SOCIAL PRIME BR, e a chave Pix oficial é a cadastrada no painel. Conto com vocês! 🤖`;
  if (hit.type === "mencao_equipe")
    return `🛡️ Anti-spam: uma mensagem foi bloqueada neste canal e NÃO foi publicada — marcação em massa do dono ou da staff. O Valter e a equipe são protegidos aqui: sem marcar eles sem parar. Conto com vocês! 🤖`;
  return `🛡️ Anti-spam: uma mensagem foi bloqueada neste canal e NÃO foi publicada — ${hit.label.toLowerCase()} detectado(a). Quem manda spam aqui tem a mensagem apagada antes de entrar. Conto com vocês! 🤖`;
}

// Publica o aviso anti-spam no canal (no máximo um a cada 20 segundos
// por canal, para o aviso não virar flood) e devolve a linha criada.
async function postAntiSpamWarning(
  ctx: Ctx,
  channel: string,
  hit: SpamHit,
): Promise<CommunityMessageRow | null> {
  const db = ctx.db<typeof schema>();
  const recent = await db
    .select()
    .from(schema.communityMessages)
    .where(eq(schema.communityMessages.channel, channel))
    .orderBy(desc(schema.communityMessages.createdAt), desc(schema.communityMessages.id))
    .limit(5);
  const lastWarning = recent.find((r) => r.body.startsWith("🛡️"));
  if (lastWarning && Date.now() - lastWarning.createdAt < ANTISPAM_WARNING_GAP_MS)
    return null;
  const inserted = await db
    .insert(schema.communityMessages)
    .values({
      channel,
      author: "SOCIAL PRIME BR",
      body: antiSpamWarningText(hit),
      reactions: "{}",
      createdAt: Date.now(),
    })
    .returning();
  return inserted[0] ?? null;
}

// ---------------------------------------------------------------------------
// CÉREBRO ÚNICO — bot da Comunidade e assistente do chat são UM sistema só.
//
// A SOCIAL PRIME BR tem um cérebro só: os textos de atendimento abaixo
// (planos e preços, Pix, suporte, horários, boas-vindas, saudações e
// agradecimentos) são construídos UMA vez, nestas funções, a partir dos
// dados reais do painel — e são usados IGUAIS nos dois lugares:
//  - no bot da Comunidade (buildBotAutoReply, chamado por runCommunityBot
//    e pelo teste da página Bot), que responde sozinho nos canais;
//  - no chat da assistente (askAssistant), quando o Valter pergunta sobre
//    esses mesmos assuntos — a resposta que ele recebe no chat é a MESMA
//    que um membro receberia na Comunidade.
// O que é só do dono (clientes, vencimentos, cobranças, PC Gamer, remover
// valores) continua só no chat, porque são dados privados do painel.
// ---------------------------------------------------------------------------

async function brainActivePlans(
  ctx: Ctx,
): Promise<{ name: string; priceCents: number }[]> {
  const db = ctx.db<typeof schema>();
  const planRows = await db
    .select()
    .from(schema.plans)
    .where(eq(schema.plans.active, 1))
    .orderBy(asc(schema.plans.periodDays));
  return planRows.map((p) => ({ name: p.name, priceCents: p.priceCents }));
}

// Textos editáveis do Painel do Bot: quando o dono salva um texto para
// um assunto (bot_reply_*), ESSE texto é a resposta — na Comunidade e no
// chat, porque é o mesmo cérebro. Os códigos entre chaves são trocados
// pelos dados reais do painel na hora de responder: {planos} (lista de
// planos ativos com preços), {chave_pix}, {titular}, {banco}, {horario}
// (horário de atendimento) e {whatsapp} (WhatsApp de suporte). Texto
// vazio = resposta automática montada dos dados reais, como sempre foi.
function renderBotReplyTemplate(
  template: string,
  map: Record<string, string>,
  plansTxt: string,
): string {
  const vars: Record<string, string> = {
    planos: plansTxt,
    chave_pix: map.pix_key ?? "",
    pix: map.pix_key ?? "",
    titular: map.pix_holder ?? "Valter A Borges",
    banco: map.pix_bank ?? "Mercado Pago",
    horario: map.support_hours ?? "Segunda a sábado, das 9h às 18h",
    horarios: map.support_hours ?? "Segunda a sábado, das 9h às 18h",
    whatsapp: (map.support_whatsapp ?? "").trim(),
  };
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => {
    const v = vars[key.toLowerCase()];
    return v === undefined ? whole : v;
  });
}

function brainPixLine(map: Record<string, string>): string {
  return `chave ${map.pix_key ?? ""} (${map.pix_holder ?? "Valter A Borges"} — ${map.pix_bank ?? "Mercado Pago"})`;
}

function brainSupportText(map: Record<string, string>): string {
  const custom = (map.bot_reply_support ?? "").trim();
  if (custom) return renderBotReplyTemplate(custom, map, "");
  const wa = (map.support_whatsapp ?? "").trim();
  return `🛠️ Suporte SOCIAL PRIME BR: nosso atendimento funciona ${map.support_hours ?? "Segunda a sábado, das 9h às 18h"}.${wa ? ` Se precisar falar direto com a equipe, chama no WhatsApp ${wa}.` : ""} Descreve aqui o que está acontecendo que a gente te ajuda!`;
}

function brainPixText(map: Record<string, string>): string {
  const custom = (map.bot_reply_pix ?? "").trim();
  if (custom) return renderBotReplyTemplate(custom, map, "");
  return `💳 Pagamento via Pix — SOCIAL PRIME BR:\n🔑 Chave Pix: ${map.pix_key ?? ""}\n👤 Titular: ${map.pix_holder ?? "Valter A Borges"}\n🏦 Banco: ${map.pix_bank ?? "Mercado Pago"}\nDepois de pagar, manda o comprovante aqui que a sua assinatura é renovada. ✅`;
}

async function brainPlansText(
  ctx: Ctx,
  map: Record<string, string>,
): Promise<string | null> {
  const plans = await brainActivePlans(ctx);
  if (plans.length === 0) return null;
  const plansTxt = plans
    .map((p) => `📦 ${p.name} — ${fmtBRL(p.priceCents)}`)
    .join("\n");
  const custom = (map.bot_reply_plans ?? "").trim();
  if (custom) return renderBotReplyTemplate(custom, map, plansTxt);
  return `📺 Planos SOCIAL PRIME BR:\n${plansTxt}\n\n💳 Pagamento via Pix: ${brainPixLine(map)}. Quer assinar? É só fazer o Pix e mandar o comprovante aqui!`;
}

function brainHoursText(map: Record<string, string>): string {
  const custom = (map.bot_reply_hours ?? "").trim();
  if (custom) return renderBotReplyTemplate(custom, map, "");
  return `🕘 Nosso horário de atendimento: ${map.support_hours ?? "Segunda a sábado, das 9h às 18h"}. Fora desse horário, deixa sua mensagem aqui que respondemos assim que voltarmos!`;
}

const BRAIN_THANKS_TEXT =
  "😊 Por nada! Precisando, é só chamar aqui que a SOCIAL PRIME BR te ajuda.";
const BRAIN_GREETING_TEXT =
  "👋 Olá! Eu sou a SOCIAL PRIME BR. Posso te ajudar com planos e preços, Pix, suporte e horários — é só perguntar aqui!";

// Builds the automatic reply for a Community message, or null when the
// message is not something she answers. All data comes from the panel
// itself (active plans, Pix, support hours/WhatsApp) — nothing is
// invented. Matching runs on the accent-free normalized text. The texts
// come from the shared brain above — the same ones the assistant chat
// uses for the same topics.
async function buildBotAutoReply(
  ctx: Ctx,
  map: Record<string, string>,
  channel: string,
  body: string,
): Promise<{ kind: "resposta" | "boas_vindas"; text: string } | null> {
  const norm = normalizeSpeech(body);
  if (!norm) return null;
  const has = (...words: string[]) => words.some((w) => norm.includes(w));
  const tokens = norm.split(" ");
  const isGreeting =
    tokens.some((t) => ["oi", "ola", "opa", "eai"].includes(t)) ||
    has(
      "bom dia",
      "boa tarde",
      "boa noite",
      "cheguei",
      "acabei de entrar",
      "sou novo",
      "sou nova",
    );

  // Welcome flow: greetings in #boas-vindas get the full welcome message.
  if (channel === "boas-vindas") {
    if (!isGreeting) return null;
    const plans = await brainActivePlans(ctx);
    const plansTxt = plans
      .map((p) => `${p.name} — ${fmtBRL(p.priceCents)}`)
      .join(" · ");
    return {
      kind: "boas_vindas",
      text: `👋 Seja bem-vindo(a) ao servidor da SOCIAL PRIME BR! Eu sou a SOCIAL PRIME BR: respondo dúvidas, ajudo no suporte e cuido da moderação por aqui — no chat do painel e na Comunidade, com o mesmo cérebro. 📌 Comece pelo canal #regras para conhecer as regras. 📦 Nossos planos: ${plansTxt || "consulte o canal #suporte"}. 💳 Pagamento via Pix: ${brainPixLine(map)}. ❓ Qualquer dúvida, chama no #suporte que eu respondo na hora!`,
    };
  }

  if (!BOT_REPLY_CHANNELS.has(channel)) return null;

  // Support / problem.
  if (
    has(
      "suporte",
      "ajuda",
      "nao funciona",
      "problema",
      "travando",
      "sem sinal",
      "caiu",
      "socorro",
    )
  ) {
    return { kind: "resposta", text: brainSupportText(map) };
  }
  // Pix / payment.
  if (has("pix", "pagar", "pagamento", "chave", "quero pagar", "como pago")) {
    return { kind: "resposta", text: brainPixText(map) };
  }
  // Plans / prices.
  if (
    has(
      "preco",
      "valor",
      "quanto custa",
      "quanto e",
      "plano",
      "assinatura",
      "assinar",
      "contratar",
      "mensalidade",
      "promocao",
    )
  ) {
    const text = await brainPlansText(ctx, map);
    if (!text) return null;
    return { kind: "resposta", text };
  }
  // Hours.
  if (has("horario", "que horas", "atendimento", "atende", "funciona ate")) {
    return { kind: "resposta", text: brainHoursText(map) };
  }
  // Thanks.
  if (has("obrigado", "obrigada", "valeu", "brigado")) {
    return { kind: "resposta", text: BRAIN_THANKS_TEXT };
  }
  // Greeting.
  if (isGreeting) {
    return { kind: "resposta", text: BRAIN_GREETING_TEXT };
  }
  return null;
}

// Runs the bot over a message that was just posted in the Community:
// moderation first (any channel), then the automatic reply / welcome.
// Returns the bot messages it created (already saved), so the caller can
// hand them back to the client. Bot messages are inserted directly —
// never through postCommunityMessage — so the bot never triggers herself.
async function runCommunityBot(
  ctx: Ctx,
  map: Record<string, string>,
  channel: string,
  body: string,
): Promise<CommunityMessageRow[]> {
  const switches = botSwitchesFrom(map);
  if (!switches.enabled) return [];
  const db = ctx.db<typeof schema>();
  const created: CommunityMessageRow[] = [];
  const post = async (text: string) => {
    const inserted = await db
      .insert(schema.communityMessages)
      .values({
        channel,
        author: "SOCIAL PRIME BR",
        body: text,
        reactions: "{}",
        createdAt: Date.now(),
      })
      .returning();
    const row = inserted[0];
    if (row) created.push(row);
  };

  if (switches.moderation) {
    const word = findProfanity(body);
    if (word) {
      // Moderação de palavrão (detectar + registrar) e alerta de
      // palavrão (publicar o aviso no canal) são interruptores
      // separados no Painel do Bot: com o alerta desligado, o palavrão
      // continua detectado e registrado no histórico, mas nenhum aviso
      // é publicado no canal.
      if (switches.profanityAlert) {
        await post(botModerationText(word));
      }
      await logBotEvent(
        ctx,
        "moderacao",
        channel,
        body,
        switches.profanityAlert
          ? `Palavrão "${word}" detectado no canal ${COMMUNITY_CHANNEL_LABEL[channel] ?? channel}; alerta de moderação publicado no canal.`
          : `Palavrão "${word}" detectado no canal ${COMMUNITY_CHANNEL_LABEL[channel] ?? channel}; registrado no histórico, sem publicar o alerta no canal (alerta de palavrão desligado no Painel do Bot).`,
      );
      // Moderation takes the turn: no auto-reply on top of the alert.
      return created;
    }
  }
  const wantsReply =
    channel === "boas-vindas" ? switches.welcome : switches.autoReply;
  if (wantsReply) {
    const reply = await buildBotAutoReply(ctx, map, channel, body);
    if (reply) {
      await post(reply.text);
      await logBotEvent(ctx, reply.kind, channel, body, reply.text);
    }
  }
  return created;
}

// New client registered in the panel: the bot detects the registration
// the moment it is saved and publishes a welcome message WITH THE
// CLIENT'S NAME in the Community's #boas-vindas channel, right away.
// Respects the bot switches (master on + boas-vindas on). Like every bot
// message, it is inserted directly in the DB with author
// "SOCIAL PRIME BR" (never through postCommunityMessage, so the bot
// never triggers herself) and logged in bot_events as `boas_vindas`, so
// it counts in the Bot page totals and history.
async function publishNewClientWelcome(
  ctx: Ctx,
  map: Record<string, string>,
  clientName: string,
  planName: string,
): Promise<void> {
  const switches = botSwitchesFrom(map);
  if (!switches.enabled || !switches.welcome) return;
  const db = ctx.db<typeof schema>();
  const text = `👋 Bem-vindo(a), ${clientName}! 🎉 Você é o mais novo cliente da SOCIAL PRIME BR${planName ? ` — plano ${planName}` : ""}. Que bom ter você com a gente! 📺 Qualquer dúvida, chama no #suporte que a gente te ajuda.`;
  await db.insert(schema.communityMessages).values({
    channel: "boas-vindas",
    author: "SOCIAL PRIME BR",
    body: text,
    reactions: "{}",
    createdAt: Date.now(),
  });
  await logBotEvent(
    ctx,
    "boas_vindas",
    "boas-vindas",
    `Novo cliente cadastrado no painel: ${clientName}`,
    text,
  );
}

const settingsOut = z.object({
  companyName: z.string(),
  supportWhatsapp: z.string(),
  supportEmail: z.string(),
  supportHours: z.string(),
  dueSoonDays: z.number(),
  pixKey: z.string(),
  pixHolder: z.string(),
  pixBank: z.string(),
  pixMessage: z.string(),
  templates: z.object({
    lembrete: z.string(),
    vencimento: z.string(),
    cobranca: z.string(),
    vencida: z.string(),
    atraso: z.string(),
    tresDias: z.string(),
    quatroDias: z.string(),
    venceHoje: z.string(),
    renovacao: z.string(),
  }),
});

function toSettingsOut(map: Record<string, string>): z.infer<typeof settingsOut> {
  return {
    companyName: map.company_name ?? "SOCIAL PRIME BR",
    supportWhatsapp: map.support_whatsapp ?? "",
    supportEmail: map.support_email ?? "",
    supportHours: map.support_hours ?? "",
    dueSoonDays: Number(map.due_soon_days ?? "5") || 5,
    pixKey: map.pix_key ?? "",
    pixHolder: map.pix_holder ?? "Valter A Borges",
    pixBank: map.pix_bank ?? "Mercado Pago",
    pixMessage: map.pix_message ?? DEFAULT_PIX_MESSAGE,
    templates: {
      lembrete: map.tpl_lembrete ?? "",
      vencimento: map.tpl_vencimento ?? "",
      cobranca: map.tpl_cobranca ?? "",
      vencida: map.tpl_vencida ?? "",
      atraso: map.tpl_atraso ?? "",
      tresDias: map.tpl_tres_dias ?? "",
      quatroDias: map.tpl_quatro_dias ?? "",
      venceHoje: map.tpl_vence_hoje ?? "",
      renovacao: map.tpl_renovacao ?? "",
    },
  };
}

function buildPixBlock(map: Record<string, string>): string {
  const pixKey = (map.pix_key ?? "").trim();
  const pixHolder = (map.pix_holder ?? "Valter A Borges").trim();
  const pixBank = (map.pix_bank ?? "Mercado Pago").trim();
  const raw = (map.pix_message ?? "").trim();
  if (raw) {
    return raw
      .replaceAll("{pix}", pixKey)
      .replaceAll("{titular}", pixHolder)
      .replaceAll("{banco}", pixBank);
  }
  const lines: string[] = [];
  if (pixKey) lines.push(`💳 Pix: ${pixKey}`);
  if (pixHolder) lines.push(`Titular: ${pixHolder}`);
  if (pixBank) lines.push(`Banco: ${pixBank}`);
  return lines.join("\n");
}

const tokenArg = z.string().max(200).default("");

const dateArg = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use AAAA-MM-DD).");

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export const Actions = {
  getAuthState: defineAction({
    description:
      "Reports whether an access password exists and whether the given session token is logged in.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      hasPassword: z.boolean(),
      authenticated: z.boolean(),
    }),
    async handler(ctx, args) {
      const map = await getSettingMap(ctx);
      const exp = sessions.get(args.token);
      return {
        hasPassword: Boolean(map.admin_pass_hash),
        authenticated: Boolean(exp && exp > Date.now()),
      };
    },
  }),

  setupPassword: defineAction({
    description:
      "Creates the panel access password on first use and returns a session token.",
    request: z.object({
      password: z.string().min(4, "A senha precisa de ao menos 4 caracteres.").max(100),
    }),
    response: z.object({ token: z.string() }),
    privileged: [privileged.sha256, privileged.cryptoRandom],
    async handler(ctx, args) {
      const map = await getSettingMap(ctx);
      if (map.admin_pass_hash) {
        throw new Error("A senha já foi criada. Faça login.");
      }
      const salt = await randomHex(ctx, 8);
      await setSetting(ctx, "admin_salt", salt);
      await setSetting(ctx, "admin_pass_hash", await hashPassword(ctx, args.password, salt));
      ctx.invalidateQueries();
      return { token: await issueToken(ctx) };
    },
  }),

  login: defineAction({
    description:
      "Logs in with the access e-mail (the company Pix e-mail) plus the panel access password and returns a session token.",
    request: z.object({
      email: z.string().trim().min(1, "Digite o e-mail de acesso.").max(200),
      password: z.string().min(1).max(100),
    }),
    response: z.object({ token: z.string() }),
    privileged: [privileged.sha256, privileged.cryptoRandom],
    async handler(ctx, args) {
      // E-mail de acesso do painel: o e-mail do Pix da empresa. A senha
      // continua sendo a senha atual do painel (admin_pass_hash) — nada
      // muda nela; o login só entra com e-mail E senha certos.
      const ACCESS_EMAIL = "socialprimebr12@gmail.com";
      if (args.email.trim().toLowerCase() !== ACCESS_EMAIL) {
        throw new Error("E-mail de acesso incorreto. Tente novamente.");
      }
      const map = await getSettingMap(ctx);
      const salt = map.admin_salt ?? "";
      const expected = map.admin_pass_hash ?? "";
      if (!expected) throw new Error("Nenhuma senha criada ainda.");
      if ((await hashPassword(ctx, args.password, salt)) !== expected) {
        throw new Error("Senha incorreta. Tente novamente.");
      }
      return { token: await issueToken(ctx) };
    },
  }),

  logout: defineAction({
    description: "Ends the given session.",
    request: z.object({ token: tokenArg }),
    response: z.object({ ok: z.literal(true) }),
    async handler(_ctx, args): Promise<{ ok: true }> {
      sessions.delete(args.token);
      return { ok: true };
    },
  }),

  changePassword: defineAction({
    description: "Changes the panel access password after verifying the current one.",
    request: z.object({
      token: tokenArg,
      currentPassword: z.string().min(1).max(100),
      newPassword: z.string().min(4, "A nova senha precisa de ao menos 4 caracteres.").max(100),
    }),
    response: z.object({ ok: z.literal(true) }),
    privileged: [privileged.sha256, privileged.cryptoRandom],
    async handler(ctx, args): Promise<{ ok: true }> {
      requireAuth(args.token);
      const map = await getSettingMap(ctx);
      const salt = map.admin_salt ?? "";
      if ((await hashPassword(ctx, args.currentPassword, salt)) !== (map.admin_pass_hash ?? "")) {
        throw new Error("Senha atual incorreta.");
      }
      const newSalt = await randomHex(ctx, 8);
      await setSetting(ctx, "admin_salt", newSalt);
      await setSetting(ctx, "admin_pass_hash", await hashPassword(ctx, args.newPassword, newSalt));
      return { ok: true };
    },
  }),

  getDashboard: defineAction({
    description:
      "Returns dashboard totals: client counts by status (including a separate due-today count), current-month revenue, pending amount, upcoming due dates, the full due-today and overdue client lists, and recent payments.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      totalClients: z.number(),
      emDia: z.number(),
      proximos: z.number(),
      // Clients whose subscription is due TODAY (status "proximo" with
      // daysUntilDue === 0), counted separately from the ones due in the
      // next days so the panel can show them on their own.
      venceHoje: z.number(),
      atrasados: z.number(),
      monthRevenueCents: z.number(),
      pendingCents: z.number(),
      upcoming: z.array(clientOut),
      // Full lists for the "Cobrar agora" area: everyone due today and
      // everyone overdue (most late first), not truncated like `upcoming`.
      dueToday: z.array(clientOut),
      overdue: z.array(clientOut),
      recentPayments: z.array(paymentOut),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      // Regra do prazo do teste: exclui automaticamente quem fez o
      // teste, não pagou e passou dos 5 dias úteis (ver
      // purgeExpiredTestClients) antes de montar os totais.
      await purgeExpiredTestClients(ctx);
      await ensureEmojiTemplates(ctx);
      const map = await getSettingMap(ctx);
      const dueSoonDays = Number(map.due_soon_days ?? "5") || 5;
      const today = todayStr();
      const monthPrefix = today.slice(0, 7);

      const clientRows = await db.select().from(schema.clients);
      const outs = clientRows.map((r) => toClientOut(r, today, dueSoonDays));
      const emDia = outs.filter((c) => c.status === "em_dia").length;
      const proximosList = outs
        .filter((c) => c.status === "proximo")
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      const dueTodayList = proximosList.filter((c) => c.daysUntilDue === 0);
      const atrasadosList = outs
        .filter((c) => c.status === "atrasado")
        .sort((a, b) => b.daysLate - a.daysLate);

      const paymentRows = await db
        .select()
        .from(schema.payments)
        .orderBy(desc(schema.payments.id))
        .limit(200);
      const pcEntryRows = await db.select().from(schema.pcGamerEntries);
      const pcPaymentIds = new Set(pcEntryRows.map((e) => e.paymentId));
      const receiptRowsDash = await db.select().from(schema.receipts);
      const receiptNumberByPayment = new Map(
        receiptRowsDash.map((r) => [r.paymentId, receiptNumberLabel(r.number)]),
      );
      const monthRevenueCents = paymentRows
        .filter((p) => p.paidAt.startsWith(monthPrefix))
        .reduce((sum, p) => sum + p.amountCents, 0);
      const pendingCents = outs
        .filter((c) => c.status !== "em_dia")
        .reduce((sum, c) => sum + c.amountCents, 0);

      return {
        totalClients: outs.length,
        emDia,
        proximos: proximosList.length,
        venceHoje: dueTodayList.length,
        atrasados: atrasadosList.length,
        monthRevenueCents,
        pendingCents,
        upcoming: proximosList.slice(0, 5),
        dueToday: dueTodayList,
        overdue: atrasadosList,
        recentPayments: paymentRows.slice(0, 5).map((p) => ({
          id: p.id,
          clientId: p.clientId,
          clientName: p.clientName,
          amountCents: p.amountCents,
          method: p.method,
          paidAt: p.paidAt,
          previousDueDate: p.previousDueDate,
          newDueDate: p.newDueDate,
          notes: p.notes,
          createdAt: new Date(p.createdAt).toISOString(),
          inPcGamer: pcPaymentIds.has(p.id),
          receiptNumber: receiptNumberByPayment.get(p.id) ?? null,
        })),
      };
    },
  }),

  listClients: defineAction({
    description:
      "Lists clients with computed payment status, with optional search, status filter and sorting.",
    request: z.object({
      token: tokenArg,
      search: z.string().max(120).default(""),
      status: z.enum(["todos", "em_dia", "proximo", "atrasado"]).default("todos"),
      sort: z.enum(["vencimento", "nome", "valor"]).default("vencimento"),
    }),
    response: z.object({ clients: z.array(clientOut) }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      // Regra do prazo do teste: quem fez o teste, não pagou e passou
      // dos 5 dias úteis é excluído automaticamente antes da lista.
      await purgeExpiredTestClients(ctx);
      const map = await getSettingMap(ctx);
      const dueSoonDays = Number(map.due_soon_days ?? "5") || 5;
      const today = todayStr();
      const rows = await db.select().from(schema.clients);
      let outs = rows.map((r) => toClientOut(r, today, dueSoonDays));

      const q = args.search.trim().toLowerCase();
      if (q) {
        const qDigits = digitsOnly(q);
        outs = outs.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (qDigits.length > 0 && digitsOnly(c.whatsapp).includes(qDigits)),
        );
      }
      if (args.status !== "todos") {
        outs = outs.filter((c) => c.status === args.status);
      }
      if (args.sort === "vencimento") {
        outs.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      } else if (args.sort === "nome") {
        outs.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      } else {
        outs.sort((a, b) => b.amountCents - a.amountCents);
      }
      return { clients: outs };
    },
  }),

  createClient: defineAction({
    description: "Creates a client, optionally copying name, price and period from a plan. The new client's profile tag is created as 'aguardando_pagamento' (Aguardando pagamento) — it only becomes 'liberada' when a payment for that client is confirmed via registerPayment. The moment the client is saved, the SOCIAL PRIME BR bot publishes a welcome message with the client's name in the Community's #boas-vindas channel (when the bot and its welcome switch are on) and logs it in the bot activity.",
    request: z.object({
      token: tokenArg,
      name: z.string().trim().min(1, "Informe o nome do cliente.").max(120),
      whatsapp: z.string().trim().min(8, "Informe o WhatsApp do cliente.").max(30),
      planId: z.number().int().positive().nullable().default(null),
      planName: z.string().trim().max(80).default(""),
      amountCents: z.number().int().min(0).max(100_000_000).default(0),
      previousAmountCents: z
        .number()
        .int()
        .min(0)
        .max(100_000_000)
        .nullable()
        .default(null),
      periodDays: z.number().int().min(1).max(3650).default(30),
      startDate: dateArg,
      dueDate: dateArg.optional(),
      notes: z.string().max(1000).default(""),
    }),
    response: z.object({ client: clientOut }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const map = await getSettingMap(ctx);
      const dueSoonDays = Number(map.due_soon_days ?? "5") || 5;

      let planName = args.planName;
      let amountCents = args.amountCents;
      let periodDays = args.periodDays;
      if (args.planId) {
        const planRows = await db
          .select()
          .from(schema.plans)
          .where(eq(schema.plans.id, args.planId))
          .limit(1);
        const plan = planRows[0];
        if (!plan) throw new Error("Plano não encontrado.");
        planName = plan.name;
        amountCents = plan.priceCents;
        periodDays = plan.periodDays;
      }
      const dueDate = args.dueDate ?? addPeriod(args.startDate, periodDays);
      const now = Date.now();
      const inserted = await db
        .insert(schema.clients)
        .values({
          name: args.name,
          whatsapp: args.whatsapp,
          planId: args.planId,
          planName,
          amountCents,
          previousAmountCents: args.previousAmountCents,
          // Tag do perfil: todo cadastro novo nasce aguardando o
          // pagamento — a tag só é liberada em registerPayment.
          tagStatus: "aguardando_pagamento",
          startDate: args.startDate,
          dueDate,
          periodDays,
          notes: args.notes,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("Não foi possível salvar o cliente.");
      // Boas-vindas automática: a assistente/bot detecta o novo cadastro
      // na hora e dá as boas-vindas ao cliente, pelo nome, no canal
      // #boas-vindas da Comunidade. É best-effort: uma falha aqui nunca
      // pode derrubar o cadastro, que já foi salvo.
      try {
        await publishNewClientWelcome(ctx, map, row.name, row.planName);
      } catch {
        // O cliente está salvo; a boas-vindas é um extra do bot.
      }
      ctx.invalidateQueries();
      return { client: toClientOut(row, todayStr(), dueSoonDays) };
    },
  }),

  updateClient: defineAction({
    description: "Updates an existing client's data.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      name: z.string().trim().min(1, "Informe o nome do cliente.").max(120),
      whatsapp: z.string().trim().min(8, "Informe o WhatsApp do cliente.").max(30),
      planId: z.number().int().positive().nullable().default(null),
      planName: z.string().trim().max(80).default(""),
      amountCents: z.number().int().min(0).max(100_000_000),
      previousAmountCents: z
        .number()
        .int()
        .min(0)
        .max(100_000_000)
        .nullable()
        .default(null),
      periodDays: z.number().int().min(1).max(3650),
      startDate: dateArg,
      dueDate: dateArg,
      notes: z.string().max(1000).default(""),
    }),
    response: z.object({ client: clientOut }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const map = await getSettingMap(ctx);
      const dueSoonDays = Number(map.due_soon_days ?? "5") || 5;
      const updated = await db
        .update(schema.clients)
        .set({
          name: args.name,
          whatsapp: args.whatsapp,
          planId: args.planId,
          planName: args.planName,
          amountCents: args.amountCents,
          previousAmountCents: args.previousAmountCents,
          periodDays: args.periodDays,
          startDate: args.startDate,
          dueDate: args.dueDate,
          notes: args.notes,
          updatedAt: Date.now(),
        })
        .where(eq(schema.clients.id, args.id))
        .returning();
      const row = updated[0];
      if (!row) throw new Error("Cliente não encontrado.");
      ctx.invalidateQueries();
      return { client: toClientOut(row, todayStr(), dueSoonDays) };
    },
  }),

  startClientTest: defineAction({
    description:
      "Starts a free test for a client: 1, 3 or 6 hours from now. Records which test was chosen, the start instant and the end instant on the client row. A test is NOT a payment: it never changes the client's due date or profile tag — the client stays 'aguardando_pagamento' until a payment is confirmed. Starting a new test replaces any previous one. When the test ends, the client has 5 business days (Mon–Fri, America/Sao_Paulo) to answer and pay; the deadline (deadlineDate/businessDaysRemaining) is returned with the test, and if the deadline passes with no payment confirmed, the panel automatically deletes that test client (paid clients and clients without a test are never deleted by this rule).",
    request: z.object({
      token: tokenArg,
      clientId: z.number().int().positive(),
      hours: z.union([z.literal(1), z.literal(3), z.literal(6)]),
    }),
    response: z.object({ client: clientOut }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const map = await getSettingMap(ctx);
      const dueSoonDays = Number(map.due_soon_days ?? "5") || 5;
      const now = Date.now();
      const updated = await db
        .update(schema.clients)
        .set({
          testHours: args.hours,
          testStartedAt: now,
          testEndsAt: now + args.hours * 60 * 60 * 1000,
          updatedAt: now,
        })
        .where(eq(schema.clients.id, args.clientId))
        .returning();
      const row = updated[0];
      if (!row) throw new Error("Cliente não encontrado.");
      ctx.invalidateQueries();
      return { client: toClientOut(row, todayStr(), dueSoonDays) };
    },
  }),

  endClientTest: defineAction({
    description:
      "Ends/clears a client's free test, removing the test record from the client. Does not touch the due date, the profile tag or any payment.",
    request: z.object({
      token: tokenArg,
      clientId: z.number().int().positive(),
    }),
    response: z.object({ client: clientOut }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const map = await getSettingMap(ctx);
      const dueSoonDays = Number(map.due_soon_days ?? "5") || 5;
      const updated = await db
        .update(schema.clients)
        .set({
          testHours: null,
          testStartedAt: null,
          testEndsAt: null,
          updatedAt: Date.now(),
        })
        .where(eq(schema.clients.id, args.clientId))
        .returning();
      const row = updated[0];
      if (!row) throw new Error("Cliente não encontrado.");
      ctx.invalidateQueries();
      return { client: toClientOut(row, todayStr(), dueSoonDays) };
    },
  }),

  cleanupExpiredTestClients: defineAction({
    description:
      "Applies the test deadline rule right now: deletes every client who took a free test (1h, 3h or 6h), never confirmed a payment (profile tag not liberada and no payment rows) and whose 5-business-day deadline after the test ended has already passed. Returns the names deleted. Paid clients and clients without a test are never deleted. The same purge also runs automatically inside listClients, getDashboard and askAssistant, so opening the panel applies the rule.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      deleted: z.array(z.string()),
      count: z.number(),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const deleted = await purgeExpiredTestClients(ctx);
      return { deleted, count: deleted.length };
    },
  }),

  deleteClient: defineAction({
    description:
      "Deletes a client. Their payment and reminder history is kept in the reports.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.clients).where(eq(schema.clients.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listPlans: defineAction({
    description: "Lists all subscription plans, ensuring the 4 default SOCIAL PRIME BR plans exist.",
    request: z.object({ token: tokenArg }),
    response: z.object({ plans: z.array(planOut) }),
    async handler(ctx, args) {
      requireAuth(args.token);
      await ensureDefaultPlans(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.plans)
        .orderBy(asc(schema.plans.periodDays), asc(schema.plans.name));
      return {
        plans: rows.map((p) => ({
          id: p.id,
          name: p.name,
          priceCents: p.priceCents,
          periodDays: p.periodDays,
          active: p.active === 1,
        })),
      };
    },
  }),

  seedDefaultPlans: defineAction({
    description:
      "Ensures the 4 default plans (1 MÊS R$35/30d, 3 MESES R$75/90d, 6 MESES R$120/180d, 12 MESES R$300/365d) exist without duplicating, correcting price and period when a plan with the same name already exists, and keeps the Pix key, holder and bank registered. Does not delete any client or data.",
    request: z.object({}),
    response: z.object({ plans: z.array(planOut), settings: settingsOut }),
    async handler(ctx) {
      await ensureDefaultPlans(ctx);
      await ensurePixSettings(ctx);
      await ensureEmojiTemplates(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.plans)
        .orderBy(asc(schema.plans.periodDays), asc(schema.plans.name));
      const map = await getSettingMap(ctx);
      ctx.invalidateQueries();
      return {
        plans: rows.map((p) => ({
          id: p.id,
          name: p.name,
          priceCents: p.priceCents,
          periodDays: p.periodDays,
          active: p.active === 1,
        })),
        settings: toSettingsOut(map),
      };
    },
  }),

  applyClientPriceAdjustment: defineAction({
    description:
      "Applies a price adjustment (reajuste) to the registered client with the given name whose current value matches expectedCurrentCents: sets the client's value to newCents and keeps the old value as previousAmountCents so her WhatsApp cobrança/lembrete messages carry the adjustment notice (old value -> new value). Payment and reminder history rows are never touched. Idempotent: a client already at newCents with previousAmountCents = expectedCurrentCents is reported as already adjusted; a client that is not found is reported, never created.",
    request: z.object({
      clientName: z.string().trim().min(1).max(120),
      expectedCurrentCents: z.number().int().min(0).max(100_000_000),
      newCents: z.number().int().min(1).max(100_000_000),
    }),
    response: z.object({
      found: z.boolean(),
      updatedCount: z.number(),
      alreadyCount: z.number(),
      clients: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          amountCents: z.number(),
          previousAmountCents: z.number().nullable(),
          dueDate: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const target = args.clientName.trim().toLowerCase();
      const rows = await db.select().from(schema.clients);
      const matches = rows.filter(
        (r) => r.name.trim().toLowerCase() === target,
      );
      let updatedCount = 0;
      let alreadyCount = 0;
      const out: {
        id: number;
        name: string;
        amountCents: number;
        previousAmountCents: number | null;
        dueDate: string;
      }[] = [];
      for (const row of matches) {
        let current = row;
        if (
          row.amountCents === args.newCents &&
          row.previousAmountCents === args.expectedCurrentCents
        ) {
          alreadyCount += 1;
        } else if (row.amountCents === args.expectedCurrentCents) {
          const updated = await db
            .update(schema.clients)
            .set({
              amountCents: args.newCents,
              previousAmountCents: args.expectedCurrentCents,
              updatedAt: Date.now(),
            })
            .where(eq(schema.clients.id, row.id))
            .returning();
          current = updated[0] ?? {
            ...row,
            amountCents: args.newCents,
            previousAmountCents: args.expectedCurrentCents,
          };
          updatedCount += 1;
        } else if (
          row.amountCents === args.newCents &&
          row.previousAmountCents == null
        ) {
          // Value already at the new price but the notice is missing:
          // register the old value so the messages carry the warning.
          const updated = await db
            .update(schema.clients)
            .set({
              previousAmountCents: args.expectedCurrentCents,
              updatedAt: Date.now(),
            })
            .where(eq(schema.clients.id, row.id))
            .returning();
          current = updated[0] ?? {
            ...row,
            previousAmountCents: args.expectedCurrentCents,
          };
          updatedCount += 1;
        }
        out.push({
          id: current.id,
          name: current.name,
          amountCents: current.amountCents,
          previousAmountCents: current.previousAmountCents ?? null,
          dueDate: current.dueDate,
        });
      }
      if (updatedCount > 0) ctx.invalidateQueries();
      return {
        found: matches.length > 0,
        updatedCount,
        alreadyCount,
        clients: out,
      };
    },
  }),

  createPlan: defineAction({
    description: "Creates a subscription plan with name, price and period in days.",
    request: z.object({
      token: tokenArg,
      name: z.string().trim().min(1, "Informe o nome do plano.").max(80),
      priceCents: z.number().int().min(0).max(100_000_000),
      periodDays: z.number().int().min(1).max(3650),
    }),
    response: z.object({ plan: planOut }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.plans)
        .values({
          name: args.name,
          priceCents: args.priceCents,
          periodDays: args.periodDays,
          active: 1,
          createdAt: Date.now(),
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("Não foi possível salvar o plano.");
      ctx.invalidateQueries();
      return {
        plan: {
          id: row.id,
          name: row.name,
          priceCents: row.priceCents,
          periodDays: row.periodDays,
          active: row.active === 1,
        },
      };
    },
  }),

  updatePlan: defineAction({
    description: "Updates a plan's name, price, period or active flag.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      name: z.string().trim().min(1, "Informe o nome do plano.").max(80),
      priceCents: z.number().int().min(0).max(100_000_000),
      periodDays: z.number().int().min(1).max(3650),
      active: z.boolean(),
    }),
    response: z.object({ plan: planOut }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const updated = await db
        .update(schema.plans)
        .set({
          name: args.name,
          priceCents: args.priceCents,
          periodDays: args.periodDays,
          active: args.active ? 1 : 0,
        })
        .where(eq(schema.plans.id, args.id))
        .returning();
      const row = updated[0];
      if (!row) throw new Error("Plano não encontrado.");
      ctx.invalidateQueries();
      return {
        plan: {
          id: row.id,
          name: row.name,
          priceCents: row.priceCents,
          periodDays: row.periodDays,
          active: row.active === 1,
        },
      };
    },
  }),

  deletePlan: defineAction({
    description: "Deletes a plan. Clients keep the plan snapshot saved on their record.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.plans).where(eq(schema.plans.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  registerPayment: defineAction({
    description:
      "Registers a payment for a client and renews the due date by the plan period (starting from the later of today or the current due date; the standard 1/3/6/12-month plans advance by whole calendar months, keeping the same day of month — e.g. due 23/12/2026 + 6 months = 23/06/2027). Confirming the payment also LIBERA the client's profile tag: tagStatus goes from 'aguardando_pagamento' to 'liberada' in the same update. A nota fiscal/recibo for the payment is generated automatically in the same flow (returned as `receipt`) so it can be viewed, downloaded and sent to the client on WhatsApp. The amount is NOT moved to the PC Gamer cofrinho here — that is the separate transferToPcGamer action, triggered by the transfer button inside the client / on the payment confirmation screen.",
    request: z.object({
      token: tokenArg,
      clientId: z.number().int().positive(),
      amountCents: z.number().int().min(1, "Informe o valor do pagamento.").max(100_000_000),
      method: z.enum(["Pix", "Dinheiro", "Cartão", "Boleto", "Outro"]),
      paidAt: dateArg,
      notes: z.string().max(500).default(""),
    }),
    response: z.object({
      payment: paymentOut,
      client: clientOut,
      pcGamerTotalCents: z.number().int(),
      receipt: receiptOut,
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const map = await getSettingMap(ctx);
      const dueSoonDays = Number(map.due_soon_days ?? "5") || 5;
      const today = todayStr();

      const rows = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, args.clientId))
        .limit(1);
      const client = rows[0];
      if (!client) throw new Error("Cliente não encontrado.");

      const base =
        diffDays(today, client.dueDate) > 0 ? client.dueDate : today;
      const newDueDate = addPeriod(base, client.periodDays);

      const inserted = await db
        .insert(schema.payments)
        .values({
          clientId: client.id,
          clientName: client.name,
          amountCents: args.amountCents,
          method: args.method,
          paidAt: args.paidAt,
          previousDueDate: client.dueDate,
          newDueDate,
          notes: args.notes,
          createdAt: Date.now(),
        })
        .returning();
      const payment = inserted[0];
      if (!payment) throw new Error("Não foi possível registrar o pagamento.");

      // Nota fiscal/recibo: generated AUTOMATICALLY for every confirmed
      // payment, with the client's name, plan, amount, payment date,
      // payment method and the SOCIAL PRIME BR data, so the confirmation
      // screen can show it and offer view/download/WhatsApp send.
      const receiptRow = await ensureReceiptForPayment(
        ctx,
        payment,
        client.planName,
        map,
      );
      const receipt = toReceiptOut(receiptRow);

      // PC Gamer: the transfer into Valter's cofrinho is an explicit step
      // done with the "Transferir para o PC Gamer" button inside the client
      // (transferToPcGamer) — here we only report the current cofrinho
      // total so the confirmation screen can show it.
      const pcRows = await db.select().from(schema.pcGamerEntries);
      const pcGamerTotalCents = pcRows.reduce((s, e) => s + e.amountCents, 0);
      const paymentInPcGamer = pcRows.some((e) => e.paymentId === payment.id);

      const updated = await db
        .update(schema.clients)
        .set({
          dueDate: newDueDate,
          // The payment settles the current due date at the current value,
          // so a pending reajuste notice has done its job and is cleared.
          previousAmountCents: null,
          // Pagamento confirmado = tag do perfil LIBERADA.
          tagStatus: "liberada",
          updatedAt: Date.now(),
        })
        .where(eq(schema.clients.id, client.id))
        .returning();
      const updatedClient = updated[0] ?? {
        ...client,
        dueDate: newDueDate,
        previousAmountCents: null,
        tagStatus: "liberada" as const,
      };

      ctx.invalidateQueries();
      return {
        payment: {
          id: payment.id,
          clientId: payment.clientId,
          clientName: payment.clientName,
          amountCents: payment.amountCents,
          method: payment.method,
          paidAt: payment.paidAt,
          previousDueDate: payment.previousDueDate,
          newDueDate: payment.newDueDate,
          notes: payment.notes,
          createdAt: new Date(payment.createdAt).toISOString(),
          inPcGamer: paymentInPcGamer,
          receiptNumber: receipt.number,
        },
        client: toClientOut(updatedClient, today, dueSoonDays),
        pcGamerTotalCents,
        receipt,
      };
    },
  }),

  getReceipt: defineAction({
    description:
      "Returns the nota fiscal/recibo of one payment, generating it on the spot if the payment predates the automatic receipt feature. Used by the panel to view and download the receipt.",
    request: z.object({
      token: tokenArg,
      paymentId: z.number().int().positive(),
    }),
    response: z.object({ receipt: receiptOut }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, args.paymentId))
        .limit(1);
      const payment = rows[0];
      if (!payment) throw new Error("Pagamento não encontrado.");
      const map = await getSettingMap(ctx);
      const clientRows = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, payment.clientId))
        .limit(1);
      const row = await ensureReceiptForPayment(
        ctx,
        payment,
        clientRows[0]?.planName ?? "",
        map,
      );
      ctx.invalidateQueries();
      return {
        receipt: toReceiptOut(row, clientRows[0]?.tagStatus ?? "liberada"),
      };
    },
  }),

  listReceipts: defineAction({
    description:
      "Lists the notas fiscais/recibos generated by the panel, newest first, each with the full receipt text for viewing and downloading.",
    request: z.object({
      token: tokenArg,
      limit: z.number().int().positive().max(500).default(200),
    }),
    response: z.object({ receipts: z.array(receiptOut) }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.receipts)
        .orderBy(desc(schema.receipts.id))
        .limit(args.limit);
      const clientRows = await db
        .select({ id: schema.clients.id, tagStatus: schema.clients.tagStatus })
        .from(schema.clients);
      const tagByClient = new Map(clientRows.map((c) => [c.id, c.tagStatus]));
      return {
        receipts: rows.map((r) =>
          toReceiptOut(r, tagByClient.get(r.clientId) ?? "liberada"),
        ),
      };
    },
  }),

  sendReceipt: defineAction({
    description:
      "Builds the WhatsApp send for a payment's nota fiscal/recibo: returns the wa.me link addressed to the client with the full receipt text (client name, plan, amount, payment date, payment method and SOCIAL PRIME BR data) and logs the send in the history as kind 'recibo'. Opening the link in WhatsApp and tapping send there delivers it — the same send pattern as the panel's other WhatsApp messages.",
    request: z.object({
      token: tokenArg,
      paymentId: z.number().int().positive(),
    }),
    response: z.object({
      url: z.string(),
      message: z.string(),
      receipt: receiptOut,
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, args.paymentId))
        .limit(1);
      const payment = rows[0];
      if (!payment) throw new Error("Pagamento não encontrado.");
      const clientRows = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, payment.clientId))
        .limit(1);
      const client = clientRows[0];
      if (!client) {
        throw new Error(
          "Cliente não encontrado — sem o WhatsApp dele não dá para enviar a nota.",
        );
      }
      if (digitsOnly(client.whatsapp).length < 8) {
        throw new Error("O cliente não tem um WhatsApp válido cadastrado.");
      }
      const map = await getSettingMap(ctx);
      const row = await ensureReceiptForPayment(
        ctx,
        payment,
        client.planName,
        map,
      );
      const receipt = toReceiptOut(row, client.tagStatus);
      const message = receipt.text;
      await db.insert(schema.reminders).values({
        clientId: client.id,
        clientName: client.name,
        kind: "recibo",
        message,
        sentAt: Date.now(),
      });
      ctx.invalidateQueries();
      return {
        url: `https://wa.me/${waPhone(client.whatsapp)}?text=${encodeURIComponent(message)}`,
        message,
        receipt,
      };
    },
  }),

  sendRenewalConfirmation: defineAction({
    description:
      "Builds the WhatsApp send of the Comprovante de Renovação — the payment-confirmation message (template editable in Configurações) — for one confirmed payment: client name, renewal date (the payment date), amount paid, plan, status 'Assinatura ativa', the client's PROFILE tag only ({tag} = Tag liberada / Aguardando pagamento — never Equipe, Subdono, Distribuidor, DONO or BOT) and the next due date at 23:55, all filled from that payment's real data. Returns the wa.me link addressed to the client and logs the send in the history as kind 'renovacao'. No Pix block and no reajuste notice are appended to a confirmation.",
    request: z.object({
      token: tokenArg,
      paymentId: z.number().int().positive(),
    }),
    response: z.object({
      url: z.string(),
      message: z.string(),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      await ensureEmojiTemplates(ctx);
      const map = await getSettingMap(ctx);
      const rows = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, args.paymentId))
        .limit(1);
      const payment = rows[0];
      if (!payment) throw new Error("Pagamento não encontrado.");
      const clientRows = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, payment.clientId))
        .limit(1);
      const client = clientRows[0];
      if (!client) {
        throw new Error(
          "Cliente não encontrado — sem o WhatsApp dele não dá para enviar a confirmação.",
        );
      }
      if (digitsOnly(client.whatsapp).length < 8) {
        throw new Error("O cliente não tem um WhatsApp válido cadastrado.");
      }
      const template = (map.tpl_renovacao ?? "").trim();
      if (!template) {
        throw new Error(
          "A mensagem de Comprovante de Renovação está vazia — escreva o modelo em Configurações → Mensagens do WhatsApp.",
        );
      }
      // Filled from THIS payment's real data: {data} is the renewal date
      // (the day the client paid), {vencimento} is the new due date the
      // payment generated, and the due time is fixed at 23:55 — the time
      // in the owner's model — so "{vencimento} às {hora}:00" renders
      // "27/12/2026 às 23:55:00". {tag} is ONLY the client's profile tag
      // (Tag liberada / Aguardando pagamento) — no other tag goes here.
      // If the owner edited the template and removed {tag}, the tag line
      // is still included (the owner asked for the tag on the
      // comprovante): it is inserted right before the closing thanks.
      const tagLabel = profileTagLabel(client.tagStatus);
      let message = template
        .replaceAll("{hora}", "23:55")
        .replaceAll("{nome}", client.name)
        .replaceAll("{plano}", client.planName || "assinatura")
        .replaceAll("{valor}", fmtBRL(payment.amountCents))
        .replaceAll("{data}", fmtDateBR(payment.paidAt))
        .replaceAll("{tag}", tagLabel)
        .replaceAll("{vencimento}", fmtDateBR(payment.newDueDate));
      if (!template.includes("{tag}") && !message.includes("Tag do perfil")) {
        const tagLine = `🏷️ Tag do perfil: ${tagLabel}`;
        const thanksAt = message.indexOf("\n\nA Social Prime BR agradece");
        message =
          thanksAt >= 0
            ? `${message.slice(0, thanksAt)}\n${tagLine}${message.slice(thanksAt)}`
            : `${message}\n${tagLine}`;
      }
      await db.insert(schema.reminders).values({
        clientId: client.id,
        clientName: client.name,
        kind: "renovacao",
        message,
        sentAt: Date.now(),
      });
      ctx.invalidateQueries();
      return {
        url: `https://wa.me/${waPhone(client.whatsapp)}?text=${encodeURIComponent(message)}`,
        message,
      };
    },
  }),

  getComprovante: defineAction({
    description:
      "Returns the comprovante de pagamento of a client: the proof of the client's most recent CONFIRMED payment (client name, plan, amount paid, payment date, payment method, renewed due date and the SOCIAL PRIME BR data), taken from that payment's automatically generated receipt. It is NOT a boleto to pay. Returns comprovante: null when the client has no confirmed payment yet. Used by the Clients tab to view the comprovante document, download it as a PDF file and send it to the client as a WhatsApp document.",
    request: z.object({
      token: tokenArg,
      clientId: z.number().int().positive(),
    }),
    response: z.object({ comprovante: receiptOut.nullable() }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, args.clientId))
        .limit(1);
      const client = rows[0];
      if (!client) throw new Error("Cliente não encontrado.");
      const map = await getSettingMap(ctx);
      const row = await latestPaymentReceipt(ctx, client, map);
      ctx.invalidateQueries();
      return {
        comprovante: row ? toReceiptOut(row, client.tagStatus) : null,
      };
    },
  }),

  sendComprovante: defineAction({
    description:
      "Registers the WhatsApp send of a client's comprovante de pagamento — the proof of their most recent confirmed payment (NOT a boleto to pay), shared as a formatted PDF document from the panel with a short caption. Returns the caption and a wa.me fallback link (a wa.me link cannot attach files, so the fallback opens the client's chat with the caption for the owner to attach the downloaded PDF) and logs the send in the history as kind 'comprovante'. Fails when the client has no confirmed payment yet.",
    request: z.object({
      token: tokenArg,
      clientId: z.number().int().positive(),
    }),
    response: z.object({
      url: z.string(),
      message: z.string(),
      comprovante: receiptOut,
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, args.clientId))
        .limit(1);
      const client = rows[0];
      if (!client) throw new Error("Cliente não encontrado.");
      if (digitsOnly(client.whatsapp).length < 8) {
        throw new Error("O cliente não tem um WhatsApp válido cadastrado.");
      }
      const map = await getSettingMap(ctx);
      const row = await latestPaymentReceipt(ctx, client, map);
      if (!row) {
        throw new Error(
          "Este cliente ainda não tem um pagamento confirmado no painel — o comprovante só existe depois que o pagamento é registrado.",
        );
      }
      const comprovante = toReceiptOut(row, client.tagStatus);
      const message = buildComprovanteCaption(row, client.tagStatus);
      await db.insert(schema.reminders).values({
        clientId: client.id,
        clientName: client.name,
        kind: "comprovante",
        message,
        sentAt: Date.now(),
      });
      ctx.invalidateQueries();
      return {
        url: `https://wa.me/${waPhone(client.whatsapp)}?text=${encodeURIComponent(message)}`,
        message,
        comprovante,
      };
    },
  }),

  transferToPcGamer: defineAction({
    description:
      "Transfers one registered payment's amount into the PC Gamer cofrinho — the transfer function that lives inside each client (the button on each client card in the Clients list, the client detail and the payment confirmation screen). Idempotent: a payment already transferred is reported, never duplicated.",
    request: z.object({
      token: tokenArg,
      paymentId: z.number().int().positive(),
    }),
    response: z.object({
      ok: z.literal(true),
      alreadyTransferred: z.boolean(),
      amountCents: z.number().int(),
      pcGamerTotalCents: z.number().int(),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, args.paymentId))
        .limit(1);
      const payment = rows[0];
      if (!payment) throw new Error("Pagamento não encontrado.");

      const existing = await db
        .select()
        .from(schema.pcGamerEntries)
        .where(eq(schema.pcGamerEntries.paymentId, payment.id))
        .limit(1);
      let alreadyTransferred = false;
      if (existing[0]) {
        alreadyTransferred = true;
      } else {
        await db.insert(schema.pcGamerEntries).values({
          paymentId: payment.id,
          clientName: payment.clientName,
          amountCents: payment.amountCents,
          createdAt: Date.now(),
        });
      }
      const pcRows = await db.select().from(schema.pcGamerEntries);
      const pcGamerTotalCents = pcRows.reduce((s, e) => s + e.amountCents, 0);
      ctx.invalidateQueries();
      return {
        ok: true as const,
        alreadyTransferred,
        amountCents: payment.amountCents,
        pcGamerTotalCents,
      };
    },
  }),

  getPcGamer: defineAction({
    description:
      "Returns the PC Gamer cofrinho: accumulated total (one entry per confirmed payment), the goal in cents (0 = no goal set) and the transfer history, newest first.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      totalCents: z.number().int(),
      goalCents: z.number().int(),
      entries: z.array(
        z.object({
          id: z.number().int(),
          paymentId: z.number().int(),
          clientName: z.string(),
          amountCents: z.number().int(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const map = await getSettingMap(ctx);
      const goalCents = Math.max(
        0,
        Math.trunc(Number(map.pc_gamer_goal_cents ?? "0")) || 0,
      );
      const rows = await db
        .select()
        .from(schema.pcGamerEntries)
        .orderBy(desc(schema.pcGamerEntries.id));
      return {
        totalCents: rows.reduce((s, e) => s + e.amountCents, 0),
        goalCents,
        entries: rows.slice(0, 200).map((e) => ({
          id: e.id,
          paymentId: e.paymentId,
          clientName: e.clientName,
          amountCents: e.amountCents,
          createdAt: new Date(e.createdAt).toISOString(),
        })),
      };
    },
  }),

  removePcGamerEntry: defineAction({
    description:
      "Removes ONE value from the PC Gamer cofrinho (one transfer entry) WITHOUT deleting the payment itself — it undoes a transfer: the amount leaves the cofrinho total, the payment stays registered in Pagamentos and can be transferred to the PC Gamer again later. Used by the Remover button next to each entry in the PC Gamer history and by the assistant when the owner asks her to remove a value from the cofrinho and confirms.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.pcGamerEntries)
        .where(eq(schema.pcGamerEntries.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setPcGamerGoal: defineAction({
    description:
      "Sets the PC Gamer goal (meta) in cents; 0 clears the goal.",
    request: z.object({
      token: tokenArg,
      goalCents: z
        .number()
        .int()
        .min(0, "A meta não pode ser negativa.")
        .max(100_000_000),
    }),
    response: z.object({ goalCents: z.number().int() }),
    async handler(ctx, args) {
      requireAuth(args.token);
      await setSetting(ctx, "pc_gamer_goal_cents", String(args.goalCents));
      ctx.invalidateQueries();
      return { goalCents: args.goalCents };
    },
  }),

  listPayments: defineAction({
    description: "Lists payment history, newest first.",
    request: z.object({
      token: tokenArg,
      limit: z.number().int().positive().max(500).default(200),
    }),
    response: z.object({ payments: z.array(paymentOut) }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.payments)
        .orderBy(desc(schema.payments.id))
        .limit(args.limit);
      const pcRows = await db.select().from(schema.pcGamerEntries);
      const pcPaymentIds = new Set(pcRows.map((e) => e.paymentId));
      const receiptRows = await db.select().from(schema.receipts);
      const receiptNumberByPayment = new Map(
        receiptRows.map((r) => [r.paymentId, receiptNumberLabel(r.number)]),
      );
      return {
        payments: rows.map((p) => ({
          id: p.id,
          clientId: p.clientId,
          clientName: p.clientName,
          amountCents: p.amountCents,
          method: p.method,
          paidAt: p.paidAt,
          previousDueDate: p.previousDueDate,
          newDueDate: p.newDueDate,
          notes: p.notes,
          createdAt: new Date(p.createdAt).toISOString(),
          inPcGamer: pcPaymentIds.has(p.id),
          receiptNumber: receiptNumberByPayment.get(p.id) ?? null,
        })),
      };
    },
  }),

  deletePayment: defineAction({
    description:
      "Deletes a payment and reverts the client's due date when it is still the due date that payment created. If the client is left with no payment at all, the profile tag goes back to 'aguardando_pagamento' (it is only 'liberada' while a confirmed payment exists).",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, args.id))
        .limit(1);
      const payment = rows[0];
      if (payment) {
        const clientRows = await db
          .select()
          .from(schema.clients)
          .where(eq(schema.clients.id, payment.clientId))
          .limit(1);
        const client = clientRows[0];
        if (client && client.dueDate === payment.newDueDate) {
          await db
            .update(schema.clients)
            .set({ dueDate: payment.previousDueDate, updatedAt: Date.now() })
            .where(eq(schema.clients.id, client.id));
        }
        await db
          .delete(schema.payments)
          .where(eq(schema.payments.id, payment.id));
        // The PC Gamer transfer leaves with the payment it came from.
        await db
          .delete(schema.pcGamerEntries)
          .where(eq(schema.pcGamerEntries.paymentId, payment.id));
        // The nota fiscal/recibo belongs to the payment and leaves with it.
        await db
          .delete(schema.receipts)
          .where(eq(schema.receipts.paymentId, payment.id));
        // Tag do perfil: sem nenhum pagamento confirmado restante, a
        // tag volta para Aguardando pagamento.
        if (client) {
          const remaining = await db
            .select()
            .from(schema.payments)
            .where(eq(schema.payments.clientId, client.id))
            .limit(1);
          if (remaining.length === 0 && client.tagStatus !== "aguardando_pagamento") {
            await db
              .update(schema.clients)
              .set({ tagStatus: "aguardando_pagamento", updatedAt: Date.now() })
              .where(eq(schema.clients.id, client.id));
          }
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updatePaymentDate: defineAction({
    description:
      "Corrects the date of a registered payment (paidAt) — for when a payment was registered with the wrong date (e.g. registered today but the client actually paid/contracted yesterday). The payment's nota fiscal/recibo snapshot is updated to the same date, so the comprovante (panel view, PDF and WhatsApp) shows the real payment date. Only the date changes: amount, method and the client's due date are untouched.",
    request: z.object({
      token: tokenArg,
      paymentId: z.number().int().positive(),
      paidAt: dateArg,
    }),
    response: z.object({
      payment: paymentOut,
      receipt: receiptOut.nullable(),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, args.paymentId))
        .limit(1);
      const payment = rows[0];
      if (!payment) throw new Error("Pagamento não encontrado.");

      const updated = await db
        .update(schema.payments)
        .set({ paidAt: args.paidAt })
        .where(eq(schema.payments.id, payment.id))
        .returning();
      const updatedPayment = updated[0] ?? { ...payment, paidAt: args.paidAt };

      // The nota fiscal/comprovante snapshots the payment date when it is
      // generated — keep the snapshot in sync so the document shows the
      // corrected date everywhere (panel, PDF file and WhatsApp text).
      const receiptRows = await db
        .update(schema.receipts)
        .set({ paidAt: args.paidAt })
        .where(eq(schema.receipts.paymentId, payment.id))
        .returning();
      const receiptRow = receiptRows[0];

      const pcRows = await db
        .select()
        .from(schema.pcGamerEntries)
        .where(eq(schema.pcGamerEntries.paymentId, payment.id))
        .limit(1);

      const dateClientRows = await db
        .select({ tagStatus: schema.clients.tagStatus })
        .from(schema.clients)
        .where(eq(schema.clients.id, payment.clientId))
        .limit(1);

      ctx.invalidateQueries();
      return {
        payment: {
          id: updatedPayment.id,
          clientId: updatedPayment.clientId,
          clientName: updatedPayment.clientName,
          amountCents: updatedPayment.amountCents,
          method: updatedPayment.method,
          paidAt: updatedPayment.paidAt,
          previousDueDate: updatedPayment.previousDueDate,
          newDueDate: updatedPayment.newDueDate,
          notes: updatedPayment.notes,
          createdAt: new Date(updatedPayment.createdAt).toISOString(),
          inPcGamer: pcRows.length > 0,
          receiptNumber: receiptRow
            ? receiptNumberLabel(receiptRow.number)
            : null,
        },
        receipt: receiptRow
          ? toReceiptOut(receiptRow, dateClientRows[0]?.tagStatus ?? "liberada")
          : null,
      };
    },
  }),

  sendReminder: defineAction({
    description:
      "Builds a personalized WhatsApp message for a client from the saved template, logs it in the charge history and returns the wa.me link.",
    request: z.object({
      token: tokenArg,
      clientId: z.number().int().positive(),
      kind: z.enum([
        "lembrete",
        "vencimento",
        "cobranca",
        "vencida",
        "atraso",
        "tres_dias",
        "quatro_dias",
        "vence_hoje",
        "conversa",
      ]),
    }),
    response: z.object({ url: z.string(), message: z.string() }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      await ensureEmojiTemplates(ctx);
      const map = await getSettingMap(ctx);
      const dueSoonDays = Number(map.due_soon_days ?? "5") || 5;
      const today = todayStr();

      const rows = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, args.clientId))
        .limit(1);
      const client = rows[0];
      if (!client) throw new Error("Cliente não encontrado.");

      const phone = waPhone(client.whatsapp);
      if (args.kind === "conversa") {
        return { url: `https://wa.me/${phone}`, message: "" };
      }

      const s = clientStatus(client.dueDate, today, dueSoonDays);
      const template = map[`tpl_${args.kind}`] ?? "";
      const pixKey = (map.pix_key ?? "").trim();
      const pixHolder = (map.pix_holder ?? "Valter A Borges").trim();
      const pixBank = (map.pix_bank ?? "Mercado Pago").trim();
      const pixBlock = buildPixBlock(map);
      let message = template
        // The panel stores only the due date; the due time is fixed at
        // 23:55, the time in the owner's "Vence Hoje" model (Cassandra:
        // "Vencimento: 26/11/2026 às 23:55").
        .replaceAll("{hora}", "23:55")
        .replaceAll("{nome}", client.name)
        .replaceAll("{plano}", client.planName || "assinatura")
        .replaceAll("{valor}", fmtBRL(client.amountCents))
        .replaceAll(
          "{valor_anterior}",
          client.previousAmountCents != null
            ? fmtBRL(client.previousAmountCents)
            : fmtBRL(client.amountCents),
        )
        .replaceAll("{novo_valor}", fmtBRL(client.amountCents))
        .replaceAll("{data}", fmtDateBR(client.dueDate))
        .replaceAll("{dias}", String(s.daysLate))
        .replaceAll("{dias_restantes}", String(Math.max(0, s.daysUntilDue)))
        .replaceAll("{pix}", pixKey)
        .replaceAll("{titular}", pixHolder)
        .replaceAll("{banco}", pixBank);
      // The "Vence Hoje" message goes out EXACTLY as the owner modeled it:
      // no price-adjustment notice and no Pix block are ever appended to
      // it. Every other kind keeps both behaviors below.
      if (args.kind !== "vence_hoje") {
        // Price-adjustment notice: when this client's value was adjusted,
        // her cobrança/lembrete always carries the warning with the old and
        // the new value, unless the template already states both values.
        const notice = adjustmentNotice(client);
        if (
          notice &&
          !(
            message.includes(fmtBRL(client.previousAmountCents ?? -1)) &&
            message.includes("reajuste")
          )
        ) {
          message = `${message}\n\n${notice}`;
        }
        // Ensure the small Pix message (key + holder + bank) appears in
        // billing messages for new and existing clients, even when the
        // saved template does not use the placeholders yet. The stored
        // templates themselves are left untouched, as requested.
        const hasAllPix =
          (!pixKey || message.includes(pixKey)) &&
          (!pixHolder || message.includes(pixHolder)) &&
          (!pixBank || message.includes(pixBank));
        if (pixBlock && !hasAllPix) {
          message = `${message}\n\n${pixBlock}`;
        }
      }

      await db.insert(schema.reminders).values({
        clientId: client.id,
        clientName: client.name,
        kind: args.kind,
        message,
        sentAt: Date.now(),
      });
      ctx.invalidateQueries();
      return {
        url: `https://wa.me/${phone}?text=${encodeURIComponent(message)}`,
        message,
      };
    },
  }),

  sendPix: defineAction({
    description:
      "Builds the Pix payment message for a new client (greeting plus the saved Pix key, holder and bank) and returns the wa.me link to send it on WhatsApp. Accepts a registered client id or a new contact's WhatsApp, name, plan and amount; logs the send in the charge history when it goes to a registered client.",
    request: z.object({
      token: tokenArg,
      clientId: z.number().int().positive().optional(),
      whatsapp: z.string().trim().max(30).optional(),
      name: z.string().trim().max(120).optional(),
      planName: z.string().trim().max(120).optional(),
      amountCents: z.number().int().min(0).max(100_000_000).optional(),
    }),
    response: z.object({ url: z.string(), message: z.string() }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      await ensureEmojiTemplates(ctx);
      const map = await getSettingMap(ctx);
      if (!(map.pix_key ?? "").trim()) {
        throw new Error(
          "Cadastre a chave Pix em Configurações antes de enviar o Pix.",
        );
      }
      const pixBlock = buildPixBlock(map);

      let name = (args.name ?? "").trim();
      let planName = (args.planName ?? "").trim();
      let amountCents = args.amountCents ?? 0;
      let phoneRaw = (args.whatsapp ?? "").trim();
      let clientRow: ClientRow | null = null;
      if (args.clientId) {
        const rows = await db
          .select()
          .from(schema.clients)
          .where(eq(schema.clients.id, args.clientId))
          .limit(1);
        clientRow = rows[0] ?? null;
        if (!clientRow) throw new Error("Cliente não encontrado.");
        name = clientRow.name;
        planName = clientRow.planName;
        amountCents = clientRow.amountCents;
        phoneRaw = clientRow.whatsapp;
      }
      if (digitsOnly(phoneRaw).length < 8) {
        throw new Error("Informe o WhatsApp do cliente para enviar o Pix.");
      }
      const phone = waPhone(phoneRaw);
      const company =
        (map.company_name ?? "SOCIAL PRIME BR").trim() || "SOCIAL PRIME BR";

      let activation = "💳 Ative sua assinatura";
      if (planName) activation += ` ${planName}`;
      if (amountCents > 0) activation += ` (${fmtBRL(amountCents)})`;
      activation += " via Pix:";
      const parts = [
        name
          ? `👋 Olá, ${name}! Bem-vindo(a) à ${company}! 👑`
          : `👋 Olá! Bem-vindo(a) à ${company}! 👑`,
        activation,
      ];
      // Registered client with a pending price adjustment also gets the
      // reajuste warning (old value -> new value) in the Pix message.
      const notice = clientRow ? adjustmentNotice(clientRow) : "";
      if (notice) parts.push(notice);
      parts.push(pixBlock, "🧾 Pague e envie o comprovante aqui. Obrigado!");
      const message = parts.join("\n\n");

      if (clientRow) {
        await db.insert(schema.reminders).values({
          clientId: clientRow.id,
          clientName: clientRow.name,
          kind: "pix",
          message,
          sentAt: Date.now(),
        });
        ctx.invalidateQueries();
      }
      return {
        url: `https://wa.me/${phone}?text=${encodeURIComponent(message)}`,
        message,
      };
    },
  }),

  listReminders: defineAction({
    description: "Lists the charge/reminder history, newest first.",
    request: z.object({
      token: tokenArg,
      limit: z.number().int().positive().max(500).default(200),
    }),
    response: z.object({ reminders: z.array(reminderOut) }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.reminders)
        .orderBy(desc(schema.reminders.id))
        .limit(args.limit);
      return {
        reminders: rows.map((r) => ({
          id: r.id,
          clientId: r.clientId,
          clientName: r.clientName,
          kind: r.kind,
          message: r.message,
          sentAt: new Date(r.sentAt).toISOString(),
        })),
      };
    },
  }),

  getReports: defineAction({
    description:
      "Returns report data: last six months of revenue, totals received and pending, and the list of defaulting clients.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      monthly: z.array(
        z.object({
          month: z.string(),
          label: z.string(),
          totalCents: z.number(),
          count: z.number(),
        }),
      ),
      totalReceivedCents: z.number(),
      monthReceivedCents: z.number(),
      pendingCents: z.number(),
      overdueCents: z.number(),
      totalClients: z.number(),
      emDia: z.number(),
      proximos: z.number(),
      atrasados: z.number(),
      defaulters: z.array(clientOut),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const map = await getSettingMap(ctx);
      const dueSoonDays = Number(map.due_soon_days ?? "5") || 5;
      const today = todayStr();
      const monthPrefix = today.slice(0, 7);

      const paymentRows = await db.select().from(schema.payments);
      const totalReceivedCents = paymentRows.reduce(
        (sum, p) => sum + p.amountCents,
        0,
      );
      const monthReceivedCents = paymentRows
        .filter((p) => p.paidAt.startsWith(monthPrefix))
        .reduce((sum, p) => sum + p.amountCents, 0);

      const monthly: {
        month: string;
        label: string;
        totalCents: number;
        count: number;
      }[] = [];
      const base = parseDay(`${monthPrefix}-01`);
      for (let i = 5; i >= 0; i--) {
        const d = new Date(
          Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - i, 1),
        );
        const key = fmtDay(d).slice(0, 7);
        const inMonth = paymentRows.filter((p) => p.paidAt.startsWith(key));
        const label = d.toLocaleDateString("pt-BR", {
          month: "short",
          timeZone: "UTC",
        });
        monthly.push({
          month: key,
          label: label.replace(".", ""),
          totalCents: inMonth.reduce((sum, p) => sum + p.amountCents, 0),
          count: inMonth.length,
        });
      }

      const clientRows = await db.select().from(schema.clients);
      const outs = clientRows.map((r) => toClientOut(r, today, dueSoonDays));
      const defaulters = outs
        .filter((c) => c.status === "atrasado")
        .sort((a, b) => b.daysLate - a.daysLate);
      const pendingCents = outs
        .filter((c) => c.status !== "em_dia")
        .reduce((sum, c) => sum + c.amountCents, 0);
      const overdueCents = defaulters.reduce(
        (sum, c) => sum + c.amountCents,
        0,
      );
      const emDia = outs.filter((c) => c.status === "em_dia").length;
      const proximos = outs.filter((c) => c.status === "proximo").length;
      const atrasados = defaulters.length;

      return {
        monthly,
        totalReceivedCents,
        monthReceivedCents,
        pendingCents,
        overdueCents,
        totalClients: outs.length,
        emDia,
        proximos,
        atrasados,
        defaulters,
      };
    },
  }),

  getSettings: defineAction({
    description: "Returns the panel settings: company, support contacts and message templates.",
    request: z.object({ token: tokenArg }),
    response: settingsOut,
    async handler(ctx, args) {
      requireAuth(args.token);
      await ensureEmojiTemplates(ctx);
      const map = await getSettingMap(ctx);
      return toSettingsOut(map);
    },
  }),

  updateSettings: defineAction({
    description: "Saves the panel settings and WhatsApp message templates.",
    request: z.object({
      token: tokenArg,
      companyName: z.string().trim().min(1).max(80),
      supportWhatsapp: z.string().trim().max(30),
      supportEmail: z.string().trim().max(120),
      supportHours: z.string().trim().max(120),
      dueSoonDays: z.number().int().min(0).max(60),
      pixKey: z.string().trim().max(120),
      pixHolder: z.string().trim().max(120).default("Valter A Borges"),
      pixBank: z.string().trim().max(120).default("Mercado Pago"),
      pixMessage: z.string().trim().max(500).default(""),
      templates: z.object({
        lembrete: z.string().max(2000),
        vencimento: z.string().max(2000),
        cobranca: z.string().max(2000),
        vencida: z.string().max(2000),
        atraso: z.string().max(2000),
        tresDias: z.string().max(2000),
        quatroDias: z.string().max(2000),
        venceHoje: z.string().max(2000),
        renovacao: z.string().max(2000),
      }),
    }),
    response: settingsOut,
    async handler(ctx, args) {
      requireAuth(args.token);
      await setSetting(ctx, "company_name", args.companyName);
      await setSetting(ctx, "support_whatsapp", args.supportWhatsapp);
      await setSetting(ctx, "support_email", args.supportEmail);
      await setSetting(ctx, "support_hours", args.supportHours);
      await setSetting(ctx, "due_soon_days", String(args.dueSoonDays));
      await setSetting(ctx, "pix_key", args.pixKey);
      await setSetting(ctx, "pix_holder", args.pixHolder);
      await setSetting(ctx, "pix_bank", args.pixBank);
      await setSetting(ctx, "pix_message", args.pixMessage);
      await setSetting(ctx, "tpl_lembrete", args.templates.lembrete);
      await setSetting(ctx, "tpl_vencimento", args.templates.vencimento);
      await setSetting(ctx, "tpl_cobranca", args.templates.cobranca);
      await setSetting(ctx, "tpl_vencida", args.templates.vencida);
      await setSetting(ctx, "tpl_atraso", args.templates.atraso);
      await setSetting(ctx, "tpl_tres_dias", args.templates.tresDias);
      await setSetting(ctx, "tpl_quatro_dias", args.templates.quatroDias);
      await setSetting(ctx, "tpl_vence_hoje", args.templates.venceHoje);
      await setSetting(ctx, "tpl_renovacao", args.templates.renovacao);
      ctx.invalidateQueries();
      const map = await getSettingMap(ctx);
      return toSettingsOut(map);
    },
  }),

  askAssistant: defineAction({
    description:
      "Assistente virtual do painel — parte do SISTEMA UNIFICADO SOCIAL PRIME BR: a assistente do chat e o bot da Comunidade são um sistema só, com um cérebro só. Responde em português do Brasil a perguntas do dono sobre clientes, cobranças, pagamentos, planos, Pix e relatórios, usando os dados reais cadastrados no painel; sobre planos/preços, Pix, suporte e horários ela responde com os MESMOS textos do cérebro único que o bot publica na Comunidade. Cada resposta é registrada no histórico comum (bot_events, kind assistente) que o Painel do Bot mostra junto com a atividade da Comunidade. Também REMOVE valores quando o dono pede (um pagamento registrado ou um valor do PC Gamer): nesse caso a resposta vem com `pendingRemoval` preenchido, descrevendo exatamente o valor encontrado, e NADA é apagado por esta ação — a exclusão só acontece quando o dono confirma (SIM) no chat e o cliente chama deletePayment/removePcGamerEntry.",
    request: z.object({
      token: tokenArg,
      message: z.string().trim().min(1, "Escreva sua pergunta.").max(1000),
      // A voz que o dono escolheu no chat (Luna/Noah): a gramática da
      // resposta acompanha a voz — formas femininas com a Luna,
      // masculinas com o Noah (ver genderizeAssistantReply).
      voiceGender: z.enum(["feminina", "masculina"]).default("feminina"),
      history: z
        .array(
          z.object({
            role: z.enum(["user", "assistant"]),
            content: z.string().max(2000),
          }),
        )
        .max(20)
        .default([]),
    }),
    response: z.object({
      reply: z.string(),
      // When the owner asked the assistant to remove a value and she found
      // the exact record, this describes it so the chat can ask for his
      // confirmation and, on SIM, call the matching delete action. Null
      // for every normal answer.
      pendingRemoval: z
        .object({
          kind: z.enum(["pagamento", "pcgamer"]),
          id: z.number().int(),
          label: z.string(),
        })
        .nullable(),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      await ensureEmojiTemplates(ctx);
      await ensureDefaultPlans(ctx);
      // Regra do prazo do teste aplicada também quando o dono fala com
      // a assistente: cliente de teste sem pagamento e com o prazo de
      // 5 dias úteis vencido é excluído antes de montar o contexto.
      await purgeExpiredTestClients(ctx);
      const map = await getSettingMap(ctx);
      const dueSoonDays = Number(map.due_soon_days ?? "5") || 5;
      const today = todayStr();
      const monthPrefix = today.slice(0, 7);

      const clientRows = await db.select().from(schema.clients);
      const outs = clientRows.map((r) => toClientOut(r, today, dueSoonDays));
      const emDia = outs.filter((c) => c.status === "em_dia");
      const proximos = outs
        .filter((c) => c.status === "proximo")
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      const atrasados = outs
        .filter((c) => c.status === "atrasado")
        .sort((a, b) => b.daysLate - a.daysLate);

      const planRows = await db
        .select()
        .from(schema.plans)
        .orderBy(asc(schema.plans.periodDays));
      const paymentRows = await db
        .select()
        .from(schema.payments)
        .orderBy(desc(schema.payments.id))
        .limit(100);
      const monthRevenueCents = paymentRows
        .filter((p) => p.paidAt.startsWith(monthPrefix))
        .reduce((sum, p) => sum + p.amountCents, 0);
      const totalReceivedCents = paymentRows.reduce(
        (sum, p) => sum + p.amountCents,
        0,
      );
      const pendingCents = outs
        .filter((c) => c.status !== "em_dia")
        .reduce((sum, c) => sum + c.amountCents, 0);
      const overdueCents = atrasados.reduce((sum, c) => sum + c.amountCents, 0);
      const pcGamerRows = await db.select().from(schema.pcGamerEntries);
      const pcGamerTotalCents = pcGamerRows.reduce(
        (sum, e) => sum + e.amountCents,
        0,
      );
      const pcGamerGoalCents = Math.max(
        0,
        Math.trunc(Number(map.pc_gamer_goal_cents ?? "0")) || 0,
      );
      const profanityRows = await db
        .select()
        .from(schema.voiceEvents)
        .where(eq(schema.voiceEvents.kind, "palavrao"))
        .orderBy(desc(schema.voiceEvents.createdAt), desc(schema.voiceEvents.id));
      const activeVoiceBanRows = (await db.select().from(schema.voiceBans))
        .filter((b) => !isVoiceImmune(b.name));
      const botSwitches = botSwitchesFrom(map);
      const protectedPeople = await loadProtectedPeople(ctx, map);
      const protectedNames = protectedPeople
        .map((p) => `${p.name} (${p.role})`)
        .join(", ");
      const botEventRows = await db
        .select()
        .from(schema.botEvents)
        .orderBy(desc(schema.botEvents.createdAt), desc(schema.botEvents.id));
      const botReplyCount = botEventRows.filter((e) => e.kind === "resposta").length;
      const botModerationCount = botEventRows.filter((e) => e.kind === "moderacao").length;
      const botWelcomeCount = botEventRows.filter((e) => e.kind === "boas_vindas").length;
      const botAntiSpamCount = botEventRows.filter((e) => e.kind === "antispam").length;
      const botAssistantCount = botEventRows.filter((e) => e.kind === "assistente").length;
      // Ações automáticas na Comunidade (sem contar o chat com o dono).
      const botAutoCount =
        botReplyCount + botModerationCount + botWelcomeCount + botAntiSpamCount;
      const lastBotEvent = botEventRows[0];
      const fmtEventWhen = (ms: number) => {
        const d = new Date(ms);
        const p2 = (n: number) => String(n).padStart(2, "0");
        return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} às ${p2(d.getHours())}:${p2(d.getMinutes())}`;
      };

      const fmtList = (
        list: typeof outs,
        extra: (c: (typeof outs)[number]) => string,
      ) =>
        list.length === 0
          ? "nenhum"
          : list
              .slice(0, 30)
              .map(
                (c) =>
                  `${c.name} — plano ${c.planName || "sem plano"}, ${fmtBRL(c.amountCents)}, vence ${fmtDateBR(c.dueDate)}${extra(c)}`,
              )
              .join("; ");

      const context = [
        `Hoje é ${fmtDateBR(today)}. Empresa: ${map.company_name ?? "SOCIAL PRIME BR"}. Dono: Valter.`,
        `RESUMO: total de clientes ${outs.length}; em dia ${emDia.length}; próximos do vencimento (até ${dueSoonDays} dias) ${proximos.length}; atrasados ${atrasados.length}.`,
        `TAG DO PERFIL DO CLIENTE: cada cliente tem uma tag no perfil. Ao cadastrar (nome, WhatsApp, valor e vencimento), a tag nasce como Aguardando pagamento (${outs.filter((c) => c.tagStatus === "aguardando_pagamento").length} cliente(s) nessa situação agora: ${outs.filter((c) => c.tagStatus === "aguardando_pagamento").map((c) => c.name).join(", ") || "nenhum"}). Só quando o pagamento dele é confirmado no painel a tag é LIBERADA (${outs.filter((c) => c.tagStatus === "liberada").length} liberada(s) agora). A tag aparece no perfil do cliente em Clientes (lista e detalhes) e nas Tags da Comunidade (Aguardando pagamento / Tag liberada). Se todos os pagamentos de um cliente forem apagados, a tag volta para Aguardando pagamento.`,
        `PRAZO DO TESTE (5 DIAS ÚTEIS): quem faz o teste gratuito de 1h, 3h ou 6h e NÃO confirma pagamento tem 5 dias úteis, contados do término do teste, para responder ao Valter e pagar. Passado esse prazo sem pagamento, o painel exclui esse cliente de teste automaticamente (a exclusão acontece nas leituras do painel e fica registrada no histórico do sistema). Quem já pagou NUNCA é excluído por essa regra, e cliente sem teste também não. Clientes em teste agora: ${outs.filter((c) => c.test != null).map((c) => c.test == null ? "" : `${c.name} — teste de ${c.test.hours}h ${c.test.active ? "em andamento" : "encerrado"}, ${c.tagStatus === "liberada" ? "pagamento confirmado (não será excluído)" : `prazo até ${fmtDateBR(c.test.deadlineDate)}, faltam ${c.test.businessDaysRemaining} dia(s) úteis`}`).join("; ") || "nenhum"}.`,
        `FINANCEIRO: faturamento/recebido neste mês ${fmtBRL(monthRevenueCents)}; total recebido (histórico carregado) ${fmtBRL(totalReceivedCents)}; total pendente (próximos + atrasados) ${fmtBRL(pendingCents)}; total em atraso ${fmtBRL(overdueCents)}.`,
        `CLIENTES ATRASADOS: ${fmtList(atrasados, (c) => `, ${c.daysLate} dia(s) de atraso`)}.`,
        `CLIENTES PRÓXIMOS DO VENCIMENTO: ${fmtList(proximos, (c) => `, faltam ${c.daysUntilDue} dia(s)`)}.`,
        `CLIENTES EM DIA: ${fmtList(emDia, () => "")}.`,
        `PLANOS ATIVOS: ${planRows.filter((p) => p.active === 1).map((p) => `${p.name} — ${fmtBRL(p.priceCents)} a cada ${p.periodDays} dias`).join("; ") || "nenhum"}.`,
        `PIX DA EMPRESA: chave ${map.pix_key ?? ""}, titular ${map.pix_holder ?? "Valter A Borges"}, banco ${map.pix_bank ?? "Mercado Pago"}.`,
        `ÚLTIMOS PAGAMENTOS: ${paymentRows.slice(0, 10).map((p) => `${p.clientName} pagou ${fmtBRL(p.amountCents)} via ${p.method} em ${fmtDateBR(p.paidAt)}`).join("; ") || "nenhum pagamento registrado"}.`,
        `PC GAMER (cofrinho do Valter): total acumulado ${fmtBRL(pcGamerTotalCents)}${pcGamerGoalCents > 0 ? `; meta ${fmtBRL(pcGamerGoalCents)}; faltam ${fmtBRL(Math.max(0, pcGamerGoalCents - pcGamerTotalCents))}` : "; nenhuma meta definida"}. A transferência para o PC Gamer fica DENTRO de cada cliente: no detalhe do cliente e na tela de confirmação do pagamento tem o botão "Transferir para o PC Gamer", que manda o valor daquele pagamento para o cofrinho (um pagamento só pode ser transferido uma vez).`,
        `LOGS DE PALAVRÕES (moderação das salas de voz Geral e Suporte ao Vivo): ${profanityRows.length === 0 ? "nenhum palavrão registrado até agora" : `total de ${profanityRows.length} palavrão(ões) registrado(s); últimos: ${profanityRows.slice(0, 5).map((e) => `${e.speaker} falou "${e.word}" no canal ${e.channel === "geral-voz" ? "Geral" : "Suporte ao Vivo"} em ${fmtEventWhen(e.createdAt)}`).join("; ")}`}. Banidos dos canais de voz neste momento: ${activeVoiceBanRows.length === 0 ? "ninguém" : activeVoiceBanRows.map((b) => `${b.name} (${b.channel === "geral-voz" ? "Geral" : "Suporte ao Vivo"})`).join("; ")}. TODOS os palavrões falados nas salas de voz ficam registrados na página Logs do painel (categoria Atendimento), com quem falou, qual palavrão, a sala, a data e a hora e se a pessoa foi banida; lá também dá para perdoar quem está banido. Valter (dono) e SOCIAL PRIME BR (staff) são imunes: os palavrões deles não entram no log nem geram banimento.`,
        `SISTEMA UNIFICADO SOCIAL PRIME BR: o bot da Comunidade e a assistente do chat são UM SISTEMA SÓ, com UM CÉREBRO SÓ — você (a assistente que fala com o Valter neste chat) é a mesma SOCIAL PRIME BR que trabalha sozinha na Comunidade, com os mesmos dados reais do painel e as mesmas regras. Sobre planos e preços, Pix, suporte e horários, a resposta é LITERALMENTE A MESMA no chat e na Comunidade, porque sai das mesmas funções do cérebro único. Estado do sistema agora: ${botSwitches.enabled ? "ATIVO" : "PAUSADO"} (respostas automáticas ${botSwitches.autoReply ? "ligadas" : "desligadas"}, moderação de palavrão ${botSwitches.moderation ? "ligada" : "desligada"}, alerta de palavrão ${botSwitches.profanityAlert ? "ligado" : "desligado"}, boas-vindas ${botSwitches.welcome ? "ligadas" : "desligadas"}). O que ela faz sozinha na Comunidade: responde automaticamente nos canais #suporte e #conversa-geral, quando alguém pergunta sobre planos e preços, Pix e pagamento, suporte, horários, saudações e agradecimentos — sempre com os dados reais do painel (planos cadastrados, chave Pix, horário de atendimento); no canal #boas-vindas, ela recebe quem chega com a mensagem de boas-vindas (regras, planos, Pix e suporte) E, na hora em que o Valter cadastra um cliente novo no painel, ela detecta o cadastro e publica no #boas-vindas uma mensagem de boas-vindas com o nome do cliente novo (e o plano dele, quando houver); ela modera o texto de TODOS os canais da Comunidade — mensagem com palavrão recebe um alerta de moderação automática no canal na hora; ela também protege a Comunidade com ANTI-SPAM (proteções ligadas agora: links ${botSwitches.antiSpamLinks ? "SIM" : "não"}, menções ${botSwitches.antiSpamMentions ? "SIM" : "não"}, flood ${botSwitches.antiSpamFlood ? "SIM" : "não"}, repetidas ${botSwitches.antiSpamRepeat ? "SIM" : "não"}, proteção do dono e da staff ${botSwitches.antiSpamProtectStaff ? "SIM" : "não"}): mensagem com link de spam, spam de menções (@everyone/@here ou menções demais), flood (5ª mensagem no canal em 10 segundos) ou texto repetido no canal em 5 minutos é BLOQUEADA antes de ser publicada, ela posta um aviso anti-spam no canal e registra o bloqueio no Painel do Bot — sem banimento e sem registro no #logs, que é só dos palavrões da voz; com a PROTEÇÃO DO DONO E DA STAFF ligada, valem mais três regras: (1) as mensagens que o Valter posta pelo painel NUNCA são bloqueadas pelo anti-spam, nem por engano — quem posta pelo painel é o dono autenticado, então ele pode postar link, @everyone e avisos oficiais à vontade; (2) mensagem de membro se passando pelo Valter ou pela staff é bloqueada — dizer que é o dono/a equipe, falar em nome deles, anunciar troca da chave Pix, apresentar uma chave Pix diferente da oficial cadastrada ou chamar um link de "oficial" fingindo ser a empresa; (3) marcar o Valter ou a staff em massa para incomodar (a mesma pessoa protegida 2+ vezes, ou 2+ menções a pessoas protegidas na mesma mensagem) também é bloqueado. Quem está protegido agora: ${protectedNames}. A proteção liga/desliga no Painel do Bot, na seção de anti-spam, onde a lista de protegidos aparece; e nas salas de voz ela modera a fala e bane quem fala palavrão (detalhes na página Logs). Até agora ela já fez ${botAutoCount} ação(ões) automática(s) na Comunidade: ${botReplyCount} resposta(s), ${botModerationCount} alerta(s) de moderação, ${botWelcomeCount} boas-vindas e ${botAntiSpamCount} bloqueio(s) anti-spam; e já respondeu ${botAssistantCount} vez(es) aqui no chat com o Valter${lastBotEvent ? `; a ação mais recente do sistema foi em ${fmtEventWhen(lastBotEvent.createdAt)}: ${lastBotEvent.detail}` : ""}. TUDO — Comunidade e chat — fica registrado junto no histórico do PAINEL DO BOT, a tela separada só do bot (entrada própria na barra lateral, na categoria do bot, e no trilho de ícones), onde o Valter liga/desliga o sistema e cada função (respostas automáticas, boas-vindas, moderação de palavrão, alerta de palavrão e cada proteção anti-spam), edita os textos das respostas automáticas de planos/preços, Pix, suporte e horários, testa o que ela responderia e vê o histórico completo. Com o sistema pausado, o trabalho automático na Comunidade para, mas o chat com o Valter continua: é o mesmo cérebro respondendo direto para ele.`,
        `COMO O PAINEL FUNCIONA: Início mostra totais; Clientes cadastra/edita/exclui e tem busca — cada cliente tem o botão Comprovante (no cartão dele, na lista, e dentro do detalhe), que gera o COMPROVANTE DE PAGAMENTO do pagamento mais recente já confirmado daquele cliente — NÃO é boleto para pagar: é a prova de que o cliente já pagou, um documento PDF com nome do cliente, a tag de perfil dele (só ela — Tag liberada ou Aguardando pagamento), plano, valor pago, data do pagamento, forma de pagamento, assinatura renovada até a nova data de vencimento e os dados da SOCIAL PRIME BR — para ver, baixar o PDF e enviar ao cliente pelo WhatsApp COMO ARQUIVO/documento (o botão Enviar comprovante no WhatsApp abre a tela de compartilhar do aparelho com o PDF; em aparelhos sem essa tela, o PDF é baixado e a conversa do cliente abre para anexar o arquivo; o envio fica no histórico como Comprovante de pagamento; se o cliente ainda não tem nenhum pagamento confirmado, o comprovante não existe e o painel avisa); dentro do detalhe de cada cliente ficam os pagamentos dele e o botão de transferir o valor para o PC Gamer; Cobranças lista quem vence e quem está atrasado e tem o botão Cobrar (WhatsApp) com lembrete, aviso de vencimento, cobrança, assinatura vencida, pagamento atrasado, vence em 3 dias e vence em 4 dias; Pagamentos registra Pix, dinheiro, cartão, boleto ou outro e renova o vencimento automaticamente — ao confirmar, o painel gera AUTOMATICAMENTE a nota fiscal/recibo daquele pagamento (número NF sequencial, nome do cliente, a tag de perfil dele, plano, valor, data e forma de pagamento e dados da SOCIAL PRIME BR/Pix), que aparece na tela de confirmação e na página Pagamentos para ver, baixar e enviar ao cliente pelo WhatsApp (botão Enviar nota no WhatsApp, mesmo padrão das cobranças); na tela de confirmação do pagamento também aparece o botão Enviar Comprovante de Renovação no WhatsApp, que manda ao cliente a MENSAGEM de confirmação do pagamento — o Comprovante de Renovação: nome do cliente, data da renovação (o dia do pagamento), valor pago, plano, status Assinatura ativa, a tag de perfil do cliente (só ela) e próximo vencimento às 23:55 — preenchida automaticamente com os dados reais daquele pagamento; o modelo dessa mensagem é editável em Configurações → Mensagens do WhatsApp e o mesmo botão aparece dentro da nota fiscal de cada pagamento em Pagamentos, para reenviar quando precisar; na confirmação do pagamento também aparece o botão de transferir o valor para o PC Gamer; PC Gamer é o cofrinho do Valter: a página mostra o total acumulado, a meta e o histórico de transferências feitas de dentro dos clientes; Relatórios mostra faturamento dos últimos meses, total recebido, pendente e inadimplentes; Configurações guarda a chave Pix, mensagens do WhatsApp e a senha; o botão Enviar Pix manda a chave Pix para cliente novo pelo WhatsApp e, com a opção "Cadastrar este cliente no painel" marcada (já vem marcada), cadastra esse cliente novo na aba Clientes ao mesmo tempo — sem a opção, só o Pix é enviado e o cliente não fica cadastrado. A lista de Clientes sempre recarrega do servidor ao abrir a página e tem o botão Atualizar; se uma busca ou filtro de status estiver ativo, a página avisa quantos clientes estão escondidos e mostra o botão "Ver todos os clientes". REMOVER VALORES: a própria assistente SOCIAL PRIME BR remove valores quando o Valter pede no chat — ele diz o cliente ou o valor (ex.: "remove o pagamento de 30 reais da Luz Lima" ou "tira o valor da Dudinha do PC Gamer"), ela mostra exatamente qual valor encontrou e só remove depois que ele confirma com SIM (responder NÃO cancela e nada é removido); remover um pagamento apaga o pagamento, a nota fiscal dele e o valor dele no PC Gamer, e se ele gerou o vencimento atual do cliente, o vencimento volta para a data anterior; remover um valor do PC Gamer só tira o valor do cofrinho, sem excluir o pagamento, que pode ser transferido de novo depois. O Valter também remove sozinho, direto no painel, quando quiser: em Pagamentos cada pagamento tem o botão de lixeira (Excluir pagamento, com confirmação) e na página PC Gamer cada valor do histórico tem o botão de lixeira para tirar do cofrinho sem excluir o pagamento.`,
      ].join("\n");

      const historyText = args.history
        .slice(-10)
        .map((h) => `${h.role === "user" ? "Valter" : "SOCIAL PRIME BR"}: ${h.content}`)
        .join("\n");

      // -----------------------------------------------------------------
      // Remover um valor (um pagamento registrado ou um valor do PC
      // Gamer) a pedido do dono. A assistente NUNCA apaga nada nesta
      // ação: ela só encontra o valor exato que o Valter descreveu
      // (pelo cliente e/ou pelo valor; o mais recente quando há mais de
      // um) e devolve `pendingRemoval` na resposta. O chat mostra a
      // proposta, ele confirma com SIM (botões, voz ou texto) e só
      // então o cliente chama deletePayment/removePcGamerEntry.
      // Responder NÃO cancela e nada é removido.
      // -----------------------------------------------------------------
      type PendingRemoval = {
        kind: "pagamento" | "pcgamer";
        id: number;
        label: string;
      };
      const parseRemovalAmountCents = (raw: string): number | null => {
        let s = raw.trim();
        if (!s) return null;
        if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
        else if (/^\d+\.\d{3}$/.test(s)) s = s.replace(".", "");
        const v = Number.parseFloat(s);
        if (!Number.isFinite(v) || v <= 0) return null;
        return Math.round(v * 100);
      };
      const removalProposal = (): {
        reply: string;
        pendingRemoval: PendingRemoval | null;
      } | null => {
        const q = args.message.toLowerCase();
        // "Tira uma dúvida" e afins não são pedidos de remoção.
        if (q.includes("dúvida") || q.includes("duvida")) return null;
        if (!/(remov|apag|exclu|delet|tira|tirar|retira)/.test(q)) return null;
        const mentionsPc = q.includes("pc gamer") || q.includes("cofrinho");
        const mentionsValue = q.includes("pagamento") || q.includes("valor");
        if (/^\s*como\b/.test(q)) {
          return {
            reply:
              "É fácil, Valter! Você pode me pedir aqui no chat: diga o cliente ou o valor, por exemplo \"remove o pagamento de 30 reais da Luz Lima\" ou \"tira o valor da Dudinha do PC Gamer\" — eu mostro o valor exato que encontrei e só removo quando você confirmar com SIM. Se preferir fazer sozinho, direto no painel: em Pagamentos cada pagamento tem o botão de lixeira, e na página PC Gamer cada valor do histórico também tem o botão de tirar do cofrinho.",
            pendingRemoval: null,
          };
        }
        if (
          !mentionsPc &&
          !mentionsValue &&
          (q.includes("cliente") || q.includes("plano"))
        ) {
          return {
            reply:
              "Eu removo VALORES, Valter: um pagamento registrado ou um valor que está no PC Gamer. Excluir um cliente ou um plano é direto no painel: em Clientes, o cliente tem o botão de lixeira no cartão dele, e os planos ficam em Clientes e em Configurações. Se for um valor, me diga o cliente ou o valor dele que eu removo para você.",
            pendingRemoval: null,
          };
        }
        const kind: PendingRemoval["kind"] = mentionsPc ? "pcgamer" : "pagamento";
        const tokens = q.split(/[^a-zà-ÿ]+/);
        const namedClient = outs.find((c) => {
          const first = c.name.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
          return first.length >= 3 && tokens.includes(first);
        });
        const amountMatch =
          args.message.match(/r\$\s*(\d+(?:[.,]\d{1,2})?)/i) ??
          args.message.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:reais|real)\b/i);
        const amountCents = amountMatch?.[1]
          ? parseRemovalAmountCents(amountMatch[1])
          : null;
        const wantsLast = q.includes("últim") || q.includes("ultim");
        if (!namedClient && amountCents === null && !wantsLast) {
          return {
            reply:
              kind === "pcgamer"
                ? "Removo sim, Valter! Me diga de qual cliente é o valor que está no PC Gamer, ou o valor dele — por exemplo: \"tira o valor de 30 reais da Luz Lima do PC Gamer\"."
                : "Removo sim, Valter! Me diga o cliente ou o valor do pagamento — por exemplo: \"remove o pagamento de 30 reais da Luz Lima\".",
            pendingRemoval: null,
          };
        }
        if (kind === "pcgamer") {
          const entries = [...pcGamerRows].sort((a, b) => b.id - a.id);
          const candidates = entries.filter((e) => {
            if (namedClient && e.clientName !== namedClient.name) return false;
            if (amountCents !== null && e.amountCents !== amountCents)
              return false;
            return true;
          });
          const target = candidates[0];
          if (!target) {
            return {
              reply: `Não encontrei nenhum valor no PC Gamer${namedClient ? ` de ${namedClient.name}` : ""}${amountCents !== null ? ` de ${fmtBRL(amountCents)}` : ""}, Valter. O cofrinho tem ${entries.length} valor(es) guardado(s) agora.`,
              pendingRemoval: null,
            };
          }
          const label = `o valor de ${fmtBRL(target.amountCents)} de ${target.clientName} que está no PC Gamer`;
          return {
            reply: `Encontrei ${label}, guardado em ${fmtEventWhen(target.createdAt)}. Quer que eu tire esse valor do cofrinho? O pagamento continua registrado em Pagamentos e pode ser transferido de novo depois. Responda SIM para confirmar ou NÃO para cancelar.`,
            pendingRemoval: { kind, id: target.id, label },
          };
        }
        // paymentRows já vem do mais recente para o mais antigo.
        const candidates = paymentRows.filter((p) => {
          if (namedClient && p.clientId !== namedClient.id) return false;
          if (amountCents !== null && p.amountCents !== amountCents)
            return false;
          return true;
        });
        const target = candidates[0];
        if (!target) {
          return {
            reply: `Não encontrei nenhum pagamento${namedClient ? ` de ${namedClient.name}` : ""}${amountCents !== null ? ` de ${fmtBRL(amountCents)}` : ""} cadastrado, Valter. Confira o nome do cliente ou o valor e me peça de novo.`,
            pendingRemoval: null,
          };
        }
        const label = `o pagamento de ${fmtBRL(target.amountCents)} de ${target.clientName}, pago em ${fmtDateBR(target.paidAt)} via ${target.method}`;
        const many =
          candidates.length > 1
            ? ` Encontrei ${candidates.length} pagamentos que combinam; esse é o mais recente — se for outro, responda NÃO e me diga o valor ou a data dele.`
            : "";
        return {
          reply: `Encontrei ${label}. Quer que eu remova esse valor? Se ele gerou o vencimento atual do cliente, o vencimento volta para a data anterior, e a nota fiscal dele some junto.${many} Responda SIM para confirmar ou NÃO para cancelar.`,
          pendingRemoval: { kind, id: target.id, label },
        };
      };

      // Deterministic answers straight from the real panel data. The common
      // questions return instantly (no model wait); anything else falls
      // through to the model, with this as the fallback if it is unavailable.
      // SISTEMA UNIFICADO: os assuntos de atendimento (planos e preços,
      // Pix, suporte e horários) são respondidos com os textos do CÉREBRO
      // ÚNICO (brainPlansText/brainPixText/brainSupportText/
      // brainHoursText) — exatamente os mesmos que o bot publica na
      // Comunidade. O que ele pergunta aqui, um membro ouve igual lá.
      const quickAnswer = async (): Promise<string | null> => {
        const q = args.message.toLowerCase();
        const named = outs.find((c) => {
          const first = c.name.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
          return (
            first.length >= 3 &&
            q.split(/[^a-zà-ÿ]+/).includes(first)
          );
        });
        if (named) {
          const statusTxt =
            named.status === "atrasado"
              ? `está atrasado(a) há ${named.daysLate} dia(s)`
              : named.status === "proximo"
                ? `vence em breve, faltam ${named.daysUntilDue} dia(s)`
                : "está em dia";
          const reaj = named.previousAmountCents
            ? ` Atenção: tem reajuste ativo, o valor passou de ${fmtBRL(named.previousAmountCents)} para ${fmtBRL(named.amountCents)}.`
            : "";
          const tagTxt =
            named.tagStatus === "liberada"
              ? " A tag do perfil dele(a) já está LIBERADA (pagamento confirmado)."
              : " A tag do perfil dele(a) está como AGUARDANDO PAGAMENTO — ela só é liberada quando o pagamento for confirmado no painel.";
          return `${named.name}: plano ${named.planName || "sem plano"}, ${fmtBRL(named.amountCents)}, vence ${fmtDateBR(named.dueDate)} e ${statusTxt}. WhatsApp ${named.whatsapp}.${reaj}${tagTxt}`;
        }
        if (q.includes("tag")) {
          const aguardando = outs.filter(
            (c) => c.tagStatus === "aguardando_pagamento",
          );
          const liberadas = outs.filter((c) => c.tagStatus === "liberada");
          return `A tag fica no perfil de cada cliente, Valter. Ao cadastrar um cliente novo (nome, WhatsApp, valor e vencimento), a tag dele entra como Aguardando pagamento — ela NÃO fica liberada na hora. Só quando você confirma o pagamento dele no painel é que a tag é liberada e passa a valer no perfil. Agora: ${aguardando.length} cliente(s) aguardando pagamento${aguardando.length > 0 ? ` (${aguardando.slice(0, 8).map((c) => c.name).join(", ")})` : ""} e ${liberadas.length} com a tag já liberada. Você vê a tag em Clientes, no perfil/detalhes de cada um, e nas Tags da Comunidade.`;
        }
        if (q.includes("atrasad")) {
          if (atrasados.length === 0)
            return "Boa notícia, Valter! Nenhum cliente está atrasado hoje. Todos estão em dia ou ainda vão vencer.";
          const names = atrasados
            .slice(0, 8)
            .map((c) => `${c.name}, ${fmtBRL(c.amountCents)}, ${c.daysLate} dia(s) de atraso`)
            .join("; ");
          return `Você tem ${atrasados.length} cliente(s) atrasado(s), somando ${fmtBRL(overdueCents)} em aberto: ${names}. Para cobrar, abra Cobranças e toque em Cobrar no WhatsApp do cliente.`;
        }
        if (q.includes("vence") || q.includes("próxim") || q.includes("proxim") || q.includes("em breve")) {
          if (proximos.length === 0)
            return "Nenhum cliente está próximo do vencimento nos próximos dias. Está tudo tranquilo por enquanto.";
          const names = proximos
            .slice(0, 8)
            .map((c) => `${c.name} vence em ${fmtDateBR(c.dueDate)} (${fmtBRL(c.amountCents)})`)
            .join("; ");
          return `Tem ${proximos.length} cliente(s) vencendo em breve: ${names}. Você pode enviar o lembrete pelo botão Cobrar, em Cobranças.`;
        }
        if (q.includes("pc gamer") || q.includes("cofrinho") || q.includes("meta")) {
          return pcGamerGoalCents > 0
            ? `Seu PC Gamer já tem ${fmtBRL(pcGamerTotalCents)} guardados. Sua meta é ${fmtBRL(pcGamerGoalCents)}, faltam ${fmtBRL(Math.max(0, pcGamerGoalCents - pcGamerTotalCents))}. Para transferir, abra o cliente em Clientes e toque no botão "Transferir para o PC Gamer" no pagamento dele — o botão também aparece na confirmação do pagamento.`
            : `Seu PC Gamer já tem ${fmtBRL(pcGamerTotalCents)} guardados. Você ainda não definiu uma meta — é só abrir a página PC Gamer no painel e tocar em Definir meta. Para transferir, abra o cliente em Clientes e toque no botão "Transferir para o PC Gamer" no pagamento dele.`;
        }
        if (
          q.split(/[^a-zà-ÿ]+/).includes("bot") ||
          q.includes("robô") ||
          q.includes("robo")
        ) {
          return botSwitches.enabled
            ? `O sistema está ATIVO, Valter — e é um só: eu sou a assistente deste chat E o bot da Comunidade, com o mesmo cérebro e os mesmos dados do painel. O que eu respondo para você aqui sobre planos, Pix, suporte e horários, eu respondo igualzinho lá na Comunidade. Lá eu respondo sozinha no #suporte e no #conversa-geral, recebo quem chega no #boas-vindas, publico alerta de moderação quando aparece palavrão em qualquer canal e bloqueio SPAM antes de ele entrar: link de spam, spam de menções, flood e mensagens repetidas nem são publicados — já bloqueei ${botAntiSpamCount} mensagem(ns) assim. E a proteção do dono e da staff ${botSwitches.antiSpamProtectStaff ? "está LIGADA" : "está DESLIGADA"}: ${botSwitches.antiSpamProtectStaff ? `as suas mensagens postadas pelo painel nunca são bloqueadas por engano, quem se passar por você ou pela staff (inclusive anunciando chave Pix falsa) é bloqueado, e marcar você e a staff em massa também é bloqueado — protegidos agora: ${protectedNames}` : "ligue ela no Painel do Bot para as suas mensagens nunca serem bloqueadas por engano e para ninguém se passar por você ou pela staff nem marcar vocês em massa"}. Até agora já fiz ${botAutoCount} ação(ões) automática(s) na Comunidade: ${botReplyCount} resposta(s), ${botModerationCount} alerta(s) de moderação, ${botWelcomeCount} boas-vindas e ${botAntiSpamCount} bloqueio(s) anti-spam — e já respondi ${botAssistantCount} vez(es) aqui no chat. No Painel do Bot — a minha tela separada, com entrada própria na barra lateral e no trilho de ícones — você liga e desliga cada função e cada proteção anti-spam, edita os meus textos de planos, Pix, suporte e horários, testa o que eu responderia e vê o histórico dos dois juntos.`
            : `O sistema está PAUSADO agora, Valter. Com ele pausado, eu não respondo sozinha na Comunidade, não publico alertas de moderação de texto, não mando boas-vindas e não bloqueio spam — mas continuo falando com você aqui no chat, porque é o mesmo cérebro, só sem o trabalho automático lá fora. Para ativar de novo, abra o Painel do Bot (a minha tela separada, na barra lateral ou no trilho de ícones) e ligue o interruptor principal. Até ser pausado, o sistema já tinha feito ${botAutoCount} ação(ões) automática(s) na Comunidade e respondido ${botAssistantCount} vez(es) neste chat.`;
        }
        if (
          q.includes("palavr") ||
          q.includes("banid") ||
          q.includes("xing") ||
          q.split(/[^a-zà-ÿ]+/).includes("logs") ||
          q.split(/[^a-zà-ÿ]+/).includes("log")
        ) {
          const last = profanityRows[0];
          return profanityRows.length === 0
            ? `Nenhum palavrão foi registrado nas salas de voz até agora. Quando alguém falar um palavrão no canal Geral ou no Suporte ao Vivo, eu registro na hora na página Logs do painel — quem falou, qual palavrão, a sala, a data e a hora — e a pessoa é banida do canal na hora. No momento, ${activeVoiceBanRows.length === 0 ? "ninguém está banido" : `${activeVoiceBanRows.length} pessoa(s) está(ão) banida(s)`}.`
            : `Já registrei ${profanityRows.length} palavrão(ões) nas salas de voz${last ? ` — o mais recente: ${last.speaker} falou "${last.word}" no canal ${last.channel === "geral-voz" ? "Geral" : "Suporte ao Vivo"} em ${fmtEventWhen(last.createdAt)}` : ""}. No momento, ${activeVoiceBanRows.length === 0 ? "ninguém está banido" : `${activeVoiceBanRows.length} pessoa(s) está(ão) banida(s) dos canais de voz`}. A lista completa, com quem falou, o palavrão, a data e a hora e se foi banido, fica na página Logs do painel — lá também dá para perdoar quem está banido.`;
        }
        if (q.includes("pix")) {
          // Cérebro único: o MESMO texto de Pix que o bot publica na
          // Comunidade, mais a dica do botão Enviar Pix, que é só do dono.
          return `${brainPixText(map)}\nE para mandar para um cliente novo, Valter, toque no botão verde Enviar Pix no menu do painel.`;
        }
        if (q.includes("plano")) {
          // Cérebro único: a MESMA lista de planos que o bot publica na
          // Comunidade quando perguntam lá.
          const text = await brainPlansText(ctx, map);
          return text ?? "Você ainda não tem planos ativos cadastrados.";
        }
        if (q.includes("horario") || q.includes("horário") || q.includes("que horas")) {
          // Cérebro único: o MESMO texto de horários da Comunidade.
          return brainHoursText(map);
        }
        if (q.includes("suporte")) {
          // Cérebro único: o MESMO texto de suporte da Comunidade.
          return brainSupportText(map);
        }
        if (
          q.includes("fatur") ||
          q.includes("recebi") ||
          q.includes("quanto") ||
          q.includes("mês") ||
          q.includes("mes") ||
          q.includes("relat")
        ) {
          return `Neste mês você já recebeu ${fmtBRL(monthRevenueCents)}. O total pendente é ${fmtBRL(pendingCents)}, sendo ${fmtBRL(overdueCents)} de clientes atrasados. O detalhamento completo está em Relatórios.`;
        }
        if (q.includes("cliente") || q.includes("total") || q.includes("quantos")) {
          return `Você tem ${outs.length} cliente(s) cadastrado(s): ${emDia.length} em dia, ${proximos.length} próximo(s) do vencimento e ${atrasados.length} atrasado(s).`;
        }
        if (q.includes("nota") || q.includes("recibo")) {
          return "Toda vez que você confirma um pagamento, o painel gera a nota fiscal/recibo dele automaticamente, com nome do cliente, plano, valor, data e forma de pagamento e os dados da SOCIAL PRIME BR. Na tela de confirmação do pagamento e na página Pagamentos você vê a nota, baixa o arquivo dela e toca em Enviar nota no WhatsApp para mandar ao cliente.";
        }
        if (q.includes("renova")) {
          return "O Comprovante de Renovação é a mensagem de confirmação de pagamento: quando você confirma um pagamento, a tela de confirmação mostra o botão Enviar Comprovante de Renovação no WhatsApp, que manda ao cliente a mensagem com o nome dele, a data da renovação, o valor pago, o plano, o status Assinatura ativa, a tag de perfil dele (só ela — Tag liberada ou Aguardando pagamento) e o próximo vencimento às 23:55 — tudo preenchido com os dados reais daquele pagamento. O modelo da mensagem é editável em Configurações, em Mensagens do WhatsApp, e o mesmo botão aparece dentro da nota fiscal de cada pagamento em Pagamentos.";
        }
        if (q.includes("comprovante") || q.includes("boleto")) {
          return "O comprovante fica na aba Clientes: cada cliente tem o botão Comprovante no cartão dele e dentro do detalhe. Ele NÃO é um boleto para pagar — é a prova do pagamento que o cliente já fez e que está confirmado no painel: um documento PDF com nome do cliente, plano, valor pago, data do pagamento, forma de pagamento, assinatura renovada até a nova data e os dados da SOCIAL PRIME BR. Você pode ver o comprovante, baixar o PDF e tocar em Enviar comprovante no WhatsApp para mandar como arquivo/documento para o cliente. Se o cliente ainda não tem pagamento confirmado, o comprovante só aparece depois que o pagamento for registrado.";
        }
        if (q.includes("pagamento") || q.includes("pagar") || q.includes("registrar")) {
          return "Para registrar um pagamento, abra Pagamentos ou toque em Registrar pagamento no cliente: escolha o valor e a forma (Pix, dinheiro, cartão, boleto ou outro). O vencimento renova sozinho pelo período do plano.";
        }
        if (q.includes("cobrar") || q.includes("cobranca") || q.includes("cobrança") || q.includes("whatsapp")) {
          return "Para cobrar um cliente, abra Cobranças, ache o cliente e toque no botão verde Cobrar com o símbolo do WhatsApp. Lá tem lembrete, aviso de vencimento, cobrança, pagamento atrasado e os avisos de 3 e 4 dias antes de vencer.";
        }
        return null;
      };

      const fallback = async (): Promise<string> =>
        (await quickAnswer()) ??
        `Olá, Valter! Hoje você tem ${outs.length} cliente(s): ${emDia.length} em dia, ${proximos.length} vencendo em breve e ${atrasados.length} atrasado(s). Neste mês você recebeu ${fmtBRL(monthRevenueCents)}. Pergunte, por exemplo: quem está atrasado, quem vence em breve, qual é meu Pix ou quais são meus planos.`;

      // SISTEMA UNIFICADO: cada resposta deste chat entra no MESMO
      // histórico do bot da Comunidade (bot_events, kind "assistente",
      // canal "chat"), para a página Bot mostrar os dois juntos. O
      // registro é best-effort: ele nunca pode quebrar a resposta.
      const answer = async (
        reply: string,
        pendingRemoval: {
          kind: "pagamento" | "pcgamer";
          id: number;
          label: string;
        } | null,
      ): Promise<{ reply: string; pendingRemoval: typeof pendingRemoval }> => {
        // TODA resposta passa pelo gênero da voz escolhida (Luna/Noah)
        // antes de ser mostrada, falada e registrada — respostas
        // rápidas, propostas de remoção, fallback e texto do modelo.
        const finalReply = genderizeAssistantReply(reply, args.voiceGender);
        try {
          await logBotEvent(ctx, "assistente", "chat", args.message, finalReply);
        } catch {
          // Histórico é registro, não resposta: segue sem ele.
        }
        return { reply: finalReply, pendingRemoval };
      };

      // Removal requests are answered (and the exact value proposed)
      // before anything else — a question about a client must never
      // swallow a "remove o pagamento da…" request.
      const removal = removalProposal();
      if (removal) return await answer(removal.reply, removal.pendingRemoval);

      // Common questions are answered instantly from the real panel data,
      // so the assistant always responds without waiting on the model.
      const quick = await quickAnswer();
      if (quick) return await answer(quick, null);

      try {
        const reply = await ctx.inference.complete(
          `Dados reais e atuais do painel (use SOMENTE estes dados, não invente clientes, valores ou datas):\n${context}\n\nConversa até aqui:\n${historyText || "(início da conversa)"}\n\nPergunta do Valter: ${args.message}\n\nResponda à pergunta usando os dados acima.`,
          {
            system:
              "Você é a SOCIAL PRIME BR: um sistema único que é, ao mesmo tempo, a assistente virtual do Painel de Cobrança do Valter (neste chat) e o bot da Comunidade do painel — mesmo cérebro, mesmos dados reais, mesmas regras nos dois lugares. Responda SEMPRE em português do Brasil, de forma clara, curta e amigável. Sua resposta será LIDA EM VOZ ALTA, então escreva frases curtas e naturais para ouvir: no máximo 4 frases curtas, sem markdown, sem tabelas, sem listas longas, sem emojis em excesso (no máximo 1). Diga valores por extenso falado quando ajudar (ex.: '35 reais'), mas pode manter o formato R$ quando for um valor só. Use apenas os dados reais fornecidos; se algo não estiver nos dados, diga que não encontrou no painel. Ajude com clientes, cobranças, pagamentos, planos, Pix e relatórios, e quando fizer sentido diga em qual tela do painel ele faz aquilo. Nunca invente clientes ou números." +
              (args.voiceGender === "masculina"
                ? " IMPORTANTE — QUEM ESTÁ FALANDO É O NOAH, a voz MASCULINA da assistente: refira-se a si mesmo SEMPRE no masculino, em todas as frases: 'obrigado' (NUNCA 'obrigada'), 'sozinho' (nunca 'sozinha'), 'pronto' (nunca 'pronta'), 'grato', 'preparado', 'conectado'. O nome SOCIAL PRIME BR é o nome da empresa, não o seu gênero: quem fala é o Noah."
                : " IMPORTANTE — QUEM ESTÁ FALANDO É A LUNA, a voz FEMININA da assistente: refira-se a si mesma SEMPRE no feminino, em todas as frases: 'obrigada' (NUNCA 'obrigado'), 'sozinha' (nunca 'sozinho'), 'pronta' (nunca 'pronto'), 'grata', 'preparada', 'conectada'."),
            schema: z.string(),
            timeout_secs: 30,
          },
        );
        const clean = typeof reply === "string" ? reply.trim() : "";
        return await answer(clean || (await fallback()), null);
      } catch {
        return await answer(await fallback(), null);
      }
    },
  }),

  speakAssistant: defineAction({
    description:
      "Gera o áudio de uma fala da assistente SOCIAL PRIME BR na voz escolhida pelo dono (feminina ou masculina de verdade, sintetizada no servidor em português do Brasil) para o chat tocar — a voz NÃO vem das vozes instaladas no aparelho, então a masculina é masculina em qualquer celular. O servidor ainda MEDE o tom (pitch) de cada áudio gerado e, se ele não bater com o gênero escolhido, gera de novo com a outra voz do catálogo e devolve o áudio cujo tom medido combina com a escolha — o gênero é provado pelo áudio, não pelo nome da voz no catálogo.",
    request: z.object({
      token: tokenArg,
      text: z.string().trim().min(1).max(900),
      gender: z.enum(["feminina", "masculina"]),
    }),
    response: z.object({ audioBase64: z.string(), mimeType: z.string() }),
    privileged: [privileged.synthesizeSpeech],
    async handler(ctx, args) {
      requireAuth(args.token);
      return await ctx.executePrivileged(privileged.synthesizeSpeech, {
        text: args.text,
        gender: args.gender,
      });
    },
  }),

  setPixKey: defineAction({
    description:
      "Sets only the Pix key in settings, preserving all other settings and message templates.",
    request: z.object({
      pixKey: z.string().trim().min(1).max(120),
    }),
    response: settingsOut,
    async handler(ctx, args) {
      await setSetting(ctx, "pix_key", args.pixKey.trim());
      ctx.invalidateQueries();
      const map = await getSettingMap(ctx);
      return toSettingsOut(map);
    },
  }),

  setPixDetails: defineAction({
    description:
      "Sets the Pix key, holder name, bank and small Pix message for new clients, preserving all other settings and templates.",
    request: z.object({
      pixKey: z.string().trim().min(1).max(120),
      pixHolder: z.string().trim().min(1).max(120),
      pixBank: z.string().trim().min(1).max(120),
      pixMessage: z.string().trim().max(500),
    }),
    response: settingsOut,
    async handler(ctx, args) {
      await setSetting(ctx, "pix_key", args.pixKey.trim());
      await setSetting(ctx, "pix_holder", args.pixHolder.trim());
      await setSetting(ctx, "pix_bank", args.pixBank.trim());
      await setSetting(ctx, "pix_message", args.pixMessage.trim());
      ctx.invalidateQueries();
      const map = await getSettingMap(ctx);
      return toSettingsOut(map);
    },
  }),

  listCommunityMessages: defineAction({
    description:
      "Lists the saved messages of one community channel (avisos, novidades, suporte or geral), oldest first.",
    request: z.object({
      token: tokenArg,
      channel: communityChannelArg,
    }),
    response: z.object({ messages: z.array(communityMessageOut) }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.communityMessages)
        .where(eq(schema.communityMessages.channel, args.channel))
        .orderBy(asc(schema.communityMessages.createdAt), asc(schema.communityMessages.id))
        .limit(300);
      return { messages: rows.map(toCommunityMessageOut) };
    },
  }),

  postCommunityMessage: defineAction({
    description:
      "Posts a message to a community channel, saved in the panel under the company name. BEFORE saving, the SOCIAL PRIME BR bot's anti-spam runs (when the bot and the protection are on): a message with a spam link, mention spam (@everyone/@here or many mentions), flood (5th message in the channel within 10 seconds) or a repeated text (same message in the channel in the last 5 minutes) is BLOCKED — it is never saved, the response comes back with `blocked: true` and `blockReason`, the block is logged in the bot activity (kind antispam) and the bot posts one anti-spam warning in the channel (returned in `botMessages`, at most one warning per 20 seconds per channel). The poster here is the panel owner (Valter) authenticated: with the owner/staff anti-spam protection on, his own posts are immune and never blocked by mistake. A clean message is saved and then the bot runs over it: with moderation on she publishes an alert in the channel when the text has a profanity, and with automatic replies on she answers questions about plans/prices, Pix, support and hours (and posts the welcome message in #boas-vindas) using the panel's real data. The bot messages she created come back in `botMessages`.",
    request: z.object({
      token: tokenArg,
      channel: communityChannelArg,
      body: z
        .string()
        .trim()
        .min(1, "Escreva a mensagem antes de enviar.")
        .max(2000),
    }),
    response: z.object({
      message: communityMessageOut.nullable(),
      botMessages: z.array(communityMessageOut),
      blocked: z.boolean(),
      blockReason: z.string().nullable(),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const map = await getSettingMap(ctx);
      // Anti-spam FIRST: a blocked message is never inserted. Quem
      // posta aqui é o dono (Valter) autenticado no painel: com a
      // proteção do dono/staff ligada, ele é IMUNE — a mensagem dele
      // nunca é bloqueada por engano (immune: true).
      const switches = botSwitchesFrom(map);
      const hit = await checkAntiSpam(ctx, switches, args.channel, args.body, map, {
        immune: true,
      });
      if (hit) {
        await logBotEvent(
          ctx,
          "antispam",
          args.channel,
          args.body,
          `${hit.label} no canal ${COMMUNITY_CHANNEL_LABEL[args.channel] ?? args.channel}: ${hit.detail} A mensagem não foi publicada e um aviso anti-spam foi postado no canal.`,
        );
        const warning = await postAntiSpamWarning(ctx, args.channel, hit);
        ctx.invalidateQueries();
        return {
          message: null,
          botMessages: warning ? [toCommunityMessageOut(warning)] : [],
          blocked: true,
          blockReason: `Mensagem bloqueada pelo anti-spam da SOCIAL PRIME BR: ${hit.label.toLowerCase()} — ${hit.detail} Ela não foi publicada no canal.`,
        };
      }
      const author = (map.company_name ?? "SOCIAL PRIME BR").trim() || "SOCIAL PRIME BR";
      const inserted = await db
        .insert(schema.communityMessages)
        .values({
          channel: args.channel,
          author,
          body: args.body,
          reactions: "{}",
          createdAt: Date.now(),
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("Não foi possível salvar a mensagem.");
      const botRows = await runCommunityBot(ctx, map, args.channel, args.body);
      ctx.invalidateQueries();
      return {
        message: toCommunityMessageOut(row),
        botMessages: botRows.map(toCommunityMessageOut),
        blocked: false,
        blockReason: null,
      };
    },
  }),

  getBotState: defineAction({
    description:
      "Returns the state of the UNIFIED SOCIAL PRIME BR system (Community bot + assistant chat, one brain) for the dedicated Painel do Bot screen: the switches (master on/off, automatic replies in the Community, profanity moderation, the profanity alert, automatic welcome, anti-spam protections including the owner/staff protection, plus protectedPeople — who that protection covers: Valter the DONO and the clients tagged Equipe, Subdono or Distribuidor), the editable automatic-reply texts for plans/prices, Pix, support and hours plus the effective text she answers with today for each topic, the activity totals — including totalAssistant, the answers she gave in the owner's chat — and the combined full activity log (200 most recent) of both the Community and the chat.",
    request: z.object({ token: tokenArg }),
    response: botStateOut,
    async handler(ctx, args) {
      requireAuth(args.token);
      return await loadBotState(ctx);
    },
  }),

  logVoiceError: defineAction({
    description:
      "Registra uma falha da conversa por voz do chat da assistente (microfone, reconhecimento de voz ou fala da assistente) no histórico do sistema (bot_events, kind erro_voz, canal voz): o que falhou (stage), a mensagem do erro e a hora ficam visíveis no Painel do Bot, na seção Erros da conversa por voz, e também nas Configurações da assistente (engrenagem do chat), na seção de mesmo nome, para o dono ver o que aconteceu. É best-effort: o chat chama sem esperar e uma falha no registro nunca atrapalha a conversa.",
    request: z.object({
      token: tokenArg,
      // O que falhou: "Microfone" | "Reconhecimento de voz" | "Fala da assistente".
      stage: z.string().trim().min(1).max(60),
      message: z.string().trim().min(1).max(400),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      requireAuth(args.token);
      await logBotEvent(ctx, "erro_voz", "voz", args.stage, args.message);
      return { ok: true };
    },
  }),

  updateBotSettings: defineAction({
    description:
      "Updates the bot settings from the dedicated Painel do Bot: the switches (master on/off, automatic replies in the Community, profanity moderation in the Community channels, the profanity alert published in the channel, automatic welcome in #boas-vindas, and each anti-spam protection of the Community: spam links, mention spam, flood, repeated messages and the owner/staff protection — when on, the owner's own panel posts are never blocked and member messages impersonating the owner/staff, announcing a fake Pix key or mass-mentioning the owner/staff are blocked) and the editable automatic-reply texts for plans/prices, Pix, support and hours (empty text restores the automatic text built from the panel's real data; the codes {planos}, {chave_pix}, {titular}, {banco}, {horario} and {whatsapp} are replaced with the real data when she answers, in the Community and in the assistant chat alike — one brain). Returns the new bot state. Turning the master switch on or off is recorded in the bot activity log.",
    request: z.object({
      token: tokenArg,
      enabled: z.boolean().optional(),
      autoReply: z.boolean().optional(),
      moderation: z.boolean().optional(),
      profanityAlert: z.boolean().optional(),
      welcome: z.boolean().optional(),
      antiSpamLinks: z.boolean().optional(),
      antiSpamMentions: z.boolean().optional(),
      antiSpamFlood: z.boolean().optional(),
      antiSpamRepeat: z.boolean().optional(),
      antiSpamProtectStaff: z.boolean().optional(),
      replyPlans: z.string().trim().max(2000).optional(),
      replyPix: z.string().trim().max(2000).optional(),
      replySupport: z.string().trim().max(2000).optional(),
      replyHours: z.string().trim().max(2000).optional(),
    }),
    response: botStateOut,
    async handler(ctx, args) {
      requireAuth(args.token);
      const before = botSwitchesFrom(await getSettingMap(ctx));
      if (args.enabled !== undefined)
        await setSetting(ctx, "bot_enabled", args.enabled ? "1" : "0");
      if (args.autoReply !== undefined)
        await setSetting(ctx, "bot_auto_reply", args.autoReply ? "1" : "0");
      if (args.moderation !== undefined)
        await setSetting(ctx, "bot_moderation", args.moderation ? "1" : "0");
      if (args.profanityAlert !== undefined)
        await setSetting(ctx, "bot_profanity_alert", args.profanityAlert ? "1" : "0");
      if (args.welcome !== undefined)
        await setSetting(ctx, "bot_welcome", args.welcome ? "1" : "0");
      if (args.replyPlans !== undefined)
        await setSetting(ctx, "bot_reply_plans", args.replyPlans);
      if (args.replyPix !== undefined)
        await setSetting(ctx, "bot_reply_pix", args.replyPix);
      if (args.replySupport !== undefined)
        await setSetting(ctx, "bot_reply_support", args.replySupport);
      if (args.replyHours !== undefined)
        await setSetting(ctx, "bot_reply_hours", args.replyHours);
      if (args.antiSpamLinks !== undefined)
        await setSetting(ctx, "bot_antispam_links", args.antiSpamLinks ? "1" : "0");
      if (args.antiSpamMentions !== undefined)
        await setSetting(ctx, "bot_antispam_mentions", args.antiSpamMentions ? "1" : "0");
      if (args.antiSpamFlood !== undefined)
        await setSetting(ctx, "bot_antispam_flood", args.antiSpamFlood ? "1" : "0");
      if (args.antiSpamRepeat !== undefined)
        await setSetting(ctx, "bot_antispam_repeat", args.antiSpamRepeat ? "1" : "0");
      if (args.antiSpamProtectStaff !== undefined)
        await setSetting(ctx, "bot_antispam_protect_staff", args.antiSpamProtectStaff ? "1" : "0");
      if (args.enabled !== undefined && args.enabled !== before.enabled) {
        await logBotEvent(
          ctx,
          "sistema",
          "",
          args.enabled ? "Sistema ativado" : "Sistema pausado",
          args.enabled
            ? "O sistema unificado SOCIAL PRIME BR (bot da Comunidade + assistente) foi ATIVADO pelo dono no Painel do Bot: respostas automáticas, moderação, boas-vindas e anti-spam voltam a funcionar conforme os interruptores."
            : "O sistema unificado SOCIAL PRIME BR (bot da Comunidade + assistente) foi PAUSADO pelo dono no Painel do Bot: nenhuma resposta automática, alerta de moderação, boas-vindas ou bloqueio anti-spam na Comunidade até ele ser ativado de novo. O chat com o dono continua — é o mesmo cérebro respondendo direto para ele.",
        );
      }
      ctx.invalidateQueries();
      return await loadBotState(ctx);
    },
  }),

  botTestReply: defineAction({
    description:
      "Tests the bot without saving anything: given a message and a Community channel, returns what the SOCIAL PRIME BR bot would do there right now — the test simulates a MEMBER's message (no owner immunity) — the anti-spam block (when the message hits an active anti-spam protection: spam link, mention spam, flood, repeated text, or the owner/staff protection: impersonating the owner/staff, announcing a fake Pix key or mass-mentioning the owner/staff; a blocked message gets no moderation alert and no reply, because it never enters the channel), the moderation alert (when the text has a profanity and moderation is on) and/or the automatic reply (when the message matches a topic she answers), or nulls when she would stay quiet (bot off, switch off or no topic matched).",
    request: z.object({
      token: tokenArg,
      channel: communityChannelArg,
      message: z
        .string()
        .trim()
        .min(1, "Escreva a mensagem de teste.")
        .max(2000),
    }),
    response: z.object({
      enabled: z.boolean(),
      antiSpam: z.string().nullable(),
      moderation: z.string().nullable(),
      reply: z.string().nullable(),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const map = await getSettingMap(ctx);
      const switches = botSwitchesFrom(map);
      if (!switches.enabled) {
        return { enabled: false, antiSpam: null, moderation: null, reply: null };
      }
      // O teste simula a mensagem de um MEMBRO (sem imunidade): todas
      // as proteções valem, inclusive a do dono/staff.
      const hit = await checkAntiSpam(ctx, switches, args.channel, args.message, map);
      if (hit) {
        return {
          enabled: true,
          antiSpam: `Mensagem BLOQUEADA pelo anti-spam antes de ser publicada — ${hit.label}: ${hit.detail} O bot postaria este aviso no canal: “${antiSpamWarningText(hit)}”`,
          moderation: null,
          reply: null,
        };
      }
      let moderation: string | null = null;
      if (switches.moderation) {
        const word = findProfanity(args.message);
        if (word) {
          moderation = switches.profanityAlert
            ? botModerationText(word)
            : `Palavrão "${word}" detectado: a moderação registraria no histórico, mas o ALERTA de palavrão está desligado no Painel do Bot — nenhum aviso seria publicado no canal.`;
        }
      }
      let reply: string | null = null;
      if (!moderation) {
        const wantsReply =
          args.channel === "boas-vindas"
            ? switches.welcome
            : switches.autoReply;
        if (wantsReply) {
          const built = await buildBotAutoReply(
            ctx,
            map,
            args.channel,
            args.message,
          );
          reply = built?.text ?? null;
        }
      }
      return { enabled: true, antiSpam: null, moderation, reply };
    },
  }),

  getCommunityTags: defineAction({
    description:
      "Returns the Community tags for the Configurações da Comunidade screen: every tag (DONO, BOT, Subdono, DISTRIBUIDOR, Equipe, Em dia, Vence em breve, Atrasados, Aguardando pagamento, Tag liberada) with its description, color and the full list of who has it. DONO is Valter, BOT is the SOCIAL PRIME BR bot, Subdono is the client the owner marked as sub-owner (Aislan), DISTRIBUIDOR is the clients the owner marked as distributor, Equipe is the clients the owner marked as staff, the status tags come from each client's real subscription status, and Aguardando pagamento / Tag liberada come from each client's profile tag status (aguardando since registration until the payment is confirmed, then liberada). Also returns every client with staff/subdono/distribuidor flags and its tagStatus so the owner can manage the Equipe, Subdono and Distribuidor tags.",
    request: z.object({ token: tokenArg }),
    response: communityTagsOut,
    async handler(ctx, args) {
      requireAuth(args.token);
      return await loadCommunityTags(ctx);
    },
  }),

  setClientStaff: defineAction({
    description:
      "Adds or removes the Equipe tag of one client in the Community (Configurações da Comunidade → Tags). The Equipe, Subdono and Distribuidor tags are hand-managed; the status tags (Em dia, Vence em breve, Atrasados) follow the client's subscription automatically. Returns the updated tags state.",
    request: z.object({
      token: tokenArg,
      clientId: z.number().int().positive(),
      staff: z.boolean(),
    }),
    response: communityTagsOut,
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, args.clientId))
        .limit(1);
      if (!rows[0]) throw new Error("Cliente não encontrado.");
      const map = await getSettingMap(ctx);
      const ids = new Set(parseStaffIds(map.community_staff ?? ""));
      if (args.staff) ids.add(args.clientId);
      else ids.delete(args.clientId);
      await setSetting(
        ctx,
        "community_staff",
        [...ids].sort((a, b) => a - b).join(","),
      );
      ctx.invalidateQueries();
      return await loadCommunityTags(ctx);
    },
  }),

  setClientSubdono: defineAction({
    description:
      "Adds or removes the Subdono tag of one client in the Community (Configurações da Comunidade → Tags). Subdono is the sub-owner tag, hand-managed by the owner like Equipe; Aislan holds it. Returns the updated tags state.",
    request: z.object({
      token: tokenArg,
      clientId: z.number().int().positive(),
      subdono: z.boolean(),
    }),
    response: communityTagsOut,
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, args.clientId))
        .limit(1);
      if (!rows[0]) throw new Error("Cliente não encontrado.");
      const map = await getSettingMap(ctx);
      const ids = new Set(parseStaffIds(map.community_subdono ?? ""));
      if (args.subdono) ids.add(args.clientId);
      else ids.delete(args.clientId);
      await setSetting(
        ctx,
        "community_subdono",
        [...ids].sort((a, b) => a - b).join(","),
      );
      ctx.invalidateQueries();
      return await loadCommunityTags(ctx);
    },
  }),

  setClientDistribuidor: defineAction({
    description:
      "Adds or removes the DISTRIBUIDOR tag of one client in the Community (Configurações da Comunidade → Tags). Distribuidor is the distributor tag, hand-managed by the owner like Equipe and Subdono. Returns the updated tags state.",
    request: z.object({
      token: tokenArg,
      clientId: z.number().int().positive(),
      distribuidor: z.boolean(),
    }),
    response: communityTagsOut,
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, args.clientId))
        .limit(1);
      if (!rows[0]) throw new Error("Cliente não encontrado.");
      const map = await getSettingMap(ctx);
      const ids = new Set(parseStaffIds(map.community_distribuidor ?? ""));
      if (args.distribuidor) ids.add(args.clientId);
      else ids.delete(args.clientId);
      await setSetting(
        ctx,
        "community_distribuidor",
        [...ids].sort((a, b) => a - b).join(","),
      );
      ctx.invalidateQueries();
      return await loadCommunityTags(ctx);
    },
  }),

  toggleCommunityReaction: defineAction({
    description:
      "Toggles an emoji reaction on a community message (Discord-style). Adds the reaction if absent for this toggle, otherwise increments; second toggle from UI decrements via remove flag.",
    request: z.object({
      token: tokenArg,
      messageId: z.number().int().positive(),
      emoji: z.string().min(1).max(16),
      remove: z.boolean().default(false),
    }),
    response: z.object({ message: communityMessageOut }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.communityMessages)
        .where(eq(schema.communityMessages.id, args.messageId))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Mensagem não encontrada.");
      let map: Record<string, number> = {};
      try {
        map = JSON.parse((row as { reactions?: string }).reactions || "{}") as Record<string, number>;
      } catch {
        map = {};
      }
      const current = map[args.emoji] ?? 0;
      if (args.remove) {
        if (current <= 1) delete map[args.emoji];
        else map[args.emoji] = current - 1;
      } else {
        map[args.emoji] = current + 1;
      }
      const updated = await db
        .update(schema.communityMessages)
        .set({ reactions: JSON.stringify(map) })
        .where(eq(schema.communityMessages.id, args.messageId))
        .returning();
      const outRow = updated[0] ?? { ...row, reactions: JSON.stringify(map) };
      ctx.invalidateQueries();
      return { message: toCommunityMessageOut(outRow as CommunityMessageRow) };
    },
  }),

  deleteCommunityMessage: defineAction({
    description: "Deletes one message from a community channel.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.communityMessages)
        .where(eq(schema.communityMessages.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getVoiceState: defineAction({
    description:
      "Returns the voice-channel moderation state: active bans and the recent moderation event log (profanity alerts, bans, unbans) recorded by SOCIAL PRIME BR.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      bans: z.array(voiceBanOut),
      events: z.array(voiceEventOut),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const banRows = await db
        .select()
        .from(schema.voiceBans)
        .orderBy(asc(schema.voiceBans.createdAt));
      const eventRows = await db
        .select()
        .from(schema.voiceEvents)
        .orderBy(desc(schema.voiceEvents.createdAt), desc(schema.voiceEvents.id))
        .limit(40);
      return {
        // Owner/staff bans never apply (immunity): even a stale row left
        // from before the immunity rule is hidden so it cannot block them.
        bans: banRows
          .filter((b) => !isVoiceImmune(b.name))
          .map((b) => ({
            id: b.id,
            name: b.name,
            channel: b.channel,
            word: b.word,
            createdAt: new Date(b.createdAt).toISOString(),
          })),
        events: eventRows.map((e) => ({
          id: e.id,
          kind: e.kind,
          speaker: e.speaker,
          word: e.word,
          channel: e.channel,
          transcript: e.transcript,
          createdAt: new Date(e.createdAt).toISOString(),
        })),
      };
    },
  }),

  listVoiceLogs: defineAction({
    description:
      "Returns the Logs page data: every profanity detected in the voice channels (who spoke, which word, which channel, what was said, date and time), whether the speaker was banned for it and whether they are still banned, plus totals (profanities recorded, bans, currently banned).",
    request: z.object({ token: tokenArg }),
    response: z.object({
      logs: z.array(voiceLogOut),
      totalProfanities: z.number(),
      totalBanned: z.number(),
      activeBans: z.number(),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const allEvents = await db
        .select()
        .from(schema.voiceEvents)
        .orderBy(asc(schema.voiceEvents.createdAt), asc(schema.voiceEvents.id));
      const banRows = await db.select().from(schema.voiceBans);
      const keyOf = (name: string, channel: string) =>
        `${name.trim().toLowerCase()}|${channel}`;
      // Bans written in the same moderation pass as the profanity share the
      // speaker/channel/word/instant of that profanity event.
      const banNowKeys = new Set(
        allEvents
          .filter((e) => e.kind === "banimento")
          .map((e) => `${keyOf(e.speaker, e.channel)}|${e.word}|${e.createdAt}`),
      );
      // Walk the moderation timeline so a profanity spoken by someone who
      // was ALREADY banned (no new banimento event) still counts as banned,
      // and a pardon in between clears it.
      const bannedAtTime = new Map<number, boolean>();
      const activeDuring = new Set<string>();
      for (const e of allEvents) {
        const k = keyOf(e.speaker, e.channel);
        if (e.kind === "palavrao") {
          bannedAtTime.set(
            e.id,
            activeDuring.has(k) ||
              banNowKeys.has(`${k}|${e.word}|${e.createdAt}`),
          );
        } else if (e.kind === "banimento") {
          activeDuring.add(k);
        } else if (e.kind === "perdao") {
          activeDuring.delete(k);
        }
      }
      const currentBanKeys = new Set(
        banRows
          .filter((b) => !isVoiceImmune(b.name))
          .map((b) => keyOf(b.name, b.channel)),
      );
      const profanityEvents = allEvents.filter((e) => e.kind === "palavrao");
      const logs = profanityEvents
        .slice()
        .reverse()
        .slice(0, 300)
        .map((e) => ({
          id: e.id,
          speaker: e.speaker,
          word: e.word,
          channel: e.channel,
          channelLabel:
            e.channel === "geral-voz" ? "Geral" : "Suporte ao Vivo",
          transcript: e.transcript,
          banned: bannedAtTime.get(e.id) ?? false,
          currentlyBanned: currentBanKeys.has(keyOf(e.speaker, e.channel)),
          createdAt: new Date(e.createdAt).toISOString(),
        }));
      return {
        logs,
        totalProfanities: profanityEvents.length,
        totalBanned: profanityEvents.filter(
          (e) => bannedAtTime.get(e.id) ?? false,
        ).length,
        activeBans: currentBanKeys.size,
      };
    },
  }),

  reportVoiceSpeech: defineAction({
    description:
      "SOCIAL PRIME BR moderation check for one transcribed voice-channel utterance: scans the transcript for profanity; on the FIRST hit it bans the speaker from that voice channel immediately (no warning, no second chance), logs the moderation events and posts an alert addressed to Valter in #conversa-geral. The owner (Valter) and the staff (SOCIAL PRIME BR) are immune: their profanity is detected but never bans them.",
    request: z.object({
      token: tokenArg,
      channel: voiceChannelArg,
      speaker: z.string().trim().min(1).max(80),
      transcript: z.string().trim().min(1).max(1000),
    }),
    response: z.object({
      profanity: z.boolean(),
      word: z.string(),
      banned: z.boolean(),
      immune: z.boolean(),
      alert: z.string(),
    }),
    async handler(ctx, args) {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const word = findProfanity(args.transcript);
      if (!word) {
        return { profanity: false, word: "", banned: false, immune: false, alert: "" };
      }
      // Immunity: the owner and the staff are never banned. The profanity
      // is still reported as detected, but nothing is written — no ban row,
      // no moderation-log entry, no #conversa-geral alert — and any stale
      // ban row left from before this rule is removed for that channel.
      if (isVoiceImmune(args.speaker)) {
        const stale = await db
          .select()
          .from(schema.voiceBans)
          .where(eq(schema.voiceBans.channel, args.channel))
          .limit(50);
        const staleBan = stale.find(
          (b) => b.name.toLowerCase() === args.speaker.toLowerCase(),
        );
        if (staleBan) {
          await db
            .delete(schema.voiceBans)
            .where(eq(schema.voiceBans.id, staleBan.id));
          ctx.invalidateQueries();
        }
        return {
          profanity: true,
          word,
          banned: false,
          immune: true,
          alert: `Palavrão detectado ("${word}"), mas ${args.speaker} é imune (dono/staff da SOCIAL PRIME BR) — sem banimento.`,
        };
      }
      const now = Date.now();
      const channelLabel =
        args.channel === "geral-voz" ? "Geral" : "Suporte ao Vivo";
      const existing = await db
        .select()
        .from(schema.voiceBans)
        .where(eq(schema.voiceBans.channel, args.channel))
        .limit(50);
      const alreadyBanned = existing.some(
        (b) => b.name.toLowerCase() === args.speaker.toLowerCase(),
      );
      const statements: BatchItem<"sqlite">[] = [
        db.insert(schema.voiceEvents).values({
          kind: "palavrao",
          speaker: args.speaker,
          word,
          channel: args.channel,
          transcript: args.transcript.slice(0, 300),
          createdAt: now,
        }),
      ];
      if (!alreadyBanned) {
        statements.push(
          db.insert(schema.voiceBans).values({
            name: args.speaker,
            channel: args.channel,
            word,
            createdAt: now,
          }),
          db.insert(schema.voiceEvents).values({
            kind: "banimento",
            speaker: args.speaker,
            word,
            channel: args.channel,
            transcript: args.transcript.slice(0, 300),
            createdAt: now,
          }),
        );
        // O aviso no #conversa-geral é o ALERTA de palavrão: com ele
        // desligado no Painel do Bot, o banimento e os registros no
        // #logs continuam iguais — só o aviso público não é publicado.
        const voiceSwitches = botSwitchesFrom(await getSettingMap(ctx));
        if (voiceSwitches.enabled && voiceSwitches.profanityAlert) {
          statements.push(
            db.insert(schema.communityMessages).values({
              channel: "geral",
              author: "SOCIAL PRIME BR",
              body: `🚨 Alerta, Valter! Moderação de voz: ${args.speaker} falou um palavrão ("${word}") no canal de voz ${channelLabel} e foi banido(a) na hora — banimento imediato, sem aviso e sem segunda chance.`,
              reactions: "{}",
              createdAt: now,
            }),
          );
        }
      }
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return {
        profanity: true,
        word,
        banned: true,
        immune: false,
        alert: `🚨 Alerta, Valter: palavrão detectado — "${word}". ${args.speaker} foi banido(a) na hora do canal de voz ${channelLabel}. Banimento imediato: sem aviso e sem segunda chance.`,
      };
    },
  }),

  unbanVoiceUser: defineAction({
    description:
      "Lifts a voice-channel ban (owner pardon): removes the ban row and logs the pardon in the moderation history.",
    request: z.object({
      token: tokenArg,
      banId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      requireAuth(args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.voiceBans)
        .where(eq(schema.voiceBans.id, args.banId))
        .limit(1);
      const ban = rows[0];
      if (!ban) throw new Error("Banimento não encontrado.");
      await db.batch([
        db
          .delete(schema.voiceBans)
          .where(eq(schema.voiceBans.id, args.banId)),
        db.insert(schema.voiceEvents).values({
          kind: "perdao",
          speaker: ban.name,
          word: ban.word,
          channel: ban.channel,
          transcript: "",
          createdAt: Date.now(),
        }),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
