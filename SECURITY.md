# Security model

## Trust boundaries

The public page contains only a browser-local demo until sign-in. The hosted Sites gateway authenticates visitors and supplies a Site-scoped user ID. Every private query and mutation is scoped to that owner. The app must not be deployed behind an untrusted header-forwarding proxy.

Runner keys are 256-bit random secrets, displayed once, stored as SHA-256 hashes, and scoped to a single machine and owner. A key cannot edit the user's Build Profile, create arbitrary tasks, or access another machine's lease. It can claim eligible queued work for its owner, report its own machine metadata, and operate only on a task it has leased. A compromised runner may falsify its own output; the service is not remote attestation.

Claims are atomic SQL updates. A machine can hold one managed task. Leases expire after 90 seconds, renew every 15 seconds during execution, and are required for events, input archives, artifact uploads, and completion. The runner terminates its child after loss of renewal. Revoking a key blocks all subsequent requests. Network partitions can delay termination until the runner's request timeout; cancellation is a request, not proof of immediate termination. Never treat a completed cancellation as rollback of external effects.

The server marks expired work interrupted instead of starting duplicate execution. Retry is explicit and creates a separate directory. Follow-ups restore only bounded ZIP files emitted by Build Desk, with path traversal and checksum checks.

## Local execution

Codex runs as the runner's OS user, with `workspace-write` and noninteractive approvals. No sandbox bypass is used. This is not a hardened hostile-code execution service. Configured Codex skills/hooks/plugins and model provider settings belong to the user. Use a dedicated OS account or VM with minimum credentials for untrusted briefs. No Docker socket, shared host sandbox bypass, or arbitrary executable handler is exposed through the web API.

Child environment forwarding uses an allowlist. Runner tokens and provider API-key environment variables are not passed to the child. Config remains on disk outside the task directory; an unrestricted OS user can still read it. POSIX configuration files are owner-only. Windows users must protect them with ACLs.

Observed session titles/status are opt-in private data. No raw prompts, private reasoning, command output, or full history are sent by the observer. Runtime progress is summarized into fixed labels, not raw JSON. Final delivery text is uploaded with best-effort known-token redaction. Arbitrary private data can still appear in generated files or final text; review before sharing externally.

## Data and limits

Artifacts are private authenticated downloads, not executable content served as first-party HTML. Known secret-like file names, dependencies, state directories, symlinks, and token patterns are excluded. This is not a complete secret scanner. Review archives before public publication.

Cross-origin browser writes are rejected. Request sizes, task counts, machine counts, event counts, execution time, and artifact sizes are bounded. There is no paid plan, financial action, external email, or automatic public repository publication from user task creation.

The hosted database stores briefs, profile snapshots, machine metadata, events, and results. R2 stores source ZIPs. These are not end-to-end encrypted. Users can export records and delete completed/cancelled builds and their archives. Runner revocation retains the machine record for history. Provider/account quotas apply; this is a personal workspace product, not an enterprise compliance service.

Report security issues privately to the repository owner rather than posting credentials or exploit details in public issues.
