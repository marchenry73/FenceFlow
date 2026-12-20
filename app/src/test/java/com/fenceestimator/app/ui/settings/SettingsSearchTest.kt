package com.fenceestimator.app.ui.settings

import com.fenceestimator.app.R
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Search in Settings (owner's ideas list, phone business 8). */
class SettingsSearchTest {

    private fun file(p: String) = listOf(File(p), File("../$p")).first { it.exists() }

    /** Every string in one language folder, from all its files, with the XML escapes undone. */
    private fun strings(lang: String): Map<String, String> {
        val dir = file(if (lang == "en") "app/src/main/res/values" else "app/src/main/res/values-$lang")
        val one = Regex("""<string name="([a-zA-Z0-9_]+)"[^>]*>([^<]*)</string>""")
        val out = HashMap<String, String>()
        dir.listFiles { f -> f.name.endsWith(".xml") }!!.forEach { f ->
            one.findAll(f.readText()).forEach { m ->
                out[m.groupValues[1]] = m.groupValues[2]
                    .replace("\\'", "'").replace("\\\"", "\"").replace("&amp;", "&")
            }
        }
        return out
    }

    private fun resName(id: Int): String =
        R.string::class.java.fields.first { it.getInt(null) == id }.name

    /** What the screen searches, built the way SettingsScreen builds it, in one language. */
    private fun searchable(lang: String): List<Pair<SettingsCardId, String>> {
        val s = strings(lang)
        fun t(id: Int) = s[resName(id)] ?: error("$lang has no ${resName(id)}")
        return SettingsCardId.values().map { id ->
            id to listOf(
                t(SettingsSearch.titleRes(id)),
                id.group?.let { t(it.titleRes) }.orEmpty(),
                t(SettingsSearch.searchWordsRes(id))
            ).joinToString(" ")
        }
    }

    @Test
    fun `words are folded - case, accents and punctuation do not count`() {
        assertEquals(listOf("credito", "dano", "l", "equipe"), SettingsSearch.words(" Crédito, DAÑO l’Équipe! "))
        assertEquals(emptyList<String>(), SettingsSearch.words("  ,.- "))
        assertEquals(listOf("main", "d", "oeuvre"), SettingsSearch.words("main-d’Œuvre"))
    }

    @Test
    fun `an empty box keeps every card, in order`() {
        val cards = listOf("a" to "Tax rate", "b" to "Logo")
        assertEquals(listOf("a", "b"), SettingsSearch.matches("", cards))
        assertEquals(listOf("a", "b"), SettingsSearch.matches("   ", cards))
        assertEquals(listOf("a", "b"), SettingsSearch.matches(" ?! ", cards))
    }

    @Test
    fun `every typed word must start a word of the card, in any order`() {
        val cards = listOf("tax" to "Tax rate, markup", "acc" to "Accurate numbers", "pm" to "Zelle, Cash App")
        assertEquals(listOf("tax"), SettingsSearch.matches("rate", cards))
        assertEquals(listOf("tax"), SettingsSearch.matches("mark ta", cards))
        assertEquals(listOf("pm"), SettingsSearch.matches("APP cash", cards))
        // Every word, not any word.
        assertEquals(emptyList<String>(), SettingsSearch.matches("tax zelle", cards))
        // Inside a word is not a match: "rate" is in "accurate".
        assertEquals(emptyList<String>(), SettingsSearch.matches("curate", cards))
        assertEquals(listOf("acc"), SettingsSearch.matches("accur", cards))
    }

    @Test
    fun `real words find the card that holds them, in english, spanish and french`() {
        val expect = mapOf(
            "en" to mapOf(
                "tax" to SettingsCardId.JOB_DEFAULTS, "labour rate" to SettingsCardId.JOB_DEFAULTS,
                "zelle" to SettingsCardId.PAYMENT_METHODS, "dark" to SettingsCardId.APPEARANCE,
                "fingerprint" to SettingsCardId.SECURITY, "logo" to SettingsCardId.BUSINESS_PROFILE,
                "restore" to SettingsCardId.BACKUP, "supplier" to SettingsCardId.ORDERING,
                "clock in" to SettingsCardId.CREW_VIEW, "discount" to SettingsCardId.PRICING_TIERS,
                "cancel" to SettingsCardId.CONTRACT_TERMS, "feet per day" to SettingsCardId.CREW_SPEED,
                "google review" to SettingsCardId.REVIEW_REQUESTS, "csv" to SettingsCardId.EXPORT,
                "dashboard" to SettingsCardId.HOME_SCREEN, "checklist" to SettingsCardId.TOOLS_AND_MATERIALS,
                "employees" to SettingsCardId.ACCOUNT_AND_TEAM, "complaint" to SettingsCardId.HELP_FEEDBACK
            ),
            "es" to mapOf(
                "impuesto" to SettingsCardId.JOB_DEFAULTS, "huella" to SettingsCardId.SECURITY,
                "modo oscuro" to SettingsCardId.APPEARANCE, "proveedor" to SettingsCardId.ORDERING,
                "efectivo" to SettingsCardId.PAYMENT_METHODS, "garantia" to SettingsCardId.CONTRACT_TERMS,
                "descuento" to SettingsCardId.PRICING_TIERS, "respaldo" to SettingsCardId.BACKUP,
                "resena" to SettingsCardId.REVIEW_REQUESTS
            ),
            "fr" to mapOf(
                "taxe" to SettingsCardId.JOB_DEFAULTS, "sombre" to SettingsCardId.APPEARANCE,
                "empreinte" to SettingsCardId.SECURITY, "cheque" to SettingsCardId.PAYMENT_METHODS,
                "fournisseur" to SettingsCardId.ORDERING, "main d oeuvre" to SettingsCardId.JOB_DEFAULTS,
                "remise" to SettingsCardId.PRICING_TIERS, "restaurer" to SettingsCardId.BACKUP,
                "pointer" to SettingsCardId.CREW_VIEW
            )
        )
        val misses = mutableListOf<String>()
        for ((lang, queries) in expect) {
            val cards = searchable(lang)
            for ((q, card) in queries) {
                val found = SettingsSearch.matches(q, cards)
                if (card !in found) misses += "$lang \"$q\" should find $card, found $found"
            }
            assertEquals(lang, emptyList<SettingsCardId>(), SettingsSearch.matches("xyzzy", cards))
        }
        assertEquals(emptyList<String>(), misses)
    }

    @Test
    fun `a group's name finds every card in it`() {
        val found = SettingsSearch.matches("payments", searchable("en"))
        assertTrue(found.toString(), SettingsCardId.PAYMENT_METHODS in found)
        val alerts = SettingsSearch.matches("alerts data", searchable("en"))
        assertEquals(SettingsCardId.values().filter { it.group == SettingsGroup.ALERTS }, alerts)
    }

    @Test
    fun `every card has its words in all three languages, and the empty answer names what was typed`() {
        val en = strings("en").keys.filter { it.startsWith("set_search_") }.toSet()
        assertEquals(SettingsCardId.values().size + 3, en.size)
        for (lang in listOf("es", "fr")) {
            val other = strings(lang)
            assertEquals(lang, en, other.keys.filter { it.startsWith("set_search_") }.toSet())
            assertTrue(lang, other.getValue("set_search_none").contains("%1\$s"))
        }
        assertTrue(strings("en").getValue("set_search_none").contains("%1\$s"))
    }

    @Test
    fun `the screen draws only the cards the search keeps, and hides no heading rule`() {
        val src = file("app/src/main/java/com/fenceestimator/app/ui/settings/SettingsScreen.kt").readText()
        assertTrue(src.contains("val shown = SettingsSearch.matches(query, searchable).toSet()"))
        assertTrue(src.contains("SettingsCardId.values().filter { it.group == group && it in shown }"))
        assertTrue(src.contains("SettingsCardId.values().filter { it.group == null && it in shown }"))
        // The payment card hides itself without money rights; a search must not claim to find it.
        assertTrue(src.contains("it != SettingsCardId.PAYMENT_METHODS || paymentCardDraws"))
    }
}
