# Vic Jam delivery with ORCA

Use the ORCA CLI directly for all new work, not Codex chats or subagents. For existing work, send the current owner a [concise handoff](handoff/template.handoff.md) rather than starting a parallel owner. One worker owns one GitHub issue in an independent worktree through one draft PR. The lead owns the merge. Follow the [delivery loop](../.agent/skills/vic-jam-loop/SKILL.md) within the user's authorization.

| Vic Jam task | Implementer |
| --- | --- |
| Simple, bounded work | Pi + GPT-6.2 Sol |
| Medium work with several affected paths | Pi + GPT-6.3 Astra, medium |
| Harder work with cross-boundary or architectural risk | OMP + GPT-6.3 Astra, medium |

The implementer owns application logic, Instrument UI integration and tests. Each issue has one idle [Claude design partner](#design-pass), not a second implementer. Reusable framework work goes to the [single Instrument UI maintainer](#instrument-ui-intake).

## Choose ready work

1. Search open and closed GitHub issues and active PRs before filing or claiming work. Link a matching issue or create one with acceptance checks. Compare the [plan](designs/visual-rfc.md), issue dependencies and GitHub's native blocked-by list. Verify prerequisites actually landed on main.
2. Agree on file and contract ownership. Limit concurrency to independent work the lead can review. A shared migration or unresolved contract is a reason to serialize.
3. Reuse the issue's existing worktree and branch. For unclaimed work, create one from current main: `orca-ide worktree create --name <task> --branch vfp/agent/<task> --no-parent`. Choose `vfp/agent/local-<task>` at creation for [local-only work](#local-checks-and-ci). Check `git branch --show-current` before publishing; ORCA may suffix a taken name. Preserve existing titles and branches.
4. Give a new worktree a concise title and issue link, for example `orca-ide worktree set --worktree current --display-name 'Compact toolbar (#55)' --issue 55`. Target that worktree with `orchestration worker-start` for supervised work or use the direct launch below, never both. Reuse the same session for review fixes.
5. On a blocker, notify the lead and affected workers via `orchestration send` with the issue, impact, decision needed and owner. Update GitHub dependencies. Pause affected work until the owner confirms the resolution; tell peers and recheck readiness.

## Workspace status

Use `orca-ide worktree set --worktree current --workspace-status in-review` when the draft awaits review. For blocked or reserved checkouts, use the board's configured status ID. If neither status exists, use `todo` with a `--comment` naming the state, owner and unblock or release condition. Keep `in-progress` for active work only. Update the status and clear stale notes when work resumes or changes hands.

## Direct launch

For a session outside a supervised run, use the assigned worktree ID selector. Pick `pi` or `omp` from the routing table and look up the provider model ID with `orca-ide agent models --agent <agent> --worktree <selector>`. Include `--effort medium` for Astra. The quoted brief covers scope, non-goals, checks, peer dependencies, where to report and the draft-only stopping point.

```text
orca-ide agent launch --agent <agent> --model <model-id> --surface terminal --worktree <selector> --prompt <brief>
```

Check the returned terminal handle, prompt delivery, model and effort. A direct launch does not register a worker in a run.

### Locate live peers

Use `orca-ide reference find <issue-or-PR-url> --json` to find an issue owner. Use `terminal list --worktree <selector> --include-visual-layouts --json` to locate a design partner in its issue worktree or the permanent maintainer in the Instrument UI project. Confirm the project, worktree, role and liveness before using the returned mailbox or terminal handle with `orchestration send`. If the match is missing, ambiguous or stale, ask the lead for the current address. Check your own mailbox while working. Preserve decisions, evidence and handoff in coordination history and the PR, not volatile handles or machine paths in Git.

## Dock the workspace

Use the user's main layout as a guide, not a target for automation: implementer and Claude stacked on the left, ORCA browser and reusable console stacked on the right. Leave main, other worktrees and the user's Chrome drafts untouched.

In the issue worktree, reuse existing panes and the finished Setup shell when safe. Keep one console and one ORCA browser. Dock a new browser with `tab create --worktree current --split right`; use a safe local preview for app work and a blank tab for docs-only work. Do not start a server for docs-only work. Avoid extra helper panes or duplicate agents.

Verify with `terminal list --worktree current --include-visual-layouts --json` and `tab list --worktree current --json`. Confirm the pane layout and browser URL belong to this worktree. Report any layout limitation instead of disrupting live sessions.

## Reuse and close task shells

Before short commands or background checks, inspect the workspace, pane handles and recent terminal output. Confirm the working directory, task ownership and an idle shell prompt. Reuse that shell rather than opening a duplicate. Never type into a busy terminal, an agent or a user's shell. If ownership or activity is uncertain, leave the pane alone.

Save necessary results and evidence, then stop your finished helper processes and close only your completed helper terminals by handle. Preserve active or shared servers and user sessions. The lead closes the implementer and design partner only after merge and handoff. See [terminal reuse and cleanup skill proposal](https://github.com/victoryforphil/skill_issue/issues/4).

## Design pass

Keep one **Claude Code Opus 5.6, high** design partner open beside the implementer through merge. Reuse the lead-provided session. Leave it unprompted at startup and idle unless a concrete unresolved design/UX question or a specific visual review needs it. No greetings, status checks, routine coordination or follow-up acknowledgments that invoke the model. Report a missing partner or model to the lead rather than launching a duplicate or substituting one.

Bundle the user's goal, the decision needed, constraints and relevant synthetic visuals or excerpts into one concise Orca message. Ask for design feedback, alternatives, a concise mockup or a small presentational JSX/CSS or interaction snippet that illustrates the recommendation. The implementer owns application wiring, logic and tests.

> Example: Compare the attached day and night toolbar at phone width. Keep tool order and keyboard access. Identify the two biggest obstacles to selecting a fill and sketch a tighter layout. No data model changes.

After every Claude design call, the requester sends the lead a concise takeaway **and every visual artifact** for the user to see. Include images, diagrams, mockups and wireframes, even alternatives not selected. Use synthetic data. Before cleanup, preserve files outside disposable worktrees and send their exact paths. For inline artifacts, forward the original text, not a paraphrase.

## Instrument UI intake

Send reusable component backports only to the permanent **Claude Opus 5.6, high** maintainer in ORCA for `github:victoryforphil/instrument-ui`. Do not launch upstream agents or open duplicate upstream issues or PRs. Use `orca-ide orchestration send --to <live-maintainer-handle> --type dispatch` with a subject and body naming the component, synthetic screenshot or short GIF, source path or commit, desired API, acceptance checks and reply handle.

The maintainer queues and deduplicates requests and owns upstream issues and PRs. Report the request to the lead and keep Vic Jam work moving. Once the upstream release is confirmed, sync the official control, verify exports and retest both clients. Keep app-specific state and behavior in Vic Jam.

## Local checks and CI

Prefer local verification with `ci-none` when local checks cover the affected paths. Record exact commands, results and gaps in the draft. Request CI when local checks cannot provide important coverage. Main's Linux verification, macOS packaging and protected deployment checks stay in place.

- **Local only:** start from `vfp/agent/local-<task>` and use `gh pr create --draft --label ci-none`. The reserved branch prefix permanently disables previews and close cleanup, including the opening event before GitHub attaches labels. Use a normal branch if a preview may be needed.
- **Opt in:** add `ci-verify` for Linux (app tests, formatting, gateway, service and preview tests) or `ci-desktop` for macOS packaging. Adding a label runs its checks immediately and keeps them enabled for later pushes. Remove it to stop future runs. Unrelated labels do not restart checks.
- **Suppress:** `ci-none` overrides both labels and stops future previews. It cannot refund or cancel jobs already started. An existing preview may show an older revision. Keep normal close cleanup enabled for it; use [manual cleanup](designs/previews.md) only after closure. Remove `ci-none` before requesting checks again.
- **Automatic previews:** eligible browser changes on normal branches type-check, build and validate the static site. No preview for docs, Rust, Worker or workflow changes alone. Confirm the tested SHA before sharing.

Use a distinct free port and separate build target for heavy local work. Follow the lead's current resource limits. Do not deploy from issue worktrees. From the repo root, choose the affected checks:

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

### Build identity

From a clean checkout, build the Linux Tauri release from the repository root:

```sh
VIC_JAM_GIT_SHA="$(git rev-parse HEAD)" \
VIC_JAM_BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
VIC_JAM_BUILD_CHANNEL=release \
npm --prefix app run tauri -- build
```

About this build also lists the same 25 commits as `git log -25 --format='%h %s' <sha>`, merges included. The built revision is first. A checkout gives them to the build directly. CI checks out 100 commits of history for this list.

A container image and a source archive have no `.git`. Write the commits to the ignored file `app/build-commits.json` before you build. The build uses the file only if its SHA matches `VIC_JAM_GIT_SHA`. Without a matching file or history, the revision and time still show.

For a Compose release from a checkout:

```sh
export VIC_JAM_GIT_SHA="$(git rev-parse HEAD)"
export VIC_JAM_BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
export VIC_JAM_BUILD_CHANNEL=release
npm --prefix app run build:commits -- "$VIC_JAM_GIT_SHA"
docker compose up --build --wait
```

For a release from a source archive, make the archive on a host that has the history:

```sh
sha="$(git rev-parse HEAD)"
npm --prefix app run build:commits -- "$sha"
git archive --format=tar.gz -o vic-jam.tar.gz \
  --prefix=vic-jam/app/ --add-file=app/build-commits.json \
  --prefix=vic-jam/ "$sha"
```

On the build host, run these commands from the folder that contains the archive. The `git` command reads the SHA from the archive and needs no repository.

```sh
export VIC_JAM_GIT_SHA="$(gzip -dc vic-jam.tar.gz | git get-tar-commit-id)"
export VIC_JAM_BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
export VIC_JAM_BUILD_CHANNEL=release
tar -xzf vic-jam.tar.gz && cd vic-jam
docker compose up --build --wait
# Or, for a desktop release:
npm --prefix app ci && npm --prefix app run tauri -- build
```

Compose forwards the same variables as Docker build arguments. The timestamp is when the build was prepared, not the commit or deployment time. Set `SOURCE_DATE_EPOCH` to a fixed Unix timestamp in whole seconds instead of `VIC_JAM_BUILD_TIME` to keep the displayed timestamp reproducible.

Without overrides, local Vite builds record the checkout's revision, current UTC time, and whether there are uncommitted changes. Restart Vite to refresh a dev build's identity. An archive or container with no Git metadata or inputs shows **Build unknown**. Tauri embeds the same frontend build metadata as the web app; it does not compute a second revision. The main publish workflow deploys the already-built artifact, so its revision comes from the build checkout, not the `workflow_run` publisher.

## Draft and hand off

Open one draft with `Closes #<issue>`, reproduction steps, exact commands, results and limitations. Push the issue branch only as needed; do not mark ready or merge. Choose evidence that shows what changed:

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
| Visual brief | Screenshots, gesture, user intent and constraints | One focused Claude request and ranked changes for the implementer |
| Review handoff | PR head, acceptance checks, functional or visual evidence and test results | Evidence links, reproduction path and unresolved decisions |
| Safe teardown | Merge and closure state, checkout status and resource inventory | Removed task resources and explicit holds for shared or unsaved work |
