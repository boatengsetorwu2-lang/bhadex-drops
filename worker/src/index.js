export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/api/health") {
      return json({ ok: true, service: "BHADEX DROPS API", mode: "foundation" });
    }

    if (request.method === "GET" && url.pathname === "/api/products") {
      // Products remain empty until supplier data, stock, shipping and prices are verified.
      return json({ products: [], message: "The catalogue is being prepared." });
    }

    if (url.pathname === "/api/cj/test") {
      if (request.method !== "POST") {
        return json({ error: "Method not allowed" }, 405);
      }

      // Keep this diagnostic route private with a separate Cloudflare secret.
      const adminSecret = env.CJ_ADMIN_SECRET;
      if (!adminSecret) {
        return json({ error: "CJ connection test is not configured." }, 503);
      }

      const suppliedSecret = request.headers.get("authorization") || "";
      if (suppliedSecret !== `Bearer ${adminSecret}`) {
        return json({ error: "Unauthorized" }, 401);
      }

      if (!env.CJ_API_KEY) {
        return json({ error: "CJ API key is not configured." }, 503);
      }

      try {
        const cjResponse = await fetch(
          "https://developers.cjdropshipping.com/api2.0/v1/authentication/getAccessToken",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ apiKey: env.CJ_API_KEY })
          }
        );

        const result = await cjResponse.json();
        const code = Number(result?.code);
        const tokenData = result?.data;

        if (!cjResponse.ok || ![0, 200].includes(code) || !tokenData?.accessToken) {
          return json({
            ok: false,
            provider: "CJdropshipping",
            error: "CJ authentication was not successful.",
            cjCode: Number.isFinite(code) ? code : null,
            requestId: result?.requestId || null
          }, 502);
        }

        // Never return the access token or refresh token to the caller.
        return json({
          ok: true,
          provider: "CJdropshipping",
          authenticated: true,
          accessTokenExpiryDate: tokenData.accessTokenExpiryDate || null,
          message: "CJ authentication succeeded. Token storage is the next setup step."
        });
      } catch {
        return json({
          ok: false,
          provider: "CJdropshipping",
          error: "Could not reach CJ authentication service."
        }, 502);
      }
    }

    return json({ error: "Not found" }, 404);
  }
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}
