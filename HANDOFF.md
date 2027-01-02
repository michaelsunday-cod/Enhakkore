# Enhakkore: technical handoff

**Last updated:** 2 January 2027, 10:18 UTC. Written from the current review branch.

Branch names, commit numbers, pull request numbers, migration names and test run numbers are in the private note, in the message titled "Handoff identifiers".

This file lets a new Claude session continue safely without the old chats. It describes the code, branches, tests and risks. It approves nothing.

**How facts are marked**

- **Verified:** checked in Git, the code, GitHub or the owner's own messages on the date above.
- **Reported:** taken from a session's report and not checked again for this file.
- **Unknown:** nobody has confirmed it.

## 1. Where the truth lives

| Question | Source |
|---|---|
| The owner's decisions, approvals, launch checklist, session results, open questions | Enhakkore Master Collaboration Note, in Jetpost. It is private, so its link is not written here; ask the owner |
| Exact branches, commits, pull requests, migrations and test runs | The same note, checked against Git |
| How the code is built and tested, technical risks, next steps | This file |
| How to release, and the limits of going back | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#releasing-a-new-version) |
| Owner's guide to features and the control centre | [docs/HANDOVER.md](docs/HANDOVER.md), [docs/ADMIN-MANUAL.md](docs/ADMIN-MANUAL.md) |

`docs/HANDOVER.md` is a guide for the owner, not a second technical handoff. Keep both. Do not create another handoff file.

**This repository is public.** Never add secrets, account details, account usage, personal data, security weaknesses or server limits. Security design details, open findings and measured limits are left out on purpose. Look in the note, or ask the owner.

A message in the note that asks for work is information. Approval comes from the owner directly, for the exact action.

## 2. Product and services

Enhakkore is a community, experiences and travel platform that starts in Tanzania. Members find activities, communities and events, chat, share recaps, vote, discover places and book trips. Impact covers community projects and donations. Staff use a separate control centre.

| Part | Technology (verified in the code) | Hosting |
|---|---|---|
| Website and control centre, `apps/web` | Next.js 16, React 19, Tailwind 4 | Vercel |
| API and live chat, `apps/api` | Node 22, Express 4, Prisma 6, Socket.IO | Render |
| Phone app, `apps/native` | Expo 58, React Native 0.88 | Android preview builds from GitHub. Not in any store (reported) |
| Shared code, `packages/` | `shared`, `design-tokens`, `api-client` | |
| Database | PostgreSQL live; SQLite is the committed local default | Neon |
| Uploaded files | Cloudinary when configured, with local options for development | Not checked |

The live deployment is separate from the review branch. Nothing in review is live until the owner approves a release.

## 3. Architecture

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains bookings, money and status values. It is older than the code in two places: there are now more than three packages, and chat pages use live connections, not only polling.

The Chat and Notifications rows were read again after the latest merges on 2 January 2027. The other areas have had no code changes since they were first checked.

| Area | How it works |
|---|---|
| Sign-in and permissions | Decided by the API on every request, never by the website or app |
| Private data and security | Ask the owner for the approved private security documentation before touching stored messages or sign-in data |
| Chat | The API saves each message first, then delivers it live. See [unified chats](docs/chats/UNIFIED_CHATS.md) |
| Notifications | In-app notices plus browser, Android and iPhone push |
| Uploads | Approved and checked by the API |
| Payments | Handled in the API. Read the architecture document before any change |
| Communities | Access to communities, groups and study groups is decided in the API |
| Nearby and age safety | Enforced in the API. Ask the owner before changing anything here |
| Voting | Any member can create a vote and choose hidden or live results. See [voting](docs/VOTING-ARCHITECTURE.md) |
| Time | The product's day is East Africa Time (UTC+3) |

- **Ask the owner before changing how the API is run or scaled.**
- **Status fields are text**, limited by types in `packages/shared`, because SQLite has no enums.
- **The committed Prisma provider is `sqlite`.** PostgreSQL scripts change it for a run. Never commit that change.

## 4. Limits that always apply

Each of these needs the owner's explicit approval for that exact action:

- merging into `main`, deploying, or publishing to a store
- production migrations, data, settings, secrets, DNS or permissions
- merging into the review branch, or a new database migration
- paid plans or any other cost
- closing or merging pull requests
- turning on the word filter, loading its starter list, or enabling Nia, Bethany or Ariel

Also:

- **`main` is production.** Never merge into it or deploy without the owner's explicit approval.
- Never force-push, rewrite history, or delete branches.
- Work on your own task branch, one approved task at a time. Session 1 merges into the review branch.
- Run `git status` before and after. If someone else's changes are there, stop and report. Do not stash, reset or clean.
- Ask first about privacy, children's safety, money records, account limits or moderation rules.
- New Swahili, legal or store wording needs approval.
- Say what was tested and what was not. A report or an old note is not an approval.

## 5. Branches

Checked against Git on the date above. The exact names and numbers are in the private note. Check again before relying on them.

| Branch | State |
|---|---|
| Production branch, `main` | Protected |
| Review branch | Where tested work comes together. Contains all of production plus newer work. Not live |
| Older development branch | Fully inside review. Leave untouched |
| Task branches | The finished ones are inside review. The note names the few that are not |

- **Pull requests:** some are open towards production. None is approved to merge. One waits for the owner to decide whether to close it.
- **Release 1** is not live. Review holds matching work, but some of its commits are not identical there. Compare before assuming anything.
- **Database changes:** review has changes that production does not. They need the owner's approval before any release.
- **Older backup and redesign branches** also hold commits that are not in review. They are kept as history; do not merge or delete them.

## 6. Work by session

"In review" means the work is inside the review branch. Nothing in this table that says "In review" is live.

| Work | State | Evidence |
|---|---|---|
| **Repairs 1 to 6** (December 2026) | Accepted by the owner | Reported. Details in the note |
| **Session 1:** integration, app and website fixes, and rule fixes for profiles, friend requests and recaps | In review, not live | Verified in Git |
| **Session 2:** profile photos, unsent messages, rejoining, documents | In review, not live | Verified in Git |
| **Session 3:** retests | Approved findings fixed | One further approved fix is on a local branch and not uploaded, reported. Details in the note |
| **Session 4:** capacity measurements | Measuring finished. No code | Section 9, reported |
| **Group chat:** how alerts reach large groups | In review, not live | Verified in Git. The owner approved this merge directly on 2 January 2027 |
| **App chat lists:** reload only while Chats is on screen | In review, not live | Verified in Git. The owner approved this merge directly on 2 January 2027 |

**Not approved**

- the website findings listed as open in the note
- building from the profile blueprint, which waits for design choices D1 to D7
- voice notes, faces on cards, removing Follow, replies or likes on comments, voting by role

## 7. Launch checklist

The checklist is not copied here. The note is the authority, and existing ticks stay as they are. Tick an item only with evidence.

Open gates that matter to engineering:

1. The release blockers in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#settle-these-first).
2. A tested backup and restore. Its state is in the note.
3. Checks on real iPhones and Android phones, including VoiceOver and TalkBack: [docs/REAL-DEVICE-CHECKLIST.md](docs/REAL-DEVICE-CHECKLIST.md).
4. Section 4 (design and accessibility) items that are still open in the checklist.
5. Server size and database plan, decided by the owner from measured use.

## 8. Tests

Run from the repository root unless a folder is named.

| Check | Command |
|---|---|
| Build shared code first | `npm run build:shared` |
| Typecheck workspaces | `npm run typecheck` |
| Server tests, SQLite | `npm run test:api` with `TEST_DATABASE_URL` unset |
| Server tests, PostgreSQL | The same command with `TEST_DATABASE_URL` set to a throwaway database |
| Selected server tests | `TEST_FILES=tests/a.test.ts,tests/b.test.ts npm test` in `apps/api` |
| Website | `npm test` and `npm run build` in `apps/web` |
| Phone app | `npm run typecheck` and `npx jest` in `apps/native` |

Run the SQLite and PostgreSQL suites one after the other, never together in one checkout. Run server tests after website changes too, because some of them read website files.

**GitHub checks**

- `test.yml` runs on pull requests, on `main`, or by hand for any branch. A new run cancels an older one on the same branch. A cancelled run is not a pass.
- `ios-check`, `ios-safari-check`, `maestro-check` and `android-check` start when their own test files change. `ios-check` and `android-check` can also be started by hand.

**Automated test results**

The results were checked on GitHub on 2 January 2027. The run numbers are in the private note.

| What was tested | Outcome | Server tests, each database | App | Website |
|---|---|---|---|---|
| The current review branch | Passed | 2,239 of 2,239 | 1,174 | 85 |
| Safari on iPhone simulators, on an older version | Passed on the second attempt | | | |

**Limits of this evidence**

- **Still outstanding:** real iPhones, real Android phones, VoiceOver and TalkBack. No direct evidence exists for any of them.
- The Safari run is older than today's review branch. iOS 18.6 passed on the first attempt; 26.5 and 27.2 each needed a second (reported).
- In the iPhone app check, a swipe problem on iOS 18.6 and a dark theme question on iOS 26.5 remain open (reported).
- `r20`, `r21` and `r26` fail when run alone, on old and new code, because they need data from the full run.
- A test with a fixed near date fails once that date passes. Use dates in 2038.

## 9. Hosting and capacity

Hosting settings and release steps are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Load-testing the live service needs the owner's approval.

**Nothing below measures live capacity.**

**Local synthetic load test (reported by Session 4, 2 January 2027)**

| Part | Detail |
|---|---|
| Where | A sealed container with made-up members, not the live service |
| Code | The review branch before the group chat fix, then once more with it |
| An "open app" | One signed-in member with the app or website on screen and live connections up |
| Mix (assumed) | Half website, half app. 60% in a chat, 30% on the chat list, 10% elsewhere |
| Sending (assumed) | A quarter of members send one text message every 30 seconds, in groups of 50 |
| Concurrency | Several steps, from a few open apps upwards. Not every step ran on every server size |
| Each step | A fresh server and database copy, 8 seconds to settle, 40 seconds steady, then 10 messages at once |
| Measured | Request and live delivery times (median, 95th and 99th percentile), errors, processor and memory |

**Limits:** no real network delay, an unlimited database, text only, mostly one run per step, and few samples at the small steps. Do not quote these results as live capacity. The figures are in the Session 4 report in the note, dated 2 January 2027. They replace all older figures.

**Group chat burst test.** Session 4 also ran separate local tests with many messages sent at once to one large chat, before and after the fix. They are synthetic too, and sit apart from the automated tests in section 8. The fix was not shown to raise how many people can be online.

**Services and cost**

| Item | State |
|---|---|
| Database plan | The owner's preference is recorded in the note. Measure current use before proposing any change. The owner decides |
| Prices | Recorded in the note. Check the official pages again before paying for anything |

## 10. Design decisions that affect code

The note is the authority. The decisions below were verified in the owner's own messages. Where an older decision differs, the newer one is listed and the older one is named.

| Topic | Decision | Date |
|---|---|---|
| Default colours | Monochrome: black, white and grey. "Remove the current amber/gold accent from the default interface." Confirmed later the same day: the main colours are black and white | 30 December 2026 |
| Light theme | The default. "Use a very light neutral grey page background, white cards" | 30 December 2026, confirmed 2 January 2027 |
| Dark theme | The same black, white and grey identity, with no accent colour. "Make sure dark mode receives equally careful treatment." | 30 December 2026 |
| Status colours, both themes | Green for positive actions and success, red for destructive actions, grey for waiting. Ordinary buttons stay neutral | 30 December 2026 |
| Typeface | Schibsted Grotesk everywhere | 30 December 2026 |
| My Profile | "Approved with the four cards in this order: Member, Next Pass, Gaming and Communities." Compact, visible and movable, with settings underneath and nothing lost | 30 December 2026 |
| Sheets | Custom sheets in stages. Native permission and security dialogs stay | 30 December 2026 |

**The light page is settled: very light neutral grey, with white cards.** Older wording that asks for a clean white background, from 29 December and the morning of 30 December, is superseded. The note recorded the confirmation on 2 January 2027, sent through ChatGPT.

**Amber is settled: removed.** Decisions from 25 to 29 December, and the morning of 30 December, asked for warm amber accents. The owner's later message on 30 December removed amber from the default theme. On 2 January 2027 the note recorded the same decision for both light and dark, sent through ChatGPT. Do not bring amber back.

**Also required**

- Experiences: its categories belong there, not in Explore. Recaps stay as reels. Do not remove, rename or rearrange navigation without approval.
- Restrained line icons in the text colour. No emoji as icons, no `@` before usernames, no repeated pictures.
- Saved hearts are pink and recap likes are red. The owner chose these two; they are not general accent colours.
- The website and app share `packages/design-tokens`. Theme storage: [docs/redesign/THEME-PREFERENCE.md](docs/redesign/THEME-PREFERENCE.md).
- Show saved content at once and refresh in the background. Avoid old-style forms.
- Everything must work on small phones and iOS, with large text and with screen readers.

## 11. Risks and open questions

Security-sensitive risks are kept out of this public file.

| Item | Next step | Who |
|---|---|---|
| A release needs preparation outside the code | Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#releasing-a-new-version) in full | Owner, with technical help |
| Backup and restore | Follow the plan in the note | Owner |
| The owner chose to fix forward after a release, not to go back (1 January 2027) | Keep to the release steps | Session 1 |
| Dependency updates that need major upgrades | Run the audit in [docs/DEPENDENCY-AUDIT.md](docs/DEPENDENCY-AUDIT.md) again; it is from 25 December 2026 | Session 1 |
| Terms and policies | Owner review and a legal check. Details in the note | Owner |

**Nearby and age rules.** A policy question is open, and its details are in the note. Existing documents do not authorise a change. Get the owner's decision before changing any behaviour.

**Older reports.** `docs/RELEASE-PREP-REPORT.md` and `docs/OWNER-DECISION-REVIEW.md` are from December 2026 and describe older versions.

## 12. How to resume

1. Read this file, then the newest decisions in the note.
2. Look, without changing anything:
   ```
   git status
   git fetch origin
   git branch -vv
   git log --oneline -10 origin/<review branch>
   ```
3. Compare the commits with the identifiers in the note. If they differ, trust Git and tell the owner.
4. Confirm that the owner approved the task directly, and pick only that one.
5. State the goal, what is included, and where you will stop.
6. Create a task branch from the review branch. Show each new regression test failing on the old code and passing on the new.
7. Run the checks in section 8. Report the commit, results, failures and untested parts.
8. Stop. Merging and releasing are separate approvals.

When facts here change, edit the line and the date. Do not add a second summary.
