import { archive } from "../runner/archive.mjs";
import { mkdir, writeFile, cp, rm } from "node:fs/promises";
const stage = ".sites-runtime/runner-package";
await rm(stage, { recursive: true, force: true });
await mkdir(stage, { recursive: true });
await cp("runner", `${stage}/runner`, { recursive: true });
await writeFile(
  `${stage}/README.md`,
  "# Build Desk runner\n\nRequires Node.js 22.13+. No npm dependencies.\n\n1. Sign in at your Build Desk website and create a machine.\n2. Run `node runner/index.mjs connect --url https://YOUR-SITE` and paste the key.\n3. Run `node runner/index.mjs start`.\n4. Run a connection check from the website.\n5. Install and sign in to Codex CLI, then use `start --enable-codex` for real builds.\n\nOptional `--observe` syncs local session titles and status to your private workspace.\nWindows: WSL2 recommended. Native Windows probe supported; observation requires macOS/Linux.\n\nFull source: https://github.com/Jameslovecs/build-desk\n",
);
const result = await archive(stage);
await mkdir("public/downloads", { recursive: true });
await writeFile("public/downloads/build-desk-runner.zip", result.buffer);
console.log(
  `Packaged runner: ${result.files} files, ${result.buffer.length} bytes`,
);
