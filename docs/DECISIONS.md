# Macrit ‚Äî Registro de decis√µes arquiteturais

Este arquivo registra decis√µes e o estado atual de cada uma. Uma decis√£o proposta n√£o deve ser tratada como implementa√ß√£o conclu√≠da.

## ADR-001 ‚Äî Preservar o motor de macros existente
**Status:** adotada

A nova capacidade USB/HID ser√° adicionada em m√≥dulos separados. O motor atual continua respons√°vel por grava√ß√£o e execu√ß√£o. Refatora√ß√µes s√≥ ser√£o feitas quando necess√°rias e com testes de regress√£o.

**Motivo:** reduzir risco de quebrar funcionalidades j√° existentes.

## ADR-002 ‚Äî Separar layout f√≠sico de layout l√≥gico
**Status:** adotada

Geometria/padr√£o f√≠sico (ANSI, ISO, JIS etc.) e layout l√≥gico (pt-BR, en-US, de-DE etc.) s√£o entidades diferentes.

**Motivo:** o mesmo teclado f√≠sico pode ser usado com diferentes layouts do sistema.

## ADR-003 ‚Äî Reconhecimento baseado em evid√™ncias
**Status:** adotada

VID/PID, descritores e metadados podem sugerir identidade, mas n√£o garantem sozinhos modelo, geometria ou layout. O resultado deve admitir incerteza e corre√ß√£o manual.

**Motivo:** evitar identifica√ß√£o falsa e comportamento incorreto.

## ADR-004 ‚Äî JSON modular e offline
**Status:** adotada

A base ser√° composta por arquivos versionados e validados, com √≠ndice e proveni√™ncia. A base poder√° ser atualizada independentemente do execut√°vel.

**Motivo:** facilitar manuten√ß√£o, revis√£o, atribui√ß√£o e expans√£o.

## ADR-005 ‚Äî Windows como primeiro adaptador
**Status:** adotada para a primeira entrega

O c√≥digo atual utiliza APIs e hooks Windows diretamente. A primeira implementa√ß√£o de descoberta USB/HID deve validar-se no Windows. A arquitetura pode prever outros sistemas, mas suporte n√£o ser√° anunciado sem implementa√ß√£o e testes nativos.

**Motivo:** alinhar a primeira entrega ao estado real do c√≥digo.

## ADR-006 ‚Äî N√£o associar macros a dispositivo individual sem decis√£o
**Status:** pendente

Atualmente bindings s√£o associados a perfil + tipo gen√©rico de dispositivo + button_id. A associa√ß√£o a uma inst√¢ncia USB mudaria a sem√¢ntica do produto e exigiria migra√ß√£o e desenho de UX.

**Pr√≥ximo passo:** avaliar se o usu√°rio quer macros por tecla gen√©rica, por dispositivo, ou ambos.

## ADR-007 ‚Äî N√£o alterar automaticamente o layout do sistema
**Status:** adotada

Macrit pode detectar/mostrar o layout l√≥gico e permitir que o usu√°rio corrija a configura√ß√£o interna do aplicativo. Alterar a configura√ß√£o global do sistema operacional exige a√ß√£o expl√≠cita separada.

**Motivo:** previsibilidade e respeito √†s prefer√™ncias do usu√°rio.

## ADR-008 ‚Äî Privacidade na captura de entrada
**Status:** adotada

N√£o armazenar nem transmitir texto digitado ou hist√≥rico de teclas. Captura deve estar limitada a grava√ß√£o, detec√ß√£o ou diagn√≥stico claramente iniciado pelo usu√°rio.

**Motivo:** Macrit √© ferramenta de macros, n√£o keylogger.

## ADR-009 ‚Äî Prefer√™ncias visuais de teclado por perfil
**Status:** adotada

Cada perfil persiste `keyboard_size` (`100`, `80`, `60`) e `keyboard_layout` (`abnt2`, `usQwerty`, `latinAmericanQwerty`), com padr√£o `100`/`abnt2`. Perfis antigos s√£o migrados por `serde(default)` e normaliza√ß√£o; `AppData.version` passa a ser 2.

Essas prefer√™ncias alteram apenas a exibi√ß√£o e as legendas do teclado visual. Os bindings continuam associados ao mesmo `button_id`, preservando macros existentes. A geometria f√≠sica espec√≠fica de cada padr√£o regional poder√° ser refinada sem nova migra√ß√£o de bindings.

**Motivo:** permitir configura√ß√£o independente por perfil sem quebrar a sem√¢ntica atual de macros e sem exigir a identifica√ß√£o de um teclado USB individual.

## ADR-010 ó Um arquivo JSON por perfil
**Status:** adotada

Os dados deixam de ficar em um ˙nico `macrit.json`. `settings.json` guarda apenas o Ìndice (perfil ativo, ordem dos perfis, idioma e opÁıes do sistema) e cada perfil tem seu prÛprio arquivo em `profiles/`, identificado pelo `id` interno. O nome do arquivo È derivado do nome exibido ao gravar; ao renomear o perfil, o arquivo tambÈm È renomeado. O `id` continua est·vel dentro do JSON e o Ìndice referencia perfis apenas por ID.

As gravaÁıes s„o atÙmicas e arquivos corrompidos s„o isolados como `.bak` sem impedir o carregamento dos demais perfis. O formato antigo È migrado automaticamente, com cÛpia em `backups/` e validaÁ„o antes de remover o arquivo antigo. Na primeira abertura da vers„o que usa nomes de perfil, toda a pasta `profiles/` È copiada para `backups/` e os antigos `<id>.json` s„o renomeados, com releitura e comparaÁ„o antes de remover o original.

**Motivo:** evitar que um perfil corrompido derrube todos os outros, eliminar conflitos entre perfis e permitir evoluÁ„o independente do formato de cada arquivo.

## ADR-011 - AÁ„o de sistema Captura de tela e compatibilidade do perfil
**Status:** adotada

A aÁ„o de sistema `screenshot` (Captura de tela) injeta Win + Shift + S pela mesma rotina de teclas do motor, com a sequÍncia cancel·vel e as teclas incluÌdas no controle de teclas presas. Ela È aditiva no formato do perfil, que passa para a vers„o 4; perfis das versıes anteriores continuam abertos normalmente.

Uma vers„o antiga do Macrit que n„o conhece `screenshot` considera o arquivo de perfil inv·lido. Por isso o perfil inteiro, e n„o apenas a macro, fica indisponÌvel nessa vers„o: o arquivo È copiado para `profiles/<nome do arquivo>.bak` e removido da pasta ativa, preservando todos os dados. RecuperaÁ„o: com a vers„o nova instalada, renomear o `.bak` de volta para qualquer `.json` na pasta `profiles` e reabrir o programa; o `id` interno identifica o perfil.

**Motivo:** registrar a nova aÁ„o sem migraÁ„o destrutiva e deixar explÌcito o comportamento entre versıes.

## ADR-012 - Nome do arquivo derivado do perfil
**Status:** adotada

O arquivo de cada perfil passa a usar o nome exibido, e n„o o ID. O perfil continua identificado pelo id interno no JSON e o Ìndice settings.json continua referenciando apenas IDs. O ID `default` n„o tem arquivo fixo: o nome do arquivo vem de `name` como nos demais perfis. Nomes repetidos s„o permitidos: o primeiro fica com o nome base e os seguintes recebem  (2),  (3) etc., comparando sem diferenciar mai˙sculas.

Ao gravar, o nome È limpo (caracteres proibidos, controles, espaÁos/pontos nas pontas), cortado em 100 caracteres, protegido contra nomes reservados do Windows e contra caminhos (.., separadores). Nome vazio vira Perfil. O nome exibido nunca È alterado. A abertura n„o renomeia arquivos, exceto a migraÁ„o ˙nica dos antigos <id>.json; arquivos renomeados ‡ m„o continuam v·lidos pelo id e s„o ajustados na prÛxima gravaÁ„o. O rename È feito com arquivo tempor·rio completo, tentativas curtas e aviso traduzido se falhar, preservando os dados.

**Motivo:** deixar a pasta de perfis legÌvel para o usu·rio sem perder a identidade est·vel que mantÈm macros, vÌnculos e Ìndice consistentes.

## ADR-013 - Perfil padr„o comum, perfis vazios e ordem dos perfis
**Status:** adotada

O perfil inicial deixou de ser reservado. Numa instalaÁ„o nova, o Macrit cria um ˙nico perfil comum com o nome do idioma (`Padr„o`, `Predeterminado` ou `Default`), que pode ser renomeado, apagado, exportado e usado para executar macros. O ID `default` continua est·vel, mas n„o tem mais privilÈgios; `isDefault` segue serializado como `false` para compatibilidade com versıes antigas. InstalaÁıes existentes renomeiam o antigo `Default` uma ˙nica vez para o idioma salvo, preservando ID, posiÁ„o, macros e vÌnculos; trocar o idioma depois n„o renomeia o perfil e apagar todos os perfis n„o recria nenhum. A lista vazia È v·lida, com `activeProfileId` vazio: a tela inicial mostra `Nenhum perfil`, os cards ficam zerados, Exportar fica desabilitado e abrir Teclado/Mouse oferece criar um perfil antes de navegar. Apagar o perfil ativo escolhe o prÛximo (ou o primeiro restante) e interrompe o motor.

A ordem dos perfis no menu È alterada arrastando o prÛprio item, comeÁa apÛs 5 px, mostra linha de inserÁ„o e rolagem autom·tica nas bordas, mantÈm o menu aberto ao soltar e È cancelada por Esc ou soltura fora. O backend recebe `orderedIds` em `reorder_profiles`, exige exatamente os IDs existentes e persiste `profileOrder`; somente a ordem muda. O frontend recarrega o estado e reconcilia as linhas por `data-profile-row` sem recriar o menu, e um clique sem arrasto continua selecionando o perfil.

**Motivo:** remover regras especiais do perfil inicial, permitir organizar perfis sem risco aos dados e manter compatibilidade com arquivos antigos.

