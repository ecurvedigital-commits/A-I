# A+I PIMS – Production Personnel Portal

A web app for the studio. Employees report their work once a day; register history, task progress, hours, hurdles, review queues and weekly reports all come from that. It runs on one Windows computer in the office and works without the internet.

## Try it (development)

You need Node.js 22.12 or newer (24 LTS is recommended) and MongoDB Community Server 8.

```powershell
npm install
copy .env.example .env       # then fill in SESSION_SECRET, FILE_ROOTS=C:\dev\pims-data\files, ALLOW_LOCAL_PATHS=true
npm run db:dev               # terminal 1: a separate MongoDB on port 27018
npm run db:init              # terminal 2: once, creates the replica set
npm run seed                 # once: project P001, codes B01, AR, ST, and sample users
npm run dev                  # app on http://localhost:5180
```

Sample users: `admin`, the architects `senior`, `senior2` and `junior`, and `draftsman`. The password for all is `Studio-2026!`. The seed never runs on a database that already has users.

## Test it

```powershell
npm run typecheck
npm test                                # rules, permissions, numbering, files (needs db:dev)
npm run build; npm run test:e2e         # the whole workflow in Microsoft Edge
```

Tests use temporary databases and folders. They do not touch development data.

## Install on the office computer

Do steps 1–3 while the computer has internet, or copy the finished folder (including `node_modules`) from another Windows computer. After that no internet is needed. Do not put the app or its data in OneDrive or any other synced folder.

1. **Install** Node.js 24 LTS, MongoDB Community Server 8 and MongoDB Database Tools (for backups).
2. **Copy** this folder to `C:\pims` and run `npm ci`, then `npm run build`.
3. **Database**, in PowerShell as administrator: `.\scripts\setup-mongodb.ps1`. This makes the service `PIMS-MongoDB` on port 27018, reachable only from this computer.
4. **Certificate**, with the name and address staff will type in the browser:
   `.\scripts\create-certificate.ps1 -Names pims-server,192.168.1.20 -Password "a long password"`
   On each staff computer install `pims-root.cer` under *Trusted Root Certification Authorities* (or use Group Policy). It expires after 2 years; make a new one before that.
5. **Settings**: copy `.env.example` to `.env` and set:
   - `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=443`
   - `SESSION_SECRET`, `HTTPS_PFX`, `HTTPS_PFX_PASSWORD`
   - `FILE_ROOTS=\\fileserver\projects` (network path, not a drive letter) and `ALLOW_LOCAL_PATHS=false`
   - `BACKUP_DIR` on a **second drive**, and `MONGODUMP_PATH`
6. **Service account**: create a Windows account, for example `svc-pims`.
   - File server: **read only** on the project folders. To let the app create standard folders, also give *Create folders* on the projects root. Never give delete or change rights.
   - This computer: read on `C:\pims`; change on `C:\pims-data\app` and on the backup folder. Allow only this account and administrators to read `.env` and the certificate folder.
7. **First administrator**: `npm run create-admin -- admin "Office Admin"`. It prints a one-time password.
8. **Windows service**, as administrator: `npm run service:install`. Then open `services.msc`, choose *PIMS* > *Log On*, enter the service account, and restart the service.
9. **Firewall**, as administrator:
   `New-NetFirewallRule -DisplayName "PIMS" -Direction Inbound -Protocol TCP -LocalPort 443 -RemoteAddress LocalSubnet -Action Allow`
10. Open `https://pims-server` from another computer.

Then, as administrator in the app: check **Settings** (numbering first, it locks after the first number), add **Code lists** and **Users**. An Architect or the administrator creates each project, and the administrator adds the **Project members**. Each project needs two Architects, because nobody can check their own work.

**Update:** make a backup, stop the service, replace the files (keep `.env`), run `npm ci`, `npm run migrate` (it makes its own backup and does nothing when the database is up to date) and `npm run build`, start the service.

## Backup and restore

A backup is made every night at 01:00 to `BACKUP_DIR` and kept for `BACKUP_KEEP_DAYS` days. If it fails, administrators get a message in the Inbox. To make one now: `npm run backup`.

To restore, stop the PIMS service and run `.\scripts\restore.ps1 -Archive D:\pims-backup\pims-....archive.gz`. Test this once after installation. Project files on the file server are **not** part of this backup.

## How it is built

- `shared/` – statuses, allowed status changes (`transitions.ts`), daily report rules and form checks, used by both sides
- `server/src/policies/permissions.ts` – the only permission layer
- `server/src/services/` – the workflow. `transition.ts` is the only code that changes a status, and it writes the audit log
- `server/src/utils/safePath.ts` – keeps every file request inside the project folder
- `client/src/` – the React app

Submitted report entries are never edited. Amendments are stored separately and applied when reading. The app only reads project files; its only write on the file server is making the folders of a new project. If that fails halfway, it removes only the empty folders it has just made.

## Open decisions for the client

| Topic | What the app does now | Where to change it |
|---|---|---|
| Code lists | Classification accepts discipline and deliverable codes | Code lists |
| Project code | G, R or C + project number + year, for example `G1_2026` | `projectCode` in `shared/src/schemas` |
| Task and entry numbers | `G1_2026_DPR_LOGS_01`: one sequence per folder, shared by tasks and entries, from 01 | `numbering.ts` |
| LOGS folder in the Files tab | Lists every task and entry of all folders in the same part (DPR or GFC), newest first | `Projects.tsx` |
| Serial number in projects without DPR and GFC folders | One sequence per project + domain + classification, from 101, never reset | Settings, before the first number |
| Revision names | R0, R1, R2 | Settings |
| Approval authority | Given per person and project; a new project's creator does not get it automatically | Project members |
| Studio Coordinator check | Off | Settings, and a right in Project members |
| Reviewed PDF copy | Deleted when a review cycle closes | Settings |
| Late daily reports | Up to 7 days | Settings |
| Deleting | Administrators delete projects, entries and tasks; an assigner can delete own tasks, an author own unverified entries. Not possible once hours are reported, an entry was reviewed, or a transmittal is issued. Files stay on the server; codes with used numbers are not given out again | `deletions.ts` |
| Location of new projects | Settings, *Projects folder on the office server* (saved in MongoDB). When empty, the first `FILE_ROOTS` entry | Settings |
| New project folders | `<that location>\government projects\2026\72 Name`, with the studio's DPR and GFC folders | Settings |
| Project number in the year folder | Next free number per kind and year; can be changed in the form | New project form |
| Save folder shown on register items | The project folder | Settings |
| Transmittal number | TR-YYYY-NNNN, given at approval | Settings |
| Administrator | Has every right in every project without being a member: create, assign, verify, review, approve, issue, answer hurdles. Can accept or return any task, and can decide a review for the chosen reviewer (the record then names the administrator). Cannot check, approve or accept their own work, and cannot change other people's daily reports | `permissions.ts` |
| Project status | Active, On hold, Closed. New work only in active projects | Code |
| Kinds of work, ways of sending | Short fixed lists | `shared/src/enums.ts` |
| Changing a checked or approved drawing before issue | **Not possible.** The allowed transitions do not include a way back | Needs a decision |
| Assigner leaves the studio | An administrator can accept or return their tasks | `permissions.ts` |
| Project folder browsing | Every project member can browse the project's folder, as needed to choose files | Needs confirmation |
#   A - I  
 