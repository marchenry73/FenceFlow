package com.fenceestimator.app.ui.catalog

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Upload
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.Manufacturer
import com.fenceestimator.app.data.MaterialCategory
import com.fenceestimator.app.data.MaterialItem
import com.fenceestimator.app.data.MaterialRole
import com.fenceestimator.app.estimate.ImportMatch
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.Money
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.label
import com.fenceestimator.app.ui.components.labelRes
import com.fenceestimator.app.ui.components.resolve
import com.fenceestimator.app.ui.theme.Space
import com.fenceestimator.app.ui.theme.semantic
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.viewmodel.compose.viewModel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CatalogScreen(onBack: () -> Unit) {
    val app = currentApp()
    val viewModel: CatalogViewModel = viewModel(factory = GenericViewModelFactory { CatalogViewModel(app.repository) })
    val catalog by viewModel.catalog.collectAsState()
    val manufacturers by viewModel.manufacturers.collectAsState()
    val importMatches by viewModel.importMatches.collectAsState()
    val importError by viewModel.importError.collectAsState()
    val isImporting by viewModel.isImporting.collectAsState()
    val isCopyingStartingList by viewModel.isCopyingStartingList.collectAsState()
    var showCopyStartingListConfirm by remember { mutableStateOf(false) }
    val pricesChanged by viewModel.pricesChanged.collectAsState()
    var showPriceChange by remember { mutableStateOf(false) }

    var editingItem by remember { mutableStateOf<MaterialItem?>(null) }
    var showNewDialog by remember { mutableStateOf(false) }
    val tabs = remember { FenceType.values().toList() }
    var selectedTab by remember { mutableStateOf(FenceType.VINYL) }
    var search by remember { mutableStateOf("") }
    var showOnlyUnpriced by remember { mutableStateOf(false) }
    var showOnlyPlaceholder by remember { mutableStateOf(false) }

    // Searching looks across every fence type, not just the open tab. With
    // hundreds of items, someone typing "cedar" wants the cedar, and having to
    // guess which tab it was filed under is the whole problem with tabs.
    val searching = search.isNotBlank()
    val context = LocalContext.current
    val visibleItems = remember(catalog, manufacturers, selectedTab, search, showOnlyUnpriced, showOnlyPlaceholder) {
        val base = when {
            searching -> {
                val needle = search.trim().lowercase()
                catalog.filter {
                    it.name.lowercase().contains(needle) ||
                        it.colorOrFinish.lowercase().contains(needle) ||
                        context.getString(it.category.labelRes()).lowercase().contains(needle) ||
                        context.getString(it.fenceType.labelRes()).lowercase().contains(needle) ||
                        supplierOf(it, manufacturers)?.name?.lowercase()?.contains(needle) == true
                }
            }
            // Unpriced items are a whole-catalog problem, so this filter
            // deliberately ignores the open tab -- they need finding wherever
            // they are, not one fence type at a time.
            showOnlyPlaceholder -> catalog
            showOnlyUnpriced -> catalog
            else -> catalog.filter { it.fenceType == selectedTab }
        }
        when {
            showOnlyUnpriced -> base.filter { it.unitPrice <= 0.0 }
            showOnlyPlaceholder -> base.filter {
                it.unitPrice > 0.0 && com.fenceestimator.app.data.isPlaceholderPrice(it.sourceDoc)
            }
            else -> base
        }
    }

    // An item priced at zero is not free, it is unfilled -- and it silently
    // drags every estimate using it below cost. Worth surfacing before it is
    // quoted rather than after.
    val unpricedCount = remember(catalog) { catalog.count { it.unitPrice <= 0.0 } }
    // Priced, but with OUR number rather than this company's. A quote built
    // on these is not wrong so much as unowned: it will be close to the Tampa
    // market and nowhere near a particular supplier's account pricing.
    val placeholderCount = remember(catalog) {
        catalog.count {
            it.unitPrice > 0.0 && com.fenceestimator.app.data.isPlaceholderPrice(it.sourceDoc)
        }
    }

    val pdfPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) viewModel.importPdf(app, uri)
    }

    val message by viewModel.message.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }
    val messageText = message?.resolve()
    LaunchedEffect(message) { messageText?.let { snackbarHostState.showSnackbar(it) } }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.cat_title)) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back)) } }
            )
        },
        floatingActionButton = {
            FloatingActionButton(onClick = { pdfPicker.launch("application/pdf") }) {
                Icon(Icons.Filled.Upload, contentDescription = stringResource(R.string.cat_import_invoice_pdf))
            }
        },
        snackbarHost = { SnackbarHost(snackbarHostState) }
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            OutlinedTextField(
                value = search,
                onValueChange = { search = it },
                singleLine = true,
                label = { Text(stringResource(R.string.cat_search_all)) },
                placeholder = { Text(stringResource(R.string.cat_search_hint)) },
                leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                trailingIcon = {
                    if (searching) {
                        IconButton(onClick = { search = "" }) {
                            Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.cat_clear_search))
                        }
                    }
                },
                modifier = Modifier.fillMaxWidth().padding(horizontal = Space.lg, vertical = Space.sm)
            )

            // The tabs are meaningless while a search is filtering across all
            // of them, and leaving one highlighted suggests the results are
            // confined to it.
            if (!searching) {
                ScrollableTabRow(selectedTabIndex = tabs.indexOf(selectedTab)) {
                    tabs.forEach { type ->
                        val count = catalog.count { it.fenceType == type }
                        Tab(
                            selected = selectedTab == type,
                            onClick = { selectedTab = type },
                            text = { Text(if (count > 0) stringResource(R.string.cat_tab_with_count, type.label(), count) else type.label()) }
                        )
                    }
                }
            }
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(Space.screen),
                verticalArrangement = Arrangement.spacedBy(Space.sm)
            ) {
                if (!searching) {
                    item {
                        Text(
                            stringResource(R.string.cat_intro),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    // A brand-new company's catalog starts empty rather than
                    // pre-filled with FenceFlowApp's guesses. Say that plainly,
                    // with a way forward either direction: type items in one
                    // at a time, or copy the same starting list in explicitly
                    // -- still flagged unverified either way.
                    if (catalog.isEmpty()) {
                        item {
                            Card(
                                colors = CardDefaults.cardColors(
                                    containerColor = MaterialTheme.colorScheme.surfaceVariant
                                ),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(Space.md)) {
                                    Text(
                                        stringResource(R.string.cat_empty_title),
                                        fontWeight = FontWeight.SemiBold
                                    )
                                    Text(
                                        stringResource(R.string.cat_empty_body),
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.padding(top = Space.xs, bottom = Space.sm)
                                    )
                                    if (isCopyingStartingList) {
                                        CircularProgressIndicator(modifier = Modifier.height(20.dp))
                                    } else {
                                        OutlinedButton(
                                            onClick = { showCopyStartingListConfirm = true },
                                            modifier = Modifier.fillMaxWidth()
                                        ) {
                                            Text(stringResource(R.string.cat_copy_starting_list))
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (unpricedCount > 0) {
                        item {
                            Card(
                                onClick = { showOnlyUnpriced = !showOnlyUnpriced },
                                colors = CardDefaults.cardColors(
                                    containerColor = MaterialTheme.colorScheme.errorContainer
                                ),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(Space.md)) {
                                    Text(
                                        if (unpricedCount == 1) stringResource(R.string.cat_unpriced_one)
                                        else stringResource(R.string.cat_unpriced_many, unpricedCount),
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.colorScheme.onErrorContainer
                                    )
                                    Text(
                                        if (showOnlyUnpriced)
                                            stringResource(R.string.cat_unpriced_showing_only)
                                        else
                                            stringResource(R.string.cat_unpriced_explain),
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onErrorContainer
                                    )
                                }
                            }
                        }
                    }
                    if (placeholderCount > 0) {
                        item {
                            Card(
                                onClick = {
                                    showOnlyPlaceholder = !showOnlyPlaceholder
                                    if (showOnlyPlaceholder) showOnlyUnpriced = false
                                },
                                colors = CardDefaults.cardColors(
                                    containerColor = MaterialTheme.semantic.warningContainer
                                ),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(Space.md)) {
                                    Text(
                                        if (placeholderCount == 1)
                                            stringResource(R.string.cat_placeholder_one)
                                        else
                                            stringResource(R.string.cat_placeholder_many, placeholderCount),
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.semantic.onWarningContainer
                                    )
                                    Text(
                                        if (showOnlyPlaceholder)
                                            stringResource(R.string.cat_placeholder_showing_only)
                                        else
                                            stringResource(R.string.cat_placeholder_explain),
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.semantic.onWarningContainer
                                    )
                                }
                            }
                        }
                    }
                    item {
                        Button(onClick = { showNewDialog = true }, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.cat_add_custom_item))
                        }
                    }
                }
                if (isImporting) {
                    item {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(modifier = Modifier.height(20.dp))
                            Text("  " + stringResource(R.string.cat_reading_pdf), modifier = Modifier.padding(start = Space.sm))
                        }
                    }
                }
                if (searching) {
                    item {
                        Text(
                            if (visibleItems.isEmpty()) stringResource(R.string.cat_nothing_matches, search.trim())
                            else if (visibleItems.size == 1) stringResource(R.string.cat_match_count_one, visibleItems.size)
                            else stringResource(R.string.cat_match_count_many, visibleItems.size),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                } else if (visibleItems.isEmpty()) {
                    item {
                        Text(
                            if (showOnlyUnpriced) stringResource(R.string.cat_all_priced)
                            else stringResource(R.string.cat_no_items_for_type),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                pricesChanged?.let { done ->
                    item {
                        PricesChangedCard(done, onUndo = viewModel::undoPriceChange, onClose = viewModel::closePriceChange)
                    }
                }
                // Just above the items it is about: those on screen, be it a
                // tab, a filter or a search.
                if (visibleItems.any { it.unitPrice > 0.0 }) {
                    item {
                        OutlinedButton(onClick = { showPriceChange = true }, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.price_change_title))
                        }
                    }
                }
                items(visibleItems.groupBy { it.category }.toList(), key = { it.first }) { (category, itemsInCategory) ->
                    Column {
                        Text(
                            category.label(),
                            style = MaterialTheme.typography.titleMedium,
                            modifier = Modifier.padding(top = Space.sm, bottom = Space.xs)
                        )
                        itemsInCategory.forEach { item ->
                            // Which fence type an item belongs to is obvious
                            // from the tab, but not from a search result.
                            CatalogRow(
                                item = item,
                                manufacturers = manufacturers,
                                showFenceType = searching || showOnlyUnpriced
                            ) { editingItem = item }
                        }
                    }
                }
            }
        }
    }

    editingItem?.let { item ->
        EditItemDialog(
            item = item,
            manufacturers = manufacturers,
            onSave = { viewModel.saveItem(it, opened = item); editingItem = null },
            onDelete = { viewModel.deleteItem(item); editingItem = null },
            onDuplicateForManufacturer = { copy -> viewModel.saveItem(copy); editingItem = null },
            onDismiss = { editingItem = null }
        )
    }

    if (showNewDialog) {
        EditItemDialog(
            item = MaterialItem(category = MaterialCategory.MISC, fenceType = selectedTab, name = "", unitPrice = 0.0),
            manufacturers = manufacturers,
            onSave = { viewModel.saveItem(it); showNewDialog = false },
            onDelete = { showNewDialog = false },
            onDuplicateForManufacturer = { copy -> viewModel.saveItem(copy); showNewDialog = false },
            onDismiss = { showNewDialog = false }
        )
    }

    if (showPriceChange) {
        PriceChangeDialog(
            shown = visibleItems,
            onApply = { viewModel.changePrices(it); showPriceChange = false },
            onDismiss = { showPriceChange = false }
        )
    }

    if (showCopyStartingListConfirm) {
        AlertDialog(
            onDismissRequest = { showCopyStartingListConfirm = false },
            title = { Text(stringResource(R.string.cat_copy_starting_list)) },
            text = { Text(stringResource(R.string.cat_copy_starting_list_confirm)) },
            confirmButton = {
                Button(onClick = {
                    showCopyStartingListConfirm = false
                    viewModel.copyStartingList()
                }) { Text(stringResource(R.string.cat_copy_starting_list_confirm_action)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { showCopyStartingListConfirm = false }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }

    if (importMatches.isNotEmpty() || importError != null) {
        ImportReviewDialog(
            matches = importMatches,
            error = importError,
            onApply = { selected -> viewModel.applyImportSelections(selected) },
            onDismiss = { viewModel.clearImport() }
        )
    }
}

@Composable
private fun CatalogRow(
    item: MaterialItem,
    manufacturers: List<Manufacturer>,
    showFenceType: Boolean = false,
    onClick: () -> Unit
) {
    // The supplier THIS PHONE holds for the row (see supplierOf). Said plainly either way:
    // a row with none gets "No supplier recorded", not a gap and not the old "Default price"
    // label, which never said that no supplier was recorded.
    val supplier = supplierOf(item, manufacturers)
    val unnamedSupplier = stringResource(R.string.mfr_unnamed)
    val unpriced = item.unitPrice <= 0.0
    val size = rowSizeOf(item)
    Card(onClick = onClick, modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(Space.md),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                categoryIcon(item.category), contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.padding(end = Space.md)
            )
            Column(
                modifier = Modifier.weight(1f).padding(end = Space.sm)
            ) {
                Text(item.name, fontWeight = FontWeight.Medium)
                if (item.colorOrFinish.isNotBlank()) {
                    Text(item.colorOrFinish, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                // How big the row says it is. A PANEL or GATE_PANEL that does not say how
                // tall it is says so, in the warning colour: the engine can only choose between
                // panels of one width by height when the rows carry one.
                if (size != null) {
                    val widthPart = size.width
                    val heightPart = size.height
                    val fabricPart = size.fabricHeight
                    val sizeParts = ArrayList<String>()
                    if (widthPart != null) sizeParts.add(stringResource(R.string.cat_size_wide, widthPart))
                    if (heightPart != null) sizeParts.add(stringResource(R.string.cat_size_tall, heightPart))
                    if (size.heightMissing) sizeParts.add(stringResource(R.string.cat_size_height_missing))
                    if (fabricPart != null) sizeParts.add(stringResource(R.string.cat_size_tall, fabricPart))
                    if (sizeParts.isNotEmpty()) {
                        Text(
                            sizeParts.joinToString("  ·  "),
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (size.heightMissing) MaterialTheme.semantic.warning else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                if (showFenceType) {
                    Text(
                        item.fenceType.label(),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Box(
                    modifier = Modifier
                        .padding(top = 3.dp)
                        .background(
                            if (supplier != null) MaterialTheme.colorScheme.tertiaryContainer else MaterialTheme.colorScheme.surfaceVariant,
                            androidx.compose.foundation.shape.RoundedCornerShape(50)
                        )
                        .padding(horizontal = Space.sm, vertical = 2.dp)
                ) {
                    Text(
                        if (supplier != null) stringResource(R.string.cat_supplier_named, supplier.name.ifBlank { unnamedSupplier })
                        else stringResource(R.string.cat_supplier_none),
                        style = MaterialTheme.typography.labelLarge,
                        color = if (supplier != null) MaterialTheme.colorScheme.onTertiaryContainer else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    if (unpriced) stringResource(R.string.cat_no_price) else stringResource(R.string.cat_price_per_unit, listPriceText(item.unitPrice) { Money.format(it) }, item.unit),
                    fontWeight = FontWeight.SemiBold,
                    // "No price" rather than "$0.00 / ea", because $0.00 reads
                    // as a decision and this is an omission.
                    color = if (unpriced) MaterialTheme.colorScheme.error else Color.Unspecified
                )
                // The date lived on the row (lastUpdated) but never reached the
                // screen, so a priced item and a stale one looked identical.
                // A price nobody can date back to an invoice is a price nobody
                // can check.
                if (!unpriced) {
                    Text(
                        stringResource(
                            R.string.cat_price_confirmed_on,
                            com.fenceestimator.app.ui.components.rememberDayText(
                                com.fenceestimator.app.ui.components.DayText.DATE
                            ).format(java.util.Date(item.lastUpdated))
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Icon(Icons.Filled.Edit, contentDescription = stringResource(R.string.cat_edit), tint = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = Space.xs))
            }
        }
    }
}

@Composable
private fun EditItemDialog(
    item: MaterialItem,
    manufacturers: List<Manufacturer>,
    onSave: (MaterialItem) -> Unit,
    onDelete: () -> Unit,
    onDuplicateForManufacturer: (MaterialItem) -> Unit,
    onDismiss: () -> Unit
) {
    var name by remember { mutableStateOf(item.name) }
    var priceText by remember { mutableStateOf(item.unitPrice.toString()) }
    // Save used to just no-op on a price it couldn't parse, with nothing on
    // screen to say why -- the dialog looked like the button had stopped
    // working. This keeps it open and points at the field instead.
    var priceError by remember { mutableStateOf(false) }
    var taxable by remember { mutableStateOf(item.taxable) }
    var unit by remember { mutableStateOf(item.unit) }
    var colorOrFinish by remember { mutableStateOf(item.colorOrFinish) }
    var coversFtText by remember { mutableStateOf(item.coversFt?.let { feetText(it) } ?: "") }
    // How tall the row is, in feet. Blank is a real answer: this row does not say. It is
    // NEVER turned into 0 (see parseHeightEntry): an empty box on a row with no height saves no height.
    var heightFtText by remember { mutableStateOf(item.heightFt?.let { feetText(it) } ?: "") }
    // What the last tap on Save or Duplicate found wrong with the height box. Typing in it clears this.
    var heightProblemShown by remember { mutableStateOf<HeightProblem?>(null) }
    var category by remember { mutableStateOf(item.category) }
    var fenceType by remember { mutableStateOf(item.fenceType) }
    var role by remember { mutableStateOf(item.role) }
    var manufacturerId by remember { mutableStateOf(item.manufacturerId) }
    var duplicateTarget by remember { mutableStateOf<Manufacturer?>(null) }
    // Whether THIS row still carries a price nobody at the company has
    // checked -- seeded, or pulled off an imported invoice and never looked
    // at. Read once at open; ticking the box below is the only thing that
    // clears it, so editing the name or category does not quietly confirm
    // the price along with it.
    val startedUnverified = com.fenceestimator.app.data.isPlaceholderPrice(item.sourceDoc)
    var priceConfirmed by remember { mutableStateOf(!startedUnverified) }
    // Delete sat right next to Cancel with nothing between a tap and the item
    // being gone -- and every estimate priced against it going stale with it.
    // Recoverable from Deleted Items, so said here rather than left to guess.
    var confirmingDelete by remember { mutableStateOf(false) }
    // The dropdowns build their text outside composition, so resolve through Context.
    val context = LocalContext.current

    // A blank price is not a free one, so here an empty box is a mistake too.
    fun typedPrice(): Double? = if (priceText.isBlank()) null else com.fenceestimator.app.ui.components.typedAmount(priceText)

    fun currentEdits(): MaterialItem {
        val price = typedPrice() ?: item.unitPrice
        // A row that carries a real source (an invoice reference) keeps it while its price is unchanged.
        // Saving a size or a name used to overwrite it with the bare word "Confirmed", and the reference
        // was the only record of where that price came from. A changed price no longer matches that
        // source, so it is stamped as before. So is a row with no source, and so is an unchecked row
        // whose "Price confirmed" switch has been ticked.
        val keepsSource = !startedUnverified && item.sourceDoc.isNotBlank() && price == item.unitPrice
        return item.copy(
            name = name, unitPrice = price, taxable = taxable, unit = unit,
            colorOrFinish = colorOrFinish, coversFt = com.fenceestimator.app.ui.components.typedFeet(coversFtText),
            heightFt = heightToSave(role, heightFtText, item.heightFt),
            category = category, fenceType = fenceType, role = role, manufacturerId = manufacturerId,
            sourceDoc = if (priceConfirmed && !keepsSource) com.fenceestimator.app.data.CONFIRMED else item.sourceDoc
        )
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (item.id == 0L) stringResource(R.string.cat_new_item) else stringResource(R.string.cat_edit_item)) },
        text = {
            val defaultPriceAnyManufacturer = stringResource(R.string.cat_default_price_any_manufacturer)
            // Scrollable: the size boxes below depend on the role, and with a height box on screen
            // this form is taller than a short phone leaves an AlertDialog room for. Without it the
            // fields at the bottom (taxable, price confirmed, duplicate) can be pushed out of reach.
            Column(modifier = Modifier.verticalScroll(rememberScrollState())) {
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text(stringResource(R.string.cat_name)) },
                    supportingText = if (name.isBlank()) { { Text(stringResource(R.string.num_name_needed)) } } else null, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(Space.sm))
                Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                    OutlinedTextField(value = unit, onValueChange = { unit = it }, label = { Text(stringResource(R.string.est_unit)) }, modifier = Modifier.weight(1f))
                    OutlinedTextField(
                        value = priceText,
                        onValueChange = { priceText = it; priceError = false },
                        label = { Text(stringResource(R.string.cat_price_dollars)) },
                        isError = priceError,
                        supportingText = {
                            if (priceError) Text(stringResource(R.string.cat_price_invalid_hint))
                        },
                        modifier = Modifier.weight(1f)
                    )
                }
                Spacer(Modifier.height(Space.sm))
                OutlinedTextField(value = colorOrFinish, onValueChange = { colorOrFinish = it }, label = { Text(stringResource(R.string.cat_color_finish_optional)) }, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(Space.sm))
                EnumDropdown(stringResource(R.string.cat_category), MaterialCategory.values().toList(), category, { context.getString(it.labelRes()) }) { category = it }
                Spacer(Modifier.height(Space.sm))
                EnumDropdown(stringResource(R.string.cat_fence_type), FenceType.values().toList(), fenceType, { context.getString(it.labelRes()) }) { fenceType = it }
                Spacer(Modifier.height(Space.sm))
                EnumDropdown(stringResource(R.string.cat_role_in_engine), MaterialRole.values().toList(), role, { context.getString(it.labelRes()) }) { role = it }
                Spacer(Modifier.height(Space.sm))
                // The size boxes follow the role chosen just above (see SizeFields). Width and height
                // are two different numbers and stay apart on purpose. Chain-link fabric gets ONE box:
                // its height IS coversFt, so a second height box would be a second place to type it.
                // Said while it is on screen, and Save and Duplicate refuse it too.
                val coversProblem = coversRefusal(role, coversFtText)
                    ?.let { stringResource(com.fenceestimator.app.ui.survey.numberRefusalMessage(it)) }
                when (sizeFieldsFor(role)) {
                    SizeFields.WIDTH_AND_HEIGHT -> {
                        OutlinedTextField(
                            value = coversFtText, onValueChange = { coversFtText = it },
                            label = { Text(stringResource(R.string.cat_width_ft)) },
                            isError = coversProblem != null,
                            supportingText = { Text(coversProblem ?: stringResource(R.string.cat_width_hint)) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(Space.sm))
                        OutlinedTextField(
                            value = heightFtText,
                            onValueChange = { heightFtText = it; heightProblemShown = null },
                            label = { Text(stringResource(R.string.cat_height_ft)) },
                            isError = heightProblemShown != null,
                            supportingText = {
                                val shown = heightProblemShown
                                Text(
                                    when (shown) {
                                        HeightProblem.NOT_A_HEIGHT -> stringResource(R.string.cat_height_invalid)
                                        HeightProblem.CANNOT_BE_CLEARED -> stringResource(R.string.cat_height_cannot_clear)
                                        null -> stringResource(R.string.cat_height_hint)
                                    }
                                )
                            },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.fillMaxWidth()
                        )
                        Text(
                            stringResource(R.string.cat_size_explain_panel),
                            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    SizeFields.FABRIC_HEIGHT -> {
                        OutlinedTextField(
                            value = coversFtText, onValueChange = { coversFtText = it },
                            label = { Text(stringResource(R.string.cat_fabric_height_ft)) },
                            isError = coversProblem != null,
                            supportingText = { Text(coversProblem ?: stringResource(R.string.cat_fabric_height_hint)) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    SizeFields.OTHER -> {
                        OutlinedTextField(
                            value = coversFtText, onValueChange = { coversFtText = it },
                            label = { Text(stringResource(R.string.cat_covers_ft)) },
                            isError = coversProblem != null,
                            supportingText = coversProblem?.let { { Text(it) } },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }
                Spacer(Modifier.height(Space.sm))
                EnumDropdown(
                    stringResource(R.string.cat_priced_from),
                    listOf<Manufacturer?>(null) + manufacturers,
                    manufacturers.firstOrNull { it.id == manufacturerId },
                    { it?.name ?: defaultPriceAnyManufacturer }
                ) { manufacturerId = it?.id }
                Text(
                    stringResource(R.string.cat_default_price_explain),
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(Space.sm))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Switch(checked = taxable, onCheckedChange = { taxable = it })
                    Text(" " + stringResource(R.string.cat_taxable))
                }

                if (startedUnverified) {
                    Spacer(Modifier.height(Space.sm))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Switch(checked = priceConfirmed, onCheckedChange = { priceConfirmed = it })
                        Text(" " + stringResource(R.string.cat_confirm_price))
                    }
                    Text(
                        stringResource(R.string.cat_confirm_price_explain),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                if (manufacturers.isNotEmpty()) {
                    Spacer(Modifier.height(Space.md))
                    Text(stringResource(R.string.cat_also_price_for_another), style = MaterialTheme.typography.titleMedium)
                    val otherManufacturers = manufacturers.filter { it.id != manufacturerId }
                    if (otherManufacturers.isNotEmpty()) {
                        EnumDropdown(
                            stringResource(R.string.cat_duplicate_for), otherManufacturers, duplicateTarget ?: otherManufacturers.first(),
                            { it.name }
                        ) { duplicateTarget = it }
                        OutlinedButton(
                            onClick = {
                                val problem = heightProblem(role, heightFtText, item.heightFt)
                                if (typedPrice() == null) {
                                    // It used to copy the OLD price and say nothing.
                                    priceError = true
                                } else if (problem != null) {
                                    heightProblemShown = problem
                                } else if (coversRefusal(role, coversFtText) == null) {
                                    val target = duplicateTarget ?: otherManufacturers.first()
                                    // A NEW sync id. The copy used to keep the source's, so two rows
                                    // shared one cloud identity and deleting either one queued a
                                    // delete of the cloud row the other still stands for.
                                    onDuplicateForManufacturer(
                                        currentEdits().copy(
                                            id = 0L,
                                            syncId = java.util.UUID.randomUUID().toString(),
                                            manufacturerId = target.id
                                        )
                                    )
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text(stringResource(R.string.cat_duplicate_as_new_price)) }
                    }
                }
            }
        },
        confirmButton = {
            Button(enabled = name.isNotBlank() && coversRefusal(role, coversFtText) == null, onClick = {
                val priceBad = typedPrice() == null
                val problem = heightProblem(role, heightFtText, item.heightFt)
                if (priceBad) priceError = true
                if (problem != null) heightProblemShown = problem
                if (!priceBad && problem == null) onSave(currentEdits())
            }) { Text(stringResource(R.string.action_save)) }
        },
        dismissButton = {
            Row {
                if (item.id != 0L) {
                    OutlinedButton(onClick = { confirmingDelete = true }) { Text(stringResource(R.string.action_delete)) }
                    Spacer(Modifier.width(Space.sm))
                }
                OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) }
            }
        }
    )

    if (confirmingDelete) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { confirmingDelete = false },
            title = { Text(stringResource(R.string.cat_delete_item_title)) },
            text = { Text(stringResource(R.string.cat_delete_item_body, item.name.ifBlank { stringResource(R.string.cat_this_item) })) },
            confirmButton = {
                Button(onClick = { confirmingDelete = false; onDelete() }) { Text(stringResource(R.string.action_delete)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { confirmingDelete = false }) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun <T> EnumDropdown(label: String, options: List<T>, selected: T, display: (T) -> String, onSelect: (T) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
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
private fun ImportReviewDialog(
    matches: List<ImportMatch>,
    error: String?,
    onApply: (List<ImportMatch>) -> Unit,
    onDismiss: () -> Unit
) {
    val selectedFlags = remember(matches) { matches.map { mutableStateOf(it.priceChanged || it.existingMatch == null) }.toMutableList() }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.cat_import_results)) },
        text = {
            Column {
                if (error != null) Text(error, color = MaterialTheme.colorScheme.error)
                if (matches.isEmpty() && error == null) Text(stringResource(R.string.cat_no_items_found))
                LazyColumn(modifier = Modifier.height(360.dp)) {
                    items(matches.size) { index ->
                        val match = matches[index]
                        var checked by selectedFlags[index]
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Checkbox(checked = checked, onCheckedChange = { checked = it })
                            Column(Modifier.weight(1f)) {
                                Text(match.parsed.rawDescription.take(60), style = MaterialTheme.typography.bodyMedium)
                                val label = if (match.existingMatch != null) {
                                    if (match.priceChanged)
                                        stringResource(R.string.cat_price_change, Money.format(match.existingMatch.unitPrice), Money.format(match.parsed.rate))
                                    else stringResource(R.string.cat_no_change, Money.format(match.parsed.rate))
                                } else {
                                    stringResource(R.string.cat_new_item_price, Money.format(match.parsed.rate))
                                }
                                Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(onClick = {
                val selected = matches.filterIndexed { i, _ -> selectedFlags[i].value }
                onApply(selected)
            }) { Text(stringResource(R.string.cat_apply_selected)) }
        },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.cat_close)) } }
    )
}
