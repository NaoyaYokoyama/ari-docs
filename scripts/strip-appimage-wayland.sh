#!/usr/bin/env bash
# AppImage から同梱の libwayland-* を抜いて作り直す（OP0002）。
# ビルドした Ubuntu の libwayland が入っていると、Fedora などの新しい Wayland の PC で
# 「EGL_BAD_PARAMETER」で起動できない。抜けば、どの PC でもその PC の libwayland を使う（Wayland の PC には必ずある）。
# 使い方: strip-appimage-wayland.sh <AppImage の絶対パス>（squashfs-tools の mksquashfs が要る）
set -euo pipefail

appimage="$(realpath "$1")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# 先頭の起動用の部分（runtime）はそのまま使い、後ろの中身（squashfs）だけ作り直す
offset="$("$appimage" --appimage-offset)"
head -c "$offset" "$appimage" > "$work/runtime"
(cd "$work" && "$appimage" --appimage-extract > /dev/null)

removed=$(find "$work/squashfs-root/usr/lib" -maxdepth 1 -name 'libwayland-*' -print -delete | wc -l)
if [ "$removed" -eq 0 ]; then
  echo "libwayland-* は入っていませんでした（作り直さない）"
  exit 0
fi

mksquashfs "$work/squashfs-root" "$work/files.squashfs" -root-owned -noappend -comp zstd -b 131072 -quiet
cat "$work/runtime" "$work/files.squashfs" > "$appimage.new"
chmod 755 "$appimage.new"
mv "$appimage.new" "$appimage"
echo "libwayland-* を ${removed} 個抜いて作り直しました"
