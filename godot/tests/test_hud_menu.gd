extends SceneTree

## HUD-MENU-01: the "⋮" menu in the top-right corner.
## - the menu exists in the real HUD and the permanent "Construir [B]" button is gone
## - the popup lists Construir, Central, Pets, Gráficos, Todos os atalhos and Pausa with
##   their live keys (a remapped key shows up)
## - choosing "Modo Construção" enters the Builder; the menu hides and "Sair do Builder"
##   takes the corner; leaving the Builder brings the menu back
## - "Todos os atalhos" opens the controls card; Esc and a click outside close the popup
## Run: godot --headless --path godot -s res://tests/test_hud_menu.gd

var _passes := 0
var _fails := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _run() -> void:
	var main := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	await process_frame

	var menu = main.get("hud_menu")
	_assert(menu != null, "HUD has the ⋮ menu")
	if menu == null:
		_finish()
		return
	var btn: Button = menu.get_menu_button()
	_assert(btn.visible and btn.text == "⋮", "⋮ button visible outside the Builder")
	var builder_ui = main.get("builder_ui")
	_assert(not builder_ui._toggle_btn.visible, "No permanent 'Construir [B]' button outside the Builder")
	var vp := root.get_visible_rect().size
	var r := btn.get_global_rect()
	_assert(r.end.x <= vp.x and r.position.x > vp.x * 0.85 and r.position.y < 60.0, "⋮ sits in the top-right corner (%s in %s)" % [str(r), str(vp)])

	var ids: Array = []
	var keys := {}
	for row in menu.item_data():
		ids.append(row["id"])
		keys[row["id"]] = row["key"]
	_assert(ids == ["toggle_builder", "master_central", "open_pets", "open_wardrobe", "graphics", "controls_help", "pause_menu"], "Popup lists the world actions in order (%s)" % str(ids))
	_assert(keys["toggle_builder"] == "B" and keys["master_central"] == "Tab" and keys["open_pets"] == "P" and keys["open_wardrobe"] == "L" and keys["graphics"] == "G" and keys["controls_help"] == "F1" and keys["pause_menu"] == "Esc", "Each action shows its key (%s)" % str(keys))

	var input_settings = main.get("input_settings")
	input_settings.call("set_binding", "toggle_builder", KEY_K)
	await process_frame
	var remapped := ""
	for row in menu.item_data():
		if row["id"] == "toggle_builder":
			remapped = row["key"]
	_assert(remapped == "K", "Remapped key shows in the menu (%s)" % remapped)
	input_settings.call("set_binding", "toggle_builder", KEY_B)

	menu.open()
	await process_frame
	_assert(menu.is_open(), "⋮ opens the popup")
	var popup: Control = menu.get_node("HudMenuPopup")
	var pr := popup.get_global_rect()
	_assert(pr.end.x <= vp.x and pr.position.y >= r.end.y - 1.0, "Popup opens below the button, inside the screen (%s)" % str(pr))
	var item: Button = popup.find_child("Item_toggle_builder", true, false)
	_assert(item != null, "Popup has the Construir item")
	item.pressed.emit()
	await process_frame
	var bc = main.get("builder_controller")
	_assert(bc.is_active, "Choosing Modo Construção enters the Builder")
	_assert(not menu.is_open() and not btn.visible, "Menu closes and hides while the Builder is active")
	_assert(builder_ui._toggle_btn.visible and builder_ui._toggle_btn.text.begins_with("Sair"), "'Sair do Builder' takes the corner")
	bc.toggle_builder()
	await process_frame
	_assert(not bc.is_active and btn.visible and not builder_ui._toggle_btn.visible, "Leaving the Builder brings the ⋮ menu back")

	menu.open()
	var help_item: Button = popup.find_child("Item_controls_help", true, false)
	help_item.pressed.emit()
	await process_frame
	var card = main.get("controls_help_card")
	_assert(card.visible, "Todos os atalhos opens the controls card")
	card.close()

	menu.open()
	var esc := InputEventKey.new()
	esc.keycode = KEY_ESCAPE
	esc.pressed = true
	menu._input(esc)
	_assert(not menu.is_open(), "Esc closes the popup")
	menu.open()
	var click := InputEventMouseButton.new()
	click.button_index = MOUSE_BUTTON_LEFT
	click.pressed = true
	click.position = Vector2(vp.x * 0.3, vp.y * 0.5)
	menu._input(click)
	_assert(not menu.is_open(), "A click outside closes the popup")
	_finish()


func _finish() -> void:
	print("=== test_hud_menu: %d passed, %d failed ===" % [_passes, _fails])
	quit(1 if _fails > 0 else 0)
