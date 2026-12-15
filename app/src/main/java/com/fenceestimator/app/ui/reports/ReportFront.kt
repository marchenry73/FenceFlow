package com.fenceestimator.app.ui.reports

import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Divider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R
import com.fenceestimator.app.ui.theme.Space
import com.fenceestimator.app.ui.theme.semantic

/*
 * The front page of the phone's report: the figures, what happened in words,
 * and the profit statement. The office's is website/js/lib/report-face.mjs, and
 * the two are meant to read alike.
 */

/** One headline figure. Tapping it shows its working. */
internal data class Figure(
    val label: String,
    val value: String,
    val delta: Delta? = null,
    val onTap: () -> Unit
)

/** One sentence of the summary. [good] null is neither good nor bad news. */
data class KeyPoint(
    val good: Boolean?,
    @StringRes val head: Int, val headArgs: List<Any> = emptyList(),
    @StringRes val body: Int, val bodyArgs: List<Any> = emptyList()
)

private fun share(part: Double, whole: Double): String = "%.0f%%".format(part / whole * 100)

/** What happened, from the totals alone. Nothing is said that the figures do not show. */
fun keyPoints(t: ReportTotals, prev: PrevTotals, seeProfit: Boolean, money: (Double) -> String): List<KeyPoint> = buildList {
    if (prev.comparable && prev.collected > 0.0) {
        val change = (t.collected - prev.collected) / prev.collected * 100
        val against = listOf(money(t.collected), money(prev.collected))
        val size = listOf("%.0f%%".format(kotlin.math.abs(change)))
        add(
            when {
                kotlin.math.abs(change) < 1 -> KeyPoint(null, R.string.rep_kp_same, body = R.string.rep_kp_against, bodyArgs = against)
                change > 0 -> KeyPoint(true, R.string.rep_kp_up, size, R.string.rep_kp_against, against)
                else -> KeyPoint(false, R.string.rep_kp_down, size, R.string.rep_kp_against, against)
            }
        )
    } else {
        add(
            KeyPoint(
                null, R.string.rep_kp_only, listOf(money(t.collected)),
                if (t.collected == 0.0) R.string.rep_kp_none else R.string.rep_kp_no_prev
            )
        )
    }
    if (seeProfit && t.contractValue > 0.0) {
        val costs = listOf(money(t.totalCost), money(t.contractValue))
        add(
            if (t.profit < 0) KeyPoint(false, R.string.rep_kp_loss, listOf(money(-t.profit)), R.string.rep_kp_costs, costs)
            else KeyPoint(null, R.string.rep_kp_kept, listOf(share(t.profit, t.contractValue)), R.string.rep_kp_costs, costs)
        )
    }
    if (t.quotesSent > 0) add(
        KeyPoint(
            null, R.string.rep_kp_won, listOf(t.jobsWon, t.quotesSent),
            R.string.rep_kp_won_body, listOf("%.0f%%".format(t.closeRatePercent))
        )
    )
}

/** A page of the report: plain surface, one hairline round it, a ruled heading. */
@Composable
internal fun ReportSheet(title: String, content: @Composable ColumnScope.() -> Unit) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Column(Modifier.padding(Space.card)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(Space.sm))
            Box(Modifier.fillMaxWidth().height(2.dp).background(MaterialTheme.colorScheme.onSurface))
            content()
        }
    }
}

/** The figures two to a row, ruled apart rather than boxed one by one. */
@Composable
internal fun FigureCard(figures: List<Figure>) {
    val line = MaterialTheme.colorScheme.outlineVariant
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, line)
    ) {
        Column {
            figures.chunked(2).forEachIndexed { r, pair ->
                if (r > 0) Divider(color = line)
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                    pair.forEachIndexed { i, f ->
                        if (i > 0) Box(Modifier.width(1.dp).fillMaxHeight().background(line))
                        Column(
                            Modifier.weight(1f).clickable(onClick = f.onTap).padding(horizontal = 16.dp, vertical = 14.dp)
                        ) {
                            Text(
                                f.label, style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Text(f.value, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                            f.delta?.let { DeltaChip(it) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun KeyPointsCard(points: List<KeyPoint>) {
    ReportSheet(stringResource(R.string.rep_at_a_glance)) {
        points.forEach { p ->
            val mark = when (p.good) {
                true -> MaterialTheme.semantic.onSuccessContainer
                false -> MaterialTheme.colorScheme.error
                null -> MaterialTheme.colorScheme.outlineVariant
            }
            Row(Modifier.padding(top = 14.dp).height(IntrinsicSize.Min)) {
                Box(Modifier.width(3.dp).fillMaxHeight().background(mark))
                Column(Modifier.padding(start = 12.dp)) {
                    Text(
                        stringResource(p.head, *p.headArgs.toTypedArray()),
                        style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold
                    )
                    Text(
                        stringResource(p.body, *p.bodyArgs.toTypedArray()),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
    }
}

/** Contract value, less each cost, leaves the profit; each also as a share. */
@Composable
internal fun StatementCard(t: ReportTotals, money: (Double) -> String) {
    ReportSheet(stringResource(R.string.rep_statement)) {
        Text(
            stringResource(R.string.rep_share_of_contract),
            Modifier.fillMaxWidth().padding(top = 8.dp), textAlign = TextAlign.End,
            style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        StatementLine(stringResource(R.string.rep_contract_value), money(t.contractValue), "100%", FontWeight.Medium)
        listOf(
            R.string.rep_row_material_cost to t.materialCost,
            R.string.rep_line_labor to t.laborCost,
            R.string.rep_line_other_expenses to t.otherExpenses
        ).forEach { (label, v) ->
            // Brackets are how a statement takes an amount away.
            StatementLine(
                stringResource(label), if (v > 0) "(${money(v)})" else money(v),
                share(v, t.contractValue), FontWeight.Normal, indent = true
            )
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(MaterialTheme.colorScheme.onSurface))
        StatementLine(
            stringResource(R.string.reports_profit), money(t.profit), share(t.profit, t.contractValue),
            FontWeight.Bold, loss = t.profit < 0
        )
        // The accountant's double rule: this line is the answer.
        repeat(2) {
            Box(Modifier.fillMaxWidth().height(1.dp).background(MaterialTheme.colorScheme.onSurface))
            Spacer(Modifier.height(2.dp))
        }
        Text(
            stringResource(R.string.rep_statement_note), Modifier.padding(top = 8.dp),
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun StatementLine(
    label: String, amount: String, share: String, weight: FontWeight, indent: Boolean = false, loss: Boolean = false
) {
    val ink = if (loss) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
    Row(Modifier.fillMaxWidth().padding(vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            label, Modifier.weight(1f).padding(start = if (indent) 12.dp else 0.dp),
            style = MaterialTheme.typography.bodyMedium, fontWeight = weight
        )
        Text(amount, style = MaterialTheme.typography.bodyMedium, fontWeight = weight, color = ink)
        Text(
            share, Modifier.width(52.dp), textAlign = TextAlign.End,
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

/** Jobs listed on the page itself; the rest are behind "See all". */
private const val JOBS_SHOWN = 5

/** The least profitable jobs of the period. A tap shows what a job is made of. */
@Composable
internal fun JobProfitCard(
    rows: List<JobProfitRow>, money: (Double) -> String, onPick: (JobProfitRow) -> Unit, onAll: () -> Unit
) {
    ReportSheet(stringResource(R.string.rep_jobs_profit)) {
        Text(
            stringResource(R.string.rep_jobs_profit_sub), Modifier.padding(top = 8.dp),
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        rows.take(JOBS_SHOWN).forEach { row ->
            Row(
                Modifier.fillMaxWidth().clickable { onPick(row) }.heightIn(min = 48.dp).padding(vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Space.md)
            ) {
                Column(Modifier.weight(1f)) {
                    Text(row.name, style = MaterialTheme.typography.bodyMedium)
                    Text(
                        row.marginPercent?.let { stringResource(R.string.rep_job_margin, "%.0f%%".format(it)) }
                            ?: stringResource(R.string.rep_job_no_contract),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Text(
                    money(row.profit), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold,
                    color = if (row.profit < 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
                )
            }
            Divider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        if (rows.size > JOBS_SHOWN) {
            TextButton(onClick = onAll, modifier = Modifier.heightIn(min = 48.dp)) {
                Text(stringResource(R.string.rep_jobs_all, rows.size))
            }
        }
    }
}

/** How long a balance has been open, under its line. */
@Composable
internal fun OwedAge(days: Int) {
    Text(
        pluralStringResource(R.plurals.rep_owed_days, days, days),
        style = MaterialTheme.typography.bodySmall,
        color = if (days >= LATE_AFTER_DAYS) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
    )
}

/** One thing to act on: how much, what it is, and a tap to see the rows. */
@Composable
internal fun AttentionLine(amount: String, what: String, onTap: () -> Unit) {
    Column(Modifier.fillMaxWidth().clickable(onClick = onTap)) {
        Row(
            Modifier.padding(vertical = 13.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.md)
        ) {
            Text(amount, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Text(what, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
            Text("›", style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Divider(color = MaterialTheme.colorScheme.outlineVariant)
    }
}
