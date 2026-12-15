# LAN HTTPS for LearnHarness (Beta — v0.3.2)

> **Status: Beta (`v0.3.2`)** — Functional and tested locally, with further testing planned before a `1.0.0` release.

Self-contained local CA, auto-SAN TLS certificate manager, and native HTTPS launcher for [LearnHarness](https://learnharness.ai). Keeps your LearnHarness checkout **100% vanilla** (zero core file edits) while enabling browser secure-context features such as microphone dictation (`getUserMedia`) from other computers on your local network without Tailscale or external proxies.

## Before You Use This (Plain-English Security Note)

Please understand what you are turning on before using this plugin:

1. **Anyone on the same Wi-Fi / network can access LearnHarness:** Launching on your LAN IP (or `0.0.0.0`) makes LearnHarness reachable from other devices on your network. LearnHarness does not have user accounts or a password, so anyone on the same network who knows your IP address and port could view your sessions and use your configured AI API keys. **Only use this on a trusted private network (like home Wi-Fi) — never on public Wi-Fi (coffee shops, hotels, airports).**
2. **What trusting `ca-cert.pem` does:** Installing `ca-cert.pem` tells your browser or operating system to trust HTTPS certificates signed by this host computer. Your private signing key (`ca-key.pem`) stays on your host machine inside `data/tls/` and should **never** be shared with anyone. You can remove the CA from your browser or OS trust store anytime.
3. **Why HTTPS is needed:** Browsers disable microphone access (`getUserMedia`) on non-localhost `http://` addresses, so HTTPS is simply what lets dictation work from a second computer on your home network.

## Why a Plugin + Bundled Launcher?

- Browsers require **HTTPS** (or `localhost`) for `navigator.mediaDevices.getUserMedia` and `AudioWorklet` when connecting from another device on your LAN.
- LearnHarness's built-in same-origin API check (`src/server/desktop-access.ts`) requires Next.js itself to serve HTTPS natively rather than sitting behind an insecure HTTP reverse proxy.
- This plugin manages your local CA and leaf certificates inside the plugin's own `data/tls/` directory and bundles a standalone launcher (`dist/launch.cjs`) that starts vanilla LearnHarness with Next.js native `--experimental-https`.

## Features

- **Local CA + auto-SAN leaf certificates:** Generates a reusable local CA (`ca-cert.pem`) and automatically includes `localhost`, `127.0.0.1`, `::1`, your local hostname, all active LAN IPv4 addresses, and any extra hostnames/IPs you configure. If your LAN IP changes, the leaf cert automatically regenerates under the same CA.
- **In-app Settings (`Settings → LAN HTTPS`):**
  - Live HTTPS / secure-context status badge and clickable LAN HTTPS URLs.
  - Certificate inspection (SAN entries, expiration date) and one-click **Generate / Regenerate certificate**.
  - One-click **Download `ca-cert.pem`** directly from any browser on your LAN (private keys never leave the host).
  - Configurable **Port** (default `6543`), **Bind address** (defaults to your primary LAN IP so Next.js 16 automatically allows `/_next/hmr` with zero edits to `next.config.ts`, or `0.0.0.0` for all interfaces), and **Extra hostnames / IPs** (automatically passed to both certificate SANs and `LH_ALLOWED_HOSTS`).
  - Ready-to-copy HTTPS launch command for your exact LearnHarness path.
- **Insecure-LAN top-bar hint:** When opened over plain `http://` on a non-localhost LAN address, shows a subtle top-bar button linking straight to LAN HTTPS settings.

## Requirements & Tested Baseline

- LearnHarness **0.8.0** or newer.
- Built and tested against [`amosblomqvist/learnharness`](https://github.com/amosblomqvist/learnharness) **v0.8.0** (`v0.8.0-81-gb7e133f7`, commit [`b7e133f7`](https://github.com/amosblomqvist/learnharness/commit/b7e133f7cd89beec2000abd5f5a6d512750fee02)) and verified on **v0.9.0** (`v0.9.0-2-gd09a11ef`, commit [`d09a11ef`](https://github.com/amosblomqvist/learnharness/commit/d09a11ef)).
- `openssl` available on `PATH` (standard on Linux and macOS; included with Git for Windows).

## Installation & Usage

1. Download `lan-https-0.3.2.zip` from Releases and extract it into `<plugins-directory>/lan-https/dist/` so `<plugins-directory>/lan-https/dist/manifest.json` exists.
2. In LearnHarness, open **Settings → Community plugins**, click **Refresh**, and enable **LAN HTTPS**.
3. Open **Settings → LAN HTTPS**, read the plain-English security note, check the confirmation box, generate your local CA/server certificate, and copy the launch command:

```bash
node "<plugins-directory>/lan-https/dist/launch.cjs" --app "<learnharness-directory>" -p 6543
```

4. On another computer on your LAN, open `https://<host-lan-ip>:6543` and either accept the browser warning once or download and trust `ca-cert.pem` from **Settings → LAN HTTPS**.

### Build from source

```bash
npm install
npm run build
npm run install:local -- "<path-to-learnharness-plugins-directory>"
```

To pack a verified release ZIP:

```bash
npm run pack
```

## Credits & License

- **Created by:** Designed and implemented 100% by **Antigravity** (Google DeepMind).
- **Plugin license:** **MIT License** (see `LICENSE`).
- **Built for:** [LearnHarness](https://github.com/amosblomqvist/learnharness) (`v0.8.0`, commit `b7e133f7`).
