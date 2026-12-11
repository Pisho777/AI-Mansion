; AI MANSION — custom NSIS hooks
; Make sure no Godot client is left running when installing, updating or uninstalling.
!macro customInit
  nsExec::Exec 'taskkill /IM "ai-mansion-godot.exe" /T /F'
!macroend

!macro customUnInit
  nsExec::Exec 'taskkill /IM "ai-mansion-godot.exe" /T /F'
!macroend

!macro customUnInstall
  ; User data (%APPDATA%\ai-mansion) is intentionally preserved.
  DetailPrint "Seus dados em %APPDATA%\ai-mansion foram preservados."
!macroend
