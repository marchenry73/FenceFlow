package com.fenceestimator.app.ui.catalog

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R
import com.fenceestimator.app.data.MaterialItem
import com.fenceestimator.app.data.PriceChange
import com.fenceestimator.app.data.PriceRounding
import com.fenceestimator.app.data.planPriceChange
import com.fenceestimator.app.ui.components.Money
import com.fenceestimator.app.ui.components.typedAmount
import com.fenceestimator.app.ui.theme.Space

/**
 * Raise or lower the prices of [shown], the items the list shows. Every old and
 * new price is on screen before anything is changed. Up or down is a choice and
 * not a minus sign: a number keyboard may not have one.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun PriceChangeDialog(shown: List<MaterialItem>, onApply: (List<PriceChange>) -> Unit, onDismiss: () -> Unit) {
    var raise by rememberSaveable { mutableStateOf(true) }
    var percentText by rememberSaveable { mutableStateOf("") }
    var rounding by rememberSaveable { mutableStateOf(PriceRounding.CENT) }
    val percent = typedAmount(percentText)?.takeIf { it > 0.0 }
    val plan = remember(shown, percent, raise, rounding) {
        if (percent == null) emptyList() else planPriceChange(shown, if (raise) percent else -percent, rounding)
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.price_change_title)) },
        text = {
            // One list for all of it, so the boxes and the prices both stay in
            // reach on a short phone with the keyboard up.
            LazyColumn(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
                        Text(stringResource(R.string.price_change_scope, shown.size))
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                            Choice(R.string.price_change_up, raise) { raise = true }
                            Choice(R.string.price_change_down, !raise) { raise = false }
                        }
                        OutlinedTextField(
                            value = percentText,
                            onValueChange = { percentText = it },
                            label = { Text(stringResource(R.string.price_change_percent)) },
                            isError = percentText.isNotBlank() && percent == null,
                            supportingText = { Text(stringResource(R.string.price_change_percent_hint)) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.fillMaxWidth()
                        )
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                            Choice(R.string.price_change_to_cent, rounding == PriceRounding.CENT) { rounding = PriceRounding.CENT }
                            Choice(R.string.price_change_to_dollar, rounding == PriceRounding.DOLLAR) { rounding = PriceRounding.DOLLAR }
                        }
                        if (percent != null) {
                            Text(
                                if (plan.isEmpty()) stringResource(R.string.price_change_nothing)
                                else stringResource(R.string.price_change_count, plan.size),
                                style = MaterialTheme.typography.titleSmall
                            )
                            if (plan.isNotEmpty() && plan.size < shown.size) {
                                Text(
                                    stringResource(R.string.price_change_left, shown.size - plan.size),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                }
                items(plan, key = { it.item.id }) { change ->
                    Column(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}) {
                        Text(change.item.name, style = MaterialTheme.typography.bodyMedium)
                        Text(
                            stringResource(
                                R.string.cat_price_change,
                                listPriceText(change.from) { Money.format(it) },
                                listPriceText(change.to) { Money.format(it) }
                            ),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        },
        confirmButton = {
            Button(enabled = plan.isNotEmpty(), onClick = { onApply(plan) }) { Text(stringResource(R.string.price_change_apply)) }
        },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) } }
    )
}

@Composable
private fun Choice(label: Int, selected: Boolean, onClick: () -> Unit) =
    FilterChip(
        selected = selected, onClick = onClick, label = { Text(stringResource(label)) },
        modifier = Modifier.heightIn(min = 48.dp)
    )

/** What the last change did, with the way back. Stays until it is closed. */
@Composable
internal fun PricesChangedCard(done: CatalogViewModel.PricesChanged, onUndo: () -> Unit, onClose: () -> Unit) {
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(Space.md)) {
            val count = done.putBack ?: done.written.size
            val of = if (done.putBack == null) done.asked else done.written.size
            Text(
                stringResource(if (done.putBack == null) R.string.price_change_done else R.string.price_change_undone, count),
                style = MaterialTheme.typography.titleSmall
            )
            if (count < of) Text(stringResource(R.string.price_change_others, of - count), style = MaterialTheme.typography.bodyMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                if (done.putBack == null && done.written.isNotEmpty()) {
                    TextButton(onClick = onUndo) { Text(stringResource(R.string.draw_undo)) }
                }
                TextButton(onClick = onClose) { Text(stringResource(R.string.action_close)) }
            }
        }
    }
}
