package com.fenceestimator.app.cloud

import io.github.jan.supabase.postgrest.postgrest
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** What somebody who was removed may know: which company, when, and how to reach it. */
@Serializable
data class RemovalNotice(
    @SerialName("company_name") val companyName: String = "",
    val phone: String = "",
    val email: String = "",
    @SerialName("removed_at") val removedAt: String? = null
)

/** Somebody who can sign in to this company. */
@Serializable
data class CompanyLogin(
    val id: String = "",
    @SerialName("full_name") val fullName: String = "",
    val role: String = "",
    @SerialName("is_me") val isMe: Boolean = false
)

/** The record of somebody leaving: employee_departures, supabase_r99_letting_somebody_go.sql. */
@Serializable
data class Departure(
    @SerialName("company_id") val companyId: String = "",
    @SerialName("employee_sync_id") val employeeSyncId: String = "",
    /** The login that was ended with it. */
    @SerialName("profile_id") val profileId: String? = null,
    /** yyyy-mm-dd: a day on a calendar, not a moment. */
    @SerialName("last_day") val lastDay: String? = null,
    val reason: String = "other",
    val note: String = "",
    val done: List<String> = emptyList()
)

/** The words the server keeps. The office uses the same ones (dashboard.html LEAVE_REASONS, LEAVE_STEPS). */
val LEAVE_REASONS = listOf("quit", "let_go", "laid_off", "season_over", "other")
val LEAVE_STEPS = listOf("uploaded", "hours", "final_pay", "property", "codes", "paperwork")

/**
 * Ending somebody's login when they leave, and the record of it.
 *
 * Taking a person off the crew only marks their crew record. Their login is a
 * separate thing, and it is release_seat that ends it: the server stops
 * answering them at once, whatever their phone believes.
 */
object Departures {
    private val api get() = SupabaseModule.client.postgrest

    private fun member(id: String) = buildJsonObject { put("member_id", id) }

    /** Null when this login was not removed by anybody. Throws when it could not ask. */
    suspend fun notice(): RemovalNotice? = api.rpc("my_removal_notice").decodeList<RemovalNotice>().firstOrNull()

    suspend fun logins(): List<CompanyLogin> = api.rpc("company_members").decodeList()

    @Serializable
    private data class Link(
        @SerialName("sync_id") val syncId: String = "",
        @SerialName("profile_id") val profileId: String? = null
    )

    /** Which login belongs to which crew member, by sync id. */
    suspend fun links(): Map<String, String> =
        api.from("employees").select(io.github.jan.supabase.postgrest.query.Columns.raw("sync_id, profile_id"))
            .decodeList<Link>().mapNotNull { l -> l.profileId?.let { l.syncId to it } }.toMap()

    /** Only the owner may; the server refuses anybody else. */
    suspend fun endLogin(profileId: String) { api.rpc("release_seat", member(profileId)) }

    /** They may join again with the team code. */
    suspend fun letBackIn(profileId: String) { api.rpc("allow_rejoin", member(profileId)) }

    suspend fun load(employeeSyncId: String): Departure? =
        api.from("employee_departures").select { filter { eq("employee_sync_id", employeeSyncId) } }
            .decodeList<Departure>().firstOrNull()

    suspend fun save(d: Departure) {
        api.from("employee_departures").upsert(d) { onConflict = "company_id,employee_sync_id" }
    }

    /**
     * The login to offer ending for this crew member: the linked one, or the
     * one already ended with them. Null is "nobody knows", and the screen asks.
     * Never the person holding the phone, and never an owner.
     */
    fun loginFor(employeeSyncId: String, links: Map<String, String>, logins: List<CompanyLogin>): CompanyLogin? =
        links[employeeSyncId]?.let { id -> choices(logins).firstOrNull { it.id == id } }

    fun choices(logins: List<CompanyLogin>): List<CompanyLogin> = logins.filter { !it.isMe && it.role != "OWNER" }

    /** Logins to ask about: ones no crew member is linked to, and only when this one's is unknown. */
    fun unlinked(employeeSyncId: String, links: Map<String, String>, logins: List<CompanyLogin>): List<CompanyLogin> =
        if (employeeSyncId in links) emptyList() else choices(logins).filter { it.id !in links.values }
}
