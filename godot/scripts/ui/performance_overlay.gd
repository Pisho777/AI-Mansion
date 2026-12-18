extends PanelContainer

## PERF-001 — discreet diagnostic overlay (off by default; Graphics settings or F3).
##
## Shows only numbers Godot really measures: FPS, frame time (average and worst of the
## last half second), main-thread script time (process + physics callbacks), the 3D
## viewport's render CPU and GPU time, draw calls, primitives, objects, RAM and VRAM.
## Godot has no CPU/GPU utilisation percentage, so the panel says so instead of
## inventing one (use Task Manager or nvidia-smi for that).

const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")
const REFRESH_SEC := 0.5

var measured_viewport: Viewport = null
var frame_limit_text: String = ""

var _label: Label
var _acc_time := 0.0
var _frames := 0
var _worst_ms := 0.0
var _last_us := 0
var _probe_start: _Probe
var _probe_end: _Probe
var _script_ms_acc := 0.0


## Timestamps the start and end of the _process/_physics_process passes (priority
## extremes) to measure this frame's script time; the engine's own monitors report the
## worst value of the last second instead.
class _Probe extends Node:
	var is_start := true
	var peer: _Probe
	var t0 := 0
	var tp0 := 0
	var frame_us := 0

	func _process(_d: float) -> void:
		if is_start:
			t0 = Time.get_ticks_usec()
		else:
			peer.frame_us += Time.get_ticks_usec() - peer.t0

	func _physics_process(_d: float) -> void:
		if is_start:
			tp0 = Time.get_ticks_usec()
		else:
			peer.frame_us += Time.get_ticks_usec() - peer.tp0


func _init() -> void:
	name = "PerformanceOverlay"
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	visible = false
	add_theme_stylebox_override("panel", MansionNoirTheme.make_panel_style(MansionNoirTheme.SURFACE_OVERLAY_BG, 8, MansionNoirTheme.COLOR_BORDER_STRONG))
	_label = Label.new()
	_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_label.add_theme_font_size_override("font_size", 11)
	_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	_label.text = "…"
	add_child(_label)


func _ready() -> void:
	set_anchors_preset(Control.PRESET_TOP_RIGHT)
	position = Vector2(get_viewport_rect().size.x - 300.0, 54.0)
	set_process(false)


func set_enabled(on: bool) -> void:
	if on == visible:
		return
	visible = on
	set_process(on)
	_set_probes(on)
	_set_measuring(on)
	_acc_time = 0.0
	_frames = 0
	_worst_ms = 0.0
	_script_ms_acc = 0.0
	_last_us = Time.get_ticks_usec()


func is_enabled() -> bool:
	return visible


func _unhandled_key_input(event: InputEvent) -> void:
	var k := event as InputEventKey
	if k != null and k.pressed and not k.echo and k.keycode == KEY_F3:
		set_enabled(not visible)
		get_viewport().set_input_as_handled()


func _process(delta: float) -> void:
	var now := Time.get_ticks_usec()
	var ft_ms := float(now - _last_us) / 1000.0 if _last_us > 0 else delta * 1000.0
	_last_us = now
	_worst_ms = maxf(_worst_ms, ft_ms)
	_frames += 1
	_acc_time += delta
	if _probe_start != null:
		_script_ms_acc += float(_probe_start.frame_us) / 1000.0
		_probe_start.frame_us = 0
	if _acc_time < REFRESH_SEC:
		return
	var fps := float(_frames) / _acc_time
	var avg_ms := _acc_time * 1000.0 / float(_frames)
	var script_ms := _script_ms_acc / float(_frames)
	var lines: Array[String] = []
	lines.append("FPS %d   ·   %.2f ms (pior %.2f ms)" % [int(round(fps)), avg_ms, _worst_ms])
	lines.append("Scripts (process+física): %.2f ms" % script_ms)
	if measured_viewport != null and is_instance_valid(measured_viewport):
		var rid := measured_viewport.get_viewport_rid()
		lines.append("Render CPU %.2f ms   ·   GPU %.2f ms" % [
			RenderingServer.viewport_get_measured_render_time_cpu(rid) + RenderingServer.get_frame_setup_time_cpu(),
			RenderingServer.viewport_get_measured_render_time_gpu(rid)])
	lines.append("Draw calls %d   ·   Primitivas %s" % [
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
		_thousands(RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME))])
	lines.append("Objetos %d   ·   Nós %d" % [
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_OBJECTS_IN_FRAME),
		int(Performance.get_monitor(Performance.OBJECT_NODE_COUNT))])
	lines.append("RAM %.0f MB   ·   VRAM %.0f MB" % [
		Performance.get_monitor(Performance.MEMORY_STATIC) / 1048576.0,
		Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576.0])
	if frame_limit_text != "":
		lines.append(frame_limit_text)
	lines.append("Uso de CPU/GPU (%): não fornecido pelo Godot")
	_label.text = "\n".join(lines)
	size = get_combined_minimum_size()
	position = Vector2(get_viewport_rect().size.x - size.x - 12.0, 54.0)
	_acc_time = 0.0
	_frames = 0
	_worst_ms = 0.0
	_script_ms_acc = 0.0


func _set_probes(on: bool) -> void:
	if on and _probe_start == null:
		_probe_start = _Probe.new()
		_probe_start.is_start = true
		_probe_start.process_priority = -1000000
		_probe_start.process_physics_priority = -1000000
		_probe_end = _Probe.new()
		_probe_end.is_start = false
		_probe_end.peer = _probe_start
		_probe_end.process_priority = 1000000
		_probe_end.process_physics_priority = 1000000
		add_child(_probe_start)
		add_child(_probe_end)
	elif not on and _probe_start != null:
		_probe_start.queue_free()
		_probe_end.queue_free()
		_probe_start = null
		_probe_end = null


func _set_measuring(on: bool) -> void:
	if measured_viewport != null and is_instance_valid(measured_viewport):
		RenderingServer.viewport_set_measure_render_time(measured_viewport.get_viewport_rid(), on)


static func _thousands(v: int) -> String:
	var s := str(v)
	var out := ""
	var n := s.length()
	for i in range(n):
		out += s[i]
		var left := n - 1 - i
		if left > 0 and left % 3 == 0:
			out += "."
	return out
