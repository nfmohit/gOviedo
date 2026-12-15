# Live-times relay

TUA's live API doesn't send CORS headers, so a web page on another site can't read it.
A relay fetches it and adds them. The app reads the relay's address from `liveRelay` in
`public/config.json`.

Since December 2026, TUA's bot protection (Imperva) answers data-centre IPs, Cloudflare
Workers included, with a JavaScript challenge page instead of data. Home connections still
get JSON. So the relay now runs at home.

## Home relay (recommended)

Needs an always-on machine at home (Raspberry Pi, NAS, old laptop) with Node 18 or newer.

1. Copy `home-relay.mjs` to it and run `node home-relay.mjs`.
2. Check `http://localhost:8787/estimaciones/5019` shows JSON with `estimaciones`.
3. Publish it over HTTPS with one of these. Both are free and need no open router ports.

   **Tailscale Funnel** (no domain needed, stable address):
   install Tailscale, sign in, then `sudo tailscale funnel --bg 8787`.
   It prints an address like `https://pi.tailXXXX.ts.net`.

   **Cloudflare Tunnel** (needs a domain on your Cloudflare account):
   ```
   cloudflared tunnel login
   cloudflared tunnel create goviedo-relay
   cloudflared tunnel route dns goviedo-relay relay.example.com
   cloudflared tunnel run --url http://localhost:8787 goviedo-relay
   ```
   (`cloudflared tunnel --url http://localhost:8787` also works with no domain, but its
   trycloudflare.com address changes every restart, so it's only good for a quick test.)
4. Set `"liveRelay": "https://<that address>/estimaciones/"` in `public/config.json`.

Keep it running after reboots with systemd (`/etc/systemd/system/goviedo-relay.service`):
```
[Unit]
Description=gOviedo live-times relay
After=network-online.target

[Service]
ExecStart=/usr/bin/node /home/pi/home-relay.mjs
Restart=always
User=pi

[Install]
WantedBy=multi-user.target
```
then `sudo systemctl enable --now goviedo-relay`. `/health` answers `{"ok":true}` for
uptime checks.

## Cloudflare Worker (`worker.js`, no longer works)

Kept for reference in case TUA relaxes its protection. Deploy it in the Cloudflare dashboard
(Workers & Pages, Create Worker, paste `worker.js`) or with `npx wrangler deploy` here.
