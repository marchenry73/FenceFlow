package com.fenceestimator.app.ui.chat

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material.icons.filled.Send
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.ChatMessage
import com.fenceestimator.app.cloud.ChatPerson
import com.fenceestimator.app.cloud.ChatSummary
import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.CrewChat
import com.fenceestimator.app.cloud.OutgoingMessage
import com.fenceestimator.app.cloud.tagBeingTyped
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.theme.Space
import java.text.DateFormat
import java.util.Calendar
import java.util.Date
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
private fun ChatRow(row: ChatSummary, mine: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(Space.screen),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                if (row.key == CrewChat.TEAM) stringResource(R.string.chat_team)
                else row.jobName.orEmpty().ifBlank { stringResource(R.string.home_untitled_job) },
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

@Composable
fun ChatScreen(chatKey: String, onBack: () -> Unit) {
    val app = currentApp()
    val chat = app.crewChat
    val cache by chat.cache.collectAsState()
    val online by app.connectivity.online.collectAsState()
    val jobs by remember { app.repository.observeJobs() }.collectAsState(initial = emptyList())
    val messages = cache.messages[chatKey].orEmpty()
    val waiting = cache.outbox.filter { it.chat == chatKey }
    // Kept through a rotation, and per chat.
    var draft by rememberSaveable(chatKey, stateSaver = TextFieldValue.Saver) { mutableStateOf(TextFieldValue("")) }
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

    val listed = cache.chats.firstOrNull { it.key == chatKey }
    val private = listed?.isGroup == true
    val title = if (chatKey == CrewChat.TEAM) stringResource(R.string.chat_team)
    else (listed?.jobName?.takeIf { private } ?: jobs.firstOrNull { it.syncId == chatKey }?.customerName
        ?: listed?.jobName).orEmpty()
        .ifBlank { stringResource(R.string.home_untitled_job) }

    Scaffold(topBar = { ChatBar(title, onBack) }) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding()) {
            if (messages.isEmpty() && waiting.isEmpty()) {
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
                        SentBubble(m, people, myId = chat.myId)
                    }
                }
            }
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
            Row(
                Modifier.fillMaxWidth().padding(horizontal = Space.screen, vertical = 8.dp),
                verticalAlignment = Alignment.Bottom
            ) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { if (it.text.length <= CrewChat.MAX_LENGTH) draft = it },
                    placeholder = {
                        Text(stringResource(if (people.isEmpty()) R.string.chat_write_here else R.string.chat_write_or_tag))
                    },
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    maxLines = 5,
                    modifier = Modifier.weight(1f)
                )
                IconButton(
                    onClick = { if (chat.send(chatKey, draft.text)) draft = TextFieldValue("") },
                    enabled = draft.text.isNotBlank()
                ) {
                    Icon(Icons.Filled.Send, contentDescription = stringResource(R.string.chat_send))
                }
            }
        }
    }
}

@Composable
private fun SentBubble(m: ChatMessage, people: List<ChatPerson>, myId: String?) {
    val mine = m.senderId != null && m.senderId == myId
    Bubble(mine) {
        if (!mine) Text(
            senderName(m.senderName),
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold
        )
        Text(withNamesInBold(m.body, people.filter { it.id in m.tagged }.map { it.name }))
        if (myId != null && myId in m.tagged) Text(
            stringResource(R.string.chat_tagged_you),
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.primary
        )
        Text(chatTime(CloudTime.parseMillis(m.sentAt)), style = MaterialTheme.typography.labelSmall)
    }
}

@Composable
private fun WaitingBubble(m: OutgoingMessage, online: Boolean, onRetry: () -> Unit, onDiscard: () -> Unit) {
    Bubble(mine = true) {
        Text(m.body)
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
private fun Bubble(mine: Boolean, content: @Composable () -> Unit) {
    Box(Modifier.fillMaxWidth(), contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = if (mine) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
            modifier = Modifier.widthIn(max = 300.dp)
        ) {
            Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) { content() }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ChatBar(title: String, onBack: () -> Unit) {
    TopAppBar(
        title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        navigationIcon = {
            IconButton(onClick = onBack) {
                Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back))
            }
        }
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

private fun withNamesInBold(body: String, names: List<String>): AnnotatedString = buildAnnotatedString {
    append(body)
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
