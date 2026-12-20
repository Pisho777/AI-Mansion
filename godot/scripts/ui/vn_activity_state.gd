extends RefCounted

## Real agent state for the Visual Novel conversation (OBS-ACTIVITY-01).
##
## Pure data, no nodes: holds the activity timeline of ONE agent (deduped by event id,
## ascending by sequence), the bridge AgentActivitySummary, and a live layer fed by the
## WebSocket envelopes of the open conversation (thinking, streaming, tools, approvals,
## errors). display_state() derives the state shown next to the name and played by the
## portrait. Nothing here invents progress: every state is backed by an event, the
## summary (server-derived from events/tasks) or the presence roster (marked inferred).

const Noir := preload("res://scripts/ui/mansion_noir_theme.gd")
const MAX_EVENTS := 400

## AgentDisplayState (src/shared/types/activity.ts) -> label, semantic colour key.
const STATE_LABELS := {
	"offline": "Offline",
	"idle": "Disponível",
	"conversing": "Conversando",
	"thinking": "Pensando",
	"responding": "Respondendo",
	"using_tool": "Usando ferramenta",
	"executing_task": "Executando tarefa",
	"waiting_approval": "Aguardando aprovação",
	"waiting_user": "Aguardando você",
	"blocked": "Bloqueada",
	"error": "Erro",
	"completed": "Concluído",
}

## Display state -> chibi clip (assets/characters3d/catalog.json "clips").
const STATE_CLIPS := {
	"offline": "sleep",
	"idle": "idle",
	"conversing": "idle",
	"thinking": "think",
	"responding": "talk",
	"using_tool": "use_tools",
	"executing_task": "work",
	"waiting_approval": "request_approval",
	"waiting_user": "idle",
	"blocked": "think",
	"error": "failure",
	"completed": "celebrate",
}

var events: Array = []
var _event_ids: Dictionary = {}
var latest_sequence: int = 0
var oldest_sequence: int = 0

var summary: Dictionary = {}
var summary_loaded: bool = false
## false after the bridge refused /v1/activity* (old backend, error): sections say so.
var activity_available: bool = true

## Live layer (current conversation / this agent only).
var thinking: bool = false
var streaming: bool = false
var live_error: String = ""
var active_tools: Dictionary = {} # toolCallId|name -> {name, startedAt, preview}
var ended_tool_ids: Dictionary = {} # tool ids finished after the last summary
var live_approvals: Dictionary = {} # approval id -> true


func reset() -> void:
	events.clear()
	_event_ids.clear()
	latest_sequence = 0
	oldest_sequence = 0
	summary = {}
	summary_loaded = false
	activity_available = true
	reset_live()


func reset_live() -> void:
	thinking = false
	streaming = false
	live_error = ""
	active_tools.clear()
	ended_tool_ids.clear()
	live_approvals.clear()


static func _s(d: Dictionary, key: String, fallback: String = "") -> String:
	if not d.has(key) or d[key] == null:
		return fallback
	return str(d[key])


static func _i(d: Dictionary, key: String, fallback: int = 0) -> int:
	if not d.has(key) or d[key] == null:
		return fallback
	return int(d[key])


static func _d(d: Dictionary, key: String) -> Dictionary:
	var v: Variant = d.get(key, null)
	return v if v is Dictionary else {}


static func _a(d: Dictionary, key: String) -> Array:
	var v: Variant = d.get(key, null)
	return v if v is Array else []


## Adds events (any order); returns how many were new or changed. Dedupe by id: the
## same id may arrive again with a richer summary/files (same sequence) and then
## REPLACES the stored entry. Kept ascending by sequence.
func add_events(list: Array) -> int:
	var added := 0
	for raw in list:
		if not (raw is Dictionary):
			continue
		var ev: Dictionary = raw
		var eid := _s(ev, "id")
		if eid == "":
			continue
		if _event_ids.has(eid):
			for i in range(events.size()):
				if _s(events[i], "id") == eid:
					if events[i] != ev:
						events[i] = ev
						added += 1
					break
			continue
		_event_ids[eid] = true
		events.append(ev)
		added += 1
	if added == 0:
		return 0
	events.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return _i(a, "sequence") < _i(b, "sequence"))
	while events.size() > MAX_EVENTS:
		var dropped: Dictionary = events.pop_front()
		_event_ids.erase(_s(dropped, "id"))
	latest_sequence = maxi(latest_sequence, _i(events[events.size() - 1], "sequence"))
	oldest_sequence = _i(events[0], "sequence")
	return added


## Applies one appended event to the live layer (immediate feedback until the summary
## is refetched). Returns true when it was new.
func apply_activity_event(ev: Dictionary) -> bool:
	if add_events([ev]) == 0:
		return false
	var kind := _s(ev, "kind")
	var tool_key := _s(ev, "toolCallId", _s(ev, "toolName"))
	match kind:
		"tool_started":
			# A richer replay of a tool that already finished must not revive it.
			if tool_key != "" and not ended_tool_ids.has(tool_key):
				active_tools[tool_key] = {"name": _s(ev, "toolName", "ferramenta"), "startedAt": _i(ev, "timestamp"), "preview": _s(ev, "summary")}
		"tool_completed", "tool_failed":
			if tool_key != "":
				active_tools.erase(tool_key)
				ended_tool_ids[tool_key] = true
		"approval_requested":
			live_approvals[_s(ev, "id")] = true
		"approval_resolved":
			live_approvals.clear()
		"run_failed", "task_failed", "error":
			live_error = _s(ev, "summary", "Falha reportada pelo agente.")
		"run_started", "task_received":
			live_error = ""
	return true


func set_summary(s: Dictionary) -> void:
	summary = s.duplicate(true)
	summary_loaded = true
	activity_available = true
	ended_tool_ids.clear()
	# The summary is authoritative for approvals derived from activity events.
	live_approvals.clear()


## Live envelope of the open conversation (message.*, tool.*, run.*).
func apply_conversation_envelope(ev_type: String, payload: Dictionary) -> void:
	match ev_type:
		"run.started":
			thinking = not streaming
			live_error = ""
		"message.delta":
			thinking = false
			streaming = true
		"message.completed", "run.completed", "run.cancelled":
			thinking = false
			streaming = false
			active_tools.clear()
		"run.failed":
			thinking = false
			streaming = false
			active_tools.clear()
			live_error = _s(payload, "error", "Falha durante a execução.")
		"tool.started":
			var key := _s(payload, "toolCallId", _s(payload, "toolName"))
			if key != "":
				active_tools[key] = {"name": _s(payload, "toolName", "ferramenta"), "startedAt": int(Time.get_unix_time_from_system() * 1000.0), "preview": _s(payload, "preview")}
				ended_tool_ids.erase(key)
		"tool.completed", "tool.failed":
			var key2 := _s(payload, "toolCallId", _s(payload, "toolName"))
			if active_tools.has(key2):
				active_tools.erase(key2)
			elif key2 == "" or _s(payload, "toolCallId") == "":
				# Envelope without id: close the tool with the same name.
				for k in active_tools.keys():
					if _s(active_tools[k], "name") == _s(payload, "toolName"):
						active_tools.erase(k)
						break
			if key2 != "":
				ended_tool_ids[key2] = true


func turn_accepted() -> void:
	thinking = true
	streaming = false
	live_error = ""


## Tool currently running: live envelope first, then the summary (unless it ended since).
func active_tool() -> Dictionary:
	if not active_tools.is_empty():
		return active_tools[active_tools.keys()[active_tools.size() - 1]]
	var t := _d(summary, "activeTool")
	if t.is_empty():
		return {}
	var tid := _s(t, "toolCallId", _s(t, "name"))
	if ended_tool_ids.has(tid):
		return {}
	return {"name": _s(t, "name", "ferramenta"), "startedAt": _i(t, "startedAt"), "preview": _s(t, "summary")}


func current_task() -> Dictionary:
	return _d(summary, "currentTask")


func current_execution() -> Dictionary:
	return _d(summary, "currentExecution")


func pending_approvals() -> Array:
	return _a(summary, "pendingApprovals")


func has_work() -> bool:
	if not current_task().is_empty():
		return true
	var ex := current_execution()
	return not ex.is_empty() and _s(ex, "status") in ["running", "waiting_approval"]


func is_stale() -> bool:
	return summary_loaded and bool(summary.get("stale", false))


func provider_limitations() -> Array:
	return _a(summary, "providerLimitations")


## The state shown on screen. `approvals_for_agent` = approvals of this agent known by
## the panel (snapshot / approval.requested). `has_conversation` = messages on screen.
func display_state(agent_connected: bool, approvals_for_agent: int, has_conversation: bool) -> String:
	if live_error != "":
		return "error"
	if approvals_for_agent > 0 or not live_approvals.is_empty() or not pending_approvals().is_empty():
		return "waiting_approval"
	if not active_tool().is_empty():
		return "using_tool"
	if streaming:
		return "responding"
	if thinking:
		return "thinking"
	var base := _s(summary, "displayState") if summary_loaded else ""
	if base == "using_tool":
		# Only a running tool.started may show "using tool"; without it the task is what runs.
		base = "executing_task" if has_work() else ""
	elif base == "responding" or base == "thinking":
		# Turn states of a conversation are driven by the live layer above.
		base = "executing_task" if has_work() else ""
	elif base == "waiting_approval":
		base = "executing_task" if has_work() else ""
	if base == "" or base == "idle":
		if not agent_connected:
			return "offline"
		return "conversing" if has_conversation else "idle"
	if base == "offline" and agent_connected:
		return "conversing" if has_conversation else "idle"
	return base if STATE_LABELS.has(base) else "idle"


static func state_label(state: String) -> String:
	return str(STATE_LABELS.get(state, state.capitalize()))


static func state_clip(state: String) -> String:
	return str(STATE_CLIPS.get(state, "idle"))


static func state_color(state: String) -> Color:
	match state:
		"error", "blocked":
			return Noir.STATUS_ERROR
		"waiting_approval", "waiting_user":
			return Noir.STATUS_WARNING
		"using_tool", "executing_task", "thinking", "responding":
			return Noir.STATUS_INFO
		"completed":
			return Noir.STATUS_SUCCESS
		"conversing":
			return Noir.COLOR_ACCENT_PRIMARY
		"idle":
			return Noir.STATUS_SUCCESS
		_:
			return Noir.STATUS_NEUTRAL


## Local "HH:MM:SS" of an epoch-ms timestamp.
static func clock(ts_ms: int) -> String:
	if ts_ms <= 0:
		return "--:--:--"
	var bias_min := int(Time.get_time_zone_from_system().get("bias", 0))
	var dt := Time.get_datetime_dict_from_unix_time(int(ts_ms / 1000) + bias_min * 60)
	return "%02d:%02d:%02d" % [int(dt.hour), int(dt.minute), int(dt.second)]


static func duration_text(ms: int) -> String:
	if ms < 0:
		return "-"
	var sec := ms / 1000
	if sec < 60:
		return "%d s" % sec
	if sec < 3600:
		return "%d min %02d s" % [sec / 60, sec % 60]
	return "%d h %02d min" % [sec / 3600, (sec % 3600) / 60]
