package com.fenceestimator.app.notify

import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.SessionState
import com.fenceestimator.app.cloud.UserRole
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * The alerts that can ring a phone and can be turned off, by the key both the
 * office's "Your alerts" and the server go by (ALERT_DEFS in dashboard.html).
 *
 * [fromOffice] are the ones attention-sweep pushes. The office's other alerts
 * never reach a phone, so a switch for them here would do nothing.
 */
enum class PhoneAlert(val key: String, val label: Int, val fromOffice: Boolean = true) {
    JOB_OVERDUE(AlertPrefs.Keys.JOB_OVERDUE, R.string.alerts_job_overdue, fromOffice = false),
    WEEKLY_DIGEST(AlertPrefs.Keys.WEEKLY_DIGEST, R.string.alerts_weekly_digest, fromOffice = false),
    NO_DEPOSIT("no_deposit", R.string.alerts_no_deposit),
    MATERIALS_MISSING("materials_missing", R.string.alerts_materials_missing),
    UNASSIGNED("unassigned_scheduled", R.string.alerts_unassigned),
    LOCATE("locate_never_requested", R.string.alerts_locate),
    PERMIT("permit_missing", R.string.alerts_permit),
    HOA("hoa_missing", R.string.alerts_hoa),
    PAYMENT_FAILED("payment_failed", R.string.alerts_payment_failed),
    DISPUTE("dispute_open", R.string.alerts_dispute),
    PAID_THEN_DECLINED("paid_then_declined", R.string.alerts_paid_declined),
    PAID_THEN_CANCELLED("paid_then_cancelled", R.string.alerts_paid_cancelled);

    companion object {
        /**
         * The ones that could ring for this person, by the rules of whatever
         * sends each: [overrunAlertsFor], the plan's Monday summary, and the
         * sweep's owners and managers who may see money. Nobody signed in has
         * nowhere to keep a choice.
         */
        fun forPerson(who: SessionState, planHasDigest: Boolean): List<PhoneAlert> {
            if (!who.signedIn || !who.accessKnown || who.companyId == null) return emptyList()
            val office = who.canSeeMoney && (who.role == UserRole.OWNER || who.role == UserRole.MANAGER)
            return values().filter {
                when (it) {
                    JOB_OVERDUE -> overrunAlertsFor(who)
                    WEEKLY_DIGEST -> planHasDigest
                    else -> office
                }
            }
        }
    }
}

/**
 * One person's alert switches while they are on screen.
 *
 * A switch moves at the tap and goes back, with a word, if it did not save.
 * Saves go one at a time, and a tap overtaken by a newer one on the same
 * switch is not sent.
 */
class AlertChoices(
    private val read: suspend () -> Set<String> = AlertPrefs::muted,
    private val write: suspend (key: String, mute: Boolean) -> Set<String> = AlertPrefs::setMuted
) {
    data class State(
        /** What the server holds; null until it has been read. */
        val muted: Set<String>? = null,
        /** Taps not yet saved: key to on. */
        val tapped: Map<String, Boolean> = emptyMap(),
        val unread: Boolean = false,
        val notSaved: Boolean = false
    ) {
        fun isOn(key: String): Boolean = tapped[key] ?: (key !in muted.orEmpty())
    }

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()
    private val turn = Mutex()

    suspend fun load() = turn.withLock {
        _state.update { it.copy(unread = false) }
        val muted = attempt { read() }
        _state.update { if (muted == null) it.copy(unread = it.muted == null) else it.copy(muted = muted) }
    }

    suspend fun set(key: String, on: Boolean) {
        _state.update { it.copy(tapped = it.tapped + (key to on), notSaved = false) }
        turn.withLock {
            if (_state.value.tapped[key] != on) return
            val muted = attempt { write(key, !on) }
            _state.update {
                it.copy(
                    muted = muted ?: it.muted,
                    // Kept when it was tapped again meanwhile: that tap has its own turn.
                    tapped = if (it.tapped[key] == on) it.tapped - key else it.tapped,
                    // Only the next tap takes the word away: another switch's
                    // save landing after this one failed would wipe it, and
                    // this switch has gone back with nothing said.
                    notSaved = it.notSaved || muted == null
                )
            }
        }
    }

    private suspend fun attempt(call: suspend () -> Set<String>): Set<String>? =
        try {
            call()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
}
