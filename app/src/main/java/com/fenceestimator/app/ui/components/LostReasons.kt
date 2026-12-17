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
 * Why a quote was lost: the office's list, with the same stored words
 * (LOST_REASONS in website/js/lib/lost-reasons.mjs; LostReasonsTest holds the
 * two together). Stored in English whatever the app's language, because the
 * report counts by them; only the label is translated.
 */
object LostReasons {
    val LISTED: List<Pair<String, Int>> = listOf(
        "Price too high" to R.string.lost_price,
        "Chose another company" to R.string.lost_other,
        "Postponed" to R.string.lost_later,
        "No answer" to R.string.lost_no_answer,
        "HOA or permit" to R.string.lost_rules,
        "We turned it down" to R.string.lost_us,
        "Another reason" to R.string.lost_else,
    )

    /** Two values with the same key are one reason. */
    fun key(value: String): String = LeadSources.key(value)

    /** The words to show for a stored value, or null to show it as it is. */
    @StringRes
    fun labelRes(value: String): Int? {
        val k = key(value)
        if (k.isEmpty()) return R.string.lost_not_recorded
        return LISTED.firstOrNull { key(it.first) == k }?.second
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LostReasonField(value: String, onChange: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
        OutlinedTextField(
            value = LostReasons.labelRes(value)?.let { stringResource(it) } ?: value,
            onValueChange = {}, readOnly = true,
            label = { Text(stringResource(R.string.field_lost_reason)) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier.fillMaxWidth().menuAnchor()
        )
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            (listOf("" to R.string.lost_not_recorded) + LostReasons.LISTED).forEach { (stored, label) ->
                DropdownMenuItem(text = { Text(stringResource(label)) }, onClick = {
                    expanded = false
                    onChange(stored)
                })
            }
        }
    }
}
