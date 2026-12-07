# Ofuscação de código — SOCIAL PRIME BR · Painel de Cobrança

Sistema de proteção do código distribuído, implantado a pedido do Valter.
Objetivo: dificultar leitura, compreensão e engenharia reversa por
terceiros, **sem alterar o funcionamento do painel**.

## Análise da estrutura — o que pode e deve ser ofuscado

| Parte do projeto | Vai para o navegador do cliente? | Ofuscar? |
| --- | --- | --- |
| `client/dist/assets/*.js` (pacote JavaScript gerado no build) | **Sim** — é o único código executável distribuído | **Sim — é aqui que a ofuscação atua** |
| `client/dist/assets/*.css` | Sim | Já sai minificado pelo build; CSS não guarda lógica nem segredos, não há ofuscação aplicável |
| `client/src/**` (código-fonte TypeScript/React) | Não — é compilado; o fonte nunca é publicado | Não — permanece legível para manutenção; quem recebe o painel recebe só o pacote gerado |
| `server/src/**` (ações, banco de dados, regras de cobrança) | **Nunca** — roda só no servidor | Não precisa e não deve: não é distribuído a ninguém |
| Imagens (logos) | Sim | Não são código |

## Como funciona

1. O build oficial gera o pacote de produção normalmente (React em modo
   production + minificação do Bun).
2. Em seguida, ainda dentro do mesmo build (`client/build.mjs`), cada
   arquivo `.js` distribuído passa pelo **javascript-obfuscator**:
   - identificadores renomeados para nomes hexadecimais
     (`_0x1cc7`, `_0x4628ca`, …);
   - strings literais (textos da interface, nomes internos, nomes das
     ações chamadas no servidor) removidas do código visível e guardadas
     numa tabela de strings **embaralhada, rotacionada e codificada em
     base64**, decodificada apenas em tempo de execução;
   - código compactado em linha única, sem comentários nem formatação.
3. O resultado é JavaScript válido e funcionalmente idêntico: mesmas
   telas, mesmas ações, mesmo banco de dados, mesmas integrações.

Verificação feita na implantação (pacote final publicado, 965 KB →
1,9 MB): "SOCIAL PRIME BR", "createClient", "listClients",
"getDashboard", "Vencimento", "Comprovante", "Cobrança" e "clientes"
têm **0 ocorrências** em texto puro no arquivo distribuído, que passa na
validação de sintaxe e no empacotador do painel. O que continua legível,
por natureza e não por falha: (a) as **chaves de objeto** do contrato de
dados com o servidor (ex.: `whatsapp`, `dueDate`, `vencimento`) — elas
são os nomes dos campos enviados em JSON a cada chamada, visíveis no
tráfego de rede de qualquer sessão, então escondê-las no arquivo não
acrescentaria proteção; e (b) a string reservada abaixo.

Única exceção deliberada: a string `"return this"` fica literal. Ela é o
argumento de `Function("return this")`, o idioma público que a biblioteca
lodash usa para detectar o objeto global — e o empacotador do painel, por
segurança, só aceita essa construção com o argumento literal. Não é
lógica nem dado do painel (é idêntica em qualquer site que use a
biblioteca); todo o restante das strings é ofuscado.

## Processo seguro de atualização (a proteção não se perde)

- A ofuscação faz parte do próprio build (`client/build.mjs`), não é um
  passo manual: **toda atualização publicada do painel já sai ofuscada
  automaticamente**.
- Nunca edite os arquivos de `client/dist/` na mão — eles são gerados e
  seriam sobrescritos no próximo build. Para mudar a proteção, ajuste
  `OBFUSCATOR_OPTIONS` em `client/build.mjs`.
- O pacote `javascript-obfuscator` está registrado como dependência de
  desenvolvimento em `package.json`, então um ambiente novo o instala
  junto com o restante do projeto.

## Limites honestos da proteção

- Ofuscação **dificulta muito** a leitura e a cópia do código, mas nenhum
  código executado no navegador do visitante pode ser tornado 100%
  ilegível — quem recebe o programa sempre pode, com esforço suficiente,
  analisá-lo em execução. É por isso que as regras sensíveis do negócio
  (preços, vencimentos, banco de dados, chaves) vivem no **servidor**,
  que nunca é distribuído: essa parte já estava protegida por arquitetura.
- Opções extremas de ofuscadores (achatar fluxo de controle, injetar
  código morto, autodefesa) foram avaliadas e **não** ativadas: no pacote
  deste painel elas multiplicavam o tamanho por mais de 6× e arriscavam
  travar ou quebrar o painel no celular, sem ganho proporcional.
