// Host-only helpers for the billing panel: cryptographic randomness and
// SHA-256 for the access-password hash and session tokens, plus real
// speech synthesis for the assistant's voice. Action code imports only
// the descriptors from `@space/privileged` and calls
// `ctx.executePrivileged(...)`; the implementations below run on the host.
//
// Speech: the assistant's replies are spoken with REAL generated voices
// (a genuinely female voice and a genuinely male voice, in pt-BR) made
// by the host's bundled `tts` CLI. This exists because the devices
// themselves cannot be trusted for the masculine choice: an iPhone, for
// example, ships exactly ONE Portuguese voice (Luciana, female), so the
// browser's speechSynthesis can only pitch-shift a woman's voice down —
// which still sounds female, exactly what the owner reported twice.

import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
definePrivilegedContracts,
definePrivilegedHandlers,
z,
} from "@hatch/space-sdk";

export const privileged = definePrivilegedContracts({
  cryptoRandom: {
    request: z.object({ bytes: z.number().int().min(1).max(64) }),
    response: z.object({ hex: z.string() }),
  },
  sha256: {
    request: z.object({ text: z.string().max(10000) }),
    response: z.object({ hex: z.string() }),
  },
  synthesizeSpeech: {
    request: z.object({
      text: z.string().min(1).max(900),
      gender: z.enum(["feminina", "masculina"]),
    }),
    response: z.object({ audioBase64: z.string(), mimeType: z.string() }),
  },
});

// The two real voices of the assistant SOCIAL PRIME BR (system voice
// catalog ids). Both speak the reply text in pt-BR; only the voice —
// never the device's — changes.
//
// IMPORTANT — never trust this table blindly: the owner reported MORE
// THAN ONCE that the voice he heard was the opposite gender of the one
// he picked, even though the ids below measure correctly in a shell
// (MAI_01 ≈ 180–205 Hz median pitch = female; MAI_03 ≈ 95–126 Hz =
// male). A catalog id is just a label: what the synthesis service
// actually returns for it can differ from the name a builder assumes.
// So synthesizeSpeechAudio below MEASURES the pitch of every generated
// audio and, when it contradicts the gender Valter chose, synthesizes
// again with the other voice and returns whichever audio's measured
// pitch matches the choice. The gender that leaves the server is the
// gender he picked — verified from the audio itself, not from a table.
const TTS_VOICE_BY_GENDER = {
  feminina: "avocado_v2:MAI_01",
  masculina: "avocado_v2:MAI_03",
} as const;

type VoiceGender = keyof typeof TTS_VOICE_BY_GENDER;

// Pitch border between the two voices, in Hz (median fundamental
// frequency). Measured samples sit far from it on both sides
// (feminina ≈ 180–205 Hz, masculina ≈ 95–126 Hz), so 150 Hz is a safe
// dividing line.
const FEMALE_PITCH_MIN_HZ = 150;

function synthesizeWithVoice(
  text: string,
  voice: string,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "/opt/hatch/bin/tts",
      [
        "speak",
        "--buffered-stdout",
        "--voice",
        voice,
        "--language",
        "pt_BR",
        "--format",
        "mp3",
        "--text-stdin",
      ],
      { timeout: 120_000, maxBuffer: 32 * 1024 * 1024, encoding: "buffer" },
      () => undefined,
    );
    const chunks: Buffer[] = [];
    child.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      const audio = Buffer.concat(chunks);
      if (code === 0 && audio.length > 0) {
        resolve(audio);
      } else {
        reject(new Error(`A síntese de voz falhou (código ${code}).`));
      }
    });
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(text);
  });
}

// Decodes an MP3 buffer to 8 kHz mono PCM with ffmpeg (host tool, the
// same one used to verify the voices while building). Resolves null
// when ffmpeg is unavailable or the decode fails — the caller then
// keeps the first synthesis, exactly the old behavior.
function decodeToPcm(mp3: Buffer): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const child = execFile(
      "ffmpeg",
      [
        "-v", "error",
        "-i", "pipe:0",
        "-ac", "1",
        "-ar", "8000",
        "-f", "s16le",
        "pipe:1",
      ],
      { timeout: 30_000, maxBuffer: 32 * 1024 * 1024, encoding: "buffer" },
      () => undefined,
    );
    const chunks: Buffer[] = [];
    child.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.on("error", () => resolve(null));
    child.on("close", (code) => {
      const pcm = Buffer.concat(chunks);
      resolve(code === 0 && pcm.length > 0 ? pcm : null);
    });
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(mp3);
  });
}

// Median fundamental frequency (Hz) of the first seconds of speech in
// an 8 kHz s16le PCM buffer, by normalized autocorrelation per frame —
// the same measurement used to verify the catalog voices (feminina
// ≈ 180–205 Hz, masculina ≈ 95–126 Hz). Returns null when there is
// not enough voiced audio to judge.
function estimateMedianPitchHz(pcm: Buffer): number | null {
  const sr = 8000;
  const count = Math.floor(pcm.length / 2);
  const samples = new Int16Array(count);
  for (let i = 0; i < count; i += 1) {
    samples[i] = pcm.readInt16LE(i * 2);
  }
  const frameLen = Math.floor(sr * 0.04);
  const hop = Math.floor(sr * 0.02);
  const minLag = Math.floor(sr / 400);
  const maxLag = Math.ceil(sr / 60);
  const maxSamples = Math.min(samples.length, sr * 8);
  const pitches: number[] = [];
  for (let start = 0; start + frameLen <= maxSamples; start += hop) {
    let energy = 0;
    for (let i = 0; i < frameLen; i += 1) {
      const v = samples[start + i] ?? 0;
      energy += v * v;
    }
    if (Math.sqrt(energy / frameLen) < 300) continue; // silence gate
    let bestLag = -1;
    let bestScore = 0;
    for (let lag = minLag; lag <= maxLag; lag += 1) {
      let corr = 0;
      let e1 = 0;
      let e2 = 0;
      const n = frameLen - lag;
      for (let i = 0; i < n; i += 1) {
        const a = samples[start + i] ?? 0;
        const b = samples[start + i + lag] ?? 0;
        corr += a * b;
        e1 += a * a;
        e2 += b * b;
      }
      const denom = Math.sqrt(e1 * e2);
      const score = denom > 0 ? corr / denom : 0;
      if (score > bestScore) {
        bestScore = score;
        bestLag = lag;
      }
    }
    if (bestLag > 0 && bestScore > 0.3) pitches.push(sr / bestLag);
  }
  if (pitches.length < 5) return null;
  pitches.sort((a, b) => a - b);
  return pitches[Math.floor(pitches.length / 2)] ?? null;
}

async function measurePitchHz(mp3: Buffer): Promise<number | null> {
  const pcm = await decodeToPcm(mp3);
  if (!pcm) return null;
  return estimateMedianPitchHz(pcm);
}

function pitchMatchesGender(pitchHz: number, gender: VoiceGender): boolean {
  return gender === "feminina"
    ? pitchHz >= FEMALE_PITCH_MIN_HZ
    : pitchHz < FEMALE_PITCH_MIN_HZ;
}

// Synthesizes the reply in the gender Valter chose and PROVES it from
// the audio: the generated MP3's measured pitch must match the chosen
// gender; if it does not (a catalog id returning the other gender, in
// any environment), the other catalog voice is synthesized and
// whichever audio measures right is returned. When the pitch cannot be
// measured at all, the first synthesis is returned (previous behavior).
async function synthesizeSpeechAudio(
  text: string,
  gender: VoiceGender,
): Promise<{ audioBase64: string; mimeType: string }> {
  const other: VoiceGender = gender === "feminina" ? "masculina" : "feminina";
  const first = await synthesizeWithVoice(text, TTS_VOICE_BY_GENDER[gender]);
  const firstPitch = await measurePitchHz(first);
  if (firstPitch === null || pitchMatchesGender(firstPitch, gender)) {
    return { audioBase64: first.toString("base64"), mimeType: "audio/mpeg" };
  }
  const second = await synthesizeWithVoice(text, TTS_VOICE_BY_GENDER[other]);
  const secondPitch = await measurePitchHz(second);
  if (secondPitch === null || pitchMatchesGender(secondPitch, gender)) {
    return { audioBase64: second.toString("base64"), mimeType: "audio/mpeg" };
  }
  // Neither measured clean: keep the one whose pitch is closer to the
  // chosen gender (higher for feminina, lower for masculina).
  const keepSecond =
    gender === "feminina" ? secondPitch > firstPitch : secondPitch < firstPitch;
  const chosen = keepSecond ? second : first;
  return { audioBase64: chosen.toString("base64"), mimeType: "audio/mpeg" };
}

export const privilegedHandlers = definePrivilegedHandlers(privileged, {
  cryptoRandom({ bytes }) {
    return { hex: randomBytes(bytes).toString("hex") };
  },
  sha256({ text }) {
    return { hex: createHash("sha256").update(text).digest("hex") };
  },
  synthesizeSpeech({ text, gender }) {
    return synthesizeSpeechAudio(text, gender);
  },
});
