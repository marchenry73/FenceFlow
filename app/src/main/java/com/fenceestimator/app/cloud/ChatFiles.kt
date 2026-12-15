package com.fenceestimator.app.cloud

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.File
import java.text.Normalizer
import java.util.Locale
import java.util.UUID

/** A file of a message, as the server holds it (supabase_r110_chat_like_texting.sql). */
@Serializable
data class ChatFile(
    val path: String,
    val name: String = "",
    val type: String = "",
    val size: Long = 0,
    val w: Int? = null,
    val h: Int? = null,
    /** How long a recording is. */
    val ms: Long? = null
) {
    val kind: ChatFiles.Kind get() = ChatFiles.kindOf(type)
}

/** A file picked on this phone, in the app's own storage, not yet on the server. */
@Serializable
data class OutgoingFile(
    val local: String,
    val name: String,
    val type: String,
    val w: Int? = null,
    val h: Int? = null,
    val ms: Long? = null
) {
    val kind: ChatFiles.Kind get() = ChatFiles.kindOf(type)
}

/**
 * What may be sent in the crew chat, and where it waits on this phone. The
 * rules are the server's (can_add_chat_file); this says no sooner and in words.
 *
 * All of it is under [CrewChat.DIR], so a phone that changes hands loses it:
 * `draft` is picked and not sent, `out/<message>` is on its way, and
 * `got/<path on the server>` has arrived and opens without a signal.
 */
object ChatFiles {
    const val BUCKET = "chat-files"
    const val MAX_FILES = 10
    const val MAX_BYTES = 25L * 1024 * 1024
    const val LONGEST_RECORDING_MS = 5 * 60_000L

    /** A photo may start out this big, because it is made smaller before it goes. */
    private const val MAX_PHOTO_BYTES = 100L * 1024 * 1024
    private const val KEEP_BYTES = 300L * 1024 * 1024

    enum class Kind { IMAGE, VIDEO, AUDIO, FILE }
    enum class Problem { KIND, BIG, EMPTY, UNREADABLE }

    sealed interface Picked {
        data class Ok(val file: OutgoingFile) : Picked
        data class No(val name: String, val why: Problem) : Picked
    }

    /** Kept the same as can_add_chat_file() on the server. */
    private val RUNS = Regex(
        "\\.(apk|bat|chm|cmd|com|cpl|dll|exe|hta|htm|html|jar|js|jse|lnk|mjs|msi|msix|pif|ps1|reg|scr|sh|svg|vbe|vbs|wsf|xhtml)$",
        RegexOption.IGNORE_CASE
    )

    internal fun problemWith(name: String, size: Long): Problem? = when {
        RUNS.containsMatchIn(name) -> Problem.KIND
        size > MAX_BYTES -> Problem.BIG
        size <= 0 -> Problem.EMPTY
        else -> null
    }

    fun kindOf(type: String): Kind = when {
        Regex("image/(jpeg|png|gif|webp)").matches(type) -> Kind.IMAGE
        type.startsWith("video/") -> Kind.VIDEO
        type.startsWith("audio/") -> Kind.AUDIO
        else -> Kind.FILE
    }

    /** A name that is safe in a path, with its ending kept. The office does the same. */
    internal fun pathName(n: Int, name: String): String {
        val plain = Normalizer.normalize(name, Normalizer.Form.NFKD)
            .replace(Regex("[^A-Za-z0-9_.-]+"), "_").takeLast(80).trimStart('.', '_')
        return "$n-" + plain.ifEmpty { "file" }
    }

    fun sizeText(bytes: Long): String =
        if (bytes >= 1_048_576) String.format(Locale.getDefault(), "%.1f MB", bytes / 1_048_576.0)
        else "${(bytes / 1024).coerceAtLeast(1)} KB"

    fun lengthText(ms: Long): String =
        ((ms + 500) / 1000).let { "${it / 60}:${(it % 60).toString().padStart(2, '0')}" }

    private fun root(context: Context) = File(context.filesDir, CrewChat.DIR)
    internal fun out(context: Context, message: String) = File(root(context), "out/$message")

    /** A fresh place for something picked, photographed or recorded. */
    fun newDraft(context: Context, name: String): File =
        File(File(root(context), "draft").apply { mkdirs() }, "${UUID.randomUUID()}_${pathName(0, name)}")

    /** Where [path] is kept here, or null when it points anywhere else. */
    internal fun got(context: Context, path: String): File? = inside(File(root(context), "got"), path)

    internal fun inside(folder: File, path: String): File? =
        File(folder, path).canonicalFile.takeIf { it.path.startsWith(folder.canonicalPath + File.separator) }

    /** Copies what was picked into the app, a photo made smaller and without the place it was taken. */
    suspend fun take(context: Context, uri: Uri): Picked = withContext(Dispatchers.IO) {
        val name = nameOf(context, uri)
        val type = context.contentResolver.getType(uri)
            ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
            ?: "application/octet-stream"
        val copy = newDraft(context, name)
        try {
            when (copyUpTo(context, uri, copy, if (type.startsWith("image/")) MAX_PHOTO_BYTES else MAX_BYTES)) {
                true -> finish(context, copy, name, type)
                false -> Picked.No(name, Problem.BIG)
                null -> Picked.No(name, Problem.UNREADABLE)
            }
        } catch (e: java.io.IOException) {
            Picked.No(name, Problem.UNREADABLE)
        } catch (e: SecurityException) {
            Picked.No(name, Problem.UNREADABLE)
        }.also { if (it is Picked.No) copy.delete() }
    }

    /** False when there is more than [limit] of it, null when it cannot be opened. */
    private fun copyUpTo(context: Context, from: Uri, to: File, limit: Long): Boolean? =
        context.contentResolver.openInputStream(from)?.use { input ->
            to.outputStream().use { output ->
                val buffer = ByteArray(64 * 1024)
                var total = 0L
                while (total <= limit) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    total += n
                    output.write(buffer, 0, n)
                }
                total <= limit
            }
        }

    /** A photo just taken into [file]. */
    suspend fun takePhoto(context: Context, file: File): Picked =
        withContext(Dispatchers.IO) { finish(context, file, "photo.jpg", "image/jpeg") }

    private fun finish(context: Context, copy: File, name: String, type: String): Picked {
        var file = OutgoingFile(copy.path, name, type)
        if (type.startsWith("image/") && type != "image/gif") {
            val small = newDraft(context, "photo.jpg")
            val size = ImageCompressor.redraw(copy, small)
            if (size == null) small.delete() // Not a picture this phone can draw: it goes as it is.
            else {
                copy.delete()
                val plain = name.substringBeforeLast('.').ifBlank { "photo" } + ".jpg"
                file = OutgoingFile(small.path, plain, "image/jpeg", size.first, size.second)
            }
        }
        if (file.kind == Kind.AUDIO) file = file.copy(ms = lengthOf(copy))
        val local = File(file.local)
        val why = problemWith(file.name, local.length()) ?: return Picked.Ok(file)
        local.delete()
        return Picked.No(name, why)
    }

    private fun lengthOf(file: File): Long? = runCatching {
        MediaMetadataRetriever().run {
            try {
                setDataSource(file.path)
                extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()
            } finally {
                release()
            }
        }
    }.getOrNull()

    private fun nameOf(context: Context, uri: Uri): String = runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null }
    }.getOrNull()?.takeIf { it.isNotBlank() } ?: uri.lastPathSegment?.substringAfterLast('/') ?: "file"

    /**
     * At the start of the app: drafts nobody can get back to, files of messages
     * that stopped waiting, and the oldest of what arrived once it is a lot.
     */
    internal fun tidy(context: Context, waiting: Set<String>) {
        // A camera can push the app out of memory: what it just took is still wanted.
        val old = System.currentTimeMillis() - 60 * 60_000L
        File(root(context), "draft").listFiles()?.filter { it.lastModified() < old }?.forEach { it.delete() }
        File(root(context), "out").listFiles()?.filterNot { it.name in waiting }?.forEach { it.deleteRecursively() }
        var kept = 0L
        File(root(context), "got").walkTopDown().filter { it.isFile }.toList()
            .sortedByDescending { it.lastModified() }
            .forEach { kept += it.length(); if (kept > KEEP_BYTES) it.delete() }
    }
}
