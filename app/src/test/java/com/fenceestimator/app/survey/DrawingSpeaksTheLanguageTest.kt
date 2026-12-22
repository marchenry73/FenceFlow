package com.fenceestimator.app.survey

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Plan item P3: the survey photo's controls on the drawing screen, its grid
 * buttons and the crew's fence plan read in English on Spanish and French
 * phones.
 *
 * SurveyDrawScreen looks the survey photo's wording up BY NAME (fitText) with an
 * English fallback; none of the 15 names was in any language file, so every
 * phone showed the fallback. The names now live in strings_survey_photo.xml in
 * all three locales. A few spoken labels and the " ft" after the crew plan's
 * figures were plain English literals.
 *
 * Source-read, like SurveySavedTest: the screens need Compose and a device.
 */
class DrawingSpeaksTheLanguageTest {

    private fun file(path: String): File = listOf(File(path), File("app/$path")).first { it.exists() }
    private fun source(path: String) = file("src/main/java/com/fenceestimator/app/$path").readText()
    private val screen = source("ui/survey/SurveyDrawScreen.kt")
    private val crewPlan = source("ui/crew/CrewFencePlanScreen.kt")

    private fun strings(dir: String): Map<String, String> =
        file("src/main/res/$dir").listFiles { f -> f.name.startsWith("strings") && f.name.endsWith(".xml") }!!
            .flatMap { f ->
                Regex("""<string\s+name="([^"]+)"[^>]*>([\s\S]*?)</string>""").findAll(f.readText())
                    .map { it.groupValues[1] to it.groupValues[2] }.toList()
            }.toMap()

    private val locales = listOf("values", "values-es", "values-fr").associateWith { strings(it) }

    private fun fitTextNames(src: String) =
        Regex("""fitText\(\s*"([A-Za-z0-9_]+)"""").findAll(src).map { it.groupValues[1] }.toSet()

    private fun conversions(s: String) = Regex("""%(\d+\$)?[sdf]""").findAll(s).count()

    @Test
    fun `every name the drawing screen looks up is in all three languages, with the same arguments`() {
        val names = fitTextNames(screen)
        assertEquals("the survey photo's 15 controls", 15, names.size)
        for (name in names) {
            val en = locales.getValue("values")[name]
            for ((dir, map) in locales) {
                val text = map[name]
                assertTrue("$name is missing from $dir: that phone reads the English fallback", text != null)
                assertEquals("$name in $dir takes a different number of arguments", conversions(en!!), conversions(text!!))
            }
        }
        // Spanish and French really are translated, not the English copied in.
        val copied = names.filter { n ->
            locales.getValue("values-es")[n] == locales.getValue("values")[n] ||
                locales.getValue("values-fr")[n] == locales.getValue("values")[n]
        }
        assertTrue("left in English: $copied", copied.isEmpty())
    }

    @Test
    fun `the planted fault is caught, a name in no language file`() {
        val planted = screen + "\nval x = fitText(\"survey_not_a_real_name\", \"English only\")"
        val missing = fitTextNames(planted).filter { n -> locales.values.any { n !in it } }
        assertEquals(listOf("survey_not_a_real_name"), missing)
    }

    @Test
    fun `no spoken label in these two screens is an English literal`() {
        val literal = Regex("""contentDescription\s*=\s*"[^"]+"""")
        assertEquals(emptyList<String>(), literal.findAll(screen).map { it.value }.toList())
        assertEquals(emptyList<String>(), literal.findAll(crewPlan).map { it.value }.toList())
        assertTrue(literal.containsMatchIn("""Icon(Icons.Filled.Add, contentDescription = "Bigger grid")"""))
    }

    @Test
    fun `the crew plan's feet are said in the phone's language`() {
        assertTrue("an English ' ft' after a figure", !Regex("""\} ft"""").containsMatchIn(crewPlan))
        assertTrue(crewPlan.contains("R.string.rep_fmt_ft"))
        assertEquals("%1\$s pies", locales.getValue("values-es")["rep_fmt_ft"])
        assertEquals("%1\$s pi", locales.getValue("values-fr")["rep_fmt_ft"])
    }

    @Test
    fun `a refused number's snackbar joins title and reason through a resource (French puts a space before the colon)`() {
        assertTrue(!screen.contains("\"\$calibrationRefusedTitle: \$detail\""))
        assertTrue(screen.contains("R.string.num_refused_line"))
        assertEquals("%1\$s : %2\$s", locales.getValue("values-fr")["num_refused_line"])
    }
}
