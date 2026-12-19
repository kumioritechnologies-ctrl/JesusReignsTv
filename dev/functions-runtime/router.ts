// Local stand-in for Supabase's edge-functions relay + edge-runtime.
//
// The gateway forwards /functions/v1/<name>/<rest> here as /<name>/<rest>.
// For each function name we lazily start ONE `deno run --watch` child process
// (dev/functions-runtime/bootstrap.ts) that imports
//   supabase/functions/<name>/index.ts      (the real functions)
//   .local/functions-scratch/<name>/index.ts (throwaway/test functions)
// and proxy the request to it, Authorization header and all.
//
// Mirrors Supabase behaviour:
//  * verify_jwt (default true): requests need `Authorization: Bearer <JWT>` signed
//    with the project JWT secret (anon key, service key or a user token all pass).
//    Disable per function in supabase/config.toml:  [functions.<name>] verify_jwt = false
//  * OPTIONS (CORS preflight) is passed straight to the function without a JWT
//    check; the function itself must answer it, exactly like on hosted Supabase.
//  * env: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_DB_URL
//    plus supabase/functions/.env and dev/functions.env (later files win).
//  * Newly added function directories are discovered on the next request; edits
//    hot-reload (deno --watch); env-file / config changes restart the children.

const ROOT = new URL("../../", import.meta.url).pathname.replace(/\/$/, "");
const PORT = Number(Deno.env.get("FUNCTIONS_PORT") ?? "54333");
const DENO = Deno.execPath();
const BOOTSTRAP = new URL("./bootstrap.ts", import.meta.url).pathname;
const FUNCTION_DIRS = [`${ROOT}/supabase/functions`, `${ROOT}/.local/functions-scratch`];
const ENV_FILES = [`${ROOT}/supabase/functions/.env`, `${ROOT}/dev/functions.env`];
const CONFIG_TOML = `${ROOT}/supabase/config.toml`;
const JWT_SECRET = Deno.env.get("JWT_SECRET") ?? "";
const BOOT_TIMEOUT_MS = 30_000; // first boot may download npm:/jsr: deps

if (!JWT_SECRET) {
  console.error("[router] JWT_SECRET is not set");
  Deno.exit(1);
}

type Child = { name: string; entry: string; port: number; proc: Deno.ChildProcess; ready: Promise<void> };
const children = new Map<string, Child>();

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } });

// ---------------------------------------------------------------- helpers
function statMtime(path: string): number {
  try {
    return Deno.statSync(path).mtime?.getTime() ?? 0;
  } catch {
    return -1;
  }
}

function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

function loadFunctionEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const f of ENV_FILES) {
    try {
      Object.assign(env, parseDotenv(Deno.readTextFileSync(f)));
    } catch { /* file absent */ }
  }
  return env;
}

/** Functions with verify_jwt = false in supabase/config.toml */
function noVerifyJwt(): Set<string> {
  const set = new Set<string>();
  let text = "";
  try {
    text = Deno.readTextFileSync(CONFIG_TOML);
  } catch {
    return set;
  }
  let current: string | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/#.*$/, "").trim();
    const sec = line.match(/^\[functions\.("?)([^"\]]+)\1\]$/);
    if (sec) {
      current = sec[2];
      continue;
    }
    if (line.startsWith("[")) {
      current = null;
      continue;
    }
    if (current && /^verify_jwt\s*=\s*false$/.test(line)) set.add(current);
  }
  return set;
}

function findFunction(name: string): string | null {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) return null; // no "_shared", no traversal
  for (const d of FUNCTION_DIRS) {
    for (const file of ["index.ts", "index.js", "index.tsx", "index.mjs"]) {
      try {
        if (Deno.statSync(`${d}/${name}/${file}`).isFile) return `${d}/${name}/${file}`;
      } catch { /* keep looking */ }
    }
  }
  return null;
}

async function verifyJwt(token: string): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(JWT_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
  let ok = false;
  try {
    const header = JSON.parse(new TextDecoder().decode(b64(parts[0])));
    if (header.alg !== "HS256") return false;
    ok = await crypto.subtle.verify("HMAC", key, b64(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return false;
    const payload = JSON.parse(new TextDecoder().decode(b64(parts[1])));
    if (typeof payload.exp === "number" && payload.exp < Date.now() / 1000) return false;
  } catch {
    return false;
  }
  return ok;
}

function freePort(): number {
  const l = Deno.listen({ hostname: "127.0.0.1", port: 0 });
  const port = (l.addr as Deno.NetAddr).port;
  l.close();
  return port;
}

async function waitForPort(port: number, proc: Deno.ChildProcess, timeoutMs: number) {
  let exited = false;
  proc.status.then(() => (exited = true));
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (exited) throw new Error("function process exited during boot");
    try {
      const c = await Deno.connect({ hostname: "127.0.0.1", port });
      c.close();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(`function did not start listening within ${timeoutMs}ms`);
}

// ------------------------------------------------------- child management
let envStamp = "";
function currentEnvStamp() {
  return [...ENV_FILES, CONFIG_TOML].map(statMtime).join(":");
}

function stopChild(name: string) {
  const c = children.get(name);
  if (!c) return;
  children.delete(name);
  try {
    c.proc.kill("SIGTERM");
  } catch { /* already gone */ }
}

function stopAll() {
  for (const name of [...children.keys()]) stopChild(name);
}

function startChild(name: string, entryFile: string): Child {
  const dir = entryFile.replace(/\/[^/]+$/, "");
  const port = freePort();
  const fnEnv = loadFunctionEnv();
  const passthrough = [
    "PATH", "HOME", "DENO_DIR", "DENO_CERT", "DENO_NO_UPDATE_CHECK", "HTTPS_PROXY", "https_proxy",
    "NO_PROXY", "no_proxy", "NPM_CONFIG_REGISTRY", "TZ",
  ];
  const env: Record<string, string> = {};
  for (const k of passthrough) {
    const v = Deno.env.get(k);
    if (v !== undefined) env[k] = v;
  }
  Object.assign(env, {
    SUPABASE_URL: Deno.env.get("SUPABASE_URL") ?? "http://127.0.0.1:54321",
    SUPABASE_ANON_KEY: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    SUPABASE_DB_URL: Deno.env.get("SUPABASE_DB_URL") ?? "",
    SB_EXECUTION_ID: crypto.randomUUID(),
  }, fnEnv);

  const args = ["run", "--allow-all", "--no-prompt", "--watch", "--no-clear-screen"];
  // Per-function deno.json is auto-discovered from cwd; fall back to a shared import map.
  const hasOwnConfig = ["deno.json", "deno.jsonc"].some((f) => statMtime(`${dir}/${f}`) >= 0);
  const sharedImportMap = `${dir}/../import_map.json`;
  if (!hasOwnConfig && statMtime(sharedImportMap) >= 0) args.push("--import-map", sharedImportMap);
  args.push(BOOTSTRAP, `file://${entryFile}`, String(port));

  console.log(`[router] starting function "${name}" (${entryFile}) on port ${port}`);
  const proc = new Deno.Command(DENO, { args, cwd: dir, env, clearEnv: true, stdout: "inherit", stderr: "inherit" }).spawn();
  const child: Child = { name, entry: entryFile, port, proc, ready: waitForPort(port, proc, BOOT_TIMEOUT_MS) };
  proc.status.then((s) => {
    if (children.get(name) === child) {
      console.log(`[router] function "${name}" exited (code ${s.code}); will restart on next request`);
      children.delete(name);
    }
  });
  children.set(name, child);
  return child;
}

// ------------------------------------------------------------------ server
async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const name = url.pathname.split("/")[1] ?? "";
  if (url.pathname === "/_health") return json(200, { ok: true, functions: [...children.keys()] });

  const stamp = currentEnvStamp();
  if (stamp !== envStamp) {
    if (envStamp) console.log("[router] env files / config.toml changed: restarting function processes");
    envStamp = stamp;
    stopAll();
  }

  const entry = findFunction(name);
  if (!entry) {
    stopChild(name);
    return json(404, { code: "NOT_FOUND", message: "Requested function was not found" });
  }

  if (req.method !== "OPTIONS" && !noVerifyJwt().has(name)) {
    const auth = req.headers.get("authorization");
    if (!auth) return json(401, { code: 401, message: "Missing authorization header" });
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (!m || !(await verifyJwt(m[1].trim()))) return json(401, { code: 401, message: "Invalid JWT" });
  }

  let child = children.get(name);
  if (child && child.entry !== entry) {
    stopChild(name);
    child = undefined;
  }
  child ??= startChild(name, entry);
  try {
    await child.ready;
  } catch (e) {
    console.error(`[router] function "${name}" failed to boot:`, e);
    stopChild(name);
    return json(503, { code: "BOOT_ERROR", message: "Function failed to start (please check logs)" });
  }

  const target = `http://127.0.0.1:${child.port}${url.pathname}${url.search}`;
  const headers = new Headers(req.headers);
  headers.delete("host");
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
  // --watch restarts the child on edits; retry briefly while it rebinds.
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(target, { method: req.method, headers, body, redirect: "manual" });
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
    } catch (e) {
      if (attempt >= 50) {
        console.error(`[router] function "${name}" unreachable:`, e);
        return json(502, { code: "WORKER_ERROR", message: "Function unreachable (please check logs)" });
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  Deno.addSignalListener(sig, () => {
    stopAll();
    Deno.exit(0);
  });
}

// Stop children whose function directory was deleted.
setInterval(() => {
  for (const [name, c] of children) {
    if (findFunction(name) !== c.entry) {
      console.log(`[router] function "${name}" was removed; stopping its process`);
      stopChild(name);
    }
  }
}, 3000);

envStamp = currentEnvStamp();
Deno.serve({ hostname: "127.0.0.1", port: PORT, onListen: () => console.log(`[router] listening on 127.0.0.1:${PORT}`) }, handle);
