package com.fenceestimator.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * EVERY TEST CLASS MUST BE FINDABLE BY THE NAME OF ITS FILE.
 *
 * Found on 25 Nov 2026, by a canary that did not bite. `LogoCropTest.kt`
 * declared two test classes -- `LogoCropTest`, the crop rectangle, and
 * `LogoAdjustTest`, the colour matrix. So:
 *
 *     ./gradlew :app:testDebugUnitTest --tests "*LogoCropTest*"
 *
 * ran 17 tests, reported BUILD SUCCESSFUL, and silently skipped the other
 * class's 10. A guard I had just deliberately broken came back GREEN, and the
 * reason was not that the guard held: the test had never run. Gradle does not
 * warn, because the filter matched something.
 *
 * The full suite does run every class, so nothing was ever unguarded by this.
 * What it ruins is the targeted run -- which is what anybody uses while
 * actually fixing something, and what every canary in this project is run
 * with. A filter that quietly measures half a file is worse than one that
 * matches nothing, because nothing at least says so.
 *
 * THE RULE: a test class's name must start with its file's name, or the file's
 * name must start with the class's. Two of 170 classes broke it when this was
 * written and both were split into their own files; the convention already
 * held everywhere else, which is why it is worth stating as a rule rather than
 * as a list of exceptions. There is no exemption list here on purpose -- a
 * list drifts behind the thing it describes, and this rule needs none.
 */
class TestClassesAreFindableTest {

    /** Every top-level class declared in a Kotlin source file. */
    private fun classesIn(source: String): List<String> =
        Regex("(?m)^(?:internal\\s+|open\\s+|abstract\\s+|sealed\\s+)*class\\s+([A-Za-z0-9_]+)")
            .findAll(source).map { it.groupValues[1] }.toList()

    private fun findable(fileBase: String, className: String): Boolean =
        className.startsWith(fileBase) || fileBase.startsWith(className)

    private fun testSources(): List<File> {
        // Gradle runs unit tests with the module (app/) as the working
        // directory; from the repo root the same folder is one level up.
        val root = listOf(File("src/test"), File("app/src/test"))
            .firstOrNull { it.isDirectory }
            ?: throw AssertionError("src/test not found from ${File(".").absolutePath}")
        return root.walkTopDown().filter { it.isFile && it.extension == "kt" }.toList()
    }

    @Test
    fun `no test class hides in a file named after another`() {
        val sources = testSources()
        assertTrue(
            "Found no Kotlin files under src/test, so this test is inspecting nothing.",
            sources.size > 100
        )

        val hidden = mutableListOf<String>()
        var classes = 0
        for (file in sources) {
            val text = file.readText()
            if (!text.contains("@Test")) continue
            val base = file.name.removeSuffix(".kt")
            for (name in classesIn(text)) {
                classes++
                if (!findable(base, name)) hidden += "${file.path}: class $name"
            }
        }
        assertTrue(
            "Found no test classes at all, so the class-name pattern has stopped " +
                "matching and this test is vacuous.",
            classes > 100
        )
        assertTrue(
            "${hidden.size} test class(es) cannot be reached by a --tests filter " +
                "naming their file, so a targeted run on that file measures only " +
                "part of it and reports success:\n  " + hidden.joinToString("\n  ") +
                "\n\nMove each into its own file, or rename it to start with the " +
                "file's name. Do not add it to an exception list here.",
            hidden.isEmpty()
        )
    }

    @Test
    fun `CANARY -- the check finds a class hidden in a mismatched file`() {
        // Bait. Without this, "no test class hides" is satisfied by a regex
        // that stopped matching class declarations at all -- which is the
        // whole failure mode this file exists to catch, one level up.
        val bait = """
            package com.fenceestimator.app.example

            class WidgetTest {
                @Test fun a() {}
            }

            internal class SomethingElseEntirelyTest {
                @Test fun b() {}
            }
        """.trimIndent()

        val found = classesIn(bait)
        assertEquals(listOf("WidgetTest", "SomethingElseEntirelyTest"), found)
        assertTrue("the class matching its file name read as hidden", findable("WidgetTest", "WidgetTest"))
        assertTrue(
            "a suffixed class in the same file is reachable by the file's name and must pass",
            findable("WidgetTest", "WidgetTestExtra")
        )
        assertTrue(
            "THE CANARY DID NOT FIRE: a class named nothing like its file read as findable, " +
                "so the test above would pass whatever the suite looked like",
            !findable("WidgetTest", "SomethingElseEntirelyTest")
        )
    }
}
