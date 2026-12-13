package com.fenceestimator.app.ui.components

/** Not starting with a zero: `0,125` is an eighth. */
private val THOUSANDS = Regex("""[1-9]\d{0,2}(,\d{3})+""")

/**
 * A rate, price or percentage the way somebody types it: `25`, `$1,250.50`,
 * `25,5`, `15%`. Blank is zero, because an empty rate box means "none".
 *
 * NULL means "this was not a number", and the caller must say so. The pay-rate
 * and pricing-tier windows used `toDoubleOrNull() ?: 0.0`, so `25/hr` paid
 * somebody nothing, `15%` was a markup of zero, and `1,250` was $1.25.
 * Below zero is null too: the database refuses it, and the row would then sit
 * on the phone never reaching the office.
 */
internal fun typedAmount(text: String): Double? {
    val t = text.trim().removePrefix("$").removeSuffix("%").trim()
    if (t.isEmpty()) return if (text.isBlank()) 0.0 else null
    val plain = withoutCommas(t) ?: return null
    // Digits and one dot: toDouble also reads "1e5", "NaN" and "5f".
    if (!plain.all { it in '0'..'9' || it == '.' }) return null
    return plain.toDoubleOrNull()
}

/**
 * A comma is a thousand in `1,250` and a decimal mark in `8,5`. This is the
 * only place that decides which, so every box agrees. Give it the text AS
 * TYPED: a box that swaps the comma for a dot first has already lost the
 * difference. Null when the commas make no sense. Checks nothing else.
 */
internal fun withoutCommas(number: String): String? {
    val sign = if (number.startsWith("-")) "-" else ""
    val t = number.removePrefix("-")
    val lastComma = t.lastIndexOf(',')
    val lastDot = t.lastIndexOf('.')
    return sign + when {
        lastComma < 0 -> t
        lastDot > lastComma -> if (THOUSANDS.matches(t.substring(0, lastDot))) t.replace(",", "") else return null
        lastDot >= 0 -> t.replace(".", "").replace(',', '.')   // 1.250,50
        THOUSANDS.matches(t) -> t.replace(",", "")
        else -> t.replace(',', '.')
    }
}

/** What an amount box keeps of what was typed. The comma stays; see [withoutCommas]. */
internal fun amountKeys(typed: String): String = typed.filter { it.isDigit() || it == '.' || it == ',' }

/** A typed length in feet. Null for an empty box, and for what is not a number. */
internal fun typedFeet(text: String): Float? = if (text.isBlank()) null else typedAmount(text)?.toFloat()

/** Something is typed and it is not a number. An empty box is not a mistake. */
internal fun isUnreadable(text: String): Boolean = text.isNotBlank() && typedAmount(text) == null
