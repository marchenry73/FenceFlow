package com.fenceestimator.app.ui.survey

import androidx.compose.ui.graphics.Color
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * THE DRAWING SCREEN IS USED IN A GLOVE, IN SUNLIGHT, STANDING UP.
 *
 * Phase 6 item 2: 52dp hit targets and a high-contrast dark scrim. Two
 * numbers decide whether that worked, and both can be wrong in two
 * directions, so both are bounded from both sides here.
 *
 *   THE TARGET. Material's floor is 48dp; a gloved fingertip wants more.
 *   The floating controls were 48dp (icon buttons), 40dp (the mode
 *   switcher's segments) and 32dp (the snap chip). They all route through
 *   [FieldChrome.target] now. The cost is canvas: this screen floats its
 *   chrome OVER the drawing, so every dp a control grows is a dp of fence
 *   somebody cannot see. Where growing a control would have taken canvas,
 *   the gap beside it was tightened to pay for it; see the call sites.
 *
 *   THE SCRIM. Text over a drawing cannot use colorScheme roles, for the
 *   same reason Color.kt's own OnSteel inks exist: the thing behind it is a
 *   satellite photograph or a grid, not a themed surface, and light
 *   onSurface over a bright roof is unreadable in shade, never mind in
 *   sun. So the scrim is a fixed dark panel in both themes, and the ink on
 *   it is the ink that band already proved.
 *
 *   A scrim has an opposite failure: paint it solid and it is no longer a
 *   scrim, it is a lid over the drawing somebody is reading. The alpha is
 *   therefore bounded ABOVE as well, and the "still shows through" check
 *   states that in the only way that cannot be fudged -- what is behind it
 *   must still change what is on screen.
 *
 * WHAT WAS WATCHED FAILING, by editing the shipped values and re-running:
 *
 *   - SCRIM_ALPHA 0.78f -> 0.25f
 *       -> "the scrim's ink reads over anything behind it" red, naming the
 *          white background and a ratio of about 1.7:1
 *   - SCRIM_ALPHA 0.78f -> 1.0f
 *       -> "the drawing still shows through the scrim" red
 *   - FieldChrome.target 52.dp -> 44.dp
 *       -> "the gloved target clears Material's floor" red
 *   - Modifier.size(FieldChrome.target) deleted from ToolIconButton
 *       -> "every floating icon button is a gloved target" red, naming
 *          ToolIconButton
 *
 * All four were restored and the suite re-run.
 */
class FieldChromeTest {

    // --------------------------------------------------------------- contrast

    /** WCAG relative luminance of an opaque colour. */
    private fun luminance(c: Color): Double {
        fun channel(v: Float): Double {
            val x = v.toDouble()
            return if (x <= 0.03928) x / 12.92 else Math.pow((x + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel(c.red) + 0.7152 * channel(c.green) + 0.0722 * channel(c.blue)
    }

    /** WCAG contrast ratio between two opaque colours. */
    private fun contrast(a: Color, b: Color): Double {
        val la = luminance(a)
        val lb = luminance(b)
        val hi = maxOf(la, lb)
        val lo = minOf(la, lb)
        return (hi + 0.05) / (lo + 0.05)
    }

    /**
     * [fg] painted over [bg], source-over in sRGB -- the arithmetic a
     * translucent background colour actually gets on screen.
     */
    private fun over(fg: Color, bg: Color): Color = Color(
        red = fg.red * fg.alpha + bg.red * (1f - fg.alpha),
        green = fg.green * fg.alpha + bg.green * (1f - fg.alpha),
        blue = fg.blue * fg.alpha + bg.blue * (1f - fg.alpha),
        alpha = 1f,
    )

    /**
     * What can be behind the scrim. A survey photo in sun is mostly bright
     * (concrete, a pale roof, dry grass); at dusk it is nearly black. Both
     * ends, and the brand orange because a drawn fence line is painted in it.
     */
    private val behind = listOf(
        "white" to Color.White,
        "black" to Color.Black,
        "mid grey" to Color(0xFF808080),
        "bright sand" to Color(0xFFE8DCC0),
        "fence-line orange" to Color(0xFFFF5A1F),
    )

    @Test
    fun `the gloved target clears Material's floor`() {
        assertTrue(
            "Material's minimum touch target is 48dp and a gloved fingertip wants " +
                "more; FieldChrome.target is ${FieldChrome.target}",
            FieldChrome.target.value >= 52f
        )
        // Bounded above too: a 72dp button on a drawing surface is a button
        // standing where the fence goes.
        assertTrue(
            "a target this large is eating the canvas: ${FieldChrome.target}",
            FieldChrome.target.value <= 64f
        )
    }

    @Test
    fun `the scrim's ink reads over anything behind it`() {
        val inks = listOf(
            "ink" to FieldChrome.ink,
            "ok ink" to FieldChrome.okInk,
            "warning ink" to FieldChrome.warnInk,
        )
        val failures = mutableListOf<String>()
        for ((bgName, bg) in behind) {
            val panel = over(FieldChrome.scrim, bg)
            for ((inkName, ink) in inks) {
                val ratio = contrast(ink, panel)
                if (ratio < 4.5) failures += "$inkName on the scrim over $bgName: %.2f:1".format(ratio)
            }
        }
        assertEquals(
            "text on the scrim must clear 4.5:1 whatever the drawing behind it is",
            emptyList<String>(),
            failures
        )
    }

    @Test
    fun `the drawing still shows through the scrim`() {
        // The point of a scrim rather than a panel: the fence underneath is
        // still there. Stated as "what is behind it changes what is on
        // screen", which an opaque fill cannot satisfy however it is written.
        val overWhite = over(FieldChrome.scrim, Color.White)
        val overBlack = over(FieldChrome.scrim, Color.Black)
        assertTrue(
            "the scrim is opaque, so it is a lid over the drawing and not a scrim",
            luminance(overWhite) - luminance(overBlack) > 0.01
        )
        assertTrue("scrim alpha ${FieldChrome.SCRIM_ALPHA} hides the drawing", FieldChrome.SCRIM_ALPHA <= 0.85f)
        assertTrue("scrim alpha ${FieldChrome.SCRIM_ALPHA} is too thin to carry text", FieldChrome.SCRIM_ALPHA >= 0.6f)
    }

    @Test
    fun `POSITIVE CONTROL -- the contrast maths can fail`() {
        // A check that cannot go red occupies the place where a real one
        // would. These are the two mutations described in the header, run on
        // values rather than on the file.
        val tooThin = FieldChrome.scrim.copy(alpha = 0.25f)
        assertTrue(
            "a thin scrim over a bright photo must be reported as unreadable",
            contrast(FieldChrome.ink, over(tooThin, Color.White)) < 4.5
        )
        val solid = FieldChrome.scrim.copy(alpha = 1f)
        assertEquals(
            "an opaque fill must register as hiding what is behind it",
            luminance(over(solid, Color.White)),
            luminance(over(solid, Color.Black)),
            1e-12
        )
        // And the maths agrees with the two anchors anybody can check by hand.
        assertEquals(21.0, contrast(Color.White, Color.Black), 0.05)
        assertEquals(1.0, contrast(Color.White, Color.White), 1e-9)
    }

    // ----------------------------------------------------------- the wiring

    private fun screenSource(): String {
        val rel = "src/main/java/com/fenceestimator/app/ui/survey/SurveyDrawScreen.kt"
        val f = listOf(File(rel), File("app/$rel")).firstOrNull { it.isFile }
            ?: error("could not locate SurveyDrawScreen.kt from ${File(".").absolutePath}")
        return f.readText().replace("\r\n", "\n")
    }

    /** Comments and string literals blanked, so prose cannot satisfy a match. */
    private fun code(src: String): String = src
        .replace(Regex("\"\"\"[\\s\\S]*?\"\"\""), "\"\"")
        .replace(Regex("\"(?:\\\\.|[^\"\\\\\n])*\""), "\"\"")
        .replace(Regex("/\\*[\\s\\S]*?\\*/"), " ")
        .replace(Regex("(?m)(^|[^:])//[^\n]*"), "$1 ")

    /**
     * The body of a top-level `fun NAME(`, braces matched.
     *
     * Regions, not the whole file: a file this long will contain the needle
     * somewhere, and a check that only asks "is it in here" passes for the
     * wrong reason.
     */
    private fun functionBody(src: String, name: String): String {
        val at = src.indexOf("fun $name(")
        assertTrue("$name is gone -- move this guard with it", at >= 0)
        // SKIP THE PARAMETER LIST FIRST. NudgePad declares
        // `onSquareCorner: () -> Unit = {}`, so the first brace after the
        // function's name is a DEFAULT ARGUMENT, not the body -- and a
        // version of this that matched from there returned five characters
        // and reported the pad as ungrown. The same trap a243 records about
        // a Row's modifier living in its arguments.
        var p = src.indexOf('(', at)
        var parens = 0
        while (p < src.length) {
            if (src[p] == '(') parens++
            if (src[p] == ')') {
                parens--
                if (parens == 0) break
            }
            p++
        }
        val open = src.indexOf('{', p)
        var depth = 0
        for (i in open until src.length) {
            when (src[i]) {
                '{' -> depth++
                '}' -> {
                    depth--
                    if (depth == 0) return src.substring(at, i + 1)
                }
            }
        }
        error("unbalanced braces in $name")
    }

    @Test
    fun `every floating icon button is a gloved target`() {
        val src = code(screenSource())
        val offenders = listOf("ToolIconButton", "ZoomButton", "FieldIconButton")
            .filterNot { functionBody(src, it).contains("FieldChrome.target") }
        assertEquals(
            "these floating controls over the canvas do not take their size from " +
                "FieldChrome.target, so they are whatever Material's default is",
            emptyList<String>(),
            offenders
        )
    }

    @Test
    fun `the controls that were under 48dp are grown explicitly`() {
        val src = code(screenSource())
        // The mode switcher's segments (40dp) and the snap chip (32dp) were
        // the two controls below even Material's floor, and both are hit
        // targets a gloved hand aims at mid-drawing.
        assertTrue(
            "the mode switcher's segments are back to Material's 40dp",
            functionBody(src, "ModeToolGroup").contains("FieldChrome.target")
        )
        assertTrue(
            "the snap chip is back to Material's 32dp",
            functionBody(src, "SnapStrip").contains("FieldChrome.target")
        )
        assertTrue(
            "the nudge pad's arrows are not gloved targets",
            functionBody(src, "NudgePad").contains("FieldIconButton")
        )
    }

    /**
     * Glove mode (plan item 8): the controls that still float over the canvas
     * at Material's 32-40dp. Counted, not just found, so one grown control
     * cannot stand in for its neighbours.
     */
    @Test
    fun `the panel, the corner buttons and the fit bar are gloved targets too`() {
        val src = code(screenSource())
        fun count(body: String) = Regex("FieldChrome\\.target").findAll(body).count()
        val panel = functionBody(src, "PropertyInfoPanel")
        // Segment chips, the snap row, the closed-perimeter row, Clear.
        assertTrue("PropertyInfoPanel has ungloved controls again", count(panel) >= 4)
        assertTrue(
            "the snap and closed-perimeter rows are no longer whole-row targets",
            Regex("\\.toggleable\\(").findAll(panel).count() == 2
        )
        assertFalse(
            "a checkbox in the panel takes its own clicks again, so the words beside it are dead",
            Regex("Checkbox\\([^)]*onCheckedChange\\s*=\\s*on").containsMatchIn(panel)
        )
        // Four arrows and Done through FieldIconButton, plus the two corner buttons.
        assertTrue("the nudge pad's corner buttons are 40dp again", count(functionBody(src, "NudgePad")) >= 2)
        assertTrue("the fit bar's buttons are 40dp again", count(functionBody(src, "FitBar")) >= 1)
        assertTrue(
            "every fit bar button must carry the gloved height",
            Regex("modifier\\s*=\\s*gloved\\.weight").findAll(functionBody(src, "FitBar")).count() == 3
        )
    }

    @Test
    fun `text floating over the drawing sits on the scrim`() {
        val src = code(screenSource())
        assertTrue(
            "CanvasHint is the panel every floating hint uses and it is not on the " +
                "field scrim any more",
            functionBody(src, "CanvasHint").contains("FieldChrome.scrim")
        )
        // The tool's own sentence used to be bare text painted straight onto
        // the photograph -- the worst case on the screen, and the one line
        // that is always there while drawing.
        assertTrue(
            "the mode help sentence is bare text over the drawing again",
            Regex("CanvasHint\\(\\s*text\\s*=\\s*stringResource\\(modeHelpRes\\(mode\\)\\)")
                .containsMatchIn(src)
        )
    }

    @Test
    fun `growing the right-edge buttons did not lengthen the column that holds them`() {
        // The trade this screen cannot make: the TOP-END column is five
        // buttons tall and NudgePad meets it from the bottom corner in
        // landscape. Five 48dp buttons with 8dp gaps was 272dp; five 52dp
        // buttons with 4dp gaps is 276dp. The gap pays for the target.
        val raw = screenSource()
        val at = raw.indexOf("// TOP-END:")
        assertTrue("the TOP-END band comment is gone -- move this guard with it", at >= 0)
        val band = code(raw.substring(at, raw.indexOf("// BOTTOM-START:", at)))
        assertTrue(
            "the right-edge column still spaces its buttons by Space.sm, so growing " +
                "them to 52dp made the column 20dp longer over the canvas",
            band.contains("Arrangement.spacedBy(Space.xs)")
        )
        assertFalse(
            "the right-edge column has an 8dp gap again",
            band.contains("Arrangement.spacedBy(Space.sm)")
        )
    }

    @Test
    fun `POSITIVE CONTROL -- the source scan can fail`() {
        val raw = screenSource()
        val src = code(raw)
        assertTrue("the scan read an empty file", src.length > 50_000)
        assertEquals(0, Regex("ThisIdentifierDoesNotExist").findAll(src).count())
        val onlyInAComment = "exists because a fingertip covers the point it is moving"
        assertTrue("$onlyInAComment has been reworded; pick another comment", raw.contains(onlyInAComment))
        assertFalse(
            "comment stripping is not working, so prose can satisfy these checks",
            src.contains(onlyInAComment)
        )
        // And the region slicer really slices: a needle that is in the file
        // but not in this function must not be found in it.
        assertFalse(
            "functionBody is returning more than the function",
            functionBody(src, "ZoomButton").contains("ModeToolGroup")
        )
    }
}
