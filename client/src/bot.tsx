import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  MessagesSquare,
  Mic,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { BotTag, FieldError } from "./components";
import type { BotEvent, CommunityChannel } from "./lib";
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

export function BotPage({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [testChannel, setTestChannel] = useState<CommunityChannel>("suporte");
  const [testMessage, setTestMessage] = useState("");
  const [testError, setTestError] = useState<string | null>(null);

  const state = useQuery({
    queryKey: ["bot", token],
    queryFn: () => api.getBotState({ token }),
    refetchInterval: 15000,
  });

  const update = useMutation({
    mutationFn: async (vars: {
      enabled?: boolean;
      autoReply?: boolean;
      moderation?: boolean;
      welcome?: boolean;
      antiSpamLinks?: boolean;
      antiSpamMentions?: boolean;
      antiSpamFlood?: boolean;
      antiSpamRepeat?: boolean;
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

  const data = state.data;
  const enabled = data?.enabled ?? true;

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
  ) => (
    <div className="flex items-start gap-3 rounded-[8px] bg-white/5 px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-white">{title}</p>
        <p className="mt-0.5 text-sm text-[var(--dim)]">{description}</p>
      </div>
      <Toggle
        on={on}
        disabled={!enabled || update.isPending}
        onChange={onChange}
        label={switchLabel}
      />
    </div>
  );

  const testResult = test.data;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[22px] font-semibold tracking-wide text-white uppercase">
            Bot + Assistente — SOCIAL PRIME BR
          </h2>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Agora é <strong className="text-white">um sistema só</strong>: o
            bot da Comunidade e a assistente do chat são a mesma SOCIAL PRIME
            BR, com <strong className="text-white">um cérebro só</strong>. O
            que ela responde para você no chat sobre planos, preços, Pix,
            suporte e horários, ela responde igualzinho na Comunidade — com
            os mesmos dados reais do painel e as mesmas regras. Ela responde
            sozinha na Comunidade, dá boas-vindas, cuida da moderação,
            bloqueia spam antes de ele entrar nos canais e fala com você no
            chat por texto e voz. Aqui você liga, desliga e acompanha tudo
            que ela faz — nos dois lugares, junto.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void state.refetch()}
          className="flex shrink-0 items-center gap-2 rounded-[8px] border border-[var(--border)] px-3 py-2 text-sm font-semibold text-white transition hover:bg-white/5"
        >
          <RefreshCw
            className={`h-4 w-4 ${state.isFetching ? "animate-spin" : ""}`}
            aria-hidden
          />
          Atualizar
        </button>
      </div>

      {/* Status + master switch */}
      <section className="panel-metal p-5">
        <div className="flex flex-wrap items-center gap-4">
          <img
            src={logoUrl}
            alt=""
            className="h-14 w-14 shrink-0 rounded-full object-cover"
          />
          <div className="min-w-0 flex-1">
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
                    ? "Sistema ATIVO"
                    : "Sistema PAUSADO"}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold text-white">
              {enabled ? "Ligado" : "Desligado"}
            </span>
            <Toggle
              on={enabled}
              disabled={state.isPending || update.isPending}
              onChange={(next) => update.mutate({ enabled: next })}
              label="Ligar ou desligar o sistema unificado SOCIAL PRIME BR (bot e assistente)"
            />
          </div>
        </div>
        <FieldError message={settingsError} />
        {!enabled && (
          <p className="mt-3 flex items-start gap-2 rounded-[8px] bg-[rgba(242,63,67,0.12)] px-4 py-3 text-sm text-[#ffb3b5]">
            <ShieldAlert className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden />
            <span>
              Com o sistema pausado, a SOCIAL PRIME BR não responde sozinha
              na Comunidade, não publica alertas de moderação de texto, não
              manda boas-vindas e não bloqueia spam. O chat com você continua
              funcionando — é o mesmo cérebro, só respondendo direto para
              você em vez de trabalhar sozinho lá fora.
            </span>
          </p>
        )}
      </section>

      {/* Totals — Comunidade e chat juntos, do mesmo sistema. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {statCard("Respostas na Comunidade", data?.totalReplies ?? 0)}
        {statCard("Respostas no chat com você", data?.totalAssistant ?? 0)}
        {statCard("Alertas de moderação", data?.totalModerations ?? 0)}
        {statCard("Boas-vindas enviadas", data?.totalWelcomes ?? 0)}
        {statCard("Bloqueios anti-spam", data?.totalAntiSpam ?? 0)}
        {statCard("Ações do sistema (total)", data?.totalEvents ?? 0)}
      </div>

      {/* Feature switches */}
      <section className="panel-metal p-5">
        <h3 className="flex items-center gap-2 text-[15px] font-bold text-white">
          <Bot className="h-5 w-5 text-[#949cf7]" aria-hidden />
          Funções do sistema
        </h3>
        <div className="mt-3 grid gap-2">
          {featureRow(
            "Respostas automáticas na Comunidade",
            "Nos canais #suporte e #conversa-geral, ela responde na hora quando alguém pergunta sobre planos e preços, Pix e pagamento, suporte, horários, saudações e agradecimentos — sempre com os dados reais do painel (planos cadastrados, chave Pix e horário de atendimento). É o mesmo cérebro do chat: a resposta é a mesma que ela dá para você.",
            data?.autoReply ?? true,
            (next) => update.mutate({ autoReply: next }),
            "Ligar ou desligar as respostas automáticas na Comunidade",
          )}
          {featureRow(
            "Moderação de texto na Comunidade",
            "Ela lê as mensagens de todos os canais de texto: se aparecer um palavrão, ela publica um alerta de moderação automática no canal na hora e registra no histórico abaixo.",
            data?.moderation ?? true,
            (next) => update.mutate({ moderation: next }),
            "Ligar ou desligar a moderação de texto na Comunidade",
          )}
          {featureRow(
            "Boas-vindas automáticas",
            "Quando alguém chega e cumprimenta no canal #boas-vindas, ela responde com a mensagem de boas-vindas do servidor: regras, planos, Pix e onde pedir suporte. E na hora em que você cadastra um cliente novo no painel, ela detecta o cadastro e publica no #boas-vindas uma mensagem de boas-vindas com o nome do cliente.",
            data?.welcome ?? true,
            (next) => update.mutate({ welcome: next }),
            "Ligar ou desligar as boas-vindas automáticas",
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
              página Logs.
            </span>
          </p>
        </div>
      </section>

      {/* Anti-spam protections — each one switchable on its own. A
          blocked message is never published; the bot posts one warning
          in the channel and the block lands in the activity log below.
          Separate from profanity: palavrão keeps its own alert and, in
          the voice rooms, the #logs record + ban — anti-spam never bans
          anyone and never writes to #logs. */}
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
        </div>
        <p className="mt-3 flex items-start gap-2 text-sm text-[var(--dim)]">
          <ShieldAlert className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#f0b232]" aria-hidden />
          <span>
            Anti-spam <strong className="text-white">não bane ninguém</strong> e{" "}
            <strong className="text-white">não mexe no #logs</strong>: palavrão
            continua do jeito que já era — alerta de moderação no texto e, nas
            salas de voz, registro no #logs com banimento da sala. O anti-spam
            cuida só de link, menção, flood e repetição.
          </span>
        </p>
      </section>

      {/* Test the bot */}
      <section className="panel-metal p-5">
        <h3 className="flex items-center gap-2 text-[15px] font-bold text-white">
          <Sparkles className="h-5 w-5 text-[#f0b232]" aria-hidden />
          Testar o sistema
        </h3>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Escreva uma mensagem como se fosse um membro da Comunidade e veja o
          que a SOCIAL PRIME BR faria — sem salvar nada. É o mesmo cérebro
          que responde para você no chat: pergunte “qual o preço dos
          planos?” ou “qual a chave pix?” aqui e depois no chat, e compare —
          a resposta é a mesma. Ou teste o anti-spam com um link (ex.:
          “nitro grátis aqui discord.gg/exemplo”) ou “@everyone @everyone
          @everyone”.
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
              className="input-dark w-auto"
            >
              <option value="suporte">#suporte</option>
              <option value="geral">#conversa-geral</option>
              <option value="boas-vindas">#boas-vindas</option>
              <option value="avisos">#avisos</option>
              <option value="pagamentos">#pagamentos</option>
              <option value="novidades">#novidades</option>
              <option value="regras">#regras</option>
            </select>
            <div className="min-w-[200px] flex-1">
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
              className="flex shrink-0 items-center gap-2 rounded-[8px] bg-[#5865f2] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#4752c4] disabled:opacity-60"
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
                O sistema está PAUSADO — ela não faria nada com essa mensagem
                na Comunidade. Ligue o interruptor principal acima para o
                sistema voltar a funcionar.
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
                  <ShieldAlert className="h-4 w-4" aria-hidden /> Ela
                  publicaria este alerta de moderação no canal:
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
                    ? " — nos canais de avisos ele não responde perguntas (só modera o texto)."
                    : testChannel === "boas-vindas"
                      ? " — no #boas-vindas ele responde a saudações e chegadas."
                      : " — ele responde sobre planos e preços, Pix, suporte, horários, saudações e agradecimentos."}
                </p>
              )}
          </div>
        )}
      </section>

      {/* Activity log — Comunidade e chat juntos, um histórico só. */}
      <section className="panel-metal p-5">
        <h3 className="flex items-center gap-2 text-[15px] font-bold text-white">
          <Bot className="h-5 w-5 text-[#949cf7]" aria-hidden />
          Atividade do sistema — Comunidade e chat juntos
        </h3>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Tudo que a SOCIAL PRIME BR faz fica registrado aqui, num histórico
          só: o que ela fez sozinha na Comunidade (respostas, moderação,
          boas-vindas e anti-spam, com o selo de cada tipo) e o que ela
          respondeu para você no chat (selo verde “Assistente — chat”) — a
          pergunta ou mensagem que disparou a ação, o que ela fez e quando.
        </p>
        {state.isPending ? (
          <p className="mt-4 text-sm text-[var(--dim)]">Carregando…</p>
        ) : (data?.events.length ?? 0) === 0 ? (
          <p className="mt-4 rounded-[8px] bg-white/5 px-4 py-3 text-sm text-[var(--dim)]">
            Ela ainda não fez nenhuma ação. Poste uma pergunta no canal
            #suporte da Comunidade — por exemplo “qual o preço dos planos?”
            — ou pergunte no chat dela, e a resposta aparece aqui.
          </p>
        ) : (
          <div className="mt-4 grid gap-2">
            {(data?.events ?? []).map((ev: BotEvent) => {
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
                      {ev.kind === "assistente" ? "Você no chat: " : "Mensagem: "}
                      <span className="text-white">“{ev.trigger}”</span>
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
  );
}
