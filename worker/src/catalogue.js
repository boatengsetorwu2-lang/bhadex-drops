export async function handleCatalogue(request, env, url) {
  const path = url.pathname;
  const read = path === "/api/admin/cj/search" || path === "/api/admin/cj/product" || path === "/api/admin/products" || path === "/api/admin/orders";
  if ((read && request.method !== "GET") || (!read && request.method !== "POST")) {
    return reply({ error: "Method not allowed" }, 405);
  }
  if (!(await isAdminAuthorized(request, env))) {
    return reply({ error: "Unauthorized" }, 401);
  }
  if (!env.DB) return reply({ error: "D1 database is not configured." }, 503);

  try {
    if (path === "/api/admin/orders" && request.method === "GET") {
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS orders_v2 (
        id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, customer_name TEXT NOT NULL,
        customer_phone TEXT NOT NULL, customer_email TEXT, delivery_address TEXT NOT NULL,
        delivery_region TEXT NOT NULL, items_json TEXT NOT NULL, total_minor INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'GHS', status TEXT NOT NULL DEFAULT 'awaiting_payment_setup',
        payment_status TEXT NOT NULL DEFAULT 'not_configured', tracking_reference TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`).run();
      const result = await env.DB.prepare("SELECT * FROM orders_v2 ORDER BY created_at DESC LIMIT 100").all();
      return reply({ ok: true, orders: (result.results || []).map(order => ({ ...order, items: JSON.parse(order.items_json || "[]") })) });
    }

    if (path === "/api/admin/cj/search") {
      const keyword = (url.searchParams.get("keyword") || "").trim().slice(0, 100);
      const page = Math.min(1000, Math.max(1, Number(url.searchParams.get("page") || 1)));
      if (!keyword) return reply({ error: "Enter a search keyword." }, 400);
      const token = await accessToken(env);
      const endpoint = new URL("https://developers.cjdropshipping.com/api2.0/v1/product/listV2");
      endpoint.searchParams.set("page", String(page));
      endpoint.searchParams.set("size", "20");
      endpoint.searchParams.set("keyWord", keyword);
      const response = await fetch(endpoint, { headers: { "CJ-Access-Token": token } });
      const payload = await response.json();
      if (!response.ok || ![0, 200].includes(Number(payload.code))) {
        return reply({ ok: false, error: "CJ catalogue search failed.", cjCode: payload.code || null }, 502);
      }
      const data = payload.data || {};
      const groups = Array.isArray(data.content) ? data.content : [];
      const nestedItems = groups.flatMap(group => Array.isArray(group.productList) ? group.productList : []);
      const items = nestedItems.length ? nestedItems : (Array.isArray(data.list) ? data.list : []);
      return reply({
        ok: true,
        page,
        total: data.totalRecords || data.total || null,
        products: items.map(item => ({
          supplierProductId: String(item.pid || item.productId || item.id || ""),
          title: String(item.nameEn || item.productNameEn || item.productName || item.title || "CJ product"),
          description: String(item.description || ""),
          imageUrl: String(item.bigImage || item.productImage || item.productImageUrl || item.imgUrl || item.image || (Array.isArray(item.productImageList) ? item.productImageList[0] : "") || ""),
          sku: String(item.sku || item.productSku || ""),
          supplierPrice: item.sellPrice || item.totalPrice || item.price || null
        }))
      });
    }

    if (path === "/api/admin/cj/product") {
      const pid = (url.searchParams.get("pid") || "").trim().slice(0, 200);
      if (!pid) return reply({ error: "CJ product ID is required." }, 400);
      const token = await accessToken(env);
      const endpoint = new URL("https://developers.cjdropshipping.com/api2.0/v1/product/query");
      endpoint.searchParams.set("pid", pid);
      const response = await fetch(endpoint, { headers: { "CJ-Access-Token": token } });
      const payload = await response.json();
      if (!response.ok || ![0, 200].includes(Number(payload.code)) || !payload.data) {
        return reply({ ok: false, error: "CJ product details could not be retrieved.", cjCode: payload.code || null }, 502);
      }
      const product = payload.data;
      return reply({
        ok: true,
        product: {
          id: String(product.pid || pid),
          title: String(product.productNameEn || ""),
          sku: String(product.productSku || ""),
          imageUrl: String(product.bigImage || product.productImage || product.productImageUrl || product.imgUrl || ""),
          supplierPriceUsd: product.sellPrice || null,
          description: String(product.description || ""),
          category: String(product.categoryName || ""),
          variants: Array.isArray(product.variants) ? product.variants.map(v => ({
            id: String(v.vid || ""),
            name: String(v.variantNameEn || v.variantKey || ""),
            sku: String(v.variantSku || ""),
            priceUsd: v.variantSellPrice || null,
            inventories: Array.isArray(v.inventories) ? v.inventories.map(stock => ({
              countryCode: stock.countryCode || "",
              totalInventory: stock.totalInventory || 0,
              verifiedWarehouse: stock.verifiedWarehouse || 0
            })) : []
          })) : []
        }
      });
    }

    if (path === "/api/admin/products" && request.method === "GET") {
      const result = await env.DB.prepare("SELECT * FROM products ORDER BY created_at DESC LIMIT 200").all();
      return reply({ ok: true, products: result.results || [] });
    }

    const body = await request.json();
    if (path === "/api/admin/orders/update") {
      const id = String(body.id || "").trim();
      const status = String(body.status || "").trim();
      const tracking = String(body.trackingReference || "").trim().slice(0, 120);
      const allowed = ["awaiting_payment_setup", "payment_review", "processing", "shipped", "delivered", "cancelled"];
      if (!id || !allowed.includes(status)) return reply({ error: "Choose a valid order status." }, 400);
      await env.DB.prepare("UPDATE orders_v2 SET status=?,tracking_reference=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status, tracking || null, id).run();
      return reply({ ok: true, message: "Order status updated." });
    }

    if (path === "/api/admin/products/import") {
      const supplierId = String(body.supplierProductId || "").trim().slice(0, 200);
      const title = String(body.title || "").trim().slice(0, 200);
      const category = String(body.category || "").trim().toLowerCase();
      const imageUrl = String(body.imageUrl || "").trim();
      const description = String(body.description || "").trim().slice(0, 2000);
      const priceMinor = Number(body.priceMinor);
      if (!supplierId || !title || !["tech", "fashion", "home", "beauty"].includes(category)) {
        return reply({ error: "Supplier ID, title and valid category are required." }, 400);
      }
      if (!Number.isSafeInteger(priceMinor) || priceMinor <= 0) {
        return reply({ error: "Set a selling price in pesewas (GHS × 100)." }, 400);
      }
      if (!/^https:\/\//i.test(imageUrl)) return reply({ error: "A secure HTTPS image URL is required." }, 400);
      const id = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO products (id,title,description,category,price_minor,currency,supplier_product_id,image_url,stock_status,is_published) VALUES (?,?,?,?,?,'GHS',?,?,'unverified',0)")
        .bind(id, title, description, category, priceMinor, supplierId, imageUrl).run();
      return reply({ ok: true, imported: true, published: false, id, message: "Saved as an unpublished draft. Verify stock, supplier cost and Ghana delivery before publishing." }, 201);
    }


    if (path === "/api/admin/products/edit") {
      const id = String(body.id || "").trim();
      const title = String(body.title || "").trim().slice(0, 200);
      const description = String(body.description || "").trim().slice(0, 2000);
      const category = String(body.category || "").trim().toLowerCase();
      const imageUrl = String(body.imageUrl || "").trim();
      const priceMinor = Number(body.priceMinor);
      const stockStatus = String(body.stockStatus || "unverified").trim().toLowerCase();
      if (!id || !title || !["tech", "fashion", "home", "beauty"].includes(category)) return reply({ error: "Product ID, title and a valid category are required." }, 400);
      if (!Number.isSafeInteger(priceMinor) || priceMinor <= 0) return reply({ error: "Enter a valid selling price in pesewas." }, 400);
      if (!/^https:\/\//i.test(imageUrl)) return reply({ error: "A secure HTTPS product image URL is required." }, 400);
      if (!["unverified", "verified"].includes(stockStatus)) return reply({ error: "Stock review must be unverified or verified." }, 400);
      const existing = await env.DB.prepare("SELECT id FROM products WHERE id = ?").bind(id).first();
      if (!existing) return reply({ error: "Product not found." }, 404);
      await env.DB.prepare("UPDATE products SET title=?,description=?,category=?,price_minor=?,image_url=?,stock_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .bind(title, description, category, priceMinor, imageUrl, stockStatus, id).run();
      return reply({ ok: true, id, message: "Product changes saved." });
    }

    if (path === "/api/admin/products/publish") {
      const id = String(body.id || "").trim();
      const publish = body.publish === true;
      if (!id) return reply({ error: "Product ID is required." }, 400);
      const product = await env.DB.prepare("SELECT id,price_minor,image_url,supplier_product_id,stock_status FROM products WHERE id = ?").bind(id).first();
      if (!product) return reply({ error: "Product not found." }, 404);
      if (publish && (!product.price_minor || !String(product.image_url || "").startsWith("https://") || !product.supplier_product_id || product.stock_status !== "verified")) {
        return reply({ error: "Before publishing, an adult supervisor must verify stock and confirm the price, secure image and supplier reference." }, 409);
      }
      await env.DB.prepare("UPDATE products SET is_published = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(publish ? 1 : 0, id).run();
      return reply({ ok: true, id, published: publish });
    }

    if (path === "/api/admin/products/delete") {
      const id = String(body.id || "").trim();
      if (!id) return reply({ error: "Product ID is required." }, 400);
      await env.DB.prepare("DELETE FROM products WHERE id = ? AND is_published = 0").bind(id).run();
      return reply({ ok: true, message: "Unpublished draft deleted if it existed." });
    }
    return reply({ error: "Not found" }, 404);
  } catch (error) {
    return reply({ error: "Catalogue operation failed.", detail: String(error && error.message || "Unknown error").slice(0, 160) }, 502);
  }
}

async function isAdminAuthorized(request, env) {
  const header = request.headers.get("authorization") || "";
  if (env.CJ_ADMIN_SECRET && header === "Bearer " + env.CJ_ADMIN_SECRET) return true;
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
function fromBase64Url(value) {
  const base = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base + "=".repeat((4 - base.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function accessToken(env) {
  if (!env.CJ_TOKEN_ENCRYPTION_KEY) throw new Error("CJ token encryption is not configured.");
  const row = await env.DB.prepare("SELECT encrypted_tokens,access_token_expiry FROM cj_tokens WHERE id=1").first();
  if (!row) throw new Error("Connect CJ before searching.");
  let tokens = await decrypt(row.encrypted_tokens, env.CJ_TOKEN_ENCRYPTION_KEY);
  const expiry = row.access_token_expiry ? Date.parse(row.access_token_expiry) : 0;
  if (!tokens.accessToken || (expiry && expiry < Date.now() + 300000)) {
    const refresh = await fetch("https://developers.cjdropshipping.com/api2.0/v1/authentication/refreshAccessToken", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: tokens.refreshToken })
    });
    const result = await refresh.json();
    if (!refresh.ok || ![0, 200].includes(Number(result.code)) || !result.data || !result.data.accessToken || !result.data.refreshToken) {
      throw new Error("CJ token refresh failed; reconnect CJ.");
    }
    tokens = result.data;
    const encrypted = await encrypt(tokens, env.CJ_TOKEN_ENCRYPTION_KEY);
    await env.DB.prepare("UPDATE cj_tokens SET encrypted_tokens=?,access_token_expiry=?,refresh_token_expiry=?,updated_at=CURRENT_TIMESTAMP WHERE id=1")
      .bind(encrypted, tokens.accessTokenExpiryDate || null, tokens.refreshTokenExpiryDate || null).run();
  }
  return tokens.accessToken;
}

async function encrypt(value, secret) {
  const key = await crypto.subtle.importKey("raw", fromHex(secret), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  return "v1:" + toHex(iv) + ":" + toHex(new Uint8Array(encrypted));
}

async function decrypt(value, secret) {
  const parts = String(value || "").split(":");
  if (parts.length !== 3 || parts[0] !== "v1") throw new Error("Stored CJ token format is invalid.");
  const key = await crypto.subtle.importKey("raw", fromHex(secret), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromHex(parts[1]) }, key, fromHex(parts[2]));
  return JSON.parse(new TextDecoder().decode(plain));
}

function fromHex(value) {
  return new Uint8Array(value.match(/.{2}/g).map(part => parseInt(part, 16)));
}
function toHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "https://bhadex-drops-store.pages.dev",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "Content-Type,Authorization"
    }
  });
}
