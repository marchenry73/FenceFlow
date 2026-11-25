package com.fenceestimator.app.estimate.parity

import com.fenceestimator.app.estimate.EstimateEngine
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/**
 * Replays ONE fixture that was written from a real job's cloud rows by the
 * server engine (scripts/real-parity.ts) and asserts this engine reproduces
 * it exactly.
 *
 * The committed fixtures prove the two engines agree on invented cases. This
 * is for the day the office and a phone disagree about a customer's job:
 * export the rows, price them on the server, point this test at the file,
 * and the first divergent stage says whether the engines differ (a bug) or
 * the phone priced with different data (not a bug). Off unless
 * FENCEFLOW_REAL_FIXTURE names a file, so the ordinary suite never depends
 * on customer rows, and the file is never committed.
 *
 * ## THE REPLAY ITSELF IS NOW TESTED, BECAUSE THE TOOL WAS NOT
 *
 * Until 25 Nov 2026 the whole of this class was one `assumeTrue`-gated test,
 * and the thing it was gated on -- a fixture its own KDoc says is never
 * committed -- is never there. So it was the suite's single `skipped=1`, and
 * Gradle counts a skip as not-failed: 1,672 tests, 0 failures, and this one
 * had not executed a line since it was written. That is the worst place for
 * untested code to sit. It is a diagnostic tool, reached for on the one day
 * the office and a phone disagree about a real customer's money, by someone
 * who needs an answer rather than a debugging session -- and a tool that
 * crashes then looks exactly like the engines agreeing.
 *
 * The replay is therefore [replay], and the three tests below drive it over
 * fixtures this file writes from the repository's own invented cases. No
 * customer rows, nothing committed, and the machinery -- decode, price,
 * compare, and each way of failing -- runs on every build.
 */
class RealRowsParityCheck {

    @Test
    fun `the real rows replay exactly`() {
        val path = System.getenv("FENCEFLOW_REAL_FIXTURE").orEmpty()
        assumeTrue("FENCEFLOW_REAL_FIXTURE not set; nothing to replay", path.isNotBlank())
        val file = File(path)
        assumeTrue("no such fixture: $path", file.isFile)

        val failure = replay(file)
        if (failure != null) org.junit.Assert.fail(failure)
    }

    // ---------------------------------------------------------------------
    // The harness, proved on fixtures written here.
    // ---------------------------------------------------------------------

    /**
     * A fixture built from one of the repository's own parity cases, priced by
     * this engine. Standing in for a fixture the server wrote from real rows:
     * same schema, same code path, no customer data.
     */
    private fun syntheticFixture(): ParityFixture {
        val case = ParityCases.all().first()
        return ParityFixture(
            schema = 1,
            engine = FixtureEngine(EstimateEngine.PRICING_ENGINE_VERSION, "1970-01-01T00:00:00Z"),
            case = "synthetic-${case.id}",
            note = "written by RealRowsParityCheck to prove the replay works",
            input = case.input,
            expected = PricingRunner.price(case.input)
        )
    }

    private fun write(json: String): File {
        val dir = Files.createTempDirectory("fenceflow-replay").toFile()
        val file = File(dir, "fixture.json")
        file.writeText(json, Charsets.UTF_8)
        file.deleteOnExit()
        dir.deleteOnExit()
        return file
    }

    @Test
    fun `a fixture this engine agrees with replays clean`() {
        val file = write(ParityJson.encodeToString(syntheticFixture()))
        assertNull(
            "The replay cannot agree with a fixture this engine wrote moments ago, " +
                "so the tool is broken rather than the engines disagreeing.",
            replay(file)
        )
    }

    @Test
    fun `a fixture whose total was altered is reported as a divergence`() {
        // Teeth. Without this, "replays clean" is satisfied by a replay that
        // returns null for everything -- which is how a broken diagnostic
        // reads as two engines agreeing, on the one day anybody runs it.
        val fixture = syntheticFixture()
        val honest = fixture.expected.totals.grandTotal
        val json = ParityJson.encodeToString(fixture)
        // Matched rather than spelled out: ParityJson pretty-prints, so the
        // separator carries whitespace, and a number's text is the
        // serializer's business. A mutation that silently fails to apply
        // would make this test pass for the wrong reason.
        val field = Regex("\"grand_total\"\\s*:\\s*-?[0-9.eE+]+").find(json)
        assertTrue(
            "grand_total is not in the serialized fixture, so this mutation is not " +
                "mutating anything; find what the field is called now.",
            field != null
        )
        val tampered = json.replaceRange(field!!.range, "\"grand_total\": ${honest + 1000.0}")
        assertTrue("the grand_total substitution did not change the text", tampered != json)

        val failure = replay(write(tampered))
        assertNotNull(
            "A fixture claiming a total \$1000 higher than this engine computes " +
                "replayed CLEAN. The comparison is not comparing totals.",
            failure
        )
        assertTrue(
            "The divergence was found but does not say which stage disagreed, which " +
                "is the only thing that tells a bug from different data. Got: $failure",
            failure!!.contains("divergent stage")
        )
    }

    @Test
    fun `a fixture from another engine version is refused rather than replayed`() {
        val fixture = syntheticFixture()
        val json = ParityJson.encodeToString(
            fixture.copy(engine = FixtureEngine("0000.00.0-not-this-engine", fixture.engine.generatedAt))
        )
        val failure = replay(write(json))
        assertNotNull(
            "A fixture written by a different engine version replayed clean. Its " +
                "numbers came from different formulas, so agreement or disagreement " +
                "both mean nothing.",
            failure
        )
        assertTrue(
            "The refusal does not name the version it was given. Got: $failure",
            failure!!.contains("0000.00.0-not-this-engine")
        )
    }

    companion object {
        /**
         * Replays one fixture file. Returns null when this engine reproduces
         * it exactly, or the message to fail with.
         *
         * Separated from the @Test above for one reason: the test can only run
         * when someone has exported a real job, and that meant none of this
         * had ever executed. Now the test is the thin part and this is driven
         * by fixtures written in-process.
         */
        fun replay(file: File): String? {
            val fixture = ParityJson.decodeFromString<ParityFixture>(file.readText())
            if (fixture.engine.version != EstimateEngine.PRICING_ENGINE_VERSION) {
                return "${fixture.case}: fixture engine ${fixture.engine.version} != ${EstimateEngine.PRICING_ENGINE_VERSION}"
            }
            val actual = PricingRunner.price(fixture.input)
            val divergence = ParityFixtureCheck.firstDivergence(fixture.expected, actual) ?: return null
            return "${fixture.case}: the phone engine does not reproduce the server on these rows.\n" +
                "first divergent stage = $divergence\n" +
                "server grand_total=${fixture.expected.totals.grandTotal} phone grand_total=${actual.totals.grandTotal}"
        }
    }
}
