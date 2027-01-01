; The app was called dCosmos up to 0.7.0. Windows treats a new product name as a
; different app, and the 0.7.0 updater restarts the app from its old folder.
; So an existing dCosmos install is upgraded where it is, then its old entries go.

!define OLD_PRODUCTNAME "dCosmos"
!define OLD_MANUPRODUCTKEY "${MANUKEY}\${OLD_PRODUCTNAME}"
!define OLD_UNINSTKEY "${WINDOWSUNINSTKEY}\${OLD_PRODUCTNAME}"

Var OldInstallDir

!macro REMOVE_OLD_SHORTCUT path
  !insertmacro IsShortcutTarget "${path}" "$INSTDIR\${MAINBINARYNAME}.exe"
  Pop $0
  ${If} $0 = 1
    Delete "${path}"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $OldInstallDir SHCTX "${OLD_MANUPRODUCTKEY}" ""
  ${If} $OldInstallDir != ""
  ${AndIf} $INSTDIR == "$LOCALAPPDATA\${PRODUCTNAME}"
  ${AndIf} ${FileExists} "$OldInstallDir\${MAINBINARYNAME}.exe"
    SetOutPath $OldInstallDir
    RMDir "$INSTDIR" ; only removed while still empty
    StrCpy $INSTDIR $OldInstallDir
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $OldInstallDir != ""
  ${AndIf} $INSTDIR == $OldInstallDir
    !insertmacro REMOVE_OLD_SHORTCUT "$SMPROGRAMS\${OLD_PRODUCTNAME}.lnk"
    !insertmacro REMOVE_OLD_SHORTCUT "$DESKTOP\${OLD_PRODUCTNAME}.lnk"
    DeleteRegKey SHCTX "${OLD_UNINSTKEY}"
    DeleteRegKey SHCTX "${OLD_MANUPRODUCTKEY}"
  ${EndIf}
!macroend
