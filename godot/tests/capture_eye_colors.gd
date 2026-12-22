extends "res://tests/capture_modular_characters.gd"

## The sculpted eye in other colours and half way through a blink (needs a window).


func _run() -> void:
	_setup_stage()
	var vs: Array = []
	var colors := ["2fae9f", "5b74c9", "c2703d", "8a5cc2", "c94a5a"]
	for i in 10:
		var look := CharacterLook.from_dict({})
		look.equip("eyes_round", {"primary": Color(colors[i])} if i < 5 else {})
		var v := _spawn(look, Vector3(-1.2 + (i % 5) * 0.6, 0.55 * (1 - int(i / 5.0)), -0.5 * (1 - int(i / 5.0))), 0.0 if i < 5 else -0.55)
		v.anim_player.pause()
		if i >= 5:
			v.face.apply({"eyes": {"blink": [0.25, 0.5, 0.75, 0.9, 1.0][i - 5]}}, "custom", true)
		vs.append(v)
	_view(Vector3(0, 1.28, 0), 1.72, 0, 0)
	await _shot("eye_colors")
	quit()
