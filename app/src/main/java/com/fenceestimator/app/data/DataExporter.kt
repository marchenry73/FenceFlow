package com.fenceestimator.app.data

import android.content.Context
import android.net.Uri
import com.fenceestimator.app.R
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Everything a company has, in a zip of spreadsheets.
 *
 * A contractor's job history is their business. If they stop paying, fall out
 * with us, or we go under, they should still have it -- and they should be able
 * to get it without asking permission, because a data export you have to
 * request is one that stops being answered the moment the relationship sours.
 *
 * CSV rather than a database file on purpose: a .db backup only opens in this
 * app, which is worth little if the reason for exporting is that they are
 * leaving it. A zip of spreadsheets opens in Excel, Numbers, and Sheets.
 *
 * This is separate from the local backup/restore file, which exists to move a
 * company between phones and is meant to be re-imported.
 */
object DataExporter {

    private val dateOnly = SimpleDateFormat("yyyy-MM-dd", Locale.US)
    private val dateTime = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US)

    /** Everything that goes in the zip, in the order a person would look for it. */
    data class Bundle(
        val jobs: List<Job>,
        val payments: List<PaymentRecord>,
        val expenses: List<Expense>,
        val timeEntries: List<TimeEntry>,
        val changeOrders: List<ChangeOrder>,
        val lineItems: List<EstimateLineItem>,
        val employees: List<Employee>
    )

    /**
     * @param maySeePay whether this signed-in account may see what a PERSON is
     * paid -- [com.fenceestimator.app.cloud.SessionManager.canSeePay], the
     * local mirror of `can_see_employee_pay()`, already resolved before this
     * function is ever called. Never asked here: this export used to write
     * `employee.hourlyRate` straight from the local cache with no check at
     * all, so a phone that could no longer read pay from the server (but had
     * cached rates from before that door closed) still put real numbers -- or
     * worse, a stale number that had since changed -- into crew.csv and
     * hours.csv. When this is false the rate columns say so instead of
     * printing a number that reads as either the true rate or, worse, free
     * labour.
     */
    fun export(context: Context, bundle: Bundle, destination: Uri, maySeePay: Boolean): Result<Unit> = runCatching {
        val jobsById = bundle.jobs.associateBy { it.id }
        val employeesById = bundle.employees.associateBy { it.id }
        val hiddenPay = context.getString(R.string.export_pay_hidden)
        fun payOrHidden(value: Double) = payCell(value, maySeePay, hiddenPay)

        // A job is named by its customer everywhere else in the app, so the
        // export names it that way too -- a column of row ids is not something
        // anyone can read.
        fun jobLabel(jobId: Long) = jobsById[jobId]?.customerName.orEmpty().ifBlank { "Job $jobId" }

        context.contentResolver.openOutputStream(destination)?.use { raw ->
            ZipOutputStream(raw).use { zip ->

                zip.put("jobs.csv") {
                    row("Customer", "Address", "Phone", "Email", "Status", "Created", "Scheduled",
                        "Deposit", "Paid", "Refunded", "Payment status", "Signed on", "Contract signed for",
                        "Permit", "HOA", "Notes")
                    bundle.jobs.sortedByDescending { it.createdAt }.forEach { j ->
                        row(j.customerName, j.address, j.phone, j.email, j.status.name,
                            date(j.createdAt), dateOrBlank(j.scheduledDate),
                            money(j.depositAmount), money(j.amountPaid), money(j.refundedAmount),
                            j.paymentStatus.name, stampOrBlank(j.signedAt), money(j.signedContractTotal),
                            j.permitNumber, j.hoaName, j.notes)
                    }
                }

                zip.put("payments.csv") {
                    row("Customer", "Date", "Amount", "Method", "Reference", "Recorded by", "Note")
                    bundle.payments.sortedByDescending { it.receivedAt }.forEach { p ->
                        row(jobLabel(p.jobId), stamp(p.receivedAt), money(p.amount),
                            p.method.name, p.reference, p.recordedBy, p.note)
                    }
                }

                zip.put("expenses.csv") {
                    row("Customer", "Date", "Category", "Description", "Amount")
                    bundle.expenses.sortedByDescending { it.date }.forEach { e ->
                        row(jobLabel(e.jobId), date(e.date), e.category.name, e.description, money(e.amount))
                    }
                }

                zip.put("hours.csv") {
                    row(*HOURS_HEADER.toTypedArray())
                    bundle.timeEntries.sortedByDescending { it.startedAt }.forEach { t ->
                        row(*hoursRow(t, jobLabel(t.jobId), employeesById[t.employeeId]?.name.orEmpty(),
                            maySeePay, hiddenPay).toTypedArray())
                    }
                }

                zip.put("change-orders.csv") {
                    row("Customer", "Created", "Description", "Extra feet", "Extra cost", "Material cost", "Signed on")
                    bundle.changeOrders.sortedByDescending { it.createdAt }.forEach { c ->
                        row(jobLabel(c.jobId), date(c.createdAt), c.description,
                            String.format(Locale.US, "%.1f", c.additionalFeet),
                            money(c.additionalCost), money(c.materialCost), stampOrBlank(c.signedAt))
                    }
                }

                zip.put("materials.csv") {
                    row("Customer", "Item", "Quantity", "Unit", "Unit price", "Supplier price", "Line total")
                    bundle.lineItems.forEach { i ->
                        row(jobLabel(i.jobId), i.description,
                            String.format(Locale.US, "%.2f", i.quantity), i.unit,
                            money(i.unitPrice),
                            i.supplierUnitPrice?.let { money(it) }.orEmpty(),
                            money(i.lineTotal))
                    }
                }

                zip.put("crew.csv") {
                    row("Name", "Role", "Phone", "Email", "Hourly rate")
                    bundle.employees.forEach { e ->
                        row(e.name, e.role, e.phone, e.email, payOrHidden(e.hourlyRate))
                    }
                }
            }
        } ?: error("Could not open the file to write to.")
        Unit
    }

    internal val HOURS_HEADER = listOf(
        "Customer", "Person", "Started", "Ended", "Hours", "Break", "Paid hours", "Rate", "Pay", "Approved", "Notes"
    )

    /**
     * One shift. "Hours" is the clock; pay is for "Paid hours", which leaves
     * out the unpaid break, as everywhere else in the app and the office
     * ([TimeEntry.claimedCost]). This file paid for the clock and for shifts
     * that had been sent back.
     */
    internal fun hoursRow(t: TimeEntry, customer: String, person: String, maySeePay: Boolean, hiddenPay: String): List<String> {
        // A shift still running has no hours yet, and so no pay.
        fun figure(value: Double) = if (t.isRunning) "" else String.format(Locale.US, "%.2f", value)
        return listOf(
            customer, person, stamp(t.startedAt), stampOrBlank(t.endedAt),
            figure(t.hours),
            // Blank is "nobody recorded one", which is not a break of nothing.
            if (t.hasRecordedBreak) figure(t.breakHours) else "",
            figure(t.paidHours),
            payCell(t.hourlyRate, maySeePay, hiddenPay),
            // Blank stays blank when there is no rate to hide
            // behind -- only an actual figure gets replaced.
            if (t.isRunning) "" else payCell(t.claimedCost, maySeePay, hiddenPay),
            // Blank rather than "false": an unapproved shift is
            // awaiting a decision, not one that was refused.
            if (t.isApproved) "Yes" else if (t.isRejected) "Rejected" else "",
            t.notes
        )
    }

    // ---- writing ----

    /** Opens a file in the zip and lets [build] write rows into it. */
    private fun ZipOutputStream.put(name: String, build: CsvWriter.() -> Unit) {
        putNextEntry(ZipEntry(name))
        // Excel reads a CSV as the system codepage unless the file says
        // otherwise, which turns accented names into mojibake. The byte-order
        // mark tells it UTF-8.
        write(byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte()))
        CsvWriter(this).build()
        closeEntry()
    }

    private class CsvWriter(private val out: ZipOutputStream) {
        fun row(vararg values: String) {
            out.write(values.joinToString(",") { escape(it) }.toByteArray(Charsets.UTF_8))
            out.write("\r\n".toByteArray())
        }
    }

    private fun date(millis: Long) = dateOnly.format(Date(millis))
    private fun stamp(millis: Long) = dateTime.format(Date(millis))
    private fun dateOrBlank(millis: Long?) = millis?.let { date(it) }.orEmpty()
    private fun stampOrBlank(millis: Long?) = millis?.let { stamp(it) }.orEmpty()
    private fun money(value: Double) = String.format(Locale.US, "%.2f", value)
    // No leading zeros: a check reference typed "-0012" is text, not minus twelve.
    private val PLAIN_NEGATIVE = Regex("""-(0|[1-9]\d*)(\.\d+)?""")

    /**
     * A pay figure, or [hiddenLabel] in its place when [maySeePay] is false.
     *
     * Pulled out of the row-building closures so it is one place, testable
     * without a Context or a destination Uri, that decides whether a rate
     * ever reaches the CSV -- rather than each column re-deriving the same
     * check and one of them eventually being missed.
     */
    internal fun payCell(value: Double, maySeePay: Boolean, hiddenLabel: String): String =
        if (maySeePay) money(value) else hiddenLabel

    /**
     * Quotes a value, and defuses it if a spreadsheet would treat it as a formula.
     *
     * A cell starting with = + - @ or a control character is executable in Excel,
     * Sheets and LibreOffice. Everything here is typed by somebody -- customer
     * names, job notes, expense descriptions -- so a value like
     * `=HYPERLINK("evil.com","Click")` typed into a note becomes a live link in
     * the contractor's spreadsheet when they open their own export. Prefixing a
     * single quote makes the cell literal text; the quote is not shown by the
     * spreadsheet and does not change what the value reads as.
     *
     * Except a plain negative number. Every cell comes through here, the
     * [money] columns too, so a refund's "-500.00" in payments.csv became the
     * text '-500.00: a spreadsheet does not add it up, and the file overstated
     * the money collected by every refund. A minus, digits and at most one
     * decimal point cannot be a formula, so it stays a number.
     */
    internal fun escape(value: String): String {
        val defused =
            if (value.isNotEmpty() && value.first() in charArrayOf('=', '+', '-', '@', '\t', '\r') &&
                !PLAIN_NEGATIVE.matches(value)) "'$value"
            else value
        return if (defused.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) {
            "\"" + defused.replace("\"", "\"\"") + "\""
        } else defused
    }
}
