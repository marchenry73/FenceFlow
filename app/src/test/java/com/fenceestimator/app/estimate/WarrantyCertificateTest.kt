package com.fenceestimator.app.estimate

import com.fenceestimator.app.cloud.MailText
import com.fenceestimator.app.cloud.PhotosEmail
import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.WarrantyPeriod
import com.fenceestimator.app.data.defaultContractTermsFor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.Instant
import java.util.TimeZone

/**
 * Plan item A8, second part: a warranty certificate can go with the
 * finished-photos email. It promises only what the contract promised.
 */
class WarrantyCertificateTest {

    private val utc = TimeZone.getTimeZone("UTC")
    private val finished = Instant.parse("2027-03-01T15:00:00Z").toEpochMilli()
    private val signed = Instant.parse("2027-02-01T15:00:00Z").toEpochMilli()
    private val job = Job(
        customerName = "Ann Lee", address = "12 Oak St", status = JobStatus.COMPLETED,
        completedAt = finished, signedAt = signed
    )
    private val company = BusinessProfile(businessName = "Acme Fence", phone = "555-0100", warrantyYears = 5)

    private fun src(path: String) = listOf(File("src/main/$path"), File("app/src/main/$path")).first { it.isFile }.readText()

    @Test
    fun `offered on a finished job with a finish day, a company name and terms that promise a warranty`() {
        assertTrue(WarrantyCertificate.offered(job, company))
        assertFalse("not finished", WarrantyCertificate.offered(job.copy(status = JobStatus.ACCEPTED), company))
        assertFalse("finished before finish days were kept", WarrantyCertificate.offered(job.copy(completedAt = null), company))
        assertFalse("issued by nobody", WarrantyCertificate.offered(job, company.copy(businessName = "  ")))
        assertFalse("no terms printed, no warranty promised", WarrantyCertificate.offered(job, company.copy(contractTerms = "")))
        assertFalse("own terms with no warranty sentence",
            WarrantyCertificate.offered(job, company.copy(contractTerms = "Pay on completion. {TOTAL}")))
        assertTrue(WarrantyCertificate.offered(job, company.copy(contractTerms = "We stand behind it for {WARRANTY_PERIOD}.")))
        for (lang in AppLanguage.values()) {
            assertTrue("default terms in $lang carry the warranty", WarrantyCertificate.termsPromiseIt(defaultContractTermsFor(lang)))
        }
    }

    @Test
    fun `the years are the contract's own, by the same signing rule`() {
        assertEquals(5, WarrantyCertificate.years(job, company))
        assertEquals(1, WarrantyCertificate.years(job, company.copy(warrantyYears = null)))
        val oldPaper = job.copy(signedAt = WarrantyPeriod.COMPANY_YEARS_SINCE - 1)
        assertEquals("signed when the contract said one year", 1, WarrantyCertificate.years(oldPaper, company))
    }

    @Test
    fun `covered until the finish day plus the years`() {
        assertEquals(Instant.parse("2032-03-01T15:00:00Z").toEpochMilli(), WarrantyCertificate.until(finished, 5, utc))
        val leap = Instant.parse("2028-02-29T12:00:00Z").toEpochMilli()
        assertEquals(Instant.parse("2029-02-28T12:00:00Z").toEpochMilli(), WarrantyCertificate.until(leap, 1, utc))
    }

    @Test
    fun `the English sheet names who, where, when and until when`() {
        val s = WarrantyCertificate.sheet(job, company, utc)
        assertEquals("Certificate of Warranty", s.title)
        assertEquals("warranty-certificate.pdf", s.fileName)
        assertEquals(
            listOf(
                "Issued by" to "Acme Fence · 555-0100",
                "Customer" to "Ann Lee",
                "Property" to "12 Oak St",
                "Completed" to "03/01/2027",
                "Workmanship warranty" to "5 years, until 03/01/2032"
            ),
            s.rows
        )
        assertTrue(s.paragraphs[0].startsWith("Acme Fence warrants the workmanship of the fence it installed at 12 Oak St for 5 years from completion"))
        assertTrue(s.paragraphs[0].contains("Materials carry their manufacturer's warranty only"))
        assertTrue(s.paragraphs[1].endsWith("call Acme Fence at 555-0100."))
    }

    @Test
    fun `Spanish and French sheets are day-first and in the company's language`() {
        val es = WarrantyCertificate.sheet(job, company.copy(language = AppLanguage.SPANISH), utc)
        assertEquals("Certificado de garantía", es.title)
        assertEquals("Garantía de mano de obra" to "5 años, hasta el 01/03/2032", es.rows.last())
        assertEquals("certificado-de-garantia.pdf", es.fileName)
        val fr = WarrantyCertificate.sheet(job, company.copy(language = AppLanguage.FRENCH, warrantyYears = 1), utc)
        assertEquals("Certificat de garantie", fr.title)
        assertEquals("Garantie main-d'œuvre" to "un an, jusqu'au 01/03/2028", fr.rows.last())
    }

    @Test
    fun `a stranger's link never reaches the paper, and empty lines are left out`() {
        val s = WarrantyCertificate.sheet(
            job.copy(customerName = "Ann http://evil.example/x", address = ""),
            company.copy(phone = ""), utc
        )
        assertEquals("Customer" to "Ann", s.rows[1])
        assertFalse(s.rows.any { it.first == "Property" })
        assertEquals("Issued by" to "Acme Fence", s.rows[0])
        assertTrue(s.paragraphs[0].contains("installed at your property for"))
        assertTrue(s.paragraphs[1].endsWith("contact Acme Fence."))
        assertFalse(s.paragraphs.joinToString().contains("evil"))
    }

    @Test
    fun `the tick travels beside the ids and an older reader drops it`() {
        val ids = listOf("0b6c1c9e-1111-4a4a-9c9c-123456789abc", "a2")
        val arg = PhotosEmail.encode(ids, certificate = true)
        assertTrue(PhotosEmail.wantsCertificate(arg))
        assertEquals(ids, PhotosEmail.decode(arg))
        assertFalse(PhotosEmail.wantsCertificate(PhotosEmail.encode(ids)))
        assertEquals(PhotosEmail.encode(ids), PhotosEmail.encode(ids, certificate = false))
    }

    @Test
    fun `the certificate takes one file's room`() {
        val room = MailText.MAX_FILES - 1
        val full = (1..room).map { "p$it" }
        assertEquals(room, PhotosEmail.photoRoom(true))
        assertEquals(null, PhotosEmail.tick(full, "x", true, certificate = true))
        assertEquals(full + "x", PhotosEmail.tick(full, "x", true, certificate = false))
    }

    @Test
    fun `all or nothing, never a letter that says the certificate is attached without it`() {
        val photo = PhotosEmail.Attachment("photo-1.jpg", "image/jpeg", ByteArray(10))
        val ok = PhotosEmail.Ready.Ok(listOf(photo))
        val pdf = ByteArray(20)
        val with = PhotosEmail.withCertificate(ok, "warranty-certificate.pdf", pdf) as PhotosEmail.Ready.Ok
        assertEquals(listOf("photo-1.jpg", "warranty-certificate.pdf"), with.files.map { it.name })
        assertEquals("application/pdf", with.files.last().type)
        assertEquals(PhotosEmail.Ready.NoCertificate, PhotosEmail.withCertificate(ok, "c.pdf", null))
        assertEquals(PhotosEmail.Ready.NoCertificate, PhotosEmail.withCertificate(ok, "c.pdf", ByteArray(0)))
        assertEquals(PhotosEmail.Ready.Gone, PhotosEmail.withCertificate(PhotosEmail.Ready.Gone, "c.pdf", pdf))
        val five = PhotosEmail.Ready.Ok(List(MailText.MAX_FILES) { photo })
        assertEquals(PhotosEmail.Ready.TooBig, PhotosEmail.withCertificate(five, "c.pdf", pdf))
        val heavy = PhotosEmail.Ready.Ok(listOf(photo.copy(bytes = ByteArray(MailText.MAX_FILES_BYTES.toInt()))))
        assertEquals(PhotosEmail.Ready.TooBig, PhotosEmail.withCertificate(heavy, "c.pdf", pdf))
    }

    @Test
    fun `the letter says it once, after the thanks, and only when it goes`() {
        val w = PhotosEmail.Words(
            subject = "S %1\$s", hello = "Hi %1\$s,", helloBlank = "Hello,", intro = "I %1\$s", introNoAddress = "I",
            thanks = "Thanks %1\$s.", questions = "Q %1\$s %2\$s", questionsNoPhone = "Q", certificate = "Cert attached."
        )
        val f = PhotosEmail.Facts("Acme", "555", "Ann", "12 Oak")
        val plain = PhotosEmail.letter(w, f)
        assertFalse(plain.body.contains("Cert"))
        assertEquals("Hi Ann,\n\nI 12 Oak\n\nThanks Acme.\n\nCert attached.\n\nQ Acme 555", PhotosEmail.letter(w, f, certificate = true).body)
    }

    @Test
    fun `the job screen offers it, the letter asks again, and every language has the words`() {
        val screen = src("java/com/fenceestimator/app/ui/jobs/JobDetailScreen.kt")
        assertEquals(2, Regex("""certificateOffered = com\.fenceestimator\.app\.estimate\.WarrantyCertificate\.offered\(currentJob, profile\)""")
            .findAll(screen).count())
        val vm = src("java/com/fenceestimator/app/ui/mail/MailViewModels.kt")
        assertTrue(vm.contains("PhotosEmail.wantsCertificate(start.photos)"))
        assertTrue("asked again when the letter opens", vm.contains("WarrantyCertificate.offered(job, profile)"))
        assertTrue(src("java/com/fenceestimator/app/ui/jobs/JobPhotosMail.kt").contains("PhotosEmail.encode(ticked, certificate && certificateOffered)"))
        for (dir in listOf("values", "values-es", "values-fr")) {
            val xml = src("res/$dir/strings_photos_mail.xml")
            for (name in listOf("photos_mail_certificate", "photos_mail_certificate_line", "photos_mail_no_certificate")) {
                assertTrue("$dir has $name", xml.contains("name=\"$name\""))
            }
        }
    }
}
