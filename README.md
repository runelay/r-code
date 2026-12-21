<p align="center">
  <img src="./assets/rbots/app-icon.svg" width="88" height="88" alt="Logo do r/code" />
</p>

<h1 align="center">r/code</h1>

<p align="center">Seus agentes de código em um app só, com a runelay dentro.</p>

<p align="center">
  <img src="./.github/readme/home.jpg" width="100%" alt="Tela inicial do r/code, com o campo de mensagem no centro" />
</p>

O r/code é um app de desktop para trabalhar com Claude Code, Codex e outros agentes que já estão instalados e conectados na sua máquina. Ele não vende tokens: usa as assinaturas que você já tem.

> O r/code é um fork **não oficial**, baseado no código-fonte do T3 Code. Não é afiliado, endossado nem mantido pela T3 Tools, Inc.

## O que ele faz

- **Vários agentes, uma interface.** Cada thread tem seu projeto, sua branch e seu ambiente, e abre em guias.
- **Respostas sem trocar de tela.** Quando um agente faz uma pergunta, passe o mouse na thread, na barra lateral ou na guia, e responda ali.
- **Git embutido.** Revise o diff, faça commit, push e abra pull requests sem sair do app.
- **Uso e custo.** Tokens, custo estimado e limites por agente, modelo e dia.
- **Ambientes remotos.** Rode os agentes em outra máquina, como uma VPS, e acompanhe daqui.
- **Spotify.** Um mini player na barra lateral controla o app do Spotify no Mac.
- **Em português.** O idioma padrão é pt-BR, e dá para trocar em Configurações > Geral.

## runelay

A [runelay](https://runelay.cloud) guarda memórias, skills e contas conectadas em um lugar só. No r/code ela é nativa:

- a página **runelay** mostra o grafo de memórias, as skills e os conectores;
- o Claude e o Codex recebem a instrução de consultar a runelay primeiro;
- em **Configurações > Ferramentas**, você leva para a runelay os servidores MCP que já usa nos seus agentes.

Para conectar, abra a página runelay e informe o endereço do workspace e uma chave de API.

## Rodar

O r/code ainda não tem instalador: ele roda a partir do código, e é usado no macOS.

Você precisa do Node na versão indicada em [`package.json`](./package.json), do [Vite+](https://viteplus.dev) (comando `vp`) e de pelo menos um agente conectado, como `claude auth login` ou `codex login`.

```bash
git clone https://github.com/runelay/r-code.git
cd r-code
vp i
vp run dev:desktop
```

Para abrir no navegador, use `vp run dev` e o link de pareamento que aparece no terminal. Os dados de desenvolvimento ficam em `~/.rbots/dev`.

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
