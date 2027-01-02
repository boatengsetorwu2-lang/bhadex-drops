export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/api/health") {
      return json({ ok: true, service: "BHADEX DROPS API", mode: "foundation" });
    }

    if (request.method === "GET" && url.pathname === "/api/products") {
      return json({ products: [], message: "The catalogue is being prepared." });
    }

    if (url.pathname === "/api/cj/test" || url.pathname === "/api/cj/connect") {
      if (request.method !== "POST") {
        return json({ error: "Method not allowed" }, 405);
      }

      const adminSecret = env.CJ_ADMIN_SECRET;
      if (!adminSecret) {
        return json({ error: "CJ administration is not configured." }, 503);
      }

      const suppliedSecret = request.headers.get("authorization") || "";
      if (suppliedSecret !== `Bearer ${adminSecret}`) {
        return json({ error: "Unauthorized" }, 401);
      }

      if (!env.CJ_API_KEY) {
        return json({ error: "CJ API key is not configured." }, 503);
      }

      const isConnect = url.pathname === "/api/cj/connect";
      if (isConnect && !env.DB) {
        return json({ error: "D1 database binding is not configured." }, 503);
      }
      if (isConnect && !env.CJ_TOKEN_ENCRYPTION_KEY) {
        return json({ error: "Token encryption is not configured." }, 503);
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
          const encryptedTokens = await encryptTokenData(
            {
              accessToken: tokenData.accessToken,
              refreshToken: tokenData.refreshToken
            },
            env.CJ_TOKEN_ENCRYPTION_KEY
          );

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
          error: "CJ connection or secure token storage failed."
        }, 502);
      }
    }

    return json({ error: "Not found" }, 404);
  }
};

async function encryptTokenData(tokenData, secretHex) {
  if (!/^[0-9a-fA-F]{64}$/.test(secretHex)) {
    throw new Error("CJ_TOKEN_ENCRYPTION_KEY must be 64 hexadecimal characters.");
  }

  const keyBytes = new Uint8Array(secretHex.match(/.{2}/g).map(byte => parseInt(byte, 16)));
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(tokenData));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plaintext
  );

  return `v1:${toHex(iv)}:${toHex(new Uint8Array(ciphertext))}`;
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
      "x-content-type-options": "nosniff"
    }
  });
}
