<div align="center">

<h1>Mods Haven — Management Tool</h1>

<p>
  <strong>Admin workspace for BeamNG.drive &amp; Assetto Corsa mods</strong><br />
  Scan local <code>.zip</code> archives, compare against MongoDB, upload to Cloudflare R2, scan with VirusTotal, generate Gemini descriptions, and publish directly to Mods Haven.
</p>

<p>
  <img src="https://img.shields.io/badge/Next.js-16.5-000000?style=for-the-badge&logo=nextdotjs&logoColor=white" alt="Next.js 16.5" />
  <img src="https://img.shields.io/badge/React-19.3-149ECA?style=for-the-badge&logo=react&logoColor=white" alt="React 19.3" />
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4.3" />
  <img src="https://img.shields.io/badge/Material_Design_3-Dark_Theme-A8C7FA?style=for-the-badge&logo=materialdesign&logoColor=062E6F" alt="Material Design 3" />
  <img src="https://img.shields.io/badge/Framer_Motion-15-0055FF?style=for-the-badge&logo=framer&logoColor=white" alt="Framer Motion" />
  <img src="https://img.shields.io/badge/License-MIT-86D999?style=for-the-badge" alt="MIT License" />
</p>

<p>
  <a href="#workspaces">Workspaces</a> •
  <a href="#workflow">Workflow</a> •
  <a href="#quick-start">Quick Start</a> •
  <a href="#environment-variables">Environment</a> •
  <a href="#project-structure">Structure</a> •
  <a href="#scripts--tests">Scripts &amp; Tests</a>
</p>

</div>

---

## Overview

**Mods Haven Management Tool** is a Next.js App Router dashboard built with a **Material Design 3** dark interface, collapsible sidebar navigation (`Ctrl+B` / `Cmd+B`), and smooth page & modal transitions. It connects your local `.zip` mod library with **MongoDB**, **Cloudflare R2**, **VirusTotal**, **Google Gemini**, and the **Mods Haven** publishing API in one place.

---

## Workspaces

<table>
  <thead>
    <tr>
      <th align="left">Workspace</th>
      <th align="left">Route</th>
      <th align="left">Capabilities</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><strong>Local Mods &amp; Upload</strong></td>
      <td><code>/</code></td>
      <td>
        Scans local <code>.zip</code> archives (extracting <code>info.json</code> metadata &amp; preview images), compares canonical download links against MongoDB (<code>Not in DB</code> / <code>In DB</code> / <code>Both</code>), supports List &amp; Card views, hover preview slideshows, bulk local deletion, and an interactive <strong>Mods Directory Settings</strong> folder browser.
      </td>
    </tr>
    <tr>
      <td><strong>Mod Inspector &amp; Publisher</strong></td>
      <td><code>/mods/[id]</code></td>
      <td>
        Full archive inspection, Main &amp; Secondary image selection (from archive or custom drag-and-drop), Gemini AI description generation, Cloudflare R2 multipart upload with live progress, VirusTotal scan lookup, and direct site publishing (<code>car</code>, <code>truck</code>, <code>map</code>, <code>ui</code>, <code>environment</code>, <code>other</code>).
      </td>
    </tr>
    <tr>
      <td>
        <img src="public/mongo.png" height="16" alt="MongoDB" /> <strong>MongoDB Editor</strong>
      </td>
      <td><code>/db</code><br /><code>/db/[id]</code></td>
      <td>
        Browse, search, and filter existing MongoDB mod documents in List or Card view, edit metadata/images/tags/download info, or multi-select and bulk delete records.
      </td>
    </tr>
    <tr>
      <td>
        <img src="public/Cloudflare.svg" height="16" alt="Cloudflare R2" /> <strong>R2 Storage Manager</strong>
      </td>
      <td><code>/r2</code></td>
      <td>
        Inspect Cloudflare R2 bucket objects cross-referenced with MongoDB (<code>All</code>, <code>In DB</code>, <code>in R2</code> orphan filter), drag-and-drop upload files with progress, rename keys, and single or multi-select delete objects.
      </td>
    </tr>
  </tbody>
</table>

---

## Workflow

```mermaid
flowchart LR
  A["Local .zip Folder<br/>(MODS_DIR or UI Picker)"] --> B["Scan & Compare<br/>against MongoDB"]
  B -->|"Not in DB"| C["Mod Detail /mods/[id]"]
  C --> D["Pick Images &<br/>Generate Gemini Copy"]
  C --> E["Upload .zip to<br/>Cloudflare R2"]
  C --> F["Scan via<br/>VirusTotal"]
  D --> G["Publish to<br/>Mods Haven & MongoDB"]
  E --> G
  F --> G
```

---

## Quick Start

### Prerequisites

- **Node.js** 20+ and **npm**
- Access to a **MongoDB** database and **Cloudflare R2** bucket

### Installation & Run

```bash
git clone https://github.com/meet8141/Modshaven-tool.git
cd Modshaven-tool
npm install
```

Create a `.env` file in the project root with your environment variables (see [Environment Variables](#environment-variables)), then start the development server:

```bash
npm run dev
```

Open **[http://localhost:3000](http://localhost:3000)** in your browser.

> [!TIP]
> You do not need to edit `.env` every time your local mods folder changes. Click **Mods Folder** on the **Local Mods & Upload** dashboard to browse folders interactively, create missing directories, validate `.zip` counts live, and save changes immediately (stored locally in `.modshaven-config.json`).

---

## Environment Variables

Configure these in `.env` at the repository root:

<details>
<summary><strong>1. Local Mods &amp; Database</strong> (<code>MODS_DIR</code>, <code>MONGODB_URI</code>)</summary>

| Variable | Required | Description |
| :--- | :---: | :--- |
| `MODS_DIR` | Optional | Default path to your local `.zip` mods folder. Overridden if you save a custom folder in the dashboard UI; falls back to `./mods`. |
| `MONGODB_URI` | Yes | MongoDB connection URI used to compare, browse, edit, and delete mod records. |
| `MONGODB_DB` | Optional | Explicit MongoDB database name override if not embedded in `MONGODB_URI`. |

</details>

<details>
<summary><strong>2. Cloudflare R2 Storage</strong> (<code>UPLOAD_R2_*</code>)</summary>

| Variable | Required | Description |
| :--- | :---: | :--- |
| `UPLOAD_R2_ENDPOINT` | Yes | S3-compatible Cloudflare R2 endpoint URL. |
| `UPLOAD_R2_ACCESS_KEY_ID` | Yes | R2 API token access key ID. |
| `UPLOAD_R2_SECRET_ACCESS_KEY` | Yes | R2 API token secret access key. |
| `UPLOAD_R2_BUCKET_NAME` | Yes | Target R2 bucket name. |
| `UPLOAD_R2_PUBLIC_URL` | Yes | Public base URL for served archive links. |

</details>

<details>
<summary><strong>3. AI, Security &amp; Site Publishing</strong> (<code>GEMINI_*</code>, <code>VIRUSTOTAL_API_KEY</code>, <code>SITE_*</code>)</summary>

| Variable | Required | Description |
| :--- | :---: | :--- |
| `GEMINI_API_KEY` | Optional | Google Gemini API key (also accepts comma-separated `GEMINI_API_KEYS` for round-robin failover or `GOOGLE_GEMINI_API_KEY`). |
| `GEMINI_MODELS` / `GEMINI_MODEL` | Optional | Comma-separated Gemini model override list for description generation. |
| `VIRUSTOTAL_API_KEY` | Optional | VirusTotal v3 API key for archive hash lookup and scanning. |
| `SITE_USERNAME` | Optional | Mods Haven admin account username for direct publishing. |
| `SITE_PASSWORD` | Optional | Mods Haven admin account password for direct publishing. |
| `auth` | Optional | Custom Mods Haven auth base URL (defaults to `https://www.modshaven.com`). |
| `upload` | Optional | Custom Mods Haven upload base URL (defaults to `https://www.modshaven.com`). |

</details>

---

## Project Structure

```text
app/
├── _components/
│   ├── app-sidebar.tsx            # Collapsible Material 3 sidebar + mobile drawer
│   ├── mods-dashboard.tsx         # Local Mods workspace (List/Card, multi-delete)
│   └── mods-dir-editor-modal.tsx  # Interactive folder browser & MODS_DIR editor
├── api/
│   ├── config/mods-dir/           # Inspect, browse, save & reset local mods folder
│   ├── db/mods/                   # MongoDB CRUD & bulk delete endpoints
│   ├── mods/                      # Local scan, preview, R2, Gemini, VT & publish APIs
│   └── r2/                        # Cloudflare R2 listing, upload, rename & bulk delete
├── db/                            # MongoDB browser & document editor (/db, /db/[id])
├── mods/[id]/                     # Mod inspector, image picker & publisher
├── r2/                            # Cloudflare R2 object manager (/r2)
├── layout.tsx & template.tsx      # Root layout, Material 3 theme & page transitions
components/ui/                     # Shared Framer Motion primitives & progress cards
lib/
├── db/                            # Mongoose connection, Mod schema, queries & options
├── mods/                          # Zip scanner, metadata extractor, DB comparator & config
├── publish/                       # Mods Haven auth, image presign & FormData publisher
├── gemini.ts                      # Round-robin Gemini description generator
├── r2.ts                          # S3Client wrapper for Cloudflare R2
└── virustotal.ts                  # VirusTotal v3 client
tests/                             # Node.js unit test suites
```

---

## Scripts & Tests

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Next.js development server (Turbopack) |
| `npm run build` | Build optimized production bundle |
| `npm start` | Start production server |
| `npm run lint` | Run ESLint across the codebase |
| `npx tsc --noEmit` | Run strict TypeScript type checking |

### Running Unit Tests

Unit tests use Node's built-in test runner (`node:test`):

```bash
npx tsc --outDir .next/test-dist --module commonjs --moduleResolution node --esModuleInterop --target es2022 --skipLibCheck tests/db-mods.test.ts tests/site-publish.test.ts tests/mods-compare.test.ts tests/mods-config.test.ts
node --test .next/test-dist/tests/*.test.js
rm -rf .next/test-dist
```

---

## License

Licensed under the [MIT License](LICENSE).
