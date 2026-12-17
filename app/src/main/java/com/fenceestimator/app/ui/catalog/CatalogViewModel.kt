package com.fenceestimator.app.ui.catalog

import android.content.Context
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.fenceestimator.app.R
import com.fenceestimator.app.data.Manufacturer
import com.fenceestimator.app.data.MaterialItem
import com.fenceestimator.app.data.PriceChange
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.estimate.ImportMatch
import com.fenceestimator.app.estimate.InvoiceParser
import com.fenceestimator.app.ui.components.UiMessage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class CatalogViewModel(private val repository: Repository) : ViewModel() {
    val catalog: StateFlow<List<MaterialItem>> = repository.observeFullCatalog()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val manufacturers: StateFlow<List<Manufacturer>> = repository.observeManufacturers()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    private val _importMatches = MutableStateFlow<List<ImportMatch>>(emptyList())
    val importMatches: StateFlow<List<ImportMatch>> = _importMatches

    private val _importError = MutableStateFlow<String?>(null)
    val importError: StateFlow<String?> = _importError

    private val _isImporting = MutableStateFlow(false)
    val isImporting: StateFlow<Boolean> = _isImporting

    // saveItem/deleteItem used to fire into viewModelScope unwatched, so a
    // priced catalog item that failed to save (a full disk, a corrupt
    // database) closed its dialog looking saved -- and every estimate that
    // then priced against it would be quietly wrong. Offline is not a
    // failure case for a local Room write; only runCatching actually
    // throwing is.
    private val _message = MutableStateFlow<UiMessage?>(null)
    val message: StateFlow<UiMessage?> = _message

    /** [opened]: the item as the window showed it, so only what was changed in it is saved. */
    fun saveItem(item: MaterialItem, opened: MaterialItem = item) {
        viewModelScope.launch {
            runCatching {
                if (item.id == 0L) repository.saveMaterialItem(item) else repository.updateMaterialItem(item, opened)
            }.onFailure { _message.value = UiMessage(R.string.vm_couldnt_save_catalog_item, listOf(it.message.orEmpty())) }
        }
    }

    fun deleteItem(item: MaterialItem) {
        viewModelScope.launch {
            runCatching { repository.deleteMaterialItem(item) }
                .onFailure { _message.value = UiMessage(R.string.vm_couldnt_delete_catalog_item, listOf(it.message.orEmpty())) }
        }
    }

    /** [written] of the [asked] prices were changed; once [putBack] is set, that many were put back. */
    data class PricesChanged(val written: List<PriceChange>, val asked: Int, val putBack: Int? = null)

    private val _pricesChanged = MutableStateFlow<PricesChanged?>(null)
    /** The last change of many prices, kept until it is closed so it can be put back. */
    val pricesChanged: StateFlow<PricesChanged?> = _pricesChanged

    fun changePrices(changes: List<PriceChange>) {
        viewModelScope.launch {
            runCatching { repository.changePrices(changes) }
                .onSuccess { _pricesChanged.value = PricesChanged(it, changes.size) }
                .onFailure { _message.value = UiMessage(R.string.price_change_failed, listOf(it.message.orEmpty())) }
        }
    }

    /** Puts the old prices back, except where somebody has changed one again since. */
    fun undoPriceChange() {
        val last = _pricesChanged.value ?: return
        if (last.putBack != null) return
        viewModelScope.launch {
            runCatching { repository.changePrices(last.written.map { it.reversed() }) }
                .onSuccess { _pricesChanged.value = last.copy(putBack = it.size) }
                .onFailure { _message.value = UiMessage(R.string.price_change_failed, listOf(it.message.orEmpty())) }
        }
    }

    fun closePriceChange() {
        _pricesChanged.value = null
    }

    private val _isCopyingStartingList = MutableStateFlow(false)
    val isCopyingStartingList: StateFlow<Boolean> = _isCopyingStartingList

    /**
     * The opt-in replacement for the old automatic seed: copies FenceFlowApp's
     * ninety-one starting items into this company's catalog, still labelled
     * as unverified starting prices. Only ever additive -- it never touches
     * a row already here.
     */
    fun copyStartingList() {
        viewModelScope.launch {
            _isCopyingStartingList.value = true
            runCatching { repository.copyFenceFlowStartingCatalog() }
                .onFailure { _message.value = UiMessage(R.string.vm_couldnt_save_catalog_item, listOf(it.message.orEmpty())) }
            _isCopyingStartingList.value = false
        }
    }

    fun importPdf(context: Context, uri: Uri) {
        viewModelScope.launch {
            _isImporting.value = true
            _importError.value = null
            try {
                val text = withContext(Dispatchers.IO) {
                    context.contentResolver.openInputStream(uri)?.use { InvoiceParser.extractText(it) }
                        ?: throw IllegalStateException("Could not open file")
                }
                val parsed = InvoiceParser.parseLineItems(text)
                if (parsed.isEmpty()) {
                    _importError.value = context.getString(R.string.cat_import_no_items)
                }
                _importMatches.value = InvoiceParser.matchAgainstCatalog(parsed, catalog.value)
            } catch (e: InvoiceParser.TooBig) {
                // A SIZE REFUSAL IS NOT "could not read that file". Somebody who
                // picked a 200 MB scan needs to know it was the size, or they
                // try the same file again. The office says the same thing in
                // its own words (ppTooBig).
                android.util.Log.w("CatalogImport", "PDF import refused: too big", e)
                _importError.value = context.getString(R.string.cat_import_too_big)
            } catch (e: InvoiceParser.TooLong) {
                android.util.Log.w("CatalogImport", "PDF import refused: too many pages", e)
                _importError.value = context.getString(R.string.cat_import_too_long, e.pages)
            } catch (e: Exception) {
                // Never the library's own words.
                //
                // This printed the raw exception -- a stack-trace sentence
                // about streams and parsers -- to somebody holding a supplier
                // invoice. What they need to know is whether it is worth
                // trying another file, and that the manual path still exists.
                android.util.Log.w("CatalogImport", "PDF import failed", e)
                _importError.value = context.getString(R.string.cat_import_failed)
            } catch (e: OutOfMemoryError) {
                // AN ERROR IS NOT AN EXCEPTION, and this is the one that was
                // getting through. The known bugs in pdfbox-android 2.0.27.0
                // and Bouncy Castle 1.72 at this parse are allocation bombs,
                // which arrive as OutOfMemoryError -- so `catch (e: Exception)`
                // above let them past and the app died holding a supplier's
                // invoice. Caught here because the document is already out of
                // scope by now and the only state to drop is this import's.
                android.util.Log.w("CatalogImport", "PDF import ran out of memory", e)
                _importError.value = context.getString(R.string.cat_import_too_big)
            } finally {
                _isImporting.value = false
            }
        }
    }

    fun clearImport() {
        _importMatches.value = emptyList()
        _importError.value = null
    }

    fun applyImportSelections(selected: List<ImportMatch>) {
        viewModelScope.launch {
            selected.forEach { match ->
                val existing = match.existingMatch
                if (existing != null) {
                    repository.updateMaterialItem(
                        existing.copy(
                            unitPrice = match.parsed.rate,
                            sourceDoc = com.fenceestimator.app.data.IMPORTED_UNVERIFIED
                        ),
                        opened = existing
                    )
                } else {
                    repository.saveMaterialItem(
                        MaterialItem(
                            category = com.fenceestimator.app.data.MaterialCategory.MISC,
                            name = match.parsed.rawDescription.take(120),
                            unitPrice = match.parsed.rate,
                            taxable = match.parsed.taxable,
                            sourceDoc = com.fenceestimator.app.data.IMPORTED_UNVERIFIED
                        )
                    )
                }
            }
            clearImport()
        }
    }

    /**
     * The explicit "someone at this company looked at this" stamp. Only this
     * clears [com.fenceestimator.app.data.isPlaceholderPrice] for a row --
     * saving other fields in [EditItemDialog] does not, so editing the name
     * of an unverified item does not quietly confirm its price too.
     */
    fun confirmPrice(item: MaterialItem) {
        viewModelScope.launch {
            repository.updateMaterialItem(item.copy(sourceDoc = com.fenceestimator.app.data.CONFIRMED), opened = item)
        }
    }
}
