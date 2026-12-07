// Seção "Aplicativo do painel" (Configurações) e janela "Baixar
// aplicativo" — transforma o painel em aplicativo instalado de verdade:
// computador, Android e iOS.
//
// O painel é um PWA: manifesto + ícones publicados pelo build (ver
// client/build.mjs e docs/APLICATIVO.md). A instalação funciona assim:
//
// - TODOS os botões "Baixar aplicativo" do painel (barra lateral, trilho,
//   menu do servidor, Início) chamam handleInstallRequest(): se o
//   navegador já liberou a instalação (convite `beforeinstallprompt`
//   guardado por pwa-install.ts), UM toque abre direto a caixa oficial de
//   instalação do sistema — sem passar pela janela de instruções. A
//   janela só abre quando não há convite (iPhone, navegador que ainda
//   não liberou, ou convite recusado).
// - Na janela e na seção de Configurações, o conteúdo é focado no
//   aparelho detectado: o passo a passo DESTE aparelho vem primeiro, em
//   destaque e em largura cheia; os outros aparelhos ficam abaixo.
// - iPhone/iPad: o Safari nunca oferece convite programático — a
//   instalação lá é Compartilhar → Adicionar à Tela de Início, e nenhum
//   site consegue fazer esse toque pelo usuário. O cartão do iOS muda
//   conforme ONDE o painel foi aberto (detectIosBrowser):
//   · no Safari: os 3 toques da instalação, com o botão Compartilhar
//     desenhado em destaque;
//   · dentro de outro aplicativo (o caso real do Valter, que abre o
//     painel pelo aplicativo do Muse): a opção de instalar nem existe
//     ali dentro, então o cartão lidera com a ÚNICA rota que funciona —
//     sair para o Safari pelos ⋯/Compartilhar do aplicativo ("Abrir no
//     Safari") e só então os toques de instalar. Antes esta tela só
//     mostrava um aviso "abra no Safari" e os passos do Safari, um
//     beco sem saída para quem estava dentro do aplicativo: era esse o
//     "botão não funciona" que o Valter relatou.
//   · no Chrome/Firefox/Edge do iPhone: o primeiro passo é abrir no
//     Safari; os toques de instalar vêm depois.
// - Se o painel já está rodando como aplicativo (janela própria), avisa
//   que está tudo certo.

import { useEffect, useState, type ReactNode } from "react";
import {
  CheckCircle2,
  Download,
  Monitor,
  MoreHorizontal,
  MoreVertical,
  Plus,
  Share,
  Smartphone,
  TriangleAlert,
  X,
} from "lucide-react";
import logoUrl from "./assets/logo-social-prime-br.jpg";
import {
  detectIosBrowser,
  detectPlatform,
  getDeferredPrompt,
  isStandalone,
  promptInstall,
  subscribeInstall,
  wasInstalledThisSession,
  type InstallPlatform,
} from "./pwa-install";

/**
 * O que acontece ao tocar em qualquer botão "Baixar aplicativo" do
 * painel: se o navegador já liberou a instalação, abre DIRETO a caixa
 * oficial de instalação do sistema (um toque, sem janela no meio). Sem
 * convite — iPhone, navegador que ainda não liberou ou painel já
 * instalado — abre a janela com as instruções do aparelho.
 */
export async function handleInstallRequest(
  openSteps: () => void,
): Promise<void> {
  if (isStandalone() || wasInstalledThisSession()) {
    openSteps();
    return;
  }
  if (getDeferredPrompt() !== null) {
    const outcome = await promptInstall();
    if (outcome === "accepted") return;
  }
  openSteps();
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#5865f2] text-[11px] font-bold text-white">
        {n}
      </span>
      <span className="text-sm leading-snug text-[#e9e9f6]">{children}</span>
    </li>
  );
}

// Nome de onde o painel foi aberto no iPhone quando NÃO foi no Safari —
// usado no primeiro passo do cartão ("abra no Safari"), que substitui o
// antigo aviso solto: em vez de só avisar, o cartão agora ensina a rota.
function iosNonSafariWhere(browser: "chrome" | "firefox" | "edge"): string {
  return browser === "chrome"
    ? "no Chrome do iPhone"
    : browser === "firefox"
      ? "no Firefox do iPhone"
      : "no Edge do iPhone";
}

// O botão Compartilhar do Safari desenhado em destaque: é o primeiro
// toque da instalação no iPhone, na barra de baixo do Safari.
function SafariShareHint() {
  return (
    <div className="mt-3 flex items-center gap-3 rounded-[8px] bg-[#0d0d24] px-3 py-2.5">
      <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#5865f2] text-white">
        <span
          className="absolute inset-0 animate-ping rounded-full bg-[#5865f2]/40"
          aria-hidden
        />
        <Share className="relative h-5 w-5" aria-hidden />
      </span>
      <p className="text-sm leading-snug text-[#e9e9f6]">
        É <strong>este botão</strong> — o quadrado com a seta para cima, na
        barra de baixo do Safari — que começa a instalação.
      </p>
    </div>
  );
}

function PlatformSteps({
  platform,
  current,
  prominent = false,
}: {
  platform: InstallPlatform;
  current: boolean;
  prominent?: boolean;
}) {
  const wrap = `rounded-[10px] border p-3.5 ${
    current
      ? "border-[#5865f2] bg-[#101024]"
      : "border-[var(--border)] bg-[#101024]/60"
  } ${prominent ? "sm:p-5" : ""}`;
  const head = (
    title: string,
    Icon: typeof Monitor,
  ) => (
    <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-white">
      <Icon className="h-4.5 w-4.5 text-[#949cf7]" aria-hidden />
      {title}
      {current && (
        <span className="rounded bg-[#5865f2] px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
          Este aparelho
        </span>
      )}
    </p>
  );

  if (platform === "ios") {
    const iosBrowser = detectIosBrowser();

    // Painel aberto DENTRO de outro aplicativo (o caso do Valter: ele
    // abre o painel pelo aplicativo do Muse). Ali dentro o iPhone não
    // tem opção de instalar — nem Compartilhar → Adicionar à Tela de
    // Início existe — então os passos do Safari sozinhos eram um beco
    // sem saída. O cartão lidera com a rota que funciona a partir de
    // onde ele está: sair para o Safari pelo menu do próprio aplicativo
    // e só então instalar.
    if (prominent && iosBrowser === "app") {
      return (
        <div className={wrap}>
          {head("iPhone e iPad (iOS)", Smartphone)}
          <p className="mt-2 flex items-start gap-2 rounded-[8px] border border-[#f0b232]/60 bg-[#f0b232]/10 p-3 text-sm font-medium text-[#ffd97a]">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <span>
              Você abriu o painel <strong>dentro de outro aplicativo</strong>{" "}
              — é por isso que tocar em baixar não instala: no iPhone, a
              instalação só existe no <strong>Safari</strong>. Primeiro abra
              o painel no Safari, com os toques 1 e 2:
            </span>
          </p>
          <ol className="mt-2.5 grid gap-2">
            <Step n={1}>
              Toque nos{" "}
              <MoreHorizontal className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
              <strong>três pontinhos</strong> ou no botão{" "}
              <Share className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
              <strong>Compartilhar</strong> do aplicativo, no canto da tela.
            </Step>
            <Step n={2}>
              Toque em <strong>Abrir no Safari</strong> — o painel abre no
              navegador do iPhone.
            </Step>
            <Step n={3}>
              Já no Safari, toque em{" "}
              <Share className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
              <strong>Compartilhar</strong>, na barra de baixo.
            </Step>
            <Step n={4}>
              Toque em <Plus className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
              <strong>Adicionar à Tela de Início</strong>.
            </Step>
            <Step n={5}>
              Toque em <strong>Adicionar</strong> — o ícone da SOCIAL PRIME
              BR aparece na tela inicial e o painel abre como aplicativo,
              em tela cheia.
            </Step>
          </ol>
          <p className="mt-3 text-xs text-[var(--dim)]">
            Sem passar pelo Safari não há como o iPhone criar o ícone:
            nenhum botão dentro de um aplicativo consegue instalar outro —
            é uma trava do iPhone, não do painel.
          </p>
        </div>
      );
    }

    // Chrome/Firefox/Edge do iPhone: a opção de instalar também não
    // aparece nesses navegadores — o primeiro passo é abrir no Safari.
    const nonSafariBrowser =
      iosBrowser === "chrome" || iosBrowser === "firefox" || iosBrowser === "edge"
        ? iosBrowser
        : null;
    const needsSafariFirst = prominent && nonSafariBrowser !== null;

    return (
      <div className={wrap}>
        {head("iPhone e iPad (iOS)", Smartphone)}
        {prominent && (
          <>
            <p className="mt-2 text-sm text-[var(--dim)]">
              No iPhone a instalação é feita pelo próprio Safari — são só
              estes toques:
            </p>
            {needsSafariFirst && nonSafariBrowser && (
              <p className="mt-3 flex items-start gap-2 rounded-[8px] border border-[#f0b232]/60 bg-[#f0b232]/10 p-3 text-sm font-medium text-[#ffd97a]">
                <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                <span>
                  Você abriu o painel{" "}
                  <strong>{iosNonSafariWhere(nonSafariBrowser)}</strong>. No
                  iPhone, a opção de instalar só aparece no{" "}
                  <strong>Safari</strong> — comece pelo toque 1.
                </span>
              </p>
            )}
            <SafariShareHint />
          </>
        )}
        <ol className="mt-2.5 grid gap-2">
          {needsSafariFirst ? (
            <>
              <Step n={1}>
                Abra o painel no <strong>Safari</strong>: no menu{" "}
                <MoreVertical className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
                ou em{" "}
                <Share className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
                <strong>Compartilhar</strong> deste navegador, toque em{" "}
                <strong>Abrir no Safari</strong>.
              </Step>
              <Step n={2}>
                Já no Safari, toque em{" "}
                <Share className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
                <strong>Compartilhar</strong>, na barra de baixo.
              </Step>
              <Step n={3}>
                Toque em <Plus className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
                <strong>Adicionar à Tela de Início</strong>.
              </Step>
              <Step n={4}>
                Toque em <strong>Adicionar</strong> — o ícone da SOCIAL
                PRIME BR aparece na tela inicial e o painel abre como
                aplicativo, em tela cheia.
              </Step>
            </>
          ) : (
            <>
              <Step n={1}>
                Com o painel aberto no <strong>Safari</strong>, toque em{" "}
                <Share className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
                <strong>Compartilhar</strong>, na barra de baixo.
              </Step>
              <Step n={2}>
                Toque em <Plus className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
                <strong>Adicionar à Tela de Início</strong>.
              </Step>
              <Step n={3}>
                Toque em <strong>Adicionar</strong> — o ícone da SOCIAL PRIME BR
                aparece na tela inicial e o painel abre como aplicativo, em tela
                cheia.
              </Step>
            </>
          )}
        </ol>
      </div>
    );
  }

  if (platform === "android") {
    return (
      <div className={wrap}>
        {head("Android", Smartphone)}
        <ol className="mt-2.5 grid gap-2">
          <Step n={1}>
            Abra o painel no <strong>Chrome</strong>.
          </Step>
          <Step n={2}>
            Toque no menu{" "}
            <MoreVertical className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
            (três pontinhos, no canto de cima).
          </Step>
          <Step n={3}>
            Toque em <strong>Instalar aplicativo</strong> (ou "Adicionar à
            tela inicial").
          </Step>
          <Step n={4}>
            Confirme em <strong>Instalar</strong> — o painel vira um
            aplicativo na tela inicial e na lista de apps do celular.
          </Step>
        </ol>
      </div>
    );
  }

  return (
    <div className={wrap}>
      {head("Computador (Windows, Mac e Linux)", Monitor)}
      <ol className="mt-2.5 grid gap-2">
        <Step n={1}>
          Abra o painel no <strong>Chrome</strong> ou no <strong>Edge</strong>.
        </Step>
        <Step n={2}>
          Clique no ícone de <strong>instalar</strong> que aparece na barra
          de endereços (um monitor com uma seta) — ou no menu{" "}
          <MoreVertical className="inline h-4 w-4 align-[-2px]" aria-hidden />{" "}
          do navegador → <strong>Instalar SOCIAL PRIME BR</strong>.
        </Step>
        <Step n={3}>
          Confirme em <strong>Instalar</strong> — o painel ganha ícone na
          área de trabalho e no menu de programas, e abre em janela própria,
          sem barra de endereços.
        </Step>
      </ol>
    </div>
  );
}

function AppInstallContent() {
  const [standalone, setStandalone] = useState<boolean>(() => isStandalone());
  const [canPrompt, setCanPrompt] = useState<boolean>(
    () => getDeferredPrompt() !== null,
  );
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const platform = detectPlatform();

  useEffect(() => {
    const sync = () => {
      setStandalone(isStandalone() || wasInstalledThisSession());
      setCanPrompt(getDeferredPrompt() !== null);
    };
    const unsub = subscribeInstall(sync);
    window.addEventListener("focus", sync);
    return () => {
      unsub();
      window.removeEventListener("focus", sync);
    };
  }, []);

  const install = async () => {
    setBusy(true);
    setNote(null);
    const outcome = await promptInstall();
    setBusy(false);
    if (outcome === "accepted") {
      setNote(
        "Pronto! O aplicativo está sendo instalado — procure o ícone da SOCIAL PRIME BR na tela inicial ou na área de trabalho.",
      );
    } else if (outcome === "dismissed") {
      setNote(
        "Instalação cancelada. Sem problema: é só tocar no botão de novo ou seguir o passo a passo do seu aparelho aqui embaixo.",
      );
    } else {
      setNote(
        "O navegador não liberou a caixa de instalação agora. Siga o passo a passo do seu aparelho aqui embaixo que dá certo — ele aparece quando o painel é aberto direto no navegador (Chrome no computador e no Android, Safari no iPhone).",
      );
    }
    setCanPrompt(getDeferredPrompt() !== null);
  };

  const others: InstallPlatform[] = (
    ["ios", "android", "desktop"] as InstallPlatform[]
  ).filter((p) => p !== platform);

  return (
    <>
      <div className="flex items-center gap-3">
        <img
          src={logoUrl}
          alt="Logo da SOCIAL PRIME BR"
          className="h-14 w-14 shrink-0 rounded-[14px] object-cover"
        />
        <div className="min-w-0">
          <h2 className="font-display text-[22px] font-semibold tracking-wide text-white uppercase">
            Aplicativo do painel
          </h2>
          <p className="text-sm text-[var(--dim)]">
            Instale o painel como aplicativo no computador, no Android e no
            iPhone — ícone próprio, tela cheia, sem barra de endereços. É o
            mesmo painel, com os mesmos dados e a mesma senha.
          </p>
        </div>
      </div>

      {standalone ? (
        <p className="flex items-start gap-2 rounded-[10px] border border-[#23a559]/60 bg-[#23a559]/10 p-3.5 text-sm font-medium text-[#7ee2ae]">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          Você já está usando o painel como aplicativo instalado neste
          aparelho. Para instalar em outro aparelho ou computador, abra o
          painel nele e toque em "Baixar aplicativo".
        </p>
      ) : canPrompt ? (
        <div className="grid gap-2">
          <button
            type="button"
            onClick={() => void install()}
            disabled={busy}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-[10px] bg-[#23a559] px-4 py-3.5 text-lg font-bold text-white shadow-[0_4px_16px_rgba(35,165,89,0.45)] transition-colors hover:bg-[#1e9150] disabled:opacity-60"
          >
            <Download className="h-6 w-6" aria-hidden />
            {busy ? "Abrindo a instalação…" : "Instalar o aplicativo agora"}
          </button>
          <p className="text-xs text-[var(--dim)]">
            Este navegador já liberou a instalação: um toque abre a caixa
            oficial do sistema para confirmar — o aplicativo instala na
            hora, sem passo a passo.
          </p>
        </div>
      ) : (
        platform !== "ios" && (
          <div className="grid gap-2">
            <button
              type="button"
              onClick={() => void install()}
              disabled={busy}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-[10px] bg-[#5865f2] px-4 py-3.5 text-lg font-bold text-white shadow-[0_4px_16px_rgba(88,101,242,0.45)] transition-colors hover:bg-[#4752c4] disabled:opacity-60"
            >
              <Download className="h-6 w-6" aria-hidden />
              {busy ? "Abrindo a instalação…" : "Instalar o aplicativo agora"}
            </button>
            <p className="text-xs text-[var(--dim)]">
              Um toque tenta abrir a instalação oficial do sistema. Se o
              navegador ainda não liberou, o passo a passo do seu aparelho
              logo abaixo instala do mesmo jeito.
            </p>
          </div>
        )
      )}

      {note && (
        <p className="rounded-[10px] border border-[var(--border)] bg-[#101024] p-3 text-sm text-[#e9e9f6]">
          {note}
        </p>
      )}

      {/* O aparelho atual em destaque, em largura cheia; os outros
          aparelhos vêm depois, menores. */}
      <PlatformSteps platform={platform} current prominent />

      <div className="grid gap-3 md:grid-cols-2">
        {others.map((p) => (
          <PlatformSteps key={p} platform={p} current={false} />
        ))}
      </div>

      <p className="text-xs text-[var(--dim)]">
        Se a instalação não aparecer, abra o painel direto no navegador do
        aparelho (Chrome no computador e no Android, Safari no iPhone) —
        dentro de outros aplicativos o navegador esconde a opção de
        instalar. Não precisa de loja de aplicativos nem de baixar arquivo:
        a instalação é feita pelo próprio navegador, de graça.
      </p>
    </>
  );
}

export function AppInstallSection() {
  return (
    <section
      className="panel-metal grid content-start gap-4 p-4 sm:p-5 lg:col-span-2"
      aria-label="Aplicativo do painel"
    >
      <AppInstallContent />
    </section>
  );
}

// Janela "Baixar aplicativo" — abre quando o toque no botão não pôde
// instalar direto (iPhone ou navegador sem convite liberado): mostra a
// instalação deste aparelho em destaque. Fecha no X, no fundo escuro ou
// no Esc.
export function AppInstallModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 px-0 pt-0 pb-28 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Baixar aplicativo — instalar o painel no celular"
      onClick={onClose}
    >
      <div
        className="panel-metal mx-2 grid max-h-[calc(100dvh-8rem)] w-full content-start gap-4 vscroll overflow-y-auto rounded-[var(--radius)] p-4 sm:mx-0 sm:max-h-[92vh] sm:max-w-3xl sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-base font-bold text-white">
            <Download className="h-5 w-5 text-[#949cf7]" aria-hidden />
            Baixar aplicativo — instalar no celular
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar instalação do aplicativo"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[var(--dim)] transition hover:bg-white/5 hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <AppInstallContent />
      </div>
    </div>
  );
}
