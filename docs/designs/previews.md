---
title: Vic Jam preview delivery
tags: [cloudflare, github-actions]
status: active
---

# Vic Jam preview delivery

## Context

[Issue #24](https://github.com/victoryforphil/vic-jam/issues/24) gives each eligible change a review address. Main and PRs use different origins. These previews serve the static web build without service bindings, board credentials, or access to production data. Use synthetic boards. Shared persistence requires its own isolated backend work.

## Architecture

[Build](../../.github/workflows/preview-build.yml) runs with read access. It tests the exact main or same-repository PR commit, checks the static output and saves it for three days. There are no deployment secrets in this job. The publisher never executes build output.

[Publish](../../.github/workflows/preview-publish.yml) runs from main. It verifies the build workflow path, successful conclusion, head repository, contributor association, branch, PR state and commit. It downloads the named artifact for that exact run and attempt, verifies its digest, and checks the asset allowlist and limits again. The Worker configuration comes from trusted publisher code. Main and each PR have separate concurrency groups. Only the publish step receives Cloudflare credentials.

A successful upload must challenge signed-out visitors at both the stable and commit-specific addresses. The publisher reports the pair in the job summary and maintains one PR comment. A failed build leaves the last working deployment alone. On merge or close, a [signal workflow](../../.github/workflows/preview-close.yml) runs with no permissions, checkout, or artifacts. The trusted publisher accepts only its exact workflow path, event, repository and numeric PR reference. It queries GitHub again for the current base, head repository and closed state before deleting the named preview and all associated deployments. This keeps GitHub’s default public repository restrictions on `pull_request_target` intact. A reopened PR can build again. Removal is idempotent and retries transient failures.

## Interfaces

- Main uses `main-vic-jam-preview.<subdomain>.workers.dev`. PR 123 uses `pr-123-vic-jam-preview.<subdomain>.workers.dev`.
- Run **Build Vic Jam preview** on main to refresh the stable site. If a close signal is missing or fails, run **Publish Vic Jam preview** on main with a closed PR number.
- Test locally with `node --test scripts/preview/*.test.mjs`, `npm --prefix app ci`, `npm --prefix app test`, `npm --prefix app run build` and `node scripts/preview/site.mjs app/dist`. Use `actionlint` to check the workflow YAML.

## Setup and trade-offs

1. Reserve a dedicated `vic-jam-preview` Worker. Disable the production hostname, enable Preview URLs and leave all bindings empty. Use [Cloudflare Access](https://developers.cloudflare.com/workers/previews/custom-domains/) to restrict `*-vic-jam-preview.<subdomain>.workers.dev` to authorized reviewers. Deploy a tiny, public-safe static placeholder without production routes, then use `wrangler preview --name guard --ignore-base-config` with the same static configuration for the preflight challenge. Never use a private board for this probe.
2. Restrict the GitHub environment `vic-jam-previews` to **branch main only**. Store `CLOUDFLARE_ACCOUNT_ID` and the account's bare `WORKERS_SUBDOMAIN` in its variables. Store an [Individual Workers Admin](https://developers.cloudflare.com/workers/authorization/workers/) token scoped to that Worker in the environment secret `CLOUDFLARE_API_TOKEN`. Deleting a named preview requires Admin on that Worker. Keep account-wide credentials out of Actions.
3. Confirm both guard addresses redirect unsigned requests to the Cloudflare Access login. Set the repository variable `VIC_JAM_PREVIEWS_ENABLED` to `true` only after the checks. Missing or false leaves credential-free builds active. To pause publishing, turn this switch off. Retry any pending cleanups after restoring it.
4. The publisher must first land on main. Exercise an eligible PR, a second push, a closed PR, manual cleanup, and reopen. Verify the reported SHA, both Access challenges, denied fork publication, removal of only the PR addresses and continuity of main.

## Current status

This is a static-asset review path. It deliberately omits untrusted Worker code, server bindings and deployment of Tauri binaries. Cloudflare [Worker Previews](https://developers.cloudflare.com/workers/previews/) use a stable name and a unique deployment address. Browser-local drafts follow the origin. Save a portable copy before moving between previews or closing a PR.

[First artifact build](https://github.com/victoryforphil/vic-jam/actions/runs/50951445426) on 2026-12-21 passed app tests, the production build, preview lifecycle tests, file checks and upload. Its downloaded artifact was deployed to an isolated PR preview. Both review addresses redirected signed-out requests to Access.

![Credential-free GitHub Actions build and upload checks](../verification/preview-ci.jpg)

A second successful build updated the same review address with a new deployment URL. A cleanup test removed a temporary preview for a closed PR and left the active review and guard previews intact. The automated publisher requires the workflow to be on main.

GitHub’s public-repository policy blocked the original close trigger on [PR #30](https://github.com/victoryforphil/vic-jam/actions/runs/50953059017). The [manual cleanup](https://github.com/victoryforphil/vic-jam/actions/runs/50953129433) succeeded. Cloudflare’s list confirmed its removal and a [subsequent main publish](https://github.com/victoryforphil/vic-jam/actions/runs/50953208806) succeeded. An Access challenge can persist after a preview disappears, so use the provider’s preview list to check removal.

![Successful main-only cleanup retry for PR 30](../verification/preview-cleanup.jpg)
