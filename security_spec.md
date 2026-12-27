# CAA Desk — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Master Gate Membership & Access Tiers**: No non-admin user may read or write any document under `/desks/{deskId}/...` unless `/desks/{deskId}/members/{uid}` exists with `status == 'active'` and `request.auth.token.email_verified == true`. Access tiers (`view`, `deo`, `full`, `admin`) are enforced directly in rules: `view` is strictly read-only, `deo` can only submit attendance, scan/upload shift logs, schedule progress, and case record updates, `full` can manage operational records, and `admin` controls members, roster, settings, overrides, and deletions.
2. **PII Isolation**: User email addresses exist only in `/users/{userId}` and `/desks/{deskId}/memberRequests/{requestId}`. Reads of both paths are strictly restricted to `isOwner(uid) || isAdmin()`. Operational collections (`members`, `deoRoster`, `deoSchedules`, `deoAttendance`, `morningSnapshots`, `dispatchLots`, `shiftLogs`, `handovers`, `excelImports`, `caseChunks`) never store email addresses.
3. **No Self-Assigned Roles**: Non-admin users cannot create or modify `/admins/{uid}`, `/desks/{deskId}/members/{memberId}`, `/desks/{deskId}/deoRoster/{deoId}`, or `/desks/{deskId}/portalSettings/{settingId}`. Access requests in `memberRequests` must be created with `status == 'pending'`.
4. **Immutable Identity & Timestamps**: `deskId`, `createdByUid`/`outgoingByUid`/`importedByUid`/`recordedByUid`, and `createdAt` are immutable after creation. All `createdAt` and `updatedAt` timestamps must strictly equal `request.time`.
5. **Terminal State Locking**: Once a `DispatchLot` or `ShiftHandover` reaches `status == 'acknowledged'`, or a `DeoAttendanceDoc` reaches `status == 'Checked Out'`, non-admin users are strictly forbidden from mutating it.
6. **Atomicity Guarantee**: Creating a `ShiftLog` requires `/desks/{deskId}/portalState/live` to be updated in the exact same atomic batch (`getAfter(...).data.updatedAt == request.time`).
7. **Strict Key & Size Enforcement**: Every create enforces `keys().hasAll(...) && keys().hasOnly(...)`; every update enforces `isValid[Entity](incoming())` plus action-scoped `affectedKeys().hasOnly(...)`; every string has `.size() <= MAX`; every `CaseChunk.records` list is strictly bounded to `1 <= size <= 100`; `hiddenNavTabs`, `retiredPaths`, and `duties` arrays are strictly bounded.
8. **Secure List Queries**: Every `allow list` verifies `resource.data.deskId == deskId` (or `resource.data.uid == request.auth.uid`), preventing unscoped query scraping.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)

1. **Unverified Admin Email Spoof**: Caller with `email: "prokashbarman@gmail.com"` and `email_verified: false` attempting `GET /desks/ranaghat1_bdo_caa`.
2. **Self-Assigned Admin Escalation**: Regular user creating `/admins/{uid}` or `/desks/ranaghat1_bdo_caa/members/{uid}` with `accessLevel: "admin"`.
3. **View-Only Write Bypass**: Approved `view` member attempting to update `/desks/ranaghat1_bdo_caa/portalState/live` or create a `DeoScheduleDoc`.
4. **Shadow Ghost Field Injection**: Active editor creating a `DispatchLot` or `MorningSnapshotDoc` with an extra key `isApprovedByDM: true`.
5. **Cross-User PII Harvest**: Non-admin member attempting `GET /users/{otherUid}` or `LIST /users`.
6. **Identity Spoofing on Shift Log / Attendance**: Member A creating a `ShiftLog` with `createdByUid: "memberB_uid"` or `DeoAttendanceDoc` with `recordedByUid: "memberB_uid"`.
7. **Client Timestamp Forgery**: Member creating a `ShiftLog` or `DeoAttendanceDoc` with a backdated client timestamp (`createdAt != request.time`).
8. **Non-Atomic Orphaned Shift Log**: Member creating a `ShiftLog` without updating `/desks/ranaghat1_bdo_caa/portalState/live.updatedAt == request.time` in the same batch.
9. **Terminal State Tampering**: Non-admin updating an already `Checked Out` `DeoAttendanceDoc` back to `Present`, or altering an `acknowledged` `DispatchLot`.
10. **Value Poisoning on Allowed Key**: Editor updating `DeoScheduleDoc.remarks` with a 10,000-character string (exceeds `maxLength: 500`) or wrong type (boolean).
11. **ID Poisoning & Unbounded Array Exhaustion**: Uploading a `CaseChunk` with a 200-char invalid ID or `records.size() == 250` (exceeds `100` cap).
12. **Revoked Member Ghost Access**: Member whose `/desks/ranaghat1_bdo_caa/members/{uid}.status` was set to `'revoked'` attempting to `LIST` or `CREATE` in `shiftLogs`, `deoAttendance`, or `caseChunks`.
