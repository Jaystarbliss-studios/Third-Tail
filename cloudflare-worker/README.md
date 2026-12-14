# Third Tail — Secured Cloudflare Worker HLS Proxy

This standalone Cloudflare Worker relays approved live HLS (`.m3u8`) manifests and binary media segments (`.ts`, `.m4s`, `.aac`, `.mp4`, `.key`) with CORS headers—keeping your web app hosting on the **$0 Free Tier** with zero server-side video proxying.

## Security Model (Fail-Closed by Default)

To prevent abuse as an open proxy, the Worker **refuses all media relay requests with HTTP `503`** until both `PROXY_AUTH_TOKEN` and `ALLOWED_UPSTREAM_HOSTS` are configured in Cloudflare:

- **Upstream Hostname Allowlist (`ALLOWED_UPSTREAM_HOSTS`)**: Comma-separated list of approved exact hosts or wildcard domains (e.g. `*.amagi.tv,live-hls-apps-aje-fa.getaj.net,*.akamaized.net,test-streams.mux.dev`). Enforced on the initial request, every redirect hop, and every rewritten URI inside `.m3u8` manifests.
- **Request Authentication (`PROXY_AUTH_TOKEN`)**: Shared access secret verified in constant time via `X-Proxy-Token`, `Authorization: Bearer <token>`, or `?token=<token>` (for native HLS).
- **Origin Restriction (`ALLOWED_ORIGINS`, recommended)**: Comma-separated list of permitted browser origins (e.g. `https://thirdtail.netlify.app,http://localhost:3000`).
- **Rate Limiting**: Built-in per-IP fixed-window limiter (`RATE_LIMIT_MAX_REQUESTS`, default `120` per `RATE_LIMIT_WINDOW_MS`, default `60000`), plus optional native Cloudflare `RATE_LIMITER` binding support.
- **SSRF & Redirect Protection**: Blocks `localhost`, loopback, link-local, cloud metadata, and RFC1918/ULA IP ranges, embedded URL credentials, and unsafe redirects (max 3 hops).

## Deploy via Cloudflare Dashboard

1. Sign in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) and open **Workers & Pages → Create → Create Worker**.
2. Name your worker (for example, `third-tail-proxy`) and click **Deploy**.
3. Click **Edit code**, paste the full contents of `cloudflare-worker/worker.js`, and click **Deploy**.
4. Open **Settings → Variables and Secrets** and add:
   - `PROXY_AUTH_TOKEN` (Secret): a strong random token.
   - `ALLOWED_UPSTREAM_HOSTS` (Text): comma-separated approved upstream hostnames (e.g. `*.amagi.tv,live-hls-apps-aje-fa.getaj.net,*.akamaized.net,*.wurl.com,test-streams.mux.dev`).
   - `ALLOWED_ORIGINS` (Text, recommended): your deployed Third Tail app origin(s).
   - Optional: `RATE_LIMIT_MAX_REQUESTS` (`120`), `RATE_LIMIT_WINDOW_MS` (`60000`), `REGION_REQUIRE_AUTH` (`true`).

## Connect to Third Tail

Configure the following environment variables in your Third Tail deployment (never commit real secrets to Git):

```bash
VITE_HLS_PROXY_URL="https://third-tail-proxy.yourname.workers.dev"
VITE_HLS_PROXY_TOKEN="your-worker-proxy-auth-token"
VITE_HLS_PROXY_ALLOWED_HOSTS="*.amagi.tv,live-hls-apps-aje-fa.getaj.net,*.akamaized.net,*.wurl.com,test-streams.mux.dev"
```

## Endpoints

- `GET /?url=<encoded_stream_url>&referer=<optional_encoded_referer>` (requires `PROXY_AUTH_TOKEN` and an approved upstream hostname)
- `GET /region` — returns `{ countryCode, scope: "browser-to-worker", note }` from Cloudflare's `request.cf.country`. This reflects only the incoming browser-to-Worker request and does **not** establish the egress geography seen by upstream media providers when proxying.
