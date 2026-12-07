# SOCIAL PRIME BR — Painel como aplicativo (computador, Android e iOS)

Pedido do Valter (2026-12-06): transformar o painel em **aplicativo mesmo**,
funcionando no computador e no iOS e no Android — não só "abrir no navegador".

## O que foi construído

O painel virou um **aplicativo instalável (PWA — Progressive Web App)**, a
forma oficial de um sistema web virar aplicativo sem loja:

- **Ícone próprio** na tela inicial / área de trabalho / lista de apps: a
  coroa e o nome SOCIAL PRIME BR, gerados da logo oficial.
- **Janela própria, tela cheia** (`display: standalone`): abre sem barra de
  endereços, sem abas do navegador — igual a um aplicativo nativo.
- **Mesmos dados, mesma senha, mesmo servidor**: o aplicativo É o painel
  instalado no aparelho; nada é copiado nem duplicado. Instalou, fez login
  uma vez, usa igual.
- **Funciona nos três**: Windows/Mac/Linux (Chrome e Edge), Android
  (Chrome) e iPhone/iPad (Safari).

## Como instalar (o que o Valter faz em cada aparelho)

Dentro do painel: **Configurações → Aplicativo do painel** (primeira seção
da página). Lá tem o botão de instalar (quando o navegador libera) e o
passo a passo de cada aparelho:

- **Computador**: Chrome/Edge → ícone de instalar na barra de endereços
  (ou menu ⋮ → "Instalar SOCIAL PRIME BR") → Instalar. Ganha ícone na área
  de trabalho e no menu de programas.
- **Android**: Chrome → menu ⋮ → "Instalar aplicativo" → Instalar. Fica na
  tela inicial e na lista de apps.
- **iPhone/iPad**: Safari → Compartilhar → "Adicionar à Tela de Início" →
  Adicionar. Fica na tela inicial e abre em tela cheia.

Não precisa de Play Store/App Store, não baixa arquivo .apk/.ipa e não
custa nada: quem instala é o próprio navegador, pelo manifesto do app.

## Como funciona por dentro

| Peça | Onde fica | Papel |
| --- | --- | --- |
| Manifesto do app | `client/pwa/manifest.webmanifest` → publicado em `dist/assets/manifest-<hash>.webmanifest` | nome, cores, `start_url`/`scope` `../`, `display: standalone`; o conteúdo é regravado pelo build com os nomes reais dos ícones |
| Ícones (192, 512, maskable 512, Apple 180) | `client/pwa/` → publicados em `dist/assets/` | gerados da logo oficial (coroa + SOCIAL PRIME BR; maskable com respiro no azul-marinho do painel) |
| Metas de aplicativo | `client/index.html` | `theme-color`, `apple-mobile-web-app-capable`, `apple-touch-icon`, link do manifesto |
| Etapa do build | `client/build.mjs` (bloco `[aplicativo]`) | regrava o manifesto publicado com os nomes emitidos dos ícones em TODO build — e falha o build se algum arquivo do app não for publicado |
| Convite de instalação | `client/src/pwa-install.ts` | captura o `beforeinstallprompt` na abertura e guarda para o botão |
| Seção no painel | `client/src/app-install.tsx` | botão "Instalar o aplicativo agora" + passo a passo por aparelho + aviso quando já está rodando como app |
| Respiro da barra de status | `client/src/theme.css` (`.pwa-standalone`) | no modo aplicativo, empurra o conteúdo para baixo do notch/barra de status |

### Por que NÃO tem service worker em arquivo separado

O empacotador do painel (CVM) aceita **exatamente um** arquivo `.js` no
cliente — um `sw.js` separado quebraria a publicação. E ele não faz falta
para instalar: manifesto + ícones + metas já liberam a instalação nos
navegadores atuais. Sem service worker o painel **não funciona offline**
(precisa de internet, como sempre precisou — os dados vivem no servidor) e
nunca corre o risco de um cache velho travar o painel numa versão antiga.

### Por que o manifesto mora em `assets/` com os nomes dos ícones regravados

O empacotador resolve os `<link>` do `index.html` como arquivos do
projeto e publica tudo em `dist/assets/` com nomes com hash (é assim com
as logos). Ele reescreve o `href` do manifesto no HTML, mas NÃO o conteúdo
do manifesto — então a etapa `[aplicativo]` do `build.mjs` regrava o
manifesto publicado trocando os `src` dos ícones pelos nomes reais
emitidos. O ícone maskable, que não tem `<link>` próprio, é publicado por
um import no `pwa-install.ts`. E o empacotador CVM copia esses arquivos
preservando o caminho relativo, igual às imagens que já funcionam hoje.

## Atualizações sem perder o aplicativo

A etapa `[aplicativo]` roda **dentro do build oficial**, igual à
ofuscação: toda republicação do painel sai com manifesto e ícones juntos,
sem passo manual. Quem já instalou não precisa instalar de novo — o
aplicativo instalado aponta para o mesmo endereço e recebe a versão nova
ao abrir (o login continua o mesmo).

## Limites honestos

- A instalação é feita **pelo navegador de cada aparelho**; dentro do app
  do Muse (ou de outros apps) o navegador esconde a opção de instalar —
  por isso a seção do painel manda abrir o painel no Chrome/Safari.
- Não é um app de loja (Play Store/App Store): não aparece nas lojas, não
  tem .apk/.ipa. Em troca, instala em segundos, de graça, nos três
  sistemas, e atualiza sozinho.
