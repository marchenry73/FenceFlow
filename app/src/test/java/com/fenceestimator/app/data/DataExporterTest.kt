package com.fenceestimator.app.data

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The export is the one file a contractor takes to their accountant, their
 * lawyer, or their next app. It has to be both correct and safe to open.
 */
class DataExporterTest {

    // ---- formula injection ----
    //
    // Every value in the export was typed by somebody: a customer name, a job
    // note, an expense description. Spreadsheets execute a cell that starts
    // with = + - or @, so an unescaped export turns the contractor's own file
    // into an attack on them when they open it.

    @Test
    fun `a formula is defused, not executed`() {
        assertEquals("'=1+1", DataExporter.escape("=1+1"))
    }

    @Test
    fun `the nasty one is defused`() {
        // The real-world shape: a link that runs when the sheet is opened.
        //
        // Both defences apply, in this order: the apostrophe goes on first, then
        // the whole thing is CSV-quoted because it contains commas and quotes.
        // So the field is quote-wrapped and the apostrophe sits inside -- which
        // is what we want, because after the spreadsheet parses the CSV the cell
        // contains `'=HYPERLINK(...)` and the leading apostrophe makes it text.
        val payload = """=HYPERLINK("http://evil.example","Click")"""
        assertEquals(
            """"'=HYPERLINK(""http://evil.example"",""Click"")"""",
            DataExporter.escape(payload)
        )
    }

    @Test
    fun `all four dangerous leads are defused`() {
        for (lead in listOf("=", "+", "-", "@")) {
            assertEquals("'${lead}cmd", DataExporter.escape("${lead}cmd"))
        }
    }

    @Test
    fun `a negative number in a text field is defused too`() {
        // Slightly annoying for a value that really is negative, but money
        // columns are formatted separately and never reach this path as text
        // a person typed. Safety wins over tidiness here.
        assertEquals("'-50 credit", DataExporter.escape("-50 credit"))
    }

    @Test
    fun `a refund's negative figure stays a number a spreadsheet adds up`() {
        // Every cell goes through escape(), the money columns too: "-500.00"
        // went out as text, and payments.csv overstated money collected.
        assertEquals("-500.00", DataExporter.escape("-500.00"))
        assertEquals("-12", DataExporter.escape("-12"))
        assertEquals("-0.50", DataExporter.escape("-0.50"))
        // A typed reference with leading zeros keeps them: it stays text.
        assertEquals("'-0012", DataExporter.escape("-0012"))
        assertEquals("'-007.50", DataExporter.escape("-007.50"))
        // Anything more than a plain number is still defused.
        for (v in listOf("-1+1", "-500.00 refund", "-A1", "-1.2.3", "-", "-.5", "-1e9", "-1,000.00"))
            assertEquals(v, true, DataExporter.escape(v).trimStart('"').startsWith("'"))
    }

    @Test
    fun `ordinary text is left completely alone`() {
        assertEquals("Smith", DataExporter.escape("Smith"))
        assertEquals("6ft cedar privacy", DataExporter.escape("6ft cedar privacy"))
    }

    // ---- ordinary CSV correctness ----

    @Test
    fun `a comma forces quoting`() {
        assertEquals("\"Smith, John\"", DataExporter.escape("Smith, John"))
    }

    @Test
    fun `a quote is doubled inside quotes`() {
        assertEquals("\"6\"\" gap\"", DataExporter.escape("6\" gap"))
    }

    @Test
    fun `a newline inside a note does not break the row`() {
        // Job notes are multi-line often enough that getting this wrong would
        // shift every following column by one.
        assertEquals("\"line one\nline two\"", DataExporter.escape("line one\nline two"))
    }

    @Test
    fun `a carriage return is quoted as well`() {
        assertEquals("\"a\rb\"", DataExporter.escape("a\rb"))
    }

    @Test
    fun `empty stays empty`() {
        assertEquals("", DataExporter.escape(""))
    }

    // ---- hours ----

    private fun shift(minutes: Int?, hours: Int = 8) = TimeEntry(
        jobId = 1, startedAt = 0L, endedAt = hours * 3_600_000L, hourlyRate = 20.0, breakMinutes = minutes
    )
    private fun cells(t: TimeEntry, maySeePay: Boolean = true) =
        DataExporter.HOURS_HEADER.zip(DataExporter.hoursRow(t, "Smith", "Cal", maySeePay, "Hidden")).toMap()

    @Test
    fun `an unpaid break is not paid for`() {
        val c = cells(shift(30))
        assertEquals(listOf("8.00", "0.50", "7.50", "150.00"), listOf("Hours", "Break", "Paid hours", "Pay").map { c[it] })
        val none = cells(shift(null))
        assertEquals(listOf("", "8.00", "160.00"), listOf("Break", "Paid hours", "Pay").map { none[it] })
    }

    @Test
    fun `a break longer than the shift pays nothing, never less`() {
        assertEquals("0.00", cells(shift(120, hours = 1))["Pay"])
    }

    @Test
    fun `a shift that was sent back has its hours and no pay`() {
        val c = cells(shift(null).copy(rejectedAt = 5L))
        assertEquals(listOf("8.00", "0.00", "Rejected"), listOf("Hours", "Pay", "Approved").map { c[it] })
    }

    @Test
    fun `a running shift has no hours yet, and pay stays hidden from who may not see it`() {
        val running = cells(shift(null).copy(endedAt = null))
        assertEquals(listOf("", "", ""), listOf("Hours", "Paid hours", "Pay").map { running[it] })
        val hidden = cells(shift(30), maySeePay = false)
        assertEquals(listOf("7.50", "Hidden", "Hidden"), listOf("Paid hours", "Rate", "Pay").map { hidden[it] })
    }

    // ---- pay visibility ----
    //
    // crew.csv and hours.csv used to write employee.hourlyRate straight from
    // the local cache with no check at all. payCell is the one place that
    // now decides whether a rate reaches either file.

    @Test
    fun `a real rate is printed when this account may see pay`() {
        assertEquals("25.00", DataExporter.payCell(25.0, maySeePay = true, hiddenLabel = "Hidden"))
    }

    @Test
    fun `the rate is replaced, not zeroed, when this account may not see pay`() {
        // A zero here would read as free labour, and a stale cached number
        // would read as the true rate -- neither is honest. Only the
        // caller-supplied label may stand in for the figure.
        assertEquals("Hidden", DataExporter.payCell(25.0, maySeePay = false, hiddenLabel = "Hidden"))
    }

    @Test
    fun `a zero rate is not confused with a hidden one when pay IS visible`() {
        // Guards against a fix that collapses "0.00" and the hidden label
        // together -- an employee genuinely paid nothing per hour (e.g.
        // commission-only) must still show as a real, honest "0.00" to
        // someone who is allowed to see it.
        assertEquals("0.00", DataExporter.payCell(0.0, maySeePay = true, hiddenLabel = "Hidden"))
    }
}
