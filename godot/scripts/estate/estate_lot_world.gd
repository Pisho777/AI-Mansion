class_name EstateLotWorld
extends Node3D

## Renders the EstateLotMap inside the main MansionEstate (GODOT-LOTS-A).
##
## - Unlocked lots: walkable grass ground with collision inside the estate
##   NavigationRegion3D, so the navigation mesh grows with the property.
## - Available lots: continuous wild ground with nature props, corner stakes and a
##   sign on the border; [F] at the sign unlocks the lot without restarting the game.
## - Locked lots: continuous wild ground with trees; not reachable.
## - Border of the usable area: hedges (towards locked lots / map edge) or a low
##   wooden fence (towards available lots), both with collision.
## The mansion and everything built inside the original estate are never moved:
## this node only adds ground around it and removes the old perimeter fences
## (GardenFence_*), which become interior lines once the property grows.

signal unlocked_area_changed(bounds: Rect2)
signal lot_unlock_finished(lot_id: String, ok: bool, message: String)
signal ground_rebuilt(cutouts: Array[Rect2])

const BORDER_HEIGHT := 1.6
const BORDER_THICKNESS := 0.35

var lot_map: EstateLotMap
var nav_region: NavigationRegion3D
var builder_world: Node = null
var save_path: String = EstateLotMap.DEFAULT_SAVE_PATH
var persist_enabled: bool = true

var _mats := MansionMaterials.new()
var _estate_root: Node3D
var _ground_root: Node3D  # walkable ground, child of nav_region
var _border_root: Node3D  # border colliders, child of nav_region
var _preview_root: Node3D  # non-walkable visuals, child of this node
var _mat_cache: Dictionary = {}
var _bake_queued: bool = false
## Level ground of the houses on the main map (WORLD-MAP-01). When set, there are no lots to
## buy, no borders and no wild squares: WorldLand is everything around it.
var yards: Array[Rect2] = []


func setup(p_map: EstateLotMap, estate_root: Node3D, p_nav_region: NavigationRegion3D) -> void:
	name = "EstateLotWorld"
	lot_map = p_map
	_estate_root = estate_root
	nav_region = p_nav_region
	EstateLotMap.active = lot_map
	_remove_legacy_perimeter(estate_root)
	if builder_world != null and lot_map != null:
		lot_map.custom_blocker_check = Callable(self, "_check_builder_obstacle")

	_ground_root = Node3D.new()
	_ground_root.name = "LotGround"
	_border_root = Node3D.new()
	_border_root.name = "LotBorders"
	var walk_parent: Node = nav_region if nav_region != null else self
	walk_parent.add_child(_ground_root)
	walk_parent.add_child(_border_root)

	_preview_root = Node3D.new()
	_preview_root.name = "LotPreview"
	add_child(_preview_root)
	rebuild()


func _exit_tree() -> void:
	if EstateLotMap.active == lot_map:
		EstateLotMap.active = null


func set_obstacle_source(bw: Node) -> void:
	if builder_world != null and is_instance_valid(builder_world):
		if builder_world.has_signal("geometry_changed") and builder_world.is_connected("geometry_changed", Callable(self, "_on_builder_geometry_changed")):
			builder_world.disconnect("geometry_changed", Callable(self, "_on_builder_geometry_changed"))
	builder_world = bw
	if lot_map != null:
		lot_map.custom_blocker_check = Callable(self, "_check_builder_obstacle") if bw != null else Callable()
	if bw != null and bw.has_signal("geometry_changed"):
		if not bw.is_connected("geometry_changed", Callable(self, "_on_builder_geometry_changed")):
			bw.connect("geometry_changed", Callable(self, "_on_builder_geometry_changed"))


func _on_builder_geometry_changed() -> void:
	if _ground_root != null and is_inside_tree():
		call_deferred("rebuild")


func _check_builder_obstacle(lot: EstateLot) -> String:
	if builder_world == null or not is_instance_valid(builder_world) or lot == null:
		return ""
	var inner := lot.world_bounds.grow(-0.01)
	var blocker_rects: Array[Rect2] = []
	if builder_world.has_method("get_all_walls"):
		var walls: Array = builder_world.call("get_all_walls", 0)
		for w_v in walls:
			var w := w_v as Dictionary
			var st_arr: Array = w.get("start", [0.0, 0.0, 0.0])
			var en_arr: Array = w.get("end", [0.0, 0.0, 0.0])
			var thick := maxf(float(w.get("thickness", 0.24)), 0.24)
			var x0 := minf(float(st_arr[0]), float(en_arr[0])) - thick * 0.5
			var x1 := maxf(float(st_arr[0]), float(en_arr[0])) + thick * 0.5
			var z0 := minf(float(st_arr[2]), float(en_arr[2])) - thick * 0.5
			var z1 := maxf(float(st_arr[2]), float(en_arr[2])) + thick * 0.5
			var w_rect := Rect2(x0, z0, x1 - x0, z1 - z0)
			if w_rect.intersects(inner):
				return "Parede do Builder ocupa o lote alvo."
			var has_door := false
			for op_v in w.get("openings", []):
				var op := op_v as Dictionary
				if str(op.get("kind", "door")) == "door":
					has_door = true
					break
			if not has_door:
				blocker_rects.append(w_rect)
	if builder_world.has_method("get_all_objects"):
		var objs: Array = builder_world.call("get_all_objects")
		for o_v in objs:
			var o := o_v as Dictionary
			if int(o.get("floor", 0)) != 0:
				continue
			var pos_arr: Array = o.get("position", [0.0, 0.0, 0.0])
			var sx := 0.8
			var sz := 0.8
			if o.has("footprint") and o["footprint"] is Array and (o["footprint"] as Array).size() >= 2:
				sx = float((o["footprint"] as Array)[0])
				sz = float((o["footprint"] as Array)[1])
			var o_rect := Rect2(float(pos_arr[0]) - sx * 0.5, float(pos_arr[2]) - sz * 0.5, sx, sz)
			if o_rect.intersects(inner):
				return "Construção do Builder ocupa o lote alvo."
			blocker_rects.append(o_rect)

	if not blocker_rects.is_empty() and lot_map != null:
		var unlocked_neighbors := 0
		var open_border := false
		for side_name in EstateLotMap.CARDINAL_SIDES.keys():
			var delta: Vector2i = EstateLotMap.CARDINAL_SIDES[side_name]
			if not lot_map.is_coords_unlocked(lot.grid_coords + delta):
				continue
			unlocked_neighbors += 1
			var strip := EstateLotMap._shared_border_strip(lot.world_bounds, delta)
			var blocked := false
			for br in blocker_rects:
				if br.intersects(strip):
					blocked = true
					break
			if not blocked:
				open_border = true
		if unlocked_neighbors > 0 and not open_border:
			return "Construção incompatível bloqueia a borda de transição."
	return ""


## Old garden balustrades enclosed the original estate; they would cut the
## expanded property in pieces, so the lot border replaces them.
func _remove_legacy_perimeter(node: Node) -> void:
	if node == null:
		return
	for child in node.get_children():
		if str(child.name).begins_with("GardenFence_"):
			child.get_parent().remove_child(child)
			child.queue_free()
		else:
			_remove_legacy_perimeter(child)


func rebuild() -> void:
	for root in [_ground_root, _border_root, _preview_root]:
		for c in (root as Node3D).get_children():
			(root as Node3D).remove_child(c)
			c.queue_free()

	if not yards.is_empty():
		_build_yards()
		return

	var ids := lot_map.lots.keys()
	ids.sort()
	for id in ids:
		var lot := lot_map.lots[id] as EstateLot
		match lot_map.get_state(lot):
			EstateLot.State.UNLOCKED:
				_build_unlocked_ground(lot)
			EstateLot.State.AVAILABLE:
				_build_wild_lot(lot, true)
			_:
				_build_wild_lot(lot, false)

	var signed: Dictionary = {}
	for edge in lot_map.get_boundary_edges():
		_build_border(edge)
		var nid := str(edge["neighbor_id"])
		if int(edge["neighbor_state"]) == EstateLot.State.AVAILABLE and not signed.has(nid):
			signed[nid] = true
			_build_sign(lot_map.get_lot(nid), edge)

	_sync_south_gate()
	unlocked_area_changed.emit(lot_map.get_unlocked_bounds())


func _build_yards() -> void:
	var cutouts := _ground_cutouts()
	var whole := yards[0]
	var k := 0
	for yard in yards:
		whole = whole.merge(yard)
		for r in _subtract_footprints(yard, cutouts):
			var body := _ground_body(r, WorldLandMaker.YARD_Y, "Yard_%d" % k)
			# WorldLand paints this ground; the box carries feet, lawn and routes.
			(body.get_child(0) as MeshInstance3D).visible = false
			k += 1
	# Paths of the map that run into the yards: no blades on them.
	for r: Rect2 in WorldMapLayout.YARD_PATHS:
		var mark := MeshInstance3D.new()
		mark.name = "YardPath"
		var bm := BoxMesh.new()
		bm.size = Vector3(r.size.x, 0.02, r.size.y)
		mark.mesh = bm
		mark.position = Vector3(r.get_center().x, WorldLandMaker.YARD_Y - 0.02, r.get_center().y)
		mark.visible = false
		mark.set_meta(GroundCoverMask.TAG, "paved")
		_ground_root.add_child(mark)
	_remove_gate_obstructions(_estate_root)
	ground_rebuilt.emit(cutouts)
	unlocked_area_changed.emit(whole)


## Removes iron gate bars/rails when the south lot across the gate (lot_1_4) is unlocked,
## keeping the decorative stone pillars open so the player can walk south into the meadow.
func _sync_south_gate() -> void:
	if _estate_root == null or lot_map == null:
		return
	if not lot_map.is_coords_unlocked(Vector2i(1, 4)):
		return
	_remove_gate_obstructions(_estate_root)


func _remove_gate_obstructions(node: Node) -> void:
	if node == null:
		return
	for child in node.get_children():
		var nm := str(child.name)
		if nm.begins_with("GateBar_") or nm.begins_with("GateRail_"):
			child.get_parent().remove_child(child)
			child.queue_free()
		else:
			_remove_gate_obstructions(child)


## Rebakes the estate navigation mesh. If a bake is already running (the estate
## bakes once when it enters the tree) the new bake waits for it, so the new lot
## is never lost to an "already baking" error.
func request_bake() -> void:
	if nav_region == null or not nav_region.is_inside_tree():
		return
	if _bake_queued:
		return
	_bake_queued = true
	call_deferred("_do_bake")


func _do_bake() -> void:
	if nav_region == null or not nav_region.is_inside_tree():
		_bake_queued = false
		return
	if nav_region.is_baking():
		if not nav_region.bake_finished.is_connected(_do_bake):
			nav_region.bake_finished.connect(_do_bake, CONNECT_ONE_SHOT)
		return
	await get_tree().physics_frame
	if not is_instance_valid(self) or not is_instance_valid(nav_region) or not nav_region.is_inside_tree():
		_bake_queued = false
		return
	if nav_region.is_baking():
		if not nav_region.bake_finished.is_connected(_do_bake):
			nav_region.bake_finished.connect(_do_bake, CONNECT_ONE_SHOT)
		return
	_bake_queued = false
	nav_region.bake_navigation_mesh(true)


## Unlocks a lot in the running world: state, persistence, ground, borders,
## navigation and visual feedback, without reloading the scene.
func request_unlock(lot_id: String) -> Dictionary:
	var res := lot_map.unlock(lot_id)
	if not bool(res.get("ok", false)):
		lot_unlock_finished.emit(lot_id, false, str(res.get("reason", "")))
		return res
	if persist_enabled:
		var saved := lot_map.save(save_path)
		if not bool(saved.get("ok", false)):
			push_warning("[EstateLotWorld] %s" % str(saved.get("error", "")))
	rebuild()
	request_bake()
	var lot := lot_map.get_lot(lot_id)
	_play_unlock_feedback(lot)
	lot_unlock_finished.emit(lot_id, true, "%s desbloqueado" % lot.display_name)
	return res


# ------------------------------------------------------------------------------
# Ground
# ------------------------------------------------------------------------------

func _surface_tint(lot: EstateLot) -> Color:
	match lot.surface:
		"north_grove":
			return Color(0.80, 0.92, 0.78)
		"south_meadow":
			return Color(1.0, 1.0, 0.86)
		"west_orchard":
			return Color(0.92, 1.0, 0.84)
		"east_fields":
			return Color(1.0, 0.96, 0.80)
	return Color.WHITE


## Painted lawn ground (VIS-GRASS), shared with the house lawns; always uses the
## untinted world-space material so unlocked, available, and locked lots form one
## continuous painted lawn without hard rectangular tint seams.
func _grass_mat(_tint: Color = Color.WHITE) -> Material:
	return GrassField.ground_material(Color.WHITE)


func _plain_mat(key: String, color: Color, emission: float = 0.0) -> StandardMaterial3D:
	if _mat_cache.has(key):
		return _mat_cache[key]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = 0.9
	if emission > 0.0:
		mat.emission_enabled = true
		mat.emission = color
		mat.emission_energy_multiplier = emission
	_mat_cache[key] = mat
	return mat


func _build_unlocked_ground(lot: EstateLot) -> void:
	# Building footprints (WorldLevels) are left out: the mansion has its own Solo,
	# foundation and cellar there, and a lot slab would close the cellar stair and
	# cover the basement view (Contrato-Espacial-Niveis).
	var pieces := _subtract_footprints(lot.world_bounds, _ground_cutouts())
	for i in range(pieces.size()):
		_build_ground_piece(lot, pieces[i], "Ground_%s" % lot.id if i == 0 else "Ground_%s_%d" % [lot.id, i])


## Holes the Builder digs in the lot ground (constructible pools, ENV-POOL).
func _ground_cutouts() -> Array[Rect2]:
	var out: Array[Rect2] = []
	if builder_world != null and is_instance_valid(builder_world) and builder_world.has_method("get_ground_cutouts"):
		for r in builder_world.call("get_ground_cutouts"):
			out.append(r as Rect2)
	return out


## Splits `r` into rectangles that avoid every registered building footprint and the
## extra holes (pools).
static func _subtract_footprints(r: Rect2, extra: Array[Rect2] = []) -> Array[Rect2]:
	var out: Array[Rect2] = [r]
	var cuts: Array[Rect2] = WorldLevels.get_building_footprints()
	cuts.append_array(extra)
	for fp: Rect2 in cuts:
		var next: Array[Rect2] = []
		for piece in out:
			var cut := piece.intersection(fp)
			if cut.get_area() <= 0.0001:
				next.append(piece)
				continue
			# North strip, south strip, then west/east strips beside the cut.
			if cut.position.y > piece.position.y:
				next.append(Rect2(piece.position.x, piece.position.y, piece.size.x, cut.position.y - piece.position.y))
			if cut.end.y < piece.end.y:
				next.append(Rect2(piece.position.x, cut.end.y, piece.size.x, piece.end.y - cut.end.y))
			if cut.position.x > piece.position.x:
				next.append(Rect2(piece.position.x, cut.position.y, cut.position.x - piece.position.x, cut.size.y))
			if cut.end.x < piece.end.x:
				next.append(Rect2(cut.end.x, cut.position.y, piece.end.x - cut.end.x, cut.size.y))
		out = next
	return out


func _build_ground_piece(lot: EstateLot, r: Rect2, node_name: String) -> void:
	_ground_body(r, lot.ground_height, node_name).set_meta("lot_id", lot.id)


func _ground_body(r: Rect2, top: float, node_name: String) -> StaticBody3D:
	var body := StaticBody3D.new()
	body.name = node_name
	body.position = Vector3(r.get_center().x, top - 0.15, r.get_center().y)
	_ground_root.add_child(body)

	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(r.size.x, 0.30, r.size.y)
	mi.mesh = bm
	mi.material_override = _grass_mat()
	mi.set_meta(GroundCoverMask.TAG, "grass")
	body.add_child(mi)

	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = bm.size
	cs.shape = shape
	body.add_child(cs)
	return body


func _build_wild_lot(lot: EstateLot, available: bool) -> void:
	var r := lot.world_bounds
	var root := Node3D.new()
	root.name = "%s_%s" % ["Available" if available else "Locked", lot.id]
	root.set_meta("lot_id", lot.id)
	_preview_root.add_child(root)

	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	# Flush with unlocked ground so the painted soil is continuous across lot borders.
	bm.size = Vector3(r.size.x, 0.30, r.size.y)
	mi.mesh = bm
	mi.position = Vector3(r.get_center().x, lot.ground_height - 0.15, r.get_center().y)
	mi.material_override = _grass_mat()
	mi.set_meta(GroundCoverMask.TAG, "grass_wild")
	root.add_child(mi)

	var rng := RandomNumberGenerator.new()
	rng.seed = lot.props_seed
	var tree_count := 2 if available else 4
	if lot.surface == "north_grove":
		tree_count += 2
	# Nature models (VIS-NAT-01): trees (pines in the north grove), plus bushes,
	# flowers and a rock for a lived-in wild edge. Wild lots are not walkable, so no
	# colliders are needed here.
	var grove := lot.surface == "north_grove"
	for t in range(tree_count):
		var p := Vector3(
			r.position.x + rng.randf_range(2.6, r.size.x - 2.6),
			lot.ground_height,
			r.position.y + rng.randf_range(2.6, r.size.y - 2.6)
		)
		var rel := NatureProps.pick(NatureProps.TREES_GROVE if grove else NatureProps.TREES_GARDEN, rng)
		NatureProps.spawn(root, rel, p, rng.randf_range(0.0, 360.0), rng.randf_range(0.5, 0.7))
	var extras := [[NatureProps.BUSHES, 3, 0.55, 0.8], [NatureProps.FLOWERS, 3, 0.45, 0.6], [NatureProps.ROCKS, 1, 0.3, 0.45]]
	for e in extras:
		for _i in range(int(e[1])):
			var q := Vector3(
				r.position.x + rng.randf_range(1.2, r.size.x - 1.2),
				lot.ground_height,
				r.position.y + rng.randf_range(1.2, r.size.y - 1.2)
			)
			NatureProps.spawn(root, NatureProps.pick(e[0], rng), q, rng.randf_range(0.0, 360.0), rng.randf_range(float(e[2]), float(e[3])))

	if available:
		for corner in [r.position, Vector2(r.end.x, r.position.y), Vector2(r.position.x, r.end.y), r.end]:
			_add_stake(root, Vector3(corner.x, lot.ground_height, corner.y))


func _add_stake(parent: Node3D, pos: Vector3) -> void:
	var post := MeshInstance3D.new()
	var pm := BoxMesh.new()
	pm.size = Vector3(0.12, 1.1, 0.12)
	post.mesh = pm
	post.position = pos + Vector3(0.0, 0.55, 0.0)
	post.material_override = _plain_mat("stake_wood", Color(0.55, 0.38, 0.22))
	parent.add_child(post)
	var flag := MeshInstance3D.new()
	var fm := BoxMesh.new()
	fm.size = Vector3(0.36, 0.22, 0.03)
	flag.mesh = fm
	flag.position = pos + Vector3(0.22, 0.98, 0.0)
	flag.material_override = _plain_mat("stake_flag", Color(0.95, 0.72, 0.22), 0.6)
	parent.add_child(flag)


# ------------------------------------------------------------------------------
# Borders and signs
# ------------------------------------------------------------------------------

func _build_border(edge: Dictionary) -> void:
	var a: Vector2 = edge["a"]
	var b: Vector2 = edge["b"]
	var outward: Vector2 = edge["outward"]
	var towards_available := int(edge["neighbor_state"]) == EstateLot.State.AVAILABLE
	var length := a.distance_to(b)
	var along_x := absf(b.x - a.x) > absf(b.y - a.y)
	var mid := (a + b) * 0.5 - outward * (BORDER_THICKNESS * 0.5)

	var body := StaticBody3D.new()
	body.name = "Border_%s_%s" % [str(edge["neighbor_id"]) if str(edge["neighbor_id"]) != "" else "edge", str(Vector2i(mid))]
	body.position = Vector3(mid.x, 0.0, mid.y)
	_border_root.add_child(body)

	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(length if along_x else BORDER_THICKNESS, BORDER_HEIGHT, BORDER_THICKNESS if along_x else length)
	cs.shape = shape
	cs.position = Vector3(0.0, BORDER_HEIGHT * 0.5 - 0.06, 0.0)
	body.add_child(cs)

	if towards_available:
		_build_fence_visual(body, length, along_x)
	else:
		_build_hedge_visual(body, length, along_x)


func _build_hedge_visual(body: Node3D, length: float, along_x: bool) -> void:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(length if along_x else 0.7, 1.05, 0.7 if along_x else length)
	mi.mesh = bm
	mi.position = Vector3(0.0, 0.47, 0.0)
	# Painted foliage shader shared with the parterres (VIS-UI-06).
	PaintedHedge.apply(mi, bm.size)
	body.add_child(mi)


func _build_fence_visual(body: Node3D, length: float, along_x: bool) -> void:
	var wood := _plain_mat("fence_wood", Color(0.66, 0.50, 0.33))
	var posts := int(ceilf(length / 2.0))
	for p in range(posts + 1):
		var t := -length * 0.5 + float(p) * (length / float(posts))
		var post := MeshInstance3D.new()
		var pm := BoxMesh.new()
		pm.size = Vector3(0.14, 0.85, 0.14)
		post.mesh = pm
		post.position = Vector3(t, 0.36, 0.0) if along_x else Vector3(0.0, 0.36, t)
		post.material_override = wood
		body.add_child(post)
	for h in [0.32, 0.62]:
		var rail := MeshInstance3D.new()
		var rm := BoxMesh.new()
		rm.size = Vector3(length, 0.08, 0.06) if along_x else Vector3(0.06, 0.08, length)
		rail.mesh = rm
		rail.position = Vector3(0.0, h, 0.0)
		rail.material_override = wood
		body.add_child(rail)


func _build_sign(lot: EstateLot, edge: Dictionary) -> void:
	if lot == null:
		return
	var a: Vector2 = edge["a"]
	var b: Vector2 = edge["b"]
	var outward: Vector2 = edge["outward"]
	# Stand inside the usable area, 1.2 m from the border (1.5 m at the south gate so it clears
	# the iron gate bars at z = 29.2 and stone pillars at x = +/-2.3).
	var inset := 1.5 if lot.id == "lot_1_4" else 1.2
	var p2 := (a + b) * 0.5 - outward * inset
	var sign := EstateLotSign.new()
	sign.name = "LotSign_%s" % lot.id
	sign.lot_id = lot.id
	sign.lot_world = self
	sign.title = lot.display_name
	sign.interact_kind = "lot"
	sign.position = Vector3(p2.x, 0.0, p2.y)
	_preview_root.add_child(sign)

	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(0.25, 1.4, 0.25)
	cs.shape = shape
	cs.position = Vector3(0.0, 0.7, 0.0)
	sign.add_child(cs)

	var post := MeshInstance3D.new()
	var pm := BoxMesh.new()
	pm.size = Vector3(0.12, 1.3, 0.12)
	post.mesh = pm
	post.position = Vector3(0.0, 0.65, 0.0)
	post.material_override = _plain_mat("stake_wood", Color(0.55, 0.38, 0.22))
	sign.add_child(post)

	var board := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(0.95, 0.55, 0.06)
	board.mesh = bm
	board.position = Vector3(0.0, 1.25, 0.0)
	board.material_override = _plain_mat("sign_board", Color(0.93, 0.80, 0.52), 0.35)
	sign.add_child(board)
	# The "LOTE DISPONÍVEL" text is a HUD plate (EstateLotSign.get_nameplate_info):
	# readable at every zoom and never cut by the fence, unlike the old Label3D.


# ------------------------------------------------------------------------------
# Feedback
# ------------------------------------------------------------------------------

func _play_unlock_feedback(lot: EstateLot) -> void:
	if lot == null or not is_inside_tree():
		return
	var r := lot.world_bounds
	var c := Vector3(r.get_center().x, 0.05, r.get_center().y)

	var glow := MeshInstance3D.new()
	var gm := BoxMesh.new()
	gm.size = Vector3(r.size.x - 0.2, 0.04, r.size.y - 0.2)
	glow.mesh = gm
	glow.position = c
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(1.0, 0.86, 0.40, 0.55)
	glow.material_override = mat
	add_child(glow)

	var light := OmniLight3D.new()
	light.light_color = Color(1.0, 0.85, 0.5)
	light.light_energy = 3.0
	light.omni_range = 11.0
	light.position = c + Vector3(0.0, 3.0, 0.0)
	add_child(light)

	var label := Label3D.new()
	label.text = "%s desbloqueado!" % lot.display_name
	label.font_size = 56
	label.outline_size = 12
	label.pixel_size = 0.008
	label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	label.modulate = Color(1.0, 0.92, 0.55)
	label.position = c + Vector3(0.0, 1.6, 0.0)
	add_child(label)

	var tw := create_tween().set_parallel(true)
	tw.tween_property(mat, "albedo_color:a", 0.0, 2.2).set_ease(Tween.EASE_OUT)
	tw.tween_property(light, "light_energy", 0.0, 2.2)
	tw.tween_property(label, "position:y", c.y + 3.4, 2.6)
	tw.tween_property(label, "modulate:a", 0.0, 2.6).set_delay(0.8)
	tw.chain().tween_callback(func() -> void:
		glow.queue_free()
		light.queue_free()
		label.queue_free()
	)
