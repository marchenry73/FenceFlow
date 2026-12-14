package com.fenceestimator.app.ui.onboarding

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.RemovalNotice
import com.fenceestimator.app.ui.theme.Space
import java.text.DateFormat
import java.util.Date

/**
 * What somebody sees once a company has ended their login.
 *
 * Says it plainly and says who to ask. Not why: that is between the two of
 * them, and the company's note is never sent to this phone.
 */
@Composable
fun LoginEndedScreen(
    notice: RemovalNotice,
    signingOut: Boolean,
    onSignOut: () -> Unit,
    onCheckAgain: () -> Unit,
    onUseAnotherCompany: () -> Unit
) {
    val context = LocalContext.current
    val company = notice.companyName.ifBlank { stringResource(R.string.ended_the_company) }
    fun open(uri: String) { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(uri))) } }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Space.xxl),
        verticalArrangement = Arrangement.spacedBy(Space.md, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            stringResource(R.string.ended_title), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold
        )
        val on = CloudTime.parseMillis(notice.removedAt)?.let { DateFormat.getDateInstance(DateFormat.LONG).format(Date(it)) }
        Text(
            if (on == null) stringResource(R.string.ended_body, company) else stringResource(R.string.ended_body_on, company, on),
            style = MaterialTheme.typography.bodyLarge
        )
        Text(
            stringResource(R.string.ended_contact, company), color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        if (notice.phone.isNotBlank()) Button(
            onClick = { open("tel:" + Uri.encode(notice.phone)) }, modifier = Modifier.fillMaxWidth()
        ) { Text(stringResource(R.string.ended_call, notice.phone)) }
        if (notice.email.isNotBlank()) OutlinedButton(
            onClick = { open("mailto:" + Uri.encode(notice.email, "@")) }, modifier = Modifier.fillMaxWidth()
        ) { Text(stringResource(R.string.ended_email, notice.email)) }
        OutlinedButton(onClick = onSignOut, enabled = !signingOut, modifier = Modifier.fillMaxWidth()) {
            Text(stringResource(if (signingOut) R.string.onb_signing_out else R.string.ended_sign_out))
        }
        TextButton(onClick = onCheckAgain) { Text(stringResource(R.string.ended_check_again)) }
        TextButton(onClick = onUseAnotherCompany) { Text(stringResource(R.string.ended_other_company)) }
    }
}
