package com.fenceestimator.app.ui.customers

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Sms
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fenceestimator.app.R
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.ui.components.DayText
import com.fenceestimator.app.ui.components.EmptyState
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.IntentHelpers
import com.fenceestimator.app.ui.components.Money
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.rememberDayText
import com.fenceestimator.app.ui.components.resolve
import com.fenceestimator.app.ui.jobs.JobRow
import com.fenceestimator.app.ui.jobs.JobsViewModel
import com.fenceestimator.app.ui.theme.Space
import java.util.Date

/**
 * The customer list, and one customer. One screen with a step inside it, so
 * Back from a customer returns to the list as it was, search and all.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CustomersScreen(onOpenJob: (Long) -> Unit, onBack: () -> Unit) {
    val app = currentApp()
    val viewModel: CustomersViewModel =
        viewModel(factory = GenericViewModelFactory { CustomersViewModel(app.repository, app.settingsStore.profile) })
    val book by viewModel.book.collectAsState()
    val session by app.session.state.collectAsState()

    val message by viewModel.message.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }
    val messageText = message?.resolve()
    LaunchedEffect(message) { messageText?.let { snackbarHostState.showSnackbar(it) } }

    var query by rememberSaveable { mutableStateOf("") }
    val listState = rememberLazyListState() // here, not in the list: the list is gone while a customer is open
    // Any job of theirs: the entry itself is worked out again at every sync.
    var openJobId by rememberSaveable { mutableStateOf<Long?>(null) }
    val customers = book?.customers.orEmpty()
    val open = openJobId?.let { id -> customers.firstOrNull { c -> c.jobs.any { it.id == id } } }
    val goBack = { if (open != null) openJobId = null else onBack() }
    BackHandler(enabled = open != null) { openJobId = null }

    val addJob: ((CustomerEntry) -> Unit)? =
        if (session.canEditJobs) { c -> viewModel.createJobForCustomer(c, onOpenJob) } else null

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        if (open != null) titleOf(open) else stringResource(R.string.misc_customers_title),
                        maxLines = 1, overflow = TextOverflow.Ellipsis
                    )
                },
                navigationIcon = { IconButton(onClick = goBack) { Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back)) } }
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) }
    ) { padding ->
        val inside = Modifier.fillMaxSize().padding(padding)
        when {
            book == null -> Box(inside)
            customers.isEmpty() -> Box(inside, contentAlignment = Alignment.Center) {
                EmptyState(stringResource(R.string.misc_customers_empty), modifier = Modifier.padding(24.dp))
            }
            open != null -> CustomerPage(open, book?.jobs.orEmpty(), session.canSeeMoney, addJob, onOpenJob, inside)
            else -> CustomerList(customers, listState, query, { query = it }, { openJobId = it.id }, addJob, inside)
        }
    }
}

/** The name, else what there is to reach them by. */
private fun titleOf(c: CustomerEntry): String = c.name.ifEmpty { c.phone.ifEmpty { c.email } }

@Composable
private fun CustomerList(
    customers: List<CustomerEntry>,
    listState: LazyListState,
    query: String,
    onQuery: (String) -> Unit,
    onOpen: (CustomerEntry) -> Unit,
    onAddJob: ((CustomerEntry) -> Unit)?,
    modifier: Modifier
) {
    val shown = remember(customers, query) { customers.filter { customerMatches(it, query) } }
    val reach = rememberReach()
    LazyColumn(modifier, state = listState, contentPadding = PaddingValues(Space.screen), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
        item(key = "search") {
            OutlinedTextField(
                value = query,
                onValueChange = onQuery,
                singleLine = true,
                placeholder = { Text(stringResource(R.string.home_search_all)) },
                leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                trailingIcon = {
                    if (query.isNotBlank()) {
                        IconButton(onClick = { onQuery("") }) {
                            Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.cat_clear_search))
                        }
                    }
                },
                modifier = Modifier.fillMaxWidth()
            )
        }
        if (shown.isEmpty()) item(key = "none") {
            EmptyState(stringResource(R.string.customers_none_match), modifier = Modifier.padding(24.dp))
        }
        items(shown, key = { it.id }) { customer ->
            Card(onClick = { onOpen(customer) }, modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(Space.md),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(titleOf(customer), fontWeight = FontWeight.Medium)
                        if (customer.address.isNotEmpty()) Quiet(customer.address)
                        Quiet(jobCount(customer))
                    }
                    if (customer.phone.isNotEmpty()) {
                        IconButton(onClick = { reach.call(customer.phone) }) {
                            Icon(Icons.Filled.Call, contentDescription = stringResource(R.string.customers_call_person, titleOf(customer)))
                        }
                    }
                    if (onAddJob != null) {
                        IconButton(onClick = { onAddJob(customer) }) {
                            Icon(Icons.Filled.Add, contentDescription = stringResource(R.string.misc_customers_new_job_for_customer))
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CustomerPage(
    customer: CustomerEntry,
    allJobs: List<Job>,
    seesMoney: Boolean,
    onAddJob: ((CustomerEntry) -> Unit)?,
    onOpenJob: (Long) -> Unit,
    modifier: Modifier
) {
    val app = currentApp()
    val reach = rememberReach()
    val maybe = remember(customer, allJobs) { maybeSameCustomer(customer, allJobs) }
    // The job list's own figures, so the two screens cannot disagree. Not
    // even worked out for somebody who may not see money.
    val totals: Map<Long, Double> = if (seesMoney) {
        val jobsModel: JobsViewModel = viewModel(factory = GenericViewModelFactory { JobsViewModel(app.repository) })
        jobsModel.jobTotals.collectAsState().value
    } else emptyMap()

    LazyColumn(modifier, contentPadding = PaddingValues(Space.screen), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
        item(key = "who") {
            Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
                SelectionContainer {
                    Column { (customer.phones + customer.emails).forEach { Text(it) } }
                }
                if (customer.phones.isEmpty() && customer.emails.isEmpty()) Quiet(stringResource(R.string.customers_no_contact))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                    if (customer.phone.isNotEmpty()) {
                        OutlinedButton(onClick = { reach.call(customer.phone) }) {
                            Icon(Icons.Filled.Call, contentDescription = null)
                            Text("  " + stringResource(R.string.jd_action_call))
                        }
                        OutlinedButton(onClick = { reach.text(customer.phone) }) {
                            Icon(Icons.Filled.Sms, contentDescription = null)
                            Text("  " + stringResource(R.string.jd_text))
                        }
                    }
                    if (onAddJob != null) {
                        OutlinedButton(onClick = { onAddJob(customer) }) {
                            Icon(Icons.Filled.Add, contentDescription = null)
                            Text("  " + stringResource(R.string.misc_customers_new_job_for_customer))
                        }
                    }
                }
                val owed = if (seesMoney) customerOwes(customer, totals) else null
                if (owed != null && owed > 0.005) {
                    Text(stringResource(R.string.customers_still_owed, Money.format(owed)), fontWeight = FontWeight.SemiBold)
                }
                Text(jobCount(customer), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = Space.sm))
            }
        }
        items(customer.jobs, key = { it.id }) { CustomerJob(it, totals, onOpenJob) }
        if (maybe.isNotEmpty()) {
            item(key = "maybe") {
                Column(Modifier.padding(top = Space.md)) {
                    Text(stringResource(R.string.customers_maybe), style = MaterialTheme.typography.titleMedium)
                    Quiet(stringResource(R.string.customers_maybe_hint))
                }
            }
            items(maybe, key = { it.id }) { CustomerJob(it, totals, onOpenJob) }
        }
    }
}

@Composable
private fun CustomerJob(job: Job, totals: Map<Long, Double>, onOpenJob: (Long) -> Unit) {
    val day = rememberDayText(DayText.DATE).format(Date(job.scheduledDate ?: job.createdAt))
    Column {
        JobRow(
            customerName = job.customerName.ifBlank { stringResource(R.string.home_untitled_job) },
            address = job.address,
            status = job.status,
            trailingText = totals[job.id]?.let(Money::short).orEmpty(),
            onClick = { onOpenJob(job.id) },
            showStatusPill = true,
            caption = if (job.cancelledAt != null) day + " · " + stringResource(R.string.customers_cancelled) else day
        )
        if (job.notes.isNotBlank()) {
            Text(
                stringResource(R.string.field_notes) + ": " + job.notes.trim(),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 6,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = Space.card, vertical = Space.xs)
            )
        }
    }
}

@Composable
private fun jobCount(c: CustomerEntry): String = stringResource(
    if (c.jobs.size == 1) R.string.misc_customers_job_count_one else R.string.misc_customers_job_count_many,
    c.jobs.size
)

@Composable
private fun Quiet(text: String) =
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

private class Reach(val call: (String) -> Unit, val text: (String) -> Unit)

/** Call and text, and a word when this phone has no app for it (a tablet). */
@Composable
private fun rememberReach(): Reach {
    val context = LocalContext.current
    val noApp = stringResource(R.string.jd_action_no_app)
    return remember(context, noApp) {
        val report = { opened: Boolean ->
            if (!opened) android.widget.Toast.makeText(context, noApp, android.widget.Toast.LENGTH_LONG).show()
        }
        Reach({ report(IntentHelpers.dial(context, it)) }, { report(IntentHelpers.openSmsDraft(context, it, "")) })
    }
}
