# OpenJarvis Security Specification

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document under `/users/{userId}/...` belongs solely to `userId` (`request.auth.uid == userId && incoming().ownerId == request.auth.uid`).
2. **Verified Email Mandate**: All reads and writes require an authenticated user with `request.auth.token.email_verified == true`.
3. **Immutable Audit Fields**: `ownerId` and `createdAt` can never change after creation. `createdAt` and `updatedAt` must equal `request.time`.
4. **Parent Session Integrity**: A message in `/users/{userId}/sessions/{sessionId}/messages/{messageId}` requires the parent session document `/users/{userId}/sessions/{sessionId}` to exist and belong to `userId`.
5. **Strict Schema & Bounds**: Every write validates required/allowed keys (`hasAll` + `hasOnly`), data types, enum values, array sizes (`<= 20`), and string length limits to prevent shadow updates and storage poisoning.

## 2. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/u1/memories/m1`.
2. Authenticated user `u2` attempting to read or list `/users/u1/tasks`.
3. Authenticated user `u1` creating a memory with `ownerId: "u2"` (Identity Spoofing).
4. Unverified email user (`email_verified: false`) attempting to write `/users/u1/private/profile`.
5. Creating a `ChatSession` with an extra shadow field `isAdmin: true`.
6. Creating a `MemoryItem` with invalid `category: "secret_admin"`.
7. Creating a `TaskItem` with client-forged `createdAt` timestamp not equal to `request.time`.
8. Updating a `TaskItem` to change its `ownerId` or `createdAt`.
9. Updating a `NoteItem` with a 50,000-character string exceeding `15000` maxLength.
10. Creating a document with an invalid 200-character document ID containing `$` or `/` (ID Poisoning).
11. Creating a `ChatMessage` for a nonexistent parent `sessionId`.
12. Creating a `ChatMessage` with `toolCalls` array exceeding 20 elements.
