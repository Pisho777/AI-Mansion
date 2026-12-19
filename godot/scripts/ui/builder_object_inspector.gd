extends PanelContainer

## Contextual panel for the object picked with the Mover tool (BUILD-UI). Shows only the
## properties the builder really has (name, category, floor, position, rotation, size,
## support) and the actions it supports: rotate, duplicate (place another unit of the
## same asset with the same rotation) and remove. Every change goes through the
## BuilderController command stack, so undo/redo works. Hidden when nothing is selected.
## There is no scale: the builder does not scale objects.

const T := preload("res://scripts/ui/mansion_noir_theme.gd")
const S := preload("res://scripts/ui/builder_ui_style.gd")

signal rotate_requested
signal duplicate_requested
signal remove_requested
signal deselect_requested

const FLOOR_NAMES := {-1: "Porão", 0: "Térreo", 1: "2º andar", 2: "3º andar"}
const SUPPORT_NAMES := {
	"floor": "Piso", "wall": "Parede", "ceiling": "Teto", "surface": "Sobre móvel",
	"opening": "Abertura", "stair": "Escada",
}

var thumb: TextureRect
var name_label: Label
var category_label: Label
var rows: GridContainer
var hint_label: Label
var rotate_btn: Button
var duplicate_btn: Button
var remove_btn: Button

var object_id := ""
var _values: Dictionary = {} # row key -> Label


func _init() -> void:
	name = "BuilderObjectInspector"
	mouse_filter = Control.MOUSE_FILTER_STOP
	add_theme_stylebox_override("panel", S.panel(10, 12, 10))
	_build()
	visible = false


func _build() -> void:
	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 8)
	add_child(vbox)

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 8)
	vbox.add_child(head)
	thumb = TextureRect.new()
	thumb.custom_minimum_size = Vector2(44, 44)
	thumb.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	thumb.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	thumb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	head.add_child(thumb)
	var titles := VBoxContainer.new()
	titles.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	titles.add_theme_constant_override("separation", 0)
	head.add_child(titles)
	name_label = S.label("", 14, T.COLOR_ACCENT_PRIMARY)
	name_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	name_label.max_lines_visible = 2
	titles.add_child(name_label)
	category_label = S.label("", S.FONT_TINY, T.COLOR_TEXT_MUTED)
	titles.add_child(category_label)
	var close_btn := Button.new()
	close_btn.name = "Deselect"
	close_btn.text = "✕"
	close_btn.tooltip_text = "Desmarcar objeto [Esc]"
	close_btn.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	S.apply_tool_button(close_btn, S.FONT_SMALL, 6, 1)
	close_btn.pressed.connect(func() -> void: deselect_requested.emit())
	head.add_child(close_btn)

	rows = GridContainer.new()
	rows.columns = 2
	rows.add_theme_constant_override("h_separation", 12)
	rows.add_theme_constant_override("v_separation", 3)
	vbox.add_child(rows)
	for key in [["floor", "Andar"], ["position", "Posição"], ["rotation", "Rotação"], ["size", "Tamanho"], ["support", "Apoio"]]:
		rows.add_child(S.label(str(key[1]), S.FONT_TINY, T.COLOR_TEXT_MUTED))
		var val := S.label("", S.FONT_SMALL, T.COLOR_TEXT_PRIMARY)
		rows.add_child(val)
		_values[str(key[0])] = val

	hint_label = S.label("Clique no destino para mover.", S.FONT_TINY, T.COLOR_TEXT_SECONDARY)
	hint_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	vbox.add_child(hint_label)

	var actions := HBoxContainer.new()
	actions.add_theme_constant_override("separation", 6)
	vbox.add_child(actions)
	rotate_btn = Button.new()
	rotate_btn.name = "RotateSelected"
	rotate_btn.text = "Girar 90°"
	rotate_btn.tooltip_text = "Girar o objeto 90° [R]"
	S.apply_action_button(rotate_btn)
	rotate_btn.pressed.connect(func() -> void: rotate_requested.emit())
	actions.add_child(rotate_btn)
	duplicate_btn = Button.new()
	duplicate_btn.name = "DuplicateSelected"
	duplicate_btn.text = "Duplicar"
	duplicate_btn.tooltip_text = "Posicionar outra unidade deste objeto, com a mesma rotação (clique no destino)"
	S.apply_action_button(duplicate_btn)
	duplicate_btn.pressed.connect(func() -> void: duplicate_requested.emit())
	actions.add_child(duplicate_btn)
	remove_btn = Button.new()
	remove_btn.name = "RemoveSelected"
	remove_btn.text = "Remover"
	remove_btn.tooltip_text = "Remover o objeto (Desfazer [Ctrl+Z] restaura)"
	S.apply_action_button(remove_btn, "danger")
	remove_btn.pressed.connect(func() -> void: remove_requested.emit())
	actions.add_child(remove_btn)


## `info` = BuilderController.get_selected_object_info(); empty hides the panel.
func show_object(info: Dictionary, texture: Texture2D = null) -> void:
	if info.is_empty():
		object_id = ""
		visible = false
		return
	object_id = str(info.get("id", ""))
	name_label.text = str(info.get("name", ""))
	category_label.text = str(info.get("category_label", ""))
	thumb.texture = texture
	var p: Vector3 = info.get("position", Vector3.ZERO)
	(_values["floor"] as Label).text = str(FLOOR_NAMES.get(int(info.get("floor", 0)), "Andar %d" % int(info.get("floor", 0))))
	(_values["position"] as Label).text = "x %.2f · z %.2f · y %.2f m" % [p.x, p.z, p.y]
	(_values["rotation"] as Label).text = "%d°" % int(round(float(info.get("rotation_deg", 0.0))))
	var dim: Dictionary = info.get("dimensions", {})
	(_values["size"] as Label).text = (
		"%.2f × %.2f × %.2f m" % [float(dim.get("x", 0)), float(dim.get("z", 0)), float(dim.get("y", 0))]
		if not dim.is_empty() else "—"
	)
	(_values["support"] as Label).text = str(SUPPORT_NAMES.get(str(info.get("support_type", "floor")), str(info.get("support_type", ""))))
	var stock := str(info.get("stock_note", ""))
	duplicate_btn.disabled = bool(info.get("duplicate_blocked", false))
	duplicate_btn.tooltip_text = (
		"Sem unidades livres no inventário — adquira na Loja [TAB]" if duplicate_btn.disabled
		else "Posicionar outra unidade deste objeto, com a mesma rotação (clique no destino)"
	)
	hint_label.text = "Clique no destino para mover." + ("" if stock == "" else " " + stock)
	visible = true
