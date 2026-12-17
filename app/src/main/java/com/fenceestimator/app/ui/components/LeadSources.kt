package com.fenceestimator.app.ui.components

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.fenceestimator.app.R

/**
 * Where a customer heard about the company: the office's list, with the same
 * stored words (REFERRAL_SOURCES in dashboard.html; LeadSourcesTest holds the
 * two together).
 *
 * The stored value is English whatever the app's language, because jobs are
 * grouped by it. Only the label is translated. The column stays free text:
 * a value that is not on the list is kept and shown as typed.
 */
object LeadSources {
    val LISTED: List<Pair<String, Int>> = listOf(
        "Website" to R.string.lead_website,
        "Google search" to R.string.lead_google,
        "Facebook" to R.string.lead_facebook,
        "Instagram" to R.string.lead_instagram,
        "Nextdoor" to R.string.lead_nextdoor,
        "Customer referral" to R.string.lead_customer_referral,
        "Repeat customer" to R.string.lead_repeat,
        "Yard sign" to R.string.lead_yard_sign,
        "Truck or trailer" to R.string.lead_truck,
        "Lead service" to R.string.lead_service,
        "Builder or contractor" to R.string.lead_builder,
        "Realtor" to R.string.lead_realtor,
        "HOA or property manager" to R.string.lead_hoa,
    )

    /** What the office's import writes on the jobs it makes. Never offered. */
    private const val IMPORTED = "Imported"

    private val SPACES = Regex("\\s+")

    fun tidy(value: String): String = value.trim().replace(SPACES, " ")

    /** Two values with the same key are one source. The office's sourceKey(). */
    fun key(value: String): String = tidy(value).lowercase(java.util.Locale.ROOT)

    /** The words to show for a stored value, or null to show it as typed. */
    @StringRes
    fun labelRes(value: String): Int? {
        val k = key(value)
        if (k.isEmpty()) return R.string.lead_not_recorded
        return LISTED.firstOrNull { key(it.first) == k }?.second
            ?: R.string.lead_imported.takeIf { k == key(IMPORTED) }
    }
}

/**
 * The list, and "Something else" for what is not on it. Choosing that clears
 * a listed answer and opens the box; what is typed there is what is stored.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LeadSourceField(stableKey: Any, value: String, onChange: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    var typing by remember(stableKey) { mutableStateOf(false) }
    val known = LeadSources.labelRes(value)
    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
        OutlinedTextField(
            value = known?.let { stringResource(it) } ?: LeadSources.tidy(value),
            onValueChange = {}, readOnly = true,
            label = { Text(stringResource(R.string.field_referral)) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier.fillMaxWidth().menuAnchor()
        )
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            (listOf("" to R.string.lead_not_recorded) + LeadSources.LISTED).forEach { (stored, label) ->
                DropdownMenuItem(text = { Text(stringResource(label)) }, onClick = {
                    expanded = false
                    typing = false
                    onChange(stored)
                })
            }
            DropdownMenuItem(text = { Text(stringResource(R.string.lead_other)) }, onClick = {
                expanded = false
                typing = true
                if (known != null && value.isNotEmpty()) onChange("")
            })
        }
    }
    if (typing || known == null) DraftTextField(
        stableKey = stableKey, initialValue = value, label = stringResource(R.string.lead_other_label),
        modifier = Modifier.fillMaxWidth()
    ) {
        // Typing one's way to a listed word must not take the box away mid-word.
        typing = true
        onChange(it)
    }
}
