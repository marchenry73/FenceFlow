package com.fenceestimator.app.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.AppMailApi
import kotlinx.coroutines.launch

/**
 * READ IT, THEN SEND IT. The one review step every letter FenceFlow sends
 * from these buttons goes through.
 *
 * WHY THERE IS A STEP AT ALL. Until now these buttons opened a draft in the
 * phone's mail app, and that draft WAS the review: he saw the recipient, the
 * subject and the body, could change the wording, and decided for himself
 * whether to press send. Moving the send onto the server takes all of that
 * away -- so a button that sent the instant it was tapped would be a worse
 * app than the one being fixed, not a better one. One mistap would email a
 * customer, a supplier or an association with nothing to take back.
 *
 * So the draft comes back, inside FenceFlow: the address, the subject, the
 * body with the cursor in it, and a Send that has to be pressed.
 *
 * SENT IS NOT A SYNONYM FOR SENDING. [onSent] runs in exactly one branch --
 * the one where mail-send said the provider took the message. On anything
 * else the dialog stays open, says what happened in words, and leaves the
 * body as it was typed, so a retry costs a press rather than the message.
 * Nothing here opens a mail app behind the failure: see AppMailApi's header.
 *
 * THE ADDRESS IS SHOWN BECAUSE THE SERVER WILL NOT. The mail app's To line
 * was the last thing a person read before a quote went to an address a
 * stranger had written into the job; the server has no To line to show, so
 * this dialog has one, and [AppMailApi] still refuses a list outright.
 */
@Composable
fun MailReviewDialog(
    title: String,
    to: String,
    subject: String,
    initialBody: String,
    jobSyncId: String? = null,
    onDismiss: () -> Unit,
    onSent: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var body by remember { mutableStateOf(initialBody) }
    var sending by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val sentMsg = stringResource(R.string.mail_send_sent)
    val notSent = stringResource(R.string.mail_send_not_sent)
    // The address this letter would go to is checked the moment the dialog
    // opens, not on the press: a job carrying two addresses should say so
    // while there is still something to do about it.
    val addressOk = remember(to) { IntentHelpers.looksLikeOneAddress(to) }
    // "Emails left today" reads itself (MailAllowanceLine.kt); bumped after a
    // send that did not go, so it follows what the server now counts.
    var allowanceRead by remember { mutableStateOf(0) }

    AlertDialog(
        // A press outside must not cancel a letter somebody has typed into,
        // and must never interrupt one that is on its way.
        onDismissRequest = { if (!sending) onDismiss() },
        title = { Text(title) },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                Text(
                    stringResource(R.string.mail_send_to, to.trim()),
                    style = MaterialTheme.typography.bodyMedium
                )
                Text(
                    stringResource(R.string.mail_send_subject, subject),
                    style = MaterialTheme.typography.bodyMedium
                )
                if (!addressOk) {
                    Text(
                        stringResource(R.string.mail_send_not_one_address),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error
                    )
                }
                OutlinedTextField(
                    value = body,
                    onValueChange = { body = it },
                    label = { Text(stringResource(R.string.mail_send_body_label)) },
                    minLines = 6,
                    enabled = !sending,
                    modifier = Modifier.fillMaxWidth()
                )
                Text(
                    stringResource(R.string.mail_send_from_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                MailAllowanceLine(readAgain = allowanceRead)
                problem?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error
                    )
                    // THE HANDOFF IS STILL THERE TO BE CHOSEN, and only here:
                    // after a refusal, named, and never on its own.
                    //
                    // mail-send refuses a CREW account outright
                    // (can_use_company_mail), and anyone without SEE_MONEY
                    // with it -- and it refuses a phone that is signed out or
                    // has no signal. Four of these five letters are on
                    // screens crew do see: the blocked-job notice, the review
                    // request, the project update and the feedback message.
                    // Before this change a foreman could tell a customer the
                    // gate was locked; leaving him with nothing but a refusal
                    // would be a worse app in the field than the one being
                    // fixed.
                    //
                    // It cannot claim anything. It opens a draft, so it does
                    // not call [onSent], nothing is stamped, and the label
                    // says it leaves FenceFlow -- which is the one case where
                    // leaving is what was asked for.
                    OutlinedButton(
                        onClick = {
                            val opened = IntentHelpers.openEmailDraft(context, to, subject, body)
                            if (opened) onDismiss()
                            else problem = context.getString(R.string.mail_send_no_mail_app)
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(stringResource(R.string.mail_send_open_mail_app)) }
                    Text(
                        stringResource(R.string.mail_send_mail_app_note),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    problem = null
                    sending = true
                    scope.launch {
                        val result = AppMailApi.send(
                            to = to,
                            subject = subject,
                            body = body,
                            jobSyncId = jobSyncId,
                        )
                        sending = false
                        when (result) {
                            is AppMailApi.Result.Sent -> {
                                // SAID BEFORE THE SCREEN MOVES. A Toast is a
                                // system window rather than part of this
                                // screen, so it survives [onSent] popping the
                                // route -- which is the whole of what he
                                // asked for: say sent, then go back.
                                android.widget.Toast.makeText(
                                    context, sentMsg, android.widget.Toast.LENGTH_LONG
                                ).show()
                                onSent()
                            }
                            is AppMailApi.Result.Refused ->
                                problem = context.getString(refusalText(result.refusal))
                            is AppMailApi.Result.Failed ->
                                problem = notSent + " " + result.why.take(140)
                        }
                        // Still open: the line follows what the server now counts.
                        if (result !is AppMailApi.Result.Sent) allowanceRead++
                    }
                },
                enabled = !sending && addressOk && body.isNotBlank()
            ) {
                Text(
                    if (sending) stringResource(R.string.mail_send_sending)
                    else stringResource(R.string.mail_send_send)
                )
            }
        },
        dismissButton = {
            OutlinedButton(onClick = onDismiss, enabled = !sending) {
                Text(stringResource(R.string.mail_send_cancel))
            }
        }
    )
}

/**
 * The app's own refusals, in the app's own languages.
 *
 * Only the server's sentences pass through untranslated, because only the
 * server knows them -- "60 an hour reached", "no mailbox". Everything this
 * app decided for itself says so in Spanish and French too.
 */
private fun refusalText(refusal: AppMailApi.Refusal): Int = when (refusal) {
    AppMailApi.Refusal.NOT_ONE_ADDRESS -> R.string.mail_send_not_one_address
    AppMailApi.Refusal.NOTHING_TO_SEND -> R.string.mail_send_nothing_to_send
    AppMailApi.Refusal.NOT_SIGNED_IN -> R.string.mail_send_signed_out
    AppMailApi.Refusal.NO_CLOUD -> R.string.mail_send_no_cloud
    AppMailApi.Refusal.UNCONFIRMED -> R.string.mail_send_unconfirmed
    AppMailApi.Refusal.UNREACHABLE -> R.string.mail_send_unreachable
}
