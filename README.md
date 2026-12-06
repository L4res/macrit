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

O JSON inclui um campo de versão do formato de dados. A versão atual é **2**; arquivos de versões anteriores são migrados automaticamente no carregamento. Cada perfil também guarda suas preferências visuais de teclado:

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
3. **Editor de macro** — nome, tipo, etapas e gravação.
   - Menu **+**: `Gravar macro`, `Iniciar aplicativo (.exe)`, `Sistema` (Bloquear, Desligar, Reiniciar, Suspender, Gerenciador de Tarefas) e `Atraso` (50 ms por padrão, editável).
   - Reordene etapas arrastando; exclua com o ícone de lixeira.
   - Clique no quadrado da tecla/botão de uma etapa e pressione a nova tecla/botão para substituí-la (Esc cancela).
   - Ao salvar, volta para a tela do dispositivo com a macro na lista.

## Tipos de macro

| Tipo | Comportamento |
| --- | --- |
| Uma única vez | Executa uma vez ao pressionar o botão/tecla. |
| Repetir enquanto pressionado | Repete enquanto o botão/tecla estiver pressionado. |
| Alternar | Repete a macro infinitamente até que o mesmo botão/tecla seja pressionado novamente. |
| Auto-Click (1 ms) | Repete o botão/tecla a cada 1 ms até ser pressionado novamente. |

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
