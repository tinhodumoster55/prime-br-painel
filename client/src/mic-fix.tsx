// Liberação do microfone dentro do painel (pedido do Valter): quando o
// navegador bloqueia o microfone da conversa por voz (erro not-allowed /
// permissão negada), o painel mesmo oferece a saída — um botão bem
// visível "Permitir microfone" que pede a permissão de novo na hora
// (getUserMedia). Se a permissão continuar negada, o componente mostra o
// passo a passo para liberar nos Ajustes do iPhone (Safari e app Muse)
// e um botão "Tentar de novo".
//
// Usado na conversa por voz da assistente (Assistant.tsx) e nas seções
// "Erros da conversa por voz" (Configurações da IA e Painel do Bot).

import { useEffect, useState } from "react";
import { CheckCircle2, Mic, RefreshCw } from "lucide-react";

type MicFixState = "idle" | "asking" | "denied" | "granted" | "unsupported";

export function MicPermissionFix({
  onGranted,
  initialDenied = false,
}: {
  // Chamado quando a permissão é concedida pelo botão — a conversa por
  // voz usa isso para voltar a ouvir sozinha.
  onGranted?: () => void;
  // True quando a caixa abre porque a permissão ACABOU de ser negada
  // (ex.: o pedido automático ao abrir a assistente): a caixa já nasce
  // no estado "negado", com o passo a passo dos Ajustes visível, sem
  // precisar de um toque a mais para ele aparecer.
  initialDenied?: boolean;
}) {
  const [state, setState] = useState<MicFixState>(
    initialDenied ? "denied" : "idle",
  );

  // Se a permissão já está negada nas configurações do navegador, abre
  // direto no passo a passo (pedir de novo pelo botão também funciona —
  // o navegador pode mostrar o pedido outra vez).
  useEffect(() => {
    let cancelled = false;
    const perms = navigator.permissions;
    if (!perms?.query) return;
    try {
      perms
        .query({ name: "microphone" as PermissionName })
        .then((st) => {
          if (!cancelled && st.state === "denied") setState("denied");
        })
        .catch(() => undefined);
    } catch {
      // Navegador sem consulta de permissão de microfone: segue no
      // estado inicial, o botão resolve ao ser tocado.
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const requestMic = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState("unsupported");
      return;
    }
    setState("asking");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      // Permissão concedida: solta o microfone na hora — quem usa ele
      // de verdade é o reconhecimento de voz da conversa.
      stream.getTracks().forEach((t) => t.stop());
      setState("granted");
      onGranted?.();
    } catch {
      // Continua negado: mostra o passo a passo dos Ajustes.
      setState("denied");
    }
  };

  if (state === "granted") {
    return (
      <div
        className="rounded-[12px] border border-[rgba(35,165,89,0.55)] bg-[rgba(35,165,89,0.12)] px-3.5 py-3"
        role="status"
      >
        <p className="flex items-center gap-2 text-sm font-bold text-[#4ade80]">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
          Microfone liberado!
        </p>
        <p className="mt-1 text-[13px] leading-snug text-[#c9c9ec]">
          A permissão foi aceita. Agora é só falar que a conversa por voz
          volta a te ouvir.
        </p>
      </div>
    );
  }

  return (
    <div
      className="rounded-[12px] border border-[rgba(242,63,67,0.55)] bg-[rgba(242,63,67,0.10)] px-3.5 py-3"
      role="region"
      aria-label="Microfone bloqueado — como liberar"
    >
      <p className="flex items-center gap-2 text-sm font-bold text-white">
        <Mic className="h-5 w-5 shrink-0 text-[#ff8589]" aria-hidden />
        Microfone bloqueado
      </p>
      <p className="mt-1 text-[13px] leading-snug text-[#c9c9ec]">
        O navegador negou o microfone, por isso a conversa por voz parou.
        Toque no botão para pedir a permissão de novo:
      </p>
      <button
        type="button"
        onClick={requestMic}
        disabled={state === "asking"}
        className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-full bg-[#23a559] px-4 py-3 text-[15px] font-bold text-white shadow-[0_0_16px_rgba(35,165,89,0.45)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Mic className="h-5 w-5" aria-hidden />
        {state === "asking" ? "Pedindo permissão…" : "Permitir microfone"}
      </button>

      {state === "denied" && (
        <div className="mt-3 rounded-[10px] bg-[rgba(0,0,0,0.35)] px-3 py-2.5">
          <p className="text-[13px] leading-snug font-bold text-white">
            Ainda negado? Libere nos Ajustes do iPhone:
          </p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-[13px] leading-snug text-[#e9e9f6]">
            <li>Abra o app <strong>Ajustes</strong> (a engrenagem cinza).</li>
            <li>Desça e toque em <strong>Apps</strong>.</li>
            <li>Toque em <strong>Safari</strong>.</li>
            <li>
              Desça até <strong>Microfone</strong> e toque em{" "}
              <strong>Permitir</strong>.
            </li>
          </ol>
          <p className="mt-2 text-[13px] leading-snug text-[#e9e9f6]">
            Se você abriu o painel pelo <strong>app Muse</strong>:{" "}
            <strong>Ajustes &gt; Muse &gt; Microfone</strong> — deixe o
            microfone <strong>ligado</strong>.
          </p>
          <p className="mt-2 text-[13px] leading-snug text-[#c9c9ec]">
            Depois de liberar, volte aqui e toque em tentar de novo:
          </p>
          <button
            type="button"
            onClick={requestMic}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#2563ff] to-[#a855f7] px-4 py-2.5 text-sm font-bold text-white transition hover:brightness-110"
          >
            <RefreshCw className="h-4.5 w-4.5" aria-hidden />
            Tentar de novo
          </button>
        </div>
      )}

      {state === "unsupported" && (
        <p className="mt-2.5 text-[13px] leading-snug text-[#ffc9cd]" role="alert">
          Este navegador não deixou pedir o microfone por aqui. Libere nos
          Ajustes do iPhone: <strong>Ajustes &gt; Apps &gt; Safari &gt;
          Microfone &gt; Permitir</strong> — ou, no app Muse,{" "}
          <strong>Ajustes &gt; Muse &gt; Microfone</strong> ligado. Depois
          feche e abra o painel de novo.
        </p>
      )}
    </div>
  );
}

// Um erro registrado é de microfone bloqueado (permissão negada) quando a
// mensagem fala do bloqueio/not-allowed — é nesses casos que as seções
// de erros de voz mostram a caixa de liberação.
export function isMicBlockedError(detail: string): boolean {
  return /not-allowed|permissão de microfone foi negada|bloqueou o microfone/i.test(
    detail,
  );
}
