import {
useEffect,
useMemo,
useRef,
useState,
type FormEvent,
type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
Bell,
ChevronDown,
CirclePlus,
Compass,
Crown,
Gift,
Hash,
Headphones,
HelpCircle,
Inbox,
Mic,
MicOff,
Pin,
Plus,
Reply,
Search,
Settings,
Smile,
SmilePlus,
Sparkles,
Sticker,
Tag,
Trash2,
UserMinus,
UserPlus,
Users,
X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { BotTag, DistribuidorTag, FieldError, SubdonoTag, tagEmojiForId } from "./components";
import { VoiceChannelList } from "./voice";
import type { CommunityChannel, CommunityMessage } from "./lib";
import logoUrl from "./assets/logo-social-prime-br.jpg";

const FIELDS = actionFields<typeof Actions>();

// Discord-accurate palette (structure identical to a Discord server,
// branding is SOCIAL PRIME BR only)
const C = {
  rail: "#101024",
  sidebar: "#232348",
  sidebarDark: "#14142e",
  chat: "#15152f",
  input: "#2c2c55",
  hover: "#2c2c55",
  active: "#3a3a68",
  text: "#e9e9f6",
  bright: "#ffffff",
  dim: "#b3b3d1",
  muted: "#8a8ab0",
  accent: "#5865f2",
  accentBg: "rgba(88,101,242,0.16)",
  green: "#23a559",
  mentionBg: "rgba(88,101,242,0.32)",
  mentionText: "#c9cdfb",
};

type ChannelMeta = {
  id: CommunityChannel;
  label: string;
  topic: string;
  emptyHint: string;
};

const CHANNELS: ChannelMeta[] = [
  { id: "boas-vindas", label: "boas-vindas", topic: "Boas-vindas aos novos membros da SOCIAL PRIME BR 👋", emptyHint: "Dê as boas-vindas aos novos clientes aqui." },
  { id: "regras", label: "regras", topic: "Regras da comunidade — leia antes de participar.", emptyHint: "Publique as regras da comunidade aqui." },
  { id: "avisos", label: "avisos", topic: "Comunicados oficiais da SOCIAL PRIME BR para todos.", emptyHint: "Nenhum aviso ainda. Publique o primeiro aviso." },
  { id: "novidades", label: "novidades", topic: "Lançamentos, novidades e atualizações do catálogo.", emptyHint: "Nenhuma novidade ainda. Publique a primeira." },
  { id: "suporte", label: "suporte", topic: "Suporte e atendimento — dúvidas, aparelhos e acesso.", emptyHint: "Nenhuma mensagem de suporte ainda." },
  { id: "pagamentos", label: "pagamentos", topic: "Pix, planos, valores e informações de pagamento.", emptyHint: "Nenhuma informação de pagamento ainda." },
  { id: "geral", label: "conversa-geral", topic: "Bate-papo geral da comunidade SOCIAL PRIME BR.", emptyHint: "Nenhuma conversa ainda. Comece por aqui." },
];

const CHANNEL_META: Record<CommunityChannel, ChannelMeta> = Object.fromEntries(
  CHANNELS.map((c) => [c.id, c]),
) as Record<CommunityChannel, ChannelMeta>;

function channelMeta(id: CommunityChannel): ChannelMeta {
  return CHANNEL_META[id];
}

const CATEGORIES: { label: string; channels: CommunityChannel[] }[] = [
  { label: "Boas-vindas", channels: ["boas-vindas", "regras"] },
  { label: "Informações", channels: ["avisos", "novidades"] },
  { label: "Atendimento", channels: ["suporte", "pagamentos"] },
  { label: "Comunidade", channels: ["geral"] },
];

const REACTION_EMOJIS = ["👍", "❤️", "🔥", "👏", "🎉", "👑", "😂", "💯", "😮", "🙏"];
const PICKER_EMOJIS = ["😀","😂","😍","🔥","👍","❤️","👏","🎉","👑","💯","😮","🙏","🚀","⭐","💙","🍿","📺","🎬","⚽","🎮"];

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
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

// Render body with @mentions and #channels highlighted like Discord
function renderBody(body: string, onChannelClick: (c: CommunityChannel) => void): ReactNode {
  const parts = body.split(/(@everyone|@[\wÀ-ÿ]+(?:\s[\wÀ-ÿ]+)?|#[\wÀ-ÿ-]+)/g);
  return parts.map((part, i) => {
    if (part === "@everyone") {
      return <span key={i} className="cursor-pointer rounded-[3px] px-[2px] font-medium" style={{ background: "rgba(240,178,50,0.22)", color: "#f0b232" }}>@everyone</span>;
    }
    if (part.startsWith("@")) {
      return <span key={i} className="cursor-pointer rounded-[3px] px-[2px] font-medium hover:underline" style={{ background: C.mentionBg, color: C.mentionText }}>{part}</span>;
    }
    if (part.startsWith("#")) {
      const slug = part.slice(1).toLowerCase();
      const found = CHANNELS.find((c) => c.label === slug || c.id === slug);
      return (
        <span key={i} onClick={() => found && onChannelClick(found.id)} className="cursor-pointer rounded-[3px] px-[2px] font-medium hover:underline" style={{ background: C.mentionBg, color: C.mentionText }}>
          {part}
        </span>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------
function useClients(token: string) {
  return useQuery({
    queryKey: ["clients", token, "todos"],
    queryFn: () => api.listClients({ token, search: "", status: "todos", sort: "nome" }),
  });
}

// Owner tag — gold highlight badge shown in ONE place only, by Valter's
// request: next to his name in the bottom user panel of the sidebar.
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

function MemberRow({ name, status, isLogo, isBot, isSubdono, isDistribuidor, color, subtitle, onSelect }: { name: string; status: "online" | "idle" | "dnd" | "offline"; isLogo?: boolean; isBot?: boolean; isSubdono?: boolean; isDistribuidor?: boolean; color?: string; subtitle?: string; onSelect?: (name: string) => void }) {
  const dot = status === "online" ? C.green : status === "idle" ? "#f0b232" : status === "dnd" ? "#f23f43" : "#8a8ab0";
  return (
    <button type="button" onClick={() => onSelect?.(name)} aria-label={`Mencionar ${name} na mensagem`} className="group flex w-full cursor-pointer items-center gap-3 rounded-[4px] px-2 py-[5px] text-left hover:bg-[#2c2c55]">
      <div className="relative shrink-0">
        {isLogo ? (
          <img src={logoUrl} alt="" className="h-8 w-8 rounded-full object-cover" />
        ) : (
          <span className="grid h-8 w-8 place-items-center rounded-full bg-[#3a3a68] text-[11px] font-bold text-white">{initials(name)}</span>
        )}
        <span className="absolute -right-0.5 -bottom-0.5 h-[14px] w-[14px] rounded-full border-[3px]" style={{ background: dot, borderColor: C.sidebar }} />
      </div>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="flex flex-wrap items-center gap-1.5 text-[15px] font-medium" style={{ color: color ?? C.text }}>
          <span className="truncate">{name}</span>
          {isBot && <BotTag />}
          {isSubdono && <SubdonoTag />}
          {isDistribuidor && <DistribuidorTag />}
        </p>
        {subtitle && <p className="truncate text-xs" style={{ color: C.muted }}>{subtitle}</p>}
      </div>
    </button>
  );
}

function useCommunityTags(token: string) {
  return useQuery({
    queryKey: ["communityTags", token],
    queryFn: () => api.getCommunityTags({ token }),
  });
}

function MembersPanel({ token, onSelectMember }: { token: string; onSelectMember?: (name: string) => void }) {
  const clients = useClients(token);
  const tagsQuery = useCommunityTags(token);
  const staffIds = new Set(
    (tagsQuery.data?.clients ?? []).filter((c) => c.staff).map((c) => c.id),
  );
  const subdonoIds = new Set(
    (tagsQuery.data?.clients ?? []).filter((c) => c.subdono).map((c) => c.id),
  );
  const distribuidorIds = new Set(
    (tagsQuery.data?.clients ?? []).filter((c) => c.distribuidor).map((c) => c.id),
  );
  const list = clients.data?.clients ?? [];
  const subdono = list.filter((c) => subdonoIds.has(c.id));
  const distribuidor = list.filter((c) => distribuidorIds.has(c.id) && !subdonoIds.has(c.id));
  const staff = list.filter((c) => staffIds.has(c.id) && !subdonoIds.has(c.id) && !distribuidorIds.has(c.id));
  const online = list.filter((c) => !staffIds.has(c.id) && !subdonoIds.has(c.id) && !distribuidorIds.has(c.id) && c.status !== "atrasado");
  const offline = list.filter((c) => !staffIds.has(c.id) && !subdonoIds.has(c.id) && !distribuidorIds.has(c.id) && c.status === "atrasado");
  const memberSubtitle = (c: (typeof list)[number]) =>
    `${c.planName || "Assinatura"} · ${c.tagStatus === "liberada" ? "✅ Tag liberada" : "⏳ Aguardando pagamento"}`;
  return (
    <div className="min-h-0 flex-1 vscroll overflow-y-auto px-2 pt-5 pb-4" style={{ background: C.sidebar }}>
      <p className="px-2 pt-1 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>👑 Administrador — 1</p>
      <MemberRow name="Valter" status="online" isLogo color="#f0b232" subtitle="SOCIAL PRIME BR 👑" onSelect={onSelectMember} />
      <p className="px-2 pt-4 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>🤖 Bot — 1</p>
      <MemberRow name="SOCIAL PRIME BR" status="online" isLogo isBot color={C.accent} subtitle="Assistente do painel" onSelect={onSelectMember} />
      {subdono.length > 0 && (
        <>
          <p className="px-2 pt-4 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: "#c084fc" }}>💎 Subdono — {subdono.length}</p>
          {subdono.map((c) => <MemberRow key={c.id} name={c.name} status="online" isSubdono color="#c084fc" subtitle={`💎 Subdono · ${memberSubtitle(c)}`} onSelect={onSelectMember} />)}
        </>
      )}
      {distribuidor.length > 0 && (
        <>
          <p className="px-2 pt-4 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: "#2dd4bf" }}>📦 Distribuidor — {distribuidor.length}</p>
          {distribuidor.map((c) => <MemberRow key={c.id} name={c.name} status="online" isDistribuidor color="#2dd4bf" subtitle={`📦 Distribuidor · ${memberSubtitle(c)}`} onSelect={onSelectMember} />)}
        </>
      )}
      {staff.length > 0 && (
        <>
          <p className="px-2 pt-4 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>⭐ Equipe — {staff.length}</p>
          {staff.map((c) => <MemberRow key={c.id} name={c.name} status="online" subtitle={memberSubtitle(c)} onSelect={onSelectMember} />)}
        </>
      )}
      <p className="px-2 pt-4 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>✅ Online — {online.length}</p>
      {online.length === 0 && <p className="px-2 text-[13px]" style={{ color: C.muted }}>Nenhum cliente online.</p>}
      {online.map((c) => <MemberRow key={c.id} name={c.name} status="online" subtitle={memberSubtitle(c)} onSelect={onSelectMember} />)}
      {offline.length > 0 && (
        <>
          <p className="px-2 pt-4 pb-1 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>⚠️ Offline — {offline.length}</p>
          {offline.map((c) => <div key={c.id} className="opacity-40"><MemberRow name={c.name} status="offline" subtitle={memberSubtitle(c)} onSelect={onSelectMember} /></div>)}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Message row with grouping, hover toolbar, reactions
// ---------------------------------------------------------------------------
function MessageGroup({
  messages,
  isFirstGroup,
  onDelete,
  onToggleReaction,
  onReply,
  onChannelClick,
  deleting,
}: {
  messages: CommunityMessage[];
  isFirstGroup: boolean;
  onDelete: (id: number) => void;
  onToggleReaction: (msgId: number, emoji: string, remove: boolean) => void;
  onReply: (m: CommunityMessage) => void;
  onChannelClick: (c: CommunityChannel) => void;
  deleting: boolean;
}) {
  const [pickerFor, setPickerFor] = useState<number | null>(null);
  const [reacted, setReacted] = useState<Set<string>>(new Set());
  const first = messages[0];
  if (!first) return null;

  const toggleLocal = (msgId: number, emoji: string) => {
    const key = `${msgId}:${emoji}`;
    const has = reacted.has(key);
    setReacted((prev) => { const n = new Set(prev); if (has) n.delete(key); else n.add(key); return n; });
    onToggleReaction(msgId, emoji, has);
    setPickerFor(null);
  };

  return (
    <div className={`relative ${isFirstGroup ? "" : "mt-[17px]"}`}>
      {messages.map((message, idx) => {
        const isHead = idx === 0;
        return (
          <div key={message.id} className="group relative pr-4 hover:bg-[#2e3035]" style={{ marginTop: isHead ? 0 : 2 }}>
            {/* hover toolbar — Discord style, floating top-right */}
            <div className="absolute -top-4 right-4 z-20 hidden items-center rounded-[4px] border border-[#2a2a52] bg-[#15152f] shadow-[0_2px_8px_rgba(0,0,0,0.3)] group-hover:flex">
              <button type="button" aria-label="Adicionar reação" onClick={() => setPickerFor(pickerFor === message.id ? null : message.id)} className="grid h-8 w-8 place-items-center rounded-l-[4px] text-[#b3b3d1] hover:bg-[#2c2c55] hover:text-white"><SmilePlus className="h-5 w-5" /></button>
              <button type="button" aria-label="Responder" onClick={() => onReply(message)} className="grid h-8 w-8 place-items-center text-[#b3b3d1] hover:bg-[#2c2c55] hover:text-white"><Reply className="h-5 w-5" /></button>
              <button type="button" aria-label="Apagar mensagem" onClick={() => onDelete(message.id)} disabled={deleting} className="grid h-8 w-8 place-items-center rounded-r-[4px] text-[#b3b3d1] hover:bg-[#2c2c55] hover:text-[#ff6b7a]"><Trash2 className="h-[18px] w-[18px]" /></button>
            </div>
            {pickerFor === message.id && (
              <div className="absolute -top-12 right-4 z-30 flex gap-0.5 rounded-[8px] border border-black/30 bg-[#232348] p-1.5 shadow-xl">
                {REACTION_EMOJIS.map((e) => (
                  <button key={e} type="button" onClick={() => toggleLocal(message.id, e)} className="grid h-8 w-8 place-items-center rounded-[6px] text-lg hover:bg-[#2c2c55]" aria-label={`Reagir com ${e}`}>{e}</button>
                ))}
                <button type="button" onClick={() => setPickerFor(null)} className="ml-1 grid h-8 w-8 place-items-center rounded-[6px] text-[#b3b3d1] hover:bg-[#2c2c55]" aria-label="Fechar reações"><X className="h-4 w-4" /></button>
              </div>
            )}
            <div className="flex gap-4 px-4" style={{ paddingTop: isHead ? 2 : 0, paddingBottom: 2 }}>
              {isHead ? (
                <img src={logoUrl} alt="" className="mt-[2px] h-10 w-10 shrink-0 cursor-pointer rounded-full object-cover hover:shadow-lg" />
              ) : (
                <span className="w-10 shrink-0 pt-[3px] text-right text-[10px] leading-[22px] font-medium opacity-0 select-none group-hover:opacity-100" style={{ color: C.muted }}>{fmtTimeOnly(message.createdAt)}</span>
              )}
              <div className="min-w-0 flex-1">
                {isHead && (
                  <div className="flex flex-wrap items-center gap-2 leading-[22px]">
                    <span className="cursor-pointer text-[16px] font-medium hover:underline" style={{ color: C.accent }}>{message.author}</span>
                    {message.author === "SOCIAL PRIME BR" ? (
                      <BotTag />
                    ) : (
                      <span className="inline-flex translate-y-[-1px] items-center gap-1 rounded-[4px] px-[5px] py-px text-[11px] font-semibold text-white" style={{ background: C.accent }}><Crown className="h-3 w-3" /> APP</span>
                    )}
                    <span className="text-xs font-medium" style={{ color: C.muted }}>{fmtMsgTime(message.createdAt)}</span>
                  </div>
                )}
                <p className="text-[15px] leading-[22px] font-normal break-words whitespace-pre-wrap" style={{ color: C.text }}>{renderBody(message.body, onChannelClick)}</p>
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

// ---------------------------------------------------------------------------
// Configurações da Comunidade — Tags
// Discord-style server settings screen: every tag of the server (DONO, BOT,
// Subdono, Distribuidor, Equipe, Em dia, Vence em breve, Atrasados) with
// who has it. Subdono, Distribuidor and Equipe are managed by hand
// (add/remove clients); the rest are automatic.
// ---------------------------------------------------------------------------
function TagChip({ label, color, tagId }: { label: string; color: string; tagId?: string }) {
  const emoji = tagId ? tagEmojiForId(tagId) : "";
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-[11px] font-bold tracking-[0.04em] uppercase"
      style={{ color, borderColor: color, background: `${color}22` }}
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
      {emoji ? <span aria-hidden>{emoji}</span> : null}
      {label}
    </span>
  );
}

function CommunitySettings({ token, onClose }: { token: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const tagsQuery = useCommunityTags(token);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const setStaff = useMutation({
    mutationFn: async (v: { clientId: number; staff: boolean }) =>
      await api.setClientStaff({ token, clientId: v.clientId, staff: v.staff }),
    onSuccess: (data) => {
      queryClient.setQueryData(["communityTags", token], data);
      setError(null);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível salvar a tag."),
  });

  const setSubdono = useMutation({
    mutationFn: async (v: { clientId: number; subdono: boolean }) =>
      await api.setClientSubdono({ token, clientId: v.clientId, subdono: v.subdono }),
    onSuccess: (data) => {
      queryClient.setQueryData(["communityTags", token], data);
      setError(null);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível salvar a tag."),
  });

  const setDistribuidor = useMutation({
    mutationFn: async (v: { clientId: number; distribuidor: boolean }) =>
      await api.setClientDistribuidor({ token, clientId: v.clientId, distribuidor: v.distribuidor }),
    onSuccess: (data) => {
      queryClient.setQueryData(["communityTags", token], data);
      setError(null);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível salvar a tag."),
  });

  const data = tagsQuery.data;
  const statusLabel = (s: string) =>
    s === "em_dia" ? "✅ Em dia" : s === "proximo" ? "⏰ Vence em breve" : "⚠️ Atrasado";
  // Candidates + handlers per managed tag (Equipe / Subdono / Distribuidor)
  const candidatesFor = (tagId: string) =>
    (data?.clients ?? []).filter((c) =>
      tagId === "subdono" ? !c.subdono : tagId === "distribuidor" ? !c.distribuidor : !c.staff,
    );
  const managedPending = setStaff.isPending || setSubdono.isPending || setDistribuidor.isPending;
  const removeManaged = (tagId: string, clientId: number) => {
    if (tagId === "subdono") setSubdono.mutate({ clientId, subdono: false });
    else if (tagId === "distribuidor") setDistribuidor.mutate({ clientId, distribuidor: false });
    else setStaff.mutate({ clientId, staff: false });
  };
  const addManaged = (tagId: string, clientId: number) => {
    if (tagId === "subdono") setSubdono.mutate({ clientId, subdono: true });
    else if (tagId === "distribuidor") setDistribuidor.mutate({ clientId, distribuidor: true });
    else setStaff.mutate({ clientId, staff: true });
  };

  return (
    <div className="absolute inset-0 z-[70] flex" style={{ background: C.chat }} role="dialog" aria-label="Configurações da Comunidade">
      {/* Settings nav — Discord style */}
      <div className="hidden w-[218px] shrink-0 flex-col items-end px-4 pt-14 md:flex" style={{ background: C.sidebar }}>
        <div className="w-[172px]">
          <p className="px-2 pb-1.5 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
            Configurações da Comunidade
          </p>
          <p className="flex items-center gap-2 rounded-[4px] px-2 py-[5px] text-[15px] font-medium text-white" style={{ background: C.active }} aria-current="page">
            <Tag className="h-4.5 w-4.5" style={{ color: C.dim }} aria-hidden /> Tags
          </p>
          <p className="px-2 pt-3 text-xs leading-relaxed" style={{ color: C.muted }}>
            As tags mostram quem é quem no servidor. As tags Subdono, Distribuidor e Equipe você coloca à mão; as outras o painel atualiza sozinho.
          </p>
        </div>
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1 vscroll overflow-y-auto" style={{ background: C.chat }}>
        <div className="mx-auto max-w-[720px] px-4 pt-6 pb-10 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-xl font-bold text-white">
                <Tag className="h-5.5 w-5.5 shrink-0" style={{ color: C.accent }} aria-hidden /> Tags da Comunidade
              </h2>
              <p className="mt-1 text-sm" style={{ color: C.dim }}>
                Veja quem tem cada tag no Clube SOCIAL PRIME e gerencie as tags <strong className="text-white">Subdono</strong>, <strong className="text-white">Distribuidor</strong> e <strong className="text-white">Equipe</strong> — as tags de status (Em dia, Vence em breve, Atrasados) seguem o vencimento de cada cliente automaticamente, e a tag do perfil nasce como <strong className="text-white">Aguardando pagamento</strong> no cadastro e só vira <strong className="text-white">Tag liberada</strong> quando o pagamento é confirmado.
              </p>
              <p className="mt-2 text-[11px] font-bold tracking-[0.02em] uppercase md:hidden" style={{ color: C.muted }}>
                Configurações da Comunidade
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar configurações da comunidade"
              className="flex shrink-0 flex-col items-center gap-1 text-[#b3b3d1] hover:text-white"
            >
              <span className="grid h-9 w-9 place-items-center rounded-full border border-[#4e5058] hover:bg-[#2c2c55]">
                <X className="h-5 w-5" aria-hidden />
              </span>
              <span className="text-[10px] font-bold tracking-wide">ESC</span>
            </button>
          </div>

          <FieldError message={error} />

          {tagsQuery.isPending ? (
            <div className="grid gap-3 pt-5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="animate-pulse rounded-[8px] p-4" style={{ background: C.sidebar }}>
                  <div className="h-5 w-28 rounded bg-[#2e2e5c]" />
                  <div className="mt-3 h-4 w-2/3 rounded bg-[#2c2c55]" />
                </div>
              ))}
            </div>
          ) : tagsQuery.isError || !data ? (
            <div className="py-14 text-center">
              <p className="text-sm" style={{ color: C.dim }}>Não foi possível carregar as tags.</p>
              <button type="button" onClick={() => void tagsQuery.refetch()} className="mt-3 rounded bg-[#5865f2] px-4 py-2 text-sm font-medium text-white hover:bg-[#4752c4]">
                Tentar novamente
              </button>
            </div>
          ) : (
            <div className="grid gap-3 pt-5">
              {data.tags.map((tag) => (
                <section key={tag.id} className="rounded-[8px] p-4" style={{ background: C.sidebar }} aria-label={`Tag ${tag.label}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <TagChip label={tag.label} color={tag.color} tagId={tag.id} />
                    <span className="text-[13px] font-medium" style={{ color: C.dim }}>
                      {tag.members.length} {tag.members.length === 1 ? "membro" : "membros"}
                    </span>
                    <span
                      className="ml-auto rounded-full px-2 py-[2px] text-[11px] font-semibold"
                      style={tag.managed
                        ? { background: "rgba(88,101,242,0.16)", color: C.accent }
                        : { background: "#2c2c55", color: C.dim }}
                    >
                      {tag.managed ? "Você gerencia" : "Automática"}
                    </span>
                  </div>
                  <p className="mt-2 text-[13px] leading-relaxed" style={{ color: C.dim }}>{tag.description}</p>

                  {tag.members.length === 0 ? (
                    <p className="mt-3 text-[13px]" style={{ color: C.muted }}>
                      {tag.managed ? `Ninguém com a tag ${tag.label} ainda — adicione um cliente aqui embaixo.` : "Ninguém com esta tag no momento."}
                    </p>
                  ) : (
                    <ul className="mt-3 grid gap-1">
                      {tag.members.map((m) => (
                        <li key={`${tag.id}-${m.kind}-${m.clientId ?? m.name}`} className="flex items-center gap-3 rounded-[4px] px-2 py-[5px] hover:bg-[#2c2c55]">
                          {m.kind === "cliente" ? (
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#3a3a68] text-[11px] font-bold text-white">{initials(m.name)}</span>
                          ) : (
                            <img src={logoUrl} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                          )}
                          <span className="min-w-0 flex-1 leading-tight">
                            <span className="flex flex-wrap items-center gap-1.5 text-[15px] font-medium" style={{ color: m.kind === "dono" ? "#f0b232" : m.kind === "bot" ? C.accent : tag.id === "subdono" ? "#c084fc" : tag.id === "distribuidor" ? "#2dd4bf" : C.text }}>
                              <span className="truncate">{m.name}</span>
                              {m.kind === "bot" && <BotTag />}
                              {tag.id === "subdono" && m.kind === "cliente" && <SubdonoTag />}
                              {tag.id === "distribuidor" && m.kind === "cliente" && <DistribuidorTag />}
                            </span>
                            <span className="block truncate text-xs" style={{ color: C.muted }}>{m.subtitle}</span>
                          </span>
                          {tag.managed && m.clientId !== null && (
                            <button
                              type="button"
                              onClick={() => removeManaged(tag.id, m.clientId as number)}
                              disabled={managedPending}
                              aria-label={`Remover ${m.name} da tag ${tag.label}`}
                              className="flex shrink-0 items-center gap-1.5 rounded-[4px] px-2.5 py-1.5 text-[13px] font-medium text-[#ff6b7a] hover:bg-[#f23f43] hover:text-white disabled:opacity-50"
                            >
                              <UserMinus className="h-4 w-4" aria-hidden /> Remover
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {tag.managed && (() => {
                    const candidates = candidatesFor(tag.id);
                    return (
                    <div className="mt-3 border-t border-[#2e2e5c] pt-3">
                      <p className="text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
                        Adicionar à tag {tag.label}
                      </p>
                      {candidates.length === 0 ? (
                        <p className="mt-2 text-[13px]" style={{ color: C.muted }}>
                          {data.clients.length === 0
                            ? "Nenhum cliente cadastrado ainda. Cadastre clientes na aba Clientes e eles aparecem aqui."
                            : `Todos os clientes já estão com a tag ${tag.label}.`}
                        </p>
                      ) : (
                        <ul className="mt-2 grid gap-1">
                          {candidates.map((c) => (
                            <li key={c.id} className="flex items-center gap-3 rounded-[4px] px-2 py-[5px] hover:bg-[#2c2c55]">
                              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#3a3a68] text-[11px] font-bold text-white">{initials(c.name)}</span>
                              <span className="min-w-0 flex-1 leading-tight">
                                <span className="block truncate text-[15px] font-medium" style={{ color: C.text }}>{c.name}</span>
                                <span className="block truncate text-xs" style={{ color: C.muted }}>
                                  {(c.planName || "Assinatura")} • {statusLabel(c.status)}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => addManaged(tag.id, c.id)}
                                disabled={managedPending}
                                aria-label={`Adicionar ${c.name} à tag ${tag.label}`}
                                className="flex shrink-0 items-center gap-1.5 rounded-[4px] bg-[#5865f2] px-2.5 py-1.5 text-[13px] font-medium text-white hover:bg-[#4752c4] disabled:opacity-50"
                              >
                                <UserPlus className="h-4 w-4" aria-hidden /> Adicionar
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    );
                  })()}
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
export function CommunityPage({ token, hideServerRail }: { token: string; hideServerRail?: boolean }) {
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState<CommunityChannel>("avisos");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Members start open only on wide screens, where the panel is a static
  // sidebar (xl+). On phones/tablets it must start CLOSED: as an overlay it
  // would cover the chat and swallow every tap underneath it.
  const [showMembers, setShowMembers] = useState<boolean>(
    () => typeof window !== "undefined" && window.innerWidth >= 1280,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [showBanner, setShowBanner] = useState(true);
  const [micOff, setMicOff] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [showChannelsMobile, setShowChannelsMobile] = useState(false);
  const [search, setSearch] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [replyTo, setReplyTo] = useState<CommunityMessage | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [channelQuery, setChannelQuery] = useState<string | null>(null);
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const meta = channelMeta(channel);
  const clientsQuery = useClients(token);
  const clientNames = useMemo(() => (clientsQuery.data?.clients ?? []).map((c) => c.name), [clientsQuery.data]);

  const messagesQuery = useQuery({
    queryKey: ["community", token, channel],
    queryFn: () => api.listCommunityMessages({ token, channel }),
    refetchInterval: 12000,
  });
  const allMessages = messagesQuery.data?.messages ?? [];
  const messages = useMemo(() => {
    if (!search.trim()) return allMessages;
    const q = search.toLowerCase();
    return allMessages.filter((m) => m.body.toLowerCase().includes(q) || m.author.toLowerCase().includes(q));
  }, [allMessages, search]);

  // Group consecutive messages by same author within 7 min + date dividers
  const grouped = useMemo(() => {
    const result: { dateKey: string; dateIso: string; groups: CommunityMessage[][] }[] = [];
    let currentDate = "";
    let currentGroups: CommunityMessage[][] = [];
    let lastMsg: CommunityMessage | null = null;
    let lastGroup: CommunityMessage[] | null = null;
    for (const m of messages) {
      const dk = fmtDateDivider(m.createdAt);
      if (dk !== currentDate) {
        if (currentGroups.length) result.push({ dateKey: currentDate, dateIso: lastMsg?.createdAt ?? m.createdAt, groups: currentGroups });
        currentDate = dk; currentGroups = []; lastGroup = null; lastMsg = null;
      }
      const within = lastMsg && m.author === lastMsg.author && (new Date(m.createdAt).getTime() - new Date(lastMsg.createdAt).getTime() < 7 * 60 * 1000);
      if (within && lastGroup) lastGroup.push(m);
      else { lastGroup = [m]; currentGroups.push(lastGroup); }
      lastMsg = m;
    }
    if (currentGroups.length) result.push({ dateKey: currentDate, dateIso: lastMsg?.createdAt ?? "", groups: currentGroups });
    return result;
  }, [messages]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, channel]);

  // Short in-page feedback so every tap visibly does something.
  const notify = (msg: string) => setNotice(msg);
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2800);
    return () => window.clearTimeout(t);
  }, [notice]);

  // Tapping a member mentions them in the composer (and closes the
  // members overlay on small screens so the composer is reachable).
  const mentionMember = (name: string) => {
    setDraft((d) => `${d}${d && !d.endsWith(" ") ? " " : ""}@${name} `);
    if (typeof window !== "undefined" && window.innerWidth < 1280) setShowMembers(false);
    textareaRef.current?.focus();
  };

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["community", token, channel] });

  const post = useMutation({
    mutationFn: async (body: string) => await api.postCommunityMessage({ token, channel, body }),
    onSuccess: (res) => {
      invalidate(); textareaRef.current?.focus();
      // Anti-spam block: the message was NEVER published. Keep the draft
      // so it can be edited, and say exactly why it was blocked (the
      // bot's warning itself shows in the channel).
      if (res.blocked) {
        setError(`🛡️ ${res.blockReason ?? "Mensagem bloqueada pelo anti-spam da SOCIAL PRIME BR — ela não foi publicada."}`);
        notify("🛡️ Anti-spam: mensagem bloqueada — ela não foi publicada neste canal.");
        return;
      }
      setDraft(""); setReplyTo(null); setError(null);
      // The SOCIAL PRIME BR bot may have answered/moderated the message
      // automatically — say so, the bot message itself shows in the channel.
      if (res.botMessages.length > 0) {
        notify(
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
    mutationFn: async (v: { messageId: number; emoji: string; remove: boolean }) => await api.toggleCommunityReaction({ token, messageId: v.messageId, emoji: v.emoji, remove: v.remove }),
    onSuccess: invalidate,
  });

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body) { setError("Escreva a mensagem antes de enviar."); return; }
    const finalBody = replyTo ? `> Respondendo a @${replyTo.author}: “${replyTo.body.slice(0, 90)}${replyTo.body.length > 90 ? "…" : ""}”\n${body}` : body;
    post.mutate(finalBody);
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    const caret = textareaRef.current?.selectionStart ?? value.length;
    const before = value.slice(0, caret);
    const atMatch = before.match(/@([\wÀ-ÿ ]*)$/);
    const hashMatch = before.match(/#([\wÀ-ÿ-]*)$/);
    // Only show mention if @ is at start or after space and query short
    if (atMatch && (before.length === (atMatch[0]?.length ?? 0) || before[before.length - (atMatch[0]?.length ?? 0) - 1] === " " || before.includes("\n"))) {
      setMentionQuery(atMatch[1] ?? ""); setChannelQuery(null);
    } else if (hashMatch && value.length < 200) {
      // channel autocomplete only when # token looks like channel search
      const q = hashMatch[1] ?? "";
      if (q.length <= 20 && !q.includes(" ")) { setChannelQuery(q); setMentionQuery(null); } else { setMentionQuery(null); setChannelQuery(null); }
    } else { setMentionQuery(null); setChannelQuery(null); }
  };

  const mentionCandidates = useMemo(() => {
    const base = ["everyone", "Valter", "SOCIAL PRIME BR", ...clientNames];
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return base.filter((n) => n.toLowerCase().includes(q)).slice(0, 8);
  }, [mentionQuery, clientNames]);

  const channelCandidates = useMemo(() => {
    if (channelQuery === null) return [];
    const q = channelQuery.toLowerCase();
    return CHANNELS.filter((c) => c.label.includes(q) || c.id.includes(q)).slice(0, 6);
  }, [channelQuery]);

  const insertMention = (name: string) => {
    setDraft((prev) => prev.replace(/@([\wÀ-ÿ ]*)$/, `@${name} `));
    setMentionQuery(null); textareaRef.current?.focus();
  };
  const insertChannelMention = (c: ChannelMeta) => {
    setDraft((prev) => prev.replace(/#([\wÀ-ÿ-]*)$/, `#${c.label} `));
    setChannelQuery(null); textareaRef.current?.focus();
  };

  const selectChannel = (c: CommunityChannel) => { setChannel(c); setShowChannelsMobile(false); setReplyTo(null); setSearch(""); };

  const toggleCat = (label: string) => setCollapsedCats((prev) => { const n = new Set(prev); if (n.has(label)) n.delete(label); else n.add(label); return n; });

  // Channel sidebar content (reused desktop + mobile drawer)
  const channelSidebar = (
    <div className="flex h-full flex-col rounded-tl-[24px]" style={{ background: C.sidebar }}>
      {/* Server header — Discord: 48px, shadow. The settings gear lives
          HERE, at the top next to the server name (Valter's request): the
          old access sat in the bottom user panel, hidden behind the phone's
          bottom bar, so he could never reach the settings/tags. */}
      <div className="flex h-12 shrink-0 items-center shadow-[0_1px_0_rgba(0,0,0,0.25)]">
        <button type="button" onClick={() => setShowBanner((v) => !v)} aria-expanded={showBanner} className="flex h-full min-w-0 flex-1 items-center justify-between pl-4 transition hover:bg-[#2c2c55]" aria-label="Menu do servidor Clube SOCIAL PRIME">
          <span className="flex min-w-0 items-center gap-2">
            <img src={logoUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
            <span className="truncate text-[15px] font-bold text-white">Clube SOCIAL PRIME</span>
          </span>
          <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${showBanner ? "" : "-rotate-90"}`} style={{ color: C.dim }} />
        </button>
        <button
          type="button"
          onClick={() => { setShowSettings(true); setShowChannelsMobile(false); }}
          aria-label="Configurações da comunidade — tags"
          title="Configurações da comunidade — tags"
          className="mr-2 ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#5865f2] text-white shadow-[0_2px_8px_rgba(88,101,242,0.5)] transition hover:bg-[#4752c4]"
        >
          <Settings className="h-5 w-5" aria-hidden />
        </button>
      </div>
      {/* Server banner strip */}
      {showBanner && (
      <div className="mx-3 mt-3 shrink-0 overflow-hidden rounded-[8px] bg-gradient-to-r from-[#0b2a4a] to-[#0057c9] px-3 py-2.5">
        <p className="flex items-center gap-1.5 text-[13px] font-bold text-white"><Sparkles className="h-4 w-4 text-[#7cc7ff]" /> Servidor Oficial</p>
        <p className="mt-0.5 text-xs text-[#bfe6ff]">Avisos • Novidades • Suporte</p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/30"><div className="h-full w-[72%] rounded-full bg-white/90" /></div>
        <p className="mt-1 text-[11px] text-[#bfe6ff]">Nível 2 • Comunidade ativa</p>
      </div>
      )}
      {/* Channels scroll */}
      <div className="min-h-0 flex-1 vscroll overflow-y-auto px-2 pt-4 pb-2">
        {/* Event / browse row like Discord */}
        <div className="mb-2 grid gap-[2px] border-b border-[#2e2e5c] pb-3">
          {[{ label: "Eventos", icon: Sparkles }, { label: "Procurar canais", icon: Compass }, { label: "Configurações", icon: Settings }].map((row) => (
            <button key={row.label} type="button" onClick={() => row.label === "Eventos" ? notify("Nenhum evento agendado por enquanto.") : row.label === "Configurações" ? (setShowSettings(true), setShowChannelsMobile(false)) : setCollapsedCats(new Set())} className="flex items-center gap-2 rounded-[4px] px-2 py-[5px] text-[15px] font-medium hover:bg-[#2c2c55]" style={{ color: C.dim }}>
              <row.icon className="h-5 w-5" style={{ color: C.muted }} /> {row.label}
            </button>
          ))}
        </div>
        {CATEGORIES.map((cat) => {
          const collapsed = collapsedCats.has(cat.label);
          return (
            <div key={cat.label} className="pt-4 first:pt-1">
              <div className="group flex items-center pr-1">
                <button type="button" onClick={() => toggleCat(cat.label)} className="flex flex-1 items-center gap-1 text-[15px] font-medium hover:text-[#e9e9f6]" style={{ color: C.dim }} aria-expanded={!collapsed}>
                  {cat.label} <ChevronDown className={`h-4 w-4 transition-transform ${collapsed ? "-rotate-90" : ""}`} />
                </button>
                <button type="button" onClick={() => notify("Os canais são fixos do servidor — em breve dá para criar novos.")} aria-label={`Adicionar canal em ${cat.label}`} className="grid h-5 w-5 place-items-center rounded text-[#b3b3d1] hover:text-white"><Plus className="h-4 w-4" /></button>
              </div>
              {!collapsed && (
                <nav className="mt-1 grid gap-[2px]" aria-label={`Canais de ${cat.label}`}>
                  {cat.channels.map((id) => {
                    const c = channelMeta(id); const active = id === channel;
                    return (
                      <button key={id} type="button" onClick={() => selectChannel(id)} aria-current={active ? "true" : undefined} className="group flex items-center gap-2 rounded-[10px] px-2.5 py-[7px] text-left transition hover:bg-[#2c2c55]" style={{ background: active ? C.active : undefined, color: active ? "#fff" : C.dim }}>
                        <Hash className="h-6 w-6 shrink-0" style={{ color: active ? C.dim : C.muted }} />
                        <span className={`flex-1 truncate text-[16px] ${active ? "font-semibold" : "font-normal"}`}>{c.label}</span>
                        {active && <span className="flex gap-1 opacity-70"><Plus className="h-4 w-4" /><Settings className="h-4 w-4" /></span>}
                      </button>
                    );
                  })}
                </nav>
              )}
            </div>
          );
        })}
        {/* Voice channels — live rooms with SOCIAL PRIME BR moderation */}
        <VoiceChannelList token={token} />
      </div>
      {/* User panel — floating pill bar like the reference image (avatar,
          name + DONO tag, "Disponível"). Lifted on phones
          (.user-panel-lift): the shell's floating bottom bar used to cover
          Valter's name, the DONO tag, the status and the gear, so nothing
          here could be tapped. */}
      <div className="user-panel-lift shrink-0 px-2.5 pt-2">
        <div className="flex items-center gap-1 rounded-[16px] px-2 py-2 shadow-[0_8px_24px_rgba(0,0,0,0.45)]" style={{ background: "linear-gradient(135deg, #34346e 0%, #26265a 100%)" }}>
          <button type="button" onClick={() => setShowMembers(true)} className="flex min-w-0 flex-1 items-center gap-2 rounded-[12px] px-1 py-0.5 text-left transition hover:bg-white/5" aria-label="Perfil de Valter — ver membros">
            <span className="relative shrink-0">
              <img src={logoUrl} alt="" className="h-9 w-9 rounded-full object-cover" />
              <span className="absolute -right-0.5 -bottom-0.5 h-[13px] w-[13px] rounded-full border-[3px] bg-[#23a559]" style={{ borderColor: "#2b2b64" }} />
            </span>
            <span className="min-w-0 leading-tight">
              <span className="flex items-center gap-1.5 text-[14px] font-semibold text-white">
                <span className="truncate">Valter</span>
                <OwnerTag />
              </span>
              <span className="block truncate text-xs" style={{ color: C.dim }}>Disponível</span>
            </span>
          </button>
          <button type="button" onClick={() => { setMicOff((v) => !v); notify(micOff ? "Microfone ativado." : "Microfone desativado."); }} aria-label={micOff ? "Ativar microfone" : "Desativar microfone"} aria-pressed={micOff} className={`grid h-8 w-8 shrink-0 place-items-center rounded-[8px] hover:bg-white/10 ${micOff ? "text-[#f23f43]" : "text-[#b3b3d1] hover:text-white"}`}>{micOff ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}</button>
          <button type="button" onClick={() => { setDeafened((v) => !v); if (!deafened) setMicOff(true); notify(deafened ? "Som do fone ativado." : "Som do fone desativado."); }} aria-label={deafened ? "Ativar som do fone" : "Desativar som do fone"} aria-pressed={deafened} className={`grid h-8 w-8 shrink-0 place-items-center rounded-[8px] hover:bg-white/10 ${deafened ? "text-[#f23f43]" : "text-[#b3b3d1] hover:text-white"}`}><Headphones className="h-5 w-5" /></button>
          <button type="button" onClick={() => setShowSettings(true)} aria-label="Configurações da comunidade — tags" className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] text-[#b3b3d1] hover:bg-white/10 hover:text-white"><Settings className="h-5 w-5" /></button>
        </div>
      </div>
    </div>
  );

  return (
    <div className={`relative flex overflow-hidden ${hideServerRail ? "" : "rounded-[8px] border border-black/50 shadow-[0_8px_32px_rgba(0,0,0,0.45)]"}`} style={{ background: C.chat, color: C.text, height: hideServerRail ? "100%" : "calc(100dvh - 13rem)", minHeight: hideServerRail ? 0 : 520 }}>
      {/* ── Server rail (far left, Discord 72px) — hidden when the panel
          shell already provides the rail ── */}
      {!hideServerRail && (
      <nav aria-label="Servidores" className="flex w-[72px] shrink-0 flex-col items-center gap-2 vscroll overflow-y-auto py-3" style={{ background: C.rail }}>
        {/* DM / Home — SOCIAL PRIME BR logo in place of Discord logo */}
        <div className="relative flex w-full justify-center">
          <span className="absolute top-1/2 left-0 h-2 w-1 -translate-y-1/2 rounded-r-full bg-white opacity-0" />
          <button type="button" onClick={() => setShowChannelsMobile(true)} aria-label="Mensagens diretas — abrir canais" className="grid h-12 w-12 place-items-center rounded-full bg-[#15152f] text-[#e9e9f6] transition-all hover:rounded-[16px] hover:bg-[#5865f2] hover:text-white">
            <img src={logoUrl} alt="" className="h-7 w-7 rounded-full object-cover" />
          </button>
        </div>
        <div className="h-[2px] w-8 rounded-full bg-[#35363c]" />
        {/* Active server */}
        <div className="relative flex w-full justify-center">
          <span className="absolute top-1/2 left-0 h-10 w-1 -translate-y-1/2 rounded-r-full bg-white" />
          <button type="button" onClick={() => setShowChannelsMobile(true)} aria-label="Servidor Clube SOCIAL PRIME — abrir canais" aria-current="true" className="h-12 w-12 overflow-hidden rounded-[16px] shadow-[0_0_0_2px_rgba(88,101,242,0.25)] transition-all">
            <img src={logoUrl} alt="Clube SOCIAL PRIME" className="h-full w-full object-cover" />
          </button>
        </div>
        {/* Server shortcut — SP opens Clube SOCIAL PRIME #avisos */}
        <div className="relative flex w-full justify-center">
          <span className={`absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full bg-white transition-all ${channel === "avisos" ? "h-10 opacity-100" : "h-2 opacity-0"}`} />
          <button type="button" onClick={() => selectChannel("avisos")} aria-label="Abrir servidor Clube SOCIAL PRIME — canal avisos" aria-current={channel === "avisos" ? "true" : undefined} className={`grid h-12 w-12 place-items-center text-[15px] font-semibold transition-all hover:rounded-[16px] hover:bg-[#5865f2] hover:text-white ${channel === "avisos" ? "rounded-[16px] bg-[#5865f2] text-white" : "rounded-full bg-[#15152f] text-[#e9e9f6]"}`}>SP</button>
        </div>
              </nav>
      )}

      {/* ── Channel sidebar (desktop) ── */}
      <aside className="hidden w-60 shrink-0 md:block">{channelSidebar}</aside>

      {/* ── Main chat ── */}
      <section className="flex min-w-0 flex-1 flex-col" style={{ background: C.chat }}>
        {/* Channel header — Discord 48px */}
        <header className="flex h-12 shrink-0 items-center gap-2 px-4 shadow-[0_1px_0_rgba(0,0,0,0.25)]">
          <button type="button" onClick={() => setShowChannelsMobile(true)} aria-label="Abrir canais" className="mr-1 grid h-8 w-8 place-items-center rounded text-[#b3b3d1] hover:text-white md:hidden"><Hash className="h-6 w-6" /></button>
          <Hash className="hidden h-6 w-6 shrink-0 md:block" style={{ color: C.muted }} />
          <p className="shrink-0 text-[16px] font-bold text-white">{meta.label}</p>
          <span className="mx-1 hidden h-6 w-px bg-[#2e2e5c] sm:block" />
          <p className="hidden min-w-0 flex-1 truncate text-[14px] sm:block" style={{ color: C.dim }}>{meta.topic}</p>
          <span className="flex-1 sm:hidden" />
          <div className="flex shrink-0 items-center gap-4" style={{ color: C.dim }}>
            <button type="button" onClick={() => notify("Nenhum tópico criado neste canal.")} aria-label="Tópicos" className="hover:text-white"><Inbox className="h-6 w-6 rotate-180" /></button>
            <button type="button" onClick={() => notify("Sem notificações novas por aqui.")} aria-label="Notificações" className="hidden hover:text-white sm:block"><Bell className="h-6 w-6" /></button>
            <button type="button" onClick={() => notify("Nenhuma mensagem fixada neste canal.")} aria-label="Mensagens fixadas" className="hidden hover:text-white sm:block"><Pin className="h-6 w-6" /></button>
            <button type="button" onClick={() => setShowMembers((v) => !v)} aria-label="Mostrar lista de membros" aria-pressed={showMembers} className={showMembers ? "text-white" : "hover:text-white"}><Users className="h-6 w-6" /></button>
            <div className="relative hidden lg:block">
              <input value={search} onChange={(e) => setSearch(e.target.value)} onFocus={() => setShowSearch(true)} placeholder="Buscar" aria-label="Buscar mensagens" className="h-6 w-[144px] rounded-[4px] bg-[#101024] px-2 pr-7 text-[13px] text-[#e9e9f6] outline-none transition-all placeholder:text-[#7d7da3] focus:w-[200px]" />
              <Search className="pointer-events-none absolute top-1/2 right-1.5 h-4 w-4 -translate-y-1/2" style={{ color: C.muted }} />
            </div>
            <button type="button" onClick={() => notify("Caixa de entrada vazia.")} aria-label="Caixa de entrada" className="hidden hover:text-white sm:block"><Inbox className="h-6 w-6" /></button>
            <button type="button" onClick={() => notify("Ajuda: toque no # para ver os canais e no ícone de membros para abrir ou fechar a lista.")} aria-label="Ajuda" className="hidden hover:text-white xl:block"><HelpCircle className="h-6 w-6" /></button>
          </div>
        </header>
        {/* Mobile search */}
        {showSearch && (
          <div className="flex items-center gap-2 px-4 py-2 lg:hidden" style={{ background: "#232348" }}>
            <Search className="h-4 w-4" style={{ color: C.muted }} />
            <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar neste canal…" aria-label="Buscar mensagens" className="flex-1 bg-transparent text-sm outline-none placeholder:text-[#7d7da3]" />
            <button type="button" onClick={() => { setSearch(""); setShowSearch(false); }} aria-label="Fechar busca"><X className="h-4 w-4" /></button>
          </div>
        )}

        {/* Messages */}
        <div ref={scrollRef} className="min-h-0 flex-1 vscroll overflow-y-auto">
          {messagesQuery.isPending ? (
            <div className="grid gap-4 px-4 py-6">{[1,2,3].map((i) => <div key={i} className="flex animate-pulse gap-4"><div className="h-10 w-10 rounded-full bg-[#2e2e5c]" /><div className="flex-1"><div className="h-4 w-32 rounded bg-[#2e2e5c]" /><div className="mt-2 h-4 w-3/4 rounded bg-[#2c2c55]" /></div></div>)}</div>
          ) : messagesQuery.isError ? (
            <div className="py-16 text-center">
              <p className="text-sm" style={{ color: C.dim }}>Não foi possível carregar as mensagens.</p>
              <button type="button" onClick={() => void messagesQuery.refetch()} className="mt-3 rounded bg-[#5865f2] px-4 py-2 text-sm font-medium text-white hover:bg-[#4752c4]">Tentar novamente</button>
            </div>
          ) : messages.length === 0 ? (
              <div className="flex h-full flex-col justify-end px-4 pb-4">
                <p className="text-[15px]" style={{ color: C.dim }}>{meta.emptyHint}</p>
              </div>
          ) : (
            <div className="pt-2 pb-6">
              {grouped.map((day) => (
                <div key={day.dateKey}>
                  <div className="mx-4 mt-3 mb-2 flex items-center gap-2" role="separator" aria-label={day.dateKey}>
                    <span className="h-px flex-1 bg-[#2e2e5c]" />
                    <span className="text-xs font-bold" style={{ color: C.muted }}>{day.dateKey}</span>
                    <span className="h-px flex-1 bg-[#2e2e5c]" />
                  </div>
                  {day.groups.map((g, gi) => (
                    <MessageGroup key={g[0]?.id ?? gi} messages={g} isFirstGroup={gi === 0} onDelete={(id) => remove.mutate(id)} onToggleReaction={(messageId, emoji, rem) => toggleReaction.mutate({ messageId, emoji, remove: rem })} onReply={(m) => { setReplyTo(m); textareaRef.current?.focus(); }} onChannelClick={selectChannel} deleting={remove.isPending} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Reply banner — Discord style */}
        {replyTo && (
          <div className="mx-4 flex items-center gap-2 rounded-t-[8px] bg-[#232348] px-4 py-2 text-sm" style={{ color: C.dim }}>
            <Reply className="h-4 w-4 shrink-0" />
            <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">Respondendo a <strong className="text-white">{replyTo.author}</strong>{replyTo.author === "SOCIAL PRIME BR" && <BotTag />}<span className="truncate">— {replyTo.body.slice(0, 80)}</span></span>
            <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancelar resposta" className="grid h-6 w-6 place-items-center rounded-full bg-[#2c2c55] text-white hover:bg-[#3a3a68]"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        {/* Composer — Discord #2c2c55 */}
        <div className={`shrink-0 px-4 ${replyTo ? "" : "pt-1"} pb-5 relative`}>
          {/* Mention / channel autocomplete — Discord popup above composer */}
          {(mentionCandidates.length > 0 || channelCandidates.length > 0) && (
            <div className="absolute right-4 bottom-full left-4 z-40 mb-1 overflow-hidden rounded-[8px] border border-black/30 bg-[#232348] shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
              <p className="px-3 pt-2 pb-1 text-[11px] font-bold tracking-wide uppercase" style={{ color: C.muted }}>{mentionQuery !== null ? "Membros que correspondem" : "Canais que correspondem"}</p>
              <div className="max-h-[220px] vscroll overflow-y-auto pb-2">
                {mentionCandidates.map((name) => (
                  <button key={name} type="button" onClick={() => insertMention(name)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-[#2c2c55]">
                    {name === "everyone" ? <span className="grid h-8 w-8 place-items-center rounded-full bg-[#f0b232]/20 text-sm">🌎</span> : name === "Valter" || name === "SOCIAL PRIME BR" ? <img src={logoUrl} alt="" className="h-8 w-8 rounded-full object-cover" /> : <span className="grid h-8 w-8 place-items-center rounded-full bg-[#3a3a68] text-[11px] font-bold text-white">{initials(name)}</span>}
                    <span className="text-[15px] font-medium text-white">{name}</span>
                    {name === "SOCIAL PRIME BR" && <BotTag />}
                    {name === "everyone" && <span className="text-xs" style={{ color: C.muted }}>Notifica todos no canal</span>}
                  </button>
                ))}
                {channelCandidates.map((c) => (
                  <button key={c.id} type="button" onClick={() => insertChannelMention(c)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-[#2c2c55]">
                    <Hash className="h-5 w-5" style={{ color: C.muted }} /><span className="text-[15px] font-medium text-white">{c.label}</span><span className="truncate text-xs" style={{ color: C.muted }}>{c.topic}</span>
                  </button>
                ))}
              </div>
              <p className="border-t border-[#2e2e5c] px-3 py-1.5 text-[11px]" style={{ color: C.muted }}>Dica: @everyone notifica todos • #canal menciona um canal</p>
            </div>
          )}
          {showEmojiPicker && (
            <div className="absolute right-4 bottom-full z-40 mb-1 w-[320px] max-w-[calc(100vw-120px)] rounded-[8px] border border-black/30 bg-[#232348] p-3 shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
              <div className="mb-2 flex items-center justify-between"><p className="text-xs font-bold tracking-wide uppercase" style={{ color: C.muted }}>Emojis</p><button type="button" onClick={() => setShowEmojiPicker(false)} aria-label="Fechar emojis"><X className="h-4 w-4" style={{ color: C.dim }} /></button></div>
              <div className="grid grid-cols-8 gap-1">
                {PICKER_EMOJIS.map((e) => <button key={e} type="button" onClick={() => { setDraft((d) => d + e); setShowEmojiPicker(false); textareaRef.current?.focus(); }} className="grid h-9 w-9 place-items-center rounded-[6px] text-xl hover:bg-[#2c2c55]" aria-label={`Emoji ${e}`}>{e}</button>)}
              </div>
            </div>
          )}
          <form onSubmit={submit} className={`flex items-start gap-2 bg-[#2c2c55] px-4 ${replyTo ? "rounded-b-[8px]" : "rounded-[8px]"}`}>
            <button type="button" onClick={() => notify("Anexos chegam em breve — por enquanto envie sua mensagem em texto.")} aria-label="Anexar arquivo" className="mt-[10px] shrink-0 text-[#b3b3d1] hover:text-white"><CirclePlus className="h-6 w-6" /></button>
            <label htmlFor="community-message" className="sr-only">Mensagem para #{meta.label}</label>
            <textarea
              ref={textareaRef}
              id="community-message"
              {...FIELDS.postCommunityMessage.body}
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (draft.trim()) submit(); }
                if (e.key === "Escape") { setMentionQuery(null); setChannelQuery(null); setShowEmojiPicker(false); if (replyTo) setReplyTo(null); }
              }}
              rows={1}
              placeholder={`Conversar em #${meta.label}`}
              className="max-h-[50vh] min-h-[44px] flex-1 resize-none bg-transparent py-[11px] text-[15px] leading-[22px] text-[#e9e9f6] outline-none placeholder:text-[#6d6f78]"
              style={{ height: "auto" }}
              onInput={(e) => { const t = e.currentTarget; t.style.height = "auto"; t.style.height = `${Math.min(t.scrollHeight, 220)}px`; }}
            />
            <div className="mt-[10px] flex shrink-0 items-center gap-3" style={{ color: C.dim }}>
              <button type="button" onClick={() => notify("Presentes chegam em breve.")} aria-label="Enviar presente" className="hidden hover:text-white sm:block"><Gift className="h-6 w-6" /></button>
              <button type="button" onClick={() => notify("GIFs chegam em breve.")} aria-label="GIF" className="hidden rounded bg-current px-1 text-[10px] font-black text-[#2c2c55] sm:block"><span className="text-[#b3b3d1]">GIF</span></button>
              <button type="button" onClick={() => notify("Figurinhas chegam em breve.")} aria-label="Figurinhas" className="hidden hover:text-white sm:block"><Sticker className="h-6 w-6" /></button>
              <button type="button" aria-label="Selecionar emoji" aria-expanded={showEmojiPicker} onClick={() => setShowEmojiPicker((v) => !v)} className="hover:text-[#f0b232]"><Smile className="h-6 w-6" /></button>
              {draft.trim() && (
                <button type="submit" disabled={post.isPending} aria-label="Enviar mensagem" className="grid h-8 w-8 place-items-center rounded-full bg-[#5865f2] text-white transition hover:brightness-110 disabled:opacity-40">
                  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current"><path d="M2 21l21-9L2 3v7l15 2-15 2v7z" /></svg>
                </button>
              )}
            </div>
          </form>
          <div className="mt-1 flex items-center justify-between px-1">
            <p className="text-[11px]" style={{ color: C.muted }}><strong className="font-semibold">Enter</strong> envia • <strong className="font-semibold">Shift+Enter</strong> quebra linha • <strong className="font-semibold">@</strong> menciona • <strong className="font-semibold">#</strong> canal</p>
            <p className="text-[11px]" style={{ color: draft.length > 1800 ? "#f23f43" : C.muted }}>{draft.length}/2000</p>
          </div>
          <FieldError message={error} />
        </div>
      </section>

      {/* ── Members sidebar (desktop, Discord 240px) ── */}
      {showMembers && (
        <aside className="hidden w-60 shrink-0 flex-col xl:flex" style={{ background: C.sidebar }}>
          <div className="h-12 shrink-0 shadow-[0_1px_0_rgba(0,0,0,0.25)]" />
          <MembersPanel token={token} onSelectMember={mentionMember} />
        </aside>
      )}
      {/* Members overlay (tablet/mobile) — above the floating assistant
          button (z-40) so its close button is always tappable; tapping the
          dimmed area outside also closes it. */}
      {showMembers && (
        <div className="absolute inset-0 z-50 flex justify-end xl:hidden">
          <button type="button" onClick={() => setShowMembers(false)} aria-label="Fechar membros" className="flex-1 bg-black/50" />
          <div className="flex w-[260px] max-w-[85vw] flex-col shadow-[-12px_0_32px_rgba(0,0,0,0.5)]" style={{ background: C.sidebar }}>
            <div className="flex h-12 shrink-0 items-center justify-between px-4 shadow-[0_1px_0_rgba(0,0,0,0.25)]">
              <p className="text-[15px] font-bold text-white">Membros</p>
              <button type="button" onClick={() => setShowMembers(false)} aria-label="Fechar membros" className="grid h-9 w-9 place-items-center rounded text-[#b3b3d1] hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            <MembersPanel token={token} onSelectMember={mentionMember} />
          </div>
        </div>
      )}

      {/* Channels drawer (mobile) */}
      {showChannelsMobile && (
        <div className="absolute inset-0 z-50 flex md:hidden">
          <div className={`flex max-w-[86vw] ${hideServerRail ? "w-[260px]" : "w-[300px]"}`}>
            {!hideServerRail && (
            <nav className="flex w-[72px] shrink-0 flex-col items-center gap-2 py-3" style={{ background: C.rail }}>
              <button type="button" onClick={() => setShowChannelsMobile(false)} aria-label="Servidor Clube SOCIAL PRIME — fechar canais" className="h-12 w-12 overflow-hidden rounded-[16px]"><img src={logoUrl} alt="" className="h-full w-full object-cover" /></button>
              <div className="h-[2px] w-8 bg-[#35363c]" />
              <button type="button" onClick={() => notify("Novos servidores chegam em breve.")} aria-label="Adicionar servidor" className="grid h-12 w-12 place-items-center rounded-full bg-[#15152f] text-[#23a559]"><Plus className="h-6 w-6" /></button>
            </nav>
            )}
            <div className="min-w-0 flex-1">{channelSidebar}</div>
          </div>
          <button type="button" onClick={() => setShowChannelsMobile(false)} aria-label="Fechar canais" className="flex-1 bg-black/60" />
        </div>
      )}

      {/* Configurações da Comunidade — tags (Discord server settings) */}
      {showSettings && (
        <CommunitySettings token={token} onClose={() => setShowSettings(false)} />
      )}

      {/* Tap feedback toast */}
      {notice && (
        <div role="status" className="absolute top-14 left-1/2 z-[60] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 items-center gap-2 rounded-[8px] border border-black/40 bg-[#101024] px-3.5 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.55)]">
          <p className="min-w-0 flex-1 text-sm" style={{ color: C.text }}>{notice}</p>
          <button type="button" onClick={() => setNotice(null)} aria-label="Fechar aviso" className="grid h-7 w-7 shrink-0 place-items-center rounded text-[#b3b3d1] hover:text-white"><X className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
}
