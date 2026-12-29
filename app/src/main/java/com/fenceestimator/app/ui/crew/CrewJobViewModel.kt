package com.fenceestimator.app.ui.crew

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.ClockInIdentity
import com.fenceestimator.app.cloud.LiveClocks
import com.fenceestimator.app.cloud.SessionManager
import com.fenceestimator.app.cloud.SupabaseModule
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobPhoto
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.JobStep
import com.fenceestimator.app.data.PhotoKind
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.ui.components.UiMessage
import com.fenceestimator.app.ui.components.failedWith
import io.github.jan.supabase.postgrest.postgrest
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Whether [error] is set_production_stage refusing a job this person is no
 * longer on: crew_job_guard's "This job is not assigned to you."
 * (supabase_crew_job_scope.sql, 42501). postgrest-kt keeps the sentence and
 * drops the SQLSTATE, so the sentence is what is matched, through the cause
 * chain.
 */
internal fun isNotYourJobRefusal(error: Throwable): Boolean =
    generateSequence(error) { it.cause }
        .any { it.message?.contains("not assigned to you", ignoreCase = true) == true }

class CrewJobViewModel(
    private val repository: Repository,
    private val jobId: Long,
    private val session: SessionManager,
    /**
     * The phone's place at a Clock In / Clock Out tap (PhoneLocation.punch).
     * Null: not asked, the company does not record it. Before the trailing
     * lambda below so existing callers keep binding to that one.
     */
    private val seePlace: suspend () -> ClockLocation.Punch? = { null },
    /** A person's clock on another phone, by their sync id. Null is "none, or cannot tell". */
    private val clockOnAnotherPhone: suspend (String) -> LiveClocks.Remote? = { null }
) : ViewModel() {

    /** Told to the screen once, not stored -- a Snackbar, not a field that lingers. */
    private val _message = MutableSharedFlow<UiMessage>(extraBufferCapacity = 1)
    val message: SharedFlow<UiMessage> = _message
    val job: StateFlow<Job?> = repository.observeJob(jobId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    val runs: StateFlow<List<FenceRun>> = repository.observeFenceRuns(jobId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val steps: StateFlow<List<JobStep>> = repository.observeJobSteps(jobId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    /**
     * What ensureJobStepsSeeded would have written for this job, computed
     * once and never persisted. init (below) skips the real seed for a guest
     * entirely, so [steps] stays empty for the whole demo -- this is what the
     * walkthrough, install and final-walkthrough sections read instead, the
     * same fix the Materials screen's tool checklist needed.
     */
    val guestStepPreview: List<JobStep> =
        com.fenceestimator.app.data.DefaultJobSteps.WALKTHROUGH.mapIndexed { index, step ->
            JobStep(jobId = jobId, kind = com.fenceestimator.app.data.JobStepKind.WALKTHROUGH, description = step.text, sortOrder = index, stepKey = step.key)
        } +
        com.fenceestimator.app.data.DefaultJobSteps.INSTALL.mapIndexed { index, step ->
            JobStep(jobId = jobId, kind = com.fenceestimator.app.data.JobStepKind.INSTALL, description = step.text, sortOrder = index, stepKey = step.key)
        } +
        com.fenceestimator.app.data.DefaultJobSteps.FINAL.mapIndexed { index, step ->
            JobStep(jobId = jobId, kind = com.fenceestimator.app.data.JobStepKind.FINAL_WALKTHROUGH, description = step.text, sortOrder = index, stepKey = step.key)
        }

    val photos: StateFlow<List<JobPhoto>> = repository.observePhotos(jobId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val timeEntries: StateFlow<List<com.fenceestimator.app.data.TimeEntry>> =
        repository.observeTimeEntries(jobId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    /** [employeeId]'s approved shifts on every job: the "Your Pay" card's week overtime spans jobs. */
    fun approvedShiftsOf(employeeId: Long): kotlinx.coroutines.flow.Flow<List<com.fenceestimator.app.data.TimeEntry>> =
        repository.observeApprovedShifts(employeeId)

    // Everyone, including people who have left: this list resolves the name on
    // a job as well as offering a choice, and a finished job should not start
    // reading "Unassigned" because somebody moved on.
    val employees: StateFlow<List<com.fenceestimator.app.data.Employee>> = repository.observeEmployees()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    /**
     * How many PER_FOOT workers split this job's footage -- the last answer
     * the server gave, cached so the split survives a dead spot. Null when it
     * has never been answered; CrewPay then counts only the person asking.
     */
    @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
    val perFootCrewCount: StateFlow<Int?> = job
        .flatMapLatest { j ->
            if (j == null) kotlinx.coroutines.flow.flowOf(null)
            else repository.observePerFootCrewCount(j.syncId)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    init {
        // Both of these write with no button pressed, the same shape as the
        // Materials screen's start-up seed this session found and fixed --
        // opening this screen was enough. Repository now throws
        // (GuestWriteGuard) rather than seeding for a guest, and an
        // uncaught throw inside a bare viewModelScope.launch here would
        // crash the screen the instant a guest opened it, so both are opted
        // out up front instead of relying on that throw.
        if (!session.state.value.isGuestDemo) {
            viewModelScope.launch { repository.ensureJobStepsSeeded(jobId) }
            viewModelScope.launch { refreshPerFootCrewCount() }
        }
    }

    /**
     * Asks per_foot_crew_count(). Offline, or a NULL answer (not this
     * person's job to ask about), leaves the cache alone rather than writing
     * a guess over it.
     */
    private suspend fun refreshPerFootCrewCount() {
        val syncId = job.filterNotNull().first().syncId
        val count = runCatching {
            SupabaseModule.client.postgrest.rpc(
                "per_foot_crew_count",
                buildJsonObject { put("p_job_sync_id", syncId) }
            ).decodeAs<kotlinx.serialization.json.JsonElement>()
        }.getOrNull()
            ?.let { (it as? kotlinx.serialization.json.JsonPrimitive)?.content?.toIntOrNull() }
            ?: return
        repository.savePerFootCrewCount(syncId, count)
    }

    /**
     * Clocks in the SIGNED-IN PERSON, not the job's assignment.
     *
     * Taking identity from the job's assignedEmployeeId used to let anyone
     * clock in on an unassigned job and produce a shift with no employee and
     * a zero rate -- indistinguishable from a normal entry in every list.
     * [ClockInIdentity] resolves the signed-in account to its own employee
     * record first, falling back to the job's assignment only when the
     * signed-in person has no crew record of their own (the shared-phone /
     * owner-clocking-in-for-the-crew case). When neither resolves, this must
     * NOT clock in -- the server now rejects a blank employee with a
     * SQLSTATE 23514 trigger anyway, but the point is for the person to find
     * out on the spot, in the field, not from a failed sync days later.
     *
     * The rate sent here is only a local placeholder: the server stamps the
     * real rate over whatever the phone sends, so this never becomes
     * authoritative pay.
     */
    fun clockIn() {
        // The guest demo reaches this screen with no gate on the route or the
        // button today -- refused here regardless of what the UI shows, the
        // same guest-demo predicate every other screen's write funnel uses.
        // Never a permission: a real, signed-in crew member is never
        // guestDemo, so nothing here narrows what crew can already do.
        if (session.state.value.isGuestDemo) return
        punch {
            val result = ClockInIdentity.resolve(
                employees = employees.value,
                assignedEmployeeId = job.value?.assignedEmployeeId,
                signedInProfileId = SupabaseModule.currentUserId(),
                signedInEmail = session.state.value.email
            )
            when (result) {
                is ClockInIdentity.Result.Resolved ->
                    startOrAsk(result.employeeId, result.hourlyRate, place = place())
                ClockInIdentity.Result.NoIdentity ->
                    _message.tryEmit(UiMessage(R.string.crew_clock_in_no_identity))
            }
        }
    }

    /**
     * A tap on the clock, seen through even when the screen is left meanwhile.
     * Reading the place can take ten seconds ([PhoneLocation]); cancelled with
     * the screen during that wait, a Clock Out was never written and the shift
     * ran on. [ClockInGate] already keeps its own part of a Clock In this way.
     */
    private fun punch(tap: suspend () -> Unit) {
        viewModelScope.launch { withContext(NonCancellable) { tap() } }
    }

    /**
     * The Home "Today" card's Clock in (CrewToday), followed once this screen
     * opens. Read from the database itself, not from [employees] and
     * [timeEntries], which start empty: decided on that first frame, the
     * shift could be put on the job's assignee instead of the person holding
     * the phone, or a second shift started beside a running one.
     */
    fun clockInOnArrival() {
        if (session.state.value.isGuestDemo) return
        punch {
            val staff = repository.observeEmployees().first()
            val current = repository.observeJob(jobId).first() ?: return@punch
            val entries = repository.observeTimeEntries(jobId).first()
            val profileId = SupabaseModule.currentUserId()
            val email = session.state.value.email
            val identity = ClockInIdentity.resolve(staff, current.assignedEmployeeId, profileId, email)
            when (
                CrewToday.arrival(
                    kept = current.accessEndedAt != null,
                    mayClockIn = ClockInIdentity.canClockIn(staff, profileId, email),
                    identity = identity,
                    entries = entries
                )
            ) {
                CrewToday.Arrival.CLOCK_IN -> (identity as? ClockInIdentity.Result.Resolved)
                    ?.let { startOrAsk(it.employeeId, it.hourlyRate, staff, place()) }
                CrewToday.Arrival.NO_IDENTITY -> _message.tryEmit(UiMessage(R.string.crew_clock_in_no_identity))
                CrewToday.Arrival.NOTHING -> Unit
            }
        }
    }

    /**
     * Clocks in somebody else by name: a foreman starting the crew's day from
     * one phone. Needs the right to sign off hours, the same as changing them.
     */
    fun clockInFor(employeeId: Long) {
        val now = session.state.value
        if (now.isGuestDemo || !now.canApproveTime) return
        punch {
            val person = employees.value.firstOrNull { it.id == employeeId } ?: return@punch
            startOrAsk(person.id, person.hourlyRate, place = place())
        }
    }

    private val _locating = MutableStateFlow(false)

    /** A punch is waiting for the phone's place (up to PhoneLocation's wait). */
    val locating: StateFlow<Boolean> = _locating

    /**
     * What this tap saw. Never throws: a failure to read the place is no
     * reason to lose the punch, which then saves as "not asked".
     */
    private suspend fun place(): ClockLocation.Punch? {
        _locating.value = true
        return try {
            seePlace()
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        } finally {
            _locating.value = false
        }
    }

    /** Somebody about to start here whose clock still runs on another job. */
    data class OtherClock(
        val employeeId: Long,
        val hourlyRate: Double,
        val name: String,
        /** Blank when that job has no name, or is no longer on this phone. */
        val jobName: String,
        val since: Long,
        /** It runs on another phone, so this one cannot end it. */
        val onAnotherPhone: Boolean = false
    )

    private val clockInGate = ClockInGate<OtherClock>(viewModelScope)

    /** What the screen must ask before starting a second clock, the first one first. */
    val otherClocks: StateFlow<List<OtherClock>> = clockInGate.questions

    /** The people whose clock is being started: the other phones are being asked. */
    val startingClock: StateFlow<Set<Long>> = clockInGate.busy

    /**
     * Starts the clock, unless this person is still on it at another job. Two
     * open shifts are the same hours paid twice, so that one is asked about.
     */
    private suspend fun startOrAsk(
        employeeId: Long,
        hourlyRate: Double,
        staff: List<com.fenceestimator.app.data.Employee> = employees.value,
        place: ClockLocation.Punch? = null
    ) = clockInGate.enter(employeeId) { someoneThere ->
        val elsewhere = repository.runningElsewhere(employeeId, jobId)
        val person = staff.firstOrNull { it.id == employeeId }
        val remote = if (elsewhere.isEmpty() && person != null) clockOnAnotherPhone(person.syncId) else null
        // With nobody left to ask, the clock starts, as it does without a
        // signal: hours on two phones show in the office, lost ones nowhere.
        if (remote != null && someoneThere()) {
            return@enter OtherClock(
                employeeId = employeeId,
                hourlyRate = hourlyRate,
                name = person?.name.orEmpty(),
                jobName = remote.jobName.orEmpty(),
                since = remote.since ?: System.currentTimeMillis(),
                onAnotherPhone = true
            )
        }
        if (elsewhere.isEmpty()) {
            repository.clockIn(jobId, employeeId, hourlyRate, place)
            return@enter null
        }
        OtherClock(
            employeeId = employeeId,
            hourlyRate = hourlyRate,
            name = person?.name.orEmpty(),
            jobName = elsewhere.map { it.jobId }.distinct()
                .mapNotNull { repository.getJob(it)?.customerName?.takeIf(String::isNotBlank) }
                .joinToString(", "),
            since = elsewhere.first().startedAt
        )
    }

    /** The answer "end that one and start here", or "start anyway" when it runs on another phone. */
    fun endOtherAndStart() {
        val asked = clockInGate.answered() ?: return
        if (session.state.value.isGuestDemo) return
        punch { repository.switchClock(jobId, asked.employeeId, asked.hourlyRate, place()) }
    }

    /** The answer "leave it": the other clock keeps running and none starts here. */
    fun keepOtherClock() {
        clockInGate.answered()
    }

    /** Ends shift [entryId] -- the one shown beside the button, never "whichever runs on this job". */
    fun clockOut(entryId: Long) {
        if (session.state.value.isGuestDemo) return
        punch { repository.clockOut(entryId, place()) }
    }

    /** Starts the unpaid break on the running shift [entryId]. */
    fun startBreak(entryId: Long) {
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch { repository.startBreak(entryId) }
    }

    /**
     * Ends the break. A refusal is spoken rather than silently dropped --
     * these are local writes, so there is no network failure to report, but
     * a break the database would reject anyway must not read as saved.
     */
    fun endBreak(entryId: Long) {
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            when (repository.endBreak(entryId)) {
                is com.fenceestimator.app.data.BreakResult.TooLong ->
                    _message.tryEmit(UiMessage(R.string.crew_break_too_long))
                else -> Unit
            }
        }
    }

    fun toggleStep(step: JobStep) {
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            repository.updateJobStep(
                step.copy(
                    checked = !step.checked,
                    completedAt = if (!step.checked) System.currentTimeMillis() else null
                )
            )
        }
    }

    /**
     * The customer signing that the finished work is right.
     *
     * Kept apart from the acceptance signature: one says "I agree to this
     * price", this one says "this was built properly". When a gate is said to
     * have never latched, this is the record that answers it.
     */
    fun captureFinalSignOff(path: String) {
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            repository.editJob(jobId) { now ->
                now.copy(
                    finalSignOffImagePath = path,
                    finalSignOffAt = System.currentTimeMillis()
                )
            }
        }
    }

    fun addPhoto(kind: PhotoKind, filePath: String) {
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            repository.addPhoto(JobPhoto(jobId = jobId, kind = kind, filePath = filePath))
        }
    }

    /**
     * Moves the job to [nextStage] through `set_production_stage` -- the
     * only door onto `jobs.production_stage`. Nothing here ever writes that
     * column directly; this either mirrors back exactly what the server just
     * confirmed, or leaves the phone alone.
     *
     * Requires a live connection, checked by the caller with
     * [com.fenceestimator.app.cloud.ConnectivityWatcher] the same way
     * [com.fenceestimator.app.ui.employees.EmployeesViewModel.addCrewMember]
     * checks it -- this is an RPC, not a queued local write. A phone with no
     * signal that "saved" this locally and showed the new stage right away
     * would be a screen claiming DIG while the server, and every other
     * phone, still say MATERIALS: exactly the failure this app spent today
     * removing. Saying plainly that it needs signal is honest; a queued
     * guess is not.
     *
     * `false` back from the RPC is not a failure -- the job was already on
     * [nextStage] -- so this quietly agrees with the server instead of
     * raising a Snackbar over nothing. A real refusal (job not approved yet,
     * an unknown stage name, an account that may not move jobs) comes back
     * as a raised message written for a person, so it is shown as-is rather
     * than translated into something vaguer.
     */
    fun moveStage(nextStage: String, online: Boolean) {
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            if (!online) {
                _message.tryEmit(UiMessage(R.string.crew_stage_needs_signal))
                return@launch
            }
            val current = job.value ?: return@launch
            runCatching {
                SupabaseModule.client.postgrest.rpc(
                    "set_production_stage",
                    buildJsonObject {
                        put("job_sid", current.syncId)
                        put("next_stage", nextStage)
                    }
                )
            }.onSuccess {
                // Both true (moved) and false (already there) mean the server
                // now agrees the job is on nextStage -- confirmed, not
                // guessed, so mirroring it locally without touching updatedAt
                // is the same quiet-clock write JobSync's pull uses for this
                // same column.
                // On the row as it is now: the answer can take a while, and
                // what was typed or signed meanwhile must stay.
                repository.updateJobAtomically(jobId) { now -> now.copy(productionStage = nextStage) }
            }.onFailure { e ->
                // One refusal is said in the phone's own words rather than the
                // server's English: the job is no longer this person's (the
                // crew scope's guard). The screen hides the stage buttons on a
                // job kept after its person was taken off it, but the office
                // can take someone off between two syncs.
                _message.tryEmit(
                    if (isNotYourJobRefusal(e)) UiMessage(R.string.crew_stage_not_yours)
                    else failedWith(R.string.crew_stage_move_failed, e)
                )
            }
        }
    }

    /** Crew marking the job finished is what tells the office it's ready for final billing. */
    /**
     * Marks the fence built. Also closes any running time entry -- crews forget
     * to clock out, and a shift left open would silently inflate the job's
     * labor cost forever.
     */
    fun markJobComplete() {
        if (session.state.value.isGuestDemo) return
        viewModelScope.launch {
            repository.clockOutEveryone(jobId)
            repository.editJob(jobId) { now -> now.copy(status = JobStatus.COMPLETED) }
        }
    }
}
