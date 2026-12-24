package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.estimate.CrewOvertime
import com.fenceestimator.app.data.SettingsStore
import io.github.jan.supabase.postgrest.postgrest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/**
 * The company-level slice of settings -- everything that should follow the
 * business rather than the handset.
 *
 * Theme, language, and the Square access token are deliberately NOT here.
 * Theme and language are personal to whoever is holding the phone, and the
 * Square token is a live payment credential: syncing it would hand every
 * manager on the account the ability to charge cards.
 *
 * EVERY field is nullable, and null means one thing only: "the cloud did not
 * say". It is never a value. [mergedWith] keeps the phone's own answer for any
 * field that comes back null, and the merge is the only place these are read.
 *
 * They were not nullable, and the money four carried invented literals --
 * tax_rate 7.0, markup 15.0, labor_rate 8.0, min_job_charge 200.0. company_settings
 * is a single jsonb blob, so a key is absent whenever no client that knows about
 * it has ever written one; save_company_settings merges with `||`, which keeps
 * existing keys but still stamps updated_at = now(). So any partial save from the
 * office -- the setup wizard writing only `default_build_template`, or the
 * settings page which deliberately omits a numeric box left blank -- makes the
 * cloud row NEWER than the phone's while carrying none of the money keys. The
 * whole-object merge then wrote 7/15/8/200 over whatever this company had
 * actually chosen, and the next push saved those as theirs. `coerceInputValues`
 * (SupabaseModule.cloudJson) opened the same door for an explicit
 * `"markup": null`, which decodes to the declared default rather than throwing.
 *
 * Checked live 2026-09-18 (read-only, rolled back): both companies currently
 * carry all eight money/measurement keys with no explicit nulls, so nothing is
 * corrupted today. This is about the number nobody chose being unreachable
 * rather than merely unobserved.
 */
@Serializable
data class CloudSettings(
    @SerialName("ot_after_hours") val otAfterHours: Double? = null,
    @SerialName("ot_multiplier") val otMultiplier: Double? = null,
    @SerialName("business_name") val businessName: String? = null,
    @SerialName("owner_name") val ownerName: String? = null,
    val phone: String? = null,
    val email: String? = null,
    @SerialName("license_number") val licenseNumber: String? = null,
    // The four that decide a price. There is no defensible literal for any of
    // them: a markup is a business decision, not a constant.
    @SerialName("tax_rate") val taxRate: Double? = null,
    @SerialName("markup") val markup: Double? = null,
    @SerialName("labor_rate") val laborRate: Double? = null,
    @SerialName("min_job_charge") val minJobCharge: Double? = null,
    @SerialName("min_labor_charge") val minLaborCharge: Double? = null,
    /**
     * The gate rate, and it is money: EstimateEngine charges
     * `gateFeet * job.gateRatePerFt`. Declared here late because the phone
     * kept this PER JOB -- `Job.gateRatePerFt` defaults to 20.0 -- so a
     * figure set in the office reached a job the office created and not one
     * started in the field. For a company charging $450/ft that is $2,250
     * against $100 on the same 5 ft gate, decided by which device happened
     * to open the job.
     *
     * Deliberately absent from TWO places, both of them tested rather than
     * remembered (tests/a252): [CrewSettings], which is the no-money struct,
     * and `toCloud()`. The reason for the second is on the merge line.
     */
    @SerialName("gate_rate") val gateRate: Double? = null,
    // Measurements, which reach a price through the material counts: posts per
    // run, bags per post, panels per run. A wrong 6 is a wrong quote.
    @SerialName("post_spacing") val postSpacing: Float? = null,
    @SerialName("concrete_bags") val concreteBags: Float? = null,
    @SerialName("panel_width") val panelWidth: Float? = null,
    @SerialName("panel_height") val panelHeight: Float? = null,
    @SerialName("tools_list") val toolsList: String? = null,
    @SerialName("order_template") val orderTemplate: String? = null,
    @SerialName("hoa_template") val hoaTemplate: String? = null,
    @SerialName("review_template") val reviewTemplate: String? = null,
    // Neither money nor a measurement that reaches money: this reaches a
    // SCHEDULE and stops. DurationEstimator is its only reader, and neither
    // CrewPay nor EstimateEngine touches DurationEstimator, so a wrong value
    // here slips a schedule rather than mispricing a job. Declared so that a
    // company's own pace is the company's, instead of every phone keeping a
    // private copy of a number the office cannot see or set.
    @SerialName("feet_per_day") val feetPerDay: Double? = null,
    // What the crew's job screen shows. Null until somebody chooses.
    @SerialName("crew_show_phone") val crewShowPhone: Boolean? = null,
    @SerialName("crew_show_notes") val crewShowNotes: Boolean? = null,
    @SerialName("crew_show_walkthrough") val crewShowWalkthrough: Boolean? = null,
    @SerialName("prices_reviewed") val pricesReviewed: Boolean? = null,
    // Location clock-in. Null until somebody chooses (off, 500 ft).
    @SerialName("clock_location_enabled") val clockLocationEnabled: Boolean? = null,
    @SerialName("clock_location_radius_ft") val clockLocationRadiusFt: Int? = null,
    // The office's "Workmanship warranty (years)" (data/WarrantyPeriod.kt), for
    // the contract. Raw JSON, read by WarrantyPeriod.yearsOf: a 2.5 or a text
    // typed in the office must not fail the whole settings read. Pulled and
    // NEVER pushed (absent from toCloud), like gate_rate: nothing on the phone
    // sets it, so all a push could send is a phone's stale copy.
    @SerialName("quote_warranty_years") val warrantyYears: JsonElement? = null
)

/**
 * What crew_settings() returns: the non-money keys only, and every one of them
 * nullable. A null here means "that key was not in the answer", which must
 * leave the local value alone.
 *
 * [CloudSettings] is now nullable throughout and would merge a crew answer
 * correctly, so this class is no longer needed to avoid inventing a number.
 * It is kept for the stronger, structural guarantee: it has no money field at
 * all, so if crew_settings() ever started returning `markup`, this door still
 * could not carry it onto a crew phone. That is a property of the type rather
 * than of a `?:` somebody has to remember to write.
 */
@Serializable
private data class CrewSettings(
    // crew_settings() is a server-side allowlist and does not return these
    // today, so a crew phone keeps the federal default -- which is what it
    // used before this existed. Declared anyway: the moment that allowlist
    // grows, a crew member's own pay card follows the company's rule with no
    // further app release, instead of silently staying on 40 and 1.5.
    @SerialName("ot_after_hours") val otAfterHours: Double? = null,
    @SerialName("ot_multiplier") val otMultiplier: Double? = null,
    @SerialName("business_name") val businessName: String? = null,
    @SerialName("owner_name") val ownerName: String? = null,
    val phone: String? = null,
    val email: String? = null,
    @SerialName("license_number") val licenseNumber: String? = null,
    @SerialName("post_spacing") val postSpacing: Float? = null,
    @SerialName("concrete_bags") val concreteBags: Float? = null,
    @SerialName("panel_width") val panelWidth: Float? = null,
    @SerialName("panel_height") val panelHeight: Float? = null,
    @SerialName("tools_list") val toolsList: String? = null,
    @SerialName("order_template") val orderTemplate: String? = null,
    @SerialName("hoa_template") val hoaTemplate: String? = null,
    @SerialName("review_template") val reviewTemplate: String? = null,
    // The crew phone is the one these are for (supabase_r98).
    @SerialName("crew_show_phone") val crewShowPhone: Boolean? = null,
    @SerialName("crew_show_notes") val crewShowNotes: Boolean? = null,
    @SerialName("crew_show_walkthrough") val crewShowWalkthrough: Boolean? = null,
    // The crew phone is the one that takes the fix (supabase_r122).
    @SerialName("clock_location_enabled") val clockLocationEnabled: Boolean? = null,
    @SerialName("clock_location_radius_ft") val clockLocationRadiusFt: Int? = null
)

/** One company_settings row, exactly as the table hands it over. */
@Serializable
internal data class SettingsRow(
    @SerialName("updated_at") val updatedAt: String? = null,
    @SerialName("company_id") val companyId: String,
    val settings: CloudSettings
)

object SettingsSync {

    // explicitNulls = false matters on the way UP, now that CloudSettings is
    // nullable. save_company_settings merges with `||`, so a key present as
    // JSON null would REPLACE a real stored number with null -- turning this
    // phone's "I have nothing to say about markup" into the company's stored
    // answer, and handing every other phone the null this fix exists to refuse.
    // [toCloud] never produces a null today; this makes it impossible to start.
    internal val json = Json { ignoreUnknownKeys = true; encodeDefaults = true; explicitNulls = false }

    /** One at a time: a push and a pull both read and write what the cloud is known to hold. */
    private val turn = Mutex()

    /**
     * Pushes the company-level settings changed on this phone. Device-only
     * fields are left behind.
     *
     * Only the changed ones ([settingsToPush]): this used to send every
     * setting the phone held, so saving a review message put last week's
     * markup back over the one the office had set since.
     */
    suspend fun push(store: SettingsStore): Result<Unit> = withContext(Dispatchers.IO) {
        turn.withLock { send(store) }
    }

    /**
     * Held while the profile is read, changed and written back, so that a save
     * and a pull cannot each put back what the other just wrote. Never held
     * over the network.
     */
    val writing = Mutex()

    /**
     * Whether this phone's data belongs to the company named, or to the one
     * signed in when none is ([DataOwnership.mayExchangeWith]). Set at launch.
     */
    @Volatile
    var mayExchange: suspend (companyId: String?) -> Boolean = { true }

    /** The company signed in, or null when none is. Set at launch, beside [mayExchange]. */
    @Volatile
    var signedInCompany: () -> String? = { null }

    // Read here and not handed in: a save that waited its turn behind a pull
    // carried the markup from before it, and sent that back.
    private suspend fun send(store: SettingsStore): Result<Unit> = runCatching {
        // Left unsent, not lost: it goes up when its own company signs in.
        check(mayExchange(null)) { "These settings belong to another company" }
        // A PHONE THAT HAS NEVER READ THE COMPANY'S SETTINGS READS THEM FIRST.
        // With nothing known, everything this phone holds used to go up, and
        // on a phone that had not pulled yet that is the factory's tax, markup,
        // labour rate and minimums over the company's own (a Save, or "These
        // prices are right", in the seconds before the first pull came back,
        // or on a phone whose own clock stamp kept every pull out). So it
        // asks first: what the company holds is taken, and only the rest goes.
        // Cannot ask (no company, no signal): nothing is sent, and it stays
        // unsent for the next pull to bring up.
        if (decodeBase(store.companyBase()) == null) {
            val company = checkNotNull(signedInCompany()) { "Not known yet which company these settings are for" }
            val row = SupabaseModule.client.postgrest.from("company_settings")
                .select { filter { eq("company_id", company) } }
                .decodeSingleOrNull<SettingsRow>()
            // No row: a company that has saved nothing yet. All of it goes, as before.
            if (row != null) absorb(store, row)
        }
        val mine = companySnapshot(store.profile.first())
        val base = decodeBase(store.companyBase())
        val changed = settingsToPush(mine, base)
        if (changed.isNotEmpty()) {
            SupabaseModule.client.postgrest.rpc(
                "save_company_settings",
                buildJsonObject { put("new_settings", changed) }
            )
        }
        // Typed on while this was out: still unsent, and the next push has it.
        writing.withLock {
            val nothingSince = companySnapshot(store.profile.first()) == mine
            store.recordCompanyBase(JsonObject(base.orEmpty() + changed).toString(), sent = nothingSince)
        }
    }

    private fun decodeBase(stored: String?): JsonObject? =
        stored?.let { runCatching { json.parseToJsonElement(it).jsonObject }.getOrNull() }

    /**
     * Pulls company settings down and writes them into the local store,
     * preserving this device's own theme, language, and Square credentials.
     */
    suspend fun pull(store: SettingsStore, companyId: String): Result<Boolean> = withContext(Dispatchers.IO) {
        turn.withLock { take(store, companyId) }
    }

    private suspend fun take(store: SettingsStore, companyId: String): Result<Boolean> =
        runCatching {
            if (!mayExchange(companyId)) return@runCatching false
            // company_settings carries labor_rate, markup and min_job_charge --
            // the INPUTS a price is built from -- so the whole row is now hidden
            // from a member without SEE_MONEY
            // (supabase_sec_company_reads.sql), the same way employees and
            // time_entries hide pay. A crew phone still needs the business name
            // and the post/panel measurements, so an empty answer falls back to
            // crew_settings(), which returns the non-money keys and nothing
            // else. An empty read is NOT read as "the office cleared every
            // setting": the merge below only ever applies what came back.
            val row = SupabaseModule.client.postgrest.from("company_settings")
                .select { filter { eq("company_id", companyId) } }
                .decodeSingleOrNull<SettingsRow>()
                ?: run {
                    val crew = runCatching {
                        SupabaseModule.client.postgrest
                            .rpc("crew_settings")
                            .decodeAs<CrewSettings>()
                    }.getOrNull() ?: return@runCatching false
                    writing.withLock {
                        val local0 = store.profile.first()
                        store.save(local0.mergedWith(crew), stamp = false)
                    }
                    return@runCatching true
                }

            val taken = absorb(store, row)
            // A save made with no signal used to stay on this phone for good.
            if (taken.unsent) send(store)
            taken.changedHere
        }

    private class Absorbed(val changedHere: Boolean, val unsent: Boolean)

    /** One cloud row into the store, and what the cloud is now known to hold. */
    private suspend fun absorb(store: SettingsStore, row: SettingsRow): Absorbed = writing.withLock {
        val local = store.profile.first()

        // This used to overwrite every local value unconditionally, and it
        // runs on every session refresh -- so a save whose push had not
        // landed was quietly undone on the next app start. The user saw a
        // setting they had changed revert after an update and reasonably
        // concluded the save was broken. It was not: it was being
        // overwritten by an older copy.
        //
        // The clock now only decides between two people who changed the same
        // setting. Everything else is settled setting by setting, and a phone
        // with no record of what the cloud held takes what the cloud says
        // ([pulledSettings]).
        val base = decodeBase(store.companyBase())
        val unsent = store.hasUnsentCompanyEdit()
        val next = pulledSettings(local, row.settings, base, unsent, cloudIsNewer(row.updatedAt, local.updatedAt))

        // Newer is not the same as complete, and that gap was the bug. The
        // row that wins here may carry two keys out of twenty-three -- the
        // office saving one thing stamps updated_at for all of them. The
        // merge is per-field for exactly that reason: winning the timestamp
        // earns the cloud the fields it actually sent, and nothing else.
        if (next.profile != local) store.save(next.profile, stamp = false)
        // Still unsent while there is an edit of this phone's: the send that
        // follows clears it once the cloud has taken what is left to say.
        store.recordCompanyBase(next.base.toString(), sent = !unsent)
        Absorbed(changedHere = next.profile != local, unsent = unsent)
    }
}

/** The company settings on this phone, as a push would send them. */
internal fun companySnapshot(profile: BusinessProfile): JsonObject =
    SettingsSync.json.encodeToJsonElement(CloudSettings.serializer(), profile.toCloud()).jsonObject

/**
 * The settings in [mine] that differ from what the cloud is known to hold.
 * Null [base]: not known, so all of them, as every push used to. A setting the
 * cloud has never had differs, and goes.
 *
 * An empty one goes only when the cloud is known to hold something there: that
 * is somebody clearing it. A phone that never read the company's phone number
 * cannot have cleared it, on its first push or on any after.
 */
internal fun settingsToPush(mine: JsonObject, base: JsonObject?): JsonObject =
    JsonObject(mine.filter { (key, value) ->
        val held = base?.get(key)
        held != value && !(held == null && value == JsonPrimitive(""))
    })

/** What a pull leaves on the phone, and what it then knows the cloud holds. */
internal class PulledSettings(val profile: BusinessProfile, val base: JsonObject)

/**
 * [local] after taking [cloud], keeping what was changed here and not sent.
 * Where both sides changed the same setting the newer one stands.
 *
 * With nothing to go by ([base] is null: this phone has never read the
 * company's settings) what the cloud says stands, whatever the clocks say.
 * It used to be refused whenever this phone's own stamp was the newer one, and
 * a stamp is easy to come by with no real edit behind it: "These prices are
 * right" pressed before the first pull came back, a demo's theme change, work
 * done signed out. The pull was then refused for good, the phone priced new
 * jobs on the factory's tax, markup and labour rate, and its next save sent
 * those up as the company's. The settings the cloud does NOT say are still
 * this phone's own, and are what is left to send.
 */
internal fun pulledSettings(
    local: BusinessProfile,
    cloud: CloudSettings,
    base: JsonObject?,
    unsent: Boolean,
    cloudNewer: Boolean
): PulledSettings {
    val taken = local.mergedWith(cloud)
    val said = SettingsSync.json.encodeToJsonElement(CloudSettings.serializer(), cloud).jsonObject.keys
    val theirs = companySnapshot(taken)
    // What the cloud is known to hold is what it SAID. "Prices reviewed" is the
    // one key whose merge keeps this phone's answer over a stored false, and
    // recording the merged true here as the cloud's made that answer look sent:
    // it never went up (review, 24 Dec, NeverReadNeverOverwritesTest).
    val known = JsonObject(theirs.filterKeys { it in said } +
        listOfNotNull(cloud.pricesReviewed?.let { "prices_reviewed" to JsonPrimitive(it) }))
    if (base == null || !unsent) return PulledSettings(taken, known)

    val kept = settingsToPush(companySnapshot(local), base)
        .filterKeys { key -> !(cloudNewer && key in said && theirs[key] != base[key]) }
    return PulledSettings(taken.with(JsonObject(theirs + kept)), known)
}

/** This profile with the company settings of [snapshot], which must be a whole one ([companySnapshot]). */
private fun BusinessProfile.with(snapshot: JsonObject): BusinessProfile {
    val whole = SettingsSync.json.decodeFromJsonElement(CloudSettings.serializer(), snapshot)
    return mergedWith(whole).copy(
        // Emptied here on purpose. From the cloud an empty one reads as "not said".
        defaultToolsListCsv = whole.toolsList ?: defaultToolsListCsv,
        orderEmailTemplate = whole.orderTemplate ?: orderEmailTemplate,
        hoaEmailTemplate = whole.hoaTemplate ?: hoaEmailTemplate,
        reviewRequestTemplate = whole.reviewTemplate ?: reviewRequestTemplate
    )
}

/**
 * What the settings screen saves. It holds a copy of everything from the
 * moment it was opened, so only what was changed on it ([form] against
 * [opened]) goes over [stored], which the office may have changed since.
 */
internal fun settingsFormOver(form: BusinessProfile, opened: BusinessProfile, stored: BusinessProfile): BusinessProfile {
    val typed = companySnapshot(form)
    val before = companySnapshot(opened)
    val now = companySnapshot(stored)
    return form.with(JsonObject(typed.mapValues { (key, value) -> if (before[key] == value) now[key] ?: value else value }))
        // No screen here sets the company's gate rate or warranty years.
        .copy(defaultGateRatePerFt = stored.defaultGateRatePerFt)
        .copy(warrantyYears = stored.warrantyYears)
        .copy(
            // Absent from the form's copy until chosen, so one chosen elsewhere
            // while the form was open has to be taken from [stored] by hand.
            crewShowPhone = if (form.crewShowPhone != opened.crewShowPhone) form.crewShowPhone else stored.crewShowPhone,
            crewShowNotes = if (form.crewShowNotes != opened.crewShowNotes) form.crewShowNotes else stored.crewShowNotes,
            crewShowWalkthrough = if (form.crewShowWalkthrough != opened.crewShowWalkthrough) form.crewShowWalkthrough else stored.crewShowWalkthrough,
            clockLocationEnabled = if (form.clockLocationEnabled != opened.clockLocationEnabled) form.clockLocationEnabled else stored.clockLocationEnabled,
            clockLocationRadiusFt = if (form.clockLocationRadiusFt != opened.clockLocationRadiusFt) form.clockLocationRadiusFt else stored.clockLocationRadiusFt,
        )
}

/**
 * Whether the cloud's copy is genuinely newer than this device's.
 *
 * Pulled out of [SettingsSync.pull] so the rule can be tested without a client.
 * An unparseable or missing timestamp reads as 0, i.e. never newer -- a cloud
 * row that cannot say when it changed does not get to overwrite a phone that
 * can. Equal timestamps are not newer either: the same second is the same save.
 */
internal fun cloudIsNewer(cloudUpdatedAt: String?, localUpdatedAtMillis: Long): Boolean =
    (CloudTime.parseMillis(cloudUpdatedAt) ?: 0L) > localUpdatedAtMillis

private fun BusinessProfile.toCloud() = CloudSettings(
    businessName = businessName,
    ownerName = ownerName,
    phone = phone,
    email = email,
    licenseNumber = licenseNumber,
    // Pushed as well as pulled: save_company_settings merges with `||`, so an
    // absent key keeps whatever is stored, and sending this phone's copy keeps
    // the two in step rather than letting a push quietly drop them.
    otAfterHours = overtimeAfterHours,
    otMultiplier = overtimeMultiplier,
    taxRate = defaultTaxRatePercent,
    markup = defaultMarkupPercent,
    laborRate = defaultLaborRatePerFt,
    postSpacing = defaultPostSpacingFt,
    concreteBags = defaultConcreteBagsPerPost,
    panelWidth = defaultPanelWidthFt,
    panelHeight = defaultPanelHeightFt,
    minJobCharge = defaultMinimumJobCharge,
    minLaborCharge = defaultMinimumLaborCharge,
    // Pushed for the same reason as the overtime pair above: sending this
    // phone's copy keeps the two in step. Note the consequence -- the Json
    // here sets encodeDefaults = true, so the first push from an owner phone
    // writes feet_per_day as 125.0 for a company that never chose 125, which
    // is how ot_after_hours came to read 40.0 on a company that never picked
    // 40. 125 is at least a documented benchmark rather than an invented one.
    feetPerDay = feetPerDay,
    toolsList = defaultToolsListCsv,
    orderTemplate = orderEmailTemplate,
    hoaTemplate = hoaEmailTemplate,
    reviewTemplate = reviewRequestTemplate,
    crewShowPhone = crewShowPhone,
    crewShowNotes = crewShowNotes,
    crewShowWalkthrough = crewShowWalkthrough,
    pricesReviewed = pricesReviewed,
    clockLocationEnabled = clockLocationEnabled,
    // Out of range is not sent: r122 would refuse the whole save for it.
    clockLocationRadiusFt = clockLocationRadiusFt?.takeIf {
        it in com.fenceestimator.app.ui.crew.ClockLocation.MIN_RADIUS_FT..com.fenceestimator.app.ui.crew.ClockLocation.MAX_RADIUS_FT
    }
)

/**
 * Keeps this device's personal and credential fields; takes the rest from the
 * cloud -- but only where the cloud actually said something.
 *
 * Every line is `cloud.x ?: x`. There is no literal on the right-hand side of
 * any of them, and there must never be one: the fallback for "the cloud did not
 * say" is this phone's own answer, which somebody at this company typed. A
 * literal here is a price nobody chose, saved as theirs by the next push.
 *
 * Note what has NOT changed: a value the cloud does send still wins outright,
 * including a real zero. `markup: 0` is a company that has decided not to mark
 * up, and it must travel; only absence is refused.
 *
 * The honest cost: for a key no client has ever written, two phones now keep
 * their own answers instead of both being set to the same invented one. They
 * can therefore differ until somebody saves Settings, which pushes every key
 * and closes the gap. That is the better failure -- two phones showing each
 * device's real starting default, which Settings displays and anybody can
 * correct, rather than both quietly agreeing on a markup nobody chose.
 */
internal fun BusinessProfile.mergedWith(cloud: CloudSettings) = copy(
    businessName = cloud.businessName ?: businessName,
    ownerName = cloud.ownerName ?: ownerName,
    phone = cloud.phone ?: phone,
    email = cloud.email ?: email,
    licenseNumber = cloud.licenseNumber ?: licenseNumber,
    // A stored zero or a negative is not an overtime rule -- it would make
    // every hour overtime, or pay a negative premium -- so it reads as absent,
    // the same way DrawingScale treats a non-positive calibration.
    overtimeAfterHours = CrewOvertime.afterHoursOf(cloud.otAfterHours),
    overtimeMultiplier = CrewOvertime.multiplierOf(cloud.otMultiplier),
    defaultTaxRatePercent = cloud.taxRate ?: defaultTaxRatePercent,
    defaultMarkupPercent = cloud.markup ?: defaultMarkupPercent,
    defaultLaborRatePerFt = cloud.laborRate ?: defaultLaborRatePerFt,
    defaultPostSpacingFt = cloud.postSpacing ?: defaultPostSpacingFt,
    defaultConcreteBagsPerPost = cloud.concreteBags ?: defaultConcreteBagsPerPost,
    defaultPanelWidthFt = cloud.panelWidth ?: defaultPanelWidthFt,
    defaultPanelHeightFt = cloud.panelHeight ?: defaultPanelHeightFt,
    defaultMinimumJobCharge = cloud.minJobCharge ?: defaultMinimumJobCharge,
    defaultMinimumLaborCharge = cloud.minLaborCharge ?: defaultMinimumLaborCharge,
    // Plain `?:`, like the four money numbers above and unlike feetPerDay
    // below. A gate rate of 0 is a decision a company is allowed to make --
    // gate cost folded into the per-foot price -- exactly as `markup: 0` is,
    // so a real zero must travel. The right-hand side is this phone's own
    // value and never a literal, the rule this function states about itself.
    //
    // PULLED BUT NOT PUSHED, which makes it the only key here that travels
    // one way, so the asymmetry is written down rather than left to be
    // "tidied up" later. There is no screen on this phone for a COMPANY gate
    // rate -- the box in JobDetailQuoteSections edits ONE job's rate -- so
    // the only value a phone could ever push is its own default. The Json in
    // toCloud sets encodeDefaults = true and save_company_settings merges by
    // presence, so one owner phone pushing before it had ever pulled would
    // replace a $450 company figure with 20.0 for every job created after
    // that. Pushing it has no matching upside, because nothing on the phone
    // can set the company figure in the first place.
    defaultGateRatePerFt = cloud.gateRate ?: defaultGateRatePerFt,
    // `takeIf { it > 0.0 }`, not the plain `?:` the numbers above use. A
    // markup of 0 is a decision and must travel; no company installs zero
    // feet a day. DurationEstimator divides by this through
    // `coerceAtLeast(1.0)`, so a stored 0 would not fail -- it would quietly
    // produce a schedule of one foot per day, which reads like an answer. The
    // same reading afterHoursOf applies to ot_after_hours above. The
    // right-hand side is still the local value, never a literal.
    feetPerDay = cloud.feetPerDay?.takeIf { it > 0.0 } ?: feetPerDay,
    defaultToolsListCsv = cloud.toolsList?.ifBlank { defaultToolsListCsv } ?: defaultToolsListCsv,
    orderEmailTemplate = cloud.orderTemplate?.ifBlank { orderEmailTemplate } ?: orderEmailTemplate,
    hoaEmailTemplate = cloud.hoaTemplate?.ifBlank { hoaEmailTemplate } ?: hoaEmailTemplate,
    reviewRequestTemplate = cloud.reviewTemplate?.ifBlank { reviewRequestTemplate } ?: reviewRequestTemplate,
    crewShowPhone = cloud.crewShowPhone ?: crewShowPhone,
    crewShowNotes = cloud.crewShowNotes ?: crewShowNotes,
    crewShowWalkthrough = cloud.crewShowWalkthrough ?: crewShowWalkthrough,
    clockLocationEnabled = cloud.clockLocationEnabled ?: clockLocationEnabled,
    clockLocationRadiusFt = cloud.clockLocationRadiusFt ?: clockLocationRadiusFt,
    // Absent keeps this phone's copy. Present but not a year count (an emptied
    // box is stored as 0) is the company saying "not set": null, one year.
    warrantyYears = if (cloud.warrantyYears == null) warrantyYears
        else com.fenceestimator.app.data.WarrantyPeriod.yearsOf(cloud.warrantyYears),
    // One-way on purpose: once anyone at the company has reviewed the
    // prices, a phone that has not synced lately must not un-review them.
    // Absence was already harmless here -- `||` with false changes nothing --
    // but it is nullable for the same reason as the rest: so the type says
    // "the cloud may not have answered" rather than leaving a reader to work
    // out that false happens to be safe.
    pricesReviewed = pricesReviewed || (cloud.pricesReviewed ?: false)
)

/**
 * The same merge for a phone that may not see money: every money field is
 * simply absent, so nothing here can write one.
 */
private fun BusinessProfile.mergedWith(crew: CrewSettings) = copy(
    businessName = crew.businessName ?: businessName,
    ownerName = crew.ownerName ?: ownerName,
    phone = crew.phone ?: phone,
    email = crew.email ?: email,
    licenseNumber = crew.licenseNumber ?: licenseNumber,
    overtimeAfterHours = CrewOvertime.afterHoursOf(crew.otAfterHours),
    overtimeMultiplier = CrewOvertime.multiplierOf(crew.otMultiplier),
    defaultPostSpacingFt = crew.postSpacing ?: defaultPostSpacingFt,
    defaultConcreteBagsPerPost = crew.concreteBags ?: defaultConcreteBagsPerPost,
    defaultPanelWidthFt = crew.panelWidth ?: defaultPanelWidthFt,
    defaultPanelHeightFt = crew.panelHeight ?: defaultPanelHeightFt,
    defaultToolsListCsv = crew.toolsList?.ifBlank { defaultToolsListCsv } ?: defaultToolsListCsv,
    orderEmailTemplate = crew.orderTemplate?.ifBlank { orderEmailTemplate } ?: orderEmailTemplate,
    hoaEmailTemplate = crew.hoaTemplate?.ifBlank { hoaEmailTemplate } ?: hoaEmailTemplate,
    reviewRequestTemplate = crew.reviewTemplate?.ifBlank { reviewRequestTemplate } ?: reviewRequestTemplate,
    crewShowPhone = crew.crewShowPhone ?: crewShowPhone,
    crewShowNotes = crew.crewShowNotes ?: crewShowNotes,
    crewShowWalkthrough = crew.crewShowWalkthrough ?: crewShowWalkthrough,
    clockLocationEnabled = crew.clockLocationEnabled ?: clockLocationEnabled,
    clockLocationRadiusFt = crew.clockLocationRadiusFt ?: clockLocationRadiusFt
)
