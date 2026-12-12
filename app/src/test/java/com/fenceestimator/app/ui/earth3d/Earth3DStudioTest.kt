package com.fenceestimator.app.ui.earth3d

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The phone's 3D Earth view: which URL it opens, which pages may stay inside
 * the WebView (and so hold the JavaScript bridge), what a Save to Job message
 * may say, and that the screen is wired to the job sheet and to the page.
 *
 * No test here loads a page or calls Google. The WebView itself cannot run in
 * a JVM unit test; its wiring is checked as source text with comments
 * stripped, the way CurveHintIsWiredTest does it.
 */
class Earth3DStudioTest {

    // ---------------------------------------------------------------- URL

    @Test
    fun `a placed job opens the live studio on its property with the address`() {
        val url = Earth3DStudio.url(false, 27.9506, -82.4572, "  12 Oak St, Tampa FL  ")
        assertEquals(
            "https://fenceflowapp.com/fence3d.html?lat=27.9506&lng=-82.4572&address=12+Oak+St%2C+Tampa+FL",
            url
        )
    }

    @Test
    fun `a dev build opens the dev copy`() {
        assertTrue(Earth3DStudio.url(true, null, null, "").startsWith("https://fenceflowapp.com/dev/fence3d.html"))
    }

    @Test
    fun `coordinates the page would refuse are not sent, and travel only as a pair`() {
        val bad = listOf(0.0, Double.NaN, Double.POSITIVE_INFINITY, 91.0, -90.5)
        for (lat in bad) {
            val url = Earth3DStudio.url(false, lat, -82.0, "")
            assertFalse("lat $lat must not be sent: $url", url.contains("lat="))
            assertFalse("lng without lat is not a place: $url", url.contains("lng="))
        }
        assertFalse(Earth3DStudio.url(false, 27.0, 181.0, "").contains("lat="))
        assertFalse(Earth3DStudio.url(false, 27.0, null, "").contains("lat="))
        assertEquals("https://fenceflowapp.com/fence3d.html", Earth3DStudio.url(false, null, null, "   "))
        // The edges themselves are real places.
        assertTrue(Earth3DStudio.url(false, -90.0, 180.0, "").contains("lat=-90.0&lng=180.0"))
    }

    @Test
    fun `the address is capped and cannot break out of its parameter`() {
        val url = Earth3DStudio.url(false, null, null, "a&lat=1#x".padEnd(500, 'z'))
        val query = url.substringAfter("?")
        assertEquals("one parameter only", 1, query.split("&").size)
        assertFalse(url.contains("#"))
        val decoded = java.net.URLDecoder.decode(query.substringAfter("address="), "UTF-8")
        assertEquals(Earth3DStudio.MAX_ADDRESS_CHARS, decoded.length)
    }

    // ------------------------------------------------------- who stays in

    @Test
    fun `only our own https pages stay inside the WebView`() {
        val ours = listOf(
            "https://fenceflowapp.com/fence3d.html?lat=1",
            "https://www.fenceflowapp.com/dev/fence3d.html",
            "HTTPS://FenceFlowApp.com/",
            "https://fenceflowapp.com:443/x"
        )
        val theirs = listOf(
            null, "", "not a url",
            "http://fenceflowapp.com/fence3d.html",
            "https://fenceflowapp.com.evil.example/fence3d.html",
            "https://evilfenceflowapp.com/",
            "https://fenceflowapp.com@evil.example/",
            "https://user@fenceflowapp.com/",
            "https://fenceflowapp.com:8443/",
            "https://www.google.com/intl/en/help/terms_maps/",
            "javascript:alert(1)",
            "file:///sdcard/fence3d.html",
            "intent://fenceflowapp.com#Intent;end"
        )
        for (u in ours) assertTrue("should stay: $u", Earth3DStudio.isStudioUrl(u))
        for (u in theirs) assertFalse("should leave: $u", Earth3DStudio.isStudioUrl(u))
    }

    // ------------------------------------------------------ Save to Job

    private fun payload(lf: String = "128.5", points: Int = 4, gates: Int = 1, schema: String = Earth3DStudio.SCHEMA) =
        """{"schema":"$schema","address":"12 Oak","fenceType":"VINYL","heightFt":6,"linearFeet":$lf,""" +
            """"closedLoop":false,"origin":null,"points":[${List(points) { """{"lat":1,"lng":2,"xM":0,"yM":0}""" }.joinToString(",")}],""" +
            """"gates":[${List(gates) { """{"lat":1,"lng":2,"bearing":0,"widthFt":4,"segIndex":0}""" }.joinToString(",")}]}"""

    @Test
    fun `the studio's own payload is read`() {
        val m = Earth3DStudio.parseSaved(payload())
        assertEquals(Earth3DStudio.Measured(128.5, 4, 1), m)
        assertEquals("128.5", m!!.feetText)
        assertEquals("40", Earth3DStudio.parseSaved(payload(lf = "40"))!!.feetText)
        assertEquals(0, Earth3DStudio.parseSaved(payload().replace(""","gates":[{"lat":1,"lng":2,"bearing":0,"widthFt":4,"segIndex":0}]""", ""))!!.gates)
    }

    @Test
    fun `anything that is not the studio's payload is ignored, not half-read`() {
        val junk = listOf(
            null, "", "null", "[]", "{", "\"text\"",
            payload(schema = "fenceflow.3d.layout/2"),
            payload(lf = "-1"),
            payload(lf = "1e9"),
            payload(lf = "\"128\""),
            payload(lf = "null"),
            payload().replace(""""points":[""", """"pts":["""),
            payload().replace(""""schema":"fenceflow.3d.layout/1",""", ""),
            payload().padEnd(Earth3DStudio.MAX_PAYLOAD_CHARS + 1, ' ')
        )
        for (j in junk) assertNull("should be ignored: ${j?.take(80)}", Earth3DStudio.parseSaved(j))
    }

    @Test
    fun `the job's fence goes to the page as it was drawn, and an ambiguous house is left out`() {
        val job = com.fenceestimator.app.data.Job(id = 1, calibrationPixelsPerFoot = 12f)
        val run = com.fenceestimator.app.data.FenceRun(jobId = 1, pointsEncoded = "0:0,120:0", panelHeightFt = 6f,
            fenceType = com.fenceestimator.app.data.FenceType.WOOD)
        val empty = run.copy(pointsEncoded = "")
        val house = com.fenceestimator.app.data.SiteMarker(jobId = 1, kind = com.fenceestimator.app.data.SiteMarkerKind.HOUSE, x = 3f, y = 4f)
        assertEquals(null, Earth3DStudio.fenceJson(job, listOf(empty), emptyList()))
        val one = Earth3DStudio.fenceJson(job, listOf(run, empty), listOf(house))!!
        assertTrue(one, one.contains("\"pxPerFoot\":12.0") && one.contains("\"points\":\"0:0,120:0\"") && one.contains("\"type\":\"WOOD\""))
        assertTrue(one, one.contains("\"house\":{\"x\":3.0,\"y\":4.0}"))
        assertFalse(Earth3DStudio.fenceJson(job, listOf(run), listOf(house, house.copy(x = 9f)))!!.contains("house"))
    }

    // ------------------------------------------------------------ wiring

    private fun code(rel: String): String = stripComments(read(srcBase(), rel))

    @Test
    fun `the comment stripper really strips`() {
        assertEquals("a  b\nc", stripComments("a /* setInitialScale */ b\nc // useWideViewPort = true"))
    }

    @Test
    fun `the job sheet opens the 3D screen and the route is registered`() {
        val nav = code("ui/nav/NavGraph.kt")
        assertTrue(nav.contains("const val EARTH_3D = \"job/{jobId}/3d\""))
        assertTrue(nav.contains("fun earth3d(jobId: Long) = \"job/\$jobId/3d\""))
        val main = code("MainActivity.kt")
        assertTrue("route registered", main.contains("Routes.EARTH_3D,"))
        assertTrue("screen hosted", main.contains("earth3d.Earth3DScreen("))
        assertTrue("job sheet callback wired", main.contains("onOpen3D = { id -> navController.navigate(Routes.earth3d(id)) }"))
        val sheet = code("ui/jobs/JobDetailScreen.kt")
        assertTrue("button calls it", sheet.contains("onClick = { onOpen3D(jobId) }"))
        assertTrue("button is labelled", sheet.contains("R.string.earth3d_open"))
    }

    @Test
    fun `the screen keeps full resolution, guards the bridge, and never writes the job`() {
        val screen = code("ui/earth3d/Earth3DScreen.kt")
        assertFalse("no zoom-out: the map must render at the full pixel ratio", screen.contains("setInitialScale"))
        assertTrue(screen.contains("useWideViewPort = false"))
        assertTrue(screen.contains("loadWithOverviewMode = false"))
        assertTrue("WebView creation can throw on a phone mid-update", screen.contains("runCatching { WebView(ctx) }"))
        assertTrue("foreign pages leave the WebView", screen.contains("Earth3DStudio.isStudioUrl(target)"))
        assertTrue("saved layouts go through the parser", screen.contains("Earth3DStudio.parseSaved(json)"))
        assertTrue("immersive full screen", screen.contains("hide(WindowInsetsCompat.Type.systemBars())"))
        assertTrue("bars come back when the screen leaves", screen.contains("onDispose { controller?.show(WindowInsetsCompat.Type.systemBars()) }"))
        assertTrue("WebView is destroyed with the screen", screen.contains("wv.destroy()"))
        assertTrue("or the page has no height and the screen is blank", screen.contains("ViewGroup.LayoutParams.MATCH_PARENT"))
        // Reads only: nothing here may write.
        val repoCalls = Regex("""repository\.(\w+)\(""").findAll(screen).map { it.groupValues[1] }.toSet()
        assertEquals(setOf("getJob", "getFenceRuns", "getSiteMarkers"), repoCalls)
        assertFalse(screen.contains("postgrest"))
    }

    @Test
    fun `the bridge's names match what the page calls`() {
        val screen = code("ui/earth3d/Earth3DScreen.kt")
        val page = read(webBase(), "fence3d.html")
        assertTrue(screen.contains("private const val BRIDGE_NAME = \"AndroidFence3D\""))
        assertTrue(screen.contains("fun onSaveFenceLayout(json: String?)"))
        assertTrue(screen.contains("fun onSetupNeeded(reason: String?)"))
        assertTrue(screen.contains("\"no-key\" -> StudioState.NOT_CONFIGURED"))
        assertTrue("the monthly 3D stop is not shown as a connection problem",
            screen.contains("\"limit\" -> StudioState.PAUSED"))
        assertTrue(page.contains("window.AndroidFence3D.onSetupNeeded(why === 'cap' ? 'limit' : 'failed')"))
        assertTrue(page.contains("window.AndroidFence3D.onSaveFenceLayout(JSON.stringify(payload))"))
        assertTrue(page.contains("window.AndroidFence3D.onSetupNeeded(code || 'failed')"))
        assertTrue("the no-key path names itself", page.contains("so the 3D map has not been loaded.', 'no-key');"))
        assertTrue("the page sends the schema the app reads", page.contains("schema: '${Earth3DStudio.SCHEMA}'"))
        assertTrue("the page's own Full Screen stays out of the app",
            page.contains("document.documentElement.requestFullscreen && !window.AndroidFence3D)"))
    }

    @Test
    fun `every language has the 3D strings`() {
        val en = read(resBase(), "values/strings.xml")
        val keys = Regex("""name="(earth3d_\w+)"""").findAll(en).map { it.groupValues[1] }.toList()
        assertTrue(keys.size >= 10)
        for (dir in listOf("values-es", "values-fr")) {
            val xml = read(resBase(), "$dir/strings.xml")
            for (k in keys) assertTrue("$dir is missing $k", xml.contains("name=\"$k\""))
        }
        val screen = code("ui/earth3d/Earth3DScreen.kt") + code("ui/jobs/JobDetailScreen.kt")
        for (k in keys) assertTrue("$k is written but never shown", screen.contains("R.string.$k"))
    }

    private fun firstDir(vararg paths: String): File =
        paths.map(::File).firstOrNull { it.isDirectory } ?: error("could not locate ${paths.toList()} from ${File(".").absolutePath}")

    private fun srcBase() = firstDir("src/main/java/com/fenceestimator/app", "app/src/main/java/com/fenceestimator/app")
    private fun resBase() = firstDir("src/main/res", "app/src/main/res")
    private fun webBase() = firstDir("../website", "website")

    private fun read(base: File, rel: String): String {
        val f = File(base, rel)
        check(f.isFile) { "no such file: ${f.absolutePath}" }
        return f.readText().replace("\r\n", "\n")
    }

    /** Block and line comments out, so a sentence in a comment can never pass a check. */
    private fun stripComments(s: String): String =
        s.replace(Regex("""/\*[\s\S]*?\*/"""), "").replace(Regex("""(?m)//.*$"""), "").trimEnd()
}
