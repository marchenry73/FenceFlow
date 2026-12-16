package com.fenceestimator.app.ui.components

// [0-9], not \d: on a phone \d also matches digits of other scripts, which the
// filters below would then drop.
private val RUN = Regex("""\+?\(?[0-9][0-9\s().-]{5,}[0-9]""")
private val ABROAD = Regex("""^\+(?!1)""")
private val TEN = Regex("""^\+?(?:1[\s.-]*)?\(?[0-9]{3}\)?[\s.-]*[0-9]{3}[\s.-]*[0-9]{4}(?![0-9])""")
private val SEVEN = Regex("""^[0-9]{3}[\s.-]*[0-9]{4}(?![0-9])""")

private fun digitsIn(s: String): Int = s.count { it in '0'..'9' }

/**
 * The first phone number in a box, as a phone dials it, or "". The box is free
 * text and often holds two numbers or an extension; handed over whole, the
 * dialler made one number of all the digits in it. The office's firstPhone
 * (customer-page.mjs) is the same rule.
 */
fun firstPhone(text: String): String {
    val run = RUN.find(text)?.value.orEmpty()
    val found = if (digitsIn(run) > 11 && !ABROAD.containsMatchIn(run)) {
        (TEN.find(run) ?: SEVEN.find(run))?.value ?: run
    } else run
    // 15 digits is the most a phone number has.
    return if (digitsIn(found) in 7..15) found.filter { it in '0'..'9' || it == '+' } else ""
}

/** What to hand the dialler: the first number, or the text as typed when none is recognised ("811"). */
internal fun dialable(text: String): String = firstPhone(text).ifEmpty { text.trim() }

/** A phone number as bare digits, to compare two jobs by. "" for a made-up one such as 000-000-0000. */
internal fun phoneKey(text: String): String {
    val digits = firstPhone(text).filter { it in '0'..'9' }
    val key = if (digits.length == 11 && digits[0] == '1') digits.drop(1) else digits
    return if (key.toSet().size <= 1) "" else key
}
