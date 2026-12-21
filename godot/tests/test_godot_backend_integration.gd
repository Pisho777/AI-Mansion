extends SceneTree

## End-to-end integration test running inside real Godot 4.7 Engine
## against a live AI MANSION LocalBridgeServer (HTTP + WebSocket on 127.0.0.1).
## Launch with:
##   AI_MANSION_BRIDGE_FILE=/path/to/bridge-connection.json Godot --headless --path godot -s res://tests/test_godot_backend_integration.gd

var _failures: int = 0
var _main: Node = null

func _assert(cond: bool, msg: String) -> void:
	if not cond:
		printerr("FAIL: %s" % msg)
		_failures += 1
	else:
		print("PASS: %s" % msg)

func _initialize() -> void:
	call_deferred("_run_integration_tests")

func _pump_frames(count: int = 4) -> void:
	for _i in range(count):
		await process_frame

func _wait_until(cond_fn: Callable, timeout_sec: float = 10.0) -> bool:
	var start := Time.get_ticks_msec()
	while (Time.get_ticks_msec() - start) / 1000.0 < timeout_sec:
		await process_frame
		if cond_fn.call():
			return true
	return false

func _run_integration_tests() -> void:
	var scene := load("res://scenes/main.tscn") as PackedScene
	_assert(scene != null, "Loaded res://scenes/main.tscn")
	if scene == null:
		quit(1)
		return

	_main = scene.instantiate()
	root.add_child(_main)
	await _pump_frames(6)

	var client: Node = _main.backend_client
	var hermes: AIAgentNPC = _main.hermes
	var panel: Control = _main.conversation_panel
	var master: MasterPlayer = _main.master
	_assert(client != null and hermes != null and panel != null, "BackendClient, AIAgentNPC, and ConversationPanel wired in Main")

	# 1. Wait for WebSocket welcome & real snapshot
	var connected_ok := await _wait_until(func() -> bool:
		return client.is_backend_connected and not client.last_snapshot.is_empty()
	, 25.0)
	_assert(connected_ok, "BackendClient connected via WebSocket and received system.welcome snapshot")
	_assert(hermes.is_agent_connected, "Hermes agent reported connected from real snapshot")
	_assert(hermes.operational_status == "idle" and not hermes.is_busy, "Hermes starts connected and idle (not busy)")

	# 2. Open conversation UI for Hermes and verify input focus disables WASD player movement
	panel.open_for_character("hermes")
	await _pump_frames(3)
	_assert(panel.visible, "ConversationPanel opened for Hermes")
	panel.message_input.grab_focus()
	await _pump_frames(2)
	_assert(not master.input_enabled, "MasterPlayer movement input disabled while typing in ConversationPanel")

	# Wait until initial session is ready or created
	var sess_ready := await _wait_until(func() -> bool:
		return panel.current_session_id != ""
	, 6.0)
	_assert(sess_ready, "Active persisted SQLite session ready (%s)" % panel.current_session_id)
	var first_session_id: String = panel.current_session_id

	if OS.get_environment("AI_MANSION_LIVE_HERMES") == "1":
		await _run_live_hermes_flow(client, hermes, panel, master, first_session_id)
		if _main != null:
			_main.queue_free()
		await _pump_frames(3)
		if _failures > 0:
			printerr("GODOT LIVE HERMES INTEGRATION FAILED (%d failures)" % _failures)
			quit(1)
		else:
			print("ALL GODOT LIVE HERMES INTEGRATION TESTS PASSED!")
			quit(0)
		return

	# 3. Send real message and track streaming -> tool -> completion without premature finish
	var seen_busy_status: Array[String] = []
	var seen_delta: Array[bool] = [false]
	var conn_ev := func(env: Dictionary) -> void:
		var et := str(env.get("event_type", ""))
		if et == "message.delta":
			seen_delta[0] = true
			# Ensure not marked completed yet while streaming
			var msgs: Array = panel.messages_by_session.get(first_session_id, [])
			for m in msgs:
				if str(m.get("id", "")) == panel.active_assistant_message_id:
					_assert(str(m.get("status", "")) != "completed", "Streaming response is NOT marked completed prematurely during delta")
		elif et in ["run.started", "tool.started", "agent.status_changed"]:
			var st := str(hermes.operational_status)
			if st != "idle":
				seen_busy_status.append(st)

	client.event_received.connect(conn_ev)
	panel.send_prompt("Verificar status da mansão")

	var turn_done := await _wait_until(func() -> bool:
		if panel.active_turn_session_id != "":
			return false
		var msgs: Array = panel.messages_by_session.get(first_session_id, [])
		return msgs.size() >= 2 and str(msgs[msgs.size() - 1].get("status", "")) == "completed"
	, 25.0)
	client.event_received.disconnect(conn_ev)

	_assert(turn_done, "Assistant response received and marked completed after real finish")
	_assert(seen_delta[0], "Live message.delta streaming tokens arrived in Godot")
	_assert(seen_busy_status.size() > 0, "Hermes world NPC entered real busy states (%s)" % str(seen_busy_status))
	await _pump_frames(3)
	_assert(hermes.operational_status == "idle" and not hermes.is_busy, "Hermes returned cleanly to idle after completion")

	var final_msgs: Array = panel.messages_by_session.get(first_session_id, [])
	_assert(str(final_msgs[final_msgs.size() - 1].get("content", "")).contains("tudo verificado"), "Final assistant content rendered accurately")

	# 4. Approval request flow in Godot UI -> approve once -> turn completes
	panel.send_prompt("[approval] run terminal inspect")
	var apr_visible := await _wait_until(func() -> bool:
		return panel.approval_card.visible
	, 20.0)
	_assert(apr_visible, "Approval card became visible inside ConversationPanel")
	_assert(hermes.operational_status == "waiting_approval", "Hermes world NPC reflects waiting_approval")

	panel.approve_once_btn.pressed.emit()
	var apr_cleared := await _wait_until(func() -> bool:
		return (not panel.approval_card.visible) and panel.active_turn_session_id == "" and hermes.operational_status == "idle"
	, 20.0)
	_assert(apr_cleared, "Master approval resolved via bridge and resumed Hermes turn cleanly to idle")

	# 5. Mid-turn cancellation flow
	panel.send_prompt("[slow] long work")
	var cancel_enabled := await _wait_until(func() -> bool:
		return panel.active_turn_session_id == first_session_id and not panel.cancel_btn.disabled
	, 6.0)
	_assert(cancel_enabled, "Cancel button enabled while slow execution is active")

	panel.cancel_active_turn()
	var cancelled_ok := await _wait_until(func() -> bool:
		if panel.active_turn_session_id != "":
			return false
		var msgs: Array = panel.messages_by_session.get(first_session_id, [])
		return msgs.size() > 0 and str(msgs[msgs.size() - 1].get("status", "")) == "interrupted"
	, 20.0)
	_assert(cancelled_ok, "Mid-turn cancellation stopped execution and recorded interrupted status")

	# 6. New session creation & isolation
	panel.start_new_session()
	var new_sess_ok := await _wait_until(func() -> bool:
		return panel.current_session_id != "" and panel.current_session_id != first_session_id
	, 6.0)
	_assert(new_sess_ok, "Created new isolated conversation session (%s)" % panel.current_session_id)
	var new_msgs: Array = panel.messages_by_session.get(panel.current_session_id, [])
	_assert(new_msgs.is_empty(), "New session starts with clean empty history")

	# 7. Closing panel re-enables MasterPlayer controls
	panel.close_panel()
	await _pump_frames(2)
	_assert(not panel.visible and master.input_enabled, "Closing ConversationPanel restores MasterPlayer input")

	if _main != null:
		_main.queue_free()
	await _pump_frames(3)

	if _failures > 0:
		printerr("GODOT BACKEND INTEGRATION FAILED (%d failures)" % _failures)
		quit(1)
	else:
		print("ALL GODOT BACKEND INTEGRATION TESTS PASSED!")
		quit(0)

func _run_live_hermes_flow(client: Node, hermes: AIAgentNPC, panel: Control, master: MasterPlayer, session_id: String) -> void:
	var seen_busy := [false]
	var seen_delta := [false]
	var seen_events := []
	var ev_cb := func(env: Dictionary) -> void:
		var et := str(env.get("event_type", ""))
		seen_events.append(et)
		if et == "message.delta":
			seen_delta[0] = true
			var msgs: Array = panel.messages_by_session.get(session_id, [])
			for m in msgs:
				if str(m.get("id", "")) == panel.active_assistant_message_id:
					_assert(str(m.get("status", "")) != "completed", "Live Hermes response stays incomplete while streaming")
		if hermes.is_busy:
			seen_busy[0] = true

	client.event_received.connect(ev_cb)
	panel.send_prompt("Olá Hermes! Confirme em uma única frase curta que você é a maid-chefe da AI MANSION.")

	var live_done := await _wait_until(func() -> bool:
		if panel.active_turn_session_id != "":
			return false
		var msgs: Array = panel.messages_by_session.get(session_id, [])
		return msgs.size() >= 2 and str(msgs[msgs.size() - 1].get("status", "")) == "completed"
	, 45.0)
	client.event_received.disconnect(ev_cb)

	_assert(live_done, "Live Hermes turn finished and marked completed inside Godot")
	_assert(seen_delta[0] or seen_events.has("run.completed"), "Received live events from real Hermes: %s" % str(seen_events))
	_assert(seen_busy[0], "Hermes NPC entered real busy state during LLM inference")
	await _pump_frames(3)
	_assert(hermes.operational_status == "idle" and not hermes.is_busy, "Hermes returned cleanly to idle after real response")

	var final_msgs: Array = panel.messages_by_session.get(session_id, [])
	var reply := str(final_msgs[final_msgs.size() - 1].get("content", ""))
	print("LIVE_HERMES_REPLY: %s" % reply)
	_assert(reply.strip_edges().length() > 3, "Live Hermes returned non-empty reply (%d chars)" % reply.length())

	panel.close_panel()
	await _pump_frames(2)
	_assert(not panel.visible and master.input_enabled, "Closing ConversationPanel restores MasterPlayer input after live flow")
