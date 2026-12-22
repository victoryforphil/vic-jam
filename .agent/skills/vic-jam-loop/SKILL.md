---
name: vic-jam-loop
description: Coordinate authorized Vic Jam issue implementation, review, verification, merging and continuing product checks. Use for the ongoing delivery loop, not a planning-only request.
---

# Deliver Vic Jam

## Decide what is ready

1. Read [Product feedback](../../../docs/feedback.md), [Human Requests](../../../docs/human-requests.md), [plan](../../../docs/designs/visual-rfc.md), [FigJam evidence](../../../docs/learning/figjam/README.md) and AGENTS.md. Check the current chat for scope changes. Respect the active authorization for publishing, merging and cloud changes.
2. Verify the remote is victoryforphil/vic-jam. Fetch main, open and closed issues and active PRs. Compare each issue's Dependencies section with GitHub's native blocked-by list. Use issue numbers in text and database IDs when adding relationships. Check the whole graph for cycles, unknown targets, closed-but-incomplete prerequisites and duplicate work. Re-read after every change. Report any missing API support and retain accurate text dependencies.
3. Follow the [ORCA delivery process](../../../docs/delivery.md). Dispatch only independent, open, unclaimed issues with satisfied prerequisites. Prioritize a usable shared design workflow. Use ORCA CLI with OMP (GPT-6.3 Astra, medium), one issue per worktree from current main through draft PR. Scale to five or six concurrent PRs only when ready. Verify the docked pane layout.

Use ORCA directly, never new Codex chats or subagents. Hand existing work to its current owner rather than dispatching a duplicate. For Vic Jam, use one supervised worker or the [direct OMP launch](../../../docs/delivery.md#direct-omp-launch), not both. Work inside the Instrument UI framework repository always belongs to Claude Opus 5.6 high via ORCA. Keep [workspace status](../../../docs/delivery.md#workspace-status) accurate while awaiting review, blocked or reserved.

## Implement and coordinate

[Reuse idle task shells](../../../docs/delivery.md#reuse-and-close-task-shells) in the correct workspace for short commands and background checks. Avoid extra tabs, especially on main. Never type into busy, agent or user terminals. Save results, then close only your finished helper processes and terminals. Preserve active and shared servers and user sessions. The lead closes the agent terminal after handoff.

For UI, visuals, UX, flow or design, the lead or OMP parent requests the [focused Claude pass](../../../docs/delivery.md#design-pass). After each call the parent preserves every visual artifact and sends the lead a concise takeaway plus exact file paths or original inline text for the user. OMP owns wiring and tests.

- Each agent reads its acceptance criteria, confirms its contract with affected peers and flags blockers immediately to the lead and dependent agents. Share changes to IDs, data format, events, permissions, migrations or test fixtures before building on them. Reassign blocked capacity to ready work.
- Run relevant unit, browser, Tauri and local Worker checks. Reopen saved files before claiming persistence. Keep the main README screenshots current when visible workflows change.
- Match [PR evidence](../../../docs/delivery.md#draft-and-hand-off) to the change. Use screenshots for visible components or layouts and a short GIF when it better shows behavior, flow, animation or interaction. Use synthetic data for both. Show the visible part of mixed changes. Docs-only and backend-only PRs need relevant checks, reproducible results and functional evidence, not screenshots or GIFs.
- Open one draft PR per issue with a closing reference, evidence, exact commands, results, gaps and a short manual review path. Check the diff for credentials, private reference material, user data and unintended artifacts. Keep deploy credentials out of PR builds. Verify any preview belongs to this head.
- Give occasional one- or two-line checkpoints beginning with **Issue filed**, **Picked up**, **Draft PR**, **Testing**, **Merged**, **Question** or **Ready to try**. Include relevant links and explain persistence when sharing a build.

## Lead review and repeat

The lead personally inspects the final diff against the current base, exercises affected workflows, runs relevant tests, checks every acceptance criterion and inspects CI and PR evidence. Record evidence and residual gaps. Return failures for fixes, then review and test the new head again. Never treat a green check alone as approval. Respect required independent review and branch rules.

Only the authorized lead marks ready and merges passing, reviewed PRs at the verified head. Verify the merge on main, linked issue closure and the stable build. Fetch and fast-forward a clean main checkout. The lead follows the same [resource checks](../../../docs/delivery.md#five-minute-sweep) after each merge and during the existing five-minute Vic Jam sweep. Recompute ready work after each merge.

Periodically, and again as the backlog thins, author, save, share and review a real synthetic RFC on both clients. Compare it with Human Requests, the enduring feedback log and the recorded FigJam interactions. Critique speed, error recovery, missing features and extra steps. Search for duplicates before filing actionable gaps with acceptance checks and native dependencies. Update the plan. Continue until the user stops the loop or the requirements are met. Report concrete blockers and continue independent work.

## Coordinate Instrument UI contributions

During design and visual review, identify gaps and polished controls that could be reused outside Vic Jam. Check the installed exports and existing upstream tracking. Record source paths, synthetic screenshot links, keyboard and theme behavior, and the minimal reusable interface for the dedicated Instrument UI chat. That chat handles framework issues, implementation, review and merges. Avoid duplicate issues or PRs. Keep board state, geometry and action definitions here. When the official control ships, use the repository sync procedure, verify actual exports, replace the local equivalent and retest both clients. Never patch installed kit files by hand.
