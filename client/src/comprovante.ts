// Comprovante de pagamento as a REAL document: this module builds the
// comprovante — the proof of a payment the client ALREADY made and that
// is confirmed in the panel (NOT a boleto to pay) — as a one-page PDF
// file with the SOCIAL PRIME BR data, client name, plan, amount paid,
// payment date, payment method and the renewed due date, so it can be
// viewed, downloaded and SENT AS A FILE (WhatsApp document) instead of
// plain text.
//
// The PDF is assembled by hand (core Helvetica/Courier AFM widths, WinAnsi
// encoding) so no extra dependency is needed. The SOCIAL PRIME BR logo
// registered in the panel (client/src/assets/logo-social-prime-br.jpg)
// COVERS the top of the comprovante: on screen and in the PDF it spans
// the full width of the black band at the top, edge to edge — no black
// borders on the sides, never cropped and never stretched (the band's
// height follows the logo's real aspect ratio). The PDF uses an 800px-
// wide copy of the logo (logo-pdf.jpg, same artwork) so the document
// file stays light.

import { fmtBRL, fmtDateBR, type Comprovante } from "./lib";
import logoPdfUrl from "./assets/logo-pdf.jpg";

// ---------------------------------------------------------------------------
// Text metrics (Helvetica / Courier AFM widths) for PDF alignment + wrapping.
// ---------------------------------------------------------------------------

const HELVETICA_WIDTHS: Record<string, number> = {
  " ": 278, "!": 278, '"': 355, "#": 556, $: 556, "%": 889, "&": 667,
  "'": 180, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333,
  ".": 278, "/": 278, ":": 278, ";": 278, "<": 584, "=": 584, ">": 584,
  "?": 556, "@": 1015, "[": 278, "\\": 278, "]": 278, "^": 469, _: 556,
  "`": 222, "{": 334, "|": 260, "}": 334, "~": 584,
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556,
  "7": 556, "8": 556, "9": 556,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278,
  J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722,
  S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222,
  j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333,
  s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
};

function textWidth(text: string, font: "F1" | "F2" | "F3", size: number): number {
  if (font === "F3") return text.length * 0.6 * size;
  const plain = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  let units = 0;
  for (const ch of plain) units += HELVETICA_WIDTHS[ch] ?? 556;
  return (units / 1000) * size;
}

function fitText(
  text: string,
  font: "F1" | "F2" | "F3",
  size: number,
  maxWidth: number,
): string {
  let out = text;
  while (out.length > 1 && textWidth(out, font, size) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out;
}

function wrapText(
  text: string,
  font: "F1" | "F2" | "F3",
  size: number,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (textWidth(next, font, size) <= maxWidth || !current) {
      current = next;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

// ---------------------------------------------------------------------------
// WinAnsi-safe PDF strings (accents OK; emoji and other glyphs are dropped).
// ---------------------------------------------------------------------------

const WINANSI_EXTRA: Record<string, number> = {
  "€": 0x80, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94,
  "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99,
};

function winAnsi(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 128 || (code >= 160 && code <= 255)) {
      out += ch;
    } else if (code > 128 && code < 160) {
      // C1 controls never appear in real text; drop them.
    } else {
      const extra = WINANSI_EXTRA[ch];
      if (extra !== undefined) out += String.fromCharCode(extra);
    }
  }
  return out;
}

function pdfEscape(text: string): string {
  return winAnsi(text)
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

// ---------------------------------------------------------------------------
// Logo — the panel's registered SOCIAL PRIME BR logo, fetched once from
// the bundled asset and cached. The JPEG dimensions are read from the
// file itself (SOF marker) so the PDF placement always uses the logo's
// real aspect ratio: fitted whole, never cropped, never stretched.
// ---------------------------------------------------------------------------

type LogoImage = { bytes: Uint8Array; width: number; height: number };

function jpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1] ?? 0;
    // SOF0/SOF1/SOF2 carry the frame dimensions.
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0);
      const width = ((bytes[i + 7] ?? 0) << 8) | (bytes[i + 8] ?? 0);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    const len = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

let logoPromise: Promise<LogoImage | null> | null = null;

function loadLogo(): Promise<LogoImage | null> {
  if (!logoPromise) {
    logoPromise = (async () => {
      try {
        const res = await fetch(logoPdfUrl);
        if (!res.ok) return null;
        const bytes = new Uint8Array(await res.arrayBuffer());
        const dims = jpegDimensions(bytes);
        if (!dims) return null;
        return { bytes, width: dims.width, height: dims.height };
      } catch {
        return null;
      }
    })();
  }
  return logoPromise;
}

// ---------------------------------------------------------------------------
// PDF assembly
// ---------------------------------------------------------------------------

type Rgb = [number, number, number];
const INK: Rgb = [0.1, 0.1, 0.12];
const GRAY: Rgb = [0.42, 0.44, 0.48];
const LINE_GRAY: Rgb = [0.72, 0.73, 0.76];
const BAND_BLUE: Rgb = [0.03, 0.17, 0.36];
const BAND_SUB: Rgb = [0.72, 0.84, 1];
const GREEN: Rgb = [0.08, 0.52, 0.29];
const GREEN_DARK: Rgb = [0.05, 0.4, 0.21];
const WHITE: Rgb = [1, 1, 1];
const BLACK: Rgb = [0, 0, 0];

const PAGE_H = 842;
const num = (n: number) => Math.round(n * 100) / 100;

/** Encodes a latin-1 string (every char code is one byte) into bytes. */
function latin1Bytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
}

/**
 * Assembles the one-page PDF. Object bodies are latin-1 strings, except
 * the optional logo image object, whose stream is the raw JPEG bytes
 * (PDF viewers decode it natively via DCTDecode). Byte offsets for the
 * xref table are tracked exactly across both kinds of chunks.
 */
function assemblePdf(content: string, logo: LogoImage | null): Blob {
  const pageResources = logo
    ? "<< /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> /XObject << /ImLogo 8 0 R >> >>"
    : "<< /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >>";
  const objects: (string | { head: string; data: Uint8Array })[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources ${pageResources} /Contents 7 0 R >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  if (logo) {
    objects.push({
      head:
        `<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.bytes.length} >>\nstream\n`,
      data: logo.bytes,
    });
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  const push = (bytes: Uint8Array) => {
    chunks.push(bytes);
    total += bytes.length;
  };
  push(latin1Bytes("%PDF-1.4\n"));
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(total);
    push(latin1Bytes(`${i + 1} 0 obj\n`));
    if (typeof body === "string") {
      push(latin1Bytes(body));
    } else {
      push(latin1Bytes(body.head));
      push(body.data);
      push(latin1Bytes("\nendstream"));
    }
    push(latin1Bytes("\nendobj\n"));
  });
  const xrefPos = total;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    xref += `${String(off).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  push(latin1Bytes(xref));
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return new Blob([out.buffer as ArrayBuffer], { type: "application/pdf" });
}

/**
 * Builds the comprovante document (one A4 page) as a PDF Blob, with the
 * panel's SOCIAL PRIME BR logo covering the full width of the black
 * band at the top. Async because the logo bytes are fetched from the
 * bundled asset; if the logo cannot be loaded, the document is still
 * built, without it.
 */
export async function buildComprovantePdf(comprovante: Comprovante): Promise<Blob> {
  const logo = await loadLogo();
  const ops: string[] = [];
  const rgb = (c: Rgb) => `${c[0]} ${c[1]} ${c[2]}`;
  // All layout is measured from the TOP of the page; helpers convert.
  const rectTop = (x: number, top: number, w: number, h: number, fill: Rgb) => {
    ops.push(`${rgb(fill)} rg ${num(x)} ${num(PAGE_H - top - h)} ${num(w)} ${num(h)} re f`);
  };
  const lineTop = (x1: number, top: number, x2: number, width: number, color: Rgb) => {
    ops.push(
      `${rgb(color)} RG ${width} w ${num(x1)} ${num(PAGE_H - top)} m ${num(x2)} ${num(PAGE_H - top)} l S`,
    );
  };
  const textTop = (
    x: number,
    top: number,
    text: string,
    font: "F1" | "F2" | "F3",
    size: number,
    color: Rgb,
    align: "left" | "right" | "center" = "left",
  ) => {
    const w = textWidth(text, font, size);
    const tx = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    ops.push(
      `BT /${font} ${size} Tf ${rgb(color)} rg ${num(tx)} ${num(PAGE_H - top)} Td (${pdfEscape(text)}) Tj ET`,
    );
  };

  const company = comprovante.companyName.trim() || "SOCIAL PRIME BR";
  // The comprovante's date is the REAL payment date (paidAt), not the day
  // the document happened to be generated in the panel — the client may
  // have paid/contracted on an earlier day than the registration.
  const emission = fmtDateBR(comprovante.paidAt);
  const L = 40;
  const R = 555;
  const W = R - L;

  // ── Logo strip ───────────────────────────────────────────────────────────
  // The panel's logo COVERS the whole black band at the very top: the
  // image is drawn at the band's full width (L..R), edge to edge — no
  // padding, no letterbox, no black borders left on the sides, and not
  // small in the middle. The band's height follows the logo's real
  // aspect ratio, so the artwork stays whole: never cropped, never
  // stretched. Everything below is shifted down by the strip (dy), and
  // the field rows/footer are tightened a little so the taller strip
  // still fits the single page.
  let dy = 0;
  const stripTop = 30;
  if (logo) {
    const stripH = (W * logo.height) / logo.width;
    rectTop(L, stripTop, W, stripH, BLACK);
    ops.push(
      `q ${num(W)} 0 0 ${num(stripH)} ${num(L)} ${num(PAGE_H - stripTop - stripH)} cm /ImLogo Do Q`,
    );
    // Header band (authored at top 40 + dy) lands 10pt below the strip.
    dy = stripTop + stripH + 10 - 40;
  }

  // ── Header band ──────────────────────────────────────────────────────────
  rectTop(L, 40 + dy, W, 56, BAND_BLUE);
  textTop(L + 14, 68 + dy, fitText(company, "F2", 16, 330), "F2", 16, WHITE);
  textTop(L + 14, 86 + dy, "Comprovante de Pagamento", "F1", 9.5, BAND_SUB);
  textTop(R - 14, 60 + dy, "DOCUMENTO", "F1", 6.5, BAND_SUB, "right");
  textTop(R - 14, 78 + dy, comprovante.number, "F2", 14, WHITE, "right");
  textTop(R - 14, 90 + dy, `Emitido em ${emission}`, "F1", 7.5, BAND_SUB, "right");

  // ── Confirmed band ───────────────────────────────────────────────────────
  rectTop(L, 108 + dy, W, 40, GREEN);
  textTop(297, 126 + dy, "PAGAMENTO CONFIRMADO", "F2", 14, WHITE, "center");
  textTop(
    297,
    141 + dy,
    "Recebemos o pagamento descrito abaixo",
    "F1",
    8.5,
    WHITE,
    "center",
  );

  // ── Amount paid ──────────────────────────────────────────────────────────
  textTop(297, 176 + dy, "VALOR PAGO", "F1", 8, GRAY, "center");
  textTop(297, 206 + dy, fmtBRL(comprovante.amountCents), "F2", 26, GREEN_DARK, "center");
  lineTop(L, 222 + dy, R, 0.7, LINE_GRAY);

  // ── Payment fields ───────────────────────────────────────────────────────
  const field = (
    top: number,
    x: number,
    w: number,
    label: string,
    value: string,
    bold = false,
    size = 11,
  ) => {
    lineTop(x, top, x + w - 8, 0.7, LINE_GRAY);
    textTop(x, top + 10, label.toUpperCase(), "F1", 6.5, GRAY);
    textTop(x, top + 27, fitText(value, bold ? "F2" : "F1", size, w - 10), bold ? "F2" : "F1", size, INK);
  };
  const colA = { x: L, w: 330 };
  const colB = { x: 378, w: 177 };
  // Cliente e, ao lado, SÓ a tag DE PERFIL dele (Tag liberada /
  // Aguardando pagamento) — nenhuma outra tag entra no comprovante.
  const tagLabel =
    comprovante.tagStatus === "liberada"
      ? "Tag liberada"
      : "Aguardando pagamento";
  field(232 + dy, colA.x, colA.w, "Recebido de (cliente)", comprovante.clientName, true, 12);
  field(232 + dy, colB.x, colB.w, "Tag do perfil", tagLabel, true, 11);
  field(264 + dy, colA.x, colA.w, "Plano", comprovante.planName || "Assinatura");
  field(264 + dy, colB.x, colB.w, "Data do pagamento", fmtDateBR(comprovante.paidAt), true, 12);
  field(296 + dy, colA.x, colA.w, "Forma de pagamento", comprovante.method);
  field(296 + dy, colB.x, colB.w, "Assinatura renovada até", fmtDateBR(comprovante.newDueDate), true, 12);
  lineTop(L, 328 + dy, R, 0.7, LINE_GRAY);

  // ── Company data ─────────────────────────────────────────────────────────
  const dataLines: string[] = [`Empresa: ${company}`];
  if (comprovante.pixKey) dataLines.push(`Pix: ${comprovante.pixKey}`);
  if (comprovante.pixHolder) dataLines.push(`Titular: ${comprovante.pixHolder}`);
  if (comprovante.pixBank) dataLines.push(`Banco: ${comprovante.pixBank}`);
  const wrapped: string[] = [];
  for (const line of dataLines) wrapped.push(...wrapText(line, "F1", 9.5, W - 28));
  const boxTop = 342 + dy;
  const boxH = 30 + wrapped.length * 14;
  ops.push(
    `${rgb(LINE_GRAY)} RG 0.7 w ${L} ${num(PAGE_H - boxTop - boxH)} ${W} ${boxH} re S`,
  );
  textTop(L + 12, boxTop + 16, `Dados da ${company}:`, "F2", 9.5, INK);
  wrapped.forEach((line, i) => {
    textTop(L + 12, boxTop + 32 + i * 14, line, "F1", 9.5, INK);
  });

  // ── Footer ───────────────────────────────────────────────────────────────
  const footTop = boxTop + boxH + 16;
  textTop(
    297,
    footTop,
    "Este comprovante prova que o pagamento acima foi recebido e confirmado.",
    "F1",
    9,
    GRAY,
    "center",
  );
  textTop(
    297,
    footTop + 16,
    `${company} — Obrigado pela preferência!`,
    "F1",
    9,
    GRAY,
    "center",
  );

  return assemblePdf(ops.join("\n"), logo);
}

// ---------------------------------------------------------------------------
// File name, download, share
// ---------------------------------------------------------------------------

export function comprovantePdfFileName(comprovante: Comprovante): string {
  const slug = comprovante.clientName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `comprovante-${comprovante.number.toLowerCase()}${slug ? `-${slug}` : ""}.pdf`;
}

/** Downloads the comprovante PDF file. */
export async function downloadComprovantePdf(comprovante: Comprovante): Promise<void> {
  const blob = await buildComprovantePdf(comprovante);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = comprovantePdfFileName(comprovante);
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Short caption that travels with the comprovante PDF (mirrors the server's). */
export function comprovanteCaption(comprovante: Comprovante): string {
  const company = comprovante.companyName.trim() || "SOCIAL PRIME BR";
  const tagLabel =
    comprovante.tagStatus === "liberada"
      ? "Tag liberada"
      : "Aguardando pagamento";
  const lines = [
    `✅ Comprovante de pagamento — ${company}`,
    `👤 Cliente: ${comprovante.clientName}`,
    `💳 Plano: ${comprovante.planName || "Assinatura"}`,
    `💰 Valor pago: ${fmtBRL(comprovante.amountCents)}`,
    `📅 Data do pagamento: ${fmtDateBR(comprovante.paidAt)}`,
    `💵 Forma de pagamento: ${comprovante.method}`,
    `🏷️ Tag do perfil: ${tagLabel}`,
    `🔄 Assinatura renovada até: ${fmtDateBR(comprovante.newDueDate)}`,
    "Segue o comprovante em arquivo (PDF). Obrigado pela preferência! 👑",
  ];
  return lines.join("\n");
}

/**
 * Shares the comprovante PDF as a FILE through the device share sheet —
 * picking WhatsApp there sends the comprovante as a document, not as
 * text. Returns "unsupported" when this browser cannot share files (the
 * caller then falls back to downloading the PDF + opening the WhatsApp
 * chat).
 */
export async function shareComprovantePdf(
  comprovante: Comprovante,
): Promise<"shared" | "cancelled" | "unsupported"> {
  try {
    const file = new File(
      [await buildComprovantePdf(comprovante)],
      comprovantePdfFileName(comprovante),
      { type: "application/pdf" },
    );
    if (
      typeof navigator.share !== "function" ||
      typeof navigator.canShare !== "function" ||
      !navigator.canShare({ files: [file] })
    ) {
      return "unsupported";
    }
    await navigator.share({
      files: [file],
      title: `Comprovante de pagamento ${comprovante.number}`,
      text: comprovanteCaption(comprovante),
    });
    return "shared";
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    return "unsupported";
  }
}
