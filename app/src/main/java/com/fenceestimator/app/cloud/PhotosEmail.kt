package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.JobPhoto
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.PhotoKind

/**
 * The job's photos, sent to the customer as attachments on an ordinary letter
 * from the company mailbox: the office's "Email the photos"
 * (jobPhotosMailCompose in website/dashboard.html, and
 * website/js/lib/photos-email.mjs for the words), from the phone.
 *
 * The person picks the photos on the job screen; only their ids travel to the
 * compose screen, which reads the files and writes the letter. The letter is on
 * screen before anything goes, and the sent email keeps its own copy of them.
 *
 * Nothing here touches the network or the disk: [gather] is handed the reading.
 */
object PhotosEmail {

    /** Who may see the button. The letter names the customer's address. */
    fun offer(mayUseMail: Boolean, seesContact: Boolean, guestDemo: Boolean, photoCount: Int): Boolean =
        mayUseMail && seesContact && !guestDemo && photoCount > 0

    /**
     * The reminder the owner asked for: finishing a job on this phone opens the
     * picker once. Only a real move into COMPLETED asks; re-picking it, or a
     * status read before the job loaded ([was] null), never does. Whether the
     * picker may open at all is still [offer]'s answer.
     */
    fun remindsOnFinish(was: JobStatus?, now: JobStatus): Boolean =
        was != null && was != JobStatus.COMPLETED && now == JobStatus.COMPLETED

    /** Whether the reminder should say no "After" photo was taken yet (nothing then starts ticked). */
    fun noAfterYet(offered: List<JobPhoto>): Boolean = offered.none { it.kind == PhotoKind.AFTER }

    /** Photos removed from the job are never offered. Newest first, as the office lists them. */
    fun offered(photos: List<JobPhoto>): List<JobPhoto> =
        photos.filter { it.deletedAt == null }.sortedByDescending { it.takenAt }

    /** "After" photos start ticked, up to what one email may carry. */
    fun firstTicked(offered: List<JobPhoto>): List<String> =
        offered.filter { it.kind == PhotoKind.AFTER }.take(MailText.MAX_FILES).map { it.syncId }

    /**
     * The ticks after one tap, or null when that would be more than one email
     * carries. A ticked warranty certificate ([certificate]) takes one file's room.
     */
    fun tick(ticked: List<String>, syncId: String, on: Boolean, certificate: Boolean = false): List<String>? = when {
        !on -> ticked - syncId
        syncId in ticked -> ticked
        ticked.size >= photoRoom(certificate) -> null
        else -> ticked + syncId
    }

    /** How many photos one email still carries beside the certificate. */
    fun photoRoom(certificate: Boolean): Int = MailText.MAX_FILES - if (certificate) 1 else 0

    /**
     * Ids only, through the screen's route, and the certificate's token when it
     * was ticked. The token is not an id, so a [decode] that does not know it
     * drops it.
     */
    fun encode(ids: List<String>, certificate: Boolean = false): String =
        (ids + listOfNotNull(com.fenceestimator.app.estimate.WarrantyCertificate.TOKEN.takeIf { certificate })).joinToString(",")

    /** Whether the warranty certificate was ticked. */
    fun wantsCertificate(arg: String): Boolean =
        arg.split(',').any { it.trim() == com.fenceestimator.app.estimate.WarrantyCertificate.TOKEN }

    /** Anything that is not an id is dropped; never more than one email carries. */
    fun decode(arg: String): List<String> =
        arg.split(',').map { it.trim() }.filter { ID.matches(it) }.distinct().take(MailText.MAX_FILES)

    private val ID = Regex("^[A-Za-z0-9-]{1,64}$")

    /** Who it goes to: the job's one address, or null with the reason. */
    sealed interface To {
        data class Ok(val address: String) : To
        data object None : To
        data object Bad : To
    }

    fun to(email: String): To {
        val typed = email.trim()
        if (typed.isEmpty()) return To.None
        val a = MailText.addresses(typed)
        return if (a.bad.isEmpty() && a.ok.size == 1) To.Ok(a.ok.single()) else To.Bad
    }

    /** The words, read from the app's strings. Each %s is filled in [letter]. */
    data class Words(
        /** %1$s company. */
        val subject: String,
        /** %1$s customer name. */
        val hello: String,
        val helloBlank: String,
        /** %1$s address. */
        val intro: String,
        val introNoAddress: String,
        /** %1$s company. */
        val thanks: String,
        /** %1$s company, %2$s phone. */
        val questions: String,
        val questionsNoPhone: String,
        /** Said after [thanks] when the warranty certificate goes too. */
        val certificate: String = ""
    )

    data class Facts(
        val companyName: String,
        val companyPhone: String,
        val customerName: String,
        val address: String
    )

    data class Letter(val subject: String, val body: String)

    // website/js/lib/quote-email.mjs: NAME_MAX, ADDRESS_MAX, PHONE_MAX.
    private const val NAME_MAX = 120
    private const val ADDRESS_MAX = 200
    private const val PHONE_MAX = 40
    private val LINKISH = Regex("(?:[a-z][a-z0-9+.-]*://|www\\.)\\S*", RegexOption.IGNORE_CASE)

    private fun line(s: String, max: Int) = MailText.oneLine(s).take(max).trim()

    /** A customer's name and address can come from the public website form: no links. */
    private fun stranger(s: String, max: Int) = line(s.replace(LINKISH, ""), max)

    /** buildPhotosEmail, sentence for sentence; [certificate] adds the one sentence about it. */
    fun letter(w: Words, f: Facts, certificate: Boolean = false): Letter {
        val company = line(f.companyName, NAME_MAX)
        val phone = line(f.companyPhone, PHONE_MAX)
        val name = stranger(f.customerName, NAME_MAX)
        val address = stranger(f.address, ADDRESS_MAX)
        return Letter(
            subject = MailText.oneLine(w.subject.format(company)).take(200),
            body = listOf(
                if (name.isBlank()) w.helloBlank else w.hello.format(name), "",
                if (address.isBlank()) w.introNoAddress else w.intro.format(address), "",
                w.thanks.format(company), "",
                *(if (certificate && w.certificate.isNotBlank()) arrayOf(w.certificate, "") else emptyArray()),
                if (phone.isBlank()) w.questionsNoPhone else w.questions.format(company, phone)
            ).joinToString("\n")
        )
    }

    /** One photo as read for the letter: its bytes and the path they came from. */
    class Picture(val bytes: ByteArray, val path: String)

    sealed interface Ready {
        data class Ok(val files: List<Attachment>) : Ready
        /** A ticked photo is no longer on the job (removed meanwhile). */
        data object Gone : Ready
        /** A ticked photo could not be read or fetched. */
        data object Unreadable : Ready
        /** More than one email carries. */
        data object TooBig : Ready
        /** No business name: the letter would come from nobody. */
        data object NoCompany : Ready
        /** The warranty certificate was ticked and could not be made (or is no longer offered). */
        data object NoCertificate : Ready
    }

    /**
     * The photos [gather] got, with the certificate after them: all or
     * nothing again, so a letter that says the certificate is attached never
     * goes without it. [pdf] null: it could not be made.
     */
    fun withCertificate(photos: Ready, name: String, pdf: ByteArray?): Ready {
        if (photos !is Ready.Ok) return photos
        if (pdf == null || pdf.isEmpty()) return Ready.NoCertificate
        if (photos.files.size + 1 > MailText.MAX_FILES) return Ready.TooBig
        if (photos.files.sumOf { it.bytes.size.toLong() } + pdf.size > MailText.MAX_FILES_BYTES) return Ready.TooBig
        return Ready.Ok(photos.files + Attachment(name, "application/pdf", pdf))
    }

    data class Attachment(val name: String, val type: String, val bytes: ByteArray)

    /**
     * The ticked photos, all of them or none: never a letter with one photo
     * fewer than was ticked (the office's rule). In the order they were ticked.
     */
    suspend fun gather(
        ids: List<String>,
        onJob: List<JobPhoto>,
        companyName: String,
        read: suspend (JobPhoto) -> Picture?
    ): Ready {
        if (MailText.oneLine(companyName).isBlank()) return Ready.NoCompany
        if (ids.isEmpty()) return Ready.Gone
        if (ids.size > MailText.MAX_FILES) return Ready.TooBig
        val live = offered(onJob).associateBy { it.syncId }
        val photos = ids.map { live[it] ?: return Ready.Gone }
        val files = mutableListOf<Attachment>()
        var total = 0L
        for (p in photos) {
            val pic = read(p) ?: return Ready.Unreadable
            if (pic.bytes.isEmpty()) return Ready.Unreadable
            total += pic.bytes.size
            if (total > MailText.MAX_FILES_BYTES) return Ready.TooBig
            val ext = Regex("\\.(jpe?g|png|webp)$", RegexOption.IGNORE_CASE).find(pic.path)?.groupValues?.get(1)?.lowercase() ?: "jpg"
            val type = when (ext) { "png" -> "image/png"; "webp" -> "image/webp"; else -> "image/jpeg" }
            files += Attachment("photo-${files.size + 1}.$ext", type, pic.bytes)
        }
        return Ready.Ok(files)
    }
}
