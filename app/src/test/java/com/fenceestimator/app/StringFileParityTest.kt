package com.fenceestimator.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * EVERY string file in all three languages, not just strings.xml.
 *
 * StringResourceSanityTest already holds values/strings.xml, values-es/
 * strings.xml and values-fr/strings.xml to identical key sets and identical
 * format arguments. It reads those three files and only those three -- and
 * there are nineteen string files per language, because this app keeps a
 * feature's strings in a file of their own.
 *
 * So the strongest check in the repo covered about a third of the strings,
 * and a key added to values/strings_<feature>.xml and forgotten in the other
 * two languages failed nothing. Android then falls back to the default
 * locale for the missing key, which is the worst shape for this to take: it
 * does not crash and it does not look broken, it just shows one English
 * sentence in the middle of a Spanish screen, and only to people who are not
 * reading it in the language it was written in.
 *
 * In its own class rather than appended to StringResourceSanityTest, for the
 * reason LogoAdjustTest.kt records: a second class in a file named after the
 * first is invisible to every targeted run that filters on the file name.
 */
class StringFileParityTest {

    private fun resDir(): File =
        listOf(File("src/main/res"), File("app/src/main/res")).firstOrNull { it.isDirectory }
            ?: error("could not locate src/main/res from ${File(".").absolutePath}")

    /** Every string file in values/, by name. themes.xml holds no strings. */
    private fun stringFileNames(): List<String> =
        File(resDir(), "values").listFiles()
            .orEmpty()
            .filter { it.name.endsWith(".xml") && it.name != "themes.xml" }
            .map { it.name }
            .sorted()

    private fun keys(file: File): Set<String> =
        Regex("<(?:string|plurals) name=\"([^\"]+)\"")
            .findAll(file.readText())
            .map { it.groupValues[1] }
            .toSet()

    private val positional = Regex("%\\d+\\$[sdf]")

    private fun bodies(file: File): Map<String, String> =
        Regex("<string name=\"([^\"]+)\"[^>]*>([\\s\\S]*?)</string>")
            .findAll(file.readText())
            .associate { it.groupValues[1] to it.groupValues[2] }

    private fun formatArgs(body: String): Set<String> {
        val args = mutableSetOf<String>()
        positional.findAll(body).forEach { args += it.value }
        val rest = body.replace("%%", "").replace(positional, "")
        Regex("%[sdf]").findAll(rest).forEach { args += it.value }
        return args
    }

    @Test
    fun `there is a Spanish and a French copy of every string file`() {
        val missing = stringFileNames().flatMap { name ->
            listOf("values-es", "values-fr").mapNotNull { lang ->
                if (File(resDir(), "$lang/$name").isFile) null else "$lang/$name"
            }
        }
        assertTrue("string files with no translation at all: $missing", missing.isEmpty())
    }

    @Test
    fun `every string file carries the same keys in all three languages`() {
        val offenders = mutableListOf<String>()
        stringFileNames().forEach { name ->
            val english = keys(File(resDir(), "values/$name"))
            listOf("values-es", "values-fr").forEach { lang ->
                val f = File(resDir(), "$lang/$name")
                if (!f.isFile) return@forEach // reported by the test above
                val theirs = keys(f)
                val missing = english - theirs
                val extra = theirs - english
                if (missing.isNotEmpty() || extra.isNotEmpty()) {
                    offenders += "$lang/$name missing=${missing.sorted()} extra=${extra.sorted()}"
                }
            }
        }
        assertEquals(emptyList<String>(), offenders)
    }

    @Test
    fun `every string file takes the same format arguments in all three languages`() {
        // The same failure StringResourceSanityTest guards strings.xml against:
        // a dropped, renumbered or retyped placeholder throws at format time,
        // in one language only, on somebody's phone, as the screen appears.
        val offenders = mutableListOf<String>()
        stringFileNames().forEach { name ->
            val english = bodies(File(resDir(), "values/$name"))
            listOf("values-es", "values-fr").forEach { lang ->
                val f = File(resDir(), "$lang/$name")
                if (!f.isFile) return@forEach
                bodies(f).forEach { (key, body) ->
                    val want = formatArgs(english[key] ?: return@forEach)
                    val got = formatArgs(body)
                    if (want != got) {
                        offenders += "$lang/$name/$key: en ${want.sorted()} vs ${got.sorted()}"
                    }
                }
            }
        }
        assertEquals(emptyList<String>(), offenders)
    }

    @Test
    fun `the parity checks can tell a complete file from an incomplete one -- planted failure`() {
        // Positive control, on text rather than on disk: a check that cannot
        // fail proves nothing, and "all nineteen files agree" is exactly the
        // kind of result that looks the same whether the check works or not.
        val en = """<resources><string name="a">A %1${'$'}s</string><string name="b">B</string></resources>"""
        val es = """<resources><string name="a">A</string></resources>"""
        val enKeys = Regex("<(?:string|plurals) name=\"([^\"]+)\"").findAll(en).map { it.groupValues[1] }.toSet()
        val esKeys = Regex("<(?:string|plurals) name=\"([^\"]+)\"").findAll(es).map { it.groupValues[1] }.toSet()
        assertEquals(setOf("b"), enKeys - esKeys)

        val enBody = Regex("<string name=\"a\"[^>]*>([\\s\\S]*?)</string>").find(en)!!.groupValues[1]
        val esBody = Regex("<string name=\"a\"[^>]*>([\\s\\S]*?)</string>").find(es)!!.groupValues[1]
        assertTrue("a dropped placeholder must be caught", formatArgs(enBody) != formatArgs(esBody))
    }
}
