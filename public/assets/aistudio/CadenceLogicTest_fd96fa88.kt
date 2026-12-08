package com.example

import com.example.data.model.TaskFilterScope
import com.example.data.model.TaskItem
import com.example.data.model.TaskPriority
import com.example.data.preferences.AppPreferences
import com.example.data.preferences.IntervalNotificationMode
import com.example.notifications.ReminderScheduler
import com.example.ui.screens.CalendarDayKey
import com.example.viewmodel.TaskMetricsCalculator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class CadenceLogicTest {

  @Test
  fun calendarDayKey_matchesGregorianCalendarAcrossLeapYearsAndRollovers() {
    val utc = TimeZone.getTimeZone("UTC")
    val cal = Calendar.getInstance(utc).apply {
      set(1999, Calendar.DECEMBER, 28, 0, 0, 0)
      set(Calendar.MILLISECOND, 0)
    }
    val anchor = CalendarDayKey(1999, Calendar.DECEMBER, 28)

    // Verify 2000 leap year (divisible by 400), 2024 leap year, 2100 non-leap year, and daily steps
    for (delta in -400..800) {
      val c = (cal.clone() as Calendar).apply { add(Calendar.DAY_OF_YEAR, delta) }
      val expectedYear = c.get(Calendar.YEAR)
      val expectedMonth = c.get(Calendar.MONTH)
      val expectedDay = c.get(Calendar.DAY_OF_MONTH)
      val expectedDowMonFirst = when (c.get(Calendar.DAY_OF_WEEK)) {
        Calendar.MONDAY -> 0
        Calendar.TUESDAY -> 1
        Calendar.WEDNESDAY -> 2
        Calendar.THURSDAY -> 3
        Calendar.FRIDAY -> 4
        Calendar.SATURDAY -> 5
        Calendar.SUNDAY -> 6
        else -> error("Invalid day of week")
      }

      val actual = anchor.shiftDays(delta)
      assertEquals("Year mismatch at delta=$delta", expectedYear, actual.year)
      assertEquals("Month mismatch at delta=$delta", expectedMonth, actual.month)
      assertEquals("Day mismatch at delta=$delta", expectedDay, actual.dayOfMonth)
      assertEquals("Weekday mismatch at delta=$delta", expectedDowMonFirst, actual.weekdayMondayFirst())
      assertEquals("Round-trip epochDay mismatch", actual, CalendarDayKey.fromEpochDay(actual.epochDay()))
    }

    assertEquals(29, CalendarDayKey.daysInMonth(2000, Calendar.FEBRUARY))
    assertEquals(29, CalendarDayKey.daysInMonth(2024, Calendar.FEBRUARY))
    assertEquals(28, CalendarDayKey.daysInMonth(2100, Calendar.FEBRUARY))
    assertEquals(30, CalendarDayKey.daysInMonth(2025, Calendar.APRIL))
  }

  @Test
  fun calendarDayKey_shiftMonthsClampsEndOfMonth() {
    val jan31 = CalendarDayKey(2024, Calendar.JANUARY, 31)
    assertEquals(CalendarDayKey(2024, Calendar.FEBRUARY, 29), jan31.shiftMonths(1))
    assertEquals(CalendarDayKey(2025, Calendar.FEBRUARY, 28), jan31.shiftMonths(13))
    assertEquals(CalendarDayKey(2023, Calendar.DECEMBER, 31), jan31.shiftMonths(-1))
  }

  @Test
  fun reminderScheduler_requestCodesNeverCollideBetweenDeadlineAndDaily() {
    val sampleIds = listOf("", "a", "task-123", "guest_abc_999", "0", "Aa", "BB", "very_long_firestore_doc_id_xyz")
    sampleIds.forEach { id ->
      val deadlineCode = ReminderScheduler.taskRequestCode(id)
      val dailyCode = ReminderScheduler.dailyTaskRequestCode(id)
      assertNotEquals("Collision for taskId=$id", deadlineCode, dailyCode)
      assertTrue("Deadline code must stay outside daily namespace", deadlineCode in 10_000 until 0x40000000)
      assertTrue("Daily code must stay inside 0x40000000 namespace", (dailyCode and 0x40000000) == 0x40000000)
    }
  }

  @Test
  fun reminderScheduler_computeNextIntervalTriggerMillisRespectsModesAndQuietHours() {
    val cal = Calendar.getInstance().apply {
      set(2026, Calendar.DECEMBER, 5, 14, 0, 0)
      set(Calendar.MILLISECOND, 0)
    }
    val afternoonMillis = cal.timeInMillis

    val specifiedPrefs = AppPreferences(
      intervalNotificationsEnabled = true,
      intervalNotificationMode = IntervalNotificationMode.SPECIFIED,
      specifiedIntervalMinutes = 45,
      intervalPauseOvernight = false,
    )
    assertEquals(
      afternoonMillis + 45 * 60_000L,
      ReminderScheduler.computeNextIntervalTriggerMillis(specifiedPrefs, afternoonMillis),
    )

    val randomPrefs = AppPreferences(
      intervalNotificationsEnabled = true,
      intervalNotificationMode = IntervalNotificationMode.RANDOM,
      randomMinIntervalMinutes = 20,
      randomMaxIntervalMinutes = 40,
      intervalPauseOvernight = false,
    )
    repeat(20) {
      val trigger = ReminderScheduler.computeNextIntervalTriggerMillis(randomPrefs, afternoonMillis)
      assertTrue(trigger in (afternoonMillis + 20 * 60_000L)..(afternoonMillis + 40 * 60_000L))
    }

    val lateNightMillis = Calendar.getInstance().apply {
      set(2026, Calendar.DECEMBER, 5, 22, 30, 0)
      set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    val overnightPausedPrefs = specifiedPrefs.copy(intervalPauseOvernight = true, specifiedIntervalMinutes = 30)
    val morningTrigger = ReminderScheduler.computeNextIntervalTriggerMillis(overnightPausedPrefs, lateNightMillis)
    val morningCal = Calendar.getInstance().apply { timeInMillis = morningTrigger }
    assertEquals(6, morningCal.get(Calendar.DAY_OF_MONTH))
    assertEquals(8, morningCal.get(Calendar.HOUR_OF_DAY))
    assertEquals(0, morningCal.get(Calendar.MINUTE))
  }

  @Test
  fun taskMetricsCalculator_computesDashboardMetricsAndFiltersProperly() {
    val baseCal = Calendar.getInstance().apply {
      set(2026, Calendar.DECEMBER, 5, 12, 0, 0)
      set(Calendar.MILLISECOND, 0)
    }
    val now = baseCal.timeInMillis
    val twoHoursAgo = now - 2 * 3_600_000L
    val twoHoursLater = now + 2 * 3_600_000L
    val tomorrow = now + 24 * 3_600_000L

    val tasks = listOf(
      TaskItem(
        id = "overdue-high",
        title = "Overdue Report",
        priority = TaskPriority.HIGH.name,
        category = "Work",
        dueAtMillis = twoHoursAgo,
        completed = false,
      ),
      TaskItem(
        id = "today-med",
        title = "Afternoon Review",
        priority = TaskPriority.MEDIUM.name,
        category = "Work",
        dueAtMillis = twoHoursLater,
        completed = false,
      ),
      TaskItem(
        id = "upcoming-low",
        title = "Plan Weekend",
        priority = TaskPriority.LOW.name,
        category = "Personal",
        dueAtMillis = tomorrow,
        completed = false,
      ),
      TaskItem(
        id = "done-today",
        title = "Morning Run",
        priority = TaskPriority.MEDIUM.name,
        category = "Health",
        dueAtMillis = twoHoursAgo,
        completed = true,
        completedAtMillis = now - 30 * 60_000L,
      ),
    )

    val metrics = TaskMetricsCalculator.computeDashboardMetrics(tasks, now)
    assertEquals(3, metrics.activeTotal)
    assertEquals(1, metrics.completedTotal)
    assertEquals(1, metrics.overdueCount)
    assertEquals(1, metrics.highPriorityActive)
    assertEquals(1, metrics.mediumPriorityActive)
    assertEquals(1, metrics.lowPriorityActive)
    assertEquals(7, metrics.weeklySeries.size)
    assertEquals(1, metrics.weeklySeries.last().completedCount)
    assertEquals("overdue-high", metrics.focusTasks.first().id)

    val overdueFiltered = TaskMetricsCalculator.filterAndSortTasks(
      tasks = tasks,
      scope = TaskFilterScope.OVERDUE,
      selectedPriority = null,
      selectedCategory = null,
      searchQuery = "",
      nowMillis = now,
    )
    assertEquals(listOf("overdue-high"), overdueFiltered.map { it.id })

    val workSearch = TaskMetricsCalculator.filterAndSortTasks(
      tasks = tasks,
      scope = TaskFilterScope.ALL,
      selectedPriority = null,
      selectedCategory = "Work",
      searchQuery = "review",
      nowMillis = now,
    )
    assertEquals(listOf("today-med"), workSearch.map { it.id })

    val counts = TaskMetricsCalculator.computeScopeCounts(tasks, now)
    assertEquals(2, counts[TaskFilterScope.TODAY])
    assertEquals(1, counts[TaskFilterScope.UPCOMING])
    assertEquals(1, counts[TaskFilterScope.OVERDUE])
    assertEquals(4, counts[TaskFilterScope.ALL])
    assertEquals(1, counts[TaskFilterScope.COMPLETED])
  }

  @Test
  fun timeBlockFormatters_formatsAndParsesAccurately() {
    val previousLocale = java.util.Locale.getDefault()
    try {
      java.util.Locale.setDefault(java.util.Locale.US)
      val key = com.example.data.model.TimeBlockFormatters.dayKeyFor(2026, Calendar.DECEMBER, 5)
      assertEquals("2026-12-05", key)
      assertEquals(
        Triple(2026, Calendar.DECEMBER, 5),
        com.example.data.model.TimeBlockFormatters.parseDayKey(key),
      )
      assertEquals(
        "2026-12-06",
        com.example.data.model.TimeBlockFormatters.shiftDayKey(key, 1),
      )
      assertEquals(
        "2026-11-30",
        com.example.data.model.TimeBlockFormatters.shiftDayKey(key, -5),
      )
      assertEquals(null, com.example.data.model.TimeBlockFormatters.parseDayKey("bad"))

      assertEquals("12:00 AM", com.example.data.model.TimeBlockFormatters.formatMinuteOfDay(0))
      assertEquals("9:00 AM", com.example.data.model.TimeBlockFormatters.formatMinuteOfDay(540))
      assertEquals("12:00 PM", com.example.data.model.TimeBlockFormatters.formatMinuteOfDay(720))
      assertEquals("11:55 PM", com.example.data.model.TimeBlockFormatters.formatMinuteOfDay(1435))
      assertEquals("9:00 AM – 10:00 AM", com.example.data.model.TimeBlockFormatters.formatRange(540, 60))
      assertEquals("11:00 PM – 12:00 AM (+1d)", com.example.data.model.TimeBlockFormatters.formatRange(23 * 60, 60))
    } finally {
      java.util.Locale.setDefault(previousLocale)
    }
  }

  @Test
  fun journalMetricsCalculator_computesStreaksAndFiltersProperly() {
    val entries = listOf(
      com.example.data.model.JournalEntryItem(
        id = "j-today",
        dayKey = "2026-12-05",
        title = "Clear evening",
        content = "Deep focus and quiet walk",
        mood = com.example.data.model.JournalMood.CALM.name,
        energyLevel = 4,
        gratitude = "Warm tea",
        tags = listOf("Focus", "Evening"),
        pinned = false,
      ),
      com.example.data.model.JournalEntryItem(
        id = "j-yesterday",
        dayKey = "2026-12-04",
        title = "Shipped milestone",
        content = "Smooth launch day",
        mood = com.example.data.model.JournalMood.RADIANT.name,
        energyLevel = 5,
        tags = listOf("Wins"),
        pinned = true,
      ),
      com.example.data.model.JournalEntryItem(
        id = "j-older",
        dayKey = "2026-12-01",
        title = "Reset mindset",
        content = "Slow start but recovered",
        mood = com.example.data.model.JournalMood.TIRED.name,
        energyLevel = 2,
      ),
    )

    val metrics = com.example.data.model.JournalMetricsCalculator.computeMetrics(
      entries = entries,
      todayKey = "2026-12-05",
    )
    assertEquals(3, metrics.totalEntries)
    assertEquals(2, metrics.currentStreak)
    assertEquals(2, metrics.longestStreak)
    assertEquals(3, metrics.entriesThisWeek)
    assertEquals(true, metrics.hasTodayEntry)
    assertEquals(1, metrics.pinnedCount)
    assertEquals(1, metrics.moodCounts[com.example.data.model.JournalMood.RADIANT])

    val sortedAll = com.example.data.model.JournalMetricsCalculator.filterAndSortEntries(entries)
    assertEquals("j-yesterday", sortedAll.first().id)

    val searchCalm = com.example.data.model.JournalMetricsCalculator.filterAndSortEntries(
      entries = entries,
      selectedMood = com.example.data.model.JournalMood.CALM,
      searchQuery = "tea",
    )
    assertEquals(listOf("j-today"), searchCalm.map { it.id })
  }
}
