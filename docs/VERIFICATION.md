# Verification

Verified during the initial December 10, 2026 delivery:

- Automated tests use a real in-memory SQLite database behind a D1-compatible adapter, not mocked authorization responses.
- Coverage: identity required, cross-owner read/cancel/download denial, idempotent creation, profile snapshots, atomic single-machine claims, target routing, pause/revoke, cancellation acknowledgment, stale/incorrect leases, no automatic reruns, bounded input, cross-origin denial, token secrecy, draft queueing, MCP ownership, archive exclusions, roundtrip restoration, and traversal rejection.
- TypeScript check and production Worker/client build.
- Real local HTTP pipeline: create machine, queue a probe, start the actual Node runner, write a working HTML sample, verify, upload ZIP to local R2, finish, download source.
- Real Codex CLI 0.175.0 execution using an existing ChatGPT login: a self-contained focus timer was generated. Codex ran a Node syntax/behavior harness and Python archive checks. The runner uploaded seven files and recorded a completed delivery. No paid API was enabled. The timer's visual behavior was not independently browser-tested.
- Browser checks at desktop and 390 × 844: private workspace, completed build details, source download link, draft creation, Chinese switching, machine states, and no horizontal overflow at the mobile breakpoint. No browser console errors were returned after these flows.

Hosted production and CI results are appended after publication. A local test does not establish hosted sign-in, Windows behavior, cloud-runner execution, or platform plugin availability.

## Hosted release

- Public HTTPS deployment succeeded with D1, R2, and MCP enabled.
- Public `/api/health`: 200; unauthenticated private `/api/workspace`: 401.
- Production ChatGPT sign-in was completed in the existing Chrome account. The authenticated workspace loaded successfully, and the owner's custom Build Profile was saved.
- The public runner ZIP downloaded successfully and passed Python ZIP integrity validation.
- The local follow-up pipeline restored four files from a previous source archive and completed a second delivery.
- GitHub Actions [initial release check](https://github.com/Jameslovecs/build-desk/actions/runs/48628631679) passed installation, tests, typecheck, runner packaging, and production build on Linux / Node 24.
- Sites created the personal MCP plugin; Plugin Management reports it installed. The new tools were not exposed in the already-running authoring conversation, so a live authenticated Dot tool call remains unverified here. Open a new conversation to load the plugin.
- Connecting the owner's Mac to the production workspace requires explicit browser confirmation for issuing persistent runner credentials. Until connected, the production machine inventory is intentionally empty. Windows/WSL and a separate cloud machine have not been exercised end-to-end.
