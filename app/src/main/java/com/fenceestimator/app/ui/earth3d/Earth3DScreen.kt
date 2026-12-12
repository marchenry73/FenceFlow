package com.fenceestimator.app.ui.earth3d

import android.annotation.SuppressLint
import com.fenceestimator.app.cloud.Map3dViews
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Fullscreen
import androidx.compose.material.icons.filled.FullscreenExit
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.fenceestimator.app.BuildConfig
import com.fenceestimator.app.R
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.ui.components.currentApp

/** What the screen is showing instead of (or on top of) the map. */
private enum class StudioState { LOADING, READY, OFFLINE, NOT_CONFIGURED, PAUSED, NO_WEBVIEW }

private sealed interface JobLookup {
    data object Pending : JobLookup
    data class Done(val job: Job?, val fence: String? = null) : JobLookup
}

/**
 * The 3D Earth view of a job's property: the website's 3D Fence Studio
 * (`website/fence3d.html`) in a WebView. See [Earth3DStudio] for why it is
 * the same page and not a native copy.
 *
 * SHARPNESS. The WebView is left at its natural scale: no `setInitialScale`,
 * no wide viewport, no overview zoom-out. The page's own viewport meta is
 * `width=device-width, initial-scale=1.0`, so one CSS pixel is
 * devicePixelRatio physical pixels and Map3DElement's canvas is drawn at the
 * phone's full resolution. Full Screen hides the app bar and the system
 * bars so the map gets every pixel of the panel. How detailed the imagery
 * is beyond that is Google's photorealistic data for the location.
 *
 * NEVER CRASHES. A phone whose WebView package is missing or mid-update
 * throws on `WebView(context)`; that becomes a message, not a crash. A
 * failed page load (no signal in a back yard) becomes a Try again state.
 * A site with no Maps key tells the app through the bridge, and the app
 * says "not configured" in its own words rather than showing crew the
 * Google Cloud setup steps meant for the owner.
 *
 * SAVE TO JOB is shown, not written: see [Earth3DStudio.parseSaved].
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Earth3DScreen(jobId: Long, onBack: () -> Unit) {
    val app = currentApp()
    val context = LocalContext.current
    // One read, not a flow: the URL is decided once when the page opens, and
    // reloading the 3D map because some unrelated job field synced would
    // throw the user's half-drawn fence away. A job that is gone (deleted
    // elsewhere) or unreadable still opens the studio at its default place:
    // the page's address search needs no job.
    val lookup by produceState<JobLookup>(JobLookup.Pending, jobId) {
        val found = runCatching { app.repository.getJob(jobId) }.getOrNull()
        val fence = runCatching {
            Earth3DStudio.fenceJson(found, app.repository.getFenceRuns(jobId), app.repository.getSiteMarkers(jobId))
        }.getOrNull()
        value = JobLookup.Done(found, fence)
    }
    val job = (lookup as? JobLookup.Done)?.job
    val fence = (lookup as? JobLookup.Done)?.fence
    val jobLoaded = lookup is JobLookup.Done

    var state by remember { mutableStateOf(StudioState.LOADING) }
    // READY only ever replaces LOADING. The page reports "no key" while it is
    // still loading, and onPageFinished arrives after that; letting READY
    // through would cover the not-configured notice with a blank page.
    val onState: (StudioState) -> Unit = { next ->
        if (next != StudioState.READY || state == StudioState.LOADING) state = next
    }
    var measured by remember { mutableStateOf<Earth3DStudio.Measured?>(null) }
    var fullScreen by remember { mutableStateOf(false) }
    var webView by remember { mutableStateOf<WebView?>(null) }

    ImmersiveMode(enabled = fullScreen)

    BackHandler {
        if (fullScreen) fullScreen = false else onBack()
    }

    val url = remember(job, jobLoaded) {
        Earth3DStudio.url(BuildConfig.IS_DEV_BACKEND, job?.siteLat, job?.siteLon, job?.address.orEmpty())
    }

    Scaffold(
        topBar = {
            if (!fullScreen) {
                TopAppBar(
                    title = { Text(stringResource(R.string.earth3d_title)) },
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.earth3d_back))
                        }
                    },
                    actions = {
                        if (state == StudioState.READY) {
                            IconButton(onClick = { fullScreen = true }) {
                                Icon(Icons.Filled.Fullscreen, contentDescription = stringResource(R.string.earth3d_full_screen))
                            }
                        }
                    }
                )
            }
        }
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            if (jobLoaded && state != StudioState.NO_WEBVIEW) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { ctx ->
                        val created = runCatching { WebView(ctx) }.getOrNull()
                        if (created == null) {
                            state = StudioState.NO_WEBVIEW
                            View(ctx)
                        } else {
                            // Without this the view wraps its content, the page
                            // is told it has no height, and every "100%" in it
                            // is zero: the map ran on a blank screen.
                            created.layoutParams = ViewGroup.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.MATCH_PARENT
                            )
                            configure(
                                created,
                                fence = fence,
                                onState = onState,
                                onMeasured = { measured = it },
                                openOutside = { link -> openInBrowser(context, link) }
                            )
                            webView = created
                            created.loadUrl(url)
                            created
                        }
                    },
                    // Leaving the screen frees the page, its GPU canvas and
                    // the bridge, rather than waiting for the garbage collector.
                    onRelease = { view ->
                        (view as? WebView)?.let { wv ->
                            wv.removeJavascriptInterface(BRIDGE_NAME)
                            wv.stopLoading()
                            wv.destroy()
                        }
                        webView = null
                    }
                )
            }

            when (state) {
                StudioState.LOADING -> LinearProgressIndicator(Modifier.fillMaxWidth().align(Alignment.TopCenter))
                StudioState.READY -> Unit
                StudioState.OFFLINE -> Notice(
                    title = stringResource(R.string.earth3d_offline_title),
                    body = stringResource(R.string.earth3d_offline_body),
                    action = stringResource(R.string.earth3d_retry),
                    onAction = {
                        state = StudioState.LOADING
                        webView?.loadUrl(url)
                    }
                )
                StudioState.NOT_CONFIGURED -> Notice(
                    title = stringResource(R.string.earth3d_not_configured_title),
                    body = stringResource(R.string.earth3d_not_configured_body),
                    action = stringResource(R.string.earth3d_back),
                    onAction = onBack
                )
                // This month's free Google 3D views are used up: the page
                // refused to load the map (supabase_map3d_cap.sql). Not a
                // connection problem, so no retry button.
                StudioState.PAUSED -> Notice(
                    title = stringResource(R.string.earth3d_paused_title),
                    body = stringResource(R.string.earth3d_paused_body),
                    action = stringResource(R.string.earth3d_back),
                    onAction = onBack
                )
                StudioState.NO_WEBVIEW -> Notice(
                    title = stringResource(R.string.earth3d_offline_title),
                    body = stringResource(R.string.earth3d_no_webview),
                    action = stringResource(R.string.earth3d_back),
                    onAction = onBack
                )
            }

            measured?.let { m ->
                Card(
                    Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(12.dp)
                ) {
                    Column(Modifier.padding(16.dp)) {
                        Text(
                            stringResource(R.string.earth3d_measured, m.feetText, m.points, m.gates),
                            style = MaterialTheme.typography.bodyMedium
                        )
                        TextButton(onClick = { measured = null }, modifier = Modifier.align(Alignment.End)) {
                            Text(stringResource(R.string.earth3d_dismiss))
                        }
                    }
                }
            }

            if (fullScreen) {
                IconButton(
                    onClick = { fullScreen = false },
                    modifier = Modifier.align(Alignment.TopEnd).statusBarsPadding().padding(8.dp),
                    colors = IconButtonDefaults.iconButtonColors(containerColor = Color.Black.copy(alpha = 0.45f), contentColor = Color.White)
                ) {
                    Icon(Icons.Filled.FullscreenExit, contentDescription = stringResource(R.string.earth3d_exit_full_screen))
                }
            }
        }
    }
}

@Composable
private fun Notice(title: String, body: String, action: String, onAction: () -> Unit) {
    Box(
        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).padding(24.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
            Text(
                body,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(4.dp))
            Button(onClick = onAction) { Text(action) }
        }
    }
}

/**
 * Hides the status and navigation bars while [enabled], and puts them back
 * when it is switched off or the screen leaves. A swipe from the edge shows
 * them briefly, which is Android's standard for immersive content.
 */
@Composable
private fun ImmersiveMode(enabled: Boolean) {
    val view = LocalView.current
    DisposableEffect(enabled) {
        val window = view.context.findActivity()?.window
        val controller = window?.let { WindowCompat.getInsetsController(it, view) }
        if (enabled && controller != null) {
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        }
        onDispose { controller?.show(WindowInsetsCompat.Type.systemBars()) }
    }
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

private fun openInBrowser(context: Context, url: String) {
    runCatching {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}

/** The name the page looks for: `window.AndroidFence3D` in fence3d.html. */
private const val BRIDGE_NAME = "AndroidFence3D"

@SuppressLint("SetJavaScriptEnabled")
private fun configure(
    webView: WebView,
    fence: String?,
    onState: (StudioState) -> Unit,
    onMeasured: (Earth3DStudio.Measured) -> Unit,
    openOutside: (String) -> Unit
) {
    val main = Handler(Looper.getMainLooper())
    webView.settings.apply {
        javaScriptEnabled = true
        // The page keeps a drawing in localStorage when it has nowhere to send it.
        domStorageEnabled = true
        // Natural scale, so the map renders at the phone's full pixel ratio.
        // These are the defaults; set explicitly so nobody "fixes" them.
        useWideViewPort = false
        loadWithOverviewMode = false
        builtInZoomControls = false
        setSupportZoom(false)
        allowFileAccess = false
        allowContentAccess = false
        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        setSupportMultipleWindows(false)
    }
    webView.setBackgroundColor(android.graphics.Color.BLACK)

    webView.addJavascriptInterface(object {
        /** The fence drawn on this job, for the page to show in the yard. */
        @JavascriptInterface
        fun getJobFence(): String = fence ?: "null"

        /** The page's Save to Job. Called on a WebView binder thread. */
        @JavascriptInterface
        fun onSaveFenceLayout(json: String?) {
            val m = Earth3DStudio.parseSaved(json) ?: return
            main.post { onMeasured(m) }
        }

        /**
         * The page could not start the map. "no-key" means the site has no
         * Maps key yet; "limit" means this month's free 3D views are used up;
         * anything else (the Google script failed to load) is
         * treated as a connection problem the user can retry.
         */
        /**
         * Google's 3D map is up: one open to count against the free monthly
         * allowance (cloud/Map3dViews.kt). Called on a WebView binder thread;
         * Map3dViews does its own work off it.
         */
        @JavascriptInterface
        fun onMapStarted() {
            Map3dViews.record()
        }

        @JavascriptInterface
        fun onSetupNeeded(reason: String?) {
            main.post {
                onState(
                    when (reason) {
                        "no-key" -> StudioState.NOT_CONFIGURED
                        "limit" -> StudioState.PAUSED
                        else -> StudioState.OFFLINE
                    }
                )
            }
        }
    }, BRIDGE_NAME)

    webView.webChromeClient = WebChromeClient()
    webView.webViewClient = object : WebViewClient() {
        private var failed = false

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!request.isForMainFrame) return false
            val target = request.url.toString()
            if (Earth3DStudio.isStudioUrl(target)) return false
            openOutside(target)
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
            failed = false
            onState(StudioState.LOADING)
        }

        override fun onPageFinished(view: WebView, url: String?) {
            // onSetupNeeded may already have replaced READY; never undo it.
            if (!failed) onState(StudioState.READY)
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) {
                failed = true
                onState(StudioState.OFFLINE)
            }
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
            if (request.isForMainFrame && errorResponse.statusCode >= 400) {
                failed = true
                onState(StudioState.OFFLINE)
            }
        }
    }
}
