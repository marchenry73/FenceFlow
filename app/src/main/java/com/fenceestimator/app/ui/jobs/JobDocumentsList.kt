package com.fenceestimator.app.ui.jobs

import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.JobDocuments
import com.fenceestimator.app.ui.chat.DocumentRow
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.theme.Space

/** The documents of one job, and a way to ask again. [listing] is null until the first answer. */
internal class JobDocumentsState(val listing: JobDocuments.Listing?, val askAgain: () -> Unit) {
    val worthShowing: Boolean get() = listing?.worthShowing == true
}

/** Asked when the job opens, and again when the signal comes back. */
@Composable
internal fun rememberJobDocuments(jobSyncId: String): JobDocumentsState {
    val app = currentApp()
    val session by app.session.state.collectAsState()
    val online by app.connectivity.online.collectAsState()
    var asked by remember(jobSyncId) { mutableIntStateOf(0) }
    var listing by remember(jobSyncId, session.companyId) { mutableStateOf<JobDocuments.Listing?>(null) }
    LaunchedEffect(jobSyncId, session.companyId, online, asked) {
        val next = JobDocuments.list(app, session.companyId, jobSyncId)
        // A dropped signal does not shorten a list that was whole a moment ago.
        if (listing?.complete != true || next?.complete == true) listing = next
    }
    return JobDocumentsState(listing) { asked++ }
}

@Composable
internal fun JobDocumentsList(state: JobDocumentsState) {
    val context = LocalContext.current
    val online by currentApp().connectivity.online.collectAsState()
    val listing = state.listing ?: return
    Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
        listing.files.forEach { file ->
            DocumentRow(
                file,
                fetch = { JobDocuments.fetch(context, file.path) },
                onProblem = { Toast.makeText(context, context.getString(it), Toast.LENGTH_LONG).show() }
            )
        }
        if (!listing.complete) {
            Text(
                stringResource(R.string.job_documents_not_checked),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            if (online) TextButton(onClick = state.askAgain) { Text(stringResource(R.string.job_documents_again)) }
        }
    }
}
