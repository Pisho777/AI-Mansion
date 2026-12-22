class_name OfficeHQPlan
extends RefCounted

## Architectural plan for AI MANSION Sede Corporativa (Escritório HQ — 1º Andar)
## as data (parallel to MansionPlan), located east of the Mansion, on the other bank of the river (WorldMapLayout):
##
##   1 unit = 1 m, +X east, +Z south, 0.5 m structural grid.
##   Footprint: X [88..116] (28.0 m) × Z [-26..0] (26.0 m) = 728.0 m².
##   15 room entries (14 functional corporate zones) tiling the footprint seamlessly.
##   26 dedicated computer workstations + 8-seat War Room + Coffee Lounge.

const FOOTPRINT := Rect2(88.0, -26.0, 28.0, 26.0)
const LOT_BOUNDS := Rect2(84.0, -36.0, 36.0, 48.0)
## Mansion and Office HQ together:
const CAMPUS_BOUNDS := Rect2(-30.0, -30.0, 150.0, 72.0)

## id, display name, storey, category, rects, floor finish, wall finish
const ROOMS: Array = [
	# ---------------------------------------------------------------- North strip (Z -26..-18)
	["office_mgr_creative", "Gestão 1 — Criativo", 0, "office", [Rect2(88.0, -26.0, 6.0, 6.0)], "walnut_parquet", "plaster_ivory"],
	["office_mgr_tech", "Gestão 2 — Técnico", 0, "office", [Rect2(94.0, -26.0, 6.0, 6.0)], "walnut_parquet", "plaster_sky"],
	["office_mgr_projects", "Gestão 3 — Projetos", 0, "office", [Rect2(100.0, -26.0, 6.0, 6.0)], "walnut_parquet", "plaster_sage"],
	["office_exec_corridor", "Corredor Executivo", 0, "corridor", [Rect2(88.0, -20.0, 18.0, 2.0)], "marble_cream", "plaster_ivory"],
	["office_ceo_suite", "Sala do Chefe", 0, "executive", [Rect2(106.0, -26.0, 10.0, 8.0)], "walnut_parquet", "wood_panel"],
	# ---------------------------------------------------------------- Centre strip (Z -18..-6)
	["office_focus_1", "Cabine de Foco 1", 0, "study", [Rect2(88.0, -18.0, 4.0, 3.0)], "oak_planks", "plaster_ivory"],
	["office_focus_2", "Cabine de Foco 2", 0, "study", [Rect2(88.0, -15.0, 4.0, 3.0)], "oak_planks", "plaster_ivory"],
	["office_focus_3", "Cabine de Foco 3", 0, "study", [Rect2(88.0, -12.0, 4.0, 3.0)], "oak_planks", "plaster_ivory"],
	["office_alameda_entry", "Acesso da Ponte", 0, "corridor", [Rect2(88.0, -9.0, 4.0, 3.0)], "marble_cream", "plaster_ivory"],
	["office_open_space", "Área de IAs Conjuntas (Open Space)", 0, "office", [Rect2(92.0, -18.0, 20.0, 12.0)], "marble_cream", "plaster_ivory"],
	["office_qa_room", "Sala de Revisão / QA", 0, "office", [Rect2(112.0, -18.0, 4.0, 6.0)], "oak_planks", "plaster_sage"],
	["office_server_room", "Servidores / Infra", 0, "service", [Rect2(112.0, -12.0, 4.0, 6.0)], "flagstone", "ashlar"],
	# ---------------------------------------------------------------- South strip (Z -6..0)
	["office_war_room", "Sala de Reuniões / War Room", 0, "meeting", [Rect2(88.0, -6.0, 10.0, 6.0)], "walnut_parquet", "wood_panel"],
	["office_lobby", "Recepção & Lobby", 0, "hall", [Rect2(98.0, -6.0, 10.0, 6.0)], "marble_checker", "plaster_ivory"],
	["office_coffee_lounge", "Coffee Lounge & Copa", 0, "lounge", [Rect2(108.0, -6.0, 8.0, 6.0)], "terracotta", "plaster_rose"],
]

## Doors: storey, rooms (second "" = outside), centre point on wall line, width, kind, head height.
const DOORS: Array = [
	# Exterior entrances
	[0, ["office_lobby", ""], Vector2(103.0, 0.0), 3.2, "portal", 3.1],
	[0, ["office_alameda_entry", ""], Vector2(88.0, -7.5), 2.2, "portal", 2.9],
	# Interior circulation
	[0, ["office_lobby", "office_open_space"], Vector2(103.0, -6.0), 3.6, "arch", 3.1],
	[0, ["office_lobby", "office_war_room"], Vector2(98.0, -3.0), 1.6, "door", 2.7],
	[0, ["office_lobby", "office_coffee_lounge"], Vector2(108.0, -3.0), 1.6, "door", 2.7],
	[0, ["office_coffee_lounge", "office_open_space"], Vector2(110.0, -6.0), 1.6, "door", 2.7],
	[0, ["office_war_room", "office_open_space"], Vector2(94.5, -6.0), 1.6, "door", 2.7],
	[0, ["office_alameda_entry", "office_open_space"], Vector2(92.0, -7.5), 2.2, "arch", 2.9],
	[0, ["office_focus_1", "office_open_space"], Vector2(92.0, -16.5), 1.2, "door", 2.6],
	[0, ["office_focus_2", "office_open_space"], Vector2(92.0, -13.5), 1.2, "door", 2.6],
	[0, ["office_focus_3", "office_open_space"], Vector2(92.0, -10.5), 1.2, "door", 2.6],
	[0, ["office_qa_room", "office_open_space"], Vector2(112.0, -15.0), 1.4, "door", 2.7],
	[0, ["office_server_room", "office_open_space"], Vector2(112.0, -9.0), 1.4, "door", 2.7],
	[0, ["office_exec_corridor", "office_open_space"], Vector2(97.0, -18.0), 3.2, "arch", 3.0],
	[0, ["office_exec_corridor", "office_open_space"], Vector2(104.0, -18.0), 1.8, "arch", 3.0],
	[0, ["office_exec_corridor", "office_mgr_creative"], Vector2(91.0, -20.0), 1.4, "door", 2.7],
	[0, ["office_exec_corridor", "office_mgr_tech"], Vector2(97.0, -20.0), 1.4, "door", 2.7],
	[0, ["office_exec_corridor", "office_mgr_projects"], Vector2(103.0, -20.0), 1.4, "door", 2.7],
	[0, ["office_exec_corridor", "office_ceo_suite"], Vector2(106.0, -19.0), 1.6, "door", 2.8],
]

## Shared interior wall pairs rendered as corporate glazed partitions for clear isometric sightlines.
const GLAZED_INTERIOR_PAIRS: Array = [
	["office_mgr_creative", "office_exec_corridor"],
	["office_mgr_tech", "office_exec_corridor"],
	["office_mgr_projects", "office_exec_corridor"],
	["office_ceo_suite", "office_open_space"],
	["office_focus_1", "office_open_space"],
	["office_focus_2", "office_open_space"],
	["office_focus_3", "office_open_space"],
	["office_qa_room", "office_open_space"],
	["office_war_room", "office_open_space"],
	["office_lobby", "office_open_space"],
]


static func is_inside_office(pos: Vector3, margin: float = 0.0) -> bool:
	var r := FOOTPRINT.grow(margin) if margin != 0.0 else FOOTPRINT
	return r.has_point(Vector2(pos.x, pos.z))


static func room_ids() -> Array[String]:
	var out: Array[String] = []
	for r in ROOMS:
		out.append(str(r[0]))
	return out


static func get_room(room_id: String) -> Array:
	for r in ROOMS:
		if str(r[0]) == room_id:
			return r
	return []


static func rooms_on_storey(storey: int) -> Array:
	var out: Array = []
	for r in ROOMS:
		if int(r[2]) == storey:
			out.append(r)
	return out


static func room_bounds(r: Array) -> Rect2:
	var rects: Array = r[4]
	var b: Rect2 = rects[0]
	for i in range(1, rects.size()):
		b = b.merge(rects[i])
	return b


static func room_center(r: Array) -> Vector2:
	var best: Rect2 = (r[4] as Array)[0]
	for rr: Rect2 in r[4]:
		if rr.get_area() > best.get_area():
			best = rr
	return best.get_center()


static func room_at(x: float, z: float, storey: int = 0) -> String:
	var p := Vector2(x, z)
	for r in ROOMS:
		if int(r[2]) != storey:
			continue
		for rr: Rect2 in r[4]:
			if rr.has_point(p):
				return str(r[0])
	return ""


static func display_name(room_id: String) -> String:
	var r := get_room(room_id)
	return str(r[1]) if not r.is_empty() else room_id.capitalize()


static func is_glazed_pair(a: String, b: String) -> bool:
	for pair in GLAZED_INTERIOR_PAIRS:
		var p0 := str(pair[0])
		var p1 := str(pair[1])
		if (p0 == a and p1 == b) or (p0 == b and p1 == a):
			return true
	return false


static func wall_segments(storey: int = 0) -> Array:
	var cells: Array = []
	for r in rooms_on_storey(storey):
		for rr: Rect2 in r[4]:
			cells.append([rr, str(r[0])])
	return MansionPlan.segments_for_cells(cells)


static func doors_on_segment(storey: int, seg: Dictionary) -> Array:
	var out: Array = []
	for d in DOORS:
		if int(d[0]) != storey:
			continue
		var pair: Array = d[1]
		var at: Vector2 = d[2]
		var fixed := at.y if str(seg["axis"]) == "x" else at.x
		var along := at.x if str(seg["axis"]) == "x" else at.y
		if absf(fixed - float(seg["fixed"])) > 0.01:
			continue
		if along < float(seg["a0"]) - 0.01 or along > float(seg["a1"]) + 0.01:
			continue
		var a := str(seg["a"])
		var b := str(seg["b"])
		if not ((a == pair[0] and b == pair[1]) or (b == pair[0] and a == pair[1])):
			continue
		var w: float = d[3]
		out.append({"from": along - w * 0.5, "to": along + w * 0.5, "kind": "door", "style": str(d[4]), "head": float(d[5])})
	return out
