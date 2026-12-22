package com.fenceestimator.app.data

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

/**
 * How long the workmanship warranty printed on the contract runs (plan item
 * A8). The office sets it in Settings ("Workmanship warranty (years)",
 * company_settings key quote_warranty_years) and the customer's quote page
 * already shows it; the phone's contract said "one year" whatever the company
 * had set, so a five-year promise on the quote became one year on the paper
 * the customer signed.
 */
object WarrantyPeriod {

    /** The years a company may set, as the quote page reads them (quote-view readTrust). */
    val YEARS = 1..50

    /**
     * Contracts signed before this moment (2026-12-23T00:00Z, the first day an
     * app with this rule could be on a phone) printed "one year", and the PDF is
     * drawn again every time it is opened: they keep printing what was signed,
     * the same way [defaultContractTermsFor] keeps a signed contract's old terms.
     */
    const val COMPANY_YEARS_SINCE: Long = 1_797_984_000_000L

    /**
     * The stored value as the quote page reads it: a whole number from 1 to 50.
     * Anything else (absent, 0 from an emptied box, 2.5, text) is "not set".
     * Read from the raw JSON so that no stored value can fail the whole
     * settings read.
     */
    fun yearsOf(stored: JsonElement?): Int? {
        val p = stored as? JsonPrimitive ?: return null
        if (p.isString) return null
        val d = p.doubleOrNull ?: return null
        if (d != Math.floor(d)) return null
        return d.toInt().takeIf { it in YEARS }
    }

    /** The words that fill {WARRANTY_PERIOD} in the contract terms ("Workmanship is warranted for ..."). */
    fun words(years: Int, language: AppLanguage): String = when (language) {
        AppLanguage.SPANISH -> if (years <= 1) "un año" else "$years años"
        AppLanguage.FRENCH -> if (years <= 1) "un an" else "$years ans"
        else -> if (years <= 1) "one year" else "$years years"
    }

    /** The years to print on a contract signed at [signedAt] (null: not signed yet). */
    fun yearsFor(companyYears: Int?, signedAt: Long?): Int {
        if (signedAt != null && signedAt < COMPANY_YEARS_SINCE) return 1
        return companyYears?.takeIf { it in YEARS } ?: 1
    }
}
