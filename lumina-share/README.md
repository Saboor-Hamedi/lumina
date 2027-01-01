# Brinsharp Share (`share.luminatabula.com`)

Tiny serverless static-site host for Brinsharp's 1-click **Share** button.

## Deploy to Vercel (3 steps)

1. **Create a Vercel project** pointing to this `lumina-share` folder (either as its own Git repo or with Root Directory set to `lumina-share`).
2. **Connect Vercel Blob:** In your Vercel project → **Storage** → **Create Database** → **Blob** → **Connect to Project** (this automatically sets `BLOB_READ_WRITE_TOKEN`).
3. **Add Custom Domain:** In Vercel project → **Settings → Domains** → add `share.luminatabula.com`.
   - Your Hostinger CNAME (`share` → `cname.vercel-dns.com`) will verify automatically and issue HTTPS!

### Optional Environment Variables
- `PUBLIC_SHARE_HOST` (optional): defaults to `share.luminatabula.com` (or request host).
- `LUMINA_PUBLISH_TOKEN` (optional): if set, requires `X-Lumina-Token` header on `POST /api/publish`.
