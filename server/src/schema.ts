// Drizzle schema for SOCIAL PRIME BR — Painel de Cobrança.
//
// Tables: plans, clients, payments, reminders, settings.
// Dates that represent a calendar day (start/due/paid) are stored as
// "YYYY-MM-DD" text so day arithmetic is timezone-free; instants
// (created_at etc.) are epoch-millisecond integers.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const plans = sqliteTable("plans", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
  periodDays: integer("period_days").notNull(),
  active: integer("active").notNull().default(1),
  createdAt: integer("created_at").notNull(),
});

export const clients = sqliteTable("clients", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  whatsapp: text("whatsapp").notNull(),
  planId: integer("plan_id"),
  planName: text("plan_name").notNull().default(""),
  amountCents: integer("amount_cents").notNull(),
  // When a price adjustment (reajuste) is announced, this keeps the value
  // the client paid before the change so her WhatsApp messages can warn
  // "de R$ X para R$ Y". Null = no pending adjustment notice. Cleared when
  // the next payment is registered (the new price is then in effect).
  previousAmountCents: integer("previous_amount_cents"),
  // Tag do cliente no perfil: nasce "aguardando_pagamento" quando o
  // cliente é cadastrado (nome, WhatsApp, valor e vencimento salvos) e
  // só vira "liberada" quando um pagamento dele é confirmado
  // (registerPayment). Se todos os pagamentos forem apagados, volta
  // para "aguardando_pagamento".
  tagStatus: text("tag_status", {
    enum: ["aguardando_pagamento", "liberada"],
  })
    .notNull()
    .default("aguardando_pagamento"),
  startDate: text("start_date").notNull(),
  dueDate: text("due_date").notNull(),
  periodDays: integer("period_days").notNull().default(30),
  // Teste gratuito do cliente (1h, 3h ou 6h): quando o dono libera um
  // teste, guardamos quantas horas ele dura e os instantes (epoch ms) de
  // início e término. O teste NÃO é pagamento: nunca muda dueDate nem
  // tagStatus — o cliente segue "aguardando_pagamento" até pagar.
  // Null = nenhum teste registrado para o cliente.
  testHours: integer("test_hours"),
  testStartedAt: integer("test_started_at"),
  testEndsAt: integer("test_ends_at"),
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const payments = sqliteTable("payments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  clientId: integer("client_id").notNull(),
  clientName: text("client_name").notNull(),
  amountCents: integer("amount_cents").notNull(),
  method: text("method").notNull(),
  paidAt: text("paid_at").notNull(),
  previousDueDate: text("previous_due_date").notNull(),
  newDueDate: text("new_due_date").notNull(),
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});

export const reminders = sqliteTable("reminders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  clientId: integer("client_id").notNull(),
  clientName: text("client_name").notNull(),
  kind: text("kind").notNull(),
  message: text("message").notNull(),
  sentAt: integer("sent_at").notNull(),
});

// Community page (Discord-style channels): messages the owner posts in the
// panel's channels (avisos, novidades, suporte, geral). Persisted so the
// conversation history stays saved in the panel.
export const communityMessages = sqliteTable("community_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  channel: text("channel").notNull(),
  author: text("author").notNull(),
  body: text("body").notNull(),
  // JSON map of emoji -> count, e.g. {"👍":2,"❤️":1}. Discord-style reactions.
  reactions: text("reactions").notNull().default("{}"),
  createdAt: integer("created_at").notNull(),
});

// Voice channels (Geral / Suporte ao Vivo): moderation by SOCIAL PRIME BR.
// voice_bans — who is currently banned from a voice channel for profanity.
// voice_events — moderation log (palavrão detectado, banimento, perdão).
export const voiceBans = sqliteTable("voice_bans", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  channel: text("channel").notNull(),
  word: text("word").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});

export const voiceEvents = sqliteTable("voice_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind").notNull(), // "palavrao" | "banimento" | "perdao"
  speaker: text("speaker").notNull(),
  word: text("word").notNull().default(""),
  channel: text("channel").notNull(),
  transcript: text("transcript").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});

// PC Gamer — cofrinho/meta do Valter. Every payment confirmed in the panel
// (registerPayment) automatically drops one entry here with the same amount,
// so the accumulated total always mirrors the confirmed payments. Deleting a
// payment removes its entry. The goal (meta) lives in settings under
// "pc_gamer_goal_cents" (0/absent = no goal set).
export const pcGamerEntries = sqliteTable("pc_gamer_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  paymentId: integer("payment_id").notNull().unique(),
  clientName: text("client_name").notNull(),
  amountCents: integer("amount_cents").notNull(),
  createdAt: integer("created_at").notNull(),
});

// Nota fiscal / recibo — generated automatically for every confirmed
// payment (registerPayment inserts one row in the same flow). One receipt
// per payment (payment_id UNIQUE); the number is sequential (NF-0001,
// NF-0002, …). All billing fields are snapshotted at generation time so
// the receipt never changes when the client or the settings are edited
// later. Deleting a payment deletes its receipt.
export const receipts = sqliteTable("receipts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  paymentId: integer("payment_id").notNull().unique(),
  number: integer("number").notNull(),
  clientId: integer("client_id").notNull(),
  clientName: text("client_name").notNull(),
  planName: text("plan_name").notNull().default(""),
  amountCents: integer("amount_cents").notNull(),
  method: text("method").notNull(),
  paidAt: text("paid_at").notNull(),
  newDueDate: text("new_due_date").notNull(),
  companyName: text("company_name").notNull().default("SOCIAL PRIME BR"),
  pixKey: text("pix_key").notNull().default(""),
  pixHolder: text("pix_holder").notNull().default(""),
  pixBank: text("pix_bank").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});

// Bot system (SOCIAL PRIME BR is the panel's main bot): activity log of
// everything the bot does automatically — auto-replies in the Community,
// text moderation alerts, welcome messages, anti-spam blocks and on/off
// changes. The bot's switches themselves live in settings (bot_enabled,
// bot_auto_reply, bot_moderation, bot_welcome, bot_antispam_links,
// bot_antispam_mentions, bot_antispam_flood, bot_antispam_repeat).
export const botEvents = sqliteTable("bot_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // "resposta" | "moderacao" | "boas_vindas" | "sistema" | "antispam"
  kind: text("kind").notNull(),
  channel: text("channel").notNull().default(""),
  trigger: text("trigger").notNull().default(""),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
