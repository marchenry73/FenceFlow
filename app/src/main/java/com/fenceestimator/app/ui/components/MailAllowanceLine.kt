package com.fenceestimator.app.ui.components

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.MailAllowance
import com.fenceestimator.app.cloud.MailApi

/**
 * "N of 300 emails left today", the office's Mail page line. Both phone
 * senders (the job screen's [MailReviewDialog] and the Mail compose screen)
 * go through mail-send, so both spend the same allowance and both show it.
 *
 * This file only READS. It lives apart from MailReviewDialog.kt because that
 * file holds no LaunchedEffect at all (MailReviewGateTest: nothing there may
 * run without the Send press); MailAllowanceOnThePhoneTest holds this one to
 * never sending.
 */
@Composable
fun MailAllowanceLine(a: MailAllowance?) {
    if (a == null) return
    Text(
        if (a.hourIsTighter) stringResource(R.string.mail_allowance_hour, a.dayLeft, a.dayCap, a.hourLeft)
        else stringResource(R.string.mail_allowance_day, a.dayLeft, a.dayCap),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
}

/**
 * The line, read by itself: once when shown and again whenever [readAgain]
 * changes (the dialog bumps it after a send that did not go). Nothing that
 * sends waits on it; no answer, no line.
 */
@Composable
fun MailAllowanceLine(readAgain: Int) {
    var allowance by remember { mutableStateOf<MailAllowance?>(null) }
    LaunchedEffect(readAgain) { allowance = MailApi.allowance() }
    MailAllowanceLine(allowance)
}
