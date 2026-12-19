package com.fenceestimator.app.cloud

import kotlinx.serialization.Serializable

/** A saved letter from Settings → Mail templates in the office. Written there, used here too. */
@Serializable
data class MailTemplate(
    val id: String,
    val name: String = "",
    val subject: String = "",
    val body: String = ""
)

/**
 * MAIL TEMPLATES ON THE PHONE.
 *
 * The office's rules (TEMPLATE_VARS, fillTemplate, firstNameOf in
 * website/js/lib/mail-render.mjs, applyMailTemplate in dashboard.html), so one
 * template reads the same from either place. Templates are written in the
 * office; the phone only uses them.
 *
 * A placeholder with nothing behind it is LEFT STANDING and named, never
 * blanked: "Hi ," reaches the customer as a mistake nobody saw. Send already
 * refuses once over a standing one ([MailText.unfilled]).
 */
object MailTemplates {
    /** The placeholders a template may use: the office's list, in its order. */
    val VARS = listOf(
        "customer_first_name",
        "customer_name",
        "company_name",
        "company_phone",
        "job_address",
        "job_date",
        "quote_total"
    )

    private val PLACEHOLDER = Regex("\\{\\{\\s*([A-Za-z0-9_]+)\\s*\\}\\}")

    data class Filled(val text: String, val missing: List<String>)

    /** [facts] by placeholder name. Unknown names and blank values stay as typed and are named. */
    fun fill(text: String, facts: Map<String, String>): Filled {
        val missing = mutableListOf<String>()
        val out = PLACEHOLDER.replace(text) { m ->
            val name = m.groupValues[1].lowercase()
            val value = facts[name]?.trim().orEmpty()
            if (value.isEmpty()) {
                if (name !in missing) missing += name
                m.value
            } else value
        }
        return Filled(out, missing)
    }

    /** First word of a name. Blank stays blank, so it is named as missing. */
    fun firstNameOf(full: String?): String = MailText.oneLine(full).split(Regex("\\s+")).firstOrNull().orEmpty()

    /** What the phone knows about the letter's job and company. Null or blank is "not known". */
    data class Facts(
        val customerName: String? = null,
        val companyName: String? = null,
        val companyPhone: String? = null,
        val jobAddress: String? = null,
        /** Already written out in the person's own way of writing a date. */
        val jobDate: String? = null,
        /** Already written as money. */
        val quoteTotal: String? = null
    ) {
        fun asMap(): Map<String, String> = mapOf(
            "customer_first_name" to firstNameOf(customerName),
            "customer_name" to MailText.oneLine(customerName),
            "company_name" to companyName.orEmpty(),
            "company_phone" to companyPhone.orEmpty(),
            "job_address" to MailText.oneLine(jobAddress),
            "job_date" to jobDate.orEmpty(),
            "quote_total" to quoteTotal.orEmpty()
        )
    }

    data class Applied(val subject: String, val body: String, val missing: List<String>)

    /**
     * The template on the letter. The subject only when none is written yet;
     * the body always, ABOVE what is already there and never over it: losing
     * what was typed because a template was looked at stops anybody using them.
     */
    fun apply(t: MailTemplate, facts: Facts, subject: String, body: String): Applied {
        val map = facts.asMap()
        val s = fill(t.subject, map)
        val b = fill(t.body, map)
        return Applied(
            subject = if (subject.isBlank()) MailText.oneLine(s.text).take(MailText.MAX_SUBJECT) else subject,
            body = if (body.isNotBlank()) b.text + "\n\n" + body else b.text,
            // Only what lands on the letter: a subject left alone cannot be missing anything.
            missing = ((if (subject.isBlank()) s.missing else emptyList()) + b.missing).distinct()
        )
    }
}
