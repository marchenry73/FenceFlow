package com.fenceestimator.app.ui.runs

import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.WoodStyle
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.GateMarker
import com.fenceestimator.app.geometry.GateSwing
import com.fenceestimator.app.ui.runs.PoolBarrierCheck.Kind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The pool fence check (owner's ideas list, phone drawing 10). */
class PoolBarrierCheckTest {

    private fun side(
        label: String,
        type: FenceType = FenceType.ALUMINUM,
        heightFt: Float = 4f,
        gates: List<GateSwing> = emptyList(),
        teardown: Boolean = false,
        order: Int = 0,
        build: FenceRun.() -> FenceRun = { this }
    ) = FenceRun(
        jobId = 1,
        label = label,
        fenceType = type,
        sortOrder = order,
        panelHeightFt = heightFt,
        fabricHeightFt = heightFt,
        isTeardown = teardown,
        gatesEncoded = FenceCodec.encodeGates(gates.map { GateMarker(0f, 0f, 4f, swing = it) })
    ).build()

    private fun check(vararg runs: FenceRun) = PoolBarrierCheck.check(runs.toList(), "Untitled")

    @Test
    fun `a 4 ft aluminum fence with a gate opening out breaks nothing on the drawing`() {
        val r = check(side("Back", gates = listOf(GateSwing.OUT)))
        assertEquals(emptyList<PoolBarrierCheck.Finding>(), r.problems)
        assertEquals(1, r.sides)
        assertEquals(1, r.gates)
        // What the drawing cannot know is still asked.
        assertEquals(listOf(Kind.PANEL_GAPS), r.toCheck.map { it.kind })
    }

    @Test
    fun `a side under 4 ft is named with its height`() {
        val r = check(side("Left", heightFt = 3.5f), side("Right", heightFt = 4f, order = 1))
        val low = r.problems.single()
        assertEquals(Kind.TOO_LOW, low.kind)
        assertEquals(listOf("Left"), low.sides)
        assertEquals(3.5f, low.value!!, 0f)
    }

    @Test
    fun `chain link is judged by its fabric height, not the panel column`() {
        val chain = side("Front", type = FenceType.CHAIN_LINK) { copy(fabricHeightFt = 3f, panelHeightFt = 6f) }
        val r = check(chain)
        assertEquals(Kind.TOO_LOW, r.problems.single().kind)
        assertEquals(3f, r.problems.single().value!!, 0f)
        assertEquals(listOf(Kind.CHAIN_LINK_MESH), r.toCheck.map { it.kind })
    }

    @Test
    fun `gates opening in or both ways are counted per side`() {
        val r = check(side("Back", gates = listOf(GateSwing.IN, GateSwing.IN, GateSwing.BOTH, GateSwing.OUT)))
        assertEquals(4, r.gates)
        val opensIn = r.problems.single { it.kind == Kind.GATE_OPENS_IN }
        assertEquals(2, opensIn.count)
        assertEquals(1, r.problems.single { it.kind == Kind.GATE_OPENS_BOTH }.count)
    }

    @Test
    fun `a gate saved before the swing was recorded reads as opening in, and is flagged`() {
        val old = side("Back").copy(gatesEncoded = "10.0:20.0:4.0")
        assertEquals(Kind.GATE_OPENS_IN, check(old).problems.single().kind)
    }

    @Test
    fun `split rail is never a pool fence, whatever its height`() {
        val r = check(side("Paddock", type = FenceType.SPLIT_RAIL, heightFt = 5f))
        assertEquals(listOf(Kind.OPEN_RAILS), r.problems.map { it.kind })
    }

    @Test
    fun `spaced wood pickets wider than 1 3-4 in are too wide, a privacy fence is not`() {
        val spaced = side("Side", type = FenceType.WOOD, heightFt = 5f) { copy(woodStyle = WoodStyle.SPACED_PICKET, picketGapIn = 2.5f) }
        val gap = check(spaced).problems.single()
        assertEquals(Kind.GAP_TOO_WIDE, gap.kind)
        assertEquals(2.5f, gap.value!!, 0f)
        assertEquals(PoolBarrierCheck.MAX_GAP_CLOSE_RAILS_IN, gap.limit!!, 0f)

        val tight = side("Side", type = FenceType.WOOD, heightFt = 5f) { copy(woodStyle = WoodStyle.SPACED_PICKET, picketGapIn = 1.75f) }
        assertTrue(check(tight).problems.isEmpty())
        // A privacy fence's stored gap is not a gap.
        val privacy = side("Side", type = FenceType.WOOD, heightFt = 6f) { copy(woodStyle = WoodStyle.PRIVACY, picketGapIn = 3f) }
        assertTrue(check(privacy).problems.isEmpty())
        assertEquals(listOf(Kind.RAILS_POOL_SIDE), check(privacy).toCheck.map { it.kind })
    }

    @Test
    fun `the old fence coming out is left out entirely`() {
        val r = check(side("Old", heightFt = 3f, teardown = true, gates = listOf(GateSwing.IN)), side("New", order = 1))
        assertEquals(1, r.sides)
        assertEquals(0, r.gates)
        assertTrue(r.problems.isEmpty())
    }

    @Test
    fun `a side with no height set is asked about, not passed or failed`() {
        val r = check(side("Back", heightFt = 0f) { copy(fabricHeightFt = 0f) })
        assertTrue(r.problems.isEmpty())
        assertEquals(listOf("Back"), r.toCheck.single { it.kind == Kind.HEIGHT_UNKNOWN }.sides)
    }

    @Test
    fun `sides to check are grouped, in drawing order, with unnamed ones named`() {
        val r = check(side("B", order = 1), side("", order = 0), side("C", type = FenceType.VINYL, order = 2))
        assertEquals(listOf("Untitled", "B", "C"), r.toCheck.single { it.kind == Kind.PANEL_GAPS }.sides)
    }

    @Test
    fun `no fence drawn yet is zero sides, not a pass`() {
        assertEquals(0, check().sides)
        assertEquals(0, check(side("Old", teardown = true)).sides)
    }

    @Test
    fun `every text the window shows is in English, Spanish and French`() {
        val res = listOf("app/src/main/res", "../app/src/main/res").map { java.io.File(it) }.first { it.exists() }
        fun names(dir: String) = Regex("""name="(pool_[a-z_]+)"""").findAll(
            java.io.File(res, "$dir/strings_pool_check.xml").readText()
        ).map { it.groupValues[1] }.toSet()
        val en = names("values")
        assertEquals(en, names("values-es"))
        assertEquals(en, names("values-fr"))
        val src = listOf("app/src/main/java", "../app/src/main/java").map { java.io.File(it) }.first { it.exists() }
        val dialog = java.io.File(src, "com/fenceestimator/app/ui/runs/PoolCheckDialog.kt").readText() +
            java.io.File(src, "com/fenceestimator/app/ui/runs/SideTypesCard.kt").readText()
        for (name in en) assertTrue("$name is never shown", dialog.contains(".$name"))
        // Every kind of finding has its words.
        for (kind in Kind.values()) assertTrue("$kind has no text", dialog.contains("Kind.${kind.name} ->"))
    }
}
