package com.fenceestimator.app.ui.jobs

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Send
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R

/**
 * The one "Send quote" button on the Quote tab (product plan S1).
 *
 * It opens the send choices in place -- Text the link, Open quote page,
 * Email, Send later -- rather than in a sheet over the screen: each choice
 * keeps its own dialogs (send-later times, waiting for signal) and the
 * outcome lines under them, and all of that already lives in the job
 * screen's list. Folding it there kept every send path exactly as it was.
 *
 * 48dp tall at least; the arrow and the spoken state say whether the
 * choices are showing.
 */
@Composable
internal fun SendQuoteToggle(open: Boolean, onToggle: () -> Unit, modifier: Modifier = Modifier) {
    val state = stringResource(if (open) R.string.jd_send_quote_shown else R.string.jd_send_quote_hidden)
    Button(
        onClick = onToggle,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .semantics { stateDescription = state },
    ) {
        Icon(Icons.Filled.Send, contentDescription = null)
        Spacer(Modifier.width(8.dp))
        Text(stringResource(R.string.jd_send_quote_short), modifier = Modifier.weight(1f, fill = false))
        Spacer(Modifier.width(8.dp))
        Icon(if (open) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore, contentDescription = null)
    }
}
