extends SceneTree

## WS-SYS-01: WorkstationDirector + WorkstationPanel against a fake backend.
##
## 1. Monitors register with the backend (id, label, room, kind) and get their wallpapers.
## 2. Far monitors never download frames; near ones do, and show them as "last screenshot",
##    never as live.
## 3. Cursor/click only from real events: duplicates, late events and coordinates in another
##    space are dropped.
## 4. Live capture: AO VIVO only while live frames arrive; a capture stop clears the window
##    frame at once; "Encerrar" ends it.
## 5. Panel: header, mode banner, buttons follow the runtime's capabilities, Esc closes and
##    ends the live view.
##
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_workstation_director.gd

class FakeBackend extends Node:
	signal workstation_event(event_type: String, payload: Dictionary)
	signal backend_connection_changed(connected: bool, reason: String)
	var is_backend_connected := true
	var requests: Array = []
	var fetches: Array = []
	var views: Dictionary = {}
	var frames: Dictionary = {}

	func workstation_request(action: String, method: int, path: String, body: Dictionary, cb: Callable) -> void:
		requests.append({"action": action, "method": method, "path": path, "body": body})
		if path == "/v1/workstations/register":
			var stations: Array = []
			var assignments := {}
			for s in body.get("stations", []):
				var id := str(s["workstationId"])
				views[id] = _view(id)
				stations.append(views[id])
				assignments[id] = "builtin:noir-arcos" if id == "ws-a" else "builtin:esmeralda"
			cb.call(true, 200, {"stations": stations, "assignments": assignments})
		elif path == "/v1/workstations/wallpapers":
			cb.call(true, 200, {"wallpapers": [
				{"id": "builtin:noir-arcos", "source": "builtin", "spec": {"id": "builtin:noir-arcos", "style": "arches", "colors": ["#08090C", "#15161B", "#C5AA72"]}},
				{"id": "builtin:esmeralda", "source": "builtin", "spec": {"id": "builtin:esmeralda", "style": "glow", "colors": ["#08090C", "#0F2A22", "#55B99A"]}},
			]})
		elif path.ends_with("/control"):
			var id := path.get_slice("/", 3)
			var v: Dictionary = views[id].duplicate(true)
			var action_name := str(body.get("action", ""))
			if action_name == "observe":
				v["displayMode"] = "interactive"
				v["controlMode"] = "observing"
				v["captureStatus"] = "live"
			elif action_name == "end":
				v["displayMode"] = "near"
				v["controlMode"] = "agent"
				v["captureStatus"] = "stopped"
			views[id] = v
			var out: Dictionary = v.duplicate(true)
			out["lastFrame"] = _frame_meta(id)
			cb.call(true, 200, {"station": out, "message": "ok:" + action_name})
		else:
			var id2 := path.get_slice("/", 3)
			var v2: Dictionary = views.get(id2, {}).duplicate(true)
			v2["lastFrame"] = _frame_meta(id2)
			cb.call(true, 200, {"station": v2})

	func _frame_meta(id: String) -> Variant:
		if not frames.has(id):
			return null
		var f: Dictionary = frames[id]
		return {"workstationId": id, "frameId": f["id"], "source": f["source"], "capturedAt": f["at"]}

	func workstation_fetch_bytes(path: String, cb: Callable) -> void:
		fetches.append(path)
		var id := path.get_slice("/", 3)
		if frames.has(id):
			var f: Dictionary = frames[id]
			cb.call(true, 200, f["bytes"], {"content-type": "image/png", "x-frame-id": f["id"], "x-frame-source": f["source"], "x-frame-captured-at": str(f["at"]), "x-frame-sequence": "1"})
		else:
			cb.call(false, 404, PackedByteArray(), {})

	func _view(id: String) -> Dictionary:
		return {
			"workstationId": id, "label": "Mesa " + id, "agentId": "p1" if id == "ws-a" else null,
			"agentName": "Ilustrador" if id == "ws-a" else null, "departmentName": "Arte",
			"status": "working" if id == "ws-a" else "free", "displayMode": "far", "controlMode": "agent",
			"captureStatus": "idle", "captureReason": null, "sessionId": "s-1", "taskTitle": "Capa",
			"workingDirectory": "D:/proj", "lastActivityAt": null, "lastFrame": null,
			"capabilities": {"screenshots": true, "liveCapture": true, "takeControl": id == "ws-a", "limitations": ["limite de teste"]},
		}


var _passes := 0
var _fails := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: " + msg)
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _png(w: int, h: int, c: Color) -> PackedByteArray:
	var img := Image.create(w, h, false, Image.FORMAT_RGB8)
	img.fill(c)
	return img.save_png_to_buffer()


func _now() -> int:
	return int(Time.get_unix_time_from_system() * 1000.0)


func _run() -> void:
	var world := Node3D.new()
	root.add_child(world)
	var player := Node3D.new()
	world.add_child(player)
	var near_m := WorkstationMonitor.spawn(world, "MonA", Vector3(1, 0, 0), 0, 1.0, "ws-a", "arte", "Mesa A")
	var far_m := WorkstationMonitor.spawn(world, "MonB", Vector3(30, 0, 0), 0, 1.0, "ws-b", "arte", "Mesa B")
	var backend := FakeBackend.new()
	root.add_child(backend)
	var director := WorkstationDirector.new()
	root.add_child(director)
	director.bind(backend, player)
	var hud := CanvasLayer.new()
	root.add_child(hud)
	var panel := WorkstationPanel.new()
	hud.add_child(panel)
	director.bind_panel(panel)
	await process_frame
	await process_frame
	director._scan_monitors()

	# 1. registration + wallpapers
	var reg: Array = backend.requests.filter(func(r: Dictionary) -> bool: return r["path"] == "/v1/workstations/register")
	_assert(reg.size() == 1, "Monitors registered once with the backend")
	var sent: Array = reg[0]["body"]["stations"] if reg.size() > 0 else []
	var ids := sent.map(func(s: Dictionary) -> String: return s["workstationId"])
	_assert(ids.has("ws-a") and ids.has("ws-b") and sent[0]["kind"] == "office", "Registration carries ids and kind (%s)" % str(ids))
	_assert(near_m.wallpaper_id == "builtin:noir-arcos" and far_m.wallpaper_id == "builtin:esmeralda", "Assigned built-in wallpapers are drawn (%s, %s)" % [near_m.wallpaper_id, far_m.wallpaper_id])
	director._scan_monitors()
	_assert(backend.requests.filter(func(r: Dictionary) -> bool: return r["path"] == "/v1/workstations/register").size() == 1, "No re-registration while the monitor set is unchanged")

	# 2. distance LOD and frames
	director._update_lod()
	_assert(near_m.display_mode == "near" and far_m.display_mode == "far", "Near/far modes follow the Master's distance")
	backend.frames["ws-a"] = {"bytes": _png(64, 32, Color.RED), "id": "f1", "source": "mcp_screenshot", "at": _now()}
	backend.frames["ws-b"] = {"bytes": _png(64, 32, Color.BLUE), "id": "f2", "source": "mcp_screenshot", "at": _now()}
	backend.workstation_event.emit("workstation.frame", {"frame": {"workstationId": "ws-a", "frameId": "f1", "source": "mcp_screenshot", "capturedAt": _now()}})
	backend.workstation_event.emit("workstation.frame", {"frame": {"workstationId": "ws-b", "frameId": "f2", "source": "mcp_screenshot", "capturedAt": _now()}})
	_assert(not backend.fetches.any(func(p: String) -> bool: return p.contains("/ws-b/")), "Far monitor never downloads frames")
	_assert(near_m.get_shown_kind() == "frame" and near_m.frame_meta.get("frameId") == "f1", "Near monitor shows the agent's real screenshot")
	_assert(int(near_m.get_screen_material().get_shader_parameter("freshness")) == 1 and not near_m.frame_is_live, "A screenshot is badged as last screenshot, never live")
	var fetch_count := backend.fetches.size()
	backend.workstation_event.emit("workstation.frame", {"frame": {"workstationId": "ws-a", "frameId": "f1", "source": "mcp_screenshot", "capturedAt": _now()}})
	_assert(backend.fetches.size() == fetch_count, "The same frame is not downloaded twice")

	# 3. actions
	var mat := near_m.get_screen_material()
	var ev := {"eventId": "e1", "workstationId": "ws-a", "kind": "click", "timestamp": _now(), "x": 32, "y": 16, "spaceWidth": 64, "spaceHeight": 32}
	backend.workstation_event.emit("workstation.action", {"event": ev})
	var click_uv: Vector2 = mat.get_shader_parameter("click_uv")
	_assert(click_uv.distance_to(Vector2(0.5, 0.5)) < 0.01 and float(mat.get_shader_parameter("click_age")) >= 0.0, "Real click is drawn where the agent clicked (%s)" % str(click_uv))
	mat.set_shader_parameter("click_age", -1.0)
	near_m._click_age = -1.0
	backend.workstation_event.emit("workstation.action", {"event": ev})
	_assert(float(mat.get_shader_parameter("click_age")) < 0.0, "Duplicate action ignored")
	var late := ev.duplicate()
	late["eventId"] = "e2"
	late["timestamp"] = _now() - 60000
	backend.workstation_event.emit("workstation.action", {"event": late})
	_assert(float(mat.get_shader_parameter("click_age")) < 0.0, "Late action ignored")
	var other_space := ev.duplicate()
	other_space["eventId"] = "e3"
	other_space["spaceWidth"] = 1280
	other_space["spaceHeight"] = 720
	backend.workstation_event.emit("workstation.action", {"event": other_space})
	_assert(float(mat.get_shader_parameter("click_age")) < 0.0, "Coordinates from another space are not drawn")
	var no_xy := {"eventId": "e4", "workstationId": "ws-a", "kind": "click", "timestamp": _now()}
	backend.workstation_event.emit("workstation.action", {"event": no_xy})
	_assert(float(mat.get_shader_parameter("click_age")) < 0.0, "A click without coordinates draws no invented position")

	# 5a. panel open
	director.open_station(near_m)
	_assert(panel.visible, "[F] opens the station panel")
	_assert(panel._title.text == "Ilustrador" and panel._mode_banner.text == "AGENTE EM EXECUÇÃO", "Panel header and banner (%s / %s)" % [panel._title.text, panel._mode_banner.text])
	_assert(not panel._btn_take.disabled and panel._btn_release.disabled, "Take enabled only when the runtime supports it; release disabled")
	_assert(panel._view.texture != null and panel._view_badge.text.begins_with("ÚLTIMO SCREENSHOT"), "Panel shows the screenshot labelled as such (%s)" % panel._view_badge.text)

	# 4. live capture
	panel._send("observe")
	_assert(director.get_interactive_id() == "ws-a" and panel._mode_banner.text.begins_with("OBSERVANDO"), "Observar starts the live view (%s)" % panel._mode_banner.text)
	backend.frames["ws-a"] = {"bytes": _png(80, 40, Color.GREEN), "id": "live1", "source": "window_capture", "at": _now()}
	backend.workstation_event.emit("workstation.frame", {"frame": {"workstationId": "ws-a", "frameId": "live1", "source": "window_capture", "capturedAt": _now()}})
	director._update_lod()
	_assert(near_m.display_mode == "interactive" and near_m.frame_is_live and int(mat.get_shader_parameter("freshness")) == 2, "Live window frames are badged live")
	panel._refresh_badge()
	_assert(panel._view_badge.text.contains("AO VIVO"), "Panel says AO VIVO while live frames arrive")
	near_m.frame_meta["receivedAt"] = _now() - 10000
	director._update_lod()
	_assert(not near_m.frame_is_live, "Live badge drops when frames stop arriving")
	backend.workstation_event.emit("workstation.capture", {"workstationId": "ws-a", "captureStatus": "stopped", "reason": "Captura interrompida pelo Master."})
	_assert(not near_m.has_frame(), "A capture stop clears the window frame at once")

	# 5b. Esc closes and ends
	var before := backend.requests.size()
	panel._send("observe")
	var esc := InputEventKey.new()
	esc.keycode = KEY_ESCAPE
	esc.pressed = true
	panel._input(esc)
	var last: Dictionary = backend.requests[backend.requests.size() - 1]
	_assert(not panel.visible and backend.requests.size() > before and last["body"].get("action") == "end", "Esc closes the panel and ends the live view")
	_assert(director.get_interactive_id() == "", "No station stays interactive after closing")

	# privacy: backend forgot the frame -> monitor forgets it too
	backend.frames["ws-a"] = {"bytes": _png(64, 32, Color.RED), "id": "f9", "source": "mcp_screenshot", "at": _now()}
	backend.workstation_event.emit("workstation.frame", {"frame": {"workstationId": "ws-a", "frameId": "f9", "source": "mcp_screenshot", "capturedAt": _now()}})
	director._update_lod()
	_assert(near_m.has_frame(), "Screenshot shown again")
	var v: Dictionary = backend.views["ws-a"].duplicate(true)
	v["lastFrame"] = null
	backend.workstation_event.emit("workstation.status_changed", {"workstation": v})
	_assert(not near_m.has_frame(), "When the backend drops the frame (TTL / stop) the monitor drops it too")

	print("\n=== test_workstation_director: %d passed, %d failed ===" % [_passes, _fails])
	quit(1 if _fails > 0 else 0)
