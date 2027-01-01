package com.fenceestimator.app.ui.employees

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.fenceestimator.app.R
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.data.SettingsStore
import com.fenceestimator.app.estimate.PayrollFile
import com.fenceestimator.app.ui.components.Money
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.failedWith
import com.fenceestimator.app.ui.components.resolve
import com.fenceestimator.app.ui.theme.Space
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** Read fresh each time, so the saved file has what the phone holds at that moment. */
private suspend fun payrollFor(period: PayrollFile.Period, repository: Repository, settings: SettingsStore): PayrollFile.Sheet {
    val company = settings.profile.first()
    return PayrollFile.build(
        weeks = period.weekStarts(System.currentTimeMillis()),
        shifts = repository.getAllTimeEntries(),
        employees = repository.getAllEmployees(),
        jobs = repository.getAllJobs(),
        runsByJob = repository.getAllFenceRunsByJob(),
        overtimeAfterHours = company.overtimeAfterHours,
        overtimeMultiplier = company.overtimeMultiplier,
    )
}

/**
 * Pick the weeks, see what they come to, save the file for the bookkeeper.
 * Only reachable from the crew screen, which needs "See what people are paid".
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun PayrollDialog(onMessage: (String) -> Unit, onDismiss: () -> Unit) {
    val app = currentApp()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var period by rememberSaveable { mutableStateOf(PayrollFile.Period.LAST_WEEK) }
    var saving by remember { mutableStateOf(false) }
    val answer by produceState<Result<PayrollFile.Sheet>?>(null, period) {
        value = null
        value = runCatching { payrollFor(period, app.repository, app.settingsStore) }
    }

    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            saving = true
            val result = runCatching {
                val text = PayrollFile.csv(payrollFor(period, app.repository, app.settingsStore))
                withContext(Dispatchers.IO) {
                    (context.contentResolver.openOutputStream(uri) ?: error("Could not open the file to write to."))
                        .use { it.write(text.toByteArray(Charsets.UTF_8)) }
                }
            }
            saving = false
            onMessage(
                result.fold(
                    { context.getString(R.string.payroll_saved) },
                    { failedWith(R.string.set_export_failed, it).resolve(context) },
                )
            )
            if (result.isSuccess) onDismiss()
        }
    }

    val weeks = period.weekStarts(System.currentTimeMillis())
    val lastDay = weeks.last().plusDays(6)
    val dates = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)
    val sheet = answer?.getOrNull()

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.payroll_title)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                    PayrollFile.Period.entries.forEach { choice ->
                        FilterChip(
                            selected = period == choice,
                            onClick = { period = choice },
                            label = { Text(stringResource(choice.label)) },
                        )
                    }
                }
                Text(
                    stringResource(R.string.payroll_dates, weeks.first().format(dates), lastDay.format(dates)),
                    style = MaterialTheme.typography.titleSmall,
                )
                val failed = answer?.exceptionOrNull()
                when {
                    failed != null -> Text(
                        failedWith(R.string.payroll_not_read, failed).resolve(),
                        color = MaterialTheme.colorScheme.error,
                    )
                    sheet == null -> Text(stringResource(R.string.payroll_adding_up))
                    sheet.rows.isEmpty() -> Text(stringResource(R.string.payroll_nothing))
                    else -> Text(
                        stringResource(
                            R.string.payroll_sum, sheet.people, "%.2f".format(sheet.hours), Money.format(sheet.pay)
                        )
                    )
                }
                if (sheet != null) {
                    if (sheet.overlapping > 0) Warning(stringResource(R.string.payroll_overlapping, sheet.overlapping))
                    if (sheet.waiting > 0) Warning(stringResource(R.string.payroll_waiting, sheet.waiting))
                    if (sheet.nobody > 0) Warning(stringResource(R.string.payroll_nobody, sheet.nobody))
                    if (sheet.someoneHasNoRate) Warning(stringResource(R.string.payroll_no_rate))
                    FootWarning(R.string.payroll_dated_earlier, sheet.datedEarlier, dates)
                    FootWarning(R.string.payroll_finished_later, sheet.finishedLater, dates)
                    FootWarning(R.string.payroll_dated_by_edit, sheet.datedByEdit, dates)
                    FootWarning(R.string.payroll_dated_by_completion, sheet.datedByCompletion, dates)
                    if (period == PayrollFile.Period.THIS_WEEK) Warning(stringResource(R.string.payroll_week_not_over))
                }
                Text(
                    stringResource(R.string.payroll_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            Button(
                enabled = !saving && sheet != null && sheet.rows.isNotEmpty(),
                onClick = { save.launch("payroll-${weeks.first()}-to-$lastDay.csv") },
            ) { Text(stringResource(R.string.payroll_save)) }
        },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) } },
    )
}

@Composable
private fun Warning(text: String) =
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)

/** "Fay, Smith, $800.00 (Nov 8, 2026)", one per credit, as the office's export names them. */
@Composable
private fun FootWarning(@StringRes text: Int, credits: List<PayrollFile.FootNote>, dates: DateTimeFormatter) {
    if (credits.isEmpty()) return
    Warning(
        stringResource(text, credits.joinToString("; ") { c ->
            listOf(c.who, c.customer, Money.format(c.pay)).filter { it.isNotBlank() }.joinToString(", ") +
                " (${c.weekOf.format(dates)})"
        })
    )
}

private val PayrollFile.Period.label: Int
    get() = when (this) {
        PayrollFile.Period.LAST_WEEK -> R.string.payroll_last_week
        PayrollFile.Period.LAST_TWO_WEEKS -> R.string.payroll_last_two
        PayrollFile.Period.LAST_FOUR_WEEKS -> R.string.payroll_last_four
        PayrollFile.Period.THIS_WEEK -> R.string.payroll_this_week
    }
