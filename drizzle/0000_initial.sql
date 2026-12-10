CREATE TABLE profiles (owner TEXT PRIMARY KEY, name TEXT NOT NULL, instructions TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE machines (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL, last_seen INTEGER, platform TEXT NOT NULL DEFAULT 'unknown', capabilities TEXT NOT NULL DEFAULT '[]', details TEXT NOT NULL DEFAULT '{}', observed TEXT NOT NULL DEFAULT '[]', enabled INTEGER NOT NULL DEFAULT 1, revoked INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE INDEX machines_owner ON machines(owner);
--> statement-breakpoint
CREATE TABLE tasks (id TEXT PRIMARY KEY, owner TEXT NOT NULL, request_key TEXT NOT NULL, title TEXT NOT NULL, brief TEXT NOT NULL, acceptance TEXT NOT NULL, mode TEXT NOT NULL, target TEXT, machine_id TEXT, status TEXT NOT NULL, profile TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER, lease_hash TEXT, lease_until INTEGER, attempt INTEGER NOT NULL DEFAULT 0, result TEXT NOT NULL DEFAULT '', artifact_key TEXT, artifact_size INTEGER, parent_id TEXT, UNIQUE(owner, request_key));
--> statement-breakpoint
CREATE INDEX tasks_owner_date ON tasks(owner, created_at DESC);
--> statement-breakpoint
CREATE INDEX tasks_queue ON tasks(status, owner, created_at);
--> statement-breakpoint
CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, kind TEXT NOT NULL, message TEXT NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX events_task ON events(task_id, id);
