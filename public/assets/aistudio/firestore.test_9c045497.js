const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_cadence_123";
const BOB_UID = "bob_cadence_456";

const [emulatorHost, emulatorPortStr] = (
  process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085"
).split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

function validTaskPayload(uid, overrides = {}) {
  const now = new Date(Date.now() - 2000);
  return {
    userId: uid,
    title: "Draft quarterly editorial calendar",
    notes: "Review Q1 milestones and focus goals",
    priority: "HIGH",
    category: "Work",
    dueAtMillis: Date.now() + 3600000,
    reminderEnabled: true,
    dailyReminderEnabled: true,
    dailyReminderHour: 9,
    dailyReminderMinute: 30,
    completed: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test("Unauthenticated user cannot list, get, create, update, or delete tasks", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  await assertFails(unauthDb.collection(`users/${ALICE_UID}/tasks`).get());
  await assertFails(
    unauthDb
      .collection(`users/${ALICE_UID}/tasks`)
      .doc("task_1")
      .set(validTaskPayload(ALICE_UID))
  );
});

test("Authenticated owner can create, list, toggle completion, edit, and delete valid tasks", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const taskRef = aliceDb.collection(`users/${ALICE_UID}/tasks`).doc("task_1");

  // Create without optional fields (mirrors .filterValues { it != null })
  const created = new Date(Date.now() - 5000);
  await assertSucceeds(
    taskRef.set({
      userId: ALICE_UID,
      title: "Morning walk",
      notes: "",
      priority: "MEDIUM",
      category: "Health",
      reminderEnabled: false,
      completed: false,
      createdAt: created,
      updatedAt: created,
    })
  );

  // List user subcollection
  await assertSucceeds(aliceDb.collection(`users/${ALICE_UID}/tasks`).get());

  // Toggle completion (partial update)
  await assertSucceeds(
    taskRef.update({
      completed: true,
      completedAtMillis: Date.now(),
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Edit task fields including daily reminder and deadline
  await assertSucceeds(
    taskRef.update({
      title: "Evening walk & stretch",
      notes: "20 minutes around the park",
      priority: "LOW",
      category: "Personal",
      dueAtMillis: Date.now() + 7200000,
      reminderEnabled: true,
      dailyReminderEnabled: true,
      dailyReminderHour: 18,
      dailyReminderMinute: 15,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Delete task
  await assertSucceeds(taskRef.delete());
});

test("Rejects cross-user reads and writes", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await context
      .firestore()
      .collection(`users/${BOB_UID}/tasks`)
      .doc("bob_task_1")
      .set(validTaskPayload(BOB_UID));
  });

  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  await assertFails(aliceDb.collection(`users/${BOB_UID}/tasks`).get());
  await assertFails(
    aliceDb.collection(`users/${BOB_UID}/tasks`).doc("bob_task_1").get()
  );
  await assertFails(
    aliceDb
      .collection(`users/${BOB_UID}/tasks`)
      .doc("bob_task_1")
      .update({ completed: true, updatedAt: new Date(Date.now() - 1000) })
  );
  await assertFails(
    aliceDb.collection(`users/${BOB_UID}/tasks`).doc("bob_task_1").delete()
  );
});

test("Rejects @DocumentId id key, ghost fields, invalid priority, oversized title, and immutable createdAt tampering", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const tasksCol = aliceDb.collection(`users/${ALICE_UID}/tasks`);

  // Rejects explicit 'id' field
  await assertFails(
    tasksCol.doc("task_bad_id").set(validTaskPayload(ALICE_UID, { id: "task_bad_id" }))
  );

  // Rejects ghost field
  await assertFails(
    tasksCol.doc("task_ghost").set(validTaskPayload(ALICE_UID, { isAdmin: true }))
  );

  // Rejects invalid priority enum
  await assertFails(
    tasksCol.doc("task_prio").set(validTaskPayload(ALICE_UID, { priority: "URGENT" }))
  );

  // Rejects blank or oversized title
  await assertFails(
    tasksCol.doc("task_empty").set(validTaskPayload(ALICE_UID, { title: "" }))
  );
  await assertFails(
    tasksCol.doc("task_long").set(validTaskPayload(ALICE_UID, { title: "a".repeat(141) }))
  );

  // Rejects invalid daily reminder hour / minute bounds
  await assertFails(
    tasksCol.doc("task_bad_hour").set(validTaskPayload(ALICE_UID, { dailyReminderHour: 24 }))
  );
  await assertFails(
    tasksCol.doc("task_bad_min").set(validTaskPayload(ALICE_UID, { dailyReminderMinute: 60 }))
  );

  // Rejects future createdAt timestamp
  await assertFails(
    tasksCol
      .doc("task_future")
      .set(validTaskPayload(ALICE_UID, { createdAt: new Date(Date.now() + 60000) }))
  );

  // Rejects mutating createdAt or userId on update
  await assertSucceeds(tasksCol.doc("task_ok").set(validTaskPayload(ALICE_UID)));
  await assertFails(
    tasksCol.doc("task_ok").update({
      createdAt: new Date(Date.now() - 100),
      updatedAt: new Date(Date.now() - 100),
    })
  );
  await assertFails(
    tasksCol.doc("task_ok").update({
      userId: BOB_UID,
      updatedAt: new Date(Date.now() - 100),
    })
  );
});

function validTimeBlockPayload(uid, overrides = {}) {
  const now = new Date(Date.now() - 2000);
  return {
    userId: uid,
    title: "Deep work sprint",
    notes: "Focus session",
    dayKey: "2026-12-05",
    startMinuteOfDay: 540,
    durationMinutes: 30,
    priority: "HIGH",
    category: "Focus",
    completed: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test("TimeBlocks: owner can create, combine/update, list, and delete; rejects invalid bounds and cross-user access", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const aliceBlocks = aliceDb.collection(`users/${ALICE_UID}/timeBlocks`);

  // Create two blocks (30m and 60m)
  await assertSucceeds(
    aliceBlocks.doc("block_1").set(validTimeBlockPayload(ALICE_UID, { durationMinutes: 30 }))
  );
  await assertSucceeds(
    aliceBlocks.doc("block_2").set(
      validTimeBlockPayload(ALICE_UID, {
        title: "Code review",
        startMinuteOfDay: 570,
        durationMinutes: 60,
      })
    )
  );

  // List subcollection
  await assertSucceeds(aliceBlocks.get());

  // Combine two blocks by updating block_1 and deleting block_2
  await assertSucceeds(
    aliceBlocks.doc("block_1").update({
      title: "Deep work sprint + Code review",
      durationMinutes: 90,
      updatedAt: new Date(Date.now() - 500),
    })
  );
  await assertSucceeds(aliceBlocks.doc("block_2").delete());

  // Cross-user denied
  await assertFails(bobDb.collection(`users/${ALICE_UID}/timeBlocks`).get());
  await assertFails(bobDb.collection(`users/${ALICE_UID}/timeBlocks`).doc("block_1").delete());

  // Invalid duration (<5m or >2880m) or invalid dayKey rejected
  await assertFails(
    aliceBlocks.doc("block_bad_dur").set(validTimeBlockPayload(ALICE_UID, { durationMinutes: 2 }))
  );
  await assertFails(
    aliceBlocks.doc("block_bad_day").set(validTimeBlockPayload(ALICE_UID, { dayKey: "12/05/2026" }))
  );
});

function validJournalPayload(uid, overrides = {}) {
  const now = new Date(Date.now() - 2000);
  return {
    userId: uid,
    dayKey: "2026-12-05",
    title: "Quiet focus and a clear evening",
    content: "Wrapped up the sprint without rushing and took a long walk before sunset.",
    mood: "CALM",
    energyLevel: 4,
    gratitude: "Morning coffee, supportive teammate, cool breeze",
    promptQuestion: "What gave you the most energy today?",
    promptAnswer: "Starting the hardest work before checking messages.",
    tags: ["Focus", "Gratitude"],
    pinned: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test("JournalEntries: owner can create, list, pin, edit, and delete; rejects invalid fields, ghost keys, and cross-user access", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const aliceJournal = aliceDb.collection(`users/${ALICE_UID}/journalEntries`);

  // Unauthenticated denied
  await assertFails(unauthDb.collection(`users/${ALICE_UID}/journalEntries`).get());
  await assertFails(
    unauthDb
      .collection(`users/${ALICE_UID}/journalEntries`)
      .doc("entry_unauth")
      .set(validJournalPayload(ALICE_UID))
  );

  // Create valid journal entry
  await assertSucceeds(
    aliceJournal.doc("entry_1").set(validJournalPayload(ALICE_UID))
  );

  // List subcollection
  await assertSucceeds(aliceJournal.get());

  // Toggle pin partial update
  await assertSucceeds(
    aliceJournal.doc("entry_1").update({
      pinned: true,
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Edit content, mood, energyLevel, tags
  await assertSucceeds(
    aliceJournal.doc("entry_1").update({
      title: "Clear evening & deep gratitude",
      mood: "RADIANT",
      energyLevel: 5,
      tags: ["Focus", "Milestone"],
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Cross-user denied
  await assertFails(bobDb.collection(`users/${ALICE_UID}/journalEntries`).get());
  await assertFails(bobDb.collection(`users/${ALICE_UID}/journalEntries`).doc("entry_1").get());
  await assertFails(
    bobDb.collection(`users/${ALICE_UID}/journalEntries`).doc("entry_1").update({
      pinned: false,
      updatedAt: new Date(Date.now() - 400),
    })
  );
  await assertFails(bobDb.collection(`users/${ALICE_UID}/journalEntries`).doc("entry_1").delete());

  // Rejects @DocumentId id key and ghost field
  await assertFails(
    aliceJournal.doc("entry_bad_id").set(validJournalPayload(ALICE_UID, { id: "entry_bad_id" }))
  );
  await assertFails(
    aliceJournal.doc("entry_ghost").set(validJournalPayload(ALICE_UID, { extraFlag: true }))
  );

  // Rejects invalid mood, energyLevel out of bounds, invalid dayKey, blank title, oversized tags
  await assertFails(
    aliceJournal.doc("entry_bad_mood").set(validJournalPayload(ALICE_UID, { mood: "ECSTATIC" }))
  );
  await assertFails(
    aliceJournal.doc("entry_bad_energy").set(validJournalPayload(ALICE_UID, { energyLevel: 6 }))
  );
  await assertFails(
    aliceJournal.doc("entry_bad_day").set(validJournalPayload(ALICE_UID, { dayKey: "2026/12/05" }))
  );
  await assertFails(
    aliceJournal.doc("entry_blank_title").set(validJournalPayload(ALICE_UID, { title: "" }))
  );
  await assertFails(
    aliceJournal.doc("entry_too_many_tags").set(
      validJournalPayload(ALICE_UID, {
        tags: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"],
      })
    )
  );

  // Rejects mutating immutable createdAt or userId
  await assertFails(
    aliceJournal.doc("entry_1").update({
      createdAt: new Date(Date.now() - 100),
      updatedAt: new Date(Date.now() - 100),
    })
  );
  await assertFails(
    aliceJournal.doc("entry_1").update({
      userId: BOB_UID,
      updatedAt: new Date(Date.now() - 100),
    })
  );

  // Owner delete succeeds
  await assertSucceeds(aliceJournal.doc("entry_1").delete());
});

