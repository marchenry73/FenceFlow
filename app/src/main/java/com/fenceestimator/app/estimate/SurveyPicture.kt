package com.fenceestimator.app.estimate

import android.graphics.Bitmap
import android.graphics.BitmapFactory

/**
 * A survey photo ready to draw: [bitmap] may hold fewer pixels than the file,
 * [width] and [height] are always the FILE's.
 *
 * The fence is stored in the file's own pixels (see ImageCompressor), so
 * everything measured or placed on the photo goes by [width] and [height] and
 * never by the bitmap's. A 50-megapixel photo decoded whole is 200 MB, more
 * than Android will draw: the drawing screen crashed at every open.
 */
class SurveyPicture(val bitmap: Bitmap, val width: Int, val height: Int) {
    companion object {
        /** 64 MB decoded. An ordinary 12-megapixel photo is under it and stays whole. */
        const val MAX_PIXELS = 16_000_000L

        /** How many times to halve it, as BitmapFactory's inSampleSize (a power of two). */
        fun sampleFor(width: Int, height: Int): Int {
            var sample = 1
            while (width.toLong() * height / (sample.toLong() * sample) > MAX_PIXELS) sample *= 2
            return sample
        }

        /** Null when the file is not a picture this phone can read. */
        fun read(path: String): SurveyPicture? = runCatching {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(path, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
            val options = BitmapFactory.Options().apply { inSampleSize = sampleFor(bounds.outWidth, bounds.outHeight) }
            BitmapFactory.decodeFile(path, options)?.let { SurveyPicture(it, bounds.outWidth, bounds.outHeight) }
        }.getOrNull()
    }
}
