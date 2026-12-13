#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
git_common_dir=$(git rev-parse --git-common-dir)
if [[ "$git_common_dir" != /* ]]; then
  git_common_dir="$PWD/$git_common_dir"
fi
marker="$git_common_dir/servosaurus-data-worktree-owned"

git fetch origin +data:refs/remotes/origin/data
if [ -d web/public/data/.git ] || [ -f web/public/data/.git ]; then
  if [ ! -f "$marker" ]; then
    printf '%s\n' 'web/public/data already exists but was not created by this script; move it aside first.' >&2
    exit 1
  fi
  if ! git -C web/public/data diff --quiet ||
    ! git -C web/public/data diff --cached --quiet ||
    [ -n "$(git -C web/public/data ls-files --others --exclude-standard)" ]; then
    printf '%s\n' 'web/public/data has local changes; move them aside before refreshing data.' >&2
    exit 1
  fi
  git -C web/public/data reset --hard refs/remotes/origin/data
else
  if { [ -e web/public/data ] || [ -L web/public/data ]; } && [ ! -d web/public/data ]; then
    printf '%s\n' 'web/public/data already exists and is not a git worktree; move it aside first.' >&2
    exit 1
  fi
  if [ -d web/public/data ] && [ -n "$(find web/public/data -mindepth 1 -print -quit 2>/dev/null)" ]; then
    printf '%s\n' 'web/public/data already exists and is not a git worktree; move it aside first.' >&2
    exit 1
  fi
  rm -rf web/public/data
  git worktree add --detach web/public/data refs/remotes/origin/data
  touch "$marker"
fi
printf 'Data branch available at web/public/data\n'
