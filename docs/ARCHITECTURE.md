# Macrit — Arquitetura atual e arquitetura-alvo

## 1. Visão do produto

Macrit é um aplicativo desktop para criar, gravar, organizar e executar macros associadas a teclas do teclado e botões do mouse. O projeto combina frontend Tauri, backend Rust e persistência local JSON.

A evolução aprovada nesta etapa é adicionar reconhecimento de teclados USB com detecção automática e possibilidade de correção manual, sem quebrar o motor atual de macros.

## 2. Estrutura verificada do repositório

```text
Macrit/
├── AGENTS.md
├── LICENSE
├── Cargo.toml
├── Cargo.lock
├── build.rs
├── tauri.conf.json
├── frontend/
│   ├── index.html
│   ├── app.js
│   ├── styles.css
│   └── fonts/
└── src/
    ├── lib.rs
    ├── main.rs
    ├── engine.rs
    ├── keys.rs
    ├── model.rs
    └── store.rs
```

### Frontend

- HTML/CSS/JavaScript vanilla, sem framework de componentes identificado.
- `index.html` monta `#app`, `#modal-root` e `#toast-root`.
- `app.js` é executado em uma IIFE e utiliza `window.__TAURI__.core.invoke`.
- A interface possui seleção de perfil, seleção de teclado/mouse, configuração de teclas/botões, listagem e edição de macros, gravação e controles do motor.
- Navegação principal observada: `#/device/keyboard` e `#/device/mouse`.
- `styles.css` contém o tema visual e referências a fontes locais.
- **Avisos de dica dispensáveis:** o aviso da tela inicial (`device.homeNote`) e o aviso do painel esquerdo do dispositivo (`device.sidebarHint`, nas abas Teclado e Mouse e em todos os perfis) podem ser fechados pelo usuário. O estado fica no `localStorage` do WebView, junto de `macrit.theme` e `macrit.language`, e não em `settings.json` nem nos arquivos de perfil. As chaves são `macrit.notice.profilesTip` e `macrit.notice.dragHint`; cada uma guarda a versão do app (`get_app_version`, originada de `tauri.conf.json`, a mesma exibida em Configurações > Sobre) no momento do fechamento. A regra compartilhada em `frontend/notices.js` (`isNoticeDismissed`/`dismissNotice`) mostra o aviso quando não há valor, quando o valor é vazio ou inválido ou quando ele difere da versão atual por igualdade exata de texto — ou seja, um aviso fechado só reaparece depois de uma atualização para outra versão. Falhas de leitura ou escrita do armazenamento são silenciosas e mantêm o aviso visível (fechar só o esconde até recarregar). A versão é resolvida antes do primeiro render para evitar que o aviso apareça e suma; sem versão disponível, ele não é renderizado. O armazenamento do WebView é separado entre a versão de desenvolvimento (`npm run dev`) e a instalada, então as dispensas não são compartilhadas entre elas.

- **Largura do painel de macros:** o painel esquerdo da tela do dispositivo (abas Teclado e Mouse, todos os perfis) é redimensionável pela divisória vertical, com a lógica pura em `frontend/panel-resize.js` (`window.MacritPanelResize`) e a variável CSS `--left-panel-width` aplicada antes do primeiro render. A preferência fica apenas no `localStorage` do WebView na chave `macrit.ui.leftPanelWidth`, com `try/catch` e fallback silencioso para o padrão; não é gravada em `settings.json` nem nos arquivos de perfil. Largura padrão: `360` px; mínimo: `300` px (ajustado para não cortar o botão "Criar novo macro", a busca, "tipo · N etapas" e as ações de hover); máximo: `max(300, min(560, floor(larguraDaJanela × 0,5), floor(larguraDaJanela − 560)))`, reservando pelo menos 560 px para a área do dispositivo (se os dois mínimos não couberem, o painel vai ao seu mínimo de 300 px). Ao redimensionar a janela ou mudar a escala do Windows, os limites são reaplicados à largura exibida sem alterar o valor salvo até uma nova ação do usuário. Duplo clique/Enter restauram o padrão; setas mudam 16 px (48 px com Shift); Home/End vão ao mínimo/máximo. A gravação ocorre ao soltar o ponteiro e com debounce de 150 ms no teclado. Em até 900 px o layout continua empilhado e a divisória fica oculta. O `localStorage` do WebView é separado entre a versão de desenvolvimento (`npm run dev`) e a instalada, então a largura salva em uma não vale para a outra. Testes: `npm test`.

- **Atalho de pausar/retomar macros:** em Configurações > **Atalho** (entre **Sistema** e **Dados**), o usuário vê o atalho atual, **Alterar** e **Restaurar padrão**. O padrão é `Ctrl + Shift + M`, com uma tecla principal (teclado ou botão do mouse) e zero ou mais modificadores lógicos `Ctrl`/`Alt`/`Shift` (esquerda/direita equivalentes). A lógica pura fica em `frontend/pause-shortcut.js` (`window.MacritPauseShortcut`, carregado antes de `app.js`, UMD testado no Node): padrão, normalização, formatação com os rótulos únicos de `keyboard-layout.js`/mouse, partes pressionadas durante a captura e regra de tecla reservada para vínculo. **Alterar** inicia a captura no backend pelo hook global (o atalho atual e os gatilhos de macro ficam suspensos, nenhuma tecla/botão pressionado chega ao sistema ou à interface e o estado pressionado aparece em tempo real). Com a janela do Macrit em foco, a captura reaproveita o mesmo fallback da gravação de macros: `record_ui_key`/`record_ui_mouse` enviam os eventos do webview ao backend, que deduplica com o hook global, captura `Tab`/`Enter`/`Espaço` como teclas (sem acionar botões) e mantém as regras de validação; o modo termina ao salvar, cancelar (inclusive pelo botão **Cancelar**), fechar o painel, com `Esc` sozinho ou ao perder o foco, sem deixar tecla presa. Ao soltar tudo o candidato é validado e erros inline mantêm a captura ativa. A seção usa um único cartão no estilo das demais seções, com as partes do atalho em teclas separadas e os botões alinhados à direita; durante a captura o campo das teclas ganha a borda de destaque e o botão **Alterar** vira **Cancelar**. Validação/servidor: `Enter`/`NumpadEnter`, `Win` (tecla ou modificador), `Esc` sozinho, `M1` e `F9` são proibidos; `M2` exige modificador; apenas modificadores é inválido; tecla desconhecida é rejeitada. Teclas imprimíveis sem modificador e combinações de sistema comuns (`Ctrl+C/V/X/Z/A`, `Alt+F4`, `Alt+Tab`, `Ctrl+Shift+Esc`, `Alt+Esc`) geram aviso; vínculos ativos (não desativados) de qualquer perfil para a mesma tecla/dispositivo geram conflito com perfil e macro. Avisos e conflitos são confirmados inline na própria seção **Atalho** e só então gravados. O atalho novo vale imediatamente no hook global (primeiro plano, minimizado e bandeja), durante a gravação sem ser gravado, com modificadores exatos (modificador extra não aciona) e combinações com modificadores consumidas pelo Macrit; atalhos de uma tecla ou botão do mouse não bloqueiam o evento para o sistema/aplicativo em primeiro plano. O atalho usa `RegisterHotKey` (`MOD_NOREPEAT`) no thread do hook: combinações com modificadores ficam registradas globalmente; teclas únicas de teclado são registradas somente enquanto a janela do Macrit está em primeiro plano e o foco não está em um campo de texto editável (busca, nome, valores de atraso etc.), e são desregistradas ao perder o foco, ao entrar em campo de texto ou durante a captura de um novo atalho, para que outro aplicativo receba a tecla e o hook global continue acionando o atalho. Botões do mouse são tratados apenas pelo hook. No Macrit em primeiro plano, uma tecla única registrada continua passando para o aplicativo focado (o hook retorna sem bloquear), enquanto uma tecla única não imprimível (por exemplo `F2`/`F12`/`Insert`) aciona o atalho mesmo em campo de texto; uma tecla imprimível sozinha em campo de texto apenas digita, e em segundo plano a tecla única aciona pelo hook. O webview informa o foco em campo de texto e o foco/blur da janela por `set_pause_shortcut_focus` (e o evento `WindowEvent::Focused` também sincroniza o registro), sem fallback de atalho normal no frontend: os únicos listeners de captura/gravação continuam usando `record_ui_key`/`record_ui_mouse`, deduplicados com o hook. Se `RegisterHotKey` falhar (por exemplo, `F12` ou uma tecla já registrada por outro programa), `pause_hotkey_status` devolve a falha e a seção **Atalho** mostra um aviso inline traduzido (`pauseShortcut.errorRegisterFailed`) pedindo para escolher outro atalho; trocar ou restaurar o atalho limpa a falha e tenta o novo registro. A tecla/dispositivo escolhido fica reservada: `set_binding` recusa vinculá-lo a uma macro com `i18n:pauseShortcut.errorBindingReserved` e a tela do dispositivo mostra o mesmo aviso. Todos os textos que citam o atalho (tooltip do botão Pausar/Retomar, aviso de atraso infinito, toasts de evento etc.) usam placeholders dinâmicos e são atualizados na hora. O atalho é persistido apenas em `settings.json` (`pauseShortcut`: `ctrl`, `alt`, `shift`, `key`), sem mudar a versão do índice nem os arquivos de perfil; ausente, inválido ou corrompido cai no padrão. Testes: `scripts/pause-shortcut.test.js` (lógica pura, textos nos três idiomas, placeholders e fiação) e testes de unidade em `src-tauri/src/{model,engine,store}.rs` (`npm test` / `cargo test`).

- **Tela inicial (`#/home`):** contêiner único centralizado (`max-width: 1040px`, verticalmente centralizado entre a barra superior e o rodapé, com rolagem a partir do topo quando excede a altura) com título, subtítulo, dois cards de mesma altura em grade de 2 colunas (1 coluna em até 860 px, título de 40 px para 32 px) e a dica de perfis abaixo quando há no máximo um perfil e ela não foi fechada na versão atual. Cada card é um único `<button>` que navega para `#/device/keyboard` ou `#/device/mouse` (sem elementos interativos aninhados), com `aria-label` incluindo o estado; selo de botões ativos, descrição, pré-visualização de 88 px com dados reais do perfil ativo e rodapé fixo com seta. A lógica pura em `frontend/home-cards.js` (`window.MacritHomeCards`, carregado antes de `app.js`, UMD testado no Node) calcula vínculos ativos por perfil/dispositivo (`!disabled && macroId`, igual ao contador da tela do dispositivo), selos no singular/plural nos três idiomas, nomes truncados, ordem de leitura do teclado pelo layout do perfil com rótulos de `keyboard-layout.js` (até 6 teclas destacadas + `+N`), pré-visualização do mouse em SVG com M2–M5 destacados (M1 protegido) e a regra da dica. `updateHome()` atualiza só o card cuja assinatura de modelo mudou, o nome/menu do perfil quando preciso e insere/remove a dica sem reservar espaço, preservando a casca ao criar/importar/renomear/selecionar/apagar perfis; erro de backend não altera a tela. Voltar de uma tela de dispositivo recria a rota com os dados atualizados. Sem perfis, o rótulo do topo usa `device.noProfile` (`Nenhum perfil`, `Sin perfil`, `No profile`), os cards mostram zero botões ativos, Exportar fica desabilitado e clicar em Teclado/Mouse (ou abrir uma rota de dispositivo) abre o diálogo de criar perfil; ao criar, navega para a aba escolhida, e cancelar mantém na home. O menu de perfis é reconciliado por `data-profile-row` sem recriar as linhas ao renomear, selecionar, apagar ou reordenar; o arrasto do próprio item (sem alça) começa após 5 px, mostra linha de inserção, rola automaticamente perto das bordas, mantém o menu aberto ao soltar e é cancelado por Esc ou soltura fora, sem interferir no clique de seleção nem nos botões de renomear/apagar. A ordem é enviada por `reorder_profiles` e persistida em `profileOrder`; apenas a ordem muda. O CSS da tela inicial usa apenas variáveis de tema (com `color-mix` para texto de destaque/hover, contrastes verificados nos 15 temas), transições de 120–150 ms em propriedades específicas (nunca `transition: all`) e desligadas em `prefers-reduced-motion: reduce`; hover e foco não alteram o tamanho do card. Testes: `scripts/home-cards.test.js` e `scripts/home-mutations.test.js` (`npm test`; o teste de mutações usa Chromium/Edge headless e é pulado se não houver navegador).

- **Atualizações incrementais na tela do dispositivo:** a casca da tela (`screen`, barra superior, painel lateral com busca/scroll e `#macro-list`) nunca é recriada por uma ação local; vincular, redefinir, desativar, desvincular ou apagar macros, reordenar a lista e pausar/retomar atualizam apenas os nós afetados (teclas/botões, selos, ações e contadores), reconciliando a lista por `data-macro-id` e o mapa por `data-device-key`/`data-mouse-shape`. A lógica pura fica em `frontend/device-incremental.js` (`window.MacritDeviceIncremental`), carregado antes de `app.js`. A troca entre Teclado e Mouse mantém a casca, o painel lateral, a busca e o scroll e troca somente a área do dispositivo com fade de 180 ms em duas camadas (o novo conteúdo é montado por baixo e o antigo é revelado por cima; rodapé com altura reservada nos dois modos), sem transição com `prefers-reduced-motion: reduce`. Trocar o hash entre abas não recria a tela. O arrasto começa no item inteiro (sem alça) após 5 px: sobre a lista reorganiza com linha no ponto de inserção e rolagem automática nas bordas, sobre o mapa vincula, e Esc, perda de foco ou soltura fora não faz nada; com a busca preenchida o vínculo continua funcionando e a reordenação fica desativada. Os selos de tecla usam 44 px fixos e fonte mínima de 9 px, mostrando o nome inteiro quando cabe e abreviações compactas sem reticências nos nomes longos, com o nome completo no tooltip. Mudanças de tela inteira (idioma, perfil, rota) podem recriar a tela, mas usam `document.startViewTransition` com fallback direto e duração curta, sem quadro em branco. Não usar `transition: all`. Testes: `scripts/device-incremental.test.js` e `scripts/device-mutations.test.js` (`npm test`; o teste de mutações usa um navegador Chromium/Edge headless e é pulado quando nenhum está disponível).

### Backend

- `src/lib.rs`: comandos Tauri, estado compartilhado e coordenação.
- `src/engine.rs`: hooks globais de teclado/mouse do Windows, gravação, execução e injeção de eventos.
- `src/keys.rs`: conversão entre IDs amigáveis e Windows Virtual-Key, além de rótulos.
- `src/model.rs`: estruturas serializáveis de perfis, macros, bindings, ações e estado.
- `src/store.rs`: carregamento e salvamento local de JSON.
- `src/sound.rs`: geração em código e reprodução assíncrona via `PlaySoundW` das notificações sonoras de pausar/retomar (Retomar/Pausar, prioridade maior) e de ativar/desligar macros (Ativar macro/Desligar macro, mais curtas e discretas; um som de macro não interrompe Pausar/Retomar em andamento, e Pausar/Retomar sempre interrompe qualquer som).
- `src/import.rs`: validação de perfis externos, resumo de ações sensíveis e nova identidade de importação.

## 3. Contrato frontend ↔ backend

Comandos invocados no frontend:
- `get_state`
- `set_engine_paused`
- `create_profile`
- `update_profile_keyboard`
- `rename_profile`
- `select_profile`
- `delete_profile`
- `reorder_profiles` (`orderedIds`: lista com todos os IDs existentes, sem repetição)
- `create_macro`
- `update_macro`
- `delete_macro`
- `set_binding`
- `reset_binding`
- `disable_binding`
- `start_recording`
- `stop_recording`
- `recording_status`
- `record_ui_key`
- `record_ui_mouse`
- `pick_executable`
- `pick_import_profile`
- `confirm_import_profile`
- `export_profile`
- `open_data_folder`
- `set_settings`
- `set_ui_language`
- `start_pause_shortcut_capture`
- `pause_shortcut_capture_status`
- `cancel_pause_shortcut_capture`
- `apply_pause_shortcut`
- `reset_pause_shortcut`
- `set_pause_shortcut_focus` (`textFieldFocused`: booleano)
- `pause_hotkey_status` (`failed`, `shortcut`, `error`)
- `set_sound_settings`
- `test_sound` (`kind`: `"resume"`, `"pause"`, `"macro_activate"` ou `"macro_deactivate"`)

Ao modificar qualquer comando, conferir o uso em `frontend/app.js`, assinatura e registro em `src/lib.rs`, tipos em `src/model.rs` e serialização Serde. O frontend espera nomes camelCase nos campos serializados.

## 4. Modelo de domínio atual

- `Device`: `Keyboard` ou `Mouse`.
- `MacroType`: `Once`, `WhilePressed`, `Toggle`.
- `SystemAction`: `Lock`, `Shutdown`, `Restart`, `Suspend`, `TaskManager`, `Screenshot`.
- `Action`: `Key`, `Mouse`, `Delay` (`ms` canônico em milissegundos + `unit` opcional `"ms"`/`"s"`/`"min"`, padrão `"ms"`), `DelayInfinite`, `Launch`, `System`, `Scroll`.
- Atrasos: limites de 1 ms a 24 horas (86.400.000 ms) definidos em `model.rs` (`MIN_DELAY_MS`/`MAX_DELAY_MS`) e usados pelo editor, salvamento, importação e normalização. Invariante: `DelayInfinite` só existe em macro `Toggle`; `normalize_actions_for_type` converte infinitos fora do Alternar para 50 ms. O editor ainda guarda `unit` apenas como exibição; a unidade ausente vira a maior unidade inteira exata (min, s ou ms).
- `ScrollDirection`: `Up` ou `Down`. A etapa `Scroll` guarda `direction` e `clicks` (mínimo 1) e representa uma roda inteira, sem par down/up.
- `Profile`: `id`, `name`, `is_default`, `keyboard_size`, `keyboard_layout`. `isDefault` continua serializado como `false` por compatibilidade com versões antigas, mas todo perfil (inclusive o de ID `default`) é comum: pode ser renomeado, apagado, exportado e executado. A normalização limpa `is_default`.
- `Macro`: `id`, `profile_id`, `name`, `macro_type`, `actions`.
- `Binding`: `profile_id`, `device`, `button_id`, `macro_id`, `disabled`.
- `PauseShortcut`: `ctrl`, `alt`, `shift` (modificadores lógicos) e `key` (ID de tecla do teclado ou `M2`–`M5`; `M1` é recusado). Padrão: `Ctrl + Shift + M`.
- `SettingsFile`: índice persistido (`version`, `active_profile_id`, `profile_order`, idioma, opções do sistema, `pause_shortcut` opcional e os opcionais `soundVolume`/`soundLastVolume` e `macroSoundVolume`/`macroSoundLastVolume`, 0–100, padrão 50; os dois primeiros para a linha Pausar/Retomar e os dois últimos para a linha Ativar macro).
- `ProfileFile`: arquivo de um perfil (`version` + dados do `Profile` + macros + bindings).
- `AppData`: agregado em memória (`version`, perfis, macros, bindings, idioma, opções, `pause_shortcut`, `sound_volume`, `sound_last_volume`, `macro_sound_volume` e `macro_sound_last_volume`). A lista de perfis pode ficar vazia, com `activeProfileId` vazio; a normalização nunca recria um perfil apagado. Numa instalação nova, o único perfil inicial é comum e recebe o nome do idioma (`Padrão` em pt-BR, `Predeterminado` em es, `Default` em en).
- Tipos de contrato do atalho: `PublicState.pause_shortcut`, `PauseShortcutCaptureStatus` (`active`, `pressed`, `error`, `candidate`, `ended`), `PauseShortcutApplyResult` (`saved`, `shortcut`, `warnings`, `conflicts`) e `PauseShortcutConflict` (`profileName`, `macroName`).

`keyboard_size` aceita `100`, `80` ou `60`; `keyboard_layout` aceita `abnt2`, `usQwerty` ou `latinAmericanQwerty`. Perfis antigos recebem `100`/`abnt2` via `serde(default)` e normalização.

**Mapa visual do teclado:** as fileiras, os blocos de navegação/numérico e a função única de rótulos ficam em `frontend/keyboard-layout.js`, carregado antes de `app.js` e também usado pelos testes Node. Todas as fileiras fecham em 15u. `abnt2` e `latinAmericanQwerty` usam o Enter em L (1,5u no topo + 1,25u na base, com espaçador de 1,25u após o Caps); `usQwerty` mantém o Enter de 2,25u. O layout `latinAmericanQwerty` segue a geometria do ABNT2 e as legendas do teclado espanhol (Espanha): `Intro`, `Bloq Mayús`, `Ñ`, `Ç`, `<`, `Impr Pant`, `Espacio`, etc. O identificador interno continua `latinAmericanQwerty` por compatibilidade com perfis salvos; a troca de layout é somente visual. `IntlRo` (a “/” extra do ABNT2) não é desenhada nesse layout, mas um vínculo antigo para ela permanece salvo e continua aparecendo no quadradinho/tooltip da macro, sem tecla correspondente no mapa. A tecla decimal do bloco numérico mostra `,`. Nenhum `button_id` novo é criado. Rótulos longos do layout latino usam ajuste de fonte por container query para não receber reticências; ABNT2 e US QWERTY mantêm o desenho anterior. Testes do mapa: `npm test`.

**Diagrama do mouse e temas:** o desenho da tela do dispositivo é definido por uma tabela única em `frontend/mouse-layout.js` (`window.MacritMouseLayout`, carregado antes de `app.js`), no sistema de coordenadas do `viewBox="0 0 660 418"`. Para cada botão (M1–M5) a tabela guarda nome, região SVG do botão físico, ponto de ancoragem, lado da legenda, eixo (horizontal/vertical), caixa da legenda, linha, área clicável do ponto e área clicável do botão físico; o SVG, a camada HTML de legendas/linhas/pontos, o arrasto e o menu usam essas mesmas coordenadas. A regra de alinhamento é que ponto, linha, centro do bloco de texto, centro da caixa de hover e centro do botão físico fiquem no mesmo eixo (tolerância de 0,5 px), com caixas de 200×46 px, padding fixo de 6 px vertical e 10 px horizontal, folga mínima de 10 px até o ponto e 12 px entre caixas; M4 e M5 ficam simétricos em relação ao eixo do par, M1 fica à esquerda acima dos laterais e o M3 no topo centralizado. O desenho base tem corpo de 170×330 px (25% maior que o anterior), roda sem o círculo decorativo abaixo, linhas de 1,5 px em `--outline-text` (ou `--primary` quando há macro), ponto vazio sem macro e cheio na cor de destaque com macro, e o cadeado do M1 no centro do botão físico. O palco `.mouse-stage` escala o conjunto inteiro com `fitScale` (`transform: scale`), sem ampliar além de 1:1 e sem rolagem vertical, acompanhando o tamanho pelo `ResizeObserver`. Os `.callout` são focáveis em ordem M1–M5, com `role="button"`, `aria-label` completo, `aria-disabled` no M1, Enter/Espaço abrindo o diálogo, Esc fechando e devolvendo o foco; o M1 mostra apenas o aviso de bloqueio. A macro vinculada vira um chip com nome truncado, tooltip e botão de desvincular no hover/foco, e o arrasto destaca M2–M5, reforça o alvo e bloqueia o M1 com aviso. As cores do mouse são tokens em `frontend/styles.css` (`:root`, tema Padrão) sobrescritos em `frontend/themes.css`. Os 15 temas são identificados em `THEMES` (`app.js`), na lista de inicialização de `index.html` e nos blocos `[data-theme]` de `themes.css`; cada tema define o mesmo conjunto de tokens de cor e o seletor em Configurações usa 3 colunas na ordem fixa do mais escuro ao mais claro. Os temas claros são identificados por `color-scheme: light` em `themes.css` e pela lista `LIGHT_THEMES` (`app.js`, espelhada em `index.html`): `flashbang`, `pastel`, `doce`, `pessego`, `rosa` e `pistache`. No Flashbang e no Pastel `--svg-m1` é calculado a partir de `--svg-m2` com `color-mix(in oklab, var(--svg-m2), black var(--svg-m1-shade))`: `--svg-m2-shade` registra quanto o M2 escurece `--svg-body` e `--svg-m1-shade` aplica o dobro dessa diferença no Pastel e o triplo no Flashbang. Nos demais temas claros, `--svg-m1` é definido diretamente como um tom mais escuro que `--svg-m2`. Os temas escuros mantêm `--svg-m1` fixo, sem alteração. Nos temas claros, `--lock-bg`, `--lock-border` e `--lock-color` (usados pela tecla Fn bloqueada e pelo cadeado do M1) derivam de `--surface-container` e `--on-surface`: o fundo fica cerca do dobro do contraste entre `--svg-m1` e `--svg-m2` em relação às outras teclas, e borda, rótulo e cadeado mantêm pelo menos 3:1; os temas escuros mantêm os valores fixos. Testes de temas e contrastes: `npm test`.

Persistência atual, dentro de `%APPDATA%\Macrit`:

```text
Macrit/
├── settings.json          índice: versão, perfil ativo, ordem, idioma e opções do sistema
├── profiles/
│   └── <nome do perfil>.json   um arquivo por perfil (inclusive o de ID default)
└── backups/
    ├── macrit-legacy-*.json   cópia criada na migração do formato antigo
    ├── profiles-*/            cópia da pasta de perfis antes da migração de nomes
    └── duplicate-*.json       cópia de arquivo com ID duplicado
```

`settings.json` (`SettingsFile.version = 1`) não duplica nomes de perfil: guarda apenas `activeProfileId`, `profileOrder` (a ordem exibida no menu, alterada por `reorder_profiles`; lista vazia é válida), idioma, opções e, opcionalmente, `pauseShortcut` (`ctrl`, `alt`, `shift`, `key`; ausente, inválido ou corrompido cai no padrão `Ctrl + Shift + M` em memória, sem invalidar o índice e sem mudar a versão) e `soundVolume`/`soundLastVolume` e `macroSoundVolume`/`macroSoundLastVolume` (0–100, padrão 50; ausente ou inválido cai no padrão sem invalidar o índice). Cada `profiles/<nome do perfil>.json` (`ProfileFile.version = 5`) tem `id`, `name`, `isDefault`, `keyboardSize`, `keyboardLayout`, `macroOrder`, `macros` e `bindings` daquele perfil. O `id` interno identifica o perfil; o nome do arquivo é apenas um rótulo legível derivado de `name`. O formato evolui de forma aditiva: a versão 2 adiciona a etapa `scroll`, a versão 3 adiciona `macroOrder`, a versão 4 adiciona a ação de sistema `screenshot` (Captura de tela) e a versão 5 adiciona o campo opcional `unit` nas etapas `delay` e a etapa `delayInfinite` (atraso infinito, só válido em macros `Toggle`). Arquivos das versões anteriores continuam legíveis. Ao carregar um perfil com `delayInfinite` fora de `Toggle`, a normalização em memória converte a etapa para `delay` de 50 ms e mostra um aviso, sem regravar o arquivo na abertura. Nomes repetidos são permitidos e a interface avisa antes de confirmar; cada perfil recebe seu próprio arquivo com sufixo ` (2)`, ` (3)` etc.

**Nomes de arquivo:** ao gravar, o nome é gerado a partir de `name` removendo ou trocando `\ / : * ? " < > |` e caracteres de controle, tirando espaços e pontos das pontas, cortando em 100 caracteres e evitando nomes reservados do Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`). Nome vazio vira `Perfil`. Conflitos são comparados sem diferenciar maiúsculas e recebem sufixo numérico. O ID `default` não tem mais arquivo fixo: o nome do arquivo vem de `name` como nos demais perfis. O nome exibido na interface nunca é ajustado. Um arquivo renomeado à mão continua válido pelo `id` e só é ajustado na próxima gravação. A abertura não renomeia arquivos, exceto a migração única dos nomes antigos `<id>.json`.

Gravações são atômicas: arquivo temporário na mesma pasta, `sync_all` e `rename` sobre o original. Ao renomear, o conteúdo novo é gravado em um temporário completo, o destino é criado/renomeado e só então o arquivo antigo é removido; a operação é tentada novamente em caso de falha. Se o rename não puder ser concluído, o conteúdo novo fica no arquivo antigo, com aviso traduzido, e o ajuste é tentado na próxima gravação. Um arquivo de perfil inválido é copiado para `<nome do arquivo>.bak`, removido da pasta ativa e reportado ao frontend por `PublicState.warnings`; os demais perfis continuam carregando. Se `settings.json` estiver corrompido, o índice é reconstruído a partir dos arquivos de perfil.

Na abertura, todos os `.json` de `profiles/` são lidos e identificados pelo `id` interno. Se dois arquivos tiverem o mesmo `id`, o mais recente (data de modificação) é mantido e o outro é movido para `backups/`, com aviso. Nada é apagado nesse processo.

**Compatibilidade com versões antigas:** o formato do perfil é validado pela deserialização completa do arquivo. Uma versão antiga do Macrit que não conhece a ação `screenshot` ou a etapa `delayInfinite` trata o arquivo inteiro como inválido. Nesse caso, o perfil inteiro — e não apenas a macro — fica indisponível naquela versão: o arquivo é copiado para `profiles/<nome do arquivo>.bak` e removido da pasta ativa, preservando todos os dados. Para recuperar, instale a versão nova, renomeie o `.bak` de volta para qualquer `.json` na pasta `profiles` e reabra o programa; o `id` interno identifica o perfil. O campo `unit` em etapas `delay` é ignorado por versões antigas (o Serde não usa `deny_unknown_fields`), que continuam lendo o `ms` corretamente; por isso um atraso infinito nunca vira atraso zero em versão antiga, pois é uma variante própria que invalida o perfil em vez de ser ignorada.

Migração: na primeira abertura de uma instalação antiga, `macrit.json` é lido, normalizado, copiado para `backups/`, convertido em `settings.json` + arquivos de perfil e relido para validação. O arquivo antigo só é removido após a validação; em caso de falha ele é preservado. Na primeira abertura da versão que nomeia arquivos pelo perfil, os antigos `profiles/<id>.json` (inclusive `default.json`) são migrados: toda a pasta `profiles/` é copiada para `backups/`, cada arquivo novo é gravado e relido para comparação, e só então o arquivo antigo é removido; no Windows, quando o novo nome só difere por maiúsculas (por exemplo `default.json` → `Default.json` no idioma inglês), o mesmo arquivo é atualizado e não é removido. O antigo perfil embutido `Default` é renomeado uma única vez para o idioma salvo (`Padrão`, `Predeterminado` ou `Default`), preservando ID, posição, macros e vínculos, e `isDefault` vira `false`; trocar o idioma depois não renomeia o perfil, e apagar todos os perfis não faz nenhum reaparecer. A migração é idempotente.

**Instalador e desinstalação:** o bundle usa o alvo NSIS do Tauri (`bundle.windows.nsis` em `src-tauri/tauri.conf.json`), com template próprio em `src-tauri/nsis/installer.nsi` (`template`), baseado no template do Tauri 2.13, e lógica em `src-tauri/nsis/macrit-installer.nsh`. O template define `AllowSkipFiles off` e extrai `macrit.exe`, recursos, binários e `uninstall.exe` para `.macrit-staging` com `SetOverwrite try`, sem diálogo de pular/ignorar e sem `/nonfatal`; antes disso testa a pasta (criação, arquivo de teste e espaço livre via `DriveSpace`), fecha o Macrit pelo Restart Manager e recupera eventual transação anterior interrompida pelo diário em `.macrit-backup`. Só depois de todos os arquivos extraídos e verificados é que os antigos vão para `.macrit-backup` e os novos são movidos para o destino, com cada troca registrada em `.macrit-journal.txt` (`O|` para arquivo existente, `N|` para arquivo novo). Lista e diário são anexados com `CreateFileW`/`WriteFile` (`FILE_APPEND_DATA`), porque o modo `a` do `FileOpen` no NSIS 3.13 sobrescreve o início do arquivo. Qualquer falha na extração ou na troca chama o rollback: restaura o backup, remove os arquivos novos, remove staging e diário e mostra uma mensagem traduzida (pt-BR, es, en) com motivo provável, caminho, código Win32 real (capturado com `?e` nas chamadas do plugin System), e ação recomendada (`permissão`, `arquivo em uso`, `antivírus`, `disco cheio`, `unidade/pasta inválida` ou genérica; em `/S` grava no console). Se o próprio rollback ou a recuperação falhar, mostra a mensagem específica de falha de restauração em vez de sucesso. O registro de desinstalação, `MANUPRODUCTKEY`, atalhos e `Run` só são gravados depois de `MacritVerifyInstalled` confirmar todos os arquivos no destino; falhas posteriores removem apenas o que a transação criou. O backup só é apagado em `MacritFinish`, no fim da seção. Rodar o instalador de novo sobre uma instalação quebrada (inclusive sem o `macrit.exe`, com o registro de instalação presente) reutiliza a pasta registrada e recompõe os arquivos. Testes de contrato em `scripts/installer-template.test.js` (`npm test`). O template do Tauri já cria a caixa **Remover dados do programa**, desmarcada por padrão, e, quando ela é marcada, apaga `%APPDATA%\com.macrit.app` e `%LOCALAPPDATA%\com.macrit.app` (dados derivados do identificador, incluindo o WebView2). Como os dados reais ficam em `%APPDATA%\Macrit`, o hook `NSIS_HOOK_POSTUNINSTALL` apaga essa pasta inteira somente quando a caixa está marcada, `$UpdateMode <> 1` e `$EXEDIR != $INSTDIR`. A primeira condição impede a remoção na atualização automática, que executa o instalador com `/UPDATE`; a segunda impede a remoção quando o desinstalador roda no próprio diretório de instalação, como faz o instalador ao reinstalar por cima de uma versão existente sem `/UPDATE`. O caminho é sempre `<Roaming do usuário atual>\Macrit`: o hook rejeita `$APPDATA` vazio ou sem o sufixo `\Roaming`, exige o componente final `\Macrit` e nunca segue junções ou links simbólicos (remove o link, não o destino). Falhas de exclusão são ignoradas para não interromper a desinstalação. Desinstalação silenciosa (`/S`) sem `/DELETEAPPDATA` não apaga os dados; `/S /DELETEAPPDATA` apaga, comportamento definido pelo template. Atualizações preservam `%APPDATA%\Macrit`, incluindo `settings.json`, perfis, macros e backups. **Licença e copyright:** o app é distribuído sob a licença MIT (`LICENSE` na raiz, copyright de L4res; `license = "MIT"` em `src-tauri/Cargo.toml`), e o bundle define `copyright` em `src-tauri/tauri.conf.json` com o mesmo texto, exibido nas propriedades do instalador e do executável. Não há `licenseFile` nem `bundle.license`: o Tauri usa a licença do `Cargo.toml` por padrão.

Importação de perfil: `pick_import_profile` abre o seletor nativo filtrado por `.json` na pasta Downloads obtida pela API de pastas conhecidas do sistema; se ela não existir ou não for uma pasta, usa a Área de Trabalho e, sem nenhuma das duas, deixa o Windows decidir. O caminho é sempre aplicado com `set_directory` (no Windows, `IFileDialog::SetFolder`), para não reaproveitar a última pasta aberta. O comando confere a extensão sem diferenciar maiúsculas, recusa arquivos acima de 10 MB e valida o conteúdo antes de qualquer gravação. O limite é de 500 macros e 10.000 etapas por macro; nomes de perfil, nomes de macro, caminhos e valores numéricos seguem os limites do editor. O formato `macrit.json` antigo com vários perfis é recusado sem extração automática. `macroOrder` fora de sincronia é normalizado e informado no resumo; IDs de macro duplicados, vínculos para macro inexistente, vínculos repetidos para o mesmo botão e M1 desativado são recusados. A importação aceita `unit` (`ms`, `s`, `min`) e `delayInfinite`, rejeita unidade desconhecida e valores fora de 1 ms–24 h, e normaliza atraso infinito fora de macro Alternar para 50 ms, informando a quantidade no resumo. A confirmação usa um resumo com macros, vínculos, teclado, aplicativos iniciados e ações de sistema. Arquivos antigos com `id: "default"` ou `isDefault: true` são aceitos e tratados como perfis comuns. Na gravação o perfil sempre recebe um UUID novo e as macros também recebem novos UUIDs (com os vínculos remapeados), `isDefault=false`, nunca usa o ID `default` e é anexado ao fim de `profileOrder` sem mudar o perfil ativo; se não houver perfil ativo, o importado passa a ser o ativo. O arquivo é regravado no formato atual, com nome sanitizado e sufixo de conflito, usando temporário + `sync_all` + `rename`; se o índice falhar, o arquivo novo é removido.

Exportação de perfil: `export_profile(app, profile_id, exported_name)` abre o diálogo nativo "Salvar como" (rfd, mesmo padrão de `pick_import_profile`) na Área de Trabalho (API de pastas conhecidas do sistema; depois Downloads, sem montar caminhos à mão) com o nome sugerido derivado do nome do perfil pela função de sanitização dos arquivos de perfil + `.json`, filtro "Arquivo JSON (*.json)" e extensão sempre normalizada para `.json`. O caminho escolhido nunca passa pelo frontend: diálogo e gravação acontecem no comando Rust, e o frontend recebe apenas o nome do arquivo para o toast de sucesso. Não são necessárias permissões novas do Tauri (sem `fs:` scope; `std::fs` direto, igual ao armazenamento existente). O destino é bloqueado quando fica dentro de `%APPDATA%\Macrit` (inclusive `profiles` e `backups`), comparando caminhos canônicos sem diferenciar maiúsculas, o que resolve `..` e links simbólicos; gravação é atômica (temporário + `sync_all` + `rename` na pasta de destino) e falha não deixa arquivo parcial nem temporário. O conteúdo é gerado a partir do perfil já salvo em memória (mesmo serializador, versão 5 do arquivo de perfil), nunca bytes crus do disco: recebe sempre um ID UUID novo, `isDefault: false`, o nome do perfil atual e as mesmas macros, vínculos, ordem, tamanho e layout do teclado; não inclui configurações do app. Exportar é somente leitura para o perfil e vale para qualquer perfil, inclusive o antigo Default, sem modal de nome; com nenhum perfil, a opção fica desabilitada. Se houver etapas "Iniciar aplicativo", um modal de privacidade mostra até 3 caminhos antes do diálogo de salvar.

Apagar um perfil localiza o arquivo pelo `id` interno, remove apenas ele, atualiza o índice e também suas macros/bindings associados. Qualquer perfil, inclusive o de ID `default`, pode ser apagado na camada de domínio (`AppData::delete_profile`). Se o perfil apagado estiver ativo, o motor é interrompido e o próximo perfil da lista (ou o primeiro restante) passa a ser o ativo; se nenhum restar, `activeProfileId` fica vazio, a tela inicial mostra **Nenhum perfil** e a reabertura não recria um perfil. O motor resolve bindings somente para o `activeProfileId`, então trocar de perfil não mistura atribuições.

Reordenar perfis: `reorder_profiles` recebe `orderedIds` e exige exatamente os IDs existentes, sem faltar, sobrar ou repetir. A operação apenas reordena `profiles` e persiste `profileOrder`; o perfil ativo, os IDs, os nomes/arquivos dos perfis, as macros, os vínculos, a exportação e macros em execução não mudam. Perfis novos e importados entram no fim, e apagar um perfil preserva a ordem relativa dos demais. O frontend não faz atualização otimista: envia a ordem, recarrega o estado e reconcilia as linhas do menu sem recriá-las.

**Limitação importante:** o modelo atual associa macros ao tipo genérico de dispositivo e ao ID de botão/tecla, não a um teclado USB individual. Não mudar essa semântica silenciosamente.

**Roda do mouse:** girar a roda nunca aciona macro e não é um botão atribuível. Durante a gravação, `WM_MOUSEWHEEL` é consumido pelo hook, acumulado (120 unidades por clique) e convertido em etapas `Scroll`, agrupando cliques consecutivos na mesma direção. Na execução, cada clique vira um `MOUSEEVENTF_WHEEL` marcado com `dwExtraInfo` próprio e ignorado pelo hook, com intervalo interno mínimo de 10 ms entre eventos (~100/s); os atrasos salvos não mudam.

**Gravação e atalhos do Windows:** durante a gravação, o hook mantém um estado próprio de Win, Shift, Ctrl e Alt (esquerda e direita), atualizado mesmo para eventos bloqueados. Combinações com Win são consumidas por inteiro, incluindo o soltar das teclas de apoio, para nenhum atalho do Windows executar. Teclas que já estavam pressionadas antes do Win continuam soltando normalmente para o sistema, evitando tecla presa. Ao parar com F9 ou pelo botão, os “soltar” que faltarem são completados na ordem inversa dos pressionares.

**Limitação de atalhos do sistema:** Ctrl + Alt + Del, Win + L e os atalhos da Xbox Game Bar (Win + G, Win + Alt + R e Win + K) são tratados pelo Windows acima do hook de baixo nível e não têm bloqueio garantido durante a gravação. O Macrit não usa registro, política de grupo ou driver para tentar interceptá-los.

**Execução e parada:** cada macro em execução fica registrada pelo ID da macro, de modo que acionar a mesma macro novamente não cria execuções acumuladas. O hook de baixo nível apenas resolve o vínculo e delega o clone da macro e a execução para uma thread própria. A parada usa um `CancelToken` com `Condvar`: cada etapa e cada atraso verificam o cancelamento, e um atraso longo acorda imediatamente no `notify_all`, sem `sleep` não interrompível. A espera usa `Instant` (relógio monotônico) e o atraso infinito bloqueia no `Condvar` sem timeout, sem laço ocupado; se aparecer fora de uma macro Alternar, o motor espera 50 ms e registra no log. Ao salvar, `create_macro`/`update_macro` rejeitam macro não Alternar com atraso infinito e valores fora dos limites. Ao cancelar, o worker solta todas as teclas e botões que ainda estejam pressionados. Soltar o botão (Repetir), pressionar de novo (Alternar), o atalho configurável de pausar/retomar (padrão Ctrl+Shift+M), trocar de perfil, fechar a janela (inclusive indo para a bandeja) e sair pelo ícone usam o mesmo caminho de parada. Ao sair do programa, o encerramento espera brevemente (até 150 ms) as threads soltarem as teclas. Nenhum evento é pré-enfileirado pelo Macrit; eventos já entregues ao sistema por `SendInput` antes do cancelamento não podem ser retirados da fila do Windows.

**Captura de tela:** a ação de sistema `Screenshot` injeta Win + Shift + S pela mesma rotina `send_key` do motor, com 15 ms canceláveis entre cada evento: Win pressiona, Shift pressiona, S pressiona, S solta, Shift solta, Win solta. Os eventos são marcados como injetados pelo Windows e ignorados pelos hooks do Macrit, então não gravam nem acionam outras macros. As teclas entram no controle de teclas presas da execução; se a macro for parada no meio, a limpeza existente solta imediatamente S, Shift e Win em ordem inversa. A gravação manual de Win + Shift + S continua gerando etapas de teclas, sem relação com esta ação.

## 5. Limites técnicos atuais

- O motor usa APIs Windows e hooks globais de baixo nível.
- `keys.rs` converte IDs para Virtual-Key do Windows.
- Não existe descoberta USB/HID nesta versão recebida.
- Não existe parser de descritores HID.
- Não existe catálogo de VID/PID, fabricante/modelo ou geometrias.
- Não existe base universal de layouts.
- Não existe reconhecimento de ANSI/ISO/JIS ou layouts lógicos por dispositivo.
- Não declarar suporte Linux/macOS funcional com a implementação atual.

## 6. Arquitetura-alvo

Manter o motor de macros e introduzir camadas separadas:

```text
Frontend (Tauri WebView)
  ├── telas atuais de macros/perfis
  └── futura tela de dispositivos e layout
          │ invoke/events
          ▼
Tauri Application Layer
  ├── comandos de perfil/macro existentes
  ├── comandos de descoberta USB
  └── comandos de reconhecimento/configuração
          │
          ├──────── Macro Engine (preservar)
          │
          ├──────── Input Abstraction
          │            ├── eventos normalizados
          │            ├── IDs internos estáveis
          │            └── adaptador de eventos da plataforma
          │
          ├──────── USB/HID
          │            ├── enumeração
          │            ├── interfaces HID
          │            ├── descritores e report descriptors
          │            └── fingerprint
          │
          ├──────── Recognition Engine
          │            ├── evidências
          │            ├── candidatos
          │            ├── nível/estado de confiança
          │            └── correção manual
          │
          └──────── Keyboard Database
                       ├── padrões físicos
                       ├── geometrias
                       ├── layouts lógicos
                       ├── HID usages
                       └── proveniência/licenças
```

## 7. Fronteiras de domínio

### Dispositivo USB
Identidade e propriedades informadas pelo dispositivo/host: VID, PID, revisão, fabricante, produto, interfaces e caminhos de instância.

### Interface HID
Uma unidade funcional de um dispositivo composto. Um teclado pode expor várias interfaces, por exemplo teclado, consumer control ou interfaces proprietárias.

### Identidade de tecla
Representação estável da função/posição, independente do caractere mostrado.

### Layout físico
Geometria e disposição das teclas. Exemplos: ANSI, ISO, JIS e variantes.

### Layout lógico
Relação entre posições/códigos de tecla, modificadores, caracteres e regras de composição. Exemplos: pt-BR, en-US, en-GB, de-DE.

### Evento de entrada
Evento recebido pelo sistema operacional ou por uma interface HID. Não assumir que HID Usage, scan code, Virtual-Key e caractere são intercambiáveis.

## 8. Estratégia de compatibilidade

Criar uma camada de adaptação entre o evento nativo atual e o modelo interno. Manter IDs atuais usados em macros persistidas, sempre que possível. Qualquer mudança no esquema de `macrit.json` exige migração explícita e testes de leitura de dados versão 1.

A base de layouts deve ser versionada separadamente dos dados do usuário e atualizável sem reinstalar o aplicativo.

## 9. Diretriz de interface futura

A futura tela de dispositivos deve distinguir:
- dispositivos USB detectados;
- fabricante/modelo (quando conhecido);
- interfaces;
- padrão físico detectado ou desconhecido;
- layout lógico ativo ou desconhecido;
- evidências e incerteza;
- correção manual independente para padrão físico e layout lógico.

Não afirmar que o sistema identificou o padrão físico só porque identificou VID/PID.

## 10. Patch notes e CHANGELOG local

`CHANGELOG.md` é um arquivo local, listado no `.gitignore`: não é versionado, não aparece no GitHub e nenhum documento do repositório deve apontar para ele. Ele guarda as notas em pt-BR, es e en em `## Não lançado` e `## Lançado`, com as versões mais novas no topo de "Lançado".

`scripts/changelog-release.mjs` é Node.js puro, sem dependências, executado da raiz como `node scripts/changelog-release.mjs vX.Y.Z`. Ele valida a tag, move todo o conteúdo de "Não lançado" para `### <tag> - <data local AAAA-MM-DD>` no topo de "Lançado" (criando a seção se faltar), esvazia "Não lançado" mantendo o título, é idempotente por versão e grava atomicamente preservando LF/CRLF, BOM e o restante do texto. Com "Não lançado" vazio ele não grava e informa; com arquivo ausente ou fora do formato esperado ele não altera nada e sai com código de erro.

**Contrato do alias:** o alias global `git new-release` não faz parte do repositório. Depois do push bem-sucedido da tag, ele roda o script quando `CHANGELOG.md` e `scripts/changelog-release.mjs` existem e, se o script falhar, apenas mostra um aviso, porque a release já foi publicada. O script nunca faz commit, tag nem push. Testes: `npm test` (`scripts/changelog-release.test.mjs`).
