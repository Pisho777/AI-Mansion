extends SceneTree
## Turns the pictures of make_path_textures.py into resources, which need no import
## step and keep the exact values. PathStyle stacks them into texture arrays when it loads.
## godot --headless --path godot -s <this file> -- <folder with the PNG files>

func _init() -> void:
	var from := OS.get_cmdline_user_args()[0]
	for m in PathStyle.MATERIALS:
		for suffix: String in ["shape", "relief"]:
			# The PNG itself inside a resource: exported with the game, small and exact.
			var box := Resource.new()
			box.set_meta("png", FileAccess.get_file_as_bytes("%s/%s_%s.png" % [from, m, suffix]))
			print(m, " ", suffix, " saved ", ResourceSaver.save(box, PathStyle.TEXTURE_PATH % [m, suffix]))
	quit()
