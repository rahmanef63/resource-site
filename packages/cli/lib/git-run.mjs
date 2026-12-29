import { spawn } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";

const options = ["-c", "core.hooksPath=/dev/null", "-c", "protocol.ext.allow=never",
  "-c", "fetch.unpackLimit=1", "-c", "gc.auto=0"];
const transferCap = 128 * 1024 * 1024;
function gitEnv(allowProtocol) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT:"0", GIT_ALLOW_PROTOCOL:allowProtocol };
  for (const name of ["GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_NAMESPACE"]) delete env[name];
  return env;
}

// A shallow fetch may still contain a large tree. Keep packs in the private
// object store, monitor disk consumption and check again before extraction.
// A polling guard is not a filesystem quota or an exact cap on network bytes.
export function checkObjectBudget(dir, cap = transferCap) {
  let remaining = cap;
  function walk(folder) {
    for (const entry of readdirSync(folder, { withFileTypes:true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) {
        const size = statSync(file, { throwIfNoEntry:false })?.size ?? 0;
        if ((remaining -= size) < 0) throw new Error("Git object storage limit exceeded");
      } else throw new Error("Unexpected entry in temporary Git storage");
    }
  }
  walk(path.join(dir, "objects"));
}

// Git error text can contain the remote URL, user information or helper
// output. Keep only a stable category for the caller's bounded retry policy.
function gitFailure(stderr) {
  if (/couldn't find remote ref|repository not found|\b404\b/i.test(stderr)) {
    return new Error("Git repository or ref not found");
  }
  if (/ETIMEDOUT|ECONNRESET|EAI_AGAIN|socket hang up|50[234]|Could not resolve host|Connection reset|Failed to connect/i.test(stderr)) {
    return new Error("Failed to connect to Git remote");
  }
  return new Error("Git command failed. Check Git and access to the source.");
}

export function runGit(args, { cwd, allowProtocol = "", encoding = "utf8", input,
  maxBuffer = 4 * 1024 * 1024, timeoutMs = 90000 } = {}) {
  return new Promise((resolve, reject) => {
    const group = process.platform !== "win32";
    const child = spawn("git", [...options, ...args], {
      cwd, detached:group, windowsHide:true, env:gitEnv(allowProtocol),
    });
    const out = [], errors = [];
    let bytes = 0, errorBytes = 0, fault;
    function abort(error) {
      if (fault) return;
      fault = error;
      if (!child.pid) return;
      if (group) {
        try { process.kill(-child.pid, "SIGKILL"); return; } catch { /* Exited */ }
      }
      child.kill("SIGKILL");
    }
    const timer = setTimeout(() => abort(new Error("Git time limit exceeded")), timeoutMs);
    const fetch = args[0] === "fetch";
    function check() {
      try { checkObjectBudget(cwd); } catch (error) { abort(error); }
    }
    const monitor = fetch ? setInterval(check, 100) : null;
    child.on("error", () => abort(new Error("Could not start Git")));
    child.stdout.on("data", (data) => {
      if ((bytes += data.length) > maxBuffer) abort(new Error("Git output limit exceeded"));
      else out.push(data);
    });
    child.stderr.on("data", (data) => {
      if ((errorBytes += data.length) > 256 * 1024) abort(new Error("Git diagnostic limit exceeded"));
      else errors.push(data);
    });
    child.stdin.on("error", () => abort(new Error("Could not write to Git"))).end(input);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (monitor) clearInterval(monitor);
      if (fault) return reject(fault);
      if (code !== 0) return reject(gitFailure(Buffer.concat(errors).toString("utf8")));
      if (fetch) {
        try { checkObjectBudget(cwd); } catch (error) { return reject(error); }
      }
      const result = Buffer.concat(out);
      resolve(encoding === "buffer" ? result : result.toString(encoding));
    });
  });
}
