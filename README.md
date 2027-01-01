# AR. Public Portfolio Management (AR. PPM) — admin.abhinavranjan.qzz.io

Private management workspace for **AR. Public Portfolio Management (AR. PPM)**, covering portfolio messages, appointment requests, editable site content, and media uploads.
Vanilla HTML/CSS/JS, no build step. Data stays in your private `data-netlify` repo.

## How it works

```
visitor -> abhinavranjan.qzz.io -> /api/saveContact -> data-netlify/contact_submissions.json
                                                              |
you -> admin.abhinavranjan.qzz.io -> /api/admin-data (checks signed session cookie on the server)
                                          |-- reads  contact_submissions.json   (read only)
                                          '-- writes admin_state.json           (status, notes, soft-delete)
```

- **Messages** = normal contact form entries. **Appointments** = entries whose text starts with
  `APPOINTMENT REQUEST DETAILS` (what the appointment form sends today). Date, reason, phone and notes
  are parsed out of that text.
- Admin changes go to a separate `admin_state.json`, so they can never collide with new submissions.
- "Delete" is a soft delete (hidden from the panel, Undo offered). The raw submission stays in `data-netlify`.

## Security design

- Password is stored only as a **scrypt hash** in a Netlify env var. Nothing secret is in this repo.
- Login issues an **HMAC-signed session cookie**: `__Host-` prefix, `HttpOnly`, `Secure`, `SameSite=Strict`, 8 h expiry.
- **Every data call re-checks the cookie on the server.** Hiding the UI is not the protection.
- Writes also need a custom header and a same-origin `Origin` (CSRF defence).
- The sign-in page remains publicly reachable by design; the login API verifies credentials server-side, issues a signed session cookie, and is edge-limited to five requests per IP per 180 seconds.
- Strict CSP (no inline scripts or styles), `noindex` everywhere, only `/public` is published.
- All visitor text is shown with `textContent`, so hostile HTML in a message stays inert.

## Setup (about 15 minutes)

1. **New private GitHub repo** (e.g. `admin-abhinavranjan`). Unzip, then push the **contents** so that `netlify.toml` and the `public/` folder sit at the repo root (not inside an extra folder). The page Netlify serves is `public/index.html`.
2. **Make your login values** on your own computer (Node 18+):
   ```
   node tools/make-hash.js
   ```
   Type a password of 12+ characters. It prints `ADMIN_PASS_HASH` and `ADMIN_SESSION_SECRET`.
3. **Netlify → Add new site → Import from GitHub** → pick the repo. Build command: none. Publish dir: `public`
   (already set in `netlify.toml`).
4. **Environment variables** (Site configuration → Environment variables; tick "Contains secret values"):

   | Key | Value |
   |---|---|
   | `GITHUB_TOKEN` | fine-grained token, **only** `data-netlify`, Contents: Read and write |
   | `GITHUB_REPO_OWNER` | `ar-abhinavranjan` |
   | `GITHUB_SUBMISSIONS_REPO` | `data-netlify` |
   | `ADMIN_USER` | the username you want |
   | `ADMIN_PASS_HASH` | from step 2 |
   | `ADMIN_SESSION_SECRET` | from step 2 |

   Optional: `SUBMISSIONS_PATH` (default `contact_submissions.json`), `STATE_PATH` (default `admin_state.json`), `GITHUB_BRANCH` (default `main`).
5. **Custom domain:** Netlify → Domain management → Add `admin.abhinavranjan.qzz.io`. Then, where the DNS for
   `abhinavranjan.qzz.io` is managed, add a **CNAME** record: name `admin` → `<your-site>.netlify.app`.
   HTTPS certificate is issued automatically after DNS resolves.
6. **Deploy**, open the site, sign in, and check that your test message from earlier appears.

## Netlify settings (if you connect the repo through the dashboard)

All of this is already in `netlify.toml`, so Netlify fills it in by itself. For reference:

| Setting | Value |
|---|---|
| Base directory | *(empty)* |
| Build command | *(empty)* |
| Publish directory | `public` (main page: `public/index.html`) |
| Functions directory | `netlify/functions` |
| Node version | 20 (`.nvmrc` and `netlify.toml`) |

Files added for hosting: `netlify.toml` (publish dir, functions, `/api/*` routing, security headers),
`public/404.html` (branded not-found page), `public/favicon.svg`, `package.json`, `.nvmrc`.

## Content tab (edit the main site from here)

The **Content** workspace edits curated JSON data files in the main site's repository: achievements, social media, projects, biography/books/podcast details, homepage popup, contact settings, FAQ, Q&A, site configuration, blog listing metadata, and Instagram milestone fallback settings. **Save & publish** commits changes to the main site repo; Netlify then builds and publishes the site.

The editor provides searchable sections, expandable records, add / duplicate / reorder / delete controls, image previews and a media picker, a raw JSON mode, and per-file GitHub history with restore.

Setup: add these environment variables to this admin site, then redeploy.

| Key | Value |
|---|---|
| `SITE_GITHUB_TOKEN` | fine-grained token for **only** the main site repo, Contents: Read and write (mark secret) |
| `SITE_GITHUB_REPO` | the main site repo name |
| `SITE_GITHUB_OWNER` | `ar-abhinavranjan` (optional, defaults to `GITHUB_REPO_OWNER`) |
| `SITE_GITHUB_BRANCH` | `main` (optional) |

Safety rules (enforced on the server, not just in the page):
- Only files listed in `netlify/functions/content-files.json` can be read or written. Add a line there to allow another JSON file.
  `lts_podcasts.json` (private podcast passwords) and raw article HTML are deliberately **not** editable from the workspace.
- `blogs.json` editing changes article listing metadata only; it does not edit the article HTML or create missing article pages.
- Instagram milestone settings are editable, but the public milestone is not a real-time follower count unless the separately configured Instagram API returns a live result.
- No HTML tags, no `javascript:` or `data:` links, size and depth limits, and the top-level structure cannot change.
- Saves are compare-and-swap on the file version, so an old browser tab cannot overwrite newer edits.
- Every save is a normal Git commit. **History** lists recent versions and **Restore** republishes an old one.
- The form editor is generic: it builds fields from whatever is in the file, with Add / Delete / Move / Duplicate for lists.
  **Raw JSON** mode is there for anything unusual.
- First save of a file may reformat whitespace (indentation, blank lines). Content is unchanged.

## Media library

The **Media** tab lists image assets from the public portfolio repository and uploads new achievement / portfolio images through the signed-in admin session. Uploads are limited to PNG, JPEG and WebP, up to 4 MB each. The server checks MIME type against the image file signature, creates a unique filename, and writes only new files beneath `images/achievements/` using the existing `SITE_GITHUB_TOKEN`. It cannot overwrite or delete existing media. After an upload, choose the image from an image field in the Content editor; the resulting public path is saved with that content record when you select **Save & publish**.

The media endpoint uses the same signed session and same-origin write guard as the other admin actions. No additional environment variables are needed beyond the existing main-site GitHub token and repository settings.

## Everyday use

- Tabs: **Overview**, **Messages**, **Appointments** (badges show unread counts).
- Per item: Mark new/read/done, Reply by email, WhatsApp, private note, Delete (with Undo).
- Search, status filters, sort (appointments can sort by appointment date).
- Auto-refreshes every 60 s (`public/config.json` → `refreshSeconds`). Branding and timezone are in the same file.

## Maintenance

- **Sign everyone out / revoke sessions:** change `ADMIN_SESSION_SECRET` and redeploy.
- **Change password:** run `make-hash.js` again, update `ADMIN_PASS_HASH`, redeploy.
- **Self-test:** `npm test` (offline, mocks GitHub).

## Known limits (honest list)

- Login lockout counters live in function memory, so they can reset when Netlify restarts an instance.
  The 700 ms delay and scrypt cost still slow guessing. For stronger protection, put the subdomain behind
  Cloudflare Access or an IP allowlist.
- Appointment fields come from the message text format. If you change `buildFullApptText` in the main site,
  update `parseAppointment` in `netlify/functions/_lib.js` to match.
- Visitor text is stored with `< > " '` escaped by the main site; the panel decodes those for display only.
- The main-site form does not send the phone for plain messages, so message phone is often empty.
