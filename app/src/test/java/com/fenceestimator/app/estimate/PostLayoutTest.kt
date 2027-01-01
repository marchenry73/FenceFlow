package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.MaterialRole
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FencePoint
import com.fenceestimator.app.geometry.GateMarker
import com.fenceestimator.app.geometry.GateMounting
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The marks the crew makes along the tape. Not seen on a phone. */
class PostLayoutTest {

    private val scale = 20f
    private var nextId = 1L

    /** Points and gate centres in feet. */
    private fun run(
        points: List<Pair<Int, Int>>,
        gates: List<GateMarker> = emptyList(),
        spacing: Float = 8f,
        type: FenceType = FenceType.VINYL,
        closed: Boolean = false,
    ) = FenceRun(
        id = nextId++, jobId = 1, fenceType = type, postSpacingFt = spacing, panelWidthFt = spacing, closedLoop = closed,
        pointsEncoded = FenceCodec.encodePoints(points.map { FencePoint(it.first * scale, it.second * scale) }),
        gatesEncoded = FenceCodec.encodeGates(gates)
    )

    private fun gate(x: Float, y: Float, width: Float, mounting: GateMounting = GateMounting.LINE) =
        GateMarker(x * scale, y * scale, width, mounting)

    private fun layout(run: FenceRun) = PostLayout.of(listOf(run), scale).byRun.getValue(run.id)
    private fun PostLayout.Side.at() = marks.map { PostLayout.toHalfInch(it.feet) }

    @Test
    fun `a straight side, full sections and then the short one`() {
        val l = layout(run(listOf(0 to 0, 42 to 0)))
        val side = l.sides.single()
        assertEquals("A" to "B", side.from to side.to)
        assertEquals(listOf(0f, 8f, 16f, 24f, 32f, 40f, 42f), side.at())
        assertEquals(1, side.shortSections.size)
        assertEquals(2f, side.shortSections[0], 0.01f)
        assertEquals(7, l.postsNeeded)
        assertEquals("the order agrees", 7, l.postsOrdered)
        assertFalse(l.short)
    }

    @Test
    fun `wood cut to length is offered the same posts spaced evenly`() {
        val l = layout(run(listOf(0 to 0, 42 to 0), type = FenceType.WOOD))
        val side = l.sides.single()
        // The full-then-short marks are still the plan; the even line sits beside them.
        assertEquals(listOf(0f, 8f, 16f, 24f, 32f, 40f, 42f), side.at())
        val piece = side.even.single()
        assertEquals(0f, piece.fromFt, 0.01f)
        assertEquals(42f, piece.toFt, 0.01f)
        assertEquals("one section for every gap between the same posts", side.marks.size - 1, piece.sections)
        assertEquals(7f, piece.eachFt, 0.01f)
    }

    @Test
    fun `even spacing is not offered for under an inch a section`() {
        // 24 ft at 8' 0 1/4": two full sections and one a half inch short. Evenly
        // is 3 of 8', which the tape prints the same as the spacing it should beat.
        val side = layout(run(listOf(0 to 0, 24 to 0), spacing = 8.02f, type = FenceType.WOOD)).sides.single()
        assertEquals("still a short section to cut", 1, side.shortSections.size)
        assertEquals(PostLayout.toHalfInch(8.02f), PostLayout.toHalfInch(24f / 3), 0f)
        assertTrue(side.even.isEmpty())
        // An inch and a half a section is worth saying.
        val worth = layout(run(listOf(0 to 0, 47 to 0), spacing = 8f, type = FenceType.WOOD)).sides.single()
        assertEquals(listOf(6 to PostLayout.toHalfInch(47f / 6)), worth.even.map { it.sections to PostLayout.toHalfInch(it.eachFt) })
    }

    @Test
    fun `chain link is spaced evenly piece by piece, each side of a gate`() {
        // 30 ft at 10, a 4 ft gate from 12 to 16: 12 then 14 of fence.
        val side = layout(run(listOf(0 to 0, 30 to 0), listOf(gate(14f, 0f, 4f)), spacing = 10f,
            type = FenceType.CHAIN_LINK)).sides.single()
        assertEquals(listOf(0f, 10f, 12f, 16f, 26f, 30f), side.at())
        assertEquals(listOf(2, 2), side.even.map { it.sections })
        assertEquals(listOf(6f, 7f), side.even.map { PostLayout.toHalfInch(it.eachFt) })
        assertEquals(listOf(0f to 12f, 16f to 30f),
            side.even.map { PostLayout.toHalfInch(it.fromFt) to PostLayout.toHalfInch(it.toFt) })
    }

    @Test
    fun `panels, a piece that is one short section, and a whole division get no even line`() {
        assertTrue("vinyl comes in fixed panels",
            layout(run(listOf(0 to 0, 42 to 0))).sides.single().even.isEmpty())
        assertTrue("split rail comes in fixed rails",
            layout(run(listOf(0 to 0, 42 to 0), type = FenceType.SPLIT_RAIL)).sides.single().even.isEmpty())
        assertTrue("nothing is short",
            layout(run(listOf(0 to 0, 40 to 0), type = FenceType.WOOD)).sides.single().even.isEmpty())
        // 20 ft, gate 6 to 10: the 6 ft piece is one short section on its own.
        val side = layout(run(listOf(0 to 0, 20 to 0), listOf(gate(8f, 0f, 4f)), type = FenceType.WOOD)).sides.single()
        assertEquals(listOf(6f, 2f), side.shortSections.map { PostLayout.toHalfInch(it) })
        assertEquals("only the 10 ft piece (8 + 2) is offered, as 2 of 5", listOf(2 to 5f),
            side.even.map { it.sections to PostLayout.toHalfInch(it.eachFt) })
    }

    @Test
    fun `a side that divides evenly has nothing to cut`() {
        val side = layout(run(listOf(0 to 0, 40 to 0))).sides.single()
        assertEquals(listOf(0f, 8f, 16f, 24f, 32f, 40f), side.at())
        assertTrue(side.shortSections.isEmpty())
    }

    @Test
    fun `the tape starts again at a corner, and the corner is one post`() {
        val l = layout(run(listOf(0 to 0, 16 to 0, 16 to 24)))
        assertEquals(listOf("A" to "B", "B" to "C"), l.sides.map { it.from to it.to })
        assertEquals(listOf(0f, 8f, 16f), l.sides[0].at())
        assertEquals(listOf(0f, 8f, 16f, 24f), l.sides[1].at())
        assertEquals(6, l.postsNeeded)
        assertEquals(6, l.postsOrdered)
    }

    @Test
    fun `a gate keeps its width, and the fence starts again from its far post`() {
        // Opening from 8 to 12.
        val l = layout(run(listOf(0 to 0, 28 to 0), listOf(gate(10f, 1f, 4f))))
        val side = l.sides.single()
        assertEquals(listOf(0f, 8f, 12f, 20f, 28f), side.at())
        assertEquals(listOf(false, true, true, false, false), side.marks.map { it.atGate })
        assertEquals(5, l.postsNeeded)
        assertEquals(5, l.postsOrdered)
    }

    @Test
    fun `a gate off the panel lines takes one more post, and the order counts it`() {
        // 20 ft with a 4 ft gate from 6 to 10: 16 ft net is two sections as one
        // length, but on the ground it is 6 and then 10. Four until engine 2026.12.31.
        val l = layout(run(listOf(0 to 0, 20 to 0), listOf(gate(8f, 0f, 4f))))
        assertEquals(listOf(0f, 6f, 10f, 18f, 20f), l.sides.single().at())
        assertEquals(listOf(6f, 2f), l.sides.single().shortSections.map { PostLayout.toHalfInch(it) })
        assertEquals(5, l.postsNeeded)
        assertEquals(5, l.postsOrdered)
        assertFalse(l.short)
    }

    @Test
    fun `a wood corner is counted by the order as it stands on the ground`() {
        val l = layout(run(listOf(0 to 0, 35 to 0, 35 to 35), type = FenceType.WOOD))
        assertEquals(11, l.postsNeeded)
        assertEquals("ten until engine 2026.12.31", 11, l.postsOrdered)
    }

    private fun posts(run: FenceRun, count: Double, role: MaterialRole = MaterialRole.LINE_POST) =
        EstimateLineItem(jobId = 1, fenceRunId = run.id, description = "Post", quantity = count, unitPrice = 0.0, role = role)
    private fun layout(run: FenceRun, vararg lines: EstimateLineItem) =
        PostLayout.of(listOf(run), scale, lines.toList()).byRun.getValue(run.id)

    /**
     * The estimate saved by the engine before 2026.12.31 bought ten, and keeps
     * them until its drawing is changed. Worked out again on this phone the
     * answer is eleven, so a check against that count said nothing.
     */
    @Test
    fun `an estimate saved before posts were counted piece by piece is called short`() {
        val wood = run(listOf(0 to 0, 35 to 0, 35 to 35), type = FenceType.WOOD)
        val old = layout(wood, posts(wood, 7.0), posts(wood, 1.0, MaterialRole.CORNER_POST), posts(wood, 2.0, MaterialRole.END_POST))
        assertTrue(old.short)
        assertEquals(11 to 10, old.postsToBring to old.postsCounted)
        assertFalse(layout(wood, posts(wood, 8.0), posts(wood, 1.0, MaterialRole.CORNER_POST), posts(wood, 2.0, MaterialRole.END_POST)).short)
        assertTrue("posts of another side are not this one's", layout(wood, posts(wood, 10.0), posts(wood.copy(id = 999), 5.0)).short)
    }

    @Test
    fun `nothing is called short where the estimate cannot say`() {
        val wood = run(listOf(0 to 0, 35 to 0, 35 to 35), type = FenceType.WOOD)
        assertFalse("no estimate yet", layout(wood).short)
        assertFalse("only other lines", layout(wood, posts(wood, 40.0, MaterialRole.WOOD_RAIL)).short)
        val ownPosts = wood.copy(suppressedRolesCsv = "LINE_POST")
        assertFalse("posts left off on purpose", layout(ownPosts, posts(wood, 3.0, MaterialRole.END_POST)).short)
    }

    @Test
    fun `a post a joined run is billed for is not missed on this one`() {
        val joint = "3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b"
        val back = run(listOf(0 to 0, 16 to 0)).copy(endJoint = joint, sortOrder = 0)
        val side = run(listOf(16 to 0, 16 to 16)).copy(startJoint = joint, sortOrder = 1)
        // What the engine orders for the two together: three, and two beside the shared one.
        val joins = EstimateEngine.joinAdjustments(listOf(back, side), scale)
        val lines = listOf(back, side).map { posts(it, EstimateEngine.explainPosts(it, scale, joins.forRun(it.syncId)).totalPosts.toDouble()) }
        assertEquals(5.0, lines.sumOf { it.quantity }, 0.0)
        val plan = PostLayout.of(listOf(back, side), scale, lines).byRun
        assertEquals(1, plan.values.sumOf { it.postsOnOtherRun })
        assertTrue(plan.values.none { it.short })
        // One fewer on either run is a post that is not on the truck.
        for (i in 0..1) {
            val light = lines.mapIndexed { k, l -> if (k == i) l.copy(quantity = l.quantity - 1) else l }
            assertEquals(1, PostLayout.of(listOf(back, side), scale, light).byRun.values.count { it.short })
        }
    }

    @Test
    fun `a gate dropped by a corner starts at the corner and leaves no sliver`() {
        // Centred 2.2 ft in: 0.2 ft of fence would be left before it.
        val near = layout(run(listOf(0 to 0, 20 to 0), listOf(gate(2.2f, 0f, 4f)))).sides.single()
        assertEquals(listOf(0f, 4f, 12f, 20f), near.at())
        assertTrue(near.marks[0].atGate)
        // The far end: the opening is moved, never made wider.
        val far = layout(run(listOf(0 to 0, 20 to 0), listOf(gate(17.7f, 0f, 4f)))).sides.single()
        assertEquals(listOf(0f, 8f, 16f, 20f), far.at())
        assertEquals(listOf(false, false, true, true), far.marks.map { it.atGate })
    }

    @Test
    fun `gates side by side share a post, and one wider than its side fills it`() {
        val two = layout(run(listOf(0 to 0, 24 to 0), listOf(gate(12f, 0f, 4f), gate(16f, 0f, 4f)))).sides.single()
        assertEquals(listOf(0f, 8f, 10f, 14f, 18f, 24f), two.at())
        val wide = layout(run(listOf(0 to 0, 10 to 0), listOf(gate(5f, 0f, 16f)))).sides.single()
        assertEquals(listOf(0f, 10f), wide.at())
    }

    @Test
    fun `a loop has no loose end, wherever it was started`() {
        val square = layout(run(listOf(0 to 0, 16 to 0, 16 to 16, 0 to 16), closed = true))
        assertEquals(4, square.sides.size)
        assertEquals("A", square.sides.last().to)
        assertEquals(8, square.postsNeeded)
        assertEquals(8, square.postsOrdered)
        // Begun half way along a side: that side is still one side.
        val midway = layout(run(listOf(8 to 0, 16 to 0, 16 to 16, 0 to 16, 0 to 0), closed = true))
        assertEquals(listOf(16f, 16f, 16f, 16f), midway.sides.map { it.feet })
        assertEquals(8, midway.postsNeeded)
    }

    @Test
    fun `the wall a gate latches to is not a post`() {
        val l = layout(run(listOf(0 to 0, 20 to 0), listOf(gate(18f, 0f, 4f, GateMounting.LATCHES_TO_WALL))))
        assertEquals(listOf(0f, 8f, 16f, 20f), l.sides.single().at())
        assertEquals(3, l.postsNeeded)
        assertTrue(l.gateOnWall)
        assertFalse(l.short)
    }

    @Test
    fun `two joined runs name the post they share alike`() {
        val back = run(listOf(0 to 0, 16 to 0))
        val side = run(listOf(16 to 0, 16 to 16))
        val plan = PostLayout.of(listOf(back, side), scale)
        assertEquals("B", plan.byRun.getValue(back.id).sides[0].to)
        assertEquals("B" to "C", plan.byRun.getValue(side.id).sides[0].let { it.from to it.to })
        assertEquals(listOf("A", "B", "C"), plan.letters.map { it.second })
        assertEquals(listOf("Z", "AA", "AB"), listOf(25, 26, 27).map { PostLayout.letterFor(it) })
    }

    @Test
    fun `no layout is made up where nothing was measured`() {
        val drawn = run(listOf(0 to 0, 42 to 0))
        assertTrue("no scale", PostLayout.of(listOf(drawn), null).byRun.isEmpty())
        val none = listOf(
            drawn.copy(manualLinearFeet = 60f), drawn.copy(isTeardown = true),
            drawn.copy(fenceType = FenceType.UNIVERSAL), drawn.copy(postSpacingFt = 0f),
            drawn.copy(pointsEncoded = ""), run(listOf(5 to 5, 5 to 5), listOf(gate(5f, 5f, 4f)))
        )
        for (r in none) assertTrue("$r", PostLayout.of(listOf(r), scale).let { it.byRun.isEmpty() && it.letters.isEmpty() })
    }

    @Test
    fun `the marks always end where the side ends and never go backwards`() {
        val random = java.util.Random(29)
        repeat(400) {
            val corners = (0..1 + random.nextInt(4)).map { random.nextInt(120) to random.nextInt(120) }.distinct()
            if (corners.size < 2) return@repeat
            val gates = List(random.nextInt(4)) {
                gate(random.nextFloat() * 120, random.nextFloat() * 120, 3f + random.nextInt(14))
            }
            val r = run(corners, gates, spacing = 6f + random.nextInt(3), closed = random.nextBoolean())
            for (s in PostLayout.of(listOf(r), scale).byRun[r.id]?.sides.orEmpty()) {
                assertEquals(0f, s.marks.first().feet, 0f)
                assertEquals(s.feet, s.marks.last().feet, 0.05f)
                s.marks.zipWithNext { a, b ->
                    assertTrue("$s", b.feet > a.feet)
                    if (!(a.atGate && b.atGate)) assertTrue("$s", b.feet - a.feet <= r.postSpacingFt + 0.05f)
                }
            }
        }
    }

    @Test
    fun `the order is never short of the marks, whatever the fence, its shape or its gates`() {
        val random = java.util.Random(30)
        val types = FenceType.values().filter { it != FenceType.UNIVERSAL }
        var compared = 0
        var same = 0
        repeat(6000) {
            val corners = (0..1 + random.nextInt(5)).map { random.nextInt(150) to random.nextInt(150) }.distinct()
            if (corners.size < 2) return@repeat
            val gates = List(random.nextInt(4)) {
                gate(random.nextFloat() * 150, random.nextFloat() * 150, 3f + random.nextInt(14),
                    GateMounting.values()[random.nextInt(GateMounting.values().size)])
            }
            val r = run(corners, gates, spacing = 6f + random.nextInt(5),
                type = types[random.nextInt(types.size)], closed = random.nextBoolean())
            val l = PostLayout.of(listOf(r), scale).byRun[r.id] ?: return@repeat
            compared++
            assertFalse("$corners $gates ${r.fenceType} closed=${r.closedLoop}: ${l.postsNeeded} > ${l.postsOrdered}", l.short)
            // With no gate to fill a side or lie over another, the two are the
            // same number. But for a side that runs over a whole number of
            // sections by less than half an inch: the marks fall on one spot,
            // and the takeoff has always counted any overhang above a thousandth of a foot.
            val sliver = l.sides.any { it.feet % r.postSpacingFt in 0f..(1f / 24f) }
            if (gates.isEmpty() && !sliver) {
                same++
                assertEquals("$corners closed=${r.closedLoop}", l.postsNeeded, l.postsOrdered)
            }
        }
        assertTrue("only $compared drawings were compared, $same for the same number", compared > 4000 && same > 1000)
    }

    @Test
    fun `the crew's plan shows it, in all three languages, and prices nothing`() {
        val screen = file("java/com/fenceestimator/app/ui/crew/CrewFencePlanScreen.kt")
        assertTrue("PostLayout.of(runs, SurveyViewModel.drawingScale(currentJob), lines)" in screen)
        assertTrue("app.repository.observeLineItems(jobId)" in screen)
        assertFalse("unitPrice" in screen || "lineTotal" in screen)
        assertTrue("letters = layout.letters" in screen)
        fun words(dir: String) = Regex("<string name=\"([^\"]+)\">(.*)</string>")
            .findAll(file("res/$dir/strings_post_layout.xml"))
            .associate { it.groupValues[1] to Regex("%\\d\\$[sd]").findAll(it.groupValues[2]).map { g -> g.value }.sorted().toList() }
        val en = words("values")
        // 9 since 30 Dec: posts_go_even, the evenly spaced line.
        assertEquals(9, en.size)
        assertTrue("PostLayout.of is shown its even line", "R.string.posts_go_even" in screen)
        assertEquals(en, words("values-es"))
        assertEquals(en, words("values-fr"))
    }

    private fun file(rel: String) =
        listOf(File("src/main/$rel"), File("app/src/main/$rel")).first { it.isFile }.readText()
}
