// Boots ONE Supabase-style edge function inside its own Deno process.
// Usage (done by router.ts): deno run -A bootstrap.ts <file-url-of-index.ts> <port>
//
// Supabase functions call `Deno.serve(handler)` without a port. We replace
// Deno.serve so the function listens on the private port the router picked,
// and we provide the `EdgeRuntime` global that the Supabase runtime exposes.

const [entry, portArg] = Deno.args;
const port = Number(portArg);
if (!entry || !port) {
  console.error("usage: bootstrap.ts <entry-url> <port>");
  Deno.exit(2);
}

// deno-lint-ignore no-explicit-any
type AnyFn = (...a: any[]) => any;
const originalServe = Deno.serve.bind(Deno) as AnyFn;
let served = false;

// deno-lint-ignore no-explicit-any
(Deno as any).serve = (...args: any[]) => {
  // Deno.serve(handler) | Deno.serve(options, handler) | Deno.serve({ handler, ...options })
  // deno-lint-ignore no-explicit-any
  let options: any = {};
  let handler: AnyFn | undefined;
  if (typeof args[0] === "function") {
    handler = args[0];
    options = args[1] ?? {};
  } else {
    options = args[0] ?? {};
    handler = typeof args[1] === "function" ? args[1] : options.handler;
  }
  if (served) {
    console.warn("[functions] Deno.serve called more than once; ignoring the extra call");
  }
  served = true;
  return originalServe(
    {
      ...options,
      port,
      hostname: "127.0.0.1",
      onListen: () => console.log(`[functions] ${entry} listening on 127.0.0.1:${port}`),
    },
    handler,
  );
};

// Supabase edge-runtime global (subset).
// deno-lint-ignore no-explicit-any
(globalThis as any).EdgeRuntime ??= {
  waitUntil(p: Promise<unknown>) {
    Promise.resolve(p).catch((e) => console.error("[functions] waitUntil rejected:", e));
  },
};

// Exit if the router that spawned us goes away (avoid orphans).
const parent = Deno.ppid;
setInterval(() => {
  if (Deno.ppid !== parent) Deno.exit(0);
}, 2000);

await import(entry);

if (!served) {
  console.error(
    `[functions] ${entry} finished loading but never called Deno.serve(). ` +
      "Supabase functions must call Deno.serve(handler).",
  );
}
