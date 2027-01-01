package com.fenceestimator.app.cloud

import com.fenceestimator.app.BuildConfig
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.providers.builtin.Email
import io.github.jan.supabase.auth.status.RefreshFailureCause
import io.github.jan.supabase.auth.status.SessionStatus
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.postgrest.Postgrest
import io.github.jan.supabase.postgrest.postgrest
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import io.github.jan.supabase.serializer.KotlinXSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Access level for a signed-in user. CREW is the restricted field role: job
 * details and progress, but no pricing, costs, margins, or company settings.
 */
/**
 * What someone is allowed to do. Ordered loosely from most to least access,
 * but permissions are declared explicitly per role rather than inferred from
 * the order -- an accountant sees money a foreman never should, while a foreman
 * schedules work an accountant never should. A ranking can't express that.
 *
 * Unknown values from the server fall back to CREW, so a role added later can
 * never accidentally grant access to an older build.
 */
enum class UserRole(val label: String, val description: String) {
    OWNER("Owner", "Everything, including deleting records and changing billing."),
    MANAGER("Manager", "Runs the work: jobs, estimates, scheduling, crew, customers."),
    SALES("Sales", "Leads, customers and estimates. No crew, costs or settings."),
    ACCOUNTANT("Accountant", "Invoices, payments, expenses and reports. Can't change jobs."),
    FOREMAN("Foreman", "Crew lead: job details, checklists, photos, clock in/out for the crew."),
    CREW("Crew", "Today's work only. No pricing, costs or customer contact details.")
}

@Serializable
data class CloudProfile(
    val id: String = "",
    @SerialName("company_id") val companyId: String? = null,
    @SerialName("full_name") val fullName: String = "",
    val role: String = "CREW",
    /** Per-person adjustments to the role, e.g. "+SEE_MONEY,-DELETE_RECORDS". */
    @SerialName("permission_overrides") val permissionOverrides: String = "",
    /** What this person said they were when joining. Not authoritative. */
    @SerialName("requested_role") val requestedRole: String = ""
) {
    val userRole: UserRole
        get() = runCatching { UserRole.valueOf(role) }.getOrDefault(UserRole.CREW)
}

/**
 * Cloud backend handle. Credentials come from local.properties via BuildConfig
 * so they aren't hardcoded in source. [isConfigured] is false when those
 * properties are missing, which lets the app keep running fully offline on the
 * local Room database instead of crashing at startup.
 */
/**
 * Whether a failure was the network rather than the server.
 *
 * Shared deliberately: when two places decide this separately they drift, and
 * the cost of drifting is telling somebody to check their signal when they
 * have actually been signed out.
 *
 * And so it is the sync's own classifier, [SyncFailure.isTransientNetwork].
 * This was a phrase list of its own, and drifted exactly that way: the
 * commonest dead spot of all reaches here as "HTTP request to .../token
 * failed with message: " with nothing after the colon (Ktor CIO's failed DNS
 * lookup), the list had nothing to match, and an offline token refresh read
 * as SIGNED_OUT -- AutoSync telling a phone that was only out of signal to
 * sign in again, and the sign-in form showing the raw request line. Every
 * phrase the list held is covered there. What changes: an answer from the
 * server (a RestException, even a 504 that says "timeout") is no longer read
 * as no network, and phrases are read off I/O failures only.
 */
internal fun looksLikeNoNetwork(error: Throwable): Boolean = SyncFailure.isTransientNetwork(error)

/**
 * The one Json every cloud row is encoded and decoded with.
 *
 * Top-level rather than inside [SupabaseModule] so a unit test can decode a
 * real server row through the exact configuration the phone uses, without
 * building a client -- see CloudJsonNullsTest.
 */
internal val cloudJson: Json = Json {
    // encodeDefaults is off in kotlinx.serialization by default, which
    // silently DROPS any field whose value equals its declared default.
    // Postgres then receives null and rejects it -- that's what caused
    // 'null value in column "unit" violates not-null constraint', and it
    // would have hit every table, not just the catalog.
    encodeDefaults = true
    ignoreUnknownKeys = true
    explicitNulls = false
    // A null in the server's answer, for a field declared here as a non-null
    // type WITH a default, becomes that default instead of an exception.
    // time_entries.correction_reason is nullable and null on 7 rows in 8;
    // CloudTimeEntry.correctionReason is `String = ""`. Without this, one
    // such row killed the entire time_entries pull -- "Expected string
    // literal but 'null' literal was found at path $[0].correction_reason",
    // on 1.445, 1.475, 1.488 and 1.501 per app_errors -- and the banner said
    // "Couldn't reach the cloud" on a phone that had reached it fine.
    //
    // Only a field WITH a default is rescued: a non-null field with none
    // still throws on null, which is why every identity field that maps to
    // a nullable column now carries one (CloudEmployee.syncId and friends).
    // An enum value this build does not know coerces to the default too.
    coerceInputValues = true
}

object SupabaseModule {
    val isConfigured: Boolean =
        BuildConfig.SUPABASE_URL.isNotBlank() && BuildConfig.SUPABASE_KEY.isNotBlank()

    /**
     * Set by FenceEstimatorApp.onCreate before anything can touch [client].
     *
     * The Application object is constructed before any activity, service or
     * provider of this app runs, and [client] is `by lazy`, so the first touch
     * cannot come earlier. Held here rather than passed in because the client
     * is an object-scoped singleton and every caller already reaches it that
     * way.
     */
    @Volatile
    var appContext: android.content.Context? = null

    val client: SupabaseClient by lazy {
        createSupabaseClient(
            supabaseUrl = BuildConfig.SUPABASE_URL,
            supabaseKey = BuildConfig.SUPABASE_KEY
        ) {
            // See cloudJson above for every flag and why.
            defaultSerializer = KotlinXSerializer(cloudJson)
            // WHERE THE SESSION IS KEPT. Without this, auth-kt installs
            // SettingsSessionManager, which stores the session -- refresh
            // token included -- as plain XML in SharedPreferences. Measured
            // against auth-kt-release.aar 3.0.2 on 7 Nov 2026.
            //
            // If appContext were ever null the library's plaintext default
            // would silently win, which is how a fix like this stops being
            // one. It is set in onCreate, and a null here is recorded rather
            // than shrugged off.
            install(Auth) {
                val ctx = appContext
                if (ctx != null) {
                    sessionManager = EncryptedSessionManager(ctx)
                } else {
                    // Log, not CrashReporter.report: that needs a Context,
                    // which is precisely what is missing in this branch.
                    android.util.Log.e(
                        "SupabaseModule",
                        "no appContext at client creation; the session would " +
                            "fall back to plaintext storage"
                    )
                }
            }
            install(Postgrest)
            install(io.github.jan.supabase.storage.Storage)
            // Live row changes, so a cleared payment reaches the phone the moment
            // Postgres commits it rather than on the next sync pass.
            install(io.github.jan.supabase.realtime.Realtime)
        }
    }

    val sessionStatus: Flow<SessionStatus> get() = client.auth.sessionStatus

    suspend fun signUp(email: String, password: String) {
        client.auth.signUpWith(Email) {
            this.email = email
            this.password = password
        }
    }

    suspend fun signIn(email: String, password: String) {
        client.auth.signInWith(Email) {
            this.email = email
            this.password = password
        }
    }

    /**
     * Set when a sign-out has just completed and nothing has said so yet.
     *
     * Signing out swaps the screen for the sign-in one, which on its own looks
     * indistinguishable from the app having dropped you -- particularly from
     * the paused screen, where somebody is already unsure what is happening.
     * The sign-in screen reads this once and confirms it.
     */
    @Volatile
    var justSignedOut: Boolean = false

    /**
     * Signs in from a refresh token kept for one of this phone's faces.
     *
     * False for every failure, and they are ordinary: tokens are rotated,
     * revoked when a password changes, and expire if the phone has been in a
     * drawer. The caller falls back to the password box rather than treating
     * it as an error, because from the contractor's side nothing is wrong --
     * they just have to type it this time.
     */
    suspend fun signInWithStoredToken(refreshToken: String): Boolean = runCatching {
        val session = client.auth.refreshSession(refreshToken)
        client.auth.importSession(session)
        true
    }.getOrDefault(false)

    suspend fun signOut() {
        // BEFORE the sign-out, while the user is still known. The face stays
        // on the sign-in screen; the credential behind it goes, so tapping it
        // asks for the password. That is what "sign out" means to the person
        // pressing it, and it is what stops a crew handset carrying a standing
        // owner session.
        runCatching {
            val id = client.auth.currentUserOrNull()?.id
            val ctx = appContext
            if (id != null && ctx != null) SignedInProfiles(ctx).forgetToken(id)
        }
        client.auth.signOut()
        justSignedOut = true
    }

    fun currentUserEmail(): String? = client.auth.currentUserOrNull()?.email

    /**
     * Whether a request made right now would carry the user's token.
     *
     * supabase-kt sends the anon key when it has no session -- and after a
     * failed token refresh, or during startup before the stored session has
     * loaded, there is a window where the app still remembers who it belongs
     * to but has no token. A sync in that window goes out anonymous: every
     * write is refused by RLS and every read comes back empty. The crash
     * reporter caught exactly this -- an upsert with the publishable key in
     * the Authorization header.
     */
    fun hasLiveSession(): Boolean =
        runCatching { client.auth.currentAccessTokenOrNull() }.getOrNull()?.isNotBlank() == true

    /** What came of asking for a fresh token. */
    enum class RefreshOutcome {
        /** There is a live token again. */
        OK,
        /** The phone could not reach the server. Trying later will work. */
        NO_NETWORK,
        /** The server answered, and the answer was no. Trying later will not help. */
        SIGNED_OUT,

        /**
         * Not yet knowable -- still loading from storage, or asked again too
         * soon after the last attempt. Callers must treat this as "ask later",
         * never as signed out: announcing a sign-out at launch, before the
         * stored session has finished loading, would be a false alarm on every
         * cold start.
         */
        UNKNOWN,
    }

    /**
     * Asks for a fresh token, and says which of the two very different things
     * went wrong.
     *
     * This used to be `runCatching { ... }` and nothing else, which threw away
     * the only fact that mattered. A refresh token that has expired or been
     * revoked fails here permanently, but the caller could not tell that from a
     * phone in a dead spot, so it reported "no signal" -- and the app sat
     * showing "Nothing is lost, it uploads on its own" while uploading
     * nothing, for ever, because only signing in again could have fixed it and
     * nothing ever said so.
     */
    private val refreshLock = Mutex()
    @Volatile private var lastManualRefreshAt = 0L

    suspend fun tryRefreshSession(): RefreshOutcome {
        // Ask the Auth plugin before doing anything, because it is already
        // tracking this and already refreshing on its own schedule.
        //
        // This is the part that matters. Supabase rotates refresh tokens: each
        // refresh mints a new one and retires the old, and presenting a retired
        // token is treated as theft -- the whole session family is revoked and
        // the person is signed out with no warning and no way back but signing
        // in again. A manual refresh racing the plugin's own is precisely how
        // the same token gets presented twice. So the default path now makes no
        // network call at all.
        when (val status = client.auth.sessionStatus.value) {
            is SessionStatus.Authenticated -> if (hasLiveSession()) return RefreshOutcome.OK
            is SessionStatus.RefreshFailure ->
                return if (status.cause is RefreshFailureCause.NetworkError) RefreshOutcome.NO_NETWORK
                       else RefreshOutcome.SIGNED_OUT
            is SessionStatus.NotAuthenticated -> return RefreshOutcome.SIGNED_OUT
            is SessionStatus.Initializing -> return RefreshOutcome.UNKNOWN
        }

        // Authenticated, yet no usable token. Ask once -- behind a lock, so the
        // two callers that can reach here cannot both ask at the same moment,
        // and no more often than the cooldown, so a failing refresh cannot turn
        // into a loop that looks like reuse from the server's side.
        return refreshLock.withLock {
            if (hasLiveSession()) return@withLock RefreshOutcome.OK
            val now = System.currentTimeMillis()
            if (now - lastManualRefreshAt < MANUAL_REFRESH_COOLDOWN_MS) {
                return@withLock RefreshOutcome.UNKNOWN
            }
            lastManualRefreshAt = now
            val attempt = runCatching { client.auth.refreshCurrentSession() }
            when {
                // Succeeding without producing a token is still not being
                // signed in, and must not be reported as if it were.
                attempt.isSuccess && hasLiveSession() -> RefreshOutcome.OK
                attempt.isSuccess -> RefreshOutcome.SIGNED_OUT
                looksLikeNoNetwork(attempt.exceptionOrNull()!!) -> RefreshOutcome.NO_NETWORK
                else -> RefreshOutcome.SIGNED_OUT
            }
        }
    }

    private const val MANUAL_REFRESH_COOLDOWN_MS = 30_000L

    fun currentUserId(): String? = client.auth.currentUserOrNull()?.id

    /** The signed-in user's company + role, or null if they haven't joined a company yet. */
    suspend fun fetchProfile(): CloudProfile? {
        val uid = currentUserId() ?: return null
        return client.postgrest.from("profiles")
            .select { filter { eq("id", uid) } }
            .decodeSingleOrNull<CloudProfile>()
    }

    /** Everyone in this company, so their access can be set individually. */
    suspend fun fetchTeam(companyId: String): List<CloudProfile> =
        client.postgrest.from("profiles")
            .select { filter { eq("company_id", companyId) } }
            .decodeList<CloudProfile>()

    @Serializable
    private data class TouchedId(val id: String = "")

    /** The server changed nobody. No message of its own: the screen words it. */
    class AccessRefused : Exception()

    /**
     * Changes one person's access.
     *
     * The database has the final say: profiles_manage only permits this for a
     * caller holding MANAGE_ACCESS, and never on their own row. So a phone with
     * a modified build cannot grant itself anything -- the update is simply
     * rejected. Hiding the screen is a courtesy to honest people, not the lock.
     */
    suspend fun updateMemberAccess(userId: String, role: UserRole, overrides: String) {
        val changed = client.postgrest.from("profiles").update(
            buildJsonObject {
                put("role", role.name)
                put("permission_overrides", overrides)
            }
        ) {
            select(io.github.jan.supabase.postgrest.query.Columns.list("id"))
            filter { eq("id", userId) }
        }.decodeList<TouchedId>()
        // A refusal here is no row and no error, and used to read as saved.
        if (changed.isEmpty()) throw AccessRefused()
    }

    /** Creates a new company and makes the current user its OWNER. */
    suspend fun createCompany(companyName: String, ownerName: String) {
        client.postgrest.rpc(
            "create_company_with_owner",
            buildJsonObject {
                put("company_name", companyName)
                put("owner_name", ownerName)
            }
        )
    }

    /**
     * Records which build this phone is running.
     *
     * Nothing did, so when an update quietly failed to arrive the only way to
     * find out what somebody was actually on was to ask them -- and a person
     * mid-job is a poor place to run diagnostics. Stamped on every launch;
     * silent when it cannot be sent, because a version stamp is never worth
     * interrupting anyone over.
     */
    suspend fun recordAppVersion() {
        if (!hasLiveSession()) return
        runCatching {
            client.postgrest.rpc(
                "record_app_version",
                buildJsonObject {
                    put("code", BuildConfig.VERSION_CODE)
                    put("name", BuildConfig.VERSION_NAME)
                }
            )
        }
    }

    /**
     * Tells the backend which phone this is, so pushes can reach it. Safe to
     * call repeatedly -- the server upserts on the token.
     */
    suspend fun registerDeviceToken(token: String) {
        client.postgrest.rpc(
            "register_device_token",
            buildJsonObject { put("device_token", token) }
        )
    }

    /** Attaches the current user to an existing company as CREW, by its team code ([teamCode]). */
    /**
     * Joins a company, stating a role rather than choosing one.
     *
     * The requested role is recorded but never applied -- the server puts
     * everyone in as CREW regardless. Letting the joiner pick would mean anyone
     * holding the invite code could join as a manager and read the money. The
     * owner sees what they said they were and confirms it in one tap, which is
     * also better than a list of unnamed crew rows nobody can identify.
     */
    /**
     * Claims a company FenceFlowApp set up, using the one-time code sent with it.
     *
     * This is how a new customer becomes the owner of their own company
     * without anybody at FenceFlowApp handling their password. They make their
     * own account, then this attaches it to the company already waiting.
     */
    suspend fun claimCompanySetup(setupCode: String, ownerName: String) {
        client.postgrest.rpc(
            "claim_company_setup",
            buildJsonObject {
                put("setup_code", setupCode.trim().uppercase())
                put("owner_name", ownerName.trim())
            }
        )
    }

    /** The team code to hand out. Only for SHARE_INVITE_CODE; the server refuses anybody else. */
    suspend fun teamCode(): String = client.postgrest.rpc("crew_join_code").decodeAs<String>()

    /** A new team code: every earlier one stops working. The server takes it from the owner only. */
    suspend fun replaceTeamCode(): String = client.postgrest.rpc("rotate_join_code").decodeAs<String>()

    suspend fun joinCompany(teamCode: String, memberName: String, requestedRole: UserRole?) {
        client.postgrest.rpc(
            "join_company",
            buildJsonObject {
                // Named for what it was. Since r18 the server reads the team code here.
                put("target_company_id", teamCode)
                put("member_name", memberName)
                put("requested_role_in", requestedRole?.name ?: "")
            }
        )
    }
}
