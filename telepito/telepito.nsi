; Foci elemző Windows telepítő. Építés: telepito/epites.sh
Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
Name "Foci elemző"
OutFile "${OUT}"
RequestExecutionLevel user          ; nem kell rendszergazdai jog
InstallDir "$LOCALAPPDATA\FociElemzo"  ; fix hely, mert az eltávolító törli a tartalmát
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\FociElemzo"
!define MUI_ICON "foci.ico"
!define MUI_UNICON "foci.ico"
!define MUI_WELCOMEPAGE_TEXT "Ez a varázsló feltelepíti a Foci elemzőt. Semmi mást nem kell külön telepíteni.$\r$\n$\r$\nA program a böngészőben nyílik meg, és csak ezen a gépen érhető el. A friss eredményekhez internet kell."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Foci elemző megnyitása"
!define MUI_FINISHPAGE_RUN_FUNCTION Launch
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Hungarian"

Function Launch
  SetOutPath "$INSTDIR\app"
  Exec '"$INSTDIR\python\pythonw.exe" "$INSTDIR\app\foci_web.py"'
FunctionEnd

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "A Foci elemzőhöz 64 bites Windows 10 vagy 11 kell." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

!macro StopAndClean
  ${If} ${FileExists} "$INSTDIR\python\pythonw.exe"
    nsExec::Exec '"$INSTDIR\python\pythonw.exe" "$INSTDIR\app\foci_web.py" --leallit'
    Pop $0
    Sleep 1500
  ${EndIf}
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\python"
!macroend

Section
  !insertmacro StopAndClean
  SetOutPath "$INSTDIR"
  File /r "${STAGE}/*"
  WriteUninstaller "$INSTDIR\eltavolitas.exe"
  SetOutPath "$INSTDIR\app"
  CreateShortcut "$DESKTOP\Foci elemző.lnk" "$INSTDIR\python\pythonw.exe" '"$INSTDIR\app\foci_web.py"' "$INSTDIR\app\foci.ico"
  CreateShortcut "$SMPROGRAMS\Foci elemző.lnk" "$INSTDIR\python\pythonw.exe" '"$INSTDIR\app\foci_web.py"' "$INSTDIR\app\foci.ico"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "Foci elemző"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "1.0"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\app\foci.ico"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\eltavolitas.exe"'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetOutPath "$TEMP"
  !insertmacro StopAndClean
  Delete "$INSTDIR\eltavolitas.exe"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\Foci elemző.lnk"
  Delete "$SMPROGRAMS\Foci elemző.lnk"
  DeleteRegKey HKCU "${UNKEY}"
SectionEnd
