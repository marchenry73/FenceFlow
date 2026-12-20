package com.fenceestimator.app.ui.runs

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.fenceestimator.app.R
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.estimate.ConcreteFromHole
import com.fenceestimator.app.estimate.ConcreteFromHole.PostShape
import com.fenceestimator.app.ui.components.DraftNumberField
import com.fenceestimator.app.ui.theme.Space
import java.util.Locale

/**
 * "Work it out from the hole": proposes Concrete bags/post from the hole a crew
 * digs ([ConcreteFromHole]). Writes nothing itself; [onUse] gets the number and
 * the caller puts it in the run's field, the same way typing it would.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ConcreteFromHoleDialog(
    fenceType: FenceType,
    onUse: (Float) -> Unit,
    onDismiss: () -> Unit
) {
    val typical = remember(fenceType) { ConcreteFromHole.typicalPost(fenceType) }
    var holeWidth by remember { mutableStateOf(10f) }
    var holeDepth by remember { mutableStateOf(30f) }
    var shape by remember(fenceType) { mutableStateOf(typical.shape) }
    var postWidth by remember(fenceType) { mutableStateOf(typical.widthIn.toFloat()) }
    var bagLbs by remember { mutableStateOf(50) }
    // Which boxes hold text that is not a number (red): nothing is proposed then.
    val unreadable = remember { mutableStateMapOf<String, Boolean>() }
    fun readable(key: String): (Boolean) -> Unit = { ok -> unreadable[key] = !ok }

    val result = ConcreteFromHole.proposal(
        ConcreteFromHole.bagsPerPost(
            holeWidthIn = holeWidth.toDouble(),
            holeDepthIn = holeDepth.toDouble(),
            post = ConcreteFromHole.Post(shape, postWidth.toDouble()),
            bagLbs = bagLbs
        ),
        boxesReadable = unreadable.values.none { it }
    )
    val bags = (result as? ConcreteFromHole.Result.Bags)
    val bagsText = bags?.let { formatTwo(it.perPost.toDouble()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.ch_title)) },
        text = {
            Column(
                Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(Space.xs)
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(Space.row)) {
                    DraftNumberField(
                        stableKey = "ch_hole_width",
                        initialValue = holeWidth,
                        label = stringResource(R.string.ch_hole_width),
                        modifier = Modifier.weight(1f),
                        onReadable = readable("ch_hole_width")
                    ) { holeWidth = it }
                    DraftNumberField(
                        stableKey = "ch_hole_depth",
                        initialValue = holeDepth,
                        label = stringResource(R.string.ch_hole_depth),
                        modifier = Modifier.weight(1f),
                        onReadable = readable("ch_hole_depth")
                    ) { holeDepth = it }
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
                    FilterChip(
                        selected = shape == PostShape.ROUND,
                        onClick = { shape = PostShape.ROUND },
                        label = { Text(stringResource(R.string.ch_post_round)) }
                    )
                    FilterChip(
                        selected = shape == PostShape.SQUARE,
                        onClick = { shape = PostShape.SQUARE },
                        label = { Text(stringResource(R.string.ch_post_square)) }
                    )
                }
                DraftNumberField(
                    stableKey = "ch_post_width",
                    initialValue = postWidth,
                    label = stringResource(R.string.ch_post_width),
                    modifier = Modifier.fillMaxWidth(),
                    onReadable = readable("ch_post_width")
                ) { postWidth = it }
                Text(stringResource(R.string.ch_bag_size), style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
                    ConcreteFromHole.BAG_YIELD_CU_FT.keys.forEach { lbs ->
                        FilterChip(
                            selected = bagLbs == lbs,
                            onClick = { bagLbs = lbs },
                            label = { Text(stringResource(R.string.ch_bag_lbs, lbs)) }
                        )
                    }
                }
                when (result) {
                    is ConcreteFromHole.Result.Bags -> Text(
                        stringResource(R.string.ch_result, bagsText!!, formatTwo(result.concreteCuFt)),
                        style = MaterialTheme.typography.titleMedium
                    )
                    ConcreteFromHole.Result.PostFillsHole -> Text(
                        stringResource(R.string.ch_post_fills),
                        color = MaterialTheme.colorScheme.error
                    )
                    ConcreteFromHole.Result.TooBig -> Text(
                        stringResource(
                            R.string.ch_too_big,
                            ConcreteFromHole.MAX_HOLE_WIDTH_IN.toInt(),
                            ConcreteFromHole.MAX_HOLE_DEPTH_IN.toInt()
                        ),
                        color = MaterialTheme.colorScheme.error
                    )
                    ConcreteFromHole.Result.BadSize,
                    ConcreteFromHole.Result.UnknownBag -> Text(
                        stringResource(R.string.ch_bad_size),
                        color = MaterialTheme.colorScheme.error
                    )
                }
                Text(
                    stringResource(R.string.ch_how),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        },
        confirmButton = {
            Button(
                enabled = bags != null,
                onClick = { bags?.let { onUse(it.perPost) } }
            ) {
                Text(stringResource(R.string.ch_use, bagsText ?: "–"))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) }
        }
    )
}

private fun formatTwo(value: Double): String = String.format(Locale.getDefault(), "%.2f", value)
