# W2 Informatics CRM — Cloudflare edition

Install base, renewals, accounts and follow-ups for the W2 service team, hosted free on
**Cloudflare Pages + D1**, with a one-time `setup.bat` that puts a live dashboard on every
Windows desktop as the wallpaper.

```
public/            the CRM web pages (served by Cloudflare Pages)
  index.html       the CRM (dashboard, install base, accounts, renewals, follow-ups, Add SID)
  login.html       team-password login
  platform.js      connects the pages to the API below
  data.json        targets / invoices / AR snapshot from the W2 Tracker (04.12.2026)
functions/         the server (Cloudflare Pages Functions)
  _middleware.js   login check on every page and API call
  api/login.js, logout.js, me.js
  api/[col]/...    read/save SIDs, follow-ups
  api/wallpaper.js summary numbers for the desktop wallpaper (own secret key)
lib/               shared server code
schema.sql         database table (run once in D1)
desktop/           setup.bat, remove.bat, wallpaper.ps1 for the PCs
```

---

## 1. Put the code on GitHub

1. On github.com create a **private** repository, e.g. `w2-crm`.
2. Upload everything in this folder, keeping the folders as they are
   (Add file → Upload files, drag the whole folder contents in, Commit).

## 2. The database (D1) — already done

The D1 database **w2-crm** (id `e509bbf1-c846-43a9-a56e-4cb15205f1c0`, Asia-Pacific) has been created in your Cloudflare account with its table.
If you ever need to recreate it: **Storage & databases → D1 → Create**, name it `w2-crm`, then paste `schema.sql` into its **Console**.

## 3. Create the website (Pages)

1. **Workers & Pages → Create → Pages → Connect to Git**, pick your `w2-crm` repository.
2. Build settings:
   - Framework preset: **None**
   - Build command: *(leave empty)*
   - Build output directory: **public**
3. Click **Save and Deploy**. You get an address like `https://w2-crm.pages.dev`.

## 4. Connect the database and set the passwords

In the Pages project → **Settings**:

1. **Bindings → Add → D1 database**: Variable name **`DB`**, database **w2-crm**. Save.
2. **Variables and secrets → Add** (choose type *Secret*):

   | Name | Value |
   |---|---|
   | `TEAM_PASSWORD` | the password the team will type to log in |
   | `WALLPAPER_KEY` | a long random code of letters and digits only (e.g. 32 characters) — used by the desktop wallpaper |
   | `WALLPAPER_SHOW_MONEY` | *(optional)* `true` to show target % and receivables on the wallpaper. Leave out to hide money figures. |

3. Go to **Deployments**, open the latest one and click **Retry deployment** so the new settings take effect.

## 5. First login and loading the data

1. Open your `pages.dev` address, type your name and the team password.
2. Go to **Install base → Import from Excel**, pick the cleaned workbook (W2 Tracker FY26-27 - Cleaned.xlsx) and click **Import**. All 228 SIDs go in once; everyone sees them.
3. Share the address and team password with the team. Each person types their own name when logging in —
   it is recorded on every SID and follow-up they add or change.

You can also bulk-add SIDs any time with **Install base → Import from Excel** (a sheet laid out like *Install Base*),
and download everything with **Export to Excel**. Export once a week as a backup.

## 6. Desktop wallpaper on every PC

1. Open `desktop/setup.bat` in Notepad and fill in the two lines at the top:
   ```
   set "CRM_URL=https://w2-crm.pages.dev"
   set "WALLPAPER_KEY=<the same WALLPAPER_KEY you set in Cloudflare>"
   ```
2. Zip `setup.bat` + `wallpaper.ps1` together and share the zip with the team.
3. Each person unzips it and double-clicks **setup.bat** once. No admin rights are needed.
   - The wallpaper changes straight away, then refreshes at every login and every hour.
   - Desktop icons stay readable: the dashboard is drawn on the right-hand side.
   - To undo it, run **remove.bat** — it puts their previous wallpaper back.

If something goes wrong, the reason is in `%LOCALAPPDATA%\W2CRM\log.txt`.

**Common blockers**
- *"Windows protected your PC"* when opening setup.bat → **More info → Run anyway**.
- Company PCs where IT locks the wallpaper (Group Policy) will keep the company wallpaper.
- Some antivirus tools block scripts in the Startup folder; the hourly refresh still works then.

## Changing things later

- **Change the team password:** edit `TEAM_PASSWORD` in Cloudflare and redeploy. Everyone is logged out and must use the new one.
- **Change the wallpaper key:** edit `WALLPAPER_KEY`, then send out a new setup.bat (old PCs stop updating until re-run).
- **Edit the app:** change files in GitHub — Cloudflare redeploys automatically within a minute.
- **New targets / invoice / AR figures:** replace `public/data.json` (ask Claude to regenerate it from the latest tracker).

## Free-plan limits (as of Dec 2026)

- Cloudflare Workers/Pages Free: **100,000 requests a day** shared by pages and API calls. An open CRM tab checks
  for changes once a minute; a wallpaper PC asks once an hour. A team of 20 uses a few thousand a day.
- D1 Free: 5 GB storage and daily read/write caps far above what this CRM needs.
- If you ever outgrow it, the Workers Paid plan starts at $5/month.

## Security notes

- The whole site needs the team password, except `/api/wallpaper`, which needs the wallpaper key and returns only the summary numbers shown on the wallpaper.
- The wallpaper key sits in setup.bat, so anyone with that file could read those summary numbers. Keep money figures off the wallpaper unless that's acceptable.
- Sessions last 30 days per browser and are signed with your team password.
