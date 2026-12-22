extends SceneTree

## Headless checks of the Visual Novel conversation (VN-UI-01) + agent observability
## (OBS-ACTIVITY-01) with a stub backend client (no bridge, no network):
## - streaming updates only the streaming line/card (no full rebuild per delta)
## - typewriter reveal, catch-up bound and skip
## - cancel, run.failed, session switch keeps history
## - approval card only for the agent/session on screen
## - technical drawer: timeline/files/execution/task from stub data, dedupe + order
## - reliability badges: inferido / indisponível / desatualizado
## - a working NPC without conversation: task line + invitation, NO session created
## - display state mapping from real events; portrait clip follows the state
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_vn_conversation.gd

const BackendClientScript := preload("res://scripts/backend_client.gd")
const ConversationPanelScript := preload("res://scripts/conversation_panel.gd")
const ActivityState := preload("res://scripts/ui/vn_activity_state.gd")


class StubClient extends "res://scripts/backend_client.gd":
	var calls: Array = []

	func _record(action: String, args: Variant) -> void:
		calls.append({"action": action, "args": args})

	func count(action: String) -> int:
		var n := 0
		for c in calls:
			if str(c["action"]) == action:
				n += 1
		return n

	func last(action: String) -> Variant:
		for i in range(calls.size() - 1, -1, -1):
			if str(calls[i]["action"]) == action:
				return calls[i]["args"]
		return null

	func fetch_sessions(character_id: String = "") -> void:
		_record("fetch_sessions", character_id)

	func fetch_providers() -> void:
		_record("fetch_providers", null)

	func fetch_session_messages(session_id: String, _limit: int = 200) -> void:
		_record("fetch_session_messages", session_id)

	func create_session(character_id: String, title: String = "", _system_prompt: String = "", agent_profile_id: String = "") -> void:
		_record("create_session", {"characterId": character_id, "title": title, "agentProfileId": agent_profile_id})

	func send_message(session_id: String, content: String, _character_id: String = "", _orchestrate: bool = false) -> void:
		_record("send_message", {"sessionId": session_id, "content": content})

	func cancel_turn(session_id: String) -> void:
		_record("cancel_turn", session_id)

	func resolve_approval(approval_id: String, decision: String, _reason: String = "", _adapter_id: String = "") -> void:
		_record("resolve_approval", {"id": approval_id, "decision": decision})

	func fetch_activity(query: Dictionary) -> void:
		_record("fetch_activity", query.duplicate())

	func fetch_activity_summary(query: Dictionary) -> void:
		_record("fetch_activity_summary", query.duplicate())


var _passes := 0
var _fails := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: %s" % msg)
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _ev(id: String, seq: int, kind: String, extra: Dictionary = {}) -> Dictionary:
	var e := {
		"id": id, "sequence": seq, "timestamp": 1766170000000 + seq * 1000, "kind": kind, "status": "info",
		"profileId": null, "characterId": "hermes", "agentId": "hermes", "providerKind": "hermes",
		"sessionId": null, "executionSessionId": null, "runId": null, "taskId": null, "executionId": null,
		"channelId": null, "toolName": null, "toolCallId": null, "durationMs": null, "exitCode": null,
		"files": [], "cwd": null, "summary": "%s %s" % [kind, id], "reliability": "confirmed",
	}
	for k in extra.keys():
		e[k] = extra[k]
	return e


func _env(t: String, sid: String, payload: Dictionary = {}, mid: String = "", cid: String = "hermes") -> Dictionary:
	return {"event_type": t, "character_id": cid, "session_id": sid, "message_id": mid, "payload": payload}


func _run() -> void:
	root.size = Vector2i(1600, 900)
	await process_frame
	await _test_state_mapping()
	await _test_backend_client_activity()
	await _test_panel()
	print("--- VN CONVERSATION TESTS: %d passed, %d failed ---" % [_passes, _fails])
	if _fails == 0:
		print("ALL VN CONVERSATION TESTS PASSED (%d/%d)" % [_passes, _passes])
	quit(1 if _fails > 0 else 0)


# ---------------------------------------------------------------------------

func _test_state_mapping() -> void:
	var st = ActivityState.new()
	_assert(st.display_state(true, 0, false) == "idle", "no events: idle")
	_assert(st.display_state(true, 0, true) == "conversing", "messages on screen: conversing")
	_assert(st.display_state(false, 0, false) == "offline", "agent disconnected: offline")
	st.turn_accepted()
	_assert(st.display_state(true, 0, true) == "thinking", "turn accepted before first delta: thinking")
	st.apply_conversation_envelope("message.delta", {})
	_assert(st.display_state(true, 0, true) == "responding", "message.delta: responding")
	st.apply_conversation_envelope("tool.started", {"toolName": "Bash", "toolCallId": "t1"})
	_assert(st.display_state(true, 0, true) == "using_tool", "tool.started: using_tool")
	st.apply_conversation_envelope("tool.completed", {"toolName": "Bash", "toolCallId": "t1"})
	_assert(st.display_state(true, 0, true) == "responding", "tool.completed: back to responding")
	_assert(st.display_state(true, 1, true) == "waiting_approval", "approval.requested for the agent: waiting_approval")
	st.apply_conversation_envelope("run.failed", {"error": "boom"})
	_assert(st.display_state(true, 0, true) == "error", "run.failed: error")
	st.reset()
	st.set_summary({"displayState": "using_tool", "activeTool": null, "currentTask": null})
	_assert(st.display_state(true, 0, false) != "using_tool", "summary 'using_tool' without an active tool.started never shows using_tool")
	st.set_summary({"displayState": "executing_task", "currentTask": {"taskId": "t", "title": "X"}})
	_assert(st.display_state(true, 0, false) == "executing_task", "summary executing_task with a task")
	st.set_summary({"displayState": "blocked"})
	_assert(st.display_state(true, 0, false) == "blocked", "summary blocked")
	st.set_summary({"displayState": "waiting_user"})
	_assert(st.display_state(true, 0, false) == "waiting_user", "summary waiting_user")
	st.set_summary({"displayState": "completed"})
	_assert(st.display_state(true, 0, false) == "completed", "summary completed")
	st.reset()
	st.apply_activity_event(_ev("a1", 1, "approval_requested"))
	_assert(st.display_state(true, 0, false) == "waiting_approval", "activity approval_requested: waiting_approval")
	st.apply_activity_event(_ev("a2", 2, "approval_resolved"))
	st.apply_activity_event(_ev("a3", 3, "error", {"summary": "Falhou"}))
	_assert(st.display_state(true, 0, false) == "error", "activity error: error")
	_assert(ActivityState.state_clip("responding") == "talk" and ActivityState.state_clip("thinking") == "think" and ActivityState.state_clip("using_tool") == "use_tools" and ActivityState.state_clip("waiting_approval") == "request_approval" and ActivityState.state_clip("error") == "failure" and ActivityState.state_clip("idle") == "idle", "state -> chibi clip mapping")
	# Dedupe + ascending order
	var st2 = ActivityState.new()
	var added: int = st2.add_events([_ev("e3", 3, "progress"), _ev("e1", 1, "progress"), _ev("e2", 2, "progress"), _ev("e1", 1, "progress")])
	_assert(added == 3 and st2.events.size() == 3, "events deduped by id (%d)" % st2.events.size())
	_assert(str(st2.events[0]["id"]) == "e1" and str(st2.events[2]["id"]) == "e3" and st2.latest_sequence == 3 and st2.oldest_sequence == 1, "events sorted by sequence")


func _test_backend_client_activity() -> void:
	var client := BackendClientScript.new()
	client.auto_connect = false
	root.add_child(client)
	client.set_process(false)
	var got: Array = []
	client.activity_appended.connect(func(e: Dictionary) -> void: got.append(e))
	client._dispatch_envelope({"event_type": "activity.appended", "character_id": "hermes", "payload": {"event": _ev("w1", 9, "tool_started")}})
	_assert(got.size() == 1 and str(got[0]["id"]) == "w1", "WS activity.appended -> activity_appended(event)")
	var qs := BackendClientScript.activity_query_string({"profileId": "prof a", "sinceSequence": 12, "limit": 100, "taskId": ""})
	_assert(qs == "?profileId=prof%20a&sinceSequence=12&limit=100", "activity query string encodes and skips empty keys (%s)" % qs)
	client.queue_free()
	await process_frame


func _test_panel() -> void:
	var client := StubClient.new()
	client.auto_connect = false
	root.add_child(client)
	client.set_process(false)
	client.is_backend_connected = true
	var hud := Control.new()
	hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.add_child(hud)
	var panel: ConversationPanel = ConversationPanelScript.new()
	hud.add_child(panel)
	await process_frame
	panel.bind_backend_client(client)
	panel.characters = [
		{"id": "hermes", "displayName": "Hermes", "role": "Maid-Chefe", "agentId": "hermes", "modelId": "nemotron", "connected": true, "operationalStatus": "idle"},
		{"id": "claude", "displayName": "Claude", "role": "Engenheira", "agentId": "claude", "providerKind": "claude", "connected": true, "operationalStatus": "idle"},
	]
	panel.sessions_by_character["hermes"] = [
		{"id": "s1", "characterId": "hermes", "title": "Planejamento", "messageCount": 2},
		{"id": "s2", "characterId": "hermes", "title": "Outra", "messageCount": 1},
	]
	panel.messages_by_session["s1"] = [
		{"id": "m1", "role": "user", "content": "Oi Hermes", "status": "completed"},
		{"id": "m2", "role": "assistant", "content": "Bom dia, Master.", "status": "completed"},
	]
	panel.open_for_session("s1", "hermes", "Planejamento")
	await process_frame
	_assert(panel.visible and panel.current_session_id == "s1", "VN opens on the session")
	_assert(panel.line_label.text == "Bom dia, Master." and not panel.is_typing(), "current line = latest reply, shown at once on open")
	_assert(panel.portrait.mode == ("3d" if ModuleLibrary.available() else "2d"), "Hermes shows what it wears; the drawn portrait is for an installation without the modules")
	var sq: Variant = client.last("fetch_activity_summary")
	_assert(sq is Dictionary and str(sq.get("characterId", "")) == "hermes", "opening a character fetches its activity summary")
	_assert(client.count("fetch_activity") >= 1, "opening fetches the activity timeline")
	_assert(panel.messages_scroll.visible == false and panel.is_log_open() == false, "history log hidden by default")

	# --- Streaming: incremental, no rebuild per delta -------------------------
	panel._on_message_send_accepted({"sessionId": "s1", "characterId": "hermes", "userMessage": {"id": "m3", "role": "user", "content": "Como vão as tarefas?", "status": "completed"}, "assistantMessageId": "a1"})
	_assert(panel.display_state == "thinking", "send accepted -> thinking (%s)" % panel.display_state)
	_assert(panel.line_label.text == "Como vão as tarefas?", "before the reply starts the Master's line stays on screen")
	_assert(not panel.cancel_btn.disabled and panel.cancel_btn.visible, "cancel available during the turn")
	var rc0: int = panel.render_count
	var card_count := panel.messages_vbox.get_child_count()
	var card_a1: Control = panel._cards_by_msg_id["a1"]["card"]
	var acc := ""
	for chunk in ["Todas ", "as estações ", "estão ", "operacionais."]:
		acc += chunk
		panel._on_event_received(_env("message.delta", "s1", {"delta": chunk, "accumulatedText": acc}, "a1"))
	_assert(panel.render_count == rc0, "4 deltas did not rebuild the message log (render_count %d -> %d)" % [rc0, panel.render_count])
	_assert(panel.messages_vbox.get_child_count() == card_count and panel._cards_by_msg_id["a1"]["card"] == card_a1, "the streaming card is the same node")
	_assert((panel._cards_by_msg_id["a1"]["body"] as Label).text == acc, "streaming card body updated in place")
	_assert(panel.line_label.text == acc, "VN line carries the accumulated reply")
	_assert(panel.display_state == "responding", "message.delta -> responding")
	_assert(panel.is_typing() and panel.line_label.visible_characters >= 0 and panel.line_label.visible_characters < acc.length(), "typewriter reveals progressively")
	panel._advance_typewriter(0.1)
	var shown_after: int = panel.line_label.visible_characters
	_assert(shown_after > 0, "typewriter advances with time (%d)" % shown_after)
	var long_text := acc + " " + "x".repeat(600)
	panel._on_event_received(_env("message.delta", "s1", {"accumulatedText": long_text}, "a1"))
	panel._advance_typewriter(ConversationPanelScript.TYPE_MAX_LAG_SEC + 0.01)
	_assert(not panel.is_typing(), "typewriter never lags more than ~1 s behind the real text")
	panel._on_event_received(_env("message.delta", "s1", {"accumulatedText": long_text + " fim"}, "a1"))
	_assert(panel.is_typing(), "new text types in again")
	panel.skip_typewriter()
	_assert(not panel.is_typing() and panel.line_label.visible_characters == -1, "skip (click/Space) reveals the whole line")

	# Tool in the conversation
	panel._on_event_received(_env("tool.started", "s1", {"toolName": "Bash", "toolCallId": "tc1", "preview": "ls"}))
	_assert(panel.display_state == "using_tool", "tool.started of the conversation -> using_tool")
	_assert(panel.tool_activity_label.visible and panel.tool_activity_label.text.contains("Bash"), "work line names the running tool")
	panel._on_event_received(_env("tool.started", "s_other", {"toolName": "Write", "toolCallId": "tcX"}))
	_assert(not panel.tool_activity_label.text.contains("Write"), "a tool of another conversation does not show here")
	panel._on_event_received(_env("tool.completed", "s1", {"toolName": "Bash", "toolCallId": "tc1", "isError": false}))
	_assert(panel.display_state == "responding" and not panel.tool_activity_label.visible, "tool.completed -> back to responding, work line hidden")
	panel._on_event_received(_env("message.completed", "s1", {"content": "Tudo certo."}, "a1"))
	_assert(panel.render_count == rc0, "completion updates the card in place")
	_assert(panel.display_state == "conversing" and panel.cancel_btn.disabled, "message.completed -> conversing, cancel off")
	panel.skip_typewriter()
	_assert(panel.line_label.text == "Tudo certo.", "final text replaces the streamed text")

	# --- Cancel ---------------------------------------------------------------
	panel._on_message_send_accepted({"sessionId": "s1", "characterId": "hermes", "userMessage": {"id": "m4", "role": "user", "content": "Outra coisa", "status": "completed"}, "assistantMessageId": "a2"})
	panel._on_event_received(_env("message.delta", "s1", {"accumulatedText": "Começando"}, "a2"))
	panel.cancel_active_turn()
	_assert(client.last("cancel_turn") == "s1", "cancel calls the bridge for the session")
	panel._on_turn_cancel_finished("s1", {"status": "cancelled"})
	var a2: Dictionary = panel._find_message("s1", "a2")
	_assert(str(a2.get("status", "")) == "interrupted" and panel.display_state == "conversing" and panel.cancel_btn.disabled, "cancel finished: message interrupted, state back to conversing")

	# --- run.failed -----------------------------------------------------------
	panel._on_message_send_accepted({"sessionId": "s1", "characterId": "hermes", "userMessage": {"id": "m5", "role": "user", "content": "Falhe", "status": "completed"}, "assistantMessageId": "a3"})
	panel._on_event_received(_env("run.failed", "s1", {"error": "Provider caiu"}, "a3"))
	_assert(panel.display_state == "error" and panel.error_banner_label.visible, "run.failed -> error state + banner")
	_assert(panel.state_label.text.contains("Erro"), "state label shows Erro")

	# --- Session switch keeps history ----------------------------------------
	var s1_count: int = (panel.messages_by_session["s1"] as Array).size()
	panel.messages_by_session["s2"] = [{"id": "x1", "role": "assistant", "content": "Sessão dois.", "status": "completed"}]
	panel._on_session_selected(1)
	_assert(panel.current_session_id == "s2" and panel.line_label.text == "Sessão dois.", "switch to s2 shows its line")
	_assert(panel.display_state == "conversing", "switching resets the live error of the other session")
	panel._on_session_selected(0)
	_assert(panel.current_session_id == "s1" and (panel.messages_by_session["s1"] as Array).size() == s1_count, "back to s1: history intact (%d messages)" % s1_count)
	panel.set_log_open(true)
	_assert(panel.messages_scroll.visible and panel.messages_vbox.get_child_count() == s1_count, "history log lists every message")
	panel.set_log_open(false)

	# --- Approvals filtered by character/session -----------------------------
	panel._on_approval_requested({"id": "ap_other", "characterId": "claude", "sessionId": "sx", "resource": "Write"})
	_assert(not panel.approval_card.visible, "approval of another agent not shown")
	panel._on_approval_requested({"id": "ap_nochar", "characterId": "", "sessionId": "", "resource": "Bash"})
	_assert(not panel.approval_card.visible, "approval without agent/session not shown")
	panel._on_approval_requested({"id": "ap_mine", "characterId": "hermes", "sessionId": "s1", "resource": "PowerShell", "preview": "Get-ChildItem"})
	_assert(panel.approval_card.visible and panel._current_approval_id == "ap_mine", "approval of this conversation shown")
	_assert(panel.display_state == "waiting_approval", "approval pending -> waiting_approval")
	panel.approve_always_btn.pressed.emit()
	var res: Variant = client.last("resolve_approval")
	_assert(res is Dictionary and str(res["id"]) == "ap_mine" and str(res["decision"]) == "approve_always", "approve always resolves this approval")
	panel._on_approval_resolved({"approvalId": "ap_mine"})
	_assert(not panel.approval_card.visible, "resolved approval hides the card")
	panel._on_approval_resolved({"approvalId": "ap_other"})
	panel._on_approval_resolved({"approvalId": "ap_nochar"})

	# --- Technical drawer -----------------------------------------------------
	panel.set_activity_open(true)
	await process_frame
	_assert(panel.activity_panel.visible and panel.is_activity_open(), "Atividade opens the technical drawer")
	var frame_r := panel._dialogue_frame.get_global_rect()
	var drawer_r := panel.activity_panel.get_global_rect()
	_assert(frame_r.end.x <= drawer_r.position.x + 1.0, "drawer does not cover the dialogue (frame ends %.0f, drawer starts %.0f)" % [frame_r.end.x, drawer_r.position.x])
	var q := {"characterId": "hermes"}
	client.activity_summary_loaded.emit(q, {
		"profileId": null, "characterId": "hermes", "displayState": "executing_task", "stateReliability": "confirmed",
		"currentTask": {"taskId": "t9", "title": "Relatório semanal", "status": "in_progress", "description": "Consolidar as entregas da semana.", "expectedOutput": "PDF", "assigneeProfileId": "prof_h", "dependencies": ["t8"], "deliverables": ["relatorio.pdf"], "createdAt": 1766170000000, "startedAt": 1766170001000},
		"currentExecution": {"executionId": "ex1", "runId": "r1", "executionSessionId": "adapter_s9", "status": "running", "startedAt": 1766170001000, "endedAt": null},
		"activeTool": {"name": "Read", "toolCallId": "tr1", "startedAt": 1766170005000, "summary": "docs/plano.md"},
		"cwd": "D:/AI MANSION Workspace/relatorio", "cwdSource": "event",
		"files": [
			{"path": "D:/AI MANSION Workspace/relatorio/plano.md", "op": "read", "lastAt": 1766170005000, "reliability": "confirmed"},
			{"path": "D:/AI MANSION Workspace/relatorio/saida.md", "op": "write", "lastAt": 1766170006000, "reliability": "inferred"},
		],
		"pendingApprovals": [], "lastEvent": null, "completedSteps": 2, "conversationSessionId": "s1",
		"providerLimitations": [], "stale": true, "updatedAt": 1766170007000,
	})
	client.activity_loaded.emit({"characterId": "hermes", "limit": 100}, [
		_ev("h3", 13, "tool_started", {"toolName": "Read", "toolCallId": "tr1", "summary": "Lendo docs/plano.md"}),
		_ev("h1", 11, "task_received", {"summary": "Recebeu: Relatório semanal"}),
		_ev("h2", 12, "tool_completed", {"toolName": "Bash", "toolCallId": "tb", "durationMs": 1200, "exitCode": 0, "summary": "Bash concluído"}),
		_ev("h1", 11, "task_received", {"summary": "Recebeu: Relatório semanal"}),
	], 13)
	_assert(panel.activity.events.size() == 3 and str(panel.activity.events[0]["id"]) == "h1", "timeline deduped and ordered")
	_assert(panel.display_state == "using_tool", "summary activeTool (from tool_started) -> using_tool")
	var txt: String = panel.activity_panel.get_rendered_text()
	_assert(txt.contains("Relatório semanal") and txt.contains("Lendo docs/plano.md") and txt.contains("Bash concluído"), "Atividade tab: current task + timeline")
	_assert(txt.contains("desatualizado"), "stale summary -> 'desatualizado' badge")
	_assert(panel.state_label.text.contains("desatualizado"), "state label flags stale data")
	_assert(not txt.contains("%"), "no percentages in the technical panel")
	panel.activity_panel.select_tab("arquivos")
	txt = panel.activity_panel.get_rendered_text()
	_assert(txt.contains("relatorio/plano.md") and txt.contains("saida.md") and txt.contains("inferido") and txt.contains("D:/AI MANSION Workspace/relatorio"), "Arquivos tab: cwd, files, 'inferido' badge")
	panel.activity_panel.select_tab("execucao")
	txt = panel.activity_panel.get_rendered_text()
	_assert(txt.contains("Em execução") and txt.contains("Read") and txt.contains("código 0"), "Execução tab: status, active tool, exit code")
	panel.activity_panel.select_tab("tarefa")
	txt = panel.activity_panel.get_rendered_text()
	_assert(txt.contains("Consolidar as entregas") and txt.contains("relatorio.pdf") and txt.contains("t8"), "Tarefa tab: instructions, deliverables, dependencies")
	panel.activity_panel.select_tab("conversa")
	txt = panel.activity_panel.get_rendered_text()
	_assert(txt.contains("s1"), "Conversa tab: session link")
	# Live appended event for this agent (dedupe + live tool end)
	client.activity_appended.emit(_ev("h4", 14, "tool_completed", {"toolName": "Read", "toolCallId": "tr1", "durationMs": 300}))
	client.activity_appended.emit(_ev("h4", 14, "tool_completed", {"toolName": "Read", "toolCallId": "tr1", "durationMs": 300}))
	_assert(panel.activity.events.size() == 4, "appended event deduped")
	client.activity_appended.emit(_ev("h3", 13, "tool_started", {"toolName": "Read", "toolCallId": "tr1", "summary": "Read D:/x/plano.md", "files": [{"path": "D:/x/plano.md", "op": "read"}]}))
	var h3: Dictionary = {}
	for e in panel.activity.events:
		if str(e["id"]) == "h3":
			h3 = e
	_assert(panel.activity.events.size() == 4 and str(h3.get("summary", "")) == "Read D:/x/plano.md", "same id re-sent with richer summary replaces the entry")
	_assert(panel.display_state == "executing_task", "a richer replay of a finished tool does not revive 'using tool'")
	_assert(panel.display_state == "executing_task", "tool_completed ends 'using tool' even before the summary refetch")
	client.activity_appended.emit(_ev("zz", 15, "tool_started", {"characterId": "claude", "toolName": "Write", "toolCallId": "w"}))
	_assert(panel.activity.events.size() == 4, "events of another agent are filtered out")
	# Unavailable for the provider
	panel.activity_panel.select_tab("arquivos")
	client.activity_summary_loaded.emit(q, {"displayState": "idle", "stateReliability": "inferred", "files": [], "cwd": null, "providerLimitations": ["Este provedor não informa arquivos lidos."], "stale": false})
	txt = panel.activity_panel.get_rendered_text()
	_assert(txt.contains("Indisponível para este provedor") and txt.contains("não informa arquivos"), "no files + provider limitation -> 'Indisponível para este provedor'")
	_assert(txt.contains("inferido"), "inferred state reliability badge")
	panel.set_activity_open(false)
	_assert(not panel.activity_panel.visible, "drawer closes")

	# --- Working NPC without conversation ------------------------------------
	panel.close_panel()
	var creates_before := client.count("create_session")
	var employee := {
		"profileId": "prof_ilu", "characterId": "claude", "characterName": "Claude", "displayName": "Ilustrador",
		"providerAdapterId": "claude", "roleName": "Ilustrador", "sessionId": null, "connected": true,
		"operationalStatus": "working", "activeTaskId": "t_capa", "activeTaskTitle": "Capa do vídeo", "workState": "working",
	}
	panel.open_for_profile(employee, "")
	await process_frame
	_assert(panel.current_session_id == "" and client.count("create_session") == creates_before, "opening a working NPC does NOT create a conversation")
	_assert(panel.line_label.text.contains("Ainda não há conversa com Ilustrador"), "empty conversation shows the invitation (%s)" % panel.line_label.text)
	var pq: Variant = client.last("fetch_activity_summary")
	_assert(pq is Dictionary and str(pq.get("profileId", "")) == "prof_ilu", "summary fetched by profileId")
	_assert(panel.tool_activity_label.visible and panel.tool_activity_label.text.contains("Capa do vídeo") and panel.tool_activity_label.text.contains("inferido"), "before the summary, roster task shown as inferido")
	client.activity_summary_loaded.emit({"profileId": "prof_ilu"}, {
		"profileId": "prof_ilu", "characterId": "claude", "displayState": "using_tool", "stateReliability": "confirmed",
		"currentTask": {"taskId": "t_capa", "title": "Capa do vídeo", "status": "in_progress", "description": "Desenhar a capa.", "dependencies": [], "deliverables": []},
		"currentExecution": {"executionId": "ex2", "executionSessionId": "orch_77", "status": "running", "startedAt": 1766170000000},
		"activeTool": {"name": "Write", "toolCallId": "wc1", "startedAt": 1766170003000, "summary": "capa.png"},
		"files": [], "pendingApprovals": [], "completedSteps": 0, "conversationSessionId": null,
		"providerLimitations": [], "stale": false,
	})
	_assert(panel.tool_activity_label.text.contains("Trabalhando em: Capa do vídeo") and panel.tool_activity_label.text.contains("Write") and not panel.tool_activity_label.text.contains("inferido"), "task line from the real summary: '%s'" % panel.tool_activity_label.text)
	_assert(panel.is_activity_open(), "technical drawer opens by itself for a working NPC without conversation")
	_assert(panel.display_state == "using_tool", "working NPC state from activity (using_tool)")
	_assert(client.count("create_session") == creates_before, "still no conversation created")
	panel._on_approval_requested({"id": "ap_orch", "characterId": "claude", "sessionId": "orch_77", "resource": "Write", "preview": "capa.png"})
	_assert(panel.approval_card.visible and panel._current_approval_id == "ap_orch", "approval of the NPC's execution session shown")
	panel._on_approval_requested({"id": "ap_claude_other", "characterId": "claude", "sessionId": "", "resource": "Bash"})
	_assert(panel._approvals_for_current().size() == 1, "employee does not get approvals of the fixed character without session")
	panel._on_approval_resolved({"approvalId": "ap_orch"})
	panel._on_approval_resolved({"approvalId": "ap_claude_other"})
	# Portrait: 3D chibi for Claude (no 2D art), clip follows the real state
	_assert(panel.portrait.mode == "3d" or panel.portrait.mode == "badge", "portrait for a character without 2D art: 3D model or badge (%s)" % panel.portrait.mode)
	if panel.portrait.mode == "3d":
		_assert(panel.portrait.current_clip == "use_tools", "3D portrait plays use_tools while a tool runs (%s)" % panel.portrait.current_clip)
		_assert(panel.portrait.is_rendering(), "portrait SubViewport renders while open")
	panel.close_panel()
	_assert(not panel.portrait.is_rendering(), "portrait SubViewport stops rendering when closed")

	# Older bridge without /v1/activity: 'indisponível', never an error banner
	panel.open_for_character("hermes")
	panel._hide_error()
	panel.activity.summary_loaded = false
	panel._on_request_error("fetch_activity_summary", "HTTP_404", "not found", 404)
	_assert(not panel.error_banner_label.visible, "activity endpoint missing does not raise an error banner")
	panel.set_activity_open(true)
	txt = panel.activity_panel.get_rendered_text()
	_assert(txt.contains("indisponível") or txt.contains("Indisponível"), "activity marked unavailable")
	panel.close_panel()

	panel.queue_free()
	hud.queue_free()
	client.queue_free()
	await process_frame
