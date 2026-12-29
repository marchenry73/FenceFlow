package com.fenceestimator.app.ui.jobs

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R
import com.fenceestimator.app.ui.theme.Space

/**
 * The Quote tab's line for a job that is one option of a quote (A4 piece 3).
 * Read-only: the office names and groups options. Another option chosen is
 * drawn in the error colours, because booking or building this one would be
 * the wrong fence.
 *
 * @param jumps the options to open from here, only those this phone holds.
 */
@Composable
fun QuoteOptionsCard(
    view: QuoteOptions.View,
    jumps: List<QuoteOptions.Jump>,
    onOpen: (QuoteOptions.Jump) -> Unit,
    modifier: Modifier = Modifier
) {
    val unnamed = stringResource(R.string.qo_unnamed)
    val warn = view is QuoteOptions.View.ChosenElsewhere
    val container = if (warn) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.secondaryContainer
    val onContainer = if (warn) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onSecondaryContainer
    Card(
        modifier = modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = container, contentColor = onContainer),
    ) {
        Column(Modifier.padding(Space.md)) {
            Text(
                stringResource(R.string.qo_title),
                style = MaterialTheme.typography.titleSmall,
                modifier = Modifier.semantics { heading() },
            )
            Spacer(Modifier.height(Space.xs))
            Text(stringResource(R.string.qo_mine, view.mine ?: unnamed))
            when (view) {
                is QuoteOptions.View.Offered ->
                    Text(stringResource(R.string.qo_others, view.others.joinToString(", ") { it ?: unnamed }))
                is QuoteOptions.View.ChosenHere -> {
                    Text(stringResource(R.string.qo_chosen_here), style = MaterialTheme.typography.bodyMedium)
                    Text(stringResource(R.string.qo_others, view.others.joinToString(", ") { it ?: unnamed }))
                }
                is QuoteOptions.View.ChosenElsewhere ->
                    Text(
                        view.chosen?.let { stringResource(R.string.qo_chosen_elsewhere, it) }
                            ?: stringResource(R.string.qo_chosen_elsewhere_unnamed),
                        style = MaterialTheme.typography.bodyMedium,
                    )
            }
            jumps.forEach { jump ->
                OutlinedButton(
                    onClick = { onOpen(jump) },
                    // The card's own ink: the theme's primary is not readable on the red one.
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = onContainer),
                    border = BorderStroke(1.dp, onContainer),
                    modifier = Modifier.fillMaxWidth().padding(top = Space.xs).heightIn(min = 48.dp),
                ) {
                    Text(
                        jump.label?.let { stringResource(R.string.qo_open, it) }
                            ?: stringResource(R.string.qo_open_numbered, jump.number)
                    )
                }
            }
            if (QuoteOptions.anyUnnamed(view)) {
                Spacer(Modifier.height(Space.xs))
                Text(stringResource(R.string.qo_name_hint), style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}
