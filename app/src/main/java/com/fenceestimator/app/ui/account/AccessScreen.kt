package com.fenceestimator.app.ui.account

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Divider
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.CloudProfile
import com.fenceestimator.app.cloud.Permission
import com.fenceestimator.app.cloud.PermissionOverrides
import com.fenceestimator.app.cloud.UserRole
import com.fenceestimator.app.cloud.defaultPermissions
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.description
import com.fenceestimator.app.ui.components.label
import com.fenceestimator.app.ui.components.resolve
import com.fenceestimator.app.ui.lock.confirmIdentity

/**
 * Who on the team can do what.
 *
 * Roles alone were too blunt for a real crew: the foreman of nine years and the
 * hire from last week share a role, and forcing a distinction between them
 * through six fixed roles ends with somebody being handed the owner login.
 * Here the role sets the starting point and each person is adjusted from it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AccessScreen(onBack: () -> Unit, onOpenCrew: (() -> Unit)? = null) {
    val app = currentApp()
    val ent = com.fenceestimator.app.ui.components.LocalEntitlements.current
    val viewModel: AccessViewModel = viewModel(
        factory = GenericViewModelFactory { AccessViewModel(app.session) }
    )
    val session by app.session.state.collectAsState()
    val context = androidx.compose.ui.platform.LocalContext.current
    val team by viewModel.team.collectAsState()
    val message by viewModel.message.collectAsState()
    val loadFailed by viewModel.loadFailed.collectAsState()

    var editing by remember { mutableStateOf<CloudProfile?>(null) }
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(Unit) { viewModel.load() }
    val messageText = message?.resolve()
    LaunchedEffect(message) { messageText?.let { snackbarHostState.showSnackbar(it) } }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.acct_who_can_do_what)) },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back)) }
                }
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) }
    ) { padding ->
        if (!session.canManageAccess) {
            // Stated rather than left as an empty screen. "Nothing here" reads
            // as broken; "you do not have this" reads as a decision.
            Column(Modifier.fillMaxSize().padding(padding).padding(24.dp)) {
                Text(
                    stringResource(R.string.acct_access_only_managers),
                    style = MaterialTheme.typography.bodyLarge
                )
            }
            return@Scaffold
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            item {
                Text(
                    stringResource(R.string.acct_access_explain),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            // The other half of the team: the crew roster, pay and payroll
            // (ideas list, phone business 11). Offered only where it opens.
            if (onOpenCrew != null &&
                com.fenceestimator.app.ui.nav.TeamScreens.mayOpenCrew(session.canSeePay, ent.timeAndCrew)
            ) {
                item {
                    OutlinedButton(onClick = onOpenCrew, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.emp_title))
                    }
                }
            }

            // A failed load must not settle into looking like a team with
            // nobody on it -- the snackbar for this already flashed past, so
            // the reason it's empty (or stale) stays visible until a reload
            // actually succeeds.
            loadFailed?.let { failure ->
                item {
                    Card(
                        Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
                    ) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                failure.resolve(),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onErrorContainer
                            )
                            OutlinedButton(onClick = { viewModel.load() }) {
                                Text(stringResource(R.string.acct_access_retry))
                            }
                        }
                    }
                }
            }

            items(team, key = { it.id }) { member ->
                val effective = PermissionOverrides.resolve(member.userRole, member.permissionOverrides)
                val adjusted = member.permissionOverrides.isNotBlank()
                Card(
                    onClick = { editing = member },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(14.dp)) {
                        Text(
                            member.fullName.ifBlank { stringResource(R.string.acct_access_no_name_set) },
                            style = MaterialTheme.typography.titleMedium
                        )
                        Text(
                            member.userRole.label() + if (adjusted) " -- " + stringResource(R.string.acct_access_adjusted) else "",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        // What they said they were when they joined. Everybody
                        // arrives as crew whatever they pick, so this is the
                        // only place it gets acted on -- and a request nobody
                        // ever sees is the same as not having asked.
                        val requested = runCatching {
                            UserRole.valueOf(member.requestedRole)
                        }.getOrNull()
                        if (requested != null && requested != member.userRole) {
                            Text(
                                stringResource(R.string.acct_access_says_they_are, requested.label()),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                        Text(
                            stringResource(R.string.acct_access_things_allowed, effective.size, Permission.ALL.size),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        if (Permission.DELETE_RECORDS in effective || Permission.MANAGE_ACCESS in effective) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(top = 4.dp)
                            ) {
                                Icon(
                                    Icons.Filled.WarningAmber,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.error
                                )
                                val canDelete = Permission.DELETE_RECORDS in effective
                                val canManage = Permission.MANAGE_ACCESS in effective
                                Text(
                                    "  " + stringResource(
                                        when {
                                            canDelete && canManage -> R.string.acct_access_can_delete_and_change
                                            canDelete -> R.string.acct_access_can_delete_records
                                            else -> R.string.acct_access_can_change_access
                                        }
                                    ),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.error
                                )
                            }
                        }
                    }
                }
            }

            // Only read as "nobody has joined" once a load has actually
            // succeeded with nothing in it -- while loadFailed is showing above,
            // an empty list here is unproven, not a fact about the team.
            if (team.isEmpty() && loadFailed == null) {
                item {
                    com.fenceestimator.app.ui.components.EmptyState(
                        stringResource(R.string.acct_access_nobody_joined)
                    )
                }
            }
        }
    }

    val confirmTitle = stringResource(R.string.acct_access_confirm_title)
    val confirmSubtitle = stringResource(R.string.acct_access_confirm_subtitle)
    editing?.let { member ->
        MemberAccessDialog(
            member = member,
            isSelf = member.id == com.fenceestimator.app.cloud.SupabaseModule.currentUserId(),
            onSave = { role, permissions ->
                // Prove it is really you before this applies.
                //
                // Changing what somebody can do is not ordinary editing -- it
                // is the action that can hand over the money, the deletions, or
                // the ability to grant anything else. An unlocked phone left on
                // a truck seat should not be enough on its own.
                confirmIdentity(
                    context = context,
                    title = confirmTitle,
                    subtitle = confirmSubtitle,
                    onConfirmed = {
                        viewModel.save(member, role, permissions)
                        editing = null
                    }
                )
            },
            onDismiss = { editing = null }
        )
    }
}

/**
 * The per-person toggles.
 *
 * Grouped so the four that lose money or destroy records sit apart under a
 * warning, rather than in a list of thirteen switches where they read the same
 * as "see customer contact details".
 */
@Composable
private fun MemberAccessDialog(
    member: CloudProfile,
    isSelf: Boolean,
    onSave: (UserRole, Set<Permission>) -> Unit,
    onDismiss: () -> Unit
) {
    var role by remember { mutableStateOf(member.userRole) }
    var permissions by remember {
        mutableStateOf(PermissionOverrides.resolve(member.userRole, member.permissionOverrides))
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(member.fullName.ifBlank { stringResource(R.string.acct_access_team_member) }) },
        text = {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (isSelf) {
                    item {
                        Card(
                            colors = CardDefaults.cardColors(
                                containerColor = MaterialTheme.colorScheme.errorContainer
                            )
                        ) {
                            Text(
                                stringResource(R.string.acct_access_cannot_change_own),
                                modifier = Modifier.padding(10.dp),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onErrorContainer
                            )
                        }
                    }
                }

                item {
                    Text(stringResource(R.string.acct_access_role), style = MaterialTheme.typography.titleSmall)
                }
                items(UserRole.values()) { option ->
                    Row(
                        Modifier.fillMaxWidth().padding(vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        androidx.compose.material3.RadioButton(
                            selected = role == option,
                            enabled = !isSelf,
                            onClick = {
                                role = option
                                // Changing role resets to that role's starting
                                // point. Carrying old adjustments across would
                                // silently keep permissions the new role was
                                // never meant to include.
                                permissions = option.defaultPermissions
                            }
                        )
                        Column(Modifier.padding(start = 4.dp)) {
                            Text(option.label(), style = MaterialTheme.typography.bodyMedium)
                            Text(
                                option.description(),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }

                item { Divider(Modifier.padding(vertical = 8.dp)) }
                item { Text(stringResource(R.string.acct_access_allowed_to), style = MaterialTheme.typography.titleSmall) }

                items(Permission.values().filter { !it.sensitive && it.grantableToday }) { permission ->
                    PermissionRow(permission, permission in permissions, enabled = !isSelf) { on ->
                        permissions = if (on) permissions + permission else permissions - permission
                    }
                }

                item { Divider(Modifier.padding(vertical = 8.dp)) }
                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            Icons.Filled.WarningAmber,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.error
                        )
                        Text(
                            "  " + stringResource(R.string.acct_access_give_carefully),
                            style = MaterialTheme.typography.titleSmall,
                            color = MaterialTheme.colorScheme.error
                        )
                    }
                }
                items(Permission.values().filter { it.sensitive && it.grantableToday }) { permission ->
                    PermissionRow(permission, permission in permissions, enabled = !isSelf) { on ->
                        permissions = if (on) permissions + permission else permissions - permission
                    }
                }
            }
        },
        confirmButton = {
            Button(enabled = !isSelf, onClick = { onSave(role, permissions) }) { Text(stringResource(R.string.action_save)) }
        },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) } }
    )
}

@Composable
private fun PermissionRow(
    permission: Permission,
    checked: Boolean,
    enabled: Boolean,
    onChange: (Boolean) -> Unit
) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                permission.label(),
                style = MaterialTheme.typography.bodyMedium,
                color = if (permission.sensitive) MaterialTheme.colorScheme.error
                else MaterialTheme.colorScheme.onSurface
            )
            Text(
                permission.description(),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        Switch(checked = checked, enabled = enabled, onCheckedChange = onChange)
    }
}

/**
 * Whether this permission is worth offering on this screen YET.
 *
 * A toggle that changes nothing is worse than no toggle: it reads as a feature,
 * it gets granted, and then nothing happens on the crew member's phone. That is
 * the mismatch that has already produced a fake button here once.
 *
 * [Permission.CAPTURE_ENQUIRY] is withheld for exactly that reason. Everything
 * behind it is written and compiles -- the capture screen, its outbox, its
 * tests -- but FOUR things are still missing, and until all four land, granting
 * it does nothing at all:
 *   1. MainActivity.kt has no route to EnquiryCaptureScreen.
 *   2. JobsListScreen.kt draws no EnquiryEntryCard, so there is no way in.
 *   3. AutoSync.runSync never calls EnquiryOutboxRunner.flush, so a capture
 *      would go up only while one of those screens is open.
 *   4. supabase_a28_crew_enquiry_capture.sql is NOT APPLIED, so the server has
 *      no crew_capture_enquiry function to take a capture at all.
 *
 * [Permission.SEE_REPORTS] is withheld for the same reason, found on
 * 25 Nov 2026. It is in THREE role tables -- MANAGER and ACCOUNTANT hold it by
 * default, SALES does not -- `SessionManager` exposes `canSeeReports`, and
 * `job-push.ts` lists it. **No layer reads any of that.** What actually decides
 * whether somebody sees Reports is SEE_MONEY: `HomeAttention.kt:55` sets
 * `showMoney = Permission.SEE_MONEY in permissions`, and the Reports entry
 * point is inside `if (showMoney)`. So an owner revoking SEE_REPORTS from a
 * manager changed nothing, and granting it to somebody without SEE_MONEY also
 * changed nothing. The switch has been reporting a decision it never made.
 *
 * WHY WITHHELD RATHER THAN WIRED, which is the owner's call and not mine:
 * gating Reports on SEE_REPORTS would take Reports away from SALES, which
 * holds SEE_MONEY and not SEE_REPORTS -- a real audience losing a screen they
 * see today. Hiding the toggle changes nobody's access and stops the lie;
 * wiring it changes somebody's access and needs a decision. `SEE_REPORTS` is
 * left in the role tables so that decision stays open, and
 * `PermissionsOfferedAreRealTest` holds the claim that nothing reads it, so the
 * day something does, this line has to come out.
 *
 * Delete the relevant clause and the two `grantableToday` filters above -- and
 * nothing else -- once they have.
 */
private val Permission.grantableToday: Boolean
    get() = this != Permission.CAPTURE_ENQUIRY && this != Permission.SEE_REPORTS
