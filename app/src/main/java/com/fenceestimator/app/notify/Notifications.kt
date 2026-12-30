package com.fenceestimator.app.notify

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.fenceestimator.app.MainActivity
import com.fenceestimator.app.R

/**
 * One place that actually puts a notification on screen.
 *
 * Deliberately independent of where the trigger came from: today the app's own
 * sync calls this when it spots a change, and a Firebase message handler can
 * call the exact same function later without any of this being rewritten.
 */
object Notifications {

    const val CHANNEL_JOBS = "job_updates"
    const val CHANNEL_CREW = "crew_alerts"

    /** Its own, so chat can be silenced in the phone's settings without silencing job alerts. */
    const val CHANNEL_MESSAGES = "crew_messages"

    /** Which chat a tapped alert opens (CrewChat.keyOrNull checks it on the way back in). */
    const val EXTRA_CHAT = "openChat"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return

        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_JOBS,
                "Job updates",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply { description = "Changes to jobs you're working on" }
        )
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_CREW,
                "Crew alerts",
                NotificationManager.IMPORTANCE_HIGH
            ).apply { description = "New assignments and completed jobs" }
        )
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_MESSAGES,
                context.getString(R.string.chat_title),
                NotificationManager.IMPORTANCE_HIGH
            )
        )
    }

    /**
     * Returns false and does nothing if the user hasn't granted notification
     * permission -- posting without it throws on Android 13+.
     */
    fun show(
        context: Context,
        id: Int,
        title: String,
        body: String,
        channelId: String = CHANNEL_JOBS,
        openChat: String? = null
    ): Boolean {
        if (!hasPermission(context)) return false
        ensureChannels(context)

        val openApp = PendingIntent.getActivity(
            context,
            id,
            Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
                if (openChat != null) putExtra(EXTRA_CHAT, openChat)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(openApp)
            .setAutoCancel(true)
            .build()

        // Checked here as well as at the call sites: any future caller that
        // forgets is a silent SecurityException on Android 13+, and a
        // notification that quietly never fires is the hardest kind of bug to
        // hear about.
        if (!hasPermission(context)) return false
        // CAUGHT BY NAME, not by runCatching.
        //
        // The permission check above is real and is made twice, but it is a
        // check at one moment: POST_NOTIFICATIONS is revocable, so the user
        // can take it away in Settings between that line and this one, and
        // notify() then throws. That race is the whole reason lint
        // (MissingPermission) wants the exception handled explicitly as well
        // as checked for, and it was right that this did not: `runCatching`
        // catches Throwable, which is not the same promise. It also meant an
        // OutOfMemoryError or a cancelled coroutine was being quietly
        // reported as "the notification did not post".
        //
        // The second catch keeps what runCatching was there for -- an OEM
        // notification manager failing in its own way must not take the sync
        // down with it -- without also swallowing Error.
        return try {
            NotificationManagerCompat.from(context).notify(id, notification)
            true
        } catch (permissionRevoked: SecurityException) {
            false
        } catch (managerRefused: RuntimeException) {
            false
        }
    }

    /**
     * Whether anything this app posts can be seen.
     *
     * Before Android 13 there is no permission to ask for, but the person can
     * still switch the app's notifications off in the phone's settings. That
     * read as "allowed": the late-job and Monday alerts were marked as said
     * when nothing showed, and stayed unsaid after the switch went back on.
     */
    fun hasPermission(context: Context): Boolean {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            context,
            android.Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }
}
