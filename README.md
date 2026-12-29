<p align="left">
  <img src="frontend/assets/logo.png" alt="Logo do Macrit" width="170" align="left">
</p>

<p align="center">
  <font size="6"><strong>Macrit</strong></font><br>
  Central de macros para teclado e mouse no Windows.<br>
  Gratuito, sem anúncios e de código aberto.<br>
  <a href="https://github.com/L4res/macrit/releases/latest"><strong>Baixar a última versão</strong></a>
</p>

<br clear="left">

## O que é o Macrit

O Macrit permite criar macros, que são sequências de ações executadas com um único botão. Você grava ou monta a sequência, escolhe uma tecla do teclado ou um botão do mouse para disparar a macro e pronto. Funciona com qualquer teclado e qualquer mouse.

## O que ele faz

- **Perfis independentes:** crie um perfil para cada programa ou jogo. Cada perfil tem suas próprias macros e atribuições.
- **Gravação de macros:** grave teclas e cliques do mouse (M1 a M5) e os intervalos entre eles, ou monte a sequência manualmente.
- **Outras ações:** além de teclas e cliques, uma macro pode abrir um programa (.exe), controlar o sistema (bloquear, desligar, reiniciar, suspender, abrir o Gerenciador de Tarefas ou abrir a ferramenta de captura de tela, equivalente a Win + Shift + S) e esperar um tempo (atraso) entre as etapas, em milissegundos, segundos ou minutos, ou infinito nas macros do tipo Alternar.
- **Três tipos de macro:**

  | Tipo | Como funciona |
  | --- | --- |
  | Único | Executa a macro uma vez ao pressionar o botão. |
  | Repetir | Repete a macro enquanto o botão estiver pressionado. |
  | Alternar | Repete a macro até você pressionar o mesmo botão de novo. |

- **Personalização:** 15 temas, interface em português, espanhol e inglês, e opções para abrir junto com o Windows e continuar na bandeja do sistema ao fechar a janela.

## Como usar

### Criar um perfil

Na primeira abertura, o Macrit cria um único perfil comum, chamado **Padrão** no português (ou **Predeterminado** em espanhol e **Default** em inglês). Ele pode ser renomeado, apagado, exportado e usado como qualquer outro perfil.

1. Na tela inicial, clique em **Selecionar perfil**, no topo.
2. No menu, clique em **Criar novo perfil**.
3. Digite o nome do perfil, escolha o tamanho do teclado (**100%**, **80%** ou **60%**) e o layout (**ABNT2**, **US QWERTY** ou **Latin American QWERTY**) e confirme. Se já existir um perfil com o mesmo nome, o Macrit avisa antes de criar.
4. Para usar o perfil, escolha-o no mesmo menu. O nome do perfil selecionado aparece no botão do topo (**Selecionar perfil: nome**).

O tamanho e o layout do teclado podem ser trocados depois, no rodapé da tela do teclado, e valem só para aquele perfil.

Para mudar a ordem dos perfis no menu, arraste o próprio item para cima ou para baixo: uma linha mostra onde ele será inserido e a lista rola sozinha perto das bordas. A ordem fica salva e não altera o perfil ativo, as macros nem os vínculos. Um clique sem arrastar continua selecionando o perfil; o lápis e a lixeira continuam renomeando e apagando.

Se todos os perfis forem apagados, a tela inicial fica sem perfil ativo (**Nenhum perfil**), a exportação fica desabilitada e os cards mostram zero botões ativos. Ao clicar em **Teclado** ou **Mouse**, o Macrit abre o diálogo de criar perfil e, depois de criar, leva para a aba escolhida; cancelar mantém na tela inicial. Também é possível criar ou importar um perfil pelo menu.

### Exportar um perfil

Use esta opção para enviar uma cópia do seu perfil para outra pessoa ou outro computador.

1. No menu **Selecionar perfil**, no topo da tela inicial, clique em **Exportar perfil**. Com nenhum perfil criado, a opção fica desabilitada.
2. O seletor de arquivos abre na Área de Trabalho (ou em Downloads, se não houver Área de Trabalho). Escolha a pasta e salve. O Macrit só gera arquivos `.json`.
3. A cópia exportada recebe um identificador novo e o mesmo nome, macros, vínculos e configurações de teclado do perfil exportado. O perfil original não é alterado.
4. Envie o arquivo `.json` para quem quiser. A pessoa importa pelo menu **Selecionar perfil > Importar perfil**.

> Só envie e só importe perfis de pessoas de confiança: um perfil pode ter macros que abrem programas (guardando o caminho deles) ou executam ações do sistema. Ao exportar um perfil com caminhos de programas, o Macrit mostra um aviso antes de salvar; ao importar, confira as ações sensíveis no resumo.

### Importar um perfil

Use esta opção para trazer um perfil de outra pessoa ou de outro computador.

1. Peça para quem criou o perfil usar **Exportar perfil** (no menu **Selecionar perfil**) e enviar o arquivo `.json` para você.
2. No menu **Selecionar perfil**, clique em **Importar perfil**. O seletor de arquivos abre na pasta Downloads (ou na Área de Trabalho, se não houver Downloads) e só aceita arquivos `.json`.
3. Escolha o arquivo. O Macrit valida o conteúdo e mostra um resumo antes de adicionar. Se o arquivo for inválido, aparece uma mensagem explicando o problema e nada é importado.
4. Confirme. O perfil entra no fim da lista como um perfil novo, sem executar nenhuma macro. Ele não é ativado se já houver um perfil ativo; quando não há nenhum perfil, o importado passa a ser o ativo. Escolha-o no menu quando quiser usá-lo.

> Importe apenas perfis de pessoas de confiança: um perfil pode ter macros que abrem programas ou executam ações do sistema.

### Criar e usar macros

1. Com o perfil escolhido, selecione o dispositivo na tela inicial: **teclado** ou **mouse**.
2. Clique em **Criar novo macro**, escolha o tipo, grave ou monte as etapas e salve.
3. Vincule a macro a uma tecla ou botão: arraste a macro da lista até ele, ou clique no botão e escolha **Selecionar macro**. Também é possível redefinir ou desativar um botão (o clique primário do mouse nunca pode ser desativado).
4. Pronto: ao pressionar aquele botão com o perfil ativo, a macro é executada.

Dicas rápidas:
- Na gravação, pressione **F9** (ou clique em **Parar**) para terminar.
- O atalho **Ctrl + Shift + M** (padrão) pausa ou retoma todas as macros a qualquer momento e interrompe qualquer macro em execução. Para trocar, abra **Configurações > Atalho**, clique em **Alterar** e pressione a nova combinação; **Restaurar padrão** volta para **Ctrl + Shift + M**. A tecla ou combinação escolhida fica reservada para a pausa e não pode ser vinculada a uma macro.
- Em **Configurações > Notificações**, há duas linhas independentes: **Pausar / Retomar** e **Ativar macro**. Cada uma tem volume próprio (0 a 100%), botão de mutar e **Testar**; cada clique em **Testar** alterna entre os dois sons da linha (Retomar/Pausar e Ativar/Desligar macro), voltando ao primeiro ao fechar as Configurações.
- Passe o mouse sobre uma macro da lista para desvinculá-la de um botão, excluí-la ou arraste o item inteiro para reorganizar a ordem da lista ou vinculá-lo a uma tecla/botão. Com a busca preenchida, o arrasto continua vinculando, mas não reordena.

## Como instalar

1. Abra a página de [Releases](https://github.com/L4res/macrit/releases/latest) e baixe o arquivo `Macrit_<versão>_x64-setup.exe`.
2. Execute o instalador, escolha o idioma e siga os passos. A instalação é feita só para o seu usuário e não exige administrador.
3. Abra o Macrit pelo Menu Iniciar ou pelo atalho da Área de Trabalho.

O instalador testa a pasta de destino e o espaço livre antes de copiar os arquivos. Ele só substitui a versão anterior e cria atalhos e registro depois de confirmar que o `macrit.exe` foi instalado; se a gravação falhar (permissão, arquivo em uso, antivírus, disco cheio ou unidade inválida), desfaz a troca, mantém a versão anterior e mostra o caminho, o código do erro e o que fazer.

Como o instalador ainda não tem certificado de assinatura de código (que é pago), o Windows pode mostrar o aviso "O Windows protegeu o computador" na primeira vez. Para continuar, clique em **Mais informações** e depois em **Executar assim mesmo**.

Para desinstalar, use **Configurações do Windows > Aplicativos instalados**. Seus perfis e macros ficam guardados em `%APPDATA%\Macrit`. Por padrão, eles continuam lá depois da desinstalação; para apagá-los, marque a opção **Remover dados do programa** na tela de desinstalação. Essa opção também apaga a pasta `%APPDATA%\Macrit` inteira, incluindo perfis, macros, backups e configurações, e não pode ser desfeita. Atualizações nunca apagam esses dados.

## Como atualizar

A atualização é automática. Ao abrir, o Macrit confere em segundo plano se existe uma versão nova (sem internet, ele simplesmente segue normalmente). Se houver, aparece um aviso com as novidades e duas opções:

- **Atualizar agora:** o Macrit baixa a nova versão, se fecha, atualiza e abre de novo sozinho. Seus perfis, macros, tema e idioma são mantidos.
- **Agora não:** o programa segue normalmente e o aviso aparece de novo na próxima vez que você abrir.

A versão instalada aparece em **Configurações > Sobre**. Se preferir atualizar manualmente, baixe o novo instalador na página de [Releases](https://github.com/L4res/macrit/releases/latest) e execute por cima da versão atual.

## Bom saber

- Programas executados como administrador podem ignorar as macros se o Macrit não estiver rodando como administrador também.
- Alguns jogos, principalmente online com anti-cheat, podem bloquear ou não aceitar entradas simuladas. Use por sua conta e risco.
- Alguns atalhos do próprio Windows não podem ser bloqueados durante a gravação: **Ctrl + Alt + Del**, **Win + L** e os atalhos da Xbox Game Bar (**Win + G**, **Win + Alt + R** e **Win + K**). Eles podem ser executados pelo sistema mesmo com a gravação ativa.

## Licença

Distribuído sob a licença MIT. Veja o arquivo [LICENSE](LICENSE).
