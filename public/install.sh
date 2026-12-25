#!/bin/sh
set -eu

die() {
  printf 'uilab-install: %s\n' "$*" >&2
  exit 1
}

base_url=${UI_LAB_CLI_BASE_URL:-https://github.com/Utkarshchaudhary009/ui-lab/releases/latest/download}
if [ -n "${UI_LAB_INSTALL_DIR:-}" ]; then
  install_dir=$UI_LAB_INSTALL_DIR
else
  [ -n "${HOME:-}" ] || die "HOME is not set; set UI_LAB_INSTALL_DIR to choose an install directory"
  install_dir="$HOME/.local/bin"
fi

os=$(uname -s) || die "could not detect operating system"
arch=$(uname -m) || die "could not detect CPU architecture"
case "$os:$arch" in
  Linux:x86_64|Linux:amd64) asset=uilab-linux-x64 ;;
  Linux:aarch64|Linux:arm64) asset=uilab-linux-arm64 ;;
  Darwin:arm64) asset=uilab-macos-arm64 ;;
  *) die "no prebuilt uilab for $os $arch (supported: Linux x64/arm64, macOS arm64)" ;;
esac

command -v curl >/dev/null 2>&1 || die "curl is required"
if command -v sha256sum >/dev/null 2>&1; then
  sha256_cmd=sha256sum
elif command -v shasum >/dev/null 2>&1; then
  sha256_cmd=shasum
else
  die "sha256sum or shasum is required"
fi

mkdir -p "$install_dir" || die "could not create $install_dir"
tmpdir=$(mktemp -d "$install_dir/.uilab-install.XXXXXX") || die "could not create a temporary directory in $install_dir"
tmp="$tmpdir/$asset"
sums="$tmpdir/$asset.sha256"
cleanup() {
  rm -rf "$tmpdir"
}
trap cleanup EXIT HUP INT TERM

root=${base_url%/}
if ! curl -fsSL --retry 3 --retry-delay 2 -o "$tmp" "$root/$asset"; then
  die "could not download $root/$asset"
fi
if ! curl -fsSL --retry 3 --retry-delay 2 -o "$sums" "$root/$asset.sha256"; then
  die "could not download $root/$asset.sha256"
fi

expected=$(awk 'NF { print tolower($1); exit }' "$sums")
[ "${#expected}" -eq 64 ] || die "release checksum file is malformed"
case "$expected" in
  *[!0-9a-f]*) die "release checksum file is malformed" ;;
esac
if [ "$sha256_cmd" = sha256sum ]; then
  actual=$(sha256sum "$tmp" | awk '{ print tolower($1) }')
else
  actual=$(shasum -a 256 "$tmp" | awk '{ print tolower($1) }')
fi
[ "$actual" = "$expected" ] || die "downloaded binary failed SHA-256 verification"

chmod 755 "$tmp" || die "could not mark uilab executable"
"$tmp" version >/dev/null 2>&1 || die "downloaded uilab failed to run"
mv -f "$tmp" "$install_dir/uilab" || die "could not install to $install_dir/uilab"

printf 'Installed %s to %s\n' "$("$install_dir/uilab" version)" "$install_dir/uilab"
case ":${PATH:-}:" in
  *":$install_dir:"*) ;;
  *) printf 'Add it to PATH: export PATH="%s:$PATH"\n' "$install_dir" ;;
esac
