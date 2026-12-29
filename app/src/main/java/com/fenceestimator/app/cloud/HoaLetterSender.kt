package com.fenceestimator.app.cloud

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * ONE HOA LETTER IN FLIGHT, owned by the job screen's view model.
 *
 * The send used to run in the HOA card's own coroutine scope. That card is an
 * item of the job screen's LazyColumn: scrolling it off screen, folding the
 * section or turning the phone dropped the card, cancelled the scope and with
 * it the send's answer. The letter had often gone already (hoa-letter does
 * not stop because the phone stopped listening), but the association's copy
 * never moved the job to "pending", the "sent to" line never showed, and the
 * button came back as if nothing had happened, inviting a second letter.
 *
 * Here the send lives as long as the view model, and a second one is refused
 * while the first is out, whatever the screen did meanwhile.
 */
class HoaLetterSender(
    private val scope: CoroutineScope,
    private val send: suspend (jobSyncId: String, recipient: HoaLetterApi.Recipient) -> HoaLetterApi.Result
) {
    /** A finished send: who it was for, the address the window showed, and the server's answer. */
    data class Done(val recipient: HoaLetterApi.Recipient, val shown: String, val result: HoaLetterApi.Result)

    data class State(val sendingTo: HoaLetterApi.Recipient? = null, val done: Done? = null)

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state

    /**
     * Sends one letter. False, and nothing sent, while another is still out.
     * [onSent] runs once the server says it went, before the answer is shown.
     */
    fun start(
        jobSyncId: String,
        recipient: HoaLetterApi.Recipient,
        shown: String,
        onSent: (HoaLetterApi.Result.Sent) -> Unit = {}
    ): Boolean {
        if (_state.value.sendingTo != null) return false
        _state.value = State(sendingTo = recipient)
        scope.launch {
            val result = try {
                send(jobSyncId, recipient)
            } catch (e: kotlinx.coroutines.CancellationException) {
                _state.value = State()
                throw e
            } catch (e: Exception) {
                HoaLetterApi.Result.Failed(shownError(e, "The letter could not be sent."))
            }
            if (result is HoaLetterApi.Result.Sent) onSent(result)
            _state.value = State(done = Done(recipient, shown, result))
        }
        return true
    }
}
