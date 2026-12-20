extends SceneTree

## VN-UI-01 visual evidence: the Visual Novel conversation over the real 3D mansion,
## fed by a stub client (no bridge): idle, streaming mid-reply, technical drawer with
## timeline/files, an NPC using a tool (3D portrait, no conversation), waiting approval;
## at 1280x720, 1600x900 and 1920x1080.
## Run (graphical, keep the window offscreen with a temporary godot/override.cfg):
##   Godot_v4.7.2-stable_win64_console.exe --path godot -s res://tests/capture_vn_ui.gd -- --out=<dir>

const ConversationPanelScript := preload("res://scripts/conversation_panel.gd")


class StubClient extends "res://scripts/backend_client.gd":
	func fetch_sessions(_c: String = "") -> void: pass
	func fetch_providers() -> void: pass
	func fetch_session_messages(_s: String, _l: int = 200) -> void: pass
	func create_session(_c: String, _t: String = "", _p: String = "", _a: String = "") -> void: pass
	func send_message(_s: String, _c: String, _ch: String = "", _o: bool = false) -> void: pass
	func cancel_turn(_s: String) -> void: pass
	func fetch_activity(_q: Dictionary) -> void: pass
	func fetch_activity_summary(_q: Dictionary) -> void: pass


var out_dir := OS.get_environment("TEMP").path_join("aim-vn-shots")
var panel: ConversationPanel
var client: StubClient
var main: Node
const T0 := 1766170000000


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
	call_deferred("_run")


func _wait(sec: float) -> void:
	await create_timer(sec).timeout


func _capture(name: String) -> void:
	await process_frame
	await process_frame
	await RenderingServer.frame_post_draw
	var img := root.get_texture().get_image()
	var path := out_dir.path_join("%s.png" % name)
	img.save_png(path)
	print("CAPTURE ", path, " ", img.get_size())


func _ev(id: String, seq: int, kind: String, summary: String, extra: Dictionary = {}) -> Dictionary:
	var e := {
		"id": id, "sequence": seq, "timestamp": T0 + seq * 7000, "kind": kind, "status": "info",
		"profileId": null, "characterId": "hermes", "summary": summary, "reliability": "confirmed",
		"toolName": null, "toolCallId": null, "durationMs": null, "exitCode": null, "files": [],
	}
	for k in extra.keys():
		e[k] = extra[k]
	return e


func _set_size(sz: Vector2i) -> void:
	DisplayServer.window_set_size(sz)
	root.size = sz
	await process_frame
	await process_frame
	panel.call("_layout_responsive_stage")
	await _wait(0.35)


func _hermes_setup() -> void:
	panel.characters = [
		{"id": "hermes", "displayName": "Hermes", "role": "Maid-Chefe & Orquestradora", "agentId": "hermes", "providerId": "hermes", "modelId": "nemotron-3-nano", "room": "Escritório", "connected": true, "operationalStatus": "idle"},
		{"id": "claude", "displayName": "Claude", "role": "Engenheira", "agentId": "claude", "connected": true, "operationalStatus": "idle"},
	]
	panel._rebuild_character_selector()
	panel.sessions_by_character["hermes"] = [{"id": "vn_s1", "characterId": "hermes", "title": "Planejamento da semana", "messageCount": 4}]
	panel.messages_by_session["vn_s1"] = [
		{"id": "m1", "role": "user", "content": "Hermes, como está o andamento das tarefas da equipe hoje?", "status": "completed"},
		{"id": "m2", "role": "assistant", "content": "Bom dia, Master! A pesquisa arquitetônica foi concluída e o relatório está pronto para sua revisão. O Ilustrador ainda trabalha na capa do vídeo.", "status": "completed"},
	]
	panel.open_for_session("vn_s1", "hermes", "Planejamento da semana")


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	main.load_environment("continuous_estate", Vector3(-8.5, 0.0, -3.5), false)
	await process_frame
	main.set("day_night_cycle_enabled", false)
	main.set("time_of_day_hours", 15.0)
	main.call("_apply_day_night_lighting")
	var cam_rig = main.get("cam_rig")
	cam_rig.set_mode_by_name("follow", false)
	cam_rig.set_ortho_size(7.8)
	cam_rig.snap_to_target()
	await _wait(1.0)

	panel = main.get("conversation_panel")
	client = StubClient.new()
	client.auto_connect = false
	client.is_backend_connected = true
	root.add_child(client)
	client.set_process(false)
	panel.bind_backend_client(client)

	for sz in [Vector2i(1280, 720), Vector2i(1600, 900), Vector2i(1920, 1080)]:
		var tag := "%dx%d" % [sz.x, sz.y]
		await _scenarios(sz, tag)
	quit(0)


func _scenarios(sz: Vector2i, tag: String) -> void:
	panel.close_panel()
	panel.set_activity_open(false)
	panel.activity.reset()
	_hermes_setup()
	await _set_size(sz)
	panel.skip_typewriter()
	await _capture("vn-01-idle-%s" % tag)
	panel.more_btn.button_pressed = true
	await _wait(0.2)
	await _capture("vn-01b-mais-%s" % tag)
	panel.more_btn.button_pressed = false
	panel.set_log_open(true)
	await _wait(0.2)
	await _capture("vn-01c-historico-%s" % tag)
	panel.set_log_open(false)

	# Streaming mid-reply
	panel._on_message_send_accepted({"sessionId": "vn_s1", "characterId": "hermes", "userMessage": {"id": "m3", "role": "user", "content": "Ótimo. Pode me resumir o que falta para publicar?", "status": "completed"}, "assistantMessageId": "a1"})
	var reply := "Claro, Master. Faltam três passos: revisar o roteiro final, aprovar a capa que o Ilustrador está desenhando e agendar a publicação para sexta-feira às 18h. Posso cuidar do agendamento assim que a capa for aprovada."
	panel._on_event_received({"event_type": "message.delta", "character_id": "hermes", "session_id": "vn_s1", "message_id": "a1", "payload": {"accumulatedText": reply}})
	panel._advance_typewriter(0.45)
	await _capture("vn-02-streaming-%s" % tag)

	# Technical drawer with timeline and files
	panel._on_event_received({"event_type": "message.completed", "character_id": "hermes", "session_id": "vn_s1", "message_id": "a1", "payload": {"content": reply}})
	panel.skip_typewriter()
	client.activity_summary_loaded.emit({"characterId": "hermes"}, {
		"characterId": "hermes", "displayState": "executing_task", "stateReliability": "confirmed",
		"currentTask": {"taskId": "t1", "title": "Relatório semanal da equipe", "status": "in_progress", "description": "Consolidar as entregas da semana e listar pendências.", "expectedOutput": "relatorio.md", "assigneeProfileId": "prof_hermes", "dependencies": [], "deliverables": ["relatorio.md"], "startedAt": T0},
		"currentExecution": {"executionId": "ex1", "status": "running", "startedAt": T0, "endedAt": null},
		"activeTool": {"name": "Read", "toolCallId": "r2", "startedAt": T0 + 42000, "summary": "docs/entregas.md"},
		"cwd": "D:/AI MANSION Workspace/relatorio-semanal", "cwdSource": "event",
		"files": [
			{"path": "D:/AI MANSION Workspace/relatorio-semanal/docs/entregas.md", "op": "read", "lastAt": T0 + 42000, "reliability": "confirmed"},
			{"path": "D:/AI MANSION Workspace/relatorio-semanal/relatorio.md", "op": "write", "lastAt": T0 + 35000, "reliability": "inferred"},
		],
		"pendingApprovals": [], "completedSteps": 3, "conversationSessionId": "vn_s1", "providerLimitations": [], "stale": false,
	})
	client.activity_loaded.emit({"characterId": "hermes", "limit": 100}, [
		_ev("e1", 1, "task_received", "Recebeu a tarefa: Relatório semanal da equipe"),
		_ev("e2", 2, "run_started", "Execução iniciada"),
		_ev("e3", 3, "tool_completed", "Glob concluído · 14 arquivos", {"toolName": "Glob", "durationMs": 800}),
		_ev("e4", 4, "file_read", "Leu docs/entregas.md", {"reliability": "inferred"}),
		_ev("e5", 5, "file_write", "Escreveu relatorio.md", {"reliability": "inferred"}),
		_ev("e6", 6, "tool_started", "Read docs/entregas.md", {"toolName": "Read", "toolCallId": "r2"}),
	], 6)
	panel.set_activity_open(true)
	await _wait(0.2)
	await _capture("vn-03-atividade-%s" % tag)
	panel.activity_panel.select_tab("arquivos")
	await _capture("vn-03b-arquivos-%s" % tag)
	panel.set_activity_open(false)

	# NPC using a tool, no conversation (3D portrait)
	panel.close_panel()
	panel.open_for_profile({
		"profileId": "prof_ilu", "characterId": "claude", "displayName": "Ilustrador", "roleName": "Ilustrador",
		"providerAdapterId": "claude", "providerKind": "claude", "modelId": "claude-sonnet-5-5", "connected": true,
		"operationalStatus": "working", "activeTaskTitle": "Capa do vídeo", "sessionId": null,
	}, "")
	client.activity_summary_loaded.emit({"profileId": "prof_ilu"}, {
		"profileId": "prof_ilu", "characterId": "claude", "displayState": "using_tool", "stateReliability": "confirmed",
		"currentTask": {"taskId": "t_capa", "title": "Capa do vídeo", "status": "in_progress", "description": "Desenhar a capa do vídeo da semana."},
		"currentExecution": {"executionId": "ex2", "executionSessionId": "orch_7", "status": "running", "startedAt": T0},
		"activeTool": {"name": "Write", "toolCallId": "w1", "startedAt": T0 + 5000, "summary": "capa.png"},
		"files": [], "pendingApprovals": [], "completedSteps": 1, "providerLimitations": ["Claude Code informa arquivos apenas pelos argumentos das ferramentas (inferido)."], "stale": false,
	})
	panel.set_activity_open(false)
	await _wait(1.2)
	await _capture("vn-04-npc-ferramenta-%s" % tag)

	# Waiting approval
	panel._on_approval_requested({"id": "ap1", "agentName": "Ilustrador", "characterId": "claude", "sessionId": "orch_7", "resource": "PowerShell", "preview": "Remove-Item D:/AI MANSION Workspace/capa/rascunhos -Recurse"})
	await _wait(0.6)
	await _capture("vn-05-aprovacao-%s" % tag)
	panel._on_approval_resolved({"approvalId": "ap1"})
	panel.close_panel()
