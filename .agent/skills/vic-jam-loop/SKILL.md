---
name: vic-jam-loop
description: Coordinate authorized Vic Jam issue implementation, review, verification, merging and continuing product checks. Use for the ongoing delivery loop, not a planning-only request.
---

# Deliver Vic Jam

## Decide what is ready

1. Read [Product feedback](../../../docs/feedback.md), [Human Requests](../../../docs/human-requests.md), [plan](../../../docs/designs/visual-rfc.md), [FigJam evidence](../../../docs/learning/figjam/README.md) and AGENTS.md. Check the current chat for scope changes. Respect the active authorization for publishing, merging and cloud changes.
2. Verify the remote is victoryforphil/vic-jam. Fetch main, open and closed issues and active PRs. Compare each issue's Dependencies section with GitHub's native blocked-by list. Use issue numbers in text and database IDs when adding relationships. Check the whole graph for cycles, unknown targets, closed-but-incomplete prerequisites and duplicate work. Re-read after every change. Report any missing API support and retain accurate text dependencies.
3. Dispatch only open, unclaimed work with all prerequisites satisfied. Prioritize a usable shared design workflow. Use three to five implementation agents when available or as many as capacity and ready issues permit. Assign one issue, branch and isolated git worktree per agent. Start from current main, preserve existing changes and identify ownership boundaries before parallel edits.

## Implement and coordinate

- Each agent reads its acceptance criteria, confirms its contract with affected peers and flags blockers immediately to the lead and dependent agents. Share changes to IDs, data format, events, permissions, migrations or test fixtures before building on them. Reassign blocked capacity to ready work.
- Run relevant unit, browser, Tauri and local Worker checks. Reopen saved files before claiming persistence. Use synthetic data for screenshots. Keep the main README screenshots current when visible workflows change.
- Open one draft PR per issue with a closing reference, actual screenshots of the behavior or verification, exact commands, results, gaps and a short manual review path. Check the diff for credentials, private reference material, user data and unintended artifacts. Keep deploy credentials out of PR builds. Verify the preview belongs to this head.
- Give occasional one- or two-line checkpoints beginning with **Issue filed**, **Picked up**, **Draft PR**, **Testing**, **Merged**, **Question** or **Ready to try**. Include relevant links and explain persistence when sharing a build.

## Lead review and repeat

The lead personally inspects the final diff against the current base, runs the product and relevant tests, checks every acceptance criterion and inspects CI and screenshots. Record evidence and residual gaps. Return failures for fixes, then review and test the new head again. Never treat a green check alone as approval. Respect required independent review and branch rules.

Only mark ready and merge passing, reviewed PRs at the verified head. Verify the merge on main, linked issue closure, preview cleanup and the stable build. Fetch and fast-forward a clean main checkout. Remove only this task's clean merged worktrees and branches. Recompute ready work after each merge.

Periodically, and again as the backlog thins, author, save, share and review a real synthetic RFC on both clients. Compare it with Human Requests, the enduring feedback log and the recorded FigJam interactions. Critique speed, error recovery, missing features and extra steps. Search for duplicates before filing actionable gaps with acceptance checks and native dependencies. Update the plan. Continue until the user stops the loop or the requirements are met. Report concrete blockers and continue independent work.

## Coordinate Instrument UI contributions

During design and visual review, identify gaps and polished controls that could be reused outside Vic Jam. Check the installed exports and existing upstream tracking. Record source paths, synthetic screenshot links, keyboard and theme behavior, and the minimal reusable interface for the dedicated Instrument UI chat. That chat handles framework issues, implementation, review and merges. Avoid duplicate issues or PRs. Keep board state, geometry and action definitions here. When the official control ships, use the repository sync procedure, verify actual exports, replace the local equivalent and retest both clients. Never patch installed kit files by hand.
