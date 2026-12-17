package com.fenceestimator.app.data

/**
 * Writes [next], which the sync made from [was], only while the row still is
 * [was]. The fetch reads all rows first and writes them one by one, so a row
 * can be edited, sent or approved in between; the cloud's copy was read before
 * that and knows nothing of it. Left alone, the row gets its turn on the next
 * sync. Call it inside the transaction that writes. True when written.
 */
internal suspend fun <T : Any> writeUnlessChanged(
    was: T,
    next: T,
    read: suspend () -> T?,
    write: suspend (T) -> Unit
): Boolean {
    if (read() != was) return false
    write(next)
    return true
}
