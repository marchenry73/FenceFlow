package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.MaterialItem
import com.fenceestimator.app.data.PricingTier
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject

/*
 * Which columns of a catalog item or a pricing tier this phone changed since it
 * and the cloud last both held the same copy (MaterialItem.cloudBase,
 * PricingTier.cloudBase).
 *
 * The phone used to send the whole row whenever its clock said its copy was the
 * newer one, and to take the whole cloud row whenever the cloud's clock said so.
 * So a price changed on the phone and a name changed in the office in between
 * could not both survive: whichever side was later by the clock put the other
 * side's column back. Now only the columns changed here go up, as a PATCH, and
 * the fetch leaves exactly those alone. The same column changed on both sides:
 * the phone's goes up last and stands, as for suppliers and the crew list.
 *
 * A row with no mark (from before the column, or after the money door wiped the
 * prices) is handled exactly as before, by the clock, until a fetch finds the
 * two copies equal and writes the mark.
 */

/** Not content: who it belongs to, which row it is, and the server's clock. */
private val NOT_CONTENT = setOf("company_id", "sync_id", "updated_at")

/** Said out loud when empty, so clearing one counts as a change. */
private val CATALOG_NULLABLE = listOf("covers_ft", "manufacturer_sync_id", "height_ft")

private const val SUPPLIER = "manufacturer_sync_id"

/** The columns of a catalog row as they are sent. */
internal fun catalogSnapshot(row: CloudMaterialItem): JsonObject {
    val encoded = SyncJson.encodeToJsonElement(CloudMaterialItem.serializer(), row).jsonObject
    return JsonObject(CATALOG_NULLABLE.associateWith { JsonNull } + encoded.filterKeys { it !in NOT_CONTENT })
}

/** This phone's item as the cloud would hold it. The supplier by its sync id: a Room id means nothing elsewhere. */
internal fun MaterialItem.toCloudItem(companyId: String, supplierSyncId: String?) = CloudMaterialItem(
    companyId, syncId, name, category.name, role.name,
    fenceType.name, colorOrFinish, unit, unitPrice,
    taxable, coversFt, isActive, sourceDoc,
    heightFt = heightFt
).copy(manufacturerSyncId = supplierSyncId)

internal fun catalogSnapshot(item: MaterialItem, supplierSyncById: Map<Long, String>): JsonObject =
    catalogSnapshot(item.toCloudItem("", item.manufacturerId?.let { supplierSyncById[it] }))

/** The columns of a tier as they are sent. */
internal fun tierSnapshot(row: CloudPricingTier): JsonObject =
    SyncJson.encodeToJsonElement(CloudPricingTier.serializer(), row).jsonObject.filterKeys { it !in NOT_CONTENT }
        .let(::JsonObject)

internal fun PricingTier.toCloudTier(companyId: String) = CloudPricingTier(
    companyId, syncId, name, laborRatePerFt, laborFlatFee, markupPercent, discountPercent, sortOrder
)

internal fun tierSnapshot(tier: PricingTier): JsonObject = tierSnapshot(tier.toCloudTier(""))

/** Null for no mark, an empty one, or one that does not parse: all mean "cannot tell". */
private fun baseOf(stored: String?): JsonObject? = decodeSnapshot(stored)?.takeIf { it.isNotEmpty() }

/** Only columns the mark knew: one added by a later version is not an edit. */
private fun changedAgainst(base: JsonObject, now: JsonObject): MutableSet<String> =
    now.keys.filterTo(HashSet()) { it in base && now[it] != base[it] }

private fun JsonObject.supplier(): String? = (this[SUPPLIER] as? JsonPrimitive)?.contentOrNull

/**
 * The columns of [item] changed here and not yet taken by the cloud. Null when
 * this phone cannot tell, and then the clock decides as it always did.
 *
 * The supplier is not counted as changed while the cloud names one this phone
 * does not hold: the phone cannot have chosen against a supplier it cannot see,
 * and sending its own would erase the office's link (the same reading as
 * [catalogSupplierSay]). Once that supplier arrives, the next fetch sets it.
 */
internal fun catalogChangedHere(item: MaterialItem, supplierSyncById: Map<Long, String>): Set<String>? {
    val base = baseOf(item.cloudBase) ?: return null
    val now = catalogSnapshot(item, supplierSyncById)
    val changed = changedAgainst(base, now)
    val cloudSupplier = base.supplier()
    if (cloudSupplier != null && cloudSupplier !in supplierSyncById.values) changed -= SUPPLIER
    return changed
}

internal fun tierChangedHere(tier: PricingTier): Set<String>? {
    val base = baseOf(tier.cloudBase) ?: return null
    return changedAgainst(base, tierSnapshot(tier))
}

/** What to send for a row the cloud holds: the [changed] columns of [snapshot], or null for none. */
internal fun patchOf(snapshot: JsonObject, changed: Set<String>?): JsonObject? =
    if (changed.isNullOrEmpty()) null else JsonObject(snapshot.filterKeys { it in changed })

/**
 * The mark once the cloud took [sent]. Typed over meanwhile, the newer value
 * still differs from it and goes up next. No mark stays no mark.
 */
internal fun baseAfterSending(stored: String?, sent: JsonObject): String? =
    baseOf(stored)?.let { encodeSnapshot(JsonObject(it + sent)) } ?: stored

/** This item with the [columns] named taken from [from]. */
internal fun MaterialItem.takeColumns(from: MaterialItem, columns: Set<String>): MaterialItem {
    fun <T> pick(column: String, of: (MaterialItem) -> T): T = of(if (column in columns) from else this)
    return copy(
        name = pick("name") { it.name },
        category = pick("category") { it.category },
        role = pick("role") { it.role },
        fenceType = pick("fence_type") { it.fenceType },
        colorOrFinish = pick("color_or_finish") { it.colorOrFinish },
        unit = pick("unit") { it.unit },
        unitPrice = pick("unit_price") { it.unitPrice },
        taxable = pick("taxable") { it.taxable },
        coversFt = pick("covers_ft") { it.coversFt },
        isActive = pick("is_active") { it.isActive },
        sourceDoc = pick("source_doc") { it.sourceDoc },
        manufacturerId = pick(SUPPLIER) { it.manufacturerId },
        heightFt = pick("height_ft") { it.heightFt }
    )
}

internal fun PricingTier.takeColumns(from: PricingTier, columns: Set<String>): PricingTier {
    fun <T> pick(column: String, of: (PricingTier) -> T): T = of(if (column in columns) from else this)
    return copy(
        name = pick("name") { it.name },
        laborRatePerFt = pick("labor_rate_per_ft") { it.laborRatePerFt },
        laborFlatFee = pick("labor_flat_fee") { it.laborFlatFee },
        markupPercent = pick("markup_percent") { it.markupPercent },
        discountPercent = pick("discount_percent") { it.discountPercent },
        sortOrder = pick("sort_order") { it.sortOrder }
    )
}

/**
 * The item to keep when the cloud's copy arrives and this phone holds a mark.
 * [cloud] is [mine] with every cloud value written over it; what was changed
 * here and not sent yet stays. The clock moves to the cloud's only when nothing
 * is left to send, so a phone with no mark later still sees its edit as newer.
 */
internal fun catalogKeepingEdits(
    mine: MaterialItem,
    cloud: MaterialItem,
    cloudRow: CloudMaterialItem,
    supplierSyncById: Map<Long, String>
): MaterialItem {
    val kept = catalogChangedHere(mine, supplierSyncById).orEmpty()
    // The two agreed on a supplier before (that is what the mark says), so a
    // cloud row with none means the office cleared it, not "never uploaded".
    val theirs = if (cloudRow.manufacturerSyncId == null) cloud.copy(manufacturerId = null) else cloud
    // The mark is the cloud's row AS THIS PHONE CAN HOLD IT. A category only a
    // newer version knows is MISC here, and a supplier that has not arrived yet
    // is still the old one: measured against the raw row, either would read as
    // a change made here and be sent over the office's.
    return theirs.takeColumns(mine, kept).copy(
        lastUpdated = if (kept.isEmpty()) cloudRow.updatedAtMillis() else mine.lastUpdated,
        cloudBase = encodeSnapshot(catalogSnapshot(theirs, supplierSyncById))
    )
}

internal fun tierKeepingEdits(mine: PricingTier, cloud: PricingTier, cloudRow: CloudPricingTier): PricingTier {
    val kept = tierChangedHere(mine).orEmpty()
    return cloud.takeColumns(mine, kept).copy(
        updatedAt = if (kept.isEmpty()) cloudRow.updatedAtMillis() else mine.updatedAt,
        cloudBase = encodeSnapshot(tierSnapshot(cloudRow))
    )
}

/** The columns a person left as their window showed them. */
private fun untouched(typed: JsonObject, opened: JsonObject): Set<String> =
    typed.keys.filterTo(HashSet()) { typed[it] == opened[it] }

/**
 * A person's save of [this] over [now], the row as it is at that moment. What
 * they changed since [opened], the copy their window showed, is theirs; the
 * rest comes from [now], because a sync may have moved it under the window.
 * The sync's own bookkeeping (id, mark, clock) is always the row's, not the
 * window's.
 *
 * A price and the word on where it came from go together: "Confirmed", ticked
 * beside a price that has changed since, would vouch for one nobody looked at.
 */
internal fun MaterialItem.savedOver(now: MaterialItem?, opened: MaterialItem, supplierSyncById: Map<Long, String>): MaterialItem {
    if (now == null) return this
    val left = untouched(catalogSnapshot(this, supplierSyncById), catalogSnapshot(opened, supplierSyncById)).toMutableSet()
    if ("unit_price" in left && now.unitPrice != opened.unitPrice) left += "source_doc"
    return takeColumns(now, left).copy(syncId = now.syncId, cloudBase = now.cloudBase, lastUpdated = now.lastUpdated)
}

internal fun PricingTier.savedOver(now: PricingTier?, opened: PricingTier): PricingTier {
    if (now == null) return this
    return takeColumns(now, untouched(tierSnapshot(this), tierSnapshot(opened)))
        .copy(syncId = now.syncId, cloudBase = now.cloudBase, updatedAt = now.updatedAt)
}

/** The mark to write when the phone's copy and the cloud's are found equal; null to leave things alone. */
internal fun catalogBaseIfEqual(item: MaterialItem, cloudRow: CloudMaterialItem, supplierSyncById: Map<Long, String>): String? {
    if (item.cloudBase != null) return null
    val theirs = catalogSnapshot(cloudRow)
    return if (catalogSnapshot(item, supplierSyncById) == theirs) encodeSnapshot(theirs) else null
}

internal fun tierBaseIfEqual(tier: PricingTier, cloudRow: CloudPricingTier): String? {
    if (tier.cloudBase != null) return null
    val theirs = tierSnapshot(cloudRow)
    return if (tierSnapshot(tier) == theirs) encodeSnapshot(theirs) else null
}
