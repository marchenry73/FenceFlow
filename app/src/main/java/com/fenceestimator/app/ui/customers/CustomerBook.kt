package com.fenceestimator.app.ui.customers

import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.isWon
import com.fenceestimator.app.estimate.JobMoney
import com.fenceestimator.app.ui.components.phoneKey
import com.fenceestimator.app.ui.jobs.jobMatchesQuery
import java.text.Normalizer

/*
 * Which jobs belong to one customer.
 *
 * There is no customer record: the name, phone and email are written on each
 * job. The rule is the office's (website/js/lib/customer-page.mjs): a shared
 * phone or email counts only when the names have a word in common too, because
 * a company that types its own email for everybody shares it across strangers.
 * What is merely likely is returned apart and never added up.
 */

/** One customer: all their jobs, newest first. */
data class CustomerEntry(val jobs: List<Job>) {
    val newest: Job get() = jobs.first()
    /** Names the row and the screen, also after the list is worked out again. */
    val id: Long get() = newest.id
    val name: String get() = first { it.customerName }
    val phone: String get() = first { it.phone }
    val email: String get() = first { it.email }
    val address: String get() = first { it.address }
    val secondPhone: String get() = first { it.secondPhone.orEmpty() }
    val siteAccess: String get() = first { it.siteAccess.orEmpty() }

    /** Every different spelling on the jobs, the newest first. */
    val phones: List<String> get() = distinct { it.phone }
    val emails: List<String> get() = distinct { it.email }

    /** For the next job. Only when there has been just one: a wrong one sends the crew to the wrong house. */
    val onlyAddress: String
        get() = jobs.filter { it.address.isNotBlank() }.distinctBy { plain(it.address) }.singleOrNull()?.address?.trim().orEmpty()

    private fun first(of: (Job) -> String) = jobs.map(of).firstOrNull { it.isNotBlank() }?.trim().orEmpty()
    private fun distinct(of: (Job) -> String) = jobs.map { of(it).trim() }.filter { it.isNotEmpty() }.distinct()
}

/** Words that say nothing about whose name it is. */
private val NOT_A_NAME = setOf(
    "mr", "mrs", "ms", "dr", "sr", "sra", "mme", "and", "the", "of", "de", "la", "le", "los", "las", "les", "del",
    "des", "du", "et", "llc", "inc", "ltd", "co", "corp", "company", "fence", "fences", "fencing", "new", "lead",
    "customer", "client", "test", "job"
)
private val ACCENTS = Regex("[\\u0300-\\u036f]")
private val NOT_LETTERS = Regex("[^\\p{L}\\p{N}]+")
private val BETWEEN_EMAILS = Regex("[\\s,;<>]+")
private val EMAIL = Regex("[^@]+@[^@]+\\.[^@]+")

private fun plain(s: String) = Normalizer.normalize(s, Normalizer.Form.NFD).replace(ACCENTS, "").lowercase().trim()

private class Keys(val job: Job) {
    val name = plain(job.customerName)
    val words = name.split(NOT_LETTERS).filter { w -> w.length > 1 && w !in NOT_A_NAME && !w.all { it in '0'..'9' } }
    val phone = phoneKey(job.phone)
    val emails = plain(job.email).split(BETWEEN_EMAILS).filter { EMAIL.matches(it) }

    fun sharesContact(o: Keys) = (phone.isNotEmpty() && phone == o.phone) || emails.any { it in o.emails }

    /** Two jobs written down with only a name: one person when the whole name and the address are the same. */
    fun sameWithoutContact(o: Keys) = words.isNotEmpty() && name == o.name && plain(job.address) == plain(o.job.address) &&
        listOf(this, o).all { it.phone.isEmpty() && it.emails.isEmpty() }
}

/** John Smith and John Jones: two full names with only the first name in common are two people. */
private fun onlyFirstNameShared(a: List<String>, b: List<String>): Boolean {
    if (a.size < 2 || b.size < 2 || a[0] != b[0]) return false
    return a.withIndex().none { (i, w) -> b.withIndex().any { (k, v) -> w == v && (i > 0 || k > 0) } }
}

private fun sameName(x: Keys, group: List<Keys>): Boolean {
    val named = group.filter { it.words.isNotEmpty() }
    return named.any { n -> n.words.any { it in x.words } } && named.none { onlyFirstNameShared(it.words, x.words) }
}

private fun entryOf(group: List<Keys>) =
    CustomerEntry(group.map { it.job }.sortedWith(compareByDescending<Job> { it.createdAt }.thenByDescending { it.id }))

/**
 * Every customer on these jobs, by name. Each job is in exactly one entry.
 *
 * A job without a name joins a customer only when its phone or email leads to
 * just one; otherwise it stands on its own, under its number. One with neither
 * a name nor a way to reach anybody is nobody's, and is left to the job list.
 */
fun customerBook(jobs: List<Job>): List<CustomerEntry> {
    val (named, nameless) = jobs.sortedWith(compareByDescending<Job> { it.createdAt }.thenByDescending { it.id })
        .map(::Keys).partition { it.name.isNotEmpty() }

    val groups = mutableListOf<MutableList<Keys>>()
    val left = named.toMutableList()
    while (left.isNotEmpty()) {
        val group = mutableListOf(left.removeAt(0))
        var at = 0
        while (at < group.size) { // it grows: a second phone number leads on to the jobs under it
            val from = group[at++]
            val more = left.iterator()
            while (more.hasNext()) {
                val x = more.next()
                if (x.sameWithoutContact(from) || (x.sharesContact(from) && (x.name == from.name || sameName(x, group)))) {
                    group += x
                    more.remove()
                }
            }
        }
        groups += group
    }

    val known = groups.toList()
    val alone = mutableListOf<MutableList<Keys>>()
    for (x in nameless) {
        if (x.phone.isEmpty() && x.emails.isEmpty()) continue
        val home = known.filter { g -> g.any { it.job.customerName.isNotBlank() && it.sharesContact(x) } }.singleOrNull()
            ?: alone.firstOrNull { g -> g.any { it.sharesContact(x) } }
        if (home != null) home += x else alone += mutableListOf(x)
    }
    return (groups + alone).map(::entryOf)
        .sortedWith(compareBy<CustomerEntry> { it.name.isEmpty() }.thenBy { plain(it.name) }.thenByDescending { it.id })
}

/** Other people's jobs that share a phone, an email or the whole name with this customer. */
fun maybeSameCustomer(entry: CustomerEntry, all: List<Job>): List<Job> {
    val own = entry.jobs.map(::Keys)
    val ids = entry.jobs.map { it.id }.toSet()
    return all.filter { it.id !in ids }.map(::Keys)
        .filter { x -> own.any { it.sharesContact(x) || (x.words.isNotEmpty() && x.name == it.name) } }
        .map { it.job }.sortedByDescending { it.createdAt }
}

/** [priced], a new job at the company's prices, filled in with who it is for. */
internal fun nextJobFor(entry: CustomerEntry, priced: Job): Job = priced.copy(
    customerName = entry.name, phone = entry.phone, email = entry.email, address = entry.onlyAddress,
    // Null stays null: that is a server that does not keep them (Job.siteAccess).
    secondPhone = priced.secondPhone?.let { entry.secondPhone },
    // A gate code belongs to the address, so it comes along only with one.
    siteAccess = priced.siteAccess?.let { if (entry.onlyAddress.isEmpty()) "" else entry.siteAccess }
)

/** The same search as the job list, over every job the customer has. */
internal fun customerMatches(entry: CustomerEntry, query: String): Boolean =
    entry.jobs.any { jobMatchesQuery(it, query) }

/**
 * What this customer still owes, by the home screen's rule: sold jobs, and a
 * cancelled one for the part that was kept. Null while a price is not worked
 * out yet, since a part of the sum would read as the whole.
 */
internal fun customerOwes(entry: CustomerEntry, totals: Map<Long, Double>): Double? =
    entry.jobs.filter { it.isWon || it.cancelledAt != null }.sumOf { job ->
        JobMoney.stillOwed(job, JobMoney.owedAgainst(job, totals[job.id] ?: return null))
    }
