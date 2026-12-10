# SVCT Portal — Deployment Guide

Everything in one place: deploying the backend on Vercel, running it 24/7 on the
college PC, and switching on real push notifications.

---

## Part 1 — Deploy the backend on Vercel (recommended)

Works from anywhere (not just campus Wi-Fi), always on, no PC needed.

**How it works:** Vercel runs `server.js` as a serverless function — its disk is
temporary, so data lives in **Upstash Redis** (free tier) instead of `db.json`.
The server auto-detects its mode: with `UPSTASH_REDIS_REST_URL` /
`UPSTASH_REDIS_REST_TOKEN` env vars it uses Upstash; without them it uses the
local `db.json` (development / LAN mode).

### 1. Create the Upstash database (free)

1. Sign up / log in at https://vercel.com (or https://upstash.com).
2. Create a Redis database — choose region **Mumbai** or **Singapore** (closest to India).
3. Copy the **REST API URL** and **token**
   (Upstash console → your database → *REST API* tab).

### 2. Deploy

```bat
cd C:\svct-api
npx vercel login
npx vercel link --yes
npx vercel env add UPSTASH_REDIS_REST_URL production      &:: paste the REST URL
npx vercel env add UPSTASH_REDIS_REST_TOKEN production    &:: paste the token
npx vercel --prod
```

The last command prints your URL, e.g. `https://svct-api-xxxx.vercel.app`.

### 3. Verify

```
GET  https://<your-url>/api/health        → {"ok":true,"storage":"remote","students":6,...}
POST https://<your-url>/api/photos/sync   → pulls Drive photos into the database
```

The first request seeds the database with the six students.

### 4. Point the apps at Vercel

`API_BASE` in each app's `src/services/api.ts` is switched to the Vercel URL
and the three APKs are rebuilt — this is done once the URL exists.

### Notes

- After this, apps talk **only** to Vercel (one copy of the data). Keep the LAN
  `node server.js` for local development only — never run both against different
  stores at the same time.
- Upstash free tier allows 10,000 commands/day. Normal use (apps opened a few
  times a day) fits comfortably; if you approach the limit, raise the student
  poll interval (currently 30 s) or upgrade the Upstash plan.
- Backups: export from the Upstash console. (`db.json` is only used in local mode.)
- The API has no login (as before) — anyone with the URL can read/write. The URL
  is unlisted; treat it like a password.

---

## Part 2 — Run the backend 24/7 (LAN alternative)

The backend is a single Node file: `server.js` (data lives in `db.json` next to it).
It currently runs on the college PC and serves all three apps over the LAN:

```
http://10.140.56.68:4000
```

### 1. One-time setup on the server PC

1. Install **Node.js 18+** (https://nodejs.org).
2. Copy this folder (`server.js`, `db.json`, `package.json`) to the PC, e.g. `C:\svct-api`.
3. Open a terminal in that folder and run:
   ```bat
   npm install
   node server.js
   ```
4. Allow the port through the firewall (admin prompt):
   ```bat
   netsh advfirewall firewall add rule name="SVCT API" dir=in action=allow protocol=TCP localport=4000
   ```

### 2. Make it start automatically and never stop

**Option A — PM2 (recommended, cross-platform):**

```bat
npm install -g pm2
pm2 start server.js --name svct-api
pm2 save
pm2 startup        # prints a command — run the printed command, then reboot once
```

Useful commands: `pm2 logs svct-api`, `pm2 restart svct-api`, `pm2 stop svct-api`.

**Option B — Windows Task Scheduler (no extra tools):**

1. `Win + R` → `taskschd.msc` → Create Task.
2. General: check **Run whether user is logged on or not** and **Run with highest privileges**.
3. Triggers: **At startup** (and optionally **At log on**).
4. Action: Program = `node.exe`, Arguments = `C:\svct-api\server.js`, Start in = `C:\svct-api`.
5. Conditions: uncheck "Start the task only if the computer is on AC power".

### 3. Keep the LAN address stable

The apps hardcode the server address in **one file per app**:

```
svct-portal/src/services/api.ts        →  export const API_BASE = 'http://10.140.56.68:4000'
office staffs/src/services/api.ts
master admin/src/services/api.ts
```

- In your router, give the server PC a **DHCP reservation** (static LAN IP) so `10.140.56.68` never changes.
- If the IP does change, edit `API_BASE` in the three files above and rebuild the APKs.

### 4. Backup

`db.json` is the entire database (students, meals, complaints, PINs, photos).
Copy it somewhere safe regularly — a scheduled copy of the file is enough:

```bat
xcopy /y C:\svct-api\db.json D:\backups\svct-db-%date:~-4%%date:~-7,2%%date:~-10,2%.json
```

### 5. Optional: access from outside the college network

Pick one:

- **Cloudflare Tunnel (free, no public IP needed):**
  1. Install `cloudflared` on the server PC.
  2. `cloudflared tunnel --url http://localhost:4000` → gives a public `https://…` URL.
  3. Point `API_BASE` in the three apps at that URL and rebuild.
- **VPS:** copy `server.js` + `db.json` to any $5/month Linux box, run `node server.js` under PM2, open port 4000, set `API_BASE` to the VPS IP.

---

## Part 3 — Turn on push notifications (Firebase)

### What already works without Firebase

- Admin/staff changes (menu, timings, announcements, complaints, Saturday toggle) are
  written to the backend instantly.
- The student app polls the backend every 30 seconds while it is open and shows a
  **local notification with your custom sound** (`notification_sound.wav`).
- Once Firebase is configured (below), students also receive **true push notifications
  even when the app is closed**, through Expo's push service.

### What you need to do (once)

**Step 1 — Create the Firebase project and Android app**

1. Go to https://console.firebase.google.com → **Add project** (any name, e.g. `svct-portal`).
2. Inside the project: the **Android icon** → register app with:
   - Android package name: **`edu.svct.portal`**
   - (Nickname: SVCT Portal)
3. Download **`google-services.json`**.

**Step 2 — Put `google-services.json` into the student app**

1. Copy the file to `C:\svct\android\app\google-services.json`.
2. In `C:\svct\app.json`, inside `"android"`, add:
   ```json
   "googleServicesFile": "./android/app/google-services.json"
   ```

**Step 3 — Create the push credential (service account key)**

1. Firebase Console → ⚙ **Project settings** → **Service accounts** tab.
2. Click **Generate new private key** → save the JSON file
   (e.g. `C:\Users\shiya\Downloads\service-account.json`).
   Keep it secret — do not share it.

**Step 4 — Upload it to Expo**

```bat
cd C:\svct
npx eas-cli login                 % account: praveenseenu6289 %
npx eas-cli credentials
```

In the interactive menu choose:

```
Android → production → Google Service Account
→ Manage your Google Service Account Key for Push Notifications (FCM V1)
→ Set up a Google Service Account Key … → Upload a new service account key
→ select the service-account.json
```

(Alternatively upload it on https://expo.dev → your project → Credentials → Android → FCM V1 service account key.)

**Step 5 — Rebuild the student APK**

```bat
cd C:\svct\android
.\gradlew.bat assembleRelease
```

Install the new APK on the phone.

**Step 6 — Verify**

1. Open the student app, allow the notification permission prompt.
2. From the master admin app, publish any announcement.
3. The phone should buzz with your custom sound within a few seconds —
   even if the student app is closed.
4. You can also send a test push at https://expo.dev/notifications using the
   app's Expo push token (the app posts it to the backend automatically).

### Troubleshooting push

| Symptom | Fix |
| --- | --- |
| No permission prompt | Android Settings → Apps → SVCT-Portal → Notifications → enable |
| Token fails to register | `google-services.json` missing/not referenced in app.json, or Step 4 not done |
| Sound is default, not custom | The channel is created on first launch — clear app data or reinstall after a sound change |
| Works on Wi-Fi only | Push needs internet; LAN polling only works on campus Wi-Fi |

---

## Quick reference

| Task | Where |
| --- | --- |
| Change menu | Master admin → Menu tab |
| Change timings / booking windows / price | Master admin → Timings tab |
| Saturday working day | Master admin → Dashboard card **or** Office staff → Verify tab |
| Publish announcement | Master admin → Notices tab |
| Server address in apps | `src/services/api.ts` (`API_BASE`) in each app |
| Backend data | Upstash (Vercel mode) or `db.json` (local mode) |
| Custom notification sound | `svct-portal/assets/sounds/notification_sound.wav` |
