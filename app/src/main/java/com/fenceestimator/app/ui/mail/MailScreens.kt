package com.fenceestimator.app.ui.mail

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.format.Formatter
import android.text.util.Linkify
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Archive
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Inbox
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.MailApi
import com.fenceestimator.app.cloud.MailApi.Folder
import com.fenceestimator.app.cloud.MailAttachment
import com.fenceestimator.app.cloud.MailDraft
import com.fenceestimator.app.cloud.MailMessage
import com.fenceestimator.app.cloud.MailOpened
import com.fenceestimator.app.cloud.MailResult
import com.fenceestimator.app.cloud.MailText
import com.fenceestimator.app.cloud.MailThread
import com.fenceestimator.app.cloud.SessionState
import com.fenceestimator.app.cloud.UserRole
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.theme.Space
import java.text.DateFormat
import java.util.Calendar
import java.util.Date
import kotlinx.coroutines.launch

/**
 * Whether to show the way into email. Never to crew, and never to a login the
 * server has refused. Until it has answered, anyone its rule could allow sees
 * the way in, so email does not vanish whenever the signal does.
 */
fun mayUseMail(session: SessionState, access: MailApi.Access): Boolean =
    session.signedIn && session.companyId != null && session.role != UserRole.CREW &&
        session.canSeeMoney && access.allowed != false

@Composable
fun rememberMayUseMail(): Boolean {
    val session by currentApp().session.state.collectAsState()
    val access by MailApi.access.collectAsState()
    LaunchedEffect(session.companyId, session.role) {
        if (mayUseMail(session, MailApi.Access())) MailApi.refreshAccess()
    }
    return mayUseMail(session, access)
}

/** The way into email from a top bar, with the unread count. Draws nothing for a login without it. */
@Composable
fun MailButton(onOpen: () -> Unit) {
    if (!rememberMayUseMail()) return
    val access by MailApi.access.collectAsState()
    val scope = rememberCoroutineScope()
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { scope.launch { MailApi.refreshAccess() } }
    val unread = access.unread
    IconButton(onClick = onOpen) {
        BadgedBox(badge = { if (unread > 0) Badge { Text(if (unread > 99) "99+" else unread.toString()) } }) {
            Icon(
                Icons.Filled.Email,
                contentDescription = if (unread > 0) stringResource(R.string.mail_title_unread, unread)
                else stringResource(R.string.mail_title)
            )
        }
    }
}

// ---- the list --------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MailListScreen(
    onBack: () -> Unit,
    onOpenThread: (String) -> Unit,
    onOpenDraft: (String) -> Unit,
    onWrite: () -> Unit
) {
    val vm: MailListViewModel = viewModel()
    val allowed = rememberMayUseMail()
    // Also on the way back from an email, which has been read, filed or sent since.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { vm.reload() }
    Scaffold(
        topBar = { MailBar(stringResource(R.string.mail_title), onBack) },
        floatingActionButton = {
            if (allowed) FloatingActionButton(
                onClick = onWrite,
                containerColor = MaterialTheme.colorScheme.secondary,
                contentColor = MaterialTheme.colorScheme.onSecondary
            ) { Icon(Icons.Filled.Edit, contentDescription = stringResource(R.string.mail_compose_btn)) }
        }
    ) { padding ->
        if (!allowed) {
            Note(stringResource(R.string.mail_not_allowed), Modifier.padding(padding).padding(Space.screen))
            return@Scaffold
        }
        Column(Modifier.fillMaxSize().padding(padding)) {
            OutlinedTextField(
                value = vm.query,
                onValueChange = vm::search,
                singleLine = true,
                // Drafts are this person's own few; the server's search does not cover them.
                enabled = vm.folder != Folder.DRAFTS,
                placeholder = { Text(stringResource(R.string.mail_search_ph), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                trailingIcon = if (vm.query.isEmpty()) null else {
                    { IconButton(onClick = { vm.search("") }) { Icon(Icons.Filled.Close, stringResource(R.string.mail_clear_search)) } }
                },
                modifier = Modifier.fillMaxWidth().padding(horizontal = Space.screen)
            )
            Row(
                Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = Space.screen, vertical = Space.xs),
                horizontalArrangement = Arrangement.spacedBy(Space.sm)
            ) {
                Folder.values().forEach { f ->
                    FilterChip(selected = vm.folder == f, onClick = { vm.show(f) }, label = { Text(folderName(f)) })
                }
            }
            PullToRefreshBox(isRefreshing = vm.checking, onRefresh = vm::check, modifier = Modifier.weight(1f).fillMaxWidth()) {
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 88.dp)) {
                    if (vm.loading && vm.threads.isEmpty() && vm.drafts.isEmpty()) item {
                        LinearProgressIndicator(Modifier.fillMaxWidth())
                    }
                    vm.problem?.let { why ->
                        item {
                            Column(Modifier.padding(Space.screen)) {
                                Note(mailWhy(why), bad = true)
                                TextButton(onClick = { vm.reload() }) { Text(stringResource(R.string.mail_retry_btn)) }
                            }
                        }
                    }
                    if (vm.folder == Folder.DRAFTS) {
                        items(vm.drafts, key = { it.id }) { d ->
                            DraftRow(d) { onOpenDraft(d.id) }
                            HorizontalDivider()
                        }
                        if (!vm.loading && vm.problem == null && vm.drafts.isEmpty()) item {
                            Note(stringResource(R.string.mail_no_drafts), Modifier.padding(Space.screen))
                        }
                    } else {
                        items(vm.threads, key = { it.id }) { t ->
                            ThreadRow(t, sent = vm.folder == Folder.SENT) { onOpenThread(t.id) }
                            HorizontalDivider()
                        }
                        if (!vm.loading && vm.problem == null && vm.threads.isEmpty()) item {
                            Note(
                                stringResource(if (vm.query.isBlank()) R.string.mail_empty_inbox else R.string.mail_no_matches),
                                Modifier.padding(Space.screen)
                            )
                        }
                        if (vm.more) item {
                            TextButton(onClick = vm::older, enabled = !vm.loading, modifier = Modifier.fillMaxWidth()) {
                                Text(stringResource(R.string.mail_more_btn))
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun folderName(f: Folder): String = stringResource(
    when (f) {
        Folder.INBOX -> R.string.mail_folder_inbox
        Folder.SENT -> R.string.mail_folder_sent
        Folder.DRAFTS -> R.string.mail_folder_drafts
        Folder.STARRED -> R.string.mail_folder_starred
        Folder.ARCHIVED -> R.string.mail_folder_archived
        Folder.TRASH -> R.string.mail_folder_trash
        Folder.ALL -> R.string.mail_folder_all
    }
)

@Composable
private fun ThreadRow(t: MailThread, sent: Boolean, onClick: () -> Unit) {
    val who = if (sent) t.participants.take(3).map { MailText.oneLine(it) }.filter { it.isNotBlank() }.joinToString(", ")
    else MailText.oneLine(t.fromName).ifBlank { MailText.oneLine(t.fromAddress) }
    MailRow(
        who = who.ifBlank { t.participants.firstOrNull().orEmpty() } + if (t.messageCount > 1) "  (${t.messageCount})" else "",
        time = mailTime(t.lastMessageAt),
        subject = MailText.oneLine(t.subject).ifBlank { stringResource(R.string.mail_no_subject) },
        last = MailText.oneLine(t.snippet),
        strong = t.unreadCount > 0,
        starred = t.isStarred,
        files = t.hasAttachments,
        onClick = onClick
    )
}

@Composable
private fun DraftRow(d: MailDraft, onClick: () -> Unit) {
    val failed = d.sendState == "failed"
    MailRow(
        who = MailText.oneLine(d.toText).ifBlank { stringResource(R.string.mail_draft_no_recipient) },
        time = mailTime(d.updatedAt),
        subject = MailText.oneLine(d.subject).ifBlank { stringResource(R.string.mail_no_subject) },
        last = when {
            d.sendAt == null -> MailText.oneLine(d.body.take(300))
            failed -> stringResource(R.string.mail_draft_send_failed, MailText.oneLine(d.sendError).ifBlank { "-" })
            d.sendState == "sending" -> stringResource(R.string.mail_draft_sending_now)
            else -> stringResource(R.string.mail_draft_sends_at, fullTime(d.sendAt))
        },
        lastBad = failed,
        onClick = onClick
    )
}

@Composable
private fun MailRow(
    who: String, time: String, subject: String, last: String,
    strong: Boolean = false, starred: Boolean = false, files: Boolean = false, lastBad: Boolean = false,
    onClick: () -> Unit
) {
    val weight = if (strong) FontWeight.Bold else FontWeight.Normal
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = Space.screen, vertical = Space.md)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(who, fontWeight = weight, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (files) Icon(Icons.Filled.AttachFile, stringResource(R.string.mail_attachment_lbl), tint = quiet)
            if (starred) Icon(Icons.Filled.Star, stringResource(R.string.mail_folder_starred), tint = MaterialTheme.colorScheme.secondary)
            Text(time, style = MaterialTheme.typography.labelMedium, color = quiet)
        }
        Text(subject, fontWeight = weight, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (last.isNotBlank()) Text(
            last, style = MaterialTheme.typography.bodySmall, maxLines = if (lastBad) 3 else 1, overflow = TextOverflow.Ellipsis,
            color = if (lastBad) MaterialTheme.colorScheme.error else quiet
        )
    }
}

// ---- one conversation ------------------------------------------------------

@Composable
fun MailThreadScreen(
    threadId: String,
    onBack: () -> Unit,
    /** kind is "reply", "replyall" or "forward". */
    onAnswer: (messageId: String, kind: String) -> Unit,
    onOpenJob: (Long) -> Unit
) {
    val vm: MailThreadViewModel = viewModel(key = threadId, factory = GenericViewModelFactory { MailThreadViewModel(threadId) })
    val app = currentApp()
    val jobs by remember { app.repository.observeJobs() }.collectAsState(initial = emptyList())
    val meta = vm.meta
    var layout by remember { mutableStateOf<MailOpened?>(null) }
    layout?.let { OriginalLayout(it) { layout = null } }

    Scaffold(topBar = {
        MailBar(
            MailText.oneLine(meta?.subject ?: vm.messages.lastOrNull()?.subject).ifBlank { stringResource(R.string.mail_no_subject) },
            onBack
        ) {
            if (meta != null) {
                IconButton(onClick = vm::star) {
                    if (meta.isStarred) Icon(Icons.Filled.Star, stringResource(R.string.mail_act_unstar))
                    else Icon(Icons.Filled.StarBorder, stringResource(R.string.mail_act_star))
                }
                if (meta.archivedAt != null || meta.trashedAt != null) {
                    IconButton(onClick = { vm.file(archived = false, trashed = false, done = onBack) }) {
                        Icon(Icons.Filled.Inbox, stringResource(R.string.mail_act_restore))
                    }
                } else IconButton(onClick = { vm.file(archived = true, trashed = false, done = onBack) }) {
                    Icon(Icons.Filled.Archive, stringResource(R.string.mail_act_archive))
                }
                // It can be put back from the Trash folder, so no question first.
                if (meta.trashedAt == null) IconButton(onClick = { vm.file(archived = false, trashed = true, done = onBack) }) {
                    Icon(Icons.Filled.Delete, stringResource(R.string.mail_act_trash))
                }
            }
        }
    }) { padding ->
        LazyColumn(
            Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(Space.screen),
            verticalArrangement = Arrangement.spacedBy(Space.section)
        ) {
            if (vm.loading && vm.messages.isEmpty()) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
            vm.problem?.let { why ->
                item {
                    Column {
                        Note(mailWhy(why), bad = true)
                        if (vm.messages.isEmpty()) TextButton(onClick = vm::load) { Text(stringResource(R.string.mail_retry_btn)) }
                    }
                }
            }
            items(jobs.filter { it.syncId in vm.jobs }, key = { "job-${it.id}" }) { job ->
                val name = job.customerName.ifBlank { job.address }.ifBlank { stringResource(R.string.home_untitled_job) }
                OutlinedButton(onClick = { onOpenJob(job.id) }) { Text(stringResource(R.string.mail_job_chip, name)) }
            }
            items(vm.messages, key = { it.id }) { m ->
                MessageCard(vm, m, onAnswer, onGone = onBack, onLayout = { layout = it })
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MessageCard(
    vm: MailThreadViewModel,
    m: MailMessage,
    onAnswer: (String, String) -> Unit,
    onGone: () -> Unit,
    onLayout: (MailOpened) -> Unit
) {
    val open = m.id in vm.expanded
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().clickable { vm.toggle(m) }.padding(Space.card)) {
            Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                Text(
                    MailText.oneLine(m.fromName).ifBlank { MailText.oneLine(m.fromAddress) },
                    fontWeight = if (m.isSeen || m.sentByUs) FontWeight.Medium else FontWeight.Bold,
                    maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f)
                )
                Text(mailTime(m.at), style = MaterialTheme.typography.labelMedium, color = quiet)
            }
            if (!open) Text(
                MailText.oneLine(m.snippet), style = MaterialTheme.typography.bodySmall, color = quiet,
                maxLines = 2, overflow = TextOverflow.Ellipsis
            ) else {
                if (m.fromName.isNotBlank()) Text(MailText.oneLine(m.fromAddress), style = MaterialTheme.typography.bodySmall, color = quiet)
                val list = (m.toList + m.ccList).map { it.label }.filter { it.isNotBlank() }
                if (list.isNotEmpty()) Text(
                    stringResource(R.string.mail_to_prefix) + " " + list.joinToString(", "),
                    style = MaterialTheme.typography.bodySmall, color = quiet, maxLines = 4, overflow = TextOverflow.Ellipsis
                )
                Text(fullTime(m.at), style = MaterialTheme.typography.bodySmall, color = quiet)
            }
        }
        if (open) Column(
            Modifier.fillMaxWidth().padding(start = Space.card, end = Space.card, bottom = Space.card),
            verticalArrangement = Arrangement.spacedBy(Space.sm)
        ) {
            when (MailText.senderWarning(m.source, m.fromAddress, vm.senders.own, vm.senders.replyDomain)) {
                MailText.SenderWarning.OWN_ADDRESS -> Note(stringResource(R.string.mail_sender_own_address), bad = true)
                MailText.SenderWarning.UNVERIFIED -> Note(stringResource(R.string.mail_relay_bar))
                null -> Unit
            }
            if (m.sentByUs && m.sendState == "sending") Note(stringResource(R.string.mail_maybe_sent))
            if (m.sentByUs && m.sendState == "failed") {
                Note(stringResource(R.string.mail_not_sent_note) + " " + MailText.oneLine(m.sendError), bad = true)
            }
            val answer = vm.opened[m.id]
            val letter = (answer as? MailResult.Ok)?.value
            when {
                answer is MailResult.Failed -> Note(mailWhy(answer.why), bad = true)
                letter == null -> LinearProgressIndicator(Modifier.fillMaxWidth())
                letter.state != "ok" -> Note(
                    stringResource(
                        when (letter.state) {
                            "too_large" -> R.string.mail_too_large_here
                            "gone" -> R.string.mail_gone_note
                            "changed" -> R.string.mail_changed_note
                            "unavailable" -> if (letter.reason == "disconnected") R.string.mail_unavailable_disconnected
                                else R.string.mail_unavailable_no_copy
                            else -> R.string.mail_err_server
                        }
                    )
                )
                else -> {
                    if (letter.truncated) Note(stringResource(R.string.mail_truncated_note))
                    LetterText(letter.words.ifBlank { MailText.oneLine(m.snippet) })
                    Files(m, letter.attachments.filter { it.disposition != "inline" }) { vm.problem = it }
                }
            }
            if (answer is MailResult.Failed || letter?.state == "changed") {
                TextButton(onClick = { vm.open(m) }) { Text(stringResource(R.string.mail_retry_btn)) }
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                if (letter != null) {
                    Button(onClick = { onAnswer(m.id, "reply") }) { Text(stringResource(R.string.mail_reply_btn)) }
                    OutlinedButton(onClick = { onAnswer(m.id, "replyall") }) { Text(stringResource(R.string.mail_reply_all_btn)) }
                    if (letter.state == "ok") OutlinedButton(onClick = { onAnswer(m.id, "forward") }) {
                        Text(stringResource(R.string.mail_forward_btn))
                    }
                    if (letter.html.isNotBlank()) TextButton(onClick = { onLayout(letter) }) { Text(stringResource(R.string.mail_html_btn)) }
                }
                if (m.folderRole == "inbox" && m.isSeen) TextButton(onClick = { vm.markUnread(m, onGone) }) {
                    Text(stringResource(R.string.mail_mark_unread_btn))
                }
            }
        }
    }
}

/** The words, selectable, with web addresses and phone numbers that can be tapped. */
@Composable
private fun LetterText(words: String) {
    val ink = MaterialTheme.colorScheme.onSurface.toArgb()
    val link = MaterialTheme.colorScheme.primary.toArgb()
    AndroidView(
        modifier = Modifier.fillMaxWidth(),
        factory = { TextView(it).apply { textSize = 16f; setTextIsSelectable(true) } },
        update = { view ->
            view.setTextColor(ink)
            view.setLinkTextColor(link)
            if (view.tag != words) {
                view.tag = words
                view.text = words
                Linkify.addLinks(view, Linkify.WEB_URLS or Linkify.PHONE_NUMBERS)
            }
        }
    )
}

@Composable
private fun Files(m: MailMessage, files: List<MailAttachment>, onProblem: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var fetching by remember { mutableStateOf(false) }
    files.forEach { f ->
        val name = MailText.oneLine(f.filename).ifBlank { stringResource(R.string.mail_file_fallback) }
        if (f.state == "too_large") {
            Text(stringResource(R.string.mail_attachment_too_large, name), style = MaterialTheme.typography.bodySmall)
        } else OutlinedButton(
            enabled = !fetching,
            onClick = {
                fetching = true
                scope.launch {
                    when (val r = MailApi.fileLink(m.id, f.idx)) {
                        is MailResult.Ok -> if (!openOutside(context, r.value)) onProblem(MailApi.NO_WORDS)
                        is MailResult.Failed -> onProblem(r.why)
                    }
                    fetching = false
                }
            }
        ) {
            Icon(Icons.Filled.AttachFile, contentDescription = null)
            Text(name + if (f.size > 0) "  ·  " + Formatter.formatShortFileSize(context, f.size) else "")
        }
    }
}

private fun openOutside(context: Context, url: String): Boolean =
    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }.isSuccess

/**
 * The letter as its sender laid it out. Written by a stranger, so it gets no
 * scripts and no files, and nothing from the network until asked: a picture
 * fetched is how a sender learns the letter was opened. Only a tap on a link
 * leaves, and it leaves for the browser.
 */
@Composable
private fun OriginalLayout(letter: MailOpened, onClose: () -> Unit) {
    var pictures by remember { mutableStateOf(false) }
    val html = remember(letter) {
        letter.inlineImages.entries.fold(letter.html) { out, (id, data) ->
            if (data.startsWith("data:image/")) out.replace("cid:$id", data) else out
        }
    }
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize()) {
            Column {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onClose) { Icon(Icons.Filled.Close, stringResource(R.string.action_back)) }
                    Text(if (pictures) "" else stringResource(R.string.mail_images_hidden_short), Modifier.weight(1f))
                    if (!pictures) TextButton(onClick = { pictures = true }) { Text(stringResource(R.string.mail_show_images_btn)) }
                }
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { context ->
                        // A phone whose WebView is missing or half updated throws here.
                        runCatching<android.view.View> { letterView(context) }
                            .getOrElse { TextView(context).apply { text = letter.words } }
                    },
                    update = { view ->
                        if (view is WebView && view.tag != pictures) {
                            view.tag = pictures
                            view.settings.blockNetworkLoads = !pictures
                            view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
                        }
                    },
                    onRelease = { (it as? WebView)?.destroy() }
                )
            }
        }
    }
}

private fun letterView(context: Context): WebView = WebView(context).apply {
    settings.javaScriptEnabled = false
    settings.allowFileAccess = false
    settings.allowContentAccess = false
    settings.blockNetworkLoads = true
    settings.useWideViewPort = true
    settings.loadWithOverviewMode = true
    settings.builtInZoomControls = true
    settings.displayZoomControls = false
    webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.hasGesture() && request.url.scheme in setOf("http", "https", "tel", "mailto")) {
                openOutside(context, request.url.toString())
            }
            return true
        }
    }
}

// ---- shared with the compose screen ----------------------------------------

/** The server's reason as it came, or ours in this phone's language. */
@Composable
internal fun mailWhy(why: String): String = when (why) {
    MailApi.NO_ANSWER -> stringResource(R.string.mail_err_network)
    MailApi.SIGNED_OUT -> stringResource(R.string.mail_signed_out)
    MailApi.NO_WORDS, "" -> stringResource(R.string.mail_err_server)
    else -> why
}

@Composable
internal fun Note(text: String, modifier: Modifier = Modifier, bad: Boolean = false) = Text(
    text, modifier = modifier, style = MaterialTheme.typography.bodyMedium,
    color = if (bad) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun MailBar(title: String, onBack: () -> Unit, actions: @Composable () -> Unit = {}) = TopAppBar(
    title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
    navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, stringResource(R.string.action_back)) } },
    actions = { actions() }
)

/** The time today, the date before that. */
private fun mailTime(iso: String?): String {
    val at = CloudTime.parseMillis(iso) ?: return ""
    val then = Calendar.getInstance().apply { timeInMillis = at }
    val now = Calendar.getInstance()
    val sameYear = then.get(Calendar.YEAR) == now.get(Calendar.YEAR)
    val today = sameYear && then.get(Calendar.DAY_OF_YEAR) == now.get(Calendar.DAY_OF_YEAR)
    return (if (today) DateFormat.getTimeInstance(DateFormat.SHORT)
    else DateFormat.getDateInstance(if (sameYear) DateFormat.MEDIUM else DateFormat.SHORT)).format(Date(at))
}

internal fun dateTime(at: Long): String =
    DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(at))

internal fun fullTime(iso: String?): String = CloudTime.parseMillis(iso)?.let { dateTime(it) }.orEmpty()
