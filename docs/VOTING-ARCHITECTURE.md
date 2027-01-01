# Member voting: architecture for review

Status: **approved by the owner directly on 1 January 2027, for the review branch and test data only.** The server, the website and the app are built there. The approval never covers merging to `main`, deploying, a production migration or live data.

Facts about today's system were read from the code on `review/consolidated-2026-12-30`. Items marked **Proposed** or **Open** are not decisions.

## 1. What has been decided

| # | Decision | Source |
|---|---|---|
| D1 | Any member can create a vote | Owner, directly |
| D2 | The creator chooses whether results are hidden or live | Owner, directly |
| D3 | Everyone on Enhakkore can vote | Owner, through the collaboration note |
| D4 | A vote can be changed until voting closes | Same |
| D5 | Anyone of any age can be named, without accepting first | Same. Confirmed by the owner. No age is asked, used or shown in voting. See section 9 |
| D6 | A named person can report it and give a reason. There is no "remove my name" button, and a report never removes anything by itself | Same |
| D7 | Anyone can send invitations, in the app or by link | Same |
| D8 | When results are hidden, among members only the creator sees the totals early. No five-vote minimum. Staff with the voting-view permission can also see them, as they can for every vote today. See section 6.1 | Same |
| D9 | A guest can see the vote, but needs an account with a confirmed email for a vote to count | Same |

## 2. What exists today

- Staff create voting campaigns in the admin area. Members vote on the website and in the app.
- One database rule (`campaignId` + `slotKey`) stops double counting.
- Voting already needs sign-in, a confirmed email, an active account and any age or country rule on the campaign.
- Counts come from one function, `publicResults`, which returns none while results are hidden.
- `POST /community/invites` already sends in-app invitations. It skips blocked people, and people who switched invitations off.
- The report system already stores a reason, avoids duplicates and alerts staff.

**Gaps found while reading**

1. In the app, "Sign in" on a vote opens the first screen and the vote is lost.
2. A signed-out person who opens a vote link in the app is sent to the landing screen.
3. A vote cannot be reported today.
4. One vote per role or category is not possible with today's three rules.

## 3. The journey

```
Voting tab -> New vote -> Kind -> Name and dates -> People or answers -> Rules -> Check -> Publish
                                                                                      |
                              Invite in the app / share link  <-----------------------+
                                          |
                  Guest or member opens the vote -> chooses -> (sign in, join, confirm email) -> votes
                                          |
                       changes vote until closing -> closes -> results
```

## 4. Screens and controls

Every button that sends something shows the Weave loading mark, ignores a second tap and keeps what was typed if it fails. Errors say what to do next. Saved content shows at once and refreshes behind it.

### 4.1 Voting tab (exists)

| Control | Who | What it does | Server | If it fails or is empty |
|---|---|---|---|---|
| Vote card | Everyone | Opens the vote | `GET /voting/:slug` | "This vote is not available" |
| Filters, search | Everyone | As today | `GET /voting` | Empty text with Clear filters |
| **New vote** | Member | Opens 4.2. A guest is asked to sign in, then returns here | None | |
| **Your votes** | Member with a vote | Opens 4.9 | `GET /voting/mine` | Hidden when there are none |

### 4.2 New vote, step 1: kind

| Control | What it does |
|---|---|
| Leadership | Roles, each with candidates. One vote per role |
| Awards | Categories, each with nominees. One vote per category |
| Question | One question with answers. One vote |
| Back | Leaves. If something was typed: Keep draft, Discard or Stay |

### 4.3 Step 2: name and dates

| Field | Rule |
|---|---|
| Name | 4 to 160 characters |
| About (optional) | Up to 2,000 characters |
| Opens | Now, or a later time. Shown in the phone's time zone, stored in UTC |
| Closes | After opening. **Proposed:** at least 1 hour and at most 90 days later |
| Cover (optional) | Uses the existing picture upload. Without one, a built-in picture shows |
| Continue | Saves the draft with `POST /voting/mine` or `PATCH /voting/mine/:id`, then opens step 3 |

### 4.4 Step 3: people or answers

| Control | What it does | Rule |
|---|---|---|
| Add a role or category | Adds a named group | 1 to 20 groups, names not repeated |
| Group menu | Rename, move up, move down, remove | Remove asks first |
| Add a candidate or nominee | Find a member by username, or type a name | 2 to 30 per group. The search follows today's people-search rules |
| Add an answer | Types one answer | 2 to 30, not repeated |
| Remove (red) | Removes the line | Asks first when it is a linked member |
| Short description (optional) | Shown under the name | Up to 300 characters |
| Continue | Saves the whole list with `PUT /voting/mine/:id/options` | Names the group that needs more people |

### 4.5 Step 4: rules

| Control | What it does |
|---|---|
| Voting rule | Shown, not chosen: one vote per role, category or member. "You can change your vote until voting closes" |
| Who can vote | Shown, not chosen: everyone on Enhakkore |
| Results: after voting closes | Default. "Before then, only you and our safety team can see the totals. Voters are told this" |
| Results: while people vote | Everyone sees running totals |

### 4.6 Step 5: check and publish

| Control | What it does |
|---|---|
| Edit (each line) | Returns to that step, then back here |
| Publish | `POST /voting/mine/:id/publish`. The server checks everything again. On success: a tick and "Your vote is ready" |
| Invite people | Opens 4.10 |
| Share | The phone's share sheet or Copy link |
| See it as a member | Opens 4.7 |
| Done | Returns to the Voting tab |

### 4.7 The vote page

| State | What shows |
|---|---|
| Loading | The saved copy, or a light outline of the page |
| Before opening | Choices can be read. "Opens on ..." |
| Open, guest | Full preview. "You need an account for your vote to count." Sign in, Join |
| Open, member | Choose, then Vote |
| Open, already voted | Your choice marked, the closing time, and Change vote |
| Paused by staff | "Voting is paused" |
| Closed | Results, or "Nobody voted" |
| Cancelled | "This vote was cancelled by its creator." No counts |
| Removed, blocked or wrong link | The same "not available" page, so it gives nothing away |
| No internet | The saved copy with "You are offline". Vote is off |

| Control | Who | What it does | Server |
|---|---|---|---|
| Choice | Everyone | Selects it. Nothing is sent yet | None |
| Next, Skip | Leadership and awards | Moves between roles. Skip leaves that role empty | None |
| Change (check page) | Member | Returns to that role | None |
| Vote / Send my votes | Member | Sends every choice together | `PUT /voting/:slug/ballot` |
| Change vote | Voter, while open | Reopens the choices with the old ones selected | Same |
| Name | Everyone | Opens the description, and the profile if that viewer may see it | Existing profile rules |
| Share | Everyone | Shares the plain link | None |
| Invite | Member | Opens 4.10 | |
| Menu: Report this vote | Member | Opens 4.11 | |
| Name menu: Report this name | Member | Opens 4.11 | |
| Menu: Manage | Creator | Opens 4.9 | |

### 4.8 Joining in order to vote

1. The guest taps Vote. The vote address and choices are kept on the device for 24 hours. They are not sent to the server or put in the link.
2. They sign in or join, using the existing forms.
3. The existing email code sheet opens if the email is not confirmed.
4. They return to the same vote with the choices still selected, and a line says "Not sent yet". **They still press Vote.** Nothing is sent automatically.
5. If voting closed meanwhile, the page says so and nothing is sent. If a choice was removed, they choose again.
6. Leaving during sign-up keeps the choices for the 24 hours. Signing out clears them.

Website: uses the existing safe `next` address. App: needs a new, safe return after sign-in that accepts known app screens only.

### 4.9 Your votes and Manage

| Control | When | What it does | Server |
|---|---|---|---|
| Continue | Draft | Opens the unfinished step | `GET /voting/mine/:id` |
| Delete draft (red) | Draft | Asks, then deletes. Drafts have no votes | `DELETE /voting/mine/:id` |
| Edit | Published, no votes yet | Everything can change | `PATCH`, `PUT options` |
| Edit | After the first vote | Only the cover and About can change | `PATCH` |
| Private totals | While hidden | Totals only, never who voted for whom. "Only you and our safety team can see this" | `GET /voting/mine/:id/results` |
| Close now | Open | Asks: "Close voting now? This cannot be undone" | `POST /voting/mine/:id/close` |
| Cancel vote (red) | Published, before closing | Asks. The vote leaves all lists. Records are kept | `POST /voting/mine/:id/cancel` |
| Invite, Share | Published, before closing | As above | |

A creator cannot delete a published vote, alter someone's vote, or reopen a closed one.

### 4.10 Invite people

| Control | What it does |
|---|---|
| Search by username | The existing invite search |
| Chosen people | Up to 20 at once. Tap to remove |
| Send | `POST /community/invites` with the new type `VOTE`. Each person gets one in-app notice that opens the vote |
| Copy link, Share | The plain vote address. It holds no secret code |

Result: "Sent", plus usernames that could not be found. People who cannot be invited are shown as not found, so a block is never revealed.

**Simpler than my first plan.** Votes are public and open to everyone, so a link gives no special access. There is nothing to steal, replay or expire, and no invitations table is needed. A forwarded link simply opens the vote.

### 4.11 Report

| Control | What it does |
|---|---|
| Reason | Required. A short list, including "This is about me and I do not agree", "False or harmful", "Bullying or harassment", "Hate or violence", "It could harm a child" and "Something else" |
| Details | Optional. Required for "Something else" |
| Send report (red) | `POST /community/reports` with `VOTE` or `VOTE_CANDIDATE` |
| Cancel | Closes without sending |

After sending: "Thank you. The community team will look into it." A second report says it was already received. Nothing changes on the vote page.

### 4.12 Staff (admin)

- Member votes appear in the existing voting page with a "Made by a member" label and filter.
- Reports arrive in the existing queue with the reason, the vote, the name reported and the creator.
- Staff can already pause, close, withdraw a name and cancel suspicious votes with a reason. These apply to member votes too, and are recorded.
- Staff who can view voting can see counts today. That stays the same, so the wording says "Only you **and our safety team**" can see early totals.

## 5. Data

One migration. It only adds columns, so existing rows keep their meaning.

| Table | New column | Why |
|---|---|---|
| VotingCampaign | `origin`, default `STAFF` | Separates staff and member votes |
| | `kind`, empty for old rows | `LEADERSHIP`, `AWARD` or `QUESTION` |
| | `votesChangeable`, default `false` | True for member votes only |
| | `cancelledAt` | Cancelled by its creator |
| | `closeNoticeAt` | Closing notices are sent once |
| | index on `createdById` | For "Your votes" |
| VotingCandidate | `memberId`, can be empty | The linked member. Cleared if the account is deleted |
| Vote | `changedAt`, can be empty | When it last changed |

No new table. Roles and categories use the existing `VotingCandidate.category`. `voteRule` is text, so the new value `ONE_PER_CATEGORY` needs no column. Its key is `u:<member>:g:<category>`.

**Deleted accounts.** `Vote.userId` is not linked to the user table today, so a deleted member's votes stay counted. **Proposed:** keep that, because removing them would change published results. **Open:** what happens to a live vote when its creator deletes their account. Proposed: it runs to its closing time under "Deleted member".

## 6. Server rules

### 6.1 Who can do what

| Action | Guest | Member | Creator | Named person | Staff |
|---|---|---|---|---|---|
| View a published vote | Yes | Yes | Yes | Yes | Yes |
| Create | No | Confirmed email | | | Existing permission |
| Vote or change | No | Confirmed email | Yes, as a member | Yes, as a member | Yes, as a member |
| See totals while hidden | No | No | Own vote only | No | Only with the voting-view permission. Staff without it cannot |
| See who voted for whom | No | No | No | No | Only the existing suspicious-vote review |
| Edit, close, cancel | No | No | Own vote only | No | Existing permissions |
| Invite, report | No | Yes | Yes | Yes | Yes |

Someone else's `mine` address answers "not found", not "not allowed".

### 6.2 Addresses

| Address | Body | Answer | Errors |
|---|---|---|---|
| `POST /voting/mine` | Kind, name, about, dates, cover, results | 201, id | 422 fields, 403 email not confirmed, 429 |
| `GET /voting/mine` | | Own votes, no counts | 401 |
| `GET /voting/mine/:id` | | Full settings, no counts | 404 |
| `PATCH /voting/mine/:id` | Changed fields | 200 | 404, 409 `locked_after_votes` |
| `PUT /voting/mine/:id/options` | All groups and options | 200 | 409 `locked_after_votes`, 422 |
| `POST /voting/mine/:id/publish` | | 200, slug | 422 with the step to fix, 409 |
| `POST /voting/mine/:id/close`, `/cancel` | | 200. Repeating it is safe | 404, 409 |
| `DELETE /voting/mine/:id` | | 204, drafts only | 404, 409 |
| `GET /voting/mine/:id/results` | | Totals, `Cache-Control: no-store` | 404 |
| `PUT /voting/:slug/ballot` | `{ choices: [candidateId] }` | The member's saved choices | 409 `closed`, `not_open`, `paused`, `vote_cancelled`; 400 unknown choice; 403; 429 |

`mine` is registered before `/:slug` and can never be used as a slug.

### 6.3 Casting and changing

In one database transaction:

1. Lock the campaign row, then check that it is published and the server's time is before closing. Closing uses the same lock.
2. Check that every choice belongs to this vote, is still active, and that there is at most one per group.
3. Create or update one row per group. The existing database rule makes a second row impossible.
4. Record `changedAt`, only when the choice really changed.

A vote cancelled by staff cannot be changed back into a counted one. If the same member sends from two phones, the last one saved wins and the total does not rise. Sending the same ballot again changes nothing, so retrying after lost internet is safe. Skipped groups are left as they were.

### 6.4 States

```
DRAFT -> PUBLISHED -> CLOSED
           |   ^ \
           v   |  -> CANCELLED (creator)
         PAUSED (staff only)
```

"Upcoming" and "open" are worked out from the dates, as today. Closed and cancelled are final for members. After closing, member votes show final totals at once. Staff votes keep their verify-and-publish steps.

### 6.5 Keeping hidden results hidden

- A member's draft is private to them until they publish it. Our team's voting list and addresses leave it out.
- The picture must be a file uploaded to Enhakkore, because everyone who opens the page loads it.
- `publicResults` stays the only source for public pages and returns no numbers while hidden, **even to the creator**. The creator's numbers come only from their private address.
- No other answer, notice, error, page title, share preview or list order may hint at counts. That includes "someone voted" messages to other members.
- The website stores public vote pages for 30 seconds. They are fetched without a member's sign-in, so private totals can never enter that copy.
- The app keeps private totals under a separate key that is cleared on sign-out.

**Known limit.** With very few voters, a creator watching private totals could guess who voted for whom. D8 accepts this. The vote page tells voters that the creator can see totals.

### 6.6 Abuse limits

**Proposed:** 5 votes published a day and 10 open at once per member, 20 ballots a minute (as today), and the existing invitation limit. One person with several confirmed emails can still vote more than once. Confirmed email, limits and the staff review of shared devices reduce this but cannot fully stop it.

Blocks: in the lists and invitations, members who blocked each other do not see each other's votes. Direct links still open, because votes are public. Names are never linked to a member who blocked the creator.

## 7. Notices

| When | Who | Words (English, for approval) |
|---|---|---|
| Invited | The person invited | "Amina invited you to vote" |
| Named | A linked member | "Your name is in a vote. Open it to see it or report it." |
| Voting closed | Creator and voters | "Voting has closed. See the results." |
| Cancelled | People who voted | "A vote you took part in was cancelled." |
| Staff withdrew a name or closed the vote | Creator | What changed |

Each uses the existing notification settings. None contains counts. Swahili stays pending until approved.

## 8. Design and accessibility

- Website and app have the same steps, words and results. On wide screens the steps sit in one centred column.
- Checked at 320, 375, 390, 768 and 1280 px, in light and dark, at 200% text, and with reduced motion.
- Choices are real radio buttons in named groups. Steps announce "Step 2 of 5". Result bars have text values, not colour alone.
- After an error, focus moves to the first field to fix. Touch areas are at least 44 px. The keyboard never covers the field.
- Black and white design. Red only for remove, cancel and report. Green only for the finished tick.

## 9. What the owner decided, and what stays separate

**Product choices, decided by the owner on 1 January 2027**

1. Voting has no age rule. Nobody's age, date of birth or age group is asked, used or shown.
2. One privacy rule for every named person. Members see the name, and the photo and profile link only if that person's own privacy settings allow it. Visitors without an account see the name only.
3. The earlier proposal to shorten the names of people under 18, and to hide them from visitors, was rejected.
4. People who are named cannot remove themselves. They, or anyone with an account, can report the name with a reason, and the team decides. A report never removes a name by itself.
5. The database change is approved for the review branch and test data.

**Product-wide safety rules.** Seven rules replaced the two age groups (under 16, and 16 and over) everywhere except location features. They are in `docs/nearby/AGE_SAFETY_POLICY.md`. So invitations to a vote reach everyone, and the profile behind a name follows those rules.

**Safety and legal points, kept apart from the choices above.** None of these is legal advice, and none is settled here:

- A child's name can be typed on a public page without asking them. The protections are reporting ("It could harm a child"), review by the team, and withdrawing a name.
- Data protection rules on publishing a person's name, and on children's data, need a qualified adviser before public release.
- The word filter is not connected to votes. It is switched off everywhere.

## 10. Old versions and safety of release

- Every new column has a default or can be empty, so the current website, app and staff pages keep working.
- Older app versions know only `POST /voting/:slug/vote`. That address will also accept member votes and use the same rules, so an old app can vote one role at a time but cannot show private totals.
- Staff votes keep `votesChangeable = false`. All seven current voting tests must pass unchanged.
- Going back: the old code ignores the new columns, but would show cancelled member votes as "not available". Nothing needs deleting.

## 11. Tests

| Area | Proof |
|---|---|
| Counting | Two first votes at once count once; two changes at once leave one choice and the same total; a retry changes nothing. On SQLite and PostgreSQL |
| Closing | Vote and close at the same moment; just before and just after the closing time; a creator closing early |
| Hidden results | Every voting answer read as guest, voter, invited person, named person, another creator and the creator. No count appears before closing except at the creator's private address |
| Permission | Every `mine` address as guest, other member and creator |
| Staff | A cancelled vote cannot return; withdrawn names cannot be chosen; the seven existing tests pass |
| Guest journey | Open link, choose, join, confirm email, return, press Vote, counted once. Repeated with closing during sign-up, a removed choice and a used account |
| Invitations | Blocked, switched off and unknown all look the same to the sender |
| Reports | Reason required; duplicates; reaches staff; the vote is unchanged |
| Screens | Every control in section 4, including loading, empty, error and offline |
| Devices | Website in Chromium, Firefox and Safari's engine, and on the iPhone simulators; app on the Android emulator and iPhone simulators |

Each test is shown failing without its rule and passing with it where that is possible. Simulator results are reported as simulator results.

## 12. Build order, once approved

1. Migration, server rules and server tests.
2. Website.
3. App, including the return after sign-in.
4. Reports and staff pages.
5. Full tests, pictures in light and dark, and the report. Then stop for review.
