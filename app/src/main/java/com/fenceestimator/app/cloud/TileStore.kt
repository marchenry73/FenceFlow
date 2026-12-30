package com.fenceestimator.app.cloud

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File

/**
 * Imagery tiles kept on the phone, so a drawing opened with signal still has
 * its picture in the dead spot at the customer's house.
 *
 * Not an offline map: a tile is kept only as long as the answer it came in
 * said it may be ([freshFor]), and only tiles somebody looked at are here.
 * Imagery providers restrict more than that.
 */
class TileStore(
    private val dir: File,
    private val capBytes: Long = 40L * 1024 * 1024,
    private val now: () -> Long = System::currentTimeMillis
) {
    /** One tile as it arrived. [credit] is who the picture must be credited to. */
    class Tile(val bytes: ByteArray, val credit: String)

    /** Null until the folder has been looked through once. */
    private var held: Long? = null

    @Synchronized
    fun get(z: Int, x: Int, y: Int): Tile? {
        val file = fileOf(z, x, y)
        if (!file.isFile) return null
        val tile = runCatching {
            DataInputStream(file.inputStream().buffered()).use { src ->
                val savedAt = src.readLong()
                val goodUntil = src.readLong()
                val credit = src.readUTF()
                // Before savedAt: the phone's clock was set back, so its age is unknown.
                if (now() in savedAt until goodUntil) Tile(src.readBytes(), credit) else null
            }
        }.getOrNull()
        if (tile == null) drop(file)
        return tile
    }

    /** Keeps [tile] for [keepMs]; 0 or less keeps nothing. A full disk is not an error, only no copy. */
    @Synchronized
    fun put(z: Int, x: Int, y: Int, tile: Tile, keepMs: Long) {
        if (keepMs <= 0 || tile.bytes.isEmpty()) return
        val file = fileOf(z, x, y)
        val part = File(dir, file.name + ".part")
        runCatching {
            dir.mkdirs()
            var total = held ?: sweep()
            val savedAt = now()
            DataOutputStream(part.outputStream().buffered()).use { out ->
                out.writeLong(savedAt)
                out.writeLong(savedAt + keepMs)
                out.writeUTF(tile.credit)
                out.write(tile.bytes)
            }
            total -= file.length()
            file.delete()
            check(part.renameTo(file))
            total += file.length()
            held = if (total > capBytes) trim() else total
        }.onFailure {
            part.delete()
            held = null
        }
    }

    @Synchronized
    fun clear() {
        dir.deleteRecursively()
        held = null
    }

    private fun fileOf(z: Int, x: Int, y: Int) = File(dir, "$z-$x-$y.tile")

    private fun drop(file: File) {
        val size = file.length()
        if (file.delete()) held = held?.minus(size)
    }

    private fun files(): List<File> = dir.listFiles()?.toList().orEmpty()

    /** Takes out what is past its time or half written, and answers what is left. */
    private fun sweep(): Long {
        files().forEach { file ->
            val good = file.name.endsWith(".tile") && runCatching {
                DataInputStream(file.inputStream()).use { now() in it.readLong() until it.readLong() }
            }.getOrDefault(false)
            if (!good) file.delete()
        }
        return files().sumOf { it.length() }
    }

    /** The oldest go first, down to three quarters, so a full store is not trimmed at every tile. */
    private fun trim(): Long {
        var total = files().sumOf { it.length() }
        for (file in files().sortedBy { it.lastModified() }) {
            if (total <= capBytes * 3 / 4) break
            val size = file.length()
            if (file.delete()) total -= size
        }
        return total
    }

    companion object {
        const val DIR = "satellite"

        private const val LONGEST_S = 30L * 24 * 60 * 60

        /**
         * How long an answer may be kept, in milliseconds, by its own headers.
         * Nothing said, or told not to, is 0. [age] is how long it had already
         * sat in a cache on the way here.
         */
        fun freshFor(cacheControl: String?, age: String?): Long {
            val rules = cacheControl.orEmpty().lowercase().split(',').map { it.trim() }
            if ("no-store" in rules || "no-cache" in rules) return 0
            val seconds = rules.firstOrNull { it.startsWith("max-age=") }
                ?.substringAfter('=')?.trim('"')?.toLongOrNull() ?: return 0
            val left = seconds.coerceAtMost(LONGEST_S) - (age?.trim()?.toLongOrNull() ?: 0).coerceAtLeast(0)
            return left.coerceAtLeast(0) * 1000
        }

        /** The credit as sent. A header is not UTF-8, so its (c) sign can arrive broken. */
        fun creditFrom(header: String?): String =
            header.orEmpty().replace("Â©", "©").replace('�', '©').trim().take(200)
    }
}
