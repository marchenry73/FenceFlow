package com.fenceestimator.app.cloud

import android.content.Context
import android.webkit.MimeTypeMap
import io.github.jan.supabase.storage.storage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull
import java.io.File

/**
 * The documents the office put on a job: a permit, a plan, a drawing.
 *
 * They are files in the job's `document` folder and nothing else
 * (website/js/lib/job-files.mjs), so there is no row to sync: the folder is
 * asked when a job is opened. What was opened once stays on the phone and
 * opens without a signal.
 */
object JobDocuments {
    /** Under filesDir. Deleted by DataOwnership when the phone changes hands. */
    const val DIR = "job_documents"

    private const val FOLDER = "document"

    /**
     * @param complete false when the server could not be asked: [files] are then
     *   only the ones this phone already has, and there may be more.
     */
    data class Listing(val files: List<ChatFile>, val complete: Boolean) {
        /** A job without documents needs no card; one that could not be asked about says so. */
        val worthShowing: Boolean get() = files.isNotEmpty() || !complete
    }

    private val ID = Regex("^[0-9a-f]{32}-")

    /** The name it had when it was picked, as far as a path can hold it. The office's documentName. */
    internal fun nameOf(path: String): String = path.substringAfterLast('/').replace(ID, "")

    /**
     * Where [path] is kept under [root]: its id becomes a folder, so the app that
     * opens it shows a name a person knows. Null for anything that is not a document.
     */
    internal fun placeOf(root: File, path: String): File? {
        val parts = path.split('/')
        if (parts.size != 4 || parts[2] != FOLDER || parts.any { it.isEmpty() || it == "." || it == ".." }) return null
        val id = ID.find(parts[3])?.value?.dropLast(1) ?: "0"
        return ChatFiles.inside(root, "${parts[0]}/${parts[1]}/$id/${nameOf(path)}")
    }

    /** The other way round: the documents of one job that are on this phone. */
    internal fun here(root: File, companyId: String, jobSyncId: String): List<ChatFile> =
        (ChatFiles.inside(root, "$companyId/$jobSyncId")?.listFiles() ?: emptyArray())
            .flatMap { folder -> folder.listFiles().orEmpty().map { folder to it } }
            .filter { (_, file) -> file.isFile && !file.name.endsWith(PART) }
            .sortedBy { (_, file) -> file.name.lowercase() }
            .map { (folder, file) ->
                val id = if (folder.name == "0") "" else folder.name + "-"
                ChatFile("$companyId/$jobSyncId/$FOLDER/$id${file.name}", file.name, size = file.length())
            }

    private const val PART = ".part"

    private fun root(context: Context) = File(context.filesDir, DIR)

    /** Asks the server, and forgets what the office has deleted since. Null when there is nobody to ask for. */
    suspend fun list(context: Context, companyId: String?, jobSyncId: String): Listing? = withContext(Dispatchers.IO) {
        if (companyId.isNullOrBlank() || jobSyncId.isBlank() || !SupabaseModule.isConfigured) return@withContext null
        val kept = here(root(context), companyId, jobSyncId)
        val found = try {
            // Without a login the folder reads as empty, which is not an answer.
            if (SupabaseModule.currentUserId() == null) null
            else SupabaseModule.client.storage.from(FileSync.BUCKET)
                .list("$companyId/$jobSyncId/$FOLDER") { limit = 1000 }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        } ?: return@withContext Listing(kept.map(::typed), complete = false)

        val files = found
            // A folder has no id, and a program is never something to open on a phone.
            .filter { it.id != null && !it.name.startsWith(".") && ChatFiles.problemWith(it.name, 1) == null }
            .sortedByDescending { it.createdAt }
            .map {
                val path = "$companyId/$jobSyncId/$FOLDER/${it.name}"
                ChatFile(
                    path, nameOf(path),
                    type = (it.metadata?.get("mimetype") as? JsonPrimitive)?.contentOrNull.orEmpty(),
                    size = (it.metadata?.get("size") as? JsonPrimitive)?.longOrNull ?: 0
                )
            }
        val still = files.mapTo(HashSet()) { it.path }
        kept.filter { it.path !in still }.forEach { placeOf(root(context), it.path)?.delete() }
        Listing(files.map(::typed), complete = true)
    }

    /** The file itself, from this phone or fetched now. Null when it cannot be had yet. */
    suspend fun fetch(context: Context, path: String): File? = withContext(Dispatchers.IO) {
        val place = placeOf(root(context), path) ?: return@withContext null
        if (place.exists()) return@withContext place
        try {
            val bytes = SupabaseModule.client.storage.from(FileSync.BUCKET).downloadAuthenticated(path)
            place.parentFile?.mkdirs()
            // Half a download must not pass for the file.
            val part = File(place.path + PART)
            part.writeBytes(bytes)
            place.takeIf { part.renameTo(it) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
    }

    /** The office's browser does not always know what a file is; its ending does, and decides which app opens it. */
    private fun typed(file: ChatFile): ChatFile {
        val plain = file.type.isBlank() || file.type == "application/octet-stream"
        if (!plain) return file
        val ending = file.name.substringAfterLast('.', "").lowercase()
        return file.copy(type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ending) ?: "application/octet-stream")
    }
}
