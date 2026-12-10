# Build Desk

A quiet workspace for ideas, machines, and coding agents. Start builds from the website or the connected Dot / ChatGPT / Codex plugin; run them on your own machines; inspect progress and download source.

**Website:** https://build-desk-james.jamesbonds520.chatgpt.site  
**中文说明:** [docs/README.zh-CN.md](docs/README.zh-CN.md)

## What works

- Public, browser-local sample workspace, clearly separate from real execution.
- Sign in with ChatGPT for a private workspace. Records are scoped to the signed-in visitor.
- Register, pause, and revoke machines. Runner keys are displayed once and stored hashed on the server.
- Mac, Linux, and WSL2 runners with no npm dependencies. Native Windows supports the connection probe; use WSL2 for Codex and discovery.
- Durable drafts and queued builds, automatic capability matching or explicit machine selection, and one managed build per machine.
- Versioned Build Profiles, snapshotted into each build and written to its workspace as `AGENTS.md`.
- Real Codex CLI execution with the user's existing login and workspace-write sandbox.
- A deterministic connection check that makes no model requests.
- Cancellation, lease renewal, interrupted-run recovery, retry, and follow-up builds that restore the previous source archive when available.
- Bounded progress events, delivery reports, and authenticated ZIP downloads.
- Optional read-only Codex / Claude session discovery, adapted from [Agent Watch](https://github.com/Jameslovecs/agent-watch). Titles and status only; no private reasoning or raw tool output is uploaded.
- A Site-hosted MCP server for Dot: machine/task status, create build, inspect, cancel, profile, and machine enrollment.
- English default, Chinese option, responsive UI, keyboard search, JSON export, and optional browser notifications while the page is open.

## Connect your first machine

1. Open the website, sign in, choose **Machines → Connect a machine**, and create a key.
2. Install Node.js **22.13 or newer** on the machine. Clone this repo, or download the runner ZIP from the website and unzip it.
3. In Terminal (or WSL2):

```sh
git clone https://github.com/Jameslovecs/build-desk.git
cd build-desk
node runner/index.mjs connect --url https://build-desk-james.jamesbonds520.chatgpt.site
node runner/index.mjs start
```

The connection command asks for the runner key with hidden input. The key is saved to `~/.build-desk/runner.json` with owner-only permissions on POSIX. Do not paste keys into chat, commit them, or put them in command-line arguments. On Windows, protect the config with your user account's file ACLs. `--config /path/to/runner.json` chooses another profile.

4. On the website, create a **Connection check** build. It writes a real `index.html`, verifies the file, and uploads a source ZIP. This is a fixed sample, not an AI implementation of your brief.
5. Download the ZIP and open `index.html`.

No model credits, API key, Docker, or paid subscription is required for the connection check. The runner makes outbound HTTPS requests; no inbound port or router change is needed.

## Enable Codex

Install the official [Codex CLI](https://learn.chatgpt.com/docs/codex/cli), authenticate using your own authorized account, and verify:

```sh
codex --version
codex login status
node runner/index.mjs start --enable-codex
```

Your existing Codex plan/provider limits apply. Build Desk does not supply model capacity, collect provider keys, or enable paid billing. Provider API key environment variables are not forwarded to the child. Your Codex account/configuration still determines model usage and access. Use only an account and machine you are authorized to operate.

An alternate executable can be selected with `--codex-bin /absolute/path/to/codex` or `BUILD_DESK_CODEX_BIN`. It must be a trusted installed CLI. Each build runs in a new UUID-named directory under `~/BuildDesk` (or the workspace selected with `connect --workspace`). No global installation or deployment happens automatically.

The adapter invokes `codex exec --json --sandbox workspace-write` with noninteractive approval policy. It never uses a sandbox-bypass flag. Commands that require unavailable permissions fail rather than silently weakening the sandbox. For full deployment workflows, explicitly authorize the intended destination in the brief and configure the appropriate local tools. Build Desk does not promise automatic publication of every generated project.

## Observe existing agents

```sh
node runner/index.mjs start --enable-codex --observe
```

Observation is opt-in. It reads local Codex/Claude session metadata and process evidence. The cloud receives up to 100 non-archived session titles, runtime, status, parent ID, and activity timestamps. Treat titles as private workspace data. Native Windows discovery is unsupported; use WSL2 for sessions inside WSL. Cloud-only sessions and other OS users are not discovered.

`Running` requires affirmative evidence. `Recent activity` is an inference; `Unknown` means evidence is incomplete. Stale observation snapshots become unknown after 90 seconds. Existing sessions cannot be paused, resumed, or stopped through this observer. Use their original app.

## Connect Dot / ChatGPT / Codex

Publishing this Site with the MCP capability creates a personal plugin for the Site owner. Open **Plugins → Personal → Created by you → Build Desk**, then install/connect it. If installed tools do not appear in the current chat, start a new chat. Other visitors can use the website and runners; plugin distribution is controlled by the platform and is not guaranteed for arbitrary visitors.

Example request:

> Use Build Desk to list my machines. Build a simple reading-list app using my saved Build Profile. Use a free solution, verify the core flow, and show me the result.

Tools:

| Tool                         | Behavior                                                        |
| ---------------------------- | --------------------------------------------------------------- |
| `build_desk_status`          | Your machines, observed sessions, and 30 recent builds          |
| `build_desk_create`          | Queue a real build or save a draft; requires an idempotency key |
| `build_desk_inspect`         | Result and recent events for one owned build                    |
| `build_desk_cancel`          | Request stop; does not undo external effects                    |
| `build_desk_profile`         | Read reusable instructions                                      |
| `build_desk_connect_machine` | Issue one scoped runner key when the user requests enrollment   |

MCP is exposed at `/mcp`, with 2026-07-28 discovery and conventional initialize/list/call support. The hosted platform supplies the verified caller identity. Never expose the raw Worker origin without a trusted identity gateway; arbitrary client-supplied `oai-authenticated-user-*` headers must not be trusted outside Sites.

Dot tools are request-driven. This release does **not** push unsolicited messages into a closed Dot conversation. Optional browser notifications require the site to remain open.

## Run the website locally

```sh
npm ci
npm run package:runner
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_initial.sql
npm run dev -- --port 4397
```

Apply the initial migration only once per new local database. Subsequent schema changes need new ordered migrations. Local data stays under `.wrangler/state` and never touches production. Local sign-in uses the starter's loopback-only simulation (`seedy@sites.test`); this identity is not a production credential.

```sh
npm test
npm run typecheck
node scripts/smoke-local.mjs          # Real local HTTP → probe runner → ZIP test
node scripts/smoke-local.mjs --codex  # Requires existing Codex login; consumes that account's capacity
```

The Codex smoke script currently expects the task-local CLI installation at `.sites-runtime/codex-cli/node_modules/.bin/codex`. Install it with `npm install --prefix .sites-runtime/codex-cli @openai/codex --no-audit --no-fund`, or edit the script to use your trusted CLI path. Neither installation nor execution enables billing.

## Hosting and portability

The website uses React/Vinext and a Cloudflare Worker, D1, and R2, deployed through Sites. `.openai/hosting.json` records Site identity and bindings. The public GitHub repository is the source mirror; pushing to GitHub runs checks but does not automatically republish Sites.

For another deployment, provision your own D1/R2 and a trusted identity gateway, or use your own Sites project and replace the Site ID. Do not reuse this deployment's identity. The current hosted storage is subject to its account limits; no paid upgrades are enabled. A custom domain is not purchased.

See [architecture](docs/ARCHITECTURE.md), [security](SECURITY.md), [operating the runner](docs/OPERATIONS.md), and [verification](docs/VERIFICATION.md).

## Practical limits

- One managed build per machine; 20 unrevoked machines and 1,000 stored builds per workspace. The main screen shows the latest 200 builds; export includes all.
- Build time limit defaults to 60 minutes, configurable in the local config from 5 to 240 minutes.
- Source archives: up to 300 files, 2 MiB per file, 9 MiB total file content / 10 MiB upload. Dependencies, credentials, symlinks, and local state are excluded. Full output remains on the runner.
- The current run can be cancelled. Follow-ups create a new isolated run and restore bounded previous source; live prompt steering and transparent cross-machine session migration are not implemented.
- A sleeping/offline machine cannot build. Work remains queued; a lost active lease becomes interrupted, never automatically duplicated.
- Build instructions are guidance, not an OS security boundary. Run on a dedicated account/VM for untrusted work. The Codex sandbox and configured runtime permissions remain authoritative.

## Design references

Build Desk uses original styling informed by [Linear's calmer interface](https://linear.app/now/behind-the-latest-design-refresh), [Tailscale machine filtering](https://tailscale.com/docs/features/access-control/device-management/how-to/filter), and [GitHub Actions run visibility](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-the-visualization-graph): quiet navigation, explicit machine evidence, clear lifecycle states. No brand assets are copied.
