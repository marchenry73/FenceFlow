package com.fenceestimator.app.ui.jobs

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Email
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.MailText
import com.fenceestimator.app.cloud.PhotosEmail
import com.fenceestimator.app.data.JobPhoto
import com.fenceestimator.app.ui.components.label
import java.text.DateFormat
import java.util.Date

/**
 * "Email photos to the customer", under the job's photos: tick them, then the
 * ordinary compose window opens with them attached and the office's words
 * (PhotosEmail). Nothing is sent from here.
 */
@Composable
internal fun PhotosMailButton(
    photos: List<JobPhoto>,
    customerEmail: String,
    jobSyncId: String,
    businessName: String,
    seesContact: Boolean,
    guestDemo: Boolean,
    /** WarrantyCertificate.offered for this job: the picker shows its tick. */
    certificateOffered: Boolean,
    onWrite: (String, String, String) -> Unit
) {
    val mayUseMail = com.fenceestimator.app.ui.mail.rememberMayUseMail()
    val offered = remember(photos) { PhotosEmail.offered(photos) }
    if (!PhotosEmail.offer(mayUseMail, seesContact, guestDemo, offered.size) || jobSyncId.isBlank()) return
    var picking by remember { mutableStateOf(false) }
    OutlinedButton(onClick = { picking = true }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
        Icon(Icons.Filled.Email, contentDescription = null)
        Text(" " + stringResource(R.string.photos_mail_btn))
    }
    if (picking) PhotosMailPicker(offered, customerEmail, jobSyncId, businessName, finished = false,
        certificateOffered = certificateOffered, onClose = { picking = false }, onWrite = onWrite)
}

/**
 * The reminder: the job was just finished on this phone (JobDetailViewModel
 * .remindPhotosMail), so the same picker opens by itself, headed by a line
 * that says why. Whoever may not see the button is never asked, and the flag
 * is cleared either way, so it asks once.
 */
@Composable
internal fun PhotosMailReminder(
    remind: Boolean,
    photos: List<JobPhoto>,
    customerEmail: String,
    jobSyncId: String,
    businessName: String,
    seesContact: Boolean,
    guestDemo: Boolean,
    certificateOffered: Boolean,
    onDone: () -> Unit,
    onWrite: (String, String, String) -> Unit
) {
    if (!remind) return
    val mayUseMail = com.fenceestimator.app.ui.mail.rememberMayUseMail()
    val offered = remember(photos) { PhotosEmail.offered(photos) }
    if (!PhotosEmail.offer(mayUseMail, seesContact, guestDemo, offered.size) || jobSyncId.isBlank()) {
        androidx.compose.runtime.LaunchedEffect(Unit) { onDone() }
        return
    }
    PhotosMailPicker(offered, customerEmail, jobSyncId, businessName, finished = true,
        certificateOffered = certificateOffered, onClose = onDone, onWrite = onWrite)
}

@Composable
private fun PhotosMailPicker(
    offered: List<JobPhoto>,
    customerEmail: String,
    jobSyncId: String,
    businessName: String,
    finished: Boolean,
    certificateOffered: Boolean,
    onClose: () -> Unit,
    onWrite: (String, String, String) -> Unit
) {
    var ticked by remember(jobSyncId) {
        mutableStateOf(PhotosEmail.firstTicked(offered).take(PhotosEmail.photoRoom(certificateOffered)))
    }
    // Starts ticked where it is offered: a finished job's photos letter is
    // where the customer expects the paper. It takes one file's room. Keyed on
    // the offer too: right after Completed is picked the job's finish stamp
    // may reach the screen a moment after the reminder opens.
    var certificate by remember(jobSyncId, certificateOffered) {
        mutableStateOf(certificateOffered && ticked.size <= PhotosEmail.photoRoom(true))
    }
    var tooMany by remember { mutableStateOf(false) }
    val to = PhotosEmail.to(customerEmail)
    val noCompany = MailText.oneLine(businessName).isBlank()
    val dateFormat = remember { DateFormat.getDateInstance(DateFormat.MEDIUM) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(R.string.photos_mail_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (finished) {
                    Text(stringResource(R.string.photos_mail_finished), style = MaterialTheme.typography.bodyMedium)
                    if (PhotosEmail.noAfterYet(offered)) {
                        Text(
                            stringResource(R.string.photos_mail_finished_no_after),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                val (note, bad) = when {
                    to is PhotosEmail.To.None -> stringResource(R.string.photos_mail_no_email) to true
                    to is PhotosEmail.To.Bad -> stringResource(R.string.photos_mail_bad_email) to true
                    noCompany -> stringResource(R.string.photos_mail_no_company) to true
                    else -> stringResource(R.string.photos_mail_goes_to, (to as PhotosEmail.To.Ok).address) to false
                }
                Text(
                    note,
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (bad) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
                )
                if (certificateOffered) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .toggleable(value = certificate, role = Role.Checkbox) { want ->
                                // No room left for it beside the ticked photos: say so, as a photo tap does.
                                tooMany = want && ticked.size > PhotosEmail.photoRoom(true)
                                if (!tooMany) certificate = want
                            },
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Checkbox(checked = certificate, onCheckedChange = null)
                        Text(stringResource(R.string.photos_mail_certificate), style = MaterialTheme.typography.bodyMedium)
                    }
                }
                Text(
                    stringResource(R.string.photos_mail_count, ticked.size, PhotosEmail.photoRoom(certificate)),
                    style = MaterialTheme.typography.bodySmall,
                    color = if (tooMany) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                )
                LazyColumn(Modifier.heightIn(max = 320.dp)) {
                    items(offered, key = { it.syncId }) { photo ->
                        val on = photo.syncId in ticked
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .heightIn(min = 56.dp)
                                .toggleable(value = on, role = Role.Checkbox) { want ->
                                    val next = PhotosEmail.tick(ticked, photo.syncId, want, certificate)
                                    tooMany = next == null
                                    if (next != null) ticked = next
                                }
                                .padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Checkbox(checked = on, onCheckedChange = null)
                            if (photo.filePath.isBlank()) {
                                Box(
                                    Modifier.size(48.dp).clip(RoundedCornerShape(6.dp))
                                        .background(MaterialTheme.colorScheme.surfaceVariant)
                                )
                            } else {
                                AsyncImage(
                                    model = photo.filePath,
                                    contentDescription = null,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.size(48.dp).clip(RoundedCornerShape(6.dp))
                                )
                            }
                            Column(Modifier.weight(1f)) {
                                Text(photo.kind.label(), style = MaterialTheme.typography.bodyMedium)
                                Text(
                                    listOfNotNull(
                                        dateFormat.format(Date(photo.takenAt)),
                                        photo.caption.takeIf { it.isNotBlank() }
                                    ).joinToString(" · "),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 2
                                )
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                enabled = ticked.isNotEmpty() && to is PhotosEmail.To.Ok && !noCompany,
                onClick = {
                    val address = (to as? PhotosEmail.To.Ok)?.address ?: return@Button
                    onClose()
                    onWrite(address, jobSyncId, PhotosEmail.encode(ticked, certificate && certificateOffered))
                }
            ) { Text(stringResource(R.string.photos_mail_write)) }
        },
        dismissButton = {
            TextButton(onClick = onClose) {
                Text(stringResource(if (finished) R.string.photos_mail_later else R.string.action_cancel))
            }
        }
    )
}
