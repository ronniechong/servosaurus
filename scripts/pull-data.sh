#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
git fetch origin +data:refs/remotes/origin/data
if [ -d web/public/data/.git ] || [ -f web/public/data/.git ]; then
  git -C web/public/data reset --hard refs/remotes/origin/data
else
  rm -rf web/public/data
  git worktree add --detach web/public/data refs/remotes/origin/data
fi
printf 'Data branch available at web/public/data\n'
