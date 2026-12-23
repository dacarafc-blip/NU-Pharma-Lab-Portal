# Firestore Security Specification — NU BS Pharmacy Virtual Laboratory

## 1. Data Invariants

1. **Strict Ownership & PII Isolation (`/users/{userId}`)**:
   - Every document in `/users/{userId}` stores Personally Identifiable Information (`email`, `fullName`, `studentNumber`).
   - Only the authenticated owner (`request.auth.uid == userId`) may `get`, `create`, `update`, or `delete` their own document. `list` is permanently denied (`allow list: if false;`).
2. **Master Gate & Relational Sync (`/users/{userId}/labAttempts/{attemptId}`)**:
   - A `LabAttempt` cannot be created, read, updated, or deleted unless the parent profile document `/users/{userId}` exists and belongs to `request.auth.uid`.
   - `allow list` strictly evaluates `isSignedIn() && isOwner(userId) && resource.data.userId == request.auth.uid;` without calling `get()`/`exists()` to prevent O(n) read cost explosions.
3. **Terminal State Locking for Graded Submissions**:
   - Once a `LabAttempt` reaches `status == 'locked'`, no subsequent `update` or `delete` is permitted.
   - Any attempt transitioning to or created with `status == 'locked'` must supply a valid `CHK-XXXX-XXXX` checksum.
4. **Verified Identity, Immutable Fields & Temporal Integrity**:
   - All writes require `request.auth != null && request.auth.token.email_verified == true`.
   - `uid`/`userId`, `email`, `attemptId`, `experimentId`, `mode`, `datasetCode`, and `createdAt` are immutable after creation.
   - `createdAt == request.time` on `create`; `updatedAt == request.time` on both `create` and `update`.
5. **Volumetric & Schema Strictness (Anti-Shadow-Field & Anti-DoW)**:
   - Exact key allowlists (`hasAll` + `hasOnly`), integer score bounds (`0..100`), bounded `sectionSummary` map (`<= 20` keys), strict string lengths, and regex guards on IDs, `datasetCode`, `checksum`, and `studentNumber`.
6. **Default Deny Catch-All**:
   - Any unmatched collection or path is explicitly denied for all reads and writes.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Category | Target Operation | Malicious Payload / Scenario | Expected Result |
|---|---|---|---|---|
| 1 | Unauthenticated Read | `GET /users/user_alice` | `auth: null` | `PERMISSION_DENIED` |
| 2 | Cross-User PII Leak | `GET /users/user_alice` | `auth: { uid: "user_bob", email_verified: true }` | `PERMISSION_DENIED` |
| 3 | Users Enumeration | `LIST /users` | `auth: { uid: "user_alice", email_verified: true }` | `PERMISSION_DENIED` |
| 4 | Unverified Email Write | `CREATE /users/user_alice` | `email_verified: false` | `PERMISSION_DENIED` |
| 5 | Shadow Field / Role Escalation | `CREATE /users/user_alice` | Valid fields + `{ role: "admin" }` | `PERMISSION_DENIED` |
| 6 | Cross-User Attempt Access | `GET /users/user_alice/labAttempts/EXP1-2026-1001` | `auth: user_bob` | `PERMISSION_DENIED` |
| 7 | Orphaned Attempt (Master Gate) | `CREATE /users/user_ghost/labAttempts/EXP1-2026-1002` | Parent `/users/user_ghost` does not exist | `PERMISSION_DENIED` |
| 8 | Terminal State Tampering | `UPDATE /users/user_alice/labAttempts/EXP1-2026-1001` | Modifying `overallScore` after `existing.status == 'locked'` | `PERMISSION_DENIED` |
| 9 | Locked Attempt Deletion | `DELETE /users/user_alice/labAttempts/EXP1-2026-1001` | Deleting a `locked` graded submission | `PERMISSION_DENIED` |
| 10 | Score Overflow & Invalid Enum | `CREATE /users/user_alice/labAttempts/EXP1-2026-1003` | `{ overallScore: 150, experimentId: "exp99_hack" }` | `PERMISSION_DENIED` |
| 11 | Locked Without Checksum | `UPDATE /users/user_alice/labAttempts/EXP1-2026-1004` | `{ status: "locked", checksum: "" }` | `PERMISSION_DENIED` |
| 12 | Immutable Field / Timestamp Forgery | `UPDATE /users/user_alice/labAttempts/EXP1-2026-1004` | Changing `mode` from `guided` to `graded` or forging `createdAt` | `PERMISSION_DENIED` |

## 3. Additional Collections & RBAC Matrix

| Collection Path | Read (`get` / `list`) | Create | Update | Delete | Key Invariants |
|---|---|---|---|---|---|
| `/admins/{adminId}` | Denied (internal `exists()` check only) | Denied | Denied | Denied | Admin membership managed out-of-band; `isAdmin()` requires `email_verified == true`. |
| `/instructors/{instructorId}` | `get`: self or Admin; `list`: Admin | Admin only | Admin only (immutable `uid`/`createdAt`) | Admin only | Strict email format regex, `assignedSections` bounded (`1..180`). |
| `/labConfigs/{experimentId}` | Any signed-in user | Verified Admin or Instructor | Verified Admin or Instructor | Admin only | ISO-8601 `deadlineIso` regex, `maxGradedAttempts` (`0..20`), `timeLimitMinutes` (`0..480`), `updatedBy == auth.token.email`. |
| `/simulatorLogs/{logId}` | `get`: Admin or Instructor; `list`: Admin or verified Instructor | Verified user (`userId == auth.uid`) | Denied (append-only) | Admin only | All `deductions[0..9]` validated as strings `<= 120`, `studentNumber` regex, valid `eventType` enum, valid `CHK-XXXX-XXXX` when present. |

> [!NOTE]
> Map payloads (`sectionSummary` `<= 20` keys, `stateSnapshot` `<= 40` keys) are flat key-value maps sanitized client-side by `sanitizeFlatMap()` in `src/account-client.ts` before write.

