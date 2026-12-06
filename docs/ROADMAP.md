# Macrit — Roadmap

Este documento reúne:

1. o **roadmap funcional** declarado pelo usuário (entregas concluídas, em andamento e planejadas);
2. a **estabilização pré-1.0**, com os problemas levantados pela auditoria arquitetural P1, organizados por prioridade;
3. o **roadmap técnico P0–P7** (arquitetura USB/HID), mantido separado do produto 1.0;
4. as **pendências de validação** de funcionalidades marcadas como concluídas pelo usuário;
5. as **limitações e decisões conhecidas**.

> Os status refletem o que foi declarado pelo usuário e o que foi verificado na auditoria. Nenhum item foi marcado como concluído por conta própria. Um roadmap proposto não significa que uma etapa esteja implementada.

---

## 1. Roadmap funcional

### Roadmap (1) — Concluído

- [x] Corrigir botão de gravar macro.
- [x] Colocar teclado numérico no layout do teclado.
- [x] Bloquear utilização de macros no M1.
- [x] Remover as travas do perfil Default e o aviso no rodapé.
- [x] Corrigir arrastar a macro até a tecla desejada.
- [x] Reposicionar os botões do mouse Avançar (M4) e Retroceder (M5).

### Roadmap (2) — Concluído

- [x] Corrigir os tipos de macro: Uso único, Pressionar e Alternar.
- [x] Adicionar layouts de teclado selecionáveis: 100%, 80% e 60%.
- [x] Corrigir M4 deixando a tela de criação de macros.
- [x] Fazer o Auto-Click funcionar.

### Roadmap (3) — Em andamento

- [ ] Finalizar Auto-Click.
- [ ] Atalho CTRL + SHIFT + M para pausar e retomar macros.
- [ ] Corrigir layout dos botões da tela inicial e rodapé do teclado.
- [ ] Adicionar o texto no rodapé: "Macrit é, e sempre será, gratuito, sem anúncios, e de código aberto."
- [ ] Corrigir checkbox "fixar MS".
- [ ] Corrigir layout da tela de gravação de macros.
- [ ] Ao fechar, enviar o aplicativo para a bandeja do Windows.

### EndGame

- [ ] Logo: mouse dentro de um teclado, minimalista (parcialmente feito).
- [x] Temas com múltiplas paletas (concluído).
- [x] Idiomas (concluído).
- [ ] Instalador genérico (pendente).
- [ ] Publicar no GitHub (pendente).

### Pós-1.0

- [ ] Adicionar checkbox na gravação para capturar coordenadas X/Y dos cliques do mouse.

---

## 2. Estabilização pré-1.0

Problemas identificados na auditoria arquitetural P1 (Seções 1–10), organizados por prioridade. Todos permanecem **pendentes** ou como **decisão necessária** até que sejam tratados.

### Prioridade 0 — Integridade dos dados

- [ ] **P-03** — Tornar a gravação do JSON recuperável e proteger contra perda durante a substituição do arquivo.
- [ ] **P-02** — Detectar JSON corrompido, preservar o arquivo e informar o usuário.
- [ ] **P-01** — Tratar arquivos legados sem o campo `version`.
- [ ] **P-05** — Impedir sobrescrita silenciosa de arquivos de versão futura.
- [ ] **P-04** — Revisar a normalização para evitar descarte silencioso de macros e bindings órfãos.

### Prioridade 1 — Testes e baseline

- [ ] Criar fixtures reais de `macrit.json`: versão 1, versão 2, corrompido, sem `version` e versão futura.
- [ ] Testar `store::load`, `store::save` e `AppData::normalize`.
- [ ] Testar idempotência da normalização.
- [ ] Testar preservação de bindings desativados sem macro.
- [ ] Testar roundtrip dos IDs em `keys.rs`.
- [ ] Testar Numpad Enter e Enter.
- [ ] Testar ScrollUp e ScrollDown.
- [ ] Corrigir divergências confirmadas da documentação.

### Prioridade 2 — Robustez da engine

- [ ] Definir e documentar o comportamento do Auto-Click com múltiplas entradas.
- [ ] Documentar Alt como limitação de gravação, caso a decisão seja mantê-la.
- [ ] Documentar F9 e CTRL + SHIFT + M como atalhos reservados.
- [ ] Revisar a duplicação entre hook de teclado e WM_HOTKEY.
- [ ] Avaliar interface de injeção falsificável para permitir testes automatizados da engine.
- [ ] Testar gravação, deduplicação, cancelamento e soltura de teclas/botões.

> **Comportamento intencional:** o Auto-Click infinito é uma definição do usuário. Não adicionar limite arbitrário nem classificar sua repetição infinita como bug.

### Prioridade 3 — Consistência do produto

- [ ] **Decisão necessária:** se exclusão e renomeação de perfis farão parte da versão 1.0.
- [ ] **Decisão necessária:** se o perfil Default poderá executar macros ou se a restrição será imposta no backend.
- [ ] Documentar a relação entre scan code e layout ativo do Windows.
- [ ] Avaliar as limitações de teclas não tabeladas.
- [ ] Revisar o comportamento de gravação de combinações com Alt.

---

## 3. Roadmap técnico P0–P7 (arquitetura USB/HID)

Este roadmap é o plano da evolução USB/HID. Ele **não faz parte da versão 1.0** e permanece separado do roadmap funcional e da estabilização pré-1.0. As situações abaixo refletem a auditoria arquitetural P1.

### P0 — Baseline e integridade

Situação: **parcialmente concluída**. Build e testes básicos estão funcionando, mas faltam fixtures reais e testes de persistência, engine e keys.

- [x] Abrir o projeto completo no ambiente de desenvolvimento.
- [x] Confirmar build e testes básicos.
- [x] Documentar comandos Tauri e contratos frontend/backend.
- [ ] Criar fixture realista de `macrit.json` versão 1.
- [ ] Criar fixtures reais de `macrit.json` versão 2, corrompido, sem `version` e de versão futura.
- [ ] Testar `store::load`, `store::save` e `AppData::normalize`.
- [ ] Testar idempotência da normalização e preservação de bindings desativados.
- [ ] Testar roundtrip dos IDs em `keys.rs`.
- [ ] Verificar fluxo de gravação e execução de macros sem alterações.

**Saída:** baseline reproduzível e regressões protegidas.

### P1 — Modelo normalizado de entrada

Situação: **não iniciada**.

- [ ] Definir IDs internos estáveis.
- [ ] Separar HID Usage, scan code, Virtual-Key, ID interno e rótulo.
- [ ] Implementar adaptador para os IDs legados atuais.
- [ ] Adicionar testes de conversão.
- [ ] Não mudar semântica dos bindings nesta etapa.

**Saída:** modelo independente de plataforma sem quebrar macros antigas.

### P2 — Descoberta USB/HID no Windows

Situação: **não iniciada**.

- [ ] Enumerar dispositivos USB/HID.
- [ ] Distinguir interfaces de teclado de Consumer Control e outras funções.
- [ ] Coletar VID/PID/revisão e metadados disponíveis.
- [ ] Tratar teclados compostos e múltiplas interfaces.
- [ ] Lidar com desconexão/reconexão.
- [ ] Expor diagnóstico ao frontend.
- [ ] Não abrir dispositivo exclusivamente nem interferir em outros apps.

**Saída:** lista confiável de dispositivos e interfaces detectados no Windows.

### P3 — Base de dados

Situação: **não iniciada**.

- [ ] Definir JSON Schemas.
- [ ] Criar loader e validação.
- [ ] Importar dados permitidos de CLDR/XKB/HID com proveniência.
- [ ] Incluir primeiros layouts e padrões físicos prioritários.
- [ ] Criar fixtures de importação.
- [ ] Adicionar testes de consistência.

**Saída:** banco offline, modular e versionado.

### P4 — Recognition Engine

Situação: **não iniciada**.

- [ ] Regras explicáveis de combinação de evidências.
- [ ] Estados detected / needs_confirmation / unknown.
- [ ] Candidatos alternativos.
- [ ] Correção manual de geometria e layout lógico separadamente.
- [ ] Persistência de override por identidade apropriada.
- [ ] Nunca alterar layout do sistema sem ação explícita.

**Saída:** reconhecimento automático honesto com fallback manual.

### P5 — Integração UI

Situação: **não iniciada**.

- [ ] Tela/lista de dispositivos USB.
- [ ] Detalhe de fabricante/modelo e interfaces.
- [ ] Exibição de padrão físico e layout lógico em campos separados.
- [ ] Explicação de incerteza/evidências.
- [ ] Fluxo de correção manual.
- [ ] Testes do contrato Tauri/frontend.

**Saída:** fluxo de usuário utilizável.

### P6 — Integração com macros

Situação: **não iniciada**.

> **Dependência:** a associação de macros a instâncias USB depende do **ADR-006**, que continua pendente. Sem decisão explícita, os bindings permanecem genéricos (perfil + tipo `Keyboard`/`Mouse` + `button_id`).

- [ ] Definir se bindings continuam genéricos ou podem ser específicos por dispositivo.
- [ ] Se necessário, projetar migração compatível.
- [ ] Integrar IDs físicos somente onde fizer sentido.
- [ ] Testar perfis e macros existentes.
- [ ] Testar liberação de teclas/botões em cancelamento e desconexão.

**Saída:** reconhecimento USB integrado sem regressão no produto.

### P7 — Portabilidade

Situação: **não iniciada**.

- [ ] Extrair abstrações de plataforma.
- [ ] Implementar adaptador Linux.
- [ ] Implementar adaptador macOS.
- [ ] Ajustar build e dependências por target.
- [ ] Testar cada plataforma de forma nativa.

**Saída:** declarar suporte multiplataforma somente após testes reais.

---

## 4. Pendências de validação

Funcionalidades **concluídas pelo usuário; validação técnica pendente**. A auditoria não conseguiu verificá-las no frontend. Não alterar o status declarado pelo usuário.

- [ ] Reordenação das etapas por arraste.
- [ ] Troca de tecla/botão clicando no quadrado e cancelamento com Esc.
- [ ] Campo de nome sem autocomplete/autocorreção.
- [ ] Geometria dos teclados 100%, 80% e 60%.
- [ ] Renderização dos layouts ABNT2, US QWERTY e Latin American QWERTY.
- [ ] Menus de tamanho e layout no rodapé.
- [ ] Comportamento visual e funcional dos demais elementos da interface marcados como concluídos.

---

## 5. Limitações e decisões conhecidas

### Limitações confirmadas

- **Numpad Enter não é distinguido do Enter principal.** Ambos resolvem para o mesmo Virtual-Key (`0x0D`).
- **ScrollUp/ScrollDown não são capturáveis.** Não há suporte na captura atual de mouse.
- **Alt-combos não são graváveis atualmente.** A gravação ignora combinações com Alt.
- **F9 e CTRL + SHIFT + M são atalhos reservados.** F9 encerra a gravação; CTRL + SHIFT + M pausa/retoma a engine.
- **A injeção por scan code depende do layout ativo do Windows.** A conversão Virtual-Key → scan code usa o layout vigente do sistema.
- **Auto-Click utiliza apenas a primeira entrada de teclado/mouse encontrada na macro.**
- **Não existem comandos de exclusão/renomeação de perfil.** O contrato atual só cria e seleciona perfis.
- **Não existe importação/exportação de configurações.**
- **Falhas de execução de aplicativos e ações de sistema não são comunicadas adequadamente.** O app não reporta erros ao usuário.
- **Geometria visual compartilhada entre layouts lógicos.** As teclas extras físicas específicas do ABNT2 ainda não são representadas; os IDs de binding existentes são preservados.

### Comportamentos intencionais (não são bug)

- **Auto-Click infinito.** Repetição contínua até que o mesmo gatilho seja pressionado novamente. Não adicionar limite arbitrário.

### Comportamentos suspeitos ou ainda não testados

- Duplicação entre o hook de teclado e `WM_HOTKEY` para o atalho de pausa.
- Preservação de bindings desativados sem macro após a normalização.
- Integridade da gravação de JSON sob interrupção/substituição do arquivo.
- Comportamento do `Auto-Click` com múltiplas entradas na macro.

---

## Critérios de liberação (arquitetura USB/HID)

- Nenhuma macro ou perfil legado perdido.
- Nenhum evento de teclado enviado para telemetria.
- Dispositivos desconhecidos são apresentados como desconhecidos.
- Erros de enumeração/desconexão não travam o app.
- Testes passam no target declarado.
- Limitações de hardware e plataforma são documentadas.
