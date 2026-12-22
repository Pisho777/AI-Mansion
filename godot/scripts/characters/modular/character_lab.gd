class_name CharacterLab
extends Control

## Workbench of the modular characters, apart from the game: dress a character slot by slot,
## try colours, patterns, expressions, clips and gestures, and keep presets. Everything on
## screen comes from library.json, so a new module shows up here by itself.
## Run: Godot --path godot res://scenes/character_lab.tscn

const Library := preload("res://scripts/characters/modular/module_library.gd")
const VisualScript := preload("res://scripts/characters/chibi_model_visual.gd")
const Noir := preload("res://scripts/ui/mansion_noir_theme.gd")
const CHANNEL_LABELS := {"primary": "Cor principal", "secondary": "Cor secundária", "accent": "Detalhe"}
const SKINS := ["ffe9df", "ffe2d6", "f7d3bf", "f0c2a2", "e0a987", "b97f5e", "8a5a42"]
const UNDO_LIMIT := 40

var look: CharacterLook
var visual: ChibiModelVisual
var category: String = ""
var clip: String = "idle"
var expression: String = "" # "" follows the clip

var preset_heading: String = "Seu personagem"

var _undo: Array[Dictionary] = []
var _stage: Node3D
var _camera: Camera3D
var _zoom: float = 1.75
var _yaw: float = 0.35
var _drag: bool = false
var _presets: VBoxContainer
var _editor: VBoxContainer
var _name: LineEdit
var _status: Label
var _dirty: bool = false
var _columns: HBoxContainer


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	if not Library.available():
		add_child(_missing_note())
		return
	_build_ui(self)
	use_look(CharacterLook.preset("maid_classica"), false)
	_say("Arraste para girar, use a roda do mouse para aproximar.")


func _missing_note() -> Label:
	var l := Label.new()
	l.text = "Os modelos dos módulos não estão neste computador.\nGere com scripts/art/modular3d/build_modules.sh e importe o projeto."
	return l


# ------------------------------------------------------------------ the character
func use_look(l: CharacterLook, undoable: bool = true) -> void:
	if undoable:
		_remember()
	look = l
	_name.text = look.label
	_refresh()


func _remember() -> void:
	if look == null:
		return
	_undo.append(look.to_dict())
	if _undo.size() > UNDO_LIMIT:
		_undo.pop_front()


func undo() -> void:
	if not _undo.is_empty():
		use_look(CharacterLook.from_dict(_undo.pop_back()), false)


func wear(slot: String, id: String) -> void:
	_remember()
	var before := look.modules.keys()
	if id == "":
		look.unequip(slot)
	else:
		# another haircut or iris keeps the colours already chosen
		var keep: Dictionary = look.modules[slot]["colors"] if slot in ["hair", "eyes"] and look.modules.has(slot) else {}
		look.equip(id, keep)
	var off := before.filter(func(s) -> bool: return s != slot and not look.modules.has(s))
	if not off.is_empty():
		_say("Tirei %s, que não combina com esta peça." % ", ".join(PackedStringArray(off.map(func(s) -> String: return str(Library.entry("slots", s)["label"]).to_lower()))))
	_refresh()


func paint(slot: String, channel: String, c: Color) -> void:
	look.set_color(slot, channel, c)
	_dirty = true # a colour picker sends many changes: draw once per frame


func _refresh() -> void:
	_draw_character()
	_fill_editor.call_deferred()


func _draw_character() -> void:
	_dirty = false
	if visual != null:
		visual.queue_free()
	visual = VisualScript.new() as ChibiModelVisual
	if not visual.setup("lab", {"look": look, "height_m": look.height_m}, null):
		visual.free()
		visual = null
		return
	_stage.add_child(visual)
	_turn()
	_play(clip)
	var issues := CharacterAssembler.check(look)
	if not issues.is_empty():
		_say("%s: %s" % [issues[0]["id"], issues[0]["text"]])


func _turn() -> void:
	if visual != null:
		visual._target_yaw = _yaw
		visual.rotation.y = _yaw


func _play(id: String) -> void:
	clip = id
	if visual == null:
		return
	visual.play(id, true)
	if expression != "":
		visual.face.set_expression(expression)


func _process(_delta: float) -> void:
	if _dirty:
		_draw_character()


# ------------------------------------------------------------------ presets
func save_current() -> void:
	var id := _name.text.strip_edges()
	if id == "":
		_say("Dê um nome antes de salvar.")
		return
	look.label = id
	_say("“%s” foi salvo." % id if LookStore.save_preset(id, look) else "Não consegui salvar o arquivo.")
	_fill_presets()


func _delete(id: String) -> void:
	_remember()
	LookStore.save_preset(id, null)
	_say("“%s” foi apagado." % id)
	_fill_presets()


func _paste() -> void:
	var l := LookStore.import_text(DisplayServer.clipboard_get())
	if l == null:
		_say("O texto copiado não é um personagem.")
		return
	use_look(l)
	_say("Personagem colado.")


# ------------------------------------------------------------------ layout
func _button(text: String, action: Callable, variant: String = "secondary") -> Button:
	var b := Button.new()
	b.text = text
	b.focus_mode = Control.FOCUS_NONE
	b.add_theme_font_size_override("font_size", 13)
	Noir.apply_button_variant(b, variant)
	b.pressed.connect(action)
	return b


func _title(text: String) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", 13)
	l.add_theme_color_override("font_color", Noir.COLOR_ACCENT_PRIMARY)
	return l


func _side(width: float) -> VBoxContainer:
	var panel := PanelContainer.new()
	panel.custom_minimum_size.x = width
	panel.add_theme_stylebox_override("panel", Noir.make_panel_style(Noir.COLOR_SURFACE_PRIMARY, 0))
	var scroll := ScrollContainer.new()
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	panel.add_child(scroll)
	var box := VBoxContainer.new()
	box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	box.add_theme_constant_override("separation", 6)
	scroll.add_child(box)
	_columns.add_child(panel)
	return box


func _build_ui(parent: Control) -> void:
	_columns = HBoxContainer.new()
	_columns.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_columns.add_theme_constant_override("separation", 0)
	parent.add_child(_columns)
	_presets = _side(230)

	var middle := VBoxContainer.new()
	middle.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	middle.add_theme_constant_override("separation", 0)
	_columns.add_child(middle)
	var view := SubViewportContainer.new()
	view.stretch = true
	view.size_flags_vertical = Control.SIZE_EXPAND_FILL
	view.gui_input.connect(_on_view_input)
	middle.add_child(view)
	_build_stage(view)
	middle.add_child(_build_motion())

	_editor = _side(330)
	_fill_presets()


func _build_stage(view: SubViewportContainer) -> void:
	var vp := SubViewport.new()
	vp.own_world_3d = true
	vp.msaa_3d = Viewport.MSAA_4X
	vp.scaling_3d_scale = 1.5 # thin outlines
	view.add_child(vp)
	_stage = Node3D.new()
	vp.add_child(_stage)
	var we := WorldEnvironment.new()
	we.environment = Environment.new()
	we.environment.background_mode = Environment.BG_COLOR
	we.environment.background_color = Color("dfe3f1")
	we.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	we.environment.ambient_light_color = Color("e8e6f6")
	we.environment.ambient_light_energy = 0.66
	_stage.add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-42, 28, 0)
	sun.light_energy = 0.46
	sun.shadow_enabled = true
	_stage.add_child(sun)
	var ground := MeshInstance3D.new()
	var disc := CylinderMesh.new()
	disc.top_radius = 0.62
	disc.bottom_radius = 0.66
	disc.height = 0.04
	disc.radial_segments = 64
	ground.mesh = disc
	ground.position.y = -0.02
	var gm := StandardMaterial3D.new()
	gm.albedo_color = Color("cfd5ea")
	ground.material_override = gm
	_stage.add_child(ground)
	_camera = Camera3D.new()
	_camera.projection = Camera3D.PROJECTION_ORTHOGONAL
	_stage.add_child(_camera)
	_aim()


## Closer means nearer to the face.
func _aim() -> void:
	var target := Vector3(0, lerpf(0.94, 0.62, clampf((_zoom - 0.6) / 1.1, 0.0, 1.0)), 0)
	_camera.size = _zoom
	_camera.look_at_from_position(target + Vector3(0, 0.9, 6.0), target)


func _on_view_input(e: InputEvent) -> void:
	if e is InputEventMouseButton:
		match e.button_index:
			MOUSE_BUTTON_LEFT:
				_drag = e.pressed
			MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN:
				_zoom = clampf(_zoom * (0.92 if e.button_index == MOUSE_BUTTON_WHEEL_UP else 1.08), 0.6, 2.4)
				_aim()
	elif e is InputEventMouseMotion and _drag:
		_yaw = wrapf(_yaw + e.relative.x * 0.01, -PI, PI)
		_turn()


func _build_motion() -> Control:
	var panel := PanelContainer.new()
	panel.add_theme_stylebox_override("panel", Noir.make_panel_style(Noir.COLOR_SURFACE_PRIMARY, 0))
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 6)
	panel.add_child(box)
	var groups: Array = [["Animação", "clips"], ["Gesto por cima da animação", "gestures"], ["Expressão", "expressions"]]
	for g: Array in groups:
		box.add_child(_title(g[0]))
		var row := HFlowContainer.new()
		row.add_theme_constant_override("h_separation", 4)
		row.add_theme_constant_override("v_separation", 4)
		box.add_child(row)
		if g[1] == "expressions":
			row.add_child(_button("Automática", func() -> void:
				expression = ""
				_play(clip)))
		var data := Library.section("expressions" if g[1] == "expressions" else "clips")
		for id: String in data:
			var text := str(data[id].get("label", id))
			match g[1]:
				"clips":
					row.add_child(_button(text, _play.bind(id)))
				"gestures":
					if data[id].has("gesture"):
						row.add_child(_button(text, func() -> void: visual.gesture(id, 2.5)))
				"expressions":
					row.add_child(_button(text, func() -> void:
						expression = id
						visual.face.set_expression(id)))
	_status = Label.new()
	_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_status.add_theme_font_size_override("font_size", 13)
	_status.add_theme_color_override("font_color", Noir.COLOR_TEXT_SECONDARY)
	box.add_child(_status)
	return panel


func _say(t: String) -> void:
	_status.text = t


func _clear(box: Container) -> void:
	for c in box.get_children():
		box.remove_child(c)
		c.queue_free()


func _fill_presets() -> void:
	var typed := _name.text if _name != null else ""
	_clear(_presets)
	_presets.add_child(_title(preset_heading))
	_name = LineEdit.new()
	_name.placeholder_text = "Nome"
	_name.text = typed
	_name.add_theme_stylebox_override("normal", Noir.make_input_style())
	_name.text_submitted.connect(func(_t: String) -> void: save_current())
	_presets.add_child(_name)
	_presets.add_child(_button("Salvar", save_current, "primary"))
	var tools := HFlowContainer.new()
	tools.add_child(_button("Desfazer", undo))
	tools.add_child(_button("Sortear", func() -> void: use_look(CharacterLook.random(category))))
	tools.add_child(_button("Copiar", func() -> void:
		DisplayServer.clipboard_set(LookStore.export_text(look))
		_say("Personagem copiado como texto.")))
	tools.add_child(_button("Colar", _paste))
	_presets.add_child(tools)
	var mine := LookStore.user_preset_ids()
	if not mine.is_empty():
		_presets.add_child(_title("Salvos por você"))
	for id: String in mine:
		var row := HBoxContainer.new()
		var b := _button(id, func() -> void: use_look(LookStore.user_preset(id)))
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.clip_text = true
		row.add_child(b)
		row.add_child(_button("Apagar", _delete.bind(id), "danger"))
		_presets.add_child(row)
	for cat: String in Library.section("categories"):
		var ids := Library.presets_in(cat)
		if ids.is_empty():
			continue
		_presets.add_child(_title(str(Library.section("categories")[cat])))
		for id: String in ids:
			var b := _button(str(Library.entry("presets", id)["label"]), func() -> void: use_look(CharacterLook.preset(id)))
			b.alignment = HORIZONTAL_ALIGNMENT_LEFT
			_presets.add_child(b)


func _options(items: Array, current: String, action: Callable) -> OptionButton:
	var o := OptionButton.new()
	o.focus_mode = Control.FOCUS_NONE
	o.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	o.add_theme_font_size_override("font_size", 13)
	o.fit_to_longest_item = false
	Noir.apply_button_variant(o)
	for it: Array in items:
		o.add_item(it[1])
		o.set_item_metadata(o.item_count - 1, it[0])
		if it[0] == current:
			o.select(o.item_count - 1)
	o.item_selected.connect(func(i: int) -> void: action.call(str(o.get_item_metadata(i))))
	return o


func _swatch(c: Color, tip: String, action: Callable) -> ColorPickerButton:
	var p := ColorPickerButton.new()
	p.color = c
	p.edit_alpha = false
	p.focus_mode = Control.FOCUS_NONE
	p.tooltip_text = tip
	p.custom_minimum_size = Vector2(38, 28)
	p.pressed.connect(_remember)
	p.color_changed.connect(action)
	return p


func _fill_editor() -> void:
	_clear(_editor)
	_editor.add_child(_title("Mostrar peças de"))
	var cats: Array = [["", "Todas as categorias"]]
	for c: String in Library.section("categories"):
		if c != "any":
			cats.append([c, str(Library.section("categories")[c])])
	_editor.add_child(_options(cats, category, func(c: String) -> void:
		category = c
		_fill_editor.call_deferred()))
	_editor.add_child(_title("Pele"))
	var skins := HBoxContainer.new()
	for s: String in SKINS:
		var b := ColorRect.new()
		b.color = Color(s)
		b.custom_minimum_size = Vector2(28, 28)
		b.gui_input.connect(func(e: InputEvent) -> void:
			if e is InputEventMouseButton and e.pressed and e.button_index == MOUSE_BUTTON_LEFT:
				_remember()
				look.skin = Color(s)
				_refresh())
		skins.add_child(b)
	skins.add_child(_swatch(look.skin, "Outra cor de pele", func(c: Color) -> void:
		look.skin = c
		_dirty = true))
	_editor.add_child(skins)
	for slot: String in Library.slot_ids():
		_add_slot(slot)


func _add_slot(slot: String) -> void:
	var def := Library.entry("slots", slot)
	var worn := look.module_in(slot)
	_editor.add_child(_title(str(def["label"])))
	var items: Array = [] if def.has("required") else [["", str(def.get("none", "Nada"))]]
	for id: String in Library.modules_in(slot):
		if id == worn or Library.in_category(id, category):
			items.append([id, str(Library.module(id)["label"])])
	if worn != "" and Library.module(worn).is_empty():
		items.append([worn, "%s (ausente)" % worn])
	_editor.add_child(_options(items, worn if worn != "" else str(def.get("required", "")), func(id: String) -> void: wear(slot, id)))
	if worn == "":
		if look.is_taken(slot):
			var l := Label.new()
			l.text = "A roupa de cima já cobre esta parte."
			l.add_theme_font_size_override("font_size", 12)
			l.add_theme_color_override("font_color", Noir.COLOR_TEXT_MUTED)
			_editor.add_child(l)
		return
	var row := HBoxContainer.new()
	for ch: String in look.modules[slot]["colors"]:
		row.add_child(_swatch(look.color_of(slot, ch), CHANNEL_LABELS[ch], func(c: Color) -> void: paint(slot, ch, c)))
	if slot in ["top", "bottom", "outer", "head", "neck", "legwear"] and Library.module(worn).get("kind") != "painted":
		var pats: Array = [["", "Estampa da peça"]]
		for p: String in Library.section("patterns"):
			pats.append([p, str(Library.section("patterns")[p]["label"])])
		row.add_child(_options(pats, str(look.modules[slot]["pattern"]), func(p: String) -> void:
			_remember()
			look.set_pattern(slot, p)
			_refresh()))
	_editor.add_child(row)
