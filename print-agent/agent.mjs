#!/usr/bin/env node
// CafeOS print agent. Runs on the counter PC, asks the CafeOS server for print jobs and sends the
// raw ESC/POS bytes to the printer. No dependencies: just Node.js 18+.
//
//   node agent.mjs [path/to/config.json]
import { execFile } from "node:child_process";
import { appendFile, readFile, unlink, writeFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Send bytes to a network printer (raw port 9100, the near-universal default). */
function toLan({ host, port = 9100 }, data) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port }, () => socket.end(data));
    socket.setTimeout(8000, () => socket.destroy(new Error(`Printer ${host}:${port} timed out`)));
    socket.on("close", (hadError) => (hadError ? undefined : resolve()));
    socket.on("error", reject);
  });
}

/** Windows: copy the raw bytes to a shared printer, e.g. \\localhost\POS80 */
async function toWindowsShare({ share }, data) {
  const file = path.join(os.tmpdir(), `cafeos-${process.pid}-${Date.now()}.bin`);
  await writeFile(file, data);
  try {
    await new Promise((resolve, reject) =>
      execFile("cmd", ["/c", "copy", "/b", file, share], (err, _out, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve())),
    );
  } finally {
    await unlink(file).catch(() => {});
  }
}

export async function send(target, data) {
  if (target.type === "lan") return toLan(target, data);
  if (target.type === "windows") return toWindowsShare(target, data);
  // "usb" on Linux is a device file such as /dev/usb/lp0; "file" is handy for testing.
  if (target.type === "usb") return writeFile(target.path, data);
  if (target.type === "file") return appendFile(target.path, data);
  throw new Error(`Unknown printer type "${target.type}"`);
}

/** One round for one printer. Returns how many slips were printed. */
export async function poll(server, printer, log = console.log) {
  const headers = { authorization: `Bearer ${printer.token}`, "content-type": "application/json" };
  const res = await fetch(`${server}/api/agent/jobs`, { headers });
  if (!res.ok) throw new Error(res.status === 401 ? "Pairing token rejected: create a new one in Settings → Printers" : `Server replied ${res.status}`);
  const { jobs, printer: info } = await res.json();
  let printed = 0;
  for (const job of jobs) {
    let result = { ok: true };
    try {
      await send(printer, Buffer.from(job.data, "base64"));
      printed++;
      log(`Printed ${job.kind} on ${info.name}`);
    } catch (e) {
      result = { ok: false, error: String(e.message).slice(0, 300) };
      log(`Could not print on ${info.name}: ${e.message}`);
    }
    await fetch(`${server}/api/agent/jobs/${job.id}`, { method: "POST", headers, body: JSON.stringify(result) });
  }
  return printed;
}

async function main() {
  const configPath = process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "config.json");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  const server = String(config.server).replace(/\/$/, "");
  const every = Math.max(1000, config.intervalMs ?? 3000);
  console.log(`CafeOS print agent → ${server}, ${config.printers.length} printer(s)`);

  const complained = new Map();
  for (;;) {
    for (const printer of config.printers) {
      try {
        await poll(server, printer);
        complained.delete(printer.token);
      } catch (e) {
        if (complained.get(printer.token) !== e.message) console.error(e.message); // don't repeat the same error every 3s
        complained.set(printer.token, e.message);
      }
    }
    await new Promise((r) => setTimeout(r, every));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
