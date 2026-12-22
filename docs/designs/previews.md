---
title: Protected app and PR delivery
tags: [cloudflare, github-actions]
status: active
---

# Protected app and PR delivery

## Review addresses

Open [jam.victoryfor.dev](https://jam.victoryfor.dev) and sign in through Cloudflare Access. Each eligible PR has a separate `jam-pr-<number>.victoryfor.dev` hostname. The PR comment includes that address and a pinned link to the tested revision. Only the owner has interactive access. Use synthetic boards on previews.

The main domain serves the current editor and [board service](board-service.md) from `vic-jam-boards`. The first editor saves local drafts and JSON files. Deploying the service does not turn local saves into shared saves. Drafts belong to the current browser origin. Save a JSON file before moving between addresses. Closing a PR retires its review address.

## Trust boundaries

- [Build](../../.github/workflows/preview-build.yml) tests an exact revision and saves the validated static site for three days without deployment credentials. Only PRs changing the browser app get a static preview. Native-only, client-probe, service and documentation changes do not. Forks and unrelated contributors cannot publish.
- Every push to main still builds: even a docs merge can supersede an unpublished revision at the current-SHA check. [Verify](../../.github/workflows/verify.yml) always reports, selecting checks from the full diff. Its gateway and board tests share the merged site's assets, never the publisher's exact-head artifact.
- Verify builds macOS on every main push. On PRs it builds only for a changed `.rs` path or the exact `ci-desktop` label. Add the label to request a build without pushing, including for Tauri configuration or Cargo changes. Removing it affects future revisions and does not interrupt running checks. If Git history is unavailable, all Linux checks run; request macOS with the label. App tests, type checking and the browser build run on Linux independently of macOS.
- [Publish](../../.github/workflows/preview-publish.yml) runs from main, validates the successful build workflow, repository, branch, contributor, open PR and SHA, and checks the artifact digest, file types and size. It serializes each target and rechecks current state before writes. No PR code runs with secrets. The `vic-jam-preview` Worker stores static artifacts without backend bindings. Its production hostname is disabled. Its preview URLs, including the guard probe, require Access.
- For main only, [the deploy step](../../scripts/preview/main.mjs) checks both the checkout and GitHub’s current main against the tested SHA. Wrangler uploads that trusted Worker and the validated assets, retaining the existing Access settings. The Worker has a SQLite Durable Object binding. The static `main-vic-jam-preview.<subdomain>.workers.dev` address remains a protected fallback.
- For PRs, [the router](../../worker/previews/router.mjs) accepts only the exact numbered HTTPS hostname, verified Access JWT, GET or HEAD, and the entry point or flat asset paths. It fetches only the corresponding static preview using a separate service identity. Browser credentials, query strings and response cookies do not cross origins. Missing previews and upstream redirects fail closed. No board binding is present.
- [The control Worker](../../worker/previews/control.mjs) accepts PUT or DELETE only at `https://jam-control.victoryfor.dev/pr-<number>` with the publisher’s Access service identity. It verifies the JWT and client identity, constructs the hostname itself, and refuses conflicting records or routes. Native [preview custom domains](https://developers.cloudflare.com/workers/previews/custom-domains/) add a subdomain. This broker provides the requested first-level names while keeping DNS credentials out of GitHub.
- [The close signal](../../.github/workflows/preview-close.yml) has no permissions, checkout or artifact. The publisher rechecks GitHub’s closed state, base and repository before deleting the static preview, marked DNS record and exact Worker route. Reopening a PR permits a new build. Cached DNS or an Access challenge may outlive a removed origin.

## Deployment and recovery

1. Inspect DNS, routes, custom domains, Access and TLS before setup. Reserve only the dedicated names. Use owner-only self-hosted Access apps for `jam.victoryfor.dev`, `jam-pr-*.victoryfor.dev` and `*-vic-jam-preview.<subdomain>.workers.dev`. Keep the public Worker addresses disabled except the static preview host. Protect the control hostname with a separate Service Auth policy allowing only the publisher token.
2. Deploy the board Worker using `worker/wrangler.jsonc`, the compiled app, and the main Access application’s `ACCESS_TEAM` and `ACCESS_AUDIENCE`. Attach its custom domain once. Keep the loopback override disabled. Deploy the router and control Worker individually using `wrangler deploy --config worker/previews/<role>.jsonc` after reviewing their code. Configure secrets with Wrangler. Only the broker gets the zone ID and a token restricted to DNS Write and Workers Routes Write in this zone. Give it the control application’s team, audience and `CONTROL_CLIENT`. Bind the control domain after setup. The router gets its own Access audience and team, plus `ORIGIN_CLIENT` and `ORIGIN_SECRET` for a service token accepted only by the static preview Access app.
3. Restrict the GitHub environment `vic-jam-previews` to branch main. Set `CLOUDFLARE_ACCOUNT_ID` and bare `WORKERS_SUBDOMAIN` as environment variables. Set `CLOUDFLARE_API_TOKEN` to Individual Workers Admin on the static preview Worker only, as named preview deletion needs Admin. Set `JAM_MAIN_API_TOKEN` to Individual Workers Editor on the board Worker only. The broker’s service credentials use `JAM_CONTROL_ID` and `JAM_CONTROL_SECRET`. Rotate the two service identities before expiration. Never put secrets into the web build or logs.
4. Keep a public-safe `guard` static preview for Access preflight. Verify unsigned requests require login before enabling the repository variable `VIC_JAM_PREVIEWS_ENABLED=true`. Switch it off to pause publishing. Rerun **Build Vic Jam preview** on current main for recovery. Retry **Publish Vic Jam preview** with a closed PR number for cleanup. Check the Cloudflare preview list, DNS and route inventory after removal. Investigate a 409 as a resource conflict. Never replace the conflicting resource automatically.
5. Use `npm --prefix worker ci`, `node --test scripts/preview/*.test.mjs worker/previews/*.test.mjs` and `actionlint .github/workflows/*.yml` for regression checks. Check a second push, stale and fork builds, close and reopen in a trusted PR. DNS resolvers may cache an earlier NXDOMAIN for the zone’s SOA negative TTL. Check authoritative records and certificates before changing any settings.

## Live evidence

[Initial build](https://github.com/victoryforphil/vic-jam/actions/runs/50951445426) · [Manual cleanup](https://github.com/victoryforphil/vic-jam/actions/runs/50953129433) · [Automatic cleanup](https://github.com/victoryforphil/vic-jam/actions/runs/50954547916) · [Follow-up cleanup](https://github.com/victoryforphil/vic-jam/actions/runs/50954701185)

On 2026-12-21, a temporary service identity verified the real editor assets on the protected [main build](https://github.com/victoryforphil/vic-jam/actions/runs/50955314002) and [PR 43 build](https://github.com/victoryforphil/vic-jam/actions/runs/50955710308). The JS, CSS and font bytes matched. The HTML referenced those assets and included Cloudflare’s existing Insights script. Unsigned requests were challenged. The isolated browser loaded the HTTPS responses using public DNS while the system resolver cached an earlier negative answer. The temporary policies and test token were removed. Interactive sign-in was not exercised.

![Main editor on a fresh synthetic board](../verification/custom-main.jpg)
![PR 43 editor with the Instrument UI on a fresh synthetic board](../verification/custom-pr.jpg)
