package com.fenceestimator.app.ui.settings

import com.fenceestimator.app.R
import java.text.Normalizer

/**
 * SEARCH IN SETTINGS (owner's ideas list, phone business 8).
 *
 * Settings is seventeen shut cards under six headings. Somebody looking for
 * the tax rate has to know it lives in "Defaults for New Jobs", and the one
 * looking for Zelle that it is "How customers can pay you". The box at the top
 * of the screen keeps only the cards whose title, group, or list of what is
 * inside ([searchWordsRes], one string per card in every language) holds every
 * word typed.
 *
 * Every typed word must START a word of the card ("tax" finds "taxes", "rate"
 * does not find "accurate"), accents and case are ignored ("credito" finds
 * "crédito"), and order does not matter. Nothing is stored: the box empties
 * when the screen closes.
 */
internal object SettingsSearch {

    private val ACCENTS = Regex("\\p{Mn}+")
    private val NOT_A_WORD = Regex("[^\\p{L}\\p{N}]+")

    /**
     * The words of [s], folded: lower case, no accents, split on anything not
     * a letter or digit. The French ligatures are spelt out, since few phone
     * keyboards offer them ("oeuvre" finds "main-d'œuvre").
     */
    fun words(s: String): List<String> =
        Normalizer.normalize(s, Normalizer.Form.NFD).replace(ACCENTS, "").lowercase()
            .replace("œ", "oe").replace("æ", "ae")
            .split(NOT_A_WORD).filter { it.isNotEmpty() }

    /**
     * The cards to draw, in the screen's own order. A query with no words in
     * it (blank, or only punctuation) keeps every card: an empty box is not a
     * search.
     */
    fun <K> matches(query: String, cards: List<Pair<K, String>>): List<K> {
        val wanted = words(query)
        if (wanted.isEmpty()) return cards.map { it.first }
        return cards.filter { (_, text) ->
            val have = words(text)
            wanted.all { w -> have.any { it.startsWith(w) } }
        }.map { it.first }
    }

    /** The card's title as the screen draws it. Exhaustive: a new card does not compile without one. */
    fun titleRes(id: SettingsCardId): Int = when (id) {
        SettingsCardId.BUSINESS_PROFILE -> R.string.settings_business_profile
        SettingsCardId.CONTRACT_TERMS -> R.string.set_contract_terms
        SettingsCardId.ACCOUNT_AND_TEAM -> R.string.settings_account_team
        SettingsCardId.APPEARANCE -> R.string.settings_appearance
        SettingsCardId.HOME_SCREEN -> R.string.set_home_screen
        SettingsCardId.CREW_VIEW -> R.string.set_crew_view
        SettingsCardId.JOB_DEFAULTS -> R.string.set_defaults_new_jobs
        SettingsCardId.PRICING_TIERS -> R.string.set_pricing_tiers
        SettingsCardId.TOOLS_AND_MATERIALS -> R.string.set_tools_materials
        SettingsCardId.CREW_SPEED -> R.string.set_crew_speed
        SettingsCardId.ORDERING -> R.string.set_ordering
        SettingsCardId.PAYMENT_METHODS -> R.string.pm_title
        SettingsCardId.REVIEW_REQUESTS -> R.string.set_review_requests
        SettingsCardId.SECURITY -> R.string.set_security
        SettingsCardId.EXPORT -> R.string.set_export_title
        SettingsCardId.BACKUP -> R.string.settings_backup
        SettingsCardId.HELP_FEEDBACK -> R.string.settings_help_feedback
    }

    /**
     * What is inside the card, in words people type when looking for it
     * (strings_settings_search.xml, en/es/fr). Exhaustive, as [titleRes].
     */
    fun searchWordsRes(id: SettingsCardId): Int = when (id) {
        SettingsCardId.BUSINESS_PROFILE -> R.string.set_search_kw_business_profile
        SettingsCardId.CONTRACT_TERMS -> R.string.set_search_kw_contract_terms
        SettingsCardId.ACCOUNT_AND_TEAM -> R.string.set_search_kw_account_and_team
        SettingsCardId.APPEARANCE -> R.string.set_search_kw_appearance
        SettingsCardId.HOME_SCREEN -> R.string.set_search_kw_home_screen
        SettingsCardId.CREW_VIEW -> R.string.set_search_kw_crew_view
        SettingsCardId.JOB_DEFAULTS -> R.string.set_search_kw_job_defaults
        SettingsCardId.PRICING_TIERS -> R.string.set_search_kw_pricing_tiers
        SettingsCardId.TOOLS_AND_MATERIALS -> R.string.set_search_kw_tools_and_materials
        SettingsCardId.CREW_SPEED -> R.string.set_search_kw_crew_speed
        SettingsCardId.ORDERING -> R.string.set_search_kw_ordering
        SettingsCardId.PAYMENT_METHODS -> R.string.set_search_kw_payment_methods
        SettingsCardId.REVIEW_REQUESTS -> R.string.set_search_kw_review_requests
        SettingsCardId.SECURITY -> R.string.set_search_kw_security
        SettingsCardId.EXPORT -> R.string.set_search_kw_export
        SettingsCardId.BACKUP -> R.string.set_search_kw_backup
        SettingsCardId.HELP_FEEDBACK -> R.string.set_search_kw_help_feedback
    }
}
