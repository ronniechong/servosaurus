---
name: Agent task
about: Small, independently buildable task dispatched to an agent executor
title: ""
labels: "state:ready-for-agent"
---

## Task

<!-- One paragraph: what to build or change, and why. -->

## Lane (files owned)

<!-- The ONLY paths this task may touch. Parallel agents rely on disjoint lanes.
     If overlap with another issue emerges, stop and flag instead of editing. -->
- `path/` —

## Depends on

<!-- Issue numbers that must be state:done before this is dispatchable, or "none". -->
- none

## Acceptance

<!-- Verifiable conditions. These become the PR checklist. -->
- [ ]

## Verification

<!-- How a reviewer confirms acceptance: command, test run, or manual check. -->

## Notes for the agent

- Work on a `but` branch named `m<N>-<slug>`; commit only your own changes
  (see AGENTS.md → Version control).
- Claim the issue before starting (comment + swap label to `state:in-progress`).
- When finished: open a PR and swap label to `state:in-review`. Done = verified + merged.
