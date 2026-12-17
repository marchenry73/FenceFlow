package com.fenceestimator.app.cloud

import android.content.Context
import com.fenceestimator.app.data.ChangeOrder
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.Repository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * Gets the files that matter off the phone and into the cloud.
 *
 * Runs as part of the normal sync rather than at capture time, for the same
 * reason everything else here does: a signature taken in a yard with no signal
 * still has to be captured, and still has to survive. Anything without a
 * storage path yet gets uploaded the next time there is a connection.
 *
 * Order matters -- signatures first. They are the evidence a signed change
 * order exists at all, and the only item on this list you cannot recreate.
 */
class JobFileUploader(
    private val scope: CoroutineScope,
    private val repository: Repository,
    private val context: Context
) {

    fun uploadPending(companyId: String) {
        scope.launch { runCatching { uploadAll(companyId) } }
    }

    private suspend fun uploadAll(companyId: String) {
        repository.getAllJobs().forEach { job ->
            // 1. Acceptance signature -- the customer agreeing to the price.
            send(companyId, job, JobPicture.SIGNATURE)

            // 2. The completion sign-off -- the customer confirming the finished
            //    work, not just the price. As irreplaceable as the acceptance
            //    signature above, and this branch was simply missing: nothing
            //    ever uploaded it, so a job finished in a yard with no signal
            //    kept its sign-off on whichever phone captured it and nowhere
            //    else -- gone the moment that phone was lost, wiped, or handed
            //    to somebody else.
            send(companyId, job, JobPicture.FINAL_SIGN_OFF)

            // 3. The survey the fence line was traced on. Without it the
            //    drawing still measures correctly but sits on a blank grid,
            //    and nobody can check it against the property.
            send(companyId, job, JobPicture.SURVEY)

            // 4. Change order signatures -- the evidence for extra work billed.
            repository.getChangeOrders(job.id).forEach { order ->
                if (order.signatureStoragePath == null && order.signatureImagePath != null) {
                    FileSync.upload(companyId, job.syncId, "change-order", order.signatureImagePath)?.let { remote ->
                        repository.updateChangeOrderStoredFile(order) { it.signatureSent(order, remote) }
                    }
                }
            }

            // 5. Before and after photos. Last because they are the largest and
            //    the least likely to be needed in a dispute -- on a phone plan
            //    the order these go up in is a real cost.
            repository.getPhotos(job.id).forEach { photo ->
                // A BLANK PATH IS A ROW THAT ARRIVED BEFORE ITS FILE.
                //
                // Photos sync as rows now, so this list contains pictures
                // taken on another device whose file has not been fetched
                // yet. There is nothing local to upload for those, and
                // ImageCompressor would be handed an empty path.
                // downloadMissing() below is what fills them in.
                //
                // getPhotos() already hides the ones stamped deleted, so a
                // removed photo is never uploaded either.
                if (photo.storagePath == null && photo.filePath.isNotBlank()) {
                    // Shrunk before it goes up. A phone photo is four to eight
                    // megabytes and a crew takes a dozen a job -- untouched,
                    // they fill storage and spend the crew's data in a yard
                    // where the signal is already poor.
                    //
                    // The compressed copy is a temporary file, uploaded and
                    // then deleted. The original on the phone is never touched:
                    // it is the user's own photo, and the full-quality version
                    // is the one they zoom into on the device that took it.
                    //
                    // Deliberately photos only. Survey images carry the pixel
                    // space the fence line and its scale are measured in, and
                    // signatures are line art that JPEG smears -- see the note
                    // in ImageCompressor.
                    val toUpload = ImageCompressor.compressForUpload(photo.filePath, context.cacheDir)
                    FileSync.upload(companyId, job.syncId, "photo", toUpload)?.let { remote ->
                        // updatedAt moves with it ON PURPOSE: the push only
                        // sends a photo row whose local clock beats the
                        // cloud's, so without this the storage path would
                        // stay on this phone and no other device would ever
                        // learn where the picture is -- the same silence the
                        // missing rows caused in the first place.
                        repository.updatePhotoAtomically(photo) { photo ->
                            photo.copy(storagePath = remote, updatedAt = com.fenceestimator.app.data.clockAfter(photo.updatedAt))
                        }
                    }
                    if (toUpload != photo.filePath) {
                        runCatching { java.io.File(toUpload).delete() }
                    }
                }
            }
        }
    }

    /**
     * Fetches files this phone is missing. Called after a pull, so a new device
     * ends up with the signatures and surveys as well as the rows.
     */
    suspend fun downloadMissing() {
        repository.getAllJobs().forEach { job ->
            JobPicture.entries.forEach { picture ->
                val remote = picture.storedOf(job) ?: return@forEach
                if (picture.localOf(job)?.let { java.io.File(it).exists() } == true) return@forEach
                FileSync.ensureLocal(context, remote, picture.folder)?.let { local ->
                    repository.updateJobAtomically(job.id) { now -> picture.fetched(now, job, local) }
                }
            }
            repository.getChangeOrders(job.id).forEach { order ->
                order.signatureStoragePath?.let { remote ->
                    if (order.signatureImagePath == null || !java.io.File(order.signatureImagePath).exists()) {
                        FileSync.ensureLocal(context, remote, "signatures")?.let { local ->
                            // A downloaded file, not an edit: the push queue is
                            // left as it is (Repository.updateChangeOrderLocalFile).
                            repository.updateChangeOrderLocalFile(order) { now ->
                                now.takeIf { it.signatureStoragePath == remote }?.copy(signatureImagePath = local)
                            }
                        }
                    }
                }
            }
            repository.getPhotos(job.id).forEach { photo ->
                photo.storagePath?.let { remote ->
                    if (!java.io.File(photo.filePath).exists()) {
                        FileSync.ensureLocal(context, remote, "photos")?.let { local ->
                            // A DOWNLOAD, NOT AN EDIT -- so updatedAt stays
                            // where it is. Where the file landed on this
                            // handset is this handset's business; bumping the
                            // clock would push a row whose only change is a
                            // path no other device can use.
                            repository.updatePhotoAtomically(photo) { photo -> photo.copy(filePath = local) }
                        }
                    }
                }
            }
        }
    }

    private suspend fun send(companyId: String, job: Job, picture: JobPicture) {
        val file = picture.localOf(job)
        if (picture.storedOf(job) != null || file == null) return
        FileSync.upload(companyId, job.syncId, picture.kind, file)?.let { remote ->
            repository.updateJobAtomically(job.id) { now -> picture.sent(now, job, remote) }
        }
    }
}

/**
 * The three pictures kept on the job row itself.
 *
 * A file takes seconds to minutes to travel, and the jobs are read once, before
 * the first of them. Writing that copy back put the whole row as it was over
 * whatever had been typed, signed or fetched since, edit clock and all, so it
 * was gone without a trace. Only the path goes on now, onto the row as it is at
 * that moment, and only while the row still has the file the path belongs to.
 */
internal enum class JobPicture(
    /** The folder in the bucket, and the one on this phone. */
    val kind: String,
    val folder: String,
    val localOf: (Job) -> String?,
    val storedOf: (Job) -> String?,
    private val withLocal: (Job, String) -> Job,
    private val withStored: (Job, String) -> Job
) {
    SIGNATURE("signature", "signatures", { it.signatureImagePath }, { it.signatureStoragePath },
        { job, path -> job.copy(signatureImagePath = path) }, { job, path -> job.copy(signatureStoragePath = path) }),
    FINAL_SIGN_OFF("final-sign-off", "signatures", { it.finalSignOffImagePath }, { it.finalSignOffStoragePath },
        { job, path -> job.copy(finalSignOffImagePath = path) }, { job, path -> job.copy(finalSignOffStoragePath = path) }),
    SURVEY("survey", "surveys", { it.surveyImagePath }, { it.surveyStoragePath },
        { job, path -> job.copy(surveyImagePath = path) }, { job, path -> job.copy(surveyStoragePath = path) });

    /** [now] with the place [was]'s file went up to, or null when it has another file or place by now. */
    fun sent(now: Job, was: Job, remote: String): Job? =
        if (localOf(now) == localOf(was) && storedOf(now) == null) withStored(now, remote) else null

    /** [now] with the file just fetched for [was], or null when it belongs to another picture by now. */
    fun fetched(now: Job, was: Job, local: String): Job? =
        if (storedOf(now) == storedOf(was) && localOf(now) == localOf(was)) withLocal(now, local) else null
}

/** This order with the place [was]'s signature went up to; null once it was repriced or signed again. */
internal fun ChangeOrder.signatureSent(was: ChangeOrder, remote: String): ChangeOrder? =
    if (signatureImagePath == was.signatureImagePath && signedAt == was.signedAt && signatureStoragePath == null) {
        copy(signatureStoragePath = remote)
    } else null
