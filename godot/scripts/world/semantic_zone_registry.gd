class_name SemanticZoneRegistry
extends RefCounted

## Semantic Zoning & Auto-Discovery Registry for AI MANSION (Godot 4.7.2).
## Unifies MansionPlan, MansionPlan.PAVILIONS, Infinity Pool north deck,
## OfficeHQPlan, BuilderWorld custom/auto-detected rooms, backend roomOverrides,
## and live scene objects ("office_workstations", "mansion_seats", "mansion_pois",
## "interactables", and Builder placed desks/chairs) into a single queryable model.

const CORPORATE_ZONE_TYPES: Array[String] = [
	"ceo_office",
	"manager_office",
	"open_office",
	"focus_booth",
	"qa_review",
	"meeting_room",
	"reception",
	"server_room",
	"coffee_lounge",
]

const LEISURE_ZONE_TYPES: Array[String] = [
	"pool_resort",
	"gym",
	"spa",
	"cinema",
	"library",
	"living_lounge",
	"garden_patio",
	"dining_gourmet",
	"bedroom",
	"corridor",
]

const ZONE_CATALOG: Array[Dictionary] = [
	{"zone_type": "ceo_office", "label": "Sala do CEO / Chefe", "corporate": true},
	{"zone_type": "manager_office", "label": "Sala de Gestão", "corporate": true},
	{"zone_type": "open_office", "label": "Escritório Open Space", "corporate": true},
	{"zone_type": "focus_booth", "label": "Cabine de Foco", "corporate": true},
	{"zone_type": "qa_review", "label": "Sala de QA / Revisão", "corporate": true},
	{"zone_type": "meeting_room", "label": "Sala de Reuniões / War Room", "corporate": true},
	{"zone_type": "reception", "label": "Recepção & Lobby", "corporate": true},
	{"zone_type": "server_room", "label": "Servidores & Infra", "corporate": true},
	{"zone_type": "coffee_lounge", "label": "Coffee Lounge & Copa", "corporate": true},
	{"zone_type": "pool_resort", "label": "Piscina & Resort", "corporate": false},
	{"zone_type": "gym", "label": "Academia & Wellness", "corporate": false},
	{"zone_type": "spa", "label": "Spa & Sauna", "corporate": false},
	{"zone_type": "cinema", "label": "Cinema Privativo", "corporate": false},
	{"zone_type": "library", "label": "Biblioteca & Leitura", "corporate": false},
	{"zone_type": "living_lounge", "label": "Sala de Estar & Lounge", "corporate": false},
	{"zone_type": "garden_patio", "label": "Jardim & Pátio", "corporate": false},
	{"zone_type": "dining_gourmet", "label": "Jantar & Gourmet", "corporate": false},
	{"zone_type": "bedroom", "label": "Quarto & Suíte", "corporate": false},
	{"zone_type": "corridor", "label": "Corredor & Hall", "corporate": false},
]

const POOL_DECK_RECT := Rect2(-18.0, -23.5, 36.0, 11.5)
const ALAMEDA_AREA := Rect2(30.0, -18.0, 16.0, 48.0)

var _zones: Array[Dictionary] = []
var _zones_by_id: Dictionary = {}
var _zone_rects: Dictionary = {} # room_id -> Array[Rect2]
var _workstations: Array[Dictionary] = []
var _seats: Array[Dictionary] = []
var _pois: Array[Dictionary] = []


static func is_valid_zone_type(zone_type: String) -> bool:
	return CORPORATE_ZONE_TYPES.has(zone_type) or LEISURE_ZONE_TYPES.has(zone_type)


static func is_corporate_zone(zone_type: String) -> bool:
	return CORPORATE_ZONE_TYPES.has(zone_type)


static func is_leisure_zone(zone_type: String) -> bool:
	return LEISURE_ZONE_TYPES.has(zone_type)


static func get_zone_label(zone_type: String) -> String:
	for entry in ZONE_CATALOG:
		if str(entry.get("zone_type", "")) == zone_type:
			return str(entry.get("label", zone_type))
	return zone_type


static func _fold_accents(raw: String) -> String:
	var s := raw.strip_edges().to_lower()
	var pairs := [
		["á", "a"], ["à", "a"], ["â", "a"], ["ã", "a"], ["ä", "a"],
		["é", "e"], ["è", "e"], ["ê", "e"], ["ë", "e"],
		["í", "i"], ["ì", "i"], ["î", "i"], ["ï", "i"],
		["ó", "o"], ["ò", "o"], ["ô", "o"], ["õ", "o"], ["ö", "o"],
		["ú", "u"], ["ù", "u"], ["û", "u"], ["ü", "u"],
		["ç", "c"], ["ñ", "n"],
	]
	for p in pairs:
		s = s.replace(p[0], p[1])
	return s


static func classify_zone_name(name_text: String, fallback_category: String = "") -> String:
	var text := _fold_accents(name_text)
	var cat := _fold_accents(fallback_category)

	# Specific corporate matches
	if _has_any(text, ["war room", "reuniao", "reunioes", "briefing", "meeting", "conference"]):
		return "meeting_room"
	if _has_any(text, ["ceo", "chefe", "presiden", "diretoria"]):
		return "ceo_office"
	if _has_any(text, ["gestao", "manager", "gerenc", "coorden"]):
		return "manager_office"
	if _has_any(text, ["qa", "revisao", "revis", "review", "auditoria"]):
		return "qa_review"
	if _has_any(text, ["recep", "lobby", "portaria"]):
		return "reception"
	if _has_any(text, ["servidor", "server", "infra", "datacenter", "maquina"]):
		return "server_room"
	if _has_any(text, ["cafe", "coffee", "copa", "bistro", "despensa", "pantry"]):
		return "coffee_lounge"

	# Library checked before generic "escritorio"/"estudo" so "Biblioteca & Escritorio" -> "library"
	if _has_any(text, ["biblioteca", "library", "leitura", "acervo"]):
		return "library"

	if _has_any(text, ["foco", "focus", "estudo", "cabine"]):
		return "focus_booth"
	if _has_any(text, ["open space", "escritorio", "trabalho", "workstation", "office", "estudio"]):
		return "open_office"

	# Leisure / resort / residential
	if _has_any(text, ["piscina", "pool", "deck", "gazebo", "pergola", "lareira", "fire_pit"]):
		return "pool_resort"
	if _has_any(text, ["academia", "gym", "wellness", "fitness", "treino"]):
		return "gym"
	if _has_any(text, ["spa", "sauna", "jacuzzi", "hidro"]):
		return "spa"
	if _has_any(text, ["cinema", "teatro", "theater", "projecao"]):
		return "cinema"
	if _has_any(text, ["jantar", "dining", "cozinha", "kitchen", "adega", "cellar", "degustacao"]):
		return "dining_gourmet"
	if _has_any(text, ["quarto", "suite", "closet", "dorm", "bedroom"]):
		return "bedroom"
	if _has_any(text, ["estar", "salon", "living", "lounge", "salao"]):
		return "living_lounge"
	if _has_any(text, ["jardim", "conservat", "patio", "garden", "lawn", "quintal", "alameda"]):
		return "garden_patio"
	if _has_any(text, ["corredor", "hall", "escada", "stair", "acesso", "galeria", "lavabo", "banho", "rouparia"]):
		return "corridor"

	# Category fallback
	match cat:
		"executive":
			return "ceo_office"
		"office":
			return "open_office"
		"meeting":
			return "meeting_room"
		"study":
			return "focus_booth"
		"service":
			return "server_room"
		"dining", "kitchen":
			return "dining_gourmet"
		"bedroom":
			return "bedroom"
		"lounge":
			return "living_lounge"
		"outdoor", "sunroom":
			return "garden_patio"
		"corridor", "hall", "bath":
			return "corridor"
		"storage":
			return "living_lounge"

	return "living_lounge"


static func _has_any(haystack: String, needles: Array[String]) -> bool:
	for needle in needles:
		if haystack.contains(needle):
			return true
	return false


static func extract_channel_hint(room_name: String) -> String:
	var folded := _fold_accents(room_name)
	var re := RegEx.new()
	re.compile("\\b(canal|channel)\\s*[:\\-_#]?\\s*([a-z0-9]+(?:[\\-_][a-z0-9]+)?)")
	var m := re.search(folded)
	if m == null:
		return ""
	var prefix := m.get_string(1)
	var token := m.get_string(2)
	if token.is_empty():
		return ""
	return "%s_%s" % [prefix, token]


static func _normalize_channel_id(channel_id: String) -> String:
	var s := _fold_accents(channel_id)
	s = s.replace(" ", "_").replace("-", "_")
	while s.contains("__"):
		s = s.replace("__", "_")
	return s


static func _channel_matches(zone_channel: String, query_channel: String) -> bool:
	if query_channel.strip_edges().is_empty():
		return true
	var a := _normalize_channel_id(zone_channel)
	var b := _normalize_channel_id(query_channel)
	if a.is_empty():
		return false
	if a == b:
		return true
	# Handle "canal_x" vs "channel_x" equivalence cleanly
	var a_trimmed := a.trim_prefix("canal_").trim_prefix("channel_")
	var b_trimmed := b.trim_prefix("canal_").trim_prefix("channel_")
	if (a.begins_with("canal_") or a.begins_with("channel_")) and (b.begins_with("canal_") or b.begins_with("channel_")):
		return a_trimmed == b_trimmed
	return false


static func detect_building_id(rect_xz: Rect2, source: String, floor_idx: int = 0) -> String:
	if source == "office_hq":
		return "office_hq"
	var center := rect_xz.get_center()
	if MansionPlan.ESTATE_BOUNDS.has_point(center):
		return "mansion"
	if OfficeHQPlan.FOOTPRINT.has_point(center) or OfficeHQPlan.LOT_BOUNDS.has_point(center) or ALAMEDA_AREA.has_point(center):
		return "office_hq"
	if source == "estate":
		return "mansion"
	return "custom_p%d" % floor_idx


func rebuild_from_world(estate_root: Node3D, builder_world: Node3D, overrides: Array = []) -> void:
	_zones.clear()
	_zones_by_id.clear()
	_zone_rects.clear()
	_workstations.clear()
	_seats.clear()
	_pois.clear()

	# 1. MansionPlan rooms (-1, 0, 1)
	for raw_r in MansionPlan.ROOMS:
		var r := raw_r as Array
		var rid := str(r[0])
		var rname := str(r[1])
		var storey := int(r[2])
		var cat := str(r[3])
		var rects: Array[Rect2] = []
		for rr in r[4]:
			rects.append(rr as Rect2)
		var bounds := MansionPlan.room_bounds(r)
		var c2 := MansionPlan.room_center(r)
		var elev := WorldLevels.storey_elevation(storey)
		_add_zone_entry(
			rid, rname, storey, cat, "estate", bounds, rects,
			Vector3(c2.x, elev, c2.y), "", "", true
		)

	# 2. Infinity Pool north deck + MansionPlan.PAVILIONS + outer garden
	_add_zone_entry(
		"pool_deck_north",
		"Piscina Borda Infinita & Deck Norte",
		0,
		"outdoor",
		"estate",
		POOL_DECK_RECT,
		[POOL_DECK_RECT],
		Vector3(0.0, 0.16, -18.0),
		"pool_resort",
		"",
		true
	)

	for raw_pv in MansionPlan.PAVILIONS:
		var pv := raw_pv as Array
		var pid := str(pv[0])
		var pname := str(pv[1])
		var pcat := str(pv[2])
		var prect := pv[3] as Rect2
		var pc := prect.get_center()
		_add_zone_entry(
			pid, pname, 0, pcat, "estate", prect, [prect],
			Vector3(pc.x, 0.05, pc.y), "", "", true
		)

	var est := MansionPlan.ESTATE_BOUNDS
	_add_zone_entry(
		"garden",
		"Jardim & Pátio Externo",
		0,
		"outdoor",
		"estate",
		est,
		[est],
		Vector3(0.0, 0.0, 18.4),
		"garden_patio",
		"",
		true
	)

	# 3. OfficeHQPlan rooms (storey 0, Y = 0.5)
	for raw_or in OfficeHQPlan.ROOMS:
		var oroom := raw_or as Array
		var oid := str(oroom[0])
		var oname := str(oroom[1])
		var ostorey := int(oroom[2])
		var ocat := str(oroom[3])
		var orects: Array[Rect2] = []
		for rr in oroom[4]:
			orects.append(rr as Rect2)
		var obounds := OfficeHQPlan.room_bounds(oroom)
		var oc2 := OfficeHQPlan.room_center(oroom)
		_add_zone_entry(
			oid, oname, ostorey, ocat, "estate", obounds, orects,
			Vector3(oc2.x, WorldLevels.storey_elevation(ostorey), oc2.y), "", "", true
		)

	# 4. BuilderWorld custom & auto-detected rooms
	if builder_world != null and builder_world.has_method("get_custom_and_detected_rooms"):
		var b_rooms: Array = builder_world.call("get_custom_and_detected_rooms")
		for raw_br in b_rooms:
			if not (raw_br is Dictionary):
				continue
			var br := raw_br as Dictionary
			var bid := str(br.get("id", ""))
			if bid.is_empty():
				continue
			var bname := str(br.get("name", bid))
			var bfloor := int(br.get("floor", 0))
			var bcat := str(br.get("category", "custom"))
			var bbounds: Dictionary = br.get("bounds", {})
			var min_x := float(bbounds.get("min_x", 0.0))
			var max_x := float(bbounds.get("max_x", 2.0))
			var min_z := float(bbounds.get("min_z", 0.0))
			var max_z := float(bbounds.get("max_z", 2.0))
			var rect := Rect2(min_x, min_z, max_x - min_x, max_z - min_z)
			var c_dict: Dictionary = bbounds.get("center", {})
			var center_v := Vector3(
				float(c_dict.get("x", (min_x + max_x) * 0.5)),
				float(c_dict.get("y", WorldLevels.storey_elevation(bfloor))),
				float(c_dict.get("z", (min_z + max_z) * 0.5))
			)
			var explicit_zt := str(br.get("zone_type", ""))
			var explicit_ch := str(br.get("owner_channel_id", ""))
			_add_zone_entry(
				bid, bname, bfloor, bcat, str(br.get("source", "builder")),
				rect, [rect], center_v, explicit_zt, explicit_ch,
				bool(br.get("accessible", true))
			)

	# 5. Apply overrides from backend officeSpace.roomOverrides
	for raw_ov in overrides:
		if not (raw_ov is Dictionary):
			continue
		var ov := raw_ov as Dictionary
		var rid := str(ov.get("roomId", ov.get("room_id", "")))
		if rid.is_empty() or not _zones_by_id.has(rid):
			continue
		var z := _zones_by_id[rid] as Dictionary
		var custom_label := str(ov.get("customLabel", ov.get("custom_label", ""))).strip_edges()
		if not custom_label.is_empty():
			z["name"] = custom_label
		var ov_zt := str(ov.get("zoneType", ov.get("zone_type", ""))).strip_edges()
		if is_valid_zone_type(ov_zt):
			z["zone_type"] = ov_zt
			z["corporate"] = is_corporate_zone(ov_zt)
		elif not custom_label.is_empty():
			var recl := classify_zone_name(custom_label, str(z.get("category", "")))
			z["zone_type"] = recl
			z["corporate"] = is_corporate_zone(recl)
		if ov.has("ownerChannelId") or ov.has("owner_channel_id"):
			var ch_val := str(ov.get("ownerChannelId", ov.get("owner_channel_id", ""))).strip_edges()
			z["owner_channel_id"] = ch_val

	# 6. Scan scene groups & BuilderWorld objects into zones
	_scan_scene_objects(estate_root, builder_world)


func _add_zone_entry(
	id: String,
	rname: String,
	floor_idx: int,
	category: String,
	source: String,
	bounds_rect: Rect2,
	rects: Array[Rect2],
	center: Vector3,
	explicit_zone_type: String = "",
	explicit_channel: String = "",
	accessible: bool = true
) -> void:
	var zt := explicit_zone_type if is_valid_zone_type(explicit_zone_type) else classify_zone_name(rname, category)
	var ch := explicit_channel if not explicit_channel.is_empty() else extract_channel_hint(rname)
	var bld_id := detect_building_id(bounds_rect, source, floor_idx)
	var entry: Dictionary = {
		"id": id,
		"name": rname,
		"floor": floor_idx,
		"category": category,
		"source": source,
		"accessible": accessible,
		"building_id": bld_id,
		"zone_type": zt,
		"corporate": is_corporate_zone(zt),
		"owner_channel_id": ch,
		"workstation_ids": [] as Array[String],
		"seat_ids": [] as Array[String],
		"poi_ids": [] as Array[String],
		"bounds": {
			"min_x": bounds_rect.position.x,
			"max_x": bounds_rect.end.x,
			"min_z": bounds_rect.position.y,
			"max_z": bounds_rect.end.y,
			"width_m": bounds_rect.size.x,
			"depth_m": bounds_rect.size.y,
			"center": {"x": center.x, "y": center.y, "z": center.z},
		},
	}
	if _zones_by_id.has(id):
		var old_idx := _zones.find(_zones_by_id[id])
		if old_idx >= 0:
			_zones[old_idx] = entry
	else:
		_zones.append(entry)
	_zones_by_id[id] = entry
	_zone_rects[id] = rects


func _zone_area(id: String) -> float:
	var rects: Array = _zone_rects.get(id, [])
	var total := 0.0
	for rr in rects:
		total += (rr as Rect2).get_area()
	return total


func _find_zone_for_point(pos: Vector3, floor_hint: int = -999) -> Dictionary:
	var storey := floor_hint
	if storey == -999:
		if WorldLevels.is_inside_building(pos) or OfficeHQPlan.is_inside_office(pos):
			storey = clampi(WorldLevels.storey_for_height(pos.y), -1, 1)
		else:
			storey = 0
	var p2 := Vector2(pos.x, pos.z)

	var best_zone: Dictionary = {}
	var best_area := INF
	var best_is_builder := false

	for z in _zones:
		if int(z.get("floor", 0)) != storey:
			continue
		var zid := str(z.get("id", ""))
		var rects: Array = _zone_rects.get(zid, [])
		var inside := false
		for rr in rects:
			if (rr as Rect2).grow(0.05).has_point(p2):
				inside = true
				break
		if not inside:
			continue
		var is_builder := str(z.get("source", "")) == "builder"
		var area := _zone_area(zid)
		# Prefer builder custom room on tie or smaller specific enclosure over broad garden
		if best_zone.is_empty() or (is_builder and not best_is_builder and area <= best_area * 1.1) or (area < best_area):
			best_zone = z
			best_area = area
			best_is_builder = is_builder

	if best_zone.is_empty() and storey != 0:
		return _find_zone_for_point(pos, 0)
	return best_zone


func _infer_floor_from_pos(pos: Vector3) -> int:
	if pos.y <= -1.2:
		return -1
	if pos.y >= 3.2:
		return 1
	return 0


func _tier_for_zone_type(zone_type: String) -> String:
	match zone_type:
		"ceo_office":
			return "chief"
		"manager_office":
			return "manager"
		"qa_review":
			return "reviewer"
		"focus_booth":
			return "focus"
		"reception":
			return "reception"
		_:
			return "open_space"


func _collect_group_nodes(group_name: String, estate_root: Node3D, builder_world: Node3D) -> Array[Node3D]:
	var out: Array[Node3D] = []
	var seen: Dictionary = {}
	var tree: SceneTree = null
	if estate_root != null and estate_root.is_inside_tree():
		tree = estate_root.get_tree()
	elif builder_world != null and builder_world.is_inside_tree():
		tree = builder_world.get_tree()

	if tree != null:
		for raw in tree.get_nodes_in_group(group_name):
			if raw is Node3D and is_instance_valid(raw):
				var n := raw as Node3D
				if not seen.has(n):
					seen[n] = true
					out.append(n)
		return out

	for root_n in [estate_root, builder_world]:
		if root_n == null:
			continue
		var stack: Array[Node] = [root_n]
		while not stack.is_empty():
			var cur: Node = stack.pop_back() as Node
			if cur is Node3D and cur.is_in_group(group_name) and not seen.has(cur):
				seen[cur] = true
				out.append(cur as Node3D)
			for ch in cur.get_children():
				stack.append(ch)
	return out


func _scan_scene_objects(estate_root: Node3D, builder_world: Node3D) -> void:
	var seen_ws: Dictionary = {}
	var seen_seats: Dictionary = {}
	var seen_pois: Dictionary = {}
	var covered_ws_anchors: Dictionary = {}

	# A. Office / scene workstations group
	for n in _collect_group_nodes("office_workstations", estate_root, builder_world):
		var info_v: Variant = n.get_meta("workstation_info", {})
		if not (info_v is Dictionary):
			continue
		var info := info_v as Dictionary
		var ws_id := str(info.get("id", n.name))
		if ws_id.is_empty() or seen_ws.has(ws_id):
			continue
		var pos := n.global_position
		var floor_idx := _infer_floor_from_pos(pos)
		var zone := _zones_by_id.get(str(info.get("room_id", "")), {}) as Dictionary
		if zone.is_empty():
			zone = _find_zone_for_point(pos, floor_idx)
		var room_id := str(zone.get("id", info.get("room_id", "")))
		var zt := str(zone.get("zone_type", "open_office"))
		var ch := str(zone.get("owner_channel_id", ""))
		var bld := str(zone.get("building_id", detect_building_id(Rect2(pos.x - 0.5, pos.z - 0.5, 1.0, 1.0), "office_hq", floor_idx)))
		var tier := str(info.get("tier", _tier_for_zone_type(zt)))
		var anchor_id := "Anchor_%s" % ws_id
		covered_ws_anchors[anchor_id] = true
		seen_ws[ws_id] = true

		n.set_meta("zone_type", zt)
		n.set_meta("owner_channel_id", ch)
		n.set_meta("building_id", bld)

		_workstations.append({
			"id": ws_id,
			"anchor_id": anchor_id,
			"object_id": anchor_id,
			"label": ws_id,
			"tier": tier,
			"room_id": room_id,
			"floor": floor_idx,
			"building_id": bld,
			"zone_type": zt,
			"owner_channel_id": ch,
			"source": str(zone.get("source", "estate")),
			"position": {"x": pos.x, "y": pos.y, "z": pos.z},
			"available": true,
		})
		if not zone.is_empty():
			(zone["workstation_ids"] as Array).append(ws_id)

	# B. Mansion & Office & Builder seats ("mansion_seats")
	for n in _collect_group_nodes("mansion_seats", estate_root, builder_world):
		var info_v: Variant = n.get_meta("seat_info", {})
		if not (info_v is Dictionary):
			continue
		var info := info_v as Dictionary
		var seat_id := str(info.get("id", n.name))
		if seat_id.is_empty() or seen_seats.has(seat_id):
			continue
		seen_seats[seat_id] = true
		var pos := n.global_position
		var floor_idx := _infer_floor_from_pos(pos)
		var zone := _find_zone_for_point(pos, floor_idx)
		var room_id := str(zone.get("id", ""))
		var zt := str(zone.get("zone_type", "living_lounge"))
		var ch := str(zone.get("owner_channel_id", ""))
		var bld := str(zone.get("building_id", "mansion"))

		n.set_meta("zone_type", zt)
		n.set_meta("owner_channel_id", ch)
		n.set_meta("building_id", bld)
		n.set_meta("room_id", room_id)

		var local_seat: Vector3 = info.get("local_seat_offset", Vector3(0.0, 0.16, 0.0))
		var local_front: Vector3 = info.get("local_front", Vector3(0.0, 0.0, 1.0))
		var kind := str(info.get("kind", "chair"))
		var default_app := (-local_front * 0.85) if kind == "chair" else (local_front * 0.85)
		var local_app: Vector3 = info.get("local_approach_offset", default_app)
		var seat_world := n.global_transform * local_seat
		var app_world := n.global_transform * local_app
		var front_world := n.global_transform.basis * local_front
		front_world.y = 0.0
		front_world = front_world.normalized() if front_world.length_squared() > 0.0001 else Vector3(0.0, 0.0, 1.0)

		_seats.append({
			"id": seat_id,
			"spot_id": "seat:%s" % seat_id,
			"kind": kind,
			"room_id": room_id,
			"floor": floor_idx,
			"building_id": bld,
			"zone_type": zt,
			"owner_channel_id": ch,
			"is_workstation_seat": n.is_in_group("office_workstations"),
			"node": n,
			"target_pos": app_world,
			"approach_world": app_world,
			"seat_world": seat_world,
			"front_world": front_world,
		})
		if not zone.is_empty():
			(zone["seat_ids"] as Array).append(seat_id)

	# C. Explicit POIs ("mansion_pois")
	for n in _collect_group_nodes("mansion_pois", estate_root, builder_world):
		var meta_v: Variant = n.get_meta("poi_info", {})
		var meta: Dictionary = meta_v if meta_v is Dictionary else {}
		var poi_id := str(meta.get("id", n.name))
		if poi_id.is_empty() or seen_pois.has(poi_id):
			continue
		seen_pois[poi_id] = true
		var pos := n.global_position
		var floor_idx := _infer_floor_from_pos(pos)
		var zone := _find_zone_for_point(pos, floor_idx)
		var room_id := str(zone.get("id", ""))
		var zt := str(zone.get("zone_type", "living_lounge"))
		var ch := str(zone.get("owner_channel_id", ""))
		var bld := str(zone.get("building_id", "mansion"))
		var local_off: Vector3 = meta.get("local_approach_offset", Vector3(0.0, 0.0, 0.9))
		var target := n.global_transform * local_off
		var face := (n.global_position - target)
		face.y = 0.0
		face = face.normalized() if face.length_squared() > 0.0001 else Vector3(0.0, 0.0, -1.0)
		n.set_meta("zone_type", zt)
		n.set_meta("owner_channel_id", ch)
		n.set_meta("building_id", bld)

		_pois.append({
			"id": poi_id,
			"spot_id": "poi:%s" % poi_id,
			"room_id": room_id,
			"floor": floor_idx,
			"building_id": bld,
			"zone_type": zt,
			"owner_channel_id": ch,
			"node": n,
			"target_pos": target,
			"face_dir": face,
			"anim": str(meta.get("anim", "idle")),
		})
		if not zone.is_empty():
			(zone["poi_ids"] as Array).append(poi_id)

	# D. Interactables (Anchor_TechDesk, info/storage POIs, coffee anchors)
	for n in _collect_group_nodes("interactables", estate_root, builder_world):
		if not (n is WorldInteractable):
			continue
		var wi := n as WorldInteractable
		var pos := wi.global_position
		var floor_idx := _infer_floor_from_pos(pos)
		var zone := _find_zone_for_point(pos, floor_idx)
		var room_id := str(zone.get("id", ""))
		var zt := str(zone.get("zone_type", "living_lounge"))
		var ch := str(zone.get("owner_channel_id", ""))
		var bld := str(zone.get("building_id", "mansion"))

		if wi.interact_kind == "anchor":
			var anim := str(wi.anchor_animation).to_lower()
			var is_ws_anchor := (anim.contains("working") or wi.name.contains("TechDesk") or wi.has_meta("workstation_id")) and not wi.name.contains("Coffee")
			if is_ws_anchor:
				if covered_ws_anchors.has(wi.name):
					continue
				var ws_id := str(wi.get_meta("workstation_id", wi.name))
				if seen_ws.has(ws_id):
					continue
				seen_ws[ws_id] = true
				var tier := str(wi.get_meta("workstation_tier", "mansion" if wi.name == "Anchor_TechDesk" else _tier_for_zone_type(zt)))
				wi.set_meta("zone_type", zt)
				wi.set_meta("owner_channel_id", ch)
				wi.set_meta("building_id", bld)
				_workstations.append({
					"id": ws_id,
					"anchor_id": wi.name,
					"object_id": wi.name,
					"label": str(wi.title),
					"tier": tier,
					"room_id": room_id,
					"floor": floor_idx,
					"building_id": bld,
					"zone_type": zt,
					"owner_channel_id": ch,
					"source": str(zone.get("source", "estate")),
					"position": {"x": pos.x, "y": pos.y, "z": pos.z},
					"assigned_character_id": "hermes" if wi.name == "Anchor_TechDesk" else null,
					"available": true,
				})
				if not zone.is_empty():
					(zone["workstation_ids"] as Array).append(ws_id)
			elif wi.name.contains("Coffee"):
				var c_poi_id := wi.name
				if not seen_pois.has(c_poi_id):
					seen_pois[c_poi_id] = true
					var off := Vector3(-0.85, 0.0, 0.0) if wi.name.contains("Office") else Vector3(0.0, 0.0, -0.95)
					_pois.append({
						"id": c_poi_id,
						"spot_id": "poi:%s" % c_poi_id,
						"room_id": room_id,
						"floor": floor_idx,
						"building_id": bld,
						"zone_type": zt,
						"owner_channel_id": ch,
						"node": wi,
						"target_pos": pos + off,
						"face_dir": (-off).normalized(),
						"anim": "drinking",
					})
					if not zone.is_empty():
						(zone["poi_ids"] as Array).append(c_poi_id)
		elif wi.interact_kind in ["info", "storage"]:
			var poi_id := wi.name
			if seen_pois.has(poi_id):
				continue
			seen_pois[poi_id] = true
			var center_d: Dictionary = (zone.get("bounds", {}) as Dictionary).get("center", {})
			var offset := Vector3(0.0, 0.0, 0.95)
			if not center_d.is_empty():
				var to_center := Vector3(float(center_d.get("x", pos.x)) - pos.x, 0.0, float(center_d.get("z", pos.z)) - pos.z)
				if to_center.length_squared() > 0.05:
					offset = to_center.normalized() * 0.95
			var target := pos + offset
			var anim_kind := "reading" if (zt == "library" or poi_id.to_lower().contains("book")) else ("drinking" if zt == "coffee_lounge" else "idle")
			_pois.append({
				"id": poi_id,
				"spot_id": "poi:%s" % poi_id,
				"room_id": room_id,
				"floor": floor_idx,
				"building_id": bld,
				"zone_type": zt,
				"owner_channel_id": ch,
				"node": wi,
				"target_pos": target,
				"face_dir": (-offset).normalized(),
				"anim": anim_kind,
			})
			if not zone.is_empty():
				(zone["poi_ids"] as Array).append(poi_id)

	# E. BuilderWorld placed objects (auto-discover placed desks + chairs + workstations + seats)
	_scan_builder_objects(builder_world, seen_ws, seen_seats, seen_pois)


func _scan_builder_objects(
	builder_world: Node3D,
	seen_ws: Dictionary,
	seen_seats: Dictionary,
	seen_pois: Dictionary
) -> void:
	if builder_world == null or not builder_world.has_method("get_all_objects"):
		return
	var objs: Array = builder_world.call("get_all_objects")
	if objs.is_empty():
		return

	var desks: Array[Dictionary] = []
	var computers: Array[Dictionary] = []
	var chairs: Array[Dictionary] = []

	for raw_o in objs:
		if not (raw_o is Dictionary):
			continue
		var od := raw_o as Dictionary
		var oid := str(od.get("id", ""))
		var aid := str(od.get("asset_id", "")).to_lower()
		var meta: Dictionary = od.get("meta", {}) if od.get("meta", {}) is Dictionary else {}
		var cat := str(meta.get("category", "")).to_lower()
		var pa: Array = od.get("position", [0.0, 0.0, 0.0])
		var pos := Vector3(float(pa[0]), float(pa[1]), float(pa[2]))
		var floor_idx := int(od.get("floor", _infer_floor_from_pos(pos)))
		var info_rec := {"od": od, "id": oid, "aid": aid, "cat": cat, "pos": pos, "floor": floor_idx, "meta": meta}

		if aid.contains("desk") or aid == "tech_desk":
			desks.append(info_rec)
		elif aid.contains("computer") or aid.contains("workstation"):
			computers.append(info_rec)
		elif cat == "assentos" or aid.contains("chair") or aid.contains("armchair") or aid.contains("sofa") or aid.contains("bench"):
			chairs.append(info_rec)
		elif aid.contains("coffee") or aid.contains("bookshelf"):
			var zone := _find_zone_for_point(pos, floor_idx)
			var room_id := str(zone.get("id", ""))
			if not seen_pois.has(oid):
				seen_pois[oid] = true
				var zt := str(zone.get("zone_type", "living_lounge"))
				var ch := str(zone.get("owner_channel_id", ""))
				var bld := str(zone.get("building_id", detect_building_id(Rect2(pos.x - 0.5, pos.z - 0.5, 1.0, 1.0), "builder", floor_idx)))
				var anim := "drinking" if aid.contains("coffee") else "reading"
				_pois.append({
					"id": oid,
					"spot_id": "poi:%s" % oid,
					"room_id": room_id,
					"floor": floor_idx,
					"building_id": bld,
					"zone_type": zt,
					"owner_channel_id": ch,
					"target_pos": pos + Vector3(0.0, 0.0, 0.85),
					"face_dir": Vector3(0.0, 0.0, -1.0),
					"anim": anim,
				})
				if not zone.is_empty():
					(zone["poi_ids"] as Array).append(oid)

	# Register any Builder chair not already captured by "mansion_seats" group
	for ch_rec in chairs:
		var cid := str(ch_rec["id"])
		var pos := ch_rec["pos"] as Vector3
		var floor_idx := int(ch_rec["floor"])
		var zone := _find_zone_for_point(pos, floor_idx)
		if not seen_seats.has(cid):
			seen_seats[cid] = true
			var zt := str(zone.get("zone_type", "living_lounge"))
			var ch := str(zone.get("owner_channel_id", ""))
			var bld := str(zone.get("building_id", detect_building_id(Rect2(pos.x - 0.5, pos.z - 0.5, 1.0, 1.0), "builder", floor_idx)))
			var aid := str(ch_rec["aid"])
			var kind := "sofa" if aid.contains("sofa") else ("armchair" if aid.contains("armchair") else "chair")
			_seats.append({
				"id": cid,
				"spot_id": "seat:%s" % cid,
				"kind": kind,
				"room_id": str(zone.get("id", "")),
				"floor": floor_idx,
				"building_id": bld,
				"zone_type": zt,
				"owner_channel_id": ch,
				"is_workstation_seat": false,
				"target_pos": pos + Vector3(0.0, 0.0, 0.85),
				"approach_world": pos + Vector3(0.0, 0.0, 0.85),
				"seat_world": pos + Vector3(0.0, 0.16, 0.0),
				"front_world": Vector3(0.0, 0.0, 1.0),
			})
			if not zone.is_empty():
				(zone["seat_ids"] as Array).append(cid)

	# Pair desks with nearby chairs/computers -> workstations
	var paired_computers: Dictionary = {}
	for d_rec in desks:
		var did := str(d_rec["id"])
		if seen_ws.has(did):
			continue
		var dpos := d_rec["pos"] as Vector3
		var dfloor := int(d_rec["floor"])
		var zone := _find_zone_for_point(dpos, dfloor)
		var zt := str(zone.get("zone_type", "open_office"))
		var ch := str(zone.get("owner_channel_id", ""))
		var bld := str(zone.get("building_id", detect_building_id(Rect2(dpos.x - 0.5, dpos.z - 0.5, 1.0, 1.0), "builder", dfloor)))

		var nearest_chair: Dictionary = {}
		var best_dist := 2.25
		for ch_rec in chairs:
			if int(ch_rec["floor"]) != dfloor:
				continue
			var cpos := ch_rec["pos"] as Vector3
			var dist := Vector2(cpos.x - dpos.x, cpos.z - dpos.z).length()
			if dist <= best_dist:
				best_dist = dist
				nearest_chair = ch_rec

		var has_pc := false
		for pc_rec in computers:
			if int(pc_rec["floor"]) != dfloor:
				continue
			var ppos := pc_rec["pos"] as Vector3
			if Vector2(ppos.x - dpos.x, ppos.z - dpos.z).length() <= 1.5:
				has_pc = true
				paired_computers[str(pc_rec["id"])] = true

		# A desk with a nearby chair, a nearby computer, or placed inside a corporate zone is a workstation
		if nearest_chair.is_empty() and not has_pc and not is_corporate_zone(zt):
			continue

		seen_ws[did] = true
		var ws_pos := (nearest_chair["pos"] as Vector3) if not nearest_chair.is_empty() else dpos
		var label := str((d_rec["meta"] as Dictionary).get("name", did))
		_workstations.append({
			"id": did,
			"object_id": did,
			"label": label,
			"tier": _tier_for_zone_type(zt),
			"room_id": str(zone.get("id", "")),
			"floor": dfloor,
			"building_id": bld,
			"zone_type": zt,
			"owner_channel_id": ch,
			"seat_id": str(nearest_chair.get("id", "")),
			"source": "builder",
			"position": {"x": ws_pos.x, "y": ws_pos.y, "z": ws_pos.z},
			"available": true,
		})
		if not zone.is_empty():
			(zone["workstation_ids"] as Array).append(did)

	# Standalone computer_workstation objects without a desk
	for pc_rec in computers:
		var pid := str(pc_rec["id"])
		if paired_computers.has(pid) or seen_ws.has(pid):
			continue
		var ppos := pc_rec["pos"] as Vector3
		var pfloor := int(pc_rec["floor"])
		var zone := _find_zone_for_point(ppos, pfloor)
		var zt := str(zone.get("zone_type", "open_office"))
		var ch := str(zone.get("owner_channel_id", ""))
		var bld := str(zone.get("building_id", detect_building_id(Rect2(ppos.x - 0.5, ppos.z - 0.5, 1.0, 1.0), "builder", pfloor)))
		seen_ws[pid] = true
		_workstations.append({
			"id": pid,
			"object_id": pid,
			"label": str((pc_rec["meta"] as Dictionary).get("name", pid)),
			"tier": _tier_for_zone_type(zt),
			"room_id": str(zone.get("id", "")),
			"floor": pfloor,
			"building_id": bld,
			"zone_type": zt,
			"owner_channel_id": ch,
			"source": "builder",
			"position": {"x": ppos.x, "y": ppos.y, "z": ppos.z},
			"available": true,
		})
		if not zone.is_empty():
			(zone["workstation_ids"] as Array).append(pid)


# ============================================================================
# Query API
# ============================================================================

func get_zones() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for z in _zones:
		out.append(z.duplicate(true))
	return out


func get_zone(room_id: String) -> Dictionary:
	if _zones_by_id.has(room_id):
		return (_zones_by_id[room_id] as Dictionary).duplicate(true)
	var key := room_id.strip_edges().to_lower()
	for z in _zones:
		if str(z.get("id", "")).to_lower() == key or str(z.get("name", "")).to_lower() == key:
			return z.duplicate(true)
	return {}


func get_zone_for_position(pos: Vector3, floor_hint: int = -999) -> Dictionary:
	var z := _find_zone_for_point(pos, floor_hint)
	return z.duplicate(true) if not z.is_empty() else {}


func get_zones_by_type(zone_type: String, channel_id: String = "", storey: int = -999) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for z in _zones:
		if zone_type != "" and str(z.get("zone_type", "")) != zone_type:
			continue
		if storey != -999 and int(z.get("floor", 0)) != storey:
			continue
		if channel_id != "" and not _channel_matches(str(z.get("owner_channel_id", "")), channel_id):
			continue
		out.append(z.duplicate(true))
	return out


func get_workstations(tier: String = "", channel_id: String = "", floor_filter: int = -999) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for ws in _workstations:
		if tier != "" and str(ws.get("tier", "")) != tier:
			continue
		if floor_filter != -999 and int(ws.get("floor", 0)) != floor_filter:
			continue
		if channel_id != "" and not _channel_matches(str(ws.get("owner_channel_id", "")), channel_id):
			continue
		out.append(ws.duplicate(true))
	return out


func get_leisure_targets(hour: float, office_only: bool = false, channel_id: String = "") -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	var h := fposmod(hour, 24.0)
	var zones_with_targets: Dictionary = {}

	# Seats (non-workstation seats in leisure/social zones, or office lounge/war room seats in office_only)
	for s in _seats:
		if bool(s.get("is_workstation_seat", false)):
			continue
		var zt := str(s.get("zone_type", ""))
		var bld := str(s.get("building_id", ""))
		var zch := str(s.get("owner_channel_id", ""))
		if not _is_leisure_candidate_allowed(zt, bld, zch, office_only, channel_id):
			continue
		var w := _compute_leisure_weight(zt, h, zch, channel_id)
		var item := s.duplicate(true)
		item["kind"] = "seat"
		item["weight"] = w
		out.append(item)
		zones_with_targets[str(s.get("room_id", ""))] = true

	# POIs
	for p in _pois:
		var zt := str(p.get("zone_type", ""))
		var bld := str(p.get("building_id", ""))
		var zch := str(p.get("owner_channel_id", ""))
		if not _is_leisure_candidate_allowed(zt, bld, zch, office_only, channel_id):
			continue
		var w := _compute_leisure_weight(zt, h, zch, channel_id) * 1.05
		var item := p.duplicate(true)
		item["kind"] = "poi"
		item["weight"] = w
		out.append(item)
		zones_with_targets[str(p.get("room_id", ""))] = true

	# Zone stroll targets (ensures gym, custom leisure rooms, pool deck, coffee lounge are always reachable)
	for z in _zones:
		if not bool(z.get("accessible", true)):
			continue
		var zt := str(z.get("zone_type", ""))
		var bld := str(z.get("building_id", ""))
		var zch := str(z.get("owner_channel_id", ""))
		if not _is_leisure_candidate_allowed(zt, bld, zch, office_only, channel_id):
			continue
		if zt == "bedroom" or zt == "corridor":
			continue
		var rid := str(z.get("id", ""))
		var b: Dictionary = z.get("bounds", {})
		var c: Dictionary = b.get("center", {})
		var pos := Vector3(float(c.get("x", 0.0)), float(c.get("y", 0.0)), float(c.get("z", 0.0)))
		var w := _compute_leisure_weight(zt, h, zch, channel_id)
		if zones_with_targets.has(rid):
			w *= 0.45
		out.append({
			"kind": "stroll",
			"id": rid,
			"spot_id": "stroll:%s" % rid,
			"room_id": rid,
			"floor": int(z.get("floor", 0)),
			"building_id": bld,
			"zone_type": zt,
			"owner_channel_id": zch,
			"target_pos": pos,
			"weight": w,
		})

	out.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return float(a.get("weight", 0.0)) > float(b.get("weight", 0.0))
	)
	return out


func _is_leisure_candidate_allowed(
	zone_type: String,
	building_id: String,
	zone_channel: String,
	office_only: bool,
	query_channel: String
) -> bool:
	if query_channel != "" and zone_channel != "" and not _channel_matches(zone_channel, query_channel):
		return false
	if office_only:
		if building_id != "office_hq":
			return false
		return zone_type in ["coffee_lounge", "living_lounge", "reception", "meeting_room"]
	# Free leisure: non-corporate zones + coffee_lounge
	if is_corporate_zone(zone_type) and zone_type != "coffee_lounge":
		return false
	return true


func _compute_leisure_weight(zone_type: String, hour: float, zone_channel: String, query_channel: String) -> float:
	var base := 1.0
	match zone_type:
		"pool_resort", "spa", "gym", "cinema", "coffee_lounge":
			base = 1.45
		"library", "living_lounge", "garden_patio", "dining_gourmet":
			base = 1.15
		"reception", "meeting_room":
			base = 0.75
		"corridor", "bedroom":
			base = 0.30

	# Gentle WorldClock time-of-day modulation
	if hour >= 6.0 and hour < 11.5:
		if zone_type in ["coffee_lounge", "gym"]:
			base *= 1.6
		elif zone_type in ["garden_patio", "dining_gourmet"]:
			base *= 1.3
	elif hour >= 11.5 and hour < 17.5:
		if zone_type == "pool_resort":
			base *= 1.65
		elif zone_type in ["garden_patio", "library", "coffee_lounge"]:
			base *= 1.25
	elif hour >= 17.5 and hour < 21.5:
		if zone_type in ["spa", "dining_gourmet", "living_lounge"]:
			base *= 1.55
		elif zone_type == "pool_resort":
			base *= 1.25
	else:
		if zone_type in ["cinema", "living_lounge", "spa", "library"]:
			base *= 1.65
		elif zone_type in ["pool_resort", "garden_patio"]:
			base *= 0.50

	if query_channel != "" and zone_channel != "" and _channel_matches(zone_channel, query_channel):
		base *= 1.5

	return base
