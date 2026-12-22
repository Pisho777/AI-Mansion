extends SceneTree

## PERF-001 — reproducible performance benchmark for the 3D world (main.tscn).
##
## Needs a real window (GPU timings): do NOT pass --headless.
##   Godot_v4.7.2-stable_win64_console.exe --path godot -s res://tests/bench_performance.gd -- \
##       --bench-out=<dir> --bench-label=baseline [--bench-seconds=8] [--bench-vsync=off|on] \
##       [--bench-scenarios=s1,s2,...] [--bench-attrib]
##
## Every scenario: same window (maximized, native preset), quality "high", fixed time of day
## (15h, clock paused), the same 6 session bots, same camera path. Per frame it records the
## wall-clock frame time, Godot process/physics/navigation time, the 3D viewport's measured
## render CPU and GPU time, draw calls, primitives and objects. Writes <label>.json (summary +
## worst frames) and <label>-<scenario>.csv (per-frame samples) into --bench-out.

const BOT_VIEWS := [
	["b_claude", "claude", "Claude", "claude", "working"],
	["b_codex", "codex", "Codex", "codex", "working"],
	["b_gemini", "antigravity", "Antigravity", "antigravity", "idle"],
	["b_hermes2", "hermes", "Hermes", "hermes", "idle"],
	["b_ollama", "claude", "Claude 2", "claude", "idle"],
	["b_lms", "codex", "Codex 2", "codex", "idle"],
]

var main_node: Node
var sub_viewport: SubViewport
var cam_rig: IsometricCameraRig
var out_dir := ""
var label := "bench"
var seconds := 8.0
var vsync_on := false
var only: PackedStringArray = []
var do_attrib := false
var do_callprofile := false
var do_gpu_attrib := false
var report: Dictionary = {}
var _hidden: Array = []
var _probe_start: Probe
var _probe_end: Probe


## Timestamps the start/end of the _process and _physics_process passes (priority extremes),
## because Performance.TIME_PROCESS/TIME_PHYSICS_PROCESS report the max of the last second.
class Probe extends Node:
	var is_start := true
	var proc_t0 := 0
	var phys_t0 := 0
	var last_proc_us := 0
	var phys_accum_us := 0
	var phys_ticks := 0
	var peer: Probe

	func _process(_d: float) -> void:
		if is_start:
			proc_t0 = Time.get_ticks_usec()
		else:
			peer.last_proc_us = Time.get_ticks_usec() - peer.proc_t0

	func _physics_process(_d: float) -> void:
		if is_start:
			phys_t0 = Time.get_ticks_usec()
		else:
			peer.phys_accum_us += Time.get_ticks_usec() - peer.phys_t0
			peer.phys_ticks += 1

	func take_physics() -> Vector2i:
		var r := Vector2i(phys_accum_us, phys_ticks)
		phys_accum_us = 0
		phys_ticks = 0
		return r


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--bench-out="):
			out_dir = arg.trim_prefix("--bench-out=")
		elif arg.begins_with("--bench-label="):
			label = arg.trim_prefix("--bench-label=")
		elif arg.begins_with("--bench-seconds="):
			seconds = float(arg.trim_prefix("--bench-seconds="))
		elif arg.begins_with("--bench-vsync="):
			vsync_on = arg.trim_prefix("--bench-vsync=") == "on"
		elif arg.begins_with("--bench-scenarios="):
			only = arg.trim_prefix("--bench-scenarios=").split(",", false)
		elif arg == "--old-models":
			ModelLibrary.enabled = false
		elif arg == "--bench-attrib":
			do_attrib = true
		elif arg == "--bench-callprofile":
			do_callprofile = true
		elif arg == "--bench-gpu-attrib":
			do_gpu_attrib = true
	if out_dir == "":
		out_dir = OS.get_user_data_dir().path_join("bench")
	DirAccess.make_dir_recursive_absolute(out_dir)
	call_deferred("_run")


func _run() -> void:
	var packed := load("res://scenes/main.tscn") as PackedScene
	main_node = packed.instantiate()
	main_node.set("_persist_state_enabled", false)
	main_node.set("_persist_graphics_enabled", false)
	root.add_child(main_node)
	_probe_start = Probe.new()
	_probe_start.is_start = true
	_probe_start.process_priority = -1000000
	_probe_start.process_physics_priority = -1000000
	_probe_end = Probe.new()
	_probe_end.is_start = false
	_probe_end.peer = _probe_start
	_probe_end.process_priority = 1000000
	_probe_end.process_physics_priority = 1000000
	root.add_child(_probe_start)
	root.add_child(_probe_end)
	for _i in range(10):
		await process_frame

	sub_viewport = main_node.get("sub_viewport")
	cam_rig = main_node.get("cam_rig")
	var gs = main_node.get("graphics_settings")
	gs.quality_preset = "high"
	gs.vsync_enabled = vsync_on
	main_node.call("apply_graphics_settings", true, false)
	RenderingServer.viewport_set_measure_render_time(sub_viewport.get_viewport_rid(), true)
	RenderingServer.viewport_set_measure_render_time(root.get_viewport_rid(), true)

	main_node.set("day_night_cycle_enabled", false)
	main_node.set("time_of_day_hours", 15.0)
	main_node.call("_apply_day_night_lighting")
	var bc = main_node.get("backend_client")

	var bm: BotNPCManager = main_node.get("bot_manager")
	bm.poll_enabled = false
	bm.backend_online = true
	var views: Array = []
	for b in BOT_VIEWS:
		views.append(_view(b[0], b[1], b[2], b[3], b[4]))
	bm.sync_sessions(views)
	await _wait(2.5)

	report = {
		"label": label,
		"godot": Engine.get_version_info().get("string", ""),
		"renderer": RenderingServer.get_video_adapter_name(),
		"driver": RenderingServer.get_video_adapter_api_version(),
		"cpu": OS.get_processor_name(),
		"cpu_threads": OS.get_processor_count(),
		"window": str(root.size),
		"viewport_3d": str(sub_viewport.size),
		"vsync": vsync_on,
		"max_fps": Engine.max_fps,
		"physics_ticks": Engine.physics_ticks_per_second,
		"quality": gs.quality_preset,
		"seconds_per_scenario": seconds,
		"backend_connected": bc != null and bool(bc.get("is_backend_connected")),
		"bots": bm.bots.size(),
		"processing_nodes": _processing_census(),
		"scenarios": {},
	}

	var scenarios := [
		["s2_mansion_no_npcs", _setup_no_npcs, Callable()],
		["s3_mansion_npcs", _setup_full_follow, Callable()],
		["s4_lawn_wind", _setup_lawn, Callable()],
		["s5_camera_pan", _setup_pan, _tick_pan],
		["s6_rotate_floors", _setup_rotate, _tick_rotate],
		["s7_full", _setup_full_wide, _tick_full],
		# Last: hiding the whole estate does not fully come back (levels/fades keep their
		# own state), so it must not run before the other scenarios.
		["s1_empty", _setup_empty, Callable()],
	]
	for sc in scenarios:
		if not only.is_empty() and not (sc[0] in only):
			continue
		await sc[1].call()
		await _wait(1.5)
		var res := await _measure(sc[0], sc[2])
		report["scenarios"][sc[0]] = res
		print("BENCH %s %s avg_fps=%.1f ft_avg=%.3f p99=%.3f low1=%.1f low01=%.1f max=%.2f proc=%.3f phys=%.3f rcpu=%.3f gpu=%.3f dc=%d prim=%d" % [
			label, sc[0], res.avg_fps, res.ft_avg_ms, res.ft_p99_ms, res.low1_fps, res.low01_fps, res.ft_max_ms,
			res.process_ms_avg, res.physics_ms_avg, res.render_cpu_ms_avg, res.gpu_ms_avg, res.draw_calls_avg, res.primitives_avg])
		await _restore()

	if do_attrib:
		await _setup_full_wide()
		main_node.set("day_night_cycle_enabled", false)
		await _wait(1.5)
		report["attribution"] = await _attribution()

	if do_gpu_attrib:
		await _setup_full_wide()
		main_node.set("day_night_cycle_enabled", false)
		await _wait(1.5)
		report["gpu_attribution"] = await _gpu_attribution()

	if do_callprofile:
		await _setup_full_wide()
		await _wait(1.5)
		report["call_profile"] = _call_profile()

	report["ram_static_mb"] = Performance.get_monitor(Performance.MEMORY_STATIC) / 1048576.0
	report["vram_mb"] = Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576.0
	var f := FileAccess.open(out_dir.path_join("%s.json" % label), FileAccess.WRITE)
	f.store_string(JSON.stringify(report, "\t"))
	f.close()
	print("BENCH_DONE %s" % out_dir.path_join("%s.json" % label))
	quit(0)


# ---------------------------------------------------------------------------
# Measurement
# ---------------------------------------------------------------------------

func _measure(name: String, tick: Callable) -> Dictionary:
	var vp_rid := sub_viewport.get_viewport_rid()
	var root_rid := root.get_viewport_rid()
	var ft: PackedFloat64Array = []
	var proc: PackedFloat64Array = []
	var phys: PackedFloat64Array = []
	var nav: PackedFloat64Array = []
	var rcpu: PackedFloat64Array = []
	var gpu: PackedFloat64Array = []
	var dcs: PackedInt64Array = []
	var prims: PackedInt64Array = []
	var objs: PackedInt64Array = []
	var ticks: PackedInt32Array = []
	var t_start := Time.get_ticks_usec()
	var last := t_start
	await process_frame
	_probe_start.take_physics()
	last = Time.get_ticks_usec()
	t_start = last
	while last - t_start < int(seconds * 1000000.0):
		var elapsed := float(last - t_start) / 1000000.0
		if tick.is_valid():
			tick.call(elapsed)
		await process_frame
		var now := Time.get_ticks_usec()
		ft.append(float(now - last) / 1000.0)
		last = now
		proc.append(float(_probe_start.last_proc_us) / 1000.0)
		var ph := _probe_start.take_physics()
		phys.append(float(ph.x) / 1000.0)
		ticks.append(ph.y)
		nav.append(Performance.get_monitor(Performance.TIME_NAVIGATION_PROCESS) * 1000.0)
		rcpu.append(RenderingServer.viewport_get_measured_render_time_cpu(vp_rid) + RenderingServer.viewport_get_measured_render_time_cpu(root_rid) + RenderingServer.get_frame_setup_time_cpu())
		gpu.append(RenderingServer.viewport_get_measured_render_time_gpu(vp_rid) + RenderingServer.viewport_get_measured_render_time_gpu(root_rid))
		dcs.append(RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME))
		prims.append(RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME))
		objs.append(RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_OBJECTS_IN_FRAME))
	var total_s := float(last - t_start) / 1000000.0
	var n := ft.size()

	var csv := FileAccess.open(out_dir.path_join("%s-%s.csv" % [label, name]), FileAccess.WRITE)
	csv.store_line("frame,ft_ms,process_ms,physics_ms,physics_ticks,render_cpu_ms,gpu_ms,draw_calls,primitives,objects")
	for i in range(n):
		csv.store_line("%d,%.4f,%.4f,%.4f,%d,%.4f,%.4f,%d,%d,%d" % [i, ft[i], proc[i], phys[i], ticks[i], rcpu[i], gpu[i], dcs[i], prims[i], objs[i]])
	csv.close()

	var sorted := ft.duplicate()
	sorted.sort()
	var worst_idx := range(n)
	worst_idx.sort_custom(func(a: int, b: int) -> bool: return ft[a] > ft[b])
	var worst: Array = []
	for k in range(mini(8, n)):
		var i: int = worst_idx[k]
		worst.append({"frame": i, "ft_ms": snappedf(ft[i], 0.001), "process_ms": snappedf(proc[i], 0.001), "physics_ms": snappedf(phys[i], 0.001), "physics_ticks": ticks[i], "render_cpu_ms": snappedf(rcpu[i], 0.001), "gpu_ms": snappedf(gpu[i], 0.001)})
	return {
		"frames": n,
		"seconds": total_s,
		"avg_fps": float(n) / total_s,
		"ft_avg_ms": _mean(ft),
		"ft_p50_ms": sorted[int(n * 0.5)],
		"ft_p99_ms": sorted[mini(n - 1, int(n * 0.99))],
		"ft_p999_ms": sorted[mini(n - 1, int(n * 0.999))],
		"ft_max_ms": sorted[n - 1],
		"low1_fps": 1000.0 / _mean_tail(sorted, 0.01),
		"low01_fps": 1000.0 / _mean_tail(sorted, 0.001),
		"frames_over_4_17ms": _count_over(ft, 1000.0 / 240.0),
		"frames_over_6_94ms": _count_over(ft, 1000.0 / 144.0),
		"process_ms_avg": _mean(proc),
		"physics_ms_avg": _mean(phys),
		"nav_max_last_s_ms": nav[n - 1] if n > 0 else 0.0,
		"physics_ms_per_tick": _sum(phys) / maxf(1.0, float(_sum_i32(ticks))),
		"physics_tick_frames": _count_nonzero(ticks),
		"physics_ms_p99": _pct(phys, 0.99),
		"process_ms_p99": _pct(proc, 0.99),
		"render_cpu_ms_avg": _mean(rcpu),
		"gpu_ms_avg": _mean(gpu),
		"gpu_ms_p99": _pct(gpu, 0.99),
		"draw_calls_avg": int(_mean_i(dcs)),
		"primitives_avg": int(_mean_i(prims)),
		"objects_avg": int(_mean_i(objs)),
		"worst_frames": worst,
	}


## Disables one group of processing nodes at a time (scripts grouped by file) and measures how
## much the frame time and Godot's process time drop. Only for attribution: restored right after.
func _attribution() -> Dictionary:
	var groups := {}
	for node in _all_nodes(main_node):
		var scripted: bool = node.is_processing() or node.is_physics_processing()
		var internal: bool = node.is_processing_internal() or node.is_physics_processing_internal()
		if not (scripted or internal):
			continue
		var scr: Script = node.get_script()
		var key: String = scr.resource_path.get_file() if (scr != null and scripted) else node.get_class()
		if not groups.has(key):
			groups[key] = []
		groups[key].append(node)
	var saved_seconds := seconds
	seconds = 3.0
	var out := {}
	for key in groups.keys():
		var nodes: Array = groups[key]
		# A-B-A: baseline before and after the group is disabled cancels slow drift.
		var a1 := await _measure("attr_a", Callable())
		var prev: Array = []
		for n in nodes:
			prev.append([n, n.process_mode])
			n.process_mode = Node.PROCESS_MODE_DISABLED
		await _wait(0.3)
		var r := await _measure("attr_b", Callable())
		for p in prev:
			if is_instance_valid(p[0]):
				p[0].process_mode = p[1]
		await _wait(0.3)
		var a2 := await _measure("attr_a", Callable())
		var base_ft: float = (a1.ft_avg_ms + a2.ft_avg_ms) * 0.5
		var base_proc: float = (a1.process_ms_avg + a2.process_ms_avg) * 0.5
		var base_phys: float = (a1.physics_ms_avg + a2.physics_ms_avg) * 0.5
		out[key] = {
			"nodes": nodes.size(),
			"ft_saved_ms": snappedf(base_ft - r.ft_avg_ms, 0.001),
			"process_saved_ms": snappedf(base_proc - r.process_ms_avg, 0.001),
			"physics_saved_ms": snappedf(base_phys - r.physics_ms_avg, 0.001),
			"noise_ft_ms": snappedf(absf(a1.ft_avg_ms - a2.ft_avg_ms), 0.001),
		}
		print("ATTRIB %s nodes=%d ft_saved=%.3f proc_saved=%.3f phys_saved=%.3f noise_ft=%.3f" % [key, nodes.size(), out[key].ft_saved_ms, out[key].process_saved_ms, out[key].physics_saved_ms, out[key].noise_ft_ms])
	seconds = saved_seconds
	return out


## Measurement only (never shipped): turns one rendering feature off at a time in the wide
## estate view and records how much GPU and render-CPU time it costs. A-B-A per feature.
func _gpu_attribution() -> Dictionary:
	var env: Environment = (main_node.get("world_env") as WorldEnvironment).environment
	var sun: DirectionalLight3D = main_node.get("sun_light")
	var gf: Node3D = main_node.get("grass_field")
	var features := {
		"sun_shadows": [func(): sun.shadow_enabled = false, func(): sun.shadow_enabled = true],
		"ssao": [func(): env.ssao_enabled = false, func(): env.ssao_enabled = true],
		"glow": [func(): env.glow_enabled = false, func(): env.glow_enabled = true],
		"msaa_4x": [func(): sub_viewport.msaa_3d = Viewport.MSAA_DISABLED, func(): sub_viewport.msaa_3d = Viewport.MSAA_4X],
		"fxaa": [func(): sub_viewport.screen_space_aa = Viewport.SCREEN_SPACE_AA_DISABLED, func(): sub_viewport.screen_space_aa = Viewport.SCREEN_SPACE_AA_FXAA],
		"grass_field": [func(): gf.visible = false, func(): gf.visible = true],
		"tilt_shift_dof": [func(): cam_rig.set_tilt_shift_strength(0.0), func(): cam_rig.set_tilt_shift_strength(1.0)],
	}
	var saved := seconds
	seconds = 3.0
	var out := {}
	for k in features.keys():
		var a1 := await _measure("gpu_a", Callable())
		features[k][0].call()
		await _wait(0.4)
		var b := await _measure("gpu_b", Callable())
		features[k][1].call()
		await _wait(0.4)
		var a2 := await _measure("gpu_a", Callable())
		var base_gpu: float = (a1.gpu_ms_avg + a2.gpu_ms_avg) * 0.5
		var base_rcpu: float = (a1.render_cpu_ms_avg + a2.render_cpu_ms_avg) * 0.5
		var base_dc: float = (a1.draw_calls_avg + a2.draw_calls_avg) * 0.5
		out[k] = {
			"gpu_ms_cost": snappedf(base_gpu - b.gpu_ms_avg, 0.001),
			"render_cpu_ms_cost": snappedf(base_rcpu - b.render_cpu_ms_avg, 0.001),
			"draw_calls_cost": int(base_dc - b.draw_calls_avg),
			"gpu_base_ms": snappedf(base_gpu, 0.001),
		}
		print("GPUATTR %s gpu_cost=%.3f rcpu_cost=%.3f dc_cost=%d base_gpu=%.3f" % [k, out[k].gpu_ms_cost, out[k].render_cpu_ms_cost, out[k].draw_calls_cost, base_gpu])
	seconds = saved
	return out


## Calls each processing node's _process() directly N times and times it (main thread cost of
## that script per frame, without the noise of whole-frame measurements).
func _call_profile() -> Dictionary:
	var per_script := {}
	var dt := 1.0 / 240.0
	for node in _all_nodes(main_node):
		if not node.is_processing() or not node.has_method("_process"):
			continue
		var scr: Script = node.get_script()
		if scr == null:
			continue
		var key: String = scr.resource_path.get_file()
		var reps := 200
		var t0 := Time.get_ticks_usec()
		for i in range(reps):
			node.call("_process", dt)
		var us := float(Time.get_ticks_usec() - t0) / reps
		var e: Dictionary = per_script.get(key, {"nodes": 0, "us_per_frame": 0.0})
		e.nodes += 1
		e.us_per_frame += us
		per_script[key] = e
	var keys := per_script.keys()
	keys.sort_custom(func(a, b): return per_script[a].us_per_frame > per_script[b].us_per_frame)
	var total := 0.0
	for k in keys:
		total += per_script[k].us_per_frame
		print("CALLPROF %s nodes=%d us_per_frame=%.1f" % [k, per_script[k].nodes, per_script[k].us_per_frame])
	print("CALLPROF total_us=%.1f" % total)
	# main.gd _process pieces, and the wall system when the focus really moves.
	var pieces := {
		"main._update_room_indicator": func(): main_node.call("_update_room_indicator"),
		"main._switch_ambient_audio": func(): main_node.call("_switch_ambient_audio", "continuous_estate"),
		"main._refresh_hermes_badge": func(): main_node.call("_refresh_hermes_badge"),
		"main._update_smart_walls(false)": func(): main_node.call("_update_smart_walls", false),
		"main._update_smart_walls(true)": func(): main_node.call("_update_smart_walls", true),
		"main._apply_day_night_lighting": func(): main_node.call("_apply_day_night_lighting"),
		"main._save_state(file write)": func(): main_node.call("_save_state"),
	}
	main_node.set("_persist_state_enabled", true)
	for k in pieces.keys():
		var reps := 100
		var t0 := Time.get_ticks_usec()
		for i in range(reps):
			pieces[k].call()
		var us := float(Time.get_ticks_usec() - t0) / reps
		per_script[k] = {"nodes": 1, "us_per_frame": us}
		print("CALLPROF %s us_per_call=%.1f" % [k, us])
	main_node.set("_persist_state_enabled", false)
	return per_script


# ---------------------------------------------------------------------------
# Scenarios
# ---------------------------------------------------------------------------

func _world3d() -> Node3D:
	return sub_viewport.get_node("World3D") as Node3D


func _npcs() -> Array:
	var list: Array = []
	var bm: BotNPCManager = main_node.get("bot_manager")
	for b in bm.bots.values():
		list.append(b)
	list.append(main_node.get("hermes"))
	list.append(main_node.get("clara_sim"))
	var pm = main_node.get("pet_manager")
	if pm != null:
		for c in pm.get_children():
			if c is Node3D:
				list.append(c)
	for n in _all_nodes(_world3d()):
		if n is AmbientSimNPC and not (n in list):
			list.append(n)
	return list


func _hide(n: Node) -> void:
	if n == null or not is_instance_valid(n):
		return
	_hidden.append([n, n.get("visible"), n.process_mode])
	if n is Node3D or n is CanvasItem:
		n.set("visible", false)
	n.process_mode = Node.PROCESS_MODE_DISABLED


func _restore() -> void:
	# Reverse order: a node hidden twice must end with its first (original) state.
	_hidden.reverse()
	for h in _hidden:
		if is_instance_valid(h[0]):
			if h[1] != null:
				h[0].set("visible", h[1])
			h[0].process_mode = h[2]
	_hidden.clear()
	cam_rig.set_yaw_step(0, true)
	var sw: SmartWallSystem = main_node.get("smart_walls")
	if sw != null:
		sw.set_floor_auto_mode(true)
	await _wait(0.3)


func _setup_empty() -> void:
	# Sky, ground light and camera only: every world child except lights/env/camera hidden.
	var w := _world3d()
	for c in w.get_children():
		if c is IsometricCameraRig or c is WorldEnvironment or c is DirectionalLight3D or c is MasterPlayer:
			continue
		_hide(c)
	var gf = main_node.get("grass_field")
	_hide(gf)
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(-2.0, 0.0, 10.0), 14.0)


func _setup_no_npcs() -> void:
	for n in _npcs():
		_hide(n)
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(0.0, 0.5, 1.8), 9.0)


func _setup_full_follow() -> void:
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(0.0, 0.5, 1.8), 9.0)


func _setup_lawn() -> void:
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(-2.0, 0.0, 10.0), 14.0)


func _setup_pan() -> void:
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(-16.0, 0.5, 14.0), 12.0)


func _tick_pan(t: float) -> void:
	var u := fmod(t, 8.0) / 8.0
	var a := u * TAU
	cam_rig.focus_world_point(Vector3(sin(a) * 16.0, 0.5, 6.0 + cos(a) * 10.0), 12.0)


func _setup_rotate() -> void:
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(0.0, 0.5, 1.8), 10.0)


var _last_rot_slot := -1


func _tick_rotate(t: float) -> void:
	var slot := int(t / 1.0)
	if slot == _last_rot_slot:
		return
	_last_rot_slot = slot
	cam_rig.rotate_cw()
	var sw: SmartWallSystem = main_node.get("smart_walls")
	if sw != null and slot % 2 == 1:
		sw.step_manual_storey(1 if (slot / 2) % 2 == 0 else -1)
		main_node.call("_sync_camera_focus_y_for_floor_mode")


func _setup_full_wide() -> void:
	main_node.set("day_night_cycle_enabled", true)
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(-2.0, 0.5, 6.0), 16.0)


func _tick_full(t: float) -> void:
	var a := t * 0.35
	cam_rig.focus_world_point(Vector3(-2.0 + sin(a) * 8.0, 0.5, 6.0 + cos(a) * 6.0), 16.0)
	if int(t * 10.0) % 25 == 0:
		_tick_rotate(t)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

func _processing_census() -> Dictionary:
	var out := {}
	for node in _all_nodes(main_node):
		var p: bool = node.is_processing()
		var pp: bool = node.is_physics_processing()
		if not (p or pp):
			continue
		var scr: Script = node.get_script()
		var key: String = scr.resource_path.get_file() if scr != null else node.get_class()
		var e: Dictionary = out.get(key, {"process": 0, "physics": 0})
		e.process += 1 if p else 0
		e.physics += 1 if pp else 0
		out[key] = e
	return out


func _all_nodes(n: Node) -> Array:
	var list: Array = [n]
	for c in n.get_children():
		list.append_array(_all_nodes(c))
	return list


func _wait(s: float) -> void:
	await create_timer(s).timeout


func _view(sid: String, cid: String, cname: String, agent: String, status: String) -> Dictionary:
	return {
		"sessionId": sid, "characterId": cid, "characterName": cname, "agentId": agent,
		"agentProfileId": null, "providerId": "prov_%s" % agent, "providerKind": agent,
		"modelId": "", "title": "Bench", "operationalStatus": status, "activeTool": null,
		"connected": true, "running": status != "idle", "lastError": null,
		"lastMessageAt": 1000, "updatedAt": 1000,
	}


static func _mean(a: PackedFloat64Array) -> float:
	if a.is_empty():
		return 0.0
	var s := 0.0
	for v in a:
		s += v
	return s / float(a.size())


static func _sum(a: PackedFloat64Array) -> float:
	var s := 0.0
	for v in a:
		s += v
	return s


static func _sum_i32(a: PackedInt32Array) -> int:
	var s := 0
	for v in a:
		s += v
	return s


static func _count_nonzero(a: PackedInt32Array) -> int:
	var c := 0
	for v in a:
		if v > 0:
			c += 1
	return c


static func _mean_i(a: PackedInt64Array) -> float:
	if a.is_empty():
		return 0.0
	var s := 0.0
	for v in a:
		s += float(v)
	return s / float(a.size())


static func _pct(a: PackedFloat64Array, p: float) -> float:
	if a.is_empty():
		return 0.0
	var s := a.duplicate()
	s.sort()
	return s[mini(s.size() - 1, int(s.size() * p))]


## Mean of the slowest `frac` of frames (sorted ascending input) — "1% low" convention.
static func _mean_tail(sorted: PackedFloat64Array, frac: float) -> float:
	var n := sorted.size()
	var k := maxi(1, int(ceil(n * frac)))
	var s := 0.0
	for i in range(n - k, n):
		s += sorted[i]
	return s / float(k)


static func _count_over(a: PackedFloat64Array, ms: float) -> int:
	var c := 0
	for v in a:
		if v > ms:
			c += 1
	return c
