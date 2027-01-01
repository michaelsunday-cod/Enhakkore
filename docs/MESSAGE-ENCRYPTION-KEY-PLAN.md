# Private-message encryption key: migration plan

Status: **section 2 is built and tested, but not released** (owner decision 3B). It is on the review branch, not on `main`. No production step in section 4 has been done under this plan. Each production step in section 4 needs the owner's separate, explicit approval.

**Release warning.** Once this code is deployed, the production API **refuses to start** unless `MESSAGE_KEYS` is set, and (when old values exist) the matching legacy keys too. A merge without those settings would stop the new API. `render.yaml` still needs entries for these three variables (`sync: false`, values set by the owner).

| Setting | Needed in production when |
|---|---|
| `MESSAGE_KEYS` | Always |
| `MESSAGE_KEY_LEGACY_V1` | Any message, attachment list or message-report evidence is still stored as `v1:` |
| `TOTP_KEY_LEGACY` | Any two-step sign-in secret is stored without the `t2:` label |

**No way back to the old code.** Once the new version has saved one private message, the old version must not be put back. See "Rollback" in section 4.

### Development status (what was built and how it was checked)

| Item (section 2) | Where | Checked by |
|---|---|---|
| 1. Key ring `MESSAGE_KEYS`, first key encrypts, all decrypt | `apps/api/src/lib/crypto.ts` (`loadKeyRing`, `keyRing`) | `tests/message-keys.test.ts` |
| 2. Labelled values `v2:<id>:…`, label authenticated (AES-GCM AAD) | `crypto.ts` | same; a relabelled value is refused |
| 3. Fail closed at start-up in production | `crypto.ts` (ring check) and `apps/api/src/server.ts` (`missingLegacyKeys`) | same; errors name the problem, never a key |
| 4. Explicit legacy keys `MESSAGE_KEY_LEGACY_V1`, `TOTP_KEY_LEGACY`; production never derives from `JWT_SECRET` | `crypto.ts` | same |
| 5. Authenticator secrets on the ring (`t2:<id>:…`) | `crypto.ts`, `apps/api/src/lib/totp.ts` delegates | sign-in with a code before and after re-encryption |
| 6. Restartable re-encryption job with `--dry-run` | `apps/api/src/services/messageKeys.ts`, `apps/api/scripts/reencrypt-messages.ts` | tests (idempotent, a row changed mid-run is skipped, unreadable values counted and never rewritten); and a run of the command on a scratch development database seeded with old-format values: 7 values (6 message, 1 authenticator) moved onto the new key, same text before and after, second run changed nothing |
| 7. Tests | `apps/api/tests/message-keys.test.ts` (15 tests) | fail 15/15 on the old code, pass 15/15 on the new |

Two choices made while building, for the owner to know:
- Outside production, when `MESSAGE_KEYS` is not set, new values are still written the old way, so local and test setups keep working without new settings.
- In production, if the database cannot be asked at start-up (it may be waking up), the legacy-key check is logged and start-up continues. The key-ring check itself always runs. A value whose key is missing reads as "[This message could not be decrypted]"; nothing is rewritten at start-up.

Three limits of the start-up check, found on review:
- **It does not prove that a legacy key is the right one.** It checks that the key is set and is 32 bytes long. With a wrong key the API starts, old messages cannot be read, and authenticator codes fail. Only the dry run (section 4, step 5) finds this.
- **The legacy-key check runs beside start-up.** The API can begin answering and then stop a moment later.
- **The format is stricter than before.** The old code also accepted `MESSAGE_ENCRYPTION_KEY` in URL-safe base64 or inside quotation marks. The new code refuses both. Convert such a key to standard base64 **without changing the key itself**.

## 1. What the code did before the key ring

This is still how the code on `main` works.

`apps/api/src/lib/crypto.ts` encrypts private-message text and attachment lists (`Message.body` and `Message.attachments` on rows with `encrypted = true`) and the sealed evidence block appended to message reports (`Report.details`, the `[evidence:…]` part) with AES-256-GCM. A stored value looks like `v1:<iv>:<tag>:<ciphertext>`.

- **Key source.** It uses `MESSAGE_ENCRYPTION_KEY` (32 bytes, base64) when that is set and valid. Otherwise it derives the key from the sign-in secret: `SHA-256(JWT_SECRET + ":private-messages:v1")`.
- **Authenticator secrets** (`User.totpSecret`, in `apps/api/src/lib/totp.ts`) are encrypted with a second key that is always derived from `JWT_SECRET`.

### Risks this plan removes

1. **One secret holds three jobs.** If `JWT_SECRET` leaks, the right response is to rotate it. Before the key ring, that would (a) make every stored private message and report evidence read "[This message could not be decrypted]", and (b) make every authenticator secret unreadable, so everyone with two-step sign-in is locked out.
2. **Silent fallback.** A `MESSAGE_ENCRYPTION_KEY` with a typing mistake, or one that is not 32 bytes, is ignored without a warning, and the derived key is used instead. New messages then depend on `JWT_SECRET` while the team believes they do not.
3. **No key label.** `v1:` does not say which key encrypted a value, so two keys cannot be in use at once. Without that, rotation is all-or-nothing.
4. **No backup or recovery procedure** is written down for the key. Losing it loses every private message.

## 2. Target design (code changes, development branch first)

1. **Key ring.** `MESSAGE_KEYS` holds a comma-separated list of `id:base64key` pairs, for example `k2:...,k1:...`.
   - The **first** key encrypts.
   - **Every** listed key can decrypt.
   - Ids are short labels, never secrets.
2. **Labelled values.** New values are written as `v2:<keyId>:<iv>:<tag>:<ciphertext>`. `v1:` values keep decrypting with the legacy key until they are re-encrypted (step 4).
3. **Fail closed at start-up.** In production, the API refuses to start if:
   - the key ring is missing;
   - a key is not exactly 32 bytes;
   - two keys share an id;
   - or a legacy key is needed but not configured (limits: see the status section above).

   The error names the problem, never the key.
4. **Legacy key, stated explicitly.** `MESSAGE_KEY_LEGACY_V1` takes the exact key that `v1:` values were written with. That is either the old `MESSAGE_ENCRYPTION_KEY`, or the value derived from the current `JWT_SECRET`, computed once offline by the owner (section 4, step 2). After this, `JWT_SECRET` is no longer read by the encryption code.
5. **Authenticator secrets** move to the same key ring with their own label (`t2:<keyId>:...`), re-encrypted the same way. After that, `JWT_SECRET` protects sign-in tokens only.
6. **Re-encryption job.** A script (`apps/api/scripts/reencrypt-messages.ts`):
   - walks the encrypted columns in batches of 500, ordered by id;
   - re-encrypts only values not already on the current key;
   - writes each row with a conditional update (`WHERE id = ? AND body = <old value>`), so a row that changes meanwhile is skipped and picked up on the next pass.

   It can be stopped and restarted at any time. It has a `--dry-run` mode that only counts: by key id, plus any value that does not decrypt. It never prints message text, keys or ids of members.
7. **Tests.**
   - round-trip on each key;
   - old `v1` values still read;
   - a value on a removed key reads as the "could not be decrypted" placeholder, not a crash;
   - start-up refuses a bad key ring;
   - the job is idempotent and skips rows changed mid-run;
   - authenticator sign-in works before and after its re-encryption.

## 3. Key generation, storage, backup

- **Generation.** `openssl rand -base64 32` on the owner's own computer. Never generated by an AI session, never pasted into chat, email, WhatsApp, a ticket or the repository.
- **Storage.** As a secret environment variable on the API service (Render). Anyone who can manage that service can see or change it, so keep that access to as few people as possible. Who has it must be confirmed (section 7).
- **Backup.**
  - **Decided 1 January 2027: the owner alone holds both offline backup copies.**
  - **Still open:** who creates the keys, how and where the copies are kept, and when this is done. Do not write the answers in this public repository.
  - **Risk:** if both copies and the live setting are lost, the encrypted messages and two-step sign-in secrets cannot be read again by anyone. A database backup does not help without the keys.
  - *Recommendation, not a decision:* keep the two copies in two separate safe places, so that one accident cannot destroy both.
  - Each copy is labelled with the key id and the date.
  - A database backup is useless without the keys that were current when it was taken. Keep every retired key for as long as any backup that needs it is kept, and record which backup needs which key ids.
- **Access log.** A short written note of who saw or changed a key, and when.

## 4. Production migration steps (each needs approval)

Do these together with [Releasing a new version](DEPLOYMENT.md#releasing-a-new-version). Steps 1 to 5 come **before** the merge.

1. **Check the current state.** The owner confirms whether `MESSAGE_ENCRYPTION_KEY` is set on the production API, and whether it is valid (32 bytes after base64 decoding).
2. **Fix the legacy key.**
   - If `MESSAGE_ENCRYPTION_KEY` was valid, its value becomes `MESSAGE_KEY_LEGACY_V1`.
   - If it was not set or not valid, the owner computes the derived key offline: `printf '%s' "${JWT_SECRET}:private-messages:v1" | openssl dgst -sha256 -binary | base64`. That result becomes `MESSAGE_KEY_LEGACY_V1`. Keep the curly brackets: some shells read the text after `$JWT_SECRET:` differently without them.
   - The authenticator key was **always** derived from `JWT_SECRET`, even when `MESSAGE_ENCRYPTION_KEY` was set. Compute it with `:totp` in place of `:private-messages:v1`, as `TOTP_KEY_LEGACY`.
   - Use the `JWT_SECRET` the values were saved with. If it was ever changed, one legacy key may not read everything: stop and find out.
3. **Back up the database** (provider snapshot), and confirm it restores to a scratch database.
4. **Generate the new key** `k1`. Store it and back it up (section 3).
5. **Rehearse on the restored copy, before any deployment.** With `MESSAGE_KEYS` and both legacy keys set, run the dry run against the copy from step 3, never the live database. From `apps/api`: `npx tsx scripts/reencrypt-messages.ts --dry-run`.
   - `unreadable` must be **0**. Otherwise a key is wrong or missing: stop. The command also ends with exit code 2.
   - Then run the job itself on the copy, and check that nothing is left on `v1` or `legacy`.
   - **Blocker:** where this runs is not decided. It needs the PostgreSQL database client, the keys and the copy's address in one private place, and never in an AI session.
6. **Deploy** the key-ring code with `MESSAGE_KEYS=k1:...` and the legacy variables set. New messages are written with `k1`; old ones still read. **From the first new message, the old version cannot be put back.**
7. **Dry run** the re-encryption job on the live database. Expect `unreadable: 0`. Any other count stops the migration until it is explained.
8. **Run** the job (the same command without `--dry-run`). It counts again at the end: expect nothing on `v1` or `legacy`, and `skippedChanged: 0`. If rows were skipped, run it again.
9. **Spot-check** in the app: an old conversation reads, and a new message sends and reads. Check a reported message's evidence, and a sign-in with an authenticator code.
10. **Retire the legacy keys.** After one full backup cycle, remove `MESSAGE_KEY_LEGACY_V1` and `TOTP_KEY_LEGACY` from the service, but keep their offline copies for as long as older backups are kept. **Blocker:** the length of a backup cycle is not confirmed.
11. **Optional, once step 8 is complete:** rotate `JWT_SECRET`. This signs everyone out once and touches no stored message or authenticator secret.

### Rollback

**There is no safe return to the old version once the new one has been used.** This holds even before the re-encryption job runs.

| Saved by the new version | What the old version does with it |
|---|---|
| Message text | Shows the stored code to members |
| Attachments | Shows none |
| Two-step sign-in secret (new, or re-encrypted) | Cannot read it, so authenticator codes fail |

- **Before the new version accepts visitors:** the old version can stay, if its own settings (`JWT_SECRET`, `MESSAGE_ENCRYPTION_KEY`) were not changed. Running it on the migrated database has not been tested.
- **After that:** keep a version that has the key ring, and release a correction.
- **Never remove a key while any value still uses it.** If `k1` must stop writing, put another key first: `MESSAGE_KEYS=k2:...,k1:...`. The first key writes, and every listed key reads. Messages on a removed key cannot be read until it is put back.
- **The re-encryption job has no undo.** It rewrites values onto the current key. If it stops part-way, the key-ring version reads both kinds, and the job can be run again.
- **Restoring a backup** brings back the old format, but loses everything saved after the backup. It also needs the keys that were in use when it was made.

## 5. Routine rotation (after the migration)

- Rotate every 12 months, or at once if a key may have been exposed. The interval is a suggestion for the owner to confirm.
- To rotate: generate `k2`, set `MESSAGE_KEYS=k2:...,k1:...`, deploy, run the job, check the dry run shows 0 values on `k1` (`v2:k1` and `t2:k1`), then remove `k1` from the service after one backup cycle. Keep its offline copy while backups need it.
- **If a key is exposed:**
  1. Rotate at once.
  2. Treat messages encrypted with the exposed key as readable by whoever has it plus database access. A key alone reveals nothing without the database.
  3. Follow the incident steps in the privacy policy.

## 6. What this does not change

- It is server-side encryption, not end-to-end. The API can still read messages for the two members, and for audited review of a reported message.
- No message, report or account is deleted or rewritten except for re-encryption of the same text.

## 7. Owner decisions needed

1. ~~Approve the code change on the development branch (section 2).~~ Approved (decision 3B) and built on the development branch; see the status table above.
2. **Partly decided:** the owner alone holds both offline backup copies. Still open: who creates the keys, how and where the copies are kept, when this is done, and who can see the live setting.
3. Confirm the rotation interval (12 months suggested).
4. A date for the production steps in section 4, which require a deployment and a short maintenance window for the backup check.
5. Whether an old `MESSAGE_ENCRYPTION_KEY` is set on the live API, and in what format.
6. How long backups are kept, and who may decide to restore one.
7. Where the rehearsal and the live job may be run.
