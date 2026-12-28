; Instalação transacional do Macrit.
;
; Este arquivo é incluído pelo template `installer.nsi` depois dos idiomas e
; dos defines do Tauri (PRODUCTNAME, MAINBINARYNAME, INSTALLMODE, ESTIMATEDSIZE
; etc.). Nenhum placeholder do Handlebars pode ser usado aqui: o bundler só
; processa o template principal.
;
; Garantias:
; - a pasta de destino é testada (criação, gravação e espaço livre) antes de
;   qualquer alteração;
; - todos os arquivos são extraídos para `.macrit-staging` com SetOverwrite try,
;   então uma falha de escrita liga o flag de erro em vez de deixar o usuário
;   pular o arquivo;
; - os arquivos antigos só são movidos para `.macrit-backup` depois de todos os
;   novos terem sido extraídos e verificados;
; - cada troca é registrada em um diário (`.macrit-journal.txt`) para que uma
;   falha ou interrupção possa ser desfeita e a versão anterior restaurada;
; - atalhos, registro e desinstalador só são gravados depois de confirmar que
;   macrit.exe (e os demais arquivos) estão no lugar;
; - o backup só é apagado no fim, depois de registro e atalhos.

Var MacritStagingDir
Var MacritBackupDir
Var MacritListFile
Var MacritJournalFile
Var MacritFailedPath
Var MacritCheckPath
Var MacritFinalFile
Var MacritBackupFile
Var MacritRelative
Var MacritLine
Var MacritPrefix
Var MacritLastError
Var MacritErrorText
Var MacritFreeKB
Var MacritNeededKB
Var MacritIsFileResult
Var MacritRecoverFailed
Var MacritRollbackFailed
Var MacritPendingEntry
Var MacritJournalFailed
Var MacritAppendPath
Var MacritAppendText
Var MacritAppendError

; Textos de erro do instalador (pt-BR, es, en).
LangString macritErrAccessDenied ${LANG_PORTUGUESEBR} "Não foi possível gravar em $MacritFailedPath.$\nMotivo: permissão negada ou bloqueio de segurança.$\nCódigo do erro: $MacritLastError.$\nO que fazer: feche o Macrit e outros programas que usem a pasta, verifique se o antivírus não está bloqueando e tente novamente. Se necessário, execute o instalador como administrador."
LangString macritErrAccessDenied ${LANG_SPANISH} "No se pudo escribir en $MacritFailedPath.$\nMotivo: permiso denegado o bloqueo de seguridad.$\nCódigo de error: $MacritLastError.$\nQué hacer: cierre Macrit y otros programas que usen la carpeta, compruebe que el antivirus no la esté bloqueando e inténtelo de nuevo. Si es necesario, ejecute el instalador como administrador."
LangString macritErrAccessDenied ${LANG_ENGLISH} "Could not write to $MacritFailedPath.$\nReason: permission denied or a security block.$\nError code: $MacritLastError.$\nWhat to do: close Macrit and other programs using the folder, check that your antivirus is not blocking it, and try again. If needed, run the installer as administrator."

LangString macritErrFileInUse ${LANG_PORTUGUESEBR} "Não foi possível substituir $MacritFailedPath porque o arquivo está em uso.$\nCódigo do erro: $MacritLastError.$\nO que fazer: feche o Macrit, inclusive o ícone na bandeja, e tente novamente."
LangString macritErrFileInUse ${LANG_SPANISH} "No se pudo reemplazar $MacritFailedPath porque el archivo está en uso.$\nCódigo de error: $MacritLastError.$\nQué hacer: cierre Macrit, incluido el icono en la bandeja del sistema, e inténtelo de nuevo."
LangString macritErrFileInUse ${LANG_ENGLISH} "Could not replace $MacritFailedPath because the file is in use.$\nError code: $MacritLastError.$\nWhat to do: close Macrit, including the tray icon, and try again."

LangString macritErrAntivirus ${LANG_PORTUGUESEBR} "Não foi possível gravar $MacritFailedPath porque o antivírus bloqueou o arquivo.$\nCódigo do erro: $MacritLastError.$\nO que fazer: permita o Macrit no antivírus e tente novamente."
LangString macritErrAntivirus ${LANG_SPANISH} "No se pudo escribir $MacritFailedPath porque el antivirus bloqueó el archivo.$\nCódigo de error: $MacritLastError.$\nQué hacer: permita Macrit en el antivirus e inténtelo de nuevo."
LangString macritErrAntivirus ${LANG_ENGLISH} "Could not write $MacritFailedPath because the antivirus blocked the file.$\nError code: $MacritLastError.$\nWhat to do: allow Macrit in your antivirus and try again."

LangString macritErrDiskFull ${LANG_PORTUGUESEBR} "Não há espaço suficiente para instalar o Macrit em $INSTDIR.$\nCódigo do erro: $MacritLastError.$\nO que fazer: libere espaço no disco e tente novamente."
LangString macritErrDiskFull ${LANG_SPANISH} "No hay espacio suficiente para instalar Macrit en $INSTDIR.$\nCódigo de error: $MacritLastError.$\nQué hacer: libere espacio en el disco e inténtelo de nuevo."
LangString macritErrDiskFull ${LANG_ENGLISH} "There is not enough free space to install Macrit in $INSTDIR.$\nError code: $MacritLastError.$\nWhat to do: free some space on the disk and try again."

LangString macritErrInvalidDrive ${LANG_PORTUGUESEBR} "A pasta $MacritFailedPath não existe ou a unidade não está disponível.$\nCódigo do erro: $MacritLastError.$\nO que fazer: verifique se o disco está conectado e se a pasta é válida."
LangString macritErrInvalidDrive ${LANG_SPANISH} "La carpeta $MacritFailedPath no existe o la unidad no está disponible.$\nCódigo de error: $MacritLastError.$\nQué hacer: compruebe que el disco esté conectado y que la carpeta sea válida."
LangString macritErrInvalidDrive ${LANG_ENGLISH} "The folder $MacritFailedPath does not exist or the drive is not available.$\nError code: $MacritLastError.$\nWhat to do: check that the disk is connected and that the folder is valid."

LangString macritErrGeneric ${LANG_PORTUGUESEBR} "Não foi possível gravar $MacritFailedPath.$\nCódigo do erro: $MacritLastError.$\nO que fazer: feche o Macrit e tente novamente. Se o problema continuar, execute o instalador como administrador."
LangString macritErrGeneric ${LANG_SPANISH} "No se pudo escribir $MacritFailedPath.$\nCódigo de error: $MacritLastError.$\nQué hacer: cierre Macrit e inténtelo de nuevo. Si el problema continúa, ejecute el instalador como administrador."
LangString macritErrGeneric ${LANG_ENGLISH} "Could not write $MacritFailedPath.$\nError code: $MacritLastError.$\nWhat to do: close Macrit and try again. If the problem persists, run the installer as administrator."

LangString macritErrMissingFile ${LANG_PORTUGUESEBR} "A instalação foi cancelada porque um arquivo não foi copiado corretamente para $MacritFailedPath.$\nCódigo do erro: $MacritLastError.$\nNenhuma alteração foi mantida na instalação anterior.$\nO que fazer: tente novamente; se o problema continuar, verifique o antivírus ou baixe o instalador novamente."
LangString macritErrMissingFile ${LANG_SPANISH} "La instalación se canceló porque un archivo no se copió correctamente en $MacritFailedPath.$\nCódigo de error: $MacritLastError.$\nNo se conservó ningún cambio en la instalación anterior.$\nQué hacer: inténtelo de nuevo; si el problema continúa, compruebe el antivirus o descargue el instalador de nuevo."
LangString macritErrMissingFile ${LANG_ENGLISH} "Installation was cancelled because a file was not copied correctly to $MacritFailedPath.$\nError code: $MacritLastError.$\nNo change was kept from the previous installation.$\nWhat to do: try again; if the problem persists, check your antivirus or download the installer again."

LangString macritErrRecoveryFailed ${LANG_PORTUGUESEBR} "Não foi possível restaurar os arquivos da instalação anterior em $INSTDIR.$\nCódigo do erro: $MacritLastError.$\nNenhuma alteração nova foi feita.$\nO que fazer: reinicie o computador e tente novamente; se o problema continuar, verifique as permissões da pasta e o antivírus."
LangString macritErrRecoveryFailed ${LANG_SPANISH} "No se pudieron restaurar los archivos de la instalación anterior en $INSTDIR.$\nCódigo de error: $MacritLastError.$\nNo se realizó ningún cambio nuevo.$\nQué hacer: reinicie el equipo e inténtelo de nuevo; si el problema continúa, compruebe los permisos de la carpeta y el antivirus."
LangString macritErrRecoveryFailed ${LANG_ENGLISH} "Could not restore the files from the previous installation in $INSTDIR.$\nError code: $MacritLastError.$\nNo new change was made.$\nWhat to do: restart the computer and try again; if the problem persists, check the folder permissions and your antivirus."

; Acrescenta $MacritAppendText + CRLF a $MacritAppendPath e fecha o arquivo.
; Usa CreateFileW com FILE_APPEND_DATA porque o modo "a" do FileOpen desta
; versão do NSIS sobrescreve o começo do arquivo em vez de anexar. Devolve
; $MacritAppendError = 0 em sucesso ou o código Win32 real da falha.
Function MacritAppendLine
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  StrCpy $MacritAppendError 0

  System::Call 'kernel32::CreateFileW(w "$MacritAppendPath", i 0x4, i 0x3, p 0, i 4, i 0x80, p 0) p .r0 ?e'
  Pop $1
  ${If} $0 = -1
    StrCpy $MacritAppendError $1
    Goto macrit_append_done
  ${EndIf}

  ; Texto ANSI (m), o mesmo formato que o FileRead do instalador entende; os
  ; nomes instalados e as entradas do diário são ASCII.
  StrLen $2 "$MacritAppendText"
  IntOp $2 $2 + 2
  System::Call 'kernel32::WriteFile(p r0, m "$MacritAppendText$\r$\n", i $2, *i .r3, p 0) i .r4 ?e'
  Pop $1
  ${If} $4 = 0
    StrCpy $MacritAppendError $1
  ${EndIf}
  System::Call 'kernel32::FlushFileBuffers(p r0)'
  System::Call 'kernel32::CloseHandle(p r0)'

  macrit_append_done:
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Acrescenta um caminho relativo à lista de arquivos instalados.
!macro MacritAppendFile relativePath
  StrCpy $MacritAppendPath "$MacritListFile"
  StrCpy $MacritAppendText "${relativePath}"
  Call MacritAppendLine
  ${If} $MacritAppendError != 0
    Call MacritListWriteFailed
  ${EndIf}
!macroend

; Grava uma linha no diário da transação e fecha o arquivo na hora, para que
; uma queda no meio da troca ainda permita a recuperação.
!macro MacritJournalWrite entry
  StrCpy $MacritPendingEntry "${entry}"
  Call MacritWriteJournalEntry
!macroend

; Remove apenas \r e \n do fim de $MacritLine.
Function MacritTrimLine
  Push $0
  macrit_trim_loop:
    StrCpy $0 $MacritLine 1 -1
    StrCmp $0 "$\r" macrit_trim_cr
    StrCmp $0 "$\n" macrit_trim_lf
    Goto macrit_trim_done
  macrit_trim_cr:
    StrCpy $MacritLine $MacritLine -1
    Goto macrit_trim_loop
  macrit_trim_lf:
    StrCpy $MacritLine $MacritLine -1
    Goto macrit_trim_loop
  macrit_trim_done:
  Pop $0
FunctionEnd

; Testa criar, gravar e apagar um arquivo em $MacritFailedPath. Em sucesso
; deixa $MacritLastError = 0; em falha guarda o código Win32 real (capturado
; com a opção ?e do plugin System) e tenta remover o arquivo de teste.
Function MacritTestWritePath
  Push $0
  Push $1
  Push $2
  Push $3
  StrCpy $MacritLastError 0

  System::Call 'kernel32::CreateFileW(w "$MacritFailedPath", i 0x40000000, i 0, p 0, i 2, i 0x80, p 0) p .r0 ?e'
  Pop $1
  ${If} $0 = -1
    StrCpy $MacritLastError $1
    Goto macrit_test_write_done
  ${EndIf}

  System::Call 'kernel32::WriteFile(p r0, t "Macrit", i 6, *i .r2, p 0) i .r1 ?e'
  Pop $3
  System::Call 'kernel32::CloseHandle(p r0)'
  ${If} $1 = 0
    StrCpy $MacritLastError $3
    System::Call 'kernel32::DeleteFileW(w "$MacritFailedPath") i .r1 ?e'
    Pop $3
    Goto macrit_test_write_done
  ${EndIf}

  System::Call 'kernel32::DeleteFileW(w "$MacritFailedPath") i .r1 ?e'
  Pop $3
  ${If} $1 = 0
    StrCpy $MacritLastError $3
  ${EndIf}

  macrit_test_write_done:
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Define $MacritIsFileResult = 1 quando $MacritCheckPath existe e é arquivo.
Function MacritIsFile
  Push $0
  StrCpy $MacritIsFileResult 0
  System::Call 'kernel32::GetFileAttributesW(w "$MacritCheckPath") i .r0'
  IntOp $0 $0 & 0x10
  StrCmp $0 "0" 0 macrit_isfile_done
  StrCpy $MacritIsFileResult 1
  macrit_isfile_done:
  Pop $0
FunctionEnd

; Mostra a falha com motivo, caminho, código e ação recomendada. Em modo
; silencioso grava no console; nos demais mostra uma caixa de mensagem.
Function MacritFailNow
  ${If} ${Silent}
    !insertmacro WriteErrorToConsole "$MacritErrorText$\n"
  ${Else}
    MessageBox MB_OK|MB_ICONSTOP "$MacritErrorText"
  ${EndIf}
  Abort
FunctionEnd

Function MacritShowFailure
  StrCpy $MacritErrorText "$(macritErrGeneric)"

  ${If} $MacritLastError = 5
    StrCpy $MacritErrorText "$(macritErrAccessDenied)"
  ${ElseIf} $MacritLastError = 32
    StrCpy $MacritErrorText "$(macritErrFileInUse)"
  ${ElseIf} $MacritLastError = 33
    StrCpy $MacritErrorText "$(macritErrFileInUse)"
  ${ElseIf} $MacritLastError = 39
    StrCpy $MacritErrorText "$(macritErrDiskFull)"
  ${ElseIf} $MacritLastError = 112
    StrCpy $MacritErrorText "$(macritErrDiskFull)"
  ${ElseIf} $MacritLastError = 2
    StrCpy $MacritErrorText "$(macritErrInvalidDrive)"
  ${ElseIf} $MacritLastError = 3
    StrCpy $MacritErrorText "$(macritErrInvalidDrive)"
  ${ElseIf} $MacritLastError = 15
    StrCpy $MacritErrorText "$(macritErrInvalidDrive)"
  ${ElseIf} $MacritLastError = 21
    StrCpy $MacritErrorText "$(macritErrInvalidDrive)"
  ${ElseIf} $MacritLastError = 123
    StrCpy $MacritErrorText "$(macritErrInvalidDrive)"
  ${ElseIf} $MacritLastError = 161
    StrCpy $MacritErrorText "$(macritErrInvalidDrive)"
  ${ElseIf} $MacritLastError = 267
    StrCpy $MacritErrorText "$(macritErrInvalidDrive)"
  ${ElseIf} $MacritLastError = 225
    StrCpy $MacritErrorText "$(macritErrAntivirus)"
  ${ElseIf} $MacritLastError = 226
    StrCpy $MacritErrorText "$(macritErrAntivirus)"
  ${EndIf}

  Call MacritFailNow
FunctionEnd

Function MacritShowMissingFile
  StrCpy $MacritErrorText "$(macritErrMissingFile)"
  Call MacritFailNow
FunctionEnd

Function MacritShowRecoveryFailed
  StrCpy $MacritErrorText "$(macritErrRecoveryFailed)"
  Call MacritFailNow
FunctionEnd

; Remove staging, o backup ainda vazio e a lista antes da troca de arquivos.
; Só é seguro usar isto antes da primeira movimentação para o backup.
Function MacritCleanupStaging
  ; SetOutPath troca o diretório atual do processo; sair do staging é
  ; necessário para conseguir removê-lo.
  SetOutPath "$PLUGINSDIR"
  RMDir /r "$MacritStagingDir"
  RMDir /r "$MacritBackupDir"
  Delete "$MacritListFile"
FunctionEnd

; Falha ao acrescentar um caminho à lista de arquivos: aborta antes de tocar
; no destino, mantendo o código real da falha de gravação.
Function MacritListWriteFailed
  StrCpy $MacritLastError $MacritAppendError
  StrCpy $MacritFailedPath "$MacritListFile"
  Call MacritCleanupStaging
  Call MacritShowFailure
FunctionEnd

; Acrescenta uma entrada ao diário. Se a gravação falhar, avisa o chamador e
; preserva o código real da falha.
Function MacritWriteJournalEntry
  StrCpy $MacritJournalFailed 0
  StrCpy $MacritAppendPath "$MacritJournalFile"
  StrCpy $MacritAppendText "$MacritPendingEntry"
  Call MacritAppendLine
  ${If} $MacritAppendError != 0
    StrCpy $MacritJournalFailed 1
    StrCpy $MacritLastError $MacritAppendError
    StrCpy $MacritFailedPath "$MacritJournalFile"
  ${EndIf}
FunctionEnd

; Restaura uma transação interrompida que deixou diário em .macrit-backup.
Function MacritRecoverPrevious
  Push $0
  Push $1
  Push $2
  Push $3
  StrCpy $MacritRecoverFailed 0

  IfFileExists "$MacritJournalFile" 0 macrit_recover_no_journal
    ClearErrors
    FileOpen $0 "$MacritJournalFile" r
    ${If} ${Errors}
      StrCpy $MacritRecoverFailed 1
      StrCpy $MacritLastError 5
      Goto macrit_recover_done
    ${EndIf}
    macrit_recover_loop:
      ClearErrors
      FileRead $0 $1
      IfErrors macrit_recover_close
      StrCpy $MacritLine $1
      Call MacritTrimLine
      StrCmp $MacritLine "" macrit_recover_loop
      StrCpy $MacritPrefix $MacritLine 2
      StrCpy $MacritRelative $MacritLine "" 2
      StrCpy $MacritFinalFile "$INSTDIR\$MacritRelative"
      StrCpy $MacritBackupFile "$MacritBackupDir\$MacritRelative"

      ${If} $MacritPrefix == "O|"
        IfFileExists "$MacritBackupFile" macrit_recover_restore macrit_recover_loop
        macrit_recover_restore:
          System::Call 'kernel32::DeleteFileW(w "$MacritFinalFile") i .r2 ?e'
          Pop $3
          System::Call 'kernel32::MoveFileExW(w "$MacritBackupFile", w "$MacritFinalFile", i 0) i .r2 ?e'
          Pop $3
          ${If} $2 = 0
            StrCpy $MacritRecoverFailed 1
            StrCpy $MacritLastError $3
          ${EndIf}
      ${ElseIf} $MacritPrefix == "N|"
        System::Call 'kernel32::DeleteFileW(w "$MacritFinalFile") i .r2 ?e'
        Pop $3
        ${If} $2 = 0
          ${If} $3 != 2
            StrCpy $MacritRecoverFailed 1
            StrCpy $MacritLastError $3
          ${EndIf}
        ${EndIf}
      ${EndIf}
      Goto macrit_recover_loop
    macrit_recover_close:
      FileClose $0
      ${If} $MacritRecoverFailed = 0
        RMDir /r "$MacritBackupDir"
      ${EndIf}
      Goto macrit_recover_done
  macrit_recover_no_journal:
    ; Sem diário não há arquivos antigos movidos: a pasta é só temporária.
    RMDir /r "$MacritBackupDir"
  macrit_recover_done:
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Testes de pré-instalação: cria a pasta se preciso, grava um arquivo de teste,
; confere o espaço livre e recupera qualquer transação anterior interrompida.
Function MacritPreflight
  Push $0
  InitPluginsDir

  StrCpy $MacritStagingDir "$INSTDIR\.macrit-staging"
  StrCpy $MacritBackupDir "$INSTDIR\.macrit-backup"
  StrCpy $MacritListFile "$PLUGINSDIR\macrit-files.txt"
  StrCpy $MacritJournalFile "$MacritBackupDir\.macrit-journal.txt"

  System::Call 'kernel32::CreateDirectoryW(w "$INSTDIR", p 0) i .r0 ?e'
  Pop $MacritLastError
  ${If} $0 = 0
  ${AndIf} $MacritLastError != 183
    StrCpy $MacritFailedPath "$INSTDIR"
    Call MacritShowFailure
  ${EndIf}

  ; Pasta precisa ser gravável. O arquivo de teste é criado, escrito e apagado
  ; antes de qualquer cópia ou troca.
  StrCpy $MacritFailedPath "$INSTDIR\.macrit-write-test.tmp"
  Call MacritTestWritePath
  ${If} $MacritLastError != 0
    Call MacritShowFailure
  ${EndIf}

  ; Espaço livre no volume de destino, com margem para o desinstalador e
  ; arquivos temporários. Se a leitura falhar, a extração ainda verifica.
  StrCpy $MacritFreeKB ""
  ${DriveSpace} "$INSTDIR" "/D=F /S=K" $MacritFreeKB
  ${If} $MacritFreeKB != ""
    IntOp $MacritNeededKB ${ESTIMATEDSIZE} + 2048
    System::Int64Op $MacritFreeKB < $MacritNeededKB
    Pop $0
    ${If} $0 = 1
      StrCpy $MacritLastError 112
      StrCpy $MacritFailedPath "$INSTDIR"
      Call MacritShowFailure
    ${EndIf}
  ${EndIf}

  Call MacritRecoverPrevious
  ${If} $MacritRecoverFailed = 1
    Call MacritShowRecoveryFailed
  ${EndIf}

  Pop $0
FunctionEnd

; Prepara pastas e arquivos temporários da transação. Nada da instalação
; existente é alterado aqui.
Function MacritBeginStaging
  Push $0
  RMDir /r "$MacritStagingDir"
  RMDir /r "$MacritBackupDir"

  System::Call 'kernel32::CreateDirectoryW(w "$MacritStagingDir", p 0) i .r0 ?e'
  Pop $MacritLastError
  ${If} $0 = 0
    StrCpy $MacritFailedPath "$MacritStagingDir"
    Call MacritShowFailure
  ${EndIf}

  System::Call 'kernel32::CreateDirectoryW(w "$MacritBackupDir", p 0) i .r0 ?e'
  Pop $MacritLastError
  ${If} $0 = 0
    StrCpy $MacritFailedPath "$MacritBackupDir"
    Call MacritCleanupStaging
    Call MacritShowFailure
  ${EndIf}

  ClearErrors
  FileOpen $0 "$MacritListFile" w
  ${If} ${Errors}
    StrCpy $MacritFailedPath "$PLUGINSDIR\macrit-write-test.tmp"
    Call MacritTestWritePath
    ${If} $MacritLastError = 0
      StrCpy $MacritLastError 5
    ${EndIf}
    StrCpy $MacritFailedPath "$MacritListFile"
    Call MacritCleanupStaging
    Call MacritShowFailure
  ${EndIf}
  FileClose $0

  ClearErrors
  FileOpen $0 "$MacritJournalFile" w
  ${If} ${Errors}
    StrCpy $MacritFailedPath "$MacritBackupDir\.macrit-write-test.tmp"
    Call MacritTestWritePath
    ${If} $MacritLastError = 0
      StrCpy $MacritLastError 5
    ${EndIf}
    StrCpy $MacritFailedPath "$MacritJournalFile"
    Call MacritCleanupStaging
    Call MacritShowFailure
  ${EndIf}
  FileClose $0

  Pop $0
FunctionEnd

Function MacritExtractionFailed
  Push $0
  StrCpy $0 $MacritFailedPath
  ; O teste de escrita usa um arquivo temporário próprio; nunca o caminho que
  ; acabou de falhar, para não apagá-lo nem confundir o diagnóstico.
  StrCpy $MacritFailedPath "$MacritStagingDir\.macrit-write-test.tmp"
  Call MacritTestWritePath
  StrCpy $MacritFailedPath $0
  Call MacritCleanupStaging
  ${If} $MacritLastError = 0
    StrCpy $MacritLastError 2
    Call MacritShowMissingFile
  ${Else}
    Call MacritShowFailure
  ${EndIf}
  Pop $0
FunctionEnd

; Confere que todo arquivo da lista foi extraído em staging e é um arquivo.
Function MacritVerifyStaged
  Push $0
  Push $1
  Push $2

  ; O executável principal é conferido explicitamente, mesmo se a lista de
  ; arquivos estiver incompleta.
  StrCpy $MacritCheckPath "$MacritStagingDir\${MAINBINARYNAME}.exe"
  Call MacritIsFile
  ${If} $MacritIsFileResult = 0
    StrCpy $MacritFailedPath "$MacritStagingDir\${MAINBINARYNAME}.exe"
    StrCpy $MacritLastError 2
    Call MacritCleanupStaging
    Call MacritShowMissingFile
  ${EndIf}

  ClearErrors
  FileOpen $0 "$MacritListFile" r
  ${If} ${Errors}
    StrCpy $MacritLastError 5
    StrCpy $MacritFailedPath "$MacritListFile"
    Call MacritCleanupStaging
    Call MacritShowFailure
  ${EndIf}
  macrit_verify_staged_loop:
    ClearErrors
    FileRead $0 $1
    IfErrors macrit_verify_staged_close
    StrCpy $MacritLine $1
    Call MacritTrimLine
    StrCmp $MacritLine "" macrit_verify_staged_loop
    StrCpy $MacritRelative $MacritLine
    StrCpy $MacritCheckPath "$MacritStagingDir\$MacritRelative"
    Call MacritIsFile
    ${If} $MacritIsFileResult = 0
      FileClose $0
      StrCpy $MacritFailedPath "$MacritStagingDir\$MacritRelative"
      StrCpy $MacritLastError 2
      Call MacritCleanupStaging
      Call MacritShowMissingFile
    ${EndIf}
    Goto macrit_verify_staged_loop
  macrit_verify_staged_close:
    FileClose $0
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Confere que todo arquivo da lista está no destino final e é um arquivo.
; Em falha, desfaz a troca e mostra o erro.
Function MacritVerifyInstalled
  Push $0
  Push $1
  Push $2

  ; Nunca prosseguir para registro e atalhos sem o executável principal.
  StrCpy $MacritCheckPath "$INSTDIR\${MAINBINARYNAME}.exe"
  Call MacritIsFile
  ${If} $MacritIsFileResult = 0
    StrCpy $MacritFailedPath "$INSTDIR\${MAINBINARYNAME}.exe"
    StrCpy $MacritLastError 2
    Call MacritRollbackFiles
    ${If} $MacritRollbackFailed = 1
      Call MacritShowRecoveryFailed
    ${Else}
      Call MacritShowMissingFile
    ${EndIf}
  ${EndIf}

  ClearErrors
  FileOpen $0 "$MacritListFile" r
  ${If} ${Errors}
    StrCpy $MacritLastError 5
    StrCpy $MacritFailedPath "$MacritListFile"
    Call MacritRollbackFiles
    ${If} $MacritRollbackFailed = 1
      Call MacritShowRecoveryFailed
    ${Else}
      Call MacritShowFailure
    ${EndIf}
  ${EndIf}
  macrit_verify_installed_loop:
    ClearErrors
    FileRead $0 $1
    IfErrors macrit_verify_installed_close
    StrCpy $MacritLine $1
    Call MacritTrimLine
    StrCmp $MacritLine "" macrit_verify_installed_loop
    StrCpy $MacritRelative $MacritLine
    StrCpy $MacritCheckPath "$INSTDIR\$MacritRelative"
    Call MacritIsFile
    ${If} $MacritIsFileResult = 0
      FileClose $0
      StrCpy $MacritFailedPath "$INSTDIR\$MacritRelative"
      StrCpy $MacritLastError 2
      Call MacritRollbackFiles
      ${If} $MacritRollbackFailed = 1
        Call MacritShowRecoveryFailed
      ${Else}
        Call MacritShowMissingFile
      ${EndIf}
    ${EndIf}
    Goto macrit_verify_installed_loop
  macrit_verify_installed_close:
    FileClose $0
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Desfaz a troca de arquivos registrada no diário. Para O| restaura o backup;
; para N| remove o arquivo novo (que não existia antes). A pasta de backup só é
; removida se tudo foi restaurado.
Function MacritRollbackFiles
  Push $0
  Push $1
  Push $2
  Push $3
  StrCpy $MacritRollbackFailed 0

  IfFileExists "$MacritJournalFile" macrit_rollback_open
    Goto macrit_rollback_done

  macrit_rollback_open:
  ClearErrors
  FileOpen $0 "$MacritJournalFile" r
  ${If} ${Errors}
    StrCpy $MacritRollbackFailed 1
    StrCpy $MacritLastError 5
    Goto macrit_rollback_done
  ${EndIf}
  macrit_rollback_loop:
    ClearErrors
    FileRead $0 $1
    IfErrors macrit_rollback_close
    StrCpy $MacritLine $1
    Call MacritTrimLine
    StrCmp $MacritLine "" macrit_rollback_loop
    StrCpy $MacritPrefix $MacritLine 2
    StrCpy $MacritRelative $MacritLine "" 2
    StrCpy $MacritFinalFile "$INSTDIR\$MacritRelative"
    StrCpy $MacritBackupFile "$MacritBackupDir\$MacritRelative"

    ${If} $MacritPrefix == "O|"
      IfFileExists "$MacritBackupFile" macrit_rollback_restore macrit_rollback_loop
      macrit_rollback_restore:
        System::Call 'kernel32::DeleteFileW(w "$MacritFinalFile") i .r2 ?e'
        Pop $3
        System::Call 'kernel32::MoveFileExW(w "$MacritBackupFile", w "$MacritFinalFile", i 0) i .r2 ?e'
        Pop $3
        ${If} $2 = 0
          StrCpy $MacritRollbackFailed 1
          StrCpy $MacritLastError $3
        ${EndIf}
    ${ElseIf} $MacritPrefix == "N|"
      System::Call 'kernel32::DeleteFileW(w "$MacritFinalFile") i .r2 ?e'
      Pop $3
      ${If} $2 = 0
        ${If} $3 != 2
          StrCpy $MacritRollbackFailed 1
          StrCpy $MacritLastError $3
        ${EndIf}
      ${EndIf}
    ${EndIf}
    Goto macrit_rollback_loop
  macrit_rollback_close:
    FileClose $0
  macrit_rollback_done:
  SetOutPath "$PLUGINSDIR"
  ${If} $MacritRollbackFailed = 0
    RMDir /r "$MacritBackupDir"
  ${EndIf}
  RMDir /r "$MacritStagingDir"
  Delete "$MacritListFile"
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Troca os arquivos de staging pelos do destino, com backup dos antigos e
; diário para rollback. Qualquer falha desfaz o que já foi trocado.
Function MacritCommitFiles
  Push $0
  Push $1
  Push $2
  Push $3

  ClearErrors
  FileOpen $0 "$MacritListFile" r
  ${If} ${Errors}
    StrCpy $MacritLastError 5
    StrCpy $MacritFailedPath "$MacritListFile"
    Call MacritCleanupStaging
    Call MacritShowFailure
  ${EndIf}

  macrit_commit_loop:
    ClearErrors
    FileRead $0 $1
    IfErrors macrit_commit_eof
    StrCpy $MacritLine $1
    Call MacritTrimLine
    StrCmp $MacritLine "" macrit_commit_loop
    StrCpy $MacritRelative $MacritLine
    StrCpy $MacritFinalFile "$INSTDIR\$MacritRelative"
    StrCpy $MacritBackupFile "$MacritBackupDir\$MacritRelative"

    IfFileExists "$MacritFinalFile" 0 macrit_commit_no_old
      StrCpy $MacritPrefix "O|"
      Goto macrit_commit_journal
    macrit_commit_no_old:
      StrCpy $MacritPrefix "N|"

    macrit_commit_journal:
      !insertmacro MacritJournalWrite "$MacritPrefix$MacritRelative"
      ${If} $MacritJournalFailed = 1
        FileClose $0
        Call MacritRollbackFiles
        ${If} $MacritRollbackFailed = 1
          Call MacritShowRecoveryFailed
        ${Else}
          Call MacritShowFailure
        ${EndIf}
      ${EndIf}

      ${If} $MacritPrefix == "O|"
        System::Call 'kernel32::MoveFileExW(w "$MacritFinalFile", w "$MacritBackupFile", i 0) i .r2 ?e'
        Pop $3
        ${If} $2 = 0
          StrCpy $MacritLastError $3
          StrCpy $MacritFailedPath "$MacritFinalFile"
          FileClose $0
          Call MacritRollbackFiles
          ${If} $MacritRollbackFailed = 1
            Call MacritShowRecoveryFailed
          ${Else}
            Call MacritShowFailure
          ${EndIf}
        ${EndIf}
      ${EndIf}

      StrCpy $MacritBackupFile "$MacritStagingDir\$MacritRelative"
      System::Call 'kernel32::MoveFileExW(w "$MacritBackupFile", w "$MacritFinalFile", i 0) i .r2 ?e'
      Pop $3
      ${If} $2 = 0
        StrCpy $MacritLastError $3
        StrCpy $MacritFailedPath "$MacritFinalFile"
        FileClose $0
        Call MacritRollbackFiles
        ${If} $MacritRollbackFailed = 1
          Call MacritShowRecoveryFailed
        ${Else}
          Call MacritShowFailure
        ${EndIf}
      ${EndIf}
    Goto macrit_commit_loop

  macrit_commit_eof:
    FileClose $0
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Conclui a transação: remove backup, staging e arquivos temporários.
Function MacritFinish
  SetOutPath "$INSTDIR"
  RMDir /r "$MacritStagingDir"
  RMDir /r "$MacritBackupDir"
  Delete "$MacritListFile"
FunctionEnd
