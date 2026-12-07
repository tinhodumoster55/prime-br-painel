// Voice channels (Geral / Suporte ao Vivo) — voice room with AI moderation.
//
// The owner taps a voice channel to open the room and taps "Entrar" to turn
// on his microphone. Moderation has two inputs:
//  - DEFAULT (no audio leaves the device): speech dictated or typed into
//    the room's speech field, sent as text to the server action
//    `reportVoiceSpeech`, where SOCIAL PRIME BR scans it for profanity.
//  - AUTOMATIC live listening: as soon as Valter enters the room (joins
//    with the microphone on), the browser's speech recognition (Web
//    Speech API, pt-BR, continuous + interim results) starts on its own —
//    no button to activate — and transcribes what is said in the room
//    LIVE; every transcript — interim ones included, so a profanity is
//    caught on the first recognized word — is sent automatically to the
//    same `reportVoiceSpeech` action. In browsers like Chrome that
//    recognition is processed by the browser vendor's cloud (Google), so
//    the room audio leaves the device: the room keeps a short disclosure
//    naming exactly that. Listening stops when he leaves the room.
// The panel has a single login (the owner's), so the people in the room are
// the owner, whoever is with him at the device, and SOCIAL PRIME BR as
// moderator.
//
// Moderation: the room has a "quem está falando" selector (Valter, the
// staff, a client name or a typed guest name) that attributes the live
// speech. Rule set by Valter: ANY profanity, on the FIRST occurrence, bans
// THAT speaker from the channel immediately — no warning, no second
// chance. The ban is persisted server-side, a sticky alert stays on screen
// for Valter, and the alert is also posted in #conversa-geral. After a ban
// the live listening pauses (so the banned speaker's voice is never
// attributed to someone else) until Valter closes the alert or resumes
// listening. Bans can be lifted with "Perdoar" in the moderation log.
// IMMUNITY (set by Valter, 2026-12-05): the owner (Valter) and the staff
// (SOCIAL PRIME BR) are NEVER banned — the server still detects their
// profanity but answers banned=false/immune=true, so the room only shows a
// brief "imune — sem banimento" notice: no sticky alert, no listening
// pause, nobody leaves the room. The immediate ban applies only to the
// other participants (clients and guests).

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  ChevronDown,
  Headphones,
  Mic,
  MicOff,
  PhoneOff,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { BotTag } from "./components";
import logoUrl from "./assets/logo-social-prime-br.jpg";

const FIELDS = actionFields<typeof Actions>();

const C = {
  text: "#e9e9f6",
  dim: "#b3b3d1",
  muted: "#8a8ab0",
  active: "#3a3a68",
  green: "#23a559",
  red: "#f23f43",
};

export type VoiceChannelId = "geral-voz" | "suporte-voz";

export const VOICE_CHANNEL_LIST: { id: VoiceChannelId; label: string }[] = [
  { id: "geral-voz", label: "Geral" },
  { id: "suporte-voz", label: "Suporte ao Vivo" },
];

const OWNER_NAME = "Valter";
const STAFF_NAME = "SOCIAL PRIME BR";
const GUEST_OPTION = "__convidado";

// ---------------------------------------------------------------------------
// Live speech recognition (Web Speech API) — minimal local typings, since
// the standard TS DOM lib does not ship SpeechRecognition types.
// ---------------------------------------------------------------------------

type SRResultItem = {
  isFinal: boolean;
  0?: { transcript: string };
};

type SRResultEvent = {
  resultIndex: number;
  results: ArrayLike<SRResultItem>;
};

interface SRLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SRResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
}

function getSRCtor(): (new () => SRLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SRLike;
    webkitSpeechRecognition?: new () => SRLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function fmtClock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

type TranscriptLine = {
  id: number;
  speaker: string;
  text: string;
  flaggedWord: string | null;
};

function VoiceRoom({
  token,
  channelId,
  label,
}: {
  token: string;
  channelId: VoiceChannelId;
  label: string;
}) {
  const queryClient = useQueryClient();
  const [joined, setJoined] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [deaf, setDeaf] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [alert, setAlert] = useState<string | null>(null);
  // Ban alerts are sticky: they stay on screen until Valter closes them, so
  // the moderation alert to him is never missed. Other notices fade away.
  const [alertSticky, setAlertSticky] = useState(false);
  // Immunity notices (owner/staff said a profanity but are never banned)
  // render in green instead of the red ban style.
  const [alertImmune, setAlertImmune] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [speech, setSpeech] = useState("");
  const [speakerSel, setSpeakerSel] = useState<string>(OWNER_NAME);
  const [guestName, setGuestName] = useState("");
  const streamRef = useRef<MediaStream | null>(null);
  const joinedRef = useRef(false);
  const micOnRef = useRef(true);
  const lineIdRef = useRef(0);
  const levelTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  // Live speech-recognition moderation state.
  const recogRef = useRef<SRLike | null>(null);
  const wantListenRef = useRef(false);
  const pausedRef = useRef(false);
  const lastSentRef = useRef("");
  const interimTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const sendRef = useRef<(text: string) => void>(() => undefined);
  const speakerRef = useRef<{ name: string; banned: boolean }>({
    name: OWNER_NAME,
    banned: false,
  });
  const [listening, setListening] = useState(false);
  const [recogError, setRecogError] = useState<string | null>(null);
  const [liveText, setLiveText] = useState("");
  const [listenPaused, setListenPaused] = useState(false);
  const recogSupported = getSRCtor() !== null;

  const voiceState = useQuery({
    queryKey: ["voice", token],
    queryFn: () => api.getVoiceState({ token }),
    refetchInterval: 8000,
  });
  const clientsQuery = useQuery({
    queryKey: ["clients", token, "todos"],
    queryFn: () =>
      api.listClients({ token, search: "", status: "todos", sort: "nome" }),
  });
  const clientNames = (clientsQuery.data?.clients ?? []).map((c) => c.name);

  const bans = voiceState.data?.bans ?? [];
  const myBan = bans.find(
    (b) => b.channel === channelId && b.name.toLowerCase() === OWNER_NAME.toLowerCase(),
  );
  const channelEvents = (voiceState.data?.events ?? [])
    .filter((e) => e.channel === channelId)
    .slice(0, 6);
  const channelBans = bans.filter((b) => b.channel === channelId);

  const speakerName =
    speakerSel === GUEST_OPTION
      ? guestName.trim()
      : speakerSel;
  const speakerBan = bans.find(
    (b) =>
      b.channel === channelId &&
      speakerName &&
      b.name.toLowerCase() === speakerName.toLowerCase(),
  );
  const guestInRoom = joined && speakerName && speakerName !== OWNER_NAME && !speakerBan;
  // The live recognizer reads the current speaker from a ref (its callbacks
  // are registered once and must never capture stale state).
  speakerRef.current = { name: speakerName, banned: Boolean(speakerBan) };

  const invalidateVoice = () =>
    void queryClient.invalidateQueries({ queryKey: ["voice", token] });

  const stopListening = () => {
    wantListenRef.current = false;
    if (interimTimerRef.current) {
      window.clearTimeout(interimTimerRef.current);
      interimTimerRef.current = null;
    }
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    try {
      recogRef.current?.stop();
    } catch {
      /* recognizer already stopped */
    }
    setListening(false);
    setLiveText("");
  };

  // Sends one heard utterance to the moderation action, skipping repeats of
  // the same text (an interim transcript and its final version often match).
  const sendHeard = (text: string) => {
    const t = text.trim();
    if (!t || t === lastSentRef.current) return;
    lastSentRef.current = t;
    sendRef.current(t);
  };

  const startListening = () => {
    const Ctor = getSRCtor();
    if (!Ctor) return;
    setRecogError(null);
    if (recogRef.current) {
      wantListenRef.current = true;
      try {
        recogRef.current.start();
        setListening(true);
      } catch {
        /* recognizer already running */
      }
      return;
    }
    const rec = new Ctor();
    rec.lang = "pt-BR";
    rec.continuous = true;
    // Interim results are what make detection land on the FIRST word: the
    // partial transcript is checked as soon as the word is recognized,
    // without waiting for the speaker to finish the sentence.
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = "";
      let finals = "";
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const r = e.results[i];
        const t = r?.[0]?.transcript ?? "";
        if (!t) continue;
        if (r?.isFinal) finals += t;
        else interim += t;
      }
      const finalText = finals.trim();
      const interimText = interim.trim();
      if (finalText) {
        setLiveText("");
        sendHeard(finalText);
      } else if (interimText) {
        setLiveText(interimText);
        if (interimTimerRef.current) {
          window.clearTimeout(interimTimerRef.current);
        }
        interimTimerRef.current = window.setTimeout(
          () => sendHeard(interimText),
          350,
        );
      }
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        wantListenRef.current = false;
        setListening(false);
        setRecogError(
          "O navegador bloqueou o reconhecimento de voz. Libere o microfone nas permissões do navegador — ou dite/digite a fala no campo abaixo, que a moderação confere do mesmo jeito.",
        );
      } else if (e.error === "audio-capture") {
        wantListenRef.current = false;
        setListening(false);
        setRecogError(
          "Não consegui acessar o microfone para ouvir a sala. Use o campo de fala abaixo para a moderação conferir.",
        );
      }
      // "no-speech" / "aborted" are routine: onend restarts the recognizer.
    };
    rec.onend = () => {
      setListening(false);
      if (wantListenRef.current && !pausedRef.current) {
        restartTimerRef.current = window.setTimeout(() => {
          try {
            rec.start();
            setListening(true);
          } catch {
            /* recognizer already running */
          }
        }, 300);
      }
    };
    recogRef.current = rec;
    wantListenRef.current = true;
    try {
      rec.start();
      setListening(true);
    } catch {
      /* recognizer already running */
    }
  };

  const leaveRoom = () => {
    stopListening();
    pausedRef.current = false;
    setListenPaused(false);
    joinedRef.current = false;
    setJoined(false);
    if (levelTimerRef.current) {
      window.clearInterval(levelTimerRef.current);
      levelTimerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    setSpeaking(false);
  };

  const report = useMutation({
    mutationFn: async (v: { speaker: string; transcript: string }) =>
      await api.reportVoiceSpeech({
        token,
        channel: channelId,
        speaker: v.speaker,
        transcript: v.transcript,
      }),
    onSuccess: (res, v) => {
      lineIdRef.current += 1;
      setLines((prev) =>
        [
          ...prev,
          {
            id: lineIdRef.current,
            speaker: v.speaker,
            text: v.transcript,
            flaggedWord: res.profanity ? res.word : null,
          },
        ].slice(-8),
      );
      if (res.profanity && res.immune) {
        // Dono/staff: a SOCIAL PRIME BR detectou o palavrão, mas eles são
        // imunes — sem banimento, sem alerta fixo, sem pausar a escuta e
        // ninguém sai da sala. Só um aviso rápido e passageiro.
        setAlertSticky(false);
        setAlertImmune(true);
        setAlert(res.alert);
      } else if (res.profanity && res.banned) {
        setAlert(res.alert);
        setAlertImmune(false);
        setAlertSticky(true);
        // Pause the live listening right away: the banned speaker must not
        // keep being heard (and never under the next selected speaker).
        pausedRef.current = true;
        setListenPaused(true);
        stopListening();
        invalidateVoice();
        void queryClient.invalidateQueries({ queryKey: ["community", token] });
        // Participante banido: ele sai da sala, Valter continua e é alertado.
        setSpeakerSel(OWNER_NAME);
      }
    },
    onError: () => {
      setAlertSticky(false);
      setAlertImmune(false);
      setAlert("Não foi possível enviar a fala para a moderação. Tente de novo.");
    },
  });

  // The recognizer's send path: attributes the heard speech to whoever is
  // selected in "Quem está falando" right now; a banned speaker is never
  // sent again.
  useEffect(() => {
    sendRef.current = (text: string) => {
      const sp = speakerRef.current;
      if (!sp.name || sp.banned) return;
      report.mutate({ speaker: sp.name, transcript: text });
    };
  });

  // Live listening is automatic: it runs exactly while Valter is in the
  // room with the mic open and the post-ban pause is off — no button.
  useEffect(() => {
    if (joined && micOn && !listenPaused) {
      startListening();
    } else {
      stopListening();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, micOn, listenPaused]);

  const joinRoom = async () => {
    setMicError(null);
    setAlert(null);
    setAlertSticky(false);
    setAlertImmune(false);
    try {
      // Microphone stays 100% local: the stream feeds only the level meter.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      try {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        levelTimerRef.current = window.setInterval(() => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((a, b) => a + b, 0) / Math.max(1, data.length);
          setSpeaking(avg > 14 && micOnRef.current);
        }, 200);
      } catch {
        /* level meter is optional */
      }
    } catch {
      setMicError(
        "Não consegui abrir o microfone. Verifique a permissão do navegador — a sala abre mesmo assim e a moderação continua pelo campo de fala.",
      );
    }
    joinedRef.current = true;
    micOnRef.current = true;
    setMicOn(true);
    setJoined(true);
  };

  const toggleMic = () => {
    const next = !micOn;
    setMicOn(next);
    micOnRef.current = next;
    streamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    if (!next) setSpeaking(false);
  };

  // If Valter's ban lands while he is connected, the moderation drops him.
  useEffect(() => {
    if (myBan && joinedRef.current) {
      setAlertSticky(true);
      setAlertImmune(false);
      setAlert(
        `Você está banido do canal de voz ${label} pela moderação da SOCIAL PRIME BR (palavrão: "${myBan.word}").`,
      );
      leaveRoom();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myBan?.id]);

  useEffect(() => {
    if (!alert || alertSticky) return;
    const t = window.setTimeout(() => setAlert(null), 12000);
    return () => window.clearTimeout(t);
  }, [alert, alertSticky]);

  useEffect(
    () => () => {
      joinedRef.current = false;
      wantListenRef.current = false;
      try {
        recogRef.current?.stop();
      } catch {
        /* recognizer already stopped */
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  const unban = useMutation({
    mutationFn: async (banId: number) => await api.unbanVoiceUser({ token, banId }),
    onSuccess: invalidateVoice,
    onError: () => {
      setAlertSticky(false);
      setAlertImmune(false);
      setAlert("Não foi possível remover o banimento. Tente de novo.");
    },
  });

  const submitSpeech = () => {
    const text = speech.trim();
    if (!text) return;
    if (!speakerName) {
      setAlertSticky(false);
      setAlertImmune(false);
      setAlert("Escreva o nome do convidado que está falando.");
      return;
    }
    if (speakerBan) {
      setAlertSticky(false);
      setAlertImmune(false);
      setAlert(`${speakerName} está banido(a) deste canal de voz (palavrão: "${speakerBan.word}").`);
      return;
    }
    setSpeech("");
    report.mutate({ speaker: speakerName, transcript: text });
  };

  const participantCount = joined ? 2 + (guestInRoom ? 1 : 0) : 0;

  return (
    <div className="mx-1 mb-2 rounded-[8px] border border-[#2a2a52] bg-[#14142e] p-3">
      {/* Participants */}
      <p className="text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
        Na sala — {participantCount}
      </p>
      {joined ? (
        <div className="mt-2 grid gap-2">
          <div className="flex items-center gap-2.5">
            <span className="relative shrink-0">
              <img
                src={logoUrl}
                alt=""
                className={`h-9 w-9 rounded-full object-cover ${speaking && micOn ? "ring-[3px] ring-[#23a559]" : ""}`}
              />
              <span className="absolute -right-0.5 -bottom-0.5 h-[13px] w-[13px] rounded-full border-[3px] border-[#14142e] bg-[#23a559]" />
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[14px] font-semibold text-white">
                Valter <span className="font-normal" style={{ color: C.muted }}>(você)</span>{" "}
                <span className="text-[12px] font-semibold text-[#7ee2a8]">· dono — imune</span>
              </span>
              <span className="block text-xs" style={{ color: micOn ? C.green : C.red }}>
                {micOn ? (speaking ? "Falando…" : "Microfone ligado") : "Microfone desligado"}
              </span>
            </span>
            {micOn ? (
              <Mic className="h-4.5 w-4.5 shrink-0" style={{ color: C.green }} aria-hidden />
            ) : (
              <MicOff className="h-4.5 w-4.5 shrink-0" style={{ color: C.red }} aria-hidden />
            )}
          </div>
          {guestInRoom && (
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#3a3a68] text-[12px] font-bold text-white">
                {initials(speakerName)}
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="flex flex-wrap items-center gap-1.5 text-[14px] font-semibold text-white">
                  <span className="truncate">{speakerName}</span>
                  {speakerName === STAFF_NAME && <BotTag />}
                </span>
                <span className="block text-xs" style={{ color: C.dim }}>
                  {speakerName === STAFF_NAME
                    ? "Staff — imune a banimento"
                    : "Convidado — falando pelo seu microfone"}
                </span>
              </span>
              <Mic className="h-4.5 w-4.5 shrink-0" style={{ color: C.green }} aria-hidden />
            </div>
          )}
          <div className="flex items-center gap-2.5">
            <span className="relative shrink-0">
              <img src={logoUrl} alt="" className="h-9 w-9 rounded-full object-cover ring-2 ring-[#5865f2]" />
              <span className="absolute -right-0.5 -bottom-0.5 h-[13px] w-[13px] rounded-full border-[3px] border-[#14142e] bg-[#5865f2]" />
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="flex flex-wrap items-center gap-1.5 text-[14px] font-semibold text-[#949cf7]">
                <span className="flex items-center gap-1">
                  SOCIAL PRIME BR <Sparkles className="h-3.5 w-3.5" aria-hidden />
                </span>
                <BotTag />
              </span>
              <span className="block text-xs" style={{ color: C.dim }}>
                Moderadora da sala — ouve a conversa sozinha: para os participantes, qualquer palavrão é banimento imediato, sem aviso e sem segunda chance. Dono e staff são imunes e nunca são banidos
              </span>
            </span>
            <ShieldCheck className="h-4.5 w-4.5 shrink-0 text-[#5865f2]" aria-hidden />
          </div>
        </div>
      ) : (
        <p className="mt-1.5 text-[13px] leading-snug" style={{ color: C.dim }}>
          Ao entrar, você liga o microfone e a SOCIAL PRIME BR entra junto como
          moderadora e já começa a ouvir a sala sozinha, sem você ativar nada:
          participante que falar qualquer palavrão é detectado na hora e banido.
          Você (dono) e a staff são imunes — ela detecta, mas nunca bane vocês.
          Nesta sala ficam você e quem estiver com você no aparelho — o painel
          tem um único acesso, então nenhum outro aparelho entra aqui.
        </p>
      )}

      {/* Moderation alert — ban alerts stay until Valter closes them;
          immunity notices (owner/staff) are green and fade on their own */}
      {alert && (
        <div
          className={`mt-3 flex items-start gap-2 rounded-[6px] border px-2.5 py-2 ${alertImmune ? "border-[#23a559]/60 bg-[#23a559]/15" : "border-[#f23f43]/60 bg-[#f23f43]/15"}`}
          role="alert"
        >
          {alertImmune ? (
            <ShieldCheck className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#7ee2a8]" aria-hidden />
          ) : (
            <ShieldAlert className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#ff8589]" aria-hidden />
          )}
          <p className={`min-w-0 flex-1 text-[13px] leading-snug font-medium ${alertImmune ? "text-[#a9eec7]" : "text-[#ffb3b5]"}`}>{alert}</p>
          {alertSticky && (
            <button
              type="button"
              onClick={() => {
                setAlert(null);
                setAlertSticky(false);
                pausedRef.current = false;
                setListenPaused(false);
              }}
              aria-label="Fechar alerta de banimento"
              className="grid h-6 w-6 shrink-0 place-items-center rounded text-[#ffb3b5] hover:bg-[#f23f43]/30 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      )}
      {myBan && !joined && (
        <div className="mt-3 flex items-start gap-2 rounded-[6px] border border-[#f23f43]/60 bg-[#f23f43]/15 px-2.5 py-2" role="alert">
          <Ban className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#ff8589]" aria-hidden />
          <p className="text-[13px] leading-snug font-medium text-[#ffb3b5]">
            Você está banido deste canal de voz (palavrão: “{myBan.word}”). Use
            “Perdoar” no registro da moderação abaixo para voltar.
          </p>
        </div>
      )}
      {micError && (
        <p className="mt-2 text-[12.5px] leading-snug text-[#f0b232]">{micError}</p>
      )}

      {/* Controls */}
      {joined ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={toggleMic}
            aria-pressed={!micOn}
            className={`flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[13px] font-semibold text-white ${micOn ? "bg-[#2c2c55] hover:bg-[#3a3a68]" : "bg-[#f23f43] hover:bg-[#d63639]"}`}
          >
            {micOn ? <Mic className="h-4 w-4" aria-hidden /> : <MicOff className="h-4 w-4" aria-hidden />}
            {micOn ? "Silenciar" : "Falar"}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !deaf;
              setDeaf(next);
              if (next && micOn) toggleMic();
            }}
            aria-pressed={deaf}
            aria-label={deaf ? "Ativar som do fone" : "Desativar som do fone"}
            className={`flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[13px] font-semibold text-white ${deaf ? "bg-[#f23f43] hover:bg-[#d63639]" : "bg-[#2c2c55] hover:bg-[#3a3a68]"}`}
          >
            <Headphones className="h-4 w-4" aria-hidden /> {deaf ? "Sem som" : "Fone"}
          </button>
          <button
            type="button"
            onClick={leaveRoom}
            className="flex items-center gap-1.5 rounded-[6px] bg-[#f23f43] px-2.5 py-1.5 text-[13px] font-semibold text-white hover:bg-[#d63639]"
          >
            <PhoneOff className="h-4 w-4" aria-hidden /> Sair da sala
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void joinRoom()}
          disabled={!!myBan}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-[6px] bg-[#23a559] px-3 py-2 text-[14px] font-semibold text-white hover:bg-[#1a8a48] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Mic className="h-4.5 w-4.5" aria-hidden /> Entrar no canal de voz
        </button>
      )}

      {/* Live listening status — starts on its own when Valter joins */}
      {joined && (
        <div className="mt-3 rounded-[6px] bg-[#101024] px-2.5 py-2">
          {!recogSupported ? (
            <p className="text-[12.5px] leading-snug text-[#f0b232]">
              Este navegador não tem reconhecimento de voz automático, então a
              SOCIAL PRIME BR não consegue ouvir a sala sozinha aqui. Dite ou
              digite a fala no campo abaixo que ela confere e bane do mesmo
              jeito.
            </p>
          ) : recogError ? (
            <p className="text-[12.5px] leading-snug text-[#f0b232]">{recogError}</p>
          ) : listenPaused ? (
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 text-[12.5px] leading-snug" style={{ color: C.dim }}>
                Escuta da sala pausada depois do banimento.
              </p>
              <button
                type="button"
                onClick={() => {
                  pausedRef.current = false;
                  setListenPaused(false);
                }}
                className="shrink-0 rounded-[5px] bg-[#5865f2] px-2.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-[#4752c4]"
              >
                Voltar a ouvir
              </button>
            </div>
          ) : (
            <>
              <p className="flex items-center gap-1.5 text-[12.5px] leading-snug font-medium text-[#7ee2a8]">
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#23a559] opacity-60" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#23a559]" />
                </span>
                {listening
                  ? "SOCIAL PRIME BR ouvindo a sala ao vivo — participante que falar palavrão é detectado na primeira palavra e banido na hora (dono e staff são imunes)."
                  : "SOCIAL PRIME BR ligando a escuta da sala…"}
              </p>
              {liveText && (
                <p className="mt-1 truncate text-[12.5px]" style={{ color: C.dim }}>
                  Ouvindo: “{liveText}”
                </p>
              )}
              <p className="mt-1 text-[11.5px] leading-snug" style={{ color: C.muted }}>
                A escuta usa o reconhecimento de voz do navegador — no Chrome,
                o áudio do microfone é enviado aos servidores do Google para
                virar texto, e é esse texto que a SOCIAL PRIME BR confere.
              </p>
            </>
          )}
        </div>
      )}

      {/* Who is speaking + speech field — the moderation input */}
      <div className="mt-3">
        <label htmlFor={`speaker-${channelId}`} className="text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
          Quem está falando
        </label>
        <select
          id={`speaker-${channelId}`}
          value={speakerSel}
          onChange={(e) => setSpeakerSel(e.target.value)}
          className="mt-1 h-9 w-full rounded-[6px] bg-[#101024] px-2.5 text-[13.5px] text-[#e9e9f6] outline-none"
        >
          <option value={OWNER_NAME}>Valter (você, dono — imune)</option>
          <option value={STAFF_NAME}>SOCIAL PRIME BR (staff — imune)</option>
          {clientNames
            .filter(
              (n) =>
                n.toLowerCase() !== OWNER_NAME.toLowerCase() &&
                n.toLowerCase() !== STAFF_NAME.toLowerCase(),
            )
            .map((n) => (
              <option key={n} value={n}>
                {n} (cliente)
              </option>
            ))}
          <option value={GUEST_OPTION}>Outra pessoa (convidado)…</option>
        </select>
        {speakerSel === GUEST_OPTION && (
          <input
            {...FIELDS.reportVoiceSpeech.speaker}
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            placeholder="Nome de quem está falando"
            aria-label="Nome de quem está falando"
            className="mt-1.5 h-9 w-full rounded-[6px] bg-[#101024] px-2.5 text-[13.5px] text-[#e9e9f6] outline-none placeholder:text-[#7d7da3]"
          />
        )}
        {speakerBan && speakerName !== OWNER_NAME && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[12.5px] font-medium text-[#ff8589]">
            <Ban className="h-4 w-4 shrink-0" aria-hidden />
            {speakerName} está banido(a) deste canal (palavrão: “{speakerBan.word}”).
          </p>
        )}
      </div>

      <div className="mt-3">
        <label htmlFor={`speech-${channelId}`} className="text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
          Fala para a SOCIAL PRIME BR moderar (apoio)
        </label>
        <div className="mt-1 flex gap-1.5">
          <input
            id={`speech-${channelId}`}
            {...FIELDS.reportVoiceSpeech.transcript}
            value={speech}
            onChange={(e) => setSpeech(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submitSpeech();
              }
            }}
            placeholder="Dite com o microfone do teclado ou digite a fala…"
            className="h-9 min-w-0 flex-1 rounded-[6px] bg-[#101024] px-2.5 text-[13px] text-[#e9e9f6] outline-none placeholder:text-[#7d7da3]"
          />
          <button
            type="button"
            onClick={submitSpeech}
            disabled={report.isPending || !speech.trim()}
            className="shrink-0 rounded-[6px] bg-[#5865f2] px-3 text-[13px] font-semibold text-white hover:bg-[#4752c4] disabled:opacity-40"
          >
            Falar
          </button>
        </div>
        <p className="mt-1 text-[11.5px] leading-snug" style={{ color: C.muted }}>
          A SOCIAL PRIME BR ouve a sala sozinha e confere a fala na hora,
          sem precisar apertar nada — este campo é só um apoio para ditar ou
          digitar uma fala. Regra da sala: participante que falar qualquer
          palavrão é banido na hora do canal de voz — sem aviso e sem segunda
          chance — e o Valter é alertado. O dono (Valter) e a staff são
          imunes: ela detecta o palavrão, mas nunca bane eles.
        </p>
      </div>

      {/* Moderated speech log */}
      {lines.length > 0 && (
        <div className="mt-3 rounded-[6px] bg-[#101024] px-2.5 py-2">
          <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
            <Sparkles className="h-3.5 w-3.5 text-[#949cf7]" aria-hidden /> Falas conferidas pela SOCIAL PRIME BR
          </p>
          {lines.map((l) => (
            <p key={l.id} className="mt-1 text-[13px] leading-snug" style={{ color: l.flaggedWord ? "#ff8589" : C.text }}>
              <strong className="text-white">{l.speaker}:</strong>
              {l.speaker === STAFF_NAME && <> <BotTag /></>}{" "}
              {l.text}
              {l.flaggedWord && <span className="font-semibold"> — 🚨 palavrão: “{l.flaggedWord}”</span>}
            </p>
          ))}
        </div>
      )}

      {/* Moderation log for this channel */}
      {(channelBans.length > 0 || channelEvents.length > 0) && (
        <div className="mt-3 border-t border-[#2c2c55] pt-2.5">
          <p className="text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
            Moderação da SOCIAL PRIME BR
          </p>
          <div className="mt-1.5 grid gap-1.5">
            {channelBans.map((b) => (
              <div key={b.id} className="flex items-center gap-2 rounded-[6px] bg-[#f23f43]/12 px-2 py-1.5">
                <Ban className="h-4 w-4 shrink-0 text-[#ff8589]" aria-hidden />
                <p className="min-w-0 flex-1 text-[12.5px] leading-snug text-[#ffb3b5]">
                  <strong>{b.name}</strong> banido(a) — palavrão: “{b.word}”
                </p>
                <button
                  type="button"
                  onClick={() => unban.mutate(b.id)}
                  disabled={unban.isPending}
                  className="shrink-0 rounded-[5px] bg-[#2c2c55] px-2 py-1 text-[12px] font-semibold text-white hover:bg-[#3a3a68] disabled:opacity-40"
                >
                  Perdoar
                </button>
              </div>
            ))}
            {channelEvents.map((e) => (
              <p key={e.id} className="text-[12.5px] leading-snug" style={{ color: C.dim }}>
                {e.kind === "palavrao" && <>🚨 <strong className="text-[#ffb3b5]">{e.speaker}</strong> falou um palavrão (“{e.word}”) — {fmtClock(e.createdAt)}</>}
                {e.kind === "banimento" && <>⛔ <strong className="text-[#ffb3b5]">{e.speaker}</strong> foi banido(a) do canal — {fmtClock(e.createdAt)}</>}
                {e.kind === "perdao" && <>✅ Banimento de <strong className="text-white">{e.speaker}</strong> removido — {fmtClock(e.createdAt)}</>}
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Sidebar block: "Canais de voz" header + channel rows; tapping a channel
// expands its live room (participants, mic controls, moderation) below it.
export function VoiceChannelList({ token }: { token: string }) {
  const [open, setOpen] = useState<VoiceChannelId | null>(null);
  const voiceState = useQuery({
    queryKey: ["voice", token],
    queryFn: () => api.getVoiceState({ token }),
    refetchInterval: 8000,
  });
  const bans = voiceState.data?.bans ?? [];
  return (
    <div className="pt-5">
      <p className="flex items-center gap-[2px] px-0 text-[11px] font-bold tracking-[0.02em] uppercase" style={{ color: C.muted }}>
        <ChevronDown className="h-3 w-3" aria-hidden /> Canais de voz
      </p>
      <div className="mt-1 grid gap-[2px]">
        {VOICE_CHANNEL_LIST.map((v) => {
          const isOpen = open === v.id;
          const banCount = bans.filter((b) => b.channel === v.id).length;
          return (
            <div key={v.id}>
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : v.id)}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-1.5 rounded-[4px] px-2 py-[5px] text-left hover:bg-[#2c2c55]"
                style={{ color: isOpen ? "#fff" : C.dim, background: isOpen ? C.active : undefined }}
              >
                <Volume2 className="h-5 w-5 shrink-0" style={{ color: C.muted }} aria-hidden />
                <span className="flex-1 truncate text-[15px]">{v.label}</span>
                {banCount > 0 && (
                  <span className="flex items-center gap-1 rounded-full bg-[#f23f43]/20 px-1.5 py-0.5 text-[11px] font-bold text-[#ff8589]">
                    <Ban className="h-3 w-3" aria-hidden /> {banCount}
                  </span>
                )}
              </button>
              {isOpen && <VoiceRoom token={token} channelId={v.id} label={v.label} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
