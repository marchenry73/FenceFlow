package com.fenceestimator.app.ui.mail

import android.content.Context
import android.net.Uri
import android.text.format.Formatter
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.MailApi
import com.fenceestimator.app.cloud.MailMessage
import com.fenceestimator.app.cloud.MailPerson
import com.fenceestimator.app.cloud.MailSenders
import com.fenceestimator.app.cloud.MailText
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.theme.Space
import java.util.Calendar
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun MailComposeScreen(start: ComposeStart, onBack: () -> Unit) {
    val app = currentApp()
    val context = LocalContext.current
    val original = originalBlock()
    val photosWords = com.fenceestimator.app.cloud.PhotosEmail.Words(
        subject = stringResource(R.string.photos_mail_subject),
        hello = stringResource(R.string.quote_email_hello),
        helloBlank = stringResource(R.string.quote_email_hello_blank),
        intro = stringResource(R.string.photos_mail_intro),
        introNoAddress = stringResource(R.string.photos_mail_intro_no_address),
        thanks = stringResource(R.string.photos_mail_thanks),
        questions = stringResource(R.string.quote_email_questions),
        questionsNoPhone = stringResource(R.string.quote_email_questions_no_phone),
        certificate = stringResource(R.string.photos_mail_certificate_line)
    )
    val vm: MailComposeViewModel = viewModel(
        key = start.toString(), factory = GenericViewModelFactory { MailComposeViewModel(app, start, original, photosWords) }
    )
    val scope = rememberCoroutineScope()
    val sent = stringResource(R.string.mail_sent_ok)
    val scheduled = stringResource(R.string.mail_scheduled_ok)
    val limit = stringResource(R.string.mail_attach_limit)
    var showCopies by rememberSaveable { mutableStateOf(false) }
    var askDiscard by remember { mutableStateOf(false) }
    var askLeave by remember { mutableStateOf(false) }
    var askWhen by remember { mutableStateOf(false) }
    fun say(words: String) = android.widget.Toast.makeText(context, words, android.widget.Toast.LENGTH_LONG).show()

    // Kept as it is written, a moment after each pause.
    LaunchedEffect(vm.from, vm.to, vm.cc, vm.bcc, vm.subject, vm.body) {
        delay(1500)
        if (vm.changed && !vm.sending) vm.save()
    }
    val leave: () -> Unit = {
        if (!vm.sending) scope.launch { if (!vm.changed || vm.save()) onBack() else askLeave = true }
    }
    BackHandler(onBack = leave)

    val pick = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { picked ->
        scope.launch {
            for (uri in picked) {
                val file = withContext(Dispatchers.IO) { readFile(context, uri) }
                if (file == null) { say(limit); break }
                if (!vm.attach(file)) break
            }
        }
    }

    Scaffold(topBar = {
        MailBar(
            stringResource(
                when {
                    vm.isForward -> R.string.mail_forward_title
                    vm.isReply -> R.string.mail_reply_title
                    else -> R.string.mail_compose_title
                }
            ),
            leave
        ) {
            val ready = !vm.loading && !vm.sending && vm.cannotOpen == null
            IconButton(onClick = { pick.launch("*/*") }, enabled = ready) {
                Icon(Icons.Filled.AttachFile, stringResource(R.string.mail_attach_btn))
            }
            IconButton(onClick = { askDiscard = true }, enabled = ready) {
                Icon(Icons.Filled.Delete, stringResource(R.string.mail_discard_btn))
            }
        }
    }) { padding ->
        Column(
            Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding()
                .verticalScroll(rememberScrollState()).padding(Space.screen),
            verticalArrangement = Arrangement.spacedBy(Space.row)
        ) {
            val stopped = vm.cannotOpen
            if (vm.loading) LinearProgressIndicator(Modifier.fillMaxWidth())
            else if (stopped != null) {
                Note(if (stopped.isBlank()) stringResource(R.string.mail_draft_gone) else mailWhy(stopped), bad = true)
            } else {
                val on = !vm.sending
                vm.senders?.let { FromField(vm, it, on) }
                val copies = showCopies || vm.cc.isNotBlank() || vm.bcc.isNotBlank()
                PeopleField(stringResource(R.string.mail_to_lbl), vm.to, { vm.to = it }, vm.people, on)
                if (copies) {
                    PeopleField(stringResource(R.string.mail_cc_lbl), vm.cc, { vm.cc = it; showCopies = true }, vm.people, on)
                    PeopleField(stringResource(R.string.mail_bcc_lbl), vm.bcc, { vm.bcc = it; showCopies = true }, vm.people, on)
                } else TextButton(onClick = { showCopies = true }) { Text(stringResource(R.string.mail_show_cc_btn)) }
                if (vm.templates.isNotEmpty()) TemplatePicker(vm, on)
                OutlinedTextField(
                    value = vm.subject, onValueChange = { vm.subject = it.take(MailText.MAX_SUBJECT) }, enabled = on,
                    label = { Text(stringResource(R.string.mail_subject_lbl)) }, singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = vm.body, onValueChange = { vm.body = it }, enabled = on,
                    label = { Text(stringResource(R.string.mail_body_lbl)) }, minLines = 8,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.fillMaxWidth()
                )
                vm.files.forEach { f -> FileRow(f.name, f.bytes.size.toLong(), on) { vm.files.remove(f) } }
                vm.forwarded.forEach { f ->
                    FileRow(f.name.ifBlank { stringResource(R.string.mail_file_fallback) }, f.size, on) { vm.forwarded.remove(f) }
                }
                vm.says?.let { Note(saysText(it), bad = it.bad) }
                if (vm.sending) LinearProgressIndicator(Modifier.fillMaxWidth())
                vm.allowance?.let { a ->
                    Text(
                        if (a.hourIsTighter) stringResource(R.string.mail_allowance_hour, a.dayLeft, a.dayCap, a.hourLeft)
                        else stringResource(R.string.mail_allowance_day, a.dayLeft, a.dayCap),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Button(
                    onClick = { vm.clearSays(); vm.send { say(sent); onBack() } },
                    enabled = on && vm.from.isNotBlank(), modifier = Modifier.fillMaxWidth()
                ) { Text(stringResource(if (vm.sending) R.string.mail_sending else R.string.mail_send_btn)) }
                if (vm.canWait) OutlinedButton(
                    onClick = { askWhen = true }, enabled = on && vm.from.isNotBlank(), modifier = Modifier.fillMaxWidth()
                ) { Text(stringResource(R.string.mail_later_btn)) }
            }
        }
    }

    if (askWhen) WhenDialog(onClose = { askWhen = false }) { at ->
        askWhen = false
        vm.clearSays()
        vm.sendLater(at) { say(scheduled.format(dateTime(it))); onBack() }
    }
    if (askDiscard) AlertDialog(
        onDismissRequest = { askDiscard = false },
        title = { Text(stringResource(R.string.mail_discard_q)) },
        text = { Text(stringResource(R.string.mail_discard_body)) },
        confirmButton = {
            TextButton(onClick = { askDiscard = false; vm.discard(onBack) }) { Text(stringResource(R.string.mail_discard_btn)) }
        },
        dismissButton = { TextButton(onClick = { askDiscard = false }) { Text(stringResource(R.string.action_cancel)) } }
    )
    if (askLeave) AlertDialog(
        onDismissRequest = { askLeave = false },
        title = { Text(stringResource(R.string.mail_leave_q)) },
        text = { Text(stringResource(R.string.mail_leave_body)) },
        confirmButton = { TextButton(onClick = { askLeave = false; onBack() }) { Text(stringResource(R.string.mail_leave_btn)) } },
        dismissButton = { TextButton(onClick = { askLeave = false }) { Text(stringResource(R.string.mail_stay_btn)) } }
    )
}

@Composable
private fun FromField(vm: MailComposeViewModel, senders: MailSenders, enabled: Boolean) {
    val choices = senders.usable
    if (choices.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    val via = stringResource(R.string.mail_fenceflow_from, senders.fenceflow.fromName)
    fun label(id: String) = if (id == MailApi.FENCEFLOW) via
    else senders.accounts.firstOrNull { it.id == id }?.let { MailPerson(it.displayName, it.emailAddress).label }.orEmpty()
    Box {
        Column(
            Modifier.fillMaxWidth().clickable(enabled = enabled && choices.size > 1) { open = true }.padding(vertical = Space.xs)
        ) {
            Text(
                stringResource(R.string.mail_from_lbl) + ": " + label(vm.from) + if (choices.size > 1) "  ▾" else "",
                style = MaterialTheme.typography.bodyMedium
            )
            val answersTo = when {
                vm.from != MailApi.FENCEFLOW -> senders.accounts.firstOrNull { it.id == vm.from }?.emailAddress.orEmpty()
                senders.fenceflow.replyMode == "inbound" -> ""
                else -> senders.fenceflow.replyToPreview
            }
            Note(
                if (answersTo.isBlank()) stringResource(R.string.mail_replies_here)
                else stringResource(R.string.mail_replies_go_to, answersTo)
            )
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            choices.forEach { id -> DropdownMenuItem(text = { Text(label(id)) }, onClick = { vm.from = id; open = false }) }
        }
    }
}

/**
 * The office's templates (Settings → Mail templates there). Shown only when the
 * company has one: a picker with nothing in it is a button that does nothing.
 */
@Composable
private fun TemplatePicker(vm: MailComposeViewModel, enabled: Boolean) {
    var open by remember { mutableStateOf(false) }
    val dates = remember { java.text.DateFormat.getDateInstance(java.text.DateFormat.MEDIUM) }
    Column {
        Box {
            OutlinedButton(
                onClick = { open = true }, enabled = enabled && !vm.templating,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
            ) { Text(stringResource(R.string.mail_tpl_btn) + "  ▾", maxLines = 2, overflow = TextOverflow.Ellipsis) }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                vm.templates.forEach { t ->
                    DropdownMenuItem(
                        text = { Text(MailText.oneLine(t.name), maxLines = 2, overflow = TextOverflow.Ellipsis) },
                        onClick = { open = false; vm.useTemplate(t) { dates.format(java.util.Date(it)) } }
                    )
                }
            }
        }
        vm.templateMissing?.let { missing ->
            Note(
                if (missing.isEmpty()) stringResource(R.string.mail_tpl_filled)
                else stringResource(R.string.mail_tpl_missing, missing.joinToString(", ") { "{{$it}}" }),
                bad = missing.isNotEmpty()
            )
        }
    }
}

/** An address box that offers people already written to, and customers. */
@Composable
private fun PeopleField(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    people: List<MailText.Known>,
    enabled: Boolean
) {
    // Its own cursor, so an address picked from the list leaves it after the comma.
    var field by remember { mutableStateOf(TextFieldValue(value, TextRange(value.length))) }
    val shown = if (field.text == value) field else TextFieldValue(value, TextRange(value.length))
    var focused by remember { mutableStateOf(false) }
    Column {
        OutlinedTextField(
            value = shown, enabled = enabled,
            onValueChange = { field = it; if (it.text != value) onChange(it.text) },
            label = { Text(label) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            modifier = Modifier.fillMaxWidth().onFocusChanged { focused = it.isFocused }
        )
        if (focused && enabled) Surface(tonalElevation = 3.dp, modifier = Modifier.fillMaxWidth()) {
            Column {
                MailText.suggest(people, value).forEach { who ->
                    Column(
                        Modifier.fillMaxWidth().clickable {
                            val next = MailText.pick(value, who.address)
                            field = TextFieldValue(next, TextRange(next.length))
                            onChange(next)
                        }.padding(horizontal = Space.md, vertical = Space.sm)
                    ) {
                        Text(who.name.ifBlank { who.address }, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (who.name.isNotBlank()) Text(
                            who.address, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun FileRow(name: String, size: Long, enabled: Boolean, onRemove: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Filled.AttachFile, contentDescription = null)
        Text(
            name + "  ·  " + Formatter.formatShortFileSize(LocalContext.current, size),
            maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f)
        )
        IconButton(onClick = onRemove, enabled = enabled) { Icon(Icons.Filled.Close, stringResource(R.string.mail_remove_btn)) }
    }
}

/** Null when it cannot be read, or is over the limit by itself. */
private fun readFile(context: Context, uri: Uri): OutgoingFile? = runCatching {
    val resolver = context.contentResolver
    val name = resolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)
        ?.use { if (it.moveToFirst()) it.getString(0) else null }
    resolver.openInputStream(uri)?.use { input ->
        val out = java.io.ByteArrayOutputStream()
        val part = ByteArray(64 * 1024)
        while (true) {
            val n = input.read(part)
            if (n < 0) break
            out.write(part, 0, n)
            // Stopped here, not after: a long video would fill the phone's memory.
            if (out.size() > MailText.MAX_FILES_BYTES) return@runCatching null
        }
        OutgoingFile(MailText.fileName(name.orEmpty()), resolver.getType(uri) ?: "application/octet-stream", out.toByteArray())
    }
}.getOrNull()

@Composable
private fun WhenDialog(onClose: () -> Unit, onPick: (Long) -> Unit) {
    val context = LocalContext.current
    fun at(days: Int) = Calendar.getInstance().apply {
        add(Calendar.DAY_OF_YEAR, days)
        set(Calendar.HOUR_OF_DAY, 8); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    val monday = daysToMonday(Calendar.getInstance().get(Calendar.DAY_OF_WEEK))
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(R.string.mail_later_btn)) },
        text = {
            Column {
                TextButton(onClick = { onPick(System.currentTimeMillis() + 2 * 3_600_000L) }) { Text(stringResource(R.string.mail_when2h)) }
                TextButton(onClick = { onPick(at(1)) }) { Text(stringResource(R.string.mail_when_tom8)) }
                // On a Sunday that is tomorrow, which is already offered.
                if (monday != 1) TextButton(onClick = { onPick(at(monday)) }) { Text(stringResource(R.string.mail_when_mon8)) }
                TextButton(onClick = { pickTime(context, onPick) }) { Text(stringResource(R.string.mail_when_pick_own)) }
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text(stringResource(R.string.action_cancel)) } }
    )
}

/** 1 to 7, never today: on a Monday it means the next one. [today] is Calendar's day number. */
internal fun daysToMonday(today: Int): Int = (Calendar.MONDAY - today + 13) % 7 + 1

private fun pickTime(context: Context, onPick: (Long) -> Unit) {
    val now = Calendar.getInstance()
    android.app.DatePickerDialog(context, { _, year, month, day ->
        android.app.TimePickerDialog(context, { _, hour, minute ->
            onPick(Calendar.getInstance().apply { clear(); set(year, month, day, hour, minute) }.timeInMillis)
        }, now.get(Calendar.HOUR_OF_DAY), now.get(Calendar.MINUTE), android.text.format.DateFormat.is24HourFormat(context)).show()
    }, now.get(Calendar.YEAR), now.get(Calendar.MONTH), now.get(Calendar.DAY_OF_MONTH)).apply {
        datePicker.minDate = System.currentTimeMillis() - 1000L
    }.show()
}

/** What goes under a reply or a forward: the office's own blocks, in this phone's language. */
@Composable
private fun originalBlock(): (MailMessage, String, Boolean) -> String {
    val wrote = stringResource(R.string.mail_quote_header)
    val head = stringResource(R.string.mail_fwd_header)
    val from = stringResource(R.string.mail_from_lbl)
    val date = stringResource(R.string.mail_date_lbl)
    val subject = stringResource(R.string.mail_subject_lbl)
    val to = stringResource(R.string.mail_to_lbl)
    val cc = stringResource(R.string.mail_cc_lbl)
    return { m, words, forward ->
        val at = fullTime(m.at)
        if (!forward) MailText.quoted(words, wrote.format(at, m.from.label))
        else MailText.forwarded(words, buildList {
            add(head)
            add("$from: ${m.from.label}")
            add("$date: $at")
            add("$subject: ${m.subject}")
            add("$to: ${m.toList.joinToString(", ") { it.label }}")
            if (m.ccList.isNotEmpty()) add("$cc: ${m.ccList.joinToString(", ") { it.label }}")
        })
    }
}

@Composable
private fun saysText(s: ComposeSays): String = when (s.note) {
    ComposeNote.DRAFT_SAVED -> stringResource(R.string.mail_draft_kept)
    ComposeNote.DRAFT_UNSCHEDULED -> stringResource(R.string.mail_draft_unscheduled)
    ComposeNote.DRAFT_GONE -> stringResource(R.string.mail_draft_gone)
    ComposeNote.DRAFT_NO_FILES -> stringResource(R.string.mail_draft_no_files)
    ComposeNote.IS_SCHEDULED -> stringResource(R.string.mail_draft_is_scheduled, fullTime(s.words))
    ComposeNote.EARLIER_WENT -> stringResource(R.string.mail_scheduled_went)
    ComposeNote.LATER_NO_REPLY -> stringResource(R.string.mail_later_no_reply)
    ComposeNote.LATER_NO_FILES -> stringResource(R.string.mail_later_no_files)
    ComposeNote.LATER_PAST -> stringResource(R.string.mail_when_past)
    ComposeNote.LATER_NO_ANSWER -> stringResource(R.string.mail_later_no_answer)
    ComposeNote.NO_SENDER -> stringResource(R.string.mail_no_way_to_send)
    ComposeNote.NEEDS_COMPANY_EMAIL -> stringResource(R.string.mail_needs_company_email)
    ComposeNote.BAD_ADDRESS -> stringResource(R.string.mail_bad_address, s.words)
    ComposeNote.NEED_RECIPIENT -> stringResource(R.string.mail_need_recipient)
    ComposeNote.TOO_MANY -> stringResource(R.string.mail_too_many_recipients, s.words)
    ComposeNote.TOO_LONG -> stringResource(R.string.mail_text_too_long)
    ComposeNote.FILES_LIMIT -> stringResource(R.string.mail_attach_limit)
    ComposeNote.FILE_FAILED -> stringResource(R.string.mail_file_failed, s.words)
    ComposeNote.UNFILLED -> stringResource(R.string.mail_unfilled_placeholder, s.words)
    ComposeNote.MAYBE_SENT -> stringResource(R.string.mail_maybe_sent)
    ComposeNote.NOT_SENT -> stringResource(R.string.mail_send_failed) + " " + mailWhy(s.words)
    ComposeNote.FAILED -> mailWhy(s.words)
    ComposeNote.PHOTOS_GONE -> stringResource(R.string.photos_mail_gone)
    ComposeNote.PHOTOS_UNREADABLE -> stringResource(R.string.photos_mail_unreadable)
    ComposeNote.PHOTOS_NO_COMPANY -> stringResource(R.string.photos_mail_no_company)
    ComposeNote.PHOTOS_NO_CERTIFICATE -> stringResource(R.string.photos_mail_no_certificate)
}
