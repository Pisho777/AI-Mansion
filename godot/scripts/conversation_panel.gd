class_name ConversationPanel
extends PanelContainer

const BackendClientScript := preload("res://scripts/backend_client.gd")
const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")

## Visual Novel-styled real-time conversation, streaming, session history, cancellation,
## and approval interface connected to BackendClientScript. Keeps conversations strictly
## isolated per character/session, adapts responsively from 1270x655 up to 4K without
## horizontal overflow, and keeps the 3D mansion visible behind the dialogue stage.

signal input_focus_changed(active: bool)
signal panel_visibility_changed(is_open: bool)
signal open_character_settings_requested(character_id: String)
signal locate_agent_requested(payload: Dictionary)

var _client: BackendClientScript = null

var characters: Array = []
var sessions_by_character: Dictionary = {} # character_id -> Array[Dictionary]
var messages_by_session: Dictionary = {} # session_id -> Array[Dictionary]
var pending_approvals_by_id: Dictionary = {} # approval_id -> Dictionary

var current_character_id: String = "hermes"
var current_session_id: String = ""
## Employee (organizational profile) being shown; empty when talking to a fixed character.
var current_profile: Dictionary = {}
var _queued_prompt: String = ""
var active_turn_session_id: String = ""
var active_assistant_message_id: String = ""
var active_error_text: String = ""

var portrait_rect: TextureRect
var avatar_badge: Label
var header_avatar_badge: Label
var title_label: Label
var subtitle_label: Label
var character_selector: OptionButton
var backend_status_label: Label
var agent_status_label: Label
var operational_status_label: Label
var reconnect_btn: Button
var locate_btn: Button
var teleport_btn: Button
var settings_btn: Button
var manage_ai_btn: Button
var actions_menu_btn: MenuButton
var model_selector: OptionButton
var session_selector: OptionButton
var new_session_btn: Button
var orchestrate_toggle: CheckButton

var providers_cache: Array = []
var _model_choices: Array = [] # Array of { providerConfigId, modelId, label }
var tool_activity_label: Label
var error_banner_label: Label
var locate_feedback_label: Label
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

var _stage: Control
var _dialogue_frame: PanelContainer
var _portrait_card: PanelContainer
var _portrait_status_label: Label
var _portrait_col_style: StyleBoxFlat
var _status_pill_style: StyleBoxFlat

var _current_approval_id: String = ""
var _building_done: bool = false

func _ready() -> void:
	name = "ConversationPanel"
	visible = false
	_build_ui()
	resized.connect(_layout_responsive_stage)
	call_deferred("_layout_responsive_stage")

func _build_ui() -> void:
	if _building_done:
		return
	_building_done = true

	# Full-rect transparent stage so the 3D mansion stays visible around the VN dialogue box
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP

	var backdrop_style := StyleBoxFlat.new()
	backdrop_style.bg_color = Color(0.031, 0.035, 0.047, 0.28)
	backdrop_style.set_content_margin_all(0)
	add_theme_stylebox_override("panel", backdrop_style)

	_stage = Control.new()
	_stage.name = "VNStage"
	_stage.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_stage.mouse_filter = Control.MOUSE_FILTER_PASS
	add_child(_stage)

	# Main Visual Novel dialogue frame
	_dialogue_frame = PanelContainer.new()
	_dialogue_frame.name = "VNDialogueFrame"
	_stage.add_child(_dialogue_frame)

	var frame_style := StyleBoxFlat.new()
	frame_style.bg_color = MansionNoirTheme.SURFACE_MAIN_BG
	frame_style.border_color = MansionNoirTheme.COLOR_BORDER_SUBTLE
	frame_style.set_border_width_all(2)
	frame_style.set_corner_radius_all(12)
	frame_style.set_content_margin_all(12)
	frame_style.shadow_color = Color(0.0, 0.0, 0.0, 0.55)
	frame_style.shadow_size = 14
	frame_style.shadow_offset = Vector2(0, 4)
	_dialogue_frame.add_theme_stylebox_override("panel", frame_style)

	var frame_hbox := HBoxContainer.new()
	frame_hbox.name = "VNBodyLayout"
	frame_hbox.add_theme_constant_override("separation", 12)
	_dialogue_frame.add_child(frame_hbox)

	# --- Left Column: Visual Novel Character Portrait Stand ---
	_portrait_card = PanelContainer.new()
	_portrait_card.name = "VNPortraitCard"
	_portrait_card.custom_minimum_size = Vector2(148, 0)
	_portrait_card.size_flags_vertical = Control.SIZE_EXPAND_FILL
	frame_hbox.add_child(_portrait_card)

	_portrait_col_style = StyleBoxFlat.new()
	_portrait_col_style.bg_color = MansionNoirTheme.SURFACE_SIDEBAR_BG
	_portrait_col_style.border_color = MansionNoirTheme.COLOR_BORDER_SUBTLE
	_portrait_col_style.set_border_width_all(1)
	_portrait_col_style.set_corner_radius_all(9)
	_portrait_col_style.set_content_margin_all(8)
	_portrait_card.add_theme_stylebox_override("panel", _portrait_col_style)

	var portrait_vbox := VBoxContainer.new()
	portrait_vbox.add_theme_constant_override("separation", 6)
	_portrait_card.add_child(portrait_vbox)

	portrait_rect = TextureRect.new()
	portrait_rect.size_flags_vertical = Control.SIZE_EXPAND_FILL
	portrait_rect.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	portrait_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	portrait_rect.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	portrait_rect.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR
	portrait_vbox.add_child(portrait_rect)

	avatar_badge = Label.new()
	avatar_badge.size_flags_vertical = Control.SIZE_EXPAND_FILL
	avatar_badge.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	avatar_badge.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	avatar_badge.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	avatar_badge.add_theme_font_size_override("font_size", 36)
	avatar_badge.add_theme_color_override("font_color", Color(0.96, 0.85, 0.56))
	avatar_badge.visible = false
	portrait_vbox.add_child(avatar_badge)

	_portrait_status_label = Label.new()
	_portrait_status_label.text = "◆ Disponível"
	_portrait_status_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_portrait_status_label.clip_text = true
	_portrait_status_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	_portrait_status_label.add_theme_font_size_override("font_size", 11)
	_portrait_status_label.add_theme_color_override("font_color", Color(0.82, 0.84, 0.92))
	portrait_vbox.add_child(_portrait_status_label)

	# --- Right Column: Nameplate, Controls, Narrative Log & Composer ---
	var root := VBoxContainer.new()
	root.name = "VNDialogueColumn"
	root.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root.add_theme_constant_override("separation", 7)
	frame_hbox.add_child(root)

	# 1. Character Nameplate Header
	var header := HBoxContainer.new()
	header.add_theme_constant_override("separation", 8)
	root.add_child(header)

	# Compact fallback badge shown only when side portrait column collapses on narrow windows
	header_avatar_badge = Label.new()
	header_avatar_badge.custom_minimum_size = Vector2(36, 36)
	header_avatar_badge.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	header_avatar_badge.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	header_avatar_badge.add_theme_font_size_override("font_size", 16)
	header_avatar_badge.add_theme_color_override("font_color", Color(0.98, 0.88, 0.58))
	header_avatar_badge.visible = false
	header.add_child(header_avatar_badge)

	var header_info := VBoxContainer.new()
	header_info.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header_info.add_theme_constant_override("separation", 1)
	header.add_child(header_info)

	title_label = Label.new()
	title_label.text = "◆ Hermes — Maid-Chefe & Orquestradora"
	title_label.clip_text = true
	title_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	title_label.add_theme_font_size_override("font_size", 17)
	title_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	header_info.add_child(title_label)

	subtitle_label = Label.new()
	subtitle_label.text = "Agente: hermes · Conectando ao backend..."
	subtitle_label.clip_text = true
	subtitle_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	subtitle_label.add_theme_font_size_override("font_size", 11)
	subtitle_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
	header_info.add_child(subtitle_label)

	character_selector = OptionButton.new()
	character_selector.custom_minimum_size = Vector2(112, 28)
	character_selector.clip_text = true
	character_selector.fit_to_longest_item = false
	character_selector.tooltip_text = "Alternar personagem da conversa"
	character_selector.item_selected.connect(_on_character_selected)
	header.add_child(character_selector)

	locate_btn = Button.new()
	locate_btn.text = "◎ Localizar"
	locate_btn.custom_minimum_size = Vector2(92, 28)
	locate_btn.tooltip_text = "Focar a câmera nesta personagem na mansão"
	locate_btn.pressed.connect(func() -> void: _emit_locate_request("focus"))
	header.add_child(locate_btn)

	teleport_btn = Button.new()
	teleport_btn.text = "➤ Ir até"
	teleport_btn.custom_minimum_size = Vector2(78, 28)
	teleport_btn.tooltip_text = "Teletransportar o Master para perto desta personagem"
	teleport_btn.pressed.connect(func() -> void: _emit_locate_request("teleport"))
	header.add_child(teleport_btn)

	settings_btn = Button.new()
	settings_btn.text = "⚙"
	settings_btn.custom_minimum_size = Vector2(30, 28)
	settings_btn.tooltip_text = "Configurações de IA / Central do Master"
	settings_btn.pressed.connect(func() -> void:
		open_character_settings_requested.emit(current_character_id)
	)
	header.add_child(settings_btn)

	manage_ai_btn = Button.new()
	manage_ai_btn.text = "Gerenciar IAs"
	manage_ai_btn.custom_minimum_size = Vector2(104, 28)
	manage_ai_btn.tooltip_text = "Abrir Central de Provedores, Contas, Modelos e Limites"
	manage_ai_btn.pressed.connect(func() -> void:
		open_character_settings_requested.emit(current_character_id)
	)
	header.add_child(manage_ai_btn)

	close_btn = Button.new()
	close_btn.text = "✕"
	close_btn.custom_minimum_size = Vector2(32, 28)
	close_btn.tooltip_text = "Fechar conversa [ESC]"
	close_btn.pressed.connect(close_panel)
	header.add_child(close_btn)

	# Ornamental gold hairline divider
	var divider := ColorRect.new()
	divider.custom_minimum_size = Vector2(0, 1)
	divider.color = MansionNoirTheme.COLOR_BORDER_SUBTLE
	root.add_child(divider)

	# 2. Wrap-safe Status & Session/Orchestration Control Strip
	var controls_flow := HFlowContainer.new()
	controls_flow.name = "VNControlsFlow"
	controls_flow.add_theme_constant_override("h_separation", 8)
	controls_flow.add_theme_constant_override("v_separation", 4)
	root.add_child(controls_flow)

	var status_pill := PanelContainer.new()
	_status_pill_style = StyleBoxFlat.new()
	_status_pill_style.bg_color = MansionNoirTheme.COLOR_SURFACE_ELEVATED
	_status_pill_style.border_color = MansionNoirTheme.COLOR_BORDER_SUBTLE
	_status_pill_style.set_border_width_all(1)
	_status_pill_style.set_corner_radius_all(6)
	_status_pill_style.set_content_margin_all(4)
	status_pill.add_theme_stylebox_override("panel", _status_pill_style)
	controls_flow.add_child(status_pill)

	var status_row := HBoxContainer.new()
	status_row.add_theme_constant_override("separation", 8)
	status_pill.add_child(status_row)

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
	operational_status_label.add_theme_font_size_override("font_size", 11)
	status_row.add_child(operational_status_label)

	session_selector = OptionButton.new()
	session_selector.custom_minimum_size = Vector2(148, 28)
	session_selector.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	session_selector.clip_text = true
	session_selector.fit_to_longest_item = false
	session_selector.tooltip_text = "Selecionar sessão de conversa"
	session_selector.item_selected.connect(_on_session_selected)
	controls_flow.add_child(session_selector)

	model_selector = OptionButton.new()
	model_selector.custom_minimum_size = Vector2(150, 28)
	model_selector.clip_text = true
	model_selector.fit_to_longest_item = false
	model_selector.tooltip_text = "Trocar modelo da conta conectada (preserva histórico)"
	model_selector.item_selected.connect(_on_model_selected)
	controls_flow.add_child(model_selector)

	new_session_btn = Button.new()
	new_session_btn.text = "+ Nova Sessão"
	new_session_btn.custom_minimum_size = Vector2(104, 28)
	new_session_btn.pressed.connect(start_new_session)
	controls_flow.add_child(new_session_btn)

	orchestrate_toggle = CheckButton.new()
	orchestrate_toggle.text = "Orquestrar"
	orchestrate_toggle.tooltip_text = "Quando ativo, Hermes planeja e delega tarefas no OrchestratorEngine."
	controls_flow.add_child(orchestrate_toggle)

	reconnect_btn = Button.new()
	reconnect_btn.text = "Reconectar"
	reconnect_btn.custom_minimum_size = Vector2(88, 28)
	reconnect_btn.pressed.connect(_on_reconnect_pressed)
	controls_flow.add_child(reconnect_btn)

	actions_menu_btn = MenuButton.new()
	actions_menu_btn.text = "⋯"
	actions_menu_btn.flat = false
	actions_menu_btn.custom_minimum_size = Vector2(32, 28)
	actions_menu_btn.tooltip_text = "Ações da conversa"
	var popup := actions_menu_btn.get_popup()
	popup.add_item("Reconectar agente", 1)
	popup.add_item("Atualizar histórico", 2)
	popup.add_item("Abrir Central [TAB]", 3)
	popup.id_pressed.connect(_on_actions_menu_id)
	controls_flow.add_child(actions_menu_btn)

	# 3. Live execution tool + error banners
	tool_activity_label = Label.new()
	tool_activity_label.visible = false
	tool_activity_label.clip_text = true
	tool_activity_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	tool_activity_label.add_theme_font_size_override("font_size", 11)
	tool_activity_label.add_theme_color_override("font_color", Color(0.56, 0.89, 1.0))
	root.add_child(tool_activity_label)

	error_banner_label = Label.new()
	error_banner_label.visible = false
	error_banner_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	error_banner_label.add_theme_font_size_override("font_size", 11)
	error_banner_label.add_theme_color_override("font_color", Color(1.0, 0.56, 0.56))
	root.add_child(error_banner_label)

	locate_feedback_label = Label.new()
	locate_feedback_label.visible = false
	locate_feedback_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	locate_feedback_label.add_theme_font_size_override("font_size", 11)
	root.add_child(locate_feedback_label)

	# 4. Independent Narrative Dialogue Scroll Area
	messages_scroll = ScrollContainer.new()
	messages_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	messages_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	messages_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	root.add_child(messages_scroll)

	messages_vbox = VBoxContainer.new()
	messages_vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	messages_vbox.add_theme_constant_override("separation", 8)
	messages_scroll.add_child(messages_vbox)

	# 5. Human-in-the-loop Approval banner
	approval_card = PanelContainer.new()
	approval_card.visible = false
	var app_style := StyleBoxFlat.new()
	app_style.bg_color = Color(0.22, 0.16, 0.06, 0.96)
	app_style.border_color = Color(0.95, 0.72, 0.25, 1.0)
	app_style.set_border_width_all(2)
	app_style.set_corner_radius_all(8)
	app_style.set_content_margin_all(8)
	approval_card.add_theme_stylebox_override("panel", app_style)
	root.add_child(approval_card)

	var app_vbox := VBoxContainer.new()
	app_vbox.add_theme_constant_override("separation", 5)
	approval_card.add_child(app_vbox)

	approval_title_label = Label.new()
	approval_title_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	approval_title_label.add_theme_font_size_override("font_size", 12)
	approval_title_label.add_theme_color_override("font_color", Color(1.0, 0.86, 0.35))
	app_vbox.add_child(approval_title_label)

	approval_preview_label = Label.new()
	approval_preview_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	approval_preview_label.add_theme_font_size_override("font_size", 11)
	app_vbox.add_child(approval_preview_label)

	var app_btns := HFlowContainer.new()
	app_btns.add_theme_constant_override("h_separation", 6)
	app_btns.add_theme_constant_override("v_separation", 4)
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

	# 6. Pinned Message Composer + Send / Cancel Controls
	var composer_frame := PanelContainer.new()
	var comp_style := StyleBoxFlat.new()
	comp_style.bg_color = Color(0.08, 0.08, 0.14, 0.94)
	comp_style.border_color = Color(0.55, 0.48, 0.32, 0.65)
	comp_style.set_border_width_all(1)
	comp_style.set_corner_radius_all(8)
	comp_style.set_content_margin_all(6)
	composer_frame.add_theme_stylebox_override("panel", comp_style)
	root.add_child(composer_frame)

	var composer := HBoxContainer.new()
	composer.add_theme_constant_override("separation", 8)
	composer_frame.add_child(composer)

	message_input = TextEdit.new()
	message_input.custom_minimum_size = Vector2(0, 58)
	message_input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	message_input.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	message_input.placeholder_text = "Escreva sua mensagem para Hermes... (Enter envia, Shift+Enter quebra linha)"
	message_input.focus_entered.connect(func() -> void: input_focus_changed.emit(true))
	message_input.focus_exited.connect(func() -> void: input_focus_changed.emit(false))
	message_input.text_changed.connect(_adjust_composer_height)
	message_input.gui_input.connect(_on_message_input_gui)
	composer.add_child(message_input)

	var btn_col := VBoxContainer.new()
	btn_col.add_theme_constant_override("separation", 5)
	composer.add_child(btn_col)

	send_btn = Button.new()
	send_btn.text = "Enviar"
	send_btn.custom_minimum_size = Vector2(88, 30)
	var send_style := StyleBoxFlat.new()
	send_style.bg_color = MansionNoirTheme.COLOR_ACCENT_PRIMARY
	send_style.border_color = MansionNoirTheme.COLOR_ACCENT_PRIMARY
	send_style.set_border_width_all(1)
	send_style.set_corner_radius_all(6)
	send_btn.add_theme_stylebox_override("normal", send_style)
	var send_hover := send_style.duplicate() as StyleBoxFlat
	send_hover.bg_color = MansionNoirTheme.COLOR_ACCENT_HOVER
	send_btn.add_theme_stylebox_override("hover", send_hover)
	send_btn.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_ON_ACCENT)
	send_btn.add_theme_color_override("font_hover_color", MansionNoirTheme.COLOR_TEXT_ON_ACCENT)
	send_btn.pressed.connect(_on_send_pressed)
	btn_col.add_child(send_btn)

	cancel_btn = Button.new()
	cancel_btn.text = "Cancelar"
	cancel_btn.custom_minimum_size = Vector2(88, 26)
	cancel_btn.disabled = true
	cancel_btn.pressed.connect(cancel_active_turn)
	btn_col.add_child(cancel_btn)

func _layout_responsive_stage() -> void:
	if _dialogue_frame == null:
		return
	var vp := get_viewport_rect().size
	if vp.x <= 0.0 or vp.y <= 0.0:
		vp = Vector2(1280.0, 720.0)

	var side_margin := 18.0 if vp.x >= 960.0 else 10.0
	var top_margin := 56.0 if vp.y >= 600.0 else 42.0
	var bottom_margin := 14.0

	var max_w := maxf(320.0, vp.x - side_margin * 2.0)
	var box_w := clampf(vp.x * 0.90, 320.0, minf(1120.0, max_w))

	var max_h := maxf(240.0, vp.y - top_margin - bottom_margin)
	var target_h := vp.y * (0.58 if vp.y < 700.0 else 0.55)
	var box_h := clampf(target_h, minf(310.0, max_h), minf(560.0, max_h))

	var pos_x := floorf((vp.x - box_w) * 0.5)
	var pos_y := floorf(vp.y - box_h - bottom_margin)

	_dialogue_frame.position = Vector2(pos_x, pos_y)
	_dialogue_frame.size = Vector2(box_w, box_h)

	if _portrait_card != null:
		var show_side_portrait := box_w >= 760.0 and box_h >= 290.0
		_portrait_card.visible = show_side_portrait
		if show_side_portrait:
			var p_w := clampf(box_w * 0.15, 132.0, 176.0)
			_portrait_card.custom_minimum_size = Vector2(p_w, 0)
		if header_avatar_badge != null:
			header_avatar_badge.visible = not show_side_portrait

	if visible:
		call_deferred("_scroll_to_bottom")

func _adjust_composer_height() -> void:
	if message_input == null:
		return
	var line_cnt := maxi(1, message_input.get_line_count())
	var h := clampf(44.0 + float(line_cnt - 1) * 18.0, 58.0, 108.0)
	message_input.custom_minimum_size = Vector2(0, h)

func _on_actions_menu_id(id: int) -> void:
	if id == 1:
		_on_reconnect_pressed()
	elif id == 2:
		if _client != null and _client.is_backend_connected:
			_client.fetch_sessions(current_character_id)
			if current_session_id != "":
				_client.fetch_session_messages(current_session_id)
	elif id == 3:
		open_character_settings_requested.emit(current_character_id)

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
	if client.has_signal("providers_loaded"):
		client.providers_loaded.connect(_on_providers_loaded)
	client.request_error.connect(_on_request_error)

	_refresh_status_header()
	if not client.last_snapshot.is_empty():
		_on_snapshot_received(client.last_snapshot)

func open_for_character(character_id: String = "hermes") -> void:
	if not current_profile.is_empty():
		current_session_id = ""
	current_profile = {}
	_queued_prompt = ""
	_hide_error()
	tool_activity_label.visible = false
	if character_id != "" and character_id != current_character_id:
		current_character_id = character_id
		if not _session_belongs_to(current_session_id, character_id):
			current_session_id = ""
	_show_panel()

func _session_belongs_to(session_id: String, character_id: String) -> bool:
	for s in sessions_by_character.get(character_id, []):
		if s is Dictionary and BackendClientScript.safe_str(s, "id") == session_id:
			return true
	return false

## Opens the conversation with an employee from the office roster. `session_id` may be empty: the
## conversation is then created, bound to this profile, when the Master sends the first message.
func open_for_profile(entry: Dictionary, session_id: String = "") -> void:
	current_profile = entry.duplicate(true)
	_queued_prompt = ""
	_hide_error()
	tool_activity_label.visible = false
	var cid := BackendClientScript.safe_str(entry, "characterId")
	current_character_id = cid if cid != "" else "hermes"
	current_session_id = session_id
	if session_id != "" and not _session_belongs_to(session_id, current_character_id):
		_upsert_session({
			"id": session_id,
			"characterId": current_character_id,
			"agentProfileId": _profile_id(),
			"title": _get_current_character_name(),
		})
	_show_panel()
	if session_id != "" and _client != null and _client.is_backend_connected:
		_client.fetch_session_messages(session_id)

## Live status of the employee on screen (office presence updates).
func update_profile_view(entry: Dictionary) -> void:
	if current_profile.is_empty() or _entry_profile_id(entry) != _profile_id():
		return
	current_profile = entry.duplicate(true)
	if visible:
		_refresh_status_header()

static func _entry_profile_id(entry: Dictionary) -> String:
	return BackendClientScript.safe_str(entry, "profileId", BackendClientScript.safe_str(entry, "agentProfileId"))

func _profile_id() -> String:
	return _entry_profile_id(current_profile)

## Conversations offered for what is on screen: an employee only sees its own.
func _visible_sessions() -> Array:
	var list: Array = sessions_by_character.get(current_character_id, [])
	if current_profile.is_empty():
		return list
	var own: Array = []
	for s in list:
		if s is Dictionary and BackendClientScript.safe_str(s, "agentProfileId") == _profile_id():
			own.append(s)
	return own

func _create_current_session() -> void:
	var title := _get_current_character_name() if not current_profile.is_empty() else ""
	_client.create_session(current_character_id, title, "", _profile_id())

func _show_panel() -> void:
	show_locate_feedback(true, "")
	visible = true
	_layout_responsive_stage()
	panel_visibility_changed.emit(true)
	_select_character_in_dropdown(current_character_id)
	_refresh_status_header()
	if _client != null and _client.is_backend_connected:
		_client.fetch_sessions(current_character_id)
		_client.fetch_providers()
	_render_session_selector()
	_render_messages()
	message_input.grab_focus()

## Opens the panel focused on one exact conversation (a world bot = one session).
## Layout is the same Visual Novel stage; only the selected character/session change.
func open_for_session(session_id: String, character_id: String = "", title: String = "") -> void:
	if session_id == "":
		open_for_character(character_id)
		return
	if character_id != "":
		current_character_id = character_id
		var known := false
		for s in sessions_by_character.get(character_id, []):
			if s is Dictionary and BackendClientScript.safe_str(s, "id") == session_id:
				known = true
				break
		if not known:
			_upsert_session({"id": session_id, "characterId": character_id, "title": title if title != "" else "Sessão"})
	open_for_character(current_character_id)
	current_session_id = session_id
	_render_session_selector()
	_render_messages()
	if _client != null and _client.is_backend_connected:
		_client.fetch_session_messages(session_id)

func close_panel() -> void:
	show_locate_feedback(true, "")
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
	_create_current_session()

func send_prompt(text: String) -> void:
	var trimmed := text.strip_edges()
	if trimmed == "":
		return
	if _client == null or not _client.is_backend_connected:
		_show_error("Sem conexão com o backend da AI MANSION.")
		return
	if current_session_id == "":
		var already_creating := _queued_prompt != ""
		_queued_prompt = trimmed if not already_creating else "%s\n%s" % [_queued_prompt, trimmed]
		if not already_creating:
			_create_current_session()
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
	_adjust_composer_height()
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
	current_profile = {}
	_queued_prompt = ""
	tool_activity_label.visible = false
	_hide_error()
	current_session_id = ""
	show_locate_feedback(true, "")
	_render_session_selector()
	_render_messages()
	_refresh_status_header()
	if _client != null and _client.is_backend_connected:
		_client.fetch_sessions(current_character_id)

func _on_session_selected(idx: int) -> void:
	var list: Array = _visible_sessions()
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
		if _client != null and (visible or current_profile.is_empty()):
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
	if cid == current_character_id and (current_profile.is_empty() or BackendClientScript.safe_str(sess, "agentProfileId") == _profile_id()):
		current_session_id = BackendClientScript.safe_str(sess, "id")
		messages_by_session[current_session_id] = []
		_render_session_selector()
		_render_messages()
		if _queued_prompt != "":
			var queued := _queued_prompt
			_queued_prompt = ""
			send_prompt(queued)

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
	# Events of other work (another conversation, or a workflow task without a conversation) must
	# not write on this one.
	var is_own_event := sess_id != "" and sess_id == current_session_id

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
		if is_own_event:
			tool_activity_label.text = "⚙ Executando ferramenta: %s..." % tname
		if is_own_event:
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
		if is_own_event:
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
	# Never opens by itself: the CEO decides routine tools and the Central lists the rest.
	_refresh_approval_card()

func _on_approval_resolved(res: Dictionary) -> void:
	var aid := BackendClientScript.safe_str(res, "approvalId")
	pending_approvals_by_id.erase(aid)
	_refresh_approval_card()

func _on_request_error(_action: String, code: String, message: String, _status_code: int) -> void:
	_show_error("%s: %s" % [code, message])
	if _action == "create_session" and _queued_prompt != "":
		message_input.text = _queued_prompt
		_queued_prompt = ""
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
	var list: Array = _visible_sessions()
	if current_session_id == "":
		if not list.is_empty():
			current_session_id = BackendClientScript.safe_str(list[0], "id")
			if _client != null and not messages_by_session.has(current_session_id):
				_client.fetch_session_messages(current_session_id)
		elif current_profile.is_empty() and _client != null and _client.is_backend_connected:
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
	var list: Array = _visible_sessions()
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
		var empty_card := PanelContainer.new()
		var empty_st := StyleBoxFlat.new()
		empty_st.bg_color = Color(0.09, 0.08, 0.14, 0.70)
		empty_st.border_color = Color(0.75, 0.62, 0.35, 0.35)
		empty_st.set_border_width_all(1)
		empty_st.set_corner_radius_all(8)
		empty_st.set_content_margin_all(12)
		empty_card.add_theme_stylebox_override("panel", empty_st)

		var empty_lbl := Label.new()
		empty_lbl.text = "◆ %s aguarda suas instruções. Envie uma mensagem abaixo para iniciar o diálogo." % _get_current_character_name()
		empty_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		empty_lbl.add_theme_font_size_override("font_size", 13)
		empty_lbl.add_theme_color_override("font_color", Color(0.76, 0.78, 0.88))
		empty_card.add_child(empty_lbl)
		messages_vbox.add_child(empty_card)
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
		card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var st := StyleBoxFlat.new()
		if status == "error":
			st.bg_color = Color(0.22, 0.09, 0.11, 0.92)
			st.border_color = Color(0.95, 0.42, 0.42, 0.90)
			st.border_width_left = 4
			st.border_width_top = 1
			st.border_width_right = 1
			st.border_width_bottom = 1
		elif role == "user":
			st.bg_color = Color(0.11, 0.16, 0.25, 0.88)
			st.border_color = Color(0.46, 0.70, 0.94, 0.78)
			st.border_width_left = 4
			st.border_width_top = 1
			st.border_width_right = 1
			st.border_width_bottom = 1
		else:
			st.bg_color = Color(0.11, 0.09, 0.17, 0.90)
			st.border_color = Color(0.84, 0.68, 0.36, 0.80)
			st.border_width_left = 4
			st.border_width_top = 1
			st.border_width_right = 1
			st.border_width_bottom = 1
		st.set_corner_radius_all(8)
		st.set_content_margin_all(10)
		card.add_theme_stylebox_override("panel", st)

		var inner := VBoxContainer.new()
		inner.add_theme_constant_override("separation", 4)
		card.add_child(inner)

		var meta := Label.new()
		var speaker := "▸ Master" if role == "user" else ("◆ %s" % _get_current_character_name())
		var status_suffix := ""
		if status == "streaming":
			status_suffix = "  • respondendo..."
		elif status == "interrupted":
			status_suffix = "  • cancelada"
		elif status == "error":
			status_suffix = "  • erro"
		meta.text = "%s%s" % [speaker, status_suffix]
		meta.add_theme_font_size_override("font_size", 12)
		if status == "error":
			meta.add_theme_color_override("font_color", Color(1.0, 0.62, 0.62))
		elif role == "user":
			meta.add_theme_color_override("font_color", Color(0.64, 0.84, 1.0))
		else:
			meta.add_theme_color_override("font_color", Color(0.98, 0.86, 0.56))
		inner.add_child(meta)

		var body_lbl := Label.new()
		body_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		body_lbl.text = content if content != "" else ("..." if status == "streaming" else err_detail)
		body_lbl.add_theme_font_size_override("font_size", 14)
		body_lbl.add_theme_constant_override("line_spacing", 3)
		body_lbl.add_theme_color_override("font_color", Color(0.94, 0.94, 0.97))
		inner.add_child(body_lbl)

		if err_detail != "" and status == "error":
			var err_lbl := Label.new()
			err_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			err_lbl.text = "Detalhe: %s" % err_detail
			err_lbl.add_theme_font_size_override("font_size", 11)
			err_lbl.add_theme_color_override("font_color", Color(1.0, 0.62, 0.62))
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

## What the header describes: the employee on screen (own provider, model and status) or the
## fixed character.
func _get_status_source() -> Dictionary:
	if current_profile.is_empty():
		return _get_current_character_snapshot()
	var view := current_profile.duplicate(true)
	view["agentId"] = BackendClientScript.safe_str(view, "providerAdapterId", BackendClientScript.safe_str(view, "agentId", "-"))
	view["role"] = BackendClientScript.safe_str(view, "roleName", "Agente IA")
	view["room"] = BackendClientScript.safe_str(view, "targetRoomHint", "-")
	view["capabilities"] = BackendClientScript.safe_dict(_get_current_character_snapshot(), "capabilities")
	return view

func _get_current_character_name() -> String:
	if not current_profile.is_empty():
		for key in ["displayName", "name", "title", "characterName", "roleName"]:
			var n := BackendClientScript.safe_str(current_profile, key).strip_edges()
			if n != "":
				return n
		return "Funcionário"
	var ch := _get_current_character_snapshot()
	return BackendClientScript.safe_str(ch, "displayName", current_character_id.capitalize())

func _refresh_status_header() -> void:
	var ch := _get_status_source()
	var backend_ok := _client != null and _client.is_backend_connected
	backend_status_label.text = "● Backend: Conectado" if backend_ok else "○ Backend: Offline"
	backend_status_label.add_theme_color_override("font_color", Color(0.50, 0.92, 0.60) if backend_ok else Color(1.0, 0.56, 0.56))

	var agent_ok := backend_ok and BackendClientScript.safe_bool(ch, "connected", false)
	var op := BackendClientScript.safe_str(ch, "operationalStatus", "disconnected")
	var aid := BackendClientScript.safe_str(ch, "agentId", current_character_id)
	var prov := BackendClientScript.safe_str(ch, "providerId", "")
	var mid := BackendClientScript.safe_str(ch, "modelId", "-")
	var room := BackendClientScript.safe_str(ch, "room", "-")

	var char_name := _get_current_character_name()
	title_label.text = "◆ %s — %s" % [char_name, BackendClientScript.safe_str(ch, "role", "Agente IA")]
	var provider_part := ("%s / " % prov) if prov != "" else ""
	subtitle_label.text = "Agente: %s · %sModelo: %s · Local: %s" % [
		aid,
		provider_part,
		mid if mid != "" else "padrão",
		room,
	]
	if message_input != null:
		message_input.placeholder_text = "Escreva sua mensagem para %s... (Enter envia, Shift+Enter quebra linha)" % char_name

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
	if header_avatar_badge != null:
		header_avatar_badge.text = char_name.left(1).to_upper()

	agent_status_label.text = "● Agente: Conectado" if agent_ok else "○ Agente: Desconectado"
	agent_status_label.add_theme_color_override("font_color", Color(0.55, 0.90, 0.65) if agent_ok else Color(0.95, 0.62, 0.45))

	var active_tool := BackendClientScript.safe_str(ch, "activeTool", "")
	var op_text := "Estado: %s" % op
	if active_tool != "":
		op_text += " (%s)" % active_tool
	operational_status_label.text = op_text

	if _portrait_status_label != null and _portrait_col_style != null:
		if not backend_ok or not agent_ok:
			_portrait_status_label.text = "○ Desconectado"
			_portrait_status_label.add_theme_color_override("font_color", Color(0.86, 0.64, 0.56))
			_portrait_col_style.border_color = Color(0.56, 0.46, 0.44, 0.65)
		elif op == "waiting_approval":
			_portrait_status_label.text = "⚠ Aprovação"
			_portrait_status_label.add_theme_color_override("font_color", Color(1.0, 0.85, 0.42))
			_portrait_col_style.border_color = Color(0.95, 0.74, 0.30, 0.92)
		elif op != "idle" and op != "disconnected":
			_portrait_status_label.text = "✦ %s" % op.capitalize()
			_portrait_status_label.add_theme_color_override("font_color", Color(0.56, 0.89, 1.0))
			_portrait_col_style.border_color = Color(0.45, 0.80, 0.96, 0.88)
		else:
			_portrait_status_label.text = "◆ Disponível"
			_portrait_status_label.add_theme_color_override("font_color", Color(0.62, 0.92, 0.72))
			_portrait_col_style.border_color = Color(0.82, 0.67, 0.36, 0.85)

	_rebuild_model_selector()
	_refresh_controls()

func _refresh_controls() -> void:
	var ch := _get_status_source()
	var caps := BackendClientScript.safe_dict(ch, "capabilities")
	var can_cancel := BackendClientScript.safe_bool(caps, "cancellation", true)
	var busy := active_turn_session_id != ""
	send_btn.disabled = not (_client != null and _client.is_backend_connected)
	cancel_btn.disabled = not (busy and can_cancel)
	if reconnect_btn != null:
		var backend_ok := _client != null and _client.is_backend_connected
		var agent_ok := backend_ok and BackendClientScript.safe_bool(ch, "connected", false)
		reconnect_btn.visible = not agent_ok and (current_profile.is_empty() or not backend_ok)

func show_locate_feedback(ok: bool, message: String) -> void:
	if locate_feedback_label == null:
		return
	var trimmed := message.strip_edges()
	if trimmed == "":
		locate_feedback_label.visible = false
		locate_feedback_label.text = ""
		return
	locate_feedback_label.text = trimmed
	locate_feedback_label.add_theme_color_override(
		"font_color",
		Color(0.58, 0.92, 0.70) if ok else Color(1.0, 0.68, 0.44)
	)
	locate_feedback_label.visible = true

func _emit_locate_request(mode: String) -> void:
	var normalized_mode := "teleport" if mode == "teleport" else "focus"
	var active_session: Dictionary = {}
	for raw_s in sessions_by_character.get(current_character_id, []):
		if raw_s is Dictionary and BackendClientScript.safe_str(raw_s, "id") == current_session_id:
			active_session = raw_s
			break
	var ch := _get_current_character_snapshot()
	var resolved_character_id := BackendClientScript.safe_str(active_session, "characterId", current_character_id)
	var resolved_agent_id := _profile_id()
	if resolved_agent_id == "":
		resolved_agent_id = BackendClientScript.safe_str(active_session, "agentProfileId")
	if resolved_agent_id == "":
		resolved_agent_id = BackendClientScript.safe_str(active_session, "agentId")
	if resolved_agent_id == "":
		resolved_agent_id = BackendClientScript.safe_str(ch, "agentId", resolved_character_id)
	locate_agent_requested.emit({
		"sessionId": current_session_id,
		"characterId": resolved_character_id,
		"agentId": resolved_agent_id,
		"mode": normalized_mode,
	})

func _show_error(text: String) -> void:
	active_error_text = text
	if error_banner_label != null:
		error_banner_label.text = "⚠ %s" % text
		error_banner_label.visible = true

func _hide_error() -> void:
	active_error_text = ""
	if error_banner_label != null:
		error_banner_label.visible = false

func _on_providers_loaded(list: Array) -> void:
	providers_cache = list.duplicate(true)
	_rebuild_model_selector()

func _rebuild_model_selector() -> void:
	if model_selector == null:
		return
	model_selector.clear()
	_model_choices.clear()

	var ch := _get_current_character_snapshot()
	var aid := BackendClientScript.safe_str(ch, "agentId", current_character_id)
	var current_model := BackendClientScript.safe_str(ch, "modelId", "")
	var backend_ok := _client != null and _client.is_backend_connected

	if not backend_ok:
		model_selector.add_item("Modelo: (offline)")
		model_selector.disabled = true
		return
	if not current_profile.is_empty():
		# The employee's model comes from its profile; changing it here would rebind the character.
		var pm := BackendClientScript.safe_str(current_profile, "modelId")
		model_selector.add_item(pm if pm != "" else "Modelo padrão")
		model_selector.disabled = true
		return

	var matched_prov: Dictionary = {}
	for raw_p in providers_cache:
		if raw_p is Dictionary:
			var p: Dictionary = raw_p
			if BackendClientScript.safe_str(p, "adapterId") == aid or BackendClientScript.safe_str(p, "providerKind") == aid:
				matched_prov = p
				break

	if matched_prov.is_empty():
		model_selector.add_item(current_model if current_model != "" else "Modelo padrão")
		model_selector.disabled = true
		return

	var prov_connected := BackendClientScript.safe_bool(matched_prov, "healthy", false) or BackendClientScript.safe_str(matched_prov, "connectionState") == "connected"
	var prov_id := BackendClientScript.safe_str(matched_prov, "id")
	var prov_name := BackendClientScript.safe_str(matched_prov, "name", aid)

	if not prov_connected:
		model_selector.add_item("%s: desconectado" % prov_name)
		model_selector.disabled = true
		return

	var models := BackendClientScript.safe_array(matched_prov, "models")
	var seen_ids: Dictionary = {}
	for raw_m in models:
		if raw_m is Dictionary:
			var m: Dictionary = raw_m
			if not BackendClientScript.safe_bool(m, "available", true):
				continue
			var mid := BackendClientScript.safe_str(m, "id")
			if mid == "" or seen_ids.has(mid):
				continue
			seen_ids[mid] = true
			_model_choices.append({"providerConfigId": prov_id, "modelId": mid, "label": mid})

	if current_model != "" and not seen_ids.has(current_model):
		_model_choices.insert(0, {"providerConfigId": prov_id, "modelId": current_model, "label": current_model})

	if _model_choices.is_empty():
		var def_m := BackendClientScript.safe_str(matched_prov, "defaultModel", "padrão")
		model_selector.add_item(def_m)
		model_selector.disabled = true
		return

	var selected_idx := 0
	for i in range(_model_choices.size()):
		var entry: Dictionary = _model_choices[i]
		model_selector.add_item(str(entry["label"]))
		if str(entry["modelId"]) == current_model:
			selected_idx = i
	model_selector.select(selected_idx)
	model_selector.disabled = _model_choices.size() <= 1 and current_model != ""

func _on_model_selected(idx: int) -> void:
	if idx < 0 or idx >= _model_choices.size():
		return
	var choice: Dictionary = _model_choices[idx]
	var prov_id := str(choice.get("providerConfigId", ""))
	var mid := str(choice.get("modelId", ""))
	if prov_id == "" or mid == "":
		return
	var ch := _get_current_character_snapshot()
	if BackendClientScript.safe_str(ch, "modelId") == mid:
		return
	if _client != null and _client.is_backend_connected:
		_client.bind_character_model(current_character_id, prov_id, mid)
