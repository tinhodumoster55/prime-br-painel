import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
ArrowDown,
AudioLines,
CalendarDays,
ChevronLeft,
Clock,
CreditCard,
Crown,
Headphones,
History,
Info,
Lock,
Mars,
Mic,
Send,
Settings,
Trash2,
Users,
Venus,
Volume2,
VolumeX,
X,
Zap,
type LucideIcon,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { BotTag } from "./components";
import { isMicBlockedError, MicPermissionFix } from "./mic-fix";
import logoUrl from "./assets/logo-social-prime-br.jpg";

const FIELDS = actionFields<typeof Actions>();

type Msg = { id: number; role: "user" | "assistant"; text: string };

const VOICE_KEY = "spbr_assistant_voice";
const VOICE_GENDER_KEY = "spbr_assistant_voice_gender";

// Valter chooses which voice the assistant speaks with: a feminine or a
// masculine pt-BR voice. The choice is saved on the device and read by
// speakPtBR on every spoken reply.
type VoiceGender = "feminina" | "masculina";
// Nomes exibidos das vozes (pedido do Valter): a voz feminina se chama
// Luna e a masculina se chama Noah. Só os nomes mudam — as vozes e o
// funcionamento continuam os mesmos.
const VOICE_DISPLAY_NAMES: Record<VoiceGender, string> = {
  feminina: "Luna",
  masculina: "Noah",
};
// Perguntas rápidas da central BOT + IA — grade 2×3 igual à referência
// do Valter. Cada botão manda a pergunta de verdade para a assistente,
// que responde com os dados reais do painel (askAssistant).
export const QUICK_QUESTIONS: {
  label: string;
  question: string;
  icon: LucideIcon;
  iconClass: string;
}[] = [
  { label: "Quem está atrasado?", question: "Quem está atrasado?", icon: Users, iconClass: "text-[#38bdf8]" },
  { label: "Quem vence em breve?", question: "Quem vence em breve?", icon: Clock, iconClass: "text-[#22d3ee]" },
  { label: "Quanto recebi este mês?", question: "Quanto recebi este mês?", icon: CalendarDays, iconClass: "text-[#38bdf8]" },
  { label: "Qual é o meu Pix?", question: "Qual é o meu Pix?", icon: CreditCard, iconClass: "text-[#22d3ee]" },
  { label: "Meus Planos", question: "Quais são meus planos?", icon: Crown, iconClass: "text-[#f0b232]" },
  { label: "Falar com Suporte", question: "Falar com suporte", icon: Headphones, iconClass: "text-[#c4b5fd]" },
];

// Sugestões que já existiam antes da reformulação — continuam como
// atalhos menores embaixo da grade, nenhuma função foi removida.
const EXTRA_SUGGESTIONS = [
  "Quantos clientes eu tenho?",
  "Quem vence hoje?",
  "Remover um pagamento",
  "O bot está ativo?",
];

// A value the assistant found and proposed removing (a registered
// payment or a PC Gamer entry). NOTHING is deleted when this is set:
// the chat shows the proposal and only calls the delete action after
// Valter confirms (SIM button, or "sim" by voice/text).
type PendingRemoval = {
  kind: "pagamento" | "pcgamer";
  id: number;
  label: string;
};

// ---------------------------------------------------------------------------
// Histórico de conversas — salvo NESTE APARELHO (localStorage)
//
// A conversa atual é gravada a cada mudança e restaurada quando o painel
// reabre, então fechar o assistente (ou a página) nunca perde mensagens.
// "Limpar conversa" e "abrir uma conversa antiga" ARQUIVAM a conversa
// atual na lista de anteriores antes de trocar — nada some sem o Valter
// apagar de vez pelo botão de lixeira do histórico. As conversas ficam
// organizadas por data (Hoje / Ontem / dd/mm/aaaa) na tela de histórico.
// ---------------------------------------------------------------------------

const GREETING_TEXT =
  "Olá, Valter! Sou a SOCIAL PRIME BR, sua assistente. Já estou te ouvindo: é só falar comigo que eu entendo e respondo em voz alta, sem precisar tocar em nada. Também pode escrever sua pergunta. Pergunte sobre clientes atrasados, vencimentos, Pix, planos ou quanto você já recebeu — e se precisar, me peça para remover um pagamento ou um valor do PC Gamer que eu removo para você, com a sua confirmação.";

function greetingMessages(): Msg[] {
  return [{ id: 1, role: "assistant", text: GREETING_TEXT }];
}

const CURRENT_CONVO_KEY = "spbr_assistant_current_v1";
const CONVO_HISTORY_KEY = "spbr_assistant_history_v1";
const MAX_STORED_CONVOS = 30;

type StoredConvo = {
  id: string;
  savedAt: number;
  messages: Msg[];
};

function loadJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function saveJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // armazenamento cheio/indisponível: a conversa segue na tela, só não persiste
  }
}

function loadStoredConvos(): StoredConvo[] {
  const list = loadJson<StoredConvo[]>(CONVO_HISTORY_KEY);
  if (!Array.isArray(list)) return [];
  return list.filter(
    (c) => c && typeof c.id === "string" && Array.isArray(c.messages),
  );
}

function dayLabel(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(d, now)) return "Hoje";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return "Ontem";
  return d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function timeLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Data e hora completas de um erro de voz registrado (o servidor manda
// ISO): mesmo formato da seção "Erros da conversa por voz" do Painel do
// Bot — DD/MM/AAAA às HH:MM:SS.
function voiceErrorDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} às ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
}

// ---------------------------------------------------------------------------
// Respostas da IA em cartão legível — destaques e tópicos
//
// O texto da resposta continua EXATAMENTE o que o servidor mandou (dados
// reais, nada é reescrito); só a APRESENTAÇÃO muda: valores em dinheiro
// ganham verde negrito, datas e horários ganham âmbar negrito, nomes de
// clientes cadastrados (lista real do painel) ganham ciano negrito,
// **negrito** do texto vira negrito de verdade e linhas que começam com
// •, -, – ou número viram tópicos com marcador — respostas longas leem
// como uma lista organizada em vez de um blocão.
// ---------------------------------------------------------------------------

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightSegment(
  text: string,
  names: string[],
  keyBase: string,
): ReactNode[] {
  const patterns = [
    String.raw`R\$\s?\d{1,3}(?:\.\d{3})*,\d{2}`,
    String.raw`R\$\s?\d+,\d{2}`,
    String.raw`R\$\s?\d+`,
    String.raw`\b\d{2}\/\d{2}\/\d{4}\b`,
    String.raw`\b\d{1,2}:\d{2}(?::\d{2})?\b`,
  ];
  if (names.length > 0) {
    patterns.push(
      String.raw`(?<![\p{L}])(?:` +
        names.map(escapeRegExp).join("|") +
        String.raw`)(?![\p{L}])`,
    );
  }
  const re = new RegExp(`(${patterns.join(")|(")})`, "giu");
  const nodes: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) nodes.push(text.slice(last, idx));
    const kind =
      m[6] !== undefined
        ? "name"
        : m[1] !== undefined || m[2] !== undefined || m[3] !== undefined
          ? "money"
          : "date";
    nodes.push(
      <span
        key={`${keyBase}-${k}`}
        className={
          kind === "money"
            ? "font-bold text-[#22e07a]"
            : kind === "date"
              ? "font-bold text-[#f0b232]"
              : "font-bold text-[#7dd3fc]"
        }
      >
        {m[0]}
      </span>,
    );
    k += 1;
    last = idx + m[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function renderRichInline(
  text: string,
  names: string[],
  keyBase: string,
): ReactNode[] {
  const boldParts = text.split(/\*\*(.+?)\*\*/g);
  const out: ReactNode[] = [];
  boldParts.forEach((part, bi) => {
    if (!part) return;
    if (bi % 2 === 1) {
      out.push(
        <strong key={`${keyBase}-b${bi}`} className="font-bold text-white">
          {part}
        </strong>,
      );
      return;
    }
    out.push(...highlightSegment(part, names, `${keyBase}-s${bi}`));
  });
  return out;
}

function RichReply({ text, names }: { text: string; names: string[] }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => {
        const t = line.trim().replace(/^#{1,6}\s+/, "");
        if (!t) return <div key={i} className="h-1" aria-hidden />;
        const bullet =
          t.match(/^[•\-–*]\s+(.*)$/) ?? t.match(/^\d{1,2}[.)]\s+(.*)$/);
        if (bullet) {
          return (
            <div key={i} className="flex gap-2">
              <span
                className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#8b5cf6] shadow-[0_0_6px_rgba(139,92,246,0.8)]"
                aria-hidden
              />
              <span className="min-w-0 flex-1">
                {renderRichInline(bullet[1] ?? "", names, `l${i}`)}
              </span>
            </div>
          );
        }
        return <p key={i}>{renderRichInline(t, names, `l${i}`)}</p>;
      })}
    </div>
  );
}

function getVoicePref(): boolean {
  try {
    return localStorage.getItem(VOICE_KEY) !== "off";
  } catch {
    return true;
  }
}

function getVoiceGenderPref(): VoiceGender {
  try {
    return localStorage.getItem(VOICE_GENDER_KEY) === "masculina"
      ? "masculina"
      : "feminina";
  } catch {
    return "feminina";
  }
}

// The gender the assistant speaks with right now; the chat's selector
// updates it (and localStorage) whenever Valter taps Luna/Noah.
// It picks the panel's real generated voice (speakWithPanelVoice) and,
// in the device-voice fallback, the device voice + pitch (speakPtBR).
let currentVoiceGender: VoiceGender = getVoiceGenderPref();

function cleanForSpeech(text: string): string {
  return text
    .replace(/[*_#>`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 900);
}

// How the device's Portuguese voices are told apart.
//
// 1) Explicit gender words in the voice name/URI ("Feminina", "Masculina",
//    "Female", "Male", "Mulher", "Homem") — the feminine words are checked
//    first because "female" contains "male".
// 2) The person's name the voice is named after (Microsoft Maria /
//    Microsoft Daniel, etc.), matched as a WHOLE word: plain substring
//    matching misfires — "Daniela" is a woman's name but contains
//    "Daniel", so the old code classified a female "Daniela" voice as
//    masculine, and most Android/Chrome voices ("Google português do
//    Brasil", "Português (Brasil)") carry no name at all and fell through
//    as "neutral", leaving both genders on the same (female) voice with
//    only a pitch nudge the phone mostly ignores.
const FEMALE_GENDER_WORDS = ["feminina", "female", "mulher"];
const MALE_GENDER_WORDS = ["masculina", "male", "homem"];
const FEMALE_VOICE_NAMES = [
  "maria",
  "francisca",
  "luciana",
  "camila",
  "vitoria",
  "vitória",
  "fernanda",
  "alice",
  "helena",
  "joana",
  "daniela",
  "gabriela",
  "rafaela",
  "manuela",
  "isabela",
  "paula",
  "helia",
  "hélia",
];
const MALE_VOICE_NAMES = [
  "daniel",
  "felipe",
  "ricardo",
  "antonio",
  "antônio",
  "joao",
  "joão",
  "paulo",
  "carlos",
  "gabriel",
  "rafael",
  "miguel",
  "lucas",
  "duarte",
  "henrique",
  "fernando",
  "rodrigo",
  "bruno",
  "andre",
  "andré",
];

function voiceGenderOf(voice: SpeechSynthesisVoice): VoiceGender | null {
  const raw = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  if (FEMALE_GENDER_WORDS.some((w) => raw.includes(w))) return "feminina";
  if (MALE_GENDER_WORDS.some((w) => raw.includes(w))) return "masculina";
  const tokens = raw.split(/[^\p{L}]+/u).filter(Boolean);
  if (tokens.some((t) => FEMALE_VOICE_NAMES.includes(t))) return "feminina";
  if (tokens.some((t) => MALE_VOICE_NAMES.includes(t))) return "masculina";
  return null;
}

function normalizeLang(lang: string): string {
  return lang.toLowerCase().replace(/_/g, "-");
}

function isPtLang(lang: string): boolean {
  const l = normalizeLang(lang);
  return l.startsWith("pt") || l.startsWith("por");
}

// The device voice list loads asynchronously and getVoices() can
// momentarily return an empty list on Android; keep the last non-empty
// list cached so a spoken reply never falls back to the browser's
// default (female) voice just because the list blinked.
let cachedVoices: SpeechSynthesisVoice[] = [];

function refreshVoiceCache() {
  try {
    const list = window.speechSynthesis.getVoices();
    if (list.length > 0) cachedVoices = list;
  } catch {
    // ignore — no speech on this browser
  }
}

function getVoicesNow(): SpeechSynthesisVoice[] {
  refreshVoiceCache();
  return cachedVoices;
}

try {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    refreshVoiceCache();
    if (typeof window.speechSynthesis.addEventListener === "function") {
      window.speechSynthesis.addEventListener("voiceschanged", refreshVoiceCache);
    }
  }
} catch {
  // ignore
}

// Picks the device voice for the chosen gender, in tiers: a real voice of
// the chosen gender wins — Brazilian Portuguese first, then a voice of
// the chosen gender in any other Portuguese (a real male pt-PT voice
// beats pitch-shifting the female pt-BR one) — then an unclassified
// pt-BR voice, then any unclassified Portuguese voice, then whatever
// Portuguese voice exists. `matched` tells speakPtBR whether the voice
// itself already is the chosen gender, so it only leans on the pitch
// when it is not.
function pickPtVoice(gender: VoiceGender = currentVoiceGender): {
  voice: SpeechSynthesisVoice | null;
  matched: boolean;
} {
  try {
    const voices = getVoicesNow();
    const ptBR = voices.filter((v) => normalizeLang(v.lang) === "pt-br");
    const pt = voices.filter((v) => isPtLang(v.lang));
    const tiers: SpeechSynthesisVoice[][] = [
      ptBR.filter((v) => voiceGenderOf(v) === gender),
      pt.filter((v) => voiceGenderOf(v) === gender),
      ptBR.filter((v) => voiceGenderOf(v) === null),
      pt.filter((v) => voiceGenderOf(v) === null),
      ptBR,
      pt,
    ];
    for (let i = 0; i < tiers.length; i += 1) {
      const voice = tiers[i]?.[0];
      if (voice) return { voice, matched: i < 2 };
    }
    return { voice: null, matched: false };
  } catch {
    return { voice: null, matched: false };
  }
}

export function speakPtBR(text: string, onEnd?: () => void) {
  try {
    if (!("speechSynthesis" in window)) {
      onEnd?.();
      return;
    }
    window.speechSynthesis.cancel();
    // Chrome/Android sometimes leaves synthesis paused; resume before speak.
    window.speechSynthesis.resume();
    const utter = new SpeechSynthesisUtterance(cleanForSpeech(text));
    utter.lang = "pt-BR";
    const { voice, matched } = pickPtVoice();
    if (voice) utter.voice = voice;
    // When the device has a real voice of the chosen gender, keep the
    // pitch natural. When it does not (the common Android case: a single
    // female pt-BR voice), shift hard — deepest pitch and a touch slower
    // for masculina, clearly higher for feminina — so the chosen gender
    // is actually heard, not a slightly-lower female voice.
    if (currentVoiceGender === "masculina") {
      utter.pitch = matched ? 0.9 : 0.5;
      utter.rate = matched ? 1 : 0.92;
    } else {
      utter.pitch = matched ? 1.05 : 1.55;
      utter.rate = 1;
    }
    if (onEnd) {
      let fired = false;
      const done = () => {
        if (fired) return;
        fired = true;
        onEnd();
      };
      utter.onend = done;
      utter.onerror = (e) => {
        // "interrupted"/"canceled" são rotina (uma fala nova corta a
        // anterior); qualquer outro erro é falha de verdade e entra no
        // registro de erros da conversa por voz do Painel do Bot.
        if (e.error !== "interrupted" && e.error !== "canceled") {
          reportVoiceError(
            "Fala da assistente",
            `A voz do aparelho falhou ao ler a resposta (erro do navegador: ${e.error}).`,
          );
        }
        done();
      };
      // Safety net: if the browser never fires onend/onerror (a known
      // speechSynthesis quirk), resume the conversation after an estimate
      // based on the spoken length (~14 chars/second, capped).
      const estimateMs = Math.min(30000, Math.max(1500, cleanForSpeech(text).length * 75));
      window.setTimeout(done, estimateMs);
    }
    window.speechSynthesis.speak(utter);
  } catch {
    // voice unavailable in this browser; text answer still shows
    onEnd?.();
  }
}

// ---------------------------------------------------------------------------
// A voz DE VERDADE da assistente — gerada pelo painel, não pelo aparelho
//
// Por que ela existe: a voz do aparelho (speakPtBR, acima) só usa as vozes
// instaladas no celular, e no iPhone só existe UMA voz em português — a
// Luciana, feminina. Não há voz masculina em português para escolher:
// selecionar "Masculina" só abaixava o tom da voz da Luciana, e voz de
// mulher com tom grave continua sendo voz de mulher — foi exatamente o
// que o Valter relatou ("a voz masculina está feminina"), duas vezes.
//
// Agora quem fala é o painel: o servidor gera o áudio da resposta com uma
// voz feminina de verdade ou uma voz masculina de verdade (conforme a
// escolha salva) e o chat só toca o áudio — igual em qualquer aparelho.
// A voz do aparelho fica só como reserva, se a geração falhar.
// ---------------------------------------------------------------------------

// When the panel voice fails, do not pay its latency on the very next
// replies — but NEVER latch it off for the whole session: one transient
// failure (a slow synthesis, a network blink) used to demote every later
// reply to the device voice until the page was reloaded, and in the
// iPhone app webview the device voice can be completely silent, which
// Valter heard as "ela tá sem voz" even though the panel voice itself
// was fine again seconds later. Cooldown instead: skip the panel voice
// for a minute after a failure, then try it again on the next reply.
let panelVoiceRetryAt = 0;
// Bumped on every new spoken reply and on every stop, so a slow synthesis
// that finishes late never starts talking over a newer reply.
let speakSeq = 0;
// THE one element every panel-voice reply plays through. iOS/WKWebView
// only lets an <audio> element start sound if that SAME element already
// played something inside a user tap; an element created after the
// synthesis fetch (seconds after the tap) is blocked, play() rejects,
// and the chat silently fell back to the device voice — so on the
// owner's iPhone the panel's real feminina/masculina voices often never
// played at all, and what he heard was the phone's own voice instead.
// primeSpeech() unlocks this element inside every tap; all replies then
// reuse it, so the panel voice is what actually comes out.
let panelAudio: HTMLAudioElement | null = null;
// True once panelAudio has played the silent unlock clip inside a tap;
// from then on iOS lets it play real replies without a gesture.
let panelAudioUnlocked = false;
// 0.05 s of silence (8 kHz mono WAV) — played by primeSpeech inside the
// tap solely to unlock panelAudio for later, gesture-less playback.
// The RIFF/data header sizes MUST match the payload exactly (844 bytes
// total, 800 of data): the previous clip declared those same sizes but
// its payload was truncated (568 bytes total). Lenient decoders
// (ffmpeg, desktop Chrome) played it anyway, but iOS's strict
// AVFoundation decoder refuses a WAV whose declared data chunk runs
// past the end of the file — the unlock clip never played on the
// iPhone, the shared element never got its in-gesture playback, and
// iOS then blocked every real reply (played seconds after the tap,
// with no gesture) — the assistant went mute ("ela tá sem voz").
const SILENT_WAV_SRC =
  "data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YSADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

function getPanelAudio(): HTMLAudioElement {
  if (!panelAudio) {
    panelAudio = new Audio();
    panelAudio.preload = "auto";
  }
  return panelAudio;
}

function stopPanelAudio() {
  if (panelAudio) {
    try {
      panelAudio.pause();
      panelAudio.removeAttribute("src");
      panelAudio.load();
    } catch {
      // ignore
    }
  }
}
// Sample phrases and repeated replies are re-fetched often in the talk
// loop; keep their audio URLs around (bounded) so repeats play instantly.
const audioUrlCache = new Map<string, string>();

// Speaks `text` with the panel's real voice for the gender chosen in the
// settings. `onFallback` fires when the device voice had to be used
// instead, so the settings line can say honestly who will speak.
export async function speakWithPanelVoice(
  text: string,
  token: string,
  onEnd?: () => void,
  onFallback?: () => void,
): Promise<void> {
  const cleaned = cleanForSpeech(text);
  if (!cleaned) {
    onEnd?.();
    return;
  }
  if (Date.now() < panelVoiceRetryAt || !token) {
    onFallback?.();
    speakPtBR(text, onEnd);
    return;
  }
  const gender = currentVoiceGender;
  const seq = ++speakSeq;
  // Whatever is speaking now (device voice or a previous panel audio)
  // stops before this one starts.
  try {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
  stopPanelAudio();

  let fired = false;
  const done = () => {
    if (fired) return;
    fired = true;
    onEnd?.();
  };

  const playUrl = (url: string) => {
    if (seq !== speakSeq) return; // a newer reply superseded this one
    // Always the SAME pre-unlocked element (see getPanelAudio): a fresh
    // element created now — seconds after the tap, when the synthesis
    // returns — would be blocked by iOS and the reply would silently
    // fall back to the device voice.
    const audio = getPanelAudio();
    audio.onended = () => {
      done();
    };
    audio.onerror = () => {
      done();
    };
    // Safety net, same idea as speakPtBR's: if the browser never fires
    // the end events, the conversation must not get stuck waiting. It
    // only stops playback while this reply is still the current one —
    // with a shared element, a stale timer must never cut a newer reply.
    const estimateMs = Math.min(
      120000,
      Math.max(4000, cleaned.length * 120),
    );
    window.setTimeout(() => {
      if (seq !== speakSeq) return; // a newer reply owns the element now
      stopPanelAudio();
      done();
    }, estimateMs);
    audio.src = url;
    audio.play().catch(() => {
      if (seq !== speakSeq) return; // a newer reply owns the element now
      // One retry after an explicit load(): right after stopPanelAudio()
      // emptied the shared element, iOS sometimes rejects the first
      // play() on the swapped-in src even when the element is unlocked.
      audio.load();
      audio.play().catch(() => {
        // Playback blocked/interrupted: if this reply is still the
        // current one, the device voice reads it instead of staying
        // silent. The element is also marked locked again: whatever
        // WebKit believed about the earlier unlock did not hold, so
        // the next tap replays the silent unlock clip instead of
        // trusting the stale flag.
        panelAudioUnlocked = false;
        reportVoiceError(
          "Fala da assistente",
          "O aparelho bloqueou a reprodução do áudio da resposta gerada pelo painel; a resposta foi lida com a voz do aparelho.",
        );
        if (seq === speakSeq) {
          onFallback?.();
          speakPtBR(text, onEnd);
        }
      });
    });
  };

  const cacheKey = `${gender}|${cleaned}`;
  const cached = audioUrlCache.get(cacheKey);
  if (cached) {
    playUrl(cached);
    return;
  }

  try {
    const res = await api.speakAssistant({ token, text: cleaned, gender });
    if (seq !== speakSeq) return; // superseded while the audio was made
    const binary = atob(res.audioBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const url = URL.createObjectURL(
      new Blob([bytes], { type: res.mimeType || "audio/mpeg" }),
    );
    if (audioUrlCache.size >= 40) {
      for (const old of audioUrlCache.values()) URL.revokeObjectURL(old);
      audioUrlCache.clear();
    }
    audioUrlCache.set(cacheKey, url);
    playUrl(url);
  } catch (e) {
    reportVoiceError(
      "Fala da assistente",
      `A geração da voz do painel falhou (${e instanceof Error ? e.message : "erro desconhecido"}); a resposta foi lida com a voz do aparelho.`,
    );
    // Cooldown, not a permanent latch (see panelVoiceRetryAt): the next
    // replies use the device voice for a minute, then the panel voice
    // is tried again — a single transient failure must never mute the
    // assistant for the rest of the session.
    panelVoiceRetryAt = Date.now() + 60_000;
    if (seq === speakSeq) {
      onFallback?.();
      speakPtBR(text, onEnd);
    }
  }
}

// Some mobile browsers only start speech after a tap; a silent utterance
// inside the tap handler unlocks it so the spoken reply can play afterwards.
export function primeSpeech() {
  // Unlock the shared panel-voice element INSIDE the tap: play a silent
  // clip on it now so iOS lets this same element play the real reply
  // later, when the synthesis returns (no gesture at that point). Once
  // unlocked it stays unlocked, so later taps skip this entirely — and
  // the cleanup only touches the element while the silent clip is
  // still the thing loaded on it, never a real reply.
  if (!panelAudioUnlocked) {
    try {
      const audio = getPanelAudio();
      audio.src = SILENT_WAV_SRC;
      void audio
        .play()
        .then(() => {
          panelAudioUnlocked = true;
          if (audio.src === SILENT_WAV_SRC) {
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
          }
        })
        .catch(() => undefined);
    } catch {
      // ignore
    }
  }
  try {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.resume();
    const utter = new SpeechSynthesisUtterance(" ");
    utter.volume = 0;
    utter.lang = "pt-BR";
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore
  }
}

export function stopSpeaking() {
  // Invalidate any panel audio still being generated, and stop the one
  // playing — closing the chat or ending the talk silences both voices.
  speakSeq += 1;
  stopPanelAudio();
  try {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Registro de erros da conversa por voz (pedido do Valter)
//
// Quando algo falha na conversa por voz — o microfone, o reconhecimento
// de voz ou a fala dela — o erro NÃO some em silêncio: ele é registrado
// no servidor (ação logVoiceError → histórico do sistema, kind
// "erro_voz") e aparece no Painel do Bot, na seção "Erros da conversa
// por voz", com O QUE falhou, a mensagem do erro e a data/hora, para o
// Valter ver o que aconteceu. O registro é best-effort e sem espera
// (nunca trava a conversa), e o mesmo erro repetido em menos de 1
// minuto é registrado uma vez só — o ciclo de recuperação do
// reconhecimento tentaria o mesmo erro dezenas de vezes e inundaria o
// registro sem acrescentar informação.
// ---------------------------------------------------------------------------

let voiceErrorToken: string | null = null;
const voiceErrorDedupe = new Map<string, number>();

export function reportVoiceError(stage: string, message: string) {
  const token = voiceErrorToken;
  if (!token) return;
  const key = `${stage}|${message}`;
  const now = Date.now();
  if (now - (voiceErrorDedupe.get(key) ?? 0) < 60_000) return;
  voiceErrorDedupe.set(key, now);
  void api.logVoiceError({ token, stage, message }).catch(() => undefined);
}

// Espelho local da regra de gênero do servidor (genderizeAssistantReply
// em actions.ts): as respostas geradas AQUI no chat (confirmações de
// remoção, por exemplo) também saem no gênero da voz escolhida —
// obrigado/sozinho/pronto com o Noah, obrigada/sozinha/pronta com a
// Luna — faladas e escritas.
const GENDER_PAIRS_LOCAL: [string, string][] = [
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

function genderizeLocalText(text: string): string {
  const gender = currentVoiceGender;
  let out = text;
  for (const [fem, masc] of GENDER_PAIRS_LOCAL) {
    const from = gender === "masculina" ? fem : masc;
    const to = gender === "masculina" ? masc : fem;
    out = out.replace(
      new RegExp(`(?<![\\p{L}])${from}(?![\\p{L}])`, "giu"),
      (m) =>
        m.charAt(0) === m.charAt(0).toUpperCase() &&
        m.charAt(0) !== m.charAt(0).toLowerCase()
          ? to.charAt(0).toUpperCase() + to.slice(1)
          : to,
    );
  }
  return out;
}

// Minimal typing for the Web Speech recognition API (not in TS DOM lib).
type SRResultItem = {
  isFinal: boolean;
  0?: { transcript: string };
};

type SRResultEvent = {
  resultIndex: number;
  results: ArrayLike<SRResultItem>;
};

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onresult: ((e: SRResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

function getRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  const ctor = (w.SpeechRecognition ?? w.webkitSpeechRecognition) as
    | (new () => SpeechRecognitionLike)
    | undefined;
  return ctor ?? null;
}

// iPhone/iPad detection for the recognizer quirks: Apple's
// webkitSpeechRecognition does not honor `continuous` (sessions end per
// utterance and must be relaunched), and right after spoken audio plays
// it needs the audio session handed back from playback to record before
// a new session can really begin — the recovery loop in
// launchConvoRecognizer is built around both facts.
function isIOSLike(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent ?? "";
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  // iPadOS 13+ introduces itself as a Mac; touch gives it away.
  return (
    ua.includes("Macintosh") &&
    typeof document !== "undefined" &&
    "ontouchend" in document
  );
}

type ConvoPhase = "ouvindo" | "pensando" | "falando";

// Onda sonora da central (visual da referência): fileira de barras em
// degradê verde → ciano → azul → roxo → magenta. Na fase "ouvindo" ela
// tenta reagir à voz DE VERDADE: abre um AnalyserNode sobre o microfone
// e escreve a altura de cada barra a partir do espectro da fala, quadro
// a quadro. Se o navegador recusar o segundo acesso ao microfone (o
// reconhecedor de voz já está com ele), as barras seguem na animação
// CSS — a onda nunca fica morta. Em "falando" a animação CSS acompanha
// a fala dela; em "pensando"/"off" as barras ficam baixas e calmas.
//
// NO IPHONE A ONDA NUNCA ABRE O MICROFONE (a causa real do "microfone
// morre depois da primeira resposta"): o iPhone tem UMA sessão de
// captura de áudio só, disputada por getUserMedia e pelo reconhecimento
// de voz. Na primeira fala o reconhecedor largava na frente (ele é
// iniciado no mesmo instante em que o chat abre, antes de o
// getUserMedia da onda resolver) e ouvia normal. Mas em TODA retomada
// depois da resposta dela, a fase volta para "ouvindo" e o efeito da
// onda pede o microfone NA HORA, enquanto o reconhecedor só religa
// ~450ms depois (a pausa que deixa a sessão de áudio sair do modo
// reprodução) — a onda ganhava a corrida, segurava o microfone pela
// fase inteira, e cada sessão nova do reconhecedor nascia surda:
// começava, não ouvia nada e nunca mais voltava a ouvir o Valter. As
// correções anteriores só trocavam a estratégia de religar o
// reconhecedor; o concorrente pelo microfone continuava lá. Agora, no
// iOS, quem usa o microfone na conversa é SÓ o reconhecedor — a onda é
// enfeite e segue na animação CSS, exatamente o reserva que ela já
// tinha para quando o segundo acesso ao microfone é recusado.
const WAVE_BARS = 30;
const WAVE_PATTERN = Array.from({ length: WAVE_BARS }, (_, i) => {
  const t = i / (WAVE_BARS - 1);
  const base = 22 + 74 * Math.sin(t * Math.PI);
  const wobble = 1 + 0.16 * Math.sin(i * 2.7) * Math.cos(i * 1.3);
  return Math.min(100, Math.max(10, base * wobble));
});
const WAVE_COLORS = Array.from({ length: WAVE_BARS }, (_, i) => {
  const t = i / (WAVE_BARS - 1);
  // 150 (verde) → 190 (ciano) → 230 (azul) → 275 (roxo) → 310 (magenta)
  const hue = t < 0.5 ? 150 + (t / 0.5) * 80 : 230 + ((t - 0.5) / 0.5) * 80;
  return `hsl(${Math.round(hue)} 95% 62%)`;
});

function VoiceWave({ mode }: { mode: ConvoPhase | "off" }) {
  const barsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (mode !== "ouvindo") return;
    // iPhone/iPad: a onda NÃO abre o microfone (ver a nota acima) —
    // a animação CSS assume e o reconhecedor fica dono sozinho da
    // captura, que é o que faz a conversa continuar ouvindo depois
    // de cada resposta dela.
    if (isIOSLike()) return;
    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) return;
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const Ctor =
          window.AudioContext ??
          (window as unknown as Record<string, unknown>)
            .webkitAudioContext as typeof AudioContext | undefined;
        if (!Ctor) return;
        audioCtx = new Ctor();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (cancelled) return;
          analyser.getByteFrequencyData(data);
          const bars = barsRef.current?.children;
          if (bars) {
            for (let i = 0; i < bars.length; i += 1) {
              const el = bars[i] as HTMLElement | undefined;
              if (!el) continue;
              const idx = Math.min(
                data.length - 1,
                Math.floor((i / bars.length) * data.length * 0.72),
              );
              const v = (data[idx] ?? 0) / 255;
              el.style.animation = "none";
              el.style.height = `${Math.round(10 + v * 90)}%`;
            }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        // Sem acesso extra ao microfone: a animação CSS assume a onda.
      }
    };
    void start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      if (audioCtx) void audioCtx.close().catch(() => undefined);
    };
  }, [mode]);

  const animClass =
    mode === "ouvindo" || mode === "falando"
      ? "voice-wave-live"
      : "voice-wave-calm";

  return (
    <div
      key={mode}
      ref={barsRef}
      className={`flex h-11 items-center gap-[3px] ${animClass}`}
      aria-hidden
    >
      {WAVE_PATTERN.map((h, i) => (
        <span
          key={i}
          className="voice-wave-bar w-[3.5px] shrink-0"
          style={{
            height: `${mode === "pensando" || mode === "off" ? Math.min(h, 26) : h}%`,
            background: WAVE_COLORS[i],
            boxShadow: `0 0 6px ${WAVE_COLORS[i]}`,
            animationDelay: `${(i % 10) * 70}ms`,
            animationDuration: `${820 + (i % 5) * 90}ms`,
          }}
        />
      ))}
    </div>
  );
}

export function Assistant({
  token,
  openSignal = 0,
  askRequest = null,
}: {
  token: string;
  // Incremented by the server-rail button in App.tsx every time Valter
  // taps the assistant's icon in the left rail — each increment opens
  // the chat. (The assistant no longer has a floating button: it lives
  // in the Discord-style rail, as Valter asked.)
  openSignal?: number;
  // Pergunta vinda da Central na página do Bot: tocar numa pergunta
  // rápida lá abre este chat e já faz a pergunta — mesmo cérebro, mesma
  // conversa. `nonce` muda a cada toque para o mesmo texto poder ser
  // perguntado de novo.
  askRequest?: { text: string; nonce: number } | null;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [voiceOn, setVoiceOn] = useState<boolean>(() => getVoicePref());
  const [voiceGender, setVoiceGender] = useState<VoiceGender>(() =>
    getVoiceGenderPref(),
  );
  // Which device voice will actually speak for the chosen gender (name +
  // whether it truly is a voice of that gender) — shown under the
  // selector so Valter can see the choice was applied and with what.
  const [voiceInfo, setVoiceInfo] = useState<{
    name: string | null;
    matched: boolean;
  } | null>(null);
  // True while the panel's own generated voice is the one speaking (the
  // normal case). Flips false the first time a reply has to fall back to
  // the device voice, so the settings line says honestly who will speak.
  const [panelVoiceOk, setPanelVoiceOk] = useState(true);
  // A removal the assistant proposed and is waiting for Valter to
  // confirm (SIM/NÃO buttons under the messages, or "sim"/"não" by
  // voice/text). The ref mirrors the state for the send/conversation
  // callbacks, which are registered once and read live values.
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval | null>(null);
  const pendingRemovalRef = useRef<PendingRemoval | null>(null);
  const setPendingRemovalBoth = (p: PendingRemoval | null) => {
    pendingRemovalRef.current = p;
    setPendingRemoval(p);
  };
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Microfone bloqueado pelo navegador (erro not-allowed): enquanto
  // estiver bloqueado, o cartão de voz mostra a caixa de liberação
  // (botão "Permitir microfone" + passo a passo dos Ajustes).
  const [micBlocked, setMicBlocked] = useState(false);
  // Histórico de conversas: a lista de conversas anteriores guardadas
  // neste aparelho, se a tela de histórico está aberta, e as confirmações
  // pendentes (limpar a conversa atual / apagar uma conversa guardada).
  const [convoHistory, setConvoHistory] =
    useState<StoredConvo[]>(loadStoredConvos);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // Hands-free voice conversation: it starts BY ITSELF as soon as the chat
  // opens — she listens continuously, answers out loud, then listens again.
  // There is no microphone button anywhere in the chat.
  const [inConvo, setInConvo] = useState(false);
  const [convoPhase, setConvoPhase] = useState<ConvoPhase>("ouvindo");
  const [liveHeard, setLiveHeard] = useState("");
  // A conversa atual é restaurada do aparelho (localStorage): fechar o
  // assistente ou recarregar o painel nunca perde as mensagens.
  const [messages, setMessages] = useState<Msg[]>(() => {
    const saved = loadJson<Msg[]>(CURRENT_CONVO_KEY);
    if (
      Array.isArray(saved) &&
      saved.length > 0 &&
      saved.every(
        (m) => m && typeof m.text === "string" && typeof m.id === "number",
      )
    ) {
      return saved;
    }
    return greetingMessages();
  });
  const idRef = useRef(
    messages.reduce((mx, m) => Math.max(mx, m.id), 0) + 1,
  );
  // Nomes reais dos clientes cadastrados — usados SÓ para destacar os
  // nomes nas respostas da IA (ciano negrito). Mesma query/lista que o
  // resto do painel usa; sem cliente novo inventado.
  const clientsQuery = useQuery({
    queryKey: ["clients", token, "todos"],
    queryFn: () =>
      api.listClients({ token, search: "", status: "todos", sort: "vencimento" }),
    enabled: open,
  });
  const clientNames = useMemo(() => {
    const names = (clientsQuery.data?.clients ?? [])
      .map((c) => c.name.trim())
      .filter((n) => n.length >= 3);
    return [...new Set(names)].sort((a, b) => b.length - a.length);
  }, [clientsQuery.data]);
  // Erros da conversa por voz — o MESMO registro do Painel do Bot
  // (bot_events, kind "erro_voz", via getBotState), mostrado também aqui
  // nas Configurações da assistente a pedido do Valter: se o microfone,
  // o reconhecimento de voz ou a fala dela falhar, o erro aparece nesta
  // tela com o que falhou, a mensagem e a data/hora. A consulta só roda
  // com as configurações abertas, para a lista estar fresca na hora em
  // que ele vai olhar.
  const botStateQuery = useQuery({
    queryKey: ["botState", token],
    queryFn: () => api.getBotState({ token }),
    enabled: open && showSettings,
  });
  const voiceErrors = useMemo(
    () =>
      (botStateQuery.data?.events ?? []).filter(
        (ev) => ev.kind === "erro_voz",
      ),
    [botStateQuery.data],
  );
  const totalVoiceErrors = botStateQuery.data?.totalVoiceErrors ?? 0;
  // Persiste a conversa atual e o histórico a cada mudança.
  useEffect(() => {
    saveJson(CURRENT_CONVO_KEY, messages);
  }, [messages]);
  useEffect(() => {
    saveJson(CONVO_HISTORY_KEY, convoHistory);
  }, [convoHistory]);
  // Rolagem automática educada: ela só acompanha mensagens novas
  // enquanto o Valter está perto do fim da conversa. Se ele rolar para
  // cima para reler algo, NADA puxa a tela de volta — aparece o botão
  // "Novas mensagens" para ele descer quando quiser. (Os helpers ficam
  // logo depois das refs da área de mensagens.)
  const stickRef = useRef(true);
  const [showJumpBtn, setShowJumpBtn] = useState(false);
  // Typewriter reveal: the id of the assistant message currently being
  // written word-by-word, plus its full text and timer. While a message
  // is revealing, its bubble shows a blinking cursor and no "Ouvir"
  // button (so a partial text is never spoken). Voice speaks the FULL
  // text only once, after the reveal completes.
  const [revealingId, setRevealingId] = useState<number | null>(null);
  const revealingIdRef = useRef<number | null>(null);
  const revealingFullRef = useRef<string>("");
  const typewriterTimerRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Anchor right after the last message, inside the scroll area: the
  // quick questions live in the same scroll area BELOW this anchor, so
  // auto-scroll stops at the end of the conversation instead of running
  // past it to the very bottom of the scroll area.
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const handleMessagesScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    stickRef.current = nearBottom;
    setShowJumpBtn(!nearBottom);
  };
  const jumpToLatest = () => {
    stickRef.current = true;
    setShowJumpBtn(false);
    const el = scrollRef.current;
    const anchor = messagesEndRef.current;
    if (el && anchor) {
      el.scrollTop = Math.max(
        0,
        anchor.offsetTop + anchor.offsetHeight - el.clientHeight + 16,
      );
    }
  };
  const voiceOnRef = useRef(voiceOn);
  voiceOnRef.current = voiceOn;
  // Espelho do chat aberto/fechado para os caminhos assíncronos (o
  // pedido de permissão do microfone ao abrir): se o Valter fechar o
  // chat enquanto a caixa de permissão do navegador está na tela, a
  // resposta dela não pode ligar a conversa com o chat fechado.
  const openRef = useRef(open);
  openRef.current = open;
  // Conversation-mode refs: the recognizer callbacks are registered once and
  // must read live values, never stale state.
  const inConvoRef = useRef(false);
  const convoPhaseRef = useRef<ConvoPhase>("ouvindo");
  const convoRecogRef = useRef<SpeechRecognitionLike | null>(null);
  const convoRestartRef = useRef<number | null>(null);
  const convoSendRef = useRef<(text: string) => void>(() => undefined);
  // Builds a FRESH conversation recognizer and starts it (assigned where
  // launchConvoRecognizer is defined, further down). The resume path and
  // the onend restart go through this ref: a stopped SpeechRecognition
  // instance is never restarted in place — see launchConvoRecognizer.
  const launchConvoRef = useRef<() => void>(() => undefined);
  // Schedules a fresh recognizer launch after a delay (assigned where
  // scheduleConvoRelaunch is defined, further down). Every recovery path
  // — resume after she speaks, a session that ended, a session that
  // never began, a start() that threw — funnels through it, so retries
  // replace each other instead of piling up.
  const convoRelaunchRef = useRef<(delayMs: number) => void>(() => undefined);
  // Consecutive listening sessions that ended without hearing a single
  // word. Right after she speaks, iOS kills the first sessions while
  // the audio session flips back from playback to record; the streak
  // grows the wait between relaunches (250ms → 2s) until one session
  // sticks, and resets as soon as any session hears Valter.
  const convoDryStreakRef = useRef(0);
  const speechSupported = getRecognitionCtor() !== null;

  // O registrador de erros de voz (reportVoiceError) é de módulo e não
  // conhece o token; o componente entrega o token a ele aqui, para as
  // falhas de microfone/reconhecimento/fala irem para o Painel do Bot.
  useEffect(() => {
    voiceErrorToken = token;
  }, [token]);

  // Load the device voices as soon as the browser provides them, and
  // keep the selector's "which voice will speak" line up to date.
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const load = () => {
      refreshVoiceCache();
      const picked = pickPtVoice(currentVoiceGender);
      setVoiceInfo({
        name: picked.voice?.name ?? null,
        matched: picked.matched,
      });
    };
    load();
    window.speechSynthesis.onvoiceschanged = load;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, [voiceGender]);

  useEffect(() => {
    // Só desce sozinha se o Valter estiver acompanhando o fim da
    // conversa (stickRef). Rolou para cima para reler? A tela fica onde
    // ele deixou — sem puxões — e o botão "Novas mensagens" aparece.
    if (!stickRef.current) return;
    const el = scrollRef.current;
    const anchor = messagesEndRef.current;
    if (el && anchor) {
      el.scrollTop = Math.max(
        0,
        anchor.offsetTop + anchor.offsetHeight - el.clientHeight + 16,
      );
    }
  }, [messages, open, revealingId]);

  useEffect(() => {
    if (!open) {
      if (typewriterTimerRef.current) {
        window.clearInterval(typewriterTimerRef.current);
        typewriterTimerRef.current = null;
      }
      // Closing mid-reveal completes the reply instead of truncating
      // it: the full text goes back into the bubble before the timer
      // state is cleared, so reopening shows her whole answer.
      const rid = revealingIdRef.current;
      if (rid !== null) {
        const full = revealingFullRef.current;
        setMessages((prev) =>
          prev.map((m) => (m.id === rid ? { ...m, text: full } : m)),
        );
        revealingIdRef.current = null;
        setRevealingId(null);
      }
      stopSpeaking();
      setShowSettings(false);
      setShowHistory(false);
      setConfirmClear(false);
      setConfirmDeleteId(null);
      setPendingRemovalBoth(null);
      // Closing the chat also ends the voice conversation and its listening.
      inConvoRef.current = false;
      setInConvo(false);
      setLiveHeard("");
      stopConvoRecognizer();
    } else if (!inConvoRef.current && getRecognitionCtor() !== null) {
      // Abrir o chat volta sempre para o fim da conversa atual.
      stickRef.current = true;
      setShowJumpBtn(false);
      // Opening the chat asks for the microphone permission RIGHT AWAY
      // (requestMicOnOpen): the browser's permission prompt appears as
      // soon as the assistant opens — Valter never has to activate the
      // voice conversation first. Granted → the voice conversation
      // starts liberated; denied → the "Microfone bloqueado" box shows
      // with the "Permitir microfone" button and the step-by-step.
      void requestMicOnOpen();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ]);

  // Abrir o chat (por qualquer caminho) sempre mostra o fim da conversa.
  useEffect(() => {
    if (open) {
      stickRef.current = true;
      setShowJumpBtn(false);
    }
  }, [open ]);

  // The rail button (in App.tsx) opens the chat: every increment of
  // openSignal is one tap on the assistant's rail icon. The first
  // render (signal 0) never opens it by itself.
  const prevOpenSignalRef = useRef(openSignal);
  useEffect(() => {
    if (openSignal === prevOpenSignalRef.current) return;
    prevOpenSignalRef.current = openSignal;
    if (voiceOnRef.current) primeSpeech();
    setOpen(true);
  }, [openSignal]);

  // Pergunta rápida tocada na Central (página do Bot): guarda a pergunta,
  // abre o chat e, com ele aberto, envia pelo mesmo caminho de uma
  // pergunta digitada/falada — resposta real do askAssistant.
  const lastAskNonceRef = useRef(0);
  const pendingAskRef = useRef<string | null>(null);
  useEffect(() => {
    if (!askRequest || askRequest.nonce === lastAskNonceRef.current) return;
    lastAskNonceRef.current = askRequest.nonce;
    pendingAskRef.current = askRequest.text;
    if (voiceOnRef.current) primeSpeech();
    setOpen(true);
  }, [askRequest]);
  useEffect(() => {
    if (!open || !pendingAskRef.current) return;
    const text = pendingAskRef.current;
    pendingAskRef.current = null;
    const t = window.setTimeout(() => convoSendRef.current(text), 400);
    return () => window.clearTimeout(t);
  }, [open ]);

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    try {
      localStorage.setItem(VOICE_KEY, next ? "on" : "off");
    } catch {
      // ignore
    }
    if (!next) stopSpeaking();
    // Turning the voice back on happens inside a tap: unlock the shared
    // audio element right here so the next reply can actually play.
    else primeSpeech();
  };

  // Every spoken line of the assistant goes through here: the panel's
  // real generated voice for the chosen gender first (speakWithPanelVoice
  // falls back to the device voice by itself if the generation fails).
  const speak = useCallback(
    (text: string, onEnd?: () => void) => {
      void speakWithPanelVoice(text, token, onEnd, () =>
        setPanelVoiceOk(false),
      );
    },
    [token],
  );

  // Voice choice (feminina/masculina): saved on the device, applied to
  // every spoken reply from now on. Tapping one plays a short sample in
  // the NEW voice right away so Valter hears the change on the spot —
  // also in the middle of the hands-free conversation: while she is
  // listening, the listening pauses, she speaks the sample in the new
  // voice, and then she goes back to listening by herself. (While she is
  // thinking or already speaking, the sample is skipped and the next
  // reply already uses the new voice.)
  const chooseVoiceGender = (gender: VoiceGender) => {
    currentVoiceGender = gender;
    setVoiceGender(gender);
    try {
      localStorage.setItem(VOICE_GENDER_KEY, gender);
    } catch {
      // ignore
    }
    const sample =
      gender === "feminina"
        ? "Olá, Valter! Eu sou a Luna, a voz feminina da assistente."
        : "Olá, Valter! Eu sou o Noah, a voz masculina da assistente.";
    if (inConvoRef.current) {
      if (convoPhaseRef.current === "ouvindo") {
        convoPhaseRef.current = "falando";
        setConvoPhase("falando");
        try {
          convoRecogRef.current?.stop();
        } catch {
          // already stopped
        }
        window.setTimeout(() => speak(sample, resumeConvoListening), 60);
      }
      return;
    }
    if (voiceOnRef.current) {
      primeSpeech();
      window.setTimeout(() => speak(sample), 60);
    }
  };

  // After she finishes speaking a reply inside the voice conversation, she
  // goes back to listening on her own — the talk loop never needs a tap.
  // She does NOT restart the recognizer that was stopped for the reply:
  // she launches a fresh one (launchConvoRecognizer, via launchConvoRef).
  // Restarting the SAME stopped instance is what broke the loop: on iOS
  // Safari/WKWebView a stopped SpeechRecognition often accepts start()
  // silently but never listens again (or throws), and since it never
  // starts, no onend ever fires to retry — the microphone stayed dead
  // after her first reply until the page was reloaded. A fresh instance
  // is exactly the state the first, working turn starts from, so every
  // turn now begins from that same known-good state.
  //
  // The relaunch is also DELAYED (~450ms), not fired in the same instant
  // the reply audio ends: the previous fix relaunched synchronously from
  // the audio element's ended callback, while the iPhone's audio session
  // was still in PLAYBACK mode — the recognizer started into a session
  // that was not ready to record, iOS killed it immediately, and its
  // onend then restarted that same instance in place (the zombie above).
  // The settle beat lets iOS hand the audio session back to record mode;
  // if a session still comes up dead, launchConvoRecognizer's own
  // recovery (fresh instance on every end + never-began watchdog +
  // growing retry delays) keeps rebuilding until one sticks.
  const resumeConvoListening = useCallback(() => {
    if (!inConvoRef.current) return;
    convoPhaseRef.current = "ouvindo";
    setConvoPhase("ouvindo");
    setLiveHeard("");
    convoDryStreakRef.current = 0;
    convoRelaunchRef.current(450);
  }, []);

  // If a previous reply is still being typed, finish it instantly so a
  // new reply (or a new question) never interleaves two timers.
  const finishTypewriterInstantly = useCallback(() => {
    if (typewriterTimerRef.current) {
      window.clearInterval(typewriterTimerRef.current);
      typewriterTimerRef.current = null;
    }
    const rid = revealingIdRef.current;
    if (rid !== null) {
      const full = revealingFullRef.current;
      setMessages((prev) =>
        prev.map((m) => (m.id === rid ? { ...m, text: full } : m)),
      );
      revealingIdRef.current = null;
      setRevealingId(null);
    }
  }, []);

  // Adds an assistant bubble EMPTY and reveals `fullText` word by word,
  // like she is typing it live (Discord-style message in the Community
  // example Valter sent). `onComplete` runs once, after the full text
  // is on screen — that is where the voice speaks the full reply, once.
  // Respects prefers-reduced-motion: the full text appears at once.
  const revealAssistantMessage = useCallback(
    (fullText: string, onComplete?: () => void) => {
      finishTypewriterInstantly();
      const id = idRef.current++;
      revealingFullRef.current = fullText;
      setMessages((prev) => [...prev, { id, role: "assistant", text: "" }]);
      let reduced = false;
      try {
        reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      } catch {
        reduced = false;
      }
      if (reduced || !fullText.trim()) {
        setMessages((prev) =>
          prev.map((m) => (m.id === id ? { ...m, text: fullText } : m)),
        );
        revealingIdRef.current = null;
        setRevealingId(null);
        if (onComplete) window.setTimeout(onComplete, 30);
        return id;
      }
      revealingIdRef.current = id;
      setRevealingId(id);
      const parts = fullText.match(/\S+\s*/g) ?? [fullText];
      // Cap the total reveal at ~2.4s: long replies reveal 2-3 words
      // per tick instead of dragging on.
      const chunk = Math.max(1, Math.ceil(parts.length / 55));
      let idx = 0;
      let current = "";
      const tick = () => {
        const next = Math.min(parts.length, idx + chunk);
        for (let i = idx; i < next; i += 1) current += parts[i] ?? "";
        idx = next;
        const snapshot = current;
        setMessages((prev) =>
          prev.map((m) => (m.id === id ? { ...m, text: snapshot } : m)),
        );
        if (idx >= parts.length) {
          if (typewriterTimerRef.current) {
            window.clearInterval(typewriterTimerRef.current);
            typewriterTimerRef.current = null;
          }
          revealingIdRef.current = null;
          setRevealingId(null);
          if (onComplete) window.setTimeout(onComplete, 40);
        }
      };
      // First word(s) appear right away — she starts "writing" the
      // instant the reply arrives, not after a first tick delay.
      tick();
      if (idx < parts.length) {
        typewriterTimerRef.current = window.setInterval(tick, 45);
      }
      return id;
    },
    [finishTypewriterInstantly],
  );

  const ask = useMutation({
    mutationFn: async (payload: { message: string; history: { role: "user" | "assistant"; content: string }[] }) =>
      await api.askAssistant({
        token,
        message: payload.message,
        history: payload.history,
        // A gramática da resposta acompanha a voz escolhida (Luna/Noah).
        voiceGender: currentVoiceGender,
      }),
    onSuccess: (res) => {
      const text = res.reply;
      // If she proposed removing a value, keep the proposal: the chat
      // shows the SIM/NÃO bar and nothing is deleted until he confirms.
      if (res.pendingRemoval) setPendingRemovalBoth(res.pendingRemoval);
      if (inConvoRef.current) {
        convoPhaseRef.current = "falando";
        setConvoPhase("falando");
      }
      // The reply is typed live, word by word; the voice speaks the
      // FULL text only once, after the typing finishes.
      revealAssistantMessage(text, () => {
        if (inConvoRef.current) {
          speak(text, resumeConvoListening);
        } else if (voiceOnRef.current) {
          speak(text);
        }
      });
    },
    onError: (e) => {
      // A failure still becomes a visible assistant reply in the thread, so
      // the user always gets an answer on screen.
      const raw = e instanceof Error ? e.message : "";
      const text = raw.startsWith("Sessão")
        ? `${raw} Feche a assistente e entre de novo no painel.`
        : "Desculpe, Valter, não consegui responder agora. Confira sua conexão e tente de novo.";
      if (inConvoRef.current) {
        convoPhaseRef.current = "falando";
        setConvoPhase("falando");
      }
      revealAssistantMessage(text, () => {
        if (inConvoRef.current) {
          speak(text, resumeConvoListening);
        }
      });
    },
  });

  // Appends an assistant message and speaks it exactly like an
  // askAssistant reply (voice-conversation loop included). Used by the
  // removal flow, whose answers are produced locally after the delete
  // action runs — askAssistant itself never deletes anything.
  const assistantSay = (rawText: string) => {
    // Resposta gerada aqui no chat: sai no gênero da voz escolhida,
    // igual às que vêm do servidor (ver genderizeLocalText).
    const text = genderizeLocalText(rawText);
    if (inConvoRef.current) {
      convoPhaseRef.current = "falando";
      setConvoPhase("falando");
    }
    revealAssistantMessage(text, () => {
      if (inConvoRef.current) {
        speak(text, resumeConvoListening);
      } else if (voiceOnRef.current) {
        speak(text);
      }
    });
  };

  // Executes a removal Valter has confirmed. The proposal came from
  // askAssistant (pendingRemoval); this runs ONLY after his SIM.
  const doRemoval = useMutation({
    mutationFn: async (p: PendingRemoval) =>
      p.kind === "pagamento"
        ? await api.deletePayment({ token, id: p.id })
        : await api.removePcGamerEntry({ token, id: p.id }),
    onSuccess: (_res, p) => {
      void queryClient.invalidateQueries();
      assistantSay(
        p.kind === "pagamento"
          ? `Pronto, Valter! Removi ${p.label}. Esse valor não está mais cadastrado no painel.`
          : `Pronto, Valter! Tirei ${p.label}. O pagamento continua registrado em Pagamentos e pode ser transferido de novo quando você quiser.`,
      );
    },
    onError: () => {
      assistantSay(
        "Não consegui remover agora, Valter. Confira sua conexão e me peça de novo.",
      );
    },
  });

  // Valter answered a removal proposal — the SIM/NÃO buttons, or
  // "sim"/"não" spoken or typed. Only a SIM deletes anything.
  const answerRemoval = (yes: boolean, viaText?: string) => {
    const pending = pendingRemovalRef.current;
    if (!pending) return;
    // The SIM/NÃO tap (or the send tap behind a typed "sim") is a user
    // gesture: unlock the shared audio element inside it, because the
    // confirmation reply is only spoken after the delete round-trip.
    primeSpeech();
    // Same iPhone rule as the typed path: the confirmation is spoken
    // after the delete round-trip, so the recognizer must not still be
    // holding the audio session in record mode when she answers.
    if (inConvoRef.current) pauseConvoRecognizer();
    setPendingRemovalBoth(null);
    if (viaText) {
      setMessages((prev) => [
        ...prev,
        { id: idRef.current++, role: "user", text: viaText },
      ]);
    }
    if (!yes) {
      assistantSay(
        "Tudo bem, Valter — cancelei e não removi nada. O valor continua cadastrado.",
      );
      return;
    }
    if (inConvoRef.current) {
      convoPhaseRef.current = "pensando";
      setConvoPhase("pensando");
    }
    doRemoval.mutate(pending);
  };

  // ---------------------------------------------------------------------
  // Histórico de conversas — arquivar, limpar, reabrir e apagar
  //
  // Arquivar = guardar a conversa atual na lista de anteriores (só entra
  // no histórico quem já trocou mensagem de verdade; a saudação sozinha
  // não vira conversa guardada). Limpar arquiva antes de começar uma
  // conversa nova, então "limpar" nunca apaga nada sem confirmação — e
  // mesmo confirmado, a conversa continua no histórico até o Valter
  // apagar de vez por lá.
  // ---------------------------------------------------------------------

  const archiveCurrentConvo = (): StoredConvo | null => {
    if (!messages.some((m) => m.role === "user")) return null;
    const convo: StoredConvo = {
      id: `c${Date.now()}`,
      savedAt: Date.now(),
      messages,
    };
    setConvoHistory((h) => [convo, ...h].slice(0, MAX_STORED_CONVOS));
    return convo;
  };

  const resetToGreeting = () => {
    finishTypewriterInstantly();
    stopSpeaking();
    setPendingRemovalBoth(null);
    setMessages(greetingMessages());
    idRef.current = 2;
    stickRef.current = true;
    setShowJumpBtn(false);
  };

  // Botão "Limpar conversa" (depois da confirmação): arquiva a atual e
  // começa uma conversa nova, do zero.
  const clearConversation = () => {
    setConfirmClear(false);
    archiveCurrentConvo();
    resetToGreeting();
    setShowHistory(false);
  };

  // Abrir uma conversa antiga: a atual é arquivada antes (se tiver
  // mensagens de verdade) e a antiga vira a conversa atual — dá para
  // continuar de onde parou, com o histórico enviado à IA como sempre.
  const openStoredConvo = (convo: StoredConvo) => {
    archiveCurrentConvo();
    setConvoHistory((h) => h.filter((c) => c.id !== convo.id));
    finishTypewriterInstantly();
    stopSpeaking();
    setPendingRemovalBoth(null);
    setMessages(convo.messages);
    idRef.current =
      convo.messages.reduce((mx, m) => Math.max(mx, m.id), 0) + 1;
    setConfirmDeleteId(null);
    setShowHistory(false);
    stickRef.current = true;
    setShowJumpBtn(false);
  };

  // Apagar de vez uma conversa do histórico (depois da confirmação na
  // própria linha da conversa).
  const deleteStoredConvo = (id: string) => {
    setConvoHistory((h) => h.filter((c) => c.id !== id));
    setConfirmDeleteId(null);
  };

  // Pauses the hands-free recognizer WITHOUT ending the conversation:
  // it stops capturing and any pending restart is cancelled, and she
  // goes back to listening when the spoken reply ends
  // (resumeConvoListening). This MUST happen before every spoken reply
  // that did not come from the recognizer itself. On the iPhone, while
  // speech recognition is running the audio session stays in RECORD
  // mode: an <audio> reply that starts in that state is routed to the
  // earpiece at a whisper (or ducked to nothing) — the phone looks
  // "mute". The voice path always stopped the recognizer before she
  // answered (in onresult), but the TYPED path never did: Valter typed,
  // sent, and her spoken reply played into a live microphone session —
  // exactly his report ("quando eu escrevo e envio, ela não responde
  // com a voz dela"), persisting after the unlock-clip fix because the
  // clip and the synthesis were never the problem on this path.
  const pauseConvoRecognizer = () => {
    if (convoRestartRef.current) {
      window.clearTimeout(convoRestartRef.current);
      convoRestartRef.current = null;
    }
    try {
      convoRecogRef.current?.stop();
    } catch {
      // already stopped
    }
  };

  const sendText = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text || ask.isPending) return;
      // A pending removal proposal is answered first: an exact "sim"
      // confirms (and only then is anything deleted), an exact "não"
      // cancels, and any other message drops the proposal and is
      // treated as a new question. Exact matching only — a destructive
      // action never fires on a phrase that merely starts with "ok".
      if (pendingRemovalRef.current) {
        const norm = text
          .toLowerCase()
          .replace(/[.!?,;]+/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        const YES = [
          "sim", "s", "pode", "confirmo", "confirma", "confirmar", "isso",
          "ok", "vai", "manda", "quero", "beleza", "pode remover",
          "pode apagar", "pode tirar", "pode excluir", "sim pode",
          "sim confirma", "pode sim",
        ];
        const NO = [
          "não", "nao", "n", "cancela", "cancelar", "deixa", "esquece",
          "para", "não remove", "nao remove", "não apaga", "nao apaga",
          "não tira", "nao tira", "melhor não", "melhor nao",
        ];
        if (YES.includes(norm)) {
          answerRemoval(true, text);
          return;
        }
        if (NO.includes(norm)) {
          answerRemoval(false, text);
          return;
        }
        setPendingRemovalBoth(null);
      }
      setError(null);
      // Enviar uma pergunta sai da tela de histórico/confirmações e a
      // rolagem volta a acompanhar o fim da conversa.
      setShowHistory(false);
      setConfirmClear(false);
      stickRef.current = true;
      setShowJumpBtn(false);
      if (voiceOnRef.current) primeSpeech();
      if (inConvoRef.current) {
        convoPhaseRef.current = "pensando";
        setConvoPhase("pensando");
        // Close the microphone NOW (see pauseConvoRecognizer): her
        // spoken reply must never start while the recognizer holds the
        // iPhone's audio session in record mode, or it comes out in
        // the earpiece and she sounds mute. She resumes listening by
        // herself when the reply finishes (resumeConvoListening is the
        // speak onEnd in ask.onSuccess).
        pauseConvoRecognizer();
      }
      // If the previous reply is still being typed, complete it at
      // once (full text in the history and on screen) before asking.
      const rid = revealingIdRef.current;
      const rfull = revealingFullRef.current;
      finishTypewriterInstantly();
      const history = messages
        .map((m) => (rid !== null && m.id === rid ? { ...m, text: rfull } : m))
        .slice(-10)
        .map((m) => ({ role: m.role, content: m.text }));
      setMessages((prev) => [...prev, { id: idRef.current++, role: "user", text }]);
      setInput("");
      ask.mutate({ message: text, history });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [messages, ask.isPending],
  );
  convoSendRef.current = sendText;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    sendText(input);
  };

  // ---------------------------------------------------------------------
  // Hands-free voice conversation — starts by itself when the chat opens
  //
  // She listens continuously (Web Speech API, pt-BR). Each finished phrase
  // is sent as a question; the reply is spoken aloud and, when she stops
  // speaking, she starts listening again by herself. The recognizer is
  // stopped while she thinks/speaks so she never hears her own voice.
  // In Chrome the browser sends the audio to Google's servers to
  // transcribe it — the panel says so in the chat while the talk is on.
  // ---------------------------------------------------------------------

  const stopConvoRecognizer = () => {
    if (convoRestartRef.current) {
      window.clearTimeout(convoRestartRef.current);
      convoRestartRef.current = null;
    }
    const rec = convoRecogRef.current;
    if (rec) {
      rec.onstart = null;
      rec.onresult = null;
      rec.onend = null;
      rec.onerror = null;
      try {
        rec.abort();
      } catch {
        // already stopped
      }
      convoRecogRef.current = null;
    }
  };

  // Schedules ONE relaunch of the conversation recognizer after a delay,
  // replacing any pending one. The relaunch always builds a FRESH
  // instance (launchConvoRecognizer): a SpeechRecognition instance is
  // never restarted in place anywhere in the conversation loop.
  const scheduleConvoRelaunch = (delayMs: number) => {
    if (convoRestartRef.current) {
      window.clearTimeout(convoRestartRef.current);
    }
    convoRestartRef.current = window.setTimeout(() => {
      convoRestartRef.current = null;
      if (!inConvoRef.current || convoPhaseRef.current !== "ouvindo") return;
      launchConvoRef.current();
    }, delayMs);
  };
  convoRelaunchRef.current = scheduleConvoRelaunch;

  const endConversation = () => {
    inConvoRef.current = false;
    setInConvo(false);
    setLiveHeard("");
    stopConvoRecognizer();
    stopSpeaking();
  };

  // Never leave the microphone listening after the panel unmounts.
  useEffect(
    () => () => {
      inConvoRef.current = false;
      if (typewriterTimerRef.current) {
        window.clearInterval(typewriterTimerRef.current);
        typewriterTimerRef.current = null;
      }
      stopConvoRecognizer();
      stopSpeaking();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Builds a BRAND-NEW recognizer with every handler wired and starts
  // it, discarding the previous instance first. Every listening turn —
  // the first one and every resumption after she speaks — goes through
  // here, so each turn starts from a fresh instance: reusing a stopped
  // SpeechRecognition is unreliable (notably on iOS Safari/WKWebView,
  // where start() on an ended instance can throw or silently never
  // listen again, with no onend ever firing to retry), and that reuse
  // was exactly what killed the microphone after her first reply.
  //
  // Recovery is built in, because on the iPhone the first session after
  // a spoken reply routinely comes up dead while the audio session is
  // still flipping from playback back to record:
  //  - onend NEVER restarts this instance in place (the old code did,
  //    and the restarted instance is the zombie that accepts start()
  //    and then never hears and never ends again). It schedules a
  //    FRESH launch instead, waiting longer after each "dry" session —
  //    one that ended without hearing a word (250ms → 500ms → 1s →
  //    2s) — until a session sticks.
  //  - a watchdog checks ~1.8s after start(): if the session never
  //    actually began (no onstart, no result, no error, no end — the
  //    purest form of the iOS post-speech wedge), the instance is torn
  //    down and a fresh one is launched. Silence while a session IS
  //    live is legitimate and never triggers it: onstart marks the
  //    session as begun.
  //  - if start() itself throws (the previous session is still being
  //    torn down), a fresh launch is retried shortly instead of giving
  //    up on the spot.
  // On iOS, `continuous` stays OFF: Apple's recognizer does not honor
  // it — sessions end per utterance and the relaunch loop above is what
  // keeps her listening, the pattern that actually works there.
  const launchConvoRecognizer = () => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;
    // Drop the previous instance completely: handlers are nulled BEFORE
    // abort() so its pending onend can never schedule a stray restart
    // that would fight the new instance.
    stopConvoRecognizer();
    const rec = new Ctor();
    rec.lang = "pt-BR";
    rec.continuous = !isIOSLike();
    rec.interimResults = true;
    // This session's health, read by its own handlers and the watchdog:
    // began = onstart (or a first result) proved the session is really
    // capturing; heard = it produced at least one result; ended = an
    // error/end already closed it (a relaunch is already scheduled).
    const health = { began: false, heard: false, ended: false, beganAt: 0 };
    rec.onstart = () => {
      health.began = true;
      health.beganAt = Date.now();
    };
    rec.onresult = (ev) => {
      // She only listens while waiting for Valter — never while she is
      // thinking or speaking, so her own voice is never taken as a question.
      if (!inConvoRef.current || convoPhaseRef.current !== "ouvindo") return;
      // A result is proof of life even if onstart was never delivered.
      health.began = true;
      if (!health.beganAt) health.beganAt = Date.now();
      health.heard = true;
      convoDryStreakRef.current = 0;
      let interim = "";
      let finals = "";
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        const r = ev.results[i];
        const t = r?.[0]?.transcript ?? "";
        if (!t) continue;
        if (r?.isFinal) finals += t;
        else interim += t;
      }
      const heard = finals.trim();
      if (heard) {
        setLiveHeard("");
        // Pause listening while she thinks and answers out loud.
        try {
          rec.stop();
        } catch {
          // already stopped
        }
        convoSendRef.current(heard);
      } else if (interim.trim()) {
        setLiveHeard(interim.trim());
      }
    };
    rec.onerror = (ev) => {
      if (!inConvoRef.current) return;
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        health.ended = true;
        reportVoiceError(
          "Microfone",
          `O navegador bloqueou o microfone da conversa por voz (erro: ${ev.error}) — a permissão de microfone foi negada.`,
        );
        endConversation();
        // A caixa de liberação aparece no cartão de voz: botão
        // "Permitir microfone" pede a permissão de novo na hora e, se
        // continuar negada, mostra o passo a passo dos Ajustes.
        setMicBlocked(true);
        setError(
          "O navegador bloqueou o microfone. Toque em “Permitir microfone” aqui embaixo para liberar — eu volto a te ouvir sozinha.",
        );
      } else if (ev.error === "audio-capture") {
        health.ended = true;
        reportVoiceError(
          "Microfone",
          "O reconhecimento de voz não conseguiu acessar o microfone do aparelho (erro: audio-capture).",
        );
        endConversation();
        setError(
          "Não consegui acessar o microfone para te ouvir. Confira o microfone do aparelho e tente de novo.",
        );
      } else if (ev.error === "network") {
        // Não encerra a conversa (o onend religa uma sessão nova), mas
        // a falha fica registrada para o Valter ver no Painel do Bot.
        reportVoiceError(
          "Reconhecimento de voz",
          "Falha de rede no reconhecimento de voz (erro: network) — a sessão foi refeita sozinha.",
        );
      }
      // "no-speech" / "aborted" / "network" are routine here — right
      // after she speaks, iOS aborts the first sessions while the audio
      // session flips back to record. onend follows and relaunches a
      // fresh instance; nothing here gives up on the conversation.
    };
    rec.onend = () => {
      health.ended = true;
      if (!inConvoRef.current || convoPhaseRef.current !== "ouvindo") return;
      // NEVER rec.start() on this same instance (see the note above):
      // relaunch FRESH. A session that ended dry — heard nothing, or
      // died within a few seconds of beginning — grows the wait before
      // the next attempt, so a wedged audio session gets time to
      // recover instead of a tight loop of dead sessions.
      const livedMs = health.beganAt ? Date.now() - health.beganAt : 0;
      if (!health.heard && livedMs < 4000) {
        convoDryStreakRef.current = Math.min(
          convoDryStreakRef.current + 1,
          4,
        );
      } else if (health.heard) {
        convoDryStreakRef.current = 0;
      }
      const delay = Math.min(
        2000,
        250 * 2 ** convoDryStreakRef.current,
      );
      scheduleConvoRelaunch(delay);
    };
    convoRecogRef.current = rec;
    try {
      rec.start();
    } catch {
      // A fresh instance refusing to start (iOS is still tearing the
      // previous session down): retry with another fresh one shortly
      // instead of leaving the conversation deaf.
      reportVoiceError(
        "Reconhecimento de voz",
        "O reconhecimento de voz recusou o início de uma sessão de escuta; uma sessão nova foi tentada sozinha.",
      );
      convoDryStreakRef.current = Math.min(convoDryStreakRef.current + 1, 4);
      scheduleConvoRelaunch(600);
      return;
    }
    // Watchdog — the case with NO events at all: start() was accepted
    // but the session never began and never ended (the iOS zombie).
    // Nothing else would ever retry, so after ~1.8s of total silence
    // from this instance, tear it down and relaunch fresh.
    window.setTimeout(() => {
      if (convoRecogRef.current !== rec) return; // superseded
      if (!inConvoRef.current || convoPhaseRef.current !== "ouvindo") return;
      if (health.began || health.ended) return; // alive, or already recovering
      reportVoiceError(
        "Reconhecimento de voz",
        "Uma sessão de escuta não começou (ficou travada sem nenhum sinal) e foi refeita do zero sozinha.",
      );
      scheduleConvoRelaunch(150);
    }, 1800);
    // Watchdog 2 (só iPhone/iPad) — a sessão que COMEÇOU mas ficou
    // surda: no iOS as sessões são por frase (continuous desligado) e
    // uma sessão viva termina sozinha em poucos segundos, com ou sem
    // fala; uma que passou de ~9s aberta, sem ouvir nada e sem
    // terminar, é uma sessão zumbi — o onstart dela desligava o vigia
    // de cima e nenhum outro caminho a recuperava, que é o retrato do
    // "microfone parou e não volta". Derruba e religa uma nova.
    if (isIOSLike()) {
      window.setTimeout(() => {
        if (convoRecogRef.current !== rec) return; // superseded
        if (!inConvoRef.current || convoPhaseRef.current !== "ouvindo") return;
        if (!health.began || health.heard || health.ended) return;
        health.ended = true;
        reportVoiceError(
          "Reconhecimento de voz",
          "Uma sessão de escuta começou, mas não ouviu nada e ficou travada aberta; ela foi encerrada e uma nova foi ligada sozinha.",
        );
        stopConvoRecognizer();
        scheduleConvoRelaunch(300);
      }, 9000);
    }
  };
  launchConvoRef.current = launchConvoRecognizer;

  // Pedido do Valter: ao ABRIR a assistente, a permissão do microfone é
  // pedida NA HORA — a caixa do navegador para aceitar o microfone
  // aparece assim que o chat abre, sem ele precisar ativar a conversa
  // por voz primeiro. O pedido é um getUserMedia curto: aceitou, o
  // microfone é solto na hora e a conversa por voz começa liberada
  // (startConversation); negou (ou o navegador já tinha a permissão
  // negada), a conversa NÃO começa e a caixa "Microfone bloqueado"
  // aparece no cartão de voz, com o botão "Permitir microfone" e o
  // passo a passo dos Ajustes. Sem getUserMedia neste navegador, segue
  // o caminho de sempre: o próprio reconhecimento de voz pede o
  // microfone ao começar a ouvir. No iPhone o pedido é sequencial —
  // as faixas são paradas ANTES de o reconhecedor ligar — então ele
  // nunca disputa a captura única de áudio com a escuta (a corrida que
  // matava o microfone era a da onda, que pedia DURANTE a conversa).
  const requestMicOnOpen = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      startConversation();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      stream.getTracks().forEach((t) => t.stop());
      // O chat pode ter sido fechado enquanto a caixa de permissão do
      // navegador estava na tela: nesse caso nada é ligado.
      if (!openRef.current) return;
      setMicBlocked(false);
      startConversation();
    } catch {
      if (!openRef.current) return;
      reportVoiceError(
        "Microfone",
        "O navegador bloqueou o microfone ao abrir a assistente (erro: not-allowed) — a permissão de microfone foi negada.",
      );
      setMicBlocked(true);
      setError(
        "O navegador bloqueou o microfone. Toque em “Permitir microfone” aqui embaixo para liberar — eu volto a te ouvir sozinha.",
      );
    }
  };

  const startConversation = () => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      reportVoiceError(
        "Reconhecimento de voz",
        "Este navegador não oferece reconhecimento de voz, então a conversa por voz não pôde começar.",
      );
      setError(
        "Este navegador não permite conversar por voz aqui. Escreva sua pergunta aqui embaixo.",
      );
      return;
    }
    setError(null);
    setMicBlocked(false);
    stopSpeaking();
    // Conversation replies are always spoken, whatever the voice toggle says.
    primeSpeech();
    inConvoRef.current = true;
    convoPhaseRef.current = "ouvindo";
    setConvoPhase("ouvindo");
    setLiveHeard("");
    setInConvo(true);
    launchConvoRecognizer();
  };

  return (
    <>
      {/* Sem botão flutuante: a assistente mora no trilho vertical de
          ícones da esquerda (App.tsx), junto dos ícones estilo Discord —
          tocar no ícone dela lá incrementa openSignal e abre este chat. */}

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(6.5rem+env(safe-area-inset-bottom))] backdrop-blur-sm sm:px-6 lg:py-6"
          role="dialog"
          aria-modal="true"
          aria-label="Assistente virtual"
          onClick={() => setOpen(false)}
        >
          {/* Janela flutuante do BOT + IA (correção de tamanho pedida pelo
              Valter): centralizada, NUNCA em tela cheia — largura máxima
              de 400px (420px em telas maiores) e altura limitada a 600px
              (640px no computador), sempre dentro da área útil definida
              pelo padding do fundo: no celular o padding de baixo
              (6,5rem + safe-area) mantém a janela ACIMA da barra inferior
              do app, sem cobri-la, e o de cima respeita o notch. O
              conteúdo rola por dentro (mensagens + perguntas rápidas);
              cabeçalho, cartão de voz e campo de escrita ficam fixos. */}
          <div
            className="relative flex h-full max-h-[600px] w-full max-w-[400px] flex-col overflow-hidden rounded-[24px] border border-[rgba(96,120,255,0.55)] bg-[#05050f] shadow-[0_0_0_1px_rgba(168,85,247,0.25),0_0_45px_rgba(88,101,242,0.35),0_0_90px_rgba(168,85,247,0.18)] sm:max-w-[420px] lg:max-h-[640px]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Brilho neon decorativo do topo (azul elétrico → roxo),
                atrás de tudo, sem interceptar toques. */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(ellipse_at_top_left,rgba(37,99,255,0.35),transparent_60%),radial-gradient(ellipse_at_top_right,rgba(168,85,247,0.30),transparent_60%)]"
              aria-hidden
            />
            {/* Header — compacto e em UMA linha no celular: avatar redondo
                pequeno (não o logo largo, que espremia tudo), nome sem
                quebrar, status truncado em uma linha e os botões de
                engrenagem e X sempre inteiros e visíveis à direita. */}
            <div className="relative flex shrink-0 items-center gap-2.5 border-b border-[rgba(96,120,255,0.35)] bg-[rgba(10,10,30,0.72)] px-3 py-2.5">
              <img
                src={logoUrl}
                alt="SOCIAL PRIME BR — TV Ao Vivo"
                className="h-11 w-11 shrink-0 rounded-full border border-[rgba(88,101,242,0.55)] object-cover shadow-[0_0_14px_rgba(88,101,242,0.35)]"
              />
              <div className="min-w-0 flex-1 leading-tight">
                <p className="flex flex-nowrap items-center gap-1.5 font-display text-[17px] font-bold tracking-wide whitespace-nowrap text-white">
                  <span className="truncate">
                    SOCIAL <span className="text-[#949cf7]">PRIME BR</span>
                  </span>
                  <BotTag />
                </p>
                <p className="mt-0.5 flex items-center gap-1.5 text-[11px] whitespace-nowrap text-[var(--dim)]">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full bg-[#22e07a] shadow-[0_0_8px_rgba(34,224,122,0.9)] ${inConvo ? "animate-pulse" : ""}`}
                    aria-hidden
                  />
                  {inConvo && (
                    <span
                      className="voice-wave-live flex h-3 shrink-0 items-end gap-[2px]"
                      aria-hidden
                    >
                      {[70, 100, 55].map((h, i) => (
                        <span
                          key={i}
                          className="voice-wave-bar w-[3px]"
                          style={{
                            height: `${h}%`,
                            background:
                              convoPhase === "pensando"
                                ? "#f0b232"
                                : convoPhase === "falando"
                                  ? "#c4b5fd"
                                  : "#22e07a",
                            animationDelay: `${i * 130}ms`,
                            animationDuration: "720ms",
                          }}
                        />
                      ))}
                    </span>
                  )}
                  <span className="truncate">
                    {inConvo
                      ? convoPhase === "ouvindo"
                        ? "Conversa por voz · ouvindo você…"
                        : convoPhase === "pensando"
                          ? "Conversa por voz · pensando…"
                          : "Conversa por voz · respondendo…"
                      : voiceOn
                        ? "Online · responde com voz em português"
                        : "Online · voz desligada na engrenagem"}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                aria-label="Configurações da assistente"
                aria-expanded={showSettings}
                title="Configurações da assistente"
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border transition ${
                  showSettings
                    ? "border-[rgba(88,101,242,0.8)] bg-[rgba(88,101,242,0.22)] text-white shadow-[0_0_12px_rgba(88,101,242,0.35)]"
                    : "border-[var(--border)] text-[#b3b3d1] hover:border-[rgba(88,101,242,0.6)] hover:bg-[rgba(88,101,242,0.14)] hover:text-white"
                }`}
              >
                <Settings className="h-5 w-5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fechar assistente"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border border-[var(--border)] text-[#b3b3d1] transition hover:border-[rgba(242,63,67,0.6)] hover:bg-[rgba(242,63,67,0.14)] hover:text-white"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>

            {/* Settings — gear panel: every voice control lives in here so
                the chat header stays clean and the messages get the room. */}
            {showSettings && (
              <div
                className="relative max-h-[45%] shrink-0 vscroll overflow-y-auto border-b border-[rgba(96,120,255,0.35)] bg-[#0a0a1e] px-4 py-3"
                role="region"
                aria-label="Configurações da assistente"
              >
                <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold tracking-[0.04em] text-[var(--dim)] uppercase">
                  <Settings className="h-3.5 w-3.5" aria-hidden />
                  Configurações
                </p>

                {/* Voice on/off */}
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1 leading-tight">
                    <p className="text-[15px] font-semibold text-white">
                      Voz das respostas
                    </p>
                    <p className="text-xs text-[var(--dim)]">
                      {inConvo
                        ? "Conversa por voz ativa: eu ouço, respondo falando e volto a ouvir sozinha."
                        : voiceOn
                          ? "Ligada: eu leio minhas respostas em voz alta."
                          : "Desligada: minhas respostas aparecem só em texto."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleVoice}
                    aria-label={voiceOn ? "Desligar a voz da assistente" : "Ligar a voz da assistente"}
                    aria-pressed={voiceOn}
                    title={voiceOn ? "Voz ligada — toque para desligar" : "Voz desligada — toque para ligar"}
                    className={`flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-bold transition ${
                      voiceOn
                        ? "border-[rgba(34,224,122,0.5)] bg-[rgba(34,224,122,0.12)] text-[#22e07a]"
                        : "border-[var(--border)] bg-[#101024] text-[var(--dim)] hover:text-white"
                    }`}
                  >
                    {voiceOn ? (
                      <Volume2 className="h-4.5 w-4.5" aria-hidden />
                    ) : (
                      <VolumeX className="h-4.5 w-4.5" aria-hidden />
                    )}
                    {voiceOn ? "Ligada" : "Desligada"}
                  </button>
                </div>

                {/* Voice choice — Luna (feminina) ou Noah (masculina), fica salva */}
                <p className="mt-4 mb-1.5 text-[11px] font-bold tracking-[0.04em] text-[var(--dim)] uppercase">
                  Voz da assistente — toque para escolher
                </p>
                <div
                  className="grid grid-cols-2 gap-2"
                  role="group"
                  aria-label="Escolher a voz da assistente: Luna ou Noah"
                >
                  <button
                    type="button"
                    onClick={() => chooseVoiceGender("feminina")}
                    aria-pressed={voiceGender === "feminina"}
                    className={`flex items-center justify-center gap-2 rounded-[10px] border px-3 py-2.5 text-[15px] font-bold transition ${
                      voiceGender === "feminina"
                        ? "border-[rgba(88,101,242,0.8)] bg-[rgba(88,101,242,0.22)] text-white shadow-[0_0_12px_rgba(88,101,242,0.35)]"
                        : "border-[var(--border)] bg-[#101024] text-[var(--dim)] hover:text-white"
                    }`}
                  >
                    <Venus className="h-5 w-5 shrink-0" aria-hidden />
                    Luna
                  </button>
                  <button
                    type="button"
                    onClick={() => chooseVoiceGender("masculina")}
                    aria-pressed={voiceGender === "masculina"}
                    className={`flex items-center justify-center gap-2 rounded-[10px] border px-3 py-2.5 text-[15px] font-bold transition ${
                      voiceGender === "masculina"
                        ? "border-[rgba(0,194,168,0.8)] bg-[rgba(0,194,168,0.18)] text-white shadow-[0_0_12px_rgba(0,194,168,0.3)]"
                        : "border-[var(--border)] bg-[#101024] text-[var(--dim)] hover:text-white"
                    }`}
                  >
                    <Mars className="h-5 w-5 shrink-0" aria-hidden />
                    Noah
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-[var(--dim)]">
                  {panelVoiceOk
                    ? `Quem vai falar: ${VOICE_DISPLAY_NAMES[voiceGender]} — a voz ${voiceGender} da SOCIAL PRIME BR, gerada pelo painel — uma voz ${voiceGender} de verdade, igual em qualquer aparelho. Sua escolha fica salva.`
                    : voiceInfo?.matched && voiceInfo.name
                      ? `Quem vai falar: ${voiceInfo.name} — a voz ${VOICE_DISPLAY_NAMES[voiceGender]} do aparelho. Sua escolha fica salva.`
                      : voiceInfo?.name
                        ? `Este aparelho não tem a voz ${VOICE_DISPLAY_NAMES[voiceGender]} em português — falo com a voz disponível no tom ${voiceGender === "masculina" ? "mais grave" : "mais agudo"}. Sua escolha fica salva.`
                        : "Sua escolha fica salva neste aparelho."}
                </p>

                {/* Conversa — histórico e limpar (com confirmação) */}
                <p className="mt-4 mb-1.5 text-[11px] font-bold tracking-[0.04em] text-[var(--dim)] uppercase">
                  Conversa
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSettings(false);
                      setShowHistory(true);
                    }}
                    className="flex items-center justify-center gap-2 rounded-[10px] border border-[var(--border)] bg-[#101024] px-3 py-2.5 text-[13.5px] font-bold text-[#c9c9ec] transition hover:border-[rgba(88,101,242,0.6)] hover:text-white"
                  >
                    <History className="h-4.5 w-4.5 shrink-0" aria-hidden />
                    Anteriores ({convoHistory.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSettings(false);
                      setConfirmClear(true);
                    }}
                    disabled={!messages.some((m) => m.role === "user")}
                    className="flex items-center justify-center gap-2 rounded-[10px] border border-[var(--border)] bg-[#101024] px-3 py-2.5 text-[13.5px] font-bold text-[#c9c9ec] transition hover:border-[rgba(242,63,67,0.6)] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 className="h-4.5 w-4.5 shrink-0" aria-hidden />
                    Limpar conversa
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-[var(--dim)]">
                  A conversa atual fica salva neste aparelho e as anteriores
                  ficam no histórico, organizadas por data. Limpar guarda a
                  conversa atual no histórico antes de começar uma nova.
                </p>

                {/* Erros da conversa por voz — o mesmo registro do Painel
                    do Bot (kind "erro_voz"), espelhado aqui nas
                    Configurações da IA a pedido do Valter: se o microfone,
                    o reconhecimento de voz, a fala da assistente, a
                    permissão, a captura de áudio ou a rede falhar, o erro
                    aparece aqui com o que falhou, a mensagem e a data/hora. */}
                <p className="mt-4 mb-1.5 flex items-center gap-1.5 text-[11px] font-bold tracking-[0.04em] text-[var(--dim)] uppercase">
                  <Mic className="h-3.5 w-3.5 text-[#ff8589]" aria-hidden />
                  Erros da conversa por voz
                  {totalVoiceErrors > 0 && (
                    <span className="rounded-full bg-[rgba(242,63,67,0.18)] px-2 py-0.5 text-[11px] font-bold text-[#ff8589] normal-case">
                      {totalVoiceErrors}
                    </span>
                  )}
                </p>
                {/* Se algum erro registrado é o microfone bloqueado, a
                    caixa de liberação aparece aqui também: botão
                    "Permitir microfone" + passo a passo dos Ajustes. */}
                {voiceErrors.some((ev) => isMicBlockedError(ev.detail)) && (
                  <div className="mb-2">
                    <MicPermissionFix
                      onGranted={() => {
                        setMicBlocked(false);
                        setError(null);
                      }}
                    />
                  </div>
                )}
                {botStateQuery.isPending ? (
                  <p className="text-xs text-[var(--dim)]">Carregando…</p>
                ) : voiceErrors.length === 0 ? (
                  <p className="rounded-[10px] border border-[var(--border)] bg-[#101024] px-3 py-2.5 text-xs leading-relaxed text-[var(--dim)]">
                    Nenhum erro de voz registrado. Se o microfone, o
                    reconhecimento de voz ou a fala da assistente falhar
                    durante a conversa por voz, o erro aparece aqui — e
                    também no Painel do Bot.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {voiceErrors.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-[10px] border border-[rgba(242,63,67,0.35)] bg-[rgba(242,63,67,0.08)] px-3 py-2.5"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-[4px] bg-[#f23f43] px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                            Erro de voz
                          </span>
                          <span className="text-[13px] font-bold text-white">
                            {ev.trigger}
                          </span>
                          <span className="text-[11px] text-[var(--dim)]">
                            {voiceErrorDateTime(ev.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-[13px] leading-snug whitespace-pre-wrap text-white">
                          {ev.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Messages / Histórico de conversas — a área do meio troca
                entre a conversa atual e a lista de conversas anteriores;
                o cabeçalho, o cartão de voz e o campo de escrita ficam
                sempre visíveis dos dois jeitos. */}
            <div className="relative flex min-h-0 flex-1 flex-col">
            {showHistory ? (
              <div
                className="relative min-h-[7rem] flex-1 vscroll overflow-y-auto px-4 py-4"
                role="region"
                aria-label="Histórico de conversas"
              >
                <div className="mb-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowHistory(false)}
                    aria-label="Voltar para a conversa atual"
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] border border-[var(--border)] text-[#b3b3d1] transition hover:border-[rgba(88,101,242,0.6)] hover:text-white"
                  >
                    <ChevronLeft className="h-5 w-5" aria-hidden />
                  </button>
                  <p className="flex items-center gap-1.5 font-display text-[16px] font-bold tracking-wide text-white">
                    <History className="h-4.5 w-4.5 text-[#949cf7]" aria-hidden />
                    Conversas anteriores
                  </p>
                </div>
                {convoHistory.length === 0 ? (
                  <p className="rounded-[14px] border border-[rgba(96,120,255,0.3)] bg-[rgba(16,16,40,0.85)] px-3.5 py-3 text-sm leading-relaxed text-[var(--dim)]">
                    Nenhuma conversa anterior guardada ainda. Quando você
                    limpar a conversa ou abrir uma antiga, ela aparece aqui,
                    organizada por data — e dá para continuar de onde parou.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {(() => {
                      const groups: { label: string; items: StoredConvo[] }[] =
                        [];
                      for (const c of convoHistory) {
                        const label = dayLabel(c.savedAt);
                        const last = groups[groups.length - 1];
                        if (last && last.label === label) last.items.push(c);
                        else groups.push({ label, items: [c] });
                      }
                      return groups.map((g) => (
                        <div key={g.label}>
                          <p className="mb-2 px-0.5 text-[11px] font-bold tracking-[0.05em] text-[#949cf7] uppercase">
                            {g.label}
                          </p>
                          <div className="space-y-2">
                            {g.items.map((c) => {
                              const firstQuestion = c.messages.find(
                                (m) => m.role === "user",
                              );
                              return (
                                <div
                                  key={c.id}
                                  className="rounded-[14px] border border-[rgba(96,120,255,0.35)] bg-[rgba(16,16,40,0.85)] px-3.5 py-3 shadow-[0_2px_10px_rgba(0,0,0,0.3)]"
                                >
                                  <p className="truncate text-sm font-semibold text-white">
                                    {firstQuestion
                                      ? firstQuestion.text
                                      : "Conversa com a assistente"}
                                  </p>
                                  <p className="mt-0.5 text-xs text-[var(--dim)]">
                                    {timeLabel(c.savedAt)} · {c.messages.length}{" "}
                                    {c.messages.length === 1
                                      ? "mensagem"
                                      : "mensagens"}
                                  </p>
                                  <div className="mt-2.5 flex gap-2">
                                    <button
                                      type="button"
                                      onClick={() => openStoredConvo(c)}
                                      className="flex-1 rounded-[10px] bg-gradient-to-r from-[#2563ff] to-[#7c3aed] px-3 py-2 text-[13px] font-bold text-white shadow-[0_0_12px_rgba(88,101,242,0.35)] transition hover:brightness-110"
                                    >
                                      Abrir e continuar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(c.id)}
                                      aria-label="Apagar esta conversa do histórico"
                                      className="grid w-10 place-items-center rounded-[10px] border border-[var(--border)] text-[#b3b3d1] transition hover:border-[rgba(242,63,67,0.6)] hover:text-white"
                                    >
                                      <Trash2 className="h-4.5 w-4.5" aria-hidden />
                                    </button>
                                  </div>
                                  {confirmDeleteId === c.id && (
                                    <div className="mt-2 flex items-center gap-2 rounded-[10px] bg-[rgba(242,63,67,0.12)] px-2.5 py-2">
                                      <p className="min-w-0 flex-1 text-xs leading-snug text-[#ffb3ba]">
                                        Apagar de vez esta conversa?
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() => deleteStoredConvo(c.id)}
                                        className="shrink-0 rounded-[8px] bg-[#f23f43] px-2.5 py-1.5 text-xs font-bold text-white transition hover:brightness-110"
                                      >
                                        Apagar
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="shrink-0 rounded-[8px] border border-[var(--border)] px-2.5 py-1.5 text-xs font-bold text-[#e9e9f6] transition hover:text-white"
                                      >
                                        Não
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ));
                    })()}
                  </div>
                )}
              </div>
            ) : (
            <div ref={scrollRef} onScroll={handleMessagesScroll} className="relative min-h-[7rem] flex-1 space-y-3 vscroll overflow-y-auto px-4 py-4">
              {/* Herói da central (visual da referência): avatar com anel
                  neon, balão de boas-vindas e status online. Aparece
                  enquanto a conversa ainda não começou — a mensagem de
                  saudação continua no histórico, só não duplica na tela. */}
              {messages.length <= 1 && (
                <div className="pb-1">
                  <div className="flex items-start gap-3">
                    <div className="relative shrink-0">
                      <span
                        className="absolute -inset-1.5 rounded-full bg-[conic-gradient(from_120deg,#2563ff,#a855f7,#ec4899,#2563ff)] opacity-70 blur-[6px]"
                        aria-hidden
                      />
                      <img
                        src={logoUrl}
                        alt="SOCIAL PRIME BR"
                        className="relative h-[74px] w-[74px] rounded-full border-2 border-[rgba(120,140,255,0.8)] object-cover shadow-[0_0_22px_rgba(88,101,242,0.55)]"
                      />
                      <span
                        className="absolute right-0.5 bottom-0.5 h-3.5 w-3.5 rounded-full border-2 border-[#05050f] bg-[#22e07a]"
                        aria-hidden
                      />
                    </div>
                    <div className="relative min-w-0 flex-1 rounded-[16px] rounded-tl-[4px] border border-[rgba(96,120,255,0.5)] bg-[rgba(16,16,40,0.9)] px-3.5 py-3 shadow-[0_0_18px_rgba(88,101,242,0.25)]">
                      <AudioLines className="h-4 w-4 text-[#a78bfa]" aria-hidden />
                      <p className="mt-1.5 text-[15px] leading-snug text-white">
                        Olá, seja bem-vindo(a) ao{" "}
                        <strong className="font-display tracking-wide">
                          SOCIAL PRIME BR!
                        </strong>{" "}
                        👑
                      </p>
                      <p className="mt-0.5 text-[15px] leading-snug text-[#c9c9ec]">
                        Como posso te ajudar hoje?
                      </p>
                    </div>
                  </div>
                  <p className="mt-2.5 flex items-center gap-1.5 pl-1 text-[13px] text-[var(--dim)]">
                    <span className="h-2 w-2 rounded-full bg-[#22e07a]" aria-hidden />
                    Assistente Virtual{" "}
                    <span className="font-bold text-[#22e07a]">Online</span>
                    <span aria-hidden>·</span>
                    <span>Bot + IA, um sistema só</span>
                  </p>
                </div>
              )}
              {messages.map((m) =>
                messages.length <= 1 && m.id === 1 ? null :
                m.role === "user" ? (
                  <div key={m.id} className="msg-in flex justify-end">
                    <div className="max-w-[85%] rounded-[16px] rounded-br-[4px] bg-gradient-to-b from-[#5865f2] to-[#4752c4] px-3.5 py-2.5 text-[15px] leading-relaxed break-words text-white shadow-[0_4px_14px_rgba(71,82,196,0.35)]">
                      {m.text}
                    </div>
                  </div>
                ) : (
                  <div key={m.id} className="msg-in flex items-start gap-2">
                    <img
                      src={logoUrl}
                      alt="SOCIAL PRIME BR"
                      className="mt-0.5 h-9 w-9 shrink-0 rounded-full border border-[rgba(88,101,242,0.5)] object-cover"
                    />
                    <div className="max-w-[85%] min-w-0 rounded-[16px] rounded-bl-[4px] border border-[rgba(96,120,255,0.35)] bg-[#101024] px-3.5 py-2.5 text-[15px] leading-relaxed break-words text-white shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
                      <p className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[13px] font-bold text-[#949cf7]">
                        <span>SOCIAL PRIME BR</span>
                        <BotTag />
                        {revealingId === m.id && (
                          <span className="text-[11px] font-semibold text-[var(--dim)] normal-case">
                            digitando…
                          </span>
                        )}
                      </p>
                      {revealingId === m.id ? (
                        <p className="whitespace-pre-wrap">
                          {m.text}
                          <span className="typewriter-cursor" aria-hidden />
                        </p>
                      ) : (
                        <RichReply text={m.text} names={clientNames} />
                      )}
                      {revealingId !== m.id && (
                        <button
                          type="button"
                          onClick={() => {
                            // This tap IS a user gesture: (re)unlock the
                            // shared audio element inside it before the
                            // async synthesis returns, or iOS can block
                            // the playback and the button looks dead.
                            primeSpeech();
                            if (inConvoRef.current) {
                              // Same iPhone rule as the typed path:
                              // close the microphone before she speaks,
                              // or the reply plays into the earpiece
                              // while the recognizer holds the audio
                              // session — and she goes back to listening
                              // by herself when this playback ends.
                              pauseConvoRecognizer();
                              convoPhaseRef.current = "falando";
                              setConvoPhase("falando");
                              speak(m.text, resumeConvoListening);
                            } else {
                              speak(m.text);
                            }
                          }}
                          aria-label="Ouvir esta resposta em voz alta"
                          className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#22e07a] transition hover:brightness-110"
                        >
                          <Volume2 className="h-3.5 w-3.5" aria-hidden /> Ouvir
                        </button>
                      )}
                    </div>
                  </div>
                ),
              )}
              {(ask.isPending || doRemoval.isPending) && revealingId === null && (
                <div className="flex items-start gap-2" role="status" aria-live="polite" aria-label="SOCIAL PRIME BR está digitando">
                  <img
                    src={logoUrl}
                    alt="SOCIAL PRIME BR"
                    className="mt-0.5 h-9 w-9 shrink-0 animate-pulse rounded-full border border-[rgba(88,101,242,0.5)] object-cover"
                  />
                  <div className="rounded-[14px] rounded-bl-[4px] border border-[var(--border)] bg-[#101024] px-3.5 py-2.5 text-sm text-[var(--dim)]">
                    <span className="mb-1 flex flex-wrap items-center gap-1.5 text-[13px] font-bold text-[#949cf7]">
                      <span>SOCIAL PRIME BR</span>
                      <BotTag />
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span>SOCIAL PRIME BR está digitando</span>
                      <span className="typing-dots" aria-hidden>
                        <span />
                        <span />
                        <span />
                      </span>
                    </span>
                  </div>
                </div>
              )}
              {error && (
                <p role="alert" className="rounded-[10px] bg-[rgba(255,71,87,0.12)] px-3 py-2 text-sm text-[#ff8a94]">
                  {error}
                </p>
              )}
              {/* Âncora do fim da conversa: a rolagem automática para
                  aqui, na última mensagem. */}
              <div ref={messagesEndRef} aria-hidden />

              {/* Perguntas rápidas — grade 2×3 da referência: cada cartão
                  pergunta de verdade para a IA, que responde com os dados
                  reais do painel. Elas moram DENTRO da área de rolagem
                  (logo abaixo da conversa) para a janela poder ser menor
                  sem cortar nada: com a conversa longa, elas sobem junto
                  e voltam ao tocar/rolar para cima. As sugestões antigas
                  continuam como atalhos menores logo abaixo da grade. */}
              <div className="border-t border-[rgba(96,120,255,0.25)] pt-3" aria-label="Perguntas rápidas">
                <p className="mb-2 flex items-center gap-1.5 px-0.5 text-[12px] font-bold tracking-[0.05em] text-white uppercase">
                  <Zap className="h-4 w-4 text-[#22d3ee]" aria-hidden />
                  Perguntas rápidas
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {QUICK_QUESTIONS.map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => sendText(q.question)}
                      disabled={ask.isPending}
                      className="flex min-h-[3rem] items-center gap-2.5 rounded-[14px] border border-[rgba(96,120,255,0.45)] bg-[rgba(20,20,48,0.85)] px-3 py-2.5 text-left text-[13.5px] leading-tight font-semibold text-[#e9e9f6] shadow-[0_0_10px_rgba(88,101,242,0.15)] transition hover:border-[rgba(120,140,255,0.8)] hover:bg-[rgba(38,38,84,0.9)] disabled:opacity-50"
                    >
                      <q.icon className={`h-5 w-5 shrink-0 ${q.iconClass}`} aria-hidden />
                      <span>{q.label}</span>
                    </button>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {EXTRA_SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => sendText(s)}
                      disabled={ask.isPending}
                      className="rounded-full border border-[rgba(88,101,242,0.4)] bg-[rgba(88,101,242,0.08)] px-3 py-1.5 text-xs font-semibold text-[#c9c9ec] transition hover:bg-[rgba(88,101,242,0.18)] hover:text-white disabled:opacity-50"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            )}
            {showJumpBtn && !showHistory && (
              <button
                type="button"
                onClick={jumpToLatest}
                aria-label="Ir para as mensagens mais novas"
                className="absolute right-3 bottom-3 z-10 flex items-center gap-1.5 rounded-full border border-[rgba(120,140,255,0.6)] bg-[rgba(20,20,52,0.95)] px-3 py-2 text-xs font-bold text-white shadow-[0_0_16px_rgba(88,101,242,0.45)] transition hover:brightness-125"
              >
                <ArrowDown className="h-4 w-4" aria-hidden />
                Novas mensagens
              </button>
            )}
            </div>

            {/* Cartão de voz da central — microfone animado, onda sonora
                que reage à voz e indicadores de fase (ouvindo /
                processando / respondendo). A conversa começa sozinha
                quando o chat abre; o botão Encerrar para tudo. */}
            <div className="relative shrink-0 border-t border-[rgba(96,120,255,0.35)] bg-[rgba(8,8,24,0.85)] px-3 pt-2.5">
              {/* Microfone bloqueado (not-allowed): a liberação mora aqui,
                  dentro da conversa por voz — botão "Permitir microfone"
                  pede a permissão de novo e, se continuar negada, o passo
                  a passo dos Ajustes do iPhone aparece na própria caixa.
                  Liberou, a conversa recomeça sozinha. */}
              {micBlocked && !inConvo && (
                <div className="mb-2.5">
                  <MicPermissionFix
                    initialDenied
                    onGranted={() => {
                      setMicBlocked(false);
                      setError(null);
                      startConversation();
                    }}
                  />
                </div>
              )}
              {!inConvo ? (
                <div className="rounded-[16px] border border-[rgba(96,120,255,0.4)] bg-[rgba(14,14,36,0.9)] px-3.5 py-3">
                  <p className="text-center text-[13px] leading-snug text-[var(--dim)]" role="status">
                    {speechSupported
                      ? "Conversa por voz encerrada — escreva sua pergunta ou toque abaixo para eu voltar a te ouvir."
                      : "Neste navegador a conversa por voz não está disponível — escreva sua pergunta aqui embaixo."}
                  </p>
                  {speechSupported && (
                    <button
                      type="button"
                      onClick={startConversation}
                      className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#2563ff] to-[#a855f7] px-4 py-2.5 text-sm font-bold text-white shadow-[0_0_16px_rgba(88,101,242,0.45)] transition hover:brightness-110"
                    >
                      <Mic className="h-4.5 w-4.5" aria-hidden />
                      Iniciar conversa por voz
                    </button>
                  )}
                </div>
              ) : (
                <div
                  className="rounded-[16px] border border-[rgba(96,120,255,0.5)] bg-[rgba(14,14,36,0.92)] px-3.5 py-3 shadow-[0_0_20px_rgba(88,101,242,0.22)]"
                  role="status"
                  aria-live="polite"
                >
                  <div className="flex items-center gap-3">
                    <span className="relative grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#2bd95e] to-[#0f9d3e] text-white shadow-[0_0_18px_rgba(34,224,122,0.5)]">
                      <Mic className="h-6 w-6" aria-hidden />
                      {convoPhase === "ouvindo" && (
                        <>
                          <span className="absolute inset-0 animate-ping rounded-full bg-[rgba(34,224,122,0.35)]" aria-hidden />
                          <span className="absolute -inset-1.5 animate-pulse rounded-full border border-[rgba(34,224,122,0.5)]" aria-hidden />
                        </>
                      )}
                      {convoPhase === "falando" && (
                        <span className="absolute -inset-1.5 animate-pulse rounded-full border border-[rgba(168,85,247,0.55)]" aria-hidden />
                      )}
                    </span>
                    <div className="min-w-0 flex-1 leading-tight">
                      <p className="flex items-center gap-2 text-[16px] font-bold text-white">
                        {convoPhase === "ouvindo"
                          ? "Ouvindo você…"
                          : convoPhase === "pensando"
                            ? "Processando…"
                            : "Respondendo…"}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase ${
                            convoPhase === "ouvindo"
                              ? "bg-[rgba(34,224,122,0.18)] text-[#22e07a]"
                              : convoPhase === "pensando"
                                ? "bg-[rgba(240,178,50,0.18)] text-[#f0b232]"
                                : "bg-[rgba(168,85,247,0.22)] text-[#c4b5fd]"
                          }`}
                        >
                          {convoPhase === "ouvindo"
                            ? "IA ouvindo"
                            : convoPhase === "pensando"
                              ? "IA processando"
                              : "IA respondendo"}
                        </span>
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[var(--dim)]">
                        {convoPhase === "ouvindo"
                          ? liveHeard
                            ? `Ouvindo: “${liveHeard}”`
                            : "Fale sua pergunta…"
                          : convoPhase === "pensando"
                            ? "Consultando os dados reais do seu painel…"
                            : "Respondendo em texto e voz — depois volto a te ouvir."}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={endConversation}
                      aria-label="Encerrar a conversa por voz"
                      className="flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-b from-[#ff5f6d] to-[#e11d2e] px-3.5 py-2.5 text-sm font-bold text-white shadow-[0_0_16px_rgba(242,63,67,0.45)] transition hover:brightness-110"
                    >
                      <X className="h-4.5 w-4.5" aria-hidden />
                      Encerrar
                    </button>
                  </div>
                  <VoiceWave mode={convoPhase} />
                </div>
              )}
              {inConvo && (
                <p className="flex items-start gap-1.5 px-1 pt-2 text-left text-[11px] leading-snug text-[var(--dim)]">
                  <Info className="mt-px h-3.5 w-3.5 shrink-0 text-[#38bdf8]" aria-hidden />
                  <span>
                    No Chrome, o áudio da sua fala vai aos servidores do Google para virar texto — é assim que eu te entendo.
                  </span>
                </p>
              )}
            </div>

            {/* Removal confirmation — visible only while the assistant
                waits for Valter to confirm removing a value she found.
                Nothing is deleted until he taps SIM (or says "sim"). */}
            {pendingRemoval && (
              <div
                className="border-t border-[rgba(240,178,50,0.45)] bg-[rgba(240,178,50,0.10)] px-3 py-3"
                role="alertdialog"
                aria-label="Confirmar remoção de valor"
              >
                <p className="text-[13px] leading-snug text-[#ffe1a8]">
                  Remover <strong className="text-white">{pendingRemoval.label}</strong>?
                  Toque em SIM para remover — ou cancele e nada é apagado.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => answerRemoval(true)}
                    disabled={doRemoval.isPending}
                    className="flex-1 rounded-[10px] bg-[#f23f43] px-3 py-2.5 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-50"
                  >
                    {doRemoval.isPending ? "Removendo…" : "Sim, remover"}
                  </button>
                  <button
                    type="button"
                    onClick={() => answerRemoval(false)}
                    disabled={doRemoval.isPending}
                    className="flex-1 rounded-[10px] border border-[var(--border)] bg-[#101024] px-3 py-2.5 text-sm font-bold text-[#e9e9f6] transition hover:text-white disabled:opacity-50"
                  >
                    Não, cancelar
                  </button>
                </div>
              </div>
            )}

            {/* Confirmação de limpar a conversa — nada é apagado sem o
                SIM do Valter, e mesmo assim a conversa atual vai para o
                histórico antes de a nova começar. */}
            {confirmClear && (
              <div
                className="relative shrink-0 border-t border-[rgba(242,63,67,0.45)] bg-[rgba(242,63,67,0.10)] px-3 py-3"
                role="alertdialog"
                aria-label="Confirmar limpeza da conversa"
              >
                <p className="text-[13px] leading-snug text-[#ffc9cd]">
                  Limpar a conversa atual e começar uma nova? As mensagens
                  de agora ficam guardadas no{" "}
                  <strong className="text-white">histórico</strong> — nada se
                  perde.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={clearConversation}
                    className="flex-1 rounded-[10px] bg-[#f23f43] px-3 py-2.5 text-sm font-bold text-white transition hover:brightness-110"
                  >
                    Sim, limpar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="flex-1 rounded-[10px] border border-[var(--border)] bg-[#101024] px-3 py-2.5 text-sm font-bold text-[#e9e9f6] transition hover:text-white"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            {/* Input */}
            <form onSubmit={submit} className="relative shrink-0 bg-[rgba(8,8,24,0.85)] px-3 pt-2.5 pb-3">
              <div className="flex items-center gap-2">
                <label htmlFor="assistant-input" className="sr-only">
                  Escreva sua pergunta para a assistente
                </label>
                <input
                  id="assistant-input"
                  {...FIELDS.askAssistant.message}
                  className="input-dark h-12 flex-1 !rounded-full !border-[rgba(96,120,255,0.4)] !bg-[#0b0b1e] px-4"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Escreva sua pergunta…"
                  autoComplete="off"
                  enterKeyHint="send"
                />
                <button
                  type="submit"
                  disabled={ask.isPending || !input.trim()}
                  aria-label="Enviar pergunta para a assistente"
                  className="grid h-12 w-12 shrink-0 place-items-center rounded-[14px] bg-gradient-to-br from-[#8b5cf6] via-[#6366f1] to-[#2563ff] text-white shadow-[0_0_18px_rgba(124,58,237,0.5)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
                >
                  <Send className="h-5 w-5" aria-hidden />
                </button>
              </div>
              <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-xs text-[var(--dim)]">
                <Lock className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" aria-hidden />
                {inConvo
                  ? "Estou te ouvindo — é só falar. Ou escreva aqui se preferir."
                  : "Escreva sua pergunta aqui."}
              </p>
            </form>

          </div>
        </div>
      )}
    </>
  );
}
