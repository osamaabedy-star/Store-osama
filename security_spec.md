# Firestore Security Specification

## 1. Data Invariants
1. **Secret Drive URL Isolation**: `noteSecrets/{noteId}` holds `driveUrl` and `driveFileId` and is strictly readable and writable only by verified admins (`isAdmin()`). Public visitors can never read or list `noteSecrets`.
2. **Published-Only Public Listing**: Unauthenticated or non-admin visitors may only `list` `notes` where `resource.data.isPublished == true`.
3. **Preview Page Cap & Master Gate**: `notes/{noteId}/previewPages/{pageId}` accepts only `pageNumber` in `1..7` and enforces parent visibility (`isPublished == true || isAdmin()`) via `get()`.
4. **Immutable Ownership & Creation Time**: `ownerUid` and `createdAt` on `notes` cannot be mutated after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. **Verified Admin Identity**: Admin recognition requires `request.auth != null` and `request.auth.token.email_verified == true` for the primary admin email, or a trusted `admins/{uid}` record.
6. **Strict Field Allowlists & Size Bounds**: Every `create` and `update` enforces `hasAll`, `hasOnly`, `affectedKeys().hasOnly()`, string lengths, and `isValidId()` path validation.
7. **Server-Only Download Codes (`downloadCodes`)**: `/downloadCodes/{codeId}` and `/rateLimits/{ipHash}` strictly deny all client SDK reads, lists, creates, updates, and deletes (`allow read, write: if false;`). All creation, revocation, validation, atomic single-use / bundle consumption, and short-lived signed URL / streamed PDF delivery are executed exclusively via Firebase Admin SDK on the server.
8. **Admin-Only Download Counters**: `/noteStats/{noteId}` allows `get` and `list` exclusively for `isAdmin()`, and restricts public counter mutations strictly to `+1` increments (`downloadCount == resource.data.downloadCount + 1` or `1` on create) for published notes with `updatedAt == request.time`.

## 2. The "Dirty Dozen" Attack Payloads
1. Unauthenticated read of `/noteSecrets/note_1` -> `PERMISSION_DENIED`
2. Authenticated non-admin read/list of `/noteSecrets` -> `PERMISSION_DENIED`
3. Unverified email spoofing admin email (`email_verified: false`) writing to `/notes/note_1` -> `PERMISSION_DENIED`
4. Unauthenticated list of `/notes` without `isPublished == true` filter (scraping unpublished drafts) -> `PERMISSION_DENIED`
5. Shadow field injection on `/notes/note_1` (`isAdminOverride: true`) -> `PERMISSION_DENIED`
6. Oversized ID poisoning (`/notes/` + 300-char ID) -> `PERMISSION_DENIED`
7. Client-forged timestamp (`createdAt` != `request.time`) -> `PERMISSION_DENIED`
8. Spoofed `ownerUid` on create (`ownerUid != request.auth.uid`) -> `PERMISSION_DENIED`
9. Mutating `ownerUid` or `createdAt` during update -> `PERMISSION_DENIED`
10. Preview page exceeding 7 pages (`pageNumber: 8`) -> `PERMISSION_DENIED`
11. Invalid WhatsApp format (`whatsappNumber: "javascript:alert(1)"`) -> `PERMISSION_DENIED`
12. Non-admin modifying `/storeSettings/main`, listing `/downloadCodes`, or reading `/noteStats` -> `PERMISSION_DENIED`
