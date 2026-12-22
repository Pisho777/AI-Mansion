class_name WardrobePanel
extends CharacterLab

## Wardrobe inside the game ([L]): the workbench of the modular characters pointed at
## somebody who lives in the mansion. Choose the Master or any NPC at the top; what is worn
## here appears on the character in the world a moment later and is kept by LookStore under
## that character alone, so two agents of one provider can dress differently.

signal panel_visibility_changed(is_open: bool)
signal look_changed(look_key: String)

const APPLY_DELAY := 0.35 # seconds without changes before the world character is dressed

## [{"node": Character2DIn3D, "label": String}] in display order.
var people: Array[Dictionary] = []
var target: Character2DIn3D = null
var input_settings: RefCounted = null

var _who: OptionButton
var _apply_in: float = -1.0
var _built: bool = false


func _ready() -> void:
	name = "WardrobePanel"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	visible = false


# ------------------------------------------------------------------ open / close
func open_panel(everybody: Array[Dictionary], who: Character2DIn3D = null) -> void:
	people = everybody.filter(func(p: Dictionary) -> bool: return is_instance_valid(p["node"]))
	if people.is_empty() or visible:
		return
	_build_once()
	visible = true
	if Library.available():
		_fill_people()
		dress(who if who != null else people[0]["node"])
	panel_visibility_changed.emit(true)


func close_panel() -> void:
	if not visible:
		return
	apply_now()
	visible = false
	target = null
	if visual != null: # nothing animates behind the closed panel
		visual.queue_free()
		visual = null
	panel_visibility_changed.emit(false)


func _unhandled_input(event: InputEvent) -> void:
	if not visible or not (event is InputEventKey) or not event.pressed or event.echo:
		return
	var mine: bool = input_settings.matches_key("open_wardrobe", event) if input_settings != null else event.keycode == KEY_L
	if mine or event.keycode == KEY_ESCAPE:
		close_panel()
		get_viewport().set_input_as_handled()


# ------------------------------------------------------------------ the person being dressed
func dress(who: Character2DIn3D) -> void:
	apply_now()
	target = who
	_undo.clear()
	for i in _who.item_count:
		if people[i]["node"] == who:
			_who.select(i)
	use_look(who.current_look(), false)
	_apply_in = -1.0 # showing a look is not a change
	_say("As mudanças aparecem na hora em %s e ficam salvas." % _label_of(who))


## Every look keeps the height of the person who puts it on.
func use_look(l: CharacterLook, undoable: bool = true) -> void:
	if target != null and is_instance_valid(target):
		l.height_m = target.look_height()
	super.use_look(l, undoable)


func _draw_character() -> void:
	super._draw_character()
	_apply_in = APPLY_DELAY


func _process(delta: float) -> void:
	super._process(delta)
	if _apply_in >= 0.0:
		_apply_in -= delta
		if _apply_in < 0.0:
			_apply()


## Dresses the character in the world without waiting for the delay.
func apply_now() -> void:
	if _dirty: # a colour chosen in this very frame
		_draw_character()
	if _apply_in >= 0.0:
		_apply()


func _apply() -> void:
	_apply_in = -1.0
	if target == null or not is_instance_valid(target) or look == null:
		return
	var key := target.look_key()
	if not LookStore.assign(key, look):
		_say("Não consegui salvar o visual.")
	target.refresh_look()
	look_changed.emit(key)


func restore_default() -> void:
	if target == null or not is_instance_valid(target):
		return
	_remember()
	LookStore.assign(target.look_key(), null)
	target.refresh_look()
	use_look(target.current_look(), false)
	_apply_in = -1.0
	look_changed.emit(target.look_key())
	_say("%s voltou ao visual padrão." % _label_of(target))


func _label_of(who: Character2DIn3D) -> String:
	for p in people:
		if is_instance_valid(p["node"]) and p["node"] == who:
			return str(p["label"])
	return ""


# ------------------------------------------------------------------ layout
func _build_once() -> void:
	if _built:
		return
	_built = true
	preset_heading = "Guardar este conjunto"
	var back := ColorRect.new()
	back.color = Noir.COLOR_SURFACE_PRIMARY
	back.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(back)
	var page := VBoxContainer.new()
	page.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	page.add_theme_constant_override("separation", 0)
	add_child(page)
	page.add_child(_build_header())
	var body := Control.new()
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	page.add_child(body)
	if not Library.available():
		body.add_child(_missing_note())
		return
	_build_ui(body)


func _build_header() -> Control:
	var panel := PanelContainer.new()
	panel.add_theme_stylebox_override("panel", Noir.make_panel_style(Noir.COLOR_SURFACE_PRIMARY, 0))
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	panel.add_child(row)
	var title := _title("Guarda-roupa")
	title.add_theme_font_size_override("font_size", 18)
	row.add_child(title)
	_who = OptionButton.new()
	_who.focus_mode = Control.FOCUS_NONE
	_who.custom_minimum_size.x = 260
	_who.clip_text = true
	_who.fit_to_longest_item = false
	_who.tooltip_text = "Quem você quer vestir"
	Noir.apply_button_variant(_who)
	_who.item_selected.connect(func(i: int) -> void:
		if is_instance_valid(people[i]["node"]):
			dress(people[i]["node"])
		else: # an agent left the mansion while the panel was open
			people = people.filter(func(p: Dictionary) -> bool: return is_instance_valid(p["node"]))
			_fill_people()
			dress(people[0]["node"]))
	row.add_child(_who)
	row.add_child(_button("Voltar ao padrão", restore_default))
	var gap := Control.new()
	gap.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(gap)
	row.add_child(_button("Fechar", close_panel, "primary"))
	return panel


func _fill_people() -> void:
	_who.clear()
	for p in people:
		_who.add_item(str(p["label"]))
