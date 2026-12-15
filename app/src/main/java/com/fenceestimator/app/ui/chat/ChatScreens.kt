package com.fenceestimator.app.ui.chat

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.pm.PackageManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Send
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.ChatFiles
import com.fenceestimator.app.cloud.ChatMessage
import com.fenceestimator.app.cloud.ChatPerson
import com.fenceestimator.app.cloud.ChatSummary
import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.CrewChat
import com.fenceestimator.app.cloud.OutgoingMessage
import com.fenceestimator.app.cloud.canEdit
import com.fenceestimator.app.cloud.seenBy
import com.fenceestimator.app.cloud.tagBeingTyped
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.theme.Space
import java.io.File
import java.text.DateFormat
import java.util.Calendar
import java.util.Date
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The way into a chat from a top bar: [chat] for that one, null for the list.
 * Draws nothing until the server has the chat, so there is never a dead button.
 */
@Composable
fun ChatButton(chat: String?, onOpen: () -> Unit) {
    val cache by currentApp().crewChat.cache.collectAsState()
    if (!cache.available) return
    val unread = if (chat == null) cache.unread else cache.chats.firstOrNull { it.key == chat }?.unread ?: 0
    IconButton(onClick = onOpen) {
        BadgedBox(badge = { if (unread > 0) Badge { Text(countText(unread)) } }) {
            Icon(
                Icons.Filled.Chat,
                contentDescription = if (unread > 0) stringResource(R.string.chat_title_unread, unread)
                else stringResource(R.string.chat_title)
            )
        }
    }
}

/** The team chat first, then the private chats and every job somebody has written on. */
@Composable
fun ChatListScreen(onBack: () -> Unit, onOpenChat: (String) -> Unit) {
    val chat = currentApp().crewChat
    val cache by chat.cache.collectAsState()
    val team = cache.people[CrewChat.TEAM].orEmpty()
    var picking by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        chat.lookAgain()
        chat.lookUpPeople(CrewChat.TEAM)
    }
    if (picking) PickPeople(team, onClose = { picking = false }) { key ->
        picking = false
        onOpenChat(key)
    }
    Scaffold(topBar = { ChatBar(stringResource(R.string.chat_title), onBack) }) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding)) {
            // Nobody to write to, or a server that cannot say who: no button.
            if (team.isNotEmpty()) item {
                OutlinedButton(
                    onClick = { picking = true },
                    modifier = Modifier.fillMaxWidth().padding(Space.screen)
                ) { Text(stringResource(R.string.chat_new_private)) }
            }
            items(cache.chats, key = { it.key }) { row ->
                ChatRow(row, mine = row.lastSenderId != null && row.lastSenderId == chat.myId) { onOpenChat(row.key) }
                HorizontalDivider()
            }
            item {
                Text(
                    stringResource(R.string.chat_list_hint),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(Space.screen)
                )
            }
        }
    }
}

/** Tick one person or several. The same people always get the same chat. */
@Composable
private fun PickPeople(team: List<ChatPerson>, onClose: () -> Unit, onStarted: (String) -> Unit) {
    val chat = currentApp().crewChat
    val scope = rememberCoroutineScope()
    var picked by remember { mutableStateOf(emptySet<String>()) }
    var asking by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(R.string.chat_pick_people)) },
        text = {
            Column {
                Text(stringResource(R.string.chat_empty_private), style = MaterialTheme.typography.bodyMedium)
                LazyColumn(Modifier.heightIn(max = 320.dp)) {
                    items(team, key = { it.id }) { person ->
                        val on = person.id in picked
                        Row(
                            Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(
                                value = on, role = Role.Checkbox,
                                onValueChange = { picked = if (it) picked + person.id else picked - person.id }
                            ),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Checkbox(checked = on, onCheckedChange = null, modifier = Modifier.padding(end = 12.dp))
                            Text(senderName(person.name))
                        }
                    }
                }
                if (failed) Text(stringResource(R.string.chat_start_failed), color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = {
            TextButton(
                enabled = picked.isNotEmpty() && !asking,
                onClick = {
                    asking = true
                    failed = false
                    scope.launch {
                        val key = chat.startPrivate(picked)
                        asking = false
                        if (key != null) onStarted(key) else failed = true
                    }
                }
            ) { Text(stringResource(R.string.chat_write_to_them)) }
        },
        dismissButton = { TextButton(onClick = onClose) { Text(stringResource(R.string.action_cancel)) } }
    )
}

@Composable
internal fun chatName(row: ChatSummary): String =
    if (row.key == CrewChat.TEAM) stringResource(R.string.chat_team)
    else row.jobName.orEmpty().ifBlank { stringResource(R.string.home_untitled_job) }

@Composable
private fun ChatRow(row: ChatSummary, mine: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(Space.screen),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                chatName(row),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = if (row.unread > 0) FontWeight.Bold else FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            val who = if (mine) stringResource(R.string.chat_you) else senderName(row.lastSender)
            Text(
                row.lastBody?.let { "$who: $it" } ?: stringResource(R.string.chat_nothing_yet),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        if (row.muted) Icon(
            Icons.Filled.NotificationsOff, stringResource(R.string.chat_muted),
            Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Column(horizontalAlignment = Alignment.End) {
            Text(
                chatTime(CloudTime.parseMillis(row.lastAt)),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            if (row.tagged) Text(
                stringResource(R.string.chat_tagged_you),
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary
            )
            if (row.unread > 0) Badge { Text(countText(row.unread)) }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(chatKey: String, onBack: () -> Unit) {
    val app = currentApp()
    val chat = app.crewChat
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    val cache by chat.cache.collectAsState()
    val online by app.connectivity.online.collectAsState()
    val jobs by remember { app.repository.observeJobs() }.collectAsState(initial = emptyList())
    val messages = cache.messages[chatKey].orEmpty()
    val waiting = cache.outbox.filter { it.chat == chatKey }
    val drafts by chat.drafts.collectAsState()
    val picked = drafts[chatKey].orEmpty()
    /** What was being written here before, whether that was another visit or the moment before an edit. */
    fun kept() = chat.wordsFor(chatKey).let { TextFieldValue(it, TextRange(it.length)) }
    // Kept through a rotation, and per chat.
    var draft by rememberSaveable(chatKey, stateSaver = TextFieldValue.Saver) { mutableStateOf(kept()) }
    var replyingTo by rememberSaveable(chatKey) { mutableStateOf<String?>(null) }
    var editing by rememberSaveable(chatKey) { mutableStateOf<String?>(null) }
    // Never while changing a sent message: those words are not a new one.
    LaunchedEffect(chatKey, draft.text, editing) { if (editing == null) chat.keepWords(chatKey, draft.text) }
    var searching by rememberSaveable(chatKey) { mutableStateOf(false) }
    var cameraFile by rememberSaveable { mutableStateOf<String?>(null) }
    var menuFor by remember { mutableStateOf<ChatMessage?>(null) }
    var forwarding by remember { mutableStateOf<ChatMessage?>(null) }
    var deleting by remember { mutableStateOf<ChatMessage?>(null) }
    var atStart by remember(chatKey) { mutableStateOf(false) }
    var goTo by remember { mutableStateOf<String?>(null) }
    var lit by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var preparing by remember { mutableIntStateOf(0) }
    var recorder by remember { mutableStateOf<VoiceRecorder?>(null) }
    val problems = remember { SnackbarHostState() }
    fun say(text: String) { scope.launch { problems.currentSnackbarData?.dismiss(); problems.showSnackbar(text) } }
    fun say(text: Int) = say(context.getString(text))

    val people = cache.people[chatKey].orEmpty()
    LaunchedEffect(chatKey) { chat.lookUpPeople(chatKey) }
    val listState = rememberLazyListState()

    // Open means on screen: with the app behind something else, a new message
    // must ring and must stay unread.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle, chatKey) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                chat.openChat.value = chatKey
                chat.lookAgain()
            }
            if (event == Lifecycle.Event.ON_PAUSE && chat.openChat.value == chatKey) chat.openChat.value = null
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            if (chat.openChat.value == chatKey) chat.openChat.value = null
        }
    }
    val newest = waiting.lastOrNull()?.id ?: messages.lastOrNull()?.id
    LaunchedEffect(newest) { if (newest != null) listState.scrollToItem(0) }
    LaunchedEffect(goTo, messages) {
        val at = messages.asReversed().indexOfFirst { it.id == goTo }
        if (at >= 0) {
            listState.scrollToItem(waiting.size + at)
            lit = goTo
            goTo = null
        }
    }
    LaunchedEffect(lit) { if (lit != null) { delay(2_000); lit = null } }
    fun show(id: String) {
        scope.launch { if (chat.reach(chatKey, id)) goTo = id else say(R.string.chat_gone_far) }
    }

    /** Adds what was picked, and says once about everything that could not be. */
    fun add(count: Int, take: suspend (Int) -> ChatFiles.Picked) {
        preparing++
        scope.launch {
            try {
                val refused = mutableListOf<String>()
                for (i in 0 until count) when (val got = take(i)) {
                    is ChatFiles.Picked.No -> refused += context.getString(wordFor(got.why), got.name)
                    is ChatFiles.Picked.Ok -> if (!chat.addDraft(chatKey, got.file)) {
                        refused += context.getString(R.string.chat_file_many, ChatFiles.MAX_FILES)
                        break
                    }
                }
                if (refused.isNotEmpty()) say(refused.joinToString(" "))
            } finally {
                preparing--
            }
        }
    }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { taken ->
        val file = cameraFile?.let { File(it) }
        cameraFile = null
        if (file != null) { if (taken) add(1) { ChatFiles.takePhoto(context, file) } else file.delete() }
    }
    val media = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(ChatFiles.MAX_FILES)) { uris ->
        if (uris.isNotEmpty()) add(uris.size) { ChatFiles.take(context, uris[it]) }
    }
    val documents = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty()) add(uris.size) { ChatFiles.take(context, uris[it]) }
    }
    fun record() {
        recorder = try { VoiceRecorder(context) } catch (e: Exception) { say(R.string.chat_no_mic); null }
    }
    val microphone = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        if (allowed) record() else say(R.string.chat_no_mic)
    }
    fun stopRecording(keep: Boolean) {
        val file = recorder?.stop(keep)
        recorder = null
        if (file != null && !chat.addDraft(chatKey, file)) say(context.getString(R.string.chat_file_many, ChatFiles.MAX_FILES))
    }
    // Leaving the chat stops the microphone; what was said is thrown away.
    DisposableEffect(chatKey) { onDispose { recorder?.stop(keep = false); recorder = null } }

    fun send() {
        val changing = editing
        if (changing == null) {
            if (chat.send(chatKey, draft.text, replyingTo)) { draft = TextFieldValue(""); replyingTo = null }
            return
        }
        val m = messages.firstOrNull { it.id == changing }
        if (m == null || (draft.text.isBlank() && m.files.isEmpty())) return
        busy = true
        scope.launch {
            val done = chat.edit(chatKey, m, draft.text)
            busy = false
            if (done) { editing = null; draft = kept() }
            else say(if (canEdit(m, chat.myId)) R.string.chat_change_failed else R.string.chat_edit_late)
        }
    }

    val listed = cache.chats.firstOrNull { it.key == chatKey }
    val private = listed?.isGroup == true
    val title = if (chatKey == CrewChat.TEAM) stringResource(R.string.chat_team)
    else (listed?.jobName?.takeIf { private } ?: jobs.firstOrNull { it.syncId == chatKey }?.customerName
        ?: listed?.jobName).orEmpty()
        .ifBlank { stringResource(R.string.home_untitled_job) }
    val you = stringResource(R.string.chat_you)
    val someone = stringResource(R.string.chat_someone)
    fun nameOf(id: String?) = if (id != null && id == chat.myId) you
    else people.firstOrNull { it.id == id }?.name?.ifBlank { null } ?: someone

    menuFor?.let { m ->
        val mine = m.senderId != null && m.senderId == chat.myId
        MessageMenu(
            given = m.reactions[chat.myId],
            who = m.reactions.entries.groupBy({ it.value }, { nameOf(it.key) })
                .map { (emoji, names) -> "$emoji ${names.joinToString(", ")}" },
            acts = listOfNotNull(
                ChatAct.REPLY, ChatAct.COPY.takeIf { m.body.isNotEmpty() }, ChatAct.FORWARD,
                ChatAct.EDIT.takeIf { canEdit(m, chat.myId) }, ChatAct.DELETE.takeIf { mine }
            ),
            onReact = { emoji ->
                menuFor = null
                scope.launch { if (!chat.react(m, emoji)) say(R.string.chat_change_failed) }
            },
            onAct = { act ->
                menuFor = null
                when (act) {
                    ChatAct.REPLY -> { if (editing != null) draft = kept(); editing = null; replyingTo = m.id }
                    ChatAct.COPY -> clipboard.setText(AnnotatedString(m.body))
                    ChatAct.FORWARD -> forwarding = m
                    ChatAct.EDIT -> { replyingTo = null; editing = m.id; draft = TextFieldValue(m.body, TextRange(m.body.length)) }
                    ChatAct.DELETE -> deleting = m
                }
            },
            onClose = { menuFor = null }
        )
    }
    forwarding?.let { m ->
        PickChat(cache.chats, onClose = { forwarding = null }) { key ->
            forwarding = null
            scope.launch { say(if (chat.forward(m, key)) R.string.chat_forwarded else R.string.chat_forward_failed) }
        }
    }
    deleting?.let { m ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text(stringResource(R.string.chat_delete_ask)) },
            text = { Text(stringResource(R.string.chat_delete_body)) },
            confirmButton = {
                TextButton(onClick = {
                    deleting = null
                    if (editing == m.id) { editing = null; draft = kept() }
                    if (replyingTo == m.id) replyingTo = null
                    scope.launch { if (!chat.delete(chatKey, m)) say(R.string.chat_change_failed) }
                }) { Text(stringResource(R.string.action_delete), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text(stringResource(R.string.action_cancel)) } }
        )
    }
    BackHandler(enabled = searching) { searching = false }

    Scaffold(
        topBar = {
            ChatBar(title, onBack) {
                IconButton(onClick = { searching = !searching }) {
                    Icon(Icons.Filled.Search, stringResource(R.string.chat_search))
                }
                if (listed != null) IconButton(onClick = {
                    scope.launch { if (!chat.mute(chatKey, !listed.muted)) say(R.string.chat_change_failed) }
                }) {
                    Icon(
                        if (listed.muted) Icons.Filled.NotificationsOff else Icons.Filled.Notifications,
                        stringResource(if (listed.muted) R.string.chat_unmute else R.string.chat_mute)
                    )
                }
            }
        },
        snackbarHost = { SnackbarHost(problems) }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding()) {
            if (searching) Search(chatKey, Modifier.weight(1f), ::nameOf) { id -> searching = false; show(id) }
            else if (messages.isEmpty() && waiting.isEmpty()) {
                Box(Modifier.weight(1f).fillMaxWidth().padding(Space.screen), contentAlignment = Alignment.Center) {
                    Text(
                        stringResource(
                            when {
                                chatKey == CrewChat.TEAM -> R.string.chat_empty_team
                                private -> R.string.chat_empty_private
                                else -> R.string.chat_empty_job
                            }
                        ),
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            } else {
                LazyColumn(
                    Modifier.weight(1f).fillMaxWidth(),
                    state = listState,
                    reverseLayout = true,
                    contentPadding = PaddingValues(Space.screen),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(waiting.asReversed(), key = { it.id }) { m ->
                        WaitingBubble(m, online, onRetry = { chat.tryAgain(m.id) }, onDiscard = { chat.discard(m.id) })
                    }
                    items(messages.asReversed(), key = { it.id }) { m ->
                        SentBubble(
                            m, people, myId = chat.myId, lit = m.id == lit,
                            answered = messages.firstOrNull { it.id == m.replyTo },
                            nameOf = ::nameOf,
                            onMenu = { menuFor = m },
                            onAnswered = { m.replyTo?.let(::show) },
                            onReact = { emoji -> scope.launch { if (!chat.react(m, emoji)) say(R.string.chat_change_failed) } },
                            onProblem = { say(it) }
                        )
                    }
                    if (messages.size >= CrewChat.PAGE && !atStart) item(key = "older") {
                        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                            TextButton(onClick = {
                                scope.launch {
                                    when (val n = chat.older(chatKey)) {
                                        null -> say(R.string.chat_change_failed)
                                        else -> if (n < CrewChat.PAGE) atStart = true
                                    }
                                }
                            }) { Text(stringResource(R.string.chat_older)) }
                        }
                    }
                }
                PassingBy(messages.lastOrNull().takeIf { waiting.isEmpty() }, people.size, ::nameOf)
            }
            if (searching) return@Column

            val typed = tagBeingTyped(draft.text, draft.selection.start)
            if (typed != null) people.filter { it.name.isNotBlank() && it.name.startsWith(typed, ignoreCase = true) }
                .take(4).forEach { person ->
                    Text(
                        "@${person.name}",
                        modifier = Modifier.fillMaxWidth()
                            .clickable { draft = draft.withTag(typed, person.name) }
                            .padding(horizontal = Space.screen, vertical = 12.dp)
                    )
                    HorizontalDivider()
                }
            messages.firstOrNull { it.id == (editing ?: replyingTo) }?.let { m ->
                Row(
                    Modifier.fillMaxWidth().padding(start = Space.screen),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        stringResource(if (editing != null) R.string.chat_editing else R.string.chat_replying) + " " + gist(m),
                        Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.bodyMedium
                    )
                    IconButton(onClick = {
                        if (editing != null) draft = kept()
                        editing = null
                        replyingTo = null
                    }) { Icon(Icons.Filled.Close, stringResource(R.string.action_cancel)) }
                }
            }
            if (preparing > 0) LinearProgressIndicator(Modifier.fillMaxWidth())
            if (picked.isNotEmpty() && editing == null) DraftFiles(picked) { chat.dropDraft(chatKey, it) }

            val now = recorder
            if (now != null) RecordingRow(now, onCancel = { stopRecording(false) }, onDone = { stopRecording(true) })
            else Row(
                Modifier.fillMaxWidth().padding(end = 4.dp, start = 4.dp, top = 8.dp, bottom = 8.dp),
                verticalAlignment = Alignment.Bottom
            ) {
                if (editing == null) AttachButton(
                    onCamera = {
                        val file = ChatFiles.newDraft(context, "photo.jpg")
                        cameraFile = file.path
                        try {
                            camera.launch(FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file))
                        } catch (e: ActivityNotFoundException) {
                            say(R.string.chat_cannot_open)
                        }
                    },
                    onMedia = { media.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)) },
                    onDocuments = {
                        try { documents.launch(arrayOf("*/*")) } catch (e: ActivityNotFoundException) { say(R.string.chat_cannot_open) }
                    }
                )
                OutlinedTextField(
                    value = draft,
                    onValueChange = {
                        if (it.text.length <= CrewChat.MAX_LENGTH) {
                            if (it.text != draft.text && it.text.isNotBlank()) chat.sayTyping()
                            draft = it
                        }
                    },
                    placeholder = {
                        Text(stringResource(if (people.isEmpty()) R.string.chat_write_here else R.string.chat_write_or_tag))
                    },
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    maxLines = 5,
                    modifier = Modifier.weight(1f)
                )
                // Like any texting app: the microphone until there is something to send.
                if (draft.text.isBlank() && picked.isEmpty() && editing == null) IconButton(
                    enabled = preparing == 0,
                    onClick = {
                        val allowed = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
                        if (allowed == PackageManager.PERMISSION_GRANTED) record()
                        else microphone.launch(Manifest.permission.RECORD_AUDIO)
                    }
                ) { Icon(Icons.Filled.Mic, stringResource(R.string.chat_record)) }
                else IconButton(onClick = ::send, enabled = !busy && preparing == 0) {
                    Icon(Icons.Filled.Send, contentDescription = stringResource(R.string.chat_send))
                }
            }
        }
    }
}

private fun wordFor(why: ChatFiles.Problem): Int = when (why) {
    ChatFiles.Problem.KIND -> R.string.chat_file_kind
    ChatFiles.Problem.BIG -> R.string.chat_file_big
    ChatFiles.Problem.EMPTY -> R.string.chat_file_empty
    ChatFiles.Problem.UNREADABLE -> R.string.chat_file_unreadable
}

@Composable
private fun AttachButton(onCamera: () -> Unit, onMedia: () -> Unit, onDocuments: () -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { open = true }) { Icon(Icons.Filled.AttachFile, stringResource(R.string.chat_attach)) }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            listOf(
                Triple(R.string.chat_take_photo, Icons.Filled.PhotoCamera, onCamera),
                Triple(R.string.chat_pick_media, Icons.Filled.Image, onMedia),
                Triple(R.string.chat_pick_document, Icons.Filled.Description, onDocuments)
            ).forEach { (label, icon, act) ->
                DropdownMenuItem(
                    text = { Text(stringResource(label)) },
                    leadingIcon = { Icon(icon, contentDescription = null) },
                    onClick = { open = false; act() }
                )
            }
        }
    }
}

@Composable
private fun RecordingRow(recorder: VoiceRecorder, onCancel: () -> Unit, onDone: () -> Unit) {
    var length by remember(recorder) { mutableLongStateOf(0L) }
    LaunchedEffect(recorder) {
        while (length < ChatFiles.LONGEST_RECORDING_MS) {
            length = recorder.length
            delay(250)
        }
        onDone()
    }
    Row(Modifier.fillMaxWidth().padding(start = Space.screen, end = 4.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Filled.Mic, contentDescription = null, tint = MaterialTheme.colorScheme.error)
        Text(
            stringResource(R.string.chat_recording, ChatFiles.lengthText(length)),
            Modifier.weight(1f).padding(start = 8.dp)
        )
        TextButton(onClick = onCancel) { Text(stringResource(R.string.action_cancel)) }
        TextButton(onClick = onDone) { Text(stringResource(R.string.chat_record_stop)) }
    }
}

/** "Cal is typing", or who has read my last message. */
@Composable
private fun PassingBy(last: ChatMessage?, others: Int, nameOf: (String?) -> String) {
    val chat = currentApp().crewChat
    val typing by chat.typing.collectAsState()
    val seen by chat.seen.collectAsState()
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(typing) {
        now = System.currentTimeMillis()
        while (typing.values.any { it > now }) { delay(1_000); now = System.currentTimeMillis() }
    }
    val names = typing.filterValues { it > now }.keys.map { nameOf(it) }
    val by = seenBy(last, chat.myId, seen)
    val text = when {
        names.size == 1 -> stringResource(R.string.chat_typing, names[0])
        names.isNotEmpty() -> stringResource(R.string.chat_typing_many, names.joinToString(", "))
        by.isEmpty() -> return
        others > 1 && by.size >= others -> stringResource(R.string.chat_seen_all)
        else -> stringResource(R.string.chat_seen, by.joinToString(", ") { nameOf(it) })
    }
    Text(
        text, Modifier.padding(horizontal = Space.screen), maxLines = 1, overflow = TextOverflow.Ellipsis,
        style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
    )
}

@Composable
private fun Search(chatKey: String, modifier: Modifier, nameOf: (String?) -> String, onPick: (String) -> Unit) {
    val chat = currentApp().crewChat
    var words by rememberSaveable { mutableStateOf("") }
    var found by remember { mutableStateOf<List<ChatMessage>?>(emptyList()) }
    var asked by remember { mutableStateOf("") }
    LaunchedEffect(words) {
        val plain = words.trim()
        if (plain.length < 2) { found = emptyList(); asked = ""; return@LaunchedEffect }
        delay(300)
        found = chat.search(chatKey, plain)
        asked = plain
    }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    Column(modifier) {
        OutlinedTextField(
            words, { words = it }, Modifier.fillMaxWidth().padding(Space.screen).focusRequester(focus),
            singleLine = true, label = { Text(stringResource(R.string.chat_search)) }
        )
        val list = found
        if (list == null || (asked.isNotEmpty() && list.isEmpty())) Text(
            stringResource(if (list == null) R.string.chat_search_failed else R.string.chat_found_none),
            Modifier.padding(horizontal = Space.screen)
        )
        LazyColumn {
            items(list.orEmpty(), key = { it.id }) { m ->
                Column(Modifier.fillMaxWidth().clickable { onPick(m.id) }.padding(Space.screen)) {
                    Text(
                        (if (m.senderId == chat.myId) nameOf(m.senderId) else senderName(m.senderName)) +
                            " · " + chatTime(CloudTime.parseMillis(m.sentAt)),
                        style = MaterialTheme.typography.labelMedium
                    )
                    Text(m.body, maxLines = 3, overflow = TextOverflow.Ellipsis)
                }
                HorizontalDivider()
            }
        }
    }
}

/** The first words of a message, or what its files are. */
@Composable
private fun gist(m: ChatMessage): String {
    val file = m.files.firstOrNull()
    return when {
        m.deletedAt != null -> stringResource(R.string.chat_deleted)
        m.body.isNotEmpty() || file == null -> m.body.replace('\n', ' ')
        file.kind == ChatFiles.Kind.IMAGE -> stringResource(R.string.chat_photo)
        file.kind == ChatFiles.Kind.AUDIO -> stringResource(R.string.chat_voice)
        else -> file.name
    }
}

@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
@Composable
private fun SentBubble(
    m: ChatMessage,
    people: List<ChatPerson>,
    myId: String?,
    lit: Boolean,
    answered: ChatMessage?,
    nameOf: (String?) -> String,
    onMenu: () -> Unit,
    onAnswered: () -> Unit,
    onReact: (String) -> Unit,
    onProblem: (Int) -> Unit
) {
    val mine = m.senderId != null && m.senderId == myId
    val gone = m.deletedAt != null
    val menuLabel = stringResource(R.string.chat_more)
    Bubble(
        mine, lit,
        if (gone) Modifier
        else Modifier.combinedClickable(onClickLabel = menuLabel, onLongClickLabel = menuLabel, onLongClick = onMenu, onClick = onMenu)
    ) {
        if (!mine) Text(
            senderName(m.senderName),
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold
        )
        if (gone) {
            Text(stringResource(R.string.chat_deleted), fontStyle = FontStyle.Italic)
            Text(chatTime(CloudTime.parseMillis(m.sentAt)), style = MaterialTheme.typography.labelSmall)
            return@Bubble
        }
        if (m.replyTo != null) Row(
            Modifier.clickable(onClick = onAnswered).height(IntrinsicSize.Min).padding(vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Box(Modifier.width(3.dp).fillMaxHeight().background(MaterialTheme.colorScheme.primary))
            Column {
                if (answered != null) Text(
                    if (answered.senderId == myId) nameOf(myId) else senderName(answered.senderName),
                    style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold
                )
                Text(
                    if (answered != null) gist(answered) else stringResource(R.string.chat_earlier),
                    style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis
                )
            }
        }
        if (m.files.isNotEmpty()) SentFiles(m.files, onProblem)
        if (m.body.isNotEmpty()) Text(withNamesAndLinks(m.body, people.filter { it.id in m.tagged }.map { it.name }))
        if (myId != null && myId in m.tagged) Text(
            stringResource(R.string.chat_tagged_you),
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.primary
        )
        Text(
            chatTime(CloudTime.parseMillis(m.sentAt)) +
                if (m.editedAt != null) " · " + stringResource(R.string.chat_edited) else "",
            style = MaterialTheme.typography.labelSmall
        )
        if (m.reactions.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            m.reactions.entries.groupBy({ it.value }, { it.key }).forEach { (emoji, who) ->
                val names = emoji + " " + who.joinToString(", ") { nameOf(it) }
                val on = myId in who
                Surface(
                    onClick = { onReact(emoji) },
                    shape = RoundedCornerShape(50),
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(if (on) 2.dp else 1.dp, if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.clearAndSetSemantics {
                        contentDescription = names
                        selected = on
                        role = Role.Button
                        onClick { onReact(emoji); true }
                    }
                ) {
                    Text(if (who.size > 1) "$emoji ${who.size}" else emoji, Modifier.padding(horizontal = 10.dp, vertical = 4.dp))
                }
            }
        }
    }
}

@Composable
private fun WaitingBubble(m: OutgoingMessage, online: Boolean, onRetry: () -> Unit, onDiscard: () -> Unit) {
    Bubble(mine = true) {
        if (m.files.isNotEmpty()) WaitingFiles(m.files)
        if (m.body.isNotEmpty()) Text(m.body)
        Text(
            stringResource(
                when {
                    m.refused -> R.string.chat_not_sent
                    online -> R.string.chat_sending
                    else -> R.string.chat_waiting_signal
                }
            ),
            style = MaterialTheme.typography.labelSmall,
            color = if (m.refused) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onPrimaryContainer
        )
        if (m.refused) Row {
            TextButton(onClick = onRetry) { Text(stringResource(R.string.access_try_again)) }
            TextButton(onClick = onDiscard) { Text(stringResource(R.string.action_delete)) }
        }
    }
}

@Composable
private fun Bubble(mine: Boolean, lit: Boolean = false, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Box(Modifier.fillMaxWidth(), contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = if (mine) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
            border = if (lit) BorderStroke(2.dp, MaterialTheme.colorScheme.primary) else null,
            modifier = Modifier.widthIn(max = 300.dp)
        ) {
            Column(modifier.padding(horizontal = 12.dp, vertical = 8.dp)) { content() }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ChatBar(title: String, onBack: () -> Unit, actions: @Composable RowScope.() -> Unit = {}) {
    TopAppBar(
        title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        navigationIcon = {
            IconButton(onClick = onBack) {
                Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back))
            }
        },
        actions = actions
    )
}

@Composable
private fun senderName(raw: String?): String = raw.orEmpty().ifBlank { stringResource(R.string.chat_someone) }

/** The name in full where [typed] was being written, with the cursor after it. */
private fun TextFieldValue.withTag(typed: String, name: String): TextFieldValue {
    val start = selection.start - typed.length
    val next = text.replaceRange(start, selection.start, "$name ")
    if (next.length > CrewChat.MAX_LENGTH) return this
    return TextFieldValue(next, TextRange(start + name.length + 1))
}

/** Where the web addresses in [body] are, without the full stop or bracket that ends the sentence. */
internal fun linksIn(body: String): List<IntRange> =
    Regex("https?://[^\\s<>\"]+").findAll(body).map { found ->
        found.range.first until found.range.first + found.value.trimEnd(*".,;:!?)]'*".toCharArray()).length
    }.toList()

private fun withNamesAndLinks(body: String, names: List<String>): AnnotatedString = buildAnnotatedString {
    append(body)
    linksIn(body).forEach {
        addLink(
            LinkAnnotation.Url(
                body.substring(it),
                TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
            ),
            it.first, it.last + 1
        )
    }
    names.filter { it.isNotBlank() }.forEach { name ->
        var at = body.indexOf("@$name")
        while (at >= 0) {
            addStyle(SpanStyle(fontWeight = FontWeight.Bold), at, at + name.length + 1)
            at = body.indexOf("@$name", at + 1)
        }
    }
}

private fun countText(n: Int): String = if (n > 99) "99+" else n.toString()

/** The time alone for today, the day as well for anything older. */
internal fun chatTime(at: Long?, now: Long = System.currentTimeMillis()): String {
    if (at == null) return ""
    val a = Calendar.getInstance().apply { timeInMillis = at }
    val b = Calendar.getInstance().apply { timeInMillis = now }
    val today = a.get(Calendar.YEAR) == b.get(Calendar.YEAR) &&
        a.get(Calendar.DAY_OF_YEAR) == b.get(Calendar.DAY_OF_YEAR)
    val format = if (today) DateFormat.getTimeInstance(DateFormat.SHORT)
    else DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT)
    return format.format(Date(at))
}
