<p align="center">
  <img src="frontend/assets/logo.png" alt="Logo do Macrit" width="160">
</p>

<h1 align="center">Macrit</h1>

<p align="center">
  Central de macros para teclado e mouse no Windows.<br>
  Gratuito, sem anúncios e de código aberto.
</p>

<p align="center">
  <a href="https://github.com/L4res/macrit/releases/latest"><strong>Baixar a última versão</strong></a>
</p>

---

## O que é o Macrit

O Macrit permite criar macros, que são sequências de ações executadas com um único botão. Você grava ou monta a sequência, escolhe uma tecla do teclado ou um botão do mouse para disparar a macro e pronto. Funciona com qualquer teclado e qualquer mouse.

## O que ele faz

- **Perfis independentes:** crie um perfil para cada programa ou jogo. Cada perfil tem suas próprias macros e atribuições. O perfil `Default` é o padrão do sistema e não executa macros.
- **Gravação de macros:** grave teclas e cliques do mouse (M1 a M5) e os intervalos entre eles, ou monte a sequência manualmente.
- **Outras ações:** além de teclas e cliques, uma macro pode abrir um programa (.exe), controlar o sistema (bloquear, desligar, reiniciar, suspender, abrir o Gerenciador de Tarefas ou abrir a ferramenta de captura de tela, equivalente a Win + Shift + S) e esperar um tempo (atraso) entre as etapas.
- **Três tipos de macro:**

  | Tipo | Como funciona |
  | --- | --- |
  | Uma única vez | Executa a macro uma vez ao pressionar o botão. |
  | Repetir | Repete a macro enquanto o botão estiver pressionado. |
  | Alternar | Repete a macro até você pressionar o mesmo botão de novo. |

- **Personalização:** 8 temas, interface em português, espanhol e inglês, e opções para abrir junto com o Windows e continuar na bandeja do sistema ao fechar a janela.

## Como usar

1. Na tela inicial, escolha um perfil no menu **Selecionar perfil** (ou crie um novo pelo item **Criar novo perfil**, no mesmo menu) e depois o dispositivo: teclado ou mouse. O item **Importar perfil** aceita um arquivo `.json` exportado pela versão atual, abre o seletor na pasta Downloads (ou na Área de Trabalho, se Downloads não existir), valida o conteúdo e mostra um resumo antes de adicionar o perfil. A importação sempre cria um perfil novo, sem ativar automaticamente e sem executar nenhuma macro.
2. Clique em **Criar novo macro**, escolha o tipo, grave ou monte as etapas e salve.
3. Vincule a macro a uma tecla ou botão: arraste a macro da lista até ele, ou clique no botão e escolha **Selecionar macro**. Também é possível redefinir ou desativar um botão (o clique primário do mouse nunca pode ser desativado).
4. Pronto: ao pressionar aquele botão com o perfil ativo, a macro é executada.

Dicas rápidas:
- Na gravação, pressione **F9** (ou clique em **Parar**) para terminar.
- Use **Ctrl + Shift + M** a qualquer momento para pausar ou retomar todas as macros. Isso também interrompe qualquer macro em execução.
- Passe o mouse sobre uma macro da lista para desvinculá-la de um botão, excluí-la ou arraste pela alça para reorganizar a ordem.

## Como instalar

1. Abra a página de [Releases](https://github.com/L4res/macrit/releases/latest) e baixe o arquivo `Macrit_<versão>_x64-setup.exe`.
2. Execute o instalador, escolha o idioma e siga os passos. A instalação é feita só para o seu usuário e não exige administrador.
3. Abra o Macrit pelo Menu Iniciar ou pelo atalho da Área de Trabalho.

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
