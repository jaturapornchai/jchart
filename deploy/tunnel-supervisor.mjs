// Reverse SSH Tunnel Supervisor for https://chart.bcsmethai.com
// Reads JCHART_TUNNEL_SSH, JCHART_TUNNEL_REMOTE_PORT, JCHART_TUNNEL_LOCAL_PORT from .env.local
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envLocalPath = path.join(ROOT, ".env.local");
if (fs.existsSync(envLocalPath)) {
  for (const rawLine of fs.readFileSync(envLocalPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq > 0) {
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      if (!(k in process.env)) process.env[k] = v;
    }
  }
}

const REMOTE_SSH = process.env.JCHART_TUNNEL_SSH || "";
const REMOTE_PORT = process.env.JCHART_TUNNEL_REMOTE_PORT || "13310";
const LOCAL_PORT = process.env.JCHART_TUNNEL_LOCAL_PORT || "3310";

if (!REMOTE_SSH) {
  console.error("Missing JCHART_TUNNEL_SSH in .env.local");
  process.exit(1);
}

let stopping = false;
let activeProc = null;
let rapidFailures = 0;

function cleanupStaleRemotePort() {
  const cmd = `pid=$(ss -ltnpH sport = :${REMOTE_PORT} | grep -o "pid=[0-9]*" | head -1 | cut -d= -f2); [ -n "$pid" ] && ps -o comm= -p "$pid" | grep -q sshd && kill "$pid" && echo "freed stale sshd $pid" || true`;
  const res = spawnSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", REMOTE_SSH, cmd], {
    encoding: "utf8",
  });
  const out = (res.stdout || "").trim();
  if (out) console.log(`[${new Date().toISOString()}] [tunnel] ${out}`);
}

function startTunnel() {
  if (stopping) return;
  const startedAt = Date.now();
  console.log(`[${new Date().toISOString()}] [tunnel] Dialing reverse SSH (127.0.0.1:${REMOTE_PORT} -> 127.0.0.1:${LOCAL_PORT})...`);

  const proc = spawn(
    "ssh",
    [
      "-N",
      "-o",
      "BatchMode=yes",
      "-o",
      "ExitOnForwardFailure=yes",
      "-o",
      "ServerAliveInterval=15",
      "-o",
      "ServerAliveCountMax=3",
      "-R",
      `127.0.0.1:${REMOTE_PORT}:127.0.0.1:${LOCAL_PORT}`,
      REMOTE_SSH,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  activeProc = proc;
  proc.stderr.on("data", (d) => {
    const line = String(d).trim();
    if (line) console.error(`[tunnel:ssh] ${line}`);
  });

  proc.on("exit", (code, sig) => {
    activeProc = null;
    if (stopping) return;
    const elapsedSec = (Date.now() - startedAt) / 1000;
    if (elapsedSec < 10) rapidFailures += 1;
    else rapidFailures = 0;

    console.warn(`[${new Date().toISOString()}] [tunnel] Disconnected after ${elapsedSec.toFixed(1)}s (code=${code}, sig=${sig})`);
    if (rapidFailures >= 3) {
      cleanupStaleRemotePort();
      rapidFailures = 0;
    }
    setTimeout(startTunnel, 5000);
  });
}

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    stopping = true;
    if (activeProc) activeProc.kill();
    process.exit(0);
  });
}

startTunnel();
