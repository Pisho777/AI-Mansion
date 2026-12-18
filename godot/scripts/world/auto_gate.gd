class_name AutoGate
extends Node3D

## Luxury automated sliding double gate with stone pillars, night lanterns,
## wrought-iron + champagne-metal sliding leaves (AnimatableBody3D so NavMesh
## remains passable through the gate while CharacterBody3D collides when closed),
## and proximity Area3D auto-open/close with debounce.

const OPEN_DURATION := 0.55
const CLOSE_DURATION := 0.65
const DEBOUNCE_SECONDS := 1.40
const COLLISION_OPEN_THRESHOLD := 0.65

var gate_id: String = ""
var gate_label: String = ""
var axis: String = "x"
var opening_width: float = 4.0
var is_open: bool = false
var open_progress: float = 0.0

var _tan_dir := Vector3(1.0, 0.0, 0.0)
var _norm_dir := Vector3(0.0, 0.0, 1.0)
var _slide_distance: float = 2.0
var _close_timer: float = 0.0
var _bodies_inside: Array[Node3D] = []

var _leaf_l: AnimatableBody3D = null
var _leaf_r: AnimatableBody3D = null
var _col_l: CollisionShape3D = null
var _col_r: CollisionShape3D = null
var _detection_area: Area3D = null


func setup(p_gate_id: String, center: Vector3, p_axis: String, p_opening_width: float, mats: MansionMaterials, label: String = "") -> void:
	gate_id = p_gate_id
	gate_label = label if not label.is_empty() else p_gate_id
	axis = "z" if p_axis.to_lower() == "z" else "x"
	opening_width = maxf(2.0, p_opening_width)
	position = center
	name = p_gate_id
	add_to_group("auto_gates")

	if axis == "x":
		_tan_dir = Vector3(1.0, 0.0, 0.0)
		_norm_dir = Vector3(0.0, 0.0, 1.0)
	else:
		_tan_dir = Vector3(0.0, 0.0, 1.0)
		_norm_dir = Vector3(1.0, 0.0, 0.0)

	_slide_distance = opening_width * 0.52
	_build_pillars(mats)
	_build_leaves(mats)
	_build_detection_area()
	_apply_leaf_state()


func open_gate(immediate: bool = false) -> void:
	is_open = true
	_close_timer = DEBOUNCE_SECONDS
	if immediate:
		open_progress = 1.0
		_apply_leaf_state()


func close_gate(immediate: bool = false) -> void:
	is_open = false
	_close_timer = 0.0
	if immediate:
		open_progress = 0.0
		_apply_leaf_state()


func is_gate_open() -> bool:
	return is_open or open_progress > COLLISION_OPEN_THRESHOLD


func _physics_process(delta: float) -> void:
	_prune_bodies()
	if not _bodies_inside.is_empty():
		is_open = true
		_close_timer = DEBOUNCE_SECONDS
	elif is_open:
		_close_timer -= delta
		if _close_timer <= 0.0:
			is_open = false

	var target := 1.0 if is_open else 0.0
	if not is_equal_approx(open_progress, target):
		var step := delta / (OPEN_DURATION if target > open_progress else CLOSE_DURATION)
		open_progress = move_toward(open_progress, target, step)
		_apply_leaf_state()


func _prune_bodies() -> void:
	for i in range(_bodies_inside.size() - 1, -1, -1):
		var b := _bodies_inside[i]
		if b == null or not is_instance_valid(b):
			_bodies_inside.remove_at(i)


func _on_body_entered(body: Node) -> void:
	if body is CharacterBody3D:
		var actor := body as Node3D
		if not _bodies_inside.has(actor):
			_bodies_inside.append(actor)
		is_open = true
		_close_timer = DEBOUNCE_SECONDS


func _on_body_exited(body: Node) -> void:
	if body is CharacterBody3D:
		_bodies_inside.erase(body as Node3D)
		if _bodies_inside.is_empty():
			_close_timer = DEBOUNCE_SECONDS


func _apply_leaf_state() -> void:
	var eased := smoothstep(0.0, 1.0, open_progress)
	var offset := _slide_distance * eased
	if _leaf_l != null:
		_leaf_l.position = -_tan_dir * offset
	if _leaf_r != null:
		_leaf_r.position = _tan_dir * offset
	var passable := open_progress > COLLISION_OPEN_THRESHOLD
	if _col_l != null:
		_col_l.disabled = passable
	if _col_r != null:
		_col_r.disabled = passable


func _build_pillars(mats: MansionMaterials) -> void:
	var travertine := mats.finish("travertine_warm")
	var basalt := mats.finish("basalt_dark")
	var champagne := mats.champagne_metal()
	var iron := mats.get_pbr_mat("gate_wrought_iron", Color(0.10, 0.11, 0.13), 0.36, 0.76)
	var lantern_mat := mats.lantern_warm_glass()

	var pillar_w := 0.84
	var pillar_h := 2.45
	var pillar_offset := opening_width * 0.5 + pillar_w * 0.5

	for side_idx: float in [-1.0, 1.0]:
		var side_tag := "L" if side_idx < 0.0 else "R"
		var pos := _tan_dir * (side_idx * pillar_offset)

		var pillar := StaticBody3D.new()
		pillar.name = "Pillar_" + side_tag
		pillar.position = pos
		add_child(pillar)

		var col := CollisionShape3D.new()
		var cshape := BoxShape3D.new()
		cshape.size = Vector3(pillar_w + 0.08, pillar_h + 0.35, pillar_w + 0.08)
		col.shape = cshape
		col.position = Vector3(0.0, (pillar_h + 0.35) * 0.5, 0.0)
		pillar.add_child(col)

		# Carved plinth base
		_add_mesh_box(pillar, "Base", Vector3(0.0, 0.16, 0.0), Vector3(pillar_w + 0.12, 0.32, pillar_w + 0.12), basalt)
		# Main travertine stone shaft
		_add_mesh_box(pillar, "Shaft", Vector3(0.0, 0.32 + (pillar_h - 0.52) * 0.5, 0.0), Vector3(pillar_w, pillar_h - 0.52, pillar_w), travertine)
		# Champagne metal necking collar
		_add_mesh_box(pillar, "Collar", Vector3(0.0, pillar_h - 0.18, 0.0), Vector3(pillar_w + 0.08, 0.06, pillar_w + 0.08), champagne)
		# Stepped stone cap
		_add_mesh_box(pillar, "Cap", Vector3(0.0, pillar_h - 0.05, 0.0), Vector3(pillar_w + 0.16, 0.18, pillar_w + 0.16), travertine)

		# Warm glowing cap lantern
		var ly := pillar_h + 0.04
		_add_mesh_box(pillar, "LanternBase", Vector3(0.0, ly + 0.04, 0.0), Vector3(0.42, 0.08, 0.42), iron)
		_add_mesh_box(pillar, "LanternGlass", Vector3(0.0, ly + 0.24, 0.0), Vector3(0.32, 0.32, 0.32), lantern_mat)
		_add_mesh_box(pillar, "LanternCrown", Vector3(0.0, ly + 0.44, 0.0), Vector3(0.46, 0.09, 0.46), iron)
		_add_mesh_box(pillar, "LanternFinial", Vector3(0.0, ly + 0.53, 0.0), Vector3(0.10, 0.10, 0.10), champagne)


func _build_leaves(mats: MansionMaterials) -> void:
	var iron := mats.get_pbr_mat("gate_wrought_iron", Color(0.10, 0.11, 0.13), 0.36, 0.76)
	var champagne := mats.champagne_metal()
	var leaf_w := opening_width * 0.5
	var gate_h := 2.05

	for side_idx: float in [-1.0, 1.0]:
		var is_left := side_idx < 0.0
		var body := AnimatableBody3D.new()
		body.name = "GateLeaf_L" if is_left else "GateLeaf_R"
		body.sync_to_physics = false
		add_child(body)

		var leaf_center_t := side_idx * (leaf_w * 0.5)
		var leaf_center := _tan_dir * leaf_center_t
		var thick := 0.08

		var col := CollisionShape3D.new()
		var cshape := BoxShape3D.new()
		cshape.size = _oriented_size(leaf_w, gate_h, thick)
		col.shape = cshape
		col.position = leaf_center + Vector3(0.0, gate_h * 0.5, 0.0)
		body.add_child(col)

		if is_left:
			_leaf_l = body
			_col_l = col
		else:
			_leaf_r = body
			_col_r = col

		# Horizontal champagne-gold rails & dark iron bottom plinth rail
		_add_mesh_box(body, "BottomPlinth", leaf_center + Vector3(0.0, 0.16, 0.0), _oriented_size(leaf_w - 0.02, 0.24, 0.09), iron)
		_add_mesh_box(body, "Rail_Low", leaf_center + Vector3(0.0, 0.34, 0.0), _oriented_size(leaf_w - 0.02, 0.06, 0.08), champagne)
		_add_mesh_box(body, "Rail_Mid", leaf_center + Vector3(0.0, 1.25, 0.0), _oriented_size(leaf_w - 0.02, 0.055, 0.08), champagne)
		_add_mesh_box(body, "Rail_Top", leaf_center + Vector3(0.0, gate_h - 0.14, 0.0), _oriented_size(leaf_w - 0.02, 0.06, 0.08), champagne)

		# Outer & meeting-stile vertical frames
		for stile_off: float in [-leaf_w * 0.5 + 0.04, leaf_w * 0.5 - 0.04]:
			var sp := _tan_dir * (leaf_center_t + stile_off) + Vector3(0.0, gate_h * 0.5, 0.0)
			_add_mesh_box(body, "Stile", sp, _oriented_size(0.07, gate_h, 0.08), iron)

		# Ornamental vertical wrought-iron bars with subtle arched crown toward meeting center
		var bar_count := maxi(5, int(round(leaf_w / 0.20)))
		for i in range(1, bar_count):
			var frac := float(i) / float(bar_count)
			var local_t := -leaf_w * 0.5 + frac * leaf_w
			var world_t := leaf_center_t + local_t
			# Higher arch near X = 0 (meeting point)
			var dist_from_center := clampf(absf(world_t) / maxf(0.1, opening_width * 0.5), 0.0, 1.0)
			var bar_h := 1.85 + 0.32 * (1.0 - dist_from_center * dist_from_center)
			var bp := _tan_dir * world_t
			_add_mesh_box(body, "Bar_%d" % i, bp + Vector3(0.0, bar_h * 0.5 + 0.08, 0.0), _oriented_size(0.036, bar_h, 0.036), iron)
			_add_mesh_box(body, "Finial_%d" % i, bp + Vector3(0.0, bar_h + 0.11, 0.0), _oriented_size(0.055, 0.07, 0.055), champagne)


func _build_detection_area() -> void:
	_detection_area = Area3D.new()
	_detection_area.name = "DetectionArea"
	_detection_area.monitoring = true
	_detection_area.monitorable = false
	_detection_area.collision_layer = 0
	_detection_area.collision_mask = 0xFFFFFFFF

	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	var half_tan := opening_width * 0.6 + 1.5
	var half_norm := 4.2
	shape.size = _oriented_size(half_tan * 2.0, 3.6, half_norm * 2.0)
	col.shape = shape
	col.position = Vector3(0.0, 1.5, 0.0)
	_detection_area.add_child(col)
	add_child(_detection_area)

	_detection_area.body_entered.connect(_on_body_entered)
	_detection_area.body_exited.connect(_on_body_exited)


func _oriented_size(tan_len: float, height: float, norm_len: float) -> Vector3:
	if axis == "x":
		return Vector3(tan_len, height, norm_len)
	return Vector3(norm_len, height, tan_len)


func _add_mesh_box(parent: Node3D, node_name: String, pos: Vector3, size: Vector3, mat: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.name = node_name
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	return mi
