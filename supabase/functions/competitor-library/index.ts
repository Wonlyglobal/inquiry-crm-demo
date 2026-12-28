// Bundle the approved research snapshot only in the private staging directory.
// A build without it must fail. Never commit this file or serve a public fallback.
import catalog from "./catalog.private.json" with { type: "json" };

const headers = {
  "Access-Control-Allow-Origin": "https://crm.foreverdoodle.com",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "private, no-store",
  "Vary": "Origin, Authorization",
};
const deny = (status: number) =>
  Response.json({ error: "Access unavailable" }, { status, headers });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== "POST") return deny(405);
  const authorization = req.headers.get("authorization");
  if (!authorization || !/^Bearer \S+$/i.test(authorization)) return deny(401);
  const base = Deno.env.get("SUPABASE_URL");
  const apikey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!base || !apikey) return deny(503);
  // Query only the caller's own profile under the same JWT and RLS.
  const read = (path: string, method = "GET") =>
    fetch(base + path, {
      method,
      headers: { authorization, apikey, "Content-Type": "application/json" },
      body: method === "POST" ? "{}" : undefined,
      signal: AbortSignal.timeout(7000),
      redirect: "error",
    });
  try {
    const auth = await read("/auth/v1/user");
    if (!auth.ok) return deny(401);
    const actor = await auth.json();
    if (!/^[0-9a-f-]{36}$/i.test(actor?.id) || actor.is_anonymous) {
      return deny(403);
    }
    const profile = await read(
      "/rest/v1/profiles?select=id,role,active,is_test_data,data_environment&id=eq." +
        actor.id,
    );
    if (!profile.ok) return deny(503);
    const rows = await profile.json();
    const me = rows?.[0];
    if (
      !Array.isArray(rows) || rows.length !== 1 || me?.id !== actor.id ||
      me.active !== true || me.is_test_data !== false ||
      me.data_environment !== "production" ||
      !["owner", "sales_manager", "marketing", "sales"].includes(me.role)
    ) return deny(403);
    const controls = await read("/rest/v1/rpc/get_my_risk_controls", "POST");
    if (!controls.ok) return deny(503);
    const risk = await controls.json();
    if (
      risk?.export_suspended !== false || risk?.download_suspended !== false ||
      risk?.sensitive_reveal_suspended !== false
    ) return deny(403);
    return Response.json(catalog, { headers });
  } catch {
    return deny(503);
  }
});
