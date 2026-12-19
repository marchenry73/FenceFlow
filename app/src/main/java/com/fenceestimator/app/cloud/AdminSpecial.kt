package com.fenceestimator.app.cloud

import com.fenceestimator.app.ui.components.typedAmount
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull

/**
 * A SPECIAL ON A COMPANY'S FENCEFLOW PLAN, from the phone's staff console:
 * "$50 for the first month, then back to the normal payment."
 *
 * The console's Special button (admin.html openSpecial) and this ask the same
 * function, `admin-special`, with the same three fields. It is a Stripe
 * discount worked out from what Stripe charges today, and Stripe puts them back
 * on the normal price by itself; nothing here stores a price. See the
 * function's header for why a number typed into Manage cannot do this.
 *
 * Pure, so what is typed and what comes back can be tested without a server.
 */
object AdminSpecial {

    /** The function clamps to this; the phone refuses outside it instead of
     *  sending 30 and being told 24 afterwards. */
    val MONTHS = 1..24

    data class Ask(val price: Double, val months: Int)

    sealed interface Typed {
        data class Ok(val ask: Ask) : Typed
        /** Blank, not a number, or below zero. Blank is NOT $0: on a bill
         *  that is a free month nobody meant to give. */
        data object BadPrice : Typed
        data object BadMonths : Typed
    }

    fun typed(price: String, months: String): Typed {
        val p = price.takeIf { it.isNotBlank() }?.let { typedAmount(it) }
        if (p == null || !p.isFinite() || p < 0) return Typed.BadPrice
        val m = months.trim().toIntOrNull()
        if (m == null || m !in MONTHS) return Typed.BadMonths
        return Typed.Ok(Ask(p, m))
    }

    sealed interface Outcome {
        /** [noted] is null from a function older than the note, which says
         *  nothing about it; false means the discount is on but the line in
         *  the company's notes is not. */
        data class Applied(val now: Double, val months: Int, val revertsTo: Double, val noted: Boolean?) : Outcome
        /** [said] is the function's own sentence when it gave one. */
        data class Refused(val said: String?) : Outcome
    }

    /**
     * What the function answered. A 2xx without `state: "applied"` is not
     * taken as done: a special that did not go through must not read as one.
     */
    fun read(status: Int, body: String): Outcome {
        val o = runCatching { Json.parseToJsonElement(body) as? JsonObject }.getOrNull()
        fun text(key: String) = (o?.get(key) as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() }
        fun num(key: String) = (o?.get(key) as? JsonPrimitive)?.doubleOrNull
        if (status in 200..299 && text("state") == "applied") {
            val now = num("now")
            val months = (o?.get("months") as? JsonPrimitive)?.intOrNull
            val back = num("reverts_to")
            if (now != null && months != null && back != null) {
                return Outcome.Applied(now, months, back, (o?.get("noted") as? JsonPrimitive)?.booleanOrNull)
            }
        }
        return Outcome.Refused(
            text("message") ?: when (text("error")) {
                // Its bare codes, said as what to do. The rest are already words.
                "unauthorized" -> "The server did not take this as staff. Sign in again with your authenticator code."
                "not configured" -> "Specials are not set up on the server (Stripe)."
                "bad request" -> null
                else -> text("error")
            }
        )
    }

    fun money(amount: Double): String = String.format(java.util.Locale.US, "$%,.2f", amount)

    /** The console's own sentence (specialDone, specialNoNote), in English
     *  as the rest of the phone's staff console is. */
    fun doneLine(company: String, a: Outcome.Applied): String {
        val months = if (a.months == 1) "1 month" else "${a.months} months"
        val line = "${company.ifBlank { "This company" }} pays ${money(a.now)} a month for $months, then back to ${money(a.revertsTo)}."
        return if (a.noted == false) {
            "$line The note about it could not be saved on the company, so write it down there."
        } else line
    }
}
