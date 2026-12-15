# Security Specification — Rasid Alpha (Owner-Only Private Access)

## 1. Data Invariants
1. **Single-Owner Gate**: Only the verified owner Google account (`alfahad.fy@gmail.com` with `email_verified == true`) may read, create, update, or delete any document in `/savedSites/{siteId}`.
2. **Identity Integrity**: Every `/savedSites/{siteId}` document MUST have `ownerUid == request.auth.uid` on create and remain immutable on update.
3. **Path Variable Hardening**: `siteId` MUST match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
4. **Strict Schema & Bounds**: No unknown/shadow fields; `locationName` <= 200 chars, `notes` <= 2000 chars, `lat` in `[-90, 90]`, `lng` in `[-180, 180]`, `radiusMeters` in `[1, 100000]`.
5. **Temporal Integrity**: `createdAt == request.time` on create (immutable thereafter); `updatedAt == request.time` on create and update.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated read/write**: `auth = null` attempting `get` or `create` on `/savedSites/site_1`.
2. **Other Google user**: `email = "attacker@gmail.com"`, `email_verified = true` attempting `get` or `list` on `/savedSites`.
3. **Email spoofing (unverified owner email)**: `email = "alfahad.fy@gmail.com"`, `email_verified = false` attempting `get` or `create`.
4. **Identity spoofing (`ownerUid` mismatch)**: Owner creating doc with `ownerUid: "other_uid"`.
5. **Shadow field injection**: Owner creating doc with extra key `isAdmin: true`.
6. **ID poisoning**: Owner creating doc at `/savedSites/a...1500chars` or `/savedSites/bad$id`.
7. **String exhaustion**: Owner creating doc with `locationName` of 5000 characters.
8. **Coordinate out-of-range**: Owner creating doc with `lat: 999` or `lng: -999`.
9. **Client-forged timestamp**: Owner creating doc with `createdAt: "2020-01-01"` instead of `request.time`.
10. **Immutable field mutation**: Owner updating `ownerUid` or `createdAt` or `siteId`.
11. **Value poisoning on update**: Owner updating `locationName` to a boolean `true` or 500-char string.
12. **Unconstrained collection read on unknown path**: Owner attempting read/write on `/unknownCollection/doc1` (blocked by default-deny catch-all).
