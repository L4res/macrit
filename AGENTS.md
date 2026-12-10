# AGENTS.md — Macrit


## 15. Frontend real e contratos confirmados

O frontend entregue está em `frontend/`:
- `index.html`: shell com `#app`, `#modal-root`, `#toast-root` e inclusão de `styles.css`/`app.js`.
- `app.js`: JavaScript vanilla em IIFE; exige execução dentro do Tauri (`window.__TAURI__`).
- `styles.css`: estilos da interface e fontes locais em `frontend/fonts/`.

Comandos Tauri invocados pelo frontend nesta cópia:
`get_state`, `set_engine_paused`, `create_profile`, `update_profile_keyboard`, `rename_profile`, `select_profile`, `delete_profile`, `create_macro`, `update_macro`, `delete_macro`, `reorder_macros`, `set_binding`, `reset_binding`, `disable_binding`, `start_recording`, `stop_recording`, `recording_status`, `record_ui_key`, `record_ui_mouse`, `pick_executable`, `open_data_folder`, `set_settings`, `set_ui_language`.

A navegação principal usa hashes `#/device/keyboard` e `#/device/mouse`. A tela inicial apresenta perfis e escolha entre teclado e mouse. Não introduza um framework frontend nem migre a UI inteira sem solicitação e justificativa.

As configurações de aparência, idioma e sistema ficam no painel de Configurações aberto pela engrenagem da barra superior. Tema e idioma continuam persistidos em `localStorage`; `set_ui_language` mantém o idioma do menu da bandeja sincronizado. O estado persistido inclui as preferências de sistema `language`, `close_to_tray`, `start_with_windows` e `tray_notice_shown`. A inicialização automática usa HKCU (`Software\Microsoft\Windows\CurrentVersion\Run`) e a leitura considera `StartupApproved\Run`, por isso o estado real do registro prevalece sobre o valor salvo.

Antes de mudar qualquer comando:
1. procure todos os usos em `frontend/app.js`;
2. confira a assinatura e o registro em `src/lib.rs`;
3. confira os tipos serializados em `src/model.rs`;
4. mantenha os nomes de campos camelCase compatíveis com Serde;
5. adicione testes e atualize a documentação do contrato.

A persistência atual é dividida em `%APPDATA%\Macrit`:
- `settings.json` é o índice: `version`, `activeProfileId`, `profileOrder`, `language`, `closeToTray`, `startWithWindows` e `trayNoticeShown`.
- `profiles\<id>.json` guarda um perfil por arquivo: `version`, `id`, `name`, `isDefault`, `keyboardSize`, `keyboardLayout`, `macroOrder`, `macros` e `bindings`.
- `backups\` guarda as cópias criadas pela migração do antigo `macrit.json`.

`macroOrder` é a lista de IDs na ordem de exibição da lista unificada daquele perfil. Perfis antigos sem o campo mantêm a ordem do vetor `macros`; macros novas entram no fim e exclusões não alteram a ordem das demais. O comando `reorder_macros` valida que a lista recebida contém exatamente as macros do perfil ativo. O arquivo de perfil usa a versão 3.

O ID é único e estável (UUID, exceto `default`), é o nome do arquivo e nunca muda ao renomear. O nome exibido fica somente dentro do JSON do perfil. Nomes repetidos são permitidos; a interface avisa antes de criar/renomear para um nome existente. O perfil `default` tem ID reservado e não pode ser apagado (`AppData::delete_profile`). Cada arquivo de perfil possui apenas macros/bindings daquele perfil; o carregamento força o vínculo ao próprio ID e o motor só resolve bindings do `activeProfileId`.

Cada perfil guarda suas preferências visuais de teclado em `keyboard_size` (`100`, `80` ou `60`) e `keyboard_layout` (`abnt2`, `usQwerty` ou `latinAmericanQwerty`); perfis antigos são migrados para `100`/`abnt2`. As macros pertencem apenas ao perfil e aparecem na mesma lista nas abas Teclado e Mouse. Os bindings são associados a perfil + tipo genérico (`Keyboard`/`Mouse`) + `button_id` e podem apontar para qualquer macro do perfil; a mesma macro pode estar em um botão do teclado e em um do mouse ao mesmo tempo, mas só em um botão de cada dispositivo. Bindings não são associados a uma instância USB. Uma futura associação por dispositivo exige decisão explícita e migração compatível.

Gravações são atômicas (arquivo temporário + `sync_all` + `rename`). Arquivos de perfil inválidos são copiados para `<id>.bak`, removidos da pasta ativa e reportados ao frontend via `warnings` em `PublicState`. Na primeira abertura de uma instalação antiga, `macrit.json` é migrado automaticamente: uma cópia vai para `backups\`, o novo formato é gravado e relido para validação, e só então o arquivo antigo é removido.

## 16. Encerramento de alterações e commits

Sempre que terminar qualquer alteração no código, ao final da resposta:
- lembre o usuário de fazer um commit no git;
- gere o nome do commit seguindo o padrão Conventional Commits, em português, curto e descritivo (ex.: `feat: adiciona atalho CTRL + SHIFT + M para pausar macros`);
- mostre o comando pronto para copiar:
  ```
  git add .
  git commit -m "<nome do commit>"
  ```
- se a alteração tiver várias partes independentes, sugira commits separados, cada um com seu nome.
