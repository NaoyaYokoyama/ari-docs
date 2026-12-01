;; ari-works のインストーラーの追加処理（tauri.conf.json の bundle.windows.nsis.installerHooks）
;; 使い方（個人用 / 共有サーバーに接続）を選ぶページを出し、インストール後に exe のフォルダの config.toml を書く。
;; 共有サーバーを選んだときは、次へ進む前に接続できるかを確かめる（AriCheckServer）
;; - Tauri のテンプレートはこのファイルをページの定義より前に読み込むため、このページは最初に出る
;; - config.toml が既にある（上書きインストール）・サイレントインストールのときはページを出さない
;; - 情報システムの担当者が全員の PC に一度に入れるときは、コマンドで使い方を渡せる（docs の OP0002）:
;;     /S /SERVER=http://ari-server:8080   共有サーバーに接続する（接続は確かめない）
;;     /S /MODE=local                      個人用
;;   どちらも無いサイレントインストール（アプリの更新もこれ）は config.toml を書かない（アプリの初回起動の画面で選ぶ）。
;;   画面を出すインストールで /SERVER を渡すと、その URL を入れた状態でページを出す
;; - config.toml は Rust の toml で読むため UTF-8 で読める ASCII だけを書く（形式は src/lib.rs の DesktopConfig）

!include nsDialogs.nsh
!include LogicLib.nsh
!include FileFunc.nsh

Var AriMode
Var AriServerUrl
Var AriRadioLocal
Var AriRadioServer
Var AriUrlText
Var AriError
Var AriOptServer
Var AriOptMode

Page custom AriModePageCreate AriModePageLeave

Function AriModePageCreate
  StrCpy $AriMode ""
  ${If} ${Silent}
  ${OrIf} ${FileExists} "$INSTDIR\config.toml"
  ; MIGRATION-0.6.0: 前の名前（ari-docs）のアプリを使っていれば聞かない（アプリが起動したときに前の設定を移す）。v0.6.0 の正式版で消す
  ${OrIf} ${FileExists} "$INSTDIR\..\ari-docs\config.toml"
    Abort
  ${EndIf}

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 24u "ari-works の使い方を選んでください。あとからアプリの設定画面でも変えられます。"
  Pop $0

  ${NSD_CreateRadioButton} 0 30u 100% 12u "個人用（この PC だけで使う。ログインは不要）"
  Pop $AriRadioLocal
  ${NSD_CreateLabel} 12u 43u 95% 12u "ファイル・Note・Wiki はインストール先のフォルダに保存します。"
  Pop $0

  ${NSD_CreateRadioButton} 0 62u 100% 12u "共有サーバーに接続する（ユーザー ID とパスワードでログイン）"
  Pop $AriRadioServer
  ${NSD_CreateLabel} 12u 77u 95% 12u "サーバーの URL（例: http://ari-server:8080）"
  Pop $0
  ${NSD_CreateText} 12u 90u 80% 12u "http://"
  Pop $AriUrlText

  Call AriReadOptions
  ${If} $AriOptServer != ""
    ${NSD_SetText} $AriUrlText $AriOptServer
    ${NSD_Check} $AriRadioServer
  ${Else}
    ${NSD_Check} $AriRadioLocal
  ${EndIf}
  nsDialogs::Show
FunctionEnd

;; コマンドの /SERVER= と /MODE= を読む（無ければ空）
Function AriReadOptions
  Push $0
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/SERVER=" $AriOptServer
  ${If} ${Errors}
    StrCpy $AriOptServer ""
  ${EndIf}
  ClearErrors
  ${GetOptions} $0 "/MODE=" $AriOptMode
  ${If} ${Errors}
    StrCpy $AriOptMode ""
  ${EndIf}
  ClearErrors
  Pop $0
FunctionEnd

;; $AriServerUrl を確かめて終わりの / を除く。だめなら $AriError に理由（よければ空）
Function AriCheckUrl
  Push $1
  Push $2
  Push $3
  Push $4
  StrCpy $AriError ""
  StrCpy $1 $AriServerUrl 7
  StrCpy $2 $AriServerUrl 8
  ${If} $1 != "http://"
  ${AndIf} $2 != "https://"
    StrCpy $AriError "サーバーの URL は http:// か https:// で始めてください。"
    Goto ari_check_url_done
  ${EndIf}
  ; 終わりの / を除く（アプリの設定画面と同じ形で保存する）
  ${Do}
    StrCpy $1 $AriServerUrl 1 -1
    ${If} $1 != "/"
      ${ExitDo}
    ${EndIf}
    StrCpy $AriServerUrl $AriServerUrl -1
  ${Loop}
  ${If} $AriServerUrl == "http:"
  ${OrIf} $AriServerUrl == "https:"
    StrCpy $AriError "サーバーの URL を入力してください。"
    Goto ari_check_url_done
  ${EndIf}
  ; config.toml の文字列を壊す文字（引用符・円記号）と空白は受けない
  StrLen $3 $AriServerUrl
  StrCpy $4 0
  ${DoWhile} $4 < $3
    StrCpy $1 $AriServerUrl 1 $4
    ${If} $1 == '"'
    ${OrIf} $1 == "\"
    ${OrIf} $1 == " "
      StrCpy $AriError "サーバーの URL に使えない文字（空白・引用符・円記号）があります。"
      ${ExitDo}
    ${EndIf}
    IntOp $4 $4 + 1
  ${Loop}
  ari_check_url_done:
  Pop $4
  Pop $3
  Pop $2
  Pop $1
FunctionEnd

Function AriModePageLeave
  ${NSD_GetState} $AriRadioServer $0
  ${If} $0 == ${BST_CHECKED}
    ${NSD_GetText} $AriUrlText $AriServerUrl
    Call AriCheckUrl
    ${If} $AriError != ""
      MessageBox MB_ICONEXCLAMATION $AriError
      Abort
    ${EndIf}
    Call AriCheckServer
    StrCpy $AriMode "server"
  ${Else}
    StrCpy $AriMode "local"
  ${EndIf}
FunctionEnd

;; 共有サーバーに接続できるかを確かめる（FN0002-BR18）。<URL>/api/server-info が ari-works の共有モードと答えれば OK。
;; MIGRATION-0.6.0: 名前を変える前の版（ari-docs）のサーバーも受ける。v0.6.0 の正式版で消す
;; Windows に入っている PowerShell で問い合わせる（インストーラーに部品を足さないため）。
;; URL は環境変数で渡す（入力した文字をコマンドに埋め込まないため）。確かめられなければ、進むか（あとで設定画面で直せる）を聞く
Function AriCheckServer
  System::Call 'Kernel32::SetEnvironmentVariable(t "ARI_SERVER_URL", t "$AriServerUrl")'
  ; NSIS の文字列は ` で囲む（中で " と ' を使うため）。$$ は PowerShell の $
  nsExec::ExecToStack `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $$r = Invoke-RestMethod -Uri ($$env:ARI_SERVER_URL + '/api/server-info') -TimeoutSec 5 -UseBasicParsing; if ($$r.app -ne 'ari-works' -and $$r.app -ne 'ari-docs') { exit 2 }; if ($$r.mode -ne 'shared') { exit 3 }; exit 0 } catch { exit 1 }"`
  Pop $0
  Pop $1
  ${If} $0 == 0
    Return
  ${ElseIf} $0 == 2
    StrCpy $2 "この URL は ari-works のサーバーではありません。"
  ${ElseIf} $0 == 3
    StrCpy $2 "このサーバーは共有モードで動いていません。"
  ${ElseIf} $0 == 1
    StrCpy $2 "サーバーに接続できません。URL と、サーバーが動いているか（HTTPS なら証明書）を確認してください。"
  ${Else}
    StrCpy $2 "接続を確かめられませんでした（PowerShell を使えません）。"
  ${EndIf}
  MessageBox MB_YESNO|MB_ICONEXCLAMATION "$2$\r$\n$\r$\nこのまま進めますか？（サーバーの用意がまだのときなど。あとからアプリの設定画面で変えられます）$\r$\n「いいえ」で URL を直せます。" IDYES ari_check_continue
  Abort
  ari_check_continue:
FunctionEnd

!macro NSIS_HOOK_POSTINSTALL
  ; 画面を出さないインストールは、コマンドで渡した使い方を使う（だめな URL なら書かず、初回起動の画面で選ぶ）
  ${If} $AriMode == ""
  ${AndIf} ${Silent}
    Call AriReadOptions
    ${If} $AriOptServer != ""
      StrCpy $AriServerUrl $AriOptServer
      Call AriCheckUrl
      ${If} $AriError == ""
        StrCpy $AriMode "server"
      ${EndIf}
    ${ElseIf} $AriOptMode == "local"
      StrCpy $AriMode "local"
    ${EndIf}
  ${EndIf}
  ${If} $AriMode != ""
  ${AndIfNot} ${FileExists} "$INSTDIR\config.toml"
    FileOpen $0 "$INSTDIR\config.toml" w
    FileWrite $0 'mode = "$AriMode"$\r$\n'
    FileWrite $0 'workspace = "."$\r$\n'
    ${If} $AriMode == "server"
      FileWrite $0 'server_url = "$AriServerUrl"$\r$\n'
    ${EndIf}
    FileClose $0
  ${EndIf}
  ; MIGRATION-0.6.0: 前の名前（ari-docs）のアプリから更新で入れると、Tauri のテンプレートは更新（/UPDATE）では
  ; ショートカットを作らないため、ari-works のショートカットが無く、前の名前のショートカットが前のアプリを開き続ける（2026-12-01）。
  ; 前の名前のショートカットがあれば、同じ場所に ari-works のものを作って置き換える。v0.6.0 の正式版で消す
  ${If} ${FileExists} "$SMPROGRAMS\ari-docs.lnk"
    CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Delete "$SMPROGRAMS\ari-docs.lnk"
  ${EndIf}
  ${If} ${FileExists} "$DESKTOP\ari-docs.lnk"
    CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Delete "$DESKTOP\ari-docs.lnk"
  ${EndIf}
  ; アイコンを変えた版に上げても、タスクバー・スタートメニューは Windows が覚えている古い絵を出し続けるため、
  ; 読み直しを頼む（SHCNE_ASSOCCHANGED と ie4uinit。できなくてもインストールは続ける）
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  nsExec::Exec 'ie4uinit.exe -show'
  Pop $0
!macroend
