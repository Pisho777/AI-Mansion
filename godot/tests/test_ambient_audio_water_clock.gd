extends SceneTree

## AUDIO-AMBIENT-01 and WATER-CAUSTICS-01, the parts that can be proved without a screen.
##
## Run: godot --headless --fixed-fps 60 --path godot -s res://tests/test_ambient_audio_water_clock.gd

var _passes := 0
var _fails := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


## Loudest 5 ms against the loudest of the 50 ms around them: a tick stands alone, wind and
## room tone do not. Differences between samples keep low rumble out of it.
static func _click_ratio(path: String) -> float:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		return INF
	f.seek(44)
	var n := int((f.get_length() - 44) / 2)
	var w := 110
	var e := PackedFloat32Array()
	var prev := 0.0
	var acc := 0.0
	for i in range(n):
		var v := float(f.get_16())
		if v >= 32768.0:
			v -= 65536.0
		if i > 0:
			acc += absf(v - prev)
		prev = v
		if i % w == w - 1:
			e.append(acc / w)
			acc = 0.0
	var worst := 0.0
	for i in range(e.size()):
		var around := 0.0
		for k in [-5, -4, -3, 3, 4, 5]:
			around = maxf(around, e[posmod(i + k, e.size())]) # across the loop seam too
		worst = maxf(worst, e[i] / maxf(around, 1.0))
	return worst


func _test_audio() -> void:
	for id in AmbientBed.STREAMS.keys():
		var r := _click_ratio(AmbientBed.STREAMS[id])
		_assert(r < 2.5, "No tick or click in the '%s' loop, seam included (peak ratio %.2f)" % [id, r])
	_assert(not FileAccess.file_exists("res://assets/audio/ambient/interior.wav"), "The old loop with the baked clock is gone")
	# Where each one plays
	for c in [[Vector3(0, 0.5, -2), "interior", "grand hall"], [Vector3(102, 0.5, -12), "interior", "office"],
			[Vector3(0, 0, 19), "garden", "front garden"], [Vector3(0, 0.5, -20), "garden", "north side, by the pool"],
			[Vector3(-24, 0, -4), "garden", "west side of the house"]]:
		_assert(AmbientBed.place_for(c[0], "") == c[1], "%s hears the %s" % [c[2], c[1]])
	var bed := AmbientBed.new()
	root.add_child(bed)
	await process_frame
	var g := bed._players["garden"] as AudioStreamPlayer
	var i := bed._players["interior"] as AudioStreamPlayer
	bed.update(Vector3(0, 0, 19), true)
	for _k in range(90):
		await process_frame
	_assert(g.playing and not i.playing and g.volume_db > -19.0, "Outside only the garden plays")
	bed.update(Vector3(0, 0.5, -2), true)
	await process_frame
	_assert(g.playing and i.playing and i.volume_db < -30.0, "At the door they cross over")
	for k in range(200):
		bed.update(Vector3(0, 0.5, -2), true)
		await process_frame
	_assert(i.playing and not g.playing and i.volume_db > -19.0, "Inside only the room plays, at the same level as before")
	_assert(bed.get_child_count() == 2, "Never more than one player for each place")
	var s := i.stream as AudioStreamWAV
	_assert(absf(float(s.loop_end) / s.mix_rate - s.get_length()) < 0.001, "The whole file loops (%.2f s)" % s.get_length())
	bed.update(Vector3(0, 0.5, -2), false)
	_assert(not i.playing and not g.playing, "Sound off stops both")
	bed.free()


func _max_step(seconds_before: float, gust: bool) -> Dictionary:
	WorldWind.set_seed(5)
	WorldWind.apply(1.0, 1.0)
	var dt := 1.0 / 60.0
	for _k in range(int(seconds_before * 4.0)):
		WorldWind.tick(0.25 if not gust else 0.25)
	WorldWind.reset_to_breeze()
	WorldWind._mod_cooldown = 999.0
	WorldWind._strong_cooldown = 999.0
	for _k in range(300):
		WorldWind.tick(dt)
	if gust:
		WorldWind.trigger_moderate_gust(5.0, 1.0)
		WorldWind.trigger_strong_wind(14.0, 1.1)
		WorldWind._strong_veer_target = deg_to_rad(10.0)
	var lo := INF
	var hi := 0.0
	var drift := 0.0
	var agit := 0.0
	var jerk := 0.0
	var old_step := 0.0
	var last_agit := WorldWind.water_agitation
	var old_prev := NAN
	var t := seconds_before
	for _k in range(16 * 60):
		var a := WorldWind.water_phase
		var d := WorldWind.water_drift
		WorldWind.tick(dt)
		var step := fposmod(WorldWind.water_phase.x - a.x, WorldWind.WATER_PERIOD)
		lo = minf(lo, step)
		hi = maxf(hi, step)
		var dd := WorldWind.water_drift - d
		for c in range(4):
			drift = maxf(drift, absf(wrapf(dd[c], -128.0, 128.0)))
		jerk = maxf(jerk, absf(WorldWind.water_agitation - last_agit))
		last_agit = WorldWind.water_agitation
		agit = maxf(agit, last_agit)
		# The formula used before, for the same wind.
		t += dt
		var total := WorldWind.breeze_strength * 0.9 + WorldWind.gust_strength * 1.6 + WorldWind.strong_strength * 2.4
		var old := t * (0.9 + 0.5 * clampf(total, 0.0, 2.0))
		if not is_nan(old_prev):
			old_step = maxf(old_step, absf(old - old_prev))
		old_prev = old
	return {"lo": lo, "hi": hi, "drift": drift, "agit": agit, "jerk": jerk, "old": old_step, "after": last_agit}


func _test_water() -> void:
	var dt := 1.0 / 60.0
	for gust in [false, true]:
		var a := _max_step(30.0, gust)
		var b := _max_step(1800.0, gust)
		var c := _max_step(4.0 * 3600.0, gust)
		print("   %s: caustic phase per frame, old formula %.4f (30 s) -> %.4f (30 min) -> %.4f (4 h); now %.4f -> %.4f -> %.4f" % [
			"gust" if gust else "breeze", a["old"], b["old"], c["old"], a["hi"], b["hi"], c["hi"]])
		_assert(absf(a["hi"] - b["hi"]) < 0.0006 and absf(a["hi"] - c["hi"]) < 0.0006, "Same movement per frame after 30 s, 30 min and 4 h")
		_assert(b["hi"] <= (WorldWind.CAUSTIC_RATE_CALM + WorldWind.CAUSTIC_RATE_WIND) * dt + 0.0001 and b["lo"] >= WorldWind.CAUSTIC_RATE_CALM * dt - 0.0001, "The wind changes the pace only inside its limits")
		_assert(b["drift"] < 0.1, "Ripples never jump (%.3f cells in one frame at most)" % b["drift"])
		_assert(b["jerk"] < 0.02, "The wind comes and goes gradually")
		if gust:
			_assert(b["agit"] > 0.5, "A strong front is felt (%.2f)" % b["agit"])
			for _k in range(10 * 60):
				WorldWind.tick(dt)
			_assert(WorldWind.water_agitation < 0.2, "and the water calms down afterwards (%.2f)" % WorldWind.water_agitation)
	# The wrap shows nothing: every frequency is a whole number of turns in one period.
	var worst := 0.0
	for k in range(50):
		var f := roundf((0.55 + 0.35 * float(k) / 50.0) * 64.0) / 64.0
		worst = maxf(worst, absf(sin(WorldWind.WATER_PERIOD * f + 0.7) - sin(0.7)))
	_assert(worst < 0.001, "The clocks wrap without a jump")
	var src := FileAccess.get_file_as_string("res://shaders/water_common.gdshaderinc")
	_assert(not src.contains("t * speed") and not src.contains("wdir * t") and not src.contains("wdir.yx * t"), "No running time multiplied by the wind is left in the water shader")


func _run() -> void:
	await _test_audio()
	_test_water()
	print("=== AMBIENT AUDIO + WATER CLOCK: %d PASS, %d FAIL ===" % [_passes, _fails])
	quit(1 if _fails > 0 else 0)
