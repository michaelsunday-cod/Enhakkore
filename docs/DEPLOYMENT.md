# Deployment

Enhakkore is three pieces that have to know about each other:

```
PostgreSQL  (the data)          → Neon     free
apps/api    (Express + Prisma)  → Render   free
apps/web    (Next.js)           → Vercel   free
```

The web app cannot work on its own. Every trip, project and number it shows
comes from the API, and the API gets them from the database.

The Render build creates and updates every table itself. With
`SEED_DEMO_DATA=false`, as in `render.yaml`, it never loads demonstration content.

**Parts A to H are for setting the services up the first time.** The site is
already live. To release a new version, go to
[Releasing a new version](#releasing-a-new-version): it has steps that must be
done **before** merging.

Work through the parts **in order**. Each one gives you something the next one
needs. The click-by-click steps were checked against each site's documentation
in September 2026. The settings and release steps were checked against the code
on 1 January 2027.

---

## Part A · Neon: copy your connection string (5 minutes)

1. Go to <https://console.neon.tech> and sign in.
2. Open your project.
3. Click **Connect**, near the top of the page. A window called
   **Connect to your branch** opens.
4. Leave **Branch**, **Compute**, **Database** and **Role** as they are.
5. Turn the **Connection pooling** switch **OFF**. It is on by default. With it
   off, the address no longer contains `-pooler`.
6. Copy the connection string with the copy button. It starts with
   `postgresql://` and contains your password, beginning `npg_`. If you see
   `****` where the password should be, reveal it first, or use the copy button,
   which copies the real value.
7. On your computer, open `D:\Enhakkore\.env.render` in Notepad. (File Explorer
   → `D:\Enhakkore` → right-click `.env.render` → **Open with** → **Notepad**.)
8. Replace `PASTE_YOUR_NEON_CONNECTION_STRING_HERE` with the string. Save.

> `.env.render` is gitignored, so it cannot be committed. It already contains
> a freshly generated `JWT_SECRET`. The connection string is a password: do not
> paste it into chats, issues or screenshots.

---

## Part B · Vercel: fix the build and get your address (10 minutes)

1. Go to <https://vercel.com> and sign in. Open your **Enhakkore** project.
2. Click **Settings** in the sidebar, then **Build and Deployment**.
3. Under **Framework Settings**, check that **Framework Preset** is **Next.js**.
   Make sure the **Override** switches next to **Build Command**,
   **Output Directory** and **Install Command** are all **off**.
4. Scroll to **Root Directory**. Type `apps/web` and click **Save**.

   > This is what caused your original build error. `apps/web` is the folder
   > whose `package.json` lists Next.js. The repository root does not, and
   > Vercel then fails with "No Next.js version detected".

5. Click **Deployments** in the sidebar. On the top deployment, click the
   **⋯** menu, then **Redeploy**, then **Redeploy** again to confirm.
6. Wait 2–4 minutes until the status says **Ready**.
7. Go back to the project's main page. Under **Domains**, copy the address.
   It looks like `https://enhakkore.vercel.app`.
8. In `.env.render`, replace `PASTE_YOUR_VERCEL_ADDRESS_HERE` with that address.
   Save.

**Check:** open the address. You should see the Enhakkore homepage design with
no trips on it yet. That is expected: the API does not exist yet.

---

## Part C · Render: deploy the API (15 minutes, most of it waiting)

1. Go to <https://render.com> and click **Get Started**. Sign up with
   **GitHub** and approve the access request.
2. In the Render Dashboard, click **+ New**, then **Web Service**.
3. Under **Git Provider**, choose **GitHub**. If `Enhakkore` is not listed:
   1. Click **Configure account** (or **Connect GitHub**). GitHub opens.
   2. Choose your account, **Millar-Dev**.
   3. Select **Only select repositories**, pick **Millar-Dev/Enhakkore**, then
      click **Install** (or **Save**).
   4. You are sent back to Render, and the repository now appears.
4. Click **Enhakkore**, then **Connect**.
5. Fill in the form with these values. The live service may already differ (its
   plan, for example): do not change a live service to match this table.

   | Field | Value |
   |---|---|
   | Name | `enhakkore-api` |
   | Project | leave empty |
   | Language | `Node` |
   | Branch | `main` |
   | Region | **Frankfurt (EU Central)** |
   | Root Directory | leave **empty** |
   | Build Command | `npm install --include=dev && npm run deploy:api` |
   | Start Command | `npm run start --workspace @enhakkore/api` |
   | Instance Type | **Free** |

6. Under **Environment Variables**, click **Add from .env**. Paste the **entire**
   contents of `.env.render` (Notepad: Ctrl+A, then Ctrl+C) and confirm. If
   there is no **Add from .env** button, click **+ Add Environment Variable**
   once per line: the part before `=` is the **Key**, the part after is the
   **Value**. Then check that every name below is there:

   | Setting | Needed |
   |---|---|
   | `NODE_ENV` | Always: `production` |
   | `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGIN` | Always |
   | `SEED_DEMO_DATA` | Always: `false` |
   | `PAYMENT_PROVIDER` | `mock`. No real payments are connected |
   | `MESSAGE_KEYS` | **Always. Without it the API refuses to start** |
   | `MESSAGE_KEY_LEGACY_V1` | When the database holds private messages or message-report evidence saved before the key ring |
   | `TOTP_KEY_LEGACY` | When the database holds two-step sign-in secrets saved before the key ring |
   | `RESEND_API_KEY`, `EMAIL_FROM` | Before real members use the site (Part F) |

   A brand-new, empty database needs no legacy key. How to make and keep these
   keys: [the encryption key plan](MESSAGE-ENCRYPTION-KEY-PLAN.md). Never paste a
   key into a chat, an email or this repository. `render.yaml` does not list
   `MESSAGE_KEYS` or the two legacy keys yet, so they must be added by hand.
7. Open **Advanced**. Set **Health Check Path** to `/api/health`.
8. Click the button at the bottom (**Deploy Web Service**).
9. Watch the log. The first build takes 5–8 minutes. You want to see:

   ```
   [migrate] Empty database — every migration will be applied from the start.
   ```

   and then **Your service is live**. If you see `[api] Refusing to start`, the
   rest of that line names the setting that is missing or wrong.

10. Copy the address at the top of the page, e.g.
    `https://enhakkore-api.onrender.com`.

**Check:** open that address with `/api/health` on the end. You should see
something beginning `{"status":"ok"`.

> You should not need a card for the **Free** instance. If Render asks for
> payment details, stop and ask rather than entering them.

---

## Part D · Vercel: connect the website to the API (5 minutes)

1. Vercel → your project → **Environment Variables** (sidebar).
2. Click **Add Environment Variable**.
3. **Name:** `API_URL`
4. **Value:** your Render address from Part C, e.g. `https://enhakkore.onrender.com`.
   Copy it from the top of your Render service page. Adding `/api` is optional;
   both work.
5. Type: **Config** or **Secret** both work for `API_URL`. **Config** is better:
   the address is not secret, and you will be able to read it back later.
6. Environments: tick **Production** and **Preview**. Click **Save**.
7. **Deployments** → **⋯** on the top deployment → **Redeploy** → **Redeploy**.

   > Required. Vercel only uses a variable in deployments made *after* it was
   > saved.

8. Wait until it says **Ready**.

> **Why `API_URL` and not `NEXT_PUBLIC_API_URL`:** Vercel refuses a
> `NEXT_PUBLIC_` variable created with the **Secret** type, because anything
> named `NEXT_PUBLIC_` is sent to every visitor's browser. The website accepts
> either name. `NEXT_PUBLIC_API_URL` also works if you create it as **Config**.
> Any other name, such as `NEXT_RENDER_API_URL`, is ignored.

> **The website needs only this one variable.** `DATABASE_URL`, `JWT_SECRET`,
> `NODE_ENV`, `PORT` and the rest belong on **Render**, not Vercel. If you
> added them to Vercel, delete them there (**⋯** → **Delete**). They do nothing
> for the website and only widen who can reach your database password.

---

## Part E · Check everything works

1. Open your Vercel address. Trips, impact projects and numbers should appear.
   If the page is slow the first time, wait a minute: Render's free tier sleeps
   after 15 minutes without visitors and takes about a minute to wake up.
2. Click **Sign in** and use your own account. Demonstration accounts are
   refused on the live site.
3. Open **My trips**. If it opens without an error, the database, API, website
   and sign-in are all connected. You are deployed.

---

## Part F · Email (password reset and notices)

The platform sends the **reset link** when someone clicks "Forgot password?",
a **"your password was changed"** notice afterwards, the **6-digit code** that
confirms an email address, and the **invitation and password links** for staff.

**Email must work before a release.** Without it, members cannot confirm their
address, and staff cannot receive invitations or password links.

**Until you do anything, no email is sent.** Password reset still works end to
end in development, where the link is printed to the API log. On Render the log
says only `[email] not sent — no email provider configured`: no address, no
subject and no link, because subjects carry sign-in, reset and verification
codes, and a code or link in hosting logs would let anyone who can read them
take over the account.

### Turning email on

1. Create a free account at <https://resend.com> (100 emails a day, 3,000 a
   month).
2. Create an **API key** with sending access.
3. Render → your service → **Environment** → add `RESEND_API_KEY` with the key
   → **Save and deploy**.

At this point, emails reach **only the address you signed up to Resend with**.
That is Resend's rule for its shared test sender, and it is enough to try the
flow on your own account.

### Emailing real users: needs your own domain

1. Buy a domain (e.g. `enhakkore.com`).
2. In Resend → **Domains** → add it, then add the DNS records Resend shows you at
   your domain provider. Wait for the domain to show as verified.
3. On Render, add `EMAIL_FROM` → `Enhakkore <hello@enhakkore.com>` (any address
   at your verified domain) → **Save and deploy**.

### Email verification at sign-up

Every new account is emailed a 6-digit code (subject "123456 is your Enhakkore
email code"). The member types it on My Account (website) or the Me screen (app).
Codes last 30 minutes; one email a minute and five an hour per account; five wrong
codes retire a code and the member asks for a new one.

**Paying, hosting and voting need a confirmed email address.** Sign-up, browsing
and ordinary chat do not. While email is off, no code is delivered, so an
unconfirmed member cannot do those three things. Accounts made before this change
start unconfirmed and are asked the first time they try one of them.

Before release, check in Resend that the domain used in `EMAIL_FROM` shows as
**Verified** (its DKIM, SPF and return-path records all green), then sign up a
test account at an outside address (e.g. Gmail) and confirm the code arrives in
the inbox, not spam. A DMARC record (`_dmarc` TXT) with at least `p=none` helps
inbox placement; tighten it later once delivery is steady.

Email links point at `APP_URL`, which defaults to your first `CORS_ORIGIN` (your
Vercel address). When the website moves to its own domain, update
`CORS_ORIGIN`, or set `APP_URL` explicitly.

---

## Part G · Uploads (trip photos and verification documents)

Operators upload cover photos and gallery photos for their trips, travellers
upload a profile photo, and operators attach their business documents when they
apply for verification.

**Until you do anything, uploaded files are written to the API's own disk, with
a copy in the database.** Render replaces the disk on every deploy; the database
copy keeps those files available. Connecting Cloudinary keeps new files out of
the database, which has limited space.

### Creating the account (5 minutes)

1. Go to <https://cloudinary.com> and click **Sign up for free**. No card is
   asked for.
2. Choose **Programmable Media** when it asks what you are building.
3. You land on the dashboard. At the top is **Product Environment Credentials**
   with three values: **Cloud name**, **API Key** and **API Secret**. Click the
   eye icon to reveal the secret.
4. Keep that tab open — the next step needs all three.

### Connecting it (5 minutes)

1. Render → your API service → **Environment**.
2. Add three variables, pasting each value exactly:
   - `CLOUDINARY_CLOUD_NAME`
   - `CLOUDINARY_API_KEY`
   - `CLOUDINARY_API_SECRET`
3. **Save and deploy**, and wait for the deploy to finish.

That is all. The site switches over on its own — there is no setting to change
in the code, and nothing to configure in Cloudinary itself.

### Checking it worked

1. Sign in as an operator and start creating a trip.
2. At **Cover photo**, choose a photo. A progress bar runs, then the photo
   appears.
3. In Cloudinary → **Media Library**, there is now a folder `enhakkore/trips`
   containing it.

### What is private and what is not

- **Trip photos and profile photos** are public. They are meant to be seen, and
  are delivered resized and in a modern format so a phone photo does not reach
  visitors at its original weight.
- **Verification documents** are private. They are stored so that they have no
  working public address at all. The only way to open one is through the site,
  as the operator who uploaded it or as an administrator reviewing it, and the
  link that produces stops working after ten minutes.

### Cost

The free plan gives 25 credits a month, where one credit is 1GB of storage, 1GB
of traffic, or 1,000 image transformations. For a site with a few hundred trip
photos this is not close to the limit. Cloudinary does not cut service off at
the line — it contacts you about upgrading.

---

## Part H · AI features (optional)

The old "Ask Enhakkore" question box is no longer on the site. An Anthropic key
is now used by the **API** for Nia's conversation features and the staff writing
assistant. Without it, Nia only searches and lists results. Photos are never
checked automatically; they rely on member reports.

To connect it: Render → your API service → **Environment** → add
`ANTHROPIC_API_KEY` → **Save and deploy**. Do not add it to Vercel. Use is charged
by Anthropic. The privacy policy should describe what is sent before this is
switched on for members.

---

## Releasing a new version

**Merging into `main` is the release.** It starts the API deploy, the database
changes and the website publication. It needs the owner's explicit approval for
that exact version.

### Settle these first

The answers are not in the repository. **Do not release while one is open.**

| Blocker | Who |
|---|---|
| Is an old `MESSAGE_ENCRYPTION_KEY` set on the live API, and in what format? If not, which `JWT_SECRET` were the old values saved with? | Owner |
| **Partly settled:** the owner alone holds both offline backup copies. Still open: who creates the keys, how and where the copies are kept (not to be written here), when this is done, and who can see the live setting | Owner |
| Does live data include private messages, report evidence or two-step secrets in the old format? Until known, treat both legacy keys as needed | Owner, with technical help |
| How long are database backups kept, and has a restore been tested? | Owner, with technical help |
| Does Render wait for the GitHub tests before deploying? `render.yaml` sets `autoDeploy: true` and no wait; the live setting may differ | Technical |
| Does email reach ordinary addresses from the live API? | Owner, with technical help |
| Can the previous API run safely on the changed database? Not tested | Technical |
| Who decides whether to restore a backup, and how much lost data is acceptable? | Owner |
| Where will the re-encryption job run? | Technical, then owner |

### Before merging

1. Confirm that every test has passed on the exact commit to be released.
2. List the migrations that are waiting, and read each one.
3. Prepare the encryption keys. The owner makes sure both offline copies are safe
   **before** the keys go live ([plan](MESSAGE-ENCRYPTION-KEY-PLAN.md), sections 3
   and 4). If both copies and the live setting are lost, encrypted messages and
   two-step sign-in secrets cannot be read again by anyone.
4. Back up the live database. Write down the time, and which keys the backup needs.
5. Restore that backup to a **separate** database, never over the live one.
6. On that copy, run the migrations, then the key check (plan, section 4, step 5).
   **Stop if any value cannot be read.**
7. Set the new keys on the live API. Keep the old `JWT_SECRET` and, if it is set,
   `MESSAGE_ENCRYPTION_KEY` unchanged: the version still running needs them.
   Saving settings in Render can restart or redeploy the service, so this step
   needs the owner's approval too.
8. Ask the owner for the final approval.

### What happens after the merge

Two things start separately, and neither waits for the other in the repository's
own settings:

- **API (Render).** Builds the code → applies migrations → loads missing starting
  content → starts the new API.
- **Website (GitHub, then Vercel).** Runs the tests → publishes the website if
  they pass. It does **not** check that the new API started.

So the database and API can change before the tests finish, or even if they fail.
For a while the old website may use the new API, or the new website the old API.

### Check straight away

1. `GET /api/health` shows the new commit as `version`, and keeps answering for a
   few minutes. The check for missing legacy keys runs just after start-up, so the
   API can answer briefly and then stop.
2. The Render log has no line starting `[api] Refusing to start` and no
   `Could not check for values that need a legacy encryption key`.
3. An old private message can be read, and a new one can be sent and read.
4. Someone with two-step sign-in can sign in with a code.
5. A confirmation email arrives at an ordinary address.

### If a step fails

| What failed | What has already changed | What to do |
|---|---|---|
| Code build | Nothing in the database | Fix it and release again |
| A migration | Earlier migrations stay. The failed one is recorded, and later deploys can stop at it. Automatic recovery covers only the first migration, `0_init` | Stop. Have the failed migration examined before any new deploy. Never mark it as applied by guessing |
| Starting content (seed or bootstrap) | All migrations stay, and so do the content steps that finished | Fix it and release again |
| API start | All database changes stay | Read the log. A missing key is corrected in the settings |
| Tests | The website is not published. The API and database may already have changed | Decide at once whether to correct the code or the API |
| Website publication | The API and database have changed | Publish again from GitHub Actions |

When a build or start fails, Render should keep the previous API running. Check
`/api/health` rather than assuming it.

The previous API was tried on the changed database on 1 January 2027, with
throwaway test data only:

- **It runs.** Sign-in, booking, payment records, ticket check-in and private
  messages worked on the four added migrations.
- **It is not safe once the new features have been used.** It let in 4 people
  where only 1 ticket was still valid, sold more tickets than an event had
  places, did not show money owed back, and could not sign in members who had set
  up two-step sign-in on the new version.

So the previous API may keep running only until the new version has been used. The
test did not cover QR scanning, background jobs, many people at once, real phones
or live data.

### Going back, and its limits

- **Website.** Vercel's **Instant Rollback** puts the previous website back. It
  changes neither the API nor the database, so check that the two still match.
- **API, if the new version never accepted visitors.** The previous version can
  stay, within the limits above.
- **API, once the new version has been used: do not go back to a version without
  the key ring.** The old version shows stored code in place of new messages, and
  cannot check the authenticator codes of anyone whose secret was saved by the new
  version. Keep the key-ring version and release a correction. The owner chose
  this on 1 January 2027: **fix forward only**.
- **Database.** There are no undo migrations. The only full way back is a backup,
  and restoring one **loses everything saved after it was made**: accounts,
  messages, bookings and payment records. Only the owner can decide that.

There is no rollback that safely undoes everything. The backup and the rehearsal
on a copy are the real protection.

---

## If something goes wrong

| What you see | Cause | Fix |
|---|---|---|
| Vercel: "No Next.js version detected" | Root Directory is not `apps/web` | Part B step 4, then redeploy |
| Vercel: "Can't resolve '@enhakkore/shared'" | Old settings or an old commit | Check Root Directory is `apps/web`, then redeploy the newest deployment |
| Render log: `prisma: not found` or `tsc: not found` | Build Command missing `--include=dev` | Render → Settings → Build Command, copy it again from Part C |
| Render log: `P1001 Can't reach database server` | Wrong or placeholder connection string | Part A again, then Render → **Environment** → edit `DATABASE_URL` → **Save, rebuild, and deploy** |
| Render log mentions `channel_binding` | Connection option not supported | Delete `&channel_binding=require` from `DATABASE_URL` and save |
| Render: `JWT_SECRET is still the development placeholder` | Variables not added | Part C step 6 |
| Render: `[api] Refusing to start. Encryption keys are not set up correctly` | `MESSAGE_KEYS` is missing or badly formed, or a legacy key is not a 32-byte key in standard base64 | Correct the named setting: [encryption key plan](MESSAGE-ENCRYPTION-KEY-PLAN.md) |
| Render: `[api] Refusing to start: … but MESSAGE_KEY_LEGACY_V1 is not set` (or `TOTP_KEY_LEGACY`) | The database holds values saved with the old key | Set that legacy key. Never make up a new one for it |
| Old messages show `[This message could not be decrypted]` | The key they were saved with is missing or wrong | Put the right key back. Do not run the re-encryption job |
| Website loads but shows no trips, or sign-in says "We could not reach Enhakkore" | `API_URL` missing, misspelled, pointing at the wrong address, or not redeployed | Part D, including the redeploy. Check the address matches your Render page exactly |
| Vercel refuses a `NEXT_PUBLIC_…` name | That name cannot be a **Secret**, or a variable with that name already exists | Name it `API_URL` instead (Part D) |
| `API_URL` is set correctly but the site still calls a wrong address | An older build is still live | `API_URL` takes priority over any leftover `NEXT_PUBLIC_API_URL`, but only in builds made after it was added: redeploy. Delete leftover `NEXT_PUBLIC_…` variables so they cannot confuse anyone later |
| Pages load but sign-in fails on a long address like `enhakkore-abc123-….vercel.app` | That is a one-off deployment address. Render only accepts your main address (`CORS_ORIGIN`) | Use your main address, the one under **Domains** (e.g. `enhakkore-one.vercel.app`) |
| Browser console says **CORS** | `CORS_ORIGIN` does not match your Vercel address | Render → **Environment** → fix `CORS_ORIGIN` → **Save, rebuild, and deploy** |
| First page load takes ~1 minute | Render free tier waking up | Normal. Open the site a minute before a demo, or use Render's paid Starter plan |
| Reset email never arrives | No `RESEND_API_KEY` yet, or the address isn't your own Resend account and no domain is verified | Part F. Render's log says `[email] not sent` or `Resend rejected the message` with the reason |
| Everyone was signed out | `JWT_SECRET` changed, or that account's password was changed | Expected. Sign in again |

---

## Reference

### Changing the database structure (migrations)

The live database is updated by **migrations**: dated SQL files in
`apps/api/prisma/migrations/`, committed to Git and applied to the live
database exactly once each, in order. Your local SQLite database is unaffected
and keeps using `db push`.

When you change `apps/api/prisma/schema.prisma`:

1. Run `npm run migration:new -- short-description`, e.g.
   `npm run migration:new -- add-trip-difficulty`.
2. **Read the SQL file it creates.** If the script prints
   `THIS MIGRATION CAN DELETE OR REWRITE DATA`, stop and check:
   - **Renamed something?** Prisma writes a rename as "delete + add", which
     would lose that column's data. Edit the SQL to `ALTER TABLE ... RENAME
     COLUMN ... TO ...` instead.
   - **Made a column required?** Existing rows need a value first.
3. Commit the schema change and the migration together, on a working branch.
   Render applies it when that branch is merged into `main`, so the merge needs
   the owner's approval.

If a migration fails on the live site, the build stops, and Render should keep
the previous version running. **Migrations that finished before the failure stay
in the database.** There are no undo migrations. See
[If a step fails](#if-a-step-fails).

`GET /api/health` reports `version`, the commit actually serving. After a
push, if it still shows the old commit, the deploy failed: open Render's
**Logs** and look for lines starting `[migrate]`.

### What the Render build does

`npm run deploy:api` does the following:

1. Builds the shared package and the API.
2. Sets the Prisma provider from `DATABASE_URL`
   (`apps/api/scripts/sync-datasource.js`): Postgres on Render, SQLite locally,
   with no manual edit.
3. Applies any new migrations (`apps/api/scripts/migrate-deploy.js`). The
   first deploy with migrations checks that the existing live database exactly
   matches `0_init`, then records it as applied rather than re-running it. If
   an earlier attempt stopped partway, it recovers.
4. Runs the seed with `--if-empty`. It loads demonstration content only when
   the database has no users, so a redeploy never wipes data. With
   `SEED_DEMO_DATA=false` it never seeds.
5. Runs the bootstrap (`apps/api/prisma/bootstrap.ts`), which adds the real
   starting content that is missing and makes one-time corrections. **It writes
   to the database on every deploy.** If it fails, the deploy stops, and what it
   finished stays.

Only then does Render start the new API.

### Before taking real bookings

- Set `SEED_DEMO_DATA=false` on Render and start from an empty database.
- Connect a real payment provider: implement `PaymentGateway` in
  `apps/api/src/services/payments`. `PAYMENT_PROVIDER=mock` moves no money.
- Publish reviewed terms and a privacy policy. `/legal/*` shows plain-language
  drafts marked as awaiting legal review.
- Replace the placeholder photography listed in `apps/api/prisma/images.ts`.
- Keep every pre-launch disclosure in the interface until these are done.

### Optional tools

`npm run remote:push`, `remote:seed` and `remote:studio` run database commands
from your own machine against the connection string in
`apps/api/.env.production`. The deployment above does not need them.

> **Never use `remote:push`, `remote:seed` or the script's `reset` command on the
> live database.** `push` changes tables without recording a migration, `seed`
> loads demonstration content, and `reset` wipes everything. `remote:studio` can
> also change live data, so open it only with the owner's approval.

### Costs

| | Free tier | When you outgrow it |
|---|---|---|
| Neon | 0.5 GB storage | paid plans from ~$19/month |
| Render | sleeps after 15 min idle, 750 instance hours/month | Starter ~$7/month, always on |
| Vercel | Hobby plan | Pro $20/month |
