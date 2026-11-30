# PPG Digital review V1.2

Baseline: `068d4f2` (V1.1). Target: `/ppg-review.html` only. No production menu, Dashboard Kelompok script, root service worker, or JAWARA subscription is changed.

## Behavior

- Choose group, search at least two characters, select an exact person, and enter. The server determines parent, teacher, management, and BK permissions from current records. People with both parent and staff roles can switch modes without another login.
- Name selection deliberately follows the agreed Dashboard model. It is a convenience identity selection, not proof of identity. Ordinary reports/class operations use the chosen person's existing assignments. The first PIN enrollment is likewise a first claim by the selected person, as requested; protect initial enrollment operationally before any production rollout.
- Private conversations, contacts, photos, follow-up tasks and notification enrollment require a separate six digit PIN. First enrollment requires matching confirmation. PINs are bcrypt hashes; tokens are random, stored only as hashes in the database, never in browser storage.
- V1.2 private requests require both a live operational session and a matching PIN session. Attempts are limited per identity and IP. The still-deployed V1.1 PIN endpoint shares the same per-account throttle. A legacy browser without an operational header may use its verified PIN session for its former combined identity flow; an invalid/expired supplied operational header never falls back. Chat locks after ten minutes without interaction; locking chat leaves class/report mode usable. Account sessions expire after two hours.
- Class creation, date/student/teacher attendance correction, materials/individual notes and finishing continue to use existing `ppg_state` data, permissions, row locks, revision checks and audit logs. New review classes now also enter `ppg_class_session` in the same transaction. Date validation uses Asia/Jakarta.
- Published report PDF uses the existing `raport-pdf-v2.js` renderer and published snapshot. An absent publication keeps PDF buttons disabled; no report is invented.

## Phone push

The notification button is inside unlocked communication. Permission is requested on a button tap. On supported iPhones, add the review page to the Home Screen and launch it there first. Devices without support/permission get an explanatory status.

The dedicated `/ppg-review-sw.js` registration has scope `/ppg-review-push/`, which does not intercept any page's fetches or replace `/sw.js`. A separate manifest enables the review Home Screen entry.

Subscriptions are private and bound server-side to the PIN identity. Logout removes this device's binding, using the captured old account token even after asynchronous UI cleanup. Other accounts on the same device can replace the binding only after unlocking their own PIN. No JAWARA subscription is modified.

New private messages (including photo message records) enqueue jobs after the recipient list has been checked. `pg_net` invokes `ppg-review-push`; a named `pg_cron` job retries up to five dispatches within 24 hours. Each job needs a random capability; claim/acknowledgement RPCs are service-role-only and serialize concurrent claims. Already delivered endpoints are excluded from retries after a partial failure. HTTP 404/410 removes expired subscriptions. Delivery is best effort; a network failure between delivery and acknowledgement can still produce a duplicate.

Notifications contain only “Ada komunikasi privat baru. Buka dengan PIN Anda.” No sender, child, topic, photo or message preview is included. Click destinations are restricted to the same-origin review page. Opening a notification still requires selecting a name and unlocking the PIN.

The Edge Function reuses the existing project VAPID environment secrets. It does not expose or log them. `POST {"action":"health"}` reports configuration compatibility without sending a notification. The only key in client/SQL is the existing public anon key.

## Validation performed on 30 November 2026

- SQL UAT: **passed**, with synthetic identities and a final rollback. Covers name/group selection, parent/teacher/dual roles, family token, blocked private access without PIN, hash storage, wrong PIN and confirmation, cross-identity denial, account throttling across IPs, legacy endpoint throttle compatibility, unauthorized thread/photo/task access, backdate, future/duplicate denial, assignment boundaries, stale revisions, both attendance types, materials/notes, class completion, mirror consistency, audit records, photos, follow-ups, subscription idempotency/SSRF rejection, queue/claim/acknowledgement and revoked tokens.
- DOM tests: **passed** for parent/teacher/dual modes, family calendar, no operational PIN prompt, PIN-only chat, XSS-safe message rendering, PIN locking without account logout, stale responses, device binding cleanup and no browser-persisted tokens.
- Worker/Edge unit tests: **passed** for generic payloads, malformed push, safe URL handling, missing/invalid job capabilities, delivery, expiry, retry and failed acknowledgement.
- Live Edge configuration check: **HTTP 200**, `{"ok":true,"configured":true}`. Invalid job: **HTTP 400**. No real recipient notification was sent by UAT.
- Browser: review login and name search rendered successfully. Signing in as a real person was declined by automatic action review; synthetic tests were used instead.
- Post-rollback check confirmed zero synthetic jamaah, review PINs, messages, push jobs and subscriptions remained.
- Supabase security/performance advisors were inspected. Intentional private tables have RLS with no direct policies; guarded public RPCs remain SECURITY DEFINER and therefore generate the corresponding advisor warnings. These warnings are not represented as fully cleared. Existing unrelated project advisories were left outside this change.

Physical Android/iPhone delivery, lock-screen display and Home Screen installation require verification on an actual phone; this is the remaining device acceptance check. Backend configuration and automated sender/worker tests do not establish physical delivery.

## Re-run

```sh
npm ci --prefix tests
npm test --prefix tests
```

Run `tests/ppg-review-uat.sql` as database owner in one session; retain its `BEGIN`/`ROLLBACK`. Do not split the script or commit its fixtures. `pg_net` sends only after commit, so the rollback also discards synthetic queued HTTP calls.

All five migrations are review-specific and were applied in order. They rely on the existing UBNB schema and V1.1 review RPCs. The additional fixes are kept as separate migrations so the recorded migration history matches the deployed definitions.

Production integration remains pending the owner's approval. This review still reads/writes the shared existing database according to its assigned permissions; it is a separate UI, not a separate copy of operational data.
