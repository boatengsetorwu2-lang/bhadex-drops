export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/api/health") {
      return json({ ok: true, service: "BHADEX DROPS API", mode: "foundation" });
    }

    if (request.method === "GET" && url.pathname === "/api/products") {
      // Products remain empty until verified supplier data and pricing are added.
      return json({ products: [], message: "The catalogue is being prepared." });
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
