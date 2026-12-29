package com.fenceestimator.app.ui.customers

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.fenceestimator.app.R
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.ui.components.UiMessage
import com.fenceestimator.app.ui.components.failedWith
import com.fenceestimator.app.ui.jobs.newPricedJob
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** The customers, and the jobs they were worked out from. */
data class CustomerBookState(val jobs: List<Job>, val customers: List<CustomerEntry>)

class CustomersViewModel(
    private val repository: Repository,
    private val profile: Flow<BusinessProfile>
) : ViewModel() {

    /** Null until it has been worked out: "no customers yet" is an answer, and this is the absence of one. */
    val book: StateFlow<CustomerBookState?> = repository.observeJobs()
        .map { CustomerBookState(it, customerBook(it)) }
        .flowOn(Dispatchers.Default)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    // This used to let a failed insert propagate as an uncaught exception out
    // of viewModelScope, which crashes the app rather than telling the person
    // tapping the customer that nothing was created. Offline is not the
    // failure case for a local Room write; only runCatching actually
    // throwing is.
    private val _message = MutableStateFlow<UiMessage?>(null)
    val message: StateFlow<UiMessage?> = _message

    private var creating = false

    fun createJobForCustomer(customer: CustomerEntry, onCreated: (Long) -> Unit) {
        if (creating) return // a second tap before the job has opened is not a second job
        creating = true
        viewModelScope.launch {
            runCatching {
                val tiers = repository.observePricingTiers().first()
                repository.createJob(
                    nextJobFor(customer, newPricedJob(profile.first(), tiers, repository.serverKeepsSiteAccess()))
                )
            }
                .onSuccess { onCreated(it) }
                .onFailure { _message.value = failedWith(R.string.vm_couldnt_create_job, it) }
            creating = false
        }
    }
}
