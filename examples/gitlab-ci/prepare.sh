#!/usr/bin/env bash
set -euo pipefail

example=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
library=$(cd -- "$example/../.." && pwd)
pack_dir=$(mktemp -d)
trap 'rm -rf -- "$pack_dir"' EXIT

if (( $# > 1 )); then
  echo "Usage: bash $0 [new-project-directory]" >&2
  exit 2
fi

pnpm --dir "$library" pack --pack-destination "$pack_dir" >&2
tarballs=("$pack_dir"/env-as-code-*.tgz)

if (( $# == 1 )); then
  mkdir -- "$1"
  project=$(cd -- "$1" && pwd)
else
  project=$(mktemp -d "${TMPDIR:-/tmp}/env-as-code-gitlab.XXXXXX")
fi

mkdir -- "$project/vendor"
cp -- "${tarballs[0]}" "$project/vendor/env-as-code.tgz"
cp -- "$example"/{.gitignore,.gitlab-ci.yml,.gitlab-ci-local-variables.yml,package.json,env.mts,verify.mjs,README.md} "$project/"

git -C "$project" init --quiet --initial-branch=main
git -C "$project" add --force -- .gitignore .gitlab-ci.yml .gitlab-ci-local-variables.yml \
  package.json env.mts verify.mjs README.md vendor/env-as-code.tgz
git -C "$project" -c user.name='env-as-code demo' -c user.email='demo@example.test' \
  -c core.hooksPath=/dev/null -c commit.gpgSign=false commit --quiet -m 'Create env-as-code GitLab CI demo'

printf '%s\n' "$project"
