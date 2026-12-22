extends Node
## Free camera for the world map mock-up (scripts/abrir-mapa-do-mundo.cmd).

## target, distance, yaw, pitch
const VIEWS: Array = [
	[Vector3(42, 0, 2), 215.0, 24.0, 48.0], [Vector3(66, 4, -68), 62.0, 20.0, 28.0], [Vector3(-20, 9, -44), 52.0, 30.0, 26.0],
	[Vector3(57, 2, 12), 46.0, 14.0, 24.0], [Vector3(70, 0, 48), 78.0, 20.0, 32.0], [Vector3(0, 2, 6), 82.0, 24.0, 38.0], [Vector3(102, 1, -8), 72.0, 24.0, 38.0],
]
const HINT := "Nosso Mundo: maquete do mapa principal\n1 geral   2 cachoeira   3 mirante   4 ponte   5 lago   6 mansão   7 escritório\nW A S D ou arrastar: mover   Q/E ou botão direito: girar   roda: zoom   F1 dia   F2 tarde   F3 noite   M 40 maids   H esconder   Esc sair"

var main: Node
var land: Node3D
var vp: SubViewport
var camera := Camera3D.new()
var hud := Label.new()
var target := Vector3.ZERO
var dist := 215.0
var yaw := 24.0
var pitch := 48.0
var _goal: Array = VIEWS[0]
var _gliding := false


func _ready() -> void:
	vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	var layer := CanvasLayer.new()
	layer.layer = 90
	add_child(layer)
	var picture := TextureRect.new()
	picture.set_anchors_preset(Control.PRESET_FULL_RECT)
	picture.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	picture.stretch_mode = TextureRect.STRETCH_SCALE
	picture.texture = vp.get_texture()
	picture.mouse_filter = Control.MOUSE_FILTER_IGNORE
	layer.add_child(picture)
	hud.text = HINT
	hud.position = Vector2(18, 14)
	hud.add_theme_color_override("font_outline_color", Color(0.05, 0.06, 0.09, 0.9))
	hud.add_theme_constant_override("outline_size", 7)
	layer.add_child(hud)
	vp.add_child(camera)
	camera.fov = 34.0
	camera.near = 0.5
	camera.far = 700.0
	camera.make_current()
	get_tree().root.size_changed.connect(_fit)
	_fit()
	go(0)
	_snap()


func _fit() -> void:
	vp.size = DisplayServer.window_get_size().max(Vector2i(320, 200))


func go(i: int) -> void:
	_goal = VIEWS[i]
	_gliding = true


func _snap() -> void:
	target = _goal[0]
	dist = _goal[1]
	yaw = _goal[2]
	pitch = _goal[3]
	_gliding = false
	_aim()


## Puts maids on the paths, or takes them away.
func crowd(n: int) -> void:
	var old := land.get_parent().get_node_or_null("Maids")
	if old != null:
		old.free()
		return
	var c: Node3D = load("res://tests/mockup_maids.gd").new()
	c.name = "Maids"
	c.land = land
	land.get_parent().add_child(c)
	c.fill(n)


func light(hour: float) -> void:
	main.set("time_of_day_hours", hour)
	main.call("_apply_day_night_lighting")


func _aim() -> void:
	var y := deg_to_rad(yaw)
	var p := deg_to_rad(pitch)
	var at := target + Vector3(sin(y) * cos(p), sin(p), cos(y) * cos(p)) * dist
	at.y = maxf(at.y, float(land.call("height", Vector2(at.x, at.z))) + 1.5)
	camera.look_at_from_position(at, target)


func _pan(m: Vector2) -> void:
	_gliding = false
	var q := m.rotated(-deg_to_rad(yaw))
	target.x = clampf(target.x + q.x, -70.0, 150.0)
	target.z = clampf(target.z + q.y, -95.0, 95.0)


func _down(a: Key, b: Key) -> float:
	return 1.0 if Input.is_physical_key_pressed(a) or Input.is_physical_key_pressed(b) else 0.0


func _process(delta: float) -> void:
	var dt := minf(delta, 0.05)
	WorldWind.tick(dt)
	var move := Vector2(_down(KEY_D, KEY_RIGHT) - _down(KEY_A, KEY_LEFT), _down(KEY_S, KEY_DOWN) - _down(KEY_W, KEY_UP))
	if move != Vector2.ZERO:
		_pan(move * dt * dist * 0.6)
	yaw += (_down(KEY_E, KEY_E) - _down(KEY_Q, KEY_Q)) * dt * 60.0
	if _gliding:
		var k := 1.0 - exp(-dt * 3.5)
		target = target.lerp(_goal[0], k)
		dist = lerpf(dist, _goal[1], k)
		yaw = rad_to_deg(lerp_angle(deg_to_rad(yaw), deg_to_rad(_goal[2]), k))
		pitch = lerpf(pitch, _goal[3], k)
		_gliding = target.distance_to(_goal[0]) > 0.05 or absf(dist - float(_goal[1])) > 0.05
	else:
		var ground := maxf(float(land.call("height", Vector2(target.x, target.z))), 0.0) + 1.0
		target.y = lerpf(target.y, ground, 1.0 - exp(-dt * 4.0))
	_aim()


func _input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed:
		if event.button_index == MOUSE_BUTTON_WHEEL_UP:
			_gliding = false
			dist = maxf(8.0, dist * 0.9)
		elif event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			_gliding = false
			dist = minf(260.0, dist * 1.1)
	elif event is InputEventMouseMotion:
		if event.button_mask & MOUSE_BUTTON_MASK_RIGHT:
			_gliding = false
			yaw -= event.relative.x * 0.25
			pitch = clampf(pitch + event.relative.y * 0.2, 8.0, 85.0)
		elif event.button_mask & MOUSE_BUTTON_MASK_LEFT:
			_pan(-event.relative * dist * 0.00075)
	elif event is InputEventKey and event.pressed and not event.echo:
		var n: int = event.keycode - KEY_1
		if n >= 0 and n < VIEWS.size():
			go(n)
		match event.keycode:
			KEY_F1: light(14.0)
			KEY_F2: light(17.6)
			KEY_F3: light(22.0)
			KEY_M: crowd(40)
			KEY_H: hud.visible = not hud.visible
			KEY_ESCAPE: get_tree().quit()
	get_viewport().set_input_as_handled()
