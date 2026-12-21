# r/code

**Um segundo cérebro para seus agentes de código.**

O r/code é um ambiente de desenvolvimento para agentes (ADE) com a [runelay](https://runelay.cloud) integrada nativamente. Claude Code e Codex compartilham as memórias, as skills e os conectores do seu workspace. Você pode trocar de agente sem explicar o projeto do zero.

![Janela completa do r/code com o grafo de memórias do Atlas e as abas Memórias, Skills e Conectores da runelay](./.github/readme/runelay.png)

## Memórias que acompanham você

Imagine que você definiu com o Claude como a API deve paginar resultados. Dias depois, o Codex pode consultar essa decisão e entender o motivo dela ao revisar uma mudança. No grafo acima, a memória de paginação está ligada à API do projeto Atlas.

## Skills para tarefas recorrentes

Uma skill reúne as instruções que você quer reutilizar com diferentes agentes. No Atlas, a skill **Revisar pull request** orienta o agente a comparar o diff com os critérios da tarefa e conferir os testes.

![Aba Skills da runelay no r/code com seis rotinas do Atlas, de revisão de código a preparação de releases](./.github/readme/skills.png)

## Mais de 1.000 conectores

O catálogo da [runelay](https://runelay.cloud) tem **mais de 1.000 conectores**. Você escolhe quais contas autorizar. Com Linear e GitHub conectados, por exemplo, o agente pode consultar os critérios da tarefa e conferir o pull request na mesma conversa.

![Aba Conectores da runelay no r/code com as integrações do workspace de demonstração](./.github/readme/connectors.png)

_A tela mostra uma seleção fictícia de contas e quantidades de ferramentas para demonstração._

## Como conectar a runelay

O r/code orienta Claude e Codex a consultar a runelay primeiro. Na primeira abertura, entre com Google ou GitHub e confirme a conexão no navegador. Quem ainda não tem conta cria uma ali mesmo. Depois, dá para conectar ou trocar de conta em **runelay**, na barra lateral. Em **Configurações → Ferramentas**, você também pode levar para a runelay os servidores MCP que já usa.

## Da conversa à revisão

![Tarefas do Atlas à esquerda, resposta do agente no centro e diff de math.ts à direita](./.github/readme/review.png)

Na captura acima, o agente adicionou uma função para limitar valores a um intervalo. Abra o **Diff** no painel direito para comparar a explicação com as linhas alteradas. Depois da revisão, você pode fazer commit, enviar a branch e abrir um pull request.

Enquanto uma tarefa roda, abra outra em uma guia. Cada conversa tem seu próprio projeto, branch e ambiente. Se um agente pedir uma decisão, passe o mouse sobre a guia ou a conversa na barra lateral para responder ali mesmo.

## Consulte os arquivos ao lado da conversa

Abra **Arquivos** no painel direito e selecione um Markdown para alternar entre o código-fonte e a prévia. Aqui, o README do projeto mostra como a mesma função controla uma barra de progresso.

![Conversa aberta e README do Atlas renderizado ao lado, com exemplo de código e tabela de resultados](./.github/readme/markdown.png)

_As capturas usam o projeto fictício Atlas e respostas simuladas pelo Replay._

O painel também abre o terminal e o navegador. Para acompanhar agentes em outra máquina, conecte um ambiente remoto, como uma VPS. Em **Uso**, consulte tokens, custos estimados e limites por agente, modelo e dia.

O r/code usa os agentes que você já instalou e as assinaturas que já tem.

> O r/code é um fork **não oficial** do T3 Code. Não é afiliado, endossado nem mantido pela T3 Tools, Inc.

## Instalar

No macOS 13 ou mais novo, com Apple Silicon, cole no Terminal:

```bash
curl -fsSL https://rcode.runelay.com/install | sh
```

O comando baixa o r/code, confere o arquivo e instala em `/Applications`. Para atualizar, rode de novo. Você precisa de pelo menos um agente conectado, como `claude auth login` ou `codex login`.

Os dados do app ficam em `~/.rbots/userdata`.

## Rodar a partir do código

Você precisa do Node na versão indicada em [`package.json`](./package.json) e do [Vite+](https://viteplus.dev) (comando `vp`).

```bash
git clone https://github.com/runelay/r-code.git
cd r-code
vp i
vp run dev:desktop
```

Para abrir no navegador, use `vp run dev` e o link de pareamento que aparece no terminal. Os dados de desenvolvimento ficam em `~/.rbots/dev`.

## Publicar uma versão

Uma tag como `v0.1.0` dispara o [`rcode-release.yml`](./.github/workflows/rcode-release.yml), que monta o DMG e cria a release no GitHub. O `rcode.runelay.com` ([`infra/download`](./infra/download)) entrega a release mais recente do GitHub; enquanto não houver uma pública, entrega a que está no bucket `rcode-releases`.

## Onde fica cada coisa

| Pasta                     | O que tem                                        |
| ------------------------- | ------------------------------------------------ |
| `apps/web`                | Interface                                        |
| `apps/desktop`            | App de desktop (Electron)                        |
| `apps/server`             | Servidor que controla os agentes                 |
| `apps/server/src/runelay` | Integração com a runelay                         |
| `packages`                | Contratos e código compartilhado entre os apps   |
| `docs`                    | Documentação herdada do T3 Code, ainda em inglês |

Por dentro, algumas coisas ainda usam nomes antigos: a pasta de dados `~/.rbots`, o esquema `rbots://` e as variáveis `T3CODE_*`. É de propósito, para não perder dados nem dificultar a atualização.

## Atualizar com o T3 Code

O histórico do projeto original foi mantido, então dá para trazer as novidades dele:

```bash
git remote add upstream https://github.com/pingdotgg/t3code.git
git config remote.origin.gh-resolved base
git fetch upstream
git merge upstream/main
```

A segunda linha faz a tela de pull requests continuar mostrando este repositório, e não o original.

## Licença

O código está sob a [licença MIT](./LICENSE), com copyright da T3 Tools Inc. A licença não cobre o nome, os logos nem os ícones do T3 Code, que seguem a [política de marca](./TRADEMARK.md) da T3 Tools.
