package com.fenceestimator.app.ui.components

import android.content.Context
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File
import java.io.InputStream
import java.util.UUID

data class NewPhotoTarget(val uri: Uri, val absolutePath: String)

/** Creates a fresh file (under app-private storage) and a FileProvider URI to hand to a camera intent. */
object PhotoFiles {
    fun newTarget(context: Context, subdir: String): NewPhotoTarget {
        val file = newFile(context, subdir)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        return NewPhotoTarget(uri, file.absolutePath)
    }

    /**
     * Copies a picked photo in. Null when it cannot be read (a cloud photo
     * with no signal, one deleted since): nothing is left behind, so no job
     * gets a photo with no picture.
     */
    fun copyFrom(context: Context, source: Uri, subdir: String): String? =
        copyInto(newFile(context, subdir)) { context.contentResolver.openInputStream(source) }

    internal fun copyInto(file: File, open: () -> InputStream?): String? {
        val copied = runCatching {
            open()?.use { input -> file.outputStream().use { output -> input.copyTo(output) } } ?: 0L
        }.getOrDefault(0L)
        if (copied > 0L) return file.absolutePath
        file.delete()
        return null
    }

    private fun newFile(context: Context, subdir: String): File {
        val dir = File(context.filesDir, subdir).apply { mkdirs() }
        return File(dir, "photo_${System.currentTimeMillis()}_${UUID.randomUUID()}.jpg")
    }
}
