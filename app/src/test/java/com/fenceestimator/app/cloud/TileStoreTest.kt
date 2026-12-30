package com.fenceestimator.app.cloud

import com.fenceestimator.app.R
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** The satellite picture where there is no signal. Not seen on a phone. */
class TileStoreTest {
    private val root = Files.createTempDirectory("tiles").toFile()
    private val dir = File(root, TileStore.DIR)
    private var clock = 1_000_000L
    private fun store(cap: Long = 1_000_000) = TileStore(dir, cap) { clock }
    private fun tile(size: Int = 10, credit: String = "Esri") = TileStore.Tile(ByteArray(size) { it.toByte() }, credit)

    @After
    fun tidy() {
        root.deleteRecursively()
    }

    @Test
    fun `a tile seen with signal is there after the app was closed, with its credit`() {
        store().put(20, 1, 2, tile(credit = "© Mapbox"), 1000)
        val back = store().get(20, 1, 2)
        assertArrayEquals(tile().bytes, back?.bytes)
        assertEquals("© Mapbox", back?.credit)
        assertNull("another place", store().get(20, 2, 1))
    }

    @Test
    fun `it is gone when its time is up, or when the clock was set back`() {
        val s = store()
        s.put(20, 1, 2, tile(), 1000)
        clock += 999
        assertNotNull(s.get(20, 1, 2))
        clock += 1
        assertNull(s.get(20, 1, 2))
        assertEquals("not left on the phone", 0, dir.listFiles()!!.size)
        s.put(20, 1, 2, tile(), 1000)
        clock -= 1
        assertNull(s.get(20, 1, 2))
    }

    @Test
    fun `an answer that may not be kept is not`() {
        store().put(20, 1, 2, tile(), 0)
        assertFalse(dir.exists())
    }

    @Test
    fun `a damaged file is no tile, and is taken away`() {
        dir.mkdirs()
        File(dir, "20-1-2.tile").writeBytes(byteArrayOf(1, 2, 3))
        assertNull(store().get(20, 1, 2))
        assertEquals(0, dir.listFiles()!!.size)
    }

    @Test
    fun `the first write of the day clears out what is past its time`() {
        store().put(20, 1, 1, tile(), 1000)
        File(dir, "20-9-9.tile.part").writeText("cut off")
        clock += 5000
        store().put(20, 2, 2, tile(), 1000)
        assertEquals(listOf("20-2-2.tile"), dir.listFiles()!!.map { it.name })
    }

    @Test
    fun `it stays under its size, and the oldest go first`() {
        val s = store(cap = 1000)
        for (i in 1..30) {
            s.put(20, i, 0, tile(100), 100_000)
            File(dir, "20-$i-0.tile").setLastModified(1_700_000_000_000 + i * 10_000L)
            assertTrue("after $i", dir.listFiles()!!.sumOf { it.length() } <= 1000)
        }
        assertNotNull(s.get(20, 30, 0))
        assertNull(s.get(20, 1, 0))
    }

    @Test
    fun `the same tile again does not count twice`() {
        val s = store(cap = 1000)
        s.put(20, 7, 7, tile(100), 100_000)
        repeat(30) { s.put(20, 1, 1, tile(100), 100_000) }
        assertNotNull(s.get(20, 7, 7))
    }

    @Test
    fun `how long is the answer's own word`() {
        // quote-map's header, as it is in the repo.
        val sent = Regex("\"Cache-Control\": \"([^\"]+)\"").find(root("supabase/functions/quote-map/index.ts"))!!.groupValues[1]
        assertEquals(86_400_000L, TileStore.freshFor(sent, null))
        assertEquals(86_300_000L, TileStore.freshFor(sent, "100"))
        assertEquals(0L, TileStore.freshFor(sent, "90000"))
        assertEquals(0L, TileStore.freshFor(null, null))
        assertEquals(0L, TileStore.freshFor("public", null))
        assertEquals(0L, TileStore.freshFor("no-store, max-age=60", null))
        assertEquals(0L, TileStore.freshFor("no-cache", null))
        assertEquals(0L, TileStore.freshFor("max-age=-5", null))
        assertEquals("never more than 30 days", 30L * 86_400_000, TileStore.freshFor("max-age=999999999", null))
    }

    @Test
    fun `a credit's sign survives the header`() {
        assertEquals("Imagery © Google", TileStore.creditFrom("Imagery © Google"))
        assertEquals("Imagery © Google", TileStore.creditFrom("Imagery � Google"))
        assertEquals("Imagery © Google", TileStore.creditFrom("Imagery Â© Google"))
        assertEquals("", TileStore.creditFrom(null))
    }

    @Test
    fun `an address that cannot be placed says why, and only a miss blames the address`() {
        assertEquals(R.string.sat_place_not_found, placeRefused(404))
        assertEquals(R.string.sat_place_not_found, placeRefused(400))
        assertEquals(R.string.sat_place_busy, placeRefused(429))
        assertEquals(R.string.sat_place_try_again, placeRefused(500))
        assertEquals(R.string.sat_place_try_again, placeRefused(200))
    }

    @Test
    fun `with no signal the drawing screen still looks on the phone, and never asks the network`() {
        val fetch = source("cloud/Satellite.kt").substringAfter("suspend fun fetchTile(").substringBefore("private suspend fun downloadTile")
        val stop = fetch.indexOf("if (!online")
        assertTrue(fetch.indexOf("cachedTile(") in 0 until stop)
        assertTrue(fetch.indexOf("store(cacheDir).get(") in 0 until stop)
        assertTrue(fetch.indexOf("downloadTile(") > stop)
        val effect = source("ui/survey/SurveyDrawScreen.kt").substringAfter("satelliteOn, satelliteAnchor, canvasSize, online,")
            .substringBefore("Box(")
        assertFalse("|| !online" in effect)
        assertTrue("Satellite.fetchTile(anchor.zoom, tx, ty, context.cacheDir, online)" in effect)
    }

    @Test
    fun `the pictures leave with the company's data`() {
        val wipe = source("cloud/DataOwnership.kt").substringAfter("suspend fun wipeEverything(").substringBefore("private val companyKey")
        assertTrue("Satellite.forget(context.cacheDir)" in wipe)
    }

    @Test
    fun `the new sentences are in all three languages, and none is a copy`() {
        val names = listOf("sat_offline_note", "sat_place_no_address", "sat_place_not_found", "sat_place_busy", "sat_place_try_again", "sat_place_not_ready")
        val texts = listOf("values", "values-es", "values-fr").map { d ->
            val xml = root("app/src/main/res/$d/strings_satellite.xml")
            names.map { n -> Regex("<string name=\"$n\">([^<]+)</string>").find(xml)?.groupValues?.get(1) ?: error("$n missing in $d") }
        }
        for (i in names.indices) assertEquals(names[i], 3, texts.map { it[i] }.toSet().size)
    }

    private fun source(rel: String) = root("app/src/main/java/com/fenceestimator/app/$rel")
    private fun root(rel: String) = listOf(File("../$rel"), File(rel)).first { it.isFile }.readText()
}
