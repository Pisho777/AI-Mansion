extends SceneTree

## WS-SYS-01 evidence in the real 3D world (windowed, not headless).
## The station feed comes from a stand-in backend that serves REAL images captured from a real
## browser window (--frames=<dir> with live-frame-1.jpg / live-frame-2-after-click.jpg), so
## the monitors, LOD, panel and badges run exactly as with the app.
## Run: Godot_v4.7.2-stable_win64.exe --path godot -s res://tests/capture_workstations.gd
##      -- --out=<dir> --frames=<dir>

class FeedBackend extends Node:
	signal workstation_event(event_type: String, payload: Dictionary)
	signal backend_connection_changed(connected: bool, reason: String)
	var is_backend_connected := true
	var frames: Dictionary = {}
	var views: Dictionary = {}
	var agent_ws := "office_ws_02"
	## Optional real wallpaper images (--wallpapers=<dir of .jpg>), served like the backend does.
	var wall_files: Array = []

	func workstation_request(_a: String, _m: int, path: String, body: Dictionary, cb: Callable) -> void:
		if path == "/v1/workstations/register":
			var out: Array = []
			var assign := {}
			var walls := ["builtin:noir-veludo", "builtin:noir-arcos", "builtin:noir-grade", "builtin:noir-diagonal", "builtin:esmeralda", "builtin:bordo", "builtin:aurora", "builtin:meia-noite"]
			var i := 0
			for s in body.get("stations", []):
				var id := str(s["workstationId"])
				views[id] = _view(id)
				out.append(views[id])
				assign[id] = ("we:%d" % (i % wall_files.size())) if not wall_files.is_empty() else walls[i % walls.size()]
				i += 1
			cb.call(true, 200, {"stations": out, "assignments": assign})
		elif path == "/v1/workstations/wallpapers":
			var list: Array = []
			for spec in _specs():
				list.append({"id": spec["id"], "source": "builtin", "spec": spec})
			for k in wall_files.size():
				list.append({"id": "we:%d" % k, "source": "wallpaper_engine", "name": "WE %d" % k})
			cb.call(true, 200, {"wallpapers": list})
		elif path.ends_with("/control"):
			var id := path.get_slice("/", 3)
			var v: Dictionary = views[id].duplicate(true)
			match str(body.get("action", "")):
				"observe":
					v["displayMode"] = "interactive"; v["controlMode"] = "observing"; v["captureStatus"] = "live"; v["captureReason"] = "Janela: Agente teste - Chromium"
				"take":
					v["displayMode"] = "interactive"; v["controlMode"] = "master"; v["captureStatus"] = "live"
				"end":
					v["displayMode"] = "near"; v["controlMode"] = "agent"; v["captureStatus"] = "stopped"
			views[id] = v
			var o: Dictionary = v.duplicate(true)
			o["lastFrame"] = _meta(id)
			cb.call(true, 200, {"station": o, "message": "Controle do Master: a janela real do agente está na frente. As ações de navegador do agente aguardam até você devolver." if body.get("action") == "take" else ""})
		else:
			var id2 := path.get_slice("/", 3)
			var v2: Dictionary = views.get(id2, {}).duplicate(true)
			v2["lastFrame"] = _meta(id2)
			cb.call(true, 200, {"station": v2})

	func workstation_fetch_bytes(path: String, cb: Callable) -> void:
		if path.begins_with("/v1/workstations/wallpapers/"):
			var k := int(path.get_slice("/", 4).uri_decode().trim_prefix("we:"))
			if k < wall_files.size():
				cb.call(true, 200, FileAccess.get_file_as_bytes(wall_files[k]), {"content-type": "image/jpeg"})
			else:
				cb.call(false, 404, PackedByteArray(), {})
			return
		var id := path.get_slice("/", 3)
		if not frames.has(id):
			cb.call(false, 404, PackedByteArray(), {})
			return
		var f: Dictionary = frames[id]
		cb.call(true, 200, f["bytes"], {"content-type": "image/jpeg", "x-frame-id": f["id"], "x-frame-source": f["source"], "x-frame-captured-at": str(f["at"])})

	func push_frame(id: String, bytes: PackedByteArray, fid: String, source: String, at: int) -> void:
		frames[id] = {"bytes": bytes, "id": fid, "source": source, "at": at}
		workstation_event.emit("workstation.frame", {"frame": _meta(id)})

	func _meta(id: String) -> Variant:
		if not frames.has(id):
			return null
		var f: Dictionary = frames[id]
		return {"workstationId": id, "frameId": f["id"], "source": f["source"], "capturedAt": f["at"]}

	func _view(id: String) -> Dictionary:
		var mine := id == agent_ws
		return {
			"workstationId": id, "label": "Mesa " + id.trim_prefix("office_"), "agentId": "p-rot" if mine else null,
			"agentName": "Roteirista" if mine else null, "departmentName": "Canal A" if mine else null,
			"status": "working" if mine else "free", "displayMode": "far", "controlMode": "agent",
			"captureStatus": "screenshots" if mine else "idle", "captureReason": null,
			"sessionId": "sess-roteiro-01" if mine else null, "taskTitle": "Pesquisar referências do episódio" if mine else null,
			"workingDirectory": "D:/AI MANSION Workspace/canal-a" if mine else null,
			"lastActivityAt": int(Time.get_unix_time_from_system() * 1000.0) - 20000 if mine else null,
			"capabilities": {"screenshots": mine, "liveCapture": mine, "takeControl": mine,
				"limitations": ["Assumir o controle pausa as ações de navegador do agente que pedem permissão e traz a janela real dele para frente; o clique é feito na janela, não na textura do monitor."] if mine else ["Estação livre: nenhum agente associado."]},
		}

	func _specs() -> Array:
		return [
			{"id": "builtin:noir-veludo", "style": "horizon", "colors": ["#08090C", "#1B1C23", "#C5AA72"]},
			{"id": "builtin:noir-arcos", "style": "arches", "colors": ["#08090C", "#15161B", "#C5AA72"]},
			{"id": "builtin:noir-grade", "style": "grid", "colors": ["#0B0C10", "#1B1C23", "#746344"]},
			{"id": "builtin:noir-diagonal", "style": "diagonal", "colors": ["#08090C", "#24252B", "#D5BD8B"]},
			{"id": "builtin:esmeralda", "style": "glow", "colors": ["#08090C", "#0F2A22", "#55B99A"]},
			{"id": "builtin:bordo", "style": "gradient", "colors": ["#0B0809", "#2A1216", "#D76D70"]},
			{"id": "builtin:aurora", "style": "glow", "colors": ["#08090C", "#141B2A", "#83A9D4"]},
			{"id": "builtin:meia-noite", "style": "dots", "colors": ["#07080B", "#111218", "#C5AA72"]},
		]


var out_dir := "user://ws_captures"
var frames_dir := ""
var walls_dir := ""


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
		elif arg.begins_with("--wallpapers="):
			walls_dir = arg.trim_prefix("--wallpapers=")
		elif arg.begins_with("--frames="):
			frames_dir = arg.trim_prefix("--frames=")
	call_deferred("_run")


func _wait(sec: float) -> void:
	await create_timer(sec).timeout


func _capture(name: String) -> void:
	await process_frame
	await process_frame
	var img := root.get_texture().get_image()
	var path := out_dir.path_join("%s.png" % name)
	img.save_png(path)
	print("CAPTURE ", path, " ", img.get_size())


func _now() -> int:
	return int(Time.get_unix_time_from_system() * 1000.0)


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	var main := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	main.load_environment("continuous_estate", Vector3(0.0, 0.0, 20.0), false)
	await _wait(2.0)
	var master: Node3D = main.get("master")
	var cam_rig = main.get("cam_rig")
	var director: WorkstationDirector = main.get("workstation_director")
	var panel: WorkstationPanel = main.get("workstation_panel")
	var feed := FeedBackend.new()
	if walls_dir != "":
		for f in DirAccess.get_files_at(walls_dir):
			if f.ends_with(".jpg"):
				feed.wall_files.append(walls_dir.path_join(f))
	root.add_child(feed)
	director.bind(feed, master)
	director._scan_monitors()
	await _wait(0.5)
	var mon: WorkstationMonitor = director.get_monitor(feed.agent_ws)
	if mon == null:
		push_error("monitor %s not found" % feed.agent_ws)
		quit(1)
		return
	print("monitors registered: ", director.monitors.size(), " agent monitor at ", mon.global_position)

	var f1 := FileAccess.get_file_as_bytes(frames_dir.path_join("live-frame-1.jpg"))
	var f2 := FileAccess.get_file_as_bytes(frames_dir.path_join("live-frame-2-after-click.jpg"))

	# Face the screen: the monitor looks along its local +Z.
	var fwd := mon.global_transform.basis.z.normalized()
	fwd.y = 0.0
	fwd = fwd.normalized()
	var stand := mon.global_position + fwd * 1.1
	stand.y = mon.global_position.y - 0.8
	master.global_position = stand

	# 1. Far: every monitor in the office shows its wallpaper; the agent screenshot exists but
	#    is not downloaded while the Master is away.
	feed.push_frame(feed.agent_ws, f1, "shot-1", "mcp_screenshot", _now() - 40000)
	master.global_position = stand + fwd * 8.0
	await _wait(0.6)
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(mon.global_position, 9.0)
	await _wait(1.2)
	await _capture("ws-01-office-far-wallpapers")

	# 2. Near: the Master walks up; the screen shows the agent's last real screenshot (amber
	#    badge) and the prompt appears.
	master.global_position = stand
	master.set_physics_process(true)
	await _wait(1.0)
	cam_rig.focus_world_point(mon.global_position, 3.2)
	await _wait(1.2)
	await _capture("ws-02-near-last-screenshot-prompt")
	var hud_menu = main.get("hud_menu")
	if hud_menu != null:
		hud_menu.open()
		await _wait(0.2)
		await _capture("ws-02b-hud-menu")
		hud_menu.close()

	# 3. Panel with the screenshot, labelled as such.
	director.open_station(mon)
	await _wait(0.8)
	await _capture("ws-03-panel-last-screenshot")

	# 4. Observar: live frames from the agent window; a real click arrives.
	panel._send("observe")
	feed.push_frame(feed.agent_ws, f1, "live-1", "window_capture", _now())
	await _wait(0.5)
	director._update_lod()
	feed.workstation_event.emit("workstation.action", {"event": {"eventId": "a1", "workstationId": feed.agent_ws, "kind": "click", "timestamp": _now(), "tool": "mcp__playwright__browser_click"}})
	feed.push_frame(feed.agent_ws, f2, "live-2", "window_capture", _now())
	await _wait(0.4)
	await _capture("ws-04-panel-live-observing")

	# 5. Assumir controle.
	panel._send("take")
	await _wait(0.4)
	feed.push_frame(feed.agent_ws, f2, "live-3", "window_capture", _now())
	await _wait(0.3)
	await _capture("ws-05-panel-master-control")

	# 6. Close-up of the monitor in the world while live.
	panel.visible = false
	main.call("_sync_master_input_state")
	feed.push_frame(feed.agent_ws, f2, "live-4", "window_capture", _now())
	await _wait(0.3)
	director._update_lod()
	cam_rig.set("min_ortho_size", 1.2)
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(mon.global_position, 1.4)
	await _wait(1.0)
	feed.push_frame(feed.agent_ws, f1, "live-5", "window_capture", _now())
	await _wait(0.3)
	await _capture("ws-06-monitor-live-closeup")

	print("monitor shown=", mon.get_shown_kind(), " live=", mon.frame_is_live, " mode=", mon.display_mode)
	quit(0)
