# Modshaven-tool

Local BeamNG.drive mod manager that compares `.zip` files in `MODS_DIR` against MongoDB, displays missing mods, lets you pick/drag images, edit metadata (`name`, `author`, `mod-type`, `brand`, `description`), upload `.zip` files directly to Cloudflare R2, and scan via VirusTotal.

## One-Line Install & Start (Port 3000)

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/meet8141/Modshaven-tool/main/install.sh | bash
```

Custom port (example `4000`):

```bash
curl -fsSL https://raw.githubusercontent.com/meet8141/Modshaven-tool/main/install.sh | bash -s -- --port 4000
```

### Windows (PowerShell)

```powershell
irm https://raw.githubusercontent.com/meet8141/Modshaven-tool/main/install.ps1 | iex
```

Custom port (example `4000`):

```powershell
$env:PORT=4000; irm https://raw.githubusercontent.com/meet8141/Modshaven-tool/main/install.ps1 | iex
```

Once complete, open **http://localhost:3000** (or your chosen port).

## Configuration

The installer creates `.env` from [`.env.example`](.env.example) and auto-detects the default BeamNG `mods` folder. Edit `.env` with your credentials if they were not provided during install:

- `MODS_DIR` — Path to your BeamNG.drive `mods` folder
- `MONGODB_URI` — MongoDB connection URI (plus optional `MONGODB_DB`)
- `UPLOAD_R2_ENDPOINT`, `UPLOAD_R2_ACCESS_KEY_ID`, `UPLOAD_R2_SECRET_ACCESS_KEY`, `UPLOAD_R2_BUCKET_NAME`, `UPLOAD_R2_PUBLIC_URL` — Cloudflare R2 bucket settings
- `VIRUSTOTAL_API_KEY` — VirusTotal v3 API key

## Local Development

```bash
npm install
npm run dev
```
