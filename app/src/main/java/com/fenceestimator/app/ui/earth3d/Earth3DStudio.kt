package com.fenceestimator.app.ui.earth3d

import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.SiteMarker
import com.fenceestimator.app.data.SiteMarkerKind
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.net.URI
import java.net.URLEncoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

/**
 * THE PHONE'S 3D EARTH VIEW IS THE WEBSITE'S STUDIO, NOT A SECOND ONE.
 *
 * `website/fence3d.html` already draws a fence on Google's photorealistic 3D
 * tiles, measures it, and is pinned by tests a256 and a261. The phone opens
 * that same page in a WebView, so there is one drawing tool, one measuring
 * rule and one place the Maps key lives (the site's config.js). The page's
 * origin is fenceflowapp.com, so the website's referrer-restricted key works
 * here unchanged and the app never carries a key at all.
 *
 * Everything in this file is plain Kotlin with no Android types, so the unit
 * tests run it directly: which URL is opened, which pages may stay inside the
 * WebView (and so reach the JavaScript bridge), and what a "Save to Job"
 * message from the page is allowed to say.
 */
object Earth3DStudio {

    const val HOST = "fenceflowapp.com"
    private val HOSTS = setOf(HOST, "www.$HOST")

    /** Same cap the page applies to `?address=`. */
    const val MAX_ADDRESS_CHARS = 200

    /**
     * Bigger than any honest drawing. The page sends a few hundred bytes per
     * corner; a bridge message beyond this is not a fence and is not parsed.
     */
    const val MAX_PAYLOAD_CHARS = 64 * 1024

    /** Longer than any residential or farm fence anyone will draw by hand. */
    private const val MAX_LINEAR_FEET = 100_000.0

    const val SCHEMA = "fenceflow.3d.layout/1"

    /**
     * The coordinate rule the studio itself applies (fence3d.html `coord`):
     * finite, not 0 (0 is "never placed"), inside the globe. Applied here
     * too so the URL never carries a value the page would throw away, and a
     * job geocoded to (0, 0) by a failed lookup does not open over the ocean.
     */
    fun usableCoordinate(value: Double?, limit: Double): Double? =
        value?.takeIf { it.isFinite() && it != 0.0 && kotlin.math.abs(it) <= limit }

    /**
     * The studio URL for a job. Dev builds open the /dev/ copy.
     *
     * TWO THINGS ABOUT /dev/ THAT ARE NOT WHAT THEY SOUND LIKE. What stood
     * here claimed the dev copy had a database of its own and was handed the
     * Maps key by the site build, with a256 cited as the proof. All three
     * parts of that were wrong. These were read back out of
     * scripts/build-dev-site.mjs on 10 Dec 2026:
     *
     *  - /dev/ IS THE LIVE DATABASE. Its config.js is generated from the live
     *    SUPABASE_URL and key, because there is one project. What keeps it
     *    honest is REQUIRE_SANDBOX, which the office honours by refusing to
     *    open for any company that is not a sandbox.
     *
     *  - /dev/ CARRIES NO MAPS_KEY. That file is written from scratch holding
     *    ENV, SUPABASE_URL, SUPABASE_KEY and REQUIRE_SANDBOX, and silently
     *    drops every other key the live config has. GOOGLE_SIGNIN is lost the
     *    same way. a256 says nothing about any of this -- it checks that the
     *    page has an `if (!MAPS_KEY)` guard and hard-codes no key.
     *
     * So a dev build opens the studio with no key and gets
     * onSetupNeeded("no-key") while the live site works. That is a confusing
     * thing to debug, and the comment that sent you looking at the live
     * config was worse than no comment at all.
     *
     * It is left standing rather than plumbed through, because serving a paid
     * per-load key from a second path is a billing decision and not ours to
     * take. a323 pins which keys the dev build actually writes, so this
     * cannot quietly become wrong again in either direction.
     *
     * lat and lng travel only as a pair: one without the other is not a
     * place, and the page would ignore it anyway.
     */
    fun url(isDev: Boolean, lat: Double?, lon: Double?, address: String): String {
        val base = "https://$HOST" + (if (isDev) "/dev" else "") + "/fence3d.html"
        val params = mutableListOf<String>()
        val la = usableCoordinate(lat, 90.0)
        val lo = usableCoordinate(lon, 180.0)
        if (la != null && lo != null) {
            params += "lat=$la"
            params += "lng=$lo"
        }
        val addr = address.trim().take(MAX_ADDRESS_CHARS)
        if (addr.isNotEmpty()) params += "address=" + URLEncoder.encode(addr, "UTF-8")
        return if (params.isEmpty()) base else base + "?" + params.joinToString("&")
    }

    /**
     * May this URL load inside the WebView? Only our own site over https.
     *
     * This is what keeps the JavaScript bridge to ourselves: a link on the
     * page to anywhere else (Google's terms, a help page) opens in the
     * browser instead, so a foreign page is never the one holding
     * `window.AndroidFence3D`.
     */
    fun isStudioUrl(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val uri = runCatching { URI(url) }.getOrNull() ?: return false
        val host = uri.host?.lowercase() ?: return false
        return uri.scheme.equals("https", ignoreCase = true) &&
            host in HOSTS &&
            (uri.port == -1 || uri.port == 443) &&
            uri.rawUserInfo == null
    }

    /** What the studio measured, as the job screen can show it. */
    data class Measured(val linearFeet: Double, val points: Int, val gates: Int) {
        /** "128.5", "40" -- the page rounds to a tenth already. */
        val feetText: String
            get() = if (linearFeet % 1.0 == 0.0) linearFeet.toLong().toString()
            else String.format(java.util.Locale.US, "%.1f", linearFeet)
    }

    /**
     * The job's own fence for the page to stand in the yard, or null when
     * nothing is drawn. Handed over the bridge, never in the URL. Drawing
     * pixels, as saved; the page places them the way the quote page does. Two
     * or more house markers say nothing about which one is the house.
     */
    fun fenceJson(job: Job?, runs: List<FenceRun>, markers: List<SiteMarker>): String? {
        val drawn = runs.filter { it.pointsEncoded.isNotBlank() }
        if (job == null || drawn.isEmpty()) return null
        val house = markers.filter { it.kind == SiteMarkerKind.HOUSE }.singleOrNull()
        return buildJsonObject {
            put("pxPerFoot", job.calibrationPixelsPerFoot ?: 20f)
            if (house != null) put("house", buildJsonObject { put("x", house.x); put("y", house.y) })
            put("runs", buildJsonArray {
                drawn.forEach { r ->
                    add(buildJsonObject {
                        put("points", r.pointsEncoded)
                        put("closed", r.closedLoop)
                        put("teardown", r.isTeardown)
                        put("type", r.fenceType.name)
                        put("heightFt", if (r.fenceType == FenceType.CHAIN_LINK) r.fabricHeightFt else r.panelHeightFt)
                    })
                }
            })
        }.toString()
    }

    private val json = Json { ignoreUnknownKeys = true; isLenient = false }

    /**
     * Reads the page's `onSaveFenceLayout(json)` message, or null if it is not
     * one. The same checks the office's message listener makes: our schema, a
     * finite non-negative footage, and point/gate lists. Anything else -- too
     * big, malformed, a different schema -- is ignored, not half-read.
     *
     * NOTHING IS WRITTEN FROM THIS. Putting a drawing into a job withdraws an
     * approved customer's approval (`reapproval_on_drawing_change`), so the
     * phone, like the office, only shows the measurement. Whether it should
     * create a run is the owner's call, logged in NIGHT_SHIFT.md.
     */
    fun parseSaved(raw: String?): Measured? {
        if (raw == null || raw.length > MAX_PAYLOAD_CHARS) return null
        val obj = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonObject ?: return null
        if ((obj["schema"] as? JsonPrimitive)?.takeIf { it.isString }?.content != SCHEMA) return null
        val lfPrim = obj["linearFeet"] as? JsonPrimitive ?: return null
        if (lfPrim.isString) return null
        val lf = lfPrim.doubleOrNull ?: return null
        if (!lf.isFinite() || lf < 0.0 || lf > MAX_LINEAR_FEET) return null
        val points = obj["points"] as? JsonArray ?: return null
        val gates = (obj["gates"] as? JsonArray)?.size ?: 0
        return Measured(lf, points.size, gates)
    }
}
