package com.example.myapplication

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

internal data class SavedMissionRun(val missionId: String, val details: String, val run: RunTrackingState)

internal class MissionCheckpoint(context: Context, private val userId: String) {
    private val preferences = context.getSharedPreferences("mission-checkpoints", Context.MODE_PRIVATE)

    fun load(): SavedMissionRun? {
        val raw = preferences.getString(userId, null) ?: return null
        val json = JSONObject(raw)
        val points = json.getJSONArray("points")
        return SavedMissionRun(
            json.getString("missionId"),
            json.getString("details"),
            RunTrackingState(
                clientRunId = json.getString("clientRunId"),
                title = json.getString("title"),
                elapsedMs = json.getLong("elapsedMs"),
                distanceMeters = json.getDouble("distanceMeters"),
                points = List(points.length()) { index ->
                    val point = points.getJSONArray(index)
                    TrackPoint(point.getDouble(0), point.getDouble(1), point.getLong(2),
                        if (point.isNull(3)) null else point.getDouble(3).toFloat())
                },
            ),
        )
    }

    fun save(checkpoint: SavedMissionRun): Boolean {
        val run = checkpoint.run
        val points = JSONArray()
        run.points.forEach {
            points.put(JSONArray().put(it.lat).put(it.lng).put(it.timestampMs).put(it.speedMps ?: JSONObject.NULL))
        }
        val json = JSONObject().put("missionId", checkpoint.missionId).put("details", checkpoint.details)
            .put("clientRunId", run.clientRunId).put("title", run.title).put("elapsedMs", run.elapsedMs)
            .put("distanceMeters", run.distanceMeters).put("points", points)
        return preferences.edit().putString(userId, json.toString()).commit()
    }

    fun clear() {
        preferences.edit().remove(userId).apply()
    }
}
