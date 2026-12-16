// node scripts/handoff-delay.mjs [--ran] [--dry]
//
// Decides how long to wait before the next tick of a self-paced `/loop /handoff:handoff-next`,
// updates .handoff/idle, and prints one line: `DELAY <seconds> <ran|pending|idle> idle=<counter>`.
//   --ran  this tick ran a prompt (not just found an empty queue)
//   --dry  do not write .handoff/idle (for trying it out)
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { countPending, nextDelay, parseIdle } from "./lib/loop-delay.mjs";

const dir = join(process.cwd(), ".handoff");
const ran = process.argv.includes("--ran");
const dry = process.argv.includes("--dry");

const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
const queue = existsSync(join(dir, "queue")) ? readdirSync(join(dir, "queue")) : [];
const log = read(join(dir, "log.md")) ?? "";
const idle = parseIdle(read(join(dir, "idle")));

const d = nextDelay(ran, countPending(queue, log), idle);
if (!dry) writeFileSync(join(dir, "idle"), `${d.idle}\n`);
console.log(`DELAY ${d.delaySec} ${d.reason} idle=${d.idle}`);
