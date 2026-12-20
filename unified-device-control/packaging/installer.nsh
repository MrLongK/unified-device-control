; KM Hub NSIS customization (electron-builder nsis.include).
; Purpose: when the user enabled "start on boot" (autoStart), Electron's
; app.setLoginItemSettings() writes a per-user Run value named
; "electron.app.<app name>" pointing at the installed exe with --hidden.
; The stock electron-builder uninstaller does not remove that value, so the
; uninstaller would leave a stale startup entry. Remove only that one value
; on uninstall; all other Run entries are left untouched.
; Observed value name on the installed build (HEAD f4a438e, app name "KM Hub"):
;   electron.app.KM Hub = "C:\Users\<user>\AppData\Local\Programs\KM Hub\KM Hub.exe" --hidden

!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.KM Hub"
!macroend
