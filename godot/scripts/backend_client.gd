class_name MansionBackendClient
extends Node

## Authenticated local HTTP + WebSocket client for connecting Godot 4.7
## to the AI MANSION Electron/Node backend bridge on 127.0.0.1.
## Reads ONLY localhost bridge discovery metadata (never agent API keys or secrets).

signal backend_connection_changed(connected: bool, reason: String)
signal snapshot_received(snapshot: Dictionary)
signal event_received(envelope: Dictionary)
signal character_state_updated(character_snapshot: Dictionary)
signal approval_requested(approval: Dictionary)
signal approval_resolved(resolution: Dictionary)
signal task_updated(envelope: Dictionary)
signal sessions_loaded(character_id: String, sessions: Array)
signal session_created(session: Dictionary)
signal messages_loaded(session_id: String, messages: Array)
signal message_send_accepted(result: Dictionary)
signal turn_cancel_finished(session_id: String, result: Dictionary)
signal approval_submit_finished(approval_id: String, ok: bool)
signal orchestration_goal_accepted(result: Dictionary)
signal environment_event_received(envelope: Dictionary)
signal world_action_requested(action: Dictionary)
signal world_action_result_ack(action_id: String, action: Dictionary)
signal store_snapshot_received(store: Dictionary)
signal store_purchase_finished(ok: bool, result: Dictionary)
signal preferences_loaded(prefs: Dictionary)
signal shutdown_status_received(status: Dictionary)
signal central_state_changed(state: Dictionary)
signal providers_loaded(providers: Array)
signal agent_model_bound(result: Dictionary)
signal agent_locate_requested(payload: Dictionary)
signal request_error(action: String, code: String, message: String, status_code: int)
## Emitted when the Electron supervisor asks the client to save and exit (app quit / update).
signal shutdown_requested(reason: String)
## Active conversations as bots (docs/arquitetura/contrato-sessoes-workflows.md):
## full list from GET /v1/sessions/active, and one full ActiveSessionView per
## WebSocket `session.state_changed` (replace, not delta).
signal active_sessions_received(sessions: Array)
signal session_state_changed(session: Dictionary)
signal office_presence_updated(payload: Dictionary)
## Agent Activity observability (OBS-ACTIVITY-01, src/shared/types/activity.ts).
## One AgentActivityEvent per WebSocket `activity.appended`; pages from GET /v1/activity
## and the derived AgentActivitySummary from GET /v1/activity/summary.
signal activity_appended(event: Dictionary)
signal activity_loaded(query: Dictionary, events: Array, latest_sequence: int)
signal activity_summary_loaded(query: Dictionary, summary: Dictionary)

const DEFAULT_RECONNECT_BASE_SEC := 1.0
const DEFAULT_RECONNECT_MAX_SEC := 10.0
const WS_PING_INTERVAL_SEC := 15.0

var auto_connect: bool = true
var http_base_url: String = ""
var ws_base_url: String = ""
var is_backend_connected: bool = false
var last_sequence: int = 0
var last_error: String = ""
var last_snapshot: Dictionary = {}

var _token: String = ""
var _explicit_config: bool = false
var _ws: WebSocketPeer = null
var _ws_was_open: bool = false
var _reconnect_delay_sec: float = DEFAULT_RECONNECT_BASE_SEC
var _reconnect_timer: float = 0.0
var _ping_timer: float = 0.0
var _shutting_down: bool = false

static func safe_str(d: Dictionary, key: String, fallback: String = "") -> String:
	if not d.has(key):
		return fallback
	var v: Variant = d[key]
	if v == null:
		return fallback
	return str(v)

static func safe_bool(d: Dictionary, key: String, fallback: bool = false) -> bool:
	if not d.has(key):
		return fallback
	var v: Variant = d[key]
	if v == null:
		return fallback
	return bool(v)

static func safe_int(d: Dictionary, key: String, fallback: int = 0) -> int:
	if not d.has(key):
		return fallback
	var v: Variant = d[key]
	if v == null:
		return fallback
	return int(v)

static func safe_dict(d: Dictionary, key: String) -> Dictionary:
	if not d.has(key):
		return {}
	var v: Variant = d[key]
	return v if v is Dictionary else {}

static func safe_array(d: Dictionary, key: String) -> Array:
	if not d.has(key):
		return []
	var v: Variant = d[key]
	return v if v is Array else []

func _ready() -> void:
	if auto_connect:
		connect_to_backend()

func _exit_tree() -> void:
	_shutting_down = true
	disconnect_from_backend()

func configure(p_http_url: String, p_ws_url: String, p_token: String) -> void:
	_explicit_config = true
	http_base_url = p_http_url.strip_edges().trim_suffix("/")
	ws_base_url = p_ws_url.strip_edges()
	_token = p_token.strip_edges()

func connect_to_backend() -> void:
	if _shutting_down:
		return
	if not _explicit_config:
		if not _discover_connection():
			_set_backend_connected(false, "bridge_discovery_unavailable")
			_schedule_reconnect()
			return
	_open_websocket()

func disconnect_from_backend() -> void:
	if _ws != null:
		var state := _ws.get_ready_state()
		if state == WebSocketPeer.STATE_OPEN or state == WebSocketPeer.STATE_CONNECTING:
			_ws.close(1000, "client_disconnect")
		_ws = null
	_ws_was_open = false
	_set_backend_connected(false, "disconnected")

func retry_now() -> void:
	_reconnect_delay_sec = DEFAULT_RECONNECT_BASE_SEC
	_reconnect_timer = 0.0
	if _ws != null:
		_ws = null
	_ws_was_open = false
	connect_to_backend()

func _process(delta: float) -> void:
	if _shutting_down:
		return

	if _ws != null:
		_ws.poll()
		var state := _ws.get_ready_state()
		if state == WebSocketPeer.STATE_OPEN:
			if not _ws_was_open:
				_ws_was_open = true
				_reconnect_delay_sec = DEFAULT_RECONNECT_BASE_SEC
				_ping_timer = 0.0
				_set_backend_connected(true, "ws_open")

			while _ws != null and _ws.get_available_packet_count() > 0:
				var packet: PackedByteArray = _ws.get_packet()
				var text := packet.get_string_from_utf8()
				_handle_ws_text(text)
			if _ws == null:
				# A handled message (e.g. system.shutdown_requested) closed the connection.
				return

			_ping_timer += delta
			if _ping_timer >= WS_PING_INTERVAL_SEC:
				_ping_timer = 0.0
				_send_ws_json({"type": "ping", "timestamp": int(Time.get_unix_time_from_system() * 1000.0)})
		elif state == WebSocketPeer.STATE_CLOSED:
			var close_reason := _ws.get_close_reason()
			_ws = null
			_ws_was_open = false
			_set_backend_connected(false, close_reason if close_reason != "" else "ws_closed")
			_schedule_reconnect()
	elif auto_connect and _reconnect_timer > 0.0:
		_reconnect_timer -= delta
		if _reconnect_timer <= 0.0:
			connect_to_backend()

func _discover_connection() -> bool:
	var env_url := OS.get_environment("AI_MANSION_BRIDGE_URL").strip_edges()
	var env_token := OS.get_environment("AI_MANSION_BRIDGE_TOKEN").strip_edges()
	if env_url != "" and env_token != "":
		http_base_url = env_url.trim_suffix("/")
		var derived_ws := http_base_url.replace("http://", "ws://").replace("https://", "wss://") + "/v1/ws"
		ws_base_url = derived_ws
		_token = env_token
		return _is_loopback_url(http_base_url)

	var candidates: PackedStringArray = PackedStringArray()
	var env_file := OS.get_environment("AI_MANSION_BRIDGE_FILE").strip_edges()
	if env_file != "":
		candidates.append(env_file)

	var appdata := OS.get_environment("APPDATA").strip_edges()
	if appdata != "":
		candidates.append(appdata.path_join("ai-mansion").path_join("bridge-connection.json"))

	var config_dir := OS.get_config_dir()
	if config_dir != "":
		candidates.append(config_dir.path_join("ai-mansion").path_join("bridge-connection.json"))

	for path in candidates:
		if not FileAccess.file_exists(path):
			continue
		var file := FileAccess.open(path, FileAccess.READ)
		if file == null:
			continue
		var raw := file.get_as_text()
		file.close()
		var parsed: Variant = JSON.parse_string(raw)
		if parsed is Dictionary:
			var info: Dictionary = parsed
			var candidate_http := safe_str(info, "httpUrl").trim_suffix("/")
			var candidate_ws := safe_str(info, "wsUrl")
			var candidate_token := safe_str(info, "token")
			if candidate_http != "" and candidate_ws != "" and candidate_token != "" and _is_loopback_url(candidate_http):
				http_base_url = candidate_http
				ws_base_url = candidate_ws
				_token = candidate_token
				return true

	return false

func _is_loopback_url(url: String) -> bool:
	return (
		url.begins_with("http://127.0.0.1:") or
		url.begins_with("http://localhost:") or
		url.begins_with("http://[::1]:")
	)

func _open_websocket() -> void:
	if ws_base_url == "" or _token == "":
		_set_backend_connected(false, "missing_bridge_endpoint")
		_schedule_reconnect()
		return

	var ws := WebSocketPeer.new()
	ws.handshake_headers = PackedStringArray(["Authorization: Bearer %s" % _token])
	ws.inbound_buffer_size = 1048576
	ws.outbound_buffer_size = 262144
	var sep := "&" if ws_base_url.contains("?") else "?"
	var url_with_seq := "%s%ssinceSequence=%d" % [ws_base_url, sep, last_sequence]
	var err := ws.connect_to_url(url_with_seq)
	if err != OK:
		_set_backend_connected(false, "ws_connect_failed_%d" % err)
		_schedule_reconnect()
		return
	_ws = ws

func _schedule_reconnect() -> void:
	if _shutting_down or not auto_connect:
		return
	_reconnect_timer = _reconnect_delay_sec
	_reconnect_delay_sec = minf(_reconnect_delay_sec * 1.5, DEFAULT_RECONNECT_MAX_SEC)

func _set_backend_connected(connected: bool, reason: String) -> void:
	var changed := is_backend_connected != connected
	is_backend_connected = connected
	if not connected:
		last_error = reason
	else:
		last_error = ""
	if changed:
		backend_connection_changed.emit(connected, reason)

func _send_ws_json(payload: Dictionary) -> void:
	if _ws == null or _ws.get_ready_state() != WebSocketPeer.STATE_OPEN:
		return
	_ws.send_text(JSON.stringify(payload))

func _handle_ws_text(text: String) -> void:
	var parsed: Variant = JSON.parse_string(text)
	if not (parsed is Dictionary):
		return
	var env: Dictionary = parsed
	var seq := safe_int(env, "sequence", last_sequence)
	if seq > last_sequence:
		last_sequence = seq

	var event_type := safe_str(env, "event_type")
	var payload := safe_dict(env, "payload")

	if event_type == "system.welcome":
		var snap := safe_dict(payload, "snapshot")
		if not snap.is_empty():
			last_snapshot = snap
			snapshot_received.emit(snap)
			for ch in safe_array(snap, "characters"):
				if ch is Dictionary:
					character_state_updated.emit(ch)
		for missed in safe_array(payload, "missedEvents"):
			if missed is Dictionary:
				_dispatch_envelope(missed)
		return

	_dispatch_envelope(env)

func _dispatch_envelope(env: Dictionary) -> void:
	var event_type := safe_str(env, "event_type")
	var payload := safe_dict(env, "payload")
	event_received.emit(env)

	if event_type == "system.shutdown_requested":
		shutdown_requested.emit(safe_str(payload, "reason", "supervisor"))
		return

	if event_type == "approval.requested":
		approval_requested.emit({
			"id": safe_str(payload, "approvalId"),
			"agentId": safe_str(env, "agent_id"),
			"agentName": safe_str(payload, "agentName", safe_str(env, "agent_id")),
			"characterId": safe_str(env, "character_id"),
			"sessionId": safe_str(env, "session_id"),
			"runId": safe_str(env, "run_id"),
			"type": safe_str(payload, "type", "command_exec"),
			"resource": safe_str(payload, "resource"),
			"preview": safe_str(payload, "preview"),
			"expiresAt": safe_int(payload, "expiresAt", 0),
		})
	elif event_type == "approval.resolved":
		approval_resolved.emit({
			"approvalId": safe_str(payload, "approvalId"),
			"decision": safe_str(payload, "decision"),
			"reason": safe_str(payload, "reason"),
		})
	elif event_type == "session.state_changed":
		var active_session := safe_dict(payload, "session")
		if not active_session.is_empty():
			session_state_changed.emit(active_session)
	elif event_type == "office.presence_updated":
		office_presence_updated.emit(payload)
	elif event_type.begins_with("workstation."):
		workstation_event.emit(event_type, payload)
	elif event_type == "activity.appended":
		var activity_event := safe_dict(payload, "event")
		if not activity_event.is_empty():
			activity_appended.emit(activity_event)
	elif event_type.begins_with("task.") or event_type == "orchestration.updated":
		task_updated.emit(env)
	elif event_type.begins_with("environment."):
		environment_event_received.emit(env)
		if event_type == "environment.action.requested":
			var action_dict := safe_dict(payload, "action")
			if not action_dict.is_empty():
				world_action_requested.emit(action_dict)
	elif event_type == "ui.central.opened" or event_type == "ui.central.closed" or event_type == "ui.central.bounds_changed":
		central_state_changed.emit(payload)
	elif event_type == "store.updated":
		fetch_store_snapshot()
	elif event_type == "preferences.updated":
		fetch_preferences()
	elif event_type == "world.locate_agent":
		var loc := payload.duplicate(true)
		if not loc.has("characterId") and safe_str(env, "character_id") != "":
			loc["characterId"] = safe_str(env, "character_id")
		if not loc.has("sessionId") and safe_str(env, "session_id") != "":
			loc["sessionId"] = safe_str(env, "session_id")
		if not loc.has("agentId") and safe_str(env, "agent_id") != "":
			loc["agentId"] = safe_str(env, "agent_id")
		agent_locate_requested.emit(loc)

# ============================================================================
# Authenticated HTTP REST Commands
# ============================================================================

func fetch_snapshot() -> void:
	_http_request("snapshot", HTTPClient.METHOD_GET, "/v1/snapshot", {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("fetch_snapshot", status, data)
			return
		last_snapshot = data
		snapshot_received.emit(data)
		for ch in safe_array(data, "characters"):
			if ch is Dictionary:
				character_state_updated.emit(ch)
	)

func reconnect_character(character_id: String) -> void:
	var path := "/v1/characters/%s/reconnect" % character_id.uri_encode()
	_http_request("reconnect_character", HTTPClient.METHOD_POST, path, {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("reconnect_character", status, data)
			return
		var ch := safe_dict(data, "character")
		if not ch.is_empty():
			character_state_updated.emit(ch)
	)

func fetch_active_sessions() -> void:
	_http_request("fetch_active_sessions", HTTPClient.METHOD_GET, "/v1/sessions/active", {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("fetch_active_sessions", status, data)
			return
		active_sessions_received.emit(safe_array(data, "sessions"))
	)

func fetch_office_presence() -> void:
	_http_request("fetch_office_presence", HTTPClient.METHOD_GET, "/v1/office/presence", {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("fetch_office_presence", status, data)
			return
		office_presence_updated.emit(data)
	)

## Query keys of AgentActivityQuery accepted by the bridge (empty values are left out).
const ACTIVITY_QUERY_KEYS := ["profileId", "characterId", "sessionId", "taskId", "executionId", "channelId", "sinceSequence", "beforeSequence", "limit"]

static func activity_query_string(query: Dictionary) -> String:
	var parts: PackedStringArray = PackedStringArray()
	for key in ACTIVITY_QUERY_KEYS:
		if not query.has(key) or query[key] == null:
			continue
		var v := str(query[key]).strip_edges()
		if v == "":
			continue
		parts.append("%s=%s" % [key, v.uri_encode()])
	return "" if parts.is_empty() else "?" + "&".join(parts)

## GET /v1/activity -> { ok, events: AgentActivityEvent[] (ascending), latestSequence }.
func fetch_activity(query: Dictionary) -> void:
	var q := query.duplicate(true)
	_http_request("fetch_activity", HTTPClient.METHOD_GET, "/v1/activity" + activity_query_string(q), {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("fetch_activity", status, data)
			return
		activity_loaded.emit(q, safe_array(data, "events"), safe_int(data, "latestSequence", 0))
	)

## GET /v1/activity/summary?profileId= | ?characterId= -> { ok, summary: AgentActivitySummary }.
func fetch_activity_summary(query: Dictionary) -> void:
	var q := {}
	for key in ["profileId", "characterId"]:
		if query.has(key) and str(query[key]) != "":
			q[key] = str(query[key])
	_http_request("fetch_activity_summary", HTTPClient.METHOD_GET, "/v1/activity/summary" + activity_query_string(q), {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("fetch_activity_summary", status, data)
			return
		activity_summary_loaded.emit(q, safe_dict(data, "summary"))
	)

func fetch_sessions(character_id: String = "") -> void:
	var path := "/v1/sessions"
	if character_id != "":
		path += "?characterId=%s" % character_id.uri_encode()
	_http_request("fetch_sessions", HTTPClient.METHOD_GET, path, {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("fetch_sessions", status, data)
			return
		sessions_loaded.emit(character_id, safe_array(data, "sessions"))
	)

func create_session(character_id: String, title: String = "", system_prompt: String = "", agent_profile_id: String = "") -> void:
	var body := {"characterId": character_id}
	if agent_profile_id != "":
		body["agentProfileId"] = agent_profile_id
	if title.strip_edges() != "":
		body["title"] = title.strip_edges()
	if system_prompt != "":
		body["systemPrompt"] = system_prompt
	_http_request("create_session", HTTPClient.METHOD_POST, "/v1/sessions", body, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("create_session", status, data)
			return
		var sess := safe_dict(data, "session")
		if not sess.is_empty():
			session_created.emit(sess)
	)

func fetch_session_messages(session_id: String, limit: int = 200) -> void:
	var path := "/v1/sessions/%s/messages?limit=%d" % [session_id.uri_encode(), limit]
	_http_request("fetch_session_messages", HTTPClient.METHOD_GET, path, {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("fetch_session_messages", status, data)
			return
		messages_loaded.emit(session_id, safe_array(data, "messages"))
	)

func send_message(session_id: String, content: String, character_id: String = "", orchestrate: bool = false) -> void:
	var path := "/v1/sessions/%s/messages" % session_id.uri_encode()
	var body: Dictionary = {
		"content": content,
		"orchestrate": orchestrate,
	}
	if character_id != "":
		body["characterId"] = character_id
	_http_request("send_message", HTTPClient.METHOD_POST, path, body, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("send_message", status, data)
			return
		message_send_accepted.emit(data)
	)

func cancel_turn(session_id: String) -> void:
	var path := "/v1/sessions/%s/cancel" % session_id.uri_encode()
	_http_request("cancel_turn", HTTPClient.METHOD_POST, path, {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("cancel_turn", status, data)
			return
		turn_cancel_finished.emit(session_id, data)
	)

func resolve_approval(approval_id: String, decision: String, reason: String = "", adapter_id: String = "") -> void:
	var path := "/v1/approvals/%s" % approval_id.uri_encode()
	var body: Dictionary = {"decision": decision}
	if reason.strip_edges() != "":
		body["reason"] = reason.strip_edges()
	if adapter_id != "":
		body["adapterId"] = adapter_id
	_http_request("resolve_approval", HTTPClient.METHOD_POST, path, body, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("resolve_approval", status, data)
			approval_submit_finished.emit(approval_id, false)
			return
		approval_submit_finished.emit(approval_id, safe_bool(data, "success", true))
	)

func submit_orchestration_goal(goal: String, character_id: String = "hermes", session_id: String = "") -> void:
	var body: Dictionary = {
		"goal": goal,
		"characterId": character_id,
	}
	if session_id != "":
		body["sessionId"] = session_id
	_http_request("submit_orchestration_goal", HTTPClient.METHOD_POST, "/v1/orchestration/goals", body, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("submit_orchestration_goal", status, data)
			return
		orchestration_goal_accepted.emit(data)
	)

func report_environment_update(snapshot: Dictionary, events: Array = []) -> void:
	if _ws != null and _ws.get_ready_state() == WebSocketPeer.STATE_OPEN:
		var msg: Dictionary = {"type": "environment_sync"}
		if not snapshot.is_empty():
			msg["snapshot"] = snapshot
		if not events.is_empty():
			msg["events"] = events
		_send_ws_json(msg)
		return
	var body: Dictionary = {}
	if not snapshot.is_empty():
		body["snapshot"] = snapshot
	if not events.is_empty():
		body["events"] = events
	if body.is_empty():
		return
	_http_request("report_environment_update", HTTPClient.METHOD_POST, "/v1/environment/events", body, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("report_environment_update", status, data)
	)

func report_world_action_result(action_id: String, report: Dictionary) -> void:
	var path := "/v1/world/actions/%s/result" % action_id.uri_encode()
	_http_request("report_world_action_result", HTTPClient.METHOD_POST, path, report, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("report_world_action_result", status, data)
			return
		world_action_result_ack.emit(action_id, safe_dict(data, "action"))
	)

func fetch_store_snapshot() -> void:
	_http_request("fetch_store_snapshot", HTTPClient.METHOD_GET, "/v1/store/catalog", {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("fetch_store_snapshot", status, data)
			return
		var st := safe_dict(data, "store")
		if not st.is_empty():
			store_snapshot_received.emit(st)
	)

func purchase_store_item(item_id: String, quantity: int = 1) -> void:
	_http_request("purchase_store_item", HTTPClient.METHOD_POST, "/v1/store/purchase", {"itemId": item_id, "quantity": quantity}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("purchase_store_item", status, data)
			store_purchase_finished.emit(false, data)
			return
		store_purchase_finished.emit(true, data)
		fetch_store_snapshot()
	)

func sync_store_installed(installed_counts: Dictionary) -> void:
	_http_request("sync_store_installed", HTTPClient.METHOD_POST, "/v1/store/sync-installed", {"installedCounts": installed_counts}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("sync_store_installed", status, data)
			return
		var st := safe_dict(data, "store")
		if not st.is_empty():
			store_snapshot_received.emit(st)
	)

func fetch_preferences() -> void:
	_http_request("fetch_preferences", HTTPClient.METHOD_GET, "/v1/preferences", {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			return
		var prefs := safe_dict(data, "preferences")
		if not prefs.is_empty():
			preferences_loaded.emit(prefs)
	)

func update_preferences(patch: Dictionary) -> void:
	_http_request("update_preferences", HTTPClient.METHOD_POST, "/v1/preferences", patch, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("update_preferences", status, data)
			return
		var prefs := safe_dict(data, "preferences")
		if not prefs.is_empty():
			preferences_loaded.emit(prefs)
	)

func fetch_shutdown_status() -> void:
	_http_request("fetch_shutdown_status", HTTPClient.METHOD_GET, "/v1/system/shutdown-status", {}, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			shutdown_status_received.emit({"safeToQuit": true, "activeTurnsCount": 0, "runningTasksCount": 0, "pendingApprovalsCount": 0})
			return
		shutdown_status_received.emit(safe_dict(data, "status"))
	)

func toggle_central_window(open_state: bool, initial_tab: String = "", initial_agent_id: String = "") -> void:
	var route := "/v1/ui/central/open" if open_state else "/v1/ui/central/close"
	var body := {}
	if open_state:
		if initial_tab != "":
			body["tab"] = initial_tab
		if initial_agent_id != "":
			body["agentId"] = initial_agent_id
	_http_request("toggle_central_window", HTTPClient.METHOD_POST, route, body, func(ok: bool, _status: int, data: Dictionary) -> void:
		if ok:
			var st := safe_dict(data, "state")
			if not st.is_empty():
				central_state_changed.emit(st)
	)

func fetch_providers() -> void:
	_http_request("fetch_providers", HTTPClient.METHOD_GET, "/v1/providers", {}, func(ok: bool, _status: int, data: Dictionary) -> void:
		if ok:
			providers_loaded.emit(safe_array(data, "providers"))
	)

func bind_character_model(character_id: String, provider_config_id: String, model_id: String) -> void:
	var body := {
		"characterId": character_id,
		"providerConfigId": provider_config_id,
		"modelId": model_id,
	}
	_http_request("bind_character_model", HTTPClient.METHOD_POST, "/v1/providers/bind-agent", body, func(ok: bool, status: int, data: Dictionary) -> void:
		if not ok:
			_emit_http_error("bind_character_model", status, data)
			return
		var ch := safe_dict(data, "character")
		if not ch.is_empty():
			character_state_updated.emit(ch)
		agent_model_bound.emit(data)
	)

func _emit_http_error(action: String, status_code: int, data: Dictionary) -> void:
	var err_dict := safe_dict(data, "error")
	var code := safe_str(err_dict, "code", "HTTP_%d" % status_code)
	var msg := safe_str(err_dict, "message", "Falha na comunicação com o backend (HTTP %d)" % status_code)
	request_error.emit(action, code, msg, status_code)

func _http_request(action: String, method: HTTPClient.Method, path: String, body: Dictionary, callback: Callable) -> void:
	if http_base_url == "" or _token == "":
		if not _explicit_config and _discover_connection():
			pass
		else:
			request_error.emit(action, "BACKEND_UNAVAILABLE", "Backend local não descoberto", 0)
			return

	var req := HTTPRequest.new()
	req.timeout = 30.0
	add_child(req)

	var headers := PackedStringArray([
		"Authorization: Bearer %s" % _token,
		"Content-Type: application/json",
	])
	var json_body := "" if method == HTTPClient.METHOD_GET else JSON.stringify(body)

	req.request_completed.connect(func(result: int, response_code: int, _resp_headers: PackedStringArray, resp_body: PackedByteArray) -> void:
		req.queue_free()
		if result != HTTPRequest.RESULT_SUCCESS or response_code <= 0:
			request_error.emit(action, "TRANSPORT_ERROR", "Falha de transporte HTTP (%d)" % result, 0)
			return
		var raw_text := resp_body.get_string_from_utf8()
		var parsed: Variant = JSON.parse_string(raw_text)
		var data: Dictionary = parsed if parsed is Dictionary else {}
		callback.call(response_code >= 200 and response_code < 300, response_code, data)
	, CONNECT_ONE_SHOT)

	var err := req.request(http_base_url + path, headers, method, json_body)
	if err != OK:
		req.queue_free()
		request_error.emit(action, "REQUEST_INIT_ERROR", "Erro ao iniciar requisição HTTP (%d)" % err, 0)


# ============================================================================
# Workstations (WS-SYS-01): JSON routes and image bytes, token kept here
# ============================================================================

signal workstation_event(event_type: String, payload: Dictionary)

## JSON call to a /v1/workstations route. callback(ok: bool, status: int, data: Dictionary).
func workstation_request(action: String, method: HTTPClient.Method, path: String, body: Dictionary, callback: Callable) -> void:
	if not path.begins_with("/v1/workstations"):
		return
	_http_request(action, method, path, body, callback)


## Image bytes from a /v1/workstations route (frames, wallpapers). The bearer token never
## leaves this node. callback(ok: bool, status: int, bytes: PackedByteArray, headers: Dictionary)
## with lower-case header names.
func workstation_fetch_bytes(path: String, callback: Callable) -> void:
	if not path.begins_with("/v1/workstations"):
		return
	if http_base_url == "" or _token == "":
		if _explicit_config or not _discover_connection():
			callback.call(false, 0, PackedByteArray(), {})
			return
	var req := HTTPRequest.new()
	req.timeout = 15.0
	req.body_size_limit = 16 * 1024 * 1024
	add_child(req)
	req.request_completed.connect(func(result: int, code: int, resp_headers: PackedStringArray, body: PackedByteArray) -> void:
		req.queue_free()
		var headers := {}
		for line in resp_headers:
			var colon := line.find(":")
			if colon > 0:
				headers[line.substr(0, colon).strip_edges().to_lower()] = line.substr(colon + 1).strip_edges()
		var ok := result == HTTPRequest.RESULT_SUCCESS and code >= 200 and code < 300
		callback.call(ok, code, body, headers)
	, CONNECT_ONE_SHOT)
	var err := req.request(http_base_url + path, PackedStringArray(["Authorization: Bearer %s" % _token]), HTTPClient.METHOD_GET)
	if err != OK:
		req.queue_free()
		callback.call(false, 0, PackedByteArray(), {})
