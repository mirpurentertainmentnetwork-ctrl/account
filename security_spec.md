# Socializor Account — Security Specification & Threat Model

## 1. Data Invariants
1. **User Isolation**: A user document `/users/{userId}` and all its subcollections (`passkeys`, `devices`, `linked_apps`, `contacts`) may only be read, created, updated, or deleted by the authenticated owner whose `request.auth.uid == userId`.
2. **Domain Email Integrity**: `domain_email` must strictly match `^[a-z0-9._-]+@socializor\.xyz$` and `original_gmail` must be a valid email address (`<= 254` chars). Neither `uid`, `original_gmail`, `domain_email`, nor `createdAt` can be mutated after creation.
3. **No Shadow Fields**: Every document write (`create` and `update`) enforces strict key allowlists (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update) and explicit type/length bounds synchronized with `firebase-blueprint.json`.
4. **Server Timestamps**: `createdAt` and `updatedAt` must equal `request.time` on creation, and `updatedAt` must equal `request.time` on update.
5. **No Blanket Collection Enumeration**: `allow list` on `/users` is strictly `false`; `allow list` on subcollections enforces both `isOwner(userId)` and `resource.data.uid == request.auth.uid`.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Unauthenticated user read**: `GET /users/{uid}` with `auth = null` -> `PERMISSION_DENIED`.
2. **Cross-user profile read**: `GET /users/victimUid` signed in as `attackerUid` -> `PERMISSION_DENIED`.
3. **User directory scraping**: `LIST /users` signed in as any user -> `PERMISSION_DENIED`.
4. **UID spoofing on create**: `CREATE /users/{attackerUid}` with `uid: "victimUid"` -> `PERMISSION_DENIED`.
5. **Shadow field injection**: `CREATE /users/{uid}` with extra field `isAdmin: true` -> `PERMISSION_DENIED`.
6. **Domain hijacking**: `CREATE /users/{uid}` with `domain_email: "admin@evil.com"` -> `PERMISSION_DENIED`.
7. **Immutable field tampering**: `UPDATE /users/{uid}` modifying `original_gmail` or `createdAt` -> `PERMISSION_DENIED`.
8. **Client timestamp forgery**: `CREATE /users/{uid}` with backdated `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
9. **Oversized string DoS**: `UPDATE /users/{uid}` with 50KB `firstName` -> `PERMISSION_DENIED`.
10. **Path variable poisoning**: `CREATE /users/{uid}/passkeys/bad$id/path` -> `PERMISSION_DENIED`.
11. **Cross-user passkey injection**: `CREATE /users/victimUid/passkeys/pk1` as `attackerUid` -> `PERMISSION_DENIED`.
12. **Unbounded subcollection list**: `LIST /users/victimUid/contacts` as `attackerUid` -> `PERMISSION_DENIED`.
