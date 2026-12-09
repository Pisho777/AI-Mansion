class_name ConversationPanel
extends PanelContainer

const BackendClientScript := preload("res://scripts/backend_client.gd")

## Real-time conversation, streaming, session history, cancellation, and approval panel
## connected to BackendClientScript. Keeps conversations strictly isolated per character/session
## and disables MasterPlayer keyboard input while typing.

signal input_focus_changed(active: bool)
signal panel_visibility_changed(is_open: bool)

var _client: BackendClientScript = null

var characters: Array = []
var sessions_by_character: Dictionary = {} # character_id -> Array[Dictionary]
var messages_by_session: Dictionary = {} # session_id -> Array[Dictionary]
var pending_approvals_by_id: Dictionary = {} # approval_id -> Dictionary

var current_character_id: String = "hermes"
var current_session_id: String = ""
var active_turn_session_id: String = ""
var active_assistant_message_id: String = ""
var active_error_text: String = ""

var portrait_rect: TextureRect
var avatar_badge: Label
var title_label: Label
var subtitle_label: Label
var character_selector: OptionButton
var backend_status_label: Label
var agent_status_label: Label
var operational_status_label: Label
var reconnect_btn: Button
var session_selector: OptionButton
var new_session_btn: Button
var orchestrate_toggle: CheckButton
var tool_activity_label: Label
var error_banner_label: Label
var messages_scroll: ScrollContainer
var messages_vbox: VBoxContainer
var approval_card: PanelContainer
var approval_title_label: Label
var approval_preview_label: Label
var approve_once_btn: Button
var approve_always_btn: Button
var deny_approval_btn: Button
var message_input: TextEdit
var send_btn: Button
var cancel_btn: Button
var close_btn: Button

var _current_approval_id: String = ""
var _building_done: bool = false

func _ready() -> void:
	name = "ConversationPanel"
	visible = false
	_build_ui()

func _build_ui() -> void:
	if _building_done:
		return
	_building_done = true

	anchor_left = 0.58
	anchor_top = 0.08
	anchor_right = 0.99
	anchor_bottom = 0.92
	offset_left = 0.0
	offset_top = 0.0
	offset_right = 0.0
	offset_bottom = 0.0

	var panel_style := StyleBoxFlat.new()
	panel_style.bg_color = Color(0.08, 0.07, 0.11, 0.95)
	panel_style.border_color = Color(0.74, 0.59, 0.30, 0.85)
	panel_style.set_border_width_all(2)
	panel_style.set_corner_radius_all(8)
	panel_style.set_content_margin_all(12)
	add_theme_stylebox_override("panel", panel_style)

	var root := VBoxContainer.new()
	root.add_theme_constant_override("separation", 8)
	add_child(root)

	# 1. Header with portrait, character selector & close
	var header := HBoxContainer.new()
	header.add_theme_constant_override("separation", 10)
	root.add_child(header)

	portrait_rect = TextureRect.new()
	portrait_rect.custom_minimum_size = Vector2(54, 54)
	portrait_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	portrait_rect.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	portrait_rect.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR
	header.add_child(portrait_rect)

	avatar_badge = Label.new()
	avatar_badge.custom_minimum_size = Vector2(54, 54)
	avatar_badge.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	avatar_badge.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	avatar_badge.add_theme_font_size_override("font_size", 20)
	avatar_badge.add_theme_color_override("font_color", Color(0.95, 0.85, 0.56))
	avatar_badge.visible = false
	header.add_child(avatar_badge)

	var header_info := VBoxContainer.new()
	header_info.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header.add_child(header_info)

	title_label = Label.new()
	title_label.text = "Hermes — Maid-Chefe & Orquestradora"
	title_label.add_theme_font_size_override("font_size", 16)
	title_label.add_theme_color_override("font_color", Color(0.98, 0.89, 0.65))
	header_info.add_child(title_label)

	subtitle_label = Label.new()
	subtitle_label.text = "Agente: hermes | Conectando ao backend..."
	subtitle_label.add_theme_font_size_override("font_size", 11)
	subtitle_label.add_theme_color_override("font_color", Color(0.75, 0.78, 0.85))
	header_info.add_child(subtitle_label)

	character_selector = OptionButton.new()
	character_selector.custom_minimum_size = Vector2(120, 28)
	character_selector.item_selected.connect(_on_character_selected)
	header.add_child(character_selector)

	close_btn = Button.new()
	close_btn.text = "Fechar"
	close_btn.pressed.connect(close_panel)
	header.add_child(close_btn)

	# 2. Honest connection + operational status bar
	var status_row := HBoxContainer.new()
	status_row.add_theme_constant_override("separation", 8)
	root.add_child(status_row)

	backend_status_label = Label.new()
	backend_status_label.text = "Backend: Offline"
	backend_status_label.add_theme_font_size_override("font_size", 11)
	status_row.add_child(backend_status_label)

	agent_status_label = Label.new()
	agent_status_label.text = "Agente: Desconectado"
	agent_status_label.add_theme_font_size_override("font_size", 11)
	status_row.add_child(agent_status_label)

	operational_status_label = Label.new()
	operational_status_label.text = "Estado: Desconectado"
	operational_status_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	operational_status_label.add_theme_font_size_override("font_size", 11)
	status_row.add_child(operational_status_label)

	reconnect_btn = Button.new()
	reconnect_btn.text = "Reconectar"
	reconnect_btn.pressed.connect(_on_reconnect_pressed)
	status_row.add_child(reconnect_btn)

	# 3. Session management + Supervisor Orchestrate toggle
	var session_row := HBoxContainer.new()
	session_row.add_theme_constant_override("separation", 6)
	root.add_child(session_row)

	session_selector = OptionButton.new()
	session_selector.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	session_selector.item_selected.connect(_on_session_selected)
	session_row.add_child(session_selector)

	new_session_btn = Button.new()
	new_session_btn.text = "+ Nova Sessão"
	new_session_btn.pressed.connect(start_new_session)
	session_row.add_child(new_session_btn)

	orchestrate_toggle = CheckButton.new()
	orchestrate_toggle.text = "Orquestrar"
	orchestrate_toggle.tooltip_text = "Quando ativo, Hermes planeja e delega tarefas no OrchestratorEngine."
	session_row.add_child(orchestrate_toggle)

	# 4. Live execution tool + error banners
	tool_activity_label = Label.new()
	tool_activity_label.visible = false
	tool_activity_label.add_theme_font_size_override("font_size", 11)
	tool_activity_label.add_theme_color_override("font_color", Color(0.55, 0.88, 1.0))
	root.add_child(tool_activity_label)

	error_banner_label = Label.new()
	error_banner_label.visible = false
	error_banner_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	error_banner_label.add_theme_font_size_override("font_size", 11)
	error_banner_label.add_theme_color_override("font_color", Color(1.0, 0.55, 0.55))
	root.add_child(error_banner_label)

	# 5. Message history scroll
	messages_scroll = ScrollContainer.new()
	messages_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	messages_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	root.add_child(messages_scroll)

	messages_vbox = VBoxContainer.new()
	messages_vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	messages_vbox.add_theme_constant_override("separation", 8)
	messages_scroll.add_child(messages_vbox)

	# 6. Human-in-the-loop Approval banner
	approval_card = PanelContainer.new()
	approval_card.visible = false
	var app_style := StyleBoxFlat.new()
	app_style.bg_color = Color(0.24, 0.17, 0.07, 0.96)
	app_style.border_color = Color(0.95, 0.72, 0.25, 1.0)
	app_style.set_border_width_all(2)
	app_style.set_corner_radius_all(6)
	app_style.set_content_margin_all(8)
	approval_card.add_theme_stylebox_override("panel", app_style)
	root.add_child(approval_card)

	var app_vbox := VBoxContainer.new()
	app_vbox.add_theme_constant_override("separation", 6)
	approval_card.add_child(app_vbox)

	approval_title_label = Label.new()
	approval_title_label.add_theme_font_size_override("font_size", 12)
	approval_title_label.add_theme_color_override("font_color", Color(1.0, 0.86, 0.35))
	app_vbox.add_child(approval_title_label)

	approval_preview_label = Label.new()
	approval_preview_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	approval_preview_label.add_theme_font_size_override("font_size", 11)
	app_vbox.add_child(approval_preview_label)

	var app_btns := HBoxContainer.new()
	app_btns.add_theme_constant_override("separation", 6)
	app_vbox.add_child(app_btns)

	approve_once_btn = Button.new()
	approve_once_btn.text = "Aprovar (1x)"
	approve_once_btn.pressed.connect(func() -> void: _submit_approval("approve"))
	app_btns.add_child(approve_once_btn)

	approve_always_btn = Button.new()
	approve_always_btn.text = "Sempre"
	approve_always_btn.pressed.connect(func() -> void: _submit_approval("approve_always"))
	app_btns.add_child(approve_always_btn)

	deny_approval_btn = Button.new()
	deny_approval_btn.text = "Negar"
	deny_approval_btn.pressed.connect(func() -> void: _submit_approval("reject"))
	app_btns.add_child(deny_approval_btn)

	# 7. Message composer + send / cancel controls
	var composer := HBoxContainer.new()
	composer.add_theme_constant_override("separation", 6)
	root.add_child(composer)

	message_input = TextEdit.new()
	message_input.custom_minimum_size = Vector2(0, 68)
	message_input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	message_input.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	message_input.placeholder_text = "Escreva sua mensagem para Hermes..."
	message_input.focus_entered.connect(func() -> void: input_focus_changed.emit(true))
	message_input.focus_exited.connect(func() -> void: input_focus_changed.emit(false))
	message_input.gui_input.connect(_on_message_input_gui)
	composer.add_child(message_input)

	var btn_col := VBoxContainer.new()
	btn_col.add_theme_constant_override("separation", 6)
	composer.add_child(btn_col)

	send_btn = Button.new()
	send_btn.text = "Enviar"
	send_btn.custom_minimum_size = Vector2(88, 32)
	send_btn.pressed.connect(_on_send_pressed)
	btn_col.add_child(send_btn)

	cancel_btn = Button.new()
	cancel_btn.text = "Cancelar"
	cancel_btn.custom_minimum_size = Vector2(88, 30)
	cancel_btn.disabled = true
	cancel_btn.pressed.connect(cancel_active_turn)
	btn_col.add_child(cancel_btn)

func bind_backend_client(client: BackendClientScript) -> void:
	_client = client
	client.backend_connection_changed.connect(_on_backend_connection_changed)
	client.snapshot_received.connect(_on_snapshot_received)
	client.character_state_updated.connect(_on_character_updated)
	client.sessions_loaded.connect(_on_sessions_loaded)
	client.session_created.connect(_on_session_created)
	client.messages_loaded.connect(_on_messages_loaded)
	client.message_send_accepted.connect(_on_message_send_accepted)
	client.turn_cancel_finished.connect(_on_turn_cancel_finished)
	client.event_received.connect(_on_event_received)
	client.approval_requested.connect(_on_approval_requested)
	client.approval_resolved.connect(_on_approval_resolved)
	client.request_error.connect(_on_request_error)

	_refresh_status_header()
	if not client.last_snapshot.is_empty():
		_on_snapshot_received(client.last_snapshot)

func open_for_character(character_id: String = "hermes") -> void:
	if character_id != "":
		current_character_id = character_id
	visible = true
	panel_visibility_changed.emit(true)
	_select_character_in_dropdown(current_character_id)
	_refresh_status_header()
	if _client != null and _client.is_backend_connected:
		_client.fetch_sessions(current_character_id)
	_render_session_selector()
	_render_messages()
	message_input.grab_focus()

func close_panel() -> void:
	if message_input != null and message_input.has_focus():
		message_input.release_focus()
	input_focus_changed.emit(false)
	visible = false
	panel_visibility_changed.emit(false)

func start_new_session() -> void:
	if _client == null:
		_show_error("Backend local indisponível.")
		return
	active_error_text = ""
	_hide_error()
	_client.create_session(current_character_id)

func send_prompt(text: String) -> void:
	var trimmed := text.strip_edges()
	if trimmed == "":
		return
	if _client == null or not _client.is_backend_connected:
		_show_error("Sem conexão com o backend da AI MANSION.")
		return
	if current_session_id == "":
		_client.create_session(current_character_id)
		_show_error("Criando sessão... envie novamente em um instante.")
		return

	_hide_error()
	var use_orch := orchestrate_toggle.button_pressed
	_client.send_message(current_session_id, trimmed, current_character_id, use_orch)

func cancel_active_turn() -> void:
	if _client == null or current_session_id == "":
		return
	_client.cancel_turn(current_session_id)

func _on_message_input_gui(event: InputEvent) -> void:
	if event is InputEventKey:
		var key := event as InputEventKey
		if key.pressed and not key.echo and (key.keycode == KEY_ENTER or key.keycode == KEY_KP_ENTER):
			if not key.shift_pressed:
				get_viewport().set_input_as_handled()
				_on_send_pressed()

func _on_send_pressed() -> void:
	var text := message_input.text
	if text.strip_edges() == "":
		return
	message_input.text = ""
	send_prompt(text)

func _on_reconnect_pressed() -> void:
	if _client == null:
		return
	_hide_error()
	if not _client.is_backend_connected:
		_client.retry_now()
	else:
		_client.reconnect_character(current_character_id)

func _on_character_selected(idx: int) -> void:
	if idx < 0 or idx >= characters.size():
		return
	var ch: Dictionary = characters[idx]
	current_character_id = BackendClientScript.safe_str(ch, "id", "hermes")
	current_session_id = ""
	_render_session_selector()
	_render_messages()
	_refresh_status_header()
	if _client != null and _client.is_backend_connected:
		_client.fetch_sessions(current_character_id)

func _on_session_selected(idx: int) -> void:
	var list: Array = sessions_by_character.get(current_character_id, [])
	if idx < 0 or idx >= list.size():
		return
	var sess: Dictionary = list[idx]
	current_session_id = BackendClientScript.safe_str(sess, "id")
	_render_messages()
	if _client != null and current_session_id != "":
		_client.fetch_session_messages(current_session_id)

func _on_backend_connection_changed(connected: bool, reason: String) -> void:
	if not connected:
		_show_error("Conexão com o backend perdida (%s). Reconectando..." % reason)
	else:
		_hide_error()
		if _client != null:
			_client.fetch_sessions(current_character_id)
	_refresh_status_header()

func _on_snapshot_received(snapshot: Dictionary) -> void:
	var chars := BackendClientScript.safe_array(snapshot, "characters")
	if not chars.is_empty():
		characters = chars
		_rebuild_character_selector()

	for raw_sess in BackendClientScript.safe_array(snapshot, "sessions"):
		if raw_sess is Dictionary:
			_upsert_session(raw_sess)

	var approvals := BackendClientScript.safe_array(snapshot, "pendingApprovals")
	pending_approvals_by_id.clear()
	for ap in approvals:
		if ap is Dictionary:
			pending_approvals_by_id[BackendClientScript.safe_str(ap, "id")] = ap
	_refresh_approval_card()
	_ensure_active_session_for_character()
	_refresh_status_header()

func _on_character_updated(ch: Dictionary) -> void:
	var cid := BackendClientScript.safe_str(ch, "id")
	var found := false
	for i in range(characters.size()):
		if BackendClientScript.safe_str(characters[i], "id") == cid:
			characters[i] = ch
			found = true
			break
	if not found:
		characters.append(ch)
		_rebuild_character_selector()
	if cid == current_character_id:
		_refresh_status_header()

func _on_sessions_loaded(character_id: String, sessions: Array) -> void:
	var target := character_id if character_id != "" else current_character_id
	sessions_by_character[target] = sessions.duplicate(true)
	if target == current_character_id:
		_ensure_active_session_for_character()

func _on_session_created(sess: Dictionary) -> void:
	_upsert_session(sess)
	var cid := BackendClientScript.safe_str(sess, "characterId")
	if cid == current_character_id:
		current_session_id = BackendClientScript.safe_str(sess, "id")
		messages_by_session[current_session_id] = []
		_render_session_selector()
		_render_messages()

func _on_messages_loaded(session_id: String, messages: Array) -> void:
	messages_by_session[session_id] = messages.duplicate(true)
	if session_id == current_session_id:
		_render_messages()

func _on_message_send_accepted(result: Dictionary) -> void:
	var sess_id := BackendClientScript.safe_str(result, "sessionId")
	var cid := BackendClientScript.safe_str(result, "characterId")
	if cid != current_character_id:
		return
	var user_msg := BackendClientScript.safe_dict(result, "userMessage")
	var asst_id := BackendClientScript.safe_str(result, "assistantMessageId")
	var orchestrated := BackendClientScript.safe_bool(result, "orchestrated", false)

	if not user_msg.is_empty():
		_upsert_message_in_session(sess_id, user_msg)
	if asst_id != "" and not orchestrated:
		active_turn_session_id = sess_id
		active_assistant_message_id = asst_id
		_upsert_message_in_session(sess_id, {
			"id": asst_id,
			"role": "assistant",
			"content": "",
			"status": "streaming",
			"timestamp": int(Time.get_unix_time_from_system() * 1000.0),
		})
	elif orchestrated:
		_client.fetch_session_messages(sess_id)
	if sess_id == current_session_id:
		_render_messages()
	_refresh_controls()

func _on_turn_cancel_finished(session_id: String, result: Dictionary) -> void:
	var status := BackendClientScript.safe_str(result, "status")
	if status == "cancelled" and session_id == active_turn_session_id:
		_update_message_status(session_id, active_assistant_message_id, "interrupted", "")
		active_turn_session_id = ""
		active_assistant_message_id = ""
		tool_activity_label.visible = false
		_render_messages()
		_refresh_controls()

func _on_event_received(env: Dictionary) -> void:
	var ev_type := BackendClientScript.safe_str(env, "event_type")
	var char_id := BackendClientScript.safe_str(env, "character_id")
	var sess_id := BackendClientScript.safe_str(env, "session_id")
	var msg_id := BackendClientScript.safe_str(env, "message_id")
	var payload := BackendClientScript.safe_dict(env, "payload")

	# Strictly enforce per-character & per-session isolation
	if char_id != "" and char_id != current_character_id:
		return

	if ev_type == "agent.connected" or ev_type == "agent.disconnected" or ev_type == "agent.status_changed":
		if ev_type == "agent.disconnected":
			tool_activity_label.visible = false
		_refresh_status_header()
	elif ev_type == "message.delta" and sess_id != "":
		var accumulated := BackendClientScript.safe_str(payload, "accumulatedText")
		var delta_text := BackendClientScript.safe_str(payload, "delta")
		var target_msg_id := msg_id if msg_id != "" else active_assistant_message_id
		_append_or_set_stream_text(sess_id, target_msg_id, accumulated, delta_text)
		if sess_id == current_session_id:
			_render_messages()
	elif ev_type == "message.completed" and sess_id != "":
		var final_content := BackendClientScript.safe_str(payload, "content")
		var target_id := msg_id if msg_id != "" else active_assistant_message_id
		_update_message_status(sess_id, target_id, "completed", "", final_content)
		if sess_id == active_turn_session_id:
			active_turn_session_id = ""
			active_assistant_message_id = ""
		tool_activity_label.visible = false
		if sess_id == current_session_id:
			_render_messages()
		_refresh_controls()
	elif ev_type == "tool.started":
		var tname := BackendClientScript.safe_str(payload, "toolName")
		tool_activity_label.text = "Executando ferramenta: %s..." % tname
		tool_activity_label.visible = tname != ""
	elif ev_type == "tool.completed" or ev_type == "tool.failed":
		tool_activity_label.visible = false
	elif ev_type == "run.completed":
		if sess_id == active_turn_session_id:
			_update_message_status(sess_id, active_assistant_message_id, "completed", "")
			active_turn_session_id = ""
			active_assistant_message_id = ""
		tool_activity_label.visible = false
		if sess_id == current_session_id:
			_render_messages()
		_refresh_controls()
	elif ev_type == "run.cancelled":
		if sess_id != "":
			_update_message_status(sess_id, msg_id if msg_id != "" else active_assistant_message_id, "interrupted", "")
		if sess_id == active_turn_session_id:
			active_turn_session_id = ""
			active_assistant_message_id = ""
		tool_activity_label.visible = false
		if sess_id == current_session_id:
			_render_messages()
		_refresh_controls()
	elif ev_type == "run.failed":
		var err_msg := BackendClientScript.safe_str(payload, "error", "Falha durante a execução.")
		if sess_id != "":
			_update_message_status(sess_id, msg_id if msg_id != "" else active_assistant_message_id, "error", err_msg)
		if sess_id == active_turn_session_id:
			active_turn_session_id = ""
			active_assistant_message_id = ""
		tool_activity_label.visible = false
		_show_error(err_msg)
		if sess_id == current_session_id:
			_render_messages()
		_refresh_controls()
	elif ev_type.begins_with("task.") and sess_id == current_session_id:
		var t_msg := BackendClientScript.safe_str(payload, "message")
		if t_msg != "":
			tool_activity_label.text = t_msg
			tool_activity_label.visible = true

func _on_approval_requested(ap: Dictionary) -> void:
	var aid := BackendClientScript.safe_str(ap, "id")
	if aid == "":
		return
	pending_approvals_by_id[aid] = ap
	_refresh_approval_card()
	if not visible:
		open_for_character(BackendClientScript.safe_str(ap, "characterId", "hermes"))

func _on_approval_resolved(res: Dictionary) -> void:
	var aid := BackendClientScript.safe_str(res, "approvalId")
	pending_approvals_by_id.erase(aid)
	_refresh_approval_card()

func _on_request_error(_action: String, code: String, message: String, _status_code: int) -> void:
	_show_error("%s: %s" % [code, message])
	if active_turn_session_id != "" and _action == "send_message":
		active_turn_session_id = ""
		active_assistant_message_id = ""
	_refresh_controls()

func _submit_approval(decision: String) -> void:
	if _client == null or _current_approval_id == "":
		return
	var ap: Dictionary = pending_approvals_by_id.get(_current_approval_id, {})
	var adapter_id := BackendClientScript.safe_str(ap, "agentId")
	_client.resolve_approval(_current_approval_id, decision, "Master decision via Godot", adapter_id)

func _upsert_session(sess: Dictionary) -> void:
	var cid := BackendClientScript.safe_str(sess, "characterId")
	var sid := BackendClientScript.safe_str(sess, "id")
	if cid == "" or sid == "":
		return
	var list: Array = sessions_by_character.get(cid, [])
	var updated := false
	for i in range(list.size()):
		if BackendClientScript.safe_str(list[i], "id") == sid:
			list[i] = sess
			updated = true
			break
	if not updated:
		list.insert(0, sess)
	sessions_by_character[cid] = list

func _ensure_active_session_for_character() -> void:
	var list: Array = sessions_by_character.get(current_character_id, [])
	if current_session_id == "":
		if not list.is_empty():
			current_session_id = BackendClientScript.safe_str(list[0], "id")
			if _client != null and not messages_by_session.has(current_session_id):
				_client.fetch_session_messages(current_session_id)
		elif _client != null and _client.is_backend_connected:
			_client.create_session(current_character_id)
	_render_session_selector()
	_render_messages()

func _upsert_message_in_session(session_id: String, msg: Dictionary) -> void:
	var list: Array = messages_by_session.get(session_id, [])
	var mid := BackendClientScript.safe_str(msg, "id")
	for i in range(list.size()):
		if BackendClientScript.safe_str(list[i], "id") == mid:
			list[i] = msg
			messages_by_session[session_id] = list
			return
	list.append(msg)
	messages_by_session[session_id] = list

func _append_or_set_stream_text(session_id: String, message_id: String, full_text: String, delta_text: String) -> void:
	var list: Array = messages_by_session.get(session_id, [])
	for i in range(list.size()):
		var item: Dictionary = list[i]
		if BackendClientScript.safe_str(item, "id") == message_id or (message_id == "" and BackendClientScript.safe_str(item, "status") == "streaming"):
			item["content"] = full_text if full_text != "" else (BackendClientScript.safe_str(item, "content") + delta_text)
			item["status"] = "streaming"
			list[i] = item
			messages_by_session[session_id] = list
			return
	list.append({
		"id": message_id if message_id != "" else ("stream_%d" % list.size()),
		"role": "assistant",
		"content": full_text if full_text != "" else delta_text,
		"status": "streaming",
	})
	messages_by_session[session_id] = list

func _update_message_status(session_id: String, message_id: String, new_status: String, err_detail: String, override_content: String = "") -> void:
	var list: Array = messages_by_session.get(session_id, [])
	for i in range(list.size()):
		var item: Dictionary = list[i]
		var match_id := message_id != "" and BackendClientScript.safe_str(item, "id") == message_id
		var match_stream := message_id == "" and BackendClientScript.safe_str(item, "status") == "streaming"
		if match_id or match_stream:
			item["status"] = new_status
			if err_detail != "":
				item["errorDetail"] = err_detail
			if override_content != "":
				item["content"] = override_content
			elif new_status == "interrupted" and BackendClientScript.safe_str(item, "content") == "":
				item["content"] = "[Execução cancelada]"
			list[i] = item
			messages_by_session[session_id] = list
			return

func _rebuild_character_selector() -> void:
	if character_selector == null:
		return
	character_selector.clear()
	for ch in characters:
		var cid := BackendClientScript.safe_str(ch, "id")
		var dname := BackendClientScript.safe_str(ch, "displayName", cid)
		character_selector.add_item(dname)
	_select_character_in_dropdown(current_character_id)

func _select_character_in_dropdown(cid: String) -> void:
	for i in range(characters.size()):
		if BackendClientScript.safe_str(characters[i], "id") == cid:
			character_selector.select(i)
			return

func _render_session_selector() -> void:
	if session_selector == null:
		return
	session_selector.clear()
	var list: Array = sessions_by_character.get(current_character_id, [])
	var selected_idx := 0
	for i in range(list.size()):
		var s: Dictionary = list[i]
		var title := BackendClientScript.safe_str(s, "title", "Sessão")
		var count := BackendClientScript.safe_int(s, "messageCount", 0)
		session_selector.add_item("%s (%d)" % [title, count])
		if BackendClientScript.safe_str(s, "id") == current_session_id:
			selected_idx = i
	if list.size() > 0:
		session_selector.select(selected_idx)
	else:
		session_selector.add_item("Nenhuma sessão ainda")

func _render_messages() -> void:
	if messages_vbox == null:
		return
	for child in messages_vbox.get_children():
		child.queue_free()

	var list: Array = messages_by_session.get(current_session_id, [])
	if list.is_empty():
		var empty_lbl := Label.new()
		empty_lbl.text = "Nenhuma mensagem nesta sessão. Envie uma solicitação para iniciar."
		empty_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		empty_lbl.add_theme_color_override("font_color", Color(0.65, 0.68, 0.76))
		messages_vbox.add_child(empty_lbl)
		return

	for raw_m in list:
		if not (raw_m is Dictionary):
			continue
		var m: Dictionary = raw_m
		var role := BackendClientScript.safe_str(m, "role", "assistant")
		var status := BackendClientScript.safe_str(m, "status", "completed")
		var content := BackendClientScript.safe_str(m, "content", "")
		var err_detail := BackendClientScript.safe_str(m, "errorDetail", "")

		var card := PanelContainer.new()
		var st := StyleBoxFlat.new()
		if role == "user":
			st.bg_color = Color(0.16, 0.21, 0.30, 0.90)
			st.border_color = Color(0.45, 0.62, 0.85, 0.70)
		else:
			st.bg_color = Color(0.14, 0.11, 0.18, 0.92)
			st.border_color = Color(0.76, 0.56, 0.32, 0.75)
		st.set_border_width_all(1)
		st.set_corner_radius_all(6)
		st.set_content_margin_all(8)
		card.add_theme_stylebox_override("panel", st)

		var inner := VBoxContainer.new()
		inner.add_theme_constant_override("separation", 3)
		card.add_child(inner)

		var meta := Label.new()
		var speaker := "Master" if role == "user" else _get_current_character_name()
		var status_suffix := ""
		if status == "streaming":
			status_suffix = " [respondendo...]"
		elif status == "interrupted":
			status_suffix = " [cancelada]"
		elif status == "error":
			status_suffix = " [erro]"
		meta.text = "%s%s" % [speaker, status_suffix]
		meta.add_theme_font_size_override("font_size", 11)
		meta.add_theme_color_override("font_color", Color(0.95, 0.82, 0.52) if role != "user" else Color(0.68, 0.85, 1.0))
		inner.add_child(meta)

		var body_lbl := Label.new()
		body_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		body_lbl.text = content if content != "" else ("..." if status == "streaming" else err_detail)
		body_lbl.add_theme_font_size_override("font_size", 13)
		inner.add_child(body_lbl)

		if err_detail != "" and status == "error":
			var err_lbl := Label.new()
			err_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			err_lbl.text = "Detalhe: %s" % err_detail
			err_lbl.add_theme_font_size_override("font_size", 11)
			err_lbl.add_theme_color_override("font_color", Color(1.0, 0.58, 0.58))
			inner.add_child(err_lbl)

		var attachments := BackendClientScript.safe_array(m, "attachments")
		if not attachments.is_empty():
			for raw_att in attachments:
				if raw_att is Dictionary:
					var att: Dictionary = raw_att
					var att_lbl := Label.new()
					att_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
					att_lbl.text = "Anexo/Entrega: %s [%s]" % [
						BackendClientScript.safe_str(att, "name", "arquivo"),
						BackendClientScript.safe_str(att, "status", "produced"),
					]
					att_lbl.add_theme_font_size_override("font_size", 11)
					att_lbl.add_theme_color_override("font_color", Color(0.70, 0.90, 0.96))
					inner.add_child(att_lbl)

		messages_vbox.add_child(card)

	call_deferred("_scroll_to_bottom")

func _scroll_to_bottom() -> void:
	if messages_scroll != null and messages_scroll.get_v_scroll_bar() != null:
		messages_scroll.scroll_vertical = int(messages_scroll.get_v_scroll_bar().max_value)

func _refresh_approval_card() -> void:
	if pending_approvals_by_id.is_empty():
		_current_approval_id = ""
		approval_card.visible = false
		return
	var first_key: String = str(pending_approvals_by_id.keys()[0])
	var ap: Dictionary = pending_approvals_by_id[first_key]
	_current_approval_id = first_key
	approval_title_label.text = "Aprovação solicitada (%s — %s)" % [
		BackendClientScript.safe_str(ap, "agentName", "hermes"),
		BackendClientScript.safe_str(ap, "resource", "ferramenta"),
	]
	approval_preview_label.text = BackendClientScript.safe_str(ap, "preview", "Aguardando decisão do Master.")
	approval_card.visible = true

func _get_current_character_snapshot() -> Dictionary:
	for ch in characters:
		if BackendClientScript.safe_str(ch, "id") == current_character_id:
			return ch
	return {}

func _get_current_character_name() -> String:
	var ch := _get_current_character_snapshot()
	return BackendClientScript.safe_str(ch, "displayName", current_character_id.capitalize())

func _refresh_status_header() -> void:
	var ch := _get_current_character_snapshot()
	var backend_ok := _client != null and _client.is_backend_connected
	backend_status_label.text = "Backend: Conectado" if backend_ok else "Backend: Desconectado"
	backend_status_label.add_theme_color_override("font_color", Color(0.50, 0.92, 0.60) if backend_ok else Color(1.0, 0.55, 0.55))

	var agent_ok := backend_ok and BackendClientScript.safe_bool(ch, "connected", false)
	var op := BackendClientScript.safe_str(ch, "operationalStatus", "disconnected")
	var aid := BackendClientScript.safe_str(ch, "agentId", current_character_id)
	var mid := BackendClientScript.safe_str(ch, "modelId", "-")
	var room := BackendClientScript.safe_str(ch, "room", "-")

	var char_name := _get_current_character_name()
	title_label.text = "%s — %s" % [char_name, BackendClientScript.safe_str(ch, "role", "Agente IA")]
	subtitle_label.text = "Agente: %s | Modelo: %s | Local: %s" % [aid, mid if mid != "" else "padrão", room]
	if message_input != null:
		message_input.placeholder_text = "Escreva sua mensagem para %s..." % char_name

	if portrait_rect != null and avatar_badge != null:
		var specific_path := "res://assets/characters/%s/%s_portrait.png" % [current_character_id, current_character_id]
		if ResourceLoader.exists(specific_path):
			portrait_rect.texture = load(specific_path)
			portrait_rect.visible = true
			avatar_badge.visible = false
		else:
			portrait_rect.visible = false
			avatar_badge.text = char_name.left(1).to_upper()
			avatar_badge.visible = true

	agent_status_label.text = "Agente: Conectado" if agent_ok else "Agente: Desconectado"
	agent_status_label.add_theme_color_override("font_color", Color(0.55, 0.90, 0.65) if agent_ok else Color(0.95, 0.60, 0.45))

	var active_tool := BackendClientScript.safe_str(ch, "activeTool", "")
	var op_text := "Estado: %s" % op
	if active_tool != "":
		op_text += " (%s)" % active_tool
	operational_status_label.text = op_text

	_refresh_controls()

func _refresh_controls() -> void:
	var ch := _get_current_character_snapshot()
	var caps := BackendClientScript.safe_dict(ch, "capabilities")
	var can_cancel := BackendClientScript.safe_bool(caps, "cancellation", true)
	var busy := active_turn_session_id != ""
	send_btn.disabled = not (_client != null and _client.is_backend_connected)
	cancel_btn.disabled = not (busy and can_cancel)

func _show_error(text: String) -> void:
	active_error_text = text
	if error_banner_label != null:
		error_banner_label.text = text
		error_banner_label.visible = true

func _hide_error() -> void:
	active_error_text = ""
	if error_banner_label != null:
		error_banner_label.visible = false
