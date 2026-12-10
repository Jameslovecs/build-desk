# Verification

Verified during the initial December 10, 2026 delivery:

- Automated tests use a real in-memory SQLite database behind a D1-compatible adapter, not mocked authorization responses.
- Coverage: identity required, cross-owner read/cancel/download denial, idempotent creation, profile snapshots, atomic single-machine claims, target routing, pause/revoke, cancellation acknowledgment, stale/incorrect leases, no automatic reruns, bounded input, cross-origin denial, token secrecy, draft queueing, MCP ownership, archive exclusions, roundtrip restoration, and traversal rejection.
- TypeScript check and production Worker/client build.
- Real local HTTP pipeline: create machine, queue a probe, start the actual Node runner, write a working HTML sample, verify, upload ZIP to local R2, finish, download source.
- Real Codex CLI 0.175.0 execution using an existing ChatGPT login: a self-contained focus timer was generated. Codex ran a Node syntax/behavior harness and Python archive checks. The runner uploaded seven files and recorded a completed delivery. No paid API was enabled. The timer's visual behavior was not independently browser-tested.
- Browser checks at desktop and 390 × 844: private workspace, completed build details, source download link, draft creation, Chinese switching, machine states, and no horizontal overflow at the mobile breakpoint. No browser console errors were returned after these flows.

Hosted production and CI results are appended after publication. A local test does not establish hosted sign-in, Windows behavior, cloud-runner execution, or platform plugin availability.
