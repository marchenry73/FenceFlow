package com.fenceestimator.app.ui.settings

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Gavel
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.filled.Group
import androidx.compose.material.icons.filled.Sell
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.Handyman
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.FileDownload
import androidx.compose.material.icons.filled.Backup
import androidx.compose.material.icons.filled.HelpOutline
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fenceestimator.app.R
import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.BackupManager
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.CsvExporter
import com.fenceestimator.app.data.DataExporter
import com.fenceestimator.app.data.PricingTier
import com.fenceestimator.app.data.ThemeMode
import com.fenceestimator.app.ui.components.DraftNumberField
import com.fenceestimator.app.ui.components.DraftTextField
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.explains
import com.fenceestimator.app.ui.components.failedWith
import com.fenceestimator.app.ui.components.label
import com.fenceestimator.app.ui.components.resolve
import kotlinx.coroutines.flow.first
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(
    onBack: () -> Unit,
    onOpenManufacturers: () -> Unit,
    onOpenEmployees: () -> Unit,
    onOpenAccount: () -> Unit,
    onOpenHelp: () -> Unit,
    onOpenFeedback: () -> Unit,
    /** The platform console. Only ever reached by a FenceFlowApp platform admin. */
    onOpenAdmin: () -> Unit
) {
    val app = currentApp()
    val viewModel: SettingsViewModel = viewModel(
        factory = GenericViewModelFactory {
            // The guest answer is read at SAVE time, not captured here: a demo
            // can end while this screen is open.
            SettingsViewModel(app.settingsStore, app.repository, app.applicationScope) {
                app.session.state.value.isGuestDemo
            }
        }
    )
    val session by app.session.state.collectAsState()
    // The demo predicate itself, never a permission -- same reasoning as
    // InventoryScreen and SupplierPricesScreen: values stay visible, the
    // controls that would write disappear. Company settings routing already
    // keeps a guest off this screen entirely today (Routes.SETTINGS hands a
    // guest PersonalSettingsScreen, which carries none of these fields, since
    // the guest demo never holds EDIT_CATALOG_AND_SETTINGS) -- this is the
    // second, independent gate the rest of the app already relies on rather
    // than trusting a single check to keep holding.
    val editable = !session.isGuestDemo
    val profile by viewModel.profile.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }
    val savedMessage = stringResource(R.string.settings_saved)
    val savedNotSyncedMessage = stringResource(R.string.set_saved_not_synced)

    LaunchedEffect(Unit) {
        viewModel.saved.collect { synced ->
            snackbarHostState.showSnackbar(if (synced) savedMessage else savedNotSyncedMessage)
        }
    }
    val crewFailContext = LocalContext.current
    LaunchedEffect(Unit) {
        viewModel.crewSaveFailed.collect { why ->
            snackbarHostState.showSnackbar(why.resolve(crewFailContext))
        }
    }
    val pricingTiers by viewModel.pricingTiers.collectAsState()
    val manufacturers by viewModel.manufacturers.collectAsState()
    val crew by viewModel.crew.collectAsState()
    val loadedProfile = profile

    if (loadedProfile == null) {
        // Real persisted settings haven't loaded yet -- do NOT seed the edit buffer
        // with a placeholder default here, or a fast reload can make already-saved
        // settings look like they were never saved.
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        return
    }

    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    var showRestoreWarning by remember { mutableStateOf<android.net.Uri?>(null) }
    var showRestoreComplete by remember { mutableStateOf(false) }

    val backupLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        if (uri != null) {
            coroutineScope.launch {
                val result = BackupManager.backup(context, app.repository, uri)
                snackbarHostState.showSnackbar(
                    if (result.isSuccess) context.getString(R.string.set_backup_saved)
                    else failedWith(R.string.set_backup_failed, result.exceptionOrNull()).resolve(context)
                )
            }
        }
    }
    val restoreLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) showRestoreWarning = uri
    }
    val csvLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri ->
        if (uri != null) {
            coroutineScope.launch {
                val expenses = app.repository.getAllExpenses()
                val jobs = app.repository.observeJobs().first()
                val result = CsvExporter.exportExpenses(context, expenses, jobs, uri)
                snackbarHostState.showSnackbar(
                    if (result.isSuccess) context.getString(R.string.set_expenses_exported)
                    else failedWith(R.string.set_export_failed, result.exceptionOrNull()).resolve(context)
                )
            }
        }
    }
    var exporting by remember { mutableStateOf(false) }
    val fullExportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        if (uri != null) {
            coroutineScope.launch {
                exporting = true
                val result = runCatching {
                    DataExporter.Bundle(
                        jobs = app.repository.getAllJobs(),
                        payments = app.repository.getAllPayments(),
                        expenses = app.repository.getAllExpenses(),
                        timeEntries = app.repository.getAllTimeEntries(),
                        changeOrders = app.repository.getAllChangeOrdersByJob().values.flatten(),
                        lineItems = app.repository.getAllLineItemsByJob().values.flatten(),
                        employees = app.repository.getAllEmployees()
                    )
                }.mapCatching { DataExporter.export(context, it, uri, session.canSeePay).getOrThrow() }
                exporting = false
                snackbarHostState.showSnackbar(
                    if (result.isSuccess) context.getString(R.string.set_data_exported)
                    else failedWith(R.string.set_export_failed, result.exceptionOrNull()).resolve(context)
                )
            }
        }
    }

    // Seeded exactly once, the first time we reach this line with real data.
    // Never re-seeded from upstream after that, so it won't reset mid-edit.
    var local by remember { mutableStateOf(loadedProfile) }
    var editingTier by remember { mutableStateOf<PricingTier?>(null) }
    var showNewTier by remember { mutableStateOf(false) }
    var showCopyStartingTiersConfirm by remember { mutableStateOf(false) }
    var showResetContractTerms by remember { mutableStateOf(false) }
    var manufacturerMenuExpanded by remember { mutableStateOf(false) }

    // Saves itself shortly after you stop changing things.
    //
    // The Save button stays -- people want to see something confirm it -- but
    // relying on it means a setting changed and then backed out of is lost, and
    // it is never obvious that it was. Debounced so a burst of typing is one
    // write rather than one per keystroke.
    var lastSaved by remember { mutableStateOf(loadedProfile) }
    androidx.compose.runtime.LaunchedEffect(local) {
        if (local == lastSaved) return@LaunchedEffect
        kotlinx.coroutines.delay(1_200)
        viewModel.save(local, lastSaved)
        lastSaved = local
    }

    // The debounce above is a coroutine living in this composition, so leaving
    // the screen inside that second and a bit cancels it and the change is
    // gone -- with no sign it ever happened. And that is exactly when people
    // leave: they came to change one number, changed it, and pressed back.
    // Flushed on the way out instead. The save itself is uncancellable and
    // runs on the application scope, so it finishes after this screen is gone.
    val pending = androidx.compose.runtime.rememberUpdatedState(local)
    val saved = androidx.compose.runtime.rememberUpdatedState(lastSaved)
    androidx.compose.runtime.DisposableEffect(Unit) {
        onDispose {
            if (pending.value != saved.value) viewModel.save(pending.value, saved.value)
        }
    }

    // EVERY CARD ON THIS SCREEN, AND THE ONE GROUP IT LIVES IN.
    //
    // The list below is built by walking [SettingsGroup] and asking
    // [SettingsCardId] which cards belong to each, so the grouping is not a
    // comment about the screen -- it IS the screen. A card that is not in the
    // enum is drawn nowhere, and the `when` here is exhaustive, so a card in
    // the enum that nobody wrote content for does not compile.
    //
    // A lambda rather than a composable of its own because every branch reads
    // the screen's state -- `local`, the launchers, the dialog flags -- and
    // passing twenty parameters through a function signature to keep them
    // would be a worse kind of coupling than this.
    val renderCard: @Composable (SettingsCardId) -> Unit = { id ->
        when (id) {
            SettingsCardId.BUSINESS_PROFILE -> {
                SectionCard(stringResource(R.string.settings_business_profile), icon = Icons.Filled.Storefront, scope = SettingScope.COMPANY) {
                    // Refused rather than let through and cleaned up after: this
                    // write lands in SettingsStore (DataStore), a different store
                    // from the sample jobs -- no GuestWriteGuard covers it (that
                    // guard only sits in front of Repository/Room writes) and
                    // GuestWipe never touches it (it only deletes GuestMarker
                    // rows via deleteJobLocallyOnly). An edit that got through
                    // here would survive the demo ending and could be adopted by
                    // a genuine company later via SettingsSync's null-coalescing
                    // merge. Inert-but-visible matches every other guest control
                    // on this screen and needs no new machinery in the wipe.
                    DraftTextField(stableKey = "biz_name", initialValue = local.businessName, label = stringResource(R.string.set_business_name), modifier = Modifier.fillMaxWidth(), enabled = editable) { local = local.copy(businessName = it) }
                    DraftTextField(stableKey = "biz_owner", initialValue = local.ownerName, label = stringResource(R.string.set_owner_name), modifier = Modifier.fillMaxWidth(), enabled = editable) { local = local.copy(ownerName = it) }
                    DraftTextField(stableKey = "biz_phone", initialValue = local.phone, label = stringResource(R.string.field_phone), keyboardType = KeyboardType.Phone, modifier = Modifier.fillMaxWidth(), enabled = editable) { local = local.copy(phone = it) }
                    DraftTextField(stableKey = "biz_email", initialValue = local.email, label = stringResource(R.string.field_email), keyboardType = KeyboardType.Email, modifier = Modifier.fillMaxWidth(), enabled = editable) { local = local.copy(email = it) }
                    DraftTextField(stableKey = "biz_license", initialValue = local.licenseNumber, label = stringResource(R.string.set_license_number), modifier = Modifier.fillMaxWidth(), enabled = editable) { local = local.copy(licenseNumber = it) }
                    // THE COMPANY'S LOGO, on the PDF quote and contract this
                    // phone prints, on the quote page the customer opens, and
                    // at the top of the emails FenceFlowApp sends them.
                    //
                    // Not a DraftTextField and not saved by Save Settings: it is
                    // a file, it goes up the moment it is picked, and a picker
                    // whose result only lands if you remember to press Save
                    // somewhere else is a control people lose work to.
                    //
                    // OWNER ONLY, and that is the server's rule, not this
                    // screen's politeness: company_logos_insert and
                    // companies_update are both OWNER-only, and a
                    // policy-filtered UPDATE comes back as zero rows with no
                    // error -- so a MANAGER allowed to pick a file would be
                    // told nothing at all. CompanyLogo.upload reads the rows
                    // back and names that case; this hides the control so it
                    // does not arise.
                    CompanyLogoRow(editable = editable, session = session)
                }
            }
            SettingsCardId.CONTRACT_TERMS -> {
                // The terms printed on the contract a customer signs. Until now
                // there was nowhere in this app, or in the office, to change
                // them.
                //
                // Send Contract already stops and asks when the terms still
                // carry the block an owner is meant to replace with their
                // state's right-to-cancel wording, and that warning tells the
                // reader to come to Settings and paste their own words in --
                // into a box that did not exist. So every company was warned on
                // every contract send about something it could not act on,
                // which is how people learn to tap past warnings, and the
                // document reaching the customer kept default wording nobody
                // had chosen.
                //
                // These are company-wide terms, not a crew field. The gate is
                // the one every other company-wide setting on this screen
                // relies on: reaching this screen at all takes the permission
                // to change the catalog and settings, and anyone without it is
                // handed the personal settings screen instead, which carries
                // none of the company fields.
                val termsNeedReview =
                    com.fenceestimator.app.data.contractTermsNeedLegalReview(local.contractTerms)
                // A company working in Spanish or French should start from the
                // terms in its own language. The contract already prints the
                // language default while the stored value is an untouched
                // shipped default, so showing that here is showing what the
                // customer would actually receive, rather than the English the
                // value happens to be stored as. Shown, not written: seeding
                // the edit buffer would make merely opening Settings count as a
                // change and fire the debounced save.
                val shownTerms =
                    if (com.fenceestimator.app.data.isDefaultContractTerms(local.contractTerms))
                        com.fenceestimator.app.data.defaultContractTermsFor(local.language)
                    else local.contractTerms
                SectionCard(
                    stringResource(R.string.set_contract_terms),
                    subtitle = if (termsNeedReview) stringResource(R.string.set_contract_terms_needs_review) else "",
                    // SHUT, like every other card here, and red when the block
                    // is still unreplaced.
                    //
                    // It used to open itself in that case. The reasoning was
                    // that whoever landed here was sent by a warning about
                    // this exact paragraph -- true of the person who followed
                    // the warning, and false of everybody merely scrolling
                    // through Settings, who got a twelve-line editor and four
                    // paragraphs of notes unrolled across the page every time.
                    // The alarm is worth one red line in the header; it is not
                    // worth the scroll.
                    startExpanded = false,
                    alert = termsNeedReview,
                    icon = Icons.Filled.Gavel,
                    scope = SettingScope.THIS_PHONE
                ) {
                    if (termsNeedReview) {
                        // Said at the top of the editor, because whoever gets
                        // here was sent by the pre-send warning and needs to
                        // know which paragraph to go looking for. All this can
                        // honestly claim is that the replace-me marker is still
                        // in the text: nothing in this app knows what any state
                        // requires, and nothing here checks.
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = androidx.compose.material3.CardDefaults.cardColors(
                                containerColor = MaterialTheme.colorScheme.errorContainer
                            )
                        ) {
                            Column(
                                Modifier.fillMaxWidth().padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(
                                        Icons.Filled.WarningAmber,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.onErrorContainer
                                    )
                                    Text(
                                        "  " + stringResource(R.string.contract_legal_gap_title),
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.colorScheme.onErrorContainer
                                    )
                                }
                                Text(
                                    stringResource(R.string.set_contract_terms_review_body),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onErrorContainer
                                )
                                // THE WAY OUT, beside the warning that sent him
                                // here. The part of this clause that is the same
                                // in every state is the federal three-day right,
                                // and it is written out in
                                // FEDERAL_RIGHT_TO_CANCEL_* ready to use. It is
                                // OFFERED rather than shipped as the default:
                                // legal wording nobody chose must not print on
                                // every contractor's contracts, which is why the
                                // marker is still in the shipped terms at all.
                                //
                                // What it is and what it is not is said above the
                                // button, not after it. Accepting it is a
                                // decision about a document a customer signs.
                                Text(
                                    stringResource(R.string.set_contract_terms_federal_offer),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onErrorContainer
                                )
                                Button(
                                    onClick = {
                                        // Applied to what is STORED, not to
                                        // `shownTerms`: shownTerms substitutes
                                        // the language default for display, and
                                        // writing that back would silently
                                        // change the language of his terms. The
                                        // one case where they differ and it
                                        // matters -- untouched defaults stored in
                                        // English on a Spanish phone -- is
                                        // exactly the case this would get wrong.
                                        val base = local.contractTerms.ifBlank {
                                            com.fenceestimator.app.data.defaultContractTermsFor(local.language)
                                        }
                                        local = local.copy(
                                            contractTerms =
                                                com.fenceestimator.app.data.withFederalRightToCancel(base)
                                        )
                                    },
                                    modifier = Modifier.fillMaxWidth()
                                ) { Text(stringResource(R.string.set_contract_terms_federal_use)) }
                            }
                        }
                    }
                    Text(
                        stringResource(R.string.set_contract_terms_explain),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    DraftTextField(
                        stableKey = "contract_terms", initialValue = shownTerms,
                        label = stringResource(R.string.set_contract_terms_field),
                        minLines = 12, modifier = Modifier.fillMaxWidth()
                    ) { local = local.copy(contractTerms = it) }
                    // An empty box does not fall back to the shipped terms --
                    // the contract skips the whole terms section instead. Worth
                    // saying out loud, because a box cleared to start over and
                    // a box cleared by accident look identical.
                    if (local.contractTerms.isBlank()) {
                        Text(
                            stringResource(R.string.set_contract_terms_blank),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.error
                        )
                    }
                    Text(
                        stringResource(R.string.set_contract_terms_placeholders),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    // The CANCELLATION clause is a complete default: it charges
                    // what a cancelled job actually cost rather than a fixed fee
                    // or notice period, so there is no figure here for the owner
                    // to supply. Said plainly because an owner who saw the
                    // earlier version asking for those numbers will look for
                    // them. The only part still left to the owner is the
                    // right-to-cancel block, which [termsNeedReview] handles.
                    Text(
                        stringResource(R.string.set_contract_terms_cancellation_note),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    // Said plainly because most of this screen follows the
                    // company account and this does not: the company slice that
                    // gets pushed carries the email templates and the pricing
                    // numbers but has no contract-terms field in it, so the
                    // words typed here stay on this handset. Implying otherwise
                    // would cost somebody a contract sent from the second phone
                    // with the shipped wording still in it.
                    Text(
                        stringResource(R.string.set_contract_terms_this_phone),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (!com.fenceestimator.app.data.isDefaultContractTerms(local.contractTerms)) {
                        OutlinedButton(
                            onClick = { showResetContractTerms = true },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text(stringResource(R.string.set_contract_terms_reset)) }
                    }
                }
            }
            SettingsCardId.ACCOUNT_AND_TEAM -> {
                SectionCard(stringResource(R.string.settings_account_team), icon = Icons.Filled.Group) {
                    Text(
                        stringResource(R.string.set_account_explain),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    OutlinedButton(onClick = onOpenAccount, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.set_manage_account))
                    }

                    // THE PLATFORM CONSOLE, AND ONLY FOR THE PEOPLE WHO RUN
                    // FENCEFLOW. Not drawn at all unless the server has said
                    // this account is a platform admin -- not greyed out, not
                    // explained. Every other locked control in this app says
                    // why; this one must not, because a fence company's owner
                    // or crew learning that a console exists over all the
                    // companies is itself the leak. See AdminGate.
                    //
                    // The read is per-visit and deliberately not cached: it
                    // costs one small query, and an admin flag that went stale
                    // in a saved preference is the kind of thing nobody
                    // notices until it is wrong.
                    var isAdmin by remember { mutableStateOf(false) }
                    LaunchedEffect(Unit) {
                        // A failure leaves it false: showing nothing is the
                        // safe way to be wrong here.
                        isAdmin = com.fenceestimator.app.cloud.AdminRepository
                            .isPlatformAdmin().getOrDefault(false)
                    }
                    if (isAdmin) {
                        OutlinedButton(onClick = onOpenAdmin, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.set_open_admin))
                        }
                    }
                    // This lived under "Ordering", between the preferred
                    // manufacturer and the order-email template, because it sat
                    // next to Manage Manufacturers and both open a list. But
                    // one is suppliers and the other is people's pay, and
                    // nobody looks for a wage under Ordering -- it was reported
                    // as the app simply not having the option.
                    //
                    // Crew management is a Crew-plan feature; a Solo company
                    // has no seats to manage (the server refuses joins too).
                    // Hiding the row outright used to read as the app simply
                    // not having the option -- this says what it is and where
                    // to get it instead.
                    if (com.fenceestimator.app.ui.components.LocalEntitlements.current.timeAndCrew) {
                        OutlinedButton(onClick = onOpenEmployees, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.set_manage_crew))
                        }
                    } else {
                        com.fenceestimator.app.ui.components.LockedNote(
                            feature = stringResource(R.string.set_manage_crew),
                            plan = stringResource(R.string.plan_crew)
                        )
                    }
                }
            }
            SettingsCardId.APPEARANCE -> {
                SectionCard(stringResource(R.string.settings_appearance), icon = Icons.Filled.Palette, scope = SettingScope.THIS_PHONE) {
                    val themeLabels = mapOf(
                        ThemeMode.SYSTEM to stringResource(R.string.set_theme_system),
                        ThemeMode.LIGHT to stringResource(R.string.set_theme_light),
                        ThemeMode.DARK to stringResource(R.string.set_theme_dark)
                    )
                    SettingsEnumDropdown(
                        stringResource(R.string.settings_theme), listOf(ThemeMode.SYSTEM, ThemeMode.LIGHT, ThemeMode.DARK), local.themeMode,
                        { themeLabels[it] ?: it.name.lowercase().replaceFirstChar { c -> c.uppercase() } }
                    ) { local = local.copy(themeMode = it) }
                    SettingsEnumDropdown(
                        stringResource(R.string.settings_language), AppLanguage.values().toList(), local.language,
                        { it.displayName }
                    ) { newLanguage ->
                        val wasDefault = local.orderEmailTemplate == BusinessProfile.defaultOrderTemplate(local.language) &&
                            local.hoaEmailTemplate == BusinessProfile.defaultHoaTemplate(local.language) &&
                            local.reviewRequestTemplate == BusinessProfile.defaultReviewTemplate(local.language)
                        local = if (wasDefault) {
                            local.copy(
                                language = newLanguage,
                                orderEmailTemplate = BusinessProfile.defaultOrderTemplate(newLanguage),
                                hoaEmailTemplate = BusinessProfile.defaultHoaTemplate(newLanguage),
                                reviewRequestTemplate = BusinessProfile.defaultReviewTemplate(newLanguage)
                            )
                        } else {
                            local.copy(language = newLanguage)
                        }
                    }
                    Text(
                        stringResource(R.string.set_language_note),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            SettingsCardId.HOME_SCREEN -> {
                // Which figures the home screen shows.
                //
                // A dashboard showing everything shows nothing -- the number
                // somebody checks every morning differs by business, and a fixed
                // set means most of it becomes scenery they look past.
                SectionCard(stringResource(R.string.set_home_screen), icon = Icons.Filled.Dashboard, scope = SettingScope.THIS_PHONE) {
                    Text(
                        stringResource(R.string.set_home_explain),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    val chosen = com.fenceestimator.app.data.HomeCard.parse(local.homeCardsCsv)
                    com.fenceestimator.app.data.HomeCard.values().forEach { card ->
                        Row(
                            Modifier.fillMaxWidth().padding(vertical = 2.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(card.label(), style = MaterialTheme.typography.bodyMedium)
                                Text(
                                    card.explains(),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            androidx.compose.material3.Switch(
                                checked = card in chosen,
                                onCheckedChange = { on ->
                                    val next = if (on) chosen + card else chosen - card
                                    local = local.copy(
                                        homeCardsCsv = next.joinToString(",") { it.name }
                                    )
                                }
                            )
                        }
                    }
                    MorningBriefSwitch(session)
                    AlertSwitches(session)
                }
            }
            SettingsCardId.CREW_VIEW -> {
                /* WHO ON THE CREW MAY CLOCK IN, one switch a person.

                   This card held a single switch for the whole phone until the
                   answer moved onto each person (Employee.canClockIn,
                   supabase_r68). It then held one sentence saying where the
                   switch had gone, and the owner opened it and read an empty
                   card. So the switches are here as well as in Crew: the same
                   record, saved at the tap.

                   Only for an account that may see pay, which is the rule on
                   the Crew screen too: the server will not save a crew record
                   for anybody else. */
                SectionCard(stringResource(R.string.set_crew_view), icon = Icons.Filled.Dashboard, scope = SettingScope.COMPANY) {
                    Text(stringResource(R.string.set_crew_sees_title), style = MaterialTheme.typography.titleSmall)
                    CrewSeesRow(
                        R.string.set_crew_sees_phone, R.string.set_crew_sees_phone_note,
                        on = local.crewShowPhone != false, enabled = editable
                    ) { local = local.copy(crewShowPhone = it) }
                    CrewSeesRow(
                        R.string.set_crew_sees_notes, R.string.set_crew_sees_notes_note,
                        on = local.crewShowNotes != false, enabled = editable
                    ) { local = local.copy(crewShowNotes = it) }
                    CrewSeesRow(
                        R.string.set_crew_sees_walk, R.string.set_crew_sees_walk_note,
                        on = local.crewShowWalkthrough != false, enabled = editable
                    ) { local = local.copy(crewShowWalkthrough = it) }
                    Text(
                        stringResource(R.string.set_crew_sees_when),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                    Text(stringResource(R.string.set_clock_in_title), style = MaterialTheme.typography.titleSmall)
                    if (!session.canSeePay) {
                        Text(
                            stringResource(R.string.set_clock_in_not_yours),
                            style = MaterialTheme.typography.bodyMedium
                        )
                    } else {
                        Text(
                            stringResource(R.string.set_clock_in_intro),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        if (crew.isEmpty()) {
                            Text(
                                stringResource(R.string.set_clock_in_no_crew),
                                style = MaterialTheme.typography.bodyMedium
                            )
                        }
                        crew.forEach { person ->
                            androidx.compose.runtime.key(person.id) {
                                Row(
                                    Modifier.fillMaxWidth()
                                        .toggleable(
                                            value = person.canClockIn,
                                            enabled = editable,
                                            role = androidx.compose.ui.semantics.Role.Switch,
                                            onValueChange = { on -> viewModel.setCanClockIn(person.id, on) }
                                        )
                                        .padding(vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(Modifier.weight(1f)) {
                                        Text(person.name, style = MaterialTheme.typography.bodyMedium)
                                        Text(
                                            stringResource(
                                                if (person.canClockIn) R.string.emp_can_clock_in
                                                else R.string.set_clock_in_off
                                            ),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    // The whole row is the control, so the
                                    // switch itself takes no tap of its own.
                                    androidx.compose.material3.Switch(
                                        checked = person.canClockIn,
                                        onCheckedChange = null,
                                        enabled = editable
                                    )
                                }
                            }
                        }
                        OutlinedButton(onClick = onOpenEmployees, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.set_clock_in_open_crew))
                        }
                    }
                    // Location at clock in and out (ClockLocation). Shown only
                    // once the cloud can hold it (r122); the owner and a
                    // manager change it, everyone else reads it.
                    if (com.fenceestimator.app.cloud.CLOCK_LOCATION_COLUMNS_LIVE) {
                        val mayPlace = editable &&
                            com.fenceestimator.app.ui.crew.ClockLocation.mayChangeSetting(session.role, session.isGuestDemo)
                        HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                        CrewSeesRow(
                            R.string.set_clock_loc_title, R.string.set_clock_loc_note,
                            on = local.clockLocationEnabled == true, enabled = mayPlace
                        ) { local = local.copy(clockLocationEnabled = it) }
                        if (local.clockLocationEnabled == true) {
                            DraftNumberField(
                                stableKey = "clockradius",
                                label = stringResource(R.string.set_clock_loc_radius),
                                initialValue = com.fenceestimator.app.ui.crew.ClockLocation
                                    .radiusFt(local.clockLocationRadiusFt).toFloat(),
                                enabled = mayPlace,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                local = local.copy(
                                    clockLocationRadiusFt = com.fenceestimator.app.ui.crew.ClockLocation.radiusFt(it.toInt())
                                )
                            }
                        }
                        if (!mayPlace) {
                            Text(
                                stringResource(R.string.set_clock_loc_owner_only),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }
            SettingsCardId.JOB_DEFAULTS -> {
                SectionCard(stringResource(R.string.set_defaults_new_jobs), icon = Icons.Filled.Tune, scope = SettingScope.COMPANY) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        DraftNumberField(stableKey = "tax", label = stringResource(R.string.set_tax_rate), initialValue = local.defaultTaxRatePercent.toFloat(), modifier = Modifier.weight(1f)) {
                            local = local.copy(defaultTaxRatePercent = it.toDouble())
                        }
                        DraftNumberField(stableKey = "markup", label = stringResource(R.string.set_markup_pct), initialValue = local.defaultMarkupPercent.toFloat(), modifier = Modifier.weight(1f)) {
                            local = local.copy(defaultMarkupPercent = it.toDouble())
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        SettingsMeasureField(
                            stableKey = "panelw",
                            label = stringResource(R.string.set_panel_width),
                            value = local.defaultPanelWidthFt,
                            options = PANEL_WIDTH_OPTIONS_FT,
                            modifier = Modifier.weight(1f)
                        ) { local = local.copy(defaultPanelWidthFt = it) }
                        SettingsMeasureField(
                            stableKey = "panelh",
                            label = stringResource(R.string.set_panel_height),
                            value = local.defaultPanelHeightFt,
                            options = PANEL_HEIGHT_OPTIONS_FT,
                            modifier = Modifier.weight(1f)
                        ) { local = local.copy(defaultPanelHeightFt = it) }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        SettingsMeasureField(
                            stableKey = "spacing",
                            label = stringResource(R.string.set_post_spacing),
                            value = local.defaultPostSpacingFt,
                            options = POST_SPACING_OPTIONS_FT,
                            modifier = Modifier.weight(1f)
                        ) { local = local.copy(defaultPostSpacingFt = it) }
                        DraftNumberField(stableKey = "bags", label = stringResource(R.string.set_concrete_bags), initialValue = local.defaultConcreteBagsPerPost, modifier = Modifier.weight(1f)) {
                            local = local.copy(defaultConcreteBagsPerPost = it)
                        }
                    }
                    DraftNumberField(stableKey = "labor", label = stringResource(R.string.set_default_labor_rate), initialValue = local.defaultLaborRatePerFt.toFloat(), modifier = Modifier.fillMaxWidth()) {
                        local = local.copy(defaultLaborRatePerFt = it.toDouble())
                    }
                    DraftNumberField(stableKey = "minjob", label = stringResource(R.string.set_min_job_charge), initialValue = local.defaultMinimumJobCharge.toFloat(), modifier = Modifier.fillMaxWidth()) {
                        local = local.copy(defaultMinimumJobCharge = it.toDouble())
                    }
                    DraftNumberField(stableKey = "minlabor", label = stringResource(R.string.set_min_labor_charge), initialValue = local.defaultMinimumLaborCharge.toFloat(), modifier = Modifier.fillMaxWidth()) {
                        local = local.copy(defaultMinimumLaborCharge = it.toDouble())
                    }
                }
            }
            SettingsCardId.PRICING_TIERS -> {
                SectionCard(stringResource(R.string.set_pricing_tiers), icon = Icons.Filled.Sell, scope = SettingScope.COMPANY) {
                    Text(
                        stringResource(R.string.set_pricing_tiers_explain),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    // No tiers yet -- a new company starts blank here too,
                    // rather than quoting off FenceFlowApp's own labor rate
                    // without anyone having seen it.
                    // Same treatment as every other guest control on this app:
                    // values readable, action controls absent. Save, delete and
                    // this copy-starting-tiers button all reach
                    // repository.savePricingTier / deletePricingTier /
                    // copyFenceFlowStartingPricingTiers, which -- like every
                    // other write here -- Repository's GuestWriteGuard cannot
                    // yet refuse (Repository.isGuestSession stays unassigned),
                    // so the demo predicate is the only gate there is.
                    if (pricingTiers.isEmpty()) {
                        Text(
                            stringResource(R.string.set_pricing_tiers_empty),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 4.dp, bottom = 8.dp)
                        )
                        if (editable) {
                            OutlinedButton(
                                onClick = { showCopyStartingTiersConfirm = true },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(stringResource(R.string.set_copy_starting_tiers))
                            }
                        }
                    }
                    pricingTiers.forEach { tier ->
                        val tierRow: @Composable () -> Unit = {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(12.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column {
                                    Text(tier.name.ifBlank { stringResource(R.string.set_unnamed_tier) }, fontWeight = FontWeight.Medium)
                                    Text(
                                        stringResource(
                                            R.string.set_tier_summary,
                                            tier.laborRatePerFt.toString(),
                                            tier.markupPercent.toString(),
                                            tier.discountPercent.toString()
                                        ),
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                        }
                        // The card's onClick is the only door to
                        // EditTierDialog, which carries both Save and Delete --
                        // so removing it for a guest removes both at once
                        // rather than needing a second check inside the dialog.
                        if (editable) {
                            Card(onClick = { editingTier = tier }, modifier = Modifier.fillMaxWidth()) { tierRow() }
                        } else {
                            Card(modifier = Modifier.fillMaxWidth()) { tierRow() }
                        }
                    }
                    if (editable) {
                        OutlinedButton(onClick = { showNewTier = true }, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.set_add_pricing_tier))
                        }
                    }
                }
            }
            SettingsCardId.TOOLS_AND_MATERIALS -> {
                SectionCard(stringResource(R.string.set_tools_materials), icon = Icons.Filled.Handyman, scope = SettingScope.COMPANY) {
                    Text(
                        stringResource(R.string.set_tools_explain),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )

                    // Chips rather than a wall of text.
                    //
                    // A newline-separated blob is quick to build and miserable to
                    // use: you cannot see at a glance whether the ladder is on the
                    // list, and removing one item means editing text around it.
                    // Each tool as its own thing is how people think about a
                    // toolbox.
                    val tools = local.defaultToolsListCsv.split(",")
                        .map { it.trim() }.filter { it.isNotBlank() }

                    androidx.compose.foundation.layout.FlowRow(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        tools.forEach { tool ->
                            androidx.compose.material3.InputChip(
                                selected = false,
                                onClick = {
                                    local = local.copy(
                                        defaultToolsListCsv = tools.filter { it != tool }.joinToString(",")
                                    )
                                },
                                label = { Text(tool) }
                            )
                        }
                    }

                    var newTool by remember { mutableStateOf("") }
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedTextField(
                            value = newTool,
                            onValueChange = { newTool = it },
                            label = { Text(stringResource(R.string.set_add_a_tool)) },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        Button(
                            enabled = newTool.isNotBlank(),
                            onClick = {
                                local = local.copy(
                                    defaultToolsListCsv = (tools + newTool.trim()).joinToString(",")
                                )
                                newTool = ""
                            }
                        ) { Text(stringResource(R.string.action_add)) }
                    }
                    Text(
                        stringResource(R.string.set_tools_count, tools.size),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            SettingsCardId.CREW_SPEED -> {
                SectionCard(stringResource(R.string.set_crew_speed), icon = Icons.Filled.Speed, scope = SettingScope.COMPANY) {
                    Text(
                        stringResource(R.string.set_crew_speed_explain),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        DraftNumberField(stableKey = "ftday", label = stringResource(R.string.set_feet_per_day), initialValue = local.feetPerDay.toFloat(), modifier = Modifier.weight(1f)) {
                            local = local.copy(feetPerDay = it.toDouble())
                        }
                        DraftNumberField(stableKey = "workday", label = stringResource(R.string.set_hours_per_day), initialValue = local.workdayHours.toFloat(), modifier = Modifier.weight(1f)) {
                            local = local.copy(workdayHours = it.toDouble())
                        }
                    }
                    DraftNumberField(stableKey = "breaks", label = stringResource(R.string.set_break_hours), initialValue = local.breakHoursPerDay.toFloat(), modifier = Modifier.fillMaxWidth()) {
                        local = local.copy(breakHoursPerDay = it.toDouble())
                    }
                    Text(
                        stringResource(
                            R.string.set_break_note,
                            "%.1f".format((local.workdayHours - local.breakHoursPerDay).coerceAtLeast(1.0))
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        DraftNumberField(stableKey = "gatehrs", label = stringResource(R.string.set_hours_per_gate), initialValue = local.hoursPerGate.toFloat(), modifier = Modifier.weight(1f)) {
                            local = local.copy(hoursPerGate = it.toDouble())
                        }
                        DraftNumberField(stableKey = "cornerhrs", label = stringResource(R.string.set_hours_per_corner), initialValue = local.hoursPerCorner.toFloat(), modifier = Modifier.weight(1f)) {
                            local = local.copy(hoursPerCorner = it.toDouble())
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        DraftNumberField(stableKey = "treehrs", label = stringResource(R.string.set_hours_per_tree), initialValue = local.hoursPerTree.toFloat(), modifier = Modifier.weight(1f)) {
                            local = local.copy(hoursPerTree = it.toDouble())
                        }
                        DraftNumberField(stableKey = "obshrs", label = stringResource(R.string.set_hours_per_obstacle), initialValue = local.hoursPerObstacle.toFloat(), modifier = Modifier.weight(1f)) {
                            local = local.copy(hoursPerObstacle = it.toDouble())
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        DraftNumberField(stableKey = "setuphrs", label = stringResource(R.string.set_setup_hours), initialValue = local.setupHours.toFloat(), modifier = Modifier.weight(1f)) {
                            local = local.copy(setupHours = it.toDouble())
                        }
                        DraftNumberField(stableKey = "teardownhrs", label = stringResource(R.string.set_teardown_hrs_per_ft), initialValue = local.teardownHoursPerFoot.toFloat(), modifier = Modifier.weight(1f)) {
                            local = local.copy(teardownHoursPerFoot = it.toDouble())
                        }
                    }
                    Text(
                        stringResource(R.string.set_trees_note),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            SettingsCardId.ORDERING -> {
                SectionCard(stringResource(R.string.set_ordering), icon = Icons.Filled.LocalShipping, scope = SettingScope.COMPANY) {
                    Text(stringResource(R.string.set_ordering_explain), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    val selectedManufacturer = manufacturers.firstOrNull { it.id == local.preferredManufacturerId }
                    ExposedDropdownMenuBox(expanded = manufacturerMenuExpanded, onExpandedChange = { manufacturerMenuExpanded = it }) {
                        OutlinedTextField(
                            value = selectedManufacturer?.name ?: stringResource(R.string.set_none_selected), onValueChange = {}, readOnly = true,
                            label = { Text(stringResource(R.string.set_preferred_manufacturer)) },
                            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = manufacturerMenuExpanded) },
                            modifier = Modifier.fillMaxWidth().menuAnchor()
                        )
                        DropdownMenu(expanded = manufacturerMenuExpanded, onDismissRequest = { manufacturerMenuExpanded = false }) {
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.set_none_selected)) },
                                onClick = { local = local.copy(preferredManufacturerId = 0L); manufacturerMenuExpanded = false }
                            )
                            manufacturers.forEach { m ->
                                DropdownMenuItem(text = { Text(m.name) }, onClick = { local = local.copy(preferredManufacturerId = m.id); manufacturerMenuExpanded = false })
                            }
                        }
                    }
                    OutlinedButton(onClick = onOpenManufacturers, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.set_manage_manufacturers))
                    }
                    DraftTextField(
                        stableKey = "order_tmpl", initialValue = local.orderEmailTemplate,
                        label = stringResource(R.string.set_order_template), minLines = 5, modifier = Modifier.fillMaxWidth()
                    ) { local = local.copy(orderEmailTemplate = it) }
                    Text(
                        stringResource(R.string.set_order_placeholders),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    DraftTextField(
                        stableKey = "hoa_tmpl", initialValue = local.hoaEmailTemplate,
                        label = stringResource(R.string.set_hoa_template), minLines = 5, modifier = Modifier.fillMaxWidth()
                    ) { local = local.copy(hoaEmailTemplate = it) }
                    Text(
                        stringResource(R.string.set_hoa_placeholders),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            SettingsCardId.PAYMENT_METHODS -> {
                // "How customers can pay you" -- the office has had this since
                // 1 October and he asked for it on the phone too ("Leave it in
                // app and the website to add the payment methods"). Same key in
                // company_settings, same RPC, no second store. The card hides
                // itself for anyone without SEE_MONEY: a wire routing number is
                // money, and the database refuses the row to a crew login
                // anyway. See PaymentMethodsPanel.kt.
                PaymentMethodsCard(editable = editable)
            }
            SettingsCardId.REVIEW_REQUESTS -> {
                SectionCard(stringResource(R.string.set_review_requests), icon = Icons.Filled.Star, scope = SettingScope.COMPANY) {
                    DraftTextField(
                        stableKey = "review_tmpl", initialValue = local.reviewRequestTemplate,
                        label = stringResource(R.string.set_review_template), minLines = 3, modifier = Modifier.fillMaxWidth()
                    ) { local = local.copy(reviewRequestTemplate = it) }
                    Text(
                        stringResource(R.string.set_review_placeholders),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            SettingsCardId.SECURITY -> {
                SectionCard(stringResource(R.string.set_security), icon = Icons.Filled.Lock, scope = SettingScope.THIS_PHONE) {
                    Text(
                        stringResource(R.string.set_security_explain),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    val autoLockNever = stringResource(R.string.set_auto_lock_never)
                    val autoLockOneMinute = stringResource(R.string.set_auto_lock_one_minute)
                    SettingsEnumDropdown(
                        stringResource(R.string.set_auto_lock_after),
                        listOf(0, 1, 5, 15, 30, 60),
                        local.autoLockMinutes,
                        {
                            when (it) {
                                0 -> autoLockNever
                                1 -> autoLockOneMinute
                                else -> context.getString(R.string.set_auto_lock_minutes, it)
                            }
                        }
                    ) { local = local.copy(autoLockMinutes = it) }

                    val biometricReady = remember { com.fenceestimator.app.ui.lock.biometricAvailable(context) }
                    if (biometricReady) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.set_biometric_unlock), modifier = Modifier.weight(1f))
                            androidx.compose.material3.Switch(
                                checked = local.biometricUnlockEnabled,
                                onCheckedChange = { local = local.copy(biometricUnlockEnabled = it) }
                            )
                        }
                        Text(
                            stringResource(R.string.set_biometric_fallback),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    } else {
                        Text(
                            stringResource(R.string.set_biometric_unavailable),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
            SettingsCardId.EXPORT -> {
                SectionCard(stringResource(R.string.set_export_title), icon = Icons.Filled.FileDownload) {
                    Text(
                        stringResource(R.string.set_export_explain),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Text(
                        stringResource(R.string.set_records_yours),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Button(
                        onClick = {
                            val name = "fenceflow_export_${SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())}.zip"
                            fullExportLauncher.launch(name)
                        },
                        enabled = !exporting,
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(stringResource(if (exporting) R.string.set_exporting else R.string.set_export_everything)) }

                    HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))

                    Text(
                        stringResource(R.string.set_expenses_csv_explain),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    OutlinedButton(
                        onClick = {
                            val name = "fence_flow_expenses_${SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())}.csv"
                            csvLauncher.launch(name)
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(stringResource(R.string.set_export_expenses_csv)) }
                }
            }
            SettingsCardId.BACKUP -> {
                SectionCard(stringResource(R.string.settings_backup), icon = Icons.Filled.Backup) {
                    Text(
                        stringResource(R.string.set_backup_explain),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Button(
                        onClick = {
                            val name = "fence_estimator_backup_${SimpleDateFormat("yyyy-MM-dd_HHmm", Locale.US).format(Date())}.db"
                            backupLauncher.launch(name)
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(stringResource(R.string.settings_backup_now)) }
                    OutlinedButton(onClick = { restoreLauncher.launch(arrayOf("*/*")) }, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.settings_restore))
                    }
                }
            }
            SettingsCardId.HELP_FEEDBACK -> {
                SectionCard(stringResource(R.string.settings_help_feedback), icon = Icons.Filled.HelpOutline) {
                    OutlinedButton(onClick = onOpenHelp, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.set_how_to_use))
                    }
                    OutlinedButton(onClick = onOpenFeedback, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.set_send_suggestion))
                    }
                }
            }
        }
    }

    // SEARCH: what each card is found by (its title, its group, and the words
    // for what is inside it), and the cards the box keeps. See SettingsSearch.
    // The payment card draws nothing for a login without money or settings
    // rights (PaymentMethodsCard's own gate), so it is not something a search
    // may say it found.
    var query by rememberSaveable { mutableStateOf("") }
    val paymentCardDraws = session.canSeeMoney && session.canEditCatalogAndSettings
    val searchable = SettingsCardId.values().filter {
        it != SettingsCardId.PAYMENT_METHODS || paymentCardDraws
    }.map { id ->
        id to listOf(
            stringResource(SettingsSearch.titleRes(id)),
            id.group?.let { stringResource(it.titleRes) }.orEmpty(),
            stringResource(SettingsSearch.searchWordsRes(id))
        ).joinToString(" ")
    }
    val shown = SettingsSearch.matches(query, searchable).toSet()

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.settings_title)) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back)) } }
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxWidth().padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            item(key = "search") {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    singleLine = true,
                    placeholder = { Text(stringResource(R.string.set_search_hint)) },
                    leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                    trailingIcon = {
                        if (query.isNotEmpty()) {
                            IconButton(onClick = { query = "" }) {
                                Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.set_search_clear))
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                )
            }
            if (shown.isEmpty()) {
                item(key = "search-none") {
                    Text(
                        stringResource(R.string.set_search_none, query.trim()),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            // The office's six groups, in the office's order, each with its
            // own cards under it. A group with nothing in it draws no
            // heading: dashboard.html's syncSettingsSubtabs() hides an empty
            // sub-tab for the same reason, and a heading over nothing is the
            // same broken promise. A search that keeps none of a group's
            // cards empties it the same way.
            SettingsGroup.values().forEach { group ->
                val inGroup = SettingsCardId.values().filter { it.group == group && it in shown }
                if (inGroup.isEmpty()) return@forEach
                item(key = "group-${group.name}") { GroupHeading(stringResource(group.titleRes)) }
                inGroup.forEach { id ->
                    item(key = id.name) { renderCard(id) }
                }
            }

            // THE FOOTER: not settings. Help and Feedback link out of this
            // screen and store nothing (the office keeps help in its header
            // menu, outside the six sub-tabs too), Save is this screen's own
            // control, and the version line is for whoever is reading a bug
            // report.
            SettingsCardId.values().filter { it.group == null && it in shown }.forEach { id ->
                item(key = id.name) { renderCard(id) }
            }
            item {
                // Saving is the end of the job, so leave. Sitting on the same
                // screen afterwards reads as "did that work?" and invites a
                // second press.
                Button(
                    onClick = { viewModel.save(local, lastSaved); onBack() },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(stringResource(R.string.settings_save))
                }
            }
            item {
                // Quiet, at the very bottom, but findable. Worth having when
                // somebody reports a problem: the first useful question is
                // always which build they are on.
                //
                // The build number is shown as well as the name because the
                // number is what the update check actually compares.
                Text(
                    stringResource(
                        R.string.set_version_line,
                        com.fenceestimator.app.BuildConfig.VERSION_NAME,
                        com.fenceestimator.app.BuildConfig.VERSION_CODE
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 4.dp),
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center
                )

                // Asking for an update by hand, because the automatic ask has
                // exactly one chance to work.
                //
                // It runs when the app's process starts -- and swiping an app
                // out of the recents list usually does not end its process, so
                // "close it and open it again" quietly does nothing and the
                // prompt never comes. Somebody who has been told there is a
                // fix waiting needs a way to go and get it that does not
                // depend on guessing how Android feels about their process.
                // Only where the app actually updates itself. In a Play build
                // the Store owns updates, and a button that always answers
                // "you are up to date" is worse than no button.
                if (com.fenceestimator.app.BuildConfig.SELF_UPDATE) {
                    UpdateCheckRow(
                        modifier = Modifier.fillMaxWidth().padding(bottom = 24.dp)
                    )
                }
            }
}
    }

    showRestoreWarning?.let { uri ->
        AlertDialog(
            onDismissRequest = { showRestoreWarning = null },
            title = { Text(stringResource(R.string.set_restore_title)) },
            text = { Text(stringResource(R.string.set_restore_text)) },
            confirmButton = {
                Button(onClick = {
                    showRestoreWarning = null
                    coroutineScope.launch {
                        val result = BackupManager.restore(context, uri)
                        if (result.isSuccess) showRestoreComplete = true
                        else snackbarHostState.showSnackbar(failedWith(R.string.set_restore_failed, result.exceptionOrNull()).resolve(context))
                    }
                }) { Text(stringResource(R.string.set_restore_button)) }
            },
            dismissButton = { OutlinedButton(onClick = { showRestoreWarning = null }) { Text(stringResource(R.string.action_cancel)) } }
        )
    }

    if (showRestoreComplete) {
        AlertDialog(
            onDismissRequest = { },
            title = { Text(stringResource(R.string.set_restore_complete_title)) },
            text = { Text(stringResource(R.string.set_restore_complete_text)) },
            confirmButton = { Button(onClick = { showRestoreComplete = false }) { Text(stringResource(R.string.set_ok)) } }
        )
    }

    editingTier?.let { tier ->
        EditTierDialog(
            tier = tier,
            onSave = { viewModel.saveTier(it, opened = tier); editingTier = null },
            onDelete = { viewModel.deleteTier(tier); editingTier = null },
            onDismiss = { editingTier = null }
        )
    }
    if (showNewTier) {
        EditTierDialog(
            tier = PricingTier(sortOrder = pricingTiers.size),
            onSave = { viewModel.saveTier(it); showNewTier = false },
            onDelete = { showNewTier = false },
            onDismiss = { showNewTier = false }
        )
    }
    if (showCopyStartingTiersConfirm) {
        AlertDialog(
            onDismissRequest = { showCopyStartingTiersConfirm = false },
            title = { Text(stringResource(R.string.set_copy_starting_tiers)) },
            text = { Text(stringResource(R.string.set_copy_starting_tiers_confirm)) },
            confirmButton = {
                Button(onClick = {
                    showCopyStartingTiersConfirm = false
                    viewModel.copyStartingTiers()
                }) { Text(stringResource(R.string.cat_copy_starting_list_confirm_action)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { showCopyStartingTiersConfirm = false }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }
    if (showResetContractTerms) {
        // Confirmed, because this editor saves itself about a second after you
        // stop typing and there is no undo on this screen: replacing the box
        // outright takes a company's own terms with it.
        AlertDialog(
            onDismissRequest = { showResetContractTerms = false },
            title = { Text(stringResource(R.string.set_contract_terms_reset)) },
            text = { Text(stringResource(R.string.set_contract_terms_reset_confirm)) },
            confirmButton = {
                Button(onClick = {
                    showResetContractTerms = false
                    local = local.copy(
                        contractTerms = com.fenceestimator.app.data.defaultContractTermsFor(local.language)
                    )
                }) { Text(stringResource(R.string.set_contract_terms_reset_action)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { showResetContractTerms = false }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }
}

/**
 * Every settings section collapses.
 *
 * Fourteen sections open at once is several screens of scrolling to reach the
 * one you want, and the thing you came for is buried among thirteen things you
 * did not. Closed by default, remembered while the screen is open, with a
 * one-line summary so a shut section still tells you what is inside.
 *
 * Internal rather than private because PersonalSettingsScreen is built from
 * the same pieces -- two settings screens that looked different would read as
 * two different apps. The same goes for the three helpers further down.
 */
/**
 * WHERE A SETTING LIVES: on the handset in somebody's hand, or in the company
 * account every phone on the business shares.
 *
 * Settings is two kinds of thing wearing one coat, and nothing on screen said
 * which was which. Business name, tax rate, labour rate, the tools list and
 * the order template follow the COMPANY -- save them and a second phone or a
 * reinstall gets them. Theme, language, auto-lock, biometric unlock, the home
 * screen's cards and the contract terms belong to THIS PHONE and are
 * deliberately never pushed: SettingsSync's own header says so of theme and
 * language, and the sync has no field at all for the rest.
 *
 * Both directions of the confusion cost something. Change the theme on the
 * owner's phone, find the foreman's unchanged, and sync looks broken. Type
 * contract terms on one phone and assume every phone has them, and a contract
 * goes out from the second phone with the shipped placeholder wording still
 * in it -- which is why the contract-terms card already said this in a
 * sentence of its own before there was a badge to say it in two words.
 *
 * THIS IS A STATEMENT OF SCOPE, NOT OF SYNC HEALTH. Whether the last push
 * actually reached the company is a different question, and the save already
 * answers it: SettingsViewModel.save asks the Result that SettingsSync.push
 * hands back and says "saved on this phone only" when it failed. The badge
 * says where the setting belongs; the snackbar says what happened to it.
 *
 * Pinned by tests/a242-every-settings-section-says-where-it-lives.test.mjs,
 * which also holds the badges to CloudSettings' real field list -- so adding
 * a field to the sync without moving its badge goes red.
 */
internal enum class SettingScope { THIS_PHONE, COMPANY }

/**
 * The badge itself: two words under the section title, quiet enough to be
 * ignored by somebody who already knows and present every time for somebody
 * who does not.
 *
 * Under the title rather than beside it, so a long title in Spanish or French
 * cannot push it off the row, and shown whether the card is open or shut --
 * the question "will this follow me to the other phone?" is asked while
 * looking at the list, not only once the card is open.
 */
/**
 * THE SIX GROUPS SETTINGS IS CUT INTO, AND THEY ARE THE OFFICE'S SIX.
 *
 * dashboard.html wrote the diagnosis for both halves of this product:
 * seventeen headings in one scroll, so everything was findable and nothing
 * was found. It answered with six sub-tabs. This screen
 * had five headings of its own, with different names and a different
 * division, so an owner who set the business up at a desk and then changed
 * one thing in the van was hunting twice for one setting.
 *
 * [webId] is the office's own `data-set-go` value, and it is here so the
 * match is checkable rather than claimed: SettingsGroupsTest reads the six
 * ids out of the shipped office page and compares them with these.
 */
internal enum class SettingsGroup(val webId: String, val titleRes: Int) {
    BRAND("brand", R.string.fsp_set_group_brand),
    LOOK("look", R.string.fsp_set_group_look),
    EST("est", R.string.fsp_set_group_est),
    PAY("pay", R.string.fsp_set_group_pay),
    MAIL("mail", R.string.fsp_set_group_mail),
    ALERTS("alerts", R.string.fsp_set_group_alerts),
}

/**
 * Every card on the settings screen, and the one group it appears in.
 *
 * The group is a PROPERTY of the card rather than a position in the list,
 * which is what makes "every setting is in exactly one group" a fact about
 * the type instead of a thing to check by eye. A setting the owner cannot
 * find is a setting he reports as missing, and this screen is long enough
 * that a card drawn under the wrong heading is effectively gone.
 *
 * A null group means the card is not a setting at all: see HELP_FEEDBACK.
 * SettingsGroupsTest holds that list to exactly the cards that say why.
 *
 * WHERE THE PHONE AND THE OFFICE DIFFER, because they are not the same
 * product: the office's `brand` group also holds its get-a-quote page and
 * its setup reminders, which the phone does not have; its `alerts` group
 * holds alert preferences, which live on the phone's personal settings
 * screen. The phone's auto-lock and biometric unlock have no office
 * equivalent at all and sit under Alerts & data, with Export and Backup,
 * because what they protect is the data on this handset.
 */
internal enum class SettingsCardId(val group: SettingsGroup?) {
    BUSINESS_PROFILE(SettingsGroup.BRAND),
    CONTRACT_TERMS(SettingsGroup.BRAND),
    ACCOUNT_AND_TEAM(SettingsGroup.BRAND),
    APPEARANCE(SettingsGroup.LOOK),
    HOME_SCREEN(SettingsGroup.LOOK),
    CREW_VIEW(SettingsGroup.LOOK),
    JOB_DEFAULTS(SettingsGroup.EST),
    PRICING_TIERS(SettingsGroup.EST),
    TOOLS_AND_MATERIALS(SettingsGroup.EST),
    CREW_SPEED(SettingsGroup.EST),
    ORDERING(SettingsGroup.EST),
    PAYMENT_METHODS(SettingsGroup.PAY),
    REVIEW_REQUESTS(SettingsGroup.MAIL),
    SECURITY(SettingsGroup.ALERTS),
    EXPORT(SettingsGroup.ALERTS),
    BACKUP(SettingsGroup.ALERTS),
    /**
     * Help and Feedback: two buttons out of this screen, storing nothing.
     * In the footer with Save and the version line, which is also where the
     * office keeps help -- in its header menu, outside the six sub-tabs.
     */
    HELP_FEEDBACK(null),
}

/** One thing the crew's job screen shows. The whole row is the switch. */
@Composable
private fun CrewSeesRow(title: Int, note: Int, on: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth()
            .toggleable(
                value = on,
                enabled = enabled,
                role = androidx.compose.ui.semantics.Role.Switch,
                onValueChange = onChange
            )
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.weight(1f)) {
            Text(stringResource(title), style = MaterialTheme.typography.bodyMedium)
            Text(
                stringResource(note),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        androidx.compose.material3.Switch(checked = on, onCheckedChange = null, enabled = enabled)
    }
}

@Composable
private fun ScopeBadge(scope: SettingScope) {
    val company = scope == SettingScope.COMPANY
    Text(
        stringResource(
            if (company) R.string.set_scope_company else R.string.set_scope_this_phone
        ),
        style = MaterialTheme.typography.labelSmall,
        fontWeight = FontWeight.Medium,
        // Colour helps the eye group them down a long list, but it is never
        // the only difference -- the two read differently in words, so this
        // still works for anyone who cannot tell the two colours apart.
        color = if (company) MaterialTheme.colorScheme.primary
                else MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier
            .background(
                MaterialTheme.colorScheme.surfaceVariant,
                androidx.compose.foundation.shape.RoundedCornerShape(6.dp)
            )
            .padding(horizontal = 6.dp, vertical = 1.dp)
    )
}

@Composable
internal fun SectionCard(
    title: String,
    subtitle: String = "",
    startExpanded: Boolean = false,
    icon: androidx.compose.ui.graphics.vector.ImageVector? = null,
    /**
     * Whether what is inside this card stays on this phone or follows the
     * company account. See [SettingScope].
     *
     * Null means the card holds no setting to place -- an action like Export
     * or Backup, a link out to Help, or a row that only says where a control
     * has moved to. A badge on one of those would promise a preference that
     * is not there. a242 keeps the list of those honest: every null is named
     * in its EXEMPT map with a reason.
     */
    scope: SettingScope? = null,
    /**
     * Something in this card wants attention. The card stays SHUT and says so
     * in red on its own header -- the tile and the subtitle both.
     *
     * Opening a card to raise an alarm is the thing this replaces. Contract
     * terms opened itself whenever the terms still carried the replace-me
     * block, which put a twelve-line editor and four paragraphs of notes in
     * the middle of Settings every single time anybody scrolled past. A red
     * closed row says the same thing in one line and costs nothing to scroll
     * by; the person who wants it opens it.
     */
    alert: Boolean = false,
    content: @Composable () -> Unit
) {
    var expanded by rememberSaveable(title) { mutableStateOf(startExpanded) }
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = androidx.compose.foundation.shape.RoundedCornerShape(14.dp),
        colors = androidx.compose.material3.CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface
        ),
        elevation = androidx.compose.material3.CardDefaults.cardElevation(
            defaultElevation = if (expanded) 3.dp else 1.dp
        )
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                Modifier.fillMaxWidth().clickable { expanded = !expanded },
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (icon != null) {
                    // A tinted square rather than a bare glyph: at a glance the
                    // eye finds the row it wants by shape and colour instead of
                    // reading fourteen near-identical headings.
                    Box(
                        Modifier
                            .padding(end = 12.dp)
                            .size(36.dp)
                            .background(
                                if (alert) MaterialTheme.colorScheme.errorContainer
                                else MaterialTheme.colorScheme.secondaryContainer,
                                androidx.compose.foundation.shape.RoundedCornerShape(10.dp)
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            icon,
                            contentDescription = null,
                            tint = if (alert) MaterialTheme.colorScheme.onErrorContainer
                                   else MaterialTheme.colorScheme.onSecondaryContainer,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
                Column(Modifier.weight(1f)) {
                    Text(
                        title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    if (scope != null) {
                        Spacer(Modifier.height(3.dp))
                        ScopeBadge(scope)
                    }
                    // The subtitle is the alarm, so it is shown while the card
                    // is SHUT -- which is the only state it can be seen in.
                    if (!expanded && subtitle.isNotBlank()) {
                        Text(
                            subtitle,
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = if (alert) FontWeight.SemiBold else FontWeight.Normal,
                            color = if (alert) MaterialTheme.colorScheme.error
                                    else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                Icon(
                    if (expanded) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown,
                    contentDescription = if (expanded) stringResource(R.string.set_collapse_section, title) else stringResource(R.string.set_expand_section, title),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (expanded) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                content()
            }
        }
    }
}

/**
 * A measurement that is nearly always one of a handful of trade sizes, but
 * must never be forced to be.
 *
 * Panel width, panel height and post spacing were plain number boxes, which
 * meant typing 6 every time for the size every job uses. They are a list now.
 * The list is NOT a closed set, for two reasons that are the whole design:
 *
 *  * a value already saved that is not on the list is added to it, at the top,
 *    so opening Settings can never change a number that was there. A dropdown
 *    whose selected item is not among its options snaps to one that is, which
 *    would silently re-price every job built from these defaults.
 *  * Other hands the same typed box back. A seven-and-a-half-foot panel is
 *    unusual, not wrong, and an app that cannot express it is an app somebody
 *    works around.
 */
@Composable
private fun SettingsMeasureField(
    stableKey: String,
    label: String,
    value: Float,
    options: List<Float>,
    modifier: Modifier = Modifier,
    onValueChange: (Float) -> Unit
) {
    // The list this field actually offers: the standard sizes, plus whatever is
    // already saved if that is not one of them.
    val choices = remember(options, value) {
        if (options.any { kotlin.math.abs(it - value) < 0.0001f }) options
        else listOf(value) + options
    }
    // Always opens as the dropdown, never as a text box: an off-list value is
    // handled by putting it IN the list above, not by presenting a keyboard to
    // someone who only wanted to read what is set. Keyed on stableKey alone and
    // not on value, so choosing a size does not bounce the field back out of the
    // list it was just used to pick from.
    var typing by remember(stableKey) { mutableStateOf(false) }
    // Resolved out here, not inside display(): display is a plain lambda, and
    // stringResource can only be called from a composable.
    val otherLabel = stringResource(R.string.set_measure_other)
    val context = androidx.compose.ui.platform.LocalContext.current

    if (typing) {
        Column(modifier) {
            DraftNumberField(
                stableKey = stableKey + "-typed",
                label = label,
                initialValue = value,
                modifier = Modifier.fillMaxWidth()
            ) { onValueChange(it) }
            TextButton(onClick = { typing = false }) {
                Text(stringResource(R.string.set_measure_pick_size))
            }
        }
    } else {
        // null is a sentinel, not a size: it means let me type one instead.
        val items: List<Float?> = choices + listOf(null)
        SettingsEnumDropdown(
            label = label,
            options = items,
            selected = value as Float?,
            display = { v ->
                if (v == null) otherLabel
                else context.getString(R.string.set_measure_feet, formatFeet(v))
            },
            modifier = modifier
        ) { picked ->
            if (picked == null) typing = true else onValueChange(picked)
        }
    }
}

/** 6, not 6.0; 7.5 stays 7.5. Same rule DraftNumberField shows a number by. */
private fun formatFeet(v: Float): String =
    if (v % 1f == 0f) v.toInt().toString() else v.toString()

/**
 * The sizes offered, chosen with March on 24 September from what the trade
 * uses AND from every value already in his own jobs (width 6, height 4 and 6,
 * spacing 6 and 8 -- all present below). A value missing from these lists is
 * not lost: see SettingsMeasureField.
 */
private val PANEL_WIDTH_OPTIONS_FT = listOf(4f, 6f, 8f)
private val PANEL_HEIGHT_OPTIONS_FT = listOf(3f, 4f, 5f, 6f, 8f)
private val POST_SPACING_OPTIONS_FT = listOf(6f, 8f, 10f)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun <T> SettingsEnumDropdown(
    label: String,
    options: List<T>,
    selected: T,
    display: (T) -> String,
    /**
     * Defaulted so the theme, language and auto-lock dropdowns that were here
     * first need no change. It exists because the measurement fields below sit
     * two to a Row under weight(1f), and a control that insists on the full
     * width pushes its neighbour off the screen.
     */
    modifier: Modifier = Modifier.fillMaxWidth(),
    onSelect: (T) -> Unit
) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { expanded = it },
        modifier = modifier
    ) {
        OutlinedTextField(
            value = display(selected), onValueChange = {}, readOnly = true,
            label = { Text(label) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier.fillMaxWidth().menuAnchor()
        )
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEach { option ->
                DropdownMenuItem(text = { Text(display(option)) }, onClick = { onSelect(option); expanded = false })
            }
        }
    }
}

@Composable
private fun EditTierDialog(
    tier: PricingTier,
    onSave: (PricingTier) -> Unit,
    onDelete: () -> Unit,
    onDismiss: () -> Unit
) {
    var name by remember { mutableStateOf(tier.name) }
    var laborRate by remember { mutableStateOf(tier.laborRatePerFt.toString()) }
    var laborFlat by remember { mutableStateOf(tier.laborFlatFee.toString()) }
    var markup by remember { mutableStateOf(tier.markupPercent.toString()) }
    // The trash icon sat next to Cancel with nothing between a tap and the
    // tier being gone, and any job priced on this tier keeps its own numbers
    // but loses the tier that produced them. Pricing tiers don't show up on
    // Deleted Items, so this one really is gone -- said plainly, not implied
    // as safe. Only reachable when tier.id != 0L, i.e. never for a brand-new
    // tier that was never saved.
    var confirmingDelete by remember { mutableStateOf(false) }
    var discount by remember { mutableStateOf(tier.discountPercent.toString()) }
    val typed = listOf(laborRate, laborFlat, markup, discount).map { com.fenceestimator.app.ui.components.typedAmount(it) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(if (tier.id == 0L) R.string.set_new_tier else R.string.set_edit_tier)) },
        text = {
            Column {
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text(stringResource(R.string.set_tier_name)) },
                    supportingText = if (name.isBlank()) { { Text(stringResource(R.string.num_name_needed)) } } else null,
                    modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = laborRate, onValueChange = { laborRate = it }, label = { Text(stringResource(R.string.set_tier_labor_per_ft)) }, isError = typed[0] == null, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = laborFlat, onValueChange = { laborFlat = it }, label = { Text(stringResource(R.string.set_tier_labor_flat)) }, isError = typed[1] == null, modifier = Modifier.weight(1f))
                }
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = markup, onValueChange = { markup = it }, label = { Text(stringResource(R.string.set_tier_markup)) }, isError = typed[2] == null, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = discount, onValueChange = { discount = it }, label = { Text(stringResource(R.string.set_tier_discount)) }, isError = typed[3] == null, modifier = Modifier.weight(1f))
                }
                if (null in typed) Text(
                    stringResource(R.string.num_amount_refused),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error
                )
            }
        },
        confirmButton = {
            Button(enabled = name.isNotBlank() && null !in typed, onClick = {
                onSave(
                    tier.copy(
                        name = name.trim(),
                        laborRatePerFt = typed[0] ?: tier.laborRatePerFt,
                        laborFlatFee = typed[1] ?: tier.laborFlatFee,
                        markupPercent = typed[2] ?: tier.markupPercent,
                        discountPercent = typed[3] ?: tier.discountPercent
                    )
                )
            }) { Text(stringResource(R.string.action_save)) }
        },
        dismissButton = {
            Row {
                if (tier.id != 0L) {
                    OutlinedButton(onClick = { confirmingDelete = true }) { Icon(Icons.Filled.Delete, contentDescription = stringResource(R.string.action_delete)) }
                    Spacer(Modifier.width(8.dp))
                }
                OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) }
            }
        }
    )

    if (confirmingDelete) {
        AlertDialog(
            onDismissRequest = { confirmingDelete = false },
            title = { Text(stringResource(R.string.set_delete_tier_title)) },
            text = { Text(stringResource(R.string.set_delete_tier_body, tier.name.ifBlank { stringResource(R.string.set_this_tier) })) },
            confirmButton = {
                Button(onClick = { confirmingDelete = false; onDelete() }) { Text(stringResource(R.string.action_delete)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { confirmingDelete = false }) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }
}

/**
 * "Check for updates", and the whole update in one place if there is one.
 *
 * The automatic check happens once, when the app's process starts. Swiping an
 * app off the recents list usually leaves the process running, so being told
 * to "close it and open it again" can do nothing at all, several times in a
 * row, while a fix sits on the server. This asks on demand and says plainly
 * what came back -- including when the answer is that you are already current,
 * which is worth hearing rather than being left to wonder.
 */
@Composable
internal fun UpdateCheckRow(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var checking by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<String?>(null) }
    var found by remember {
        mutableStateOf<com.fenceestimator.app.cloud.AppRelease?>(null)
    }
    var progress by remember {
        mutableStateOf<com.fenceestimator.app.cloud.ApkUpdater.Progress?>(null)
    }

    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        OutlinedButton(
            enabled = !checking,
            onClick = {
                scope.launch {
                    checking = true
                    note = null
                    val result = runCatching {
                        com.fenceestimator.app.cloud.UpdateChecker.checkNow()
                    }.getOrElse { com.fenceestimator.app.cloud.UpdateChecker.CheckResult.CouldNotCheck }
                    checking = false
                    when (result) {
                        is com.fenceestimator.app.cloud.UpdateChecker.CheckResult.Available ->
                            found = result.release
                        com.fenceestimator.app.cloud.UpdateChecker.CheckResult.UpToDate ->
                            note = context.getString(R.string.set_update_current)
                        // Never "you are up to date" -- it did not find out.
                        com.fenceestimator.app.cloud.UpdateChecker.CheckResult.CouldNotCheck ->
                            note = context.getString(R.string.set_update_unreachable)
                    }
                }
            }
        ) {
            Text(
                stringResource(
                    if (checking) R.string.set_update_checking else R.string.set_update_check
                )
            )
        }
        note?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp)
            )
        }
    }

    found?.let { release ->
        com.fenceestimator.app.ui.onboarding.UpdateAvailableDialog(
            release = release,
            progress = progress,
            onDownload = {
                scope.launch {
                    progress = com.fenceestimator.app.cloud.ApkUpdater.Progress.Downloading(0)
                    val apk = com.fenceestimator.app.cloud.ApkUpdater.download(
                        context, release.downloadUrl
                    ) { p -> progress = p }
                    if (apk != null) {
                        progress = com.fenceestimator.app.cloud.ApkUpdater.Progress.Installing
                        com.fenceestimator.app.cloud.ApkUpdater.install(context, apk)
                    }
                }
            },
            onOpenInBrowser = {
                val opened = runCatching {
                    context.startActivity(
                        android.content.Intent(
                            android.content.Intent.ACTION_VIEW,
                            android.net.Uri.parse(release.downloadUrl)
                        )
                    )
                }
                // A device with no browser at all used to fail here with
                // nothing on screen -- the dialog just closed and the tap
                // appeared to have done nothing.
                if (opened.isFailure) {
                    android.widget.Toast.makeText(
                        context, context.getString(R.string.set_no_browser), android.widget.Toast.LENGTH_SHORT
                    ).show()
                }
                found = null
            },
            onLater = { found = null }
        )
    }
}

/**
 * The name of a group of settings.
 *
 * Fourteen cards in a row all look alike, and a screen you have to read top to
 * bottom to find one thing is a screen people stop opening. These break the
 * list into the handful of reasons somebody actually comes here: their
 * business, how work gets priced, how the app behaves, their data, and help.
 */
@Composable
internal fun GroupHeading(text: String) {
    Text(
        text.uppercase(Locale.getDefault()),
        style = MaterialTheme.typography.labelMedium,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = 0.8.sp,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier.padding(start = 4.dp, top = 10.dp, bottom = 2.dp)
    )
}


/**
 * Pick, show, replace or remove the company's logo.
 *
 * Reads the cached file rather than the cloud, which is what makes this honest
 * offline: the preview is the very image a PDF made right now would carry,
 * because both read [CompanyLogo.cachedFile]. A logo uploaded at the office
 * appears here on the next session refresh, when CompanyLogo.sync downloads it.
 */
@Composable
private fun CompanyLogoRow(
    editable: Boolean,
    session: com.fenceestimator.app.cloud.SessionState,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    // The cache's own generation, so the preview re-reads the folder whenever
    // anything changes it -- this screen's upload, this screen's remove, or a
    // sync that pulled down a logo somebody set at the office.
    val generation by com.fenceestimator.app.cloud.CompanyLogo.generation.collectAsState()
    var busy by remember { mutableStateOf(false) }
    val cached = remember(generation) {
        runCatching { com.fenceestimator.app.cloud.CompanyLogo.cachedFile(context) }.getOrNull()
    }
    val bitmap = remember(cached?.absolutePath, cached?.length()) {
        cached?.let { f ->
            runCatching { android.graphics.BitmapFactory.decodeFile(f.absolutePath) }.getOrNull()
        }
    }

    val isOwner = session.signedIn &&
        session.role == com.fenceestimator.app.cloud.UserRole.OWNER &&
        !session.companyId.isNullOrBlank()
    val canChange = editable && isOwner && !busy

    val wrongType = stringResource(R.string.set_logo_wrong_type)
    val unreadable = stringResource(R.string.set_logo_unreadable)
    val savedMsg = stringResource(R.string.set_logo_saved)
    val removedMsg = stringResource(R.string.set_logo_removed)

    fun say(text: String) {
        android.widget.Toast.makeText(context, text, android.widget.Toast.LENGTH_LONG).show()
    }

    fun answer(result: com.fenceestimator.app.cloud.CompanyLogo.Upload, onOk: String) {
        when (result) {
            is com.fenceestimator.app.cloud.CompanyLogo.Upload.Saved -> {
                // No local counter to bump: CompanyLogo bumps the shared one
                // when the cached file actually changes, which is also what
                // tells the app's own header to look again.
                say(onOk)
            }
            is com.fenceestimator.app.cloud.CompanyLogo.Upload.Failed ->
                say(context.getString(result.reasonRes))
            is com.fenceestimator.app.cloud.CompanyLogo.Upload.FailedWith ->
                say(result.why.take(160))
        }
    }

    // What the crop dialog is working on, or null when it is closed. Held as
    // the decoded bitmap rather than the Uri: the decode is the slow part and
    // doing it once, before the dialog opens, is the difference between a
    // dialog that appears and one that appears blank and fills in.
    var cropping by remember { mutableStateOf<android.graphics.Bitmap?>(null) }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        busy = true
        scope.launch {
            // Decoded at a working size, never whole: a twelve-megapixel photo
            // decoded in full is 48 MB of bitmap, which is how an image picker
            // becomes an out-of-memory crash on the cheapest phone on the crew.
            val bitmap = com.fenceestimator.app.ui.settings.decodeForLogo(context, uri)
            busy = false
            if (bitmap == null) say(unreadable) else cropping = bitmap
        }
    }

    // ANYTHING that comes out of the crop dialog is a PNG (or, for a solid
    // image too big as PNG, a JPEG) this app encoded, so the type is known
    // rather than taken from whatever the picker said the file was. A heic, a
    // gif or a bmp can be picked and still arrive here as a logo, which is the
    // whole reason the dialog is not optional.
    cropping?.let { bmp ->
        LogoCropDialog(
            source = bmp,
            onCancel = { cropping = null },
            onUse = { bytes, mime ->
                cropping = null
                val company = session.companyId
                if (company.isNullOrBlank()) return@LogoCropDialog
                busy = true
                scope.launch {
                    val result = com.fenceestimator.app.cloud.CompanyLogo.upload(
                        context = context, companyId = company, bytes = bytes, mimeType = mime,
                    )
                    busy = false
                    if (result is com.fenceestimator.app.cloud.CompanyLogo.Upload.Failed &&
                        result.reasonRes == R.string.set_logo_wrong_type
                    ) {
                        say(wrongType)
                    } else {
                        answer(result, savedMsg)
                    }
                }
            },
        )
    }

    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(stringResource(R.string.set_logo_label), style = MaterialTheme.typography.labelLarge)
        Text(
            stringResource(R.string.set_logo_note),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (bitmap != null) {
                // White behind it, always: a logo drawn for paper is usually
                // dark on nothing, and on a dark theme it would otherwise be
                // invisible here while printing perfectly on the PDF.
                androidx.compose.foundation.Image(
                    bitmap = bitmap.asImageBitmap(),
                    contentDescription = null,
                    contentScale = androidx.compose.ui.layout.ContentScale.Fit,
                    modifier = Modifier
                        .size(width = 120.dp, height = 48.dp)
                        .background(androidx.compose.ui.graphics.Color.White)
                        .padding(4.dp)
                )
            } else {
                Text(
                    stringResource(R.string.set_logo_none),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            OutlinedButton(onClick = { picker.launch("image/*") }, enabled = canChange) {
                Text(stringResource(
                    if (bitmap != null) R.string.set_logo_replace else R.string.set_logo_upload
                ))
            }
            if (bitmap != null) {
                OutlinedButton(
                    onClick = {
                        val company = session.companyId ?: return@OutlinedButton
                        busy = true
                        scope.launch {
                            val result = com.fenceestimator.app.cloud.CompanyLogo.remove(context, company)
                            busy = false
                            answer(result, removedMsg)
                        }
                    },
                    enabled = canChange
                ) { Text(stringResource(R.string.action_remove)) }
            }
        }
        if (!isOwner && editable) {
            Text(
                stringResource(R.string.set_logo_owner_only),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}
