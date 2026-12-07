-- SOCIAL PRIME BR — Painel de Cobrança
-- Banco de dados zerado (vazio, sem clientes, sem pagamentos, sem dados reais)
--
-- Como usar: sqlite3 app.db < database/banco-zerado.sql
-- Isso cria todas as tabelas vazias do painel. Nenhum cliente, pagamento,
-- comprovante ou mensagem vem junto: o painel começa zerado e o próprio
-- painel cadastra os planos (1 mês R$ 35, 3 meses R$ 75, 6 meses R$ 120,
-- 12 meses R$ 300) na primeira abertura.
-- Não subir o app.db real com os dados dos clientes para o GitHub.

CREATE TABLE plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  period_days INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  plan_id INTEGER,
  plan_name TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL,
  previous_amount_cents INTEGER,
  start_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  period_days INTEGER NOT NULL DEFAULT 30,
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  client_name TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  method TEXT NOT NULL,
  paid_at TEXT NOT NULL,
  previous_due_date TEXT NOT NULL,
  new_due_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  client_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE community_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL,
  author TEXT NOT NULL,
  body TEXT NOT NULL,
  reactions TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE TABLE voice_bans (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  name TEXT NOT NULL,
  channel TEXT NOT NULL,
  word TEXT DEFAULT '' NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE voice_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  kind TEXT NOT NULL,
  speaker TEXT NOT NULL,
  word TEXT DEFAULT '' NOT NULL,
  channel TEXT NOT NULL,
  transcript TEXT DEFAULT '' NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE pc_gamer_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  payment_id INTEGER NOT NULL,
  client_name TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX pc_gamer_entries_payment_id_unique ON pc_gamer_entries (payment_id);
CREATE TABLE receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  payment_id INTEGER NOT NULL,
  number INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  client_name TEXT NOT NULL,
  plan_name TEXT DEFAULT '' NOT NULL,
  amount_cents INTEGER NOT NULL,
  method TEXT NOT NULL,
  paid_at TEXT NOT NULL,
  new_due_date TEXT NOT NULL,
  company_name TEXT DEFAULT 'SOCIAL PRIME BR' NOT NULL,
  pix_key TEXT DEFAULT '' NOT NULL,
  pix_holder TEXT DEFAULT '' NOT NULL,
  pix_bank TEXT DEFAULT '' NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX receipts_payment_id_unique ON receipts (payment_id);
CREATE UNIQUE INDEX receipts_number_unique ON receipts (number);
CREATE TABLE bot_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  kind TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT '',
  trigger TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
