# Vic Jam delivery with ORCA

Use the ORCA CLI directly for all new work, not Codex chats or subagents. For existing work, send the current owner a [concise handoff](handoff/template.handoff.md) rather than starting a parallel owner. One worker owns one GitHub issue in an independent worktree through one draft PR. The lead owns the merge. Follow the [delivery loop](../.agent/skills/vic-jam-loop/SKILL.md) within the user's authorization.

- **Vic Jam:** OMP (GPT-6.3 Astra, medium) owns implementation, including application use of Instrument UI. Request a focused Claude design pass for visual and interaction decisions.
- **Instrument UI framework repository:** Claude (Opus 5.6, high) via ORCA always owns work inside that repository, including implementation. Send a narrow brief and relevant screenshots. Keep Vic Jam integration and its tests with OMP.

## Choose ready work

1. Search open and closed GitHub issues and active PRs before filing or claiming work. Link a matching issue or create one with acceptance checks. Compare the [plan](designs/visual-rfc.md), issue dependencies and GitHub's native blocked-by list. Verify prerequisites actually landed on main.
2. Agree on file and contract ownership. Scale to **five or six concurrent PRs** only if the work is independent and the lead can review it. A shared migration or unresolved contract is a reason to serialize, not to fill a slot.
3. Create the worktree from current main. Replace `<task>` with a short slug such as `compact-toolbar`: `orca-ide worktree create --name <task> --branch vfp/agent/<task> --no-parent`. Check `git branch --show-current` inside it before publishing; ORCA may suffix a taken name. Leave branches with open PRs intact.
4. Inside the new worktree, set a concise title with the real issue number, for example `orca-ide worktree set --worktree current --display-name 'Compact toolbar (#55)' --issue 55`. Target that existing worktree with `orchestration worker-start` for supervised work or use the direct launch below, never both. Reuse the same worker for fixes.
5. On a blocker, notify the lead and affected workers via `orchestration send` with the issue, impact, decision needed and owner. Update GitHub dependencies. Pause affected work until the owner confirms the resolution; tell peers and recheck readiness.

## Workspace status

Use `orca-ide worktree set --worktree current --workspace-status in-review` when the draft awaits review. For blocked or reserved checkouts, use the board's configured status ID. If neither status exists, use `todo` with a `--comment` naming the state, owner and unblock or release condition. Keep `in-progress` for active work only. Update the status and clear stale notes when work resumes or changes hands.

## Direct OMP launch

For a session outside a supervised run, replace `<selector>` with the assigned ORCA worktree ID selector and `<brief>` with a quoted prompt covering scope, non-goals, checks, peer dependencies, where to report and the draft-only stopping point.

```text
orca-ide agent launch --agent omp --model openai-codex/gpt-6.3-astra --effort medium --surface terminal --worktree <selector> --prompt <brief>
```

Check the returned terminal handle, prompt delivery, model and effort. Record the handle for `orchestration send` and confirm the worker reports back directly. A direct launch does not register a worker in a run.

## Dock the workspace

Only the ORCA layout owner arranges the main view. Reuse existing panes before creating docked splits. Avoid extra tabs, especially on main. Keep agent sessions intact and leave other workers' panes alone.

Prefer two agent conversations stacked vertically on the left, with the console above the browser on the right. Give the primary conversation the most space. For a denser layout, keep the agents on the left and place a browser or console at top right with a 2×2 grid of shells below it. Add only the panes needed for concurrent work.

Use `terminal split --direction vertical` for columns and `--direction horizontal` for stacked terminals. Dock the browser below the console with `tab create --split down`.

When ORCA keeps worktree layouts separate, leave each interactive agent in its own worktree. Label a read-only view of another worker **Live status mirror** with its issue and worktree. Use the original conversation or `orchestration send` to reach that worker. Never launch a duplicate agent to fill a pane.

Verify with `terminal list --worktree current --include-visual-layouts --json`. Match handles to the intended worktree and inspect the split tree and visible pane sizes. Check the browser page and server URL together. Correct misplaced panes before reporting the layout ready.

## Reuse and close task shells

Before short commands or background checks, inspect the workspace, pane handles and recent terminal output. Confirm the working directory, task ownership and an idle shell prompt. Reuse that shell rather than opening a duplicate. Never type into a busy terminal, an agent or a user's shell. If ownership or activity is uncertain, leave the pane alone.

Save necessary results and evidence, then stop your finished helper processes and close only your completed helper terminals by handle. Preserve active or shared servers and user sessions. The lead closes the worker's agent terminal after collecting the handoff. See [terminal reuse and cleanup skill proposal](https://github.com/victoryforphil/skill_issue/issues/4).

## Design pass

For UI, visuals, UX, flow or design, the lead or OMP parent requests a focused **Claude Opus 5.6, high** pass through ORCA. Use Claude Code or OpenCode2 on real tasks, not a dedicated benchmark. Check model availability first; report a missing model rather than silently substituting one.

Bundle sanitized screenshots, the user's goal, current gesture, constraints and relevant excerpts in one request. Ask for dense, prioritized visual feedback, ideas, a mockup or only essential visual or behavior code. Do not spend Claude calls on repository exploration, plumbing or full implementation. OMP integrates the result, wires application state and runs tests.

> Example: Compare the attached day and night toolbar at phone width. Keep tool order and keyboard access. Identify the two biggest obstacles to selecting a fill and sketch a tighter layout. No data model changes.

After every Claude design call, the parent sends the lead a concise takeaway **and every visual artifact** for the user to see. Include images, diagrams, mockups and wireframes, even alternatives not selected. Use synthetic data. Before cleanup, preserve files outside disposable worktrees and send their exact paths. For inline artifacts, forward the original text, not a paraphrase.

## Local checks and CI

Normal PRs run no Verify jobs, even for Rust. Test affected paths locally and include the commands and results in the draft. Every push to main runs Linux verification, macOS packaging and the protected deployment flow.

- **Local only:** start from `vfp/agent/local-<task>` and use `gh pr create --draft --label ci-none`. The reserved branch prefix permanently disables previews and close cleanup, including the opening event before GitHub attaches labels. Use a normal branch if a preview may be needed.
- **Opt in:** add `ci-verify` for Linux (app tests, formatting, gateway, service and preview tests) or `ci-desktop` for macOS packaging. Adding a label runs its checks immediately and keeps them enabled for later pushes. Remove it to stop future runs. Unrelated labels do not restart checks.
- **Suppress:** `ci-none` overrides both labels and stops future previews. It cannot refund or cancel jobs already started. An existing preview may show an older revision. Keep normal close cleanup enabled for it; use [manual cleanup](designs/previews.md) only after closure. Remove `ci-none` before requesting checks again.
- **Automatic previews:** eligible browser changes on normal branches type-check, build and validate the static site. No preview for docs, Rust, Worker or workflow changes alone. Confirm the tested SHA before sharing.

From the repo root, choose the affected checks:

```sh
npm --prefix app ci && npm --prefix app test && npm --prefix app run build
# Service tests serve app/dist from the build above.
npm --prefix worker ci && npm --prefix worker run check && npm --prefix worker test
node --test scripts/preview/*.test.mjs worker/previews/*.test.mjs
node scripts/preview/site.mjs app/dist
actionlint .github/workflows/*.yml
cargo +1.95.0 fmt --all -- --check
docker compose up --build --wait --wait-timeout 90 && node scripts/check-gateway.mjs
docker compose down
# macOS with app dependencies installed:
(cd app && RUSTUP_TOOLCHAIN=1.95.0 npm run tauri -- build --debug --bundles app)
```

## Draft and hand off

Open a draft with `Closes #<issue>`, reproduction steps, exact commands, results and limitations. Choose evidence that shows what changed:

- **Visible component or layout:** Include screenshots of the changed states.
- **Behavior, flow, animation or interaction:** Use a short GIF when it shows the sequence or timing better than still images.
- **Docs only or backend only:** No screenshots or GIFs required. Provide relevant checks, reproducible results and functional evidence, such as resolved links or a sample request and observed response.
- **Mixed changes:** Show the visible part and include checks for the nonvisual changes.

Use synthetic data for all visual evidence. Check that the evidence and any preview match the PR head. Refresh [README](../README.md) instructions and screenshots when visible workflows change. Send the lead the PR and evidence links. For work that must resume later, use the [handoff template](handoff/template.handoff.md).

## Lead review and cleanup

1. Personally inspect the diff, exercise affected workflows, run relevant tests and compare PR evidence and CI against acceptance criteria. Return failures to the owner and repeat on the new head. Only the authorized lead marks ready and merges the reviewed head.
2. Verify the merge on main, stable build and linked issue closure. If the issue remains open, check for unmet criteria before closing it.
3. Apply the safety checks below, then close remaining task agents and stop only their jobs and servers. Close task panes and browser pages. Verify automated PR preview removal without touching the stable site. Remove eligible worktrees and branches, confirm cleanup and recompute ready work.

### Five-minute sweep

In addition to cleanup after each merge, the lead runs the existing five-minute sweep for **victoryforphil/vic-jam only**. Do not schedule another automation. Include completed test agents, stale duplicate worktrees and merged task branches both locally and on the remote.

Apply these checks during both cleanup paths, immediately before each action:

- Confirm the repository and resource owner. Recheck live ORCA runs, agents, panes, open PRs, worktree references, processes and ports. Collect test results before closing finished agents. Leave shared servers and active or uncertain resources running.
- Check each checkout with `git status --short --branch --untracked-files=all`. Inspect staged, unstaged, untracked and unpushed work. A duplicate name is not proof of redundancy. From outside the checkout, remove a clean, unused ORCA worktree by explicit ID only after accounting for every commit and file.
- Fetch current remote refs. Compare each local and remote task tip separately with the exact merged PR head and verify the merge on main. Recheck live references and tips before deleting either branch. If a tip changed, a branch is still in use or safe deletion fails, stop and report the hold. Never force removal or discard unique work.

## Between iterations

Periodically author, save, reopen, share and review a synthetic RFC on web and desktop. Compare the experience with [Human Requests](human-requests.md), [Product feedback](feedback.md) and [FigJam field notes](learning/figjam/README.md). Preserve IDs and intent across generations, append corrections and link deduplicated gaps to GitHub issues with reproduction steps, acceptance checks and dependencies.

## Future skill candidates

| Candidate | Inputs | Outputs |
| --- | --- | --- |
| Ready issue selection | GitHub dependency graph, main, active PRs and owners | Independent assignments and blocked issues with reasons and owners |
| Docked workspace setup | Worktree ID, primary terminal, jobs and preview URL | Verified split layout, pane handles and resource owners |
| Visual brief | Screenshots, gesture, user intent and constraints | One focused Claude request and ranked changes for OMP |
| Review handoff | PR head, acceptance checks, functional or visual evidence and test results | Evidence links, reproduction path and unresolved decisions |
| Safe teardown | Merge and closure state, checkout status and resource inventory | Removed task resources and explicit holds for shared or unsaved work |
