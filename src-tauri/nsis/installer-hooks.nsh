; Hooks do desinstalador do Macrit.
;
; O template NSIS do Tauri apaga, ao marcar "Remover dados do programa", apenas
; as pastas derivadas do identificador do app (%APPDATA%\com.macrit.app e
; %LOCALAPPDATA%\com.macrit.app). Os perfis, macros e backups do Macrit ficam em
; %APPDATA%\Macrit e não são cobertos por essa limpeza; por isso a remoção é
; feita aqui, depois que o template já encerrou o aplicativo.
;
; Regras:
; - só apaga com a caixa marcada ($DeleteAppDataCheckboxState = 1);
; - nunca apaga em atualização ($UpdateMode = 1, usado pelo atualizador);
; - nunca apaga quando o desinstalador roda no próprio diretório de instalação
;   ($EXEDIR = $INSTDIR), como faz o instalador ao reinstalar por cima de uma
;   versão existente sem /UPDATE;
; - monta o caminho a partir do Roaming do usuário atual e exige que ele termine
;   exatamente em \Macrit;
; - não segue junções nem links simbólicos para fora da pasta;
; - falhas de exclusão são ignoradas e não interrompem a desinstalação.

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
  ${AndIf} $EXEDIR != $INSTDIR
    Call un.MacritDeleteUserData
  ${EndIf}
!macroend

Function un.MacritDeleteUserData
  SetShellVarContext current

  ; O caminho de dados do Macrit é sempre <Roaming do usuário atual>\Macrit.
  ${If} $APPDATA == ""
    Return
  ${EndIf}

  ; Recusa qualquer valor que não termine em \Roaming (por exemplo, uma pasta
  ; de usuário ou a raiz de um disco).
  StrLen $0 $APPDATA
  ${If} $0 < 10
    Return
  ${EndIf}
  StrCpy $0 $APPDATA "" -8
  ${If} $0 != "\Roaming"
    Return
  ${EndIf}

  StrCpy $1 "$APPDATA\Macrit"

  ; Proteções extras contra caminhos perigosos: nunca o próprio Roaming, o
  ; perfil do usuário ou um caminho sem o componente final \Macrit.
  ${If} $1 == $APPDATA
    Return
  ${EndIf}
  ${If} $1 == $PROFILE
    Return
  ${EndIf}
  StrLen $2 $1
  ${If} $2 < 12
    Return
  ${EndIf}
  StrCpy $3 $1 7 -7
  ${If} $3 != "\Macrit"
    Return
  ${EndIf}

  Push "$1"
  Call un.MacritRemoveTree
FunctionEnd

; Remove uma pasta e todo o seu conteúdo sem seguir junções ou links
; simbólicos. Recebe o caminho na pilha.
Function un.MacritRemoveTree
  Exch $R9
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  Push $R4

  ; Se a própria raiz for uma junção/link, remove apenas o link.
  System::Call 'kernel32::GetFileAttributesW(w "$R9") i .r13'
  StrCmp $R3 "-1" macrit_tree_done
  IntOp $R4 $R3 & 0x400
  StrCmp $R4 "0" macrit_tree_not_link
    RMDir "$R9"
    Goto macrit_tree_done
  macrit_tree_not_link:

  FindFirst $R0 $R1 "$R9\*.*"
  macrit_tree_loop:
    StrCmp $R1 "" macrit_tree_loop_done
    StrCmp $R1 "." macrit_tree_next
    StrCmp $R1 ".." macrit_tree_next

    StrCpy $R2 "$R9\$R1"
    System::Call 'kernel32::GetFileAttributesW(w "$R2") i .r13'
    StrCmp $R3 "-1" macrit_tree_next

    ; FILE_ATTRIBUTE_REPARSE_POINT: não entrar no destino do link.
    IntOp $R4 $R3 & 0x400
    StrCmp $R4 "0" macrit_tree_not_reparse

      ; FILE_ATTRIBUTE_DIRECTORY: link de pasta usa RMDir (RemoveDirectoryW),
      ; que remove o link sem tocar no destino.
      IntOp $R4 $R3 & 0x10
      StrCmp $R4 "0" macrit_tree_link_file
        RMDir "$R2"
        Goto macrit_tree_next
      macrit_tree_link_file:
        Delete "$R2"
        Goto macrit_tree_next

    macrit_tree_not_reparse:
      IntOp $R4 $R3 & 0x10
      StrCmp $R4 "0" macrit_tree_file
        Push "$R2"
        Call un.MacritRemoveTree
        RMDir "$R2"
        Goto macrit_tree_next
      macrit_tree_file:
        Delete "$R2"

    macrit_tree_next:
    FindNext $R0 $R1
    Goto macrit_tree_loop
  macrit_tree_loop_done:
  FindClose $R0
  RMDir "$R9"

  macrit_tree_done:
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
  Pop $R9
FunctionEnd
