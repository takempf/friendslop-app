import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

// r3f-perf 7.2.3 cancels chart startup during Strict Mode effect replay.
// Start the refresh-rate probe in the same effect that cancels it.
const patch = "patches/r3f-perf+7.2.3.patch";
if (existsSync("node_modules/r3f-perf")) {
  // Repeated npm installs can leave the patched files in place.
  const applied = spawnSync("git", ["apply", "--reverse", "--check", patch]);
  if (applied.status !== 0) {
    execFileSync("git", ["apply", patch], { stdio: "inherit" });
  }
}
