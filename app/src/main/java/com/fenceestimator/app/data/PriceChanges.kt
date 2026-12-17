package com.fenceestimator.app.data

/*
 * Raising or lowering many catalog prices by a percentage. The same sums as the
 * office's "Change prices by %" (catBulkNewPrice and catBulkBuildPlan in
 * dashboard.html): the same click must give the same price in both places.
 */

enum class PriceRounding { CENT, DOLLAR }

/** One item's price before and after. [item] is the row as the person was shown it. */
data class PriceChange(val item: MaterialItem, val from: Double, val to: Double) {
    fun reversed() = PriceChange(item, from = to, to = from)
}

internal fun priceAfter(old: Double, percent: Double, rounding: PriceRounding): Double {
    val raw = old * (1 + percent / 100)
    return when (rounding) {
        PriceRounding.DOLLAR -> Math.round(raw).toDouble()
        PriceRounding.CENT -> Math.round(raw * 100) / 100.0
    }
}

/**
 * What changing [items] by [percent] (below zero to lower) comes to. An item
 * without a price is left out, not multiplied up from zero, and so is one that
 * would stay the same or end up free.
 */
internal fun planPriceChange(items: List<MaterialItem>, percent: Double, rounding: PriceRounding): List<PriceChange> =
    items.filter { it.unitPrice > 0.0 }
        .map { PriceChange(it, it.unitPrice, priceAfter(it.unitPrice, percent, rounding)) }
        .filter { it.to != it.from && it.to > 0.0 }

/**
 * The stored row with its new price, or null when its price is no longer the
 * one the person was shown: somebody changed it since, and theirs stands.
 * Everything else stays, the note on where the price came from too: a
 * percentage does not check a price.
 */
internal fun MaterialItem.repriced(change: PriceChange, now: Long = System.currentTimeMillis()): MaterialItem? =
    if (unitPrice != change.from) null
    else copy(unitPrice = change.to, lastUpdated = clockAfter(lastUpdated, now))
