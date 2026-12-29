package com.fenceestimator.app.ui.employees

import android.app.DatePickerDialog
import androidx.annotation.StringRes
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.CompanyLogin
import com.fenceestimator.app.cloud.Departure
import com.fenceestimator.app.cloud.Departures
import com.fenceestimator.app.cloud.LEAVE_REASONS
import com.fenceestimator.app.cloud.LEAVE_STEPS
import com.fenceestimator.app.cloud.UserRole
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.cloud.AccessResult
import com.fenceestimator.app.cloud.AssignmentKind
import com.fenceestimator.app.cloud.JobAccess
import com.fenceestimator.app.cloud.JobAssignment
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.ui.components.UiMessage
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.failureReason
import com.fenceestimator.app.ui.components.resolve
import com.fenceestimator.app.ui.theme.Space
import java.text.DateFormat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import kotlinx.coroutines.launch

/**
 * Letting somebody go, start to finish.
 *
 * The login first, because it is the part with a hurry in it; if that does not
 * go through, nothing else is changed and the screen says so. Then the crew
 * record and their jobs, then the record of it.
 */
class LeavingViewModel(
    private val repository: Repository,
    private val employee: Employee,
    private val companyId: String?,
    private val mayAssign: Boolean
) : ViewModel() {
    enum class Login { LOADING, READY, UNREACHABLE }
    enum class Problem { LOGIN_NOT_ENDED, CREW_NOT_SAVED, STILL_ON_A_JOB, RECORD_NOT_SAVED }

    var access by mutableStateOf(Login.LOADING); private set
    /** Whose login it is. Null: they have none, or nobody has said which. */
    var chosen by mutableStateOf<CompanyLogin?>(null)
    var unlinked by mutableStateOf<List<CompanyLogin>>(emptyList()); private set
    /** The record already there, when they have left before or the checklist is being finished. */
    var ended by mutableStateOf(false); private set
    /** The login is an owner's, or the one holding this phone. */
    var notEndable by mutableStateOf(false); private set
    var openJobs by mutableStateOf<List<Job>>(emptyList()); private set
    var clockedIn by mutableStateOf(false); private set
    /** Their places as extra crew on unfinished jobs; they come off these. */
    var extraPlaces by mutableStateOf<List<JobAssignment>>(emptyList()); private set

    var lastDay by mutableStateOf(today())
    var reason by mutableStateOf("other")
    var note by mutableStateOf("")
    var done by mutableStateOf<Set<String>>(emptySet())
    var reassignTo by mutableStateOf<Long?>(null)

    var working by mutableStateOf(false); private set
    var problem by mutableStateOf<Problem?>(null); private set
    var why by mutableStateOf<UiMessage?>(null); private set
    private var endedProfile: String? = null
    private var offCrew = !employee.isActive

    init { load() }

    fun load() {
        access = Login.LOADING
        // Asked afresh each time: they may have been put back on since.
        offCrew = !employee.isActive
        viewModelScope.launch {
            runCatching {
                openJobs = repository.openJobsFor(employee.id)
                clockedIn = repository.getAllTimeEntries().any { it.employeeId == employee.id && it.endedAt == null }
            }
            if (companyId == null) { access = Login.READY; return@launch }
            if (mayAssign) JobAccess.readAssignments(companyId).getOrNull()?.let { open ->
                extraPlaces = extraPlacesOf(employee.syncId, open, repository.getAllJobs())
            }
            runCatching {
                val logins = Departures.logins()
                val links = Departures.links()
                Departures.load(employee.syncId)?.let { d ->
                    endedProfile = d.profileId
                    d.lastDay?.let { lastDay = it }
                    reason = d.reason; note = d.note; done = d.done.toSet()
                }
                val linked = links[employee.syncId]
                // Gone from the company already, here or on the Billing page.
                if (linked != null) endedProfile = linked
                ended = endedProfile != null && logins.none { it.id == endedProfile }
                chosen = Departures.loginFor(employee.syncId, links, logins)
                unlinked = if (ended) emptyList() else Departures.unlinked(employee.syncId, links, logins)
                notEndable = linked != null && !ended && chosen == null
            }.fold({ access = Login.READY }, { access = Login.UNREACHABLE })
        }
    }

    fun finish(mayEndLogin: Boolean, onDone: () -> Unit) {
        if (working) return
        working = true; problem = null; why = null
        viewModelScope.launch {
            var failed: Problem? = null
            suspend fun step(p: Problem, block: suspend () -> Unit) {
                if (failed == null) runCatching { block() }.onFailure { failed = p; why = failureReason(it) }
            }
            chosen?.takeIf { mayEndLogin }?.let { who ->
                step(Problem.LOGIN_NOT_ENDED) {
                    Departures.endLogin(who.id)
                    // Remembered at once: a second try must not ask for it again.
                    endedProfile = who.id; ended = true; chosen = null
                }
            }
            if (!offCrew) step(Problem.CREW_NOT_SAVED) { repository.deactivateEmployee(employee, reassignTo); offCrew = true }
            for (place in extraPlaces) step(Problem.STILL_ON_A_JOB) {
                // Already ended answers Ok(false), so a second try is safe.
                val r = JobAccess.endAssignment(place.id)
                if (r is AccessResult.Refused) error(r.reason.name.lowercase().replace('_', ' '))
            }
            if (companyId != null) step(Problem.RECORD_NOT_SAVED) {
                Departures.save(
                    Departure(
                        companyId = companyId, employeeSyncId = employee.syncId, profileId = endedProfile.takeIf { ended },
                        lastDay = lastDay, reason = reason, note = note.trim().take(4000),
                        done = LEAVE_STEPS.filter { it in done }
                    )
                )
            }
            problem = failed
            working = false
            if (failed == null) onDone()
        }
    }

    private companion object {
        fun today(): String = dayFormat().format(System.currentTimeMillis())
    }
}

/** The office's rule (extraPlacesOf in letting-go.mjs): extra crew only, and only on work not finished. */
internal fun extraPlacesOf(employeeSyncId: String, open: List<JobAssignment>, jobs: List<Job>): List<JobAssignment> {
    val unfinished = jobs.filter { it.status != JobStatus.COMPLETED }.map { it.syncId }.toSet()
    return open.filter {
        it.kind == AssignmentKind.CREW && it.endedAt == null && it.employeeSyncId == employeeSyncId && it.jobSyncId in unfinished
    }
}

private fun dayFormat() = SimpleDateFormat("yyyy-MM-dd", Locale.US)

@StringRes
internal fun leaveReason(key: String): Int = when (key) {
    "quit" -> R.string.leave_reason_quit
    "let_go" -> R.string.leave_reason_let_go
    "laid_off" -> R.string.leave_reason_laid_off
    "season_over" -> R.string.leave_reason_season
    else -> R.string.leave_reason_other
}

@StringRes
internal fun leaveStep(key: String): Int = when (key) {
    "uploaded" -> R.string.leave_step_uploaded
    "hours" -> R.string.leave_step_hours
    "final_pay" -> R.string.leave_step_final_pay
    "property" -> R.string.leave_step_property
    "codes" -> R.string.leave_step_codes
    else -> R.string.leave_step_paperwork
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun LeavingScreen(employee: Employee, crew: List<Employee>, onClose: () -> Unit, onDone: () -> Unit) {
    val app = currentApp()
    val session = remember { app.session.state.value }
    val vm: LeavingViewModel = viewModel(
        key = "leaving-${employee.syncId}-${employee.isActive}",
        factory = GenericViewModelFactory { LeavingViewModel(app.repository, employee, session.companyId, session.canScheduleAndAssign) }
    )
    // Kept by the Employees screen between visits, so it asks again each time it is opened.
    LaunchedEffect(Unit) { if (vm.access != LeavingViewModel.Login.LOADING) vm.load() }
    val context = LocalContext.current
    val name = employee.name.ifBlank { stringResource(R.string.emp_this_person) }
    val isOwner = session.role == UserRole.OWNER
    val hasCompany = session.companyId != null
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant

    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Scaffold(topBar = {
            TopAppBar(
                title = { Text(stringResource(if (employee.isActive) R.string.leave_title else R.string.leave_title_done, name)) },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.Filled.ArrowBack, stringResource(R.string.action_back)) } }
            )
        }) { padding ->
            Column(
                Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding()
                    .verticalScroll(rememberScrollState()).padding(Space.screen),
                verticalArrangement = Arrangement.spacedBy(Space.md)
            ) {
                Text(stringResource(R.string.leave_kept_note), color = quiet)
                if (vm.clockedIn) Text(stringResource(R.string.leave_clocked_in, name), color = MaterialTheme.colorScheme.error)

                if (hasCompany) {
                    Head(R.string.leave_login_head)
                    when {
                        vm.access == LeavingViewModel.Login.LOADING -> LinearProgressIndicator(Modifier.fillMaxWidth())
                        vm.access == LeavingViewModel.Login.UNREACHABLE -> {
                            Text(stringResource(R.string.leave_login_unreachable), color = MaterialTheme.colorScheme.error)
                            TextButton(onClick = vm::load) { Text(stringResource(R.string.mail_retry_btn)) }
                        }
                        vm.ended -> Text(stringResource(R.string.leave_login_ended))
                        vm.notEndable -> Text(stringResource(R.string.leave_login_not_here))
                        !isOwner && vm.chosen != null -> Text(
                            stringResource(R.string.leave_login_owner_only), color = MaterialTheme.colorScheme.error
                        )
                        vm.unlinked.isEmpty() && vm.chosen == null -> Text(stringResource(R.string.leave_login_none))
                        vm.unlinked.isEmpty() -> Text(stringResource(R.string.leave_login_ends, vm.chosen?.fullName.orEmpty()))
                        else -> {
                            Text(stringResource(if (isOwner) R.string.leave_login_which else R.string.leave_login_owner_only))
                            if (isOwner) {
                                vm.unlinked.forEach { l -> Choice(l.fullName.ifBlank { l.role }, vm.chosen?.id == l.id) { vm.chosen = l } }
                                Choice(stringResource(R.string.leave_login_no_login), vm.chosen == null) { vm.chosen = null }
                            }
                        }
                    }
                }

                if (employee.isActive) {
                    Head(R.string.leave_jobs_head)
                    if (vm.openJobs.isEmpty()) Text(stringResource(R.string.emp_no_unfinished_jobs), color = quiet)
                    else {
                        Text(stringResource(R.string.emp_unfinished_jobs_who, vm.openJobs.size))
                        crew.filter { it.isActive && it.id != employee.id }.forEach { c ->
                            Choice(c.name.ifBlank { stringResource(R.string.emp_unnamed) }, vm.reassignTo == c.id) { vm.reassignTo = c.id }
                        }
                        Choice(stringResource(R.string.emp_leave_unassigned), vm.reassignTo == null) { vm.reassignTo = null }
                    }
                }

                if (vm.extraPlaces.isNotEmpty())
                    Text(stringResource(R.string.leave_extra_jobs, vm.extraPlaces.size))

                if (hasCompany) {
                    Head(R.string.leave_record_head)
                    OutlinedButton(onClick = {
                        val at = Calendar.getInstance().apply { runCatching { time = dayFormat().parse(vm.lastDay)!! } }
                        DatePickerDialog(context, { _, y, m, d ->
                            vm.lastDay = String.format(Locale.US, "%04d-%02d-%02d", y, m + 1, d)
                        }, at.get(Calendar.YEAR), at.get(Calendar.MONTH), at.get(Calendar.DAY_OF_MONTH)).show()
                    }) {
                        Text(stringResource(R.string.leave_last_day, runCatching {
                            DateFormat.getDateInstance(DateFormat.MEDIUM).format(dayFormat().parse(vm.lastDay)!!)
                        }.getOrDefault(vm.lastDay)))
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                        LEAVE_REASONS.forEach { r ->
                            FilterChip(selected = vm.reason == r, onClick = { vm.reason = r }, label = { Text(stringResource(leaveReason(r))) })
                        }
                    }
                    OutlinedTextField(
                        value = vm.note, onValueChange = { vm.note = it }, label = { Text(stringResource(R.string.leave_note)) },
                        supportingText = { Text(stringResource(R.string.leave_note_who)) },
                        minLines = 2, modifier = Modifier.fillMaxWidth()
                    )
                    Head(R.string.leave_steps_head)
                    Text(stringResource(R.string.leave_steps_later), color = quiet)
                    LEAVE_STEPS.forEach { s ->
                        fun flip() { vm.done = if (s in vm.done) vm.done - s else vm.done + s }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth().clickable(onClick = ::flip)
                        ) {
                            Checkbox(checked = s in vm.done, onCheckedChange = { flip() })
                            Text(stringResource(leaveStep(s)))
                        }
                    }
                }

                vm.problem?.let { p ->
                    Text(
                        stringResource(
                            when (p) {
                                LeavingViewModel.Problem.LOGIN_NOT_ENDED -> R.string.leave_failed_login
                                LeavingViewModel.Problem.CREW_NOT_SAVED -> R.string.leave_failed_crew
                                LeavingViewModel.Problem.STILL_ON_A_JOB -> R.string.leave_failed_extra
                                LeavingViewModel.Problem.RECORD_NOT_SAVED -> R.string.leave_failed_record
                            }
                        ) + (vm.why?.let { " (${it.resolve()})" } ?: ""),
                        color = MaterialTheme.colorScheme.error
                    )
                }
                if (vm.working) LinearProgressIndicator(Modifier.fillMaxWidth())
                Button(
                    // Not while the login is unknown: they would come off the
                    // crew list and still be able to sign in, with nobody told.
                    enabled = !vm.working && vm.access == LeavingViewModel.Login.READY,
                    onClick = { vm.finish(isOwner) { onDone() } },
                    modifier = Modifier.fillMaxWidth()
                ) { Text(stringResource(if (employee.isActive) R.string.leave_btn else R.string.action_save)) }
            }
        }
    }
}

@Composable
private fun Head(@StringRes text: Int) =
    Text(stringResource(text), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Medium)

@Composable
private fun Choice(text: String, selected: Boolean, onClick: () -> Unit) = Row(
    verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().clickable(onClick = onClick)
) {
    RadioButton(selected = selected, onClick = onClick)
    Text(text)
}
