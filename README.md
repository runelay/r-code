<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/readme/banner-dark.svg" />
  <img src="./.github/readme/banner-light.svg" alt="r/code: seus agentes, um cérebro só" width="100%" />
</picture>

<p align="center">
  <a href="./LICENSE"><img alt="Licença MIT" src="https://img.shields.io/badge/licen%C3%A7a-MIT-f0a050?style=flat-square" /></a>
  <img alt="macOS, Windows e Linux" src="https://img.shields.io/badge/desktop-macOS%20%7C%20Windows%20%7C%20Linux-555555?style=flat-square" />
  <a href="https://runelay.cloud"><img alt="runelay integrada" src="https://img.shields.io/badge/runelay-integrada-7c5cff?style=flat-square" /></a>
  <img alt="Electron" src="https://img.shields.io/badge/app-Electron-47848f?style=flat-square&logo=electron&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/linguagem-TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white" />
</p>

<p align="center"><a href="https://runelay.com">runelay.com</a></p>

<p align="center">
  O <b>r/code</b> é um ambiente de desenvolvimento para agentes de código, com a <a href="https://runelay.cloud">runelay</a> dentro.<br />
  Claude Code e Codex compartilham as <b>mesmas</b> memórias, skills e conectores.
</p>

<p align="center">
  <a href="#-instalar"><b>Instalar</b></a> ·
  <a href="#-conectar-a-runelay"><b>Conectar a runelay</b></a> ·
  <a href="https://docs.runelay.com"><b>Docs</b></a> ·
  <a href="https://x.com/andersonbrdev"><b>Acompanhe no X</b></a> ·
  <a href="https://github.com/sponsors/Andsu-dev"><b>☕ Apoie</b></a>
</p>

<br />

<p align="center">
  <img src="./.github/readme/hero.webp" alt="Janela do r/code com as conversas à esquerda e o grafo de memórias da runelay no centro" width="960" />
</p>

> O r/code é um fork **não oficial** do T3 Code. Não é afiliado, endossado nem mantido pela T3 Tools, Inc.

## ✨ Por quê

Cada agente começa do zero. Você explica o projeto para o Claude, repete para o Codex e copia a mesma skill para duas pastas.

No r/code, esse contexto fica na runelay, e o app orienta Claude e Codex a consultá-la primeiro. Você troca de agente sem explicar tudo de novo.

## 🎬 Recursos

<table>
<tr>
<td width="45%">
<h3>Memórias que acompanham você</h3>
<p>Você decide com o Claude como a API pagina os resultados. Dias depois, o Codex encontra essa decisão e o motivo dela. O grafo mostra como uma memória se liga à outra.</p>
<p><a href="https://docs.runelay.com/memories-and-skills/">Docs →</a></p>
</td>
<td><img src="./.github/readme/memories.webp" alt="Parte do grafo de memórias, com a API ligada a paginação, webhooks e autenticação" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Skills para o que se repete</h3>
<p>Escreva uma vez como revisar um pull request ou preparar uma release. Claude e Codex seguem as mesmas instruções.</p>
<p><a href="https://docs.runelay.com/memories-and-skills/#skills">Docs →</a></p>
</td>
<td><img src="./.github/readme/skills.webp" alt="Aba Skills com rotinas como Revisar pull request e Preparar release" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Mais de 1.000 conectores</h3>
<p>Autorize GitHub, Linear ou Notion uma vez na runelay. O agente lê a tarefa e confere o pull request na mesma conversa.</p>
<p><a href="https://docs.runelay.com/connections/">Docs →</a></p>
</td>
<td><img src="./.github/readme/connectors.webp" alt="Aba Conectores com GitHub, Linear, Figma, Notion e outros serviços" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Os agentes que você já usa</h3>
<p>Claude Code, Codex, Cursor, Antigravity, OpenCode e outros, com as assinaturas que você já tem. Cada conversa tem seu projeto, sua branch e seu ambiente, e abre em uma guia.</p>
<p><a href="./docs/user/README.md">Docs →</a></p>
</td>
<td><img src="./.github/readme/agents.webp" alt="Campo de mensagem da tela inicial, com projeto, branch, permissão e modelo" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Revise ao lado da conversa</h3>
<p>Compare a explicação do agente com as linhas alteradas. Depois faça commit, envie a branch e abra o pull request sem sair do app.</p>
<p><a href="./docs/user/diffs.md">Docs →</a></p>
</td>
<td><img src="./.github/readme/diff.webp" alt="Resposta do agente ao lado do diff de math.ts" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Arquivos, terminal e navegador</h3>
<p>O painel direito abre os arquivos do projeto, com prévia de Markdown, além do terminal e do navegador.</p>
<p><a href="./docs/user/terminal.md">Docs →</a></p>
</td>
<td><img src="./.github/readme/files.webp" alt="Painel direito com o README do projeto já formatado, com código e tabela" width="100%" /></td>
</tr>
</table>

<p align="center"><sub>As capturas usam um projeto fictício, o Atlas, e dados de demonstração.</sub></p>

E também:

- **Responda sem trocar de tela.** Quando um agente fizer uma pergunta, passe o mouse na conversa ou na guia e responda ali.
- **Uso e custo.** Tokens, custo estimado e limites por agente, modelo e dia.
- **Ambientes remotos.** Rode os agentes em outra máquina, como uma VPS, e acompanhe daqui.
- **Spotify.** Um mini player na barra lateral controla o app do Spotify no Mac.
- **Em português.** O padrão é pt-BR, e dá para trocar o idioma nas configurações.

## 📦 Instalar

No macOS 13 ou mais novo, com Apple Silicon, ou no Linux x86_64, cole no terminal:

```bash
curl -fsSL https://rcode.runelay.com/install | sh
```

O comando baixa o r/code, confere o arquivo e instala: em `/Applications` no macOS, pelo pacote `.deb` no Ubuntu e no Debian, ou como AppImage em `~/.local/bin` nas outras distribuições. O app avisa quando sai uma versão nova e atualiza com um botão.

No Windows 10 ou mais novo, baixe o [instalador](https://rcode.runelay.com/download/r-code-x64.exe). Ele ainda não tem assinatura digital, então o SmartScreen pode avisar: clique em **Mais informações** e depois em **Executar assim mesmo**. O app avisa quando sai uma versão nova e atualiza com um botão.

Você precisa de pelo menos um agente conectado, como `claude auth login` ou `codex login`.

Os dados do app ficam em `~/.rbots/userdata`.

## 🔌 Conectar a runelay

1. Na primeira abertura, entre com Google, GitHub ou e-mail. Quem ainda não tem conta cria uma ali mesmo.
2. Confirme a conexão no navegador.

Depois, dá para conectar ou trocar de conta em **runelay**, na barra lateral.

Já usa servidores MCP nos seus agentes? Em **Configurações → Ferramentas**, você leva para a runelay os que têm endereço público.

### Runelay self-hosted

O login da tela inicial é só para a runelay cloud. Se você hospeda a sua:

1. Na primeira abertura, clique em **Pular por enquanto**.
2. Crie uma chave de API no painel da sua runelay.
3. Em **Configurações → Ferramentas**, adicione um servidor MCP por **URL**:

| Campo     | Valor                                                                    |
| --------- | ------------------------------------------------------------------------ |
| Nome      | `runelay`, exatamente assim                                              |
| URL       | `https://sua-runelay.exemplo.com/v1/mcp`                                 |
| Cabeçalho | `Authorization` com o valor `Bearer SUA_CHAVE`, marcado como **Secreto** |

O r/code reconhece a runelay por esse nome. A página **runelay** do app precisa de um endereço `https` ou `localhost`.

## 📁 Onde fica cada coisa

| Pasta                     | O que tem                                        |
| ------------------------- | ------------------------------------------------ |
| `apps/web`                | Interface                                        |
| `apps/desktop`            | App de desktop (Electron)                        |
| `apps/server`             | Servidor que controla os agentes                 |
| `apps/server/src/runelay` | Integração com a runelay                         |
| `packages`                | Contratos e código compartilhado entre os apps   |
| `docs`                    | Documentação herdada do T3 Code, ainda em inglês |

Por dentro, algumas coisas ainda usam nomes antigos: a pasta de dados `~/.rbots`, o esquema `rbots://` e as variáveis `T3CODE_*`. É de propósito, para não perder dados nem dificultar a atualização.

## 🚀 Publicar uma versão

Uma tag como `v0.1.0` dispara o [`rcode-release.yml`](./.github/workflows/rcode-release.yml), que monta o DMG, o instalador do Windows, o `.deb` e o AppImage, abre os apps de Windows e Linux para conferir e cria a release no GitHub. O `rcode.runelay.com` ([`infra/download`](./infra/download)) entrega a release mais recente do GitHub; enquanto não houver uma pública, entrega a que está no bucket `rcode-releases`.

## 🔄 Atualizar com o T3 Code

A sincronização usa a [última versão estável publicada](https://github.com/pingdotgg/t3code/releases/latest). Cada atualização entra por um PR para `main`. Preserve o histórico com **Create a merge commit** para que o Git reconheça as mudanças já incorporadas na próxima versão.

Para preparar a atualização manualmente, defina `version` com a tag da release e confira se já existe um PR para ela. Com `origin` apontando para o r/code, execute no checkout principal

```bash
version=v0.1.18
git fetch --no-tags origin main
git fetch --no-tags https://github.com/pingdotgg/t3code.git "refs/tags/$version:refs/remotes/upstream/releases/$version"
git worktree add -b "chore/sync-t3-$version" "../r-code-$version" origin/main
cd "../r-code-$version"
git merge --no-ff --no-commit "refs/remotes/upstream/releases/$version"
```

Resolva os conflitos preservando a integração da runelay, a marca, o atualizador e a telemetria desligada por padrão. Confira se o merge trouxe de volta referências vendorizadas, o site de marketing, os visualizadores BetterOffice ou modelos 3D. Mantenha o código de iOS. Revise os workflows separadamente antes de enviar a branch, rode `vp run check:changed origin/main` e teste o app com dados isolados.

A publicação continua manual. O T3 e o r/code usam números de versão independentes e suas tags podem ter o mesmo nome. Crie a tag do r/code no `origin` a partir do commit aprovado.

## ☕ Apoie

O r/code é mantido por uma pessoa só. Se ele economiza seu tempo, você pode apoiar pelo GitHub: [github.com/sponsors/Andsu-dev](https://github.com/sponsors/Andsu-dev).

## 📄 Licença

[MIT](./LICENSE), com copyright da T3 Tools Inc. A licença não cobre o nome, os logos nem os ícones do T3 Code, que seguem a [política de marca](./TRADEMARK.md) da T3 Tools.

<br />

<p align="center">
  MIT · feito por <a href="https://x.com/andersonbrdev"><b>@andersonbrdev</b></a> · <a href="https://runelay.com">runelay.com</a>. Acompanhe no X.
</p>
