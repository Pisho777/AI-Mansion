class_name WorkstationMonitor
extends Node3D

## Workstation monitor built from the Master's "Monitor Crell1" model (WS-MON-01).
##
## One reusable node for every computer in the world: it loads monitor_crell.glb (built by
## scripts/art/monitor/build_monitor.sh), puts a ShaderMaterial on the "Screen" surface only,
## and swaps that screen's texture between the station wallpaper and the agent's frames
## without rebuilding the object or its materials. When the GLB is missing (fresh checkout
## without the git-ignored art) it builds a plain box monitor with the same screen size, so
## the station still works.
##
## Display modes come from the WorkstationDirector (distance and interaction):
##   far         -> wallpaper only
##   near        -> last agent frame if one exists (marked "not live"), else wallpaper
##   interactive -> newest frame; marked live only while a live capture feeds it

signal station_interacted(monitor: WorkstationMonitor)

const MODEL_PATH := "res://assets/models/monitor_crell.glb"
const SCREEN_SHADER := preload("res://shaders/workstation_screen.gdshader")
## Physical screen face of Monitor Crell1 (metres, before node scale).
const SCREEN_SIZE := Vector2(0.5998, 0.3374)
const MODEL_SIZE := Vector3(0.618, 0.517, 0.201)
const KEYBOARD_Z := 0.28
const GROUP := "workstation_monitors"

const STATUS_COLORS := {
	"off": Color(0, 0, 0, 0),
	"active": Color(0.42, 0.84, 0.96, 0.9),
	"review": Color(0.92, 0.68, 0.26, 0.9),
	"error": Color(0.88, 0.34, 0.36, 0.95),
}

@export var workstation_id: String = ""
@export var room_id: String = ""
@export var display_label: String = "Estação"

var display_mode: String = "far"
var status_mode: String = "off"
var wallpaper_id: String = ""
## Frame metadata from the backend: frameId, sequence, capturedAt, width, height, source.
var frame_meta: Dictionary = {}
var frame_is_live: bool = false
var uses_fallback_model: bool = false

var _screen_mesh: MeshInstance3D = null
var _material: ShaderMaterial = null
var _wall_tex: Texture2D = null
var _frame_tex: ImageTexture = null
var _shown_kind: String = ""
var _click_age: float = -1.0
var _nav_flash: float = 0.0
var _cursor_alpha: float = 0.0
var _cursor_hold: float = 0.0
var _interact_body: StaticBody3D = null

static var _model_scene: PackedScene = null
static var _model_checked: bool = false


static func create(ws_id: String, p_room_id: String = "", label: String = "") -> WorkstationMonitor:
	var m := WorkstationMonitor.new()
	m.workstation_id = ws_id
	m.room_id = p_room_id
	m.display_label = label if label != "" else ws_id
	m.name = "Monitor_%s" % ws_id if ws_id != "" else "Monitor"
	return m


## Places a monitor on a desk: pos is the desk-top point under the stand, yaw turns the
## screen (+Z) towards the chair, like the old computer.glb call sites.
static func spawn(
	parent: Node3D,
	node_name: String,
	pos: Vector3,
	yaw_deg: float,
	uniform_scale: float,
	ws_id: String,
	p_room_id: String,
	label: String
) -> WorkstationMonitor:
	var m := create(ws_id, p_room_id, label)
	m.name = node_name
	m.position = pos
	m.rotation_degrees.y = yaw_deg
	m.scale = Vector3.ONE * uniform_scale
	parent.add_child(m)
	return m


func _ready() -> void:
	add_to_group(GROUP)
	if workstation_id == "":
		# Builder-placed monitor: the holder carries the placed object's id.
		var holder := get_parent()
		if holder != null and holder.has_meta("object_id"):
			workstation_id = str(holder.get_meta("object_id"))
			room_id = ""
			display_label = "Monitor Crell"
	if _screen_mesh == null:
		_build_model()
	_build_interactable()
	set_process(false)
	_refresh_screen()


# ------------------------------------------------------------------ public API

func get_screen_mesh() -> MeshInstance3D:
	return _screen_mesh


func get_screen_material() -> ShaderMaterial:
	return _material


## The texture the screen shows right now (the station panel shows the same one).
func get_screen_texture() -> Texture2D:
	if _shown_kind == "frame" and _frame_tex != null:
		return _frame_tex
	return _wall_tex


func get_shown_kind() -> String:
	return _shown_kind


## The agent frame texture (null when there is none), for the station panel.
func get_frame_texture() -> Texture2D:
	return _frame_tex


func has_frame() -> bool:
	return _frame_tex != null and not frame_meta.is_empty()


func set_wallpaper_texture(tex: Texture2D, p_wallpaper_id: String) -> void:
	_wall_tex = tex
	wallpaper_id = p_wallpaper_id
	_refresh_screen()


## Puts a new agent frame on the screen. The ImageTexture is reused while the size and
## format stay the same (update), so live capture does not allocate a texture per frame.
func set_frame_image(img: Image, meta: Dictionary, live: bool) -> void:
	if img == null or img.is_empty():
		return
	if _frame_tex == null:
		_frame_tex = ImageTexture.create_from_image(img)
	elif _frame_tex.get_width() == img.get_width() and _frame_tex.get_height() == img.get_height() and _frame_tex.get_format() == img.get_format():
		_frame_tex.update(img)
	else:
		_frame_tex.set_image(img)
	frame_meta = meta.duplicate(true)
	frame_is_live = live
	_refresh_screen()


## Drops the frame (capture refused, agent changed, privacy stop). The screen falls back
## to the wallpaper; nothing old stays on screen pretending to be current.
func clear_frame() -> void:
	_frame_tex = null
	frame_meta = {}
	frame_is_live = false
	_cursor_alpha = 0.0
	_refresh_screen()


func set_frame_live(live: bool) -> void:
	if frame_is_live == live:
		return
	frame_is_live = live
	_refresh_screen()


func set_display_mode(mode: String) -> void:
	if not mode in ["far", "near", "interactive"]:
		mode = "far"
	if display_mode == mode:
		return
	display_mode = mode
	if mode == "far":
		_cursor_alpha = 0.0
	_refresh_screen()


func set_status_mode(mode: String) -> void:
	var m := mode.strip_edges().to_lower()
	if not STATUS_COLORS.has(m):
		m = "off"
	status_mode = m
	if _material != null:
		_material.set_shader_parameter("status_color", STATUS_COLORS[m])


func get_status_mode() -> String:
	return status_mode


## Real agent events only. uv is in frame texture space (0..1, y down).
func show_cursor(uv: Vector2) -> void:
	if _shown_kind != "frame":
		return
	_material.set_shader_parameter("cursor_uv", uv.clamp(Vector2.ZERO, Vector2.ONE))
	_cursor_alpha = 1.0
	_cursor_hold = 6.0
	_material.set_shader_parameter("cursor_alpha", _cursor_alpha)
	set_process(true)


func show_click(uv: Vector2) -> void:
	if _shown_kind != "frame":
		return
	show_cursor(uv)
	_material.set_shader_parameter("click_uv", uv.clamp(Vector2.ZERO, Vector2.ONE))
	_click_age = 0.0
	_material.set_shader_parameter("click_age", _click_age)
	set_process(true)


func flash_navigation() -> void:
	if _shown_kind != "frame":
		return
	_nav_flash = 1.0
	set_process(true)


func get_interact_prompt() -> String:
	return "[%s] Interagir com estação" % interact_key_label()


func interact(_master: Node) -> void:
	station_interacted.emit(self)
	for director in get_tree().get_nodes_in_group("workstation_director"):
		if director.has_method("open_station"):
			director.call("open_station", self)
			return


## Key bound to the "interact" action, so the prompt follows the player's binding.
static func interact_key_label() -> String:
	if InputMap.has_action("interact"):
		for ev in InputMap.action_get_events("interact"):
			if ev is InputEventKey:
				var k := ev as InputEventKey
				var code := k.physical_keycode if k.physical_keycode != 0 else k.keycode
				if code != 0:
					return OS.get_keycode_string(code)
	return "E"


# ------------------------------------------------------------------ internals

func _process(delta: float) -> void:
	var busy := false
	if _click_age >= 0.0:
		_click_age += delta
		if _click_age > 0.7:
			_click_age = -1.0
		else:
			busy = true
		_material.set_shader_parameter("click_age", _click_age)
	if _nav_flash > 0.0:
		_nav_flash = maxf(0.0, _nav_flash - delta * 1.6)
		_material.set_shader_parameter("nav_flash", _nav_flash)
		busy = busy or _nav_flash > 0.0
	if _cursor_alpha > 0.0:
		_cursor_hold -= delta
		if _cursor_hold <= 0.0:
			_cursor_alpha = maxf(0.0, _cursor_alpha - delta * 1.5)
			_material.set_shader_parameter("cursor_alpha", _cursor_alpha)
		busy = busy or _cursor_alpha > 0.0
	if not busy:
		set_process(false)


func _refresh_screen() -> void:
	if _material == null:
		return
	var use_frame := display_mode != "far" and has_frame()
	var tex: Texture2D = _frame_tex if use_frame else _wall_tex
	_shown_kind = "frame" if use_frame else ("wallpaper" if _wall_tex != null else "")
	if tex == null:
		_material.set_shader_parameter("power", 0.0)
		_material.set_shader_parameter("freshness", 0)
		return
	_material.set_shader_parameter("screen_tex", tex)
	_material.set_shader_parameter("tex_size", Vector2(tex.get_width(), tex.get_height()))
	_material.set_shader_parameter("content_kind", 1 if use_frame else 0)
	_material.set_shader_parameter("power", 1.0)
	var fresh := 0
	if use_frame:
		fresh = 2 if (frame_is_live and display_mode == "interactive") else 1
	_material.set_shader_parameter("freshness", fresh)
	if not use_frame:
		_cursor_alpha = 0.0
		_material.set_shader_parameter("cursor_alpha", 0.0)


func _build_model() -> void:
	var scene := _load_model()
	if scene != null:
		var inst := scene.instantiate()
		inst.name = "Model"
		add_child(inst)
		_screen_mesh = _find_screen(inst)
	if _screen_mesh == null:
		if scene != null:
			push_warning("WorkstationMonitor: 'Screen' surface not found in %s, using fallback" % MODEL_PATH)
			for c in get_children():
				c.queue_free()
		_build_fallback_model()
	_add_keyboard()
	_material = ShaderMaterial.new()
	_material.shader = SCREEN_SHADER
	_material.set_shader_parameter("screen_aspect", SCREEN_SIZE.x / SCREEN_SIZE.y)
	_material.set_shader_parameter("power", 0.0)
	_material.set_shader_parameter("freshness", 0)
	_material.set_shader_parameter("cursor_alpha", 0.0)
	_material.set_shader_parameter("click_age", -1.0)
	_material.set_shader_parameter("nav_flash", 0.0)
	_material.set_shader_parameter("content_kind", 0)
	_screen_mesh.set_surface_override_material(0, _material)
	_screen_mesh.set_meta("workstation_id", workstation_id)
	_screen_mesh.set_meta("workstation_monitor", true)
	set_status_mode(status_mode)


## Keyboard and mouse on the desk between the screen and the chair (local model).
func _add_keyboard() -> void:
	var path := ModelLibrary.detail("keyboard_mouse")
	if path == "":
		return
	var set_node := (load(path) as PackedScene).instantiate() as Node3D
	set_node.name = "KeyboardMouse"
	set_node.position = Vector3(0.05, 0.0, KEYBOARD_Z)
	add_child(set_node)


static func _load_model() -> PackedScene:
	if not _model_checked:
		_model_checked = true
		if ResourceLoader.exists(MODEL_PATH):
			_model_scene = load(MODEL_PATH) as PackedScene
		else:
			push_warning("WorkstationMonitor: %s missing, run scripts/art/monitor/build_monitor.sh" % MODEL_PATH)
	return _model_scene


static func _find_screen(root: Node) -> MeshInstance3D:
	if root is MeshInstance3D and str(root.name).begins_with("Screen"):
		return root as MeshInstance3D
	for c in root.get_children():
		var found := _find_screen(c)
		if found != null:
			return found
	return null


func _build_fallback_model() -> void:
	uses_fallback_model = true
	var body_mat := StandardMaterial3D.new()
	body_mat.albedo_color = Color(0.012, 0.012, 0.012)
	body_mat.roughness = 0.33
	var parts := [
		[Vector3(0.24, 0.012, 0.16), Vector3(0.0, 0.006, -0.04)], # base
		[Vector3(0.035, 0.30, 0.03), Vector3(0.0, 0.16, -0.06)], # neck
		[Vector3(MODEL_SIZE.x, 0.35, 0.018), Vector3(0.0, 0.34, -0.009)], # panel
	]
	for p in parts:
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = p[0]
		mi.mesh = bm
		mi.position = p[1]
		mi.material_override = body_mat
		add_child(mi)
	_screen_mesh = MeshInstance3D.new()
	_screen_mesh.name = "Screen"
	var quad := QuadMesh.new()
	quad.size = SCREEN_SIZE
	_screen_mesh.mesh = quad
	_screen_mesh.position = Vector3(0.0, 0.34, 0.0005)
	add_child(_screen_mesh)


## Interaction volume in front of the screen, picked up by the Master's proximity scan
## ("interactables" group). Its own prompt and interact() forward to this monitor.
func _build_interactable() -> void:
	if _interact_body != null:
		return
	_interact_body = StaticBody3D.new()
	_interact_body.name = "StationInteract"
	_interact_body.set_script(preload("res://scripts/workstations/workstation_interact_body.gd"))
	_interact_body.set("monitor", self)
	_interact_body.position = Vector3(0.0, 0.3, 0.06)
	_interact_body.collision_layer = 0
	_interact_body.collision_mask = 0
	var shape := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(MODEL_SIZE.x, MODEL_SIZE.y * 0.8, 0.12)
	shape.shape = box
	_interact_body.add_child(shape)
	add_child(_interact_body)
