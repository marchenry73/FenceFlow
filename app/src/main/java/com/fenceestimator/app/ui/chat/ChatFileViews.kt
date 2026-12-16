package com.fenceestimator.app.ui.chat

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Movie
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.FileProvider
import coil.compose.AsyncImage
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.ChatFile
import com.fenceestimator.app.cloud.ChatFiles
import com.fenceestimator.app.cloud.OutgoingFile
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.theme.Space
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.File

/** The files of a message that is on the server: pictures drawn, the rest to tap. */
@Composable
internal fun SentFiles(files: List<ChatFile>, onProblem: (Int) -> Unit) {
    val chat = currentApp().crewChat
    var viewing by remember { mutableStateOf<ChatFile?>(null) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        files.forEach { file ->
            when (file.kind) {
                ChatFiles.Kind.IMAGE -> Picture(file) { viewing = file }
                ChatFiles.Kind.AUDIO -> Recording(file.ms) { currentFile(file) }
                else -> DocumentRow(file, { chat.fetch(file.path) }, onProblem)
            }
        }
    }
    viewing?.let { file -> LargePicture(file, onProblem) { viewing = null } }
}

/** The file on this phone, fetched when there is a signal; null until then. */
@Composable
private fun currentFile(file: ChatFile): File? {
    val app = currentApp()
    val online by app.connectivity.online.collectAsState()
    val here by produceState<File?>(null, file.path, online) { value = value ?: app.crewChat.fetch(file.path) }
    return here
}

@Composable
private fun Picture(file: ChatFile, onOpen: () -> Unit) {
    val here = currentFile(file)
    val w = file.w ?: 4
    val h = file.h ?: 3
    Box(
        Modifier
            .widthIn(max = 260.dp).fillMaxWidth()
            // As tall as it will be before it arrives, so nothing jumps; a very
            // long screenshot is cropped here and whole when opened.
            .aspectRatio((w.toFloat() / h).coerceIn(0.6f, 2.5f))
            .clip(RoundedCornerShape(10.dp))
            .background(MaterialTheme.colorScheme.surface)
            .clickable(onClickLabel = stringResource(R.string.chat_open_photo), onClick = onOpen),
        contentAlignment = Alignment.Center
    ) {
        if (here == null) CircularProgressIndicator(Modifier.size(28.dp))
        else AsyncImage(
            model = here, contentDescription = file.name,
            contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize()
        )
    }
}

@Composable
private fun LargePicture(file: ChatFile, onProblem: (Int) -> Unit, onClose: () -> Unit) {
    val context = LocalContext.current
    val here = currentFile(file)
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxSize().background(Color.Black).safeDrawingPadding(), contentAlignment = Alignment.Center) {
            if (here == null) CircularProgressIndicator(color = Color.White)
            else AsyncImage(
                model = here, contentDescription = file.name,
                contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize()
            )
            Row(Modifier.align(Alignment.TopEnd).padding(8.dp)) {
                if (here != null) IconButton(onClick = { if (!share(context, here, file)) onProblem(R.string.chat_cannot_open) }) {
                    Icon(Icons.Filled.Share, stringResource(R.string.chat_share), tint = Color.White)
                }
                IconButton(onClick = onClose) {
                    Icon(Icons.Filled.Close, stringResource(R.string.photo_viewer_close), tint = Color.White)
                }
            }
        }
    }
}

@Composable
internal fun DocumentRow(file: ChatFile, fetch: suspend () -> File?, onProblem: (Int) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var fetching by remember { mutableStateOf(false) }
    FileLine(
        if (file.kind == ChatFiles.Kind.VIDEO) Icons.Filled.Movie else Icons.Filled.Description,
        file.name, if (file.size > 0) ChatFiles.sizeText(file.size) else "", fetching,
        Modifier.clickable(enabled = !fetching) {
            fetching = true
            scope.launch {
                val here = fetch()
                fetching = false
                if (here == null) onProblem(R.string.chat_file_no_signal)
                else if (!open(context, here, file)) onProblem(R.string.chat_cannot_open)
            }
        }
    )
}

@Composable
private fun FileLine(icon: ImageVector, name: String, under: String, busy: Boolean, modifier: Modifier = Modifier) {
    Row(
        modifier.heightIn(min = 48.dp).padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(24.dp)) else Icon(icon, contentDescription = null)
        Column {
            Text(name, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (under.isNotEmpty()) Text(under, style = MaterialTheme.typography.labelSmall)
        }
    }
}

/** Opens it in whatever app the person has for it, or offers where to send it when there is none. */
private fun open(context: Context, here: File, file: ChatFile): Boolean = try {
    context.startActivity(
        Intent(Intent.ACTION_VIEW)
            .setDataAndType(uriOf(context, here), file.type)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    )
    true
} catch (e: ActivityNotFoundException) {
    share(context, here, file)
}

private fun share(context: Context, here: File, file: ChatFile): Boolean = try {
    val send = Intent(Intent.ACTION_SEND).setType(file.type)
        .putExtra(Intent.EXTRA_STREAM, uriOf(context, here))
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    send.clipData = android.content.ClipData.newRawUri(file.name, uriOf(context, here))
    context.startActivity(Intent.createChooser(send, null))
    true
} catch (e: ActivityNotFoundException) {
    false
}

private fun uriOf(context: Context, file: File) =
    FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)

/** Only one recording is heard at a time. */
private var stopOther: (() -> Unit)? = null

/** Play, pause and how far along. [file] is null until the recording is on this phone. */
@Composable
internal fun Recording(ms: Long?, file: @Composable () -> File?) {
    val here = file()
    val player = remember(here) { here?.let { f -> runCatching { MediaPlayer().apply { setDataSource(f.path); prepare() } }.getOrNull() } }
    var playing by remember(here) { mutableStateOf(false) }
    var at by remember(here) { mutableFloatStateOf(0f) }
    val stop = remember(player) { { if (playing) { player?.pause(); playing = false } } }
    DisposableEffect(player) {
        player?.setOnCompletionListener { playing = false; at = 0f }
        onDispose {
            if (stopOther === stop) stopOther = null
            player?.release()
        }
    }
    LaunchedEffect(playing) {
        while (playing && player != null) {
            at = player.currentPosition / player.duration.coerceAtLeast(1).toFloat()
            delay(200)
        }
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        IconButton(enabled = player != null, onClick = {
            if (playing) stop()
            else {
                stopOther?.takeIf { it !== stop }?.invoke()
                stopOther = stop
                player?.start()
                playing = true
            }
        }) {
            Icon(
                if (playing) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                stringResource(if (playing) R.string.chat_pause else R.string.chat_play)
            )
        }
        LinearProgressIndicator(progress = { at }, modifier = Modifier.width(110.dp))
        Text(ChatFiles.lengthText(player?.duration?.toLong() ?: ms ?: 0), style = MaterialTheme.typography.labelSmall)
    }
}

/** The files of a message still on this phone. */
@Composable
internal fun WaitingFiles(files: List<OutgoingFile>) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        files.forEach { file ->
            when (file.kind) {
                ChatFiles.Kind.IMAGE -> AsyncImage(
                    model = File(file.local), contentDescription = file.name, contentScale = ContentScale.Crop,
                    modifier = Modifier.widthIn(max = 200.dp).fillMaxWidth().aspectRatio(
                        ((file.w ?: 4).toFloat() / (file.h ?: 3)).coerceIn(0.6f, 2.5f)
                    ).clip(RoundedCornerShape(10.dp))
                )
                ChatFiles.Kind.AUDIO -> FileLine(Icons.Filled.Mic, stringResource(R.string.chat_voice), ChatFiles.lengthText(file.ms ?: 0), false)
                ChatFiles.Kind.VIDEO -> FileLine(Icons.Filled.Movie, file.name, "", false)
                ChatFiles.Kind.FILE -> FileLine(Icons.Filled.Description, file.name, "", false)
            }
        }
    }
}

/** What is picked and not sent, each with a way to take it out again. */
@Composable
internal fun DraftFiles(files: List<OutgoingFile>, onDrop: (OutgoingFile) -> Unit) {
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = Space.screen, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        files.forEach { file ->
            Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surfaceVariant) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.padding(start = 8.dp)) {
                        when (file.kind) {
                            ChatFiles.Kind.IMAGE -> AsyncImage(
                                model = File(file.local), contentDescription = file.name, contentScale = ContentScale.Crop,
                                modifier = Modifier.padding(vertical = 8.dp).size(56.dp).clip(RoundedCornerShape(6.dp))
                            )
                            ChatFiles.Kind.AUDIO -> Recording(file.ms) { File(file.local) }
                            else -> Text(
                                file.name, maxLines = 2, overflow = TextOverflow.Ellipsis,
                                style = MaterialTheme.typography.bodyMedium, modifier = Modifier.widthIn(max = 140.dp)
                            )
                        }
                    }
                    IconButton(onClick = { onDrop(file) }) {
                        Icon(Icons.Filled.Close, stringResource(R.string.chat_remove_file, file.name))
                    }
                }
            }
        }
    }
}

/** The microphone, from the press to the file. */
internal class VoiceRecorder(context: Context) {
    private val file = ChatFiles.newDraft(context, "voice.m4a")
    private val began = System.currentTimeMillis()

    @Suppress("DEPRECATION")
    private val recorder = (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(context) else MediaRecorder())
        .apply {
            try {
                setAudioSource(MediaRecorder.AudioSource.MIC)
                setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                setAudioEncodingBitRate(48_000)
                setAudioSamplingRate(44_100)
                setOutputFile(file.path)
                prepare()
                start()
            } catch (e: Exception) {
                release() // The microphone belongs to somebody else again.
                file.delete()
                throw e
            }
        }

    val length: Long get() = System.currentTimeMillis() - began

    /** Null when it was too short to hold anything, or [keep] is false. */
    fun stop(keep: Boolean): OutgoingFile? {
        val ms = length
        val whole = runCatching { recorder.stop() }.isSuccess
        recorder.release()
        if (keep && whole && file.length() > 0) return OutgoingFile(file.path, "voice.m4a", "audio/mp4", ms = ms)
        file.delete()
        return null
    }
}
