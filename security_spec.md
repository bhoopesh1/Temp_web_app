# Security Specification — Dayleaf Firestore Rules

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every user profile (`/users/{userId}`), task list (`/users/{userId}/lists/{listId}`), and task (`/users/{userId}/tasks/{taskId}`) is readable and writable exclusively by the authenticated owner (`request.auth.uid == userId`), with `request.auth.token.email_verified == true` required for all mutations.
2. **PII Isolation**: User profile documents contain `email` and cannot be listed (`allow list: if false`) or read by any non-owner.
3. **Referential Integrity**: A task referencing a non-empty `listId` must point to an existing list document under the same owner (`/users/{userId}/lists/{listId}`).
4. **Temporal & Identity Immutability**: `ownerId`/`uid` and `createdAt` are immutable after creation; `createdAt` (on create) and `updatedAt` (on create/update) must equal `request.time`.
5. **Bounded Payloads**: All strings, IDs, tag arrays (`<= 10`), and subtask arrays (`<= 25`) are strictly bounded in type, format, and length.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write**: Create a task without `request.auth` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create a list -> `PERMISSION_DENIED`.
3. **Cross-User Identity Spoof**: User A writes to `/users/userB/tasks/t1` with `ownerId: "userB"` -> `PERMISSION_DENIED`.
4. **Shadow/Ghost Field Injection**: User creates a task containing an undeclared `isAdmin: true` field -> `PERMISSION_DENIED`.
5. **Oversized Document ID Poisoning**: User writes to `/users/{uid}/tasks/` with a 300-char or symbol-laden doc ID -> `PERMISSION_DENIED`.
6. **PII Directory Scraping**: Authenticated user runs a `list` query on `/users` -> `PERMISSION_DENIED`.
7. **Orphaned List Reference**: User creates a task with `listId: "nonexistent_list_99"` -> `PERMISSION_DENIED`.
8. **Backdated Timestamp Forgery**: User submits a client-forged `createdAt` not equal to `request.time` -> `PERMISSION_DENIED`.
9. **Immutable Field Tampering**: User updates a task attempting to mutate `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
10. **Unbounded Tag Array Exhaustion**: User submits 15 tags on a task (cap is 10) -> `PERMISSION_DENIED`.
11. **Malformed Subtask Type Poisoning**: User submits `subtasks: [{ id: "1", title: 12345, completed: "yes" }]` -> `PERMISSION_DENIED`.
12. **Streak Inflation Cheat**: User updates profile setting `longestStreak: 1` while `currentStreak: 50` -> `PERMISSION_DENIED`.
