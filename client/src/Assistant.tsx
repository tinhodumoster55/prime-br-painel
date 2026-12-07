import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
AudioLines,
Mars,
PhoneOff,
Send,
Settings,
Venus,
Volume2,
VolumeX,
X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { BotTag } from "./components";
import logoUrl from "./assets/logo-social-prime-br.jpg";

const FIELDS = actionFields<typeof Actions>();

type Msg = { id: number; role: "user" | "assistant"; text: string };

const VOICE_KEY = "spbr_assistant_voice";
const VOICE_GENDER_KEY = "spbr_assistant_voice_gender";

// Valter chooses which voice the assistant speaks with: a feminine or a
// masculine pt-BR voice. The choice is saved on the device and read by
// speakPtBR on every spoken reply.
type VoiceGender = "feminina" | "masculina";
const SUGGESTIONS = [
  "Quem está atrasado?",
  "Quem vence em breve?",
  "Quanto recebi este mês?",
  "Qual é o meu Pix?",
  "Quais são meus planos?",
  "Quantos clientes eu tenho?",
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
// updates it (and localStorage) whenever Valter taps Feminina/Masculina.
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
      utter.onerror = done;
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
  } catch {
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

type ConvoPhase = "ouvindo" | "pensando" | "falando";

export function Assistant({
  token,
  openSignal = 0,
}: {
  token: string;
  // Incremented by the server-rail button in App.tsx every time Valter
  // taps the assistant's icon in the left rail — each increment opens
  // the chat. (The assistant no longer has a floating button: it lives
  // in the Discord-style rail, as Valter asked.)
  openSignal?: number;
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
  // Hands-free voice conversation: it starts BY ITSELF as soon as the chat
  // opens — she listens continuously, answers out loud, then listens again.
  // There is no microphone button anywhere in the chat.
  const [inConvo, setInConvo] = useState(false);
  const [convoPhase, setConvoPhase] = useState<ConvoPhase>("ouvindo");
  const [liveHeard, setLiveHeard] = useState("");
  const [messages, setMessages] = useState<Msg[]>([
    {
      id: 1,
      role: "assistant",
      text: "Olá, Valter! Sou a SOCIAL PRIME BR, sua assistente. Já estou te ouvindo: é só falar comigo que eu entendo e respondo em voz alta, sem precisar tocar em nada. Também pode escrever sua pergunta. Pergunte sobre clientes atrasados, vencimentos, Pix, planos ou quanto você já recebeu — e se precisar, me peça para remover um pagamento ou um valor do PC Gamer que eu removo para você, com a sua confirmação.",
    },
  ]);
  const idRef = useRef(2);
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
  const voiceOnRef = useRef(voiceOn);
  voiceOnRef.current = voiceOn;
  // Conversation-mode refs: the recognizer callbacks are registered once and
  // must read live values, never stale state.
  const inConvoRef = useRef(false);
  const convoPhaseRef = useRef<ConvoPhase>("ouvindo");
  const convoRecogRef = useRef<SpeechRecognitionLike | null>(null);
  const convoRestartRef = useRef<number | null>(null);
  const convoSendRef = useRef<(text: string) => void>(() => undefined);
  const speechSupported = getRecognitionCtor() !== null;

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
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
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
      setPendingRemovalBoth(null);
      // Closing the chat also ends the voice conversation and its listening.
      inConvoRef.current = false;
      setInConvo(false);
      setLiveHeard("");
      stopConvoRecognizer();
    } else if (!inConvoRef.current && getRecognitionCtor() !== null) {
      // Opening the chat starts the voice conversation BY ITSELF: she
      // begins listening right away — Valter never taps a microphone.
      startConversation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        ? "Olá, Valter! Esta é a minha voz feminina."
        : "Olá, Valter! Esta é a minha voz masculina.";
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
  const resumeConvoListening = useCallback(() => {
    if (!inConvoRef.current) return;
    convoPhaseRef.current = "ouvindo";
    setConvoPhase("ouvindo");
    setLiveHeard("");
    const rec = convoRecogRef.current;
    if (!rec) return;
    try {
      rec.start();
    } catch {
      // Already running: onend's restart timer will pick it up.
    }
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
      await api.askAssistant({ token, message: payload.message, history: payload.history }),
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
  const assistantSay = (text: string) => {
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

  const startConversation = () => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      setError(
        "Este navegador não permite conversar por voz aqui. Escreva sua pergunta aqui embaixo.",
      );
      return;
    }
    setError(null);
    stopSpeaking();
    // Conversation replies are always spoken, whatever the voice toggle says.
    primeSpeech();

    const rec = new Ctor();
    rec.lang = "pt-BR";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      // She only listens while waiting for Valter — never while she is
      // thinking or speaking, so her own voice is never taken as a question.
      if (!inConvoRef.current || convoPhaseRef.current !== "ouvindo") return;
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
        endConversation();
        setError(
          "O navegador bloqueou o microfone. Libere o microfone nas permissões do navegador, feche o chat e abra de novo — eu volto a te ouvir sozinha.",
        );
      } else if (ev.error === "audio-capture") {
        endConversation();
        setError(
          "Não consegui acessar o microfone para te ouvir. Confira o microfone do aparelho e tente de novo.",
        );
      }
      // "no-speech" / "aborted" are routine: onend restarts the recognizer.
    };
    rec.onend = () => {
      if (!inConvoRef.current || convoPhaseRef.current !== "ouvindo") return;
      if (convoRestartRef.current) window.clearTimeout(convoRestartRef.current);
      convoRestartRef.current = window.setTimeout(() => {
        if (!inConvoRef.current || convoPhaseRef.current !== "ouvindo") return;
        try {
          rec.start();
        } catch {
          // already running
        }
      }, 250);
    };
    convoRecogRef.current = rec;
    inConvoRef.current = true;
    convoPhaseRef.current = "ouvindo";
    setConvoPhase("ouvindo");
    setLiveHeard("");
    setInConvo(true);
    try {
      rec.start();
    } catch {
      // already running
    }
  };

  return (
    <>
      {/* Sem botão flutuante: a assistente mora no trilho vertical de
          ícones da esquerda (App.tsx), junto dos ícones estilo Discord —
          tocar no ícone dela lá incrementa openSignal e abre este chat. */}

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 px-3 pt-3 pb-[calc(6.5rem+env(safe-area-inset-bottom))] backdrop-blur-sm sm:justify-end sm:p-4 lg:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Assistente virtual"
          onClick={() => setOpen(false)}
        >
          <div
            className="panel-metal-accent flex h-[min(660px,calc(100dvh_-_10rem))] w-full flex-col overflow-hidden rounded-[16px] sm:max-w-md"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header — compacto e em UMA linha no celular: avatar redondo
                pequeno (não o logo largo, que espremia tudo), nome sem
                quebrar, status truncado em uma linha e os botões de
                engrenagem e X sempre inteiros e visíveis à direita. */}
            <div className="flex shrink-0 items-center gap-2.5 border-b border-[var(--border)] bg-[rgba(88,101,242,0.08)] px-3 py-2.5">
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
                    className={`h-2 w-2 shrink-0 rounded-full bg-[#22e07a] ${inConvo ? "animate-pulse" : ""}`}
                    aria-hidden
                  />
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
                    ? "border-[rgba(88,101,242,0.8)] bg-[rgba(88,101,242,0.22)] text-white"
                    : "border-[var(--border)] text-[#b3b3d1] hover:text-white"
                }`}
              >
                <Settings className="h-5 w-5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fechar assistente"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border border-[var(--border)] text-[#b3b3d1] transition hover:text-white"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>

            {/* Settings — gear panel: every voice control lives in here so
                the chat header stays clean and the messages get the room. */}
            {showSettings && (
              <div
                className="max-h-[45%] shrink-0 vscroll overflow-y-auto border-b border-[var(--border)] bg-[#232348] px-4 py-3"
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

                {/* Voice choice — feminina ou masculina, fica salva */}
                <p className="mt-4 mb-1.5 text-[11px] font-bold tracking-[0.04em] text-[var(--dim)] uppercase">
                  Voz da assistente — toque para escolher
                </p>
                <div
                  className="grid grid-cols-2 gap-2"
                  role="group"
                  aria-label="Escolher a voz da assistente: feminina ou masculina"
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
                    Feminina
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
                    Masculina
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-[var(--dim)]">
                  {panelVoiceOk
                    ? `Quem vai falar: a voz ${voiceGender} da SOCIAL PRIME BR, gerada pelo painel — uma voz ${voiceGender} de verdade, igual em qualquer aparelho. Sua escolha fica salva.`
                    : voiceInfo?.matched && voiceInfo.name
                      ? `Quem vai falar: ${voiceInfo.name} — voz ${voiceGender} do aparelho. Sua escolha fica salva.`
                      : voiceInfo?.name
                        ? `Este aparelho não tem voz ${voiceGender} em português — falo com a voz disponível no tom ${voiceGender === "masculina" ? "mais grave" : "mais agudo"}. Sua escolha fica salva.`
                        : "Sua escolha fica salva neste aparelho."}
                </p>
              </div>
            )}

            {/* Messages */}
            <div ref={scrollRef} className="min-h-[7rem] flex-1 space-y-3 vscroll overflow-y-auto px-4 py-4">
              {messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-[14px] rounded-br-[4px] bg-gradient-to-b from-[#5865f2] to-[#4752c4] px-3.5 py-2.5 text-[15px] leading-snug text-white">
                      {m.text}
                    </div>
                  </div>
                ) : (
                  <div key={m.id} className="flex items-start gap-2">
                    <img
                      src={logoUrl}
                      alt="SOCIAL PRIME BR"
                      className="mt-0.5 h-9 w-9 shrink-0 rounded-full border border-[rgba(88,101,242,0.5)] object-cover"
                    />
                    <div className="max-w-[85%] rounded-[14px] rounded-bl-[4px] border border-[var(--border)] bg-[#101024] px-3.5 py-2.5 text-[15px] leading-snug text-white">
                      <p className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[13px] font-bold text-[#949cf7]">
                        <span>SOCIAL PRIME BR</span>
                        <BotTag />
                        {revealingId === m.id && (
                          <span className="text-[11px] font-semibold text-[var(--dim)] normal-case">
                            digitando…
                          </span>
                        )}
                      </p>
                      <p>
                        {m.text}
                        {revealingId === m.id && (
                          <span className="typewriter-cursor" aria-hidden />
                        )}
                      </p>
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
            </div>

            {/* Voice conversation status — it starts by itself when the
                chat opens; there is no microphone button to tap. */}
            <div className="shrink-0 border-t border-[var(--border)] bg-[#232348] px-3 pt-2.5">
              {!inConvo ? (
                <p className="px-1 pb-0.5 text-center text-[13px] leading-snug text-[var(--dim)]" role="status">
                  {speechSupported
                    ? "Conversa por voz encerrada. Feche e abra o chat para eu voltar a te ouvir — ou escreva sua pergunta."
                    : "Neste navegador a conversa por voz não está disponível — escreva sua pergunta aqui embaixo."}
                </p>
              ) : (
                <div
                  className="rounded-[14px] border border-[rgba(34,224,122,0.45)] bg-[rgba(34,224,122,0.08)] px-3.5 py-3"
                  role="status"
                  aria-live="polite"
                >
                  <div className="flex items-center gap-3">
                    <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#12a63c] text-white">
                      <AudioLines className="h-5.5 w-5.5" aria-hidden />
                      {convoPhase === "ouvindo" && (
                        <span className="absolute inset-0 animate-ping rounded-full bg-[rgba(34,224,122,0.35)]" aria-hidden />
                      )}
                    </span>
                    <div className="min-w-0 flex-1 leading-tight">
                      <p className="text-[15px] font-bold text-white">
                        {convoPhase === "ouvindo"
                          ? "Ouvindo você… pode falar"
                          : convoPhase === "pensando"
                            ? "Pensando na resposta…"
                            : "Respondendo em voz alta…"}
                      </p>
                      <p className="truncate text-xs text-[var(--dim)]">
                        {convoPhase === "ouvindo"
                          ? liveHeard
                            ? `Ouvindo: “${liveHeard}”`
                            : "Fale sua pergunta — quando terminar, eu respondo."
                          : convoPhase === "pensando"
                            ? "Consultando os dados do seu painel…"
                            : "Quando eu terminar de falar, volto a te ouvir."}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={endConversation}
                      aria-label="Encerrar a conversa por voz"
                      className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#f23f43] px-3.5 py-2.5 text-sm font-bold text-white shadow-[0_0_14px_rgba(242,63,67,0.4)] transition hover:brightness-110"
                    >
                      <PhoneOff className="h-4.5 w-4.5" aria-hidden />
                      Encerrar
                    </button>
                  </div>
                </div>
              )}
              {inConvo && (
                <p className="pt-2 text-center text-[11px] leading-snug text-[var(--dim)]">
                  No Chrome, o áudio da sua fala vai aos servidores do Google para virar texto — é assim que eu te entendo.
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

            {/* Input */}
            <form onSubmit={submit} className="shrink-0 bg-[#232348] px-3 pt-2.5 pb-3">
              <div className="flex items-center gap-2">
                <label htmlFor="assistant-input" className="sr-only">
                  Escreva sua pergunta para a assistente
                </label>
                <input
                  id="assistant-input"
                  {...FIELDS.askAssistant.message}
                  className="input-dark h-11 flex-1"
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
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#2bd95e] to-[#12a63c] text-white shadow-[0_0_14px_rgba(34,224,122,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
                >
                  <Send className="h-5 w-5" aria-hidden />
                </button>
              </div>
              <p className="mt-2 text-center text-xs text-[var(--dim)]">
                {inConvo
                  ? "Estou te ouvindo — é só falar. Ou escreva aqui se preferir."
                  : "Escreva sua pergunta aqui."}
              </p>
            </form>

            {/* Quick suggestions — footer of the chat, below the input,
                so the conversation area above stays clean. */}
            <div className="shrink-0 border-t border-[var(--border)] bg-[#232348] px-3 pt-2 pb-2.5" aria-label="Perguntas rápidas">
              <p className="mb-1.5 px-1 text-[11px] font-bold tracking-[0.04em] text-[var(--dim)] uppercase">
                Perguntas rápidas — toque para perguntar
              </p>
              <div className="flex max-h-[4.6rem] flex-wrap gap-1.5 vscroll overflow-y-auto pr-0.5">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => sendText(s)}
                    disabled={ask.isPending}
                    className="rounded-full border border-[rgba(88,101,242,0.45)] bg-[rgba(88,101,242,0.08)] px-3 py-1.5 text-xs font-semibold text-[#e9e9f6] transition hover:bg-[rgba(88,101,242,0.18)] disabled:opacity-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
