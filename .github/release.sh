#!/usr/bin/env bash
# The steps of .github/workflows/release.yml: check, sign <unsigned apk>, publish
set -euo pipefail
cd "$(dirname "$0")/.."

# The certificate of the key that signs Spinyl since 0.1. An APK with any other doesn't install over it.
CERT=c3114ee8be89f8dec276f66fdae0d83deb3dfab24731f43a88499bbdc5521651
APP=dev.spinyl.mobile

fail() { echo "::error::$*"; exit 1; }
tool() { echo "$ANDROID_HOME/build-tools/36.0.0/$1"; }
version=$(sed -n 's/^ *versionName = "\(.*\)"$/\1/p' app/build.gradle.kts)
[[ $version =~ ^[0-9]+(\.[0-9]+)+$ ]] || fail "Can't read versionName in app/build.gradle.kts."
notes=releases/$version.md
apk=spinyl-$version.apk

check() {
  [[ ${GITHUB_REF:-} == refs/heads/main ]] || fail "Releases are made from main. Choose main under \"Use workflow from\"."
  [[ $TRY == true ]] && return
  [[ -s $notes ]] || fail "$notes is missing. Write what is new in $version there, and check that the version was raised in app/build.gradle.kts."
  local tags; tags=$(git ls-remote --tags "https://github.com/$GITHUB_REPOSITORY" "refs/tags/v$version")
  [[ -z $tags ]] || fail "$version is released already. Raise versionCode and versionName in app/build.gradle.kts first."
}

sign() {
  [[ -n ${SIGNING_KEY:-} && -n ${SIGNING_PASSWORD:-} ]] || fail "SIGNING_KEY or SIGNING_PASSWORD is missing in the \"release\" environment. See releases/README.md."
  umask 077
  dir=$(mktemp -d); trap 'rm -rf "$dir"' EXIT
  tr -d '[:space:]' <<<"$SIGNING_KEY" | base64 -d >"$dir/key" 2>/dev/null || fail "SIGNING_KEY isn't the key file in base64. See releases/README.md."
  # A line break is easily copied along with the password
  tr -d '\r\n' <<<"$SIGNING_PASSWORD" >"$dir/password"
  "$(tool zipalign)" -c -P 16 4 "$1" || fail "The APK isn't aligned."
  "$(tool apksigner)" sign --ks "$dir/key" --ks-key-alias spinyl --ks-pass "file:$dir/password" \
    --v4-signing-enabled false --out "$apk" "$1" >"$dir/log" 2>&1 || {
      # Only the kind of problem: the log is public
      grep -qi 'password' "$dir/log" && fail "The key didn't open. SIGNING_PASSWORD is probably wrong."
      fail "Signing failed. SIGNING_KEY is probably not the whole key file."; }
  chmod 644 "$apk"
}

code() { "$(tool aapt2)" dump badging "$1" | sed -n "s/^package: name='$APP' versionCode='\([0-9]*\)' versionName='$2'.*/\1/p"; }

publish() {
  local certs new old last sum
  certs=$("$(tool apksigner)" verify --print-certs "$apk" | sed -n 's/^.*certificate SHA-256 digest: //p')
  [[ $certs == "$CERT" ]] || fail "This is not the key that signed the earlier versions, so the app wouldn't install over them. Nothing was published."
  new=$(code "$apk" "$version")
  [[ -n $new ]] || fail "The APK isn't $APP $version."
  "$(tool aapt2)" dump badging "$apk" | grep '^application-debuggable' >/dev/null && fail "The APK is debuggable."
  sum=$(sha256sum "$apk" | cut -d' ' -f1)
  echo "$apk is signed with the right key. versionCode $new, SHA-256 $sum"
  if [[ $TRY == true ]]; then
    echo "**It works.** Spinyl $version was built and signed with the right key. Nothing was published." >>"$GITHUB_STEP_SUMMARY"
    return
  fi

  # Android refuses an update whose versionCode isn't higher
  last=$(mktemp -d)
  gh release download --repo "$GITHUB_REPOSITORY" --pattern 'spinyl-*.apk' --dir "$last" || fail "Couldn't download the last release to compare with."
  old=$(code "$(ls "$last"/*.apk)" '[^'"'"']*')
  [[ -n $old ]] || fail "Can't read the version of the last release."
  (( new > old )) || fail "versionCode is $new, but the last release has $old. Raise it in app/build.gradle.kts."

  { cat "$notes"; cat <<EOF

**Install**

1. Download \`$apk\` below, on your phone.
2. Open it, and let Android install apps from your browser or file app if it asks.

It installs over earlier versions and keeps your settings and saved records. You need Android 12 or later and the Spotify app.

SHA-256 of \`$apk\`: \`$sum\`
EOF
  } >"$last/notes.md"
  gh release create "v$version" "$apk" --repo "$GITHUB_REPOSITORY" --target "$GITHUB_SHA" --title "Spinyl $version" --notes-file "$last/notes.md"
  echo "**Spinyl $version is out:** $GITHUB_SERVER_URL/$GITHUB_REPOSITORY/releases/tag/v$version" >>"$GITHUB_STEP_SUMMARY"
}

"$@"
