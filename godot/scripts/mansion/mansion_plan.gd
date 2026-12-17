class_name MansionPlan
extends RefCounted

## The mansion floor plan as data (VIS-C), read from `Referencia/Planta da mansão.png`
## with the decisions the Master approved on 2026-12-11:
## - room measurements are the reliable data: the house is about 46 x 24 m;
## - core of 5 x 4 lots (60 x 48 m, X -30..30, Z -18..30);
## - the basement stays (wine cellar), the belvedere (3rd storey) is removed;
## - the 2nd floor follows the approved layout (Auditoria-Visual-Etapa-A, section 7);
## - room ids that still name the same room are kept (grand_hall, library, tech_study,
##   dining_room, living_room, kitchen, master_suite, conservatory, cellar); new rooms get
##   new ids and LEGACY_ROOM_IDS maps the ids that no longer exist.
##
## Coordinates: 1 unit = 1 m, X east, Z south (front of the house, towards the camera),
## origin on the Grand Hall axis. Rects are Rect2(x, z, width, depth).
## Everything else (walls, floors, doors, windows, roofs, room lookup, the room list sent
## to the backend) is generated from this file.

## Storeys: -1 basement, 0 first floor (térreo), 1 second floor.
const STOREYS := [-1, 0, 1]

## Building footprints that stand on the foundation.
const FOOTPRINTS: Array[Rect2] = [
	Rect2(-20.0, -6.0, 44.0, 17.0),  # main body: west wing, centre, east wing
	Rect2(-20.0, 11.0, 6.0, 3.0),    # south-west annex (lavatory + bath)
	Rect2(6.0, 11.0, 18.0, 0.5),     # east wing south edge (dining, wine row)
	Rect2(11.0, 11.5, 15.0, 6.0),    # service wing
]

## id, display name, storey, category, rects, floor finish, wall finish
const ROOMS: Array = [
	# ---------------------------------------------------------------- basement
	["cellar", "Adega Subterrânea", -1, "storage", [Rect2(-20.0, -6.0, 14.0, 7.0)], "flagstone", "ashlar"],
	# ---------------------------------------------------------------- térreo: west wing
	["library", "Biblioteca Principal", 0, "study", [Rect2(-20.0, -6.0, 8.0, 7.0)], "walnut_parquet", "wood_panel"],
	["reading_room", "Sala de Leitura", 0, "study", [Rect2(-12.0, -6.0, 6.0, 7.0)], "oak_planks", "plaster_sage"],
	["west_corridor", "Corredor Oeste", 0, "corridor", [Rect2(-20.0, 1.0, 14.0, 2.5)], "marble_cream", "plaster_ivory"],
	["tech_study", "Escritório Tecnológico", 0, "office", [Rect2(-20.0, 3.5, 8.0, 7.5)], "walnut_parquet", "plaster_sky"],
	["meeting_room", "Sala de Reuniões", 0, "office", [Rect2(-12.0, 3.5, 6.0, 5.0), Rect2(-9.0, 8.5, 3.0, 2.5)], "oak_planks", "plaster_ivory"],
	["powder_room", "Lavabo Social", 0, "bath", [Rect2(-12.0, 8.5, 3.0, 2.5)], "marble_checker", "plaster_rose"],
	["west_lavatory", "Lavabo", 0, "bath", [Rect2(-20.0, 11.0, 3.0, 3.0)], "marble_checker", "plaster_sky"],
	["west_bath", "Banho", 0, "bath", [Rect2(-17.0, 11.0, 3.0, 3.0)], "marble_cream", "plaster_sky"],
	# ---------------------------------------------------------------- térreo: centre
	["grand_hall", "Salão Principal", 0, "hall", [Rect2(-6.0, -6.0, 12.0, 10.0)], "marble_cream", "plaster_ivory"],
	["entrance_hall", "Hall de Entrada", 0, "hall", [Rect2(-6.0, 4.0, 12.0, 7.0)], "marble_checker", "plaster_ivory"],
	# ---------------------------------------------------------------- térreo: east wing
	["music_room", "Sala de Música", 0, "lounge", [Rect2(6.0, -6.0, 7.0, 7.0)], "oak_planks", "plaster_rose"],
	["living_room", "Sala de Estar Principal", 0, "lounge", [Rect2(13.0, -6.0, 11.0, 7.0)], "oak_planks", "plaster_ivory"],
	["east_corridor", "Corredor Leste", 0, "corridor", [Rect2(6.0, 1.0, 18.0, 2.5)], "marble_cream", "plaster_ivory"],
	["dining_room", "Sala de Jantar Formal", 0, "dining", [Rect2(6.0, 3.5, 7.0, 8.0)], "walnut_parquet", "plaster_rose"],
	["pantry", "Copa", 0, "kitchen", [Rect2(13.0, 3.5, 4.0, 5.0)], "terracotta", "plaster_ivory"],
	["kitchen", "Cozinha Principal", 0, "kitchen", [Rect2(17.0, 3.5, 7.0, 5.0)], "marble_checker", "plaster_ivory"],
	["wine_room", "Adega", 0, "storage", [Rect2(13.0, 8.5, 6.0, 3.0)], "terracotta", "ashlar"],
	["larder", "Despensa", 0, "storage", [Rect2(19.0, 8.5, 2.5, 3.0)], "terracotta", "plaster_ivory"],
	["prep_room", "Área de Preparo", 0, "kitchen", [Rect2(21.5, 8.5, 2.5, 3.0)], "terracotta", "plaster_ivory"],
	# ---------------------------------------------------------------- térreo: service wing
	["service_corridor", "Corredor de Serviço", 0, "corridor", [Rect2(11.0, 11.5, 15.0, 2.0)], "terracotta", "plaster_ivory"],
	["storage_room", "Depósito", 0, "storage", [Rect2(11.0, 13.5, 3.0, 4.0)], "terracotta", "plaster_ivory"],
	["laundry", "Lavanderia", 0, "service", [Rect2(14.0, 13.5, 4.5, 4.0)], "marble_checker", "plaster_sky"],
	["staff_room", "Quarto de Funcionários", 0, "bedroom", [Rect2(18.5, 13.5, 3.5, 4.0)], "oak_planks", "plaster_sage"],
	["staff_bath", "Banho de Serviço", 0, "bath", [Rect2(22.0, 13.5, 2.0, 4.0)], "marble_checker", "plaster_sky"],
	["machine_room", "Sala de Máquinas", 0, "service", [Rect2(24.0, 13.5, 2.0, 4.0)], "flagstone", "ashlar"],
	# ---------------------------------------------------------------- 2º andar: west wing
	["master_suite", "Suíte Master", 1, "bedroom", [Rect2(-20.0, -6.0, 8.0, 7.0)], "oak_planks", "plaster_rose"],
	["master_closet", "Closet da Suíte Master", 1, "bedroom", [Rect2(-12.0, -6.0, 3.0, 7.0)], "oak_planks", "wood_panel"],
	["master_bath", "Banho da Suíte Master", 1, "bath", [Rect2(-9.0, -6.0, 3.0, 7.0)], "marble_cream", "plaster_sky"],
	["upper_west_corridor", "Corredor Superior Oeste", 1, "corridor", [Rect2(-20.0, 1.0, 14.0, 2.5)], "walnut_parquet", "plaster_ivory"],
	["guest_suite", "Suíte de Hóspedes", 1, "bedroom", [Rect2(-20.0, 3.5, 8.0, 7.5)], "oak_planks", "plaster_sage"],
	["bedroom_3", "Quarto 3", 1, "bedroom", [Rect2(-12.0, 3.5, 6.0, 7.5)], "oak_planks", "plaster_sky"],
	["guest_bath", "Banho da Suíte de Hóspedes", 1, "bath", [Rect2(-20.0, 11.0, 6.0, 3.0)], "marble_cream", "plaster_sky"],
	# ---------------------------------------------------------------- 2º andar: centre
	["gallery", "Galeria do Salão", 1, "hall", [Rect2(-6.0, -6.0, 12.0, 3.5), Rect2(-6.0, -2.5, 2.0, 6.5), Rect2(4.0, -2.5, 2.0, 6.5)], "marble_cream", "plaster_ivory"],
	["upper_salon", "Salão do 2º Andar", 1, "lounge", [Rect2(-6.0, 4.0, 12.0, 7.0)], "walnut_parquet", "plaster_ivory"],
	# ---------------------------------------------------------------- 2º andar: east wing
	["studio", "Estúdio / Ateliê", 1, "studio", [Rect2(6.0, -6.0, 7.0, 7.0)], "oak_planks", "plaster_sage"],
	["east_suite", "Suíte Leste", 1, "bedroom", [Rect2(13.0, -6.0, 11.0, 7.0)], "oak_planks", "plaster_rose"],
	["upper_east_corridor", "Corredor Superior Leste", 1, "corridor", [Rect2(6.0, 1.0, 18.0, 2.5)], "walnut_parquet", "plaster_ivory"],
	["family_lounge", "Estar Íntimo / Cinema", 1, "lounge", [Rect2(6.0, 3.5, 7.0, 8.0)], "walnut_parquet", "plaster_sky"],
	["linen_room", "Rouparia", 1, "storage", [Rect2(13.0, 3.5, 4.0, 2.5)], "oak_planks", "plaster_ivory"],
	["east_bath", "Banho Leste", 1, "bath", [Rect2(13.0, 6.0, 4.0, 2.5)], "marble_cream", "plaster_sky"],
	["bedroom_5", "Quarto 5", 1, "bedroom", [Rect2(17.0, 3.5, 7.0, 5.0)], "oak_planks", "plaster_sage"],
]

## Open space of the double-height Grand Hall on the 2nd floor (no floor, no walls to
## the gallery: a balustrade instead).
const VOIDS := {1: [Rect2(-4.0, -2.5, 8.0, 6.5)]}

## Rooms outside the house (garden pavilions), on the Solo.
const PAVILIONS: Array = [
	["conservatory", "Estufa / Conservatório", "sunroom", Rect2(-26.0, -16.0, 8.0, 6.0)],
	["gazebo", "Gazebo", "outdoor", Rect2(18.0, -16.0, 6.0, 5.0)],
	["back_terrace", "Terraço Posterior", "outdoor", Rect2(-6.0, -10.0, 12.0, 4.0)],
]

## Doors: storey, rooms (second "" = outside), centre point on the wall line, width,
## kind (door, arch, portal), head height.
const DOORS: Array = [
	# térreo — exterior
	[0, ["entrance_hall", ""], Vector2(0.0, 11.0), 3.2, "portal", 3.1],
	[0, ["grand_hall", ""], Vector2(0.0, -6.0), 2.8, "portal", 3.1],
	[0, ["west_corridor", ""], Vector2(-20.0, 2.25), 1.6, "door", 2.7],
	[0, ["east_corridor", ""], Vector2(24.0, 2.25), 1.6, "door", 2.7],
	[0, ["service_corridor", ""], Vector2(11.0, 12.5), 1.4, "door", 2.6],
	[0, ["service_corridor", ""], Vector2(26.0, 12.5), 1.4, "door", 2.6],
	# térreo — west wing
	[0, ["library", "west_corridor"], Vector2(-16.0, 1.0), 1.6, "door", 2.7],
	[0, ["reading_room", "west_corridor"], Vector2(-9.0, 1.0), 1.4, "door", 2.7],
	[0, ["library", "reading_room"], Vector2(-12.0, -2.5), 1.6, "arch", 2.9],
	[0, ["tech_study", "west_corridor"], Vector2(-16.0, 3.5), 1.6, "door", 2.7],
	[0, ["meeting_room", "west_corridor"], Vector2(-9.0, 3.5), 1.4, "door", 2.7],
	[0, ["powder_room", "meeting_room"], Vector2(-10.5, 8.5), 0.9, "door", 2.4],
	[0, ["tech_study", "west_lavatory"], Vector2(-18.5, 11.0), 0.9, "door", 2.4],
	[0, ["tech_study", "west_bath"], Vector2(-15.5, 11.0), 0.9, "door", 2.4],
	[0, ["west_corridor", "grand_hall"], Vector2(-6.0, 2.25), 2.0, "arch", 3.0],
	[0, ["meeting_room", "entrance_hall"], Vector2(-6.0, 7.5), 1.4, "door", 2.7],
	# térreo — centre
	[0, ["entrance_hall", "grand_hall"], Vector2(0.0, 4.0), 2.8, "arch", 3.3],
	# térreo — east wing
	[0, ["east_corridor", "grand_hall"], Vector2(6.0, 2.25), 2.0, "arch", 3.0],
	[0, ["music_room", "east_corridor"], Vector2(9.5, 1.0), 1.4, "door", 2.7],
	[0, ["living_room", "east_corridor"], Vector2(18.5, 1.0), 1.8, "door", 2.7],
	[0, ["music_room", "living_room"], Vector2(13.0, -2.5), 1.6, "arch", 2.9],
	[0, ["dining_room", "east_corridor"], Vector2(9.5, 3.5), 1.6, "door", 2.7],
	[0, ["dining_room", "entrance_hall"], Vector2(6.0, 7.5), 1.6, "door", 2.7],
	[0, ["pantry", "east_corridor"], Vector2(15.0, 3.5), 1.2, "door", 2.6],
	[0, ["kitchen", "east_corridor"], Vector2(20.5, 3.5), 1.4, "door", 2.6],
	[0, ["pantry", "kitchen"], Vector2(17.0, 6.0), 1.4, "arch", 2.7],
	[0, ["dining_room", "pantry"], Vector2(13.0, 6.0), 1.2, "door", 2.6],
	[0, ["wine_room", "dining_room"], Vector2(13.0, 10.75), 1.0, "door", 2.4],
	[0, ["wine_room", "larder"], Vector2(19.0, 10.75), 0.9, "door", 2.4],
	[0, ["larder", "prep_room"], Vector2(21.5, 10.0), 0.9, "door", 2.4],
	[0, ["prep_room", "kitchen"], Vector2(22.75, 8.5), 1.0, "door", 2.4],
	[0, ["prep_room", "service_corridor"], Vector2(22.75, 11.5), 1.0, "door", 2.4],
	[0, ["dining_room", "service_corridor"], Vector2(12.0, 11.5), 1.0, "door", 2.4],
	# térreo — service wing
	[0, ["storage_room", "service_corridor"], Vector2(12.5, 13.5), 0.9, "door", 2.4],
	[0, ["laundry", "service_corridor"], Vector2(16.25, 13.5), 1.0, "door", 2.4],
	[0, ["staff_room", "service_corridor"], Vector2(20.25, 13.5), 0.9, "door", 2.4],
	[0, ["staff_bath", "service_corridor"], Vector2(23.0, 13.5), 0.8, "door", 2.4],
	[0, ["machine_room", "service_corridor"], Vector2(25.0, 13.5), 0.8, "door", 2.4],
	# 2º andar
	[1, ["gallery", "upper_west_corridor"], Vector2(-6.0, 2.25), 2.0, "arch", 3.0],
	[1, ["gallery", "upper_east_corridor"], Vector2(6.0, 2.25), 2.0, "arch", 3.0],
	[1, ["gallery", "upper_salon"], Vector2(-5.0, 4.0), 1.6, "door", 2.7],
	[1, ["gallery", "upper_salon"], Vector2(5.0, 4.0), 1.6, "door", 2.7],
	[1, ["upper_salon", ""], Vector2(0.0, 11.0), 2.4, "door", 2.9],
	[1, ["master_suite", "upper_west_corridor"], Vector2(-16.0, 1.0), 1.4, "door", 2.7],
	[1, ["master_suite", "master_closet"], Vector2(-12.0, -2.5), 1.2, "door", 2.6],
	[1, ["master_closet", "master_bath"], Vector2(-9.0, -2.5), 1.0, "door", 2.6],
	[1, ["master_suite", ""], Vector2(-16.0, -6.0), 1.6, "door", 2.8],
	[1, ["guest_suite", "upper_west_corridor"], Vector2(-16.0, 3.5), 1.4, "door", 2.7],
	[1, ["bedroom_3", "upper_west_corridor"], Vector2(-9.0, 3.5), 1.4, "door", 2.7],
	[1, ["guest_suite", "guest_bath"], Vector2(-17.0, 11.0), 1.0, "door", 2.5],
	[1, ["studio", "upper_east_corridor"], Vector2(9.5, 1.0), 1.4, "door", 2.7],
	[1, ["east_suite", "upper_east_corridor"], Vector2(18.5, 1.0), 1.4, "door", 2.7],
	[1, ["east_suite", ""], Vector2(24.0, -2.5), 1.6, "door", 2.8],
	[1, ["family_lounge", "upper_east_corridor"], Vector2(9.5, 3.5), 1.6, "door", 2.7],
	[1, ["linen_room", "upper_east_corridor"], Vector2(15.0, 3.5), 1.0, "door", 2.5],
	[1, ["bedroom_5", "upper_east_corridor"], Vector2(20.5, 3.5), 1.4, "door", 2.7],
	[1, ["east_bath", "linen_room"], Vector2(15.0, 6.0), 0.9, "door", 2.4],
	[1, ["east_bath", "bedroom_5"], Vector2(17.0, 7.25), 0.9, "door", 2.4],
]

## Balconies (2nd floor): rect on the Solo plane, rail sides.
const BALCONIES: Array = [
	["Balcony_South", Rect2(-4.0, 11.0, 8.0, 2.6), ["south", "west", "east"]],
	["Balcony_MasterNorth", Rect2(-18.0, -7.6, 4.0, 1.6), ["north", "west", "east"]],
	["Balcony_East", Rect2(24.0, -4.5, 1.6, 4.0), ["east", "north", "south"]],
]

## Twin flights of the Grand Hall (térreo -> galeria) and the cellar stair.
## name, storey it starts from, start (floor-relative), direction, run, width, steps.
## The grand flights start at z 2.4, leaving a 1.4 m landing in front of the Salão's
## south wall (z 4.0) so the foot can be reached from the arch and from the side
## (STAIR-ACCESS-01: with the foot at z 3.0 the rails closed it against the wall).
const STAIRS: Array = [
	["GrandStair_W", 0, Vector3(-2.6, 0.0, 2.4), Vector3(0, 0, -1), 4.9, 2.0, 22],
	["GrandStair_E", 0, Vector3(2.6, 0.0, 2.4), Vector3(0, 0, -1), 4.9, 2.0, 22],
	["CellarStair", -1, Vector3(-11.2, 0.0, -5.0), Vector3(0, 0, 1), 4.7, 1.3, 16],
]

## Opening in the térreo deck over the cellar stair (along the west wall of the
## Sala de Leitura). The cellar sits under the north-west of the house so that the
## house, not the raised garden, is in front of it from the default camera.
const CELLAR_OPENING := Rect2(-11.9, -5.87, 1.4, 5.55)

## Ids that no longer exist, mapped to the room that took their place (for saved data
## and backend messages that still use them).
const LEGACY_ROOM_IDS := {
	"belvedere": "studio",
	"roof": "gallery",
}

## Lot area of the property (core lots 5 x 4).
const ESTATE_BOUNDS := Rect2(-30.0, -18.0, 60.0, 48.0)


static func room_ids() -> Array[String]:
	var out: Array[String] = []
	for r in ROOMS:
		out.append(str(r[0]))
	return out


static func get_room(room_id: String) -> Array:
	var id := str(LEGACY_ROOM_IDS.get(room_id, room_id))
	for r in ROOMS:
		if str(r[0]) == id:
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


## A point inside the room that is always on its floor (centre of its largest rect).
static func room_center(r: Array) -> Vector2:
	var best: Rect2 = (r[4] as Array)[0]
	for rr: Rect2 in r[4]:
		if rr.get_area() > best.get_area():
			best = rr
	return best.get_center()


static func room_at(x: float, z: float, storey: int) -> String:
	var p := Vector2(x, z)
	for r in ROOMS:
		if int(r[2]) != storey:
			continue
		for rr: Rect2 in r[4]:
			if rr.grow(0.01).has_point(p):
				return str(r[0])
	if storey == 1:
		for v: Rect2 in VOIDS.get(1, []):
			if v.has_point(p):
				return "grand_hall"
	return ""


static func pavilion_at(x: float, z: float) -> String:
	var p := Vector2(x, z)
	for pv in PAVILIONS:
		if (pv[3] as Rect2).has_point(p):
			return str(pv[0])
	return ""


static func display_name(room_id: String) -> String:
	var r := get_room(room_id)
	if not r.is_empty():
		return str(r[1])
	for pv in PAVILIONS:
		if str(pv[0]) == room_id:
			return str(pv[1])
	if room_id == "garden":
		return "Jardim & Pátio Externo"
	return room_id


## Union of the rects of every room on `storey` plus its voids (the storey outline).
static func storey_rects(storey: int) -> Array[Rect2]:
	var out: Array[Rect2] = []
	for r in rooms_on_storey(storey):
		for rr: Rect2 in r[4]:
			out.append(rr)
	for v: Rect2 in VOIDS.get(storey, []):
		out.append(v)
	return out


# ------------------------------------------------------------------ wall layout

## Every wall segment of a storey, generated from the room rects:
## {axis "x"|"z", fixed, a0, a1, a: room on the -side, b: room on the +side}
## axis "x" = wall along X at Z = fixed (a = north room, b = south room);
## axis "z" = wall along Z at X = fixed (a = west room, b = east room).
## "" = outside, "#void" = the open double height. Consecutive pieces with the same
## pair of rooms are merged.
static func wall_segments(storey: int) -> Array:
	var cells: Array = [] # [rect, id]
	for r in rooms_on_storey(storey):
		for rr: Rect2 in r[4]:
			cells.append([rr, str(r[0])])
	for v: Rect2 in VOIDS.get(storey, []):
		cells.append([v, "#void"])
	return segments_for_cells(cells)


## Outline of a set of rects (only the edges with nothing on one side).
static func outline_segments(rects: Array) -> Array:
	var cells: Array = []
	for rr: Rect2 in rects:
		cells.append([rr, "#in"])
	return segments_for_cells(cells)


static func segments_for_cells(cells: Array) -> Array:
	var out: Array = []
	for axis in ["x", "z"]:
		var lines: Dictionary = {}
		for c in cells:
			var rr: Rect2 = c[0]
			if axis == "x":
				lines[snappedf(rr.position.y, 0.01)] = true
				lines[snappedf(rr.end.y, 0.01)] = true
			else:
				lines[snappedf(rr.position.x, 0.01)] = true
				lines[snappedf(rr.end.x, 0.01)] = true
		var keys := lines.keys()
		keys.sort()
		for fixed in keys:
			var cuts: Dictionary = {}
			for c in cells:
				var rr: Rect2 = c[0]
				var lo := rr.position.x if axis == "x" else rr.position.y
				var hi := rr.end.x if axis == "x" else rr.end.y
				var e0 := rr.position.y if axis == "x" else rr.position.x
				var e1 := rr.end.y if axis == "x" else rr.end.x
				if absf(e0 - fixed) < 0.005 or absf(e1 - fixed) < 0.005:
					cuts[snappedf(lo, 0.01)] = true
					cuts[snappedf(hi, 0.01)] = true
			var pts := cuts.keys()
			pts.sort()
			var cur: Dictionary = {}
			for i in range(pts.size() - 1):
				var s0: float = pts[i]
				var s1: float = pts[i + 1]
				if s1 - s0 < 0.01:
					continue
				var mid := (s0 + s1) * 0.5
				var side_a := ""
				var side_b := ""
				for c in cells:
					var rr: Rect2 = c[0]
					var lo := rr.position.x if axis == "x" else rr.position.y
					var hi := rr.end.x if axis == "x" else rr.end.y
					if mid <= lo or mid >= hi:
						continue
					var e0 := rr.position.y if axis == "x" else rr.position.x
					var e1 := rr.end.y if axis == "x" else rr.end.x
					if absf(e1 - fixed) < 0.005:
						side_a = str(c[1])
					elif absf(e0 - fixed) < 0.005:
						side_b = str(c[1])
				var walled := side_a != side_b and not (side_a == "" and side_b == "")
				if walled and not cur.is_empty() and str(cur["a"]) == side_a and str(cur["b"]) == side_b and absf(float(cur["a1"]) - s0) < 0.01:
					cur["a1"] = s1
					continue
				if not cur.is_empty():
					out.append(cur)
					cur = {}
				if walled:
					cur = {"axis": axis, "fixed": float(fixed), "a0": s0, "a1": s1, "a": side_a, "b": side_b}
			if not cur.is_empty():
				out.append(cur)
	return out


## Doors that lie on a wall segment, as {from, to, kind, head} along the segment axis.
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
