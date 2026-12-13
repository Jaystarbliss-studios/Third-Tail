# Third Tail — Cloudflare Worker HLS Proxy

This standalone Cloudflare Worker relays live HLS (`.m3u8`) manifests and binary media segments (`.ts`, `.m4s`, `.aac`, `.mp4`, `.key`) with CORS headers and HTTPS upgrade—keeping your web app hosting on the **$0 Free Tier** with zero server-side video proxying.

## Quick Deploy (Cloudflare Dashboard — No CLI Required)

1. Sign in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) and open **Workers & Pages → Create → Create Worker**.
2. Name your worker (for example, `third-tail-proxy`) and click **Deploy**.
3. Click **Edit code**, replace the default code with the full contents of `cloudflare-worker/worker.js`, and click **Deploy**.
4. Copy your live Worker URL (e.g. `https://third-tail-proxy.<your-subdomain>.workers.dev`).

## Alternative: Deploy via Wrangler CLI

```bash
cd cloudflare-worker
npx wrangler deploy worker.js --name third-tail-proxy --compatibility-date 2025-01-01
```

## Connect to Third Tail

Add your Worker URL as an environment variable (no trailing slash):

```bash
VITE_HLS_PROXY_URL="https://third-tail-proxy.yourname.workers.dev"
# Also supported if migrating to Next.js:
NEXT_PUBLIC_HLS_PROXY_URL="https://third-tail-proxy.yourname.workers.dev"
```

## Endpoint Usage

```text
GET https://third-tail-proxy.yourname.workers.dev/?url=<encoded_stream_url>&referer=<optional_encoded_referer>
```

- Automatically blocks `localhost`, loopback, link-local, and RFC1918/ULA private IP ranges.
- Rewrites relative/absolute lines and `URI="..."` attributes (`#EXT-X-KEY`, `#EXT-X-MEDIA`, `#EXT-X-MAP`) inside `.m3u8` manifests so every segment routes back through the Worker.
- Streams binary `.ts` / `.m4s` / `.aac` / `.mp4` / `.key` payloads directly without buffering.
