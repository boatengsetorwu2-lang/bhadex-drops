import { handleCatalogue } from "./catalogue.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/api/health") {
      return json({ ok: true, service: "BHADEX DROPS API", mode: "foundation" });
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: {
        "access-control-allow-origin": "https://bhadex-drops-store.pages.dev",
        "access-control-allow-methods": "GET,POST,OPTIONS",
        "access-control-allow-headers": "Content-Type,Authorization"
      }});
    }

    if (request.method === "GET" && url.pathname === "/api/products") {
      const result = await env.DB.prepare("SELECT id,title,description,category,price_minor,currency,image_url,stock_status FROM products WHERE is_published=1 ORDER BY created_at DESC").all();
      return json({ ok: true, products: result.results || [] });
    }

    if (request.method === "POST" && url.pathname === "/api/admin/login") {
      try {
        const body = await request.json();
        if (!env.ADMIN_PASSWORD || !env.CJ_ADMIN_SECRET) return json({ error: "Admin login is not configured." }, 503);
        if (typeof body.password !== "string" || body.password !== env.ADMIN_PASSWORD) return json({ error: "Incorrect password." }, 401);
        const session = await createAdminSession(env.CJ_ADMIN_SECRET);
        return json({ ok: true, session, expiresIn: 28800 });
      } catch { return json({ error: "Login request could not be processed." }, 400); }
    }

    if (request.method === "POST" && url.pathname === "/api/orders") {
      try {
        if (!env.DB) return json({ error: "Order storage is unavailable." }, 503);
        const body = await request.json();
        const name = String(body.name || "").trim().slice(0, 100);
        const phone = String(body.phone || "").trim().slice(0, 30);
        const email = String(body.email || "").trim().slice(0, 160);
        const address = String(body.address || "").trim().slice(0, 500);
        const region = String(body.region || "").trim().slice(0, 100);
        const items = Array.isArray(body.items) ? body.items : [];
        if (name.length < 2 || phone.length < 7 || address.length < 8 || region.length < 2) {
          return json({ error: "Enter your name, a valid contact number, delivery address and region." }, 400);
        }
        if (email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return json({ error: "Enter a valid email address or leave it blank." }, 400);
        if (!items.length || items.length > 10) return json({ error: "Your cart must contain between 1 and 10 product types." }, 400);
        await env.DB.prepare(`CREATE TABLE IF NOT EXISTS orders_v2 (
          id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, customer_name TEXT NOT NULL,
          customer_phone TEXT NOT NULL, customer_email TEXT, delivery_address TEXT NOT NULL,
          delivery_region TEXT NOT NULL, items_json TEXT NOT NULL, total_minor INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'GHS', status TEXT NOT NULL DEFAULT 'awaiting_payment_setup',
          payment_status TEXT NOT NULL DEFAULT 'not_configured', tracking_reference TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`).run();
        const ids = [...new Set(items.map(item => String(item.id || "")))];
        if (ids.length !== items.length || ids.some(id => !id || id.length > 80)) return json({ error: "The cart contains an invalid or repeated product." }, 400);
        const placeholders = ids.map(() => "?").join(",");
        const found = await env.DB.prepare(`SELECT id,title,price_minor,currency,image_url FROM products WHERE is_published=1 AND stock_status='verified' AND id IN (${placeholders})`).bind(...ids).all();
        const products = found.results || [];
        if (products.length !== ids.length) return json({ error: "One or more products are no longer available. Refresh the store and try again." }, 409);
        const byId = new Map(products.map(p => [p.id, p]));
        let total = 0;
        const safeItems = items.map(item => {
          const product = byId.get(String(item.id));
          const quantity = Number(item.quantity);
          if (!Number.isInteger(quantity) || quantity < 1 || quantity > 5) throw new Error("Each product quantity must be between 1 and 5.");
          total += Number(product.price_minor) * quantity;
          return { id: product.id, title: product.title, priceMinor: Number(product.price_minor), quantity, imageUrl: product.image_url };
        });
        if (!Number.isSafeInteger(total) || total <= 0 || total > 100000000) return json({ error: "The order total is invalid." }, 400);
        const id = crypto.randomUUID();
        const reference = "BDX-" + crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
        await env.DB.prepare(`INSERT INTO orders_v2
          (id,reference,customer_name,customer_phone,customer_email,delivery_address,delivery_region,items_json,total_minor,currency,status,payment_status)
          VALUES (?,?,?,?,?,?,?,?,?,'GHS','awaiting_payment_setup','not_configured')`)
          .bind(id, reference, name, phone, email || null, address, region, JSON.stringify(safeItems), total).run();
        return json({ ok: true, reference, totalMinor: total, currency: "GHS", status: "awaiting_payment_setup", message: "Your order request has been recorded. Online payment is not enabled yet; please wait for the store to contact you with next steps." }, 201);
      } catch (error) {
        return json({ error: String(error.message || "Your order could not be saved.").slice(0, 180) }, 400);
      }
    }

    if (request.method === "GET" && url.pathname === "/api/order-status") {
      if (!env.DB) return json({ error: "Order tracking is unavailable." }, 503);
      const reference = (url.searchParams.get("reference") || "").trim().toUpperCase();
      const phone = (url.searchParams.get("phone") || "").trim();
      if (!reference || !phone) return json({ error: "Order reference and contact number are required." }, 400);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS orders_v2 (
        id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, customer_name TEXT NOT NULL,
        customer_phone TEXT NOT NULL, customer_email TEXT, delivery_address TEXT NOT NULL,
        delivery_region TEXT NOT NULL, items_json TEXT NOT NULL, total_minor INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'GHS', status TEXT NOT NULL DEFAULT 'awaiting_payment_setup',
        payment_status TEXT NOT NULL DEFAULT 'not_configured', tracking_reference TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`).run();
      const order = await env.DB.prepare("SELECT reference,status,payment_status,tracking_reference,created_at FROM orders_v2 WHERE reference=? AND customer_phone=?").bind(reference,phone).first();
      if (!order) return json({ error: "No matching order was found. Check the reference and contact number." }, 404);
      return json({ ok: true, order });
    }

    if (url.pathname.startsWith("/api/admin/")) {
      return handleCatalogue(request, env, url);
    }

    const cjRoute = ["/api/cj/test", "/api/cj/connect", "/api/cj/status", "/api/cj/refresh"].includes(url.pathname);
    if (cjRoute) {
      const isStatus = url.pathname === "/api/cj/status";
      if ((isStatus && request.method !== "GET") || (!isStatus && request.method !== "POST")) {
        return json({ error: "Method not allowed" }, 405);
      }

      if (!env.CJ_ADMIN_SECRET) {
        return json({ error: "CJ administration is not configured." }, 503);
      }
      if (!(await isAdminAuthorized(request, env))) {
        return json({ error: "Unauthorized" }, 401);
      }

      if (!env.DB) return json({ error: "D1 database binding is not configured." }, 503);
      if (!env.CJ_TOKEN_ENCRYPTION_KEY) {
        return json({ error: "Token encryption is not configured." }, 503);
      }

      try {
        if (isStatus) {
          const row = await env.DB.prepare(
            "SELECT access_token_expiry, refresh_token_expiry, updated_at FROM cj_tokens WHERE id = 1"
          ).first();
          return json({
            ok: true,
            connected: Boolean(row),
            accessTokenExpiryDate: row?.access_token_expiry || null,
            refreshTokenExpiryDate: row?.refresh_token_expiry || null,
            updatedAt: row?.updated_at || null
          });
        }

        if (url.pathname === "/api/cj/refresh") {
          const refreshed = await refreshStoredCjTokens(env);
          if (!refreshed.ok) return json(refreshed, refreshed.status || 502);
          return json(refreshed);
        }

        if (!env.CJ_API_KEY) {
          return json({ error: "CJ API key is not configured." }, 503);
        }

        const isConnect = url.pathname === "/api/cj/connect";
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

        if (!cjResponse.ok || ![0, 200].includes(code) || !tokenData?.accessToken || !tokenData?.refreshToken) {
          return json({
            ok: false,
            provider: "CJdropshipping",
            error: "CJ authentication was not successful.",
            cjCode: Number.isFinite(code) ? code : null,
            requestId: result?.requestId || null
          }, 502);
        }

        if (isConnect) {
          const encryptedTokens = await encryptTokenData({
            accessToken: tokenData.accessToken,
            refreshToken: tokenData.refreshToken
          }, env.CJ_TOKEN_ENCRYPTION_KEY);

          await env.DB.prepare(`
            INSERT INTO cj_tokens (
              id, encrypted_tokens, access_token_expiry, refresh_token_expiry, updated_at
            ) VALUES (1, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              encrypted_tokens = excluded.encrypted_tokens,
              access_token_expiry = excluded.access_token_expiry,
              refresh_token_expiry = excluded.refresh_token_expiry,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            encryptedTokens,
            tokenData.accessTokenExpiryDate || null,
            tokenData.refreshTokenExpiryDate || null
          ).run();

          return json({
            ok: true,
            provider: "CJdropshipping",
            authenticated: true,
            stored: true,
            accessTokenExpiryDate: tokenData.accessTokenExpiryDate || null,
            refreshTokenExpiryDate: tokenData.refreshTokenExpiryDate || null,
            message: "CJ authentication succeeded and tokens were encrypted before being stored."
          });
        }

        return json({
          ok: true,
          provider: "CJdropshipping",
          authenticated: true,
          accessTokenExpiryDate: tokenData.accessTokenExpiryDate || null,
          message: "CJ authentication succeeded."
        });
      } catch {
        return json({
          ok: false,
          provider: "CJdropshipping",
          error: "CJ request or secure token storage failed."
        }, 502);
      }
    }

    return json({ error: "Not found" }, 404);
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(refreshStoredCjTokens(env));
  }
};


async function refreshStoredCjTokens(env) {
  if (!env.DB || !env.CJ_TOKEN_ENCRYPTION_KEY) {
    return { ok: false, error: "CJ token storage is not configured.", status: 503 };
  }

  const row = await env.DB.prepare(
    "SELECT encrypted_tokens FROM cj_tokens WHERE id = 1"
  ).first();
  if (!row) return { ok: false, error: "CJ has not been connected yet.", status: 409 };

  const stored = await decryptTokenData(row.encrypted_tokens, env.CJ_TOKEN_ENCRYPTION_KEY);
  if (!stored.refreshToken) {
    return { ok: false, error: "Stored refresh token is missing.", status: 409 };
  }

  const response = await fetch(
    "https://developers.cjdropshipping.com/api2.0/v1/authentication/refreshAccessToken",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: stored.refreshToken })
    }
  );
  const result = await response.json();
  const code = Number(result?.code);
  const tokenData = result?.data;

  if (!response.ok || ![0, 200].includes(code) || !tokenData?.accessToken || !tokenData?.refreshToken) {
    return {
      ok: false,
      provider: "CJdropshipping",
      refreshed: false,
      error: "CJ token refresh was not successful. Reconnect CJ if the refresh token has expired.",
      cjCode: Number.isFinite(code) ? code : null,
      status: 502
    };
  }

  const encryptedTokens = await encryptTokenData({
    accessToken: tokenData.accessToken,
    refreshToken: tokenData.refreshToken
  }, env.CJ_TOKEN_ENCRYPTION_KEY);

  await env.DB.prepare(`
    UPDATE cj_tokens
    SET encrypted_tokens = ?,
        access_token_expiry = ?,
        refresh_token_expiry = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = 1
  `).bind(
    encryptedTokens,
    tokenData.accessTokenExpiryDate || null,
    tokenData.refreshTokenExpiryDate || null
  ).run();

  return {
    ok: true,
    provider: "CJdropshipping",
    refreshed: true,
    accessTokenExpiryDate: tokenData.accessTokenExpiryDate || null,
    refreshTokenExpiryDate: tokenData.refreshTokenExpiryDate || null,
    message: "CJ tokens were refreshed and encrypted storage was updated."
  };
}

async function createAdminSession(secret) {
  const expires = Math.floor(Date.now() / 1000) + 28800;
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify({ exp: expires, scope: "admin" })));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return payload + "." + toBase64Url(new Uint8Array(signature));
}

async function isAdminAuthorized(request, env) {
  const header = request.headers.get("authorization") || "";
  if (env.CJ_ADMIN_SECRET && header === `Bearer ${env.CJ_ADMIN_SECRET}`) return true;
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const parts = token.split(".");
  if (parts.length !== 2 || !env.CJ_ADMIN_SECRET) return false;
  try {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.CJ_ADMIN_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("HMAC", key, fromBase64Url(parts[1]), new TextEncoder().encode(parts[0]));
    if (!valid) return false;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[0])));
    return payload.scope === "admin" && Number(payload.exp) > Math.floor(Date.now() / 1000);
  } catch { return false; }
}

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function fromBase64Url(value) {
  const base = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base + "=".repeat((4 - base.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function encryptTokenData(tokenData, secretHex) {
  const key = await importEncryptionKey(secretHex, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(tokenData));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plaintext
  );
  return `v1:${toHex(iv)}:${toHex(new Uint8Array(ciphertext))}`;
}

async function decryptTokenData(encrypted, secretHex) {
  const parts = String(encrypted || "").split(":");
  if (parts.length !== 3 || parts[0] !== "v1" || !/^[0-9a-f]{24}$/i.test(parts[1]) || !/^(?:[0-9a-f]{2})+$/i.test(parts[2])) {
    throw new Error("Stored CJ token format is invalid.");
  }
  const key = await importEncryptionKey(secretHex, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromHex(parts[1]) },
    key,
    fromHex(parts[2])
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}

async function importEncryptionKey(secretHex, usages) {
  if (!/^[0-9a-fA-F]{64}$/.test(secretHex || "")) {
    throw new Error("CJ_TOKEN_ENCRYPTION_KEY must be 64 hexadecimal characters.");
  }
  const keyBytes = fromHex(secretHex);
  return crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, usages);
}

function fromHex(hex) {
  return new Uint8Array(hex.match(/.{2}/g).map(byte => parseInt(byte, 16)));
}

function toHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "access-control-allow-origin": "https://bhadex-drops-store.pages.dev",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "Content-Type,Authorization"
    }
  });
}
