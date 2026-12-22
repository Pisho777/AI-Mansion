class_name ConversationPanel
extends PanelContainer

const BackendClientScript := preload("res://scripts/backend_client.gd")
const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")
const VNActivityStateScript := preload("res://scripts/ui/vn_activity_state.gd")
const VNPortraitScript := preload("res://scripts/ui/vn_portrait.gd")
const ActivityPanelScript := preload("res://scripts/ui/activity_panel.gd")

## Visual Novel conversation with an agent (VN-UI-01).
##
## The character is the protagonist: a large bottom-anchored portrait (2D art, else the
## live 3D chibi model, else a letter badge) stands over an elegant dialogue box that
## shows the current line (the reply streaming in with a light typewriter, or the
## Master's line). History is a toggle (log). Technical detail lives in a separate side
## drawer (ActivityPanel, "Atividade" / Ctrl+I) fed only by real bridge activity.
## Secondary actions (sessions, model, locate, go-to, orchestrate, reconnect, Gerenciar
## IAs, ⚙) sit in a compact "⋯" row. Conversations stay isolated per character/session;
## conversation and execution are independent (a working NPC may have no conversation).

signal input_focus_changed(active: bool)
signal panel_visibility_changed(is_open: bool)
signal open_character_settings_requested(character_id: String)
signal locate_agent_requested(payload: Dictionary)

const TYPE_CPS := 55.0
## The typewriter never lags the real text by more than this (seconds of backlog).
const TYPE_MAX_LAG_SEC := 0.8
const SUMMARY_REFETCH_DELAY := 0.6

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

## Real activity of the agent on screen (timeline + summary + live layer).
var activity = VNActivityStateScript.new()
var display_state: String = "idle"
var _activity_key: String = ""
var _summary_refetch_timer: float = -1.0
var _auto_open_activity_pending: bool = false

var portrait_rect: TextureRect # 2D portrait inside the VN portrait (kept for callers)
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
var log_btn: Button
var activity_btn: Button
var more_btn: Button

var providers_cache: Array = []
var _model_choices: Array = [] # Array of { providerConfigId, modelId, label }
## Discreet "Trabalhando em: <tarefa> · <ferramenta>" line (real task / tool only).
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

var portrait: Control # vn_portrait.gd
var activity_panel: PanelContainer # activity_panel.gd
var state_dot: Label
var state_label: Label
var speaker_label: Label
var line_label: Label
var line_scroll: ScrollContainer
var more_row: HFlowContainer

var _stage: Control
var _bottom_shade: TextureRect
var _dialogue_frame: PanelContainer
var _line_box: VBoxContainer
var _frame_style: StyleBoxFlat
var _log_open: bool = false

## Typewriter of the current line.
var _line_msg_id: String = ""
var _line_target: String = ""
var _line_shown: float = 0.0

## Incremental message log: message id -> {card, meta, body}. Rebuilt only on structure
## changes (load, switch, new message); streaming deltas touch one body label.
var _cards_by_msg_id: Dictionary = {}
var render_count: int = 0

var _current_approval_id: String = ""
var _building_done: bool = false

func _ready() -> void:
	name = "ConversationPanel"
	visible = false
	_build_ui()
	resized.connect(_layout_responsive_stage)
	call_deferred("_layout_responsive_stage")
	set_process(false)

# ============================================================================
# UI construction
# ============================================================================

func _build_ui() -> void:
	if _building_done:
		return
	_building_done = true

	# Full-rect transparent stage: the 3D mansion stays visible; only a soft bottom shade.
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	var backdrop_style := StyleBoxFlat.new()
	backdrop_style.bg_color = Color(0.031, 0.035, 0.047, 0.06)
	backdrop_style.set_content_margin_all(0)
	add_theme_stylebox_override("panel", backdrop_style)

	_stage = Control.new()
	_stage.name = "VNStage"
	_stage.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_stage.mouse_filter = Control.MOUSE_FILTER_PASS
	add_child(_stage)

	_bottom_shade = TextureRect.new()
	_bottom_shade.name = "VNBottomShade"
	_bottom_shade.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_bottom_shade.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_bottom_shade.stretch_mode = TextureRect.STRETCH_SCALE
	var grad := Gradient.new()
	grad.set_color(0, Color(0.02, 0.022, 0.03, 0.0))
	grad.set_color(1, Color(0.02, 0.022, 0.03, 0.30))
	var gtex := GradientTexture2D.new()
	gtex.gradient = grad
	gtex.fill_from = Vector2(0.5, 0.0)
	gtex.fill_to = Vector2(0.5, 1.0)
	gtex.width = 4
	gtex.height = 64
	_bottom_shade.texture = gtex
	_stage.add_child(_bottom_shade)

	portrait = VNPortraitScript.new()
	portrait.name = "VNPortrait"
	_stage.add_child(portrait)
	portrait.call("_build")
	portrait_rect = portrait.texture_rect
	avatar_badge = portrait.badge_label

	_build_dialogue_frame()

	activity_panel = ActivityPanelScript.new()
	activity_panel.visible = false
	_stage.add_child(activity_panel)
	activity_panel.close_requested.connect(func() -> void: set_activity_open(false))
	activity_panel.open_session_requested.connect(func(sid: String) -> void: open_for_session(sid, current_character_id))
	activity_panel.load_older_requested.connect(_on_load_older_requested)

func _build_dialogue_frame() -> void:
	_dialogue_frame = PanelContainer.new()
	_dialogue_frame.name = "VNDialogueFrame"
	_stage.add_child(_dialogue_frame)
	_frame_style = StyleBoxFlat.new()
	_frame_style.bg_color = Color(0.035, 0.038, 0.05, 0.86)
	_frame_style.border_color = Color(MansionNoirTheme.COLOR_ACCENT_MUTED, 0.55)
	_frame_style.set_border_width_all(1)
	_frame_style.set_corner_radius_all(14)
	_frame_style.content_margin_left = 22
	_frame_style.content_margin_right = 18
	_frame_style.content_margin_top = 12
	_frame_style.content_margin_bottom = 14
	_frame_style.shadow_color = Color(0.0, 0.0, 0.0, 0.35)
	_frame_style.shadow_size = 12
	_frame_style.shadow_offset = Vector2(0, 3)
	_frame_style.anti_aliasing = true
	_dialogue_frame.add_theme_stylebox_override("panel", _frame_style)

	var root := VBoxContainer.new()
	root.name = "VNDialogueColumn"
	root.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root.add_theme_constant_override("separation", 6)
	_dialogue_frame.add_child(root)

	# 1. Nameplate + discreet header actions
	var header := HBoxContainer.new()
	header.name = "VNHeader"
	header.add_theme_constant_override("separation", 8)
	root.add_child(header)

	header_avatar_badge = Label.new()
	header_avatar_badge.custom_minimum_size = Vector2(30, 30)
	header_avatar_badge.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	header_avatar_badge.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	header_avatar_badge.add_theme_font_size_override("font_size", 16)
	header_avatar_badge.add_theme_color_override("font_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	header_avatar_badge.visible = false
	header.add_child(header_avatar_badge)

	var name_col := VBoxContainer.new()
	name_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	name_col.add_theme_constant_override("separation", 0)
	header.add_child(name_col)

	var name_row := HBoxContainer.new()
	name_row.add_theme_constant_override("separation", 10)
	name_col.add_child(name_row)

	title_label = Label.new()
	title_label.name = "VNName"
	title_label.text = "Hermes"
	title_label.add_theme_font_size_override("font_size", 20)
	title_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	name_row.add_child(title_label)

	var state_box := HBoxContainer.new()
	state_box.add_theme_constant_override("separation", 4)
	state_box.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	name_row.add_child(state_box)
	state_dot = Label.new()
	state_dot.text = "●"
	state_dot.add_theme_font_size_override("font_size", 11)
	state_box.add_child(state_dot)
	state_label = Label.new()
	state_label.name = "VNStateLabel"
	state_label.text = "Disponível"
	state_label.add_theme_font_size_override("font_size", 12)
	state_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
	state_box.add_child(state_label)

	subtitle_label = Label.new()
	subtitle_label.text = "Conectando ao backend..."
	subtitle_label.clip_text = true
	subtitle_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	subtitle_label.add_theme_font_size_override("font_size", 11)
	subtitle_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_MUTED)
	name_col.add_child(subtitle_label)

	log_btn = _header_button("Histórico", "Mostrar todas as mensagens desta conversa [Ctrl+H]")
	log_btn.toggle_mode = true
	log_btn.toggled.connect(func(on: bool) -> void: set_log_open(on))
	header.add_child(log_btn)
	activity_btn = _header_button("Atividade", "Painel técnico: tarefa, ferramentas, arquivos e execução reais [Ctrl+I]")
	activity_btn.toggle_mode = true
	activity_btn.toggled.connect(func(on: bool) -> void: set_activity_open(on))
	header.add_child(activity_btn)
	more_btn = _header_button("⋯", "Sessões, modelo, localizar, orquestrar e outras ações")
	more_btn.toggle_mode = true
	more_btn.custom_minimum_size = Vector2(34, 28)
	more_btn.toggled.connect(func(on: bool) -> void:
		more_row.visible = on
		_layout_responsive_stage()
	)
	header.add_child(more_btn)
	close_btn = _header_button("✕", "Fechar conversa [ESC]")
	close_btn.custom_minimum_size = Vector2(30, 28)
	close_btn.pressed.connect(close_panel)
	header.add_child(close_btn)

	# 2. Secondary row ("⋯"): every management action keeps working, out of the way.
	more_row = HFlowContainer.new()
	more_row.name = "VNControlsFlow"
	more_row.visible = false
	more_row.add_theme_constant_override("h_separation", 6)
	more_row.add_theme_constant_override("v_separation", 4)
	root.add_child(more_row)

	backend_status_label = _small_label("Backend: Offline")
	agent_status_label = _small_label("Agente: Desconectado")
	operational_status_label = _small_label("Estado: Desconectado")
	var status_strip := HBoxContainer.new()
	status_strip.add_theme_constant_override("separation", 8)
	status_strip.add_child(backend_status_label)
	status_strip.add_child(agent_status_label)
	status_strip.add_child(operational_status_label)
	more_row.add_child(status_strip)

	character_selector = OptionButton.new()
	character_selector.custom_minimum_size = Vector2(112, 26)
	character_selector.clip_text = true
	character_selector.fit_to_longest_item = false
	character_selector.tooltip_text = "Alternar personagem da conversa"
	character_selector.item_selected.connect(_on_character_selected)
	_style_small(character_selector)
	more_row.add_child(character_selector)

	session_selector = OptionButton.new()
	session_selector.custom_minimum_size = Vector2(150, 26)
	session_selector.clip_text = true
	session_selector.fit_to_longest_item = false
	session_selector.tooltip_text = "Selecionar sessão de conversa"
	session_selector.item_selected.connect(_on_session_selected)
	_style_small(session_selector)
	more_row.add_child(session_selector)

	model_selector = OptionButton.new()
	model_selector.custom_minimum_size = Vector2(140, 26)
	model_selector.clip_text = true
	model_selector.fit_to_longest_item = false
	model_selector.tooltip_text = "Trocar modelo da conta conectada (preserva histórico)"
	model_selector.item_selected.connect(_on_model_selected)
	_style_small(model_selector)
	more_row.add_child(model_selector)

	new_session_btn = _row_button("+ Nova sessão", "Começar uma nova conversa")
	new_session_btn.pressed.connect(start_new_session)
	orchestrate_toggle = CheckButton.new()
	orchestrate_toggle.text = "Orquestrar"
	orchestrate_toggle.tooltip_text = "Quando ativo, Hermes planeja e delega tarefas no OrchestratorEngine."
	orchestrate_toggle.add_theme_font_size_override("font_size", 12)
	orchestrate_toggle.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
	more_row.add_child(orchestrate_toggle)
	locate_btn = _row_button("◎ Localizar", "Focar a câmera nesta personagem na mansão")
	locate_btn.pressed.connect(func() -> void: _emit_locate_request("focus"))
	teleport_btn = _row_button("➤ Ir até", "Teletransportar o Master para perto desta personagem")
	teleport_btn.pressed.connect(func() -> void: _emit_locate_request("teleport"))
	reconnect_btn = _row_button("Reconectar", "Reconectar o agente")
	reconnect_btn.pressed.connect(_on_reconnect_pressed)
	manage_ai_btn = _row_button("Gerenciar IAs", "Abrir Central de Provedores, Contas, Modelos e Limites")
	manage_ai_btn.pressed.connect(func() -> void: open_character_settings_requested.emit(current_character_id))
	settings_btn = _row_button("⚙", "Configurações de IA / Central do Master")
	settings_btn.pressed.connect(func() -> void: open_character_settings_requested.emit(current_character_id))

	actions_menu_btn = MenuButton.new()
	actions_menu_btn.text = "Mais ▾"
	actions_menu_btn.flat = true
	actions_menu_btn.tooltip_text = "Ações da conversa"
	actions_menu_btn.add_theme_font_size_override("font_size", 12)
	var popup := actions_menu_btn.get_popup()
	popup.add_item("Reconectar agente", 1)
	popup.add_item("Atualizar histórico", 2)
	popup.add_item("Abrir Central [TAB]", 3)
	popup.id_pressed.connect(_on_actions_menu_id)
	more_row.add_child(actions_menu_btn)

	# 3. Real work line, errors and locate feedback (only when there is something real)
	tool_activity_label = Label.new()
	tool_activity_label.name = "VNWorkLine"
	tool_activity_label.visible = false
	tool_activity_label.clip_text = true
	tool_activity_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	tool_activity_label.mouse_filter = Control.MOUSE_FILTER_STOP
	tool_activity_label.add_theme_font_size_override("font_size", 12)
	tool_activity_label.add_theme_color_override("font_color", MansionNoirTheme.STATUS_INFO)
	tool_activity_label.gui_input.connect(func(ev: InputEvent) -> void:
		if ev is InputEventMouseButton and ev.pressed and ev.button_index == MOUSE_BUTTON_LEFT:
			set_activity_open(true)
	)
	root.add_child(tool_activity_label)

	error_banner_label = Label.new()
	error_banner_label.visible = false
	error_banner_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	error_banner_label.add_theme_font_size_override("font_size", 12)
	error_banner_label.add_theme_color_override("font_color", MansionNoirTheme.STATUS_ERROR)
	root.add_child(error_banner_label)

	locate_feedback_label = Label.new()
	locate_feedback_label.visible = false
	locate_feedback_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	locate_feedback_label.add_theme_font_size_override("font_size", 11)
	root.add_child(locate_feedback_label)

	# 4. The current line (VN): speaker + text with typewriter; click / Space skips.
	_line_box = VBoxContainer.new()
	_line_box.name = "VNLine"
	_line_box.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_line_box.add_theme_constant_override("separation", 2)
	_line_box.mouse_filter = Control.MOUSE_FILTER_STOP
	_line_box.gui_input.connect(_on_line_gui_input)
	root.add_child(_line_box)

	speaker_label = Label.new()
	speaker_label.name = "VNSpeaker"
	speaker_label.add_theme_font_size_override("font_size", 12)
	speaker_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_MUTED)
	speaker_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_line_box.add_child(speaker_label)

	line_scroll = ScrollContainer.new()
	line_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	line_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	line_scroll.mouse_filter = Control.MOUSE_FILTER_PASS
	_line_box.add_child(line_scroll)

	line_label = Label.new()
	line_label.name = "VNLineText"
	line_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	line_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	line_label.visible_characters_behavior = TextServer.VC_CHARS_AFTER_SHAPING
	line_label.mouse_filter = Control.MOUSE_FILTER_PASS
	line_label.add_theme_font_size_override("font_size", 17)
	line_label.add_theme_constant_override("line_spacing", 4)
	line_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	line_scroll.add_child(line_label)
	line_scroll.gui_input.connect(_on_line_gui_input)

	# 5. History (log): every message of the session, hidden behind the "Histórico" toggle.
	messages_scroll = ScrollContainer.new()
	messages_scroll.name = "VNLog"
	messages_scroll.visible = false
	messages_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	messages_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	messages_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	root.add_child(messages_scroll)
	messages_vbox = VBoxContainer.new()
	messages_vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	messages_vbox.add_theme_constant_override("separation", 8)
	messages_scroll.add_child(messages_vbox)

	# 6. Human-in-the-loop approval (only approvals of the agent on screen)
	approval_card = PanelContainer.new()
	approval_card.name = "VNApproval"
	approval_card.visible = false
	var app_style := StyleBoxFlat.new()
	app_style.bg_color = Color(MansionNoirTheme.STATUS_WARNING, 0.10)
	app_style.border_color = Color(MansionNoirTheme.STATUS_WARNING, 0.55)
	app_style.set_border_width_all(1)
	app_style.border_width_left = 3
	app_style.set_corner_radius_all(8)
	app_style.set_content_margin_all(8)
	approval_card.add_theme_stylebox_override("panel", app_style)
	root.add_child(approval_card)
	var app_box := HBoxContainer.new()
	app_box.add_theme_constant_override("separation", 10)
	approval_card.add_child(app_box)
	var app_text := VBoxContainer.new()
	app_text.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	app_text.add_theme_constant_override("separation", 2)
	app_box.add_child(app_text)
	approval_title_label = Label.new()
	approval_title_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	approval_title_label.add_theme_font_size_override("font_size", 12)
	approval_title_label.add_theme_color_override("font_color", MansionNoirTheme.STATUS_WARNING)
	app_text.add_child(approval_title_label)
	approval_preview_label = Label.new()
	approval_preview_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	approval_preview_label.max_lines_visible = 3
	approval_preview_label.add_theme_font_size_override("font_size", 12)
	approval_preview_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	app_text.add_child(approval_preview_label)
	var app_btns := HBoxContainer.new()
	app_btns.add_theme_constant_override("separation", 6)
	app_btns.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	app_box.add_child(app_btns)
	approve_once_btn = Button.new()
	approve_once_btn.text = "Aprovar (1x)"
	MansionNoirTheme.apply_button_variant(approve_once_btn, "primary")
	approve_once_btn.pressed.connect(func() -> void: _submit_approval("approve"))
	app_btns.add_child(approve_once_btn)
	approve_always_btn = Button.new()
	approve_always_btn.text = "Sempre"
	MansionNoirTheme.apply_button_variant(approve_always_btn, "secondary")
	approve_always_btn.pressed.connect(func() -> void: _submit_approval("approve_always"))
	app_btns.add_child(approve_always_btn)
	deny_approval_btn = Button.new()
	deny_approval_btn.text = "Negar"
	MansionNoirTheme.apply_button_variant(deny_approval_btn, "danger")
	deny_approval_btn.pressed.connect(func() -> void: _submit_approval("reject"))
	app_btns.add_child(deny_approval_btn)

	# 7. Integrated composer
	var composer := HBoxContainer.new()
	composer.name = "VNComposer"
	composer.add_theme_constant_override("separation", 8)
	root.add_child(composer)

	message_input = TextEdit.new()
	message_input.custom_minimum_size = Vector2(0, 44)
	message_input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	message_input.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	message_input.placeholder_text = "Responder a Hermes…  (Enter envia · Shift+Enter quebra linha)"
	message_input.add_theme_stylebox_override("normal", MansionNoirTheme.make_input_style(8))
	var focus_style := MansionNoirTheme.make_input_style(8)
	focus_style.border_color = Color(MansionNoirTheme.COLOR_ACCENT_PRIMARY, 0.6)
	message_input.add_theme_stylebox_override("focus", focus_style)
	message_input.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	message_input.add_theme_color_override("font_placeholder_color", MansionNoirTheme.COLOR_TEXT_MUTED)
	message_input.add_theme_font_size_override("font_size", 14)
	message_input.focus_entered.connect(func() -> void: input_focus_changed.emit(true))
	message_input.focus_exited.connect(func() -> void: input_focus_changed.emit(false))
	message_input.text_changed.connect(_adjust_composer_height)
	message_input.gui_input.connect(_on_message_input_gui)
	composer.add_child(message_input)

	var btn_col := HBoxContainer.new()
	btn_col.add_theme_constant_override("separation", 6)
	btn_col.size_flags_vertical = Control.SIZE_SHRINK_END
	composer.add_child(btn_col)
	send_btn = Button.new()
	send_btn.text = "Enviar"
	send_btn.custom_minimum_size = Vector2(84, 30)
	MansionNoirTheme.apply_button_variant(send_btn, "primary")
	send_btn.pressed.connect(_on_send_pressed)
	cancel_btn = Button.new()
	cancel_btn.text = "Cancelar"
	cancel_btn.custom_minimum_size = Vector2(84, 30)
	cancel_btn.disabled = true
	cancel_btn.visible = false
	cancel_btn.add_theme_font_size_override("font_size", 12)
	MansionNoirTheme.apply_button_variant(cancel_btn, "danger")
	cancel_btn.pressed.connect(cancel_active_turn)
	btn_col.add_child(cancel_btn)
	btn_col.add_child(send_btn)

func _header_button(text: String, tip: String) -> Button:
	var b := Button.new()
	b.text = text
	b.tooltip_text = tip
	b.focus_mode = Control.FOCUS_NONE
	b.custom_minimum_size = Vector2(0, 28)
	b.add_theme_font_size_override("font_size", 12)
	MansionNoirTheme.apply_button_variant(b, "ghost")
	b.add_theme_color_override("font_pressed_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	return b

func _row_button(text: String, tip: String) -> Button:
	var b := Button.new()
	b.text = text
	b.tooltip_text = tip
	b.custom_minimum_size = Vector2(0, 26)
	b.add_theme_font_size_override("font_size", 12)
	MansionNoirTheme.apply_button_variant(b, "ghost")
	more_row.add_child(b)
	return b

func _small_label(text: String) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", 11)
	l.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
	return l

func _style_small(ob: OptionButton) -> void:
	ob.add_theme_font_size_override("font_size", 12)
	MansionNoirTheme.apply_button_variant(ob, "secondary")

# ============================================================================
# Layout
# ============================================================================

func _layout_responsive_stage() -> void:
	if _dialogue_frame == null:
		return
	var vp := get_viewport_rect().size
	if vp.x <= 0.0 or vp.y <= 0.0:
		vp = Vector2(1280.0, 720.0)

	var m := 16.0 if vp.x >= 960.0 else 8.0
	var top_margin := 52.0 if vp.y >= 600.0 else 40.0
	var drawer_open := activity_panel != null and activity_panel.visible
	var compact := vp.x < 980.0
	var drawer_w := 0.0
	if drawer_open:
		drawer_w = (vp.x - m * 2.0) if compact else clampf(vp.x * 0.27, 320.0, 440.0)
		activity_panel.position = Vector2(vp.x - m - drawer_w, top_margin)
		activity_panel.size = Vector2(drawer_w, vp.y - top_margin - m)

	var right_edge := vp.x - m
	if drawer_open and not compact:
		right_edge -= drawer_w + 10.0
	var avail_w := maxf(300.0, right_edge - m)
	var box_w := minf(avail_w, 1180.0)
	var extra_h := 34.0 if more_row != null and more_row.visible else 0.0
	var max_h := maxf(220.0, vp.y - top_margin - m)
	var box_h: float
	if _log_open:
		box_h = clampf(vp.y * 0.64, minf(320.0, max_h), minf(700.0, max_h))
	else:
		box_h = clampf(vp.y * 0.35 + extra_h, minf(250.0, max_h), minf(400.0 + extra_h, max_h))
	var pos_x := floorf(m + (avail_w - box_w) * 0.5)
	var pos_y := floorf(vp.y - box_h - m)
	_dialogue_frame.position = Vector2(pos_x, pos_y)
	_dialogue_frame.size = Vector2(box_w, box_h)

	_bottom_shade.position = Vector2(0.0, vp.y * 0.45)
	_bottom_shade.size = Vector2(vp.x, vp.y * 0.55)

	# Portrait: bottom-anchored, standing over the box (its lower part tucks behind it).
	var show_portrait := vp.y >= 480.0 and box_w >= 560.0 and not (compact and drawer_open)
	if portrait != null:
		portrait.visible = show_portrait
		if show_portrait:
			var bottom := pos_y + box_h * 0.42
			var p_h := clampf(vp.y * 0.64, 240.0, 780.0)
			var top := maxf(top_margin, bottom - p_h)
			p_h = bottom - top
			var p_w := p_h * 0.66
			portrait.position = Vector2(pos_x + 6.0, top)
			portrait.size = Vector2(p_w, p_h)
			# The dialogue text never runs under the visible portrait column.
		if header_avatar_badge != null:
			header_avatar_badge.visible = not show_portrait

	if visible:
		call_deferred("_scroll_to_bottom")

func _adjust_composer_height() -> void:
	if message_input == null:
		return
	var line_cnt := maxi(1, message_input.get_line_count())
	var h := clampf(30.0 + float(line_cnt) * 18.0, 44.0, 104.0)
	message_input.custom_minimum_size = Vector2(0, h)

func set_log_open(on: bool) -> void:
	_log_open = on
	if log_btn != null and log_btn.button_pressed != on:
		log_btn.set_pressed_no_signal(on)
	messages_scroll.visible = on
	_line_box.visible = not on
	if on:
		_render_messages()
	_layout_responsive_stage()

func is_log_open() -> bool:
	return _log_open

func set_activity_open(on: bool) -> void:
	if activity_btn != null and activity_btn.button_pressed != on:
		activity_btn.set_pressed_no_signal(on)
	activity_panel.visible = on
	if on:
		_push_activity_panel()
	_refresh_activity_btn()
	_layout_responsive_stage()

func is_activity_open() -> bool:
	return activity_panel != null and activity_panel.visible

func _refresh_activity_btn() -> void:
	if activity_btn == null:
		return
	# Discreet highlight when there is real work to follow and the drawer is closed.
	var highlight := activity.has_work() and not is_activity_open()
	activity_btn.text = "● Atividade" if highlight else "Atividade"
	activity_btn.add_theme_color_override("font_color", MansionNoirTheme.STATUS_INFO if highlight else MansionNoirTheme.COLOR_TEXT_SECONDARY)

func _on_actions_menu_id(id: int) -> void:
	if id == 1:
		_on_reconnect_pressed()
	elif id == 2:
		if _client != null and _client.is_backend_connected:
			_client.fetch_sessions(current_character_id)
			if current_session_id != "":
				_client.fetch_session_messages(current_session_id)
			_fetch_activity(true)
	elif id == 3:
		open_character_settings_requested.emit(current_character_id)

# ============================================================================
# Backend binding & opening
# ============================================================================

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
	if client.has_signal("activity_appended"):
		client.activity_appended.connect(_on_activity_appended)
		client.activity_loaded.connect(_on_activity_loaded)
		client.activity_summary_loaded.connect(_on_activity_summary_loaded)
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
	if character_id != "" and character_id != current_character_id:
		current_character_id = character_id
		if not _session_belongs_to(current_session_id, character_id):
			current_session_id = ""
	_on_target_changed()
	_show_panel()

func _session_belongs_to(session_id: String, character_id: String) -> bool:
	for s in sessions_by_character.get(character_id, []):
		if s is Dictionary and BackendClientScript.safe_str(s, "id") == session_id:
			return true
	return false

## Opens the conversation with an employee from the office roster. `session_id` may be empty:
## the employee may be working (an orchestrated task runs on an adapter session that is not a
## conversation). No conversation is invented: the real task/tool is shown from the activity
## summary, and the conversation is created, bound to this profile, with the first message.
func open_for_profile(entry: Dictionary, session_id: String = "") -> void:
	current_profile = entry.duplicate(true)
	_queued_prompt = ""
	_hide_error()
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
	_on_target_changed()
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
	set_process(true)
	_layout_responsive_stage()
	panel_visibility_changed.emit(true)
	_select_character_in_dropdown(current_character_id)
	_refresh_status_header()
	if _client != null and _client.is_backend_connected:
		_client.fetch_sessions(current_character_id)
		_client.fetch_providers()
	_render_session_selector()
	_render_messages()
	if portrait != null:
		portrait.set_active(true)
	message_input.grab_focus()

## Opens the panel focused on one exact conversation (a world bot = one session).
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
	_refresh_status_header()
	if _client != null and _client.is_backend_connected:
		_client.fetch_session_messages(session_id)

func close_panel() -> void:
	show_locate_feedback(true, "")
	if message_input != null and message_input.has_focus():
		message_input.release_focus()
	input_focus_changed.emit(false)
	visible = false
	set_process(false)
	if portrait != null:
		portrait.set_active(false)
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

## Panel shortcuts (work while typing): Ctrl+I technical panel, Ctrl+H history;
## Space skips the typewriter when the composer is not focused.
func _input(event: InputEvent) -> void:
	if not visible or not (event is InputEventKey):
		return
	var key := event as InputEventKey
	if not key.pressed or key.echo:
		return
	if key.ctrl_pressed and key.keycode == KEY_I:
		set_activity_open(not is_activity_open())
		get_viewport().set_input_as_handled()
	elif key.ctrl_pressed and key.keycode == KEY_H:
		set_log_open(not _log_open)
		get_viewport().set_input_as_handled()
	elif key.keycode == KEY_SPACE and not key.ctrl_pressed and is_typing() and (message_input == null or not message_input.has_focus()):
		skip_typewriter()
		get_viewport().set_input_as_handled()

func _on_line_gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT and is_typing():
		skip_typewriter()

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
	_hide_error()
	current_session_id = ""
	show_locate_feedback(true, "")
	_on_target_changed()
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
	activity.reset_live()
	_render_messages()
	_refresh_status_header()
	if _client != null and current_session_id != "":
		_client.fetch_session_messages(current_session_id)

func _on_backend_connection_changed(connected: bool, reason: String) -> void:
	if not connected:
		_show_error("Conexão com o backend perdida (%s). Reconectando..." % reason)
	else:
		_hide_error()
		if _client != null and (visible or current_profile.is_empty()):
			_client.fetch_sessions(current_character_id)
		if visible:
			# Catch up with what happened while offline (sinceSequence = last seen).
			_fetch_activity(false)
	_refresh_status_header()

# ============================================================================
# Activity (observability)
# ============================================================================

func _activity_query() -> Dictionary:
	var pid := _profile_id()
	if pid != "":
		return {"profileId": pid}
	return {"characterId": current_character_id}

func _activity_key_for(query: Dictionary) -> String:
	var pid := str(query.get("profileId", ""))
	if pid != "":
		return "p:" + pid
	return "c:" + str(query.get("characterId", ""))

func _on_target_changed() -> void:
	var key := _activity_key_for(_activity_query())
	if key != _activity_key:
		_activity_key = key
		activity.reset()
		_auto_open_activity_pending = true
	else:
		activity.reset_live()
	_fetch_activity(false)
	_refresh_vn_state(true)

## Summary + timeline of the agent on screen. full=false continues from the last sequence.
func _fetch_activity(full: bool) -> void:
	if _client == null or not _client.is_backend_connected or not _client.has_method("fetch_activity_summary"):
		return
	var q := _activity_query()
	_client.fetch_activity_summary(q)
	var page := q.duplicate()
	page["limit"] = 100
	if not full and activity.latest_sequence > 0:
		page["sinceSequence"] = activity.latest_sequence
	_client.fetch_activity(page)

func _on_load_older_requested() -> void:
	if _client == null or not _client.is_backend_connected or activity.oldest_sequence <= 1:
		return
	var page := _activity_query()
	page["beforeSequence"] = activity.oldest_sequence
	page["limit"] = 100
	_client.fetch_activity(page)

func _event_is_for_agent(ev: Dictionary) -> bool:
	var pid := _profile_id()
	if pid != "":
		return BackendClientScript.safe_str(ev, "profileId") == pid
	var cid := BackendClientScript.safe_str(ev, "characterId")
	return cid != "" and cid == current_character_id

func _on_activity_appended(ev: Dictionary) -> void:
	if not visible or not _event_is_for_agent(ev):
		return
	if activity.apply_activity_event(ev):
		_summary_refetch_timer = SUMMARY_REFETCH_DELAY
		_refresh_vn_state(true)

func _on_activity_loaded(query: Dictionary, events: Array, _latest_sequence: int) -> void:
	if _activity_key_for(query) != _activity_key:
		return
	if activity.add_events(events) > 0 or not activity.activity_available:
		activity.activity_available = true
		_refresh_vn_state(true)

func _on_activity_summary_loaded(query: Dictionary, summary: Dictionary) -> void:
	if _activity_key_for(query) != _activity_key:
		return
	activity.set_summary(summary)
	var empty_conversation := (messages_by_session.get(current_session_id, []) as Array).is_empty()
	if _auto_open_activity_pending and visible:
		_auto_open_activity_pending = false
		# A working NPC without conversation: show what it is really doing right away.
		if activity.has_work() and empty_conversation and not is_activity_open():
			set_activity_open(true)
	_refresh_vn_state(true)
	_refresh_approval_card()

func _process(delta: float) -> void:
	if _summary_refetch_timer > 0.0:
		_summary_refetch_timer -= delta
		if _summary_refetch_timer <= 0.0 and _client != null and _client.is_backend_connected:
			_client.fetch_activity_summary(_activity_query())
	_advance_typewriter(delta)

## Real display state -> name-row label, portrait clip, work line, technical drawer.
func _refresh_vn_state(push_panel: bool = false) -> void:
	var ch := _get_status_source()
	var backend_ok := _client != null and _client.is_backend_connected
	var agent_ok := BackendClientScript.safe_bool(ch, "connected", false) and (backend_ok or _client == null)
	var has_conv := not (messages_by_session.get(current_session_id, []) as Array).is_empty()
	var new_state: String = activity.display_state(agent_ok, _approvals_for_current().size(), has_conv)
	var changed := new_state != display_state
	display_state = new_state
	var col: Color = VNActivityStateScript.state_color(new_state)
	if state_dot != null:
		state_dot.add_theme_color_override("font_color", col)
		var txt: String = VNActivityStateScript.state_label(new_state)
		if activity.is_stale():
			txt += " · desatualizado"
		state_label.text = txt
	if portrait != null:
		portrait.set_display_state(new_state)
	_refresh_work_line()
	_refresh_activity_btn()
	if push_panel or changed:
		_push_activity_panel()

func _refresh_work_line() -> void:
	if tool_activity_label == null:
		return
	var task: Dictionary = activity.current_task()
	var tool: Dictionary = activity.active_tool()
	var text := ""
	if not task.is_empty():
		text = "Trabalhando em: %s" % BackendClientScript.safe_str(task, "title", "tarefa")
		if not tool.is_empty():
			text += " · %s" % BackendClientScript.safe_str(tool, "name")
	elif not tool.is_empty():
		text = "Usando: %s" % BackendClientScript.safe_str(tool, "name")
	elif not current_profile.is_empty() and BackendClientScript.safe_str(current_profile, "activeTaskTitle") != "":
		# Presence roster only: the office says so, no activity event backs it.
		text = "Trabalhando em: %s  (inferido)" % BackendClientScript.safe_str(current_profile, "activeTaskTitle")
	if display_state == "waiting_approval" and text != "":
		text += "  · aguardando aprovação"
	tool_activity_label.text = ("⚙ " + text) if text != "" else ""
	tool_activity_label.tooltip_text = "Abrir o painel técnico (Ctrl+I)"
	tool_activity_label.visible = text != ""

func _push_activity_panel() -> void:
	if activity_panel == null:
		return
	var sess := _current_session_dict()
	activity_panel.set_data(activity, {
		"agent_name": _get_current_character_name(),
		"display_state": display_state,
		"session_id": current_session_id,
		"session_title": BackendClientScript.safe_str(sess, "title", "Sessão"),
		"message_count": (messages_by_session.get(current_session_id, []) as Array).size(),
		"approvals": _approvals_for_current(),
		"presence_task": BackendClientScript.safe_str(current_profile, "activeTaskTitle"),
	})

func _current_session_dict() -> Dictionary:
	for s in sessions_by_character.get(current_character_id, []):
		if s is Dictionary and BackendClientScript.safe_str(s, "id") == current_session_id:
			return s
	return {}

# ============================================================================
# Backend events
# ============================================================================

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
		_refresh_status_header()
		if _queued_prompt != "":
			var queued := _queued_prompt
			_queued_prompt = ""
			send_prompt(queued)

func _on_messages_loaded(session_id: String, messages: Array) -> void:
	var list := messages.duplicate(true)
	# Keep a reply that is still streaming locally (the loaded page may predate it).
	for raw in messages_by_session.get(session_id, []):
		if raw is Dictionary and BackendClientScript.safe_str(raw, "status") == "streaming":
			var mid := BackendClientScript.safe_str(raw, "id")
			var present := false
			for m in list:
				if m is Dictionary and BackendClientScript.safe_str(m, "id") == mid:
					present = true
					break
			if not present:
				list.append(raw)
	messages_by_session[session_id] = list
	if session_id == current_session_id:
		_render_messages()
		_refresh_vn_state()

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
		if sess_id == current_session_id:
			activity.turn_accepted()
	elif orchestrated:
		_client.fetch_session_messages(sess_id)
	if sess_id == current_session_id:
		_render_messages()
		_refresh_vn_state()
	_refresh_controls()

func _on_turn_cancel_finished(session_id: String, result: Dictionary) -> void:
	var status := BackendClientScript.safe_str(result, "status")
	if status == "cancelled" and session_id == active_turn_session_id:
		_update_message_status(session_id, active_assistant_message_id, "interrupted", "")
		var mid := active_assistant_message_id
		active_turn_session_id = ""
		active_assistant_message_id = ""
		if session_id == current_session_id:
			activity.apply_conversation_envelope("run.cancelled", {})
			_update_message_view(session_id, mid, false)
			_refresh_vn_state()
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
	# not write on this one. Execution of this agent arrives through activity.appended.
	var is_own_event := sess_id != "" and sess_id == current_session_id
	if is_own_event and (ev_type.begins_with("message.") or ev_type.begins_with("tool.") or ev_type.begins_with("run.")):
		activity.apply_conversation_envelope(ev_type, payload)

	if ev_type == "agent.connected" or ev_type == "agent.disconnected" or ev_type == "agent.status_changed":
		_refresh_status_header()
	elif ev_type == "message.delta" and sess_id != "":
		var accumulated := BackendClientScript.safe_str(payload, "accumulatedText")
		var delta_text := BackendClientScript.safe_str(payload, "delta")
		var target_msg_id := msg_id if msg_id != "" else active_assistant_message_id
		var resolved_id := _append_or_set_stream_text(sess_id, target_msg_id, accumulated, delta_text)
		if is_own_event:
			_update_message_view(sess_id, resolved_id, true)
			if display_state != "responding":
				_refresh_vn_state()
	elif ev_type == "message.completed" and sess_id != "":
		var final_content := BackendClientScript.safe_str(payload, "content")
		var target_id := msg_id if msg_id != "" else active_assistant_message_id
		var done_id := _update_message_status(sess_id, target_id, "completed", "", final_content)
		if sess_id == active_turn_session_id:
			active_turn_session_id = ""
			active_assistant_message_id = ""
		if is_own_event:
			_update_message_view(sess_id, done_id, true)
			_refresh_vn_state()
		_refresh_controls()
	elif ev_type == "tool.started" or ev_type == "tool.completed" or ev_type == "tool.failed":
		if is_own_event:
			_refresh_vn_state(true)
	elif ev_type == "run.started":
		if is_own_event:
			_refresh_vn_state()
	elif ev_type == "run.completed":
		var rid := ""
		if sess_id == active_turn_session_id:
			rid = _update_message_status(sess_id, active_assistant_message_id, "completed", "")
			active_turn_session_id = ""
			active_assistant_message_id = ""
		if is_own_event:
			if rid != "":
				_update_message_view(sess_id, rid, true)
			_refresh_vn_state()
		_refresh_controls()
	elif ev_type == "run.cancelled":
		var cancelled_id := ""
		if sess_id != "":
			cancelled_id = _update_message_status(sess_id, msg_id if msg_id != "" else active_assistant_message_id, "interrupted", "")
		if sess_id == active_turn_session_id:
			active_turn_session_id = ""
			active_assistant_message_id = ""
		if is_own_event:
			if cancelled_id != "":
				_update_message_view(sess_id, cancelled_id, false)
			_refresh_vn_state()
		_refresh_controls()
	elif ev_type == "run.failed":
		var err_msg := BackendClientScript.safe_str(payload, "error", "Falha durante a execução.")
		var failed_id := ""
		if sess_id != "":
			failed_id = _update_message_status(sess_id, msg_id if msg_id != "" else active_assistant_message_id, "error", err_msg)
		if sess_id == active_turn_session_id:
			active_turn_session_id = ""
			active_assistant_message_id = ""
		if is_own_event:
			_show_error(err_msg)
			if failed_id != "":
				_update_message_view(sess_id, failed_id, false)
			_refresh_vn_state(true)
		_refresh_controls()

func _on_approval_requested(ap: Dictionary) -> void:
	var aid := BackendClientScript.safe_str(ap, "id")
	if aid == "":
		return
	pending_approvals_by_id[aid] = ap
	# Never opens by itself: the CEO decides routine tools and the Central lists the rest.
	_refresh_approval_card()
	if visible:
		_refresh_vn_state(true)

func _on_approval_resolved(res: Dictionary) -> void:
	var aid := BackendClientScript.safe_str(res, "approvalId")
	pending_approvals_by_id.erase(aid)
	_refresh_approval_card()
	if visible:
		_refresh_vn_state(true)

func _on_request_error(_action: String, code: String, message: String, _status_code: int) -> void:
	if _action == "fetch_activity" or _action == "fetch_activity_summary":
		# Observability is optional: an older bridge without /v1/activity is "indisponível",
		# never an error over the conversation.
		if not activity.summary_loaded:
			activity.activity_available = false
			_refresh_vn_state(true)
		return
	_show_error("%s: %s" % [code, message])
	if _action == "create_session" and _queued_prompt != "":
		message_input.text = _queued_prompt
		_queued_prompt = ""
	if active_turn_session_id != "" and _action == "send_message":
		active_turn_session_id = ""
		active_assistant_message_id = ""
		activity.reset_live()
		_refresh_vn_state()
	_refresh_controls()

func _submit_approval(decision: String) -> void:
	if _client == null or _current_approval_id == "":
		return
	var ap: Dictionary = pending_approvals_by_id.get(_current_approval_id, {})
	var adapter_id := BackendClientScript.safe_str(ap, "agentId")
	_client.resolve_approval(_current_approval_id, decision, "Master decision via Godot", adapter_id)

# ============================================================================
# Data helpers
# ============================================================================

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

## Returns the id of the message that received the text.
func _append_or_set_stream_text(session_id: String, message_id: String, full_text: String, delta_text: String) -> String:
	var list: Array = messages_by_session.get(session_id, [])
	for i in range(list.size()):
		var item: Dictionary = list[i]
		if BackendClientScript.safe_str(item, "id") == message_id or (message_id == "" and BackendClientScript.safe_str(item, "status") == "streaming"):
			item["content"] = full_text if full_text != "" else (BackendClientScript.safe_str(item, "content") + delta_text)
			item["status"] = "streaming"
			list[i] = item
			messages_by_session[session_id] = list
			return BackendClientScript.safe_str(item, "id")
	var new_id := message_id if message_id != "" else ("stream_%d" % list.size())
	list.append({
		"id": new_id,
		"role": "assistant",
		"content": full_text if full_text != "" else delta_text,
		"status": "streaming",
	})
	messages_by_session[session_id] = list
	return new_id

## Returns the id of the updated message ("" when none matched).
func _update_message_status(session_id: String, message_id: String, new_status: String, err_detail: String, override_content: String = "") -> String:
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
			return BackendClientScript.safe_str(item, "id")
	return ""

func _find_message(session_id: String, message_id: String) -> Dictionary:
	for raw in messages_by_session.get(session_id, []):
		if raw is Dictionary and BackendClientScript.safe_str(raw, "id") == message_id:
			return raw
	return {}

func _approvals_for_current() -> Array:
	var out: Array = []
	var exec_sid := BackendClientScript.safe_str(activity.current_execution(), "executionSessionId")
	var summary_ids := {}
	for raw in activity.pending_approvals():
		if raw is Dictionary:
			summary_ids[BackendClientScript.safe_str(raw, "approvalId")] = true
	for aid in pending_approvals_by_id.keys():
		var ap: Dictionary = pending_approvals_by_id[aid]
		var sid := BackendClientScript.safe_str(ap, "sessionId")
		var cid := BackendClientScript.safe_str(ap, "characterId")
		var mine := false
		if summary_ids.has(str(aid)):
			mine = true
		elif sid != "":
			mine = (sid == current_session_id and current_session_id != "") or (exec_sid != "" and sid == exec_sid)
		else:
			mine = cid != "" and cid == current_character_id and current_profile.is_empty()
		if mine:
			out.append(ap)
	return out

# ============================================================================
# Rendering: current line (typewriter) + history log (incremental)
# ============================================================================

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
		if BackendClientScript.safe_str(characters[i], "id") == cid and i < character_selector.item_count:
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

## Full rebuild of the log (structure changes only) + the current line without animation.
func _render_messages(animate_line: bool = false) -> void:
	if messages_vbox == null:
		return
	render_count += 1
	for child in messages_vbox.get_children():
		messages_vbox.remove_child(child)
		child.queue_free()
	_cards_by_msg_id.clear()

	var list: Array = messages_by_session.get(current_session_id, [])
	if list.is_empty():
		var empty_lbl := Label.new()
		empty_lbl.text = _empty_conversation_text()
		empty_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		empty_lbl.add_theme_font_size_override("font_size", 13)
		empty_lbl.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
		messages_vbox.add_child(empty_lbl)
	else:
		for raw_m in list:
			if raw_m is Dictionary:
				_add_message_card(raw_m)
	_update_line(animate_line)
	if _log_open:
		call_deferred("_scroll_to_bottom")

func _empty_conversation_text() -> String:
	return "Ainda não há conversa com %s. Escreva para começar." % _get_current_character_name()

func _add_message_card(m: Dictionary) -> void:
	var role := BackendClientScript.safe_str(m, "role", "assistant")
	var status := BackendClientScript.safe_str(m, "status", "completed")
	var card := PanelContainer.new()
	card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var st := StyleBoxFlat.new()
	var accent := MansionNoirTheme.COLOR_ACCENT_PRIMARY
	if status == "error":
		accent = MansionNoirTheme.STATUS_ERROR
	elif role == "user":
		accent = MansionNoirTheme.STATUS_INFO
	st.bg_color = Color(MansionNoirTheme.COLOR_SURFACE_SECONDARY, 0.55) if role == "user" else Color(MansionNoirTheme.COLOR_SURFACE_PRIMARY, 0.45)
	st.border_color = Color(accent, 0.7)
	st.border_width_left = 2
	st.set_corner_radius_all(6)
	st.content_margin_left = 12
	st.content_margin_right = 10
	st.content_margin_top = 6
	st.content_margin_bottom = 8
	card.add_theme_stylebox_override("panel", st)

	var inner := VBoxContainer.new()
	inner.add_theme_constant_override("separation", 2)
	card.add_child(inner)
	var meta := Label.new()
	meta.add_theme_font_size_override("font_size", 11)
	meta.add_theme_color_override("font_color", Color(accent, 0.95))
	inner.add_child(meta)
	var body_lbl := Label.new()
	body_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	body_lbl.add_theme_font_size_override("font_size", 14)
	body_lbl.add_theme_constant_override("line_spacing", 3)
	body_lbl.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	inner.add_child(body_lbl)

	for raw_att in BackendClientScript.safe_array(m, "attachments"):
		if raw_att is Dictionary:
			var att: Dictionary = raw_att
			var att_lbl := Label.new()
			att_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			att_lbl.text = "Entrega: %s [%s]" % [
				BackendClientScript.safe_str(att, "name", "arquivo"),
				BackendClientScript.safe_str(att, "status", "produced"),
			]
			att_lbl.add_theme_font_size_override("font_size", 11)
			att_lbl.add_theme_color_override("font_color", MansionNoirTheme.STATUS_INFO)
			inner.add_child(att_lbl)

	messages_vbox.add_child(card)
	var mid := BackendClientScript.safe_str(m, "id")
	var entry := {"card": card, "meta": meta, "body": body_lbl, "style": st}
	if mid != "":
		_cards_by_msg_id[mid] = entry
	_fill_card(entry, m)

func _fill_card(entry: Dictionary, m: Dictionary) -> void:
	var role := BackendClientScript.safe_str(m, "role", "assistant")
	var status := BackendClientScript.safe_str(m, "status", "completed")
	var content := BackendClientScript.safe_str(m, "content", "")
	var err_detail := BackendClientScript.safe_str(m, "errorDetail", "")
	var speaker := "Master" if role == "user" else _get_current_character_name()
	var suffix := ""
	match status:
		"streaming":
			suffix = "  · respondendo…"
		"interrupted":
			suffix = "  · cancelada"
		"error":
			suffix = "  · erro"
	(entry["meta"] as Label).text = speaker + suffix
	var body_text := content if content != "" else ("…" if status == "streaming" else err_detail)
	if status == "error" and err_detail != "" and content != "":
		body_text += "\nDetalhe: %s" % err_detail
	(entry["body"] as Label).text = body_text
	if status == "error":
		(entry["style"] as StyleBoxFlat).border_color = Color(MansionNoirTheme.STATUS_ERROR, 0.7)
		(entry["meta"] as Label).add_theme_color_override("font_color", MansionNoirTheme.STATUS_ERROR)

## Incremental update of one message (streaming delta, completion, cancel, error).
func _update_message_view(session_id: String, message_id: String, animate: bool) -> void:
	if session_id != current_session_id:
		return
	var m := _find_message(session_id, message_id)
	if m.is_empty():
		return
	if _cards_by_msg_id.has(message_id):
		_fill_card(_cards_by_msg_id[message_id], m)
		if _log_open:
			call_deferred("_scroll_to_bottom")
	else:
		# A message the log has never seen: one structural rebuild.
		_render_messages(animate)
		return
	_update_line(animate)

## The VN line = the latest message of the conversation (or the invitation when empty).
## animate=true types new text in; false shows it at once (history, switch, open).
func _update_line(animate: bool) -> void:
	if line_label == null:
		return
	var list: Array = messages_by_session.get(current_session_id, [])
	if list.is_empty():
		speaker_label.text = ""
		speaker_label.visible = false
		line_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
		_set_line("__empty__", _empty_conversation_text(), false)
		return
	var m: Dictionary = list[list.size() - 1]
	# While the reply has not started, the Master's line stays on screen.
	if list.size() >= 2 and BackendClientScript.safe_str(m, "status") == "streaming" and BackendClientScript.safe_str(m, "content") == "":
		m = list[list.size() - 2]
	var role := BackendClientScript.safe_str(m, "role", "assistant")
	var status := BackendClientScript.safe_str(m, "status", "completed")
	var content := BackendClientScript.safe_str(m, "content", "")
	speaker_label.visible = true
	speaker_label.text = "Master" if role == "user" else _get_current_character_name()
	speaker_label.add_theme_color_override("font_color", MansionNoirTheme.STATUS_INFO if role == "user" else MansionNoirTheme.COLOR_TEXT_MUTED)
	var text := content
	if text == "" and status == "streaming":
		text = "…"
	elif status == "error":
		text = BackendClientScript.safe_str(m, "errorDetail", content) if content == "" else content
	var col := MansionNoirTheme.COLOR_TEXT_PRIMARY
	if status == "error":
		col = MansionNoirTheme.STATUS_ERROR
	elif role == "user":
		col = MansionNoirTheme.COLOR_TEXT_SECONDARY
	line_label.add_theme_color_override("font_color", col)
	_set_line(BackendClientScript.safe_str(m, "id"), text, animate and role != "user")

func _set_line(msg_id: String, text: String, animate: bool) -> void:
	var is_new := msg_id != _line_msg_id
	_line_msg_id = msg_id
	_line_target = text
	line_label.text = text
	var total := text.length()
	# A new line types in (animate) or appears at once; the same line keeps its progress.
	if is_new:
		_line_shown = 0.0 if animate else float(total)
	_line_shown = minf(_line_shown, float(total))
	line_label.visible_characters = -1 if _line_shown >= float(total) else int(_line_shown)
	if not is_typing():
		call_deferred("_scroll_line_to_bottom")

func is_typing() -> bool:
	return _line_shown < float(_line_target.length())

func skip_typewriter() -> void:
	_line_shown = float(_line_target.length())
	if line_label != null:
		line_label.visible_characters = -1
	call_deferred("_scroll_line_to_bottom")

func _advance_typewriter(delta: float) -> void:
	if line_label == null or not is_typing():
		return
	var total := float(_line_target.length())
	var backlog := total - _line_shown
	var cps := maxf(TYPE_CPS, backlog / TYPE_MAX_LAG_SEC)
	_line_shown = minf(total, _line_shown + cps * delta)
	line_label.visible_characters = -1 if _line_shown >= total else int(_line_shown)
	_scroll_line_to_bottom()

func _scroll_line_to_bottom() -> void:
	if line_scroll != null and line_scroll.get_v_scroll_bar() != null:
		line_scroll.scroll_vertical = int(line_scroll.get_v_scroll_bar().max_value)

func _scroll_to_bottom() -> void:
	if messages_scroll != null and messages_scroll.get_v_scroll_bar() != null:
		messages_scroll.scroll_vertical = int(messages_scroll.get_v_scroll_bar().max_value)

func _refresh_approval_card() -> void:
	var mine := _approvals_for_current()
	if mine.is_empty():
		_current_approval_id = ""
		approval_card.visible = false
		return
	var ap: Dictionary = mine[0]
	_current_approval_id = BackendClientScript.safe_str(ap, "id")
	var more := "" if mine.size() == 1 else "  (+%d)" % (mine.size() - 1)
	approval_title_label.text = "%s pede autorização: %s%s" % [
		BackendClientScript.safe_str(ap, "agentName", _get_current_character_name()),
		BackendClientScript.safe_str(ap, "resource", "ferramenta"),
		more,
	]
	approval_preview_label.text = BackendClientScript.safe_str(ap, "preview", "Aguardando decisão do Master.")
	approval_card.visible = true

# ============================================================================
# Header
# ============================================================================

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
	backend_status_label.text = "● Backend conectado" if backend_ok else "○ Backend offline"
	backend_status_label.add_theme_color_override("font_color", MansionNoirTheme.STATUS_SUCCESS if backend_ok else MansionNoirTheme.STATUS_ERROR)

	var agent_ok := backend_ok and BackendClientScript.safe_bool(ch, "connected", false)
	var op := BackendClientScript.safe_str(ch, "operationalStatus", "disconnected")
	var aid := BackendClientScript.safe_str(ch, "agentId", current_character_id)
	var prov := BackendClientScript.safe_str(ch, "providerId", BackendClientScript.safe_str(ch, "providerKind", ""))
	var mid := BackendClientScript.safe_str(ch, "modelId", "")
	var role := BackendClientScript.safe_str(ch, "role", "Agente IA")

	var char_name := _get_current_character_name()
	title_label.text = char_name
	title_label.tooltip_text = "%s — %s" % [char_name, role]
	var parts: PackedStringArray = PackedStringArray()
	parts.append(role)
	var engine := aid if prov == "" or prov == aid else "%s/%s" % [prov, aid]
	parts.append("%s · %s" % [engine, mid if mid != "" else "modelo padrão"])
	var sess := _current_session_dict()
	if current_session_id != "":
		parts.append("Sessão: %s" % BackendClientScript.safe_str(sess, "title", "Sessão"))
	else:
		parts.append("Sem conversa")
	subtitle_label.text = "%s  %s" % ["●" if agent_ok else "○", "  ·  ".join(parts)]
	subtitle_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_MUTED)
	subtitle_label.tooltip_text = "Agente %s · %s" % ["conectado" if agent_ok else "desconectado", BackendClientScript.safe_str(ch, "room", "-")]
	if message_input != null:
		message_input.placeholder_text = "Responder a %s…  (Enter envia · Shift+Enter quebra linha)" % char_name

	if portrait != null:
		var kind := BackendClientScript.safe_str(ch, "providerKind", BackendClientScript.safe_str(ch, "providerAdapterId", aid))
		portrait.set_character(current_character_id, kind, char_name, SessionBotNPC.look_key_for(_profile_id(), ""))
	if header_avatar_badge != null:
		header_avatar_badge.text = char_name.left(1).to_upper()

	agent_status_label.text = "● Agente conectado" if agent_ok else "○ Agente desconectado"
	agent_status_label.add_theme_color_override("font_color", MansionNoirTheme.STATUS_SUCCESS if agent_ok else MansionNoirTheme.STATUS_WARNING)

	var active_tool := BackendClientScript.safe_str(ch, "activeTool", "")
	var op_text := "Estado: %s" % op
	if active_tool != "":
		op_text += " (%s)" % active_tool
	operational_status_label.text = op_text

	_rebuild_model_selector()
	_refresh_controls()
	_refresh_vn_state()
	_refresh_approval_card()

func _refresh_controls() -> void:
	var ch := _get_status_source()
	var caps := BackendClientScript.safe_dict(ch, "capabilities")
	var can_cancel := BackendClientScript.safe_bool(caps, "cancellation", true)
	var busy := active_turn_session_id != "" and active_turn_session_id == current_session_id
	send_btn.disabled = not (_client != null and _client.is_backend_connected)
	cancel_btn.disabled = not (busy and can_cancel)
	cancel_btn.visible = busy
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
		MansionNoirTheme.STATUS_SUCCESS if ok else MansionNoirTheme.STATUS_WARNING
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
