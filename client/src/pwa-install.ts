// Aplicativo instalável (PWA) — captura do convite de instalação.
//
// O navegador (Chrome/Edge no computador e no Android) dispara UMA vez o
// evento `beforeinstallprompt` quando o painel pode virar aplicativo.
// Esse evento só pode ser usado se for capturado na hora — por isso este
// módulo é importado logo no main.tsx, antes de qualquer tela: ele guarda
// o convite e a seção "Aplicativo do painel" (Configurações) usa o convite
// guardado para mostrar o botão "Instalar o aplicativo" que abre a caixa
// oficial de instalação do sistema.
//
// No iPhone/iPad o Safari nunca dispara esse evento: a instalação lá é
// manual (Compartilhar → Adicionar à Tela de Início) e a seção do
// aplicativo mostra o passo a passo. Sem convite e sem ser iOS, a seção
// mostra as instruções do navegador (menu → Instalar aplicativo).

// O ícone maskable só é referenciado pelo manifesto (não existe <link>
// para ele): este import faz o empacotador publicá-lo junto dos outros
// ícones do aplicativo, e o build.mjs aponta o manifesto para ele.
import "../pwa/icon-maskable-512.png";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    // Impede o mini-banner automático do Chrome: quem convida para
    // instalar é o botão dentro do painel, na hora que o Valter quiser.
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installed = true;
    notify();
  });
}

/** Assina mudanças (convite chegou / aplicativo instalado). Retorna o cancelamento. */
export function subscribeInstall(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

/** O convite de instalação guardado, ou null quando o navegador não ofereceu. */
export function getDeferredPrompt(): BeforeInstallPromptEvent | null {
  return deferredPrompt;
}

/** true depois que o evento `appinstalled` disparou nesta sessão. */
export function wasInstalledThisSession(): boolean {
  return installed;
}

/**
 * Mostra a caixa oficial de instalação do sistema (Android/computador).
 * Retorna "accepted" | "dismissed" | "unavailable" (sem convite guardado).
 */
export async function promptInstall(): Promise<
  "accepted" | "dismissed" | "unavailable"
> {
  const evt = deferredPrompt;
  if (!evt) return "unavailable";
  deferredPrompt = null;
  notify();
  try {
    await evt.prompt();
    const choice = await evt.userChoice;
    return choice.outcome;
  } catch {
    return "unavailable";
  }
}

/** O painel já está rodando como aplicativo instalado (janela própria)? */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
    if (window.matchMedia("(display-mode: fullscreen)").matches) return true;
  } catch {
    // matchMedia indisponível — segue para a checagem do iOS
  }
  // iOS: navigator.standalone === true quando aberto pela Tela de Início.
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true;
}

export type InstallPlatform = "ios" | "android" | "desktop";

export function detectPlatform(): InstallPlatform {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  // iPad moderno se apresenta como Mac; com toque, é iPad.
  if (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return "ios";
  if (/android/i.test(ua)) return "android";
  return "desktop";
}

export type IosBrowser = "safari" | "chrome" | "firefox" | "edge" | "app";

/**
 * No iPhone/iPad, QUAL navegador (ou aplicativo) abriu o painel. Só o
 * Safari mostra "Adicionar à Tela de Início": Chrome/Firefox/Edge de iOS
 * e navegadores embutidos em outros aplicativos escondem a opção, e a
 * tela de instalação avisa isso em vez de deixar o usuário procurando.
 * Retorna null fora do iOS.
 */
export function detectIosBrowser(): IosBrowser | null {
  if (typeof navigator === "undefined") return null;
  if (detectPlatform() !== "ios") return null;
  const ua = navigator.userAgent || "";
  if (/crios/i.test(ua)) return "chrome";
  if (/fxios/i.test(ua)) return "firefox";
  if (/edgios/i.test(ua)) return "edge";
  // Safari de verdade traz "Version/… Safari/…"; o WebKit embutido em
  // outros aplicativos traz "Mobile/…" sem o token "Safari".
  if (/version\/.*safari/i.test(ua)) return "safari";
  if (/safari/i.test(ua)) return "safari";
  return "app";
}
