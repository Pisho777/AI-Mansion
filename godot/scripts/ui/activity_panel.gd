extends PanelContainer

## Technical side drawer of the Visual Novel conversation (OBS-ACTIVITY-01).
##
## Secondary to the dialogue: opened by "Atividade" (Ctrl+I), it never replaces it.
## Tabs: Atividade (timeline), Arquivos, Execução, Tarefa, Conversa. Everything comes
## from the VNActivityState fed by the bridge (/v1/activity, /v1/activity/summary,
## WS activity.appended) — no invented progress, no percentages, no "thoughts".
## Reliability is always visible: confirmado / inferido / indisponível / desatualizado.

signal close_requested
signal open_session_requested(session_id: String)
signal load_older_requested

const Noir := preload("res://scripts/ui/mansion_noir_theme.gd")
const ActivityState := preload("res://scripts/ui/vn_activity_state.gd")

const TABS := [
	["atividade", "Atividade"],
	["arquivos", "Arquivos"],
	["execucao", "Execução"],
	["tarefa", "Tarefa"],
	["conversa", "Conversa"],
]
const TIMELINE_MAX := 80
const UNAVAILABLE_TEXT := "Indisponível para este provedor"

var current_tab: String = "atividade"
var tab_buttons: Dictionary = {}
var title_label: Label
var chips_row: HBoxContainer
var body: VBoxContainer
var scroll: ScrollContainer

var _state: RefCounted = null # VNActivityState
var _ctx: Dictionary = {}
var _dirty: bool = false
var render_count: int = 0


func _ready() -> void:
	name = "ActivityPanel"
	_build()


func _build() -> void:
	if body != null:
		return
	mouse_filter = Control.MOUSE_FILTER_STOP
	var st := Noir.make_panel_style(Color(0.031, 0.035, 0.047, 0.90), 12, Noir.COLOR_BORDER_SUBTLE)
	st.content_margin_left = 14
	st.content_margin_right = 12
	st.content_margin_top = 12
	st.content_margin_bottom = 12
	st.shadow_color = Color(0, 0, 0, 0.35)
	st.shadow_size = 10
	add_theme_stylebox_override("panel", st)

	var root := VBoxContainer.new()
	root.add_theme_constant_override("separation", 8)
	add_child(root)

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 6)
	root.add_child(head)
	title_label = Label.new()
	title_label.text = "Atividade técnica"
	title_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_label.clip_text = true
	title_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	title_label.add_theme_font_size_override("font_size", 14)
	title_label.add_theme_color_override("font_color", Noir.COLOR_TEXT_PRIMARY)
	head.add_child(title_label)
	var close := Button.new()
	close.name = "ActivityClose"
	close.text = "✕"
	close.tooltip_text = "Fechar painel técnico [Ctrl+I]"
	close.custom_minimum_size = Vector2(28, 26)
	Noir.apply_button_variant(close, "ghost")
	close.pressed.connect(func() -> void: close_requested.emit())
	head.add_child(close)

	chips_row = HBoxContainer.new()
	chips_row.add_theme_constant_override("separation", 6)
	root.add_child(chips_row)

	var tabs := HBoxContainer.new()
	tabs.name = "ActivityTabs"
	tabs.add_theme_constant_override("separation", 2)
	root.add_child(tabs)
	for t in TABS:
		var b := Button.new()
		b.text = str(t[1])
		b.toggle_mode = true
		b.focus_mode = Control.FOCUS_NONE
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.add_theme_font_size_override("font_size", 11)
		Noir.apply_button_variant(b, "ghost")
		for sb_name in ["normal", "hover", "pressed", "disabled", "focus"]:
			var sb := b.get_theme_stylebox(sb_name)
			if sb is StyleBoxFlat:
				var tight := (sb as StyleBoxFlat).duplicate() as StyleBoxFlat
				tight.content_margin_left = 4
				tight.content_margin_right = 4
				b.add_theme_stylebox_override(sb_name, tight)
		var tab_id := str(t[0])
		b.pressed.connect(func() -> void: select_tab(tab_id))
		tabs.add_child(b)
		tab_buttons[tab_id] = b
	var hair := ColorRect.new()
	hair.custom_minimum_size = Vector2(0, 1)
	hair.color = Noir.COLOR_BORDER_SUBTLE
	root.add_child(hair)

	scroll = ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	root.add_child(scroll)
	body = VBoxContainer.new()
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation", 6)
	scroll.add_child(body)
	_refresh_tab_buttons()


## state: VNActivityState; ctx: {agent_name, display_state, session_id, session_title,
## message_count, approvals: Array (panel approvals of this agent)}.
func set_data(state: RefCounted, ctx: Dictionary) -> void:
	_state = state
	_ctx = ctx.duplicate(true)
	if visible:
		render()
	else:
		_dirty = true


func mark_dirty() -> void:
	_dirty = true
	if visible:
		render()


func select_tab(tab_id: String) -> void:
	current_tab = tab_id
	_refresh_tab_buttons()
	render()


func _refresh_tab_buttons() -> void:
	for k in tab_buttons.keys():
		var b: Button = tab_buttons[k]
		b.set_pressed_no_signal(k == current_tab)
		b.add_theme_color_override("font_color", Noir.COLOR_ACCENT_PRIMARY if k == current_tab else Noir.COLOR_TEXT_SECONDARY)
		b.add_theme_color_override("font_pressed_color", Noir.COLOR_ACCENT_PRIMARY)


func _notification(what: int) -> void:
	if what == NOTIFICATION_VISIBILITY_CHANGED and visible and _dirty:
		render()


func render() -> void:
	_build()
	_dirty = false
	render_count += 1
	for c in body.get_children():
		body.remove_child(c)
		c.queue_free()
	for c in chips_row.get_children():
		chips_row.remove_child(c)
		c.queue_free()
	title_label.text = "Atividade · %s" % str(_ctx.get("agent_name", "agente"))
	if _state == null:
		_note("Sem dados de atividade.")
		return
	_render_chips()
	match current_tab:
		"arquivos":
			_render_files()
		"execucao":
			_render_execution()
		"tarefa":
			_render_task()
		"conversa":
			_render_conversation()
		_:
			_render_timeline()


## Every Label text currently drawn (tests and captures).
func get_rendered_text() -> String:
	var parts: PackedStringArray = PackedStringArray()
	_collect_text(self, parts)
	return "\n".join(parts)


func _collect_text(n: Node, parts: PackedStringArray) -> void:
	if n.is_queued_for_deletion():
		return
	if n is Label:
		parts.append((n as Label).text)
	elif n is Button:
		parts.append((n as Button).text)
	for c in n.get_children():
		_collect_text(c, parts)


# ---------------------------------------------------------------------------
# Sections
# ---------------------------------------------------------------------------

func _render_chips() -> void:
	var st: String = str(_ctx.get("display_state", "idle"))
	_chip(chips_row, "● %s" % ActivityState.state_label(st), ActivityState.state_color(st))
	if not _state.activity_available:
		_chip(chips_row, "indisponível", Noir.STATUS_NEUTRAL)
		return
	if _state.summary_loaded:
		var rel := ActivityState._s(_state.summary, "stateReliability", "unknown")
		_reliability_chip(chips_row, rel)
	if _state.is_stale():
		_chip(chips_row, "desatualizado", Noir.STATUS_WARNING)


func _render_timeline() -> void:
	if not _state.activity_available:
		_unavailable_backend()
		return
	var task: Dictionary = _state.current_task()
	_kv("Tarefa atual", ActivityState._s(task, "title", "—") if not task.is_empty() else "Nenhuma tarefa atribuída")
	var tool: Dictionary = _state.active_tool()
	if not tool.is_empty():
		_kv("Ferramenta ativa", "%s · desde %s" % [ActivityState._s(tool, "name"), ActivityState.clock(ActivityState._i(tool, "startedAt"))])
	if _state.summary_loaded:
		_kv("Etapas concluídas", str(ActivityState._i(_state.summary, "completedSteps")))
	var approvals := _all_approvals()
	if not approvals.is_empty():
		_kv("Aprovações pendentes", str(approvals.size()), Noir.STATUS_WARNING)
	if _state.is_stale():
		var last: Dictionary = ActivityState._d(_state.summary, "lastEvent")
		_note("Sem eventos novos desde %s: o estado pode estar desatualizado." % ActivityState.clock(ActivityState._i(last, "timestamp")), Noir.STATUS_WARNING)

	_section("Linha do tempo")
	var evs: Array = _state.events
	if evs.is_empty():
		_note("Nenhum evento registrado ainda." if _state.summary_loaded or _state.latest_sequence > 0 else "Carregando atividade…")
	else:
		var shown := 0
		for i in range(evs.size() - 1, -1, -1):
			_event_row(evs[i])
			shown += 1
			if shown >= TIMELINE_MAX:
				break
		if _state.oldest_sequence > 1:
			var older := Button.new()
			older.text = "Carregar anteriores"
			older.add_theme_font_size_override("font_size", 12)
			Noir.apply_button_variant(older, "ghost")
			older.pressed.connect(func() -> void: load_older_requested.emit())
			body.add_child(older)
	_limitations_block()


func _render_files() -> void:
	if not _state.activity_available:
		_unavailable_backend()
		return
	var s: Dictionary = _state.summary
	var cwd := ActivityState._s(s, "cwd")
	var src := ActivityState._s(s, "cwdSource")
	var src_text: String = {"event": "informada por evento", "session": "da sessão", "task": "da tarefa"}.get(src, "")
	if cwd != "":
		_kv("Pasta de trabalho", cwd)
		if src_text != "":
			_note("Origem: %s" % src_text)
	else:
		_kv("Pasta de trabalho", UNAVAILABLE_TEXT if not _state.provider_limitations().is_empty() else "Não informada", Noir.STATUS_NEUTRAL)
	_section("Arquivos tocados")
	var files: Array = ActivityState._a(s, "files")
	if files.is_empty():
		if not _state.provider_limitations().is_empty():
			_note(UNAVAILABLE_TEXT, Noir.STATUS_NEUTRAL)
		else:
			_note("Nenhum arquivo registrado ainda.")
	for raw in files:
		if raw is Dictionary:
			var f: Dictionary = raw
			var op := ActivityState._s(f, "op", "unknown")
			var op_text: String = {"read": "Lido", "write": "Escrito", "delete": "Apagado"}.get(op, "Tocado")
			var op_col: Color = {"read": Noir.STATUS_INFO, "write": Noir.COLOR_ACCENT_PRIMARY, "delete": Noir.STATUS_ERROR}.get(op, Noir.STATUS_NEUTRAL)
			var row := _row_box()
			var top := HBoxContainer.new()
			top.add_theme_constant_override("separation", 6)
			row.add_child(top)
			_small(top, ActivityState.clock(ActivityState._i(f, "lastAt")), Noir.COLOR_TEXT_MUTED)
			_chip(top, op_text, op_col)
			if ActivityState._s(f, "reliability") != "confirmed":
				_reliability_chip(top, ActivityState._s(f, "reliability", "unknown"))
			_wrap(row, ActivityState._s(f, "path"), Noir.COLOR_TEXT_PRIMARY, 12)
	_limitations_block()


func _render_execution() -> void:
	if not _state.activity_available:
		_unavailable_backend()
		return
	var ex: Dictionary = _state.current_execution()
	_section("Execução")
	if ex.is_empty():
		_note("Nenhuma execução em andamento.")
	else:
		var status := ActivityState._s(ex, "status", "unknown")
		var status_text: String = {"running": "Em execução", "waiting_approval": "Aguardando aprovação", "completed": "Concluída", "failed": "Falhou", "cancelled": "Cancelada"}.get(status, "Estado desconhecido")
		var col: Color = {"running": Noir.STATUS_INFO, "waiting_approval": Noir.STATUS_WARNING, "completed": Noir.STATUS_SUCCESS, "failed": Noir.STATUS_ERROR}.get(status, Noir.STATUS_NEUTRAL)
		_kv("Estado", status_text, col)
		var started := ActivityState._i(ex, "startedAt")
		var ended := ActivityState._i(ex, "endedAt")
		if started > 0:
			_kv("Início", ActivityState.clock(started))
			var end_ms := ended if ended > 0 else int(Time.get_unix_time_from_system() * 1000.0)
			_kv("Duração", ActivityState.duration_text(end_ms - started))
	var tool: Dictionary = _state.active_tool()
	_section("Ferramenta / comando atual")
	if tool.is_empty():
		_note("Nenhuma ferramenta em uso agora.")
	else:
		_kv("Ferramenta", ActivityState._s(tool, "name"), Noir.STATUS_INFO)
		var since := ActivityState._i(tool, "startedAt")
		if since > 0:
			_kv("Rodando há", ActivityState.duration_text(int(Time.get_unix_time_from_system() * 1000.0) - since))
		if ActivityState._s(tool, "preview") != "":
			_wrap(body, ActivityState._s(tool, "preview"), Noir.COLOR_TEXT_SECONDARY, 12)
	_section("Últimas ferramentas")
	var tools_shown := 0
	for i in range(_state.events.size() - 1, -1, -1):
		var ev: Dictionary = _state.events[i]
		var kind := ActivityState._s(ev, "kind")
		if kind != "tool_completed" and kind != "tool_failed":
			continue
		var parts: PackedStringArray = PackedStringArray()
		parts.append(ActivityState._s(ev, "toolName", "ferramenta"))
		parts.append("falhou" if kind == "tool_failed" else "ok")
		if ev.get("durationMs") != null:
			parts.append(ActivityState.duration_text(ActivityState._i(ev, "durationMs")))
		if ev.get("exitCode") != null:
			parts.append("código %d" % ActivityState._i(ev, "exitCode"))
		_line_row(ActivityState.clock(ActivityState._i(ev, "timestamp")), " · ".join(parts), Noir.STATUS_ERROR if kind == "tool_failed" else Noir.COLOR_TEXT_PRIMARY, ActivityState._s(ev, "reliability"))
		tools_shown += 1
		if tools_shown >= 8:
			break
	if tools_shown == 0:
		_note("Nenhuma ferramenta concluída registrada.")
	_section("Aprovações pendentes")
	var approvals := _all_approvals()
	if approvals.is_empty():
		_note("Nenhuma aprovação pendente.")
	for ap in approvals:
		_line_row(ActivityState.clock(int(ap.get("at", 0))), "%s — %s" % [str(ap.get("tool", "ferramenta")), str(ap.get("summary", ""))], Noir.STATUS_WARNING, "")
	_section("Erros")
	var errs := 0
	for i in range(_state.events.size() - 1, -1, -1):
		var ev2: Dictionary = _state.events[i]
		if ActivityState._s(ev2, "kind") in ["error", "run_failed", "task_failed", "tool_failed"]:
			_line_row(ActivityState.clock(ActivityState._i(ev2, "timestamp")), ActivityState._s(ev2, "summary", "erro"), Noir.STATUS_ERROR, ActivityState._s(ev2, "reliability"))
			errs += 1
			if errs >= 5:
				break
	if errs == 0:
		_note("Nenhum erro registrado.")


func _render_task() -> void:
	if not _state.activity_available:
		_unavailable_backend()
		return
	var t: Dictionary = _state.current_task()
	if t.is_empty():
		_note("Sem tarefa atribuída no momento.")
		var work_hint := str(_ctx.get("presence_task", ""))
		if work_hint != "":
			_section("Presença no escritório")
			var row := HBoxContainer.new()
			row.add_theme_constant_override("separation", 6)
			body.add_child(row)
			_small(row, work_hint, Noir.COLOR_TEXT_PRIMARY)
			_reliability_chip(row, "inferred")
		return
	_wrap(body, ActivityState._s(t, "title", "Tarefa"), Noir.COLOR_ACCENT_PRIMARY, 15)
	_kv("Estado", ActivityState._s(t, "status", "—"))
	if ActivityState._s(t, "assigneeProfileId") != "":
		_kv("Responsável", ActivityState._s(t, "assigneeProfileId"))
	if ActivityState._i(t, "startedAt") > 0:
		_kv("Iniciada", ActivityState.clock(ActivityState._i(t, "startedAt")))
	if ActivityState._s(t, "description") != "":
		_section("Objetivo e instruções")
		_wrap(body, ActivityState._s(t, "description"), Noir.COLOR_TEXT_PRIMARY, 12)
	if ActivityState._s(t, "expectedOutput") != "":
		_section("Resultado esperado")
		_wrap(body, ActivityState._s(t, "expectedOutput"), Noir.COLOR_TEXT_PRIMARY, 12)
	var deps: Array = ActivityState._a(t, "dependencies")
	_section("Dependências")
	var dep_names: PackedStringArray = PackedStringArray()
	for d0 in deps:
		dep_names.append(str(d0))
	_note(", ".join(dep_names) if not dep_names.is_empty() else "Nenhuma.")
	var dels: Array = ActivityState._a(t, "deliverables")
	_section("Entregáveis")
	if dels.is_empty():
		_note("Nenhum entregável registrado.")
	for d in dels:
		_wrap(body, "• %s" % str(d), Noir.COLOR_TEXT_PRIMARY, 12)


func _render_conversation() -> void:
	var sid := str(_ctx.get("session_id", ""))
	if sid == "":
		_note("Ainda não há conversa aberta com %s." % str(_ctx.get("agent_name", "este agente")))
	else:
		_kv("Sessão", str(_ctx.get("session_title", "Sessão")))
		_kv("ID", sid)
		_kv("Mensagens", str(int(_ctx.get("message_count", 0))))
	var latest := ActivityState._s(_state.summary, "conversationSessionId")
	if latest != "" and latest != sid:
		var b := Button.new()
		b.text = "Abrir a conversa mais recente"
		b.add_theme_font_size_override("font_size", 12)
		Noir.apply_button_variant(b, "secondary")
		b.pressed.connect(func() -> void: open_session_requested.emit(latest))
		body.add_child(b)
	_note("Conversa e execução são independentes: uma tarefa pode rodar sem conversa, e uma conversa pode existir sem tarefa.")


# ---------------------------------------------------------------------------
# Building blocks
# ---------------------------------------------------------------------------

func _all_approvals() -> Array:
	var out: Array = []
	var seen := {}
	for raw in _state.pending_approvals():
		if raw is Dictionary:
			var a: Dictionary = raw
			seen[ActivityState._s(a, "approvalId")] = true
			out.append({"tool": ActivityState._s(a, "tool"), "summary": ActivityState._s(a, "summary"), "at": ActivityState._i(a, "requestedAt")})
	for raw2 in _ctx.get("approvals", []):
		if raw2 is Dictionary and not seen.has(ActivityState._s(raw2, "id")):
			out.append({"tool": ActivityState._s(raw2, "resource", "ferramenta"), "summary": ActivityState._s(raw2, "preview"), "at": 0})
	return out


func _unavailable_backend() -> void:
	_note("Atividade indisponível: o backend não respondeu ao /v1/activity. Nada é exibido sem eventos reais.", Noir.STATUS_NEUTRAL)


func _limitations_block() -> void:
	var lims: Array = _state.provider_limitations()
	if lims.is_empty():
		return
	_section("Limitações do provedor")
	for l in lims:
		_wrap(body, "• %s" % str(l), Noir.COLOR_TEXT_MUTED, 11)


func _event_row(ev: Dictionary) -> void:
	var kind := ActivityState._s(ev, "kind")
	var status := ActivityState._s(ev, "status")
	var col := Noir.COLOR_TEXT_PRIMARY
	if status == "failed" or kind in ["error", "run_failed", "task_failed", "tool_failed"]:
		col = Noir.STATUS_ERROR
	elif kind == "approval_requested":
		col = Noir.STATUS_WARNING
	elif kind in ["task_completed", "run_completed"]:
		col = Noir.STATUS_SUCCESS
	elif kind in ["tool_started", "run_started", "task_received"]:
		col = Noir.STATUS_INFO
	var text := ActivityState._s(ev, "summary")
	if text == "":
		text = kind.replace("_", " ")
	_line_row(ActivityState.clock(ActivityState._i(ev, "timestamp")), text, col, ActivityState._s(ev, "reliability"))


func _line_row(time_text: String, text: String, col: Color, reliability: String) -> void:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	body.add_child(row)
	var t := Label.new()
	t.text = time_text
	t.custom_minimum_size = Vector2(62, 0)
	t.add_theme_font_size_override("font_size", 11)
	t.add_theme_color_override("font_color", Noir.COLOR_TEXT_MUTED)
	row.add_child(t)
	var col_box := VBoxContainer.new()
	col_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	col_box.add_theme_constant_override("separation", 2)
	row.add_child(col_box)
	_wrap(col_box, text, col, 12)
	if reliability != "" and reliability != "confirmed":
		var chips := HBoxContainer.new()
		col_box.add_child(chips)
		_reliability_chip(chips, reliability)


func _reliability_chip(parent: Control, rel: String) -> void:
	match rel:
		"confirmed":
			_chip(parent, "confirmado", Noir.STATUS_SUCCESS)
		"inferred":
			_chip(parent, "inferido", Noir.STATUS_WARNING)
		_:
			_chip(parent, "não confirmado", Noir.STATUS_NEUTRAL)


func _chip(parent: Control, text: String, col: Color) -> void:
	var p := PanelContainer.new()
	var st := StyleBoxFlat.new()
	st.bg_color = Color(col, 0.12)
	st.border_color = Color(col, 0.45)
	st.set_border_width_all(1)
	st.set_corner_radius_all(8)
	st.content_margin_left = 7
	st.content_margin_right = 7
	st.content_margin_top = 1
	st.content_margin_bottom = 1
	p.add_theme_stylebox_override("panel", st)
	p.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", 10)
	l.add_theme_color_override("font_color", col)
	p.add_child(l)
	parent.add_child(p)


func _section(text: String) -> void:
	var l := Label.new()
	l.text = text.to_upper()
	l.add_theme_font_size_override("font_size", 10)
	l.add_theme_color_override("font_color", Noir.COLOR_ACCENT_MUTED)
	body.add_child(l)


func _kv(key: String, value: String, value_col: Color = Noir.COLOR_TEXT_PRIMARY) -> void:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	body.add_child(row)
	var k := Label.new()
	k.text = key
	k.custom_minimum_size = Vector2(118, 0)
	k.add_theme_font_size_override("font_size", 12)
	k.add_theme_color_override("font_color", Noir.COLOR_TEXT_SECONDARY)
	row.add_child(k)
	var v := Label.new()
	v.text = value
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	v.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_theme_font_size_override("font_size", 12)
	v.add_theme_color_override("font_color", value_col)
	row.add_child(v)


func _note(text: String, col: Color = Noir.COLOR_TEXT_MUTED) -> void:
	_wrap(body, text, col, 12)


func _row_box() -> VBoxContainer:
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 2)
	body.add_child(v)
	return v


func _small(parent: Control, text: String, col: Color) -> void:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", 11)
	l.add_theme_color_override("font_color", col)
	parent.add_child(l)


func _wrap(parent: Control, text: String, col: Color, size: int) -> void:
	var l := Label.new()
	l.text = text
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", col)
	parent.add_child(l)
