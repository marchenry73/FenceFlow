package com.fenceestimator.app.ui.inventory

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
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
import kotlinx.coroutines.flow.first
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.fenceestimator.app.R
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.InventoryChecklistItem
import com.fenceestimator.app.data.InventoryKind
import com.fenceestimator.app.ui.components.EmptyState
import com.fenceestimator.app.ui.components.resolve
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.PhotoFiles
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.theme.Space

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InventoryScreen(jobId: Long, onBack: () -> Unit) {
    val app = currentApp()
    val viewModel: InventoryViewModel = viewModel(
        key = "inventory_$jobId",
        factory = GenericViewModelFactory { InventoryViewModel(app.repository, jobId, app.session) }
    )
    val items by viewModel.items.collectAsState()
    val profile by app.settingsStore.profile.collectAsState(initial = BusinessProfile())
    var addDialogKind by remember { mutableStateOf<InventoryKind?>(null) }
    // The demo predicate itself, never a permission -- look through this
    // screen, change nothing on it.
    val session by app.session.state.collectAsState()
    val editable = !session.isGuestDemo
    // A guest's own rows are never written (ensureToolsSeeded and
    // syncMaterialsFromEstimate both refuse below), so the real checklist is
    // always empty for the demo. These are what would have been seeded and
    // synced, computed live and shown instead -- a sensible screen with
    // nothing behind it to persist.
    val guestToolPreview by viewModel.guestToolPreview.collectAsState()
    val guestMaterialPreview by viewModel.guestMaterialPreview.collectAsState()

    LaunchedEffect(jobId) {
        // The collected profile starts as a placeholder holding the built-in
        // tools; seeding from it raced DataStore and stamped the defaults on
        // every checklist. first() waits for the stored profile.
        viewModel.ensureToolsSeeded(app.settingsStore.profile.first().defaultToolsListCsv)
    }

    val message by viewModel.message.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }
    val messageText = message?.resolve()
    LaunchedEffect(message) { messageText?.let { snackbarHostState.showSnackbar(it) } }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.inv_title)) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back)) } }
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxWidth().padding(padding),
            contentPadding = PaddingValues(Space.screen),
            verticalArrangement = Arrangement.spacedBy(Space.row)
        ) {
            item {
                // This checklist is per-device: it never leaves the phone it was
                // ticked off on, unlike the estimate and job data around it that
                // does sync. Said up front so a crew member checking a different
                // phone doesn't assume the list they see there is the same one.
                Text(
                    stringResource(R.string.inv_local_only_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = Space.xs)
                )
            }
            item {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.inv_materials), style = MaterialTheme.typography.titleMedium)
                    // Writes for real (clearInventoryMaterials + addInventoryItems)
                    // -- nothing read-only stands in for a resync button, so it
                    // is gone rather than disabled for the demo.
                    if (editable) {
                        OutlinedButton(onClick = { viewModel.syncMaterialsFromEstimate() }) {
                            Icon(Icons.Filled.Refresh, contentDescription = null)
                            Text(" " + stringResource(R.string.inv_sync_from_estimate))
                        }
                    }
                }
            }
            val materials = if (editable) items.filter { it.kind == InventoryKind.MATERIAL } else guestMaterialPreview
            if (materials.isEmpty()) {
                item { EmptyState(stringResource(R.string.misc_inventory_no_materials)) }
            }
            materials.forEach { checkItem -> item { ChecklistRow(checkItem, editable, viewModel) } }
            if (editable) {
                item {
                    OutlinedButton(onClick = { addDialogKind = InventoryKind.MATERIAL }, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.inv_add_material))
                    }
                }
            }

            item { Text(stringResource(R.string.inv_tools), style = MaterialTheme.typography.titleMedium) }
            val tools = if (editable) items.filter { it.kind == InventoryKind.TOOL } else guestToolPreview
            // Tools sat blank with no explanation when the seeded default list
            // was cleared -- Materials already says why an empty list is empty,
            // Tools needs the same rather than looking like the load failed.
            if (tools.isEmpty()) {
                item { EmptyState(stringResource(R.string.inv_no_tools_yet)) }
            }
            tools.forEach { checkItem -> item { ChecklistRow(checkItem, editable, viewModel) } }
            if (editable) {
                item {
                    OutlinedButton(onClick = { addDialogKind = InventoryKind.TOOL }, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.inv_add_tool))
                    }
                }
            }
        }
    }

    addDialogKind?.let { kind ->
        AddItemDialog(
            kind = kind,
            onConfirm = { viewModel.addCustom(kind, it); addDialogKind = null },
            onDismiss = { addDialogKind = null }
        )
    }
}

@Composable
private fun ChecklistRow(item: InventoryChecklistItem, editable: Boolean, viewModel: InventoryViewModel) {
    val context = LocalContext.current
    var pendingPath by rememberSaveable { mutableStateOf<String?>(null) } // the phone may be turned in the camera
    // Asked first, because this button sits directly beside the camera button
    // and a thumb in a work glove does not distinguish them. The checklist is
    // local to this device and can be re-synced from the estimate, so nothing
    // is really lost -- but the person who tapped it does not know that, and a
    // row vanishing without explanation reads as "I have just broken the job".
    var confirmingRemoval by remember { mutableStateOf(false) }
    val cameraLauncher = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { success ->
        val path = pendingPath
        if (success && path != null) viewModel.attachPhoto(item, path)
        pendingPath = null
    }

    Card(modifier = Modifier.fillMaxWidth()) {
        Row(modifier = Modifier.fillMaxWidth().padding(Space.row), verticalAlignment = Alignment.CenterVertically) {
            // A guest sees the checked state (a value) but cannot flip it --
            // the demo's checklist rows are not even real rows to toggle.
            Checkbox(checked = item.checked, enabled = editable, onCheckedChange = { viewModel.toggle(item) })
            Text(
                item.description,
                modifier = Modifier.weight(1f),
                style = if (item.checked) MaterialTheme.typography.bodyLarge.copy(textDecoration = TextDecoration.LineThrough) else MaterialTheme.typography.bodyLarge,
                color = if (item.checked) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface
            )
            if (item.photoPath != null) {
                AsyncImage(
                    model = item.photoPath, contentDescription = null, contentScale = ContentScale.Crop,
                    modifier = Modifier.size(36.dp).clip(RoundedCornerShape(6.dp))
                )
            }
            // Camera and Delete are pure actions with no read-only stand-in --
            // gone for the demo rather than disabled buttons that go nowhere.
            if (editable) {
                IconButton(onClick = {
                    val target = PhotoFiles.newTarget(context, "inventory")
                    pendingPath = target.absolutePath
                    cameraLauncher.launch(target.uri)
                }) { Icon(Icons.Filled.CameraAlt, contentDescription = stringResource(R.string.misc_inventory_verify_with_photo)) }
                IconButton(onClick = { confirmingRemoval = true }) {
                    Icon(Icons.Filled.Delete, contentDescription = stringResource(R.string.draw_remove), tint = MaterialTheme.colorScheme.error)
                }
            }
            if (confirmingRemoval) {
                AlertDialog(
                    onDismissRequest = { confirmingRemoval = false },
                    title = { Text(stringResource(R.string.inv_remove_title)) },
                    text = { Text(stringResource(R.string.inv_remove_body)) },
                    confirmButton = {
                        OutlinedButton(onClick = {
                            confirmingRemoval = false
                            viewModel.delete(item)
                        }) { Text(stringResource(R.string.inv_remove_confirm)) }
                    },
                    dismissButton = {
                        OutlinedButton(onClick = { confirmingRemoval = false }) {
                            Text(stringResource(R.string.action_cancel))
                        }
                    },
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddItemDialog(kind: InventoryKind, onConfirm: (String) -> Unit, onDismiss: () -> Unit) {
    var text by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(if (kind == InventoryKind.TOOL) R.string.misc_inventory_add_tool_title else R.string.misc_inventory_add_material_title)) },
        text = { OutlinedTextField(value = text, onValueChange = { text = it }, label = { Text(stringResource(R.string.inv_description)) }) },
        confirmButton = {
            Button(onClick = { onConfirm(text) }, enabled = text.isNotBlank()) { Text(stringResource(R.string.action_add)) }
        },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) } }
    )
}
