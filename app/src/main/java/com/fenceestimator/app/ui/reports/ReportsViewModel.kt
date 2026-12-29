package com.fenceestimator.app.ui.reports

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.estimate.EstimateEngine
import com.fenceestimator.app.estimate.JobMoney
import com.fenceestimator.app.data.Expense
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.PaymentRecord
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.PaymentStatus
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.data.TimeEntry
import com.fenceestimator.app.data.cancelledAfterOrdering
import com.fenceestimator.app.data.isWon
import com.fenceestimator.app.geometry.FenceCodec
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import java.util.Calendar

/**
 * Quick ranges. CUSTOM means the user picked explicit dates.
 * Wording lives in EnumLabels ([labelRes]/[label]), not here.
 */
enum class ReportPreset(val days: Int) {
    WEEK(7),
    MONTH(30),
    QUARTER(90),
    YEAR(365),
    ALL(0),
    CUSTOM(-1)
}

/** Restricts time entries by when the shift started. Wording lives in EnumLabels. */
enum class HourFilter {
    ALL,
    EARLY,
    WORK,
    LATE;

    fun matches(startedAt: Long): Boolean {
        if (this == ALL) return true
        val hour = Calendar.getInstance().apply { timeInMillis = startedAt }.get(Calendar.HOUR_OF_DAY)
        return when (this) {
            EARLY -> hour < 8
            WORK -> hour in 8..16
            LATE -> hour >= 17
            ALL -> true
        }
    }
}

/** One row of a bar chart: a name and a magnitude. */
data class ChartRow(
    val label: String,
    val value: Double,
    /**
     * What this row IS, as opposed to what it is labelled.
     *
     * The revenue chart labels a month "Aug". Over a range spanning more than
     * a year there are two of those, bucketed separately in the chart but
     * indistinguishable to anything matching on the label -- so a drill-down
     * would merge them and show the wrong payments under the right heading.
     */
    val key: String = ""
)

/** What the period's labor cost counts: breaks off, and nothing nobody has approved. */
internal fun approvedHours(times: List<TimeEntry>): Double = times.sumOf { it.payableHours }

data class ReportTotals(
    val collected: Double = 0.0,
    val materialCost: Double = 0.0,
    val laborCost: Double = 0.0,
    val otherExpenses: Double = 0.0,
    val jobsWon: Int = 0,
    val quotesSent: Int = 0,
    val hoursClocked: Double = 0.0,
    /** The hours [laborCost] was worked out from. Clocked hours were printed
     *  beside it, so the two did not multiply while a shift waited for approval. */
    val hoursApproved: Double = 0.0,
    val tipsToInstallers: Double = 0.0,
    /** What the customers of this period's won jobs agreed to pay, paid yet or not. */
    val contractValue: Double = 0.0,
    /** [contractValue] of the won jobs alone, without what was kept of cancelled ones. */
    val wonValue: Double = 0.0
) {
    val totalCost: Double get() = materialCost + laborCost + otherExpenses

    /**
     * Against the contract, as the office's report has it. It was what had been
     * COLLECTED less the costs, so a job paid for next month read as a loss
     * today, and the phone and the office gave two profits for one job.
     */
    val profit: Double get() = contractValue - totalCost
    val marginPercent: Double get() = if (contractValue > 0) profit / contractValue * 100 else 0.0
    val closeRatePercent: Double get() = if (quotesSent > 0) jobsWon.toDouble() / quotesSent * 100 else 0.0
    /** What a won job is worth, the office's figure. It was the cash that came in, so a month of deposits halved it. */
    val averageJob: Double get() = if (jobsWon > 0) wonValue / jobsWon else 0.0
}

data class ReportData(
    val totals: ReportTotals = ReportTotals(),
    /** Every job behind [ReportTotals.profit], least profitable first. */
    val jobProfits: List<JobProfitRow> = emptyList(),
    val revenueByMonth: List<ChartRow> = emptyList(),
    val costBreakdown: List<ChartRow> = emptyList(),
    val expensesByCategory: List<ChartRow> = emptyList(),
    val jobsByStage: List<ChartRow> = emptyList(),
    val funnel: List<ChartRow> = emptyList(),
    val leadSources: List<LeadSourceRow> = emptyList(),
    /** Null: the server does not keep reasons yet, so there is nothing to show. */
    val lostReasons: List<LostReasonRow>? = null,
    val hoursByCrew: List<ChartRow> = emptyList(),
    val fenceTypes: List<ChartRow> = emptyList(),
    /** Feet per crew hour on the jobs signed off in the period. */
    val feetPerHour: FeetPerHour = FeetPerHour(),
    val crewDetail: List<CrewRow> = emptyList(),
    val outstanding: List<OwedRow> = emptyList(),
    val timeDetail: List<TimeRow> = emptyList(),
    /** The payments behind "Collected", so the figure can show its working. */
    val payments: List<PaymentRecord> = emptyList(),
    /** Names of the jobs counted as won, so that figure can too. */
    val wonJobNames: List<String> = emptyList(),
    /** Job name lookup for the payment rows. */
    val jobNamesById: Map<Long, String> = emptyMap(),
    /** The individual expenses, so a category can list what is in it. */
    val expenseDetail: List<ExpenseRow> = emptyList(),
    /** Every job with the stage it is at, so a stage can name its jobs. */
    val stageDetail: List<StageJobRow> = emptyList(),
    val prev: PrevTotals = PrevTotals(),
    /** Finished shifts nobody has approved or rejected, whenever they happened. */
    val unapprovedShifts: List<AttentionShift> = emptyList(),
    /** Finished shifts with no crew member attached -- their labour reads as zero. */
    val orphanShifts: List<AttentionShift> = emptyList(),
    /** Quotes sent over a fortnight ago that nobody answered. */
    val quietQuotes: List<QuietQuote> = emptyList(),
    /**
     * The declined jobs in the trash could not be read just now, so the quote
     * figures may leave some out and the close rate may read high.
     */
    val declinedAwayUnread: Boolean = false
)

/**
 * The same figures for the same-length window immediately before, so each
 * headline can say which way it is moving. Absent (all zero, comparable
 * false) when the period is "all time" -- there is no meaningful before.
 */
data class PrevTotals(
    val comparable: Boolean = false,
    val collected: Double = 0.0,
    val jobsWon: Int = 0,
    val closeRatePercent: Double = 0.0,
    val hoursClocked: Double = 0.0,
)

/** A shift that needs someone's decision or someone's name. */
data class AttentionShift(
    val personName: String,
    val jobName: String,
    val startedAt: Long,
    val hours: Double,
)

/** A quote that has sat unanswered long enough to be worth a phone call. */
data class QuietQuote(val jobName: String, val address: String, val sentAt: Long)

/** One expense, named well enough to be recognised in a list. */
data class ExpenseRow(
    /** The category enum NAME. The screen translates it; this class has no Context. */
    val category: String,
    val description: String,
    val jobName: String,
    val amount: Double,
    val date: Long
)

/** One job, and the pipeline stage it is sitting at. */
data class StageJobRow(val stage: String, val jobName: String, val address: String)

/** [key] is whose line it is. The name cannot be: two people may share one. */
data class CrewRow(
    val name: String, val jobs: Int, val hours: Double, val cost: Double, val key: String = "",
    /** The hours [cost] was worked out from: approved, breaks off. */
    val paidHours: Double = hours
) {
    /** Null until something is approved. Over the clocked hours, a shift still waiting read as a lower wage. */
    val perHour: Double? get() = if (paidHours > 0) cost / paidHours else null
}

/**
 * One customer who still owes money.
 *
 * [contractTotal] is what they were billed -- the estimating engine's grand
 * total. It used to be the materials subtotal, which leaves out labour, gates,
 * teardown, tax, markup and every change order: a $12,000 contract with $5,000
 * of materials and $6,000 paid showed nothing owing, and if it was the only
 * unpaid job the screen said everything was paid up while $6,000 sat
 * uncollected.
 */
data class OwedRow(
    val customer: String, val status: String, val contractTotal: Double, val paid: Double, val daysOut: Int = 0
) {
    /**
     * Read from [JobMoney.owedFrom], not worked out again here.
     *
     * This used to be its own `(contractTotal - paid).coerceAtLeast(0.0)`.
     * It agreed with what the Jobs screen bills from -- JobsViewModel.
     * outstandingTotal, through JobMoney.stillOwed -- and that agreement was
     * a coincidence of two people writing the same line, with nothing
     * holding them together. The window bug above is what the two screens
     * disagreeing looks like from the outside; this is the other half of it.
     */
    val outstanding: Double get() = JobMoney.owedFrom(contractTotal, paid)

    companion object {
        /** Not a status: cancelling leaves the status alone. Said here so the row explains its small figure. */
        const val CANCELLED = "CANCELLED"
    }
}

data class TimeRow(val date: Long, val job: String, val start: Long, val end: Long, val hours: Double, val cost: Double)

class ReportsViewModel(
    private val repository: Repository,
    /** What an unnamed job is called. Passed in because a ViewModel has no
     *  business reaching for resources, and "Untitled" hardcoded here was
     *  the one English word left in a translated report. */
    private val untitled: String = "Untitled",
    /**
     * Reads the declined jobs put away in the cloud's trash (DeclinedAway),
     * which are no longer on this phone but still count as quotes. Null when
     * there is no cloud to ask: signed out, or no company yet.
     */
    private val readDeclinedAway: (suspend () -> List<Job>)? = null
) : ViewModel() {

    /** The last good read of [readDeclinedAway]; kept when a later read fails. */
    private var declinedAway: List<Job> = emptyList()
    private var declinedAwayUnread = false
    private val readingAway = LatestOnly()
    /** Only the newest recompute may publish its figures. Above init, which uses it. */
    private val computing = LatestOnly()

    private val _preset = MutableStateFlow(ReportPreset.QUARTER)
    val preset: StateFlow<ReportPreset> = _preset

    private val _from = MutableStateFlow(startOfDaysAgo(90))
    val from: StateFlow<Long> = _from

    private val _to = MutableStateFlow(endOfToday())
    val to: StateFlow<Long> = _to

    private val _hourFilter = MutableStateFlow(HourFilter.ALL)
    val hourFilter: StateFlow<HourFilter> = _hourFilter

    private val _data = MutableStateFlow(ReportData())
    val data: StateFlow<ReportData> = _data

    init {
        recompute()
        watchForChanges()
        if (readDeclinedAway != null) refreshDeclinedAway()
    }

    /**
     * Reads the trash again, then recomputes. Not on every filter tap: a
     * filter only re-cuts what is held, and offline each tap would wait for
     * the read to fail. The figures show first without it and move when it
     * arrives; a failed read is said on the screen ([ReportData.declinedAwayUnread]).
     */
    private fun refreshDeclinedAway() {
        val read = readDeclinedAway ?: return recompute()
        // A newer read replaces one still waiting, whose answer would be older.
        readingAway.launch(viewModelScope) {
            try {
                declinedAway = read()
                declinedAwayUnread = false
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                declinedAwayUnread = true
            }
            recompute()
        }
    }

    /**
     * Recomputes whenever the underlying data moves.
     *
     * This screen was a snapshot: computed once on open and then only when a
     * filter changed. So a payment that synced in, or a job another phone
     * added, never reached it -- the figures sat still until the screen was
     * reopened or dragged down. Pulling to refresh should be reassurance that a
     * number is current, not the only way to make it current.
     *
     * Debounced because a sync pass writes many rows in quick succession and
     * each one would otherwise trigger a full recompute.
     */
    @OptIn(kotlinx.coroutines.FlowPreview::class)
    private fun watchForChanges() {
        viewModelScope.launch {
            kotlinx.coroutines.flow.combine(
                repository.observeJobs(),
                repository.observeAllPayments()
            ) { jobs, payments ->
                // A cheap fingerprint. The values themselves are re-read by
                // recompute against the current filters; this only has to
                // change when something that could move a figure changes.
                jobs.size to payments.sumOf { it.amount }
            }
                .distinctUntilChanged()
                .debounce(400)
                .drop(1) // the first emission is the load that init already did
                // A job hidden meanwhile has just left the phone for the trash.
                .collect { refreshDeclinedAway() }
        }
    }

    fun setPreset(p: ReportPreset) {
        _preset.value = p
        if (p != ReportPreset.CUSTOM) {
            _from.value = if (p.days == 0) 0L else startOfDaysAgo(p.days)
            _to.value = endOfToday()
        }
        recompute()
    }

    fun setRange(fromMillis: Long, toMillis: Long) {
        _from.value = fromMillis
        _to.value = toMillis
        _preset.value = ReportPreset.CUSTOM
        recompute()
    }

    fun setHourFilter(f: HourFilter) {
        _hourFilter.value = f
        recompute()
    }

    fun recompute() {
        computing.launch(viewModelScope) {
            val fromMillis = _from.value
            val toMillis = _to.value
            val hours = _hourFilter.value

            // Money is counted from the ledger, by when it actually arrived.
            //
            // "Collected this month" used to sum each job's lifetime amountPaid
            // and bucket the whole figure by a single job timestamp -- and for
            // an unscheduled job that timestamp was updatedAt, which is a sync
            // artifact. So editing an old job dragged all of its historical
            // payments into the current month, and because updatedAt differs
            // per device, two phones in the same company showed two different
            // numbers. Payments in the period are now exactly the payments
            // whose receivedAt falls in it.
            val paymentsInPeriod = repository.getPaymentsBetween(fromMillis, toMillis)

            val allJobs = repository.getAllJobs()
            val jobs = allJobs.filter { jobDate(it) in fromMillis..toMillis }
            // The quote figures (quotes sent, close rate, funnel, lead sources,
            // why quotes were lost) also count the declined jobs put away in
            // the trash. Nothing else does: they are not on this phone, have
            // no work, and as a rule no money.
            val quoteHistory = quoteHistoryJobs(allJobs, declinedAway)
            val quoteJobs = quoteHistory.filter { jobDate(it) in fromMillis..toMillis }
            val unreadAway = declinedAwayUnread
            val jobIds = jobs.map { it.id }.toSet()
            val employees = repository.getAllEmployees()
            val expenses = repository.getAllExpenses().filter { it.jobId in jobIds }
            val times = repository.getAllTimeEntries()
                .filter { it.jobId in jobIds && !it.isRunning && hours.matches(it.startedAt) }

            // Materials come from the priced line items, so this reflects what
            // was actually quoted rather than a guess from footage.
            val linesByJob = jobs.associate { it.id to repository.getLineItems(it.id) }
            val materialsByJob = linesByJob.mapValues { (_, lines) -> lines.sumOf { li -> li.lineTotal } }
            val contractByJob = jobs.filter { it.countsAsSale }.associate { it.id to contractOf(it) }

            // Movement: the same-length window immediately before this one.
            // Same length and adjacent, so seasonality lies as little as a
            // simple comparison can. "All time" spans years and has no
            // meaningful before, so the chips simply do not appear there.
            val spanMs = toMillis - fromMillis
            val comparable = spanMs in 1..(2L * 365 * 86_400_000)
            val prev = if (!comparable) PrevTotals() else {
                val pFrom = fromMillis - spanMs - 1
                val pTo = fromMillis - 1
                val pJobs = quoteHistory.filter { jobDate(it) in pFrom..pTo }
                val pQuotes = quotesSentOf(pJobs)
                val pWon = pJobs.count { it.isWon }
                PrevTotals(
                    comparable = true,
                    collected = repository.getPaymentsBetween(pFrom, pTo)
                        .sumOf { it.amount },
                    jobsWon = pWon,
                    closeRatePercent = if (pQuotes > 0) pWon.toDouble() / pQuotes * 100 else 0.0,
                    hoursClocked = repository.getAllTimeEntries()
                        .filter { !it.isRunning && it.startedAt in pFrom..pTo && hours.matches(it.startedAt) }
                        .sumOf { it.hours },
                )
            }

            // What is sitting still, regardless of the report window: an
            // unapproved shift from six weeks ago is not less unpaid for
            // being outside the period someone happens to be looking at.
            val allTimes = repository.getAllTimeEntries().filter { !it.isRunning && it.endedAt != null }
            val empBySync = employees.associateBy { it.id }
            val jobNameById = allJobs.associate { it.id to it.customerName.ifBlank { untitled } }
            fun shiftRow(t: TimeEntry) = AttentionShift(
                personName = t.employeeId?.let { empBySync[it]?.name } ?: "",
                jobName = jobNameById[t.jobId] ?: untitled,
                startedAt = t.startedAt,
                hours = t.hours,
            )
            val unapproved = allTimes
                .filter { it.approvedAt == null && it.rejectedAt == null }
                .sortedByDescending { it.startedAt }.map(::shiftRow)
            val orphans = allTimes
                .filter { it.employeeId == null }
                .sortedByDescending { it.startedAt }.map(::shiftRow)
            // Feet per crew hour: the jobs signed off in the period, as in the
            // office, whatever day they were scheduled. Every shift on them
            // counts, not only those in the time-of-day filter: half a job's
            // hours would read as a crew twice as fast.
            val installed = allJobs.filter { it.finalSignOffAt?.let { at -> at in fromMillis..toMillis } == true }
            val feetPerHour = feetPerCrewHour(
                installed,
                installed.associate { job ->
                    job.id to EstimateEngine.linearFeet(job, repository.getFenceRuns(job.id)).toDouble()
                },
                allTimes, untitled
            )
            val fortnightAgo = System.currentTimeMillis() - 14L * 86_400_000
            val quiet = allJobs
                .filter { it.status == JobStatus.SENT && it.updatedAt < fortnightAgo }
                .map { QuietQuote(it.customerName.ifBlank { untitled }, it.address, it.updatedAt) }

            val report = ReportData(
                prev = prev,
                unapprovedShifts = unapproved,
                orphanShifts = orphans,
                quietQuotes = quiet,
                totals = buildTotals(jobs, expenses, times, materialsByJob, paymentsInPeriod).copy(
                    // The same jobs whose materials are counted: won, or
                    // cancelled after ordering for the part that was kept.
                    contractValue = jobs.filter { j -> j.isWon || j.cancelledAfterOrdering }.sumOf { contractOf(it) },
                    wonValue = jobs.filter { j -> j.isWon }.sumOf { contractOf(it) },
                    quotesSent = quotesSentOf(quoteJobs)
                ),
                declinedAwayUnread = unreadAway,
                jobProfits = jobProfitRows(jobs, contractByJob, linesByJob, times, expenses, untitled),
                revenueByMonth = revenueByMonth(paymentsInPeriod),
                costBreakdown = costBreakdown(jobs, expenses, times, materialsByJob, paymentsInPeriod),
                // Keyed by the enum name; the screen translates it for display,
                // because this class has no Context to resolve resources with.
                expensesByCategory = expenses.groupBy { it.category.name }
                    .map { (k, v) -> ChartRow(k, v.sumOf { it.amount }) }
                    .sortedByDescending { it.value },
                jobsByStage = jobsByStage(allJobs),
                // The rows behind those two charts, so tapping either can name
                // what is in it rather than only defining it.
                expenseDetail = expenses
                    .sortedByDescending { it.amount }
                    .map { e ->
                        ExpenseRow(
                            category = e.category.name,
                            description = e.description,
                            jobName = jobs.firstOrNull { it.id == e.jobId }
                                ?.customerName?.ifBlank { untitled } ?: untitled,
                            amount = e.amount,
                            date = e.date
                        )
                    },
                stageDetail = allJobs.map { j ->
                    StageJobRow(stage = stageOf(j), jobName = j.customerName, address = j.address)
                },
                funnel = funnel(quoteJobs),
                leadSources = leadSourceRows(quoteJobs),
                lostReasons = lostReasonRows(quoteJobs),
                hoursByCrew = hoursByCrew(jobs, times, employees),
                fenceTypes = fenceTypes(jobs),
                feetPerHour = feetPerHour,
                crewDetail = crewDetail(jobs, times, employees),
                // Only work that was actually won can be owed. A declined quote
                // with line items on it was being listed as money owed, which
                // it never was -- nobody agreed to pay it.
                //
                // FROM allJobs, NOT FROM THE DATE-WINDOWED `jobs` -- and that
                // is deliberate, not a slip. Money owed is a STATE TODAY, not
                // an event in a period: either the customer owes you right now
                // or they do not, and there is no date on a balance to filter
                // by. Every other figure on this screen is an event -- quotes
                // sent, jobs won, materials bought, hours clocked -- and asking
                // "how many in March" is exactly what the window is for. This
                // one is not, so it does not take the window.
                //
                // Built from the windowed list, a job accepted in January and
                // still unpaid simply was not in the February report: the card
                // said "Everything is paid up", which is the worst available
                // way for that to be wrong, because an absent figure reads as a
                // figure of zero. And it was checkable against another screen
                // the whole time -- JobsViewModel.outstandingTotal counts every
                // won job with no window at all, so the home screen and this
                // card gave two different answers to one question and neither
                // said why. They now agree by construction: same won jobs, same
                // billableTotal contract, same netPaid subtraction, same floor.
                // A cancelled job is here for the part that was kept, if it is
                // still unpaid (JobMoney.owedAgainst).
                outstanding = allJobs.filter { it.isWon }.plus(allJobs.filter { it.cancelledAt != null }).map { job ->
                    val contract = contractOf(job)
                    OwedRow(
                        job.customerName.ifBlank { untitled },
                        if (job.cancelledAt != null) OwedRow.CANCELLED else job.status.name,
                        contract, JobMoney.netPaid(job), daysOut(job, System.currentTimeMillis())
                    )
                }.filter { it.outstanding > 0.01 }.sortedByDescending { it.outstanding },
                payments = paymentsInPeriod,
                wonJobNames = jobs.filter { it.isWon }
                    .map { it.customerName.ifBlank { untitled } }
                    .sorted(),
                jobNamesById = repository.getAllJobs()
                    .associate { it.id to it.customerName.ifBlank { untitled } },
                timeDetail = times.sortedByDescending { it.startedAt }.map { t ->
                    val job = jobs.firstOrNull { it.id == t.jobId }
                    TimeRow(
                        t.startedAt, job?.customerName?.ifBlank { untitled } ?: "—",
                        t.startedAt, t.endedAt ?: t.startedAt, t.hours, t.laborCost
                    )
                }
            )
            // A newer recompute started while this one read: it has the answer.
            ensureActive()
            _data.value = report
        }
    }

    /**
     * What the customer agreed to pay, as the job screen and the payment link
     * bill it. The live recompute moves after acceptance, and listed a job
     * accepted at $3,620 as owing nothing because it now recomputed to $200.
     */
    private suspend fun contractOf(job: Job): Double {
        val runs = repository.getFenceRuns(job.id)
        val orders = repository.getChangeOrders(job.id)
        val live = EstimateEngine.computeTotals(
            job, repository.getLineItems(job.id), EstimateEngine.linearFeet(job, runs), orders, runs
        ).grandTotal
        return JobMoney.owedAgainst(job, JobMoney.billableTotal(job, live, orders))
    }

    private fun buildTotals(
        jobs: List<Job>,
        expenses: List<Expense>,
        times: List<TimeEntry>,
        materials: Map<Long, Double>,
        payments: List<PaymentRecord>
    ) = ReportTotals(
        // Net of refunds, because a refunded payment is money you do not have.
        collected = payments.sumOf { it.amount },
        // Only work you actually won cost you anything. Counting the materials
        // on every quote in the window meant a busy quoting month subtracted
        // the cost of fences nobody ever ordered -- profit and margin read low
        // exactly when the most estimating was being done.
        materialCost = jobs.filter { it.isWon }.sumOf { materials[it.id] ?: 0.0 } +
            jobs.filter { it.cancelledAfterOrdering }.sumOf { materials[it.id] ?: 0.0 },
        laborCost = times.sumOf { it.laborCost },
        otherExpenses = expenses.sumOf { it.amount },
        jobsWon = jobs.count { it.isWon },
        quotesSent = jobs.count { it.status != JobStatus.DRAFT },
        hoursClocked = times.sumOf { it.hours },
        hoursApproved = approvedHours(times),
        tipsToInstallers = jobs.sumOf { it.tipAmount }
    )

    private fun revenueByMonth(payments: List<PaymentRecord>): List<ChartRow> {
        val cal = Calendar.getInstance()
        val months = linkedMapOf<String, Double>()
        payments.sortedBy { it.receivedAt }.forEach { payment ->
            cal.timeInMillis = payment.receivedAt
            val key = "${cal.get(Calendar.YEAR)}-${String.format("%02d", cal.get(Calendar.MONTH) + 1)}"
            months[key] = (months[key] ?: 0.0) + payment.amount
        }
        val names = arrayOf("Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec")
        return months.entries.toList().takeLast(12).map { entry ->
            val monthIndex = entry.key.substringAfter("-").toInt() - 1
            ChartRow(names[monthIndex.coerceIn(0, 11)], entry.value, key = entry.key)
        }
    }

    private fun costBreakdown(
        jobs: List<Job>, expenses: List<Expense>, times: List<TimeEntry>, materials: Map<Long, Double>,
        payments: List<PaymentRecord>
    ) = listOf(
        // The payments that landed IN this period -- the same figure the
        // Collected tile shows.
        //
        // This used to be each job's lifetime amount paid, so the screen
        // carried two different numbers under one word: a job started last
        // year and finished in this quarter brought all of last year's
        // deposits into the chart while the tile counted only this quarter's.
        // The costs beside it are period costs, so a lifetime figure made the
        // comparison meaningless as well as inconsistent.
        ChartRow("Collected", payments.sumOf { it.amount }),
        ChartRow(
            "Materials",
            jobs.filter { it.isWon || it.cancelledAfterOrdering }.sumOf { materials[it.id] ?: 0.0 }
        ),
        ChartRow("Labor", times.sumOf { it.laborCost }),
        ChartRow("Other", expenses.sumOf { it.amount })
    ).filter { it.value > 0 }

    /** The order stages are shown in, which is the order work moves through them. */
    private val stageOrder = listOf(
        "New Lead", "Quote Sent", "Approved", "Deposit Paid", "Scheduled", "Installed", "Paid in Full"
    )

    /**
     * What stage a job is at.
     *
     * Deliberately the only definition. The chart counts jobs per stage and the
     * drill-down lists the jobs in one -- if those two decided it separately
     * they would drift, and the first anyone would know is a stage whose count
     * disagrees with the list it opens.
     */
    private fun stageOf(j: Job): String = when {
        j.paymentStatus == PaymentStatus.PAID_IN_FULL -> "Paid in Full"
        j.status == JobStatus.COMPLETED -> "Installed"
        j.scheduledDate != null && j.status == JobStatus.ACCEPTED -> "Scheduled"
        JobMoney.netPaid(j) > 0 || j.paymentStatus == PaymentStatus.DEPOSIT_PAID -> "Deposit Paid"
        j.status == JobStatus.ACCEPTED -> "Approved"
        j.status == JobStatus.SENT -> "Quote Sent"
        else -> "New Lead"
    }

    private fun jobsByStage(jobs: List<Job>): List<ChartRow> {
        val counts = jobs.groupingBy { stageOf(it) }.eachCount()
        return stageOrder.mapNotNull { stage ->
            counts[stage]?.let { ChartRow(stage, it.toDouble()) }
        }
    }

    private fun funnel(jobs: List<Job>) = listOf(
        ChartRow("All jobs", jobs.size.toDouble()),
        ChartRow("Quoted", quotesSentOf(jobs).toDouble()),
        ChartRow("Won", jobs.count { it.isWon }.toDouble()),
        ChartRow("Paid in full", jobs.count { it.paymentStatus == PaymentStatus.PAID_IN_FULL }.toDouble())
    ).filter { it.value > 0 }

    private suspend fun fenceTypes(jobs: List<Job>): List<ChartRow> {
        val byType = mutableMapOf<String, Double>()
        jobs.forEach { job ->
            val pxPerFt = job.calibrationPixelsPerFoot ?: return@forEach
            repository.getFenceRuns(job.id).forEach { run ->
                val points = FenceCodec.decodePoints(run.pointsEncoded)
                if (points.size < 2) return@forEach
                val feet = com.fenceestimator.app.geometry.FenceGeometryEngine
                    .analyze(points, pxPerFt, run.closedLoop).totalLinearFeet.toDouble()
                // Enum name as the key; the screen translates it for display.
                val key = run.fenceType.name
                byType[key] = (byType[key] ?: 0.0) + feet
            }
        }
        return byType.entries.sortedByDescending { it.value }.map { ChartRow(it.key, it.value) }
    }

    private fun hoursByCrew(jobs: List<Job>, times: List<TimeEntry>, employees: List<Employee>) =
        crewDetail(jobs, times, employees).map { ChartRow(it.name, it.hours, key = it.key) }

    private fun crewDetail(jobs: List<Job>, times: List<TimeEntry>, employees: List<Employee>): List<CrewRow> =
        crewRows(jobs, times, employees)

    /** Scheduled date is when the work happened; fall back to last edit. */
    /**
     * When a job belongs to, for counting it into a period.
     *
     * Falls back to when it was CREATED, not when it was last touched. updatedAt
     * is a sync artifact -- it moves whenever any device writes the row -- so
     * using it meant editing an old job silently moved it into this month, and
     * two devices could disagree about which month a job belonged to. Money
     * stopped using this when the payments ledger landed; job counts had the
     * same flaw and it is the same fix.
     */
    private fun jobDate(job: Job): Long = job.scheduledDate ?: job.createdAt

    private companion object {
        fun startOfDaysAgo(days: Int): Long = Calendar.getInstance().apply {
            add(Calendar.DAY_OF_YEAR, -days)
            set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }.timeInMillis

        fun endOfToday(): Long = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, 23); set(Calendar.MINUTE, 59)
            set(Calendar.SECOND, 59); set(Calendar.MILLISECOND, 999)
        }.timeInMillis
    }
}
