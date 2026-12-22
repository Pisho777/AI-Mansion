class_name OfficeHQArchitecture
extends RefCounted

## Builds AI MANSION Sede Corporativa (Escritório HQ — 1º Andar) and the urban
## connections (Alameda Central + Avenida Principal da Cidade) into the existing
## BuildingLevel stack produced by MansionArchitecture.
##
## Uses the exact same WorldLevels elevations, structural grid (0.5 m), procedural
## painted materials, SmartWallSystem registration, and GroundCoverMask path tags.

const SMALL_WINDOW_ROOMS := ["service", "study"]

var arch: MansionArchitecture
var mats: MansionMaterials
var wall_system: SmartWallSystem
var levels: Dictionary


func _init(p_arch: MansionArchitecture) -> void:
	arch = p_arch
	mats = p_arch.mats
	wall_system = p_arch.wall_system
	levels = p_arch.levels


func build_into() -> void:
	WorldLevels.register_building_footprint(OfficeHQPlan.FOOTPRINT)

	var lv_ground := levels[WorldLevels.LEVEL_GROUND] as BuildingLevel
	var lv_found := levels[WorldLevels.LEVEL_FOUNDATION] as BuildingLevel
	var lv_floor1 := levels["floor_1"] as BuildingLevel
	var lv_roof := levels[WorldLevels.LEVEL_ROOF] as BuildingLevel

	lv_ground.add_footprint(OfficeHQPlan.CAMPUS_BOUNDS)
	lv_found.add_footprint(OfficeHQPlan.FOOTPRINT)
	for r in OfficeHQPlan.rooms_on_storey(0):
		for rr: Rect2 in r[4]:
			lv_floor1.add_footprint(rr)
	lv_roof.add_footprint(OfficeHQPlan.FOOTPRINT)

	_build_city_paths_and_avenue(lv_ground)
	_build_foundation(lv_found)
	_build_floor_1(lv_floor1)
	_build_roof(lv_roof)


# ---------------------------------------------------------------- foundation

func _build_foundation(lv: BuildingLevel) -> void:
	var s := lv.structure
	var top := WorldLevels.FOUNDATION_HEIGHT
	var deck := mats.exterior_stone()

	arch._rect_slab(s, "OfficeDeck_Main", OfficeHQPlan.FOOTPRINT, 0.0, top, deck, true)

	# Stone plinth around the Office HQ exterior walls
	var p := 0.14
	var k := 0
	var office_cells: Array = [[OfficeHQPlan.FOOTPRINT, "#in"]]
	for seg in MansionPlan.segments_for_cells(office_cells):
		var axis := str(seg["axis"])
		var f := float(seg["fixed"])
		var a0 := float(seg["a0"]) - p
		var a1 := float(seg["a1"]) + p
		var out_sign := 1.0 if str(seg["b"]) == "" else -1.0
		var mid := f + out_sign * p * 0.5
		if axis == "x":
			arch._slab(s, "OfficePlinth_%d" % k, a0, a1, mid - p * 0.5, mid + p * 0.5, -0.05, top + 0.06, arch._plinth_mat, false)
		else:
			arch._slab(s, "OfficePlinth_%d" % k, mid - p * 0.5, mid + p * 0.5, a0, a1, -0.05, top + 0.06, arch._plinth_mat, false)
		k += 1

	# Entrances: South Main Boulevard portal + West Alameda portal
	arch._porch(s, "OfficeMainSouth", Rect2(58.5, 18.0, 5.0, 1.5), "south", 3)
	arch._porch(s, "OfficeAlamedaWest", Rect2(44.5, 9.0, 1.5, 3.0), "west", 3)

	# Corporate entrance canopy pillars flanking the south portal
	for cx in [58.9, 63.1]:
		arch._box(s, "OfficePorticoPillar_%d" % int(cx), Vector3(cx, top + 1.85, 19.15), Vector3(0.42, 3.7, 0.42), mats.ivory_stone(), true)
	arch._box(s, "OfficePorticoHeader", Vector3(61.0, top + 3.55, 18.75), Vector3(4.8, 0.38, 1.5), mats.ivory_stone(), false)


# ---------------------------------------------------------------- floor 1

func _build_floor_1(lv: BuildingLevel) -> void:
	var s := lv.structure
	var fin := s.get_node_or_null("Finishes") as Node3D
	if fin == null:
		fin = Node3D.new()
		fin.name = "Finishes"
		s.add_child(fin)

	for r in OfficeHQPlan.rooms_on_storey(0):
		var rid := str(r[0])
		var floor_mat := mats.finish(str(r[5]))
		var i := 0
		for rr: Rect2 in r[4]:
			var nm := "OfficeFloor_%s%s" % [rid, "" if i == 0 else "_%d" % i]
			var floor_mi := arch._rect_slab(fin, nm, rr, 0.0, 0.02, floor_mat, false)
			floor_mi.set_meta(GroundCoverMask.TAG, "floor")
			i += 1

	# Statement corporate rugs / inlays
	arch._rug(fin, "Rug_OfficeCEO", 68.5, 72.8, -5.6, -1.4, 0.02, 0.035, mats.rug_emerald())
	arch._rug(fin, "Rug_OfficeLobby", 58.6, 63.4, 14.0, 17.2, 0.02, 0.035, mats.marble_medallion())
	arch._rug(fin, "Rug_OfficeWarRoom", 48.2, 54.2, 13.3, 16.7, 0.02, 0.035, mats.rug_burgundy())

	var facade := mats.exterior_stone()
	var height := WorldLevels.CLEAR_HEIGHT
	var seg_i := 0
	for seg in OfficeHQPlan.wall_segments(0):
		var a := str(seg["a"])
		var b := str(seg["b"])
		var axis := str(seg["axis"])
		var fixed := float(seg["fixed"])
		var a0 := float(seg["a0"])
		var a1 := float(seg["a1"])
		seg_i += 1
		var exterior := a == "" or b == ""
		var room := b if a == "" else a
		var rooms: Array = [room] if exterior else [a, b]
		var side := ""
		if exterior:
			if axis == "x":
				side = "south" if b == "" else "north"
			else:
				side = "east" if b == "" else "west"
		else:
			side = "interior_z" if axis == "x" else "interior_x"

		var doors := OfficeHQPlan.doors_on_segment(0, seg)
		var openings: Array = doors.duplicate()
		if exterior:
			openings.append_array(_auto_exterior_windows(room, a0, a1, doors))
		elif OfficeHQPlan.is_glazed_pair(a, b):
			openings.append_array(_auto_interior_glass(a0, a1, doors))

		var info := MansionArchitecture._winfo(rooms, side, exterior)
		var wall_mat := mats.finish(_room_finish(room if exterior else a, 6))
		if not exterior:
			var fb := _room_finish(b, 6)
			if fb != _room_finish(a, 6):
				info["veneer_mat"] = mats.finish(fb)
				info["veneer_dir"] = Vector3(0, 0, 1) if axis == "x" else Vector3(1, 0, 0)

		var room_tag := str(rooms[0]).to_pascal_case()
		var other_tag := str(rooms[1]).to_pascal_case() if rooms.size() > 1 else side.capitalize()
		var nm := "OfficeF1_%s_%s_%d" % [room_tag, other_tag, seg_i]
		arch._wall_run(lv, nm, axis, fixed, a0, a1, openings, wall_mat, info, 0.0, height, facade if exterior else null)

	# Warm corporate ceiling light per room
	for r in OfficeHQPlan.rooms_on_storey(0):
		var c := OfficeHQPlan.room_center(r)
		var area := OfficeHQPlan.room_bounds(r).get_area()
		var energy := clampf(0.95 + area / 75.0, 1.0, 2.3)
		var light_range := clampf(sqrt(area) * 1.4, 5.0, 14.0)
		var light := OmniLight3D.new()
		light.name = "RoomLight_%s" % str(r[0])
		light.position = Vector3(c.x, 3.05, c.y)
		light.light_color = Color(1.0, 0.90, 0.74)
		light.light_energy = energy
		light.omni_range = light_range
		light.omni_attenuation = 1.35
		light.set_meta("base_energy", energy)
		light.set_meta("night_lamp", false)
		light.set_meta("room_id", str(r[0]))
		light.add_to_group("dynamic_lights")
		lv.objects.add_child(light)


# ---------------------------------------------------------------- roof

func _build_roof(lv: BuildingLevel) -> void:
	var s := lv.structure
	var c1 := WorldLevels.storey_ceiling(0)
	arch._hip_roof(s, "Roof_OfficeNorthWing", 46.0, 74.0, -8.0, 0.0, c1, 2.0, arch._roof_mat)
	arch._hip_roof(s, "Roof_OfficeWestCore", 46.0, 54.0, 0.0, 12.0, c1, 1.8, arch._roof_mat)
	arch._hip_roof(s, "Roof_OfficeEastCore", 66.0, 74.0, 0.0, 12.0, c1, 1.8, arch._roof_mat)
	arch._hip_roof(s, "Roof_OfficeSouthWing", 46.0, 74.0, 12.0, 18.0, c1, 1.8, arch._roof_mat)
	# Skylight atrium spanning the centre of the Open Space
	arch._hip_roof(s, "Roof_OfficeSkylightN", 54.0, 66.0, 0.0, 2.0, c1, 1.2, arch._roof_mat, 0.25)
	arch._hip_roof(s, "Roof_OfficeSkylightS", 54.0, 66.0, 10.0, 12.0, c1, 1.2, arch._roof_mat, 0.25)
	var sky := arch._box(s, "Roof_OfficeSkylightGlass", Vector3(60.0, c1 + 0.35, 6.0), Vector3(12.2, 0.16, 8.2), arch._cons_glass_mat, false)
	if wall_system != null:
		wall_system.register_occluder(sky, lv, AABB(Vector3(53.9, c1, 1.9), Vector3(12.2, 0.8, 8.2)))


# ---------------------------------------------------------------- city roads & alameda

func _build_city_paths_and_avenue(lv: BuildingLevel) -> void:
	var g := lv.structure
	var cobble := mats.cobble()
	# VIS-EXT-01: the avenue is a stone road like the paths of the mansion, with a row
	# of cut stones between the road and the footpaths.
	var road_mat := mats.finish("road_stone")
	var kerb_mat := mats.finish("kerb_stone")
	var sidewalk_mat := cobble

	var paths: Array = [
		# Alameda Central north-south promenade + cross links between Mansion and Office HQ
		["Alameda_Spine", Rect2(35.0, -10.5, 4.0, 40.5), cobble, 0.014],
		["Alameda_MansionEastLink", Rect2(29.4, 1.5, 5.8, 2.0), cobble, 0.015],
		["Alameda_MansionServiceLink", Rect2(30.2, 11.6, 4.9, 1.8), cobble, 0.015],
		["Alameda_OfficeWestLink", Rect2(39.0, 9.0, 5.6, 3.0), cobble, 0.016],
		# Office perimeter walkways & plazas
		["Office_Walk_North", Rect2(44.0, -10.5, 32.5, 2.0), cobble, 0.014],
		["Office_Walk_West", Rect2(44.0, -8.5, 2.0, 17.5), cobble, 0.014],
		["Office_Walk_East", Rect2(74.5, -10.5, 2.0, 30.5), cobble, 0.014],
		["Office_Plaza_South", Rect2(54.0, 19.5, 14.0, 5.5), cobble, 0.016],
		["Office_Walk_SouthMain", Rect2(59.0, 25.0, 4.0, 5.2), cobble, 0.015],
		# Avenida Principal da Cidade along Z = 30..40 (Mansion X=-30..30 + Alameda + Office HQ)
		["CityAve_Sidewalk_N", Rect2(-30.0, 30.0, 108.0, 1.6), sidewalk_mat, 0.022],
		["CityAve_Roadway", Rect2(-30.0, 31.5, 108.0, 7.0), road_mat, 0.012],
		["CityAve_Sidewalk_S", Rect2(-30.0, 38.4, 108.0, 1.6), sidewalk_mat, 0.022],
		["CityAve_Kerb_N", Rect2(-30.0, 31.0, 108.0, 0.5), kerb_mat, 0.040],
		["CityAve_Kerb_S", Rect2(-30.0, 38.5, 108.0, 0.5), kerb_mat, 0.040],
		# Connect Mansion front gate & Alameda to Boulevard North sidewalk
		["CityAve_MansionGateLink", Rect2(-2.6, 29.0, 5.2, 1.2), cobble, 0.017],
	]
	for p in paths:
		var r: Rect2 = p[1]
		var m: Material = p[2]
		var y_top := float(p[3])
		var node := arch._rect_slab(g, str(p[0]), r, -0.06, y_top, m, false)
		node.set_meta(GroundCoverMask.TAG, "path")

	# Low manicured hedges framing the Office South entrance plaza & Alameda edge
	arch._hedge(g, "OfficeHedge_SW", Rect2(47.0, 20.0, 6.2, 0.5), 0.55)
	arch._hedge(g, "OfficeHedge_SE", Rect2(68.8, 20.0, 5.2, 0.5), 0.55)
	arch._hedge(g, "AlamedaHedge_N", Rect2(31.2, -9.8, 3.0, 0.45), 0.5)


# ---------------------------------------------------------------- helpers

static func _room_finish(room_id: String, idx: int) -> String:
	var r := OfficeHQPlan.get_room(room_id)
	return "plaster_ivory" if r.is_empty() else str(r[idx])


static func _room_category(room_id: String) -> String:
	var r := OfficeHQPlan.get_room(room_id)
	return "" if r.is_empty() else str(r[3])


static func _auto_exterior_windows(room_id: String, a0: float, a1: float, doors: Array) -> Array:
	var out: Array = []
	var length := a1 - a0
	if length < 2.0:
		return out
	var small := SMALL_WINDOW_ROOMS.has(_room_category(room_id))
	var corridor := _room_category(room_id) == "corridor"
	var count := maxi(1, int((length + 0.4) / 3.4))
	if corridor and length < 4.5:
		count = 1
	var width := 1.0 if small else minf(1.8, length - 0.9)
	var sill := 1.40 if small else 0.90
	var head := 2.40 if small else 2.85
	for i in range(count):
		var c := a0 + length * (float(i) + 0.5) / float(count)
		var w0 := c - width * 0.5
		var w1 := c + width * 0.5
		var clash := false
		for d in doors:
			if w1 > float(d["from"]) - 0.45 and w0 < float(d["to"]) + 0.45:
				clash = true
		if not clash and w0 > a0 + 0.35 and w1 < a1 - 0.35:
			out.append({"from": w0, "to": w1, "kind": "window", "sill": sill, "head": head})
	return out


static func _auto_interior_glass(a0: float, a1: float, doors: Array) -> Array:
	var out: Array = []
	var length := a1 - a0
	if length < 2.2:
		return out
	var count := maxi(1, int(length / 4.2))
	var seg_len := length / float(count)
	for i in range(count):
		var seg_start := a0 + float(i) * seg_len
		var w0 := seg_start + 0.45
		var w1 := seg_start + seg_len - 0.45
		if w1 - w0 < 0.9:
			continue
		var clipped_spans := [[w0, w1]]
		for d in doors:
			var df := float(d["from"]) - 0.30
			var dt := float(d["to"]) + 0.30
			var next_spans: Array = []
			for sp in clipped_spans:
				var s0 := float(sp[0])
				var s1 := float(sp[1])
				if dt <= s0 or df >= s1:
					next_spans.append(sp)
				else:
					if df - s0 >= 0.85:
						next_spans.append([s0, df])
					if s1 - dt >= 0.85:
						next_spans.append([dt, s1])
			clipped_spans = next_spans
		for sp in clipped_spans:
			out.append({
				"from": float(sp[0]),
				"to": float(sp[1]),
				"kind": "glass",
				"sill": 0.85,
				"head": 2.65,
			})
	return out
