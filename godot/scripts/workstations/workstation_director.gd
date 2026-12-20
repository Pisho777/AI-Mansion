class_name WorkstationDirector
extends Node

## Workstation director (WS-SYS-01): keeps every Monitor Crell in the world in step with the
## backend.
##   - registers the monitors the world built (office desks, mansion rooms, builder items);
##   - puts each station's wallpaper on its screen (built-in art or cached image);
##   - distance LOD: far = wallpaper only, near = the agent's last real screenshot,
##     interactive = live capture of the agent's own window (one station at a time);
##   - fetches image bytes over the authenticated bridge only when a screen shows them,
##     one request per station at a time, newest frame wins;
##   - draws cursor / click / navigation only from real agent events, dropping late
##     duplicates and events older than a few seconds;
##   - opens the station panel on [F]/[E] and relays Observar / Assumir / Devolver / Encerrar.
## Status colours stay with OfficeDisplays (presence); this node never invents a state.

signal station_view_changed(workstation_id: String, view: Dictionary)
signal station_frame_changed(workstation_id: String)
signal station_action(workstation_id: String, event: Dictionary)
signal control_result(workstation_id: String, ok: bool, message: String)

const GROUP := "workstation_director"
const NEAR_RADIUS := 3.6
const LOD_INTERVAL := 0.4
const SCAN_INTERVAL := 2.0
const ACTION_MAX_AGE_MS := 8000
const FRAME_STALE_MS := 10 * 60 * 1000
const LIVE_STALE_MS := 3000

var backend: Node = null
var player: Node3D = null
var panel: Control = null

## workstation_id -> WorkstationMonitor
var monitors: Dictionary = {}
## workstation_id -> view Dictionary from the backend
var views: Dictionary = {}
var assignments: Dictionary = {}
## wallpaper id -> entry Dictionary
var wallpaper_entries: Dictionary = {}
var registered_signature: String = ""

var _wall_textures: Dictionary = {}
var _wall_loading: Dictionary = {}
## workstation_id -> newest frame meta announced by the backend
var _latest_frame: Dictionary = {}
var _frame_inflight: Dictionary = {}
var _seen_actions: Dictionary = {}
var _lod_timer: float = 0.0
var _scan_timer: float = 0.0
var _registering: bool = false
var _interactive_id: String = ""


func _ready() -> void:
	name = "WorkstationDirector"
	add_to_group(GROUP)


func bind(p_backend: Node, p_player: Node3D) -> void:
	backend = p_backend
	player = p_player
	if backend == null:
		return
	if backend.has_signal("workstation_event") and not backend.workstation_event.is_connected(_on_workstation_event):
		backend.workstation_event.connect(_on_workstation_event)
	if backend.has_signal("backend_connection_changed") and not backend.backend_connection_changed.is_connected(_on_backend_connection):
		backend.backend_connection_changed.connect(_on_backend_connection)
	_apply_default_wallpapers()


func bind_panel(p_panel: Control) -> void:
	panel = p_panel


func _process(delta: float) -> void:
	_scan_timer -= delta
	if _scan_timer <= 0.0:
		_scan_timer = SCAN_INTERVAL
		_scan_monitors()
	_lod_timer -= delta
	if _lod_timer <= 0.0:
		_lod_timer = LOD_INTERVAL
		_update_lod()


# ------------------------------------------------------------------ registry

func _scan_monitors() -> void:
	var found: Dictionary = {}
	for node in get_tree().get_nodes_in_group(WorkstationMonitor.GROUP):
		if not is_instance_valid(node) or not (node is WorkstationMonitor):
			continue
		var m := node as WorkstationMonitor
		if m.workstation_id == "":
			continue
		found[m.workstation_id] = m
	var ids := found.keys()
	ids.sort()
	var signature := ",".join(PackedStringArray(ids))
	var added := false
	for id in found:
		if not monitors.has(id) or monitors[id] != found[id]:
			added = true
	monitors = found
	if added:
		_apply_default_wallpapers()
	if signature != registered_signature:
		_register(signature)


func _register(signature: String) -> void:
	if backend == null or _registering or not _backend_connected():
		return
	var stations: Array = []
	for id in monitors:
		var m: WorkstationMonitor = monitors[id]
		stations.append({
			"workstationId": id,
			"label": m.display_label.left(120),
			"roomId": m.room_id.left(120),
			"kind": station_kind(m),
		})
	if stations.is_empty():
		return
	_registering = true
	backend.workstation_request("workstations_register", HTTPClient.METHOD_POST, "/v1/workstations/register", {"stations": stations}, func(ok: bool, _status: int, data: Dictionary) -> void:
		_registering = false
		if not ok:
			return
		registered_signature = signature
		_ingest_views(data.get("stations", []))
		_set_assignments(data.get("assignments", {}))
		_fetch_wallpapers()
	)


static func station_kind(m: WorkstationMonitor) -> String:
	var holder := m.get_parent()
	if holder != null and holder.has_meta("object_id"):
		return "builder"
	if m.workstation_id.begins_with("mansion_"):
		return "mansion"
	return "office"


func _backend_connected() -> bool:
	return backend != null and bool(backend.get("is_backend_connected"))


func _on_backend_connection(connected: bool, _reason: String) -> void:
	if connected:
		registered_signature = ""
		_scan_timer = 0.0
	else:
		# Without the backend nothing shown can be confirmed as current.
		for id in monitors:
			var m: WorkstationMonitor = monitors[id]
			m.set_frame_live(false)
		_interactive_id = ""


func _ingest_views(list: Variant) -> void:
	if not (list is Array):
		return
	for v in list:
		if v is Dictionary:
			_apply_view(v)


func _apply_view(view: Dictionary) -> void:
	var id := str(view.get("workstationId", ""))
	if id == "":
		return
	views[id] = view
	var lf: Variant = view.get("lastFrame")
	if lf is Dictionary and not (lf as Dictionary).is_empty():
		_note_frame(id, lf)
	elif monitors.has(id):
		var m: WorkstationMonitor = monitors[id]
		if m.has_frame() and str(m.frame_meta.get("source", "")) != "window_capture":
			# The backend forgot the frame (TTL, privacy stop): so do we.
			m.clear_frame()
			_latest_frame.erase(id)
	var capture := str(view.get("captureStatus", ""))
	if monitors.has(id):
		var mon: WorkstationMonitor = monitors[id]
		if capture != "live":
			mon.set_frame_live(false)
	if str(view.get("displayMode", "")) != "interactive" and _interactive_id == id:
		_interactive_id = ""
	station_view_changed.emit(id, view)


# ------------------------------------------------------------------ wallpapers

func _set_assignments(a: Variant) -> void:
	if a is Dictionary:
		assignments = (a as Dictionary).duplicate()
	for id in monitors:
		_apply_wallpaper(id)


func _fetch_wallpapers() -> void:
	if backend == null:
		return
	backend.workstation_request("workstations_wallpapers", HTTPClient.METHOD_GET, "/v1/workstations/wallpapers", {}, func(ok: bool, _s: int, data: Dictionary) -> void:
		if not ok:
			return
		wallpaper_entries.clear()
		for e in data.get("wallpapers", []):
			if e is Dictionary:
				wallpaper_entries[str(e.get("id", ""))] = e
		_set_assignments(data.get("assignments", assignments))
	)


func _apply_default_wallpapers() -> void:
	for id in monitors:
		var m: WorkstationMonitor = monitors[id]
		if m.wallpaper_id == "":
			m.set_wallpaper_texture(WallpaperArt.texture_for(WallpaperArt.DEFAULT_SPEC), str(WallpaperArt.DEFAULT_SPEC["id"]))
		if assignments.has(id):
			_apply_wallpaper(id)


func _apply_wallpaper(ws_id: String) -> void:
	if not monitors.has(ws_id):
		return
	var m: WorkstationMonitor = monitors[ws_id]
	var wid := str(assignments.get(ws_id, ""))
	if wid == "" or wid == m.wallpaper_id:
		return
	var entry: Dictionary = wallpaper_entries.get(wid, {})
	var spec: Variant = entry.get("spec")
	if spec is Dictionary:
		m.set_wallpaper_texture(WallpaperArt.texture_for(spec), wid)
		return
	if _wall_textures.has(wid):
		m.set_wallpaper_texture(_wall_textures[wid], wid)
		return
	if entry.is_empty():
		return  # catalog not loaded yet
	_load_wallpaper_image(wid)


func _load_wallpaper_image(wid: String) -> void:
	if _wall_loading.has(wid) or backend == null:
		return
	_wall_loading[wid] = true
	backend.workstation_fetch_bytes("/v1/workstations/wallpapers/%s/image" % wid.uri_encode(), func(ok: bool, _s: int, bytes: PackedByteArray, _h: Dictionary) -> void:
		_wall_loading.erase(wid)
		if not ok:
			return
		var img := Image.new()
		if img.load_jpg_from_buffer(bytes) != OK:
			return
		img.generate_mipmaps()
		_wall_textures[wid] = ImageTexture.create_from_image(img)
		for id in monitors:
			if str(assignments.get(id, "")) == wid:
				var mon: WorkstationMonitor = monitors[id]
				mon.set_wallpaper_texture(_wall_textures[wid], wid)
	)


# ------------------------------------------------------------------ distance LOD & frames

func _update_lod() -> void:
	if player == null or not is_instance_valid(player):
		return
	var p := player.global_position
	for id in monitors:
		var m: WorkstationMonitor = monitors[id]
		if not is_instance_valid(m):
			continue
		var mode := "far"
		if id == _interactive_id:
			mode = "interactive"
		elif m.is_visible_in_tree() and m.global_position.distance_to(p) <= NEAR_RADIUS:
			mode = "near"
		if mode != "far":
			_expire_old_frame(id, m)
		m.set_display_mode(mode)
		if mode != "far":
			_maybe_fetch_frame(id)
	# Live badge only while live frames keep arriving.
	if _interactive_id != "" and monitors.has(_interactive_id):
		var im: WorkstationMonitor = monitors[_interactive_id]
		if im.frame_is_live and _now_ms() - int(im.frame_meta.get("receivedAt", 0)) > LIVE_STALE_MS:
			im.set_frame_live(false)


func _expire_old_frame(id: String, m: WorkstationMonitor) -> void:
	if not m.has_frame():
		return
	if _now_ms() - int(m.frame_meta.get("capturedAt", 0)) > FRAME_STALE_MS and str(m.frame_meta.get("source", "")) != "window_capture":
		m.clear_frame()


func _note_frame(id: String, meta: Dictionary) -> void:
	var prev: Dictionary = _latest_frame.get(id, {})
	if not prev.is_empty() and int(prev.get("capturedAt", 0)) > int(meta.get("capturedAt", 0)) and str(prev.get("source", "")) == str(meta.get("source", "")):
		return  # late event about an older frame
	_latest_frame[id] = meta


func _maybe_fetch_frame(id: String) -> void:
	if not _latest_frame.has(id) or _frame_inflight.has(id) or backend == null:
		return
	var meta: Dictionary = _latest_frame[id]
	var m: WorkstationMonitor = monitors.get(id)
	if m == null:
		return
	var fid := str(meta.get("frameId", ""))
	if fid == "" or str(m.frame_meta.get("frameId", "")) == fid:
		return
	_frame_inflight[id] = fid
	backend.workstation_fetch_bytes("/v1/workstations/%s/frame?frameId=%s" % [id.uri_encode(), fid.uri_encode()], func(ok: bool, status: int, bytes: PackedByteArray, headers: Dictionary) -> void:
		_frame_inflight.erase(id)
		if not monitors.has(id):
			return
		var mon: WorkstationMonitor = monitors[id]
		if not ok:
			if status == 404 and str((_latest_frame.get(id, {}) as Dictionary).get("frameId", "")) == fid:
				_latest_frame.erase(id)
			return
		var img := Image.new()
		var ctype := str(headers.get("content-type", ""))
		var err := img.load_png_from_buffer(bytes) if ctype.contains("png") else img.load_jpg_from_buffer(bytes)
		if err != OK:
			return
		var source := str(headers.get("x-frame-source", meta.get("source", "")))
		var shown := {
			"frameId": str(headers.get("x-frame-id", fid)),
			"sequence": int(str(headers.get("x-frame-sequence", "0"))),
			"capturedAt": int(str(headers.get("x-frame-captured-at", str(meta.get("capturedAt", 0))))),
			"source": source,
			"width": img.get_width(),
			"height": img.get_height(),
			"url": str(meta.get("url", "")),
			"receivedAt": _now_ms(),
		}
		var live := source == "window_capture" and id == _interactive_id
		mon.set_frame_image(img, shown, live)
		station_frame_changed.emit(id)
		# A newer frame arrived meanwhile: fetch it now.
		var newest := str((_latest_frame.get(id, {}) as Dictionary).get("frameId", ""))
		if newest != "" and newest != shown["frameId"]:
			_maybe_fetch_frame(id)
	)


# ------------------------------------------------------------------ backend events

func _on_workstation_event(event_type: String, payload: Dictionary) -> void:
	match event_type:
		"workstation.status_changed":
			var v: Variant = payload.get("workstation")
			if v is Dictionary:
				_apply_view(v)
		"workstation.frame":
			var f: Variant = payload.get("frame")
			if f is Dictionary:
				var id := str((f as Dictionary).get("workstationId", ""))
				if monitors.has(id):
					_note_frame(id, f)
					var m: WorkstationMonitor = monitors[id]
					if m.display_mode != "far":
						_maybe_fetch_frame(id)
		"workstation.action":
			var e: Variant = payload.get("event")
			if e is Dictionary:
				_on_action(e)
		"workstation.capture":
			var id2 := str(payload.get("workstationId", ""))
			if views.has(id2):
				var view: Dictionary = (views[id2] as Dictionary).duplicate()
				view["captureStatus"] = str(payload.get("captureStatus", ""))
				view["captureReason"] = payload.get("reason")
				_apply_view(view)
			if str(payload.get("captureStatus", "")) != "live" and monitors.has(id2):
				var cm: WorkstationMonitor = monitors[id2]
				if str(cm.frame_meta.get("source", "")) == "window_capture":
					cm.clear_frame()
		"workstation.control":
			var id3 := str(payload.get("workstationId", ""))
			var state := str(payload.get("state", ""))
			if state in ["granted", "denied", "released"]:
				control_result.emit(id3, state != "denied", str(payload.get("message", "")))
		"workstation.wallpapers_changed":
			_set_assignments(payload.get("assignments", {}))
			_fetch_wallpapers()


func _on_action(e: Dictionary) -> void:
	var id := str(e.get("workstationId", ""))
	var eid := str(e.get("eventId", ""))
	if not monitors.has(id) or eid == "" or _seen_actions.has(eid):
		return
	_seen_actions[eid] = true
	if _seen_actions.size() > 500:
		_seen_actions.clear()
	if _now_ms() - int(e.get("timestamp", 0)) > ACTION_MAX_AGE_MS:
		return  # too late to be shown as what the agent is doing now
	var m: WorkstationMonitor = monitors[id]
	var kind := str(e.get("kind", ""))
	var uv := action_uv(e, m.frame_meta)
	if kind == "navigate" or kind == "tab":
		m.flash_navigation()
	elif uv.x >= 0.0:
		if kind in ["click", "double_click", "drag"]:
			m.show_click(uv)
		elif kind in ["move", "scroll"]:
			m.show_cursor(uv)
	station_action.emit(id, e)


## Agent pixel coordinates -> frame UV, only when the coordinate space is known and
## matches the frame on screen (a live capture has another size: no cursor then).
static func action_uv(e: Dictionary, frame_meta: Dictionary) -> Vector2:
	if not e.has("x") or not e.has("y") or e.get("x") == null or e.get("y") == null:
		return Vector2(-1, -1)
	var sw := float(e.get("spaceWidth", 0) if e.get("spaceWidth") != null else 0)
	var sh := float(e.get("spaceHeight", 0) if e.get("spaceHeight") != null else 0)
	if sw <= 0.0 or sh <= 0.0:
		return Vector2(-1, -1)
	if str(frame_meta.get("source", "")) != "mcp_screenshot":
		return Vector2(-1, -1)
	if int(frame_meta.get("width", 0)) != int(sw) or int(frame_meta.get("height", 0)) != int(sh):
		return Vector2(-1, -1)
	return Vector2(float(e["x"]) / sw, float(e["y"]) / sh)


# ------------------------------------------------------------------ station panel & control

func open_station(monitor: Node) -> void:
	if not (monitor is WorkstationMonitor):
		return
	var m := monitor as WorkstationMonitor
	if m.workstation_id == "":
		return
	if panel != null and panel.has_method("open_for"):
		panel.call("open_for", self, m.workstation_id)
	refresh_station(m.workstation_id)
	_maybe_fetch_frame(m.workstation_id)


func refresh_station(id: String) -> void:
	if backend == null:
		return
	backend.workstation_request("workstation_get", HTTPClient.METHOD_GET, "/v1/workstations/%s" % id.uri_encode(), {}, func(ok: bool, _s: int, data: Dictionary) -> void:
		var st: Variant = data.get("station")
		if ok and st is Dictionary:
			_apply_view(st)
	)


## action: observe | take | release | end
func request_control(id: String, action: String) -> void:
	if backend == null or not _backend_connected():
		control_result.emit(id, false, "Sem conexão com o backend local.")
		return
	if action == "observe" or action == "take":
		_interactive_id = id
	backend.workstation_request("workstation_control", HTTPClient.METHOD_POST, "/v1/workstations/%s/control" % id.uri_encode(), {"action": action}, func(ok: bool, _s: int, data: Dictionary) -> void:
		var st: Variant = data.get("station")
		if st is Dictionary:
			_apply_view(st)
		if action == "end":
			if _interactive_id == id:
				_interactive_id = ""
			if monitors.has(id):
				var m: WorkstationMonitor = monitors[id]
				if str(m.frame_meta.get("source", "")) == "window_capture":
					m.clear_frame()
		var msg := str(data.get("message", ""))
		if msg == "" and data.get("error") is Dictionary:
			msg = str((data["error"] as Dictionary).get("message", ""))
		control_result.emit(id, ok, msg)
	)


func get_view(id: String) -> Dictionary:
	return views.get(id, {})


func get_monitor(id: String) -> WorkstationMonitor:
	return monitors.get(id)


func get_interactive_id() -> String:
	return _interactive_id


static func _now_ms() -> int:
	return int(Time.get_unix_time_from_system() * 1000.0)
