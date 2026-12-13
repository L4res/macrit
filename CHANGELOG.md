# Changelog

## Não lançado

### pt-BR
- Melhoria: ao desinstalar, a opção "Remover dados do programa" agora também apaga seus perfis e macros em `%APPDATA%\Macrit`.
- Corrigido: durante a gravação, combinações com Win, como Win + Shift + S, são gravadas sem executar a ação do Windows.
- Corrigido: ao parar a gravação com teclas pressionadas, os "soltar" que faltavam são completados e nenhuma tecla fica presa.
- Corrigido: a tecla Alt agora é gravada e executada nas macros, incluindo Alt esquerdo e Alt direito.
- Corrigido: a tecla Print Screen agora é gravada e executada nas macros.
- Corrigido: os atrasos antes e depois do Print Screen agora são gravados nas macros.
- Corrigido: o Print Screen deixou de ser gravado em duplicidade quando o Macrit está em primeiro plano.
- Melhoria: o resultado das ações do dispositivo agora aparece só no aviso verde do canto; a caixa informativa do rodapé foi removida.
- Corrigido: o quadradinho da macro, os avisos e os diálogos agora usam o mesmo rótulo da tecla do layout selecionado no perfil.
- Corrigido: a tecla decimal do teclado numérico mostra vírgula nos layouts ABNT2 e latino-americano e ponto no US.
- Corrigido: o mapa ABNT2 agora tem as teclas \ | e / ?, o Enter alto e a tecla ] na fileira correta.
- Corrigido: o mapa ABNT2 agora mostra Alt Gr no Alt direito e usa rótulos curtos como Ins e ScrLk sem corte.
- Corrigido: o Enter do mapa ABNT2 agora aparece como uma única tecla em L, sem a linha divisória no meio.
- Corrigido: o espaço entre a tecla ] e a base do Enter no mapa ABNT2 agora é igual ao das demais teclas.
- Corrigido: o nome da macro durante o arrasto não é mais cortado; ele fica dentro da janela, muda de lado perto das bordas e encurta nomes longos com reticências.
- Corrigido: o X voltou a funcionar depois de abrir o Macrit pelo atalho enquanto ele estava na bandeja; a opção de ir para a bandeja agora vale para qualquer forma de abrir a janela.
- Novo: com "Abrir junto com o Windows" e "Ir para a bandeja ao clicar em fechar" ligados, o Macrit inicia direto na bandeja, sem mostrar a janela e com as macros ativas.
- Novo: ação de sistema "Captura de tela" nas macros, equivalente a Win + Shift + S.
- Melhoria: o arquivo de cada perfil agora usa o nome do perfil; renomear o perfil também renomeia o arquivo com segurança.
- Melhoria: os arquivos dos perfis antigos são renomeados na primeira abertura, com uma cópia de segurança em backups.
- Novo: aviso quando o arquivo do perfil não puder ser renomeado; os dados são preservados e o ajuste é tentado na próxima gravação.
- Melhoria: o botão Abrir pasta de dados agora fica em Configurações.
- Novo: a versão em Configurações > Sobre abre a página da release no GitHub.
- Melhoria: removido o botão duplicado "Criar perfil" da barra superior; para criar um perfil, use o menu "Selecionar perfil".
- Novo: botão 'Importar perfil' no menu 'Selecionar perfil', com validação do arquivo .json.
- Melhoria: ao importar um perfil, o seletor de arquivos agora abre na pasta Downloads.

### es
- Mejora: al desinstalar, la opción "Eliminar datos de la aplicación" ahora también borra tus perfiles y macros en `%APPDATA%\Macrit`.
- Corregido: durante la grabación, las combinaciones con Win, como Win + Shift + S, se graban sin ejecutar la acción de Windows.
- Corregido: al detener la grabación con teclas presionadas, se completan los "soltar" que faltaban y ninguna tecla queda atascada.
- Corregido: la tecla Alt ahora se graba y se ejecuta en las macros, incluido Alt izquierdo y Alt derecho.
- Corregido: la tecla Impr Pant ahora se graba y se ejecuta en las macros.
- Corregido: los retrasos antes y después de Impr Pant ahora se graban en las macros.
- Corregido: Impr Pant ya no se graba duplicado cuando Macrit está en primer plano.
- Mejora: el resultado de las acciones del dispositivo ahora aparece solo en el aviso verde de la esquina; se eliminó el cuadro informativo del pie.
- Corregido: el recuadro de la macro, los avisos y los diálogos ahora usan la misma etiqueta de tecla del diseño seleccionado en el perfil.
- Corregido: la tecla decimal del teclado numérico muestra coma en los diseños ABNT2 y latinoamericano, y punto en US.
- Corregido: el mapa ABNT2 ahora tiene las teclas \ | y / ?, el Enter alto y la tecla ] en la fila correcta.
- Corregido: el mapa ABNT2 ahora muestra Alt Gr en el Alt derecho y usa etiquetas cortas como Ins y ScrLk sin recortes.
- Corregido: el Enter del mapa ABNT2 ahora aparece como una sola tecla en L, sin la línea divisoria en el medio.
- Corregido: el espacio entre la tecla ] y la base del Enter en el mapa ABNT2 ahora es igual al de las demás teclas.
- Corregido: el nombre de la macro al arrastrar ya no se recorta; queda dentro de la ventana, cambia de lado cerca de los bordes y acorta los nombres largos con puntos suspensivos.
- Corregido: la X volvió a funcionar después de abrir Macrit desde el acceso directo mientras estaba en la bandeja; la opción de ir a la bandeja ahora se respeta al abrir la ventana de cualquier forma.
- Nuevo: con "Abrir junto con Windows" y "Ir a la bandeja al cerrar" activados, Macrit inicia directamente en la bandeja, sin mostrar la ventana y con las macros activas.
- Nuevo: acción de sistema "Captura de pantalla" en las macros, equivalente a Win + Shift + S.
- Mejora: el archivo de cada perfil ahora usa el nombre del perfil; renombrar el perfil también renombra el archivo de forma segura.
- Mejora: los archivos de los perfiles antiguos se renombran en la primera apertura, con una copia de seguridad en la carpeta de copias.
- Nuevo: aviso cuando no se pueda renombrar el archivo del perfil; los datos se conservan y el ajuste se intenta en la próxima grabación.
- Mejora: el botón Abrir carpeta de datos ahora está en Configuración.
- Nuevo: la versión en Configuración > Acerca de abre la página de la release en GitHub.
- Mejora: se eliminó el botón duplicado "Crear perfil" de la barra superior; para crear un perfil, use el menú "Seleccionar perfil".
- Nuevo: botón 'Importar perfil' en el menú 'Seleccionar perfil', con validación del archivo .json.
- Mejora: al importar un perfil, el selector de archivos ahora se abre en la carpeta Descargas.

### en
- Improved: when uninstalling, the "Remove app data" option now also deletes your profiles and macros in `%APPDATA%\Macrit`.
- Fixed: while recording, Win combinations such as Win + Shift + S are recorded without running the Windows action.
- Fixed: stopping a recording with keys still pressed now completes the missing releases, so no key stays stuck.
- Fixed: the Alt key is now recorded and executed in macros, including left and right Alt.
- Fixed: the Print Screen key is now recorded and executed in macros.
- Fixed: delays before and after Print Screen are now recorded in macros.
- Fixed: Print Screen is no longer recorded twice when Macrit is in the foreground.
- Improved: device action results now appear only in the corner toast; the footer info box was removed.
- Fixed: macro badges, toasts and dialogs now use the same key label as the layout selected in the profile.
- Fixed: the numpad decimal key shows a comma on ABNT2 and Latin American layouts, and a period on US.
- Fixed: the ABNT2 map now has the \ | and / ? keys, the tall Enter and the ] key in the correct row.
- Fixed: the ABNT2 map now shows Alt Gr on the right Alt key and uses short labels such as Ins and ScrLk without clipping.
- Fixed: the ABNT2 Enter now appears as a single L-shaped key, without the divider line in the middle.
- Fixed: the gap between the ] key and the Enter base on the ABNT2 map now matches the other keys.
- Fixed: the macro name shown while dragging is no longer clipped; it stays inside the window, flips sides near the edges and shortens long names with an ellipsis.
- Fixed: the X button works again after opening Macrit from the shortcut while it was in the tray; the close-to-tray option now applies however the window is opened.
- New: with both "Start with Windows" and "Go to tray when closing" enabled, Macrit starts directly in the tray, without showing the window and with macros active.
- New: "Screenshot" system action in macros, equivalent to Win + Shift + S.
- Improved: each profile file now uses the profile name; renaming the profile also safely renames the file.
- Improved: old profile files are renamed on the first launch, with a backup copy in the backups folder.
- New: warning when the profile file cannot be renamed; data is preserved and the adjustment is retried on the next save.
- Improved: the Open data folder button now lives in Settings.
- New: the version in Settings > About opens the GitHub release page.
- Improved: removed the duplicate "Create profile" button from the top bar; to create a profile, use the "Select profile" menu.
- New: 'Import profile' button in the 'Select profile' menu, with .json file validation.
- Improved: when importing a profile, the file picker now opens in the Downloads folder.
