# Macrit — Registro de decisões arquiteturais

Este arquivo registra decisões e o estado atual de cada uma. Uma decisão proposta não deve ser tratada como implementação concluída.

## ADR-001 — Preservar o motor de macros existente
**Status:** adotada

A nova capacidade USB/HID será adicionada em módulos separados. O motor atual continua responsável por gravação e execução. Refatorações só serão feitas quando necessárias e com testes de regressão.

**Motivo:** reduzir risco de quebrar funcionalidades já existentes.

## ADR-002 — Separar layout físico de layout lógico
**Status:** adotada

Geometria/padrão físico (ANSI, ISO, JIS etc.) e layout lógico (pt-BR, en-US, de-DE etc.) são entidades diferentes.

**Motivo:** o mesmo teclado físico pode ser usado com diferentes layouts do sistema.

## ADR-003 — Reconhecimento baseado em evidências
**Status:** adotada

VID/PID, descritores e metadados podem sugerir identidade, mas não garantem sozinhos modelo, geometria ou layout. O resultado deve admitir incerteza e correção manual.

**Motivo:** evitar identificação falsa e comportamento incorreto.

## ADR-004 — JSON modular e offline
**Status:** adotada

A base será composta por arquivos versionados e validados, com índice e proveniência. A base poderá ser atualizada independentemente do executável.

**Motivo:** facilitar manutenção, revisão, atribuição e expansão.

## ADR-005 — Windows como primeiro adaptador
**Status:** adotada para a primeira entrega

O código atual utiliza APIs e hooks Windows diretamente. A primeira implementação de descoberta USB/HID deve validar-se no Windows. A arquitetura pode prever outros sistemas, mas suporte não será anunciado sem implementação e testes nativos.

**Motivo:** alinhar a primeira entrega ao estado real do código.

## ADR-006 — Não associar macros a dispositivo individual sem decisão
**Status:** pendente

Atualmente bindings são associados a perfil + tipo genérico de dispositivo + button_id. A associação a uma instância USB mudaria a semântica do produto e exigiria migração e desenho de UX.

**Próximo passo:** avaliar se o usuário quer macros por tecla genérica, por dispositivo, ou ambos.

## ADR-007 — Não alterar automaticamente o layout do sistema
**Status:** adotada

Macrit pode detectar/mostrar o layout lógico e permitir que o usuário corrija a configuração interna do aplicativo. Alterar a configuração global do sistema operacional exige ação explícita separada.

**Motivo:** previsibilidade e respeito às preferências do usuário.

## ADR-008 — Privacidade na captura de entrada
**Status:** adotada

Não armazenar nem transmitir texto digitado ou histórico de teclas. Captura deve estar limitada a gravação, detecção ou diagnóstico claramente iniciado pelo usuário.

**Motivo:** Macrit é ferramenta de macros, não keylogger.

## ADR-009 — Preferências visuais de teclado por perfil
**Status:** adotada

Cada perfil persiste `keyboard_size` (`100`, `80`, `60`) e `keyboard_layout` (`abnt2`, `usQwerty`, `latinAmericanQwerty`), com padrão `100`/`abnt2`. Perfis antigos são migrados por `serde(default)` e normalização; `AppData.version` passa a ser 2.

Essas preferências alteram apenas a exibição e as legendas do teclado visual. Os bindings continuam associados ao mesmo `button_id`, preservando macros existentes. A geometria física específica de cada padrão regional poderá ser refinada sem nova migração de bindings.

**Motivo:** permitir configuração independente por perfil sem quebrar a semântica atual de macros e sem exigir a identificação de um teclado USB individual.

## ADR-010 � Um arquivo JSON por perfil
**Status:** adotada

Os dados deixam de ficar em um �nico `macrit.json`. `settings.json` guarda apenas o �ndice (perfil ativo, ordem dos perfis, idioma e op��es do sistema) e cada perfil tem seu pr�prio `profiles/<id>.json`, nomeado por um ID est�vel. O nome exibido fica dentro do arquivo do perfil, ent�o renomear n�o move nem renomeia o arquivo.

As grava��es s�o at�micas e arquivos corrompidos s�o isolados como `.bak` sem impedir o carregamento dos demais perfis. O formato antigo � migrado automaticamente, com c�pia em `backups/` e valida��o antes de remover o arquivo antigo.

**Motivo:** evitar que um perfil corrompido derrube todos os outros, eliminar conflitos entre perfis e permitir evolu��o independente do formato de cada arquivo.

## ADR-011 - A��o de sistema Captura de tela e compatibilidade do perfil
**Status:** adotada

A a��o de sistema `screenshot` (Captura de tela) injeta Win + Shift + S pela mesma rotina de teclas do motor, com a sequ�ncia cancel�vel e as teclas inclu�das no controle de teclas presas. Ela � aditiva no formato do perfil, que passa para a vers�o 4; perfis das vers�es anteriores continuam abertos normalmente.

Uma vers�o antiga do Macrit que n�o conhece `screenshot` considera o arquivo de perfil inv�lido. Por isso o perfil inteiro, e n�o apenas a macro, fica indispon�vel nessa vers�o: o arquivo � copiado para `profiles/<id>.bak` e removido da pasta ativa, preservando todos os dados. Recupera��o: com a vers�o nova instalada, renomear o `.bak` de volta para `<id>.json` na pasta `profiles` e reabrir o programa.

**Motivo:** registrar a nova a��o sem migra��o destrutiva e deixar expl�cito o comportamento entre vers�es.
