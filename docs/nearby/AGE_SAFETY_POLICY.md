# Enhakkore: member safety and age policy

Status: **seven rules approved by the owner on 1 January 2027.** Built on the review branch with test data. Not in production.
They replace the age rules approved on 13 December 2026, which kept members under 16 and members aged 16 or over apart everywhere. Production still follows the December rules until the owner approves a release.

**Who decided what.** Section 1 is the owner's. Section 2 lists the technical choices made while building it, which the owner can change. Nothing here is legal advice: whether these rules meet the law on children's data and online safety in Tanzania and elsewhere is a separate question for a lawyer.

Every rule is enforced in the API: in database queries, when something is written, in notifications and in live events. The website and the app only show the result. An age sent by a client is ignored.

Enhakkore is **not a dating platform**. There are no dating features, romantic matching or dating intentions for anyone, at any age.

---

## 1. The seven rules (owner)

1. Everyone can find everyone in search. There are no age groups.
2. Under-18 profiles are private. Others see only the name, username and photo until the young person accepts them.
3. An adult cannot send the first private message to someone under 18. They can chat once the young person follows them or accepts their friend request.
4. Everyone can still talk in groups and communities.
5. Either person can block or report the other at any time.
6. Nobody's age is shown.
7. Nearby stays as it was, because it involves location.

The owner also decided that voting has no age rule (`docs/VOTING-ARCHITECTURE.md`, section 9).

## 2. Technical choices (not the owner's words)

| Choice | Why |
|---|---|
| "Accepted" means the young person follows the viewer, or the two are friends. Following a young person gives nothing. | It is the young person's own action each time. |
| A member with no valid date of birth is treated as an adult when they write to someone under 18. Their own profile is an ordinary one. | The safe reading of "we do not know". |
| The one-to-one rule also covers what puts two people in a small private chat: a two-player gaming session, a match challenge, a game invitation (a forwarded link included), co-hosting, and being added to a group without being asked. | Otherwise they would be a way around rule 3. Joining a group yourself is always open. |
| A search by something a private card does not show (place, interest, headline, gaming name) leaves that person out. | Otherwise the search itself would tell. |
| A visitor without an account is given no name or photo of someone under 18 in lists, guest lists, sessions, trips and comments. Their profile link shows the username only. | The rules speak of other members. This is the narrower reading. |
| Recaps by someone under 18 are seen by people they accepted and by people in the same activity or community. | A recap is part of the profile. |
| A friend request to someone under 18 never carries the adult's own words. | A request is not a first message. |
| The country of someone under 18 is never shown on trip pages or in trip groups. | Rule 2: name, username and photo only. |
| When the friendship or follow ends, an adult can no longer write. Both keep the earlier messages. | Rule 3 is checked at every message, not only the first. |
| A group, activity, gathering or gaming group whose host was under 16 and deleted their account takes no new members until the safety team has looked at it. Nobody loses a place. | Nobody is looking after it. |

**Known effect.** A private card looks different from an open one, so it can suggest that someone is under 18. Nothing states it, and no refusal mentions age. Letting adults make their profile private too would remove the hint. That is not built.

**Hidden profiles** are unchanged and come first: a member of any age who hides their profile is not found or named to others.

## 3. Where each rule is enforced

`apps/api/src/services/ageSafety.ts` holds the rules; routes call it.

| Helper | Use |
|---|---|
| `privateProfiles`, `openProfileWhere` | Rule 2 |
| `mayPrivatelyMessage`, `privateChatStatus` | Rule 3: starting a chat, sending, reacting, typing signals (checked again on every live event) |
| `mayPrivatelyInteract` | The same rule for small private chats |
| `appearsTo`, `appearsToWhere` | Visitors without an account |
| `ageGroup`, `canPrivatelyInteract`, `dobWhere`, `nearbyGroupOf` | Location only (section 4) |

Blocks are checked before all of these. A block, a hidden website owner and a member who does not exist get the same answer. A block by either person also closes a private profile again, even if the young person once followed the other.

## 4. Location: Nearby, gaming Nearby and friends' distance (unchanged)

| Group | Age | Meets |
|---|---|---|
| `UNDER16` | 13, 14, 15 | under-16s only |
| `SIXTEEN_PLUS` | 16 and older | 16 and over only |
| `UNKNOWN` | no valid date of birth | nobody |

- A member moves group on their 16th birthday. The group is worked out each time and never stored.
- Mutual opt-in. A member appears only while their own Nearby is on, visible and not suspended.
- The database query filters by group, and stored matches are checked again when read. Notifications (which name no one) and the live `nearby:changed` event follow the same rule.
- Under-16s see others only as "Within 2 km", with a fixed 2 km radius. Members of 16 and over see bands. No answer contains coordinates or metres.
- Under-16s may choose friendship, gaming, sports and fitness, activities, shared interests, learning, exploring and communities. Networking and travel companions are for 16 and over.
- Friends in different groups never see a distance, even though they can chat.
- Nearby gaming invitations reach the same group within 2 km.
- An account under 13 cannot use Nearby.

## 5. Dates of birth

- Self-declared and never shown to other members. Sign-up needs age 13 or over. `ageVerified` is always false for staff.
- **New accounts** of any age start findable by members. Until this change, accounts aged 13 to 17 started hidden. Existing accounts keep the setting they have, so a hidden one stays hidden until its owner changes it.
- **A saved date is locked.** `PATCH /me` with a different date is refused (`409 dob_locked`). A member asks for a correction (`POST /me/date-of-birth/correction`): one waiting at a time, at most three in 365 days.
- **Staff review** (`/admin/age-reviews`): `ages.view` to see, `ages.edit` to decide. Nobody decides their own request. Decisions are audited with the groups, never the dates.
- **When a correction moves someone into the other location group:** Nearby and gaming Nearby are switched off, Nearby consent is withdrawn, the position is deleted and matches end. Location features then wait 14 days (`403 age_cooldown`). Friendships, chats, search and everything else go on.
- **Admins** can suspend and restore Nearby for one account, with a reason. Every action is audited.

## 6. Database migrations

`20261214080539_dob_correction_requests` (H-5), additive only: a nullable `User.ageCategoryChangedAt` column (existing rows get NULL = never changed category, so nobody is paused) and a new `DobCorrectionRequest` table with two indexes and a cascading foreign key to `User`. No existing row is changed or deleted; adding a nullable column without a default is a metadata-only change in PostgreSQL.

`20261213153546_nearby_account_suspension`, additive only:

```sql
ALTER TABLE "NearbyPreference" ADD COLUMN "suspendedAt" TIMESTAMP(3),
  ADD COLUMN "suspendedById" TEXT, ADD COLUMN "suspendedReason" TEXT;
```

Three nullable columns with no default on the existing `NearbyPreference` table. Existing rows get NULL (= not suspended); no row is changed or deleted. In PostgreSQL, adding nullable columns without a default is a metadata-only change with no table rewrite. Rollback: the columns can stay; the current production code ignores them.

The change of 1 January 2027 needs no migration.

## 7. Automated tests

Run on SQLite and PostgreSQL. Files: `r45-age-safety`, `r47-location-privacy`, `r48-age-leaks-extra`, `r48-retest-age-leaks`, `r49-age-fixes`, `r49-retest-age`, `h5-dob-corrections`, `p1-match-chat-age`, `p1-game-invite-age`, `p1-match-socket-revoke`, `p1-trip-chat-safety`, `p1-subject-updates`, `p3-privacy-followup`, `p4-privacy-final`, `fv-appoint-rules`, `m12-recap-comment-approval`, `ac-partner-age`, `p1-chat-identity-leaks`, `r4b-deleted-accounts`, `r4b-review-tools`, `r43-nearby`, `r8`.

## 8. Known limitations

- Dates of birth are not verified. A false date at sign-up gives the wrong rules.
- A correction can be approved on a false reason.
- The private-card hint in section 2.
- Rule 3 stops a first private message. It does not read what is said in groups. Reports, blocks and removal of sexual content cover that.

## 9. Not built

Real age verification, a "may be under 16" report reason, and private profiles by choice for adults.
