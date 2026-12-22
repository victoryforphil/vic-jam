# Vic Jam delivery with ORCA

Use the ORCA CLI for new work, not new Codex chats. One OMP worker (GPT-6.3 Astra, medium) owns one GitHub issue in an independent worktree through one draft PR. The lead owns the merge. Follow the [delivery loop](../.agent/skills/vic-jam-loop/SKILL.md) within the user's authorization.

## Choose ready work

1. Search open and closed GitHub issues and active PRs before filing or claiming work. Link a matching issue or create one with acceptance checks. Compare the [plan](designs/visual-rfc.md), issue dependencies and GitHub's native blocked-by list. Verify prerequisites actually landed on main.
2. Agree on file and contract ownership. Scale to **five or six concurrent PRs** only if the work is independent and the lead can review it. A shared migration or unresolved contract is a reason to serialize, not to fill a slot.
3. Create the worktree from current main. Replace `<task>` with a short slug such as `compact-toolbar`: `orca-ide worktree create --name <task> --branch vfp/agent/<task> --no-parent`. Check `git branch --show-current` inside it before publishing; ORCA may suffix a taken name. Leave branches with open PRs intact.
4. Inside the new worktree, set a concise title with the real issue number, for example `orca-ide worktree set --worktree current --display-name 'Compact toolbar (#55)' --issue 55`. Target that existing worktree ID with `orchestration worker-start`. Confirm the model and effort. Send scope, non-goals, checks, peer dependencies and the draft-only stopping point. Reuse the same worker for fixes.
5. On a blocker, notify the lead and affected workers via `orchestration send` with the issue, impact, decision needed and owner. Update GitHub dependencies. Pause affected work until the owner confirms the resolution; tell peers and recheck readiness.

## Dock the workspace

Keep OMP in the largest pane. Use `terminal split` to dock an action shell beside it, then split the smaller pane for background jobs, a dev server or a browser as needed. For example, split left/right, then top/bottom inside the right pane. Use `tab create --split right` for a docked browser. Avoid a separate tab per command.

Verify with `terminal list --worktree current --include-visual-layouts --json`. Match handles to the intended worktree and inspect the split tree and visible pane sizes. Check the browser page and server URL together. Correct misplaced panes before reporting the layout ready.

## Design pass

For UI, visuals, UX, flow or design, the lead or OMP parent requests a focused **Claude Opus 5.6, high** pass through ORCA. Use Claude Code or OpenCode2 on real tasks, not a dedicated benchmark. Check model availability first; report a missing model rather than silently substituting one.

Bundle sanitized screenshots, the user's goal, current gesture, constraints and relevant excerpts in one request. Ask for dense, prioritized visual feedback, ideas, a mockup or only essential visual or behavior code. Do not spend Claude calls on repository exploration, plumbing or full implementation. OMP integrates the result, wires application state and runs tests.

> Example: Compare the attached day and night toolbar at phone width. Keep tool order and keyboard access. Identify the two biggest obstacles to selecting a fill and sketch a tighter layout. No data model changes.

## Draft and hand off

Open a draft with `Closes #<issue>`, actual screenshots of the behavior or rendered verification, reproduction steps, commands, results and limitations. Check that the evidence and preview match the PR head. Refresh [README](../README.md) instructions and screenshots when visible workflows change. Send the lead the PR and evidence links. For work that must resume later, use the [handoff template](handoff/template.handoff.md).

## Lead review and cleanup

1. Personally inspect the diff, exercise the product, run relevant tests and compare screenshots and CI against acceptance criteria. Return failures to the owner and repeat on the new head. Only the authorized lead marks ready and merges the reviewed head.
2. Verify the merge on main, stable build and linked issue closure. If the issue remains open, check for unmet criteria before closing it.
3. Before teardown, inspect `git status --short --branch`, untracked files and unpushed commits in the task checkout. Check ORCA agents, panes, processes, ports and preview ownership with other workers. Preserve dirty work and shared or uncertain resources; report the owner and next action.
4. Close remaining task agents and stop only their jobs and servers. Close task panes and browser pages. Verify automated PR preview removal without touching the stable site. From outside the checkout, remove only the clean, merged ORCA worktree by explicit ID and its merged branch. Never force removal. Confirm cleanup and recompute ready work.

## Between iterations

Periodically author, save, reopen, share and review a synthetic RFC on web and desktop. Compare the experience with [Human Requests](human-requests.md), [Product feedback](feedback.md) and [FigJam field notes](learning/figjam/README.md). Preserve IDs and intent across generations, append corrections and link deduplicated gaps to GitHub issues with reproduction steps, acceptance checks and dependencies.

## Future skill candidates

| Candidate | Inputs | Outputs |
| --- | --- | --- |
| Ready issue selection | GitHub dependency graph, main, active PRs and owners | Independent assignments and blocked issues with reasons and owners |
| Docked workspace setup | Worktree ID, primary terminal, jobs and preview URL | Verified split layout, pane handles and resource owners |
| Visual brief | Screenshots, gesture, user intent and constraints | One focused Claude request and ranked changes for OMP |
| Review handoff | PR head, acceptance checks, screenshots and test results | Evidence links, reproduction path and unresolved decisions |
| Safe teardown | Merge and closure state, checkout status and resource inventory | Removed task resources and explicit holds for shared or unsaved work |
