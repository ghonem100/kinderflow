#!/usr/bin/env bash
# Proves the two security gates are live — KF-S0-CI-004 acceptance criteria.
#
#   1. A planted dummy secret fails the gitleaks scan.
#   2. A dependency with a known high advisory fails `pnpm audit --audit-level high`.
#
# A scanner that silently stopped detecting anything would still be green on a
# clean repository, so CI runs this before trusting a green scan. Both fixtures
# are built at run time in a scratch directory: committing a real-looking
# secret would make the repository's own full-history scan fail, and a
# vulnerable lockfile would make the audit job fail.
#
# Usage: tooling/security/self-test.sh
# Needs: git, pnpm, and docker (gitleaks runs from the image pinned below).
set -euo pipefail

GITLEAKS_IMAGE="${GITLEAKS_IMAGE:?set GITLEAKS_IMAGE to the pinned gitleaks image}"

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

fail() { echo "SELF-TEST FAILED: $*" >&2; exit 1; }

# --- 1. gitleaks catches a planted secret ---------------------------------
leak_repo="$scratch/leak"
mkdir -p "$leak_repo"
git -C "$leak_repo" init -q
# A GitHub personal-access-token shape with a random body, assembled here so
# no literal token ever exists in this repository.
token="ghp_$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 36 || true)"
printf 'GITHUB_TOKEN="%s"\n' "$token" >"$leak_repo/config.env"
git -C "$leak_repo" add config.env
git -C "$leak_repo" -c user.name=self-test -c user.email=self-test@example.invalid commit -qm 'plant a dummy secret'

set +e
docker run --rm --user "$(id -u):$(id -g)" -v "$leak_repo:/repo" "$GITLEAKS_IMAGE" \
  git --redact --no-banner --exit-code 42 /repo
status=$?
set -e
# A distinct exit code separates "leak found" from "gitleaks itself errored",
# which would otherwise also be non-zero and pass this check for the wrong reason.
[ "$status" -eq 42 ] || fail "gitleaks exited $status on a planted secret (expected 42, leaks found)"
echo "ok - gitleaks fails on a planted secret"

# --- 2. pnpm audit catches a known high advisory --------------------------
audit_dir="$scratch/audit"
mkdir -p "$audit_dir"
# minimist 1.2.5 carries GHSA-xvch-5gv4-984h (prototype pollution, critical).
cat >"$audit_dir/package.json" <<'JSON'
{ "name": "kf-audit-self-test", "private": true, "packageManager": "pnpm@9.15.9", "dependencies": { "minimist": "1.2.5" } }
JSON
(cd "$audit_dir" && pnpm install --lockfile-only --ignore-workspace --silent >/dev/null)

set +e
report="$(cd "$audit_dir" && pnpm audit --audit-level high --ignore-workspace 2>&1)"
status=$?
set -e
[ "$status" -ne 0 ] || fail "pnpm audit passed a lockfile with a known critical advisory"
# A registry outage is also non-zero; require the advisory itself in the report.
grep -q 'minimist' <<<"$report" || fail "pnpm audit failed without reporting minimist:
$report"
echo "ok - pnpm audit fails on a known high advisory"
