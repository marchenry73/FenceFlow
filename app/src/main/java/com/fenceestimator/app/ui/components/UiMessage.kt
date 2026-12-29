package com.fenceestimator.app.ui.components

import android.content.Context
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.looksLikeNoNetwork
import com.fenceestimator.app.cloud.shownError

/**
 * A message chosen by non-composable code (a ViewModel, a sync pass) but
 * worded by resources, so the screen that shows it renders it in the user's
 * language. Server-provided text (an exception message, a reason from the
 * backend) stays dynamic: it travels in [args] and is formatted into a
 * generic key rather than being baked into English at the point of failure.
 * An arg may itself be a UiMessage (see [failureReason]).
 */
data class UiMessage(
    @StringRes val textRes: Int,
    val args: List<Any> = emptyList()
)

@Composable
fun UiMessage.resolve(): String =
    stringResource(textRes, *args.map { if (it is UiMessage) it.resolve() else it }.toTypedArray())

/** The same, for a snackbar or toast shown from a coroutine. */
fun UiMessage.resolve(context: Context): String =
    context.getString(textRes, *args.map { if (it is UiMessage) it.resolve(context) else it }.toTypedArray())

/**
 * A failure whose wording the app owns. Thrown by code with no Context so the
 * screen can still show the message in the user's language instead of the
 * English an ordinary exception would carry.
 */
class UiMessageException(val ui: UiMessage) : Exception()

/**
 * Why something failed, for a person. Never `error.message`: postgrest-kt
 * puts the whole request in it, the access token among the headers (see
 * ShownError.kt). RawErrorsStayOffTheScreenTest keeps the screens on this.
 */
fun failureReason(error: Throwable?): UiMessage = when {
    error is UiMessageException -> error.ui
    error != null && looksLikeNoNetwork(error) -> UiMessage(R.string.vm_reason_no_signal)
    else -> shownError(error, "").let { said ->
        if (said.isEmpty()) UiMessage(R.string.vm_something_went_wrong)
        else UiMessage(R.string.vm_failed_with, listOf(said))
    }
}

/** "Couldn't do X: why", for a [textRes] with one place for the reason. */
fun failedWith(@StringRes textRes: Int, error: Throwable?): UiMessage =
    UiMessage(textRes, listOf(failureReason(error)))
