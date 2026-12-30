package com.fenceestimator.app.notify

import android.content.Context
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.ServiceGate
import com.fenceestimator.app.cloud.SessionManager
import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.data.isWon
import com.fenceestimator.app.estimate.EstimateEngine
import com.fenceestimator.app.estimate.JobMoney
import com.fenceestimator.app.estimate.JobSchedule
import com.fenceestimator.app.ui.components.wordsIn
import com.fenceestimator.app.ui.nav.AppShortcuts
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Every morning, if this phone asked for it: today's jobs and who is on them,
 * the quotes still waiting for an answer, and what finished jobs still owe.
 *
 * Off until somebody turns it on (Settings, "Morning summary"), and only for
 * whoever plans the work ([overrunAlertsFor]). Worked out on the phone from
 * its own fresh copy ([AlertTiming]): nothing is sent by the server. The same
 * hourly ticks as [WeeklySummary]; Android decides the minute.
 */
class MorningBrief(
    private val scope: CoroutineScope,
    private val repository: Repository,
    private val session: SessionManager,
    private val context: Context,
    private val workdayHours: suspend () -> Double,
    private val language: suspend () -> AppLanguage,
    private val timing: AlertTiming
) {
    private val checking = Mutex()

    fun start() {
        scope.launch {
            while (true) {
                runCatching { checkOnce() }
                delay(60 * 60 * 1000L)
            }
        }
    }

    suspend fun checkOnce() = checking.withLock {
        val prefs = prefs(context)
        if (!Notifications.hasPermission(context)) return@withLock
        val now = System.currentTimeMillis()
        val today = localDay(now)
        val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        if (!isDue(hour, today, Long.MIN_VALUE)) return@withLock
        // A company switched off gets no summaries; one never told a plan does.
        if (ServiceGate.remembered(context)?.allowed == false) return@withLock
        val who = settledSession(session) ?: return@withLock
        if (who.isGuestDemo || !overrunAlertsFor(who)) return@withLock
        val told = keyFor(KEY_TOLD, who.email)
        if (!prefs.getBoolean(keyFor(KEY_ON, who.email), false) || !isDue(hour, today, prefs.getLong(told, Long.MIN_VALUE))) return@withLock
        // Fresh figures even with the app open: it says its piece once, and opening
        // the app at ten past seven would say it from last night's copy.
        if (!timing.mayRing(freshEvenOnScreen = true)) return@withLock

        val jobs = repository.getVisibleJobs()
        val brief = briefOf(jobs, now, workdayHours(), if (who.canSeeMoney) owedOnFinished(jobs) else 0.0)
        if (brief != null) {
            val people = repository.getAllEmployees().associate { it.id to it.name }
            val words = context.wordsIn(language())
            val lines = brief.jobs.take(MAX_JOBS).map { job ->
                val time = job.scheduledDate
                    ?.takeIf { JobSchedule.startOfDay(it) == JobSchedule.startOfDay(now) && JobSchedule.hasStartTime(it) }
                    ?.let { SimpleDateFormat("h:mm a", Locale.US).format(Date(it)) + "  " }.orEmpty()
                val name = job.customerName.ifBlank { words.getString(R.string.ntf_job_number_fallback, job.id) }
                val lead = job.assignedEmployeeId?.let { people[it] }.orEmpty()
                    .ifBlank { words.getString(R.string.brief_no_lead) }
                "• $time$name ($lead)"
            } + listOfNotNull(
                (brief.jobs.size - MAX_JOBS).takeIf { it > 0 }?.let { words.getString(R.string.brief_more, it) },
                when (brief.waiting) {
                    0 -> null
                    1 -> words.getString(R.string.brief_waiting_one, WAITING_DAYS)
                    else -> words.getString(R.string.brief_waiting, brief.waiting, WAITING_DAYS)
                },
                brief.owed.takeIf { it > 0.0 }?.let {
                    words.getString(R.string.brief_owed, NumberFormat.getCurrencyInstance(Locale.US).format(it))
                }
            )
            val shown = Notifications.show(
                context = context,
                id = NOTIFICATION_ID,
                title = when (brief.jobs.size) {
                    0 -> words.getString(R.string.brief_title_none)
                    1 -> words.getString(R.string.brief_title_one)
                    else -> words.getString(R.string.brief_title, brief.jobs.size)
                },
                body = lines.joinToString("\n")
            )
            if (!shown) return@withLock
        }
        // A morning with nothing to say is done too, not asked again all morning.
        prefs.edit().putLong(told, today).apply()
    }

    /** The balance on work that is built, by the rule the job screen and the payment link bill by. */
    private suspend fun owedOnFinished(jobs: List<Job>): Double {
        val finished = jobs.filter { it.status == JobStatus.COMPLETED && it.isWon }
        if (finished.isEmpty()) return 0.0
        val items = repository.getAllLineItemsByJob()
        val runs = repository.getAllFenceRunsByJob()
        val orders = repository.getAllChangeOrdersByJob()
        return finished.sumOf { job ->
            val sides = runs[job.id].orEmpty()
            val extra = orders[job.id].orEmpty()
            val live = EstimateEngine.computeTotals(
                job, items[job.id].orEmpty(), EstimateEngine.linearFeet(job, sides), extra, sides
            ).grandTotal
            JobMoney.stillOwed(job, JobMoney.owedAgainst(job, JobMoney.billableTotal(job, live, extra)))
        }
    }

    /** What there is to say this morning. */
    internal data class Brief(val jobs: List<Job>, val waiting: Int, val owed: Double)

    companion object {
        private const val KEY_ON = "on"
        private const val KEY_TOLD = "told_on"
        /**
         * Clear of the late-job alerts, which are 900_000 + the job's number
         * (OverdueWatcher): 910_003 was job 10003's, and either could take
         * the other's place on the phone.
         */
        private const val NOTIFICATION_ID = 1_000_003
        private const val MAX_JOBS = 5
        internal const val WAITING_DAYS = 3
        internal const val STALE_DAYS = 30

        /** This phone's own, never the company's: one person wants it and another does not. */
        private fun prefs(context: Context) = context.getSharedPreferences("morning_brief", Context.MODE_PRIVATE)

        /**
         * Kept per login on this phone: a foreman signing in on the owner's
         * phone got the owner's summary without asking for one. No email is
         * somebody working alone, before any account.
         */
        internal fun keyFor(key: String, email: String?): String =
            email?.trim()?.lowercase().let { if (it.isNullOrEmpty()) key else "$key:$it" }

        fun isOn(context: Context, email: String?): Boolean = prefs(context).getBoolean(keyFor(KEY_ON, email), false)

        fun setOn(context: Context, email: String?, on: Boolean) =
            prefs(context).edit().putBoolean(keyFor(KEY_ON, email), on).apply()

        /** Once a day, from seven until noon: a summary of the morning is no use at four. */
        internal fun isDue(hour: Int, today: Long, toldOn: Long): Boolean = hour in 7..11 && toldOn < today

        /** Null when there is nothing booked, waiting or owed. Under a dollar is rounding, not a debt. */
        internal fun briefOf(jobs: List<Job>, now: Long, workdayHours: Double, owed: Double): Brief? {
            // The shortcut's rule for "today", but only work the customer agreed to.
            val today = AppShortcuts.todaysJobs(jobs.filter { it.isWon }, now, workdayHours)
                .sortedWith(compareBy<Job> { it.scheduledDate }.thenBy { it.id })
            val waiting = waitingQuotes(jobs, now)
            val real = if (owed >= 1.0) owed else 0.0
            return if (today.isEmpty() && waiting == 0 && real == 0.0) null else Brief(today, waiting, real)
        }

        /**
         * The customers still owing an answer, not the rows marked sent.
         *
         * Good, Better and Best are three sent jobs for one customer, and when
         * she approves Better the other two stay "sent" for good: counted by
         * row, one quote read as three, and an answered one as two waiting
         * every morning after. The phone does not hold which jobs are options
         * of each other, so it goes by the customer and address: one count
         * for each, and none once a job of theirs was agreed after the quote
         * went out. A quote older than [STALE_DAYS] is no longer news.
         */
        internal fun waitingQuotes(jobs: List<Job>, now: Long): Int {
            val newest = JobSchedule.addDays(now, -WAITING_DAYS)
            val oldest = JobSchedule.addDays(now, -STALE_DAYS)
            fun who(job: Job) = (job.customerName.trim() + "|" + job.address.trim()).lowercase()
            fun sentAt(job: Job) = job.quoteSentAt ?: job.updatedAt
            val answered = jobs.filter { it.isWon }.groupBy(::who)
            val waiting = jobs.filter { job ->
                job.status == JobStatus.SENT && job.cancelledAt == null && sentAt(job) in oldest..newest &&
                    (who(job) == "|" || answered[who(job)].orEmpty().none { won ->
                        // A won job that kept no date of its agreement is taken as the answer.
                        (listOfNotNull(won.quoteApprovedAt, won.signedAt).maxOrNull() ?: Long.MAX_VALUE) >= sentAt(job)
                    })
            }
            return waiting.count { who(it) == "|" } + waiting.filter { who(it) != "|" }.distinctBy(::who).size
        }
    }
}
