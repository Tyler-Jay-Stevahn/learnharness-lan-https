# LAN HTTPS for LearnHarness (v0.4.0)

> **Version `0.4.0`** — Built and verified for [`amosblomqvist/learnharness`](https://github.com/amosblomqvist/learnharness) **v0.9.0** (`v0.9.0-11-gbf120199`, commit [`bf120199`](https://github.com/amosblomqvist/learnharness/commit/bf120199)). If you report an issue on a newer LearnHarness release, please include your LearnHarness version/commit.
>
> **Important — How Launching Works:** Restarting LearnHarness with `npm run dev` will always start plain HTTP on `http://localhost:3000`. After enabling this plugin once, you start LearnHarness using the plugin's bundled launcher (`node "$HOME/learnharness/data/plugins/lan-https/dist/launch.cjs"`) **instead of `npm run dev`** (put it in your startup script once, and every setting you save in **Settings → LAN HTTPS** loads automatically on restart).

Self-contained local CA, auto-SAN TLS certificate manager, and native HTTPS launcher for [LearnHarness](https://learnharness.ai). Keeps your LearnHarness checkout **100% vanilla** (zero core file edits) while enabling browser secure-context features such as microphone dictation (`getUserMedia`) from other computers on your local network without Tailscale or external proxies.

## Before You Use This (Plain-English Security Note)

Please understand what you are turning on before using this plugin:

1. **Anyone on the same Wi-Fi / network can access LearnHarness:** Launching on your LAN IP (or `0.0.0.0`) makes LearnHarness reachable from other devices on your network. LearnHarness does not have user accounts or a password, so anyone on the same network who knows your IP address and port could view your sessions and use your configured AI API keys. **Only use this on a trusted private network (like home Wi-Fi) — never on public Wi-Fi (coffee shops, hotels, airports).**
2. **What trusting `ca-cert.pem` does:** Installing `ca-cert.pem` tells your browser or operating system to trust HTTPS certificates signed by this host computer. Your private signing key (`ca-key.pem`) stays on your host machine inside `data/tls/` and should **never** be shared with anyone. You can remove the CA from your browser or OS trust store anytime.
3. **Why HTTPS is needed:** Browsers disable microphone access (`getUserMedia`) on non-localhost `http://` addresses, so HTTPS is simply what lets dictation work from a second computer on the same network.

## Features

- **Local CA + auto-SAN leaf certificates:** Generates a reusable local CA (`ca-cert.pem`) and automatically includes `localhost`, `127.0.0.1`, `::1`, your local hostname, all active LAN IPv4 addresses, and any extra hostnames/IPs you configure. If your LAN IP changes, the leaf cert automatically regenerates under the same CA.
- **In-app Settings (`Settings → LAN HTTPS`):**
  - Plain-English informed-consent summary and one-time confirmation gate before generating certificates or copying the launch command.
  - Live HTTPS / secure-context status badge and clickable LAN HTTPS URLs.
  - Certificate inspection (SAN entries, expiration date) and one-click **Generate / Regenerate**.
  - One-click **Download CA cert** (`learnharness-local-ca.pem`) directly from any browser on your LAN (private keys never leave the host).
  - Configurable **Port** (default `6543`), **Bind address** (defaults to your primary LAN IP so Next.js 16 automatically allows `/_next/hmr` with zero edits to `next.config.ts`, or `0.0.0.0` for all interfaces), and **Extra hostnames / IPs** (automatically passed to both certificate SANs and `LH_ALLOWED_HOSTS`).
  - Ready-to-copy HTTPS launch command for your exact LearnHarness path.
- **Insecure-LAN top-bar hint:** When opened over plain `http://` on a non-localhost LAN address, shows a subtle top-bar button linking straight to LAN HTTPS settings.

## Requirements & Tested Baseline

- LearnHarness **0.8.0** or newer.
- Built and verified against [`amosblomqvist/learnharness`](https://github.com/amosblomqvist/learnharness) **v0.9.0** (`v0.9.0-11-gbf120199`, commit [`bf120199`](https://github.com/amosblomqvist/learnharness/commit/bf120199)).
- `openssl` available on `PATH` (preinstalled on Linux and macOS; included with Git for Windows).
- For Option 1 (Prebuilt ZIP): `curl` and `unzip` (Linux/macOS) or PowerShell (Windows).
- For Option 2 (Build from source): `git`, Node.js 22+, and `npm`.

## Installation

Find your LearnHarness **Plugins directory** in LearnHarness under **Settings → Community plugins** (for a standard git clone in your home folder, it is `$HOME/learnharness/data/plugins`).

### Option 1: Install from a Prebuilt Release ZIP (Recommended — no build tools needed)

#### Linux / macOS

Set `PLUGINS_DIR` on the first line if your LearnHarness folder is in a different location, then copy and paste the entire block:

```bash
PLUGINS_DIR="$HOME/learnharness/data/plugins"
mkdir -p "$PLUGINS_DIR"
curl -fsSL "https://github.com/Tyler-Jay-Stevahn/learnharness-lan-https/releases/download/v0.4.0/lan-https-0.4.0.zip" -o /tmp/lan-https.zip
rm -rf "$PLUGINS_DIR/lan-https/dist"
unzip -qo /tmp/lan-https.zip -d "$PLUGINS_DIR"
rm -f /tmp/lan-https.zip
```

#### Windows (PowerShell)

```powershell
$PluginsDir = "$HOME\learnharness\data\plugins"
New-Item -ItemType Directory -Force -Path $PluginsDir | Out-Null
$ZipPath = Join-Path $env:TEMP "lan-https.zip"
Invoke-WebRequest -Uri "https://github.com/Tyler-Jay-Stevahn/learnharness-lan-https/releases/download/v0.4.0/lan-https-0.4.0.zip" -OutFile $ZipPath
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path $PluginsDir "lan-https\dist")
Expand-Archive -Path $ZipPath -DestinationPath $PluginsDir -Force
Remove-Item -Force $ZipPath
```

### Option 2: Build and Install from Source

#### Linux / macOS

Set `PLUGINS_DIR` on the first line if your LearnHarness folder is in a different location, then copy and paste the entire block:

```bash
PLUGINS_DIR="$HOME/learnharness/data/plugins"
mkdir -p "$PLUGINS_DIR"
rm -rf /tmp/learnharness-lan-https
git clone --branch v0.4.0 --depth 1 https://github.com/Tyler-Jay-Stevahn/learnharness-lan-https.git /tmp/learnharness-lan-https
cd /tmp/learnharness-lan-https
npm ci
npm run install:local -- "$PLUGINS_DIR"
cd "$HOME"
rm -rf /tmp/learnharness-lan-https
```

#### Windows (PowerShell)

```powershell
$PluginsDir = "$HOME\learnharness\data\plugins"
New-Item -ItemType Directory -Force -Path $PluginsDir | Out-Null
$BuildDir = Join-Path $env:TEMP "learnharness-lan-https"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $BuildDir
git clone --branch v0.4.0 --depth 1 https://github.com/Tyler-Jay-Stevahn/learnharness-lan-https.git $BuildDir
Push-Location $BuildDir
npm ci
npm run install:local -- "$PluginsDir"
Pop-Location
Remove-Item -Recurse -Force $BuildDir
```

### Enable and Launch Over HTTPS

1. Start LearnHarness once (`npm run dev`), open **Settings → Community plugins**, enable **Community plugins** if it is off, click **Refresh**, and toggle **LAN HTTPS** on. *(If you are updating an already-loaded version, restart LearnHarness first.)*
2. Open **Settings → LAN HTTPS**, read the plain-English security note, check the confirmation box, pick your desired **HTTPS port** / **Bind address** (defaults to `6543` and `Auto — primary LAN IP`), click **Save** if changed, and click **Generate**.
3. Stop `npm run dev` (`Ctrl+C`), and from now on start LearnHarness with this single command (no port or host flags needed — it automatically reads your saved settings on every launch):

```bash
node "$HOME/learnharness/data/plugins/lan-https/dist/launch.cjs"
```

*(Windows PowerShell:)*

```powershell
node "$HOME\learnharness\data\plugins\lan-https\dist\launch.cjs"
```

*(Optional — save it as a one-click launcher script on Linux/macOS so you can run `bash ~/learningharness.sh` every time:)*

```bash
printf '#!/usr/bin/env bash\nexec node "$HOME/learnharness/data/plugins/lan-https/dist/launch.cjs" "$@"\n' > "$HOME/learningharness.sh"
chmod +x "$HOME/learningharness.sh"
```

4. Whenever you change **Port** or any option under **Advanced options** in **Settings → LAN HTTPS** and click **Save**, simply stop and restart that same launcher — your new saved settings take effect automatically.
5. Open the `https://<your-lan-ip>:<port>` address printed in your terminal on this computer or another device on the same network.

### How to Trust the Certificate on Another Computer (Optional)

- **Quick way (nothing to install):** Open `https://<your-lan-ip>:<port>` and click **Advanced → Proceed** past the browser warning once. Everything, including microphone dictation, works immediately.
- **Permanent way (removes the warning forever on a trusted device):** Click **Download CA cert** in **Settings → LAN HTTPS** to save `learnharness-local-ca.pem`, then import it once:
  - **Chrome / Brave / Edge (Linux):** Open `chrome://settings/certificates` (or `brave://settings/certificates`) → **Authorities** → **Import** → select `learnharness-local-ca.pem` → check *"Trust this certificate for identifying websites"* → restart browser.
  - **Firefox (Windows, macOS, Linux):** Open `about:preferences#privacy` → **Certificates → View Certificates → Authorities → Import** → select `learnharness-local-ca.pem` → check *"Trust this CA to identify websites"*.
  - **macOS (Safari / system-wide):** Double-click `learnharness-local-ca.pem` to open **Keychain Access** → double-click **LearnHarness Local CA** → expand **Trust** → set **When using this certificate** to **Always Trust**.
  - **Windows (system-wide):** Rename `learnharness-local-ca.pem` to `learnharness-local-ca.crt` → double-click → **Install Certificate** → **Current User** → **Place all certificates in the following store** → **Trusted Root Certification Authorities** → **Finish**.

Because your server certificate is signed by this CA, you only need to trust it once even if your local network IP changes later. You can remove **LearnHarness Local CA** from your browser or OS trust store anytime.

### Troubleshooting

- **Page partially loads or hangs after replacing a certificate or updating LearnHarness:** Your browser may still be holding cached assets or TLS session state from an earlier certificate. Try opening the address in a **Private / Incognito window**, doing a hard refresh (`Ctrl+Shift+R` / `Cmd+Shift+R`), or clearing browser cache/site data for that address.

### Updating Safely

Re-running either Option 1 or Option 2 replaces **only** `<plugins-directory>/lan-https/dist/` and preserves `<plugins-directory>/lan-https/data/` (your settings and local CA certificates). Restart LearnHarness to load updated code.

## Credits & License

- **Created by:** Designed and implemented 100% by **Antigravity** (Google DeepMind).
- **Plugin license:** **MIT License** (see `LICENSE`).
- **Built for:** [LearnHarness](https://github.com/amosblomqvist/learnharness) (`v0.8.0` / `v0.9.0`, verified on commit `bf120199`).
