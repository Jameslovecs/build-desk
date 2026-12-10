# Runner operations

## Check a connection

`node runner/index.mjs doctor` checks the local config, CLI version, and authenticated heartbeat. Never print or send the runner config. If the key is lost, revoke the machine and enroll a replacement. The server cannot recover the original key.

## Keep it running

The foreground runner stops when its terminal closes. On Mac, use a dedicated Terminal window and prevent sleep using your normal system settings. On Linux/WSL, use your existing systemd user service or a terminal multiplexer. Review the command and config path before enabling a persistent service. No persistent startup service is installed automatically.

Example user service (adjust paths, keep secrets out of this file):

```ini
[Unit]
Description=Build Desk runner
After=network-online.target

[Service]
ExecStart=/usr/bin/node /home/YOU/build-desk/runner/index.mjs start --enable-codex
WorkingDirectory=/home/YOU/build-desk
Restart=on-failure
RestartSec=15

[Install]
WantedBy=default.target
```

`SIGINT` and `SIGTERM` stop polling and request child termination. POSIX execution uses a dedicated child process group; Windows uses taskkill on the spawned process tree. No existing desktop agent is signaled.

## Failure handling

| Symptom                      | Action                                                                   |
| ---------------------------- | ------------------------------------------------------------------------ |
| Not connected                | Start the runner with the newly created key                              |
| Offline                      | Check power, network, foreground terminal, and URL                       |
| Codex unavailable            | Run `codex --version`; repair the CLI or select `--codex-bin`            |
| Codex build stays queued     | Start with `--enable-codex`, check CLI/login and selected machine        |
| Authentication failure       | Check login on that machine, account limits, and configured provider     |
| Runner key invalid           | Revoked keys cannot reconnect; create a replacement                      |
| Interrupted                  | Inspect local files and ensure old execution has stopped before retrying |
| Source archive missing files | Check reported exclusions and full local build directory                 |
| UI says unknown              | Observation was stale or lacked affirmative evidence                     |
| Dot tools missing            | Install/connect the personal plugin; start a new conversation            |

## Updating

Stop the runner, pull reviewed source, and restart. Credentials are outside the checkout. The downloaded runner ZIP is a versioned copy; replace it when updating. Test a connection probe before enabling real builds.

## Data removal

Export the workspace before deleting records. Deleting a completed/cancelled/interrupted build removes its events and hosted archive, but not local runner files. Delete local output only after review. Revocation prevents future authenticated access, but cannot erase files already present on a machine.
