class_name MansionArchitecture
extends RefCounted

## Builds the continuous 2-floor neoclassical mansion shell, functional imperial
## staircase, upper mezzanine galleries, arched windows, and integrated garden
## terrain/terraces/paths for AI MANSION (Godot 4.7).
##
## Coordinate conventions:
## - Ground floor top surface: Y = 0.0
## - Upper floor top surface:  Y = 3.6 (slab thickness 0.24 -> center Y = 3.48)
## - Mansion footprint: X in [-14.0, +14.0], Z in [-14.0, +4.0]
## - Continuous Garden: X in [-16.0, +16.0], Z in [+4.0, +22.0] + side paths

const UPPER_Y := 3.6
const WALL_H := 3.4
const WALL_T := 0.26

var mats: MansionMaterials
var wall_system: SmartWallSystem

func _init(p_mats: MansionMaterials, p_wall_system: SmartWallSystem) -> void:
	mats = p_mats
	wall_system = p_wall_system

func build_all(root: Node3D) -> void:
	var arch_root := Node3D.new()
	arch_root.name = "Architecture"
	root.add_child(arch_root)

	_build_ground_floors(arch_root)
	_build_upper_floors_and_galleries(arch_root)
	_build_imperial_staircase(arch_root)
	_build_walls_and_openings(arch_root)
	_build_garden_terrain_and_paths(arch_root)

func _add_box(parent: Node3D, node_name: String, pos: Vector3, size: Vector3, mat: Material, with_collision: bool = true) -> MeshInstance3D:
	var mesh_inst := MeshInstance3D.new()
	mesh_inst.name = node_name
	var box := BoxMesh.new()
	box.size = size
	mesh_inst.mesh = box
	mesh_inst.material_override = mat
	mesh_inst.position = pos
	parent.add_child(mesh_inst)

	if with_collision:
		var body := StaticBody3D.new()
		body.name = node_name + "_Col"
		var col := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = size
		col.shape = shape
		body.position = pos
		body.add_child(col)
		parent.add_child(body)

	return mesh_inst

func _add_wall_segment(
	parent: Node3D,
	node_name: String,
	pos_base: Vector3,
	size: Vector3,
	mat: Material,
	room_id: String,
	floor_index: int,
	wall_side: String,
	is_exterior: bool = false
) -> Node3D:
	## Anchor wall at base Y (pos_base.y) so SmartWallSystem scaling down keeps the
	## plinth flush with the floor without floating or sinking.
	var pivot := Node3D.new()
	pivot.name = node_name
	pivot.position = pos_base
	parent.add_child(pivot)

	var mesh_inst := MeshInstance3D.new()
	mesh_inst.name = "Mesh"
	var box := BoxMesh.new()
	box.size = size
	mesh_inst.mesh = box
	mesh_inst.material_override = mat
	mesh_inst.position = Vector3(0.0, size.y * 0.5, 0.0)
	pivot.add_child(mesh_inst)

	# Molded cornice cap on top
	var cap := MeshInstance3D.new()
	cap.name = "Cornice"
	var cap_box := BoxMesh.new()
	cap_box.size = Vector3(size.x + 0.06, 0.12, size.z + 0.06)
	cap.mesh = cap_box
	cap.material_override = mats.ivory_stone()
	cap.position = Vector3(0.0, size.y - 0.06, 0.0)
	pivot.add_child(cap)

	# Full-height collision stays on parent so characters never walk off or through walls
	var body := StaticBody3D.new()
	body.name = node_name + "_Col"
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	col.shape = shape
	body.position = pos_base + Vector3(0.0, size.y * 0.5, 0.0)
	body.add_child(col)
	parent.add_child(body)

	if wall_system != null:
		wall_system.register_wall(pivot, room_id, floor_index, wall_side, is_exterior, size.y)
	return pivot

func _add_balustrade_run(parent: Node3D, node_name: String, start_pt: Vector3, end_pt: Vector3, with_col: bool = true) -> void:
	var diff := end_pt - start_pt
	var length := diff.length()
	if length < 0.2:
		return
	var mid := (start_pt + end_pt) * 0.5
	var angle := atan2(diff.x, diff.z)

	var holder := Node3D.new()
	holder.name = node_name
	holder.position = mid
	holder.rotation.y = angle
	parent.add_child(holder)

	# Bottom plinth & top rail along local Z
	var plinth := MeshInstance3D.new()
	var pb := BoxMesh.new()
	pb.size = Vector3(0.22, 0.14, length)
	plinth.mesh = pb
	plinth.material_override = mats.ivory_stone()
	plinth.position = Vector3(0.0, 0.07, 0.0)
	holder.add_child(plinth)

	var rail := MeshInstance3D.new()
	var rb := BoxMesh.new()
	rb.size = Vector3(0.24, 0.12, length)
	rail.mesh = rb
	rail.material_override = mats.ivory_stone()
	rail.position = Vector3(0.0, 0.88, 0.0)
	holder.add_child(rail)

	var count := maxi(2, int(length / 0.45))
	for i in range(count + 1):
		var z_off := -length * 0.5 + (float(i) / float(count)) * length
		var post := MeshInstance3D.new()
		var is_end := (i == 0 or i == count)
		var post_mesh := BoxMesh.new()
		post_mesh.size = Vector3(0.22 if is_end else 0.10, 0.82, 0.22 if is_end else 0.10)
		post.mesh = post_mesh
		post.material_override = mats.ivory_stone()
		post.position = Vector3(0.0, 0.48, z_off)
		holder.add_child(post)

	if with_col:
		var body := StaticBody3D.new()
		var col := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = Vector3(0.26, 1.1, length)
		col.shape = shape
		body.position = Vector3(0.0, 0.55, 0.0)
		body.add_child(col)
		holder.add_child(body)

func _build_ground_floors(parent: Node3D) -> void:
	var gf := Node3D.new()
	gf.name = "GroundFloorSlabs"
	parent.add_child(gf)

	# Central Grand Hall (X: [-5, 5], Z: [-14, 4])
	_add_box(gf, "Floor_GrandHall", Vector3(0.0, -0.15, -5.0), Vector3(10.0, 0.30, 18.0), mats.cream_marble(Vector2(5.0, 9.0)))
	# Central circular mosaic medallion inlay
	var med := MeshInstance3D.new()
	med.name = "GrandHallMedallion"
	var med_mesh := BoxMesh.new()
	med_mesh.size = Vector3(4.6, 0.02, 4.6)
	med.mesh = med_mesh
	med.material_override = mats.marble_medallion()
	med.position = Vector3(0.0, 0.01, -2.5)
	gf.add_child(med)

	# West-Back: Dining Room (X: [-14, -5], Z: [-14, -5])
	_add_box(gf, "Floor_DiningRoom", Vector3(-9.5, -0.15, -9.5), Vector3(9.0, 0.30, 9.0), mats.walnut_parquet(Vector2(4.0, 4.0)))
	_add_box(gf, "Rug_DiningRoom", Vector3(-9.5, 0.01, -9.5), Vector3(6.2, 0.02, 5.4), mats.rug_burgundy(), false)

	# West-Front: Drawing / Living Room (X: [-14, -5], Z: [-5, 4])
	_add_box(gf, "Floor_LivingRoom", Vector3(-9.5, -0.15, -0.5), Vector3(9.0, 0.30, 9.0), mats.wood_floor(Vector2(4.0, 4.0)))
	_add_box(gf, "Rug_LivingRoom", Vector3(-9.5, 0.01, -0.5), Vector3(5.6, 0.02, 5.2), mats.rug_emerald(), false)

	# East-Back: Gourmet Kitchen (X: [5, 14], Z: [-14, -4])
	_add_box(gf, "Floor_Kitchen", Vector3(9.5, -0.15, -9.0), Vector3(9.0, 0.30, 10.0), mats.marble_checker(Vector2(4.5, 5.0)))

	# East-Front: Conservatory / Fountain Alcove (X: [5, 14], Z: [-4, 4])
	_add_box(gf, "Floor_Conservatory", Vector3(9.5, -0.15, 0.0), Vector3(9.0, 0.30, 8.0), mats.cream_marble(Vector2(4.5, 4.0)))

func _build_upper_floors_and_galleries(parent: Node3D) -> void:
	var uf := Node3D.new()
	uf.name = "UpperFloorSlabs"
	parent.add_child(uf)

	var slab_y := UPPER_Y - 0.12 # top at Y = 3.60

	# North-West Upper: Aristocratic Library (X: [-14, -5], Z: [-14, -4.5])
	var lib_slab := _add_box(uf, "Floor_Library", Vector3(-9.5, slab_y, -9.25), Vector3(9.0, 0.24, 9.5), mats.walnut_parquet(Vector2(4.5, 4.5)))
	var lib_rug := _add_box(uf, "Rug_Library", Vector3(-9.5, UPPER_Y + 0.01, -9.25), Vector3(5.2, 0.02, 5.2), mats.rug_burgundy(), false)

	# South-West Upper: Master Suite (X: [-14, -5], Z: [-4.5, 4])
	var suite_slab := _add_box(uf, "Floor_MasterSuite", Vector3(-9.5, slab_y, -0.25), Vector3(9.0, 0.24, 8.5), mats.wood_floor(Vector2(4.0, 4.0)))
	var suite_rug := _add_box(uf, "Rug_MasterSuite", Vector3(-9.5, UPPER_Y + 0.01, -0.25), Vector3(5.8, 0.02, 5.4), mats.rug_crimson(), false)

	# East Upper: Aristocratic Tech Study (X: [5, 14], Z: [-14, -4])
	var tech_slab := _add_box(uf, "Floor_TechStudy", Vector3(9.5, slab_y, -9.0), Vector3(9.0, 0.24, 10.0), mats.walnut_parquet(Vector2(4.5, 5.0)))
	var tech_inlay := _add_box(uf, "Inlay_TechStudy", Vector3(9.5, UPPER_Y + 0.01, -9.0), Vector3(5.8, 0.015, 5.6), mats.cream_marble(Vector2(2.0, 2.0)), false)

	# Upper Mezzanine Galleries overlooking the double-height Grand Hall
	# West Gallery Catwalk (X: [-5.0, -3.4], Z: [-11.2, -3.0])
	var w_gal := _add_box(uf, "Gallery_West", Vector3(-4.2, slab_y, -7.1), Vector3(1.6, 0.24, 8.2), mats.cream_marble(Vector2(1.0, 4.0)))
	_add_balustrade_run(uf, "Balustrade_WestGal", Vector3(-3.45, UPPER_Y, -11.2), Vector3(-3.45, UPPER_Y, -3.0))
	_add_balustrade_run(uf, "Balustrade_WestGalSouth", Vector3(-5.0, UPPER_Y, -3.05), Vector3(-3.45, UPPER_Y, -3.05))

	# East Gallery Catwalk (X: [3.4, 5.0], Z: [-11.2, -3.0])
	var e_gal := _add_box(uf, "Gallery_East", Vector3(4.2, slab_y, -7.1), Vector3(1.6, 0.24, 8.2), mats.cream_marble(Vector2(1.0, 4.0)))
	_add_balustrade_run(uf, "Balustrade_EastGal", Vector3(3.45, UPPER_Y, -11.2), Vector3(3.45, UPPER_Y, -3.0))
	_add_balustrade_run(uf, "Balustrade_EastGalSouth", Vector3(3.45, UPPER_Y, -3.05), Vector3(5.0, UPPER_Y, -3.05))

	if wall_system != null:
		wall_system.register_floor_roof(lib_slab, "library", 1)
		wall_system.register_floor_roof(lib_rug, "library", 1)
		wall_system.register_floor_roof(suite_slab, "master_suite", 1)
		wall_system.register_floor_roof(suite_rug, "master_suite", 1)
		wall_system.register_floor_roof(tech_slab, "tech_study", 1)
		wall_system.register_floor_roof(tech_inlay, "tech_study", 1)
		wall_system.register_floor_roof(w_gal, "grand_hall", 1)
		wall_system.register_floor_roof(e_gal, "grand_hall", 1)

func _build_imperial_staircase(parent: Node3D) -> void:
	## Functional 2-flight imperial staircase connecting Ground Hall (Y=0.0)
	## to Mid-Landing (Y=1.8) and Twin West/East Upper Flights (Y=3.6).
	var st := Node3D.new()
	st.name = "ImperialStaircase"
	parent.add_child(st)

	# 1. Lower Central Flight: Z = -6.4 -> -10.8, Y = 0.0 -> 1.8 (10 steps)
	var lower_steps := 10
	var z_start := -6.4
	var z_end := -10.8
	var run_per_step := (z_start - z_end) / float(lower_steps)
	var rise_per_step := 1.8 / float(lower_steps)

	for i in range(lower_steps):
		var step_y := float(i + 1) * rise_per_step
		var step_z := z_start - (float(i) + 0.5) * run_per_step
		_add_box(st, "LowerStep_%d" % i, Vector3(0.0, step_y * 0.5, step_z), Vector3(2.6, step_y, run_per_step + 0.04), mats.ivory_stone(), false)
		_add_box(st, "LowerRunner_%d" % i, Vector3(0.0, step_y + 0.012, step_z), Vector3(1.6, 0.024, run_per_step + 0.02), mats.crimson_velvet(), false)

	# Smooth walkable ramp collider for Lower Flight (slope ~22.2 deg)
	_add_ramp_collider(st, "LowerFlightRampCol", Vector3(0.0, 0.0, z_start), Vector3(0.0, 1.8, z_end), 2.5)
	_add_balustrade_run(st, "LowerBalustrade_W", Vector3(-1.32, 0.0, z_start), Vector3(-1.32, 1.8, z_end), true)
	_add_balustrade_run(st, "LowerBalustrade_E", Vector3(1.32, 0.0, z_start), Vector3(1.32, 1.8, z_end), true)

	# 2. Mid-Landing: X in [-2.0, +2.0], Z in [-13.6, -10.8], top Y = 1.8
	_add_box(st, "MidLanding", Vector3(0.0, 1.68, -12.2), Vector3(4.0, 0.24, 2.8), mats.cream_marble(Vector2(2.0, 1.5)), true)
	_add_box(st, "MidLandingRunner", Vector3(0.0, 1.81, -12.2), Vector3(3.2, 0.02, 1.8), mats.crimson_velvet(), false)
	_add_balustrade_run(st, "MidLandingBalustrade_N", Vector3(-2.0, 1.8, -13.5), Vector3(2.0, 1.8, -13.5), true)

	# 3. Twin Upper Flights: X = ±2.0 -> ±5.0 (rise 1.8 -> 3.6, 10 steps) along Z in [-13.4, -11.2]
	var upper_steps := 10
	var x_run := 3.0 / float(upper_steps)
	for side_sign: float in [-1.0, 1.0]:
		var side_tag := "W" if side_sign < 0.0 else "E"
		for i in range(upper_steps):
			var step_y := 1.8 + float(i + 1) * rise_per_step
			var step_x: float = side_sign * (2.0 + (float(i) + 0.5) * x_run)
			_add_box(st, "UpperStep_%s_%d" % [side_tag, i], Vector3(step_x, step_y - 0.12, -12.3), Vector3(x_run + 0.04, 0.24, 2.2), mats.ivory_stone(), false)
			_add_box(st, "UpperRunner_%s_%d" % [side_tag, i], Vector3(step_x, step_y + 0.012, -12.3), Vector3(x_run + 0.02, 0.024, 1.4), mats.crimson_velvet(), false)

		var p0 := Vector3(side_sign * 2.0, 1.8, -12.3)
		var p1 := Vector3(side_sign * 5.0, UPPER_Y, -12.3)
		_add_ramp_collider(st, "UpperFlightRampCol_%s" % side_tag, p0, p1, 2.1)
		_add_balustrade_run(st, "UpperBalustrade_%s_N" % side_tag, Vector3(side_sign * 2.0, 1.8, -13.38), Vector3(side_sign * 5.0, UPPER_Y, -13.38), true)
		_add_balustrade_run(st, "UpperBalustrade_%s_S" % side_tag, Vector3(side_sign * 2.0, 1.8, -11.22), Vector3(side_sign * 5.0, UPPER_Y, -11.22), true)

func _add_ramp_collider(parent: Node3D, node_name: String, p_start: Vector3, p_end: Vector3, width: float) -> void:
	var dir := p_end - p_start
	var length := dir.length()
	var mid := (p_start + p_end) * 0.5
	var body := StaticBody3D.new()
	body.name = node_name
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(width, 0.18, length)
	col.shape = shape
	body.add_child(col)
	parent.add_child(body)

	body.look_at_from_position(mid - Vector3(0.0, 0.09, 0.0), p_end - Vector3(0.0, 0.09, 0.0), Vector3.UP)

func _build_walls_and_openings(parent: Node3D) -> void:
	var w_root := Node3D.new()
	w_root.name = "Walls"
	parent.add_child(w_root)

	# --- EXTERIOR NORTH BACK WALL (Z = -14.0, double height 7.0m) ---
	_add_wall_segment(w_root, "Ext_North_West", Vector3(-9.5, 0.0, -14.0), Vector3(9.0, 7.0, WALL_T), mats.ivory_wall(Vector2(4.0, 2.0)), "dining_room", 0, "north", true)
	_add_wall_segment(w_root, "Ext_North_Center", Vector3(0.0, 0.0, -14.0), Vector3(10.0, 7.0, WALL_T), mats.ivory_wall(Vector2(4.5, 2.0)), "grand_hall", 0, "north", true)
	_add_wall_segment(w_root, "Ext_North_East", Vector3(9.5, 0.0, -14.0), Vector3(9.0, 7.0, WALL_T), mats.ivory_wall(Vector2(4.0, 2.0)), "kitchen", 0, "north", true)

	# --- EXTERIOR WEST BACK WALL (X = -14.0, double height 7.0m) ---
	_add_wall_segment(w_root, "Ext_West_Back", Vector3(-14.0, 0.0, -9.5), Vector3(WALL_T, 7.0, 9.0), mats.ivory_wall(Vector2(4.0, 2.0)), "dining_room", 0, "west", true)
	_add_wall_segment(w_root, "Ext_West_Front", Vector3(-14.0, 0.0, -0.5), Vector3(WALL_T, 7.0, 9.0), mats.ivory_wall(Vector2(4.0, 2.0)), "living_room", 0, "west", true)

	# --- EXTERIOR SOUTH FACADE (Z = +4.0, smart camera-facing walls with wide grand entrance!) ---
	# Left front (Living Room)
	_add_wall_segment(w_root, "Ext_South_Living", Vector3(-9.5, 0.0, 4.0), Vector3(9.0, WALL_H, WALL_T), mats.exterior_stone(), "living_room", 0, "south", true)
	# Grand Hall South Wings flanking wide central open portal (X in [-1.8, +1.8] is OPEN to Garden!)
	_add_wall_segment(w_root, "Ext_South_Hall_W", Vector3(-3.4, 0.0, 4.0), Vector3(3.2, WALL_H, WALL_T), mats.exterior_stone(), "grand_hall", 0, "south", true)
	_add_wall_segment(w_root, "Ext_South_Hall_E", Vector3(3.4, 0.0, 4.0), Vector3(3.2, WALL_H, WALL_T), mats.exterior_stone(), "grand_hall", 0, "south", true)
	# Right front (Conservatory open colonnade with low wall)
	_add_wall_segment(w_root, "Ext_South_Conservatory", Vector3(9.5, 0.0, 4.0), Vector3(9.0, 1.1, WALL_T), mats.exterior_stone(), "conservatory", 0, "south", true)

	# --- EXTERIOR EAST FACADE (X = +14.0, smart camera-facing walls) ---
	_add_wall_segment(w_root, "Ext_East_Kitchen", Vector3(14.0, 0.0, -9.0), Vector3(WALL_T, WALL_H, 10.0), mats.exterior_stone(), "kitchen", 0, "east", true)
	_add_wall_segment(w_root, "Ext_East_Conservatory", Vector3(14.0, 0.0, 0.0), Vector3(WALL_T, 1.1, 8.0), mats.exterior_stone(), "conservatory", 0, "east", true)

	# --- GROUND FLOOR INTERIOR PARTITIONS (with wide archways for walking!) ---
	# Dining <-> Living (Z = -5.0, doorway X in [-10.5, -8.5])
	_add_wall_segment(w_root, "Int_Dining_Living_W", Vector3(-12.25, 0.0, -5.0), Vector3(3.5, WALL_H, WALL_T), mats.ivory_wall(), "dining_room", 0, "interior_z")
	_add_wall_segment(w_root, "Int_Dining_Living_E", Vector3(-6.75, 0.0, -5.0), Vector3(3.5, WALL_H, WALL_T), mats.ivory_wall(), "dining_room", 0, "interior_z")

	# Dining <-> Grand Hall (X = -5.0, doorway Z in [-10.5, -8.5])
	_add_wall_segment(w_root, "Int_Dining_Hall_N", Vector3(-5.0, 0.0, -12.25), Vector3(WALL_T, WALL_H, 3.5), mats.ivory_wall(), "dining_room", 0, "interior_x")
	_add_wall_segment(w_root, "Int_Dining_Hall_S", Vector3(-5.0, 0.0, -6.75), Vector3(WALL_T, WALL_H, 3.5), mats.ivory_wall(), "dining_room", 0, "interior_x")

	# Living <-> Grand Hall (X = -5.0, doorway Z in [-1.5, +0.8])
	_add_wall_segment(w_root, "Int_Living_Hall_N", Vector3(-5.0, 0.0, -3.25), Vector3(WALL_T, WALL_H, 3.5), mats.ivory_wall(), "living_room", 0, "interior_x")
	_add_wall_segment(w_root, "Int_Living_Hall_S", Vector3(-5.0, 0.0, 2.4), Vector3(WALL_T, WALL_H, 3.2), mats.ivory_wall(), "living_room", 0, "interior_x")

	# Kitchen <-> Grand Hall (X = +5.0, doorway Z in [-10.0, -7.8])
	_add_wall_segment(w_root, "Int_Kitchen_Hall_N", Vector3(5.0, 0.0, -12.0), Vector3(WALL_T, WALL_H, 4.0), mats.ivory_wall(), "kitchen", 0, "interior_x")
	_add_wall_segment(w_root, "Int_Kitchen_Hall_S", Vector3(5.0, 0.0, -5.9), Vector3(WALL_T, WALL_H, 3.8), mats.ivory_wall(), "kitchen", 0, "interior_x")

	# Kitchen <-> Conservatory (Z = -4.0, wide opening X in [+8.0, +11.0])
	_add_wall_segment(w_root, "Int_Kitchen_Cons_W", Vector3(6.5, 0.0, -4.0), Vector3(3.0, WALL_H, WALL_T), mats.ivory_wall(), "kitchen", 0, "interior_z")
	_add_wall_segment(w_root, "Int_Kitchen_Cons_E", Vector3(12.5, 0.0, -4.0), Vector3(3.0, WALL_H, WALL_T), mats.ivory_wall(), "kitchen", 0, "interior_z")

	# --- UPPER FLOOR WALLS (Y = 3.6) ---
	# Library <-> Master Suite (Z = -4.5, doorway X in [-10.5, -8.5])
	_add_wall_segment(w_root, "Up_Lib_Suite_W", Vector3(-12.25, UPPER_Y, -4.5), Vector3(3.5, WALL_H, WALL_T), mats.library_wood_wall(), "library", 1, "interior_z")
	_add_wall_segment(w_root, "Up_Lib_Suite_E", Vector3(-6.75, UPPER_Y, -4.5), Vector3(3.5, WALL_H, WALL_T), mats.library_wood_wall(), "library", 1, "interior_z")

	# Library <-> West Upper Stair/Gallery (X = -5.0, open arch at Z in [-13.4, -11.2] for stair!)
	_add_wall_segment(w_root, "Up_Lib_Gal_S", Vector3(-5.0, UPPER_Y, -7.85), Vector3(WALL_T, WALL_H, 6.7), mats.library_wood_wall(), "library", 1, "interior_x")

	# Master Suite South & East walls (Z = +4.0, X = -5.0 with doorway Z in [-6.5, -4.5] -> already on Z=-4.5 & gallery at X=-5.0)
	_add_wall_segment(w_root, "Up_Suite_South", Vector3(-9.5, UPPER_Y, 4.0), Vector3(9.0, WALL_H, WALL_T), mats.ivory_wall(), "master_suite", 1, "south", true)
	_add_wall_segment(w_root, "Up_Suite_East", Vector3(-5.0, UPPER_Y, -0.25), Vector3(WALL_T, WALL_H, 8.5), mats.ivory_wall(), "master_suite", 1, "east")

	# Tech Study South & East walls (open at X=+5.0, Z in [-13.4, -11.2] for East upper stair!)
	_add_wall_segment(w_root, "Up_Tech_South", Vector3(9.5, UPPER_Y, -4.0), Vector3(9.0, WALL_H, WALL_T), mats.ivory_wall(), "tech_study", 1, "south", true)
	_add_wall_segment(w_root, "Up_Tech_East", Vector3(14.0, UPPER_Y, -9.0), Vector3(WALL_T, WALL_H, 10.0), mats.ivory_wall(), "tech_study", 1, "east", true)
	_add_wall_segment(w_root, "Up_Tech_Gal_S", Vector3(5.0, UPPER_Y, -7.6), Vector3(WALL_T, WALL_H, 7.2), mats.ivory_wall(), "tech_study", 1, "interior_x")

	# Arched glowing windows along North & West exterior walls
	_add_arched_windows(w_root)

func _add_arched_windows(parent: Node3D) -> void:
	var win_positions := [
		# Ground floor North & West
		[Vector3(-9.5, 1.6, -13.84), 0.0],
		[Vector3(0.0, 2.2, -13.84), 0.0],
		[Vector3(9.5, 1.6, -13.84), 0.0],
		[Vector3(-13.84, 1.6, -9.5), PI * 0.5],
		[Vector3(-13.84, 1.6, -0.5), PI * 0.5],
		# Upper floor North & West
		[Vector3(-9.5, 5.1, -13.84), 0.0],
		[Vector3(0.0, 5.2, -13.84), 0.0],
		[Vector3(9.5, 5.1, -13.84), 0.0],
		[Vector3(-13.84, 5.1, -9.5), PI * 0.5],
		[Vector3(-13.84, 5.1, -0.5), PI * 0.5],
	]
	for i in range(win_positions.size()):
		var entry: Array = win_positions[i]
		var wpos: Vector3 = entry[0]
		var wyaw: float = entry[1]
		var win := Node3D.new()
		win.name = "ArchedWindow_%d" % i
		win.position = wpos
		win.rotation.y = wyaw
		parent.add_child(win)

		var glass := MeshInstance3D.new()
		var gm := BoxMesh.new()
		gm.size = Vector3(1.5, 1.9, 0.06)
		glass.mesh = gm
		glass.material_override = mats.window_warm_glass()
		win.add_child(glass)

		var frame := MeshInstance3D.new()
		var fm := BoxMesh.new()
		fm.size = Vector3(1.72, 2.12, 0.04)
		frame.mesh = fm
		frame.material_override = mats.ivory_stone()
		frame.position = Vector3(0.0, 0.0, -0.02)
		win.add_child(frame)

func _build_garden_terrain_and_paths(parent: Node3D) -> void:
	var gd := Node3D.new()
	gd.name = "GardenTerrain"
	parent.add_child(gd)

	# Continuous surrounding lawn (uniform 2.0m x 2.0m UV tile scale across South/West/East)
	_add_box(gd, "EstateLawn_South", Vector3(0.0, -0.20, 13.0), Vector3(34.0, 0.30, 18.0), mats.grass(Vector2(17.0, 9.0)))
	_add_box(gd, "EstateLawn_West", Vector3(-15.5, -0.20, -5.0), Vector3(3.0, 0.30, 18.0), mats.grass(Vector2(1.5, 9.0)))
	_add_box(gd, "EstateLawn_East", Vector3(15.5, -0.20, -5.0), Vector3(3.0, 0.30, 18.0), mats.grass(Vector2(1.5, 9.0)))

	# Seamless Grand Terrace at Z in [4.0, 6.2] connecting Grand Hall door to Garden
	_add_box(gd, "FrontTerrace", Vector3(0.0, -0.10, 5.1), Vector3(28.0, 0.20, 2.2), mats.cobble(Vector2(12.0, 1.0)))

	# Axial cobblestone paths & Central Fountain Plaza (around Z = 12.5)
	_add_box(gd, "Path_NorthSouth", Vector3(0.0, -0.04, 13.5), Vector3(2.8, 0.08, 15.0), mats.cobble(Vector2(1.5, 8.0)), false)
	_add_box(gd, "Path_EastWest", Vector3(0.0, -0.04, 12.5), Vector3(24.0, 0.08, 2.4), mats.cobble(Vector2(12.0, 1.2)), false)
	_add_box(gd, "FountainPlaza", Vector3(0.0, -0.03, 12.5), Vector3(7.0, 0.08, 7.0), mats.cobble(Vector2(3.5, 3.5)), false)

	# Perimeter Garden Balustrades enclosing the estate cleanly
	_add_balustrade_run(gd, "GardenFence_SouthW", Vector3(-16.0, 0.0, 21.8), Vector3(-1.6, 0.0, 21.8), true)
	_add_balustrade_run(gd, "GardenFence_SouthE", Vector3(1.6, 0.0, 21.8), Vector3(16.0, 0.0, 21.8), true)
	_add_balustrade_run(gd, "GardenFence_West", Vector3(-16.0, 0.0, 4.0), Vector3(-16.0, 0.0, 21.8), true)
	_add_balustrade_run(gd, "GardenFence_East", Vector3(16.0, 0.0, 4.0), Vector3(16.0, 0.0, 21.8), true)
