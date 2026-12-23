#!/usr/bin/env bash
# Run in an interactive terminal. Passwords are read directly by keytool and apksigner.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -t 0 || ! -t 1 ]]; then
  echo "Run this command in an interactive terminal." >&2
  exit 1
fi
umask 077
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-"$HOME/Library/Android/sdk"}}
tools="$sdk/build-tools/36.0.0"
keystore="$PWD/.signing/hazrikhata-release.p12"
unsigned="$PWD/android/app/build/outputs/apk/release/app-release-unsigned.apk"
output="$PWD/release/HazriKhata-release.apk"
keytool=${JAVA_HOME:+$JAVA_HOME/bin/}keytool
[[ -f "$unsigned" ]] || { echo "Build the unsigned release first." >&2; exit 1; }
[[ -x "$tools/zipalign" && -x "$tools/apksigner" ]] || { echo "Android build tools 36.0.0 are required." >&2; exit 1; }
[[ ! -e "$output" ]] || { echo "Output already exists. Move it before signing again." >&2; exit 1; }
mkdir -p .signing release
temporary_dir=$(mktemp -d)
finish() {
  result=$?
  rm -rf "$temporary_dir"
  if [[ $result -eq 0 ]]; then
    echo "Signed and verified: $output"
  else
    echo "Signing failed. Check the terminal output and retry." >&2
  fi
  exit "$result"
}
trap finish EXIT
if [[ ! -f "$keystore" ]]; then
  echo "Creating the release keystore at $keystore"
  "$keytool" -genkeypair -storetype PKCS12 -keystore "$keystore" \
    -alias hazrikhata-release -keyalg RSA -keysize 3072 -validity 10000 \
    -dname "CN=HazriKhata"
fi
"$tools/zipalign" -P 16 -f 4 "$unsigned" "$temporary_dir/aligned.apk"
echo "Enter the keystore password when apksigner prompts."
"$tools/apksigner" sign --ks "$keystore" --ks-key-alias hazrikhata-release \
  --out "$temporary_dir/signed.apk" "$temporary_dir/aligned.apk"
"$tools/apksigner" verify --verbose "$temporary_dir/signed.apk"
"$tools/zipalign" -c -P 16 4 "$temporary_dir/signed.apk"
mv "$temporary_dir/signed.apk" "$output"
