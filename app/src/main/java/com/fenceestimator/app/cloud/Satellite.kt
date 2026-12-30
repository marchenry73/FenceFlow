package com.fenceestimator.app.cloud

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.annotation.StringRes
import com.fenceestimator.app.BuildConfig
import com.fenceestimator.app.R
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.engine.cio.CIO
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.isSuccess
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.net.URLEncoder

/*
 * The office can trace a fence over satellite imagery on the dashboard
 * (website/dashboard.html); the phone could not. This is the phone's half of
 * that feature: the same Web Mercator arithmetic the dashboard uses (ported
 * byte for byte, see SatelliteMath below), and the plumbing to fetch imagery
 * through the same keyless proxy (supabase/functions/quote-map) the office
 * calls.
 *
 * Kept as its own file rather than folded into an existing one because
 * nothing else in cloud/ talks to quote-map, and because SatelliteMath is
 * pinned by a unit test (SatelliteMathTest) that has to import exactly this
 * object -- mixing it into a file with unrelated responsibilities would make
 * that import mean less.
 */

/**
 * Web Mercator, the projection every slippy map (and the satellite tiles
 * quote-map proxies) is drawn in.
 *
 * Ported byte for byte from `satWorld` / `satUnworld` / `satFeetPerPx` /
 * `satLength` in website/dashboard.html -- same constants, same operation
 * order, same Double precision -- because a scale factor that is quietly
 * wrong here does not look wrong, it looks like a fence, and the only way
 * anyone finds out is when the materials arrive short. tests/satellite-
 * measure.test.mjs pins the JS side; SatelliteMathTest.kt (test/java/.../
 * cloud/SatelliteMathTest.kt) feeds this Kotlin port the same inputs and
 * checks the same numbers, so the two can never quietly drift apart.
 *
 * Every fence the app measures -- from a photo, from the no-photo grid, or
 * now from satellite imagery -- is stored in survey pixels at a fixed pixels-
 * per-foot calibration (SurveyViewModel.PIXELS_PER_FOOT_GRID = 20). This
 * object is only ever used to place satellite imagery correctly inside that
 * same survey-pixel space and to convert a freshly-tapped screen point back
 * into it -- never to re-derive a length directly, so there is exactly one
 * ruler for the app to disagree with itself over.
 */
object SatelliteMath {
    /** A Web Mercator pixel coordinate at a given zoom -- not latitude/longitude. */
    data class WorldPoint(val x: Double, val y: Double)
    data class LatLon(val lat: Double, val lon: Double)

    /** lat/lon -> Web Mercator pixel coordinates at zoom [z]. Mirrors satWorld(). */
    fun world(lat: Double, lon: Double, z: Int): WorldPoint {
        val n = 256.0 * Math.pow(2.0, z.toDouble())
        val x = (lon + 180.0) / 360.0 * n
        val la = lat * Math.PI / 180.0
        val y = (1.0 - Math.log(Math.tan(la) + 1.0 / Math.cos(la)) / Math.PI) / 2.0 * n
        return WorldPoint(x, y)
    }

    /** The inverse of [world]. Mirrors satUnworld(). */
    fun unworld(x: Double, y: Double, z: Int): LatLon {
        val n = 256.0 * Math.pow(2.0, z.toDouble())
        val lon = x / n * 360.0 - 180.0
        val t = Math.PI - 2.0 * Math.PI * y / n
        val lat = 180.0 / Math.PI * Math.atan(0.5 * (Math.exp(t) - Math.exp(-t)))
        return LatLon(lat, lon)
    }

    /**
     * Feet covered by one Web Mercator pixel, at this zoom and this far from
     * the equator. 156543.034 is the metres a pixel spans at the equator at
     * zoom 0. Mirrors satFeetPerPx().
     */
    fun feetPerPx(lat: Double, z: Int): Double =
        156543.03392804097 * Math.cos(lat * Math.PI / 180.0) / Math.pow(2.0, z.toDouble()) * 3.280839895

    /**
     * The length of a traced line, in feet, using the same projection the
     * imagery is drawn in -- so what is measured is what gets saved. Mirrors
     * satLength().
     */
    fun length(pts: List<LatLon>, loop: Boolean, lat: Double, z: Int): Double {
        if (pts.size < 2) return 0.0
        val f = feetPerPx(lat, z)
        val list = if (loop) pts + pts[0] else pts
        var total = 0.0
        for (i in 1 until list.size) {
            val a = world(list[i - 1].lat, list[i - 1].lon, z)
            val b = world(list[i].lat, list[i].lon, z)
            total += Math.hypot(b.x - a.x, b.y - a.y) * f
        }
        return total
    }
}

/**
 * What to say for quote-map's refusal to place an address. Its own sentence
 * is English only; and only a miss (or an address too short to try) is the
 * address's fault. Out here so a test can ask it without Android's LruCache.
 */
@StringRes
internal fun placeRefused(status: Int): Int = when (status) {
    400, 404 -> R.string.sat_place_not_found
    429 -> R.string.sat_place_busy
    else -> R.string.sat_place_try_again
}

/**
 * Fetches the two things quote-map serves -- geocoding and imagery tiles --
 * and keeps the tiles in memory and, for as long as they allow, in a
 * [TileStore]. Both endpoints are keyless and public (see
 * quote-map's own header comment and its `verify_jwt = false` entry in
 * supabase/config.toml), exactly as the dashboard calls them with a bare
 * `fetch`/`<img src>` and no Authorization header, so this does the same.
 */
object Satellite {
    private val json = Json { ignoreUnknownKeys = true }

    /** Tiles this large a fence job could ever plausibly need at once. Well
     *  under the memory a few dozen decoded 256x256 JPEGs actually cost. */
    private const val TILE_CACHE_SIZE = 160

    private val tileCache = object : LruCache<String, Picture>(TILE_CACHE_SIZE) {}

    /**
     * Coalesces concurrent requests for the same tile. A pinch-zoom gesture
     * asks for the same handful of tiles many times a second as the visible
     * range is recomputed frame to frame; without this each of those asks
     * fired its own download of a tile whose first download hadn't even
     * finished yet.
     */
    private val inFlightLock = Mutex()
    private val inFlight = HashMap<String, Deferred<Picture?>>()
    private val fetchScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private fun tileKey(z: Int, x: Int, y: Int) = "$z/$x/$y"

    private val client: HttpClient by lazy {
        HttpClient(CIO) {
            install(HttpTimeout) {
                requestTimeoutMillis = 20_000
                connectTimeoutMillis = 10_000
                socketTimeoutMillis = 20_000
            }
        }
    }

    /** A decoded tile, and who the picture must be credited to. */
    class Picture(val bitmap: Bitmap, val credit: String)

    private var tileStore: TileStore? = null

    @Synchronized
    private fun store(cacheDir: File): TileStore =
        tileStore ?: TileStore(File(cacheDir, TileStore.DIR)).also { tileStore = it }

    /** How many times [forget] has run: a download that began before the last one keeps nothing. */
    private var forgotten = 0

    /** Drops every tile, from memory and from the phone, and stops the downloads that would bring one back. */
    @Synchronized
    fun forget(cacheDir: File) {
        forgotten++
        fetchScope.coroutineContext.cancelChildren()
        tileCache.evictAll()
        store(cacheDir).clear()
    }

    /** A tile already sitting in memory, if any -- never touches the network. */
    fun cachedTile(z: Int, x: Int, y: Int): Picture? = tileCache.get(tileKey(z, x, y))

    /**
     * One 256x256 imagery tile: from memory, then from the phone's own
     * [TileStore], and only then through quote-map's `action=tile`. With no
     * signal it stops before that last step, so a property looked at earlier
     * today still has its picture. Returns null on any failure (no copy, no
     * imagery, decode failure) -- callers fall back to drawing the grid,
     * exactly as the spec for this feature requires.
     */
    suspend fun fetchTile(z: Int, x: Int, y: Int, cacheDir: File, online: Boolean): Picture? {
        cachedTile(z, x, y)?.let { return it }
        val key = tileKey(z, x, y)
        // Into memory before coming back: a finger still moving cancels this
        // call at every step, and the tile would be read and decoded again
        // each time and never drawn until it stopped.
        withContext(Dispatchers.IO) {
            store(cacheDir).get(z, x, y)?.let { decode(it) }?.also { tileCache.put(key, it) }
        }?.let { return it }
        if (!online || !SupabaseModule.isConfigured) return null

        val deferred = inFlightLock.withLock {
            inFlight.getOrPut(key) {
                fetchScope.async { downloadTile(z, x, y, key, cacheDir) }
            }
        }
        return try {
            deferred.await()
        } finally {
            // Also when this caller was cancelled: a lock that had to be
            // waited for would throw at once and leave the entry behind.
            withContext(NonCancellable) {
                inFlightLock.withLock {
                    // Only the entry that is still THIS deferred is ours to
                    // remove -- a slow download that finishes after a newer
                    // request already replaced it must not clear the newer one.
                    if (inFlight[key] === deferred) inFlight.remove(key)
                }
            }
        }
    }

    private fun decode(tile: TileStore.Tile): Picture? =
        BitmapFactory.decodeByteArray(tile.bytes, 0, tile.bytes.size)?.let { Picture(it, tile.credit) }

    private suspend fun downloadTile(z: Int, x: Int, y: Int, key: String, cacheDir: File): Picture? =
        withContext(Dispatchers.IO) {
            try {
                val asked = synchronized(this@Satellite) { forgotten }
                // The key says "this is FenceFlowApp", which is what
                // lets the proxy serve a metered provider rather than falling
                // back to the free chain. Not a secret: it is the same anon
                // key every request from this app already carries.
                val url = "${BuildConfig.SUPABASE_URL}/functions/v1/quote-map" +
                    "?action=tile&z=$z&y=$y&x=$x&apikey=${BuildConfig.SUPABASE_KEY}"
                val response = client.get(url)
                if (!response.status.isSuccess()) return@withContext null
                val tile = TileStore.Tile(
                    response.body(), TileStore.creditFrom(response.headers["X-Imagery-Attribution"])
                )
                val picture = decode(tile) ?: return@withContext null
                val keepMs = TileStore.freshFor(response.headers["Cache-Control"], response.headers["Age"])
                // [forget] may have run while this was on its way; under its
                // own lock, so it cannot run between the look and the write.
                synchronized(this@Satellite) {
                    if (asked != forgotten) return@withContext null
                    tileCache.put(key, picture)
                    store(cacheDir).put(z, x, y, tile, keepMs)
                }
                picture
            } catch (e: Exception) {
                null
            }
        }

    sealed interface GeocodeResult {
        data class Ok(val lat: Double, val lon: Double, val matched: String) : GeocodeResult
        data class Failed(@StringRes val reason: Int) : GeocodeResult
    }

    @Serializable
    private data class GeocodeResponse(
        val lat: Double? = null,
        val lon: Double? = null,
        val matched: String = ""
    )

    /**
     * Places an address, through the same Census-then-Esri fallback chain
     * quote-map's `action=geocode` uses. Called once per job: the result is
     * meant to be stored on the job (Job.siteLat/siteLon) so this is never
     * asked again for a property that hasn't moved.
     */
    suspend fun geocode(address: String): GeocodeResult = withContext(Dispatchers.IO) {
        if (!SupabaseModule.isConfigured) {
            return@withContext GeocodeResult.Failed(R.string.sat_place_try_again)
        }
        val trimmed = address.trim()
        if (trimmed.isEmpty()) return@withContext GeocodeResult.Failed(R.string.sat_place_no_address)
        if (trimmed.length < 8) return@withContext GeocodeResult.Failed(R.string.sat_place_not_found)
        try {
            val url = "${BuildConfig.SUPABASE_URL}/functions/v1/quote-map?action=geocode&address=" +
                URLEncoder.encode(trimmed, "UTF-8")
            val response = client.get(url)
            val text = response.bodyAsText()
            val parsed = runCatching { json.decodeFromString(GeocodeResponse.serializer(), text) }.getOrNull()
            if (parsed?.lat != null && parsed.lon != null) GeocodeResult.Ok(parsed.lat, parsed.lon, parsed.matched)
            else GeocodeResult.Failed(placeRefused(response.status.value))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            GeocodeResult.Failed(R.string.sat_place_try_again)
        }
    }
}
