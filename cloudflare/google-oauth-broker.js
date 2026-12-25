const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const MAX_FORM_BYTES = 16_384;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function isLoopbackRedirect(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:"
      && (url.hostname === "127.0.0.1" || url.hostname === "localhost")
      && Boolean(url.port)
      && url.pathname === "/api/integrations/oauth/callback"
      && !url.username
      && !url.password
      && !url.search
      && !url.hash;
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/healthz") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
      return json({ ready: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) });
    }

    if (url.pathname !== "/token") return json({ error: "not_found" }, 404);
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      return json({ error: "oauth_not_configured" }, 503);
    }

    const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (contentType !== "application/x-www-form-urlencoded") {
      return json({ error: "unsupported_media_type" }, 415);
    }

    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_FORM_BYTES) {
      return json({ error: "request_too_large" }, 413);
    }

    const form = new URLSearchParams(rawBody);
    const grantType = form.get("grant_type");
    if (form.get("client_id") !== env.GOOGLE_CLIENT_ID) {
      return json({ error: "invalid_client" }, 400);
    }

    if (grantType === "authorization_code") {
      const verifier = form.get("code_verifier") || "";
      if (!form.get("code") || verifier.length < 43 || verifier.length > 128
          || !/^[A-Za-z0-9._~-]+$/.test(verifier)
          || !isLoopbackRedirect(form.get("redirect_uri") || "")) {
        return json({ error: "invalid_authorization_request" }, 400);
      }
    } else if (grantType === "refresh_token") {
      if (!form.get("refresh_token")) return json({ error: "invalid_refresh_request" }, 400);
    } else {
      return json({ error: "unsupported_grant_type" }, 400);
    }

    form.set("client_secret", env.GOOGLE_CLIENT_SECRET);
    const upstream = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: form.toString(),
      redirect: "manual",
    });

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") || "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  },
};
