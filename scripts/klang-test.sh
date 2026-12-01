#!/usr/bin/env bash
# Compile-and-run every KLang example in the pure-hm dialect.
#
# Usage:  ./scripts/klang-test.sh [example-dir]
#
# Exits non-zero if any example fails to compile or run.

set -uo pipefail

DIALECT="${KLANG_DIALECT:-pure-hm}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="${1:-$HERE/examples/klang}"

if ! command -v klangb >/dev/null 2>&1; then
    echo "error: 'klangb' not found on PATH" >&2
    exit 127
fi

# Files that read stdin; supply a deterministic line.
declare -A STDIN=(
    [echo.kl]=$'typed input\n'
    [echo]=$'typed input\n'
)

failures=0
count=0

# Run from a scratch dir so relative-path IO examples don't litter the repo.
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
cd "$scratch" || exit 1

shopt -s nullglob
for file in "$DIR"/*.kl; do
    name="$(basename "$file")"
    count=$((count + 1))
    input="${STDIN[$name]-}"
    printf '%-18s ' "$name"

    if output="$(printf '%s' "$input" | klangb --dialect "$DIALECT" --run "$file" 2>&1)"; then
        echo "ok"
        if [[ -n "${KLANG_VERBOSE:-}" ]]; then
            printf '%s\n' "$output" | sed 's/^/    /'
        fi
    else
        echo "FAIL"
        printf '%s\n' "$output" | sed 's/^/    /'
        failures=$((failures + 1))
    fi
done
shopt -u nullglob

echo "-------------------------------------"
echo "$((count - failures))/$count examples passed (dialect: $DIALECT)"
[[ $failures -eq 0 ]]
