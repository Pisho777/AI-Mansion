class_name WorkstationPanel
extends Control

## Station panel (WS-UI-01), Mansion Noir. Opens on [F]/[E] at a Monitor Crell.
##   header: agent, station, connection, task state
##   main view: the station's real image, labelled with what it is (AO VIVO only for a
##              live window capture that keeps arriving; otherwise "Último screenshot" with
##              its age; never an old image presented as current)
##   controls: Observar, Assumir controle, Devolver controle, Encerrar (only what the
##             runtime really supports is enabled; limitations are written out)
##   info: session, task, working folder, last activity, capture source
## Closing the panel ends live capture and gives control back.

signal panel_visibility_changed(is_open: bool)

const Noir := preload("res://scripts/ui/mansion_noir_theme.gd")

const STATUS_TEXT := {
	"free": "Livre",
	"idle": "Ociosa",
	"working": "Trabalhando",
	"waiting_input": "Aguardando resposta",
	"waiting_approval": "Aguardando aprovação",
	"error": "Erro",
	"disconnected": "Desconectada",
	"maintenance": "Em manutenção",
}
const STATUS_COLOR := {
	"free": Noir.STATUS_NEUTRAL,
	"idle": Noir.STATUS_NEUTRAL,
	"working": Noir.STATUS_SUCCESS,
	"waiting_input": Noir.STATUS_INFO,
	"waiting_approval": Noir.STATUS_WARNING,
	"error": Noir.STATUS_ERROR,
	"disconnected": Noir.STATUS_ERROR,
	"maintenance": Noir.STATUS_WARNING,
}
const SOURCE_TEXT := {
	"mcp_screenshot": "screenshot do próprio agente (MCP)",
	"window_capture": "captura da janela do agente",
}

var director: Node = null
var workstation_id: String = ""

var _title: Label
var _subtitle: Label
var _status_chip: Label
var _conn_chip: Label
var _mode_banner: Label
var _view: TextureRect
var _view_badge: Label
var _empty_label: Label
var _cursor: Control
var _btn_observe: Button
var _btn_take: Button
var _btn_release: Button
var _btn_end: Button
var _message: Label
var _info: Label
var _limits: Label
var _tick: float = 0.0
var _cursor_ttl: float = 0.0


func _ready() -> void:
	name = "WorkstationPanel"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	visible = false
	_build_ui()


func open_for(p_director: Node, id: String) -> void:
	if director != p_director:
		_disconnect_director()
		director = p_director
		director.station_view_changed.connect(_on_view_changed)
		director.station_frame_changed.connect(_on_frame_changed)
		director.station_action.connect(_on_action)
		director.control_result.connect(_on_control_result)
	workstation_id = id
	_message.text = ""
	visible = true
	panel_visibility_changed.emit(true)
	_refresh()


func close_panel() -> void:
	if not visible:
		return
	if director != null and workstation_id != "":
		var view: Dictionary = director.get_view(workstation_id)
		if str(view.get("displayMode", "")) == "interactive" or str(view.get("controlMode", "agent")) != "agent" or director.get_interactive_id() == workstation_id:
			director.request_control(workstation_id, "end")
	visible = false
	panel_visibility_changed.emit(false)


func _disconnect_director() -> void:
	if director == null:
		return
	for pair in [["station_view_changed", _on_view_changed], ["station_frame_changed", _on_frame_changed], ["station_action", _on_action], ["control_result", _on_control_result]]:
		if director.is_connected(pair[0], pair[1]):
			director.disconnect(pair[0], pair[1])


func _input(event: InputEvent) -> void:
	if not visible:
		return
	if event is InputEventKey:
		var k := event as InputEventKey
		if k.pressed and not k.echo and k.keycode == KEY_ESCAPE:
			close_panel()
			get_viewport().set_input_as_handled()


func _process(delta: float) -> void:
	if not visible:
		return
	_tick -= delta
	if _tick <= 0.0:
		_tick = 1.0
		_refresh_badge()
	if _cursor_ttl > 0.0:
		_cursor_ttl -= delta
		_cursor.modulate.a = clampf(_cursor_ttl / 1.5, 0.0, 1.0)
		_cursor.visible = _cursor_ttl > 0.0


# ------------------------------------------------------------------ events

func _on_view_changed(id: String, _view_dict: Dictionary) -> void:
	if visible and id == workstation_id:
		_refresh()


func _on_frame_changed(id: String) -> void:
	if visible and id == workstation_id:
		_refresh_image()


func _on_action(id: String, e: Dictionary) -> void:
	if not visible or id != workstation_id or director == null:
		return
	var m: WorkstationMonitor = director.get_monitor(id)
	if m == null:
		return
	var uv: Vector2 = director.action_uv(e, m.frame_meta)
	var kind := str(e.get("kind", ""))
	var detail := ""
	match kind:
		"navigate":
			detail = "navegou para %s" % str(e.get("url", "outra página")) if e.get("url") != null else "navegou"
		"click", "double_click":
			detail = "clicou"
		"type":
			detail = "digitou %d caracteres" % int(e.get("textLength", 0))
		"key":
			detail = "usou o teclado"
		"scroll":
			detail = "rolou a página"
		"tab":
			detail = "trocou de aba"
		"screenshot":
			detail = "tirou um screenshot"
		_:
			detail = kind
	_message.text = "Agente: %s" % detail
	if uv.x >= 0.0 and _view.texture != null:
		var rect := _image_rect()
		_cursor.position = rect.position + Vector2(uv.x * rect.size.x, uv.y * rect.size.y) - _cursor.size * 0.5
		_cursor.visible = true
		_cursor_ttl = 2.5


func _on_control_result(id: String, _ok: bool, message: String) -> void:
	if visible and id == workstation_id and message != "":
		_message.text = message


# ------------------------------------------------------------------ rendering

func _refresh() -> void:
	if director == null:
		return
	var view: Dictionary = director.get_view(workstation_id)
	var m: WorkstationMonitor = director.get_monitor(workstation_id)
	var label := str(view.get("label", m.display_label if m != null else workstation_id))
	var agent_name: Variant = view.get("agentName")
	_title.text = str(agent_name) if agent_name != null and str(agent_name) != "" else "Estação sem agente"
	var dept: Variant = view.get("departmentName")
	_subtitle.text = label + ("  ·  " + str(dept) if dept != null and str(dept) != "" else "")
	var status := str(view.get("status", "free"))
	_status_chip.text = STATUS_TEXT.get(status, status)
	_status_chip.add_theme_color_override("font_color", STATUS_COLOR.get(status, Noir.STATUS_NEUTRAL))
	var connected: bool = director.backend != null and bool(director.backend.get("is_backend_connected"))
	_conn_chip.text = "Conectado" if connected and status != "disconnected" else "Sem conexão"
	_conn_chip.add_theme_color_override("font_color", Noir.STATUS_SUCCESS if connected and status != "disconnected" else Noir.STATUS_ERROR)

	var who := str(agent_name) if agent_name != null else "agente"
	var control := str(view.get("controlMode", "agent"))
	match control:
		"master":
			_mode_banner.text = "CONTROLE DO MASTER — %s" % who
			_mode_banner.add_theme_color_override("font_color", Noir.COLOR_ACCENT_PRIMARY)
		"observing":
			_mode_banner.text = "OBSERVANDO — %s" % who
			_mode_banner.add_theme_color_override("font_color", Noir.STATUS_INFO)
		_:
			_mode_banner.text = "AGENTE EM EXECUÇÃO" if status == "working" else "AGENTE NO CONTROLE"
			_mode_banner.add_theme_color_override("font_color", Noir.COLOR_TEXT_SECONDARY)

	var caps: Dictionary = view.get("capabilities", {}) if view.get("capabilities") is Dictionary else {}
	var has_agent := view.get("agentId") != null and str(view.get("agentId")) != ""
	_btn_observe.disabled = not has_agent or not connected or control == "observing"
	_btn_take.disabled = not bool(caps.get("takeControl", false)) or control == "master" or not connected
	_btn_release.disabled = control != "master"
	_btn_end.disabled = control == "agent" and str(view.get("displayMode", "")) != "interactive"
	_btn_take.tooltip_text = "" if not _btn_take.disabled else _first_limit(caps)

	var lines: PackedStringArray = []
	lines.append("Sessão: %s" % _or_dash(view.get("sessionId")))
	var task_title: Variant = view.get("taskTitle")
	lines.append("Tarefa: %s" % (_or_dash(task_title) if task_title != null else _or_dash(view.get("taskId"))))
	lines.append("Pasta: %s" % _or_dash(view.get("workingDirectory")))
	lines.append("Última atividade: %s" % _ago(view.get("lastActivityAt")))
	var cap_status := str(view.get("captureStatus", "idle"))
	var reason: Variant = view.get("captureReason")
	lines.append("Captura: %s%s" % [_capture_text(cap_status), ("  —  " + str(reason)) if reason != null and str(reason) != "" else ""])
	_info.text = "\n".join(lines)
	var limits: Array = caps.get("limitations", []) if caps.get("limitations") is Array else []
	_limits.text = "\n".join(PackedStringArray(limits))
	_refresh_image()


func _refresh_image() -> void:
	var m: WorkstationMonitor = director.get_monitor(workstation_id) if director != null else null
	var tex: Texture2D = m.get_frame_texture() if m != null and m.has_frame() else null
	_view.texture = tex
	_empty_label.visible = tex == null
	if tex == null:
		_cursor.visible = false
	_refresh_badge()


func _refresh_badge() -> void:
	var m: WorkstationMonitor = director.get_monitor(workstation_id) if director != null else null
	if m == null or not m.has_frame() or _view.texture == null:
		_view_badge.text = ""
		_view_badge.visible = false
		return
	_view_badge.visible = true
	var source := str(m.frame_meta.get("source", ""))
	var received := int(m.frame_meta.get("receivedAt", 0))
	var now := int(Time.get_unix_time_from_system() * 1000.0)
	if source == "window_capture" and m.frame_is_live and now - received <= WorkstationDirector.LIVE_STALE_MS:
		_view_badge.text = "●  AO VIVO"
		_view_badge.add_theme_color_override("font_color", Noir.COLOR_ACCENT_PRIMARY)
	else:
		_view_badge.text = "ÚLTIMO SCREENSHOT · %s" % _ago(m.frame_meta.get("capturedAt"))
		_view_badge.add_theme_color_override("font_color", Noir.STATUS_WARNING)


func _image_rect() -> Rect2:
	# Rect of the drawn image inside the stage (the view fills the stage, aspect kept).
	var tex := _view.texture
	if tex == null or tex.get_width() == 0 or tex.get_height() == 0:
		return Rect2(Vector2.ZERO, _view.size)
	var k := minf(_view.size.x / tex.get_width(), _view.size.y / tex.get_height())
	var sz := Vector2(tex.get_width(), tex.get_height()) * k
	return Rect2((_view.size - sz) * 0.5, sz)


static func _capture_text(s: String) -> String:
	match s:
		"live":
			return "ao vivo (janela do agente)"
		"screenshots":
			return "screenshots do agente"
		"unavailable":
			return "indisponível"
		"stopped":
			return "parada"
		_:
			return "inativa"


static func _first_limit(caps: Dictionary) -> String:
	var limits: Variant = caps.get("limitations", [])
	if limits is Array and not (limits as Array).is_empty():
		return str((limits as Array)[0])
	return ""


static func _or_dash(v: Variant) -> String:
	return "—" if v == null or str(v).strip_edges() == "" else str(v)


static func _ago(ts: Variant) -> String:
	if ts == null:
		return "—"
	var ms := int(ts)
	if ms <= 0:
		return "—"
	var secs := int((Time.get_unix_time_from_system() * 1000.0 - ms) / 1000.0)
	if secs < 5:
		return "agora"
	if secs < 60:
		return "há %d s" % secs
	if secs < 3600:
		return "há %d min" % int(secs / 60.0)
	return "há %d h" % int(secs / 3600.0)


# ------------------------------------------------------------------ layout

func _build_ui() -> void:
	var dim := ColorRect.new()
	dim.color = Color(0, 0, 0, 0.45)
	dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	dim.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(dim)

	var card := PanelContainer.new()
	card.add_theme_stylebox_override("panel", Noir.make_panel_style(Noir.SURFACE_OVERLAY_BG, 12, Noir.COLOR_BORDER_STRONG))
	card.set_anchors_preset(Control.PRESET_CENTER)
	card.custom_minimum_size = Vector2(920, 600)
	card.offset_left = -460
	card.offset_right = 460
	card.offset_top = -300
	card.offset_bottom = 300
	add_child(card)

	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 10)
	card.add_child(col)

	var header := HBoxContainer.new()
	header.add_theme_constant_override("separation", 12)
	col.add_child(header)
	var titles := VBoxContainer.new()
	titles.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header.add_child(titles)
	_title = _label(20, Noir.COLOR_TEXT_PRIMARY)
	titles.add_child(_title)
	_subtitle = _label(13, Noir.COLOR_TEXT_SECONDARY)
	titles.add_child(_subtitle)
	_status_chip = _chip()
	header.add_child(_status_chip)
	_conn_chip = _chip()
	header.add_child(_conn_chip)
	var close_btn := Button.new()
	close_btn.text = "✕"
	Noir.apply_button_variant(close_btn, "ghost")
	close_btn.pressed.connect(close_panel)
	header.add_child(close_btn)

	_mode_banner = _label(13, Noir.COLOR_TEXT_SECONDARY)
	col.add_child(_mode_banner)

	var frame_box := PanelContainer.new()
	frame_box.add_theme_stylebox_override("panel", Noir.make_panel_style(Noir.COLOR_CANVAS, 8, Noir.COLOR_BORDER_SUBTLE))
	frame_box.size_flags_vertical = Control.SIZE_EXPAND_FILL
	col.add_child(frame_box)
	var stage := Control.new()
	stage.clip_contents = true
	stage.custom_minimum_size = Vector2(0, 360)
	frame_box.add_child(stage)
	_view = TextureRect.new()
	_view.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_view.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_view.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	stage.add_child(_view)
	_empty_label = _label(14, Noir.COLOR_TEXT_MUTED)
	_empty_label.text = "Sem imagem do agente. O monitor mostra o papel de parede.\nUse \"Observar\" para acompanhar a janela do agente, se ele tiver uma aberta."
	_empty_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_empty_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_empty_label.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	stage.add_child(_empty_label)
	_view_badge = _chip()
	_view_badge.position = Vector2(10, 10)
	stage.add_child(_view_badge)
	_cursor = Panel.new()
	_cursor.size = Vector2(16, 16)
	var cursor_style := StyleBoxFlat.new()
	cursor_style.bg_color = Color(Noir.COLOR_ACCENT_PRIMARY, 0.35)
	cursor_style.border_color = Noir.COLOR_ACCENT_PRIMARY
	cursor_style.set_border_width_all(2)
	cursor_style.set_corner_radius_all(8)
	_cursor.add_theme_stylebox_override("panel", cursor_style)
	_cursor.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_cursor.visible = false
	stage.add_child(_cursor)

	var controls := HBoxContainer.new()
	controls.add_theme_constant_override("separation", 8)
	col.add_child(controls)
	_btn_observe = _button("Observar", "secondary", func() -> void: _send("observe"))
	controls.add_child(_btn_observe)
	_btn_take = _button("Assumir controle", "primary", func() -> void: _send("take"))
	controls.add_child(_btn_take)
	_btn_release = _button("Devolver controle", "secondary", func() -> void: _send("release"))
	controls.add_child(_btn_release)
	_btn_end = _button("Encerrar", "danger", func() -> void: _send("end"))
	controls.add_child(_btn_end)
	_message = _label(13, Noir.COLOR_TEXT_SECONDARY)
	_message.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_message.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	controls.add_child(_message)

	var bottom := HBoxContainer.new()
	bottom.add_theme_constant_override("separation", 16)
	col.add_child(bottom)
	_info = _label(12, Noir.COLOR_TEXT_SECONDARY)
	_info.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_info.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	bottom.add_child(_info)
	_limits = _label(12, Noir.COLOR_TEXT_MUTED)
	_limits.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_limits.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	bottom.add_child(_limits)


func _send(action: String) -> void:
	if director == null or workstation_id == "":
		return
	_message.text = {
		"observe": "Abrindo a janela do agente…",
		"take": "Pedindo o controle…",
		"release": "Devolvendo o controle…",
		"end": "Encerrando…",
	}.get(action, "")
	director.request_control(workstation_id, action)


func _label(font_size: int, color: Color) -> Label:
	var l := Label.new()
	l.add_theme_font_size_override("font_size", font_size)
	l.add_theme_color_override("font_color", color)
	return l


func _chip() -> Label:
	var l := _label(12, Noir.COLOR_TEXT_SECONDARY)
	var sb := Noir.make_panel_style(Noir.SURFACE_CARD_BG, 10, Noir.COLOR_BORDER_SUBTLE)
	sb.content_margin_top = 3
	sb.content_margin_bottom = 3
	sb.content_margin_left = 9
	sb.content_margin_right = 9
	l.add_theme_stylebox_override("normal", sb)
	return l


func _button(text: String, variant: String, cb: Callable) -> Button:
	var b := Button.new()
	b.text = text
	Noir.apply_button_variant(b, variant)
	b.pressed.connect(cb)
	return b
