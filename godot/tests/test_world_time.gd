extends SceneTree

## VIS-D: world clock (game and real-time modes), continuous sun and moon arcs,
## continuous night factor for lamps, windows and interior lights, the HUD time
## button transition and persistence.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_world_time.gd

var _failures: Array[String] = []
var _main: Node


func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)


func _init() -> void:
	call_deferred("_run_tests")


func _wait(seconds: float) -> void:
	var end := Time.get_ticks_msec() + int(seconds * 1000.0)
	while Time.get_ticks_msec() < end:
		await process_frame


func _light_dir(s: Dictionary) -> Vector3:
	var b := Basis.from_euler(Vector3(deg_to_rad(-float(s["sun_pitch"])), deg_to_rad(float(s["light_yaw"])), 0.0))
	return -b.z


func _run_tests() -> void:
	# ------------------------------------------------------------ clock (pure)
	var c := WorldClock.new()
	c.configure("game", "normal", 10.0)
	c.tick(60.0)
	_assert(absf(c.hours - 11.0) < 0.001, "Game clock: normal speed is one game hour per real minute (%.3f)" % c.hours)
	c.configure("game", "paused")
	c.tick(30.0)
	_assert(absf(c.hours - 11.0) < 0.001, "Game clock: paused speed keeps the hour")
	c.configure("game", "fast")
	c.tick(15.0)
	_assert(absf(c.hours - 12.0) < 0.001, "Game clock: fast speed is 4 game hours per real minute")
	c.set_hours(23.9)
	c.configure("game", "fast")
	c.tick(3.0)
	_assert(c.hours < 1.0, "Game clock wraps at midnight (%.2f)" % c.hours)
	c.configure("realtime", "normal")
	_assert(absf(c.hours - WorldClock.system_hours()) < 0.01, "Real-time mode follows the computer clock (%.3f)" % c.hours)
	c.tick(500.0)
	_assert(absf(c.hours - WorldClock.system_hours()) < 0.01, "Real-time mode ignores the game speed")
	c.travel_to(3.0)
	_assert(not c.is_traveling(), "Real-time mode does not jump to another hour")

	c.configure("game", "paused", 14.2)
	_assert(is_equal_approx(c.next_period(), 18.0), "Next period after 14:12 is the golden hour")
	c.travel_to(c.next_period(), 2.0)
	var prev := c.hours
	var backwards := false
	var max_step := 0.0
	for i in range(40):
		var h := c.tick(0.05)
		var step := fposmod(h - prev, 24.0)
		if step > 12.0:
			backwards = true
		max_step = maxf(max_step, step)
		prev = h
	_assert(not backwards, "Time button transition only moves forward")
	_assert(absf(c.hours - 18.0) < 0.001 and not c.is_traveling(), "Transition ends on the target hour (%.2f)" % c.hours)
	_assert(max_step < 0.25, "Transition is eased, not a cut (largest frame step %.3f h)" % max_step)
	c.set_hours(22.0)
	_assert(is_equal_approx(c.next_period(), 8.0), "After the night the next period is the morning")

	# ------------------------------------------------------------ sky (pure)
	var max_n_step := 0.0
	var max_e_step := 0.0
	var bad_swings := 0
	var prev_s := StylizedAtmosphere.sample(0.0)
	for i in range(1, 24 * 60 + 1):
		var h := float(i) / 60.0
		var s := StylizedAtmosphere.sample(h)
		max_n_step = maxf(max_n_step, absf(float(s["night"]) - float(prev_s["night"])))
		max_e_step = maxf(max_e_step, absf(float(s["sun_energy"]) - float(prev_s["sun_energy"])))
		var turn := rad_to_deg(_light_dir(s).angle_to(_light_dir(prev_s)))
		# The light may only change direction fast when it is nearly off (sun/moon swap).
		if turn > 1.0 and float(s["sun_energy"]) > 0.05:
			bad_swings += 1
		prev_s = s
	_assert(max_n_step < 0.02, "Night factor is continuous (max step per minute %.4f)" % max_n_step)
	_assert(max_e_step < 0.016, "Light energy is continuous (max step per minute %.4f, same bound as the 0.08 per 5 min grade test)" % max_e_step)
	_assert(bad_swings == 0, "Sun and moon never swing while lit (%d bad minutes)" % bad_swings)
	_assert(StylizedAtmosphere.night_factor(12.5) < 0.01 and StylizedAtmosphere.night_factor(0.5) > 0.99, "Night factor: 0 at noon, 1 at midnight")
	var morning := StylizedAtmosphere.sample(8.0)
	var evening := StylizedAtmosphere.sample(17.5)
	_assert(_light_dir(morning).x < -0.2, "Morning sun comes from the east (light travels west)")
	_assert(_light_dir(evening).x > 0.2, "Evening sun comes from the west (light travels east)")
	_assert(float(StylizedAtmosphere.sample(12.4)["sun_elevation"]) > 50.0, "Noon sun is high (%.1f deg)" % float(StylizedAtmosphere.sample(12.4)["sun_elevation"]))

	# ------------------------------------------------------------ settings
	var gs := GraphicsSettings.new("user://test_graphics_time.json")
	gs.time_mode = "realtime"
	gs.time_speed = "slow"
	gs.save_to_disk()
	var gs2 := GraphicsSettings.new("user://test_graphics_time.json")
	gs2.load_from_disk()
	_assert(gs2.time_mode == "realtime" and gs2.time_speed == "slow", "Time mode and speed persist")
	DirAccess.remove_absolute(ProjectSettings.globalize_path("user://test_graphics_time.json"))

	# ------------------------------------------------------------ scene
	var scene := load("res://scenes/main.tscn") as PackedScene
	_main = scene.instantiate()
	_main.set("_persist_state_enabled", false)
	root.add_child(_main)
	await process_frame
	_main.call("load_environment", "continuous_estate", Vector3(0.0, 0.0, 11.0), false)
	await process_frame
	await physics_frame
	_main.set("day_night_cycle_enabled", false)

	var lights := _main.get_tree().get_nodes_in_group("dynamic_lights")
	var lamps: Array[OmniLight3D] = []
	var rooms: Array[OmniLight3D] = []
	for l in lights:
		if l is OmniLight3D:
			if bool(l.get_meta("night_lamp", false)):
				lamps.append(l)
			else:
				rooms.append(l)
	_assert(lamps.size() >= 4, "Garden lamps are registered as night lights (%d)" % lamps.size())
	_assert(rooms.size() >= 8, "Room lights follow the clock (%d)" % rooms.size())

	_main.set("time_of_day_hours", 13.0)
	_main.call("_apply_day_night_lighting")
	var lamp_day := lamps[0].light_energy if not lamps.is_empty() else -1.0
	var lamp_vis_day := lamps[0].visible if not lamps.is_empty() else true
	var glass := (MansionMaterials.night_glow_materials[0] if not MansionMaterials.night_glow_materials.is_empty() else null)
	var glow_day := glass.emission_energy_multiplier if glass != null else -1.0
	_main.set("time_of_day_hours", 22.0)
	_main.call("_apply_day_night_lighting")
	var lamp_night := lamps[0].light_energy if not lamps.is_empty() else -1.0
	var glow_night := glass.emission_energy_multiplier if glass != null else -1.0
	_assert(lamp_day < 0.01 and not lamp_vis_day, "Garden lamps are off by day")
	_assert(lamp_night > 1.0 and lamps[0].visible, "Garden lamps shine at night (%.2f)" % lamp_night)
	_assert(glass != null and glow_day < 0.1, "Windows do not glow at noon (%.2f)" % glow_day)
	_assert(glow_night > 1.0, "Windows glow at night (%.2f)" % glow_night)
	_main.set("time_of_day_hours", 18.6)
	_main.call("_apply_day_night_lighting")
	var lamp_dusk := lamps[0].light_energy if not lamps.is_empty() else -1.0
	_assert(lamp_dusk > 0.05 and lamp_dusk < lamp_night, "At dusk the lamps are fading in (%.2f)" % lamp_dusk)

	# HUD button: eased move to the next period with the cycle running.
	_main.set("time_of_day_hours", 14.2)
	_main.set("day_night_cycle_enabled", true)
	var clock := _main.get("world_clock") as WorldClock
	clock.speed_preset = "paused"
	_main.call("_on_time_btn_pressed")
	await _wait(0.6)
	var mid := float(_main.get("time_of_day_hours"))
	await _wait(2.6)
	var end_h := float(_main.get("time_of_day_hours"))
	_assert(mid > 14.25 and mid < 17.95, "Time button moves gradually (%.2f half way)" % mid)
	_assert(absf(end_h - 18.0) < 0.01, "Time button reaches the golden hour (%.2f)" % end_h)
	var sun := _main.get("sun_light") as DirectionalLight3D
	_assert(sun != null and absf(sun.rotation_degrees.y - StylizedAtmosphere.sample(end_h)["light_yaw"]) < 0.5, "Sun follows its arc (yaw %.1f)" % (sun.rotation_degrees.y if sun != null else 0.0))
	_main.set("day_night_cycle_enabled", false)

	if _failures.is_empty():
		print("ALL WORLD TIME TESTS PASSED!")
		quit(0)
	else:
		print("WORLD TIME TESTS FAILED: %d" % _failures.size())
		quit(1)
