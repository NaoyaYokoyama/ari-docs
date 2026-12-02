# ari-works の開発の道具を Windows の PC に入れる（2026-12-02）。
# Windows でだけ起きる不具合（タブの付け替え・開いているファイル・インストーラーなど）を、その PC の Claude Code で
# 組み立てて確かめるため。GitHub Actions（.github/workflows/build.yml）と同じ版にそろえる。
#
# 使い方（PowerShell を「管理者として実行」しなくてよい）:
#   1. この台本を PC に置く（またはリポジトリを取ったあとならそのまま）
#   2. PowerShell で:  powershell -ExecutionPolicy Bypass -File .\setup-windows-dev.ps1
#   3. 途中で Visual Studio の道具のインストーラーが開いたら、終わるまで待つ（数 GB。30 分ほど）
#   4. 終わったら PowerShell を開き直し、表示された「次にすること」をする
#
# 署名の鍵（~/.tauri）はこの PC に置かない（配布物を作るのは Actions だけ）。

$ErrorActionPreference = "Stop"

# Actions と同じ版（build.yml）
$RustVersion = "1.96.1"
$TauriCliVersion = "2.11.4"

function Step($message) {
  Write-Host ""
  Write-Host "=== $message ===" -ForegroundColor Cyan
}

function Install-Winget($id, $extra = @()) {
  # Windows PowerShell 5.1 は、止める設定のときに外のコマンドのエラー出力で止まるので、ここだけ続ける
  $installed = & {
    $ErrorActionPreference = "Continue"
    winget list --id $id --exact --accept-source-agreements 2>$null | Select-String $id
  }
  if ($installed) {
    Write-Host "$id は入っています"
    return
  }
  winget install --id $id --exact --accept-source-agreements --accept-package-agreements @extra
  if ($LASTEXITCODE -ne 0) {
    throw "$id を入れられませんでした（終わりの値 $LASTEXITCODE）"
  }
}

# 入れたばかりの道具を、この PowerShell でも使えるようにする
function Update-PathFromSystem {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
    [Environment]::GetEnvironmentVariable("Path", "User")
}

if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
  throw "winget がありません。Microsoft Store で「アプリ インストーラー」を入れてから、もう一度実行してください"
}

Step "Git・GitHub CLI・Node.js（LTS）"
Install-Winget "Git.Git"
Install-Winget "GitHub.cli"
Install-Winget "OpenJS.NodeJS.LTS"

Step "C++ の道具（Visual Studio Build Tools。Rust と Tauri が使う）"
Install-Winget "Microsoft.VisualStudio.2022.BuildTools" @(
  "--override",
  "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
)

Step "Rust（rustup）"
Install-Winget "Rustlang.Rustup"
Update-PathFromSystem
rustup default $RustVersion
if ($LASTEXITCODE -ne 0) { throw "Rust $RustVersion を選べませんでした" }

Step "Tauri の道具（cargo tauri。数分かかる）"
$tauri = & {
  $ErrorActionPreference = "Continue"
  cargo tauri --version 2>$null
}
if ($tauri -match [regex]::Escape($TauriCliVersion)) {
  Write-Host "tauri-cli $TauriCliVersion は入っています"
} else {
  cargo install tauri-cli --version "=$TauriCliVersion" --locked
  if ($LASTEXITCODE -ne 0) { throw "tauri-cli を入れられませんでした" }
}

Step "Claude Code"
Update-PathFromSystem
if (Get-Command claude -ErrorAction SilentlyContinue) {
  Write-Host "Claude Code は入っています"
} else {
  npm install -g @anthropic-ai/claude-code
  if ($LASTEXITCODE -ne 0) { throw "Claude Code を入れられませんでした" }
}

Step "入れた道具の版"
git --version
gh --version | Select-Object -First 1
node --version
rustc --version
cargo tauri --version

Write-Host ""
Write-Host "=== 次にすること（PowerShell を開き直してから） ===" -ForegroundColor Green
Write-Host "1. GitHub にログイン:            gh auth login   （質問は Enter で進め、ブラウザでログイン）"
Write-Host "2. ソースを取る:                 gh repo clone NaoyaYokoyama/ari-works; cd ari-works"
Write-Host "3. 画面の部品を入れる:           cd front; npm ci; cd .."
Write-Host "4. Claude を起動して確かめる:   claude   （同じアカウントでログイン）"
Write-Host "5. ほかの PC の Claude とつなぐ: Claude の中で /remote-control"
