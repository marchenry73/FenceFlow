package com.fenceestimator.app.cloud

import android.content.Context
import io.github.jan.supabase.exceptions.RestException
import io.github.jan.supabase.storage.storage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Puts the files that matter into the cloud, not just the rows.
 *
 * Signatures, survey images and job photos were only ever on the phone that
 * created them. Change phones and a signed change order kept its date and its
 * amount but lost the signature -- exactly the part you would need in a
 * dispute. Same for the before-and-after photos and the survey the fence line
 * was traced on.
 *
 * Files are stored under {company}/{job}/{kind}/{name}, so the storage policy
 * can scope access by company the same way the database does.
 */
object FileSync {

    const val BUCKET = "job-files"

    /**
     * Uploads a local file and returns its storage path, or null if it can't.
     *
     * Never throws. A failed upload must not stop someone capturing a signature
     * or finishing a job -- the file stays on the phone and the next sync tries
     * again, which is the same promise the rest of the app makes offline.
     */
    suspend fun upload(
        companyId: String,
        jobSyncId: String,
        kind: String,
        localPath: String
    ): String? = withContext(Dispatchers.IO) {
        if (!SupabaseModule.isConfigured) return@withContext null
        val file = File(localPath)
        if (!file.exists() || file.length() == 0L) return@withContext null

        val remotePath = "$companyId/$jobSyncId/$kind/${file.name}"
        val writeOnce = kind in WRITE_ONCE_KINDS
        runCatching {
            SupabaseModule.client.storage.from(BUCKET)
                // Asking for an upsert makes Storage check UPDATE permission
                // BEFORE it writes anything. Signed-contract images are
                // write-once on the server (job_files_signatures_are_write_once),
                // so asking to overwrite one is refused even when the object
                // does not exist yet -- which silently stopped every signature
                // and final sign-off from ever uploading, on an OWNER's phone
                // as much as a crew member's. These two kinds are never
                // legitimately overwritten, so they are uploaded as a plain
                // create.
                .upload(remotePath, file.readBytes()) { upsert = !writeOnce }
            remotePath
        }.recoverCatching { e ->
            // A write-once file whose object is already there IS uploaded --
            // an earlier attempt got the bytes up and only the local
            // bookkeeping was lost. Reporting that as a failure is what leaves
            // a file "unsynced" for ever and blocks sign-out.
            if (writeOnce && looksLikeAlreadyThere(e)) remotePath else throw e
        }.getOrNull()
    }

    /**
     * Kinds the server treats as write-once: the customer's signature on the
     * quote, the final sign-off, and a signed change order's drawing. Nothing
     * in the product ever replaces one: every capture gets a new file name
     * (a change order signed again is a new file, ChangeOrderEdits.signedFor).
     *
     * "change-order" is here BEFORE the server holds it (r137, which must not
     * be run until every phone has this build): a phone that still asks for an
     * upsert on a write-once folder is refused even for a new file.
     */
    internal val WRITE_ONCE_KINDS = setOf("signature", "final-sign-off", "change-order")

    /**
     * Read from the answer only. The client's message also carries the URL,
     * and a file's name is digits and a uuid: a refused signature whose name
     * held "409" was marked uploaded, and never tried again.
     */
    internal fun looksLikeAlreadyThere(e: Throwable): Boolean =
        generateSequence(e) { it.cause }.any {
            val rest = it as? RestException
            val said = (listOfNotNull(rest?.error, rest?.description) + it.message.orEmpty().substringBefore("URL:"))
                .joinToString(" ").replace(Regex("""https?://\S+"""), " ").lowercase()
            rest?.statusCode == 409 || "duplicate" in said || "already exists" in said || "already_exists" in said
        }

    /** Half a file must not pass for the file: written beside it, then given its name. */
    internal fun writeWhole(place: File, bytes: ByteArray): Boolean {
        // Its own name each time: two downloads of one file shared ".part", and the
        // first to finish gave the real name to what the second was still writing.
        val part = File(place.path + "." + System.nanoTime() + ".part")
        try {
            part.writeBytes(bytes)
            return part.renameTo(place)
        } finally {
            part.delete()
        }
    }

    /**
     * Downloads a stored file if this phone hasn't got it, and returns the
     * local path. Returns null rather than throwing when offline, so a missing
     * image degrades to "not shown yet" instead of a crash.
     */
    suspend fun ensureLocal(
        context: Context,
        remotePath: String,
        subdir: String
    ): String? = withContext(Dispatchers.IO) {
        if (!SupabaseModule.isConfigured) return@withContext null

        val dir = File(context.filesDir, subdir).apply { mkdirs() }
        val local = File(dir, remotePath.substringAfterLast('/'))
        // Already here. Files are content, not records -- once downloaded they
        // do not change, so re-fetching would only cost data on a phone plan.
        if (local.exists() && local.length() > 0L) return@withContext local.absolutePath

        runCatching {
            val bytes = SupabaseModule.client.storage.from(BUCKET).downloadAuthenticated(remotePath)
            if (writeWhole(local, bytes)) local.absolutePath else null
        }.getOrNull()
    }

    /** Removes a stored file, used when its record is deleted. */
    suspend fun remove(remotePath: String) = withContext(Dispatchers.IO) {
        if (!SupabaseModule.isConfigured) return@withContext
        runCatching { SupabaseModule.client.storage.from(BUCKET).delete(remotePath) }
        Unit
    }
}
