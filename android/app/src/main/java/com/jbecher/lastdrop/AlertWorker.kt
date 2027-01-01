package com.jbecher.lastdrop

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Hunting alerts in the background, every few hours, using the same free forecast as the app (Open-Meteo).
 * The app sends its settings (place, stands and their good winds) through MainActivity.Bridge.setAlerts.
 * It notifies at most once per sunrise/sunset about a good sit (cold snap, pressure climbing after a front,
 * storm just ended, plus which stands have the right wind) and once a day about thunderstorms.
 */
class AlertWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {

    companion object {
        private const val WORK = "hunt-alerts"
        private const val CHANNEL = "hunt"

        fun schedule(ctx: Context) {
            val req = PeriodicWorkRequestBuilder<AlertWorker>(3, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req)
        }

        fun cancel(ctx: Context) = WorkManager.getInstance(ctx).cancelUniqueWork(WORK)

        private val CARD = mapOf("N" to 0.0, "NE" to 45.0, "E" to 90.0, "SE" to 135.0, "S" to 180.0, "SW" to 225.0, "W" to 270.0, "NW" to 315.0)
        private val NAMES = arrayOf("N", "NE", "E", "SE", "S", "SW", "W", "NW")
        private fun angDiff(a: Double, b: Double): Double { val d = abs(((a - b) % 360 + 360) % 360); return if (d > 180) 360 - d else d }
        private fun card(d: Double) = NAMES[((((d % 360) + 360) % 360) / 45.0).roundToInt() % 8]
    }

    private fun arr(a: JSONArray) = DoubleArray(a.length()) { if (a.isNull(it)) Double.NaN else a.getDouble(it) }

    override fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences("alerts", Context.MODE_PRIVATE)
        val cfg = try { JSONObject(prefs.getString("config", null) ?: return Result.success()) } catch (e: Exception) { return Result.success() }
        if (!cfg.optBoolean("enabled") || cfg.isNull("lat") || cfg.isNull("lng")) return Result.success()
        val lat = cfg.getDouble("lat"); val lng = cfg.getDouble("lng"); val metric = cfg.optBoolean("metric")

        val url = String.format(Locale.US,
            "https://api.open-meteo.com/v1/forecast?latitude=%.4f&longitude=%.4f" +
            "&hourly=temperature_2m,pressure_msl,precipitation,wind_speed_10m,wind_direction_10m,weather_code" +
            "&daily=sunrise,sunset&timezone=auto&timeformat=unixtime&forecast_days=3&past_days=1" +
            "&temperature_unit=%s&wind_speed_unit=%s", lat, lng, if (metric) "celsius" else "fahrenheit", if (metric) "kmh" else "mph")
        val body = try {
            val c = URL(url).openConnection() as HttpURLConnection
            c.connectTimeout = 15000; c.readTimeout = 15000
            c.inputStream.bufferedReader().use { it.readText() }
        } catch (e: Exception) { return Result.retry() }

        try {
            val j = JSONObject(body)
            val tz = TimeZone.getTimeZone(j.optString("timezone", TimeZone.getDefault().id))
            val fmt = SimpleDateFormat("h:mm a", Locale.getDefault()).apply { timeZone = tz }
            val day = SimpleDateFormat("EEE", Locale.getDefault()).apply { timeZone = tz }
            val h = j.getJSONObject("hourly"); val d = j.getJSONObject("daily")
            val t = arr(h.getJSONArray("time")); val temp = arr(h.getJSONArray("temperature_2m"))
            val pres = arr(h.getJSONArray("pressure_msl")); val rain = arr(h.getJSONArray("precipitation"))
            val wind = arr(h.getJSONArray("wind_speed_10m")); val dir = arr(h.getJSONArray("wind_direction_10m"))
            val code = arr(h.getJSONArray("weather_code"))
            val now = System.currentTimeMillis() / 1000.0

            // next sunrise or sunset at least an hour away, within 36 h
            val events = mutableListOf<Pair<Double, String>>()
            val sr = arr(d.getJSONArray("sunrise")); val ss = arr(d.getJSONArray("sunset"))
            for (i in sr.indices) { events.add(sr[i] to "sunrise"); events.add(ss[i] to "sunset") }
            val next = events.filter { it.first > now + 3600 && it.first < now + 36 * 3600 }.minByOrNull { it.first }
            val notes = mutableListOf<String>()

            if (next != null) {
                val k = t.indices.minByOrNull { abs(t[it] - next.first) } ?: -1
                if (k >= 24) {
                    val drop = if (metric) 5.5 else 10.0
                    val dT = temp[k] - temp[k - 24]
                    if (dT <= -drop) notes.add("${(-dT).roundToInt()}° colder than the day before")
                    val window = (maxOf(0, k - 12)..k).map { pres[it] }
                    if (pres[k] - pres[k - 3] >= 1 && pres[k] - window.min() >= 3) notes.add("pressure climbing after a front")
                    if ((k - 4 until k).any { rain[it] >= 1.0 } && rain[k] < 0.2) notes.add("storm just ended, deer get up to feed")
                    if (notes.isNotEmpty()) {
                        val whenTxt = "${day.format(Date((next.first * 1000).toLong()))} ${next.second} (${fmt.format(Date((next.first * 1000).toLong()))})"
                        val title = "Good sit: $whenTxt"
                        val stands = cfg.optJSONArray("stands") ?: JSONArray()
                        val good = (0 until stands.length()).map { stands.getJSONObject(it) }.filter { s ->
                            val w = s.optJSONArray("winds") ?: JSONArray()
                            (0 until w.length()).any { angDiff(CARD[w.getString(it)] ?: 0.0, dir[k]) <= 30 }
                        }.map { it.optString("name", "Stand") }
                        val windTxt = "Wind ${card(dir[k])} ${wind[k].roundToInt()} ${if (metric) "km/h" else "mph"}"
                        notes.add(if (good.isNotEmpty()) "$windTxt: right wind for ${good.joinToString(", ")}" else windTxt)
                        val key = "sit-${next.first.toLong()}"
                        if (!prefs.getBoolean(key, false)) { notify(1, title, notes.joinToString(" · ").replaceFirstChar { it.uppercase() }); prefs.edit().putBoolean(key, true).apply() }
                    }
                }
            }

            // thunderstorms in the next 12 h
            val storm = t.indices.firstOrNull { t[it] > now && t[it] < now + 12 * 3600 && code[it] >= 95 }
            if (storm != null) {
                val key = "storm-" + SimpleDateFormat("yyyyMMdd", Locale.US).apply { timeZone = tz }.format(Date((t[storm] * 1000).toLong()))
                if (!prefs.getBoolean(key, false)) {
                    notify(2, "Thunderstorms around ${fmt.format(Date((t[storm] * 1000).toLong()))}", "Don't be in a tree stand during lightning. ${cfg.optString("name")}".trim())
                    prefs.edit().putBoolean(key, true).apply()
                }
            }
        } catch (e: Exception) { return Result.success() }
        return Result.success()
    }

    private fun notify(id: Int, title: String, text: String) {
        val ctx = applicationContext
        val nm = NotificationManagerCompat.from(ctx)
        if (!nm.areNotificationsEnabled()) return
        if (Build.VERSION.SDK_INT >= 26) {
            ctx.getSystemService(NotificationManager::class.java)
                .createNotificationChannel(NotificationChannel(CHANNEL, "Hunting alerts", NotificationManager.IMPORTANCE_DEFAULT))
        }
        val open = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher_monochrome)
            .setContentTitle(title).setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(open).setAutoCancel(true).build()
        try { nm.notify(id, n) } catch (e: SecurityException) { /* permission revoked */ }
    }
}
