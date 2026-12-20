class_name OfficeDisplays
extends Node

## Event-driven controller for diegetic 3D Office HQ displays (Godot 4.7):
## 1. Live Kanban Board ("office_kanban_boards") — 4 columns (Fila, Fazendo, Revisão, Feito)
## 2. War Room Presentation Screen ("office_war_screens") — active project & pipeline chips
## 3. Reactive PC Monitors ("office_pc_screens") — off / active / review / error emissive states
##
## SubViewports stay UPDATE_DISABLED and only trigger UPDATE_ONCE when
## activeProjects or officeRoster changes (zero per-frame viewport overhead).

const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")

const GROUP_KANBAN := "office_kanban_boards"
const GROUP_WAR_SCREEN := "office_war_screens"
const GROUP_PC_SCREEN := "office_pc_screens"

const KANBAN_COLUMNS := ["Fila", "Fazendo", "Revisão", "Feito"]

const PC_SCREEN_STYLES := {
	"off": {
		"albedo": Color(0.05, 0.06, 0.08),
		"emission_enabled": false,
		"emission": Color.BLACK,
		"energy": 0.0,
		"roughness": 0.18,
	},
	"active": {
		"albedo": Color(0.14, 0.28, 0.36),
		"emission_enabled": true,
		"emission": Color(0.42, 0.84, 0.96),
		"energy": 1.35,
		"roughness": 0.22,
	},
	"review": {
		"albedo": Color(0.30, 0.22, 0.10),
		"emission_enabled": true,
		"emission": Color(0.92, 0.68, 0.26),
		"energy": 1.30,
		"roughness": 0.22,
	},
	"error": {
		"albedo": Color(0.30, 0.10, 0.12),
		"emission_enabled": true,
		"emission": Color(0.88, 0.34, 0.36),
		"energy": 1.45,
		"roughness": 0.22,
	},
}

const CHIP_COLORS := {
	"todo": Color("#85858F"),
	"running": Color("#83A9D4"),
	"review": Color("#D9A441"),
	"done": Color("#55B99A"),
	"blocked": Color("#D76D70"),
}

var _active_projects: Array = []
var _office_roster: Array = []
var _pc_modes: Dictionary = {} # normalized ws_id -> "off" | "active" | "review" | "error"
var _pc_meshes: Dictionary = {} # normalized ws_id -> Array[MeshInstance3D]

var _kanban_viewport: SubViewport = null
var _kanban_header_label: Label = null
var _kanban_progress_label: Label = null
var _kanban_empty_label: Label = null
var _kanban_col_boxes: Dictionary = {} # col_name -> VBoxContainer
var _kanban_col_headers: Dictionary = {} # col_name -> Label
var _kanban_material: StandardMaterial3D = null

var _war_viewport: SubViewport = null
var _war_title_label: Label = null
var _war_channel_label: Label = null
var _war_chips_flow: HFlowContainer = null
var _war_roster_label: Label = null
var _war_material: StandardMaterial3D = null

var _kanban_summary: Dictionary = {}
var _war_summary: Dictionary = {}
var _last_projects_sig: String = ""
var _last_roster_sig: String = ""
var _kanban_render_count: int = 0
var _war_render_count: int = 0


func _ready() -> void:
	_ensure_viewports()
	_rebuild_kanban_ui()
	_rebuild_war_ui()
	call_deferred("bind_world_displays")


static func normalize_ws_id(ws_id: String) -> String:
	return ws_id.strip_edges().trim_prefix("Anchor_")


static func mode_for_activity(activity_or_state: String) -> String:
	var key := activity_or_state.strip_edges().to_lower()
	if key in [
		"executing_at_desk",
		"deep_focus_work",
		"working",
		"thinking",
		"researching",
		"waiting_response",
		"finalizing",
	]:
		return "active"
	if key in [
		"reviewing_deliverable",
		"revising_work",
		"waiting_master_approval",
		"waiting_approval",
	]:
		return "review"
	if key in ["blocked_error", "error"]:
		return "error"
	return "off"


func apply_presence_payload(payload: Dictionary) -> void:
	if payload.is_empty():
		return
	var changed_projects := false
	var changed_roster := false
	if payload.has("activeProjects") and payload["activeProjects"] is Array:
		changed_projects = _set_projects_internal(payload["activeProjects"] as Array)
	if payload.has("officeRoster") and payload["officeRoster"] is Array:
		changed_roster = _set_roster_internal(payload["officeRoster"] as Array)
	if changed_projects:
		_rebuild_kanban_ui()
	if changed_projects or changed_roster:
		_rebuild_war_ui()
		if changed_roster:
			_sync_pc_screens_from_roster()


func update_projects(projects: Array) -> void:
	if _set_projects_internal(projects):
		_rebuild_kanban_ui()
		_rebuild_war_ui()


func update_roster(roster: Array) -> void:
	if _set_roster_internal(roster):
		_rebuild_war_ui()
		_sync_pc_screens_from_roster()


func set_workstation_screen_mode(ws_id: String, mode: String) -> void:
	var norm := normalize_ws_id(ws_id)
	if norm == "":
		return
	var m := mode.strip_edges().to_lower()
	if not PC_SCREEN_STYLES.has(m):
		m = mode_for_activity(m)
	if str(_pc_modes.get(norm, "")) == m and _pc_meshes.has(norm):
		return
	_pc_modes[norm] = m
	_apply_pc_mode_to_meshes(norm, m)


func get_workstation_screen_mode(ws_id: String) -> String:
	return str(_pc_modes.get(normalize_ws_id(ws_id), "off"))


func get_kanban_summary() -> Dictionary:
	return _kanban_summary.duplicate(true)


func get_war_screen_summary() -> Dictionary:
	return _war_summary.duplicate(true)


func get_render_counts() -> Dictionary:
	return {"kanban": _kanban_render_count, "war_screen": _war_render_count}


func bind_world_displays() -> void:
	_ensure_viewports()
	if not is_inside_tree():
		return
	var tree := get_tree()
	if tree == null:
		return

	if _kanban_material == null:
		_kanban_material = StandardMaterial3D.new()
		_kanban_material.roughness = 0.35
		_kanban_material.emission_enabled = true
		_kanban_material.emission_energy_multiplier = 0.72
		if _kanban_viewport != null:
			var ktex := _kanban_viewport.get_texture()
			_kanban_material.albedo_texture = ktex
			_kanban_material.emission_texture = ktex

	for raw_k in tree.get_nodes_in_group(GROUP_KANBAN):
		if raw_k is MeshInstance3D and is_instance_valid(raw_k):
			(raw_k as MeshInstance3D).material_override = _kanban_material

	if _war_material == null:
		_war_material = StandardMaterial3D.new()
		_war_material.roughness = 0.25
		_war_material.emission_enabled = true
		_war_material.emission_energy_multiplier = 0.92
		if _war_viewport != null:
			var wtex := _war_viewport.get_texture()
			_war_material.albedo_texture = wtex
			_war_material.emission_texture = wtex

	for raw_w in tree.get_nodes_in_group(GROUP_WAR_SCREEN):
		if raw_w is MeshInstance3D and is_instance_valid(raw_w):
			(raw_w as MeshInstance3D).material_override = _war_material

	_pc_meshes.clear()
	for raw_p in tree.get_nodes_in_group(GROUP_PC_SCREEN):
		if not (raw_p is MeshInstance3D) or not is_instance_valid(raw_p):
			continue
		var mesh := raw_p as MeshInstance3D
		var ws_id := normalize_ws_id(str(mesh.get_meta("workstation_id", "")))
		if ws_id == "":
			continue
		if not _pc_meshes.has(ws_id):
			_pc_meshes[ws_id] = []
		(_pc_meshes[ws_id] as Array).append(mesh)
		var mode := str(_pc_modes.get(ws_id, "off"))
		_pc_modes[ws_id] = mode
		_apply_pc_mode_to_meshes(ws_id, mode)


# ---------------------------------------------------------------------------
# Internal State & Display Builders
# ---------------------------------------------------------------------------

func _set_projects_internal(projects: Array) -> bool:
	var sig := JSON.stringify(projects)
	if sig == _last_projects_sig and not _kanban_summary.is_empty():
		return false
	_last_projects_sig = sig
	_active_projects = projects.duplicate(true)
	return true


func _set_roster_internal(roster: Array) -> bool:
	var sig := JSON.stringify(roster)
	if sig == _last_roster_sig and not _war_summary.is_empty():
		return false
	_last_roster_sig = sig
	_office_roster = roster.duplicate(true)
	return true


func _ensure_viewports() -> void:
	if _kanban_viewport == null:
		_kanban_viewport = _create_display_viewport("KanbanDisplayViewport", Vector2i(896, 512))
		_build_kanban_scene(_kanban_viewport)
	if _war_viewport == null:
		_war_viewport = _create_display_viewport("WarRoomDisplayViewport", Vector2i(1024, 576))
		_build_war_scene(_war_viewport)


func _create_display_viewport(vp_name: String, vp_size: Vector2i) -> SubViewport:
	var vp := SubViewport.new()
	vp.name = vp_name
	vp.size = vp_size
	vp.disable_3d = true
	vp.transparent_bg = false
	vp.gui_disable_input = true
	vp.render_target_update_mode = SubViewport.UPDATE_DISABLED
	add_child(vp)
	return vp


func _trigger_once(vp: SubViewport) -> void:
	if vp != null:
		vp.render_target_update_mode = SubViewport.UPDATE_ONCE


func _build_kanban_scene(vp: SubViewport) -> void:
	var root := PanelContainer.new()
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var bg := StyleBoxFlat.new()
	bg.bg_color = MansionNoirTheme.COLOR_CANVAS
	bg.border_color = MansionNoirTheme.COLOR_ACCENT_MUTED
	bg.set_border_width_all(3)
	bg.content_margin_left = 18
	bg.content_margin_right = 18
	bg.content_margin_top = 14
	bg.content_margin_bottom = 14
	root.add_theme_stylebox_override("panel", bg)
	vp.add_child(root)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 12)
	root.add_child(vbox)

	var header := HBoxContainer.new()
	vbox.add_child(header)

	_kanban_header_label = Label.new()
	_kanban_header_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_kanban_header_label.add_theme_font_size_override("font_size", 24)
	_kanban_header_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	header.add_child(_kanban_header_label)

	_kanban_progress_label = Label.new()
	_kanban_progress_label.add_theme_font_size_override("font_size", 22)
	_kanban_progress_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	header.add_child(_kanban_progress_label)

	_kanban_empty_label = Label.new()
	_kanban_empty_label.text = "Aguardando projeto ativo"
	_kanban_empty_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_kanban_empty_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_kanban_empty_label.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_kanban_empty_label.add_theme_font_size_override("font_size", 26)
	_kanban_empty_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
	vbox.add_child(_kanban_empty_label)

	var cols := HBoxContainer.new()
	cols.size_flags_vertical = Control.SIZE_EXPAND_FILL
	cols.add_theme_constant_override("separation", 10)
	vbox.add_child(cols)

	for col_name in KANBAN_COLUMNS:
		var panel := PanelContainer.new()
		panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
		var col_style := MansionNoirTheme.make_panel_style(MansionNoirTheme.COLOR_SURFACE_PRIMARY, 8, MansionNoirTheme.COLOR_BORDER_SUBTLE)
		col_style.content_margin_left = 10
		col_style.content_margin_right = 10
		col_style.content_margin_top = 8
		col_style.content_margin_bottom = 8
		panel.add_theme_stylebox_override("panel", col_style)
		cols.add_child(panel)

		var col_v := VBoxContainer.new()
		col_v.add_theme_constant_override("separation", 8)
		panel.add_child(col_v)

		var col_lbl := Label.new()
		col_lbl.text = col_name
		col_lbl.add_theme_font_size_override("font_size", 18)
		col_lbl.add_theme_color_override("font_color", MansionNoirTheme.COLOR_ACCENT_HOVER)
		col_v.add_child(col_lbl)
		_kanban_col_headers[col_name] = col_lbl

		var cards_box := VBoxContainer.new()
		cards_box.size_flags_vertical = Control.SIZE_EXPAND_FILL
		cards_box.add_theme_constant_override("separation", 6)
		col_v.add_child(cards_box)
		_kanban_col_boxes[col_name] = cards_box


func _build_war_scene(vp: SubViewport) -> void:
	var root := PanelContainer.new()
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var bg := StyleBoxFlat.new()
	bg.bg_color = MansionNoirTheme.COLOR_CANVAS
	bg.border_color = Color(0.24, 0.52, 0.72, 0.85)
	bg.set_border_width_all(3)
	bg.content_margin_left = 22
	bg.content_margin_right = 22
	bg.content_margin_top = 18
	bg.content_margin_bottom = 18
	root.add_theme_stylebox_override("panel", bg)
	vp.add_child(root)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 14)
	root.add_child(vbox)

	_war_channel_label = Label.new()
	_war_channel_label.add_theme_font_size_override("font_size", 20)
	_war_channel_label.add_theme_color_override("font_color", MansionNoirTheme.STATUS_INFO)
	vbox.add_child(_war_channel_label)

	_war_title_label = Label.new()
	_war_title_label.add_theme_font_size_override("font_size", 30)
	_war_title_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	_war_title_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	vbox.add_child(_war_title_label)

	var pipe_lbl := Label.new()
	pipe_lbl.text = "PIPELINE DE EXECUÇÃO"
	pipe_lbl.add_theme_font_size_override("font_size", 15)
	pipe_lbl.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_MUTED)
	vbox.add_child(pipe_lbl)

	_war_chips_flow = HFlowContainer.new()
	_war_chips_flow.add_theme_constant_override("h_separation", 10)
	_war_chips_flow.add_theme_constant_override("v_separation", 10)
	_war_chips_flow.size_flags_vertical = Control.SIZE_EXPAND_FILL
	vbox.add_child(_war_chips_flow)

	_war_roster_label = Label.new()
	_war_roster_label.add_theme_font_size_override("font_size", 18)
	_war_roster_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	_war_roster_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	vbox.add_child(_war_roster_label)


func _rebuild_kanban_ui() -> void:
	_ensure_viewports()
	var grouped: Dictionary = {"Fila": [], "Fazendo": [], "Revisão": [], "Feito": []}

	if _active_projects.is_empty():
		_kanban_header_label.text = "KANBAN · ESCRITÓRIO HQ"
		_kanban_progress_label.text = "0%"
		_kanban_empty_label.visible = true
		for col_name in KANBAN_COLUMNS:
			_clear_children(_kanban_col_boxes[col_name] as Node)
			(_kanban_col_headers[col_name] as Label).text = "%s (0)" % col_name
		_kanban_summary = {
			"empty": true,
			"header_text": "Aguardando projeto ativo",
			"progress_pct": 0,
			"columns": grouped,
		}
		_kanban_render_count += 1
		_trigger_once(_kanban_viewport)
		return

	var primary := _pick_primary_project()
	var ch_name := str(primary.get("channelName", primary.get("channelId", "Canal")) if primary.get("channelName", primary.get("channelId", null)) != null else "Canal").strip_edges()
	var proj_title := str(primary.get("projectName", primary.get("title", primary.get("name", "Projeto Ativo"))) if primary.get("projectName", primary.get("title", primary.get("name", null))) != null else "Projeto Ativo").strip_edges()
	var header_text := "%s · %s" % [ch_name, proj_title] if ch_name != "" else proj_title
	var pct := _extract_progress_pct(primary)

	var tasks := _extract_project_tasks(primary)
	for t in tasks:
		var col := _map_task_to_kanban_column(t)
		(grouped[col] as Array).append(t)

	_kanban_header_label.text = header_text
	_kanban_progress_label.text = "%d%%" % pct
	_kanban_empty_label.visible = false

	for col_name in KANBAN_COLUMNS:
		var box := _kanban_col_boxes[col_name] as VBoxContainer
		_clear_children(box)
		var items: Array = grouped[col_name]
		(_kanban_col_headers[col_name] as Label).text = "%s (%d)" % [col_name, items.size()]
		var shown := mini(items.size(), 5)
		for i in range(shown):
			var task: Dictionary = items[i]
			box.add_child(_make_kanban_card(task, col_name))
		if items.size() > shown:
			var more := Label.new()
			more.text = "+%d mais" % (items.size() - shown)
			more.add_theme_font_size_override("font_size", 13)
			more.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_MUTED)
			box.add_child(more)

	_kanban_summary = {
		"empty": false,
		"header_text": header_text,
		"progress_pct": pct,
		"columns": grouped,
	}
	_kanban_render_count += 1
	_trigger_once(_kanban_viewport)


func _make_kanban_card(task: Dictionary, col_name: String) -> PanelContainer:
	var card := PanelContainer.new()
	var accent := MansionNoirTheme.COLOR_BORDER_STRONG
	match col_name:
		"Fazendo":
			accent = MansionNoirTheme.STATUS_INFO
		"Revisão":
			accent = MansionNoirTheme.STATUS_WARNING
		"Feito":
			accent = MansionNoirTheme.STATUS_SUCCESS
	var style := MansionNoirTheme.make_panel_style(MansionNoirTheme.COLOR_SURFACE_SECONDARY, 6, accent)
	style.content_margin_left = 8
	style.content_margin_right = 8
	style.content_margin_top = 6
	style.content_margin_bottom = 6
	card.add_theme_stylebox_override("panel", style)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 2)
	card.add_child(v)

	var title_lbl := Label.new()
	title_lbl.text = str(task.get("title", task.get("name", task.get("key", "Tarefa"))))
	title_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	title_lbl.add_theme_font_size_override("font_size", 14)
	title_lbl.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	v.add_child(title_lbl)

	var owner := str(task.get("assigneeName", task.get("assignee", task.get("owner", "")))).strip_edges()
	if owner != "":
		var owner_lbl := Label.new()
		owner_lbl.text = owner
		owner_lbl.add_theme_font_size_override("font_size", 12)
		owner_lbl.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
		v.add_child(owner_lbl)
	return card


func _rebuild_war_ui() -> void:
	_ensure_viewports()
	_clear_children(_war_chips_flow)

	var executing: Array[String] = []
	var reviewing: Array[String] = []
	var waiting: Array[String] = []
	for raw in _office_roster:
		if not (raw is Dictionary):
			continue
		var entry := raw as Dictionary
		var label := str(entry.get("displayName", entry.get("characterName", entry.get("roleName", entry.get("profileId", "Agente")))) if entry.get("displayName", entry.get("characterName", null)) != null else entry.get("roleName", entry.get("profileId", "Agente")))
		var act := str(entry.get("worldActivity", "")).to_lower()
		if act in ["executing_at_desk", "deep_focus_work"]:
			executing.append(label)
		elif act in ["reviewing_deliverable", "revising_work"]:
			reviewing.append(label)
		elif act in ["waiting_briefing", "handoff_sync", "waiting_master_approval", "project_standby"]:
			waiting.append(label)

	var chips: Array = []
	var channel_str := "WAR ROOM · OPERAÇÕES"
	var title_str := "Aguardando projeto ativo"

	if not _active_projects.is_empty():
		var primary := _pick_primary_project()
		var ch := str(primary.get("channelName", primary.get("channelId", "Canal")) if primary.get("channelName", primary.get("channelId", null)) != null else "Canal").strip_edges()
		if ch != "":
			channel_str = "WAR ROOM · %s" % ch.to_upper()
		title_str = str(primary.get("projectName", primary.get("title", primary.get("name", "Projeto Ativo"))) if primary.get("projectName", primary.get("title", primary.get("name", null))) != null else "Projeto Ativo").strip_edges()
		var tasks := _extract_project_tasks(primary)
		for t in tasks:
			var st := _normalize_chip_status(str(t.get("status", t.get("stage", "todo"))))
			var chip_title := str(t.get("title", t.get("name", t.get("key", "Etapa"))))
			chips.append({"title": chip_title, "status": st})
			_war_chips_flow.add_child(_make_pipeline_chip(chip_title, st))
	else:
		var empty_chip := Label.new()
		empty_chip.text = "Sem pipeline ativo no momento"
		empty_chip.add_theme_font_size_override("font_size", 18)
		empty_chip.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
		_war_chips_flow.add_child(empty_chip)

	_war_channel_label.text = channel_str
	_war_title_label.text = title_str

	var parts: Array[String] = []
	if not executing.is_empty():
		parts.append("Executando: %s" % ", ".join(executing))
	if not reviewing.is_empty():
		parts.append("Revisando: %s" % ", ".join(reviewing))
	if not waiting.is_empty():
		parts.append("Aguardando: %s" % ", ".join(waiting))
	_war_roster_label.text = "  |  ".join(parts) if not parts.is_empty() else "Equipe em prontidão"

	_war_summary = {
		"channel_name": channel_str,
		"title": title_str,
		"chips": chips,
		"executing": executing,
		"reviewing": reviewing,
		"waiting": waiting,
		"roster_line": _war_roster_label.text,
	}
	_war_render_count += 1
	_trigger_once(_war_viewport)


func _make_pipeline_chip(title: String, status: String) -> PanelContainer:
	var col: Color = CHIP_COLORS.get(status, MansionNoirTheme.STATUS_NEUTRAL)
	var chip := PanelContainer.new()
	var style := MansionNoirTheme.make_panel_style(Color(col.r, col.g, col.b, 0.16), 8, col)
	style.content_margin_left = 12
	style.content_margin_right = 12
	style.content_margin_top = 7
	style.content_margin_bottom = 7
	chip.add_theme_stylebox_override("panel", style)

	var lbl := Label.new()
	lbl.text = "%s [%s]" % [title, status.to_upper()]
	lbl.add_theme_font_size_override("font_size", 15)
	lbl.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	chip.add_child(lbl)
	return chip


func _sync_pc_screens_from_roster() -> void:
	for raw in _office_roster:
		if not (raw is Dictionary):
			continue
		var entry := raw as Dictionary
		var ws_id := normalize_ws_id(str(entry.get("workstationId", "") if entry.get("workstationId", null) != null else ""))
		if ws_id == "":
			continue
		var act := str(entry.get("worldActivity", entry.get("operationalStatus", ""))).strip_edges()
		set_workstation_screen_mode(ws_id, mode_for_activity(act))


func _apply_pc_mode_to_meshes(ws_id: String, mode: String) -> void:
	if not _pc_meshes.has(ws_id):
		return
	var spec: Dictionary = PC_SCREEN_STYLES.get(mode, PC_SCREEN_STYLES["off"])
	for raw_m in (_pc_meshes[ws_id] as Array):
		if not (raw_m is MeshInstance3D) or not is_instance_valid(raw_m):
			continue
		var mesh := raw_m as MeshInstance3D
		# Monitor Crell screens (WS-MON-01) show wallpaper or agent frames: the state is a
		# discreet line on the screen edge instead of tinting the whole screen.
		var monitor := _owning_monitor(mesh)
		if monitor != null:
			monitor.set_status_mode(mode)
			continue
		var mat := mesh.material_override as StandardMaterial3D
		if mat == null:
			mat = StandardMaterial3D.new()
			mesh.material_override = mat
		mat.albedo_color = spec["albedo"] as Color
		mat.roughness = float(spec["roughness"])
		mat.emission_enabled = bool(spec["emission_enabled"])
		mat.emission = spec["emission"] as Color
		mat.emission_energy_multiplier = float(spec["energy"])


static func _owning_monitor(mesh: Node) -> WorkstationMonitor:
	if not bool(mesh.get_meta("workstation_monitor", false)):
		return null
	var n := mesh.get_parent()
	while n != null:
		if n is WorkstationMonitor:
			return n as WorkstationMonitor
		n = n.get_parent()
	return null


func _pick_primary_project() -> Dictionary:
	for p in _active_projects:
		if p is Dictionary:
			var st := str((p as Dictionary).get("status", "")).to_lower()
			if st in ["running", "active", "in_progress", "review"]:
				return p as Dictionary
	return (_active_projects[0] as Dictionary) if _active_projects[0] is Dictionary else {}


func _extract_progress_pct(project: Dictionary) -> int:
	if project.has("progressPercent") and project["progressPercent"] != null:
		return clampi(int(round(float(project["progressPercent"]))), 0, 100)
	if project.has("progressPct") and project["progressPct"] != null:
		return clampi(int(round(float(project["progressPct"]))), 0, 100)
	if project.has("progress"):
		var raw := float(project["progress"])
		if raw <= 1.0 and raw > 0.0:
			return clampi(int(round(raw * 100.0)), 0, 100)
		return clampi(int(round(raw)), 0, 100)
	var tasks := _extract_project_tasks(project)
	if tasks.is_empty():
		return 0
	var done_cnt := 0
	for t in tasks:
		if _map_task_to_kanban_column(t) == "Feito":
			done_cnt += 1
	return clampi(int(round(float(done_cnt) * 100.0 / float(tasks.size()))), 0, 100)


func _extract_project_tasks(project: Dictionary) -> Array:
	for key in ["tasks", "steps", "items"]:
		if project.has(key) and project[key] is Array:
			var out: Array = []
			for raw in (project[key] as Array):
				if raw is Dictionary:
					out.append(raw)
			return out
	if project.has("columns") and project["columns"] is Dictionary:
		var cols := project["columns"] as Dictionary
		var out_c: Array = []
		for k in cols.keys():
			if cols[k] is Array:
				for item in (cols[k] as Array):
					if item is Dictionary:
						var copy := (item as Dictionary).duplicate(true)
						if not copy.has("status"):
							copy["status"] = str(k)
						out_c.append(copy)
		return out_c
	return []


static func _map_task_to_kanban_column(task: Dictionary) -> String:
	var st := str(task.get("column", task.get("status", task.get("stage", "todo")))).strip_edges().to_lower()
	if st in ["running", "in_progress", "doing", "executing", "working", "fazendo"]:
		return "Fazendo"
	if st in ["review", "qa", "revising", "waiting_approval", "blocked", "revisao", "revisão"]:
		return "Revisão"
	if st in ["done", "completed", "approved", "finished", "feito"]:
		return "Feito"
	return "Fila"


static func _normalize_chip_status(status: String) -> String:
	var st := status.strip_edges().to_lower()
	if st in ["running", "in_progress", "doing", "executing", "working", "fazendo"]:
		return "running"
	if st in ["review", "qa", "revising", "waiting_approval", "revisao", "revisão"]:
		return "review"
	if st in ["done", "completed", "approved", "finished", "feito"]:
		return "done"
	if st in ["blocked", "blocked_error", "error", "failed"]:
		return "blocked"
	return "todo"


static func _clear_children(node: Node) -> void:
	if node == null:
		return
	for c in node.get_children():
		node.remove_child(c)
		c.queue_free()
