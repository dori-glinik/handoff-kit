// When Claude Code is waiting for a permission approval (the PermissionRequest event), write that
// to .handoff/status — so Claude Chat and /handoff:handoff-status see "a run waiting for approval"
// instead of plain silence.
//
// 🔴 It decides nothing: prints nothing to stdout and exits 0, so the normal permission dialog
// stays exactly as it is. It writes only when a handoff run is active (.handoff/lock exists) AND
// that run belongs to THIS session (session_id from stdin = "session" in the lock). Otherwise it
// touches nothing.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

try {
  const input = JSON.parse(readFileSync(0, "utf8") || "{}");
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const lockPath = join(root, ".handoff", "lock");
  if (existsSync(lockPath)) {
    let lock = {};
    try {
      lock = JSON.parse(readFileSync(lockPath, "utf8"));
    } catch {}
    // Only the session that holds the lock. A permission prompt in another session (you working
    // by hand, for example) must not touch status — otherwise it refreshes the heartbeat of an
    // abandoned lock and that lock looks "alive" forever.
    if (!lock.session || !input.session_id || lock.session !== input.session_id) process.exit(0);
    const id = lock.id || "—";
    const ti = input.tool_input || {};
    const what = String(ti.command ?? ti.file_path ?? ti.url ?? "").replace(/\s+/g, " ").slice(0, 120);
    const tool = input.tool_name || "?";
    const time = new Date().toLocaleTimeString("en-GB", { hour12: false });
    writeFileSync(join(root, ".handoff", "status"), `${id} · ממתין לאישור: ${tool}${what ? ` ${what}` : ""} · ${time}\n`);
  }
} catch {
  // A display-only hook — a failure here must never get in the way of anything.
}
process.exit(0);
