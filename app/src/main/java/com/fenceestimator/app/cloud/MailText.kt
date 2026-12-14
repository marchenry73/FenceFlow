package com.fenceestimator.app.cloud

import kotlinx.serialization.Serializable

/** One address as the server keeps it. */
@Serializable
data class MailPerson(val name: String = "", val address: String = "") {
    /** "Name <address>", or just the address. */
    val label: String
        get() {
            val a = MailText.oneLine(address)
            val n = MailText.oneLine(name).replace(Regex("[<>]"), "")
            return when {
                a.isBlank() -> n
                n.isBlank() || n.equals(a, ignoreCase = true) -> a
                else -> "$n <$a>"
            }
        }
}

/**
 * The words-and-addresses half of email: the same rules as the office's
 * website/js/lib/mail-render.mjs, so a reply written on the phone goes to the
 * same people, quoted the same way, as one written at the desk. Nothing here
 * touches the network.
 */
object MailText {
    const val MAX_FILES = 5
    const val MAX_FILES_BYTES = 10L * 1024 * 1024
    const val MAX_PEOPLE_MAILBOX = 20
    const val MAX_PEOPLE_FENCEFLOW = 10
    const val MAX_SUBJECT = 300
    const val MAX_TEXT_BYTES = 100 * 1024
    private const val MAX_QUOTE = 40 * 1024

    // The same test the server applies. It refuses, it never repairs.
    private val ADDRESS = Regex(
        "^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$",
        RegexOption.IGNORE_CASE
    )
    private val SEPARATORS = charArrayOf(',', ';', '\n', '\r')

    // Re, Fwd, and what other languages' mail apps write, with an optional counter.
    private val PREFIXES = Regex("^\\s*((re|fw|fwd|tr|rv|aw|wg|sv)\\s*(\\[\\d+]|\\(\\d+\\))?\\s*:\\s*)+", RegexOption.IGNORE_CASE)

    /** No line breaks or control characters: names and subjects are written by strangers. */
    fun oneLine(s: String?): String =
        s.orEmpty().replace(Regex("[\\p{Cntrl}\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]+"), " ").replace(Regex(" {2,}"), " ").trim()

    fun isAddress(s: String): Boolean = s.length <= 254 && ADDRESS.matches(s)

    data class Addresses(val ok: List<String>, val bad: List<String>)

    /** What was typed in To, Cc or Bcc. "Name <address>" is accepted. */
    fun addresses(typed: String): Addresses {
        val ok = LinkedHashSet<String>()
        val bad = mutableListOf<String>()
        typed.split(*SEPARATORS).map { it.trim() }.filter { it.isNotEmpty() }.forEach { piece ->
            val address = (Regex("<([^<>]*)>\\s*$").find(piece)?.groupValues?.get(1) ?: piece).trim().lowercase()
            if (isAddress(address)) ok += address else bad += piece
        }
        return Addresses(ok.toList(), bad)
    }

    fun replySubject(subject: String, forward: Boolean = false): String =
        ((if (forward) "Fwd: " else "Re: ") + oneLine(subject.replace(PREFIXES, ""))).take(MAX_SUBJECT)

    private fun capped(text: String): String {
        val t = text.replace("\r\n", "\n").replace('\r', '\n').trimEnd()
        return if (t.length > MAX_QUOTE) t.take(MAX_QUOTE) + "\n[...]" else t
    }

    /** The original below a reply. [header] is the translated "On <date>, <name> wrote:". */
    fun quoted(text: String, header: String): String =
        "\n\n" + oneLine(header) + "\n" +
            capped(text).split("\n").joinToString("\n") { if (it.startsWith(">")) ">$it" else "> $it" } + "\n"

    /** The forwarded-message block: [lines] are the translated head, From, Date and so on. */
    fun forwarded(text: String, lines: List<String>): String =
        "\n\n" + lines.joinToString("\n") { oneLine(it) } + "\n\n" + capped(text) + "\n"

    data class Recipients(val to: List<String>, val cc: List<String>)

    /**
     * Who a reply goes to. [own] is every address the company sends from; none
     * of them is ever a recipient, and neither is anything at [replyDomain],
     * the FenceFlowApp address a customer's answer is routed through.
     */
    fun replyTo(
        sentByUs: Boolean,
        from: String,
        replyTo: List<MailPerson>,
        to: List<MailPerson>,
        cc: List<MailPerson>,
        all: Boolean,
        own: Collection<String>,
        replyDomain: String? = null
    ): Recipients {
        val mine = own.map { it.trim().lowercase() }.toSet()
        fun usable(list: List<MailPerson>) = list.map { it.address.trim().lowercase() }
            .filter { isAddress(it) && it !in mine && (replyDomain.isNullOrBlank() || !it.endsWith("@" + replyDomain.lowercase())) }
            .distinct()
        val main = if (sentByUs) usable(to) else usable(replyTo).ifEmpty { usable(listOf(MailPerson(address = from))) }
        val others = when {
            !all -> emptyList()
            sentByUs -> usable(cc)
            else -> (usable(to) + usable(cc)).distinct()
        }
        return Recipients(main, others.filter { it !in main })
    }

    enum class SenderWarning { UNVERIFIED, OWN_ADDRESS }

    /** Mail that came in through the reply address, which anybody can write to. */
    fun senderWarning(source: String, from: String, own: Collection<String>, replyDomain: String?): SenderWarning? {
        if (source != "resend_inbound") return null
        val f = from.trim().lowercase()
        val us = own.any { it.trim().lowercase() == f } ||
            (!replyDomain.isNullOrBlank() && f.substringAfterLast("@", "") == replyDomain.lowercase())
        return if (us) SenderWarning.OWN_ADDRESS else SenderWarning.UNVERIFIED
    }

    /** Rough plain text of a message that came with no text of its own. */
    fun fromHtml(html: String): String = html
        .replace(Regex("(?is)<(script|style|head|title)\\b.*?</\\1\\s*>"), "")
        .replace(Regex("(?i)<br\\s*/?>"), "\n")
        .replace(Regex("(?i)<li\\b[^>]*>"), "\n- ")
        .replace(Regex("(?i)</(p|div|tr|li|h[1-6]|table|blockquote|ul|ol)\\s*>"), "\n")
        .replace(Regex("<[^>]*>"), "")
        .replace(Regex("&(#x[0-9a-fA-F]+|#\\d+|[a-zA-Z]+);")) { m -> entity(m.groupValues[1]) ?: m.value }
        .replace(Regex("[ \\t\\u00a0]+\\n"), "\n")
        .replace(Regex("\\n{3,}"), "\n\n")
        .trim()

    private fun entity(name: String): String? = when {
        name.startsWith("#") -> {
            val hex = name.length > 1 && name[1] in "xX"
            val code = if (hex) name.drop(2).toIntOrNull(16) else name.drop(1).toIntOrNull()
            if (code != null && code > 0 && Character.isValidCodePoint(code)) String(Character.toChars(code)) else ""
        }
        else -> when (name.lowercase()) {
            "amp" -> "&"; "lt" -> "<"; "gt" -> ">"; "quot" -> "\""; "apos" -> "'"; "nbsp" -> " "
            else -> null
        }
    }

    // ---- who the To box offers ----

    data class Known(val address: String, val name: String)

    /** Somebody written to before, and when. */
    data class Written(val people: List<MailPerson>, val at: String)

    /**
     * People this company has written to, newest first, then the customers on
     * its jobs. Never somebody who only wrote in: anyone can do that under any name.
     */
    fun addressBook(sent: List<Written>, customers: List<MailPerson>, own: Collection<String>, replyDomain: String?): List<Known> {
        val mine = own.map { it.trim().lowercase() }.toSet()
        val names = LinkedHashMap<String, String>()
        val last = HashMap<String, String>()
        fun add(raw: String, name: String, at: String) {
            val a = raw.trim().lowercase()
            if (!isAddress(a) || a in mine) return
            if (!replyDomain.isNullOrBlank() && a.endsWith("@" + replyDomain.lowercase())) return
            if (names[a].isNullOrBlank()) names[a] = oneLine(name)
            if (at > last[a].orEmpty()) last[a] = at
        }
        sent.forEach { w -> w.people.forEach { add(it.address, it.name, w.at) } }
        customers.forEach { c -> addresses(c.address).ok.forEach { add(it, c.name, "") } }
        return names.map { Known(it.key, it.value) }.sortedWith(
            compareByDescending<Known> { last[it.address].orEmpty() }.thenBy { it.name.ifBlank { it.address }.lowercase() }
        )
    }

    /** What to offer for what is typed: after the last comma, start-of-word matches first. */
    fun suggest(book: List<Known>, typed: String, limit: Int = 5): List<Known> {
        val taken = addresses(typed).ok.toSet()
        val q = typed.split(*SEPARATORS).last().trim().lowercase()
        fun rank(k: Known): Int {
            val hay = "${k.name} ${k.address}".lowercase()
            return when {
                q.isEmpty() -> 0
                q !in hay -> -1
                hay.startsWith(q) || hay.split(Regex("[\\s@._-]+")).any { it.startsWith(q) } -> 0
                else -> 1
            }
        }
        return book.filter { it.address !in taken }.map { rank(it) to it }.filter { it.first >= 0 }
            .sortedBy { it.first }.take(limit).map { it.second }
    }

    /** The box with the half-typed part replaced by the address that was picked. */
    fun pick(typed: String, address: String): String {
        val before = typed.take(typed.lastIndexOfAny(SEPARATORS) + 1).trim()
        return (if (before.isEmpty()) "" else "$before ") + address + ", "
    }

    // ---- what may leave ----

    /** {{blanks}} nobody filled in, which the customer would see. */
    fun unfilled(vararg texts: String): List<String> = texts
        .flatMap { t -> Regex("\\{\\{\\s*([A-Za-z0-9_]+)\\s*\\}\\}").findAll(t).map { it.groupValues[1].lowercase() }.toList() }
        .distinct()

    private val PAY_LINK = Regex("(?:buy|checkout|pay)\\.stripe\\.com|squareup\\.com|square\\.link", RegexOption.IGNORE_CASE)

    /**
     * A payment link is locked to the amount it was made for, so it never waits
     * in a queue where the price can change under it. Null when there was none.
     */
    fun withoutPayLinks(body: String): String? {
        val lines = body.split("\n")
        val kept = lines.filterNot { PAY_LINK.containsMatchIn(it) }
        return if (kept.size == lines.size) null else kept.joinToString("\n").replace(Regex("\\n{3,}"), "\n\n").trim()
    }

    /** Safe as the last part of a storage path. Never blank, never "..". */
    fun fileName(name: String): String {
        var base = name.split('/', '\\').last()
        base = java.text.Normalizer.normalize(base, java.text.Normalizer.Form.NFKD).replace(Regex("[\\u0300-\\u036f]"), "")
            .replace(Regex("[^A-Za-z0-9 ._()-]+"), "_").replace(Regex("\\s+"), " ").replace(Regex("_+"), "_")
            .trimStart(' ', '.').trimEnd(' ', '.')
        if (base.length > 120) {
            val dot = base.lastIndexOf('.')
            val ext = if (dot > 0 && base.length - dot <= 10) base.substring(dot) else ""
            base = base.take(120 - ext.length).trimEnd(' ', '.') + ext
        }
        return base.ifBlank { "file" }
    }
}
