package com.fenceestimator.app.ui.jobs

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.estimate.displayMeasure
import com.fenceestimator.app.ui.components.Money
import com.fenceestimator.app.ui.components.label

/**
 * The Quick price sheet (long-press + on Home). All the arithmetic is
 * [QuickPrice]'s; this only reads the boxes and shows the answer.
 *
 * @param onMakeQuote the job is saved; open it (it opens on Quote: a draft).
 * @param onDraw the job is saved; open its drawing on the side just made.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun QuickPriceSheet(
    viewModel: JobsViewModel,
    profile: BusinessProfile,
    onDismiss: () -> Unit,
    onMakeQuote: (Long) -> Unit,
    onDraw: (Long, Long?) -> Unit,
) {
    var basis by remember { mutableStateOf<QuickPrice.Basis?>(null) }
    LaunchedEffect(profile) { basis = viewModel.quickPriceBasis(profile) }

    var feetText by rememberSaveable { mutableStateOf("") }
    var type by rememberSaveable { mutableStateOf(FenceType.VINYL) }
    var heightText by rememberSaveable { mutableStateOf("") }
    var gates by rememberSaveable { mutableStateOf(0) }
    var gateWidthText by rememberSaveable { mutableStateOf(displayMeasure(QuickPrice.DEFAULT_GATE_WIDTH_FT)) }
    var typeOpen by remember { mutableStateOf(false) }

    // The height box starts at what a new side of this type would be built at,
    // and follows a change of type (a 6 ft vinyl default is no answer for chain
    // link). Only on a change of type: a height typed in survives a rotation.
    var heightSeededFor by rememberSaveable { mutableStateOf<FenceType?>(null) }
    LaunchedEffect(basis, type) {
        val b = basis ?: return@LaunchedEffect
        if (heightSeededFor != type) {
            heightText = displayMeasure(QuickPrice.startingHeight(type, b))
            heightSeededFor = type
        }
    }

    val input = QuickPrice.Input(
        feet = QuickPrice.number(feetText),
        fenceType = type,
        heightFt = QuickPrice.number(heightText),
        gates = gates,
        gateWidthFt = QuickPrice.number(gateWidthText),
    )
    val problems = QuickPrice.problems(input)
    val draft = remember(basis, input) { basis?.let { QuickPrice.draft(input, it) } }

    val feetFocus = remember { FocusRequester() }

    // One sheet saves one job (QuickPrice.SaveOnce). Read inside the click, not
    // only through `enabled`: a dimmed button is one recomposition behind.
    val once = remember { QuickPrice.SaveOnce() }
    var saving by remember { mutableStateOf(false) }
    var saveFailed by remember { mutableStateOf(false) }
    fun save(d: QuickPrice.Draft, then: (Long, Long?) -> Unit) {
        if (!once.claim()) return
        saving = true
        saveFailed = false
        val started = viewModel.saveQuickPrice(d, then, onFailed = {
            once.release(); saving = false; saveFailed = true
        })
        // Another job was being made by the + button: nothing started here.
        if (!started) { once.release(); saving = false }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ) {
        // Inside the sheet: its content is composed in its own window, after
        // an effect outside it has already run and found no box to focus.
        LaunchedEffect(Unit) { runCatching { feetFocus.requestFocus() } }
        Column(
            Modifier
                .fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text(stringResource(R.string.qp_title), style = MaterialTheme.typography.titleLarge)

            OutlinedTextField(
                value = feetText,
                onValueChange = { feetText = it },
                label = { Text(stringResource(R.string.qp_feet)) },
                singleLine = true,
                isError = feetText.isNotBlank() && QuickPrice.Problem.FEET in problems,
                supportingText = if (feetText.isNotBlank() && QuickPrice.Problem.FEET in problems) {
                    { Text(stringResource(R.string.qp_feet_error, QuickPrice.MAX_FEET.toInt())) }
                } else null,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                modifier = Modifier.fillMaxWidth().focusRequester(feetFocus)
            )

            ExposedDropdownMenuBox(expanded = typeOpen, onExpandedChange = { typeOpen = it }) {
                OutlinedTextField(
                    value = type.label(), onValueChange = {}, readOnly = true,
                    label = { Text(stringResource(R.string.jd_fence_type)) },
                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = typeOpen) },
                    modifier = Modifier.fillMaxWidth().menuAnchor()
                )
                DropdownMenu(expanded = typeOpen, onDismissRequest = { typeOpen = false }) {
                    FenceType.values().filter { it != FenceType.UNIVERSAL }.forEach { t ->
                        DropdownMenuItem(text = { Text(t.label()) }, onClick = { type = t; typeOpen = false })
                    }
                }
            }

            if (type != FenceType.SPLIT_RAIL) {
                // Not red while the box is still waiting for its starting height.
                val bad = heightSeededFor == type && QuickPrice.Problem.HEIGHT in problems
                OutlinedTextField(
                    value = heightText,
                    onValueChange = { heightText = it },
                    label = { Text(stringResource(R.string.qp_height)) },
                    singleLine = true,
                    isError = bad,
                    supportingText = if (bad) {
                        { Text(stringResource(R.string.qp_range_error, QuickPrice.MIN_HEIGHT_FT.toInt(), QuickPrice.MAX_HEIGHT_FT.toInt())) }
                    } else null,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.qp_gates), Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                IconButton(onClick = { if (gates > 0) gates-- }, enabled = gates > 0) {
                    Icon(Icons.Filled.Remove, contentDescription = stringResource(R.string.qp_fewer_gates))
                }
                Text(
                    gates.toString(),
                    Modifier.widthIn(min = 32.dp).semantics { liveRegion = LiveRegionMode.Polite },
                    style = MaterialTheme.typography.titleMedium,
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center
                )
                IconButton(onClick = { if (gates < QuickPrice.MAX_GATES) gates++ }, enabled = gates < QuickPrice.MAX_GATES) {
                    Icon(Icons.Filled.Add, contentDescription = stringResource(R.string.qp_more_gates))
                }
            }
            if (gates > 0) {
                val widthBad = QuickPrice.Problem.GATE_WIDTH in problems
                val tooWide = QuickPrice.Problem.GATES_TOO_WIDE in problems
                OutlinedTextField(
                    value = gateWidthText,
                    onValueChange = { gateWidthText = it },
                    label = { Text(stringResource(R.string.qp_gate_width)) },
                    singleLine = true,
                    isError = widthBad || tooWide,
                    supportingText = when {
                        widthBad -> { { Text(stringResource(R.string.qp_range_error, QuickPrice.MIN_GATE_WIDTH_FT.toInt(), QuickPrice.MAX_GATE_WIDTH_FT.toInt())) } }
                        tooWide -> { { Text(stringResource(R.string.qp_gates_too_wide)) } }
                        else -> null
                    },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            // The answer. Read aloud when it changes, so a screen reader hears
            // the price move as the boxes are filled.
            Column(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }) {
                when {
                    basis == null -> Text(
                        stringResource(R.string.qp_reading),
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    // Feet typed and still no price: the trouble is a box in red.
                    draft == null -> Text(
                        stringResource(if (feetText.isBlank()) R.string.qp_fill_in else R.string.qp_fix_boxes),
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    else -> {
                        Text(
                            Money.format(draft.total),
                            style = MaterialTheme.typography.headlineMedium,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary
                        )
                        Text(
                            stringResource(R.string.qp_what_it_is, displayMeasure(input.feet ?: 0f)),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        if (draft.noMaterials) {
                            Text(
                                stringResource(R.string.qp_no_materials),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.error
                            )
                        }
                        if (draft.partsLeftOut) {
                            Text(
                                stringResource(R.string.qp_parts_left_out),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.error
                            )
                        }
                    }
                }
                if (saveFailed) {
                    Text(
                        stringResource(R.string.qp_save_failed),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error
                    )
                }
            }

            Button(
                onClick = { draft?.let { d -> save(d) { jobId, _ -> onMakeQuote(jobId) } } },
                enabled = draft != null && !saving,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
            ) { Text(stringResource(R.string.qp_make_quote)) }
            OutlinedButton(
                onClick = { draft?.let { d -> save(d) { jobId, runId -> onDraw(jobId, runId) } } },
                enabled = draft != null && !saving,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
            ) { Text(stringResource(R.string.qp_draw)) }
        }
    }
}
