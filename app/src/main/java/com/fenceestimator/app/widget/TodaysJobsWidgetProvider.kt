package com.fenceestimator.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.fenceestimator.app.FenceEstimatorApp
import com.fenceestimator.app.MainActivity
import com.fenceestimator.app.R
import com.fenceestimator.app.estimate.JobSchedule
import com.fenceestimator.app.ui.components.wordsIn
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

class TodaysJobsWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        // Android refreshes widgets right after this app is updated -- one of
        // the ways the process gets started mid-replace, when the database may
        // not load (FenceEstimatorApp.startIfPossible). Reading it then would
        // throw on a background thread and take the process down; the widget
        // keeps what it last showed and the next refresh fills it in.
        val app = context.applicationContext as FenceEstimatorApp
        if (!app.started) return
        val pendingResult = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val startOfDay = Calendar.getInstance().apply {
                    set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
                }.timeInMillis
                val endOfDay = JobSchedule.addDays(startOfDay, 1)
                val jobs = app.repository.getJobsScheduledBetween(startOfDay, endOfDay)
                val timeFormat = SimpleDateFormat("h:mm a", Locale.US)
                // The app's own language setting, which the phone's home screen knows nothing about.
                val words = context.wordsIn(app.settingsStore.profile.first().language)

                val text = if (jobs.isEmpty()) {
                    words.getString(R.string.widget_none)
                } else {
                    jobs.joinToString("\n") { job ->
                        val time = job.scheduledDate?.takeIf { JobSchedule.hasStartTime(it) }?.let { timeFormat.format(it) } ?: ""
                        "$time  ${job.customerName.ifBlank { words.getString(R.string.jobs_untitled) }}\n${job.address}".trim()
                    }
                }

                val openAppIntent = Intent(context, MainActivity::class.java)
                val pendingIntent = PendingIntent.getActivity(
                    context, 0, openAppIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )

                for (widgetId in appWidgetIds) {
                    val views = RemoteViews(context.packageName, R.layout.widget_todays_jobs)
                    views.setTextViewText(R.id.widget_title, words.getString(R.string.widget_title_count, jobs.size))
                    views.setTextViewText(R.id.widget_jobs, text)
                    views.setOnClickPendingIntent(R.id.widget_jobs, pendingIntent)
                    views.setOnClickPendingIntent(R.id.widget_title, pendingIntent)
                    appWidgetManager.updateAppWidget(widgetId, views)
                }
            } finally {
                pendingResult.finish()
            }
        }
    }
}
