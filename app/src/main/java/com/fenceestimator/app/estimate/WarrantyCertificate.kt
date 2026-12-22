package com.fenceestimator.app.estimate

import com.fenceestimator.app.cloud.MailText
import com.fenceestimator.app.data.AppLanguage
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.WarrantyPeriod
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/**
 * The warranty certificate that can go with the finished-photos email (plan
 * item A8, second part). One page the customer keeps with the house papers:
 * who built the fence, where, when it was finished, and until when the
 * workmanship is warranted.
 *
 * It promises nothing the contract did not: it is offered only when the
 * contract the company prints carries the warranty sentence
 * ({WARRANTY_PERIOD}), it takes the same years the contract printed
 * ([WarrantyPeriod.yearsFor] with the job's signing time), and it points to
 * the signed agreement for what is not covered. In the company's language,
 * like every document the customer gets.
 *
 * Nothing here draws: [WarrantyCertificatePdf] puts [sheet] on paper.
 */
object WarrantyCertificate {

    /** What [PhotosEmail.encode] carries, beside the photo ids, when the certificate was ticked. */
    const val TOKEN = "+warranty"

    /**
     * Whether the picker offers it: a finished job with its finish day known
     * (jobs finished before 29 Oct 2026 have none, and a certificate cannot
     * invent one), a company name to issue it, and contract terms that
     * promise a workmanship warranty at all.
     */
    fun offered(job: Job, business: BusinessProfile): Boolean =
        job.status == JobStatus.COMPLETED &&
            job.completedAt != null &&
            MailText.oneLine(business.businessName).isNotBlank() &&
            termsPromiseIt(business.contractTerms)

    /** The contract prints a warranty only from terms that carry its placeholder. */
    fun termsPromiseIt(terms: String): Boolean = terms.contains("{WARRANTY_PERIOD}")

    /** The years printed: the contract's own (same rule, same signing time). */
    fun years(job: Job, business: BusinessProfile): Int =
        WarrantyPeriod.yearsFor(business.warrantyYears, job.signedAt)

    /** The last day covered: the finish day plus the years, in [zone]. */
    fun until(completedAt: Long, years: Int, zone: TimeZone): Long =
        Calendar.getInstance(zone).apply {
            timeInMillis = completedAt
            add(Calendar.YEAR, years)
        }.timeInMillis

    data class Sheet(
        val title: String,
        /** Label and value, one per line, under the title. */
        val rows: List<Pair<String, String>>,
        /** The paragraphs below the rows. */
        val paragraphs: List<String>,
        val fileName: String
    )

    private val LINKISH = Regex("(?:[a-z][a-z0-9+.-]*://|www\\.)\\S*", RegexOption.IGNORE_CASE)

    /** A customer's name and address can come from the public website form: no links. */
    private fun stranger(s: String, max: Int) = MailText.oneLine(s.replace(LINKISH, "")).take(max).trim()

    /** The certificate's words. Call only when [offered]. */
    fun sheet(job: Job, business: BusinessProfile, zone: TimeZone = TimeZone.getDefault()): Sheet {
        val lang = business.language
        fun pick(en: String, es: String, fr: String) = when (lang) {
            AppLanguage.SPANISH -> es
            AppLanguage.FRENCH -> fr
            else -> en
        }
        // The contract's own convention: day-first in Spanish and French.
        val dates = SimpleDateFormat(if (lang == AppLanguage.ENGLISH) "MM/dd/yyyy" else "dd/MM/yyyy", Locale.US)
            .apply { timeZone = zone }
        val company = MailText.oneLine(business.businessName).take(120).trim()
        val phone = MailText.oneLine(business.phone).take(40).trim()
        val customer = stranger(job.customerName, 120)
        val address = stranger(job.address, 200)
        val finished = job.completedAt ?: 0L
        val years = years(job, business)
        val period = WarrantyPeriod.words(years, lang)
        val untilDay = dates.format(java.util.Date(until(finished, years, zone)))

        val rows = buildList {
            add(pick("Issued by", "Emitido por", "Émis par") to listOf(company, phone).filter { it.isNotBlank() }.joinToString(" · "))
            if (customer.isNotBlank()) add(pick("Customer", "Cliente", "Client") to customer)
            if (address.isNotBlank()) add(pick("Property", "Propiedad", "Propriété") to address)
            add(pick("Completed", "Terminado", "Terminé le") to dates.format(java.util.Date(finished)))
            add(pick("Workmanship warranty", "Garantía de mano de obra", "Garantie main-d'œuvre") to
                pick("$period, until $untilDay", "$period, hasta el $untilDay", "$period, jusqu'au $untilDay"))
        }
        val where = if (address.isBlank()) pick("at your property", "en su propiedad", "chez vous")
            else pick("at $address", "en $address", "au $address")
        val paragraphs = listOf(
            pick(
                "$company warrants the workmanship of the fence it installed $where for $period from completion, as set out in your signed agreement. Materials carry their manufacturer's warranty only. Your agreement lists what the warranty does not cover.",
                "$company garantiza la mano de obra de la cerca que instaló $where por $period desde la terminación, según su contrato firmado. Los materiales tienen solo la garantía de su fabricante. Su contrato indica lo que la garantía no cubre.",
                "$company garantit la main-d'œuvre de la clôture posée $where pendant $period à compter de la fin des travaux, selon votre contrat signé. Les matériaux ne sont couverts que par la garantie du fabricant. Votre contrat précise ce que la garantie ne couvre pas."
            ),
            if (phone.isBlank()) pick(
                "Keep this certificate with your home records. To make a claim, contact $company.",
                "Guarde este certificado con los documentos de su casa. Para hacer un reclamo, comuníquese con $company.",
                "Conservez ce certificat avec les papiers de votre maison. Pour une réclamation, contactez $company."
            ) else pick(
                "Keep this certificate with your home records. To make a claim, call $company at $phone.",
                "Guarde este certificado con los documentos de su casa. Para hacer un reclamo, llame a $company al $phone.",
                "Conservez ce certificat avec les papiers de votre maison. Pour une réclamation, appelez $company au $phone."
            )
        )
        return Sheet(
            title = pick("Certificate of Warranty", "Certificado de garantía", "Certificat de garantie"),
            rows = rows,
            paragraphs = paragraphs,
            fileName = pick("warranty-certificate.pdf", "certificado-de-garantia.pdf", "certificat-de-garantie.pdf")
        )
    }
}
