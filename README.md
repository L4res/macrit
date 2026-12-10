# Macrit — Central de Macros

Aplicativo desktop nativo (Tauri v2 + Rust) para criar e executar macros de teclado e mouse em qualquer dispositivo, com perfis independentes e interface em português.

## Como executar

Requisitos:

- Rust (toolchain GNU: `x86_64-pc-windows-gnu`) + um linker MinGW/WinLibs no `PATH`
- Node.js (apenas para o CLI do Tauri)

```powershell
# instalar dependências do CLI (uma vez)
npm install

# modo desenvolvimento
npx tauri dev

# ou gerar o executável de desenvolvimento
cargo build --manifest-path src-tauri\Cargo.toml
.\src-tauri\target\debug\macrit.exe
```

O executável fica em `src-tauri\target\debug\macrit.exe` (ou `release` com `--release`).

> Observação: neste ambiente o Tauri usa `crate-type = ["rlib"]` por causa do linker GNU; o binário é gerado normalmente.

## Onde os dados ficam

Perfis, macros e atribuições são salvos em:

```
%APPDATA%\Macrit\macrit.json
```

O arquivo é criado automaticamente no primeiro salvamento.

O JSON inclui um campo de versão do formato de dados. A versão atual é **3**; arquivos de versões anteriores são migrados automaticamente no carregamento. Cada perfil também guarda suas preferências visuais de teclado:

- `keyboard_size`: **100%**, **80%** ou **60%**
- `keyboard_layout`: **ABNT2**, **US QWERTY** ou **Latin American QWERTY**

Perfis criados antes desse recurso recebem **100%** e **ABNT2** como padrões.

## Fluxo de uso

1. **Tela inicial** — escolha o perfil no topo (o botão abre a lista) e o dispositivo onde a macro será salva.
   - `Default` é o perfil do sistema e não executa macros.
   - Para usar macros, crie um perfil com nome, tamanho de teclado (**100%**, **80%** ou **60%**) e layout (**ABNT2**, **US QWERTY** ou **Latin American QWERTY**).
2. **Tela do dispositivo** — escolha o tipo de macro, crie a macro e veja a lista à esquerda e o dispositivo à direita.
   - No rodapé do teclado, os menus **Tamanho** e **Layout** alteram a exibição para o perfil ativo.
   - **Arraste** uma macro da lista até um botão/tecla, ou **clique** no botão para escolher:
     - `Selecionar macro`
     - `Redefinir (padrão)`
     - `Desativar` (bloqueado para o clique primário `M1` do mouse)
   - Passe o mouse pela macro para **Desvincular** ou **Excluir**. Desvincular devolve os botões usados por ela ao padrão, sem apagar a macro.
   - Arraste pela **alça** à esquerda da macro para reordenar a lista do perfil. A reordenação fica desativada enquanto a busca estiver ativa.
3. **Editor de macro** — nome, tipo, etapas e gravação.
   - Menu **+**: `Gravar macro`, `Iniciar aplicativo (.exe)`, `Sistema` (Bloquear, Desligar, Reiniciar, Suspender, Gerenciador de Tarefas) e `Atraso` (50 ms por padrão, editável).
   - Reordene etapas arrastando; exclua com o ícone de lixeira.
   - Clique no quadrado da tecla/botão de uma etapa e pressione a nova tecla/botão para substituí-la (Esc cancela).
   - Ao salvar, volta para a tela do dispositivo com a macro na lista.

## Tipos de macro

| Tipo | Comportamento |
| --- | --- |
| Uma única vez | Executa uma vez ao pressionar o botão/tecla. |
| Repetir | Repete enquanto o botão/tecla estiver pressionado. |
| Alternar | Repete a macro infinitamente até que o mesmo botão/tecla seja pressionado novamente. |

## Como funciona

- Hooks globais de baixo nível do Windows (`WH_KEYBOARD_LL` / `WH_MOUSE_LL`) capturam as entradas.
- Quando um botão com macro é pressionado, o evento original é bloqueado e a macro é reproduzida via `SendInput`.
- Eventos injetados são ignorados, evitando recursão.
- Enquanto a janela do Macrit está em primeiro plano, as teclas e cliques funcionam normalmente (para digitar nos campos).
- O botão **Pausar** (ou o atalho global **Ctrl+Shift+M**) interrompe a execução das macros sem fechar o aplicativo.
- Perfis são independentes: macros e atribuições ficam vinculadas ao perfil ativo.

### Gravação

Ao iniciar a gravação, pressione as teclas diretamente na área de edição ou alterne para o jogo/aplicativo para capturar teclado e mouse. Pressione **F9** ou use o botão **Parar** para encerrar. Os atrasos entre as ações são registrados automaticamente. Todos os botões do mouse (M1 a M5) são gravados; o clique usado para acionar o botão **Parar** é descartado automaticamente para não virar uma etapa da macro.

## Estrutura do projeto

```
frontend/            interface (HTML, CSS, JS puro)
src-tauri/src/
  lib.rs             comandos Tauri e estado da aplicação
  engine.rs          hooks globais, gravação e execução das macros
  model.rs           modelo de dados
  keys.rs            mapeamento de teclas/botões
  store.rs           persistência em JSON
src-tauri/tauri.conf.json
```

## Limitações conhecidas

- Aplicativos executados como administrador podem ignorar a injeção de entrada quando o Macrit não estiver elevado.
- O Windows não permite simular teclas de forma indistinguível de um teclado físico; por isso a gravação só captura entradas reais.
- `Default` não executa macros por definição; use um perfil personalizado.

## Instalador (Windows)

O instalador é gerado pelo empacotador nativo do Tauri (NSIS) em um único `.exe`:

```
src-tauri\target\release\bundle\nsis\Macrit_<versão>_x64-setup.exe
```

Ele instala apenas para o usuário atual (sem exigir administrador), cria atalho no Menu Iniciar e oferece atalho na Área de Trabalho na tela final, além de registrar o desinstalador em **Aplicativos instalados**. O instalador usa o ícone `src-tauri/icons/macrit.ico` e oferece os idiomas Português (Brasil), Español e English.

Atualizar por cima preserva perfis, macros, idioma e tema: os dados continuam em `%APPDATA%\Macrit` e as preferências visuais (tema/idioma) no armazenamento local do WebView.

Para gerar localmente com assinatura de atualização:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = "$env:USERPROFILE\.tauri\macrit.key"
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""

npm run build
```

> A chave privada e a senha são opcionais somente em ambiente local; para publicar, elas são obrigatórias e ficam nos secrets do GitHub.

## Atualizações automáticas

Ao abrir, o Macrit consulta em segundo plano o arquivo `latest.json` da última release do GitHub:

```
https://github.com/L4res/macrit/releases/latest/download/latest.json
```

A consulta tem limite de 3 segundos e falhas (sem internet, timeout ou erro) são ignoradas sem mensagem. Se houver uma versão mais nova pelo versionamento semântico (por exemplo, **1.0.10** é maior que **1.0.9**), aparece um pop-up com **Atualizar agora** e **Agora não**. A versão instalada aparece em **Configurações → Sobre**.

Ao escolher **Atualizar agora**, as macros em execução são paradas, o instalador é baixado com barra de progresso, a assinatura do pacote é verificada pelo plugin oficial do Tauri e o Macrit é fechado, atualizado e reaberto automaticamente.

## Política de versionamento

A primeira release do Macrit é a **1.0.0**. Cada atualização seguinte aumenta apenas o último número: **1.0.1**, **1.0.2**, **1.0.3** e assim por diante. Mudanças maiores (**1.1.0** ou **2.0.0**) ficam para quando essa decisão for tomada explicitamente.

A versão oficial fica em `src-tauri/tauri.conf.json` e em `src-tauri/Cargo.toml`; o `package.json` e o `package-lock.json` são mantidos em sincronia pelo script de bump. O nome do instalador, o `latest.json`, o pop-up de atualização e a tela **Configurações → Sobre** usam essa versão, sem número fixo no código do frontend.

## Como publicar uma nova versão

1. Rode o script de bump com a nova versão no formato `X.Y.Z`. Ele atualiza `package.json`, `package-lock.json`, `src-tauri/Cargo.toml` e `src-tauri/tauri.conf.json` de uma vez, valida o formato e recusa versões menores ou iguais à atual:
   ```powershell
   npm run bump 1.0.1
   ```
2. Gere o build local (com a assinatura de atualização configurada) para conferir o instalador:
   ```powershell
   npm run build
   ```
   O instalador sai como `src-tauri\target\release\bundle\nsis\Macrit_<versão>_x64-setup.exe`.
3. Salve as alterações no git e envie para o GitHub:
   ```powershell
   git add .
   git commit -m "chore: sobe versão para 1.0.1"
   git push
   ```
4. Crie e envie a tag com o prefixo `v` e exatamente o mesmo número da versão dos arquivos:
   ```powershell
   git tag v1.0.1
   git push origin v1.0.1
   ```
5. O workflow `.github/workflows/release.yml` roda no GitHub Actions. Ele falha logo no início, com mensagem clara, se a tag não for exatamente `v` + a versão de `src-tauri/tauri.conf.json`. Quando a tag confere, ele gera o instalador NSIS, assina o pacote de atualização e publica a release com:
   - `Macrit_<versão>_x64-setup.exe`
   - `Macrit_<versão>_x64-setup.exe.sig`
   - `latest.json` (lido pelo Macrit instalado)

A release é publicada imediatamente. Confira o resultado em **Releases** no GitHub.

### Chaves de assinatura

As atualizações do Tauri são assinadas com um par de chaves. A chave **pública** fica em `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`). A chave **privada** nunca deve ir para o repositório.

Gere o par uma única vez, se ainda não tiver:

```powershell
npx tauri signer generate -w "$env:USERPROFILE\.tauri\macrit.key"
```

Guarde o arquivo `.key` e a senha em local seguro (gerenciador de senhas ou cofre). Depois cadastre no GitHub:

```powershell
gh secret set TAURI_SIGNING_PRIVATE_KEY --body (Get-Content "$env:USERPROFILE\.tauri\macrit.key" -Raw)
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --body "<senha-da-chave>"
```

Se a chave privada for perdida, usuários com versões já instaladas não conseguirão receber novas atualizações assinadas com a mesma chave pública; nesse caso será necessário publicar uma nova versão com outra chave pública.

### SmartScreen e assinatura de código

O instalador não tem certificado de assinatura de código (certificado pago). Por isso o Windows SmartScreen pode mostrar um aviso na primeira execução, como “O Windows protegeu o computador”. As opções são:

- orientar o usuário a clicar em **Mais informações → Executar assim mesmo**; ou
- comprar um certificado de assinatura de código (EV ou OV) e configurar a assinatura no Tauri para que o Windows reconheça o publicador.

A assinatura de atualização do Tauri (chave `.key`/`.pub`) protege a integridade das atualizações automáticas, mas não substitui um certificado de assinatura de código para o SmartScreen.
