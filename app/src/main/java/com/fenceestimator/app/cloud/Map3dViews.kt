package com.fenceestimator.app.cloud

import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.postgrest.postgrest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * ONE GOOGLE 3D VIEW STARTED ON THIS PHONE.
 *
 * The 3D page (website/fence3d.html) holds no session, so it cannot count
 * itself: once Google's map is up it calls the bridge's onMapStarted, and this
 * records the open for the signed-in company (supabase_map3d_views.sql). The
 * office's Reports show the month's opens against Google's free allowance.
 *
 * Fire and forget, on its own scope: leaving the 3D screen straight away must
 * not cancel the count, and a count that fails (offline, signed out) must
 * never reach the map. The server ignores a repeat within 10 seconds.
 */
object Map3dViews {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    fun record() {
        scope.launch {
            runCatching {
                if (SupabaseModule.client.auth.currentSessionOrNull() == null) return@runCatching
                SupabaseModule.client.postgrest
                    .rpc("record_map3d_view", buildJsonObject { put("p_source", "app") })
            }
        }
    }
}
