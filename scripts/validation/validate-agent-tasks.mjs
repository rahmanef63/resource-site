import { readFileSync } from "node:fs";
const ledger = JSON.parse(readFileSync(new URL("../../docs/agent-tasks.json", import.meta.url), "utf8"));
const tasks = ledger.tasks;
if (!Array.isArray(tasks) || !tasks.length) throw new Error("Missing tasks");
const byId = new Map();
for (const t of tasks) {
  if (!/^RR-\d{3}$/.test(t.id) || byId.has(t.id)) throw new Error("Invalid/duplicate ID: " + t.id);
  if (!["P0", "P1", "P2"].includes(t.priority) ||
      !["low", "medium", "high"].includes(t.effort) ||
      !t.role || !t.track || !t.description || !t.acceptance ||
      !Array.isArray(t.dependsOn) || !Array.isArray(t.writePaths) || !t.writePaths.length ||
      !t.writePaths.every(p => typeof p === "string" && p && !p.startsWith("/") && !p.split("/").includes("..")) ||
      !["pending", "blocked", "accepted"].includes(t.status)) throw new Error("Invalid task: " + t.id);
  byId.set(t.id, t);
}
const visiting = new Set(), done = new Set();
function visit(id) {
  if (visiting.has(id)) throw new Error("Dependency cycle: " + id);
  if (done.has(id)) return;
  const task = byId.get(id);
  if (!task) throw new Error("Missing dependency: " + id);
  visiting.add(id);
  for (const d of task.dependsOn) visit(d);
  visiting.delete(id);
  done.add(id);
}
for (const id of byId.keys()) visit(id);
const overlaps = (a,b) => a === b || a.startsWith(b.endsWith("/") ? b : b + "/") || b.startsWith(a.endsWith("/") ? a : a + "/");
function dependsOn(id, target, seen = new Set()) {
  if (seen.has(id)) return false;
  seen.add(id);
  return byId.get(id).dependsOn.some(d => d === target || dependsOn(d, target, seen));
}
for (let i=0; i<tasks.length; i++) for (let j=i+1; j<tasks.length; j++) {
  const a=tasks[i], b=tasks[j];
  if (a.writePaths.some(x => b.writePaths.some(y => overlaps(x,y))) && !dependsOn(a.id,b.id) && !dependsOn(b.id,a.id)) {
    throw new Error("Unordered overlapping write scopes: " + a.id + " / " + b.id);
  }
}
console.log("Validated " + tasks.length + " task definitions and dependency graph");
