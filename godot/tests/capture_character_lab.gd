extends SceneTree

## Picture of the character lab after a few clicks (needs a window, not headless).
## Run: Godot --path godot --position 5000,5000 -s res://tests/capture_character_lab.gd -- --out=<dir>


func _init() -> void:
	_run.call_deferred()


func _run() -> void:
	var out := "user://lab"
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out = arg.trim_prefix("--out=")
	DirAccess.make_dir_recursive_absolute(out)
	root.size = Vector2i(1600, 900)
	var lab := (load("res://scenes/character_lab.tscn") as PackedScene).instantiate() as CharacterLab
	root.add_child(lab)
	await _shot(out, "lab")
	lab.wear("hair", "hair_twintails")
	lab.wear("bottom", "jeans")
	lab.wear("top", "hoodie")
	lab.paint("top", "primary", Color("d9566e"))
	lab.expression = "wink"
	lab._play("wave")
	await _shot(out, "lab_changed")
	lab.undo()
	print("UNDO ", lab.look.module_in("top"), " ", lab.look.module_in("bottom"))
	quit()


func _shot(out: String, tag: String) -> void:
	await create_timer(0.8).timeout
	await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(out.path_join(tag + ".png"))
	print("SHOT ", tag)
