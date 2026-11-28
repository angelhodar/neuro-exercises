#!/bin/sh
set -eu

export PNPM_HOME="$PWD/.pnpm"
export PNPM_NO_MODIFY_PATH=1
export PATH="$PNPM_HOME/bin:$PATH"
PNPM_VERSION=$(node -p 'require("./package.json").packageManager.split("@")[1].split("+")[0]')
export PNPM_VERSION

installer=$(mktemp)
trap 'rm -f "$installer"' EXIT
curl -fsSL https://get.pnpm.io/install.sh -o "$installer" ||
  curl -fsSL https://github.com/pnpm/get.pnpm.io/releases/latest/download/install.sh -o "$installer"
sh "$installer"

"$PNPM_HOME/bin/pnpm" install --frozen-lockfile
