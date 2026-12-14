package com.fenceestimator.app.ui.chat

import android.graphics.Paint
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Forward
import androidx.compose.material.icons.filled.Reply
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.ChatSummary

/** The same ones as the office (website/js/lib/crew-chat.mjs). */
internal val QUICK_EMOJI = listOf("👍", "❤️", "😂", "😮", "😢", "🙏")
internal val MORE_EMOJI = listOf(
    "👎", "👌", "👏", "🙌", "💪", "🤝", "✅", "❌", "❗", "❓", "🔥", "🎉", "💯", "⭐", "👀", "🤔",
    "😀", "😁", "😅", "😊", "😍", "😎", "😉", "😴", "😡", "😭", "😱", "🤣", "🤷", "🤦", "👋",
    "🔨", "🛠️", "🪚", "🪵", "🧱", "🚧", "🚚", "⛽", "📷", "📍", "📅", "⏰", "💰", "☀️", "🌧️", "☕"
)

/** What can be done with one message. */
internal enum class ChatAct(val label: Int, val icon: ImageVector) {
    REPLY(R.string.chat_reply, Icons.Filled.Reply),
    COPY(R.string.chat_copy, Icons.Filled.ContentCopy),
    FORWARD(R.string.chat_forward, Icons.Filled.Forward),
    EDIT(R.string.chat_edit, Icons.Filled.Edit),
    DELETE(R.string.action_delete, Icons.Filled.Delete)
}

/** Opens on a tap or a long press of a message: emoji on top, then what can be done with it. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
internal fun MessageMenu(
    given: String?,
    /** Who gave what, a line for each emoji. */
    who: List<String>,
    acts: List<ChatAct>,
    onReact: (String) -> Unit,
    onAct: (ChatAct) -> Unit,
    onClose: () -> Unit
) {
    var all by remember { mutableStateOf(false) }
    // A phone with an older set of emoji would draw the newest ones as boxes.
    val more = remember { Paint().let { p -> MORE_EMOJI.filter { p.hasGlyph(it) } } }
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.navigationBarsPadding().verticalScroll(rememberScrollState())) {
            FlowRow(
                Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceEvenly
            ) {
                QUICK_EMOJI.forEach { Face(it, it == given, onReact) }
                if (!all) IconButton(onClick = { all = true }) {
                    Icon(Icons.Filled.Add, stringResource(R.string.chat_more_emoji))
                } else more.forEach { Face(it, it == given, onReact) }
            }
            who.forEach { Text(it, Modifier.padding(horizontal = 24.dp, vertical = 4.dp)) }
            HorizontalDivider()
            acts.forEach { act ->
                Row(
                    Modifier.fillMaxWidth().clickable { onAct(act) }.heightIn(min = 52.dp).padding(horizontal = 24.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(20.dp)
                ) {
                    val color = if (act == ChatAct.DELETE) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
                    Icon(act.icon, contentDescription = null, tint = color)
                    Text(stringResource(act.label), color = color)
                }
            }
        }
    }
}

@Composable
private fun Face(emoji: String, on: Boolean, onReact: (String) -> Unit) {
    Box(
        Modifier.size(48.dp).clip(CircleShape)
            .background(if (on) MaterialTheme.colorScheme.primaryContainer else Color.Transparent)
            .selectable(selected = on, role = Role.Button) { onReact(emoji) },
        contentAlignment = Alignment.Center
    ) { Text(emoji, fontSize = 26.sp) }
}

/** Which chat a message goes on to. */
@Composable
internal fun PickChat(chats: List<ChatSummary>, onClose: () -> Unit, onPick: (String) -> Unit) {
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(R.string.chat_forward_to)) },
        text = {
            LazyColumn(Modifier.heightIn(max = 400.dp)) {
                items(chats, key = { it.key }) { row ->
                    Box(
                        Modifier.fillMaxWidth().clickable { onPick(row.key) }.heightIn(min = 48.dp),
                        contentAlignment = Alignment.CenterStart
                    ) { Text(chatName(row)) }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onClose) { Text(stringResource(R.string.action_cancel)) } }
    )
}
