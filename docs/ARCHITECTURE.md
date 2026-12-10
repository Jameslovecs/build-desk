# Architecture

The React website and `/mcp` use the same D1-backed operations. Sites supplies authenticated visitor identity. Each row is owner scoped. The Node runner uses a distinct machine token and talks outbound HTTPS to `/api/runner/*`.

```
Dot / browser -> authenticated Worker -> D1 task queue + R2 source archive
                                           ^
                                           | outbound HTTPS
                                Mac / Linux / WSL Node runner
                                           |
                                  Codex workspace-write
```

State: draft → queued → preparing → building → verifying → completed. Failed, cancelled, and interrupted are terminal. A cancellation of active work first becomes cancel_requested. Expired leases are recovered on status/claim reads. No request to the service means recovery waits, but stale completion is always denied.

The queue checks task ownership, target machine, advertised capability, machine enabled/revoked state, and absence of another active lease on that machine in an atomic update. Routing is first eligible machine, FIFO among matching tasks. It is not a CPU-cost optimization scheduler.

The profile is snapshotted at creation. The runner writes a brief and AGENTS.md, initializes Git for Codex, streams only fixed activity labels, archives bounded files, and finishes only after upload. Follow-ups have a parent_id and restore that owner's previous archive if one exists. A source archive does not preserve a model session, browser state, credentials, or installed dependencies.

Server code: `lib/api.mjs`. Validation and serialization: `lib/core.mjs`. Runner: `runner/index.mjs`. ZIP handling: `runner/archive.mjs`. Read-only discovery: `runner/vendor/discovery.mjs`, adapted from Agent Watch. UI: `app/page.tsx`, `app/globals.css`. SQL: `drizzle/`.

Progress events are capped at 600 per build; the UI displays 150 latest events. Tasks are polled every 5 seconds only while the page is visible. Observed snapshots older than 90 seconds are marked unknown even when the machine has a newer heartbeat.
