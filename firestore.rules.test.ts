/**
 * Dirty Dozen Security Rule Verification Vectors for Dayleaf Firestore Rules.
 * Validates invariants against /users/{userId}, /users/{userId}/lists/{listId}, and /users/{userId}/tasks/{taskId}.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated task create',
    operation: 'create',
    path: '/users/userA/tasks/t1',
    auth: null,
    payload: { ownerId: 'userA', title: 'Sneaky task' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email list create',
    operation: 'create',
    path: '/users/userA/lists/l1',
    auth: { uid: 'userA', email_verified: false },
    payload: { ownerId: 'userA', name: 'Work', color: '#2D5A4C', sortOrder: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-user task write',
    operation: 'create',
    path: '/users/userB/tasks/t1',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userB', title: 'Hijack' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow field injection (isAdmin)',
    operation: 'create',
    path: '/users/userA/tasks/t2',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      listId: '',
      title: 'Normal title',
      notes: '',
      completed: false,
      completedDate: '',
      dueDate: '',
      dueTime: '',
      priority: 'none',
      tags: [],
      recurrence: 'none',
      subtasks: [],
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Invalid oversized document ID',
    operation: 'create',
    path: `/users/userA/tasks/${'x'.repeat(200)}`,
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', title: 'ID overflow' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'PII user collection list scraping',
    operation: 'list',
    path: '/users',
    auth: { uid: 'userA', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned listId reference',
    operation: 'create',
    path: '/users/userA/tasks/t3',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', listId: 'nonexistent_list_99', title: 'Orphan' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Forged historical timestamp',
    operation: 'create',
    path: '/users/userA/tasks/t4',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', title: 'Forged date', createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Immutable createdAt mutation on update',
    operation: 'update',
    path: '/users/userA/tasks/t5',
    auth: { uid: 'userA', email_verified: true },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Tag array exceeds 10 items',
    operation: 'create',
    path: '/users/userA/tasks/t6',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      tags: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Malformed subtask element types',
    operation: 'create',
    path: '/users/userA/tasks/t7',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      subtasks: [{ id: 's1', title: 12345, completed: 'yes' }],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Streak invariant violation (currentStreak > longestStreak)',
    operation: 'update',
    path: '/users/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { currentStreak: 50, longestStreak: 1 },
    expected: 'PERMISSION_DENIED',
  },
];
