package com.fenceestimator.app.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import java.text.SimpleDateFormat
import java.util.Locale

/**
 * A day, written out in the language the app is set to.
 *
 * The app's language is its own setting, so neither Locale.US nor
 * Locale.getDefault() (the phone's language) is right for words on a screen:
 * a Spanish update to a customer read "programada para el Tuesday, December 15".
 * English is exactly as it was. Spanish and French put the day first.
 *
 * For reading only. A date that is parsed again or goes in a file keeps Locale.US.
 */
enum class DayText(private val en: String, private val es: String, private val fr: String) {
    /** Tuesday, December 15 */
    LONG("EEEE, MMMM d", "EEEE d 'de' MMMM", "EEEE d MMMM"),

    /** Tue, Dec 15 */
    SHORT("EEE, MMM d", "EEE d MMM", "EEE d MMM"),

    /** Tue, Dec 15, 2026 */
    SHORT_YEAR("EEE, MMM d, yyyy", "EEE d MMM yyyy", "EEE d MMM yyyy"),

    /** Dec 15, 2026 */
    DATE("MMM d, yyyy", "d MMM yyyy", "d MMM yyyy"),

    /** December 2026 */
    MONTH("MMMM yyyy", "MMMM 'de' yyyy", "MMMM yyyy");

    fun format(locale: Locale): SimpleDateFormat = when (locale.language) {
        "es" -> SimpleDateFormat(es, locale)
        "fr" -> SimpleDateFormat(fr, locale)
        else -> SimpleDateFormat(en, Locale.US)
    }
}

/** [DayText.format] in the language of the screen being drawn (WithAppLanguage). */
@Composable
fun rememberDayText(style: DayText): SimpleDateFormat {
    val locale = LocalContext.current.resources.configuration.locales[0]
    return remember(style, locale) { style.format(locale) }
}
