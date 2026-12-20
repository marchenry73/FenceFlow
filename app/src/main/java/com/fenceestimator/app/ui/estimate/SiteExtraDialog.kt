package com.fenceestimator.app.ui.estimate

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import com.fenceestimator.app.R
import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.estimate.SiteExtras
import com.fenceestimator.app.ui.components.Money
import com.fenceestimator.app.ui.survey.SurveyViewModel
import com.fenceestimator.app.ui.theme.Space

/** The words a site extra's line starts with, in the person's language. They may retype them. */
internal fun siteExtraName(extra: SiteExtras.Extra): Int = when (extra) {
    SiteExtras.Extra.ROCK_AUGER -> R.string.sx_rock
    SiteExtras.Extra.CORE_DRILL -> R.string.sx_core
    SiteExtras.Extra.SURFACE_PLATE -> R.string.sx_plate
}

/** What a site extra's chip says. */
internal fun siteExtraChip(extra: SiteExtras.Extra): Int = when (extra) {
    SiteExtras.Extra.ROCK_AUGER -> R.string.sx_chip_rock
    SiteExtras.Extra.CORE_DRILL -> R.string.sx_chip_core
    SiteExtras.Extra.SURFACE_PLATE -> R.string.sx_chip_plate
}

/**
 * "Site extra" under Other items: rock augering, core drilling or
 * surface-mount plates as one line ([SiteExtras]). The count starts at the
 * estimate's post holes; the price each is typed, never guessed.
 * [onAdd] returns false when the line was refused.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun SiteExtraDialog(
    postHoles: Int,
    lines: List<EstimateLineItem>,
    onAdd: (SiteExtras.Extra, String, Double?, Double?) -> Boolean,
    onDismiss: () -> Unit
) {
    var extra by rememberSaveable { mutableStateOf(SiteExtras.Extra.ROCK_AUGER) }
    val defaultName = stringResource(siteExtraName(extra))
    // Reset to the chosen extra's words whenever the chip changes.
    var description by rememberSaveable(extra) { mutableStateOf(defaultName) }
    var qtyText by rememberSaveable { mutableStateOf(if (postHoles > 0) postHoles.toString() else "") }
    var priceText by rememberSaveable { mutableStateOf("") }
    var added by remember { mutableStateOf(false) }

    val qty = SurveyViewModel.readFiniteAmount(qtyText).value
    val price = SurveyViewModel.readFiniteAmount(priceText).value
    val refusal = SiteExtras.refusal(description, qty, price)
    val already = remember(lines, description) { SiteExtras.alreadyOnJob(lines, description) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.sx_title)) },
        text = {
            Column(
                Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(Space.xs)
            ) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
                    SiteExtras.Extra.entries.forEach { e ->
                        FilterChip(
                            selected = extra == e,
                            onClick = { extra = e },
                            label = { Text(stringResource(siteExtraChip(e))) }
                        )
                    }
                }
                OutlinedTextField(
                    value = description,
                    onValueChange = { description = it },
                    label = { Text(stringResource(R.string.est_description)) },
                    modifier = Modifier.fillMaxWidth()
                )
                Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                    OutlinedTextField(
                        value = qtyText,
                        onValueChange = { qtyText = it },
                        label = { Text(stringResource(R.string.sx_how_many)) },
                        isError = qtyText.isNotBlank() && refusal == SiteExtras.Refusal.QUANTITY,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = priceText,
                        onValueChange = { priceText = it },
                        label = { Text(stringResource(R.string.sx_price_each)) },
                        isError = priceText.isNotBlank() && refusal == SiteExtras.Refusal.PRICE,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }
                Text(
                    if (postHoles > 0) stringResource(R.string.sx_holes_counted, postHoles)
                    else stringResource(R.string.sx_no_holes),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                when (refusal) {
                    null -> Text(
                        stringResource(R.string.sx_line_total, Money.format(qty!! * price!!)),
                        style = MaterialTheme.typography.titleMedium
                    )
                    SiteExtras.Refusal.QUANTITY -> if (qtyText.isNotBlank()) Text(
                        stringResource(R.string.sx_bad_qty, SiteExtras.MAX_HOLES.toInt()),
                        color = MaterialTheme.colorScheme.error
                    )
                    SiteExtras.Refusal.PRICE -> if (priceText.isNotBlank()) Text(
                        stringResource(R.string.sx_bad_price, Money.format(SiteExtras.MAX_PRICE_EACH)),
                        color = MaterialTheme.colorScheme.error
                    )
                    SiteExtras.Refusal.DESCRIPTION -> Text(
                        stringResource(R.string.sx_no_words),
                        color = MaterialTheme.colorScheme.error
                    )
                }
                if (already != null) {
                    Text(
                        stringResource(R.string.sx_already, Money.format(already.lineTotal)),
                        color = MaterialTheme.colorScheme.error
                    )
                }
                if (extra == SiteExtras.Extra.SURFACE_PLATE) {
                    Text(
                        stringResource(R.string.sx_plate_concrete),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        },
        confirmButton = {
            Button(
                enabled = refusal == null && !added,
                onClick = {
                    // Once: a second tap before the window closes would add a second line.
                    if (added) return@Button
                    if (onAdd(extra, description, qty, price)) { added = true; onDismiss() }
                }
            ) { Text(stringResource(R.string.sx_add)) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) }
        }
    )
}
