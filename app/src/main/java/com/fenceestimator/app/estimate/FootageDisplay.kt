package com.fenceestimator.app.estimate

import java.util.Locale

/**
 * A length of fence as the customer reads it: WHOLE FEET, wherever they read
 * it.
 *
 * The same job's footage used to be printed three ways. The quote link they
 * approve rounds to whole feet, total and per run both (`website/quote.html`,
 * `Math.round(totalFt)` at ~969 and `Math.round(ft)` at ~1005). The contract
 * and invoice PDF printed each RUN in whole feet and then the billed TOTAL to
 * one decimal, so the document disagreed with itself as well as with the
 * quote: a 200.5 ft job was approved as "201 ft" and signed as "200.5 ft",
 * with the runs listed above the total adding up to 201.
 *
 * Nobody is defrauded by half a foot. But the quote and the contract are the
 * two pages a customer reads carefully, and a figure that changes between the
 * one they approved and the one they sign is a question the contractor has to
 * answer standing in somebody's garden, with no good answer available. The
 * price never moved; the only thing wrong was the number printed beside it.
 *
 * WHOLE FEET, because that is what the customer already approved and what the
 * PDF's own per-run lines already said. Java's `%.0f` and JavaScript's
 * `Math.round` both round a half up and neither inserts a grouping separator,
 * so 200.5 reads 201 on the link and 201 on the contract, and 1234.5 reads
 * 1235 on both.
 *
 * NOT every number on the document. A line item's QUANTITY keeps two decimals
 * (two and a half posts is a real quantity), a panel HEIGHT and a gate WIDTH
 * keep their own whole-foot formatting because they are different
 * measurements, and money goes through `NumberFormat.getCurrencyInstance` and
 * never a format string at all. This is the rule for a LENGTH OF FENCE the
 * customer reads, which is the figure that was inconsistent.
 *
 * Locale.US on purpose, as the money formatter is: the format carries no
 * decimal point and no separator, so there is nothing for a locale to disagree
 * about, and pinning it keeps a French or Spanish contract reading the same as
 * the quote link the same customer approved.
 */
fun displayFeet(feet: Float): String = String.format(Locale.US, "%.0f", feet)

/**
 * A measurement somebody builds or orders by -- a fence height, a gate width,
 * the space between posts -- as it was typed: 6, 4.5, 7.75. Never rounded to
 * whole feet: a 3.5 ft gate read "4 ft" and a 4.5 ft fence "5 ft" on the
 * contract, and "4 ft" on the crew's phone. Blank when it is not a measurement.
 */
fun displayMeasure(feet: Float): String =
    if (!feet.isFinite() || feet <= 0f) ""
    else java.math.BigDecimal(feet.toString()).setScale(2, java.math.RoundingMode.HALF_UP)
        .stripTrailingZeros().toPlainString()
