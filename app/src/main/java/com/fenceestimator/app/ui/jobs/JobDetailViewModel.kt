package com.fenceestimator.app.ui.jobs

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.ChangeOrder
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Expense
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobPhoto
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.Manufacturer
import com.fenceestimator.app.data.PhotoKind
import com.fenceestimator.app.data.PaymentStatus
import com.fenceestimator.app.data.PricingTier
import com.fenceestimator.app.data.PunchListItem
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.estimate.EstimateEngine
import com.fenceestimator.app.estimate.JobMoney
import com.fenceestimator.app.geometry.DrawingSnapshot
import com.fenceestimator.app.cloud.Satellite
import com.fenceestimator.app.cloud.SessionManager
import com.fenceestimator.app.cloud.SupabaseModule
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FieldChange
import com.fenceestimator.app.data.PlacedAddress
import com.fenceestimator.app.data.mayBePlacedUnasked
import com.fenceestimator.app.data.placedAddress
import com.fenceestimator.app.data.waitsForPlace
import com.fenceestimator.app.data.signedFor
import com.fenceestimator.app.data.signedWith
import com.fenceestimator.app.data.withAddress
import com.fenceestimator.app.data.withCustomerToldAboutHold
import com.fenceestimator.app.data.withTerms
import com.fenceestimator.app.R
import com.fenceestimator.app.ui.components.UiMessage
import com.fenceestimator.app.ui.components.failedWith
import io.github.jan.supabase.postgrest.postgrest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

class JobDetailViewModel(
    private val repository: Repository,
    private val jobId: Long,
    /**
     * Who is holding the phone, so the write funnel below can refuse a guest
     * in the read-only demo. Read the way every other view model in this
     * package reaches the session, rather than threading a plain boolean down
     * from the composable -- a boolean taken at construction would freeze the
     * answer for the life of the screen, while a live session catches a demo
     * that starts or ends while the screen is already open.
     */
    private val session: SessionManager,
    /**
     * The company's rates, for the computed install hours
     * ([followComputedDuration]). Empty by default, which simply means the
     * hours are never followed -- never guessed from default rates.
     */
    private val profileFlow: Flow<BusinessProfile> = emptyFlow(),
    /** Outlives the screen, so an address typed on the way out is still looked up ([updateAddress]). */
    private val placeScope: CoroutineScope? = null
) : ViewModel() {
    val job: StateFlow<Job?> = repository.observeJob(jobId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    /** Every job, so an overrun can work out whose date it pushes. */
    val allJobs: StateFlow<List<Job>> = repository.observeJobs()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val pricingTiers: StateFlow<List<PricingTier>> = repository.observePricingTiers()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    /** What the supplier is asked for -- see [supplierOrder]. */
    internal val supplierOrder: StateFlow<SupplierOrder> = combine(
        repository.observeJob(jobId),
        repository.observeFenceRuns(jobId),
        repository.observeLineItems(jobId),
        repository.observeFullCatalog()
    ) { currentJob, runs, items, catalog ->
        supplierOrder(com.fenceestimator.app.ui.crew.pullSheetOf(currentJob, runs, items, catalog))
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), SupplierOrder(emptyList(), emptyList()))

    /**
     * Everything you have to buy before this job can be finished, WITH THE
     * SALES TAX ON IT: the estimate's material lines, the tax charged on the
     * taxable ones, and the materials on any change order. A deposit below
     * this means fronting the customer's material out of pocket, so the deposit
     * suggestion uses it as a floor.
     *
     * ONE basis, [JobMoney.materialsToBuy], shared with the note under the
     * button and (once EstimateEngine is updated -- see that function's doc)
     * the estimate's own affordability warning. It used to be the bare line
     * sum: no tax, so it was short by the Florida sales tax on the biggest
     * number on the estimate, on every job.
     */
    val materialCost: StateFlow<Double> = combine(
        repository.observeJob(jobId),
        repository.observeLineItems(jobId),
        repository.observeFenceRuns(jobId),
        repository.observeChangeOrders(jobId)
    ) { currentJob, items, runs, orders ->
        if (currentJob == null) 0.0
        else JobMoney.materialsToBuy(
            EstimateEngine.computeTotals(
                currentJob, items, EstimateEngine.linearFeet(currentJob, runs), orders, runs
            ),
            orders
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 0.0)

    /**
     * The live contract total, so approving extra work visibly moves the money
     * on the same screen where the change order was entered. Adding one and
     * seeing nothing change reads as a failure even when it saved fine.
     */
    val contractTotal: StateFlow<EstimateEngine.Totals> = combine(
        repository.observeJob(jobId),
        repository.observeLineItems(jobId),
        repository.observeFenceRuns(jobId),
        repository.observeChangeOrders(jobId)
    ) { currentJob, items, runs, orders ->
        if (currentJob == null) EMPTY_TOTALS
        else {
            EstimateEngine.computeTotals(
                currentJob, items, EstimateEngine.linearFeet(currentJob, runs), orders, runs
            )
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), EMPTY_TOTALS)

    /**
     * The job's balance ([JobMoney.balance]: owed to us, or negative if owed
     * back), for choosing the tab the screen opens on ([startingTab]). NULL
     * until the job, its lines, its sides and its change orders have all been
     * read, which is the difference from reading [contractTotal] and
     * [changeOrders]: both of those start from a stand-in (no totals, no
     * orders), and a stand-in balance would open a finished job on the wrong
     * tab and then hold it there. Same figure as the Money tab's "Still owed",
     * except on a cancelled job nobody has said what was kept: the Money tab
     * shows no balance there, and this counts it as keeping nothing, so a
     * cancelled job that took money opens on Money, where that is settled.
     */
    val openingBalance: StateFlow<Double?> = combine(
        repository.observeJob(jobId),
        repository.observeLineItems(jobId),
        repository.observeFenceRuns(jobId),
        repository.observeChangeOrders(jobId)
    ) { currentJob, items, runs, orders ->
        currentJob?.let { j ->
            val live = EstimateEngine.computeTotals(
                j, items, EstimateEngine.linearFeet(j, runs), orders, runs
            ).grandTotal
            JobMoney.balance(j, JobMoney.owedAgainst(j, JobMoney.billableTotal(j, live, orders)))
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    /**
     * The figure this job is billed against: the price the customer accepted
     * (plus extra work signed since) once they have, the live estimate until
     * then -- see [JobMoney.billableTotal]. Every "still owed", payment request,
     * deposit check and status decision on this screen goes through it, so
     * none of them can disagree with the quote page or the invoice.
     */
    fun billableTotal(current: Job): Double =
        JobMoney.billableTotal(current, contractTotal.value.grandTotal, changeOrders.value)

    /**
     * The deposit to STORE so that what is left to collect covers the
     * materials: the rule's figure (materials with tax still to buy, up to the
     * next $100, plus $100) ON TOP OF what has already been paid, capped at
     * the price. See [JobMoney.depositSuggestion], which carries the whole
     * reasoning for why the stored column is cumulative and the rule's figure
     * is incremental.
     *
     * Net of what the customer has already paid. Without that subtraction,
     * adding materials to a job that was already part paid produced a
     * suggestion to collect the whole new material total again -- so a customer
     * who had handed over $1,000 was asked for the full $2,450 rather than the
     * $1,450 outstanding. Returns zero once payments already cover materials,
     * which is also what stops the suggestion appearing at all.
     *
     * Offered, never applied by itself. The screen used to write this into the
     * deposit on its own the first time the materials figure was non-zero
     * (autoFillDepositFromMaterials): whatever the takeoff showed at that
     * moment -- mid-regenerate, or with lines a sync was about to revert --
     * became the customer's deposit for good, from the raw materials sum with
     * no tax, labour or markup, and tied to no price anyone had agreed.
     * John Beaunissant's deposit moved from $9,910 to $5,730 ten seconds after
     * he signed. There is no company deposit rule to compute one from instead
     * (dashboard: deposit_percent was removed as decoration, pending the
     * owner's decision), so the deposit is whatever a person types or taps.
     */
    fun suggestedDeposit(): Double = depositSuggestion().amount

    /**
     * The same suggestion with its own `capped` flag, so the button's label
     * says which of the two things it is doing. The screen used to decide that
     * for itself by re-deriving the uncapped figure with `ceil(x / 10) * 10` --
     * the rounding rule of a month ago -- so under the next-$100-plus-$100 rule
     * the "all that is still owed" wording could never appear.
     */
    fun depositSuggestion(): JobMoney.DepositSuggestion {
        val current = job.value ?: return JobMoney.DepositSuggestion.NONE
        return JobMoney.depositSuggestion(current, materialCost.value, billableTotal(current))
    }

    /**
     * "Set deposit" -- the button that fills in the app's OWN suggested figure.
     *
     * IT STAYS AUTOMATIC, and that is a correction. This wrote
     * depositIsAuto = false, treating the app's own suggestion as a figure a
     * person had chosen -- so pressing the button that puts a deposit on a job
     * was also the act that stopped the deposit ever following the price again.
     * He pressed it (we told him to), reported that the deposit no longer
     * moved, and he was right.
     *
     * Accepting the app's number is not choosing a number. Typing one IS, and
     * the deposit FIELD still writes false for exactly that reason.
     */
    fun applySuggestedDeposit() {
        val amount = suggestedDeposit()
        if (amount <= 0.0) return
        update { it.copy(depositAmount = amount, depositIsAuto = true) }
    }

    /**
     * Hand a deposit somebody typed back to the price.
     *
     * The field's comment used to say "there is no way back to automatic by
     * design". That was the wrong call: one tap on the number field, or a
     * figure typed before the layout was finished, left the job frozen for
     * good with nothing on screen to say so. This is the way back, and it is
     * refused exactly where it should be -- [JobMoney.customerIsInIt] is
     * checked inside [JobMoney.depositToStore], so a signed or part-paid job
     * cannot be put back on automatic by this or anything else.
     */
    fun followPriceAgain() {
        val current = job.value ?: return
        if (com.fenceestimator.app.estimate.JobMoney.customerIsInIt(current)) return
        val amount = suggestedDeposit()
        if (amount <= 0.0) return
        update { it.copy(depositAmount = amount, depositIsAuto = true) }
    }

    /**
     * What this phone saw the computed install hours come to when it last
     * looked, for [followComputedDuration]. Held by the ViewModel, so it
     * survives a trip to the drawing screen and back -- which is exactly the
     * change it exists to notice.
     */
    private var durationBaseline: Double? = null

    /**
     * The computed install hours, from this ViewModel's own reads of the job,
     * its runs, its site markers and the company's rates. A cold flow, so each
     * collection starts from what is on disk, and `combine` holds its first
     * value back until all four have loaded -- the screen's own figure starts
     * from empty lists and a default profile, and a baseline taken from that
     * would read the load itself as a change.
     */
    private val computedHours = combine(
        repository.observeJob(jobId),
        repository.observeFenceRuns(jobId),
        repository.observeSiteMarkers(jobId),
        profileFlow
    ) { currentJob, runs, markers, profile ->
        currentJob?.let {
            com.fenceestimator.app.estimate.DurationEstimator.estimate(
                it, runs,
                it.calibrationPixelsPerFoot ?: com.fenceestimator.app.ui.survey.SurveyViewModel.PIXELS_PER_FOOT_GRID,
                durationRatesOf(profile),
                markers
            ).totalHours
        }
    }

    /**
     * Keeps the stored duration in step with the footage while this job is
     * open -- but only for a change that happened while it was, and only on a
     * phone allowed to reschedule. Runs until the calling effect leaves.
     *
     * It used to save the computed hours whenever they differed from the
     * stored ones, the moment the screen opened, on every phone. A computed
     * figure differing from the stored one is not an edit: the office may have
     * typed its own, the rates may differ from phone to phone, the drawing may
     * not have synced yet. On a crew handset that save was a job-row write
     * that pushed the crew's whole copy of the job; job 4598150b went from the
     * office's 4 hours to 93.33 that way. See [durationFollowStep] (the
     * pure rule) for exactly when it writes.
     */
    suspend fun followComputedDuration(mayWrite: Boolean) {
        computedHours.collect { hours ->
            if (hours == null) return@collect
            val current = repository.getJob(jobId) ?: return@collect
            val step = durationFollowStep(
                baseline = durationBaseline,
                computed = hours,
                stored = current.estimatedDurationHours,
                manuallySet = current.durationManuallySet,
                mayWrite = mayWrite
            )
            durationBaseline = step.baseline
            step.write?.let { hoursNow ->
                repository.editJob(jobId) { now ->
                    // Hours typed since the read above are somebody's own figure.
                    if (now.durationManuallySet) null else now.copy(estimatedDurationHours = hoursNow)
                }
            }
        }
    }

    val manufacturers: StateFlow<List<Manufacturer>> = repository.observeManufacturers()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val photos: StateFlow<List<JobPhoto>> = repository.observePhotos(jobId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    /**
     * Only people still on the crew: this list is for choosing who does the
     * work, and somebody who has left cannot. Their name stays on the jobs they
     * already did.
     */
    val employees: StateFlow<List<Employee>> = repository.observeActiveEmployees()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val expenses: StateFlow<List<Expense>> = repository.observeExpenses(jobId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val punchList: StateFlow<List<PunchListItem>> = repository.observePunchList(jobId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val changeOrders: StateFlow<List<ChangeOrder>> = repository.observeChangeOrders(jobId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val timeEntries: StateFlow<List<com.fenceestimator.app.data.TimeEntry>> =
        repository.observeTimeEntries(jobId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    /**
     * The funnel every ordinary job edit on this screen writes through --
     * the deposit, the payment status, the payment link, the tip, applying
     * the suggested deposit, and the status dropdown all call this rather
     * than the repository directly.
     *
     * Refuses outright for the read-only guest demo. The app said in three
     * languages that the demo cannot change money, and a control that looks
     * live while this silently ate the write would be its own kind of lie --
     * so the screen has to look inert too, which is done separately by
     * hiding or disabling each control for a guest. This is the half that
     * actually guarantees it: nothing about the UI layer is trustworthy on
     * its own, because a fresh field or a moved button only has to forget the
     * check once.
     *
     * Not the only funnel, though -- several actions on this same screen
     * write straight to the repository without passing through here (adding
     * an expense, adding or signing a change order, adding or resolving a
     * punch list item). Each of those carries the identical guard for the
     * identical reason.
     */
    fun update(transform: (Job) -> Job) {
        if (session.state.value.isGuestDemo) return
        // Onto the stored row, never onto job.value, which lags: see editJob.
        viewModelScope.launch { repository.editJob(jobId, transform) }
    }

    /** The last place this screen saw on the job, to give back when the address is typed back. */
    @Volatile private var lastPlace: PlacedAddress? = null
    private var placing: kotlinx.coroutines.Job? = null

    /**
     * The address box. Another address takes the job off the map
     * ([withAddress]); once the typing stops the new one is looked up, so the
     * office's map and the clock-in distances do not wait for somebody to open
     * satellite. Only for a job that had been looked up before: the others are
     * placed when first needed, as ever.
     */
    fun updateAddress(text: String) {
        if (session.state.value.isGuestDemo) return
        placing?.cancel()
        viewModelScope.launch {
            repository.editJob(jobId) { now ->
                now.placedAddress()?.let { lastPlace = it }
                now.withAddress(text, lastPlace)
            }
        }
        placing = (placeScope ?: viewModelScope).launch {
            delay(ADDRESS_SETTLED_MS)
            if (repository.getJob(jobId)?.waitsForPlace(text) == true) place(text)
        }
    }

    /**
     * Looks up a job that has an address and is off the map. An address
     * corrected with no signal is 0/0 with nobody to ask again: the office reads
     * 0/0 as "looked for and not found". Asked at every opening, when the
     * signal comes back and after each sync ([mayBePlacedUnasked] says when
     * not), but an address the lookup really does not know only once while the
     * app runs.
     */
    suspend fun placeIfLost() {
        if (session.state.value.isGuestDemo) return
        val now = repository.getJob(jobId) ?: return
        if (!now.mayBePlacedUnasked() || now.address in notOnTheMap) return
        place(now.address)
    }

    private suspend fun place(address: String) {
        when (val answer = Satellite.geocode(address)) {
            is Satellite.GeocodeResult.Ok -> repository.editJob(jobId) { now ->
                if (now.waitsForPlace(address)) now.copy(siteLat = answer.lat, siteLon = answer.lon) else null
            }
            is Satellite.GeocodeResult.Failed ->
                if (answer.reason == R.string.sat_place_not_found) notOnTheMap += address
        }
    }

    /**
     * True while the screen owes the user one question: the status has just
     * moved INTO DECLINED, so offer to take the job off the list. The office
     * half of this is `offerToHideDeclined` in website/dashboard.html, and
     * this mirrors it -- same question, same wording, same trash.
     *
     * A flag on the view model rather than local composable state because the
     * only place that knows this was a real transition is [setStatus], which
     * is the one thing holding both the old status and the new one.
     */
    private val _offerToHideDeclined = kotlinx.coroutines.flow.MutableStateFlow(false)
    val offerToHideDeclined: StateFlow<Boolean> = _offerToHideDeclined

    /**
     * The status dropdown's write, plus the one question that follows a
     * decline.
     *
     * ONLY A REAL TRANSITION ASKS. The old status is read from [job] BEFORE
     * [update] writes the new one, so picking DECLINED on a job that is
     * already declined -- which the dropdown does offer, since it lists every
     * status -- asks nothing. Exactly the office's own test:
     * `patch.status === 'DECLINED' && savedJob.status !== 'DECLINED'`.
     *
     * Carries the guest refusal as its own first statement even though
     * [update] already has one: the question below is reached without going
     * through update() at all, and a guest being asked whether to delete
     * something -- in a demo that says in three languages that it cannot
     * change anything -- is the lie that guard exists to prevent. A guest
     * cannot reach this dropdown anyway (StatusSelector takes `editable`
     * false for the demo and offers no choices at all), which makes this the
     * same belt-and-suspenders every other write on this screen carries.
     */
    fun setStatus(status: JobStatus) {
        if (session.state.value.isGuestDemo) return
        val was = job.value?.status
        val wasDeclined = was == JobStatus.DECLINED
        update { it.copy(status = status) }
        if (status == JobStatus.DECLINED && !wasDeclined) _offerToHideDeclined.value = true
        if (com.fenceestimator.app.cloud.PhotosEmail.remindsOnFinish(was, status)) _remindPhotosMail.value = true
    }

    /**
     * Set by a real move into COMPLETED: the job screen then opens "Email
     * photos to the customer" once, if this person may send it (PhotosEmail).
     * A flag here, like [offerToHideDeclined], so it survives a rotation and
     * does not hang on the photos card being on screen.
     */
    private val _remindPhotosMail = kotlinx.coroutines.flow.MutableStateFlow(false)
    val remindPhotosMail: StateFlow<Boolean> = _remindPhotosMail

    fun photosMailReminded() {
        _remindPhotosMail.value = false
    }

    /**
     * The HOA letter (association's copy or the customer's), sent from here and
     * not from the HOA card: the card is a LazyColumn item, and its own scope
     * died with it when scrolled away or rotated (HoaLetterSender).
     */
    val hoaLetter = com.fenceestimator.app.cloud.HoaLetterSender(viewModelScope) { syncId, who ->
        com.fenceestimator.app.cloud.HoaLetterApi.send(jobSyncId = syncId, recipient = who)
    }

    fun sendHoaLetter(jobSyncId: String, who: com.fenceestimator.app.cloud.HoaLetterApi.Recipient, shown: String): Boolean =
        hoaLetter.start(jobSyncId, who, shown) {
            // Only the association's own copy starts the wait for its answer;
            // the customer's still has to be forwarded (the office leaves it too).
            if (who == com.fenceestimator.app.cloud.HoaLetterApi.Recipient.HOA) update { j ->
                if (j.hoaApprovalStatus == com.fenceestimator.app.data.HoaApprovalStatus.NOT_REQUIRED)
                    j.copy(hoaApprovalStatus = com.fenceestimator.app.data.HoaApprovalStatus.PENDING) else j
            }
        }

    /** No: the job stays on the list, declined and visible. */
    fun dismissHideDeclined() {
        _offerToHideDeclined.value = false
    }

    /**
     * Yes: put it away in the same trash the Delete Job button uses, through
     * the same [delete] -- which is [Repository.deleteJob], whose pending
     * deletion the next sync turns into `deleted_at` on the cloud row rather
     * than destroying it. So the job, its estimate and its drawing all
     * survive and can be put back from Deleted Items; it just stops showing
     * up in lists, here and on every other device. Nothing new deletes
     * anything.
     */
    fun hideDeclinedJob(onHidden: () -> Unit) {
        if (session.state.value.isGuestDemo) return
        _offerToHideDeclined.value = false
        delete(onHidden)
    }

    fun applyTier(tier: PricingTier) = update {
        it.copy(
            pricingTierName = tier.name,
            laborRatePerFt = tier.laborRatePerFt,
            laborFlatFee = tier.laborFlatFee,
            markupPercent = tier.markupPercent,
            discountPercent = tier.discountPercent
        )
    }

    fun addPhoto(kind: PhotoKind, filePath: String) {
        // Same bypass of update(), same guard. This one actually wrote: the
        // Camera and Gallery buttons had no gate either, so a guest's photo
        // landed on the sample job's row for real, not merely past a hidden
        // button.
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            repository.addPhoto(JobPhoto(jobId = jobId, kind = kind, filePath = filePath))
        }
    }

    /** A photo picked from the gallery; [onUnreadable] when it could not be copied, and nothing is added. */
    fun addPhotoFrom(
        context: android.content.Context, kind: PhotoKind, source: android.net.Uri, onUnreadable: () -> Unit
    ) {
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            val path = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                com.fenceestimator.app.ui.components.PhotoFiles.copyFrom(context, source, "photos")
            }
            if (path != null) addPhoto(kind, path) else onUnreadable()
        }
    }

    fun deletePhoto(photo: JobPhoto) {
        viewModelScope.launch { repository.deletePhoto(photo) }
    }

    fun addExpense(category: com.fenceestimator.app.data.ExpenseCategory, description: String, amount: Double) {
        // Writes straight to the repository, bypassing update() -- carries
        // its own copy of the same guest refusal rather than inheriting one.
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            repository.saveExpense(
                Expense(jobId = jobId, category = category, description = description, amount = amount)
            )
        }
    }

    fun deleteExpense(expense: Expense) {
        viewModelScope.launch { repository.deleteExpense(expense) }
    }

    fun addPunchListItem(description: String) {
        // Same bypass of update(), same guard.
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            repository.addPunchListItem(PunchListItem(jobId = jobId, description = description))
        }
    }

    fun togglePunchListItem(item: PunchListItem) {
        // Same bypass of update(), same guard.
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            repository.updatePunchListItem(
                item.copy(
                    resolved = !item.resolved,
                    resolvedAt = if (!item.resolved) System.currentTimeMillis() else null
                )
            )
        }
    }

    fun deletePunchListItem(item: PunchListItem) {
        viewModelScope.launch { repository.deletePunchListItem(item) }
    }

    fun addChangeOrder(
        description: String,
        additionalFeet: Double,
        additionalCost: Double,
        materialCost: Double = 0.0
    ) {
        // Same bypass of update(), same guard.
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            repository.saveChangeOrder(
                ChangeOrder(
                    jobId = jobId,
                    description = description,
                    additionalFeet = additionalFeet,
                    additionalCost = additionalCost,
                    materialCost = materialCost
                )
            )
        }
    }

    fun signChangeOrder(order: ChangeOrder, signaturePath: String) {
        // Same bypass of update(), same guard.
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            repository.editChangeOrder(order.id) { now -> now.signedFor(order, signaturePath) }
        }
    }

    val siteMarkers: StateFlow<List<com.fenceestimator.app.data.SiteMarker>> =
        repository.observeSiteMarkers(jobId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val fieldChanges: StateFlow<List<com.fenceestimator.app.data.FieldChange>> =
        repository.observeFieldChanges(jobId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    fun acknowledgeFieldChanges() {
        // The field-changes "Mark seen" button (JobChangesSection, in
        // JobDetailScreen.kt) now shows only when canApprovePlanChanges is
        // true, matching the second check below -- but both guards belong
        // here too, not only on the button, the same belt-and-suspenders
        // every other write in this file gets.
        //
        // TWO checks, not one, and the guest refusal FIRST. The permission
        // check below is strictly stronger for a guest today (GUEST_READ_ONLY
        // is SEE_MONEY/SEE_CUSTOMER_CONTACT/SEE_REPORTS and so excludes
        // APPROVE_PLAN_CHANGES), so replacing the guest line with it looked
        // like a safe tightening -- and it is, until the day GUEST_READ_ONLY
        // changes. It also broke GuestReadOnlyTest's write-funnel sweep,
        // which deliberately reads this file as text and requires every
        // funnel here to OPEN with the guest refusal, so that a write added
        // tomorrow is refused for a guest by default rather than by
        // somebody noticing. That sweep is the thing keeping this file's
        // guest guarantee from depending on a permission-set coincidence
        // asserted in a different test, so the guest line stays as the first
        // statement and the permission check is added after it.
        if (session.state.value.isGuestDemo) return
        // canApprovePlanChanges: the live field_changes UPDATE policy is
        // owner, manager or foreman only (confirmed against the policy
        // itself, 2026-09-29), the identical policy decidePlanChange below is
        // already held to, and under every role's default permissions
        // canApprovePlanChanges IS exactly that role list -- so this closes
        // the gap for crew, sales and accountant phones too, where before
        // only the demo was refused and every signed-in role sailed through
        // to a write the server was always going to refuse anyway (silently
        // -- see EntitySync.pushFieldChanges, a different file, for where
        // that refusal actually gets swallowed).
        if (!session.state.value.canApprovePlanChanges) return
        viewModelScope.launch { repository.acknowledgeFieldChanges(jobId) }
    }

    /**
     * Moves a job to Paid in Full once the money actually covers the contract.
     *
     * The backend records that a payment arrived but deliberately does not
     * decide this: the contract total is computed here from line items, change
     * orders and gate charges, and the server has none of that. So the server
     * says "money came in" and this says "that's all of it".
     *
     * Never downgrades. Someone who marked a job paid by hand -- cash, a check,
     * a bank transfer -- had a reason, and having the app quietly undo it would
     * make the status untrustworthy.
     */
    /**
     * @param known the job as it is right now, when the caller has just
     *   changed it. job.value is a Flow and lags a write made moments earlier
     *   in the same coroutine, so a caller that has just moved money must pass
     *   what it read back rather than let this read a stale copy.
     */
    fun reconcilePaymentStatus(known: Job? = null) {
        // Runs unasked, from a LaunchedEffect on the job screen every time
        // amountPaid, refundedAmount or the contract total change -- no
        // button behind it at all, so it reaches a guest whether or not
        // anything else on the screen is gated. Latent today because none of
        // the three seeded demo jobs sit at a payment total that would move
        // their status, but guarded here rather than left to that.
        if (session.state.value.isGuestDemo) return
        val current = known ?: job.value ?: return
        // What the job is billed against, not the live estimate: once the
        // customer has accepted a price, a recompute that drifted above it
        // must not hold a job that has been paid in full at "deposit paid".
        val total = billableTotal(current)
        if (total <= 0.0) return
        // Net of refunds. Giving money back has to be able to move a job out of
        // "paid in full", or a refunded job reads as settled forever.
        val net = JobMoney.netPaid(current)
        val settled = net + 0.005 >= total
        val target = when {
            settled -> PaymentStatus.PAID_IN_FULL
            // DEPOSIT_PAID is the column's value for "money has started
            // arriving" -- it is set by the server on every payment, including
            // the last one, and here on any net payment. It does NOT mean the
            // deposit is covered, which is why it now reads "Part paid" on
            // every screen (2 Oct 2026). The one meaning of a received deposit
            // is JobMoney.depositSettled. The enum constant keeps its name so
            // the column, the server and the office stay compatible.
            net > 0.005 -> PaymentStatus.DEPOSIT_PAID
            else -> PaymentStatus.UNPAID
        }
        if (current.paymentStatus == target) return
        // Only a refund may walk the status backwards. Otherwise this never
        // downgrades: someone who marked a job paid by hand -- cash, a check, a
        // bank transfer -- had a reason, and quietly undoing it would make the
        // status untrustworthy.
        val goingBackwards = target.ordinal < current.paymentStatus.ordinal
        if (goingBackwards && current.refundedAmount <= 0.005) return
        // Only the status goes on, and only while the money it was worked out
        // from is still the money on the job. Writing a whole copy back put the
        // pre-refund totals straight over the refund just recorded.
        viewModelScope.launch {
            repository.editJob(jobId) { now ->
                now.takeIf {
                    it.paymentStatus == current.paymentStatus && it.amountPaid == current.amountPaid &&
                        it.refundedAmount == current.refundedAmount
                }?.copy(paymentStatus = target)
            }
        }
    }

    /**
     * Records money taken in person -- cash, a check, a bank transfer.
     *
     * Adds to the total rather than setting it, which is the whole reason the
     * figure stopped being a text box. A typed total is a number someone can
     * overwrite: tap in 500 on a job that already had a 500 deposit banked and
     * the second 500 silently replaces the first instead of adding to it. Card
     * payments post themselves, so every route into this figure is now an
     * addition and none of them is a keystroke over the top of another.
     */
    fun recordPayment(
        amount: Double,
        method: com.fenceestimator.app.data.PaymentMethod,
        receivedAt: Long,
        reference: String,
        note: String
    ) {
        if (amount <= 0.0) return
        viewModelScope.launch {
            // Written to the ledger, which then recomputes the job's total.
            // Adding straight to amountPaid would leave a figure with no row
            // behind it -- and "collected this month" is a sum of rows, so the
            // payment would be invisible to every report.
            repository.recordPayment(
                com.fenceestimator.app.data.PaymentRecord(
                    jobId = jobId,
                    amount = amount,
                    method = method,
                    receivedAt = receivedAt,
                    reference = reference,
                    note = note
                )
            )
            // With the payment just written: job.value has not caught up here.
            reconcilePaymentStatus(repository.getJob(jobId))
        }
    }

    /**
     * Records money handed back to the customer.
     *
     * Added to a refund total rather than subtracted from what they paid. Sync
     * keeps the larger of each figure so a race can never erase money, which
     * means a payment cannot be edited downward -- so a refund is recorded as
     * its own fact and the two are netted when the balance is shown.
     *
     * The amount is capped at what has actually been collected: refunding more
     * than was ever taken is always a typo, and it would leave the job showing
     * the customer as owed money that never existed.
     */
    /** The job's ledger, for the duplicate warning in the payment dialog. */
    val payments: StateFlow<List<com.fenceestimator.app.data.PaymentRecord>> =
        repository.observePaymentsForJob(jobId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    /** Serialises refunds so two quick presses cannot both pass the cap. */
    private val refundLock = kotlinx.coroutines.sync.Mutex()

    fun recordRefund(amount: Double, reason: String) {
        if (amount <= 0.0) return
        viewModelScope.launch {
            // One refund at a time, and capped against the job as it is on
            // disk right now.
            //
            // Both halves matter. The cap used to be worked out from
            // job.value, a Flow that has not caught up while a refund is still
            // being written -- so a second press moments later measured itself
            // against the balance from BEFORE the first one and recorded the
            // whole amount again. A real ledger shows this happening four
            // times in ninety seconds for the same $39,916.85, because nothing
            // on screen moved and the obvious response is to press it again.
            refundLock.withLock {
                val current = repository.getJob(jobId) ?: return@withLock
                val capped = minOf(amount, JobMoney.netPaid(current))
                if (capped <= 0.0) return@withLock

                // A negative ledger row, so the statement reads in one place and a
                // refund lands in the month it was actually given back rather than
                // being netted invisibly off an older payment.
                repository.recordPayment(
                    com.fenceestimator.app.data.PaymentRecord(
                        jobId = jobId,
                        amount = -capped,
                        method = com.fenceestimator.app.data.PaymentMethod.OTHER,
                        note = reason
                    )
                )
                // Re-read rather than using job.value.
                //
                // recordPayment has just rewritten amountPaid and refundedAmount
                // from the ledger, but job.value is a Flow and has not caught up in
                // this same coroutine. Copying from it here wrote the PRE-refund
                // totals straight back over the top, so the ledger row survived and
                // the figures on screen did not move -- the refund only appeared
                // later, when a sync recomputed the totals again. Which is exactly
                // "recording a refund is not working immediately".
                repository.editJob(jobId) { fresh ->
                    fresh.copy(
                        refundedAt = System.currentTimeMillis(),
                        refundReason = listOf(fresh.refundReason, reason)
                            .filter { line -> line.isNotBlank() }
                            .joinToString("; ")
                    )
                } ?: return@withLock
                // The status has to follow the money straight away, or the job sits
                // at "paid in full" while the customer is holding a refund. Given
                // the freshly read job for the same reason as above.
                reconcilePaymentStatus(repository.getJob(jobId))
            }
        }
    }

    /**
     * Stores the signature together with what it is a signature FOR, exactly
     * as EstimateViewModel.captureSignature does for the estimate screen's own
     * "sign" button -- this is the job screen's door to the same act, for a
     * re-sign asked for after the original was stale.
     *
     * Goes through repository.recordSignedAcceptance rather than update{}: that
     * repository method wraps the job write AND
     * changeOrderDao.markAllInAcceptedTotal(job.id) in one transaction, and
     * skipping the second half double-bills every change order on the job --
     * grandTotal already counts them whether signed or not, so one still
     * unsigned right now would be added again the day it is signed.
     *
     * acceptedTotal is frozen here too, in the same write: this is the moment
     * the customer agreed to the price, and from here on it is the figure the
     * phone bills against (see JobMoney.anchoredTotal). Only frozen when the
     * agreed total is actually above zero -- a zero here means totals have not
     * loaded yet, and freezing that would anchor the job at $0 instead of
     * leaving the previous acceptedTotal standing. Skipping this reproduces a
     * real regression where a signature covered $9,710 and the quote page kept
     * recomputing to $13,410.
     *
     * Refuses the guest demo directly, same belt-and-suspenders as
     * signChangeOrder above: the "Get New Signature" button that leads here
     * (StaleSignatureBanner's `canReSign`, JobDetailScreen.kt) already keeps
     * the guest demo from reaching this at all, but this is a re-sign of the
     * WHOLE job's accepted total, not a value there is any reason to let
     * through by a second route later.
     */
    fun captureSignature(path: String) {
        if (session.state.value.isGuestDemo) return
        val current = job.value ?: return
        val agreed = contractTotal.value
        viewModelScope.launch {
            repository.recordSignedAcceptance(
                current.signedWith(path, agreed.grandTotal, agreed.billableLinearFeet)
            )
        }
    }

    /** Answers a crew request to change the plan. */
    fun decidePlanChange(change: com.fenceestimator.app.data.FieldChange, approved: Boolean, note: String) {
        viewModelScope.launch {
            repository.decidePlanChange(change, approved, decidedByName, note)
        }
    }

    /**
     * Moves another job on the calendar -- the one this overrun pushed.
     *
     * Done from here rather than making somebody open that job, find the date
     * field and work out the new day. The whole point is that it happens at the
     * moment the problem is noticed, because the alternative is remembering to
     * do it later and the customer finding out when nobody turns up.
     *
     * The caller, OverrunSection.kt, is a different file and already keeps its
     * "push N days" button from ever being composed for the guest demo (see
     * the `if (!session.isGuestDemo)` around its call site in
     * JobDetailScreen.kt) -- guarded here too, the same belt-and-suspenders
     * every other write on this screen gets, so this function stays safe on
     * its own if a future caller ever reaches it without going through that
     * button.
     */
    fun rescheduleOtherJob(other: com.fenceestimator.app.data.Job, newDate: Long?) {
        if (newDate == null) return
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            repository.updateJob(other.copy(scheduledDate = newDate))
        }
    }

    /** Who is answering, set by the screen from the session. */
    var decidedByName: String = ""

    /** Stamps that the customer has actually been told why the job is held up. */
    fun markCustomerNotified() {
        update { it.withCustomerToldAboutHold(System.currentTimeMillis()) }
    }

    fun deleteChangeOrder(order: ChangeOrder) {
        viewModelScope.launch { repository.deleteChangeOrder(order) }
    }

    /**
     * Editing keeps the signature only when nothing about the money or the
     * scope moved. A customer signed for what it said at the time; letting an
     * edited amount keep the old signature would make that record worthless.
     *
     * The UPLOADED copy of that signature goes with it
     * ([ChangeOrder.signatureStoragePath]), and leaving it behind was worse
     * than useless. JobFileUploader only uploads a signature when the order
     * has no storage path yet, so a stale path meant the NEW signature was
     * never uploaded at all -- and then the push sent the OLD image as the
     * proof for the new terms ([changeOrderSignaturePathToSend] asks only
     * whether the order is signed, and after re-signing it is). Every other
     * phone and the office would have downloaded a signature for $1,200 and
     * shown it against $3,400. Cleared here, the uploader takes the new image
     * on the next pass and the push has nothing to send until it does.
     */
    fun updateChangeOrder(
        order: ChangeOrder,
        description: String,
        additionalFeet: Double,
        additionalCost: Double,
        materialCost: Double,
        /** Signed while the window was open: the new words were not taken. */
        onWordsKept: () -> Unit
    ) {
        // Same bypass of update(), same guard.
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            var kept = false
            repository.editChangeOrder(order.id) { now ->
                now.withTerms(order, description, additionalFeet, additionalCost, materialCost).also {
                    kept = description != order.description && it.description != description
                }
            }
            if (kept) onWordsKept()
        }
    }

    private var copying = false

    /**
     * "Copy this job": a new draft with this job's fence, rates and typed
     * lines ([JobCopy]), customer only when [sameCustomer]. Then the sides are
     * priced from today's catalog, as a side just drawn is. [onCopied] gets
     * the new job's id; [onFailed] the reason, and nothing is left behind.
     */
    fun copyJob(sameCustomer: Boolean, onCopied: (Long) -> Unit, onFailed: (UiMessage) -> Unit) {
        val source = job.value ?: return
        val s = session.state.value
        if (s.isGuestDemo || !s.canEditJobs || copying) return
        copying = true
        viewModelScope.launch {
            try {
                val plan = JobCopy.plan(
                    source = source,
                    runs = repository.getFenceRuns(jobId),
                    lines = repository.getLineItems(jobId),
                    fresh = newPricedJob(
                        profileFlow.first(), repository.observePricingTiers().first(), repository.serverKeepsSiteAccess()
                    ),
                    sameCustomer = sameCustomer,
                    withMoney = s.canSeeMoney,
                    now = System.currentTimeMillis(),
                    newId = { java.util.UUID.randomUUID().toString() },
                )
                val newId = repository.createJobCopy(plan.job, plan.runs, plan.lines.map { it.item to it.runIndex })
                // Today's prices for the materials. A failure here leaves the
                // copy as it is; Suggest Quantities does the same later.
                val mayReprice = com.fenceestimator.app.estimate.TakeoffRefresher.mayReprice(session.state.value)
                runCatching { repository.getFenceRuns(newId) }.getOrDefault(emptyList()).forEach { run ->
                    runCatching {
                        com.fenceestimator.app.estimate.TakeoffRefresher.refreshRun(repository, run, mayReprice, priceUnpriced = true)
                    }
                }
                onCopied(newId)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                onFailed(failedWith(R.string.jc_failed, e))
            } finally {
                copying = false
            }
        }
    }

    fun delete(onDeleted: () -> Unit) {
        val current = job.value ?: return
        viewModelScope.launch {
            repository.deleteJob(current)
            onDeleted()
        }
    }

    /**
     * For the delete confirmation, so it can name how many hours are on the
     * job rather than just warning about "clocked hours" in the abstract.
     * Null means the count failed, not that there were zero -- see
     * [Repository.recordedHoursForJob].
     */
    suspend fun countRecordedHours(): Double? = repository.recordedHoursForJob(jobId)

    /**
     * Who to name as the author of a drawing restore, and their role. Set by
     * the screen from the session.
     *
     * Deliberately not [decidedByName], which is who ANSWERS a crew request to
     * change the plan. The two happen to have the same answer today; they are
     * still two questions, and one field serving both is how a later change to
     * either one silently moves the other.
     *
     * Blank is possible and is not a failure: a phone with no company login has
     * one person on it and nobody to report to. On a company login the session
     * carries an email, which is the point -- a footage change appearing in the
     * crew's feed with no author was the gap this fills.
     */
    var restoredByName: String = ""
    var restoredByRole: String = ""

    /**
     * Puts an earlier drawing back onto one of this job's fence runs.
     *
     * An ordinary local edit and deliberately nothing more.
     * [Repository.updateFenceRun] stamps the run's clock to now, exactly as the
     * drawing screen's own edits do, and the push sends a run whose clock is
     * ahead of the cloud's. That push is what fires the server trigger which
     * decides -- on its own, from the geometry and the price -- whether the
     * customer's approval comes back. There is no restore route to call and
     * there must not be one: a direct write to the cloud from here would land
     * the same row without moving this phone's clock, so the next pull would
     * read this phone's copy as the older one and put the changed drawing
     * straight back.
     *
     * THE WITHDRAWAL IS RE-READ FROM THE SERVER FIRST, and nothing is written
     * unless that read arrives and says it is still unsettled. The flag the
     * screen holds came from a read taken when the screen opened. Once the
     * customer has approved again, the job is approved once more -- and this
     * same write then reads as an ordinary edit to an approved job, which takes
     * the approval they just gave AWAY instead of putting anything back. So an
     * unreachable server ends the attempt
     * ([DrawingRestoreOutcome.CANNOT_CHECK]) rather than queueing an edit that
     * would land hours later against a job that had moved on, with nobody
     * watching the screen that would have said so.
     *
     * The run is re-read from disk rather than taken from the list on screen,
     * the same way the drawing screen re-reads a run before editing it. A row
     * a composition has been holding for a minute is not what is in the
     * database, and writing a whole run from a stale copy would take
     * everything edited in between with it.
     *
     * A run that already carries everything the snapshot holds is not written
     * at all. Every write moves the run's clock, and fence runs resolve a
     * conflict by the later clock, so re-saving an unchanged run would make
     * this phone's copy look newer than an office change that has not come
     * down yet -- the same reason the drawing screen refuses an edit that
     * changed nothing.
     *
     * Runs in the ViewModel's own scope, and answers through [onDone], so
     * walking off the job screen mid-write cannot cancel it half done.
     *
     * WHAT IS STILL OPEN, and it is a window rather than a hole. The check is a
     * live read; the write is a local one that reaches the cloud on the next
     * push. So the gap is not "until this phone has signal" -- that case is
     * closed, since no signal means no write at all -- it is the seconds or
     * minutes between the check passing and the push landing. A customer who
     * approves again inside that gap has the approval taken away by this push,
     * with the phone already having said the drawing was put back. Closing it
     * properly means re-checking as part of the push itself, which belongs in the
     * sync layer rather than here, so it is written down instead of pretended
     * away.
     */
    // internal, not public: its snapshot parameter is an internal type that
    // exists only for this screen, and Kotlin refuses a public signature that
    // names a less visible one. Every other internal type in this module is
    // reached the same way. The only caller is the card on the job screen,
    // in this module.
    internal fun restoreRunDrawing(
        /** The quote_reapprovals row this drawing came off, so it can be re-read. */
        withdrawalId: String,
        runSyncId: String,
        snapshot: RunSnapshot,
        /**
         * The day of the change being undone, already formatted by the screen,
         * so the feed entry can name which change was put back without this
         * class having to know how the reader's locale writes a date.
         */
        changedOn: String,
        onDone: (DrawingRestoreOutcome) -> Unit
    ) {
        viewModelScope.launch {
            when (withdrawalStillOpen(withdrawalId)) {
                WithdrawalState.UNREADABLE -> {
                    onDone(DrawingRestoreOutcome.CANNOT_CHECK)
                    return@launch
                }
                WithdrawalState.RESOLVED -> {
                    onDone(DrawingRestoreOutcome.RESOLVED_MEANWHILE)
                    return@launch
                }
                WithdrawalState.OPEN -> Unit
            }
            val run = repository.getFenceRuns(jobId).firstOrNull { it.syncId == runSyncId }
            if (run == null) {
                onDone(DrawingRestoreOutcome.RUN_GONE)
                return@launch
            }
            val restored = snapshot.appliedTo(run)
            if (restored == run) {
                onDone(DrawingRestoreOutcome.ALREADY_THERE)
                return@launch
            }
            repository.updateFenceRun(restored)
            recordRestoreInFeed(run, restored, snapshot, changedOn)
            onDone(DrawingRestoreOutcome.DONE)
        }
    }

    /** What the server says about one withdrawal right now. See [withdrawalStillOpen]. */
    private enum class WithdrawalState { OPEN, RESOLVED, UNREADABLE }

    /**
     * Asks the server whether one withdrawal is still waiting to be settled.
     *
     * The narrowest read that answers the question: the row's own id and its
     * resolved_at, nothing else. prior_contract_total lives on this same table
     * and is deliberately not asked for, so no price can reach a phone through
     * this call any more than through the history read on the job screen.
     *
     * A row that has vanished counts as settled rather than readable. The only
     * things that remove one are the job or the company going, and neither is a
     * state to write a drawing into.
     *
     * The failure is not sent to the crash log: the ordinary cause is no
     * signal, and a log full of that tells nobody anything. The caller says so
     * on screen instead, which is where it is any use.
     */
    private suspend fun withdrawalStillOpen(withdrawalId: String): WithdrawalState {
        if (withdrawalId.isBlank()) return WithdrawalState.UNREADABLE
        // Asked before the request, not after it. supabase-kt sends the anon key
        // when it holds no token, which is a request that succeeds and comes
        // back empty -- and empty here would read as "settled".
        if (!SupabaseModule.hasLiveSession()) return WithdrawalState.UNREADABLE
        return runCatching {
            SupabaseModule.client.postgrest.from("quote_reapprovals")
                .select(
                    io.github.jan.supabase.postgrest.query.Columns.list("id", "resolved_at")
                ) {
                    filter { eq("id", withdrawalId) }
                }
                .decodeList<WithdrawalStateRow>()
                .firstOrNull()
        }.fold(
            onSuccess = { rowNow ->
                when {
                    rowNow == null -> WithdrawalState.RESOLVED
                    rowNow.resolvedAt != null -> WithdrawalState.RESOLVED
                    else -> WithdrawalState.OPEN
                }
            },
            onFailure = { e ->
                // Leaving the screen mid-read cancels this, which is not a
                // failure and must stay a cancellation.
                if (e is kotlinx.coroutines.CancellationException) throw e
                WithdrawalState.UNREADABLE
            }
        )
    }

    /**
     * Puts the restore in the feed the office and the crew already read.
     *
     * Every ordinary drawing edit on the drawing screen -- Undo and Redo
     * included -- records a field change when the footage moves, and that is
     * how a crew already on site find out the fence line is not the one they
     * measured against. A restore moves the same numbers and recorded nothing,
     * so the footage changed underneath them with no author and no entry. This
     * writes the same record, from here, because this is where the change is
     * made.
     *
     * The footage comes from [EstimateEngine.linearFeet] rather than being
     * measured again here, so the figure in the feed is the figure the estimate
     * and the crew's plan already show. The run is measured as though it were
     * being built: linearFeet leaves a teardown run out of the total, which is
     * right for the money and wrong for this sentence, because a crew needs to
     * know the old fence line moved as well. Whether the run is a teardown is
     * said in words instead.
     *
     * A job with no calibration and no typed footage has no scale to measure
     * at, and linearFeet answers nought rather than guessing -- so the figures
     * are left out of the line entirely rather than reporting nought feet on
     * both sides of an arrow.
     *
     * Nothing written here says the approval is back. The server decides that,
     * and it decides after this row exists.
     */
    private suspend fun recordRestoreInFeed(
        before: FenceRun,
        after: FenceRun,
        snapshot: RunSnapshot,
        changedOn: String
    ) {
        val current = job.value ?: repository.getJob(jobId) ?: return
        val label = before.label.ifBlank { "Fence run" }
        val measurable = current.calibrationPixelsPerFoot != null ||
            before.manualLinearFeet != null || after.manualLinearFeet != null
        val movement = if (!measurable) "" else {
            val wasFeet = EstimateEngine.linearFeet(current, listOf(before.copy(isTeardown = false)))
            val nowFeet = EstimateEngine.linearFeet(current, listOf(after.copy(isTeardown = false)))
            ": " + "%.0f".format(wasFeet) + " ft → " + "%.0f".format(nowFeet) + " ft"
        }
        val typedNow = after.manualLinearFeet
        val detail = buildString {
            append("The drawing was put back to the one this run had before the change on ")
            append(changedOn)
            append(". ")
            if (snapshot.typed == null) {
                append(
                    "Only the outline was kept for that change, so any typed footage and " +
                        "the teardown flag are untouched. "
                )
            } else {
                if (before.manualLinearFeet != typedNow) {
                    append(
                        if (typedNow == null)
                            "Typed footage was removed, so the length is measured off the drawing again. "
                        else
                            "Typed footage is back to " + "%.0f".format(typedNow) + " ft. "
                    )
                }
                if (before.isTeardown != after.isTeardown) {
                    append(
                        if (after.isTeardown) "This run counts as the old fence coming out again. "
                        else "This run counts as new fence going in again. "
                    )
                }
            }
            append(
                "Whether the customer's approval comes back is decided in the cloud, " +
                    "on the next sync."
            )
        }
        // A job the sync removed while this screen was open took its runs with
        // it, so the note has nothing to hang off -- and inserting it hits the
        // foreign key and crashes. Skipped instead (see OrphanRows).
        com.fenceestimator.app.cloud.skipIfOrphaned {
            repository.recordFieldChange(
                FieldChange(
                    jobId = jobId,
                    summary = label + ": drawing put back" + movement,
                    detail = detail,
                    changedBy = restoredByName,
                    changedByRole = restoredByRole
                )
            )
        }
    }

    private companion object {
        /** Every letter saves the address; the map is asked once the typing stops. */
        const val ADDRESS_SETTLED_MS = 2_000L

        /** Addresses the lookup answered "not found" for since the app started ([placeIfLost]). */
        val notOnTheMap: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()
        val EMPTY_TOTALS = EstimateEngine.Totals(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
    }
}

/**
 * One withdrawal's settled state, read back at the moment of writing.
 *
 * Two columns and no more. prior_contract_total is on this table too; asking
 * for it would put a price on a phone that may not be allowed one, so this read
 * names exactly what it needs.
 */
@kotlinx.serialization.Serializable
private data class WithdrawalStateRow(
    val id: String = "",
    @kotlinx.serialization.SerialName("resolved_at") val resolvedAt: String? = null,
)

/** What came of [JobDetailViewModel.restoreRunDrawing]. */
enum class DrawingRestoreOutcome {
    /** The run carries the earlier drawing now, and the next sync sends it up. */
    DONE,

    /**
     * That fence run is not on this job any more -- deleted here, or a delete
     * that synced down while the history was on screen. Said out loud, because
     * a button that reports success and changes nothing is worse than no
     * button.
     */
    RUN_GONE,

    /** The run already carried everything that snapshot holds, so nothing was written. */
    ALREADY_THERE,

    /**
     * The customer has already approved this quote again, so this withdrawal is
     * settled. Writing the old drawing now would not bring an approval back --
     * it would withdraw the one they just gave, because an edit to an approved
     * job is what withdraws an approval. Nothing was written.
     */
    RESOLVED_MEANWHILE,

    /**
     * The server could not be asked whether the withdrawal is still open --
     * ordinarily no signal. Nothing was written and nothing was queued: an edit
     * left in the outbox lands whenever the phone next reaches the network,
     * against a job that may have been approved again by then, and with nobody
     * looking at the screen that would have reported it.
     */
    CANNOT_CHECK,
}

/**
 * What a withdrawn approval kept of the run, as something that can be written
 * back.
 *
 * Answered around [DrawingSnapshot] because that type exists for exactly this:
 * it holds the stored strings rather than decoded lists, so what goes back onto
 * the run is byte for byte what came off it. That is the same guarantee Undo
 * and Redo rely on, and it is also what lets the server's fingerprint match the
 * approved takeoff again.
 */
internal data class RunSnapshot(
    val drawing: DrawingSnapshot,
    /**
     * The typed takeoff, or null on a row written before the snapshot carried
     * it.
     *
     * Null means NOT RECORDED, which is not the same as recorded as nothing. A
     * restore from such a row has to leave the run's typed footage, typed
     * corner count and teardown flag exactly as they are, because it has no
     * idea what they were.
     */
    val typed: TypedTakeoff?
) {
    /**
     * The three run columns the fingerprint reads besides the geometry.
     *
     * They are in the snapshot because the fingerprint is taken on them: a
     * change that also touched the typed footage, the typed corner count or the
     * teardown flag left a geometry-only record that could not reproduce it, so
     * the drawing went back, the fingerprint still missed, and the price got
     * blamed for it.
     */
    internal data class TypedTakeoff(
        /**
         * Null means the run had NO typed footage. Not zero feet: the two are
         * different runs, and the app reads a typed figure only when there is
         * one.
         */
        val manualLinearFeet: Float?,
        val manualCornerCount: Int,
        val isTeardown: Boolean
    )

    /** [run] with this snapshot written over it and nothing else touched. */
    fun appliedTo(run: FenceRun): FenceRun {
        val withDrawing = run.copy(
            pointsEncoded = drawing.pointsEncoded,
            gatesEncoded = drawing.gatesEncoded,
            closedLoop = drawing.closedLoop
        )
        val t = typed ?: return withDrawing
        return withDrawing.copy(
            manualLinearFeet = t.manualLinearFeet,
            manualCornerCount = t.manualCornerCount,
            isTeardown = t.isTeardown
        )
    }
}

/**
 * Reads one stored snapshot, or refuses it.
 *
 * The server joins the run's own strings with bars (reapp_run_snapshot) -- the
 * app's encoding, not a second one. It writes SIX fields now: the two encoded
 * strings, the closed-loop flag, the typed footage, the typed corner count and
 * the teardown flag. Rows written before it was widened hold the first THREE
 * and still have to be readable, so both lengths are accepted and nothing else
 * is. Any other shape came from something that is not that function, and
 * guessing which field is which would put a gate list into the point column;
 * refused whole instead, and the screen offers no way back for a row it cannot
 * read.
 *
 * Neither encoded string can contain a bar -- points are coordinate pairs
 * joined by commas, gates likewise -- so splitting on it is exact.
 *
 * The typed footage and the typed corner count are EMPTY when the server's
 * column was null, and empty is not zero. The app's own footage column is
 * nullable and gets the null back, which matters because "no typed footage" and
 * "typed footage of nothing" are different runs. Its corner-count column is
 * not nullable: it is a plain integer whose no-figure-typed value is nought, so
 * an empty corner count can only come back as nought. That is the one field
 * this cannot reproduce exactly, and the corner count is read at all only
 * alongside a typed footage figure, so it cannot turn a run with nothing typed
 * into one with something typed.
 *
 * A three-part row restores the outline and nothing else -- it never recorded
 * the rest. The row on screen says so, rather than implying a fuller restore
 * than happened.
 */
internal fun parseRunSnapshot(raw: String): RunSnapshot? {
    val parts = raw.split("|")
    if (parts.size != 3 && parts.size != 6) return null
    val closed = snapshotFlagOrNull(parts[2]) ?: return null
    val drawing = DrawingSnapshot(
        pointsEncoded = parts[0],
        gatesEncoded = parts[1],
        closedLoop = closed
    )
    if (parts.size == 3) return RunSnapshot(drawing = drawing, typed = null)
    // A field that is present but will not parse is a snapshot this code does
    // not understand. Half of one is worse than none, so the whole row is
    // refused rather than restored with a number guessed for the rest.
    val feet = if (parts[3].isEmpty()) null else (parts[3].toFloatOrNull() ?: return null)
    val corners = if (parts[4].isEmpty()) 0 else (parts[4].toIntOrNull() ?: return null)
    val teardown = snapshotFlagOrNull(parts[5]) ?: return null
    return RunSnapshot(
        drawing = drawing,
        typed = RunSnapshot.TypedTakeoff(
            manualLinearFeet = feet,
            manualCornerCount = corners,
            isTeardown = teardown
        )
    )
}

/** The server writes a snapshot's booleans as 1 or 0; anything else is not its writing. */
private fun snapshotFlagOrNull(raw: String): Boolean? = when (raw) {
    "1" -> true
    "0" -> false
    else -> null
}

/**
 * The company's duration rates, in one place: the job screen's hours estimate
 * and [JobDetailViewModel.followComputedDuration] both read them from here, so
 * the figure shown and the figure saved cannot come from two different
 * mappings.
 */
internal fun durationRatesOf(profile: BusinessProfile) =
    com.fenceestimator.app.estimate.DurationEstimator.Rates(
        feetPerDay = profile.feetPerDay,
        workdayHours = profile.workdayHours,
        breakHoursPerDay = profile.breakHoursPerDay,
        hoursPerGate = profile.hoursPerGate,
        hoursPerTree = profile.hoursPerTree,
        hoursPerObstacle = profile.hoursPerObstacle,
        hoursPerCorner = profile.hoursPerCorner,
        setupHours = profile.setupHours,
        teardownHoursPerFoot = profile.teardownHoursPerFoot
    )

/** One step of [JobDetailViewModel.followComputedDuration], decided by [durationFollowStep]: the baseline to keep, and the hours to save, if any. */
internal data class DurationFollowStep(val baseline: Double, val write: Double?)

/**
 * Whether the computed install hours should be saved over the stored ones.
 *
 * Only when the computed figure has MOVED since this phone first saw it
 * ([baseline]) -- a drawing edited, a run added -- and only on a phone that may
 * reschedule ([mayWrite]), and never over hours somebody typed
 * ([manuallySet]). The first figure seen is only ever recorded: a computed
 * value that differs from the stored one when a job is opened is not anything
 * the person holding the phone did. The old rule saved on that difference
 * alone, on open, on every phone -- a crew handset wrote 93.33 hours over the
 * office's 4 on job 4598150b just by opening it.
 */
internal fun durationFollowStep(
    baseline: Double?,
    computed: Double,
    stored: Double,
    manuallySet: Boolean,
    mayWrite: Boolean
): DurationFollowStep {
    if (baseline == null) {
        // FIRST EMISSION -- the screen has just opened.
        //
        // It writes nothing, with ONE exception, and the reason for the rule
        // is a real job: 4598150b went from the office's 4 hours to 93.33
        // because opening the screen saved whatever this phone worked out,
        // from a drawing that may not have finished syncing and at rates that
        // may differ from the office's. A stored figure somebody else put
        // there is not this phone's to overwrite on sight.
        //
        // The exception is a stored figure of ZERO. Nobody chose zero: it is a
        // job whose estimate has never been set, so there is nothing to
        // protect and no figure to disagree with. That is the case where he
        // sees no estimated time at all until something else happens to change
        // -- "I want the estimated time to auto change whenever something
        // changes" -- and it is the half that is safe to do automatically.
        val firstWrite = computed.takeIf {
            mayWrite && !manuallySet && it > 0.0 && stored <= 0.005
        }
        return DurationFollowStep(computed, firstWrite)
    }
    if (kotlin.math.abs(computed - baseline) <= 0.005) return DurationFollowStep(baseline, null)
    val write = computed.takeIf {
        mayWrite && !manuallySet && it > 0.0 && kotlin.math.abs(it - stored) > 0.005
    }
    return DurationFollowStep(computed, write)
}
