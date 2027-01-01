package com.fenceestimator.app.ui.account

import com.fenceestimator.app.R
import com.fenceestimator.app.ui.components.UiMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** What the account screen can say about the team code right now. */
sealed interface TeamCodeState {
    data object Asking : TeamCodeState

    /** The code the server holds, and a word about a replacement that did not go through. */
    data class Ready(val code: String, val notReplaced: UiMessage? = null) : TeamCodeState

    data class Failed(val why: UiMessage) : TeamCodeState
}

/**
 * The code that lets somebody join the company, as the server holds it.
 *
 * It used to be the company's id, which this screen could show without asking
 * anybody. Since supabase_r18_join_door.sql (read on live 31 Dec 2026) the id opens
 * nothing: the code is its own, the owner can replace it, and only the server
 * knows it. So it is asked for each time and never guessed: a code that no
 * longer works, sent to a new hire, is worse than none.
 */
class TeamCodeDesk(
    private val read: suspend () -> String,
    private val replace: suspend () -> String,
) {
    private val _state = MutableStateFlow<TeamCodeState>(TeamCodeState.Asking)
    val state: StateFlow<TeamCodeState> = _state

    /** Counts the questions: an answer that is no longer the latest one's is dropped. */
    private var asked = 0

    suspend fun load() {
        val mine = ++asked
        _state.value = TeamCodeState.Asking
        val answer = ask(read)
        if (mine == asked) _state.value = answer
    }

    /**
     * A new code; every earlier one stops working. When the answer never
     * came the server may have replaced it all the same, so the code is read
     * again rather than the old one left on screen.
     */
    suspend fun replaceIt() {
        val mine = ++asked
        _state.value = TeamCodeState.Asking
        val answer = when (val replaced = ask(replace)) {
            is TeamCodeState.Failed -> when (val now = ask(read)) {
                is TeamCodeState.Ready -> now.copy(notReplaced = replaced.why)
                else -> now
            }
            else -> replaced
        }
        if (mine == asked) _state.value = answer
    }

    /** Somebody else is signed in, or nobody: the code on screen was not theirs. */
    fun forget() {
        asked++
        _state.value = TeamCodeState.Asking
    }

    /**
     * One call at a time. The card asks afresh when the phone is turned, and
     * a read beside a replacement still on its way can answer with the code
     * that is about to stop working.
     */
    private val line = Mutex()

    private suspend fun ask(call: suspend () -> String): TeamCodeState = try {
        // The same reading as the join box's: what it would refuse is not shown here.
        SignUpRules.teamCodeIn(line.withLock { call() })?.let { TeamCodeState.Ready(it) }
            ?: TeamCodeState.Failed(UiMessage(R.string.vm_something_went_wrong))
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        TeamCodeState.Failed(SignUpRules.failureMessage(e))
    }
}
