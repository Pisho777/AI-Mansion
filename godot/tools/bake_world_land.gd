extends SceneTree
## Calculates the land of the main map and writes res://assets/world_map/land.res.
## godot --headless --path godot -s res://tools/bake_world_land.gd


func _init() -> void:
	var t := Time.get_ticks_msec()
	var d := WorldLandMaker.new().make()
	var err := ResourceSaver.save(d, WorldLandData.PATH, ResourceSaver.FLAG_COMPRESS)
	print("land baked in ", Time.get_ticks_msec() - t, " ms, saved: ", error_string(err))
	for k: String in d.places:
		print("  ", k, " ", (d.places[k] as PackedFloat32Array).size() / WorldLandData.FLOATS)
	quit(0 if err == OK else 1)
