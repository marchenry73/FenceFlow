package com.fenceestimator.app.cloud

import io.github.jan.supabase.exceptions.RestException

/**
 * Jobs the server would not take from an owner's, manager's or salesperson's
 * phone during one sync pass.
 *
 * One refused job used to throw out of JobSync's push loop: every job after it
 * was skipped and nothing was fetched, on every pass, for as long as that job
 * was refused. On 14 and 15 December 2026 the server refused each new job a
 * manager made (supabase_r116), so that phone stopped exchanging jobs
 * altogether. Crew phones were already spared this (crew_save_job's branch).
 *
 * A refused job stays on the phone, is tried again next pass, and is counted
 * in [SyncResult.heldBack], so the sync card says it is not in the cloud yet.
 */
internal class JobRefusals {
    var count = 0
        private set

    /** The first one, safe to report ([withoutRowDetails]). One is enough: they are nearly always the same fault. */
    var first: Throwable? = null
        private set

    /** What [write] returned, or null when the server refused this one job. Anything else that goes wrong is thrown on. */
    inline fun <T : Any> sendOrHold(write: () -> T): T? = try {
        write()
    } catch (e: Throwable) {
        hold(e)
        null
    }

    /** Counts [error] if it is the server's answer about one job; throws it on if it is about the whole pass. */
    fun hold(error: Throwable) {
        if (!isAboutOneJob(error)) throw error
        count++
        if (first == null) first = withoutRowDetails(error)
    }

    companion object {
        /**
         * The server read this job and said no. An expired sign-in, a
         * throttle, a server fault, a dead spot and a cancelled pass are not
         * that, and sending the next job would only meet the same thing.
         */
        fun isAboutOneJob(error: Throwable): Boolean =
            error !is kotlinx.coroutines.CancellationException &&
                (isPermanentRejection(error) || isNotOursToSync(error))

        /**
         * [error] as it may leave the phone in an error report. The database
         * quotes the whole refused row in its details -- name, phone, address,
         * quote link -- and the library puts those details in the message, so
         * only the status and the server's one-line reason are kept.
         */
        fun withoutRowDetails(error: Throwable): Throwable {
            val rest = generateSequence(error) { it.cause }.filterIsInstance<RestException>().firstOrNull() ?: return error
            return JobNotTaken("The server answered ${rest.statusCode} to a job: ${rest.error}")
        }
    }
}

/** See [JobRefusals.withoutRowDetails]. Carries no cause: a cause's message is printed in the stack. */
internal class JobNotTaken(message: String) : Exception(message)
