# Firestore Security Specification — NU BS Pharmacy Virtual Laboratory

## 1. Data Invariants

1. **Strict Ownership & PII Isolation (`/users/{userId}`)**:
   - Every document in `/users/{userId}` stores Personally Identifiable Information (`email`, `fullName`, `studentNumber`).
   - Only the authenticated user whose `request.auth.uid == userId` may `get`, `create`, `update`, or `delete` their own document.
   - `list` is permanently denied (`allow list: if false;`) to prevent user account enumeration or scraping.
2. **Verified Identity Enforcement**:
   - All write operations (`create`, `update`, `delete`) require `request.auth != null && request.auth.token.email_verified == true`.
   - `uid` in the document body must strictly match both `request.auth.uid` and the `{userId}` path parameter.
   - `email` in the document body must strictly match `request.auth.token.email`.
3. **Immutable Identity & Temporal Integrity**:
   - `uid`, `email`, and `createdAt` are immutable after creation.
   - `createdAt` must equal `request.time` on `create`.
   - `updatedAt` must equal `request.time` on both `create` and `update`.
4. **Volumetric & Schema Strictness (Anti-Shadow-Field & Anti-DoW)**:
   - Every document must contain the exact 9 allowed keys (`hasAll` + `hasOnly`).
   - Every string field enforces strict `minLength`/`maxLength` boundaries and regex validation where applicable (`uid`, `studentNumber`).
   - Document path ID `{userId}` is validated via `isValidId(userId)` (`<= 128` chars, `^[a-zA-Z0-9_\-]+$`).
   - `programTrack` is restricted to the 3 allowed curriculum strings.
5. **Default Deny Catch-All**:
   - Any unmatched collection or path is explicitly denied for all reads and writes.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Category | Target Operation | Malicious Payload / Scenario | Expected Result |
|---|---|---|---|---|
| 1 | Unauthenticated Read | `GET /users/user_alice` | `auth: null` | `PERMISSION_DENIED` |
| 2 | Cross-User PII Leak | `GET /users/user_alice` | `auth: { uid: "user_bob", email_verified: true }` | `PERMISSION_DENIED` |
| 3 | Collection Enumeration | `LIST /users` | `auth: { uid: "user_alice", email_verified: true }` | `PERMISSION_DENIED` |
| 4 | Unverified Email Write | `CREATE /users/user_alice` | `auth: { uid: "user_alice", email: "alice@nu.edu.ph", email_verified: false }` | `PERMISSION_DENIED` |
| 5 | Identity Spoofing (UID Mismatch) | `CREATE /users/user_alice` | `{ uid: "user_bob", email: "alice@nu.edu.ph", ... }` as `user_alice` | `PERMISSION_DENIED` |
| 6 | Email Spoofing | `CREATE /users/user_alice` | `{ uid: "user_alice", email: "dean@nu.edu.ph", ... }` as `alice@nu.edu.ph` | `PERMISSION_DENIED` |
| 7 | Shadow Field / Privilege Escalation | `CREATE /users/user_alice` | Valid fields + `{ role: "admin", isVerified: true }` | `PERMISSION_DENIED` |
| 8 | Timestamp Forgery | `CREATE /users/user_alice` | `{ ..., createdAt: Timestamp(2020-01-01), updatedAt: Timestamp(2020-01-01) }` | `PERMISSION_DENIED` |
| 9 | Immutable Field Tampering | `UPDATE /users/user_alice` | Changing `email` or `createdAt` or `uid` | `PERMISSION_DENIED` |
| 10 | Value Poisoning (Oversized String) | `UPDATE /users/user_alice` | `{ fullName: "A".repeat(200), updatedAt: request.time }` | `PERMISSION_DENIED` |
| 11 | Invalid Regex / Enum Poisoning | `UPDATE /users/user_alice` | `{ studentNumber: "<script>alert(1)</script>", programTrack: "AdminTrack" }` | `PERMISSION_DENIED` |
| 12 | Path ID Poisoning | `CREATE /users/../../../evil` | Invalid `{userId}` containing disallowed path characters or >128 chars | `PERMISSION_DENIED` |
