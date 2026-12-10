export const profileDefault = {
  name: "Product builder",
  version: 1,
  instructions:
    "Build a useful, working product. Start with a website when appropriate. Keep the interface natural and simple. Default to English, with Chinese support when requested. Prefer free services. Never enable paid APIs without permission. Read the project’s AGENTS.md, verify the core flow, and deliver source, setup instructions, test evidence, and an honest list of unfinished parts.",
};
export function demoWorkspace() {
  const n = Date.now();
  return {
    profile: profileDefault,
    machines: [
      {
        id: "demo-mac",
        name: "Studio Mac",
        platform: "darwin",
        state: "online",
        enabled: 1,
        last_seen: n,
        capabilities: ["probe", "codex"],
        details: {
          workspace: "~/BuildDesk",
          codex: "Codex CLI",
          observation: "Example session inventory.",
        },
        observed: [
          {
            id: "observed-1",
            title: "Polish the itinerary editor",
            runtime: "codex",
            status: "running",
            lastActivity: new Date(n).toISOString(),
          },
          {
            id: "observed-2",
            title: "Review accessibility changes",
            runtime: "claude",
            status: "idle",
            lastActivity: new Date(n - 3600000).toISOString(),
          },
        ],
      },
      {
        id: "demo-cloud",
        name: "Cloud workstation",
        platform: "linux",
        state: "online",
        enabled: 1,
        last_seen: n,
        capabilities: ["probe", "codex"],
        details: { workspace: "~/BuildDesk", codex: "Codex CLI" },
        observed: [],
      },
      {
        id: "demo-windows",
        name: "Windows · WSL",
        platform: "linux",
        state: "offline",
        enabled: 1,
        last_seen: n - 7200000,
        capabilities: ["probe", "codex"],
        details: { workspace: "~/BuildDesk", codex: "Codex CLI" },
        observed: [],
      },
    ],
    tasks: [
      {
        id: "demo-travel",
        title: "A calmer way to plan a trip",
        brief:
          "Build a trip planner with a day-by-day itinerary, saved places, and a simple packing list.",
        acceptance:
          "Create a trip, add places to a day, and keep changes after refreshing.",
        status: "building",
        mode: "codex",
        target: "demo-mac",
        machine_id: "demo-mac",
        created_at: n - 780000,
        updated_at: n - 15000,
        profile: profileDefault,
        result: "",
        has_artifact: false,
      },
      {
        id: "demo-reading",
        title: "Reading list for the weekend",
        brief: "A small reading list with tags and reading progress.",
        acceptance: "Add, edit, filter, and archive a reading item.",
        status: "completed",
        mode: "codex",
        target: "demo-cloud",
        machine_id: "demo-cloud",
        created_at: n - 86400000,
        updated_at: n - 82800000,
        profile: profileDefault,
        result:
          "Example delivery: a reading list with tags, progress, and local persistence. This is sample data; no actual agent or source archive is attached.",
        has_artifact: false,
      },
      {
        id: "demo-idea",
        title: "A neighborhood lunch map",
        brief:
          "Keep a personal map of neighborhood lunch places, with notes on what to order.",
        acceptance: "Save a place, add a note, and filter by neighborhood.",
        status: "draft",
        mode: "codex",
        target: null,
        machine_id: null,
        created_at: n - 172800000,
        updated_at: n - 172800000,
        profile: profileDefault,
        result: "",
        has_artifact: false,
      },
    ],
  };
}
