package com.fenceestimator.app.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import com.fenceestimator.app.R
import com.fenceestimator.app.data.MaterialRole
import com.fenceestimator.app.estimate.EstimateEngine
import com.fenceestimator.app.ui.theme.Space

/**
 * What each gate did to the takeoff, said the way a contractor would say it.
 *
 * "5 ft gate: -5 ft fence, +2 posts, +1 Stiffener, +2 Concrete".
 *
 * THE POINT IS THAT IT REPORTS. Every number comes out of
 * [EstimateEngine.gateImpacts], which hands back the gate's own rows exactly
 * as the takeoff built them. Nothing here works out what a gate "should" take
 * -- a wall gate takes no concrete, a vinyl gate takes a stiffener and no
 * brace, a gate of 8 ft or more takes a second brace and a heavier hinge set,
 * and all of those decisions already live in the engine with the owner's
 * reasoning written beside them. A readout that recomputed them would be a
 * second opinion, and the first time the two differed nobody could tell which
 * one the customer had been billed from.
 *
 * NO PRICES, EVER. This is drawn on PullSheetScreen as well, which is a
 * crew-facing screen with no money on it at all and the crew money shield
 * over it -- so this takes counts and feet and has no access to a price to
 * print even by accident.
 *
 * Shared between the two screens rather than written twice, for the reason
 * above: two copies of a readout is two readouts to keep in step with one
 * engine.
 */
@Composable
fun GateImpactBlock(
    impacts: List<EstimateEngine.GateImpact>,
    modifier: Modifier = Modifier,
) {
    if (impacts.isEmpty()) return
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
        Text(
            stringResource(R.string.gate_impact_heading),
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        impacts.forEach { impact ->
            Text(
                gateImpactSentence(impact),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/**
 * The posts are added up rather than listed one role at a time.
 *
 * A gate's two posts are a GATE_POST and an END_POST (or a BLANK_POST on a
 * wall gate, or three posts on a LINE_TO_WALL) -- a distinction that decides
 * which catalog row is billed and which the person at the opening does not
 * need. "+2 posts" is what they are counting as they unload.
 */
private val POST_ROLES = setOf(
    MaterialRole.LINE_POST, MaterialRole.END_POST, MaterialRole.CORNER_POST,
    MaterialRole.GATE_POST, MaterialRole.BLANK_POST,
)

@Composable
private fun gateImpactSentence(impact: EstimateEngine.GateImpact): String {
    val parts = mutableListOf<String>()

    // The fence the gate took OUT. suggestQuantities subtracts every gate's
    // width before it panels anything, and that subtraction is the single
    // biggest thing a gate does to a quote -- it is also the one a contractor
    // most often forgets is happening.
    parts += stringResource(R.string.gate_impact_fence, fmtAmount(impact.widthFt.toDouble()))

    val posts = impact.entries.filter { it.role in POST_ROLES }.sumOf { it.quantity }
    if (posts > 0.0) parts += stringResource(R.string.gate_impact_posts, fmtAmount(posts))

    // Everything else, one row per role, in the engine's own declaration
    // order so two gates on one job always read in the same order.
    impact.entries
        .filter { it.role !in POST_ROLES }
        .groupBy { it.role }
        .toList()
        .sortedBy { (role, _) -> role.ordinal }
        .forEach { (role, rows) ->
            val qty = rows.sumOf { it.quantity }
            if (qty > 0.0) parts += stringResource(R.string.gate_impact_add, fmtAmount(qty), role.label())
        }

    return stringResource(R.string.gate_impact_gate, fmtAmount(impact.widthFt.toDouble())) +
        ": " + parts.joinToString(", ")
}

/** "5" not "5.0", "4.5" stays "4.5". A whole number is how a gate is spoken about. */
private fun fmtAmount(value: Double): String =
    if (!value.isFinite()) "?"
    else if (value % 1.0 == 0.0) value.toLong().toString()
    else String.format(java.util.Locale.US, "%.1f", value)
