package com.fenceestimator.app.ui.admin

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Tab
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.cloud.AdminRepository
import com.fenceestimator.app.cloud.AdminSpecial
import com.fenceestimator.app.cloud.shownError
import com.fenceestimator.app.ui.components.EmptyState
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.typedAmount
import com.fenceestimator.app.ui.theme.Space
import kotlinx.coroutines.launch
import androidx.compose.runtime.rememberCoroutineScope

/**
 * THE PLATFORM CONSOLE, ON THE PHONE.
 *
 * The same powers as website/admin.html: every fence company, their standing
 * and billing, creating and inviting one, the releases, and what has been
 * failing. See [AdminRepository] for the complete list -- if a call is not
 * there, this screen cannot do it.
 *
 * THE SECOND FACTOR IS NOT OPTIONAL AND NOT DECORATIVE. Since
 * supabase_r7_admin_second_factor.sql the database itself refuses every admin
 * power to a session that has not done the authenticator, so what this screen
 * does with [AdminEntry] only decides whether he is ASKED nicely or discovers
 * it as a wall of empty lists. The code box below is the nicety; the gate is
 * in Postgres.
 *
 * EMPTY IS NOT THE SAME AS REFUSED. Every section reports a failed read as a
 * failure, never as "none". An admin console that shows no companies because
 * the call was refused, in the same grey text it uses for "no companies", is
 * the exact bug this project has met four times over.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AdminScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()

    var entry by remember { mutableStateOf<AdminEntry?>(null) }
    var code by remember { mutableStateOf("") }
    var stepUpError by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    // Survives turning the phone, which used to throw you back to Overview.
    var tab by rememberSaveable { mutableStateOf(0) }

    // Could not ask, which is not the answer "no".
    var entryError by remember { mutableStateOf<String?>(null) }

    /** Re-reads who this is and how far the session has got. */
    suspend fun refreshEntry() {
        val admin = AdminRepository.isPlatformAdmin()
        val aal = AdminRepository.assuranceLevel()
        // A failed admin lookup must not read as "not an admin": that would
        // hide the console from the real admin over a network blip. Hold the
        // previous answer and let the sections report their own failures.
        val why = admin.exceptionOrNull()
        if (why != null && entry == null) {
            entryError = shownError(why, "No answer from the server.")
            return
        }
        entryError = null
        val isAdmin = admin.getOrNull() ?: (entry != null && entry != AdminEntry.HIDDEN)
        entry = adminEntryFor(
            signedIn = true,
            isPlatformAdmin = isAdmin,
            aalCurrent = aal.getOrNull()?.first,
            aalNext = aal.getOrNull()?.second,
        )
    }

    LaunchedEffect(Unit) { refreshEntry() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Admin") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.Filled.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).padding(Space.md)) {
            when (entry) {
                null -> if (entryError != null) Column {
                    Text("Could not check this account: $entryError", style = MaterialTheme.typography.bodyMedium)
                    OutlinedButton(
                        onClick = { entryError = null; scope.launch { refreshEntry() } },
                        modifier = Modifier.padding(top = Space.md)
                    ) { Text("Try again") }
                } else Row(
                    Modifier.fillMaxWidth().padding(Space.lg),
                    horizontalArrangement = Arrangement.Center
                ) { CircularProgressIndicator() }

                AdminEntry.HIDDEN -> EmptyState(
                    "This account is not a FenceFlowApp platform admin."
                )

                AdminEntry.NEEDS_ENROLMENT -> EmptyState(
                    "No authenticator is enrolled on this account. Enrol one on the admin website " +
                        "first -- enrolling from a phone that is already signed in would weaken the " +
                        "second factor to whoever is holding the phone."
                )

                AdminEntry.NEEDS_CODE -> {
                    Text(
                        "Enter the code from your authenticator",
                        fontWeight = FontWeight.Bold,
                        style = MaterialTheme.typography.titleMedium
                    )
                    Text(
                        "The same one you use on the admin website. Admin powers are refused by the " +
                            "server until this session has done it.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = Space.xs, bottom = Space.md)
                    )
                    OutlinedTextField(
                        value = code,
                        onValueChange = { code = it.filter(Char::isDigit).take(6); stepUpError = null },
                        label = { Text("6-digit code") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        modifier = Modifier.fillMaxWidth()
                    )
                    stepUpError?.let {
                        Text(
                            it,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error,
                            modifier = Modifier.padding(top = Space.xs)
                        )
                    }
                    OutlinedButton(
                        enabled = code.length == 6 && !busy,
                        onClick = {
                            scope.launch {
                                busy = true
                                stepUpError = null
                                AdminRepository.verifyTotp(code)
                                    .onSuccess { code = ""; refreshEntry() }
                                    // The reason, not just "failed": a wrong
                                    // code and an expired session need
                                    // different things from him.
                                    .onFailure { stepUpError = shownError(it, "That code was not accepted.") }
                                busy = false
                            }
                        },
                        modifier = Modifier.padding(top = Space.md)
                    ) { Text(if (busy) "Checking..." else "Unlock admin") }
                }

                AdminEntry.OPEN -> {
                    // NINE TABS DO NOT FIT ON A PHONE SIDE BY SIDE, so this is
                    // a ScrollableTabRow. TabRow divides the width evenly and
                    // would shrink every label until none of them could be
                    // read -- the three added here (Mail, Audit, Bin) are the
                    // last of the console's views the phone did not have.
                    // In the order of the website's own column.
                    val tabs = listOf(
                        "Overview", "Companies", "Mail", "Errors",
                        "Drift", "Releases", "Audit", "Bin", "Sign-ins",
                    )
                    // Back goes to the Overview first, then out.
                    BackHandler(enabled = tab != 0) { tab = 0 }
                    ScrollableTabRow(selectedTabIndex = tab, edgePadding = 0.dp) {
                        tabs.forEachIndexed { i, title ->
                            Tab(selected = tab == i, onClick = { tab = i }, text = { Text(title) })
                        }
                    }
                    when (tab) {
                        0 -> OverviewTab(openTab = { tab = tabs.indexOf(it) })
                        1 -> CompaniesTab()
                        2 -> ClientMailTab()
                        3 -> ErrorsTab()
                        4 -> DriftTab()
                        5 -> ReleasesTab()
                        6 -> AuditTab()
                        7 -> BinTab()
                        else -> SignInsTab()
                    }
                }
            }
        }
    }
}

/**
 * One section's state: loading, a failure with its reason, or rows.
 *
 * A sealed shape rather than a nullable list, so "refused" cannot be rendered
 * by the same branch as "there are none".
 */
private sealed interface Load<out T> {
    data object Loading : Load<Nothing>
    data class Failed(val why: String) : Load<Nothing>
    data class Rows<T>(val rows: List<T>) : Load<T>
}

@Composable
private fun <T> Section(
    state: Load<T>,
    emptyText: String,
    onRetry: suspend () -> Unit,
    row: @Composable (T) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var retrying by remember { mutableStateOf(false) }
    when (state) {
        is Load.Loading -> Row(
            Modifier.fillMaxWidth().padding(Space.lg),
            horizontalArrangement = Arrangement.Center
        ) { CircularProgressIndicator() }

        is Load.Failed -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
            EmptyState("Could not load this: ${state.why}")
            OutlinedButton(
                enabled = !retrying,
                onClick = { scope.launch { retrying = true; onRetry(); retrying = false } },
            ) { Text(if (retrying) "Trying..." else "Try again") }
        }

        is Load.Rows -> if (state.rows.isEmpty()) EmptyState(emptyText)
        else LazyColumn(
            contentPadding = PaddingValues(vertical = Space.sm),
            verticalArrangement = Arrangement.spacedBy(Space.sm)
        ) { items(state.rows) { row(it) } }
    }
}

@Composable
private fun AdminCard(
    title: String,
    lines: List<String>,
    /** Anything the card should carry under its lines -- the company actions. */
    footer: (@androidx.compose.runtime.Composable () -> Unit)? = null,
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
    ) {
        Column(Modifier.padding(Space.md)) {
            Text(title, fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodyMedium)
            lines.filter { it.isNotBlank() }.forEach {
                Text(
                    it,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            footer?.invoke()
        }
    }
}

/**
 * What needs you, then the six numbers.
 *
 * The numbers come from the SAME one call the Companies tab makes, so the two
 * can never disagree about how many companies there are. If that read is ever
 * truncated they are a floor rather than a total; the web console says so when
 * it happens, and the phone would need the same note first. With eleven
 * companies it is not a live concern.
 *
 * The other reads only feed "Needs you", and each one that fails is said
 * there. See [adminNeeds].
 */
@Composable
private fun OverviewTab(openTab: (String) -> Unit) {
    val ownCompany = ownCompanyId()
    var state by remember { mutableStateOf<Load<AdminRepository.Company>>(Load.Loading) }
    // Null until every read has answered, so "Nothing needs you" is never on
    // screen while the questions are still being asked.
    var needs by remember { mutableStateOf<List<AdminNeed>?>(null) }
    var asked by remember { mutableStateOf(0) }
    LaunchedEffect(ownCompany, asked) {
        val companies = AdminRepository.companies()
        state = companies.fold({ Load.Rows(it) }, { Load.Failed(shownError(it, "unknown error")) })
        val rows = companies.getOrNull() ?: return@LaunchedEffect
        needs = adminNeeds(
            companies = rows,
            errors = AdminRepository.errorSummary().getOrNull(),
            drift = AdminRepository.drift().getOrNull(),
            currentVersion = AdminRepository.releases().getOrNull()
                ?.let { currentVersion(it, java.time.Instant.now()) },
            ownCompanyId = ownCompany,
            testCompanyIds = AdminRepository.testCompanyIds().getOrNull(),
            now = java.time.Instant.now(),
        )
    }
    when (val s = state) {
        is Load.Loading -> Text("Loading...", style = MaterialTheme.typography.bodyMedium)
        is Load.Failed -> Column {
            Text(
                s.why,
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodyMedium
            )
            OutlinedButton(
                onClick = { state = Load.Loading; asked++ },
                modifier = Modifier.padding(top = Space.sm)
            ) { Text("Try again") }
        }
        is Load.Rows -> {
            val all = s.rows
            // "On trial" and "paying" by the console's own tests, not a second
            // reading of them: trialing OR a trial end date still ahead, and
            // paying means Stripe is charging money TODAY -- active, not
            // suspended, not still inside a trial, and with a price on file. A
            // hand-granted open-ended account carries 'active' with no price
            // at all, and counting that as revenue is the flattering-direction
            // mistake the console exists to avoid.
            val onTrial = all.filter {
                !it.suspended && (it.subscriptionStatus == "trialing" || (it.daysLeft ?: 0) > 0)
            }
            val paying = all.filter {
                it.subscriptionStatus == "active" && !it.suspended &&
                    it.subscriptionStatus != "trialing" && (it.daysLeft ?: 0) <= 0 &&
                    (it.monthlyPrice ?: 0.0) > 0.0
            }
            val usingIt = all.count { it.health == AdminRepository.Health.ACTIVE }
            val dormant = all.count { it.health == AdminRepository.Health.DORMANT }
            val companies = { openTab("Companies") }
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = Space.sm),
                verticalArrangement = Arrangement.spacedBy(Space.sm)
            ) {
                Text("Needs you", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                val list = needs
                when {
                    list == null -> Text("Checking...", style = MaterialTheme.typography.bodyMedium)
                    list.isEmpty() ->
                        Text("Nothing needs you right now.", style = MaterialTheme.typography.bodyMedium)
                    else -> list.forEach { NeedRow(it) { openTab(it.tab) } }
                }
                Text(
                    "Totals",
                    fontWeight = FontWeight.Bold,
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.padding(top = Space.sm)
                )
                TilePair("${all.size}", "companies", "${paying.size}", "paying", companies)
                TilePair("${onTrial.size}", "on trial", "${all.count { it.suspended }}", "suspended", companies)
                TilePair("$usingIt", "used it in 30 days", "$dormant", "dormant for 30 days", companies)
            }
        }
    }
}

/** The company this phone's own login belongs to, which the admin screens
 *  never offer to suspend. Null when it is not known. */
@Composable
private fun ownCompanyId(): String? {
    val session by currentApp().session.state.collectAsState()
    return session.companyId
}

@Composable
private fun NeedRow(need: AdminNeed, onOpen: () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth().clickable(onClickLabel = "Open ${need.tab}", onClick = onOpen)
    ) {
        Column(Modifier.padding(Space.md)) {
            Text(
                need.title,
                fontWeight = FontWeight.Medium,
                style = MaterialTheme.typography.bodyLarge,
                color = if (need.urgent) MaterialTheme.colorScheme.error
                        else MaterialTheme.colorScheme.onSurface
            )
            Text(
                need.why,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun TilePair(
    figureA: String, labelA: String,
    figureB: String, labelB: String,
    onOpen: () -> Unit,
) {
    Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        Tile(figureA, labelA, Modifier.weight(1f), onOpen)
        Tile(figureB, labelB, Modifier.weight(1f), onOpen)
    }
}

@Composable
private fun Tile(figure: String, label: String, modifier: Modifier, onOpen: () -> Unit) {
    Card(modifier = modifier.clickable(onClick = onOpen)) {
        Column(Modifier.padding(Space.md)) {
            Text(figure, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
            Text(
                label,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CompaniesTab() {
    val scope = rememberCoroutineScope()
    val ownCompany = ownCompanyId()
    var find by rememberSaveable { mutableStateOf("") }
    var state by remember { mutableStateOf<Load<AdminRepository.Company>>(Load.Loading) }
    var adding by rememberSaveable { mutableStateOf(false) }
    var newName by rememberSaveable { mutableStateOf("") }
    var newEmail by rememberSaveable { mutableStateOf("") }
    // What went through, where a refusal is said in actionError.
    var done by remember { mutableStateOf<String?>(null) }
    var addError by remember { mutableStateOf<String?>(null) }
    // A Create whose answer never came and could not be looked up: its name and
    // the companies there were before it.
    var unsure by remember { mutableStateOf<Pair<String, Set<String>>?>(null) }
    var busy by remember { mutableStateOf(false) }
    // The company an action is waiting to be confirmed for, and which action.
    // Null means nothing is pending. Held here rather than inside the row so
    // the dialog survives the list reloading underneath it.
    var pending by remember { mutableStateOf<Pair<AdminRepository.Company, AdminAction>?>(null) }
    var actionError by remember { mutableStateOf<String?>(null) }
    /** The company whose plan, price, billing address and notes are open. */
    var managing by remember { mutableStateOf<AdminRepository.Company?>(null) }
    // Giving time has its own dialog because it carries a NUMBER the admin can
    // change, which an enum of fixed actions cannot. The quick buttons just
    // open it pre-filled.
    var extendFor by remember { mutableStateOf<AdminRepository.Company?>(null) }
    var extendDays by remember { mutableStateOf("14") }
    // A special: what they should PAY a month, and for how long.
    var specialFor by remember { mutableStateOf<AdminRepository.Company?>(null) }
    var specialPrice by remember { mutableStateOf("50") }
    var specialMonths by remember { mutableStateOf("1") }
    var specialError by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        state = AdminRepository.companies()
            .fold({ Load.Rows(it) }, { Load.Failed(shownError(it, "unknown error")) })
    }
    LaunchedEffect(Unit) { load() }

    if (adding) {
        Column(Modifier.fillMaxWidth().padding(bottom = Space.sm)) {
            OutlinedTextField(
                value = newName,
                onValueChange = { newName = it; addError = null },
                label = { Text("Company name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = newEmail,
                onValueChange = { newEmail = it; addError = null },
                // The console allows a company with no contact address, so
                // this does too rather than inventing a stricter rule than
                // the function enforces.
                label = { Text("Contact email (optional)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(top = Space.xs)
            )
            addError?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(top = Space.xs)
                )
            }
            Row(
                Modifier.fillMaxWidth().padding(top = Space.sm),
                horizontalArrangement = Arrangement.spacedBy(Space.sm)
            ) {
                OutlinedButton(
                    enabled = newName.isNotBlank() && !busy,
                    onClick = {
                        scope.launch {
                            busy = true
                            addError = null
                            // Asked now, not read off the screen: what is there
                            // decides whether a lost answer made it.
                            val rowsBefore = AdminRepository.companies()
                                .onFailure { addError = shownError(it, "Could not create it.") }
                                .getOrNull().orEmpty()
                            val before = if (addError != null) null else rowsBefore.map { it.id }.toSet()
                            if (before == null) { busy = false; return@launch }
                            fun foundAfterAll(made: AdminRepository.Company) {
                                unsure = null
                                newName = ""; newEmail = ""; adding = false
                                if (made.inviteAddress().isNotBlank()) pending = made to AdminAction.Invite
                                done = "${made.name} was set up, but the answer was lost on the way. " +
                                    "Do not add it again."
                            }
                            val earlier = unsure?.takeIf { it.first == newName.trim() }
                                ?.let { AdminRepository.madeAnyway(it.second, rowsBefore, newName) }
                            if (earlier != null) {
                                foundAfterAll(earlier); load(); busy = false
                                return@launch
                            }
                            unsure = null
                            AdminRepository.createCompany(newName.trim(), newEmail.trim())
                                .onSuccess { made ->
                                    val name = newName.trim()
                                    val mailed = newEmail.isNotBlank()
                                    newName = ""; newEmail = ""; adding = false; load()
                                    val row = (state as? Load.Rows)?.rows?.find { it.id == made.companyId }
                                    // Asked before it goes out, like every other mail to a client.
                                    if (mailed && row != null) pending = row to AdminAction.Invite
                                    done = "$name is set up. Its owner can also join with the code " +
                                        "${made.setupCode}."
                                }
                                .onFailure { problem ->
                                    val after = AdminRepository.companies().getOrNull()
                                    val made = after?.let { AdminRepository.madeAnyway(before, it, newName) }
                                    if (made != null) {
                                        foundAfterAll(made); load()
                                    } else {
                                        if (after == null) unsure = newName.trim() to before
                                        addError = shownError(problem, "Could not create it.")
                                    }
                                }
                            busy = false
                        }
                    },
                    modifier = Modifier.weight(1f)
                ) { Text(if (busy) "Creating..." else "Create") }
                OutlinedButton(
                    enabled = !busy,
                    onClick = { adding = false; addError = null },
                    modifier = Modifier.weight(1f)
                ) { Text("Cancel") }
            }
        }
    } else {
        OutlinedButton(
            onClick = { adding = true },
            modifier = Modifier.fillMaxWidth().padding(bottom = Space.sm)
        ) { Text("Add a company") }
    }

    actionError?.let { why ->
        Text(
            why,
            color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.fillMaxWidth().padding(bottom = Space.sm)
        )
    }

    done?.let { said ->
        Text(
            said,
            style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.fillMaxWidth().padding(bottom = Space.sm)
        )
    }

    // Only once there is enough to look through.
    val everyone = state
    if (everyone is Load.Rows && everyone.rows.size > 5) {
        OutlinedTextField(
            value = find,
            onValueChange = { find = it },
            label = { Text("Find a company") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(bottom = Space.sm)
        )
    }
    val shown: Load<AdminRepository.Company> = if (everyone is Load.Rows && find.isNotBlank()) {
        Load.Rows(everyone.rows.filter { c ->
            listOfNotNull(c.name, c.email, c.billingEmail, c.subscriptionStatus, c.subscriptionPlan)
                .any { it.contains(find.trim(), ignoreCase = true) }
        })
    } else everyone

    Section(shown, if (find.isBlank()) "No companies." else "No company matches that.", { load() }) { c ->
        AdminCard(
            title = c.name.ifBlank { "(unnamed)" } +
                (if (c.id == ownCompany) "  (your company)" else ""),
            lines = listOf(
                c.email,
                // The server's own verdict, not re-derived here: the office
                // opens for them or it does not, and only one place decides.
                (if (c.allowed) "Allowed" else "Blocked") +
                    (c.subscriptionStatus?.let { " - $it" } ?: "") +
                    (c.daysLeft?.let { " - $it days left" } ?: "") +
                    (if (c.suspended) " - suspended" else ""),
                "${c.people} people, ${c.jobs} jobs",
                // EVER above; the last thirty days here. The counts are
                // printed beside the verdict so the rule can be checked
                // rather than believed -- the same thing the web console
                // does under its pill.
                when (c.health) {
                    AdminRepository.Health.ACTIVE ->
                        "Using it - ${c.activePeople30d} seen, ${c.jobs30d} jobs, ${c.quotes30d} quotes in 30 days"
                    AdminRepository.Health.QUIET ->
                        "Quiet - ${c.activePeople30d} seen in 30 days, nothing built"
                    AdminRepository.Health.DORMANT -> "Dormant - nobody opened it in 30 days"
                    AdminRepository.Health.NOT_STARTED ->
                        if (c.invitedAt == null) "Not invited yet" else "Invited, never signed in"
                },
                c.lastActive?.let { "Last active " + dayHere(it) } ?: "Never active",
                c.adminNotes,
            )
        ) {
            // EVERY ONE OF THESE ASKS FIRST. They change whether somebody
            // else's business can open tomorrow morning, from a phone, with a
            // thumb -- the console asks before each of them and so does this.
            //
            // ONE BUTTON BESIDE MANAGE, the one this company is waiting for,
            // the way the website's rows are. There were five in a Row that
            // cannot wrap, so on a phone the last was squeezed to nothing, and
            // the last was Suspend or Reinstate.
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(Space.sm),
                modifier = Modifier.padding(top = Space.sm)
            ) {
                if (c.suspended) {
                    OutlinedButton(
                        enabled = !busy,
                        onClick = { actionError = null; pending = c to AdminAction.Reinstate },
                    ) { Text("Reinstate") }
                } else if (c.joinedAt == null && c.inviteAddress().isNotBlank()) {
                    OutlinedButton(
                        enabled = !busy,
                        onClick = { actionError = null; done = null; pending = c to AdminAction.Invite },
                    ) { Text(if (c.invitedAt == null) "Invite" else "Invite again") }
                } else if (c.joinedAt != null && c.canExtendTrial() && (c.subscriptionStatus == "trialing" || !c.allowed)) {
                    // Any number of days: the dialog asks, and says the date.
                    OutlinedButton(
                        enabled = !busy,
                        onClick = { actionError = null; extendDays = "14"; extendFor = c },
                    ) { Text("Give time\u2026") }
                }
                OutlinedButton(
                    enabled = !busy,
                    onClick = { actionError = null; managing = c },
                ) { Text("Manage") }
            }
        }
    }

    managing?.let { c ->
        var plan by remember(c.id) { mutableStateOf(c.subscriptionPlan ?: "") }
        var price by remember(c.id) { mutableStateOf(c.monthlyPrice?.let { "%.2f".format(it) } ?: "") }
        var billing by remember(c.id) { mutableStateOf("") }
        var notes by remember(c.id) { mutableStateOf(c.adminNotes) }
        var saving by remember(c.id) { mutableStateOf(false) }
        var saveError by remember(c.id) { mutableStateOf<String?>(null) }
        // Blank leaves the price alone. Anything else has to be a number:
        // "$199" used to be dropped without a word while Save looked fine.
        val priceOk = price.isBlank() || typedAmount(price) != null
        val typed = billing.isNotBlank() || notes != c.adminNotes || plan != (c.subscriptionPlan ?: "") ||
            price != (c.monthlyPrice?.let { "%.2f".format(it) } ?: "")
        // HISTORY, read on demand. Keyed on c.id so opening a second company
        // never shows the first one's rows while its own are in flight.
        var showHistory by remember(c.id) { mutableStateOf(false) }
        var history by remember(c.id) { mutableStateOf<List<AdminRepository.AuditEntry>>(emptyList()) }
        var historyBusy by remember(c.id) { mutableStateOf(false) }
        var historyMore by remember(c.id) { mutableStateOf(false) }
        var historyError by remember(c.id) { mutableStateOf<String?>(null) }
        val loadHistory: () -> Unit = {
            if (!historyBusy) {
                historyBusy = true
                historyError = null
                scope.launch {
                    AdminRepository.companyHistory(c.id, offset = history.size.toLong())
                        .onSuccess { page ->
                            history = AdminRepository.withOlder(history, page)
                            // A full page means there is probably another; a
                            // short one is the end. The same test every paged
                            // read in this project makes.
                            historyMore = page.size.toLong() == AdminRepository.HISTORY_PAGE
                        }
                        .onFailure { historyError = shownError(it, "Could not read the history.") }
                    historyBusy = false
                }
            }
        }
        AlertDialog(
            // A stray touch outside must not drop what was typed. Cancel does.
            onDismissRequest = { if (!saving && !typed) managing = null },
            title = { Text(c.name.ifBlank { "(unnamed)" }) },
            text = {
                // Scrolls: a history runs to dozens of rows, and without this
                // everything past the bottom of the dialog could not be seen.
                Column(
                    Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(Space.sm)
                ) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                        if (c.canExtendTrial()) OutlinedButton(
                            enabled = !saving && !typed,
                            onClick = { actionError = null; extendDays = "14"; managing = null; extendFor = c },
                        ) { Text("Give time\u2026") }
                        if (c.joinedAt == null && c.inviteAddress().isNotBlank()) OutlinedButton(
                            enabled = !saving && !typed,
                            onClick = { actionError = null; done = null; managing = null; pending = c to AdminAction.Invite },
                        ) { Text(if (c.invitedAt == null) "Invite" else "Invite again") }
                        if (c.suspended) {
                            OutlinedButton(
                                enabled = !saving && !typed,
                                onClick = { actionError = null; managing = null; pending = c to AdminAction.Reinstate },
                            ) { Text("Reinstate") }
                        } else if (c.id != ownCompany) {
                            // Never offered on your own company: it takes your
                            // own office offline, and that has been done by
                            // accident. The server refuses it as well.
                            OutlinedButton(
                                enabled = !saving && !typed,
                                onClick = { actionError = null; managing = null; pending = c to AdminAction.Suspend },
                            ) { Text("Suspend", color = MaterialTheme.colorScheme.error) }
                        }
                        OutlinedButton(
                            enabled = !saving && !typed,
                            onClick = {
                                actionError = null; done = null; managing = null
                                specialPrice = "50"; specialMonths = "1"; specialError = null
                                specialFor = c
                            },
                        ) { Text("Special…") }
                        // Never your own, as Suspend: the server refuses it too,
                        // and removing it would lock you out of the console that
                        // is the only way back.
                        if (c.id != ownCompany) OutlinedButton(
                            enabled = !saving && !typed,
                            onClick = { actionError = null; done = null; managing = null; pending = c to AdminAction.Remove },
                        ) { Text("Remove", color = MaterialTheme.colorScheme.error) }
                    }
                    if (typed) {
                        Text("Save or cancel your changes first.", style = MaterialTheme.typography.bodySmall)
                    }
                    Text("Plan", style = MaterialTheme.typography.labelLarge)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                        for (p in listOf("solo", "crew", "pro")) {
                            OutlinedButton(
                                enabled = !saving && plan != p,
                                onClick = { plan = p }
                            ) { Text(if (plan == p) p.uppercase() else p) }
                        }
                    }
                    OutlinedTextField(
                        value = price, onValueChange = { price = it },
                        label = { Text("Monthly price") }, singleLine = true, enabled = !saving,
                        isError = !priceOk,
                        supportingText = if (priceOk && price.isBlank() && c.monthlyPrice != null) ({ Text("Blank leaves the price as it is.") }) else if (priceOk) null else ({ Text(androidx.compose.ui.res.stringResource(com.fenceestimator.app.R.string.num_amount_refused)) }),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier.fillMaxWidth()
                    )
                    // Said where the box is, not in a comment nobody reads:
                    // Stripe decides what they are charged and overwrites this
                    // on its next event.
                    Text(
                        "Stripe sets what they actually pay. This is a note, and the next " +
                            "subscription event overwrites it. To take money off a bill, use a special.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    OutlinedTextField(
                        value = billing, onValueChange = { billing = it },
                        // Blank leaves it: the column is NOT NULL, so an empty
                        // string saves perfectly while wiping where invoices go.
                        label = { Text("Billing email (blank leaves it: " + (c.billingEmail ?: "none") + ")") },
                        singleLine = true, enabled = !saving, modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = notes, onValueChange = { notes = it },
                        label = { Text("Notes") }, enabled = !saving, minLines = 2,
                        modifier = Modifier.fillMaxWidth()
                    )

                    saveError?.let {
                        Text(
                            it,
                            color = MaterialTheme.colorScheme.error,
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }

                    // ---- THIS COMPANY'S HISTORY --------------------------
                    //
                    // "I also want to be able to click on the company on the
                    // app and the website and to see all the details about
                    // the company along with its histories."
                    //
                    // Shut until asked for: this dialog is opened to change
                    // something far more often than to read what happened,
                    // and the rows are a table read.
                    TextButton(onClick = {
                        showHistory = !showHistory
                        if (showHistory && history.isEmpty() && historyError == null) loadHistory()
                    }) {
                        Text(if (showHistory) "Hide history" else "History and details")
                    }
                    if (showHistory) {
                        // WHAT THE LIST ALREADY KNOWS. No extra read: these come
                        // off the Company row admin_companies returned.
                        val dates = buildList {
                            c.joinedAt?.let { add("Joined " + dayHere(it)) }
                            c.trialEndsAt?.let { add("Trial ends " + dayHere(it)) }
                            c.lastActive?.let { add("Last active " + dayHere(it)) }
                            c.daysLeft?.let { add("$it days left") }
                            add("${c.people} people, ${c.jobs} jobs")
                            add("Last 30 days: ${c.activePeople30d} active, ${c.jobs30d} jobs, ${c.quotes30d} quotes")
                            if (c.billingEmail?.isNotBlank() == true) add("Billing " + c.billingEmail)
                        }
                        for (line in dates) {
                            Text(
                                line,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }

                        historyError?.let { problem ->
                            Text(
                                problem,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.error
                            )
                        }
                        if (history.isEmpty() && !historyBusy && historyError == null) {
                            Text(
                                "Nothing has been written down against this company yet.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        for (h in history) {
                            Column(Modifier.padding(top = Space.xs)) {
                                Text(
                                    (h.at?.let { dayHere(it) } ?: "") + "  " +
                                        h.action.lowercase() + " " + h.tableName,
                                    style = MaterialTheme.typography.bodySmall
                                )
                                Text(
                                    // The field and what it became. Both are
                                    // stored text, shown as they are.
                                    (h.field ?: "") +
                                        (if (h.field != null) ": " else "") +
                                        (h.oldValue ?: "-") + " -> " + (h.newValue ?: "-") +
                                        (h.actorEmail.takeIf { it.isNotBlank() }?.let { "  (" + it + ")" } ?: ""),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                        if (historyBusy) {
                            Text(
                                "Reading...",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        } else if (historyMore) {
                            TextButton(onClick = loadHistory) { Text("Show more") }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !saving && priceOk,
                    onClick = {
                        saving = true
                        saveError = null
                        scope.launch {
                            AdminRepository.updateCompany(
                                companyId = c.id,
                                plan = plan.takeIf { it.isNotBlank() && it != c.subscriptionPlan },
                                // A BLANK PRICE IS NOT A PRICE OF ZERO. num("")
                                // is 0, and a blank box writing a real zero over
                                // a real figure is the bug the office's own save
                                // was fixed for.
                                monthlyPrice = price.takeIf { it.isNotBlank() }?.let { typedAmount(it) }
                                    ?.takeIf { it != c.monthlyPrice },
                                billingEmail = billing.trim().takeIf { it.isNotEmpty() },
                                // Notes go as typed, blank included: the box is
                                // pre-filled with what is stored, so deleting
                                // the text is the only way to clear a note and
                                // there is no ambiguity about what blank means.
                                // Left alone, they are not sent: the office may have
                                // written some since this opened.
                                adminNotes = notes.takeIf { it != c.adminNotes },
                            )
                                .onSuccess { managing = null; load() }
                                // Stays open with what was typed still in it.
                                // It used to close and leave the reason behind
                                // on the list, with the typing gone.
                                .onFailure { saveError = shownError(it, "That did not go through.") }
                            saving = false
                        }
                    }
                ) { Text(if (saving) "Saving..." else "Save") }
            },
            dismissButton = {
                TextButton(enabled = !saving, onClick = { managing = null }) { Text("Cancel") }
            }
        )
    }

    extendFor?.let { company ->
        val days = extendDays.toIntOrNull()
        val valid = days != null && days in 1..3650
        // Computed once per recomposition from a single `now`, so the sentence
        // and the date cannot disagree by a tick.
        val outcome = if (valid) {
            TrialExtension.outcome(
                currentEnd = TrialExtension.parse(company.trialEndsAt),
                days = days!!,
                now = java.time.Instant.now()
            )
        } else null
        AlertDialog(
            onDismissRequest = { if (!busy) extendFor = null },
            title = { Text("Give ${company.name.ifBlank { "this company" }} more time?") },
            text = {
                Column {
                    OutlinedTextField(
                        value = extendDays,
                        onValueChange = { typed -> extendDays = typed.filter { it.isDigit() }.take(4) },
                        label = { Text("Days") },
                        singleLine = true,
                        enabled = !busy,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number)
                    )
                    Spacer(Modifier.height(10.dp))
                    // THE DATE, not a sentence to reason from. This is the fix:
                    // "counted from today" was wrong whenever the trial was
                    // still running, which is most of the times this button is
                    // pressed.
                    Text(
                        when {
                            outcome == null -> "Enter a number of days, from 1 to 3650."
                            outcome.addedToRunningTrial ->
                                "Their trial has not run out yet, so this is ADDED to the time they " +
                                    "already have. Their office stays open until " +
                                    TrialExtension.formatDate(outcome.newEnd) + "."
                            else ->
                                "Their trial has run out, so this starts from today. Their office " +
                                    "opens again until " + TrialExtension.formatDate(outcome.newEnd) + "."
                        },
                        style = MaterialTheme.typography.bodyMedium
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        "A suspension would be lifted too.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !busy && valid,
                    onClick = {
                        busy = true
                        scope.launch {
                            val result = AdminRepository.extendTrial(company.id, days!!)
                            // Same shape as the suspend/reinstate dialog below:
                            // the server decides and the list is re-read rather
                            // than patched, so what is on screen afterwards is
                            // what admin_companies actually says.
                            result.onFailure { actionError = shownError(it, "That did not go through.") }
                            load()
                            busy = false
                            extendFor = null
                        }
                    }
                ) { Text(if (busy) "Working\u2026" else "Give the time") }
            },
            dismissButton = {
                TextButton(enabled = !busy, onClick = { extendFor = null }) { Text("Cancel") }
            }
        )
    }

    specialFor?.let { company ->
        val name = company.name.ifBlank { "this company" }
        val typedNow = AdminSpecial.typed(specialPrice, specialMonths)
        AlertDialog(
            onDismissRequest = { if (!busy) specialFor = null },
            title = { Text("A special for $name") },
            text = {
                Column(
                    Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(Space.sm)
                ) {
                    Text(
                        "What should they pay a month, and for how long? Stripe takes the difference " +
                            "off their bill and puts them back on the normal price by itself when the " +
                            "months are up. Nothing is typed over their real price; Stripe owns that.",
                        style = MaterialTheme.typography.bodyMedium
                    )
                    OutlinedTextField(
                        value = specialPrice,
                        onValueChange = { specialPrice = it; specialError = null },
                        label = { Text("They pay, per month ($)") },
                        singleLine = true,
                        enabled = !busy,
                        isError = typedNow == AdminSpecial.Typed.BadPrice,
                        supportingText = if (typedNow == AdminSpecial.Typed.BadPrice) ({ Text("That is not an amount.") }) else null,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = specialMonths,
                        onValueChange = { t -> specialMonths = t.filter { it.isDigit() }.take(2); specialError = null },
                        label = { Text("For how many months") },
                        singleLine = true,
                        enabled = !busy,
                        isError = typedNow == AdminSpecial.Typed.BadMonths,
                        supportingText = if (typedNow == AdminSpecial.Typed.BadMonths) ({
                            Text("From ${AdminSpecial.MONTHS.first} to ${AdminSpecial.MONTHS.last} months.")
                        }) else null,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.fillMaxWidth()
                    )
                    specialError?.let {
                        Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !busy && typedNow is AdminSpecial.Typed.Ok,
                    onClick = {
                        val ask = (typedNow as? AdminSpecial.Typed.Ok)?.ask ?: return@TextButton
                        busy = true
                        specialError = null
                        scope.launch {
                            AdminRepository.applySpecial(company.id, ask)
                                .onSuccess { outcome ->
                                    when (outcome) {
                                        is AdminSpecial.Outcome.Applied -> {
                                            done = AdminSpecial.doneLine(company.name, outcome)
                                            specialFor = null
                                            load()
                                        }
                                        // Stays open with what was typed: the
                                        // function's sentence says what to change.
                                        is AdminSpecial.Outcome.Refused ->
                                            specialError = outcome.said ?: "The special did not go through."
                                    }
                                }
                                .onFailure { specialError = shownError(it, "The special did not go through.") }
                            busy = false
                        }
                    }
                ) { Text(if (busy) "Working…" else "Apply the special") }
            },
            dismissButton = {
                TextButton(enabled = !busy, onClick = { specialFor = null }) { Text("Cancel") }
            }
        )
    }

    pending?.let { p: Pair<AdminRepository.Company, AdminAction> ->
        val company = p.first
        val action = p.second
        AlertDialog(
            onDismissRequest = { if (!busy) pending = null },
            title = { Text(action.title(company)) },
            text = { Text(action.body(company)) },
            confirmButton = {
                TextButton(
                    enabled = !busy,
                    onClick = {
                        busy = true
                        scope.launch {
                            val result = when (action) {
                                AdminAction.Suspend ->
                                    // hold = false: a plain suspension is a
                                    // billing matter and the office keeps
                                    // offering them a plan. A HOLD says paying
                                    // will not help, and that is a decision
                                    // worth making at a keyboard with the
                                    // reason typed out, not on a phone.
                                    AdminRepository.suspendCompany(company.id, null, hold = false)
                                AdminAction.Reinstate ->
                                    AdminRepository.unsuspendCompany(company.id)
                                AdminAction.Invite ->
                                    AdminRepository.inviteCompany(company.id, company.inviteAddress(), company.name)
                                        .onSuccess { done = "Invitation sent to ${company.inviteAddress()}." }
                                AdminAction.Remove ->
                                    AdminRepository.removeCompany(company.id)
                                        .onSuccess {
                                            done = "${company.name.ifBlank { "The company" }} is in the recycle bin. " +
                                                "Restore it from Bin to bring everything back."
                                        }
                            }
                            // The server decides; the list is re-read rather
                            // than patched in place, so what is on screen is
                            // what admin_companies actually says afterwards.
                            result.onFailure { actionError = shownError(it, "That did not go through.") }
                            load()
                            busy = false
                            pending = null
                        }
                    }
                ) { Text(action.confirmLabel) }
            },
            dismissButton = {
                TextButton(enabled = !busy, onClick = { pending = null }) { Text("Cancel") }
            },
        )
    }
}

/**
 * Which service carries FenceFlowApp mail, and the switch for it.
 *
 * Here rather than in Settings because it is a PLATFORM decision: one row,
 * every company at once. A company that has connected its own mailbox is
 * unaffected -- this only decides what "FenceFlowApp mail" means for everyone
 * who has not.
 *
 * It asks before it flips, and names the consequence rather than the setting:
 * what somebody needs to know is that the next quote goes out through a
 * different service, not that a column changed.
 */
@Composable
private fun MailSenderRow() {
    val scope = rememberCoroutineScope()
    var current by remember { mutableStateOf<String?>(null) }
    var asking by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        AdminRepository.mailSender()
            .onSuccess { current = it }
            .onFailure { error = shownError(it, "Could not read the mail sender.") }
    }
    LaunchedEffect(Unit) { load() }

    Card(
        modifier = Modifier.fillMaxWidth().padding(bottom = Space.sm),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
    ) {
        Column(Modifier.padding(Space.md)) {
            Text("FenceFlowApp mail goes through", fontWeight = FontWeight.Medium,
                style = MaterialTheme.typography.bodyMedium)
            Text(
                "Every company that has not connected its own mailbox. " +
                    "A company's own inbox is unaffected.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            error?.let {
                Text(it, color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall)
            }
            Row(
                horizontalArrangement = Arrangement.spacedBy(Space.sm),
                modifier = Modifier.padding(top = Space.sm)
            ) {
                for (p in listOf("resend", "brevo")) {
                    val selected = current == p
                    OutlinedButton(
                        enabled = !busy && current != null && !selected,
                        onClick = { error = null; asking = p },
                    ) {
                        Text(if (selected) "${p.replaceFirstChar { it.uppercase() }} (in use)"
                             else p.replaceFirstChar { it.uppercase() })
                    }
                }
            }
        }
    }

    asking?.let { want ->
        AlertDialog(
            onDismissRequest = { if (!busy) asking = null },
            title = { Text("Send through ${want.replaceFirstChar { it.uppercase() }}?") },
            text = {
                Text(
                    if (want == "brevo")
                        "Every company's next quote, follow-up and reply goes out through Brevo. " +
                            "It needs BREVO_API_KEY set on the server and the sending address " +
                            "verified in Brevo -- without those, sending stops with " +
                            "\"not set up on the server\" until you switch back."
                    else
                        "Every company's mail goes back through Resend, which is what it used before."
                )
            },
            confirmButton = {
                TextButton(
                    enabled = !busy,
                    onClick = {
                        busy = true
                        scope.launch {
                            AdminRepository.setMailSender(want)
                                .onFailure { error = shownError(it, "That did not go through.") }
                            // Re-read rather than assume: the server decides,
                            // and a refusal must not leave the screen showing
                            // a switch that never happened.
                            load()
                            busy = false
                            asking = null
                        }
                    }
                ) { Text("Switch") }
            },
            dismissButton = {
                TextButton(enabled = !busy, onClick = { asking = null }) { Text("Cancel") }
            },
        )
    }
}

/** What the company buttons can do, with the words each one asks in. */
private enum class AdminAction(val confirmLabel: String) {
    // ExtendOneDay and ExtendTwoWeeks lived here until 19 Nov 2026. They are
    // gone rather than kept beside the new dialog: two ways to extend a trial
    // is two wordings to keep true, and the pair of them were the ones telling
    // people the days were "counted from today" when the server adds them to a
    // running trial. The quick buttons remain; they open the new dialog
    // pre-filled.
    Suspend("Suspend"),
    Reinstate("Reinstate"),
    Invite("Send it"),
    Remove("Remove");

    fun title(c: AdminRepository.Company): String {
        val name = c.name.ifBlank { "this company" }
        return when (this) {
            Suspend -> "Suspend $name?"
            Reinstate -> "Reinstate $name?"
            Invite -> "Invite $name?"
            Remove -> "Remove $name?"
        }
    }

    fun body(c: AdminRepository.Company): String = when (this) {
        Suspend ->
            "Everyone at ${c.name.ifBlank { "this company" }} is locked out of the office and the " +
                "app until this is lifted. Nothing is deleted. They are still offered a plan, " +
                "so paying would let them back in."
        Invite ->
            "An email with a link to set up their account goes to ${c.inviteAddress()}." +
                (if (c.invitedAt == null) "" else " They have been invited before.")
        Reinstate ->
            "The suspension is lifted. Their plan and billing are left exactly as they are, " +
                "so if the trial has also run out they will still need more time or a plan."
        // The console's confirmRemoveBody, word for word.
        Remove ->
            "Their office stops opening and they disappear from this list. Nothing of theirs is " +
                "deleted — every job, payment, drawing and email stays exactly where it is, and " +
                "you can bring the whole company back from the recycle bin."
    }
}

@Composable
private fun ReleasesTab() {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<Load<AdminRepository.Release>>(Load.Loading) }
    var busy by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf<AdminRepository.Release?>(null) }
    var why by remember { mutableStateOf<String?>(null) }
    suspend fun load() {
        state = AdminRepository.releases()
            .fold({ Load.Rows(it) }, { Load.Failed(shownError(it, "unknown error")) })
    }
    LaunchedEffect(Unit) { load() }
    why?.let {
        Text(
            it,
            color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.fillMaxWidth().padding(bottom = Space.sm)
        )
    }
    Section(state, "No releases.", { load() }) { r ->
        AdminCard(
            title = "${r.versionName} (${r.versionCode})",
            lines = listOf(
                r.notes,
                r.audience + (if (r.isMandatory) " - mandatory" else ""),
                if (r.downloadUrl.isNullOrBlank()) "NO DOWNLOAD URL" else "",
            )
        ) {
            // Only for a release that is NOT already everyone's. A limited
            // rollout that is never promoted is a stuck rollout: the audience
            // named keeps getting it and nobody else moves at all. This is the
            // control that unsticks it, and the moment you want it is rarely
            // one where you are sitting at a desk.
            if (!r.audience.equals("everyone", ignoreCase = true) && r.id.isNotBlank()) {
                OutlinedButton(
                    enabled = !busy,
                    onClick = { why = null; asking = r },
                    modifier = Modifier.padding(top = Space.sm)
                ) { Text("Give it to everyone") }
            }
        }
    }

    asking?.let { rel ->
        AlertDialog(
            onDismissRequest = { if (!busy) asking = null },
            title = { Text("Give ${rel.versionName} to every company?") },
            text = {
                Text(
                    "Every phone on every company will be offered this build the next time the app " +
                        "is opened" + (if (rel.isMandatory) ", with no way to put it off." else ".") +
                        " It cannot be taken back from a phone that has already installed it."
                )
            },
            confirmButton = {
                TextButton(
                    enabled = !busy,
                    onClick = {
                        busy = true
                        scope.launch {
                            AdminRepository.promoteRelease(rel.id)
                                .onFailure { why = shownError(it, "That did not go through.") }
                            busy = false
                            asking = null
                            load()
                        }
                    }
                ) { Text(if (busy) "Working..." else "Give it to everyone") }
            },
            dismissButton = {
                TextButton(enabled = !busy, onClick = { asking = null }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun ErrorsTab() {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<Load<AdminRepository.ErrorGroup>>(Load.Loading) }
    var currentOnly by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var why by remember { mutableStateOf<String?>(null) }
    // What "the current build" means: the newest release on record, not this
    // handset's own version. An admin looking at crashes is asking about the
    // fleet, and the phone in his hand may not be on the newest build itself.
    var newestVersion by remember { mutableStateOf<String?>(null) }
    suspend fun load() {
        state = AdminRepository.errorSummary()
            .fold({ Load.Rows(it) }, { Load.Failed(shownError(it, "unknown error")) })
        newestVersion = AdminRepository.releases().getOrNull()
                ?.let { currentVersion(it, java.time.Instant.now()) }
    }
    LaunchedEffect(Unit) { load() }

    Row(
        Modifier.fillMaxWidth().padding(bottom = Space.sm),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Checkbox(checked = currentOnly, onCheckedChange = { currentOnly = it })
        Text(
            newestVersion?.let { "Only still happening on $it" } ?: "Only on the current build",
            style = MaterialTheme.typography.bodyMedium
        )
    }

    why?.let {
        Text(
            it,
            color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.padding(bottom = Space.sm)
        )
    }

    val shown = when (val st = state) {
        is Load.Rows -> Load.Rows(
            st.rows.filter { e ->
                // AN OFFICE ERROR IS NEVER HIDDEN BY THIS FILTER. It carries
                // the word "office" where a version belongs, so a build
                // comparison can never be satisfied by it -- and with the box
                // ticked, which is how somebody hunting a live problem reads
                // this screen, every office failure disappeared. The web
                // console had exactly this bug until it was fixed this
                // morning; the rule is written here rather than rediscovered.
                !currentOnly || e.isOffice || newestVersion == null || atLeast(e.latestVersion, newestVersion.orEmpty())
            }
        )
        else -> state
    }

    val hidden = ((state as? Load.Rows)?.rows?.size ?: 0) - ((shown as? Load.Rows)?.rows?.size ?: 0)
    Section(
        shown,
        if (hidden > 0) "Nothing on the current version. $hidden on older ones; untick the box to see them."
        else "Nothing has failed in the last 14 days.",
        { load() }
    ) { e ->
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
        ) {
            Column(Modifier.padding(Space.md)) {
                Text(e.message, fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodyMedium)
                Text(
                    "${e.whereAt} - ${e.occurrences} times" +
                        (if (e.devices > 0) " on ${e.devices} phones" else "") +
                        (e.lastSeen?.let { ", last " + dayHere(it) } ?: ""),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                // WHICH BUILD, or that it is not a build at all. Printing
                // "office" as though it were a version number is what made an
                // office failure read as a phone crash on a build nobody can
                // find.
                Text(
                    when {
                        e.isOffice -> "Office website"
                        e.latestVersion.isNullOrBlank() -> "No version recorded"
                        else -> "Newest on ${e.latestVersion}"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    fontWeight = FontWeight.Medium,
                    color = if (e.isOffice) MaterialTheme.colorScheme.primary
                            else MaterialTheme.colorScheme.onSurfaceVariant
                )
                // A button, not the whole card: scrolling with a thumb marked
                // problems as handled, and there is no way to unmark one.
                if (e.anyUnseen) {
                    OutlinedButton(
                        enabled = !busy,
                        onClick = {
                            scope.launch {
                                busy = true
                                why = null
                                AdminRepository.markErrorsSeen(e.message, e.whereAt)
                                    .onFailure { why = shownError(it, "That did not go through.") }
                                load()
                                busy = false
                            }
                        },
                        modifier = Modifier.padding(top = Space.sm)
                    ) { Text("Mark seen") }
                }
            }
        }
    }
}

/**
 * Jobs where the two pricing engines disagreed about a total.
 *
 * The figure that matters is the GAP, so it leads. Both totals are shown
 * under it because which way round it went decides who was undercharged, and
 * the engine versions because a disagreement between two different versions
 * is a different thing from one between two copies of the same version.
 */
@Composable
private fun DriftTab() {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<Load<AdminRepository.Drift>>(Load.Loading) }
    var busy by remember { mutableStateOf(false) }
    var why by remember { mutableStateOf<String?>(null) }
    suspend fun load() {
        state = AdminRepository.drift()
            .fold({ Load.Rows(it) }, { Load.Failed(shownError(it, "unknown error")) })
    }
    LaunchedEffect(Unit) { load() }
    why?.let {
        Text(
            it,
            color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.padding(bottom = Space.sm)
        )
    }
    Section(state, "The two engines have not disagreed about a total.", { load() }) { d ->
        AdminCard(
            title = "$" + String.format("%,.2f", d.gap) + " apart",
            lines = listOf(
                "Office $" + String.format("%,.2f", d.officeTotal) +
                    "   Phone $" + String.format("%,.2f", d.phoneTotal),
                "Engines " + d.officeEngine + " / " + d.phoneEngine,
                d.notedAt?.let { "Noted " + dayHere(it) } ?: "",
                if (d.seenAt == null) "Not looked at yet" else "Seen",
                "Job " + d.jobSyncId.take(8),
            ),
            footer = if (d.seenAt != null) null else ({
                OutlinedButton(
                    enabled = !busy,
                    onClick = {
                        scope.launch {
                            busy = true
                            why = null
                            AdminRepository.markDriftSeen(d.id)
                                .onFailure { why = shownError(it, "That did not go through.") }
                            load()
                            busy = false
                        }
                    },
                    modifier = Modifier.padding(top = Space.sm)
                ) { Text("Mark seen") }
            })
        )
    }
}

/**
 * THE GLOBAL AUDIT LOG -- who changed what, across every company.
 *
 * The console has had this since September and the phone had every other
 * admin view without it, which left the one question you ask away from a desk
 * ("who changed that, and when") answerable only at a desk.
 *
 * PAGED, with a button rather than on scroll. audit_log carries a row PER
 * FIELD changed, so a handful of edits is a screenful; a reader who wants the
 * whole history is asking a different question from one who wants to know
 * what happened in the last minute, and the button is where the two part.
 */
@Composable
private fun AuditTab() {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<Load<AdminRepository.AuditEntry>>(Load.Loading) }
    var rows by remember { mutableStateOf<List<AdminRepository.AuditEntry>>(emptyList()) }
    var reachedEnd by remember { mutableStateOf(false) }
    var moreError by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val page = 50

    suspend fun load(more: Boolean) {
        val offset = if (more) rows.size else 0
        moreError = null
        AdminRepository.auditLog(limit = page, offset = offset)
            .onSuccess { got ->
                rows = if (more) AdminRepository.withOlder(rows, got) else got
                // FEWER THAN A FULL PAGE MEANS THE END. Asked this way rather
                // than by counting the table: a count is another round trip
                // and would be stale by the time it arrived.
                reachedEnd = got.size < page
                state = Load.Rows(rows)
            }
            .onFailure {
                // What is already on screen stays there.
                if (more) moreError = shownError(it, "Could not read more.")
                else state = Load.Failed(shownError(it, "unknown error"))
            }
    }

    LaunchedEffect(Unit) { load(false) }

    Column {
        Box(Modifier.weight(1f, fill = false)) {
            Section(state, "Nothing has been changed yet.", { load(false) }) { e ->
                AdminCard(
                    // The label the log writes for itself where there is one:
                    // "Job: Smith" says more than "jobs".
                    title = e.label?.takeIf { it.isNotBlank() } ?: e.tableName,
                    lines = listOf(
                        listOfNotNull(
                            e.field?.takeIf { it.isNotBlank() },
                            e.action.takeIf { it.isNotBlank() },
                        ).joinToString(" - "),
                        // Old and new side by side: an audit line that says
                        // only the new value cannot answer "what was it
                        // before", which is the whole reason to read one.
                        if (e.oldValue != null || e.newValue != null) {
                            (e.oldValue?.takeIf { it.isNotBlank() } ?: "(blank)") +
                                "  ->  " + (e.newValue?.takeIf { it.isNotBlank() } ?: "(blank)")
                        } else "",
                        listOfNotNull(
                            // actorEmail is a non-null String on this model --
                            // blank, never null, for a change nothing was
                            // signed in for.
                            e.actorEmail.takeIf { it.isNotBlank() },
                            e.at?.let { momentHere(it) },
                        ).joinToString("   "),
                    )
                )
            }
        }
        moreError?.let {
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }
        if (state is Load.Rows && rows.isNotEmpty() && !reachedEnd) {
            OutlinedButton(
                enabled = !busy,
                onClick = { scope.launch { busy = true; load(true); busy = false } },
                modifier = Modifier.fillMaxWidth().padding(top = Space.sm)
            ) { Text(if (busy) "Reading..." else "Show more") }
        }
    }
}

/**
 * THE RECYCLE BIN: companies removed, and nothing of theirs deleted.
 *
 * Restore is the whole point of the screen, so the counts come with it: how
 * many people and how many jobs come back is what makes putting a company
 * back a decision rather than a guess.
 */
@Composable
private fun BinTab() {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<Load<AdminRepository.RemovedCompany>>(Load.Loading) }
    var confirming by remember { mutableStateOf<AdminRepository.RemovedCompany?>(null) }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<String?>(null) }
    var refused by remember { mutableStateOf<String?>(null) }

    suspend fun refresh() {
        state = AdminRepository.removedCompanies()
            .fold({ Load.Rows(it) }, { Load.Failed(shownError(it, "unknown error")) })
    }
    LaunchedEffect(Unit) { refresh() }

    Column {
        note?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.padding(bottom = Space.sm)
            )
        }
        Section(state, "Nothing has been removed.", { refresh() }) { c ->
            AdminCard(
                title = c.name,
                lines = listOfNotNull(
                    c.email?.takeIf { it.isNotBlank() },
                    "${c.people} people, ${c.jobs} jobs - all still here",
                    c.removedAt?.let { "Removed " + dayHere(it) },
                ),
                footer = {
                    OutlinedButton(
                        onClick = { refused = null; confirming = c },
                        modifier = Modifier.padding(top = Space.sm)
                    ) { Text("Restore") }
                }
            )
        }
    }

    // Confirmed, like every other way a company's standing changes. Restoring
    // puts their people back in and their office back online, which is not a
    // thing to do by brushing a list.
    confirming?.let { c ->
        AlertDialog(
            onDismissRequest = { if (!busy) confirming = null },
            title = { Text("Put ${c.name} back?") },
            text = {
                Text(
                    "Their office opens again and their ${c.people} people can sign in. " +
                        "Nothing of theirs was deleted, so their ${c.jobs} jobs, payments, " +
                        "drawings and email all come back exactly as they were." +
                        (refused?.let { "\n\n$it" } ?: "")
                )
            },
            confirmButton = {
                Button(
                    enabled = !busy,
                    onClick = {
                        scope.launch {
                            busy = true
                            AdminRepository.restoreCompany(c.id)
                                .onSuccess { note = "${c.name} is back."; confirming = null; refresh() }
                                .onFailure { refused = shownError(it, "That could not be undone.") }
                            busy = false
                        }
                    }
                ) { Text(if (busy) "Restoring..." else "Restore") }
            },
            dismissButton = {
                OutlinedButton(enabled = !busy, onClick = { confirming = null }) { Text("Cancel") }
            }
        )
    }
}

/**
 * WHAT HAS BEEN SAID TO EACH CLIENT, read as a conversation.
 *
 * READ ONLY, deliberately. The console composes and sends; this is the half
 * worth having in a pocket -- "have I already told them" is a question that
 * comes up away from a desk, and "send this to nine companies" is not a thing
 * to do with a thumb.
 *
 * ONE SPEAKER. FenceFlowApp's mail tables are company-scoped and the platform has
 * no inbox, so a client's reply goes to the support address and nothing here
 * ingests it. The screen says that rather than leaving a gap where the
 * replies would be.
 *
 * Both lists come from the same SQL the console reads, ordering included, so
 * the phone and the desk cannot come to disagree about what was said to whom.
 */
@Composable
private fun ClientMailTab() {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<Load<AdminRepository.ClientEmailThread>>(Load.Loading) }
    var open by remember { mutableStateOf<AdminRepository.ClientEmailThread?>(null) }
    var thread by remember { mutableStateOf<List<AdminRepository.ClientEmail>>(emptyList()) }
    var threadError by remember { mutableStateOf<String?>(null) }
    var reading by remember { mutableStateOf(false) }
    BackHandler(enabled = open != null) { open = null; thread = emptyList(); threadError = null }

    suspend fun load() {
        state = AdminRepository.clientEmailThreads()
            .fold({ Load.Rows(it) }, { Load.Failed(shownError(it, "unknown error")) })
    }
    LaunchedEffect(Unit) { load() }

    val chosen = open
    if (chosen == null) {
        Column {
            MailSenderRow()
            Text(
                "Replies come back to your support address, which this app does not read. " +
                    "What you sent is here. Sending is on the admin website.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(bottom = Space.sm)
            )
            Section(state, "Nothing has been sent to a client yet.", { load() }) { t ->
                AdminCard(
                    title = t.companyName?.takeIf { it.isNotBlank() } ?: t.toEmail,
                    lines = listOfNotNull(
                        buildString {
                            append("${t.messages} sent")
                            if (t.failedCount > 0) append("  -  ${t.failedCount} could not send")
                            if (t.unconfirmedCount > 0) append("  -  ${t.unconfirmedCount} not confirmed")
                        },
                        t.lastSubject?.takeIf { it.isNotBlank() },
                        t.lastAt?.let { "Last " + dayHere(it) },
                    ),
                    footer = {
                        OutlinedButton(
                            onClick = {
                                open = t
                                threadError = null
                                thread = emptyList()
                                reading = true
                                scope.launch {
                                    val got = AdminRepository.clientEmailThread(t.companyId)
                                    // Another client may be open by the time this
                                    // answers, and these are not their messages.
                                    if (open !== t) return@launch
                                    reading = false
                                    got.onSuccess { thread = it }
                                        .onFailure { threadError = shownError(it, "unknown error") }
                                }
                            },
                            modifier = Modifier.padding(top = Space.sm)
                        ) { Text("Read") }
                    }
                )
            }
        }
    } else {
        Column {
            OutlinedButton(
                onClick = { open = null; thread = emptyList(); threadError = null },
                modifier = Modifier.padding(bottom = Space.sm)
            ) { Text("All clients") }
            Text(
                "To " + (chosen.companyName?.takeIf { it.isNotBlank() } ?: chosen.toEmail),
                style = MaterialTheme.typography.titleSmall
            )
            threadError?.let {
                EmptyState("Could not load this: $it")
            }
            if (reading) Text("Loading...", style = MaterialTheme.typography.bodyMedium)
            // Oldest first, which is the SQL's ordering: a conversation reads
            // downwards, newest at the bottom where a reply would go.
            LazyColumn(
                contentPadding = PaddingValues(vertical = Space.sm),
                verticalArrangement = Arrangement.spacedBy(Space.sm)
            ) {
                items(thread) { m ->
                    AdminCard(
                        title = m.subject,
                        lines = listOfNotNull(
                            m.body,
                            // Only when it is not the ordinary outcome: a line
                            // saying "Sent" on every message is a line nobody
                            // reads.
                            when (m.sendState) {
                                "sent" -> null
                                "failed" -> "Could not send" +
                                    (m.sendError?.takeIf { it.isNotBlank() }?.let { ": $it" } ?: "")
                                else -> "Could not confirm - it may have gone. Check before sending again."
                            },
                            listOfNotNull(
                                m.sentByEmail?.takeIf { it.isNotBlank() },
                                m.createdAt?.let { momentHere(it) },
                            ).joinToString("   ").takeIf { it.isNotBlank() },
                        )
                    )
                }
            }
        }
    }
}

@Composable
private fun SignInsTab() {
    var state by remember { mutableStateOf<Load<AdminRepository.SignInAttemptGroup>>(Load.Loading) }
    suspend fun load() {
        state = AdminRepository.signInAttempts()
            .fold({ Load.Rows(it) }, { Load.Failed(shownError(it, "unknown error")) })
    }
    LaunchedEffect(Unit) { load() }
    Section(state, "No failed sign-ins in the last 7 days.", { load() }) { s ->
        AdminCard(
            title = s.email,
            lines = listOf("${s.attempts} failed attempts" + (s.lastAt?.let { ", last " + momentHere(it) } ?: ""))
        )
    }
}

/**
 * The day a stored time falls on HERE, as the website shows it. Its first ten
 * characters are the day in London, which in the evening is already tomorrow.
 */
internal fun dayHere(stored: String, zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): String =
    com.fenceestimator.app.cloud.CloudTime.parseMillis(stored)
        ?.let { java.time.Instant.ofEpochMilli(it).atZone(zone).toLocalDate().toString() }
        ?: stored.take(10)

/** The day and the time a stored moment was HERE. */
internal fun momentHere(stored: String, zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): String =
    com.fenceestimator.app.cloud.CloudTime.parseMillis(stored)
        ?.let {
            java.time.Instant.ofEpochMilli(it).atZone(zone)
                .format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"))
        }
        ?: stored
