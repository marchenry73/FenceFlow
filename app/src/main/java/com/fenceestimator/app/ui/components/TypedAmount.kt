package com.fenceestimator.app.ui.components

private val THOUSANDS = Regex("""\d{1,3}(,\d{3})+""")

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
    val lastComma = t.lastIndexOf(',')
    val lastDot = t.lastIndexOf('.')
    val plain = when {
        lastComma < 0 -> t
        lastDot > lastComma -> if (THOUSANDS.matches(t.substring(0, lastDot))) t.replace(",", "") else return null
        lastDot >= 0 -> t.replace(".", "").replace(',', '.')   // 1.250,50
        THOUSANDS.matches(t) -> t.replace(",", "")
        else -> t.replace(',', '.')
    }
    // Digits and one dot: toDouble also reads "1e5", "NaN" and "5f".
    if (!plain.all { it in '0'..'9' || it == '.' }) return null
    return plain.toDoubleOrNull()
}
