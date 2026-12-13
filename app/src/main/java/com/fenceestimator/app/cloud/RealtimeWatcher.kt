package com.fenceestimator.app.cloud

import io.github.jan.supabase.realtime.PostgresAction
import io.github.jan.supabase.realtime.RealtimeChannel
import io.github.jan.supabase.realtime.channel
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.status.SessionStatus
import io.github.jan.supabase.realtime.postgresChangeFlow
import io.github.jan.supabase.realtime.realtime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Keeps the phone live on the money, with nothing to press.
 *
 * Everything else that brings a payment down has a gap in it. A sync pass runs
 * on a heartbeat. A push notification needs notifications to be allowed and
 * Firebase to be able to reach the phone. Opening the job screen pulls, but
 * only once you open it. All of those leave a window where Stripe has the money
 * and the app says the customer still owes it -- and that window is exactly
 * when someone is standing in front of the customer.
 *
 * A Postgres change feed has no such window: the row commits, the socket
 * delivers, the phone syncs. This subscribes to the company's own rows only,
 * and does not trust the payload -- it triggers a sync and lets the existing
 * merge rules decide what to keep, so a spoofed or partial message cannot write
 * anything the normal path would refuse.
 */
class RealtimeWatcher(
    private val scope: CoroutineScope,
    private val session: SessionManager,
    private val autoSync: AutoSync
) {
    private var subscription: Job? = null
    private var accessSubscription: Job? = null

    fun start() {
        if (!SupabaseModule.isConfigured) return

        // Re-subscribe whenever the company changes, including the first time
        // it resolves after sign-in. Subscribing before then would filter on a
        // null company and listen to nothing.
        scope.launch {
            session.state
                .map { it.companyId }
                .distinctUntilChanged()
                .filterNotNull()
                .collect { companyId ->
                    subscription?.cancel()
                    accessSubscription?.cancel()
                    subscription = scope.launch { listen(companyId) }
                    accessSubscription = scope.launch { listenForAccess(companyId) }
                }
        }
    }

    /**
     * Who is on which job, and who asked: `job_assignments` and
     * `job_access_requests` (supabase_crew_job_scope.sql). An approval lands on
     * the crew phone within seconds -- the job appears, or comes back from
     * "kept on this phone" -- and a new ask reaches whoever answers them.
     * Realtime applies each table's read policy per subscriber, so a crew
     * phone hears only its own rows.
     *
     * On its OWN channel, and only once the server has the tables. Realtime
     * sets up every table a channel names in one join, and a table that does
     * not exist fails that join -- so naming these two beside the others, on a
     * database the change has not reached, would have taken the whole change
     * feed down with them: jobs, payments, shifts, everything. Gated on
     * [JobAccess.scope] answering from a database that has the change (the
     * sync asks every pass, so a database that gets it mid-session is picked
     * up by the next pass), and a join that does not complete is dropped and
     * tried again later rather than waited on for ever.
     */
    private suspend fun listenForAccess(companyId: String) {
        var backoffMs = ACCESS_INITIAL_BACKOFF_MS
        while (true) {
            JobAccess.scope.first { it.isDeployed }
            val channel = SupabaseModule.client.channel("company-$companyId-access")
            val startedAt = System.currentTimeMillis()
            val joined = try {
                coroutineScope {
                    ACCESS_TABLES.forEach { tableName ->
                        val flow = channel.postgresChangeFlow<PostgresAction>(schema = "public") {
                            table = tableName
                            filter("company_id", io.github.jan.supabase.postgrest.query.filter.FilterOperator.EQ, companyId)
                        }
                        // Somebody is waiting on this -- the crew member for
                        // an answer, the office for the ask -- so not the
                        // bulk-edit quiet period, and not the echo window
                        // either: a sync pass never writes these tables (only
                        // the access RPCs do), so nothing here is our own echo.
                        launch {
                            flow.collect {
                                JobAccess.noteRemoteChange()
                                autoSync.requestSync()
                            }
                        }
                    }
                    SupabaseModule.client.realtime.connect()
                    val subscribed = withTimeoutOrNull(ACCESS_JOIN_TIMEOUT_MS) {
                        channel.subscribe(blockUntilSubscribed = true)
                        true
                    } ?: false
                    if (subscribed) {
                        // Held until the channel is closed for good (the
                        // client rejoins by itself across a dropped socket);
                        // the collectors above live exactly as long as this.
                        channel.status.first { it == RealtimeChannel.Status.UNSUBSCRIBED }
                    }
                    coroutineContext.cancelChildren()
                    subscribed
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                android.util.Log.i("RealtimeWatcher", "access feed not joined: ${e.message}")
                false
            } finally {
                // Never leave a half-joined channel registered: a later join
                // for the same topic would stack on it.
                withContext(NonCancellable) {
                    withTimeoutOrNull(ACCESS_LEAVE_TIMEOUT_MS) {
                        runCatching { SupabaseModule.client.realtime.removeChannel(channel) }
                    }
                }
            }
            // A channel that held for a while starts the next wait short; one
            // refused or closed straight away backs off, so a server that
            // keeps saying no is not asked in a loop.
            val heldFor = System.currentTimeMillis() - startedAt
            if (joined && heldFor >= ACCESS_HEALTHY_MS) backoffMs = ACCESS_INITIAL_BACKOFF_MS
            delay(backoffMs)
            if (!joined || heldFor < ACCESS_HEALTHY_MS) {
                backoffMs = (backoffMs * 2).coerceAtMost(ACCESS_MAX_BACKOFF_MS)
            }
        }
    }

    private suspend fun listen(companyId: String) {
        // Reconnects for as long as this company is signed in. A dropped socket
        // is normal on a phone -- a tunnel, a dead spot, a screen-off doze --
        // and a watcher that gives up on the first drop is worse than none,
        // because it looks like it is working.
        var backoffMs = INITIAL_BACKOFF_MS
        while (true) {
            // The company is remembered from last time, so it is here before
            // the sign-in is. Joined signed out, the server refuses every table
            // ("invalid column for filter company_id", seen live) and does not
            // say so in a way the client notices.
            SupabaseModule.client.auth.sessionStatus.first { it is SessionStatus.Authenticated }
            val channel = SupabaseModule.client.channel("company-$companyId")
            val startedAt = System.currentTimeMillis()
            val joined = try {
                coroutineScope {
                    val jobChanges = channel.postgresChangeFlow<PostgresAction.Update>(schema = "public") {
                        table = "jobs"
                        filter("company_id", io.github.jan.supabase.postgrest.query.filter.FilterOperator.EQ, companyId)
                    }
                    val paymentChanges = channel.postgresChangeFlow<PostgresAction>(schema = "public") {
                        table = "job_payments"
                        filter("company_id", io.github.jan.supabase.postgrest.query.filter.FilterOperator.EQ, companyId)
                    }

                    // Access changes, applied within seconds.
                    //
                    // An owner revoking someone's access is frequently not routine
                    // housekeeping -- it is somebody being cut off part way through
                    // doing something. The app only re-read a profile at startup or
                    // on the Account screen, so a revocation could sit unapplied on
                    // the other phone for as long as they kept it open. Watching the
                    // whole company's profiles rather than only our own row also
                    // keeps the owner's view of the team current.
                    val accessChanges = channel.postgresChangeFlow<PostgresAction>(schema = "public") {
                        table = "profiles"
                        filter("company_id", io.github.jan.supabase.postgrest.query.filter.FilterOperator.EQ, companyId)
                    }

                    launch { paymentChanges.collect { autoSync.requestSyncFromRemote() } }
                    launch { accessChanges.collect { session.refresh() } }

                    // Everything else that syncs. The channel used to carry jobs,
                    // the Stripe-link table and profiles and nothing more, so a
                    // payment recorded by hand, a redrawn fence, a ticked
                    // walkthrough step or a clocked shift on one phone reached the
                    // other only on the next heartbeat. Each table is its own
                    // flow; all of them just ask for a sync, and the sync path
                    // applies its own merge rules as before.
                    LIVE_TABLES.forEach { tableName ->
                        val flow = channel.postgresChangeFlow<PostgresAction>(schema = "public") {
                            table = tableName
                            filter("company_id", io.github.jan.supabase.postgrest.query.filter.FilterOperator.EQ, companyId)
                        }
                        // Decisions jump the queue. A shift approval or a field-
                        // request answer is something a person is watching the
                        // screen for; waiting out the bulk-edit quiet period made
                        // an approval take up to twenty seconds to appear, which
                        // reads as "it did not work".
                        val urgent = tableName in URGENT_TABLES
                        launch {
                            flow.collect {
                                if (urgent) autoSync.requestUrgentSyncFromRemote()
                                else autoSync.requestSyncFromRemote()
                            }
                        }
                    }

                    // Pull rather than apply. The payload says what changed; the
                    // sync path knows the rules -- that a cleared payment never
                    // goes backwards, that a pull must not wipe the calibration.
                    // Bypassing it here would be a second, weaker merge.
                    launch { jobChanges.collect { autoSync.requestSyncFromRemote() } }

                    SupabaseModule.client.realtime.connect()
                    // With a limit, as the access feed has: waited on for ever,
                    // one refused join was no live changes until a restart.
                    val subscribed = withTimeoutOrNull(JOIN_TIMEOUT_MS) {
                        channel.subscribe(blockUntilSubscribed = true)
                        true
                    } ?: false
                    if (subscribed) {
                        // Anything that changed while nobody was listening.
                        if (backoffMs > INITIAL_BACKOFF_MS) autoSync.requestSyncFromRemote()
                        channel.status.first { it == RealtimeChannel.Status.UNSUBSCRIBED }
                    }
                    coroutineContext.cancelChildren()
                    subscribed
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                android.util.Log.i("RealtimeWatcher", "feed not joined: ${e.message}")
                false
            } finally {
                withContext(NonCancellable) {
                    withTimeoutOrNull(ACCESS_LEAVE_TIMEOUT_MS) {
                        runCatching { SupabaseModule.client.realtime.removeChannel(channel) }
                    }
                }
            }
            val held = joined && System.currentTimeMillis() - startedAt >= ACCESS_HEALTHY_MS
            if (held) backoffMs = INITIAL_BACKOFF_MS
            delay(backoffMs)
            if (!held) backoffMs = (backoffMs * 2).coerceAtMost(MAX_BACKOFF_MS)
        }
    }

    private companion object {
        /** Tables whose changes on another phone should land here within seconds. */
        /** Changes somebody is actively waiting to see land. */
        private val URGENT_TABLES = setOf("time_entries", "field_changes")

        private val LIVE_TABLES = listOf(
            "payment_records", "fence_runs", "estimate_line_items", "job_steps",
            "time_entries", "field_changes", "change_orders", "site_markers",
            "punch_list_items", "expenses", "employees", "material_items",
            "pricing_tiers",
            // A crew phone loses its own realtime feed on "jobs" and
            // "estimate_line_items" once it reads the money-free views instead
            // (Realtime applies the SELECT policy per subscriber, and the crew
            // views are not what this channel names). sync_signals is the
            // parity table the SQL patch writes to on every jobs/line-item
            // change -- table name, sync id, timestamp, never a figure -- so a
            // crew phone still hears "something changed" and comes to look.
            "sync_signals"
        )

        const val INITIAL_BACKOFF_MS = 2_000L
        /** The open app looks for itself every minute, so a server saying no is not asked more than this. */
        const val MAX_BACKOFF_MS = 5 * 60_000L

        /** Longer than the access feed's: this join sets up every table. */
        const val JOIN_TIMEOUT_MS = 45_000L

        /**
         * On their own channel -- see [listenForAccess] for why these two must
         * never join [LIVE_TABLES]. RealtimeAccessChannelTest holds that.
         */
        private val ACCESS_TABLES = listOf("job_assignments", "job_access_requests")

        const val ACCESS_INITIAL_BACKOFF_MS = 5_000L

        /** A join that fails does not always say so; this long is long enough. */
        const val ACCESS_JOIN_TIMEOUT_MS = 20_000L

        /** A server that keeps refusing the join is asked again at most this often. */
        const val ACCESS_MAX_BACKOFF_MS = 15 * 60 * 1000L

        /** A channel that stayed joined this long was working, so the next join starts quick. */
        const val ACCESS_HEALTHY_MS = 60_000L

        const val ACCESS_LEAVE_TIMEOUT_MS = 5_000L
    }
}
