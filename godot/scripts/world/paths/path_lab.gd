extends Node3D
## Test bench of the procedural paths (PATH-PROC-01), scenes/path_lab.tscn.
## Open with scripts/abrir-laboratorio-de-caminhos.cmd. Args after "--":
## --capture=<dir> takes the evidence pictures and quits; --save=<file> uses another file.

const AREA := Rect2(-34, -26, 68, 52)
const STEP := 0.5
const NAMES := {"reto": "Caminho reto", "curvo": "Caminho curvo", "sinuoso": "Trilha de terra", "ramal": "Ramificação", "praca": "Praça"}
## [key, label, from, to, step, belongs to the style]
const SLIDERS := [
	["width", "Largura (m)", 1.0, 7.0, 0.1, false],
	["wobble", "Variação da largura", 0.0, 0.5, 0.01, false],
	["softness", "Suavidade da borda (m)", 0.02, 1.2, 0.01, true],
	["irregularity", "Irregularidade", 0.0, 1.5, 0.01, true],
	["invasion", "Grama nas juntas", 0.0, 1.0, 0.01, true],
	["stone_size", "Tamanho das pedras (m)", 0.2, 1.6, 0.01, true],
	["rotation", "Rotação das pedras (°)", 0.0, 180.0, 1.0, true],
	["variation", "Variação de cor", 0.0, 1.0, 0.01, true],
	["seed", "Semente", 1.0, 50.0, 1.0, false],
]

var net: PathNetwork
var file := "user://path_lab.json"
var ground := ShaderMaterial.new()
var chosen := "curvo"
var target := Vector3(0, 0, 1)
var dist := 48.0
var yaw := 18.0
var pitch := 52.0
var _hills := FastNoiseLite.new()
var _grass: ScatterField
var _spots: Array[Transform3D] = []
var _tones := PackedColorArray()
var _camera := Camera3D.new()
var _rows := {}
var _status := Label.new()
var _picker := OptionButton.new()
var _filling := false
var _grass_due := -1.0


static func sample() -> PathNetwork:
	var n := PathNetwork.new(AREA)
	for id: String in ["reto", "curvo", "ramal", "praca"]:
		n.styles[id] = PathStyle.preset("road" if id == "reto" else ("plaza" if id == "praca" else "flagstone"))
	n.styles["sinuoso"] = PathStyle.preset("trail")
	n.put("reto", {"points": [[-30, 17], [30, 17]], "width": 4.0, "style": "reto", "seed": 3})
	n.put("curvo", {"points": [[-29, -14], [-18, -17], [-9, -9], [-2, 2], [8, 6], [16, 0], [27, -4]], "width": 3.0, "widths": [1.0, 0.8, 1.2, 1.0, 1.5, 1.0], "style": "curvo", "seed": 8})
	n.put("ramal", {"points": [[8, 6], [6, 11], [8, 17]], "width": 2.4, "style": "ramal", "seed": 5})
	n.put("sinuoso", {"points": [[-26, 16], [-22, 8], [-25, 1], [-19, -5], [-23, -11], [-18, -17]], "width": 1.6, "style": "sinuoso", "seed": 12})
	n.put("praca", {"kind": "area", "points": [[17, -1]], "radius": 5.5, "style": "praca", "seed": 2})
	n.update()
	return n


func _ready() -> void:
	var capture := ""
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--capture="):
			capture = a.trim_prefix("--capture=")
		elif a.begins_with("--save="):
			file = a.trim_prefix("--save=")
	_hills.seed = 4
	_hills.frequency = 0.035
	net = PathNetwork.load_from(file) if capture == "" else null
	var fresh := net == null
	if fresh:
		net = sample()
	_light()
	_build_ground()
	_scatter()
	net.apply_to(ground)
	_plant()
	_panel()
	_say("Exemplo novo" if fresh else "Caminhos salvos carregados")
	add_child(_camera)
	_camera.fov = 34.0
	_camera.make_current()
	_aim()
	if capture != "":
		_capture(capture)


func height(p: Vector2) -> float:
	return _hills.get_noise_2d(p.x, p.y) * 2.2


func _light() -> void:
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-46, -38, 0)
	sun.light_color = Color(1.0, 0.95, 0.86)
	sun.light_energy = 0.95
	sun.shadow_enabled = true
	add_child(sun)
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.55, 0.72, 0.84)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.72, 0.80, 0.92)
	env.ambient_light_energy = 0.35
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)


func _build_ground() -> void:
	var nx := int(AREA.size.x / STEP) + 1
	var nz := int(AREA.size.y / STEP) + 1
	var v := PackedVector3Array()
	var n := PackedVector3Array()
	var idx := PackedInt32Array()
	for z in nz:
		for x in nx:
			var p := AREA.position + Vector2(x, z) * STEP
			v.append(Vector3(p.x, height(p), p.y))
			n.append(Vector3(height(p - Vector2(STEP, 0)) - height(p + Vector2(STEP, 0)), 2.0 * STEP, height(p - Vector2(0, STEP)) - height(p + Vector2(0, STEP))).normalized())
			if x < nx - 1 and z < nz - 1:
				var q := z * nx + x
				idx.append_array([q, q + 1, q + nx, q + 1, q + nx + 1, q + nx])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	arr[Mesh.ARRAY_NORMAL] = n
	arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	ground.shader = preload("res://shaders/terrain_blend.gdshader")
	var mi := MeshInstance3D.new()
	mi.name = "Superficie"
	mi.mesh = m
	mi.material_override = ground
	add_child(mi)


func _scatter() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 9
	for i in 30000:
		var p := Vector2(rng.randf_range(AREA.position.x, AREA.end.x), rng.randf_range(AREA.position.y, AREA.end.y))
		var b := Basis.from_euler(Vector3(rng.randf_range(-0.1, 0.1), rng.randf() * TAU, rng.randf_range(-0.1, 0.1))).scaled_local(Vector3.ONE * rng.randf_range(0.9, 1.35))
		_spots.append(Transform3D(b, Vector3(p.x, height(p) - 0.02, p.y)))
		_tones.append(Color(rng.randf(), rng.randf(), rng.randf(), 0.0))


## Grass blades follow the same map: none on the stones, short ones over the edge.
func _plant() -> void:
	if _grass != null:
		_grass.queue_free()
	_grass = ScatterField.new()
	add_child(_grass)
	var places: Array[Transform3D] = []
	var tones := PackedColorArray()
	for i in _spots.size():
		var o := _spots[i].origin
		var d := net.inside(Vector2(o.x, o.z))
		var limit := -0.12 + (_tones[i].r - 0.5) * 0.5
		if d > limit:
			continue
		var t := _spots[i]
		t.basis = t.basis.scaled(Vector3.ONE * lerpf(0.55, 1.0, smoothstep(0.1, -0.7, d)))
		places.append(t)
		tones.append(_tones[i])
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://shaders/grass_tuft.gdshader")
	_grass.add("Grama", [[GrassTuftMesh.get_full_tuft("short", 2), 24.0], [GrassTuftMesh.get_tuft_lod("short"), 8.0]], places, {"material": mat, "custom": tones, "cell": 12.0, "full_from": 30.0})


# --- Panel -----------------------------------------------------------------------------------

func _panel() -> void:
	var layer := CanvasLayer.new()
	layer.name = "Painel"
	add_child(layer)
	var box := PanelContainer.new()
	box.position = Vector2(16, 16)
	box.custom_minimum_size.x = 330
	layer.add_child(box)
	var pad := MarginContainer.new()
	for side: String in ["left", "right", "top", "bottom"]:
		pad.add_theme_constant_override("margin_" + side, 14)
	box.add_child(pad)
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 5)
	pad.add_child(col)
	var title := Label.new()
	title.text = "Laboratório de caminhos"
	title.add_theme_font_size_override("font_size", 20)
	col.add_child(title)
	for id: String in NAMES:
		_picker.add_item(NAMES[id])
		_picker.set_item_metadata(_picker.item_count - 1, id)
	_picker.item_selected.connect(func(i: int) -> void:
		chosen = _picker.get_item_metadata(i)
		_fill())
	_picker.select(NAMES.keys().find(chosen))
	col.add_child(_picker)
	for r: Array in SLIDERS:
		var name_row := HBoxContainer.new()
		var l := Label.new()
		l.text = r[1]
		l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var val := Label.new()
		name_row.add_child(l)
		name_row.add_child(val)
		col.add_child(name_row)
		var s := HSlider.new()
		s.min_value = r[2]
		s.max_value = r[3]
		s.step = r[4]
		s.focus_mode = Control.FOCUS_NONE
		s.value_changed.connect(func(v: float) -> void:
			val.text = str(snappedf(v, 0.01))
			if not _filling:
				set_value(r[0], v))
		col.add_child(s)
		_rows[r[0]] = [s, val]
	var buttons := HBoxContainer.new()
	col.add_child(buttons)
	for b: Array in [["Salvar", func() -> void: _say("Salvo" if net.save(file) else "Não consegui salvar")], ["Carregar", _reload], ["Exemplo", func() -> void: _use(sample(), "Exemplo restaurado")]]:
		var btn := Button.new()
		btn.text = b[0]
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.focus_mode = Control.FOCUS_NONE
		btn.pressed.connect(b[1])
		buttons.add_child(btn)
	_status.add_theme_color_override("font_color", Color(0.75, 0.85, 0.70))
	col.add_child(_status)
	var help := Label.new()
	help.text = "Arrastar: mover   Botão direito: girar   Roda: zoom"
	help.add_theme_font_size_override("font_size", 12)
	col.add_child(help)
	_fill()


func _say(t: String) -> void:
	_status.text = t


func _fill() -> void:
	_filling = true
	for r: Array in SLIDERS:
		var from: Dictionary = net.styles[net.paths[chosen]["style"]] if r[5] else net.paths[chosen]
		var key: String = "radius" if r[0] == "width" and net.paths[chosen]["kind"] == "area" else r[0]
		var row: Array = _rows[r[0]]
		row[0].value = float(from[key])
		row[1].text = str(snappedf(float(from[key]), 0.01))
	_filling = false


func set_value(key: String, v: float) -> void:
	var p: Dictionary = net.paths[chosen]
	for r: Array in SLIDERS:
		if r[0] == key and r[5]:
			var st: Dictionary = net.styles[p["style"]].duplicate()
			st[key] = v
			net.set_style(p["style"], st)
	if p.has(key):
		var q := p.duplicate(true)
		q["radius" if key == "width" and p["kind"] == "area" else key] = v
		net.put(chosen, q)
	var t := Time.get_ticks_usec()
	net.apply_to(ground)
	_say("Atualizado em %.1f ms" % ((Time.get_ticks_usec() - t) / 1000.0))
	_grass_due = 0.25


func _reload() -> void:
	var n := PathNetwork.load_from(file)
	if n == null:
		_say("Ainda não há caminhos salvos")
	else:
		_use(n, "Caminhos salvos carregados")


func _use(n: PathNetwork, msg: String) -> void:
	net = n
	net.apply_to(ground)
	_plant()
	_fill()
	_say(msg)


# --- Camera ----------------------------------------------------------------------------------

func _aim() -> void:
	var y := deg_to_rad(yaw)
	var p := deg_to_rad(pitch)
	_camera.look_at_from_position(target + Vector3(sin(y) * cos(p), sin(p), cos(y) * cos(p)) * dist, target)


func _process(delta: float) -> void:
	WorldWind.tick(minf(delta, 0.05))
	if _grass_due > 0.0:
		_grass_due -= delta
		if _grass_due <= 0.0:
			_plant()


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed:
		if event.button_index == MOUSE_BUTTON_WHEEL_UP:
			dist = maxf(4.0, dist * 0.9)
		elif event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			dist = minf(90.0, dist * 1.1)
	elif event is InputEventMouseMotion:
		if event.button_mask & MOUSE_BUTTON_MASK_RIGHT:
			yaw -= event.relative.x * 0.25
			pitch = clampf(pitch + event.relative.y * 0.2, 8.0, 88.0)
		elif event.button_mask & MOUSE_BUTTON_MASK_LEFT:
			var m: Vector2 = (-event.relative * dist * 0.0009).rotated(-deg_to_rad(yaw))
			target += Vector3(m.x, 0, m.y)
			target.y = height(Vector2(target.x, target.z))
	elif event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		get_tree().quit()
	_aim()


func _capture(dir: String) -> void:
	print("GRASS cells ", _grass.cell_count(), " ", _grass.get_child_count(), " ", (_grass.get_child(0) as MultiMeshInstance3D).multimesh.instance_count)
	var shots := {"geral": [Vector3(0, 0, 1), 58.0, 18.0, 52.0], "curva": [Vector3(-3, 0, 1), 17.0, 18.0, 50.0], "praca": [Vector3(13, 0, 2), 24.0, 10.0, 48.0], "terra": [Vector3(-23, 0, -2), 20.0, 20.0, 50.0], "perto": [Vector3(4, 0, 6.5), 7.0, 25.0, 45.0], "reto": [Vector3(0, 0, 17), 16.0, 0.0, 42.0]}
	for k: String in shots:
		target = shots[k][0]
		target.y = height(Vector2(target.x, target.z))
		dist = shots[k][1]
		yaw = shots[k][2]
		pitch = shots[k][3]
		_aim()
		get_node("Painel").visible = k == "geral"
		await get_tree().create_timer(0.5).timeout
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png(dir + "/lab_" + k + ".png")
	get_tree().quit()
