---
name: vic-jam-loop
description: Coordinate authorized Vic Jam issue implementation, review, verification, merging and continuing product checks. Use for the ongoing delivery loop, not a planning-only request.
---

# Deliver Vic Jam

## Decide what is ready

1. Read [Product feedback](../../../docs/feedback.md), [Human Requests](../../../docs/human-requests.md), [plan](../../../docs/designs/visual-rfc.md), [FigJam evidence](../../../docs/learning/figjam/README.md) and AGENTS.md. Check the current chat for scope changes. Respect the active authorization for publishing, merging and cloud changes.
2. Verify the remote is victoryforphil/vic-jam. Fetch main, open and closed issues and active PRs. Compare each issue's Dependencies section with GitHub's native blocked-by list. Use issue numbers in text and database IDs when adding relationships. Check the whole graph for cycles, unknown targets, closed-but-incomplete prerequisites and duplicate work. Re-read after every change. Report any missing API support and retain accurate text dependencies.
3. Follow the [ORCA delivery process](../../../docs/delivery.md). Dispatch only independent, open, unclaimed issues with satisfied prerequisites. Read each issue's full live acceptance criteria. Prioritize a usable shared design workflow. Route simple work to Pi + Sol, medium work to Pi + Astra medium, and harder work to OMP + Astra medium. Use one issue per worktree from current main through draft PR. Keep concurrency within the lead's review capacity.

Use ORCA directly, never new Codex chats or subagents. [Locate live peers](../../../docs/delivery.md#locate-live-peers) before messaging. Hand existing work to its current owner rather than dispatching a duplicate. Use one supervised worker or the [direct launch](../../../docs/delivery.md#direct-launch), not both. Reuse the issue's title, branch and session. Verify the [docked layout](../../../docs/delivery.md#dock-the-workspace) without touching main. Keep [workspace status](../../../docs/delivery.md#workspace-status) accurate while awaiting review, blocked or reserved.

## Implement and coordinate

[Reuse the idle task console](../../../docs/delivery.md#reuse-and-close-task-shells). Avoid extra panes. Never type into busy, agent or user terminals. Preserve results, shared servers and user sessions. Keep the implementer and one Claude Code Opus 5.6 high partner available through merge; the lead handles teardown.

Leave Claude idle and unprompted unless a concrete design/UX question or visual review warrants one [focused request](../../../docs/delivery.md#design-pass). Concise mockups and key presentational JSX/CSS or interaction snippets are welcome. Preserve every resulting visual artifact and send the lead a concise takeaway plus exact file paths or original inline text for the user. The implementer owns application wiring, logic and tests.

- Each agent reads its acceptance criteria, confirms its contract with affected peers and flags blockers immediately to the lead and dependent agents. Share changes to IDs, data format, events, permissions, migrations or test fixtures before building on them. Reassign blocked capacity to ready work.
- Follow [local-first CI](../../../docs/delivery.md#local-checks-and-ci): prefer `ci-none` when local checks cover the affected paths, without weakening main checks. Run affected checks, use an isolated port and build target for heavy work, and follow the lead's current resource limits. Reopen saved files before claiming persistence. Keep the README screenshots current when visible workflows change.
- Match [PR evidence](../../../docs/delivery.md#draft-and-hand-off) to the change. Use screenshots for visible components or layouts and a short GIF when it better shows behavior, flow, animation or interaction. Use synthetic data for both. Show the visible part of mixed changes. Docs-only and backend-only PRs need relevant checks, reproducible results and functional evidence, not screenshots or GIFs.
- Open one draft PR per issue with a closing reference, evidence, exact commands, results, gaps and a short manual review path. Check the diff for credentials, private reference material, user data and unintended artifacts. Keep deploy credentials out of PR builds. Verify any preview belongs to this head. Do not deploy or merge from the issue worktree.
- Give occasional one- or two-line checkpoints beginning with **Issue filed**, **Picked up**, **Draft PR**, **Testing**, **Merged**, **Question** or **Ready to try**. Include relevant links and explain persistence when sharing a build.

## Lead review and repeat

The lead personally inspects the final diff against the current base, exercises affected workflows, runs relevant tests, checks every acceptance criterion and inspects CI and PR evidence. Record evidence and residual gaps. Return failures for fixes, then review and test the new head again. Never treat a green check alone as approval. Respect required independent review and branch rules.

Only the authorized lead marks ready and merges passing, reviewed PRs at the verified head. Verify the merge on main, linked issue closure and the stable build. Fetch and fast-forward a clean main checkout. The lead follows the same [resource checks](../../../docs/delivery.md#five-minute-sweep) after each merge and during the existing five-minute Vic Jam sweep. Recompute ready work after each merge.

Periodically, and again as the backlog thins, author, save, share and review a real synthetic RFC on both clients. Compare it with Human Requests, the enduring feedback log and the recorded FigJam interactions. Critique speed, error recovery, missing features and extra steps. Search for duplicates before filing actionable gaps with acceptance checks and native dependencies. Update the plan. Continue until the user stops the loop or the requirements are met. Report concrete blockers and continue independent work.

## Coordinate Instrument UI contributions

During design and visual review, check installed exports and existing upstream tracking for reusable controls. Send concrete backport requests only to the single permanent Claude Opus 5.6 high maintainer via [Instrument UI intake](../../../docs/delivery.md#instrument-ui-intake). The maintainer owns upstream issues and PRs. Report requests to the lead and continue app work. Keep board state, geometry and action definitions here. Adopt confirmed upstream releases via the repo sync procedure and retest both clients. Never patch installed kit files by hand.
