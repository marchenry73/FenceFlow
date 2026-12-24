package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.ui.crew.PullSheetState
import java.util.Locale

/**
 * What the email to the supplier asks for, from the same sheet the truck is
 * loaded by. No price can get in: the sheet has none ([PullSheetState]), and
 * what the customer is charged is not the supplier's business.
 */
internal data class SupplierOrder(
    /** One material a line; empty when the job has no materials worked out. */
    val lines: List<String>,
    /** Fences to build that the lines leave out. The person is told before they send it. */
    val missing: List<String>
)

internal fun supplierOrder(sheet: PullSheetState): SupplierOrder {
    if (sheet !is PullSheetState.Ready) return SupplierOrder(emptyList(), emptyList())
    // The sheet keeps one product apart by fence height, so each can be
    // checked. At the supplier's it is one product, asked for once.
    val lines = sheet.groups.flatMap { it.lines }
        .groupBy { it.product.trim() to it.unit.trim() }
        .map { (what, same) ->
            "- ${what.first}: ${quantityWord(same.sumOf { it.quantity })} ${what.second}".trimEnd()
        }
    return SupplierOrder(lines, sheet.runsWithoutTakeoff + sheet.runsNotMeasurable)
}

/**
 * Can the order go to this number as a text? Only when the box holds a number
 * the phone itself would dial ([firstPhone], the rule the draft is addressed
 * by). A supplier saved with "ask for Dana", an extension alone, or
 * "555-010 ext 4321" gets no Text button rather than a draft to nobody.
 */
internal fun canTextOrderTo(phone: String?): Boolean =
    com.fenceestimator.app.ui.components.firstPhone(phone.orEmpty()).isNotEmpty()

/** 22, not 22.0, and 2.5 kept as 2.5. */
internal fun quantityWord(quantity: Double): String =
    String.format(Locale.US, "%.2f", quantity).trimEnd('0').trimEnd('.')
