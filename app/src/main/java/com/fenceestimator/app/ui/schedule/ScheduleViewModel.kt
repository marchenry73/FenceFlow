package com.fenceestimator.app.ui.schedule

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.fenceestimator.app.cloud.JobAccess
import com.fenceestimator.app.cloud.JobScope
import com.fenceestimator.app.cloud.SessionManager
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.Repository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

class ScheduleViewModel(
    repository: Repository,
    private val session: SessionManager,
    private val online: StateFlow<Boolean>
) : ViewModel() {
    val scheduledJobs: StateFlow<List<Job>> = repository.observeJobs()
        .map { jobs -> jobs.filter(::holdsItsDays).sortedBy { it.scheduledDate } }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val employees: StateFlow<List<Employee>> = repository.observeEmployees()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    private val _extraCrew = MutableStateFlow(ExtraCrew(ExtraCrew.Known.LOADING))
    internal val extraCrew: StateFlow<ExtraCrew> = _extraCrew

    private var reading: kotlinx.coroutines.Job? = null

    init {
        viewModelScope.launch {
            session.state.map { listOf(it.resolved, it.signedIn, it.companyId, it.seesAllJobs) }
                .distinctUntilChanged().collect { loadExtraCrew() }
        }
        viewModelScope.launch { online.collect { loadExtraCrew() } }
        viewModelScope.launch { JobAccess.scope.collect { loadExtraCrew() } }
        viewModelScope.launch { JobAccess.changes.collect { loadExtraCrew() } }
    }

    private fun loadExtraCrew() {
        val s = session.state.value
        val company = s.companyId
        reading?.cancel()
        if (company == null) {
            // Somebody working alone, with no account, has no extra crew anywhere.
            // Signed in but not read yet is not that: nothing may be claimed on it.
            val alone = s.resolved && !s.signedIn
            _extraCrew.value = ExtraCrew(if (alone) ExtraCrew.Known.ALL else ExtraCrew.Known.LOADING)
            return
        }
        reading = viewModelScope.launch {
            val scope = JobAccess.scope.value
            val answer = if (online.value && scope !is JobScope.NotDeployed) JobAccess.readAssignments(company) else null
            _extraCrew.value = ExtraCrew.from(_extraCrew.value, scope, s.seesAllJobs, answer)
        }
    }
}
