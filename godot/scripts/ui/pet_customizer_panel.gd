class_name PetCustomizerPanel
extends Control

## Pet look editor (character creator, first version). Opens with [P].
## Left: the household's pets, adopt a dog or a cat, remove. Centre: live 3D preview that
## turns (drag to rotate) with buttons to try each animation. Right: name, species, ready
## made looks, pattern, colours and one item per wardrobe slot with its colour.
## Every change shows at once on the preview and on the pet in the world; "Desfazer"
## returns to the look the pet had when it was selected. Everything comes from the
## appearance catalog, so new species and items appear here without UI changes.

signal panel_visibility_changed(is_open: bool)

const Catalog := preload("res://scripts/appearance/appearance_catalog.gd")
const Style := preload("res://scripts/ui/mansion_ui_style.gd")
const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")
const PetModelVisualScript := preload("res://scripts/pets/pet_model_visual.gd")

const PREVIEW_CLIPS := [["idle", "Parado"], ["walk", "Andar"], ["run", "Correr"],
	["sit", "Sentar"], ["sleep", "Dormir"], ["happy", "Feliz"]]

var pet_manager: PetManager = null
var pet: MansionPet = null
var work: CharacterAppearance = null

var _snapshot: Dictionary = {}
var _snapshot_name: String = ""
var _pet_list: VBoxContainer
var _editor: VBoxContainer
var _scroll: ScrollContainer
var _name_edit: LineEdit
var _status: Label
var _adopt_dog: Button
var _adopt_cat: Button
var _remove_btn: Button
var _remove_armed: bool = false
var _viewport: SubViewport
var _preview_pivot: Node3D
var _preview_model: PetModelVisual = null
var _preview_clip: String = "idle"
var _preview_yaw: float = 0.6
var _dragging: bool = false
var _auto_turn: bool = true


func _ready() -> void:
	name = "PetCustomizerPanel"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	visible = false
	_build_ui()


func bind(manager: PetManager) -> void:
	pet_manager = manager
	if pet_manager != null and not pet_manager.pets_changed.is_connected(_refresh_pet_list):
		pet_manager.pets_changed.connect(_refresh_pet_list)


# ----------------------------------------------------------------------------- open / close
func open_panel(target: MansionPet = null) -> void:
	if pet_manager == null or pet_manager.pets.is_empty():
		return
	visible = true
	_select_pet(target if target != null else pet_manager.pets[0])
	_refresh_pet_list()
	panel_visibility_changed.emit(true)


func close_panel() -> void:
	if not visible:
		return
	_commit_name()
	visible = false
	_remove_armed = false
	if pet_manager != null:
		pet_manager.save()
	panel_visibility_changed.emit(false)


func _unhandled_input(event: InputEvent) -> void:
	if not visible:
		return
	if event is InputEventKey and event.pressed and not event.echo:
		var k := (event as InputEventKey).keycode
		if k == KEY_ESCAPE or k == KEY_P:
			close_panel()
			get_viewport().set_input_as_handled()


# ----------------------------------------------------------------------------- selection and edits
func _select_pet(p: MansionPet) -> void:
	_commit_name()
	pet = p
	_remove_armed = false
	if pet == null:
		return
	work = pet.appearance.duplicate_appearance()
	_snapshot = work.to_dict()
	_snapshot_name = pet.pet_name
	_name_edit.text = pet.pet_name
	_rebuild_preview_model()
	_rebuild_editor()
	_refresh_pet_list()
	_set_status("Editando %s." % pet.pet_name)


## Applies the working look to the preview and to the pet in the world.
func _changed(rebuild_editor: bool = true) -> void:
	if pet == null or work == null:
		return
	var base_changed := _preview_model == null or _preview_model.base_id != work.base_id
	pet.set_appearance(work)
	if base_changed:
		_rebuild_preview_model()
		_refresh_pet_list()
	elif _preview_model != null:
		_preview_model.apply_appearance(work)
	if rebuild_editor:
		call_deferred("_rebuild_editor")


func _commit_name() -> void:
	if pet != null and is_instance_valid(pet) and _name_edit != null:
		var n := _name_edit.text.strip_edges()
		if n != "" and n != pet.pet_name:
			pet.set_pet_name(n)
			_refresh_pet_list()


func set_species(base_id: String) -> void:
	if work != null and work.set_base(base_id):
		# A new species starts from its default colours, wardrobe kept when it fits.
		var keep := work.items.duplicate(true)
		work = CharacterAppearance.default_for(base_id)
		for slot in keep.keys():
			work.equip(str(keep[slot]["id"]), keep[slot]["color"])
		_changed()


func apply_preset(preset: Dictionary) -> void:
	work.apply_preset(preset)
	_changed()


func set_pattern(pattern_id: String) -> void:
	work.pattern = pattern_id
	_changed()


func set_channel_color(channel: String, c: Color) -> void:
	work.set_color(channel, c)
	_changed()


func set_slot_item(slot: String, item_id: String) -> void:
	if item_id == "":
		work.unequip(slot)
	else:
		var keep_color = (work.items.get(slot, {}) as Dictionary).get("color", null)
		work.equip(item_id, keep_color if work.item_in(slot) != "" else null)
	_changed()


func set_slot_color(slot: String, c: Color) -> void:
	work.set_item_color(slot, c)
	_changed()


func randomize_current() -> void:
	var rng := RandomNumberGenerator.new()
	rng.randomize()
	work.randomize_look(rng)
	_changed()
	_set_status("Visual sorteado. Use Desfazer para voltar.")


func undo_changes() -> void:
	if pet == null:
		return
	work = CharacterAppearance.from_dict(_snapshot, work.base_id)
	_name_edit.text = _snapshot_name
	pet.set_pet_name(_snapshot_name)
	_changed()
	_refresh_pet_list()
	_set_status("Alterações desfeitas.")


func _adopt(base_id: String) -> void:
	if pet_manager == null:
		return
	var near := pet.global_position if pet != null and is_instance_valid(pet) and pet.is_inside_tree() else Vector3.INF
	var np := pet_manager.adopt(base_id, near)
	if np == null:
		_set_status("A mansão já tem %d pets." % PetManager.MAX_PETS)
		return
	_select_pet(np)
	_set_status("%s chegou à mansão!" % np.pet_name)


func _remove_current() -> void:
	if pet == null or pet_manager == null:
		return
	if not _remove_armed:
		_remove_armed = true
		_remove_btn.text = "Confirmar remoção"
		_set_status("Clique de novo para remover %s." % pet.pet_name)
		return
	var gone := pet.pet_name
	var old := pet
	pet = null
	if pet_manager.remove_pet(old):
		_select_pet(pet_manager.pets[0])
		_set_status("%s foi morar com outra família." % gone)
	else:
		pet = old
		_set_status("A mansão precisa de pelo menos um pet.")
	_remove_armed = false
	_refresh_pet_list()


func _set_status(t: String) -> void:
	if _status != null:
		_status.text = t


# ----------------------------------------------------------------------------- layout
func _build_ui() -> void:
	var dim := ColorRect.new()
	dim.color = Color(0.06, 0.04, 0.1, 0.45)
	dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	dim.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(dim)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(center)

	var frame := PanelContainer.new()
	frame.name = "Frame"
	frame.custom_minimum_size = Vector2(1080, 640)
	var sb := Style.banner()
	sb.set_corner_radius_all(16)
	sb.content_margin_left = 18
	sb.content_margin_right = 18
	sb.content_margin_top = 14
	sb.content_margin_bottom = 14
	frame.add_theme_stylebox_override("panel", sb)
	center.add_child(frame)

	var outer := VBoxContainer.new()
	outer.add_theme_constant_override("separation", 10)
	frame.add_child(outer)

	var header := HBoxContainer.new()
	outer.add_child(header)
	var title := _label("Pets da Mansão — Aparência", 22)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header.add_child(title)
	var close := Button.new()
	close.text = "Fechar [P]"
	Style.apply_gold_button(close)
	close.pressed.connect(close_panel)
	header.add_child(close)

	var body := HBoxContainer.new()
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation", 14)
	outer.add_child(body)

	# left column: pets
	var left := VBoxContainer.new()
	left.custom_minimum_size = Vector2(190, 0)
	left.add_theme_constant_override("separation", 6)
	body.add_child(left)
	left.add_child(_label("Seus pets", 16))
	_pet_list = VBoxContainer.new()
	_pet_list.name = "PetList"
	_pet_list.add_theme_constant_override("separation", 4)
	left.add_child(_pet_list)
	var spacer := Control.new()
	spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	left.add_child(spacer)
	_adopt_dog = _small_button("+ Adotar cão", func() -> void: _adopt("dog"))
	_adopt_cat = _small_button("+ Adotar gato", func() -> void: _adopt("cat"))
	_remove_btn = _small_button("Remover pet", _remove_current)
	left.add_child(_adopt_dog)
	left.add_child(_adopt_cat)
	left.add_child(_remove_btn)

	# centre: preview
	var mid := VBoxContainer.new()
	mid.add_theme_constant_override("separation", 6)
	body.add_child(mid)
	var svc := SubViewportContainer.new()
	svc.name = "Preview"
	svc.custom_minimum_size = Vector2(380, 440)
	svc.stretch = true
	svc.gui_input.connect(_on_preview_input)
	mid.add_child(svc)
	_viewport = SubViewport.new()
	_viewport.own_world_3d = true
	_viewport.msaa_3d = Viewport.MSAA_4X
	_viewport.size = Vector2i(380, 440)
	_viewport.render_target_update_mode = SubViewport.UPDATE_WHEN_VISIBLE
	svc.add_child(_viewport)
	_build_preview_world()
	var clips := HFlowContainer.new()
	clips.add_theme_constant_override("h_separation", 4)
	clips.add_theme_constant_override("v_separation", 4)
	clips.custom_minimum_size = Vector2(380, 0)
	mid.add_child(clips)
	for c in PREVIEW_CLIPS:
		var cid: String = c[0]
		clips.add_child(_small_button(c[1], func() -> void: _play_preview(cid)))

	# right: editor
	var right := VBoxContainer.new()
	right.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right.add_theme_constant_override("separation", 6)
	body.add_child(right)
	var name_row := HBoxContainer.new()
	right.add_child(name_row)
	name_row.add_child(_label("Nome", 15))
	_name_edit = LineEdit.new()
	_name_edit.name = "NameEdit"
	_name_edit.max_length = 24
	_name_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_name_edit.text_submitted.connect(func(_t: String) -> void: _commit_name())
	_name_edit.focus_exited.connect(_commit_name)
	name_row.add_child(_name_edit)
	_scroll = ScrollContainer.new()
	_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	right.add_child(_scroll)
	_editor = VBoxContainer.new()
	_editor.name = "Editor"
	_editor.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_editor.add_theme_constant_override("separation", 6)
	_scroll.add_child(_editor)

	var footer := HBoxContainer.new()
	footer.add_theme_constant_override("separation", 8)
	outer.add_child(footer)
	_status = _label("", 14)
	_status.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	footer.add_child(_status)
	footer.add_child(_small_button("Sortear visual", randomize_current))
	footer.add_child(_small_button("Desfazer", undo_changes))
	var done := Button.new()
	done.text = "Pronto"
	Style.apply_gold_button(done)
	done.pressed.connect(close_panel)
	footer.add_child(done)


func _build_preview_world() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.93, 0.88, 0.78)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.95, 0.9, 0.85)
	env.ambient_light_energy = 0.55
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	var we := WorldEnvironment.new()
	we.environment = env
	_viewport.add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-45, 30, 0)
	sun.light_energy = 1.15
	sun.shadow_enabled = true
	_viewport.add_child(sun)
	var fill := DirectionalLight3D.new()
	fill.rotation_degrees = Vector3(-20, -150, 0)
	fill.light_energy = 0.35
	_viewport.add_child(fill)
	var floor_mi := MeshInstance3D.new()
	var disc := CylinderMesh.new()
	disc.top_radius = 0.55
	disc.bottom_radius = 0.58
	disc.height = 0.03
	floor_mi.mesh = disc
	floor_mi.position = Vector3(0, -0.015, 0)
	var fm := StandardMaterial3D.new()
	fm.albedo_color = Color(0.78, 0.86, 0.62)
	fm.roughness = 0.95
	floor_mi.material_override = fm
	_viewport.add_child(floor_mi)
	var cam := Camera3D.new()
	cam.fov = 30.0
	cam.position = Vector3(0, 0.72, 1.95)
	cam.look_at_from_position(cam.position, Vector3(0, 0.3, 0), Vector3.UP)
	cam.current = true
	_viewport.add_child(cam)
	_preview_pivot = Node3D.new()
	_preview_pivot.name = "Pivot"
	_viewport.add_child(_preview_pivot)


func _rebuild_preview_model() -> void:
	if _preview_model != null:
		_preview_model.queue_free()
		_preview_model = null
	if work == null:
		return
	var mv: PetModelVisual = PetModelVisualScript.new()
	if mv.setup(work.base_id):
		_preview_pivot.add_child(mv)
		_preview_model = mv
		mv.apply_appearance(work)
		mv.play(_preview_clip)
	else:
		mv.free()
		_set_status("Modelo 3D de %s não encontrado neste build." % Catalog.base_label(work.base_id))


func _play_preview(clip: String) -> void:
	_preview_clip = clip
	if _preview_model != null:
		_preview_model.play(clip)
	if clip in ["walk", "run"]:
		_auto_turn = false
		_preview_yaw = 1.5708
	else:
		_auto_turn = true


func _on_preview_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and (event as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
		_dragging = (event as InputEventMouseButton).pressed
		if _dragging:
			_auto_turn = false
	elif event is InputEventMouseMotion and _dragging:
		_preview_yaw += (event as InputEventMouseMotion).relative.x * 0.012


func _process(delta: float) -> void:
	if not visible or _preview_pivot == null:
		return
	if _auto_turn:
		_preview_yaw += delta * 0.45
	_preview_pivot.rotation.y = _preview_yaw


# ----------------------------------------------------------------------------- lists
func _refresh_pet_list() -> void:
	if _pet_list == null or pet_manager == null:
		return
	for c in _pet_list.get_children():
		c.queue_free()
	for p in pet_manager.pets:
		if not is_instance_valid(p):
			continue
		var b := Button.new()
		b.text = "%s  ·  %s" % [p.pet_name, Catalog.base_label(p.species)]
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.toggle_mode = true
		b.button_pressed = p == pet
		_style_choice(b, p == pet)
		var target := p
		b.pressed.connect(func() -> void: _select_pet(target))
		_pet_list.add_child(b)
	_adopt_dog.disabled = not pet_manager.can_adopt()
	_adopt_cat.disabled = not pet_manager.can_adopt()
	_remove_btn.disabled = pet_manager.pets.size() <= 1
	if not _remove_armed:
		_remove_btn.text = "Remover pet"


func _rebuild_editor() -> void:
	if _editor == null or work == null:
		return
	var scroll_v := _scroll.scroll_vertical if _scroll != null else 0
	for c in _editor.get_children():
		_editor.remove_child(c)
		c.queue_free()

	_section("Espécie")
	var sp := HFlowContainer.new()
	sp.add_theme_constant_override("h_separation", 6)
	for b in Catalog.base_ids():
		var bid := str(b)
		sp.add_child(_choice(Catalog.base_label(bid), work.base_id == bid, func() -> void: set_species(bid)))
	_editor.add_child(sp)

	_section("Visuais prontos")
	var pr := HFlowContainer.new()
	pr.add_theme_constant_override("h_separation", 6)
	pr.add_theme_constant_override("v_separation", 6)
	for preset in Catalog.presets(work.base_id):
		var pd: Dictionary = preset
		pr.add_child(_choice(str(pd.get("label", pd.get("id", ""))), false, func() -> void: apply_preset(pd)))
	_editor.add_child(pr)

	_section("Padrão da pelagem")
	var pt := HFlowContainer.new()
	pt.add_theme_constant_override("h_separation", 6)
	pt.add_theme_constant_override("v_separation", 6)
	for pid in Catalog.pattern_ids():
		var pat := str(pid)
		pt.add_child(_choice(str(Catalog.pattern(pat).get("label", pat)), work.pattern == pat, func() -> void: set_pattern(pat)))
	_editor.add_child(pt)

	for ch in CharacterAppearance.CHANNELS:
		var info := Catalog.color_channel(ch)
		var channel := str(ch)
		_section(str(info.get("label", ch)))
		_editor.add_child(_swatch_row(Catalog.palette(str(info.get("palette", "fur"))), work.get_color(channel),
			func(c: Color) -> void: set_channel_color(channel, c)))

	for slot_v in Catalog.slot_ids():
		var slot := str(slot_v)
		var options := Catalog.items_for(work.base_id, slot)
		if options.is_empty():
			continue
		_section(Catalog.slot_label(slot))
		var row := HFlowContainer.new()
		row.add_theme_constant_override("h_separation", 6)
		row.add_theme_constant_override("v_separation", 6)
		var worn := work.item_in(slot)
		row.add_child(_choice("Nenhum", worn == "", func() -> void: set_slot_item(slot, "")))
		for iid_v in options:
			var iid := str(iid_v)
			row.add_child(_choice(str(Catalog.item(iid).get("label", iid)), worn == iid, func() -> void: set_slot_item(slot, iid)))
		_editor.add_child(row)
		if worn != "" and bool(Catalog.item(worn).get("tint", true)):
			_editor.add_child(_swatch_row(Catalog.palette(str(Catalog.item(worn).get("palette", "fabric"))),
				work.items[slot]["color"], func(c: Color) -> void: set_slot_color(slot, c)))

	if _scroll != null:
		_scroll.set_deferred("scroll_vertical", scroll_v)


# ----------------------------------------------------------------------------- widgets
func _label(t: String, size: int) -> Label:
	var l := Label.new()
	l.text = t
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	return l


func _section(t: String) -> void:
	var l := _label(t, 15)
	l.add_theme_color_override("font_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	_editor.add_child(l)


func _small_button(t: String, cb: Callable) -> Button:
	var b := Button.new()
	b.text = t
	_style_choice(b, false)
	b.pressed.connect(cb)
	return b


func _choice(t: String, selected: bool, cb: Callable) -> Button:
	var b := Button.new()
	b.text = t
	b.toggle_mode = true
	b.button_pressed = selected
	_style_choice(b, selected)
	b.pressed.connect(cb)
	return b


func _style_choice(b: Button, selected: bool) -> void:
	var n := StyleBoxFlat.new()
	n.bg_color = MansionNoirTheme.COLOR_ACCENT_PRIMARY if selected else MansionNoirTheme.COLOR_SURFACE_SECONDARY
	n.border_color = MansionNoirTheme.COLOR_ACCENT_HOVER if selected else MansionNoirTheme.COLOR_BORDER_SUBTLE
	n.set_border_width_all(2 if selected else 1)
	n.set_corner_radius_all(8)
	n.content_margin_left = 10
	n.content_margin_right = 10
	n.content_margin_top = 4
	n.content_margin_bottom = 4
	var h := n.duplicate() as StyleBoxFlat
	h.bg_color = MansionNoirTheme.COLOR_ACCENT_HOVER if selected else MansionNoirTheme.COLOR_SURFACE_ELEVATED
	var d := n.duplicate() as StyleBoxFlat
	d.bg_color = Color(MansionNoirTheme.COLOR_SURFACE_SECONDARY, 0.45)
	for k in ["normal", "pressed", "focus"]:
		b.add_theme_stylebox_override(k, n)
	b.add_theme_stylebox_override("hover", h)
	b.add_theme_stylebox_override("hover_pressed", h)
	b.add_theme_stylebox_override("disabled", d)
	var txt_col := MansionNoirTheme.COLOR_TEXT_ON_ACCENT if selected else MansionNoirTheme.COLOR_TEXT_PRIMARY
	for k in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color", "font_hover_pressed_color"]:
		b.add_theme_color_override(k, txt_col)
	b.add_theme_color_override("font_disabled_color", MansionNoirTheme.COLOR_TEXT_MUTED)
	b.add_theme_font_size_override("font_size", 14)


func _swatch_row(palette: Array, current: Color, cb: Callable) -> Control:
	var row := HFlowContainer.new()
	row.add_theme_constant_override("h_separation", 4)
	row.add_theme_constant_override("v_separation", 4)
	for entry in palette:
		var c := Color.html(str(entry.get("color", "ffffff")))
		var sel := c.is_equal_approx(current) or c.to_html(false) == current.to_html(false)
		var sw := Button.new()
		sw.custom_minimum_size = Vector2(28, 28)
		sw.tooltip_text = str(entry.get("label", ""))
		var st := StyleBoxFlat.new()
		st.bg_color = c
		st.set_corner_radius_all(14)
		st.border_color = MansionNoirTheme.COLOR_ACCENT_PRIMARY if sel else MansionNoirTheme.COLOR_BORDER_SUBTLE
		st.set_border_width_all(3 if sel else 1)
		var hv := st.duplicate() as StyleBoxFlat
		hv.border_color = MansionNoirTheme.COLOR_ACCENT_HOVER
		hv.set_border_width_all(3)
		for k in ["normal", "pressed", "focus"]:
			sw.add_theme_stylebox_override(k, st)
		sw.add_theme_stylebox_override("hover", hv)
		var col := c
		sw.pressed.connect(func() -> void: cb.call(col))
		row.add_child(sw)
	var picker := ColorPickerButton.new()
	picker.custom_minimum_size = Vector2(44, 28)
	picker.tooltip_text = "Outra cor"
	picker.color = current
	picker.edit_alpha = false
	picker.popup_closed.connect(func() -> void: cb.call(picker.color))
	row.add_child(picker)
	return row
