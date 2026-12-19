class_name MansionPet
extends CharacterBody3D

## A small mansion pet (I-ANT-004). Purely local simulation: it never represents an AI agent.
## Moves with NavigationAgent3D over the estate navigation mesh (so it goes around walls and
## furniture), collides with the world but not with characters, and persists through PetManager.
## Its look is a CharacterAppearance (species, coat, pattern, clothes) drawn by PetModelVisual
## from the species GLB; without the GLB it falls back to simple primitives.

signal state_changed(pet: MansionPet)

const Catalog := preload("res://scripts/appearance/appearance_catalog.gd")
const PetModelVisualScript := preload("res://scripts/pets/pet_model_visual.gd")

const PET_COLLISION_LAYER := 1 << 4   # layer 5: pets
const WORLD_COLLISION_MASK := 1 | PoolStructure.GUARD_LAYER # architecture / furniture, pool edges

@export var pet_id: String = "pet"
@export var pet_name: String = "Biscoito"
@export var species: String = "cat"   # "cat" | "dog"
@export var coat_color: Color = Color(0.93, 0.62, 0.32)
@export var walk_speed: float = 1.6
@export var run_speed: float = 3.0
@export var wander_radius: float = 6.0

var home_position: Vector3 = Vector3.ZERO
var mood: String = "idle"            # idle | wandering | following | sleeping | sitting | greeting
var master_node: Node3D = null
var appearance: CharacterAppearance = null
## The 3D model, or null when the species GLB is missing (primitive fallback).
var model_visual: PetModelVisual = null

var _nav: NavigationAgent3D
var _visual: Node3D
var _label: Label3D
var _col_shape: CapsuleShape3D
var _dwell: float = 2.0
var _bob_t: float = 0.0
var _follow_timer: float = 0.0
var _stuck_timer: float = 0.0
var _last_pos: Vector3 = Vector3.ZERO
var _rng := RandomNumberGenerator.new()

func _ready() -> void:
	_rng.randomize()
	add_to_group("mansion_pets")
	collision_layer = PET_COLLISION_LAYER
	collision_mask = WORLD_COLLISION_MASK

	if appearance == null:
		appearance = CharacterAppearance.default_for(species)
		appearance.set_color("coat", coat_color)
	species = appearance.base_id
	_col_shape = CapsuleShape3D.new()
	var col := CollisionShape3D.new()
	col.name = "CollisionShape3D"
	col.shape = _col_shape
	add_child(col)
	_apply_base_metrics()

	_nav = NavigationAgent3D.new()
	_nav.path_desired_distance = 0.35
	_nav.target_desired_distance = 0.45
	_nav.radius = 0.2
	_nav.avoidance_enabled = true
	add_child(_nav)

	_label = Label3D.new()
	_label.name = "NameLabel"
	_label.text = pet_name
	_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_label.pixel_size = 0.0035
	_label.font_size = 28
	_label.outline_size = 6
	_label.modulate = Color(1.0, 0.95, 0.85)
	add_child(_label)
	_build_visual()
	_apply_base_metrics()
	if home_position == Vector3.ZERO:
		home_position = global_position
	_last_pos = global_position

## Size, speeds and name height of the current species (catalog "bases").
func _apply_base_metrics() -> void:
	var b := Catalog.base(appearance.base_id if appearance != null else species)
	var c: Dictionary = b.get("collision", {}) if typeof(b.get("collision", {})) == TYPE_DICTIONARY else {}
	if _col_shape != null:
		_col_shape.radius = float(c.get("radius", 0.16))
		_col_shape.height = float(c.get("height", 0.42))
		var col := get_node_or_null("CollisionShape3D") as CollisionShape3D
		if col != null:
			col.position = Vector3(0.0, _col_shape.height * 0.5, 0.0)
	walk_speed = float(b.get("walk_speed", walk_speed))
	run_speed = float(b.get("run_speed", run_speed))
	if _label != null:
		_label.position = Vector3(0.0, float(b.get("label_height", 0.62)), 0.0)


## Replaces the look. Rebuilds the model when the species changes.
func set_appearance(app: CharacterAppearance) -> void:
	if app == null:
		return
	var rebuild := appearance == null or app.base_id != appearance.base_id
	appearance = app.duplicate_appearance()
	species = appearance.base_id
	coat_color = appearance.get_color("coat")
	if not is_inside_tree():
		return
	if rebuild:
		_build_visual()
		_apply_base_metrics()
	elif model_visual != null:
		model_visual.apply_appearance(appearance)
	else:
		_build_visual()
	state_changed.emit(self)


func set_pet_name(value: String) -> void:
	pet_name = value.strip_edges().substr(0, 24)
	if pet_name == "":
		pet_name = "Pet"
	if _label != null:
		_label.text = pet_name + (" (zzz)" if mood == "sleeping" else "")


func _build_visual() -> void:
	if _visual != null:
		_visual.free()
	model_visual = null
	_visual = Node3D.new()
	_visual.name = "Visual"
	add_child(_visual)
	var mv: PetModelVisual = PetModelVisualScript.new()
	if mv.setup(appearance.base_id):
		_visual.add_child(mv)
		model_visual = mv
		mv.apply_appearance(appearance)
		_play_for_mood()
		return
	mv.free()
	_build_primitive_visual()


## Simple stand-in used only when the species GLB is not in the project.
func _build_primitive_visual() -> void:
	coat_color = appearance.get_color("coat")
	var mat := StandardMaterial3D.new()
	mat.albedo_color = coat_color
	mat.roughness = 0.85
	var dark := StandardMaterial3D.new()
	dark.albedo_color = coat_color.darkened(0.45)

	var body := MeshInstance3D.new()
	var body_mesh := CapsuleMesh.new()
	body_mesh.radius = 0.13
	body_mesh.height = 0.46 if species == "dog" else 0.4
	body.mesh = body_mesh
	body.material_override = mat
	body.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	body.position = Vector3(0.0, 0.2, 0.0)
	_visual.add_child(body)

	var head := MeshInstance3D.new()
	var head_mesh := SphereMesh.new()
	head_mesh.radius = 0.11
	head_mesh.height = 0.22
	head.mesh = head_mesh
	head.material_override = mat
	head.position = Vector3(0.0, 0.32, 0.24)
	_visual.add_child(head)

	for side in [-1.0, 1.0]:
		var ear := MeshInstance3D.new()
		var ear_mesh := PrismMesh.new()
		ear_mesh.size = Vector3(0.07, 0.09 if species == "cat" else 0.06, 0.03)
		ear.mesh = ear_mesh
		ear.material_override = dark
		ear.position = Vector3(0.06 * side, 0.43, 0.24)
		if species == "dog":
			ear.rotation_degrees = Vector3(0.0, 0.0, 150.0 * side)
			ear.position.y = 0.35
		_visual.add_child(ear)

	var tail := MeshInstance3D.new()
	var tail_mesh := CylinderMesh.new()
	tail_mesh.top_radius = 0.02
	tail_mesh.bottom_radius = 0.035
	tail_mesh.height = 0.26 if species == "cat" else 0.16
	tail.mesh = tail_mesh
	tail.material_override = dark
	tail.position = Vector3(0.0, 0.3, -0.27)
	tail.rotation_degrees = Vector3(-35.0, 0.0, 0.0)
	_visual.add_child(tail)

func _physics_process(delta: float) -> void:
	_bob_t += delta
	# Safety net: a pet that fell out of the world goes back home instead of falling forever.
	if global_position.y < home_position.y - 5.0:
		global_position = home_position
		velocity = Vector3.ZERO
	if not _nav_ready():
		return

	var master_dist := INF
	if master_node != null and is_instance_valid(master_node):
		master_dist = global_position.distance_to(master_node.global_position)

	if master_dist < 1.1 and mood != "sleeping":
		_set_mood("greeting")
		_face(master_node.global_position)
		velocity = Vector3.ZERO
		if model_visual == null:
			_visual.position.y = absf(sin(_bob_t * 9.0)) * 0.05
		_play_for_mood()
		move_and_slide()
		return

	match mood:
		"following":
			_follow_timer -= delta
			if master_node == null or _follow_timer <= 0.0 or master_dist > 9.0:
				_set_mood("idle")
				_dwell = _rng.randf_range(2.0, 5.0)
			elif master_dist > 1.6:
				_nav.target_position = master_node.global_position
				_step_along_path(delta, run_speed if master_dist > 4.0 else walk_speed * 1.35)
			else:
				_idle_still()
		"wandering":
			if _nav.is_navigation_finished():
				var roll := _rng.randf()
				_set_mood("sleeping" if roll < 0.18 else ("sitting" if roll < 0.45 else "idle"))
				match mood:
					"sleeping":
						_dwell = _rng.randf_range(6.0, 14.0)
					"sitting":
						_dwell = _rng.randf_range(4.0, 9.0)
					_:
						_dwell = _rng.randf_range(2.0, 6.0)
				_idle_still()
			else:
				_step_along_path(delta, walk_speed)
		_:
			_idle_still()
			_dwell -= delta
			if _dwell <= 0.0:
				if master_dist < 6.0 and _rng.randf() < 0.35:
					_set_mood("following")
					_follow_timer = _rng.randf_range(8.0, 16.0)
				else:
					_pick_wander_target()

func _nav_ready() -> bool:
	var map := _nav.get_navigation_map()
	return map.is_valid() and NavigationServer3D.map_get_iteration_id(map) > 0

func _pick_wander_target() -> void:
	var map := _nav.get_navigation_map()
	var angle := _rng.randf() * TAU
	var dist := _rng.randf_range(1.5, wander_radius)
	var candidate := home_position + Vector3(cos(angle) * dist, 0.0, sin(angle) * dist)
	var target := NavigationServer3D.map_get_closest_point(map, candidate)
	# Stay on the floor the pet lives on: no wandering upstairs through slabs.
	if absf(target.y - home_position.y) > 0.6:
		target = NavigationServer3D.map_get_closest_point(map, home_position)
	_nav.target_position = target
	_set_mood("wandering")

func _step_along_path(delta: float, speed: float) -> void:
	var next_pt := _nav.get_next_path_position()
	var dir := next_pt - global_position
	dir.y = 0.0
	if dir.length() > 0.04:
		dir = dir.normalized()
		velocity.x = dir.x * speed
		velocity.z = dir.z * speed
		_face(global_position + dir)
	else:
		velocity.x = 0.0
		velocity.z = 0.0
	if not is_on_floor():
		velocity.y -= 9.8 * delta
	else:
		velocity.y = 0.0
	if model_visual == null:
		_visual.position.y = absf(sin(_bob_t * 12.0)) * 0.025
	else:
		var spd := Vector2(velocity.x, velocity.z).length()
		if spd > walk_speed * 1.5:
			model_visual.play("run", clampf(spd / maxf(run_speed, 0.1), 0.7, 1.4))
		elif spd > 0.05:
			model_visual.play("walk", clampf(spd / maxf(walk_speed, 0.1), 0.6, 1.6))
		else:
			_play_for_mood()
	move_and_slide()
	# Unstick: if barely moving for a while, give up this target.
	if global_position.distance_to(_last_pos) < 0.01:
		_stuck_timer += delta
		if _stuck_timer > 2.5:
			_stuck_timer = 0.0
			_set_mood("idle")
			_dwell = 1.0
	else:
		_stuck_timer = 0.0
	_last_pos = global_position

func _idle_still() -> void:
	velocity.x = 0.0
	velocity.z = 0.0
	if not is_on_floor():
		velocity.y -= 0.2
	if model_visual == null:
		_visual.position.y = 0.0
		_visual.scale = Vector3(1.0, 0.82 if mood in ["sleeping", "sitting"] else 1.0, 1.0)
	else:
		_play_for_mood()
	move_and_slide()


## Clip for a pet standing still in its current mood.
func clip_for_mood() -> String:
	match mood:
		"sleeping":
			return "sleep"
		"sitting":
			return "sit"
		"greeting":
			return "happy"
		_:
			return "idle"


func _play_for_mood() -> void:
	if model_visual != null:
		model_visual.play(clip_for_mood())

func _face(point: Vector3) -> void:
	var flat := Vector3(point.x, global_position.y, point.z)
	if flat.distance_to(global_position) > 0.01:
		var yaw := atan2(flat.x - global_position.x, flat.z - global_position.z)
		rotation.y = lerp_angle(rotation.y, yaw, 0.25)

func _set_mood(value: String) -> void:
	if mood == value:
		return
	mood = value
	if _visual != null and model_visual == null:
		_visual.scale = Vector3.ONE
	_label.text = pet_name + (" (zzz)" if mood == "sleeping" else "")
	state_changed.emit(self)

func to_dict() -> Dictionary:
	return {
		"id": pet_id,
		"name": pet_name,
		"species": species,
		"color": coat_color.to_html(false),
		"appearance": appearance.to_dict() if appearance != null else {},
		"x": global_position.x,
		"y": global_position.y,
		"z": global_position.z,
		"home_x": home_position.x,
		"home_y": home_position.y,
		"home_z": home_position.z,
		"mood": "sleeping" if mood == "sleeping" else "idle",
	}

static func from_dict(d: Dictionary) -> MansionPet:
	var pet := MansionPet.new()
	pet.pet_id = str(d.get("id", "pet"))
	pet.pet_name = str(d.get("name", "Pet")).substr(0, 24)
	pet.species = "dog" if str(d.get("species", "cat")) == "dog" else "cat"
	pet.coat_color = Color.from_string(str(d.get("color", "e89e52")), Color(0.93, 0.62, 0.32))
	var raw_app = d.get("appearance", null)
	if typeof(raw_app) == TYPE_DICTIONARY and not (raw_app as Dictionary).is_empty():
		pet.appearance = CharacterAppearance.from_dict(raw_app, pet.species)
	else:
		# Saves from before the character creator: species and one coat colour.
		pet.appearance = CharacterAppearance.default_for(pet.species)
		if d.has("color"):
			pet.appearance.set_color("coat", pet.coat_color)
	pet.species = pet.appearance.base_id
	pet.coat_color = pet.appearance.get_color("coat")
	pet.position = Vector3(float(d.get("x", 0.0)), float(d.get("y", 0.0)), float(d.get("z", 0.0)))
	pet.home_position = Vector3(
		float(d.get("home_x", pet.position.x)),
		float(d.get("home_y", pet.position.y)),
		float(d.get("home_z", pet.position.z))
	)
	pet.mood = "sleeping" if str(d.get("mood", "idle")) == "sleeping" else "idle"
	# Saves from before the foundation existed had the first floor at Y = 0.0.
	pet.position = WorldLevels.repair_legacy_height(pet.position)
	pet.home_position = WorldLevels.repair_legacy_height(pet.home_position)
	return pet
