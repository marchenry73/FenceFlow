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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material.icons.filled.Send
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.ChatMessage
import com.fenceestimator.app.cloud.ChatSummary
import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.CrewChat
import com.fenceestimator.app.cloud.OutgoingMessage
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.theme.Space
import java.text.DateFormat
import java.util.Calendar
import java.util.Date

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

/** The team chat first, then every job somebody has written on. */
@Composable
fun ChatListScreen(onBack: () -> Unit, onOpenChat: (String) -> Unit) {
    val chat = currentApp().crewChat
    val cache by chat.cache.collectAsState()
    LaunchedEffect(Unit) { chat.lookAgain() }
    Scaffold(topBar = { ChatBar(stringResource(R.string.chat_title), onBack) }) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding)) {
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
    var draft by rememberSaveable(chatKey) { mutableStateOf("") }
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

    val title = if (chatKey == CrewChat.TEAM) stringResource(R.string.chat_team)
    else (jobs.firstOrNull { it.syncId == chatKey }?.customerName
        ?: cache.chats.firstOrNull { it.key == chatKey }?.jobName).orEmpty()
        .ifBlank { stringResource(R.string.home_untitled_job) }

    Scaffold(topBar = { ChatBar(title, onBack) }) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding()) {
            if (messages.isEmpty() && waiting.isEmpty()) {
                Box(Modifier.weight(1f).fillMaxWidth().padding(Space.screen), contentAlignment = Alignment.Center) {
                    Text(
                        stringResource(if (chatKey == CrewChat.TEAM) R.string.chat_empty_team else R.string.chat_empty_job),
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
                        SentBubble(m, mine = m.senderId != null && m.senderId == chat.myId)
                    }
                }
            }
            Row(
                Modifier.fillMaxWidth().padding(horizontal = Space.screen, vertical = 8.dp),
                verticalAlignment = Alignment.Bottom
            ) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it.take(CrewChat.MAX_LENGTH) },
                    placeholder = { Text(stringResource(R.string.chat_write_here)) },
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    maxLines = 5,
                    modifier = Modifier.weight(1f)
                )
                IconButton(
                    onClick = { if (chat.send(chatKey, draft)) draft = "" },
                    enabled = draft.isNotBlank()
                ) {
                    Icon(Icons.Filled.Send, contentDescription = stringResource(R.string.chat_send))
                }
            }
        }
    }
}

@Composable
private fun SentBubble(m: ChatMessage, mine: Boolean) {
    Bubble(mine) {
        if (!mine) Text(
            senderName(m.senderName),
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold
        )
        Text(m.body)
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
