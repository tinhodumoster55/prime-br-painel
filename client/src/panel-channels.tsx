// Panel channel pages — #boas-vindas and #regras surfaced in the panel's own
// channel list (Clube SOCIAL PRIME sidebar). They read and write the SAME
// community channels the Community page shows: the welcome messages the bot
// publishes for every new client land in "boas-vindas", and the club rules
// live in "regras". Posting here posts in the Community channel too (same
// rows, same bot behavior), and vice versa.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Crown, SmilePlus, Trash2, X } from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { BotTag, FieldError } from "./components";
import type { CommunityChannel, CommunityMessage } from "./lib";
import logoUrl from "./assets/logo-social-prime-br.jpg";

const FIELDS = actionFields<typeof Actions>();

const C = {
  text: "#e9e9f6",
  dim: "#b3b3d1",
  muted: "#8a8ab0",
  accent: "#00a8ff",
  accentBg: "rgba(0,168,255,0.16)",
};

const REACTION_EMOJIS = ["👍", "❤️", "🔥", "👏", "🎉", "👑", "😂", "💯", "😮", "🙏"];

function fmtMsgTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);
  if (days <= 0) return `hoje às ${time}`;
  if (days === 1) return `ontem às ${time}`;
  return `${d.toLocaleDateString("pt-BR")} às ${time}`;
}
function fmtTimeOnly(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
function fmtDateDivider(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
}

function MessageGroup({
  messages,
  isFirstGroup,
  onDelete,
  onToggleReaction,
  deleting,
}: {
  messages: CommunityMessage[];
  isFirstGroup: boolean;
  onDelete: (id: number) => void;
  onToggleReaction: (msgId: number, emoji: string, remove: boolean) => void;
  deleting: boolean;
}) {
  const [pickerFor, setPickerFor] = useState<number | null>(null);
  const [reacted, setReacted] = useState<Set<string>>(new Set());
  const first = messages[0];
  if (!first) return null;

  const toggleLocal = (msgId: number, emoji: string) => {
    const key = `${msgId}:${emoji}`;
    const has = reacted.has(key);
    setReacted((prev) => {
      const n = new Set(prev);
      if (has) n.delete(key);
      else n.add(key);
      return n;
    });
    onToggleReaction(msgId, emoji, has);
    setPickerFor(null);
  };

  return (
    <div className={`relative ${isFirstGroup ? "" : "mt-[17px]"}`}>
      {messages.map((message, idx) => {
        const isHead = idx === 0;
        return (
          <div key={message.id} className="group relative hover:bg-[#2e3035]" style={{ marginTop: isHead ? 0 : 2 }}>
            {/* hover toolbar — Discord style, floating top-right */}
            <div className="absolute -top-4 right-2 z-20 hidden items-center rounded-[4px] border border-[#2a2a52] bg-[#15152f] shadow-[0_2px_8px_rgba(0,0,0,0.3)] group-hover:flex">
              <button type="button" aria-label="Adicionar reação" onClick={() => setPickerFor(pickerFor === message.id ? null : message.id)} className="grid h-8 w-8 place-items-center rounded-l-[4px] text-[#b3b3d1] hover:bg-[#2c2c55] hover:text-white"><SmilePlus className="h-5 w-5" /></button>
              <button type="button" aria-label="Apagar mensagem" onClick={() => onDelete(message.id)} disabled={deleting} className="grid h-8 w-8 place-items-center rounded-r-[4px] text-[#b3b3d1] hover:bg-[#2c2c55] hover:text-[#ff6b7a]"><Trash2 className="h-[18px] w-[18px]" /></button>
            </div>
            {pickerFor === message.id && (
              <div className="absolute -top-12 right-2 z-30 flex gap-0.5 rounded-[8px] border border-black/30 bg-[#232348] p-1.5 shadow-xl">
                {REACTION_EMOJIS.map((e) => (
                  <button key={e} type="button" onClick={() => toggleLocal(message.id, e)} className="grid h-8 w-8 place-items-center rounded-[6px] text-lg hover:bg-[#2c2c55]" aria-label={`Reagir com ${e}`}>{e}</button>
                ))}
                <button type="button" onClick={() => setPickerFor(null)} className="ml-1 grid h-8 w-8 place-items-center rounded-[6px] text-[#b3b3d1] hover:bg-[#2c2c55]" aria-label="Fechar reações"><X className="h-4 w-4" /></button>
              </div>
            )}
            <div className="flex gap-4 px-1" style={{ paddingTop: isHead ? 2 : 0, paddingBottom: 2 }}>
              {isHead ? (
                <img src={logoUrl} alt="" className="mt-[2px] h-10 w-10 shrink-0 rounded-full object-cover" />
              ) : (
                <span className="w-10 shrink-0 pt-[3px] text-right text-[10px] leading-[22px] font-medium opacity-0 select-none group-hover:opacity-100" style={{ color: C.muted }}>{fmtTimeOnly(message.createdAt)}</span>
              )}
              <div className="min-w-0 flex-1">
                {isHead && (
                  <div className="flex flex-wrap items-center gap-2 leading-[22px]">
                    <span className="text-[16px] font-medium" style={{ color: C.accent }}>{message.author}</span>
                    {message.author === "SOCIAL PRIME BR" ? (
                      <BotTag />
                    ) : (
                      <span className="inline-flex translate-y-[-1px] items-center gap-1 rounded-[4px] bg-[#5865f2] px-[5px] py-px text-[11px] font-semibold text-white"><Crown className="h-3 w-3" /> APP</span>
                    )}
                    <span className="text-xs font-medium" style={{ color: C.muted }}>{fmtMsgTime(message.createdAt)}</span>
                  </div>
                )}
                <p className="text-[15px] leading-[22px] font-normal break-words whitespace-pre-wrap" style={{ color: C.text }}>{message.body}</p>
                {message.reactions.length > 0 && (
                  <div className="mt-[6px] flex flex-wrap gap-1">
                    {message.reactions.map((r) => {
                      const has = reacted.has(`${message.id}:${r.emoji}`);
                      return (
                        <button key={r.emoji} type="button" onClick={() => toggleLocal(message.id, r.emoji)} className="flex items-center gap-1.5 rounded-[8px] border px-[6px] py-[2px] text-[15px] transition" style={{ background: has ? C.accentBg : "#232348", borderColor: has ? C.accent : "#1d1d40" }} aria-label={`Reação ${r.emoji}, ${r.count}`}>
                          <span>{r.emoji}</span><span className="text-[13px] font-semibold" style={{ color: has ? C.accent : C.dim }}>{r.count}</span>
                        </button>
                      );
                    })}
                    <button type="button" onClick={() => setPickerFor(message.id)} className="grid h-[26px] w-[30px] place-items-center rounded-[8px] border border-transparent text-[#b3b3d1] opacity-0 group-hover:opacity-100 hover:border-[#1d1d40] hover:bg-[#232348]" aria-label="Adicionar reação"><SmilePlus className="h-4 w-4" /></button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function PanelChannelPage({
  token,
  channel,
  label,
  emptyHint,
  composerPlaceholder,
}: {
  token: string;
  channel: CommunityChannel;
  label: string;
  emptyHint: string;
  composerPlaceholder: string;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const messagesQuery = useQuery({
    queryKey: ["community", token, channel],
    queryFn: () => api.listCommunityMessages({ token, channel }),
    refetchInterval: 12000,
  });
  const messages = messagesQuery.data?.messages ?? [];

  // Group consecutive messages by same author within 7 min + date dividers
  const grouped = useMemo(() => {
    const result: { dateKey: string; groups: CommunityMessage[][] }[] = [];
    let currentDate = "";
    let currentGroups: CommunityMessage[][] = [];
    let lastMsg: CommunityMessage | null = null;
    let lastGroup: CommunityMessage[] | null = null;
    for (const m of messages) {
      const dk = fmtDateDivider(m.createdAt);
      if (dk !== currentDate) {
        if (currentGroups.length) result.push({ dateKey: currentDate, groups: currentGroups });
        currentDate = dk;
        currentGroups = [];
        lastGroup = null;
        lastMsg = null;
      }
      const within = lastMsg && m.author === lastMsg.author && new Date(m.createdAt).getTime() - new Date(lastMsg.createdAt).getTime() < 7 * 60 * 1000;
      if (within && lastGroup) lastGroup.push(m);
      else {
        lastGroup = [m];
        currentGroups.push(lastGroup);
      }
      lastMsg = m;
    }
    if (currentGroups.length) result.push({ dateKey: currentDate, groups: currentGroups });
    return result;
  }, [messages]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2800);
    return () => window.clearTimeout(t);
  }, [notice]);

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["community", token, channel] });

  const post = useMutation({
    mutationFn: async (body: string) => await api.postCommunityMessage({ token, channel, body }),
    onSuccess: (res) => {
      invalidate();
      textareaRef.current?.focus();
      // Anti-spam block: the message was NEVER published — keep the
      // draft for editing and say why it was blocked.
      if (res.blocked) {
        setError(`🛡️ ${res.blockReason ?? "Mensagem bloqueada pelo anti-spam da SOCIAL PRIME BR — ela não foi publicada."}`);
        setNotice("🛡️ Anti-spam: mensagem bloqueada — ela não foi publicada neste canal.");
        return;
      }
      setDraft("");
      setError(null);
      if (res.botMessages.length > 0) {
        setNotice(
          res.botMessages.some((m) => m.body.startsWith("⚠️"))
            ? "🤖 SOCIAL PRIME BR (bot) publicou um alerta de moderação neste canal."
            : "🤖 SOCIAL PRIME BR (bot) respondeu automaticamente neste canal.",
        );
      }
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível enviar."),
  });
  const remove = useMutation({
    mutationFn: async (id: number) => await api.deleteCommunityMessage({ token, id }),
    onSuccess: invalidate,
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível apagar."),
  });
  const toggleReaction = useMutation({
    mutationFn: async (v: { messageId: number; emoji: string; remove: boolean }) =>
      await api.toggleCommunityReaction({ token, messageId: v.messageId, emoji: v.emoji, remove: v.remove }),
    onSuccess: invalidate,
  });

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body) {
      setError("Escreva a mensagem antes de enviar.");
      return;
    }
    post.mutate(body);
  };

  return (
    <div className="flex min-h-full flex-col">
      {/* Messages */}
      <div className="flex-1">
        {messagesQuery.isPending ? (
          <p className="py-10 text-center text-[15px]" style={{ color: C.dim }}>Carregando as mensagens…</p>
        ) : messagesQuery.isError ? (
          <div className="py-10 text-center">
            <p className="text-[15px]" style={{ color: C.dim }}>Não foi possível carregar as mensagens deste canal.</p>
            <button type="button" onClick={() => void messagesQuery.refetch()} className="mt-3 rounded-[4px] bg-[#5865f2] px-4 py-2 text-sm font-medium text-white hover:bg-[#4752c4]">
              Tentar novamente
            </button>
          </div>
        ) : messages.length === 0 ? (
          <p className="px-2 py-10 text-center text-[15px]" style={{ color: C.dim }}>{emptyHint}</p>
        ) : (
          <div className="pt-2 pb-6">
            {grouped.map((day) => (
              <div key={day.dateKey}>
                <div className="mt-3 mb-2 flex items-center gap-2" role="separator" aria-label={day.dateKey}>
                  <span className="h-px flex-1 bg-[#2e2e5c]" />
                  <span className="text-xs font-bold" style={{ color: C.muted }}>{day.dateKey}</span>
                  <span className="h-px flex-1 bg-[#2e2e5c]" />
                </div>
                {day.groups.map((g, gi) => (
                  <MessageGroup
                    key={g[0]?.id ?? gi}
                    messages={g}
                    isFirstGroup={gi === 0}
                    onDelete={(id) => remove.mutate(id)}
                    onToggleReaction={(messageId, emoji, rem) => toggleReaction.mutate({ messageId, emoji, remove: rem })}
                    deleting={remove.isPending}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Composer — Discord #2c2c55, pinned to the bottom of the page scroll */}
      <div className="sticky bottom-0 bg-[#15152f] pt-1 pb-1">
        {notice && (
          <p className="mb-2 rounded-[6px] bg-[#232348] px-3 py-2 text-[13px]" style={{ color: C.dim }} role="status">{notice}</p>
        )}
        <form onSubmit={submit} className="flex items-start gap-2 rounded-[8px] bg-[#2c2c55] px-4">
          <label htmlFor={`panel-channel-message-${channel}`} className="sr-only">Mensagem para #{label}</label>
          <textarea
            ref={textareaRef}
            id={`panel-channel-message-${channel}`}
            {...FIELDS.postCommunityMessage.body}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (draft.trim()) submit();
              }
            }}
            rows={1}
            placeholder={composerPlaceholder}
            className="max-h-[50vh] min-h-[44px] flex-1 resize-none bg-transparent py-[11px] text-[15px] leading-[22px] text-[#e9e9f6] outline-none placeholder:text-[#6d6f78]"
            style={{ height: "auto" }}
            onInput={(e) => {
              const t = e.currentTarget;
              t.style.height = "auto";
              t.style.height = `${Math.min(t.scrollHeight, 220)}px`;
            }}
          />
          {draft.trim() && (
            <button type="submit" disabled={post.isPending} aria-label="Enviar mensagem" className="mt-[6px] grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#00a8ff] text-white transition hover:brightness-110 disabled:opacity-40">
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current"><path d="M2 21l21-9L2 3v7l15 2-15 2v7z" /></svg>
            </button>
          )}
        </form>
        <div className="mt-1 flex items-center justify-between px-1">
          <p className="text-[11px]" style={{ color: C.muted }}><strong className="font-semibold">Enter</strong> envia • <strong className="font-semibold">Shift+Enter</strong> quebra linha</p>
          <p className="text-[11px]" style={{ color: draft.length > 1800 ? "#f23f43" : C.muted }}>{draft.length}/2000</p>
        </div>
        <FieldError message={error} />
      </div>
    </div>
  );
}

export function WelcomeChannelPage({ token }: { token: string }) {
  return (
    <PanelChannelPage
      token={token}
      channel="boas-vindas"
      label="boas-vindas"
      emptyHint="Nenhuma mensagem de boas-vindas ainda. Quando um cliente novo for cadastrado no painel, a mensagem de boas-vindas dele aparece aqui automaticamente."
      composerPlaceholder="Conversar em #boas-vindas"
    />
  );
}

export function RulesChannelPage({ token }: { token: string }) {
  return (
    <PanelChannelPage
      token={token}
      channel="regras"
      label="regras"
      emptyHint="Nenhuma regra publicada ainda. Escreva as regras do Clube SOCIAL PRIME aqui embaixo — elas aparecem também no #regras da Comunidade."
      composerPlaceholder="Escrever uma regra em #regras"
    />
  );
}
