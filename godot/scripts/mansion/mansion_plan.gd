class_name MansionPlan
extends RefCounted

## Grand Mansion floor plan as data (AI MANSION Luxury Estate — 3 storeys:
## Subsolo -1, 1º Andar 0, 2º Andar 1).
##
## Coordinates: 1 unit = 1 m, +X east, +Z south (toward Avenida Principal),
## origin (0,0) on the Grand Hall axis. Rects are Rect2(x, z, width, depth).
## Everything else (walls, floors, doors, windows, roofs, room lookup, backend
## snapshot) is generated from this file.

## Storeys: -1 basement (Subsolo), 0 first floor (1º Andar), 1 second floor (2º Andar).
const STOREYS := [-1, 0, 1]

## Building footprints that stand on the foundation.
const FOOTPRINTS: Array[Rect2] = [
	Rect2(-20.0, -12.0, 40.0, 24.0), # main mansion block (40 x 24 m = 960 m² per floor)
	Rect2(-12.0, -15.0, 4.0, 3.0),   # north-west poolside changing pavilion
]

## Structural elevator shaft spanning -1, 0, 1 (door faces South at Z = +1.5).
const ELEVATOR_SHAFT := Rect2(8.0, -1.5, 3.0, 3.0)

## Stairwell floor openings.
const CELLAR_OPENING := Rect2(-11.35, -1.15, 1.65, 4.40)
const UPPER_STAIR_OPENING := Rect2(-9.65, -1.20, 1.70, 4.40)

## Full luxury property bounds (X -30..30, Z -24..30 -> 60 x 54 m).
const ESTATE_BOUNDS := Rect2(-30.0, -24.0, 60.0, 54.0)

## Open double-height void of the Grand Hall on the 2nd floor (surrounded by gallery balustrades).
const VOIDS := {1: [Rect2(-5.5, -7.5, 11.0, 9.5)]}

## Subsolo excavation envelope (880 m², minus ELEVATOR_SHAFT = 871 m² net rooms).
const BASEMENT_RECT := Rect2(-20.0, -10.0, 40.0, 22.0)

## id, display name, storey, category, rects, floor finish, wall finish
const ROOMS: Array = [
	# ---------------------------------------------------------------- Subsolo (-1)
	["machine_room", "Casa de Máquinas & Infraestrutura", -1, "service", [Rect2(-20.0, -10.0, 8.5, 11.5)], "basalt_dark", "ashlar"],
	["vault_gallery", "Galeria Cofre & Coleções", -1, "storage", [Rect2(-11.5, -10.0, 9.5, 8.0), Rect2(-8.0, -2.0, 6.0, 3.5)], "nero_marquina", "wood_panel"],
	["tech_laundry", "Lavanderia & Rouparia Técnica", -1, "service", [Rect2(-2.0, -10.0, 6.0, 11.5)], "travertine_warm", "plaster_ivory"],
	["private_spa", "Spa Privativo & Sauna", -1, "lounge", [Rect2(4.0, -10.0, 16.0, 8.5), Rect2(4.0, -1.5, 4.0, 3.0), Rect2(11.0, -1.5, 9.0, 3.0)], "travertine_warm", "cedar_sauna"],
	["stairwell_b1", "Caixa da Escada (Subsolo)", -1, "corridor", [Rect2(-11.5, -2.0, 3.5, 6.5)], "calacatta_oro", "plaster_ivory"],
	["basement_hall", "Hall Subterrâneo", -1, "corridor", [Rect2(-20.0, 1.5, 8.5, 3.0), Rect2(-8.0, 1.5, 28.0, 3.0)], "calacatta_oro", "plaster_ivory"],
	["cellar", "Adega & Sala de Degustação", -1, "storage", [Rect2(-20.0, 4.5, 12.0, 7.5)], "basalt_dark", "ashlar"],
	["private_cinema", "Cinema Privativo", -1, "lounge", [Rect2(-8.0, 4.5, 16.0, 7.5)], "cinema_carpet", "wood_panel"],
	["private_gym", "Academia & Wellness", -1, "lounge", [Rect2(8.0, 4.5, 12.0, 7.5)], "gym_rubber", "plaster_ivory"],
	# ---------------------------------------------------------------- 1º Andar (0)
	["grand_hall", "Salão Principal", 0, "hall", [Rect2(-8.0, -12.0, 16.0, 16.5)], "calacatta_oro", "plaster_ivory"],
	["entrance_hall", "Hall de Entrada", 0, "hall", [Rect2(-6.0, 4.5, 12.0, 7.5)], "calacatta_oro", "plaster_ivory"],
	["library", "Biblioteca & Escritório", 0, "study", [Rect2(-20.0, -12.0, 12.0, 10.0)], "walnut_parquet", "wood_panel"],
	["pool_changing", "Vestiário da Piscina", 0, "bath", [Rect2(-12.0, -15.0, 4.0, 3.0)], "travertine_warm", "plaster_ivory"],
	["pet_lounge", "Pet Lounge", 0, "lounge", [Rect2(-20.0, -2.0, 8.5, 4.0)], "travertine_warm", "plaster_sage"],
	["stairwell_f1", "Caixa da Escada (1º Andar)", 0, "corridor", [Rect2(-11.5, -2.0, 3.5, 6.0)], "calacatta_oro", "plaster_ivory"],
	["living_room", "Sala de Estar", 0, "lounge", [Rect2(-20.0, 2.0, 8.5, 10.0), Rect2(-11.5, 4.0, 3.5, 8.0), Rect2(-8.0, 4.5, 2.0, 7.5)], "walnut_parquet", "plaster_ivory"],
	["kitchen", "Cozinha Gourmet", 0, "kitchen", [Rect2(8.0, -12.0, 12.0, 10.5)], "calacatta_oro", "plaster_ivory"],
	["pantry", "Despensa & Serviço", 0, "service", [Rect2(11.0, -1.5, 9.0, 3.0), Rect2(13.5, 1.5, 6.5, 3.5)], "travertine_warm", "plaster_ivory"],
	["elevator_hall_f1", "Hall do Elevador (1º Andar)", 0, "corridor", [Rect2(8.0, 1.5, 5.5, 3.5), Rect2(6.0, 4.5, 2.0, 3.0), Rect2(8.0, 5.0, 2.0, 2.5)], "calacatta_oro", "plaster_ivory"],
	["powder_room", "Lavabo Social", 0, "bath", [Rect2(6.0, 7.5, 4.0, 4.5)], "nero_marquina", "plaster_rose"],
	["dining_room", "Sala de Jantar", 0, "dining", [Rect2(10.0, 5.0, 10.0, 7.0)], "walnut_parquet", "plaster_ivory"],
	# ---------------------------------------------------------------- 2º Andar (1)
	["master_suite", "Suíte Master", 1, "bedroom", [Rect2(-20.0, -12.0, 12.0, 10.0)], "walnut_parquet", "plaster_ivory"],
	["master_closet", "Closet Master", 1, "bedroom", [Rect2(-20.0, -2.0, 8.5, 6.0)], "walnut_parquet", "wood_panel"],
	["stairwell_f2", "Caixa da Escada (2º Andar)", 1, "corridor", [Rect2(-11.5, -2.0, 3.5, 6.0)], "calacatta_oro", "plaster_ivory"],
	["master_bath", "Banho Master", 1, "bath", [Rect2(-20.0, 4.0, 10.0, 8.0)], "calacatta_oro", "plaster_ivory"],
	["master_office", "Escritório / Estúdio Master", 1, "office", [Rect2(-10.0, 4.0, 2.0, 8.0), Rect2(-8.0, 5.0, 2.0, 7.0)], "walnut_parquet", "wood_panel"],
	["gallery", "Mezanino & Galeria", 1, "hall", [Rect2(-8.0, -12.0, 16.0, 4.5), Rect2(-8.0, -7.5, 2.5, 9.5), Rect2(5.5, -7.5, 2.5, 9.5), Rect2(-8.0, 2.0, 16.0, 3.0)], "calacatta_oro", "plaster_ivory"],
	["upper_salon", "Salão Íntimo / Lounge", 1, "lounge", [Rect2(-6.0, 5.0, 12.0, 7.0)], "walnut_parquet", "plaster_ivory"],
	["guest_suite_1", "Suíte VIP 1 (Norte)", 1, "bedroom", [Rect2(8.0, -12.0, 12.0, 6.5)], "walnut_parquet", "plaster_sage"],
	["maids_lounge", "Estar das Maids", 1, "lounge", [Rect2(8.0, -5.5, 12.0, 4.0), Rect2(11.0, -1.5, 9.0, 3.0)], "oak_planks", "plaster_rose"],
	["elevator_hall_f2", "Hall do Elevador (2º Andar)", 1, "corridor", [Rect2(8.0, 1.5, 4.0, 3.5)], "calacatta_oro", "plaster_ivory"],
	["maid_suite_1", "Suíte Maid 1", 1, "bedroom", [Rect2(12.0, 1.5, 8.0, 4.5)], "oak_planks", "plaster_rose"],
	["maid_suite_2", "Suíte Maid 2", 1, "bedroom", [Rect2(12.0, 6.0, 8.0, 6.0)], "oak_planks", "plaster_sky"],
	["guest_suite_2", "Suíte VIP 2 (Sul)", 1, "bedroom", [Rect2(6.0, 5.0, 6.0, 7.0)], "walnut_parquet", "plaster_sage"],
]

## Outdoor garden pavilions on the Solo level.
## Indices: 0 conservatory, 1 gazebo, 2 gourmet_pergola, 3 fire_pit.
const PAVILIONS: Array = [
	["conservatory", "Conservatório de Vidro", "sunroom", Rect2(-28.0, -18.0, 8.0, 6.0)],
	["gazebo", "Gazebo Lounge", "outdoor", Rect2(20.5, -20.5, 6.5, 5.5)],
	["gourmet_pergola", "Pérgola Gourmet Externa", "outdoor", Rect2(14.0, -18.0, 6.0, 5.5)],
	["fire_pit", "Lounge Lareira Externa", "outdoor", Rect2(21.0, -11.0, 6.5, 6.5)],
]

## Doors: storey, rooms (second "" = outside, "#elevator" = elevator landing),
## centre point on the wall line, width, kind (door, arch, portal), head height.
const DOORS: Array = [
	# Subsolo (-1)
	[-1, ["basement_hall", "#elevator"], Vector2(9.5, 1.5), 2.0, "arch", 2.75],
	[-1, ["basement_hall", "stairwell_b1"], Vector2(-11.5, 3.0), 2.2, "arch", 2.9],
	[-1, ["basement_hall", "stairwell_b1"], Vector2(-8.0, 3.0), 2.2, "arch", 2.9],
	[-1, ["machine_room", "basement_hall"], Vector2(-15.75, 1.5), 1.4, "door", 2.6],
	[-1, ["vault_gallery", "basement_hall"], Vector2(-5.0, 1.5), 1.8, "arch", 2.8],
	[-1, ["tech_laundry", "basement_hall"], Vector2(1.0, 1.5), 1.4, "door", 2.6],
	[-1, ["private_spa", "basement_hall"], Vector2(15.5, 1.5), 1.8, "arch", 2.8],
	[-1, ["cellar", "basement_hall"], Vector2(-14.0, 4.5), 1.8, "arch", 2.8],
	[-1, ["private_cinema", "basement_hall"], Vector2(0.0, 4.5), 2.0, "door", 2.7],
	[-1, ["private_gym", "basement_hall"], Vector2(14.0, 4.5), 2.0, "arch", 2.8],
	# 1º Andar (0) — exterior
	[0, ["entrance_hall", ""], Vector2(0.0, 12.0), 3.6, "portal", 3.2],
	[0, ["grand_hall", ""], Vector2(0.0, -12.0), 5.2, "portal", 3.3],
	[0, ["pet_lounge", ""], Vector2(-20.0, 0.0), 2.0, "portal", 2.9],
	[0, ["pantry", ""], Vector2(20.0, 1.0), 2.0, "portal", 2.9],
	[0, ["kitchen", ""], Vector2(18.0, -12.0), 2.4, "portal", 3.0],
	[0, ["pool_changing", ""], Vector2(-10.0, -15.0), 1.2, "door", 2.6],
	[0, ["pool_changing", ""], Vector2(-8.0, -13.5), 1.2, "door", 2.6],
	# 1º Andar (0) — interior
	[0, ["entrance_hall", "grand_hall"], Vector2(0.0, 4.5), 4.0, "arch", 3.4],
	[0, ["library", "grand_hall"], Vector2(-8.0, -7.0), 2.2, "arch", 3.0],
	[0, ["stairwell_f1", "grand_hall"], Vector2(-8.0, -1.0), 1.6, "arch", 2.7],
	[0, ["library", "pet_lounge"], Vector2(-16.0, -2.0), 1.6, "door", 2.7],
	[0, ["pet_lounge", "stairwell_f1"], Vector2(-11.5, 0.0), 1.8, "arch", 2.8],
	[0, ["pet_lounge", "living_room"], Vector2(-16.0, 2.0), 1.8, "arch", 2.8],
	[0, ["living_room", "stairwell_f1"], Vector2(-9.75, 4.0), 2.4, "arch", 2.8],
	[0, ["living_room", "entrance_hall"], Vector2(-6.0, 8.25), 2.4, "arch", 3.0],
	[0, ["grand_hall", "kitchen"], Vector2(8.0, -6.75), 2.4, "arch", 3.0],
	[0, ["grand_hall", "elevator_hall_f1"], Vector2(8.0, 3.0), 2.2, "arch", 3.0],
	[0, ["entrance_hall", "elevator_hall_f1"], Vector2(6.0, 6.0), 2.0, "arch", 2.9],
	[0, ["elevator_hall_f1", "#elevator"], Vector2(9.5, 1.5), 2.0, "arch", 2.75],
	[0, ["elevator_hall_f1", "powder_room"], Vector2(8.0, 7.5), 1.1, "door", 2.5],
	[0, ["kitchen", "pantry"], Vector2(15.5, -1.5), 1.8, "arch", 2.8],
	[0, ["pantry", "elevator_hall_f1"], Vector2(13.5, 3.25), 1.6, "door", 2.7],
	[0, ["pantry", "dining_room"], Vector2(16.75, 5.0), 2.0, "arch", 2.9],
	[0, ["elevator_hall_f1", "dining_room"], Vector2(10.0, 6.25), 1.8, "arch", 2.9],
	# 2º Andar (1) — exterior balconies
	[1, ["upper_salon", ""], Vector2(0.0, 12.0), 2.8, "portal", 2.9],
	[1, ["gallery", ""], Vector2(0.0, -12.0), 3.6, "portal", 2.9],
	[1, ["master_suite", ""], Vector2(-14.0, -12.0), 2.0, "portal", 2.8],
	[1, ["guest_suite_1", ""], Vector2(14.25, -12.0), 1.8, "portal", 2.8],
	[1, ["maids_lounge", ""], Vector2(20.0, -2.25), 1.8, "portal", 2.8],
	# 2º Andar (1) — interior
	[1, ["gallery", "master_suite"], Vector2(-8.0, -9.75), 1.6, "door", 2.7],
	[1, ["master_suite", "master_closet"], Vector2(-15.75, -2.0), 1.6, "door", 2.7],
	[1, ["master_closet", "stairwell_f2"], Vector2(-11.5, 1.0), 1.6, "door", 2.7],
	[1, ["master_closet", "master_bath"], Vector2(-15.75, 4.0), 1.4, "door", 2.6],
	[1, ["master_bath", "master_office"], Vector2(-10.0, 8.0), 1.4, "door", 2.7],
	[1, ["stairwell_f2", "master_office"], Vector2(-9.0, 4.0), 1.4, "door", 2.7],
	[1, ["gallery", "master_office"], Vector2(-7.0, 5.0), 1.4, "door", 2.7],
	[1, ["gallery", "upper_salon"], Vector2(0.0, 5.0), 3.6, "arch", 3.1],
	[1, ["gallery", "guest_suite_1"], Vector2(8.0, -9.75), 1.6, "door", 2.7],
	[1, ["gallery", "maids_lounge"], Vector2(8.0, -3.5), 1.8, "arch", 2.8],
	[1, ["guest_suite_1", "maids_lounge"], Vector2(14.0, -5.5), 1.4, "door", 2.7],
	[1, ["gallery", "elevator_hall_f2"], Vector2(8.0, 3.25), 2.0, "arch", 2.9],
	[1, ["elevator_hall_f2", "#elevator"], Vector2(9.5, 1.5), 2.0, "arch", 2.75],
	[1, ["elevator_hall_f2", "maid_suite_1"], Vector2(12.0, 3.25), 1.4, "door", 2.7],
	[1, ["maids_lounge", "maid_suite_1"], Vector2(16.0, 1.5), 1.6, "door", 2.7],
	[1, ["maid_suite_1", "maid_suite_2"], Vector2(16.0, 6.0), 1.4, "door", 2.7],
	[1, ["elevator_hall_f2", "guest_suite_2"], Vector2(10.0, 5.0), 1.6, "door", 2.7],
	[1, ["guest_suite_2", "maid_suite_2"], Vector2(12.0, 8.5), 1.4, "door", 2.7],
	[1, ["upper_salon", "guest_suite_2"], Vector2(6.0, 8.5), 1.4, "door", 2.7],
]

## Balconies (2º Andar): node name, XZ rect, rail sides.
const BALCONIES: Array = [
	["Balcony_South", Rect2(-5.0, 12.0, 10.0, 2.8), ["south", "west", "east"]],
	["Balcony_NorthMirante", Rect2(-5.5, -14.5, 11.0, 2.5), ["north", "west", "east"]],
	["Balcony_MasterNorth", Rect2(-16.5, -14.0, 5.0, 2.0), ["north", "west", "east"]],
	["Balcony_GuestVIP1North", Rect2(12.0, -14.0, 4.5, 2.0), ["north", "west", "east"]],
	["Balcony_MaidsEast", Rect2(20.0, -4.5, 2.0, 4.5), ["east", "north", "south"]],
]

## Stairs: name, storey it starts from, start (floor-relative), direction, run, width, steps.
const STAIRS: Array = [
	["GrandStair_W", 0, Vector3(-4.3, 0.0, -1.9), Vector3(0, 0, -1), 5.6, 2.2, 22],
	["GrandStair_E", 0, Vector3(4.3, 0.0, -1.9), Vector3(0, 0, -1), 5.6, 2.2, 22],
	["CellarStair", -1, Vector3(-10.55, 0.0, -1.00), Vector3(0, 0, 1), 4.25, 1.40, 18],
	["WestStair_Up", 0, Vector3(-8.85, 0.0, 3.05), Vector3(0, 0, -1), 4.25, 1.40, 18],
]

## Legacy ids mapped to current rooms for backwards compatibility.
const LEGACY_ROOM_IDS := {
	"belvedere": "upper_salon",
	"roof": "gallery",
	"reading_room": "library",
	"west_corridor": "living_room",
	"tech_study": "library",
	"meeting_room": "master_office",
	"west_lavatory": "powder_room",
	"west_bath": "powder_room",
	"music_room": "grand_hall",
	"east_corridor": "elevator_hall_f1",
	"wine_room": "cellar",
	"larder": "pantry",
	"prep_room": "pantry",
	"service_corridor": "pantry",
	"storage_room": "pantry",
	"laundry": "tech_laundry",
	"staff_room": "maid_suite_1",
	"staff_bath": "powder_room",
	"upper_west_corridor": "gallery",
	"guest_suite": "guest_suite_1",
	"bedroom_3": "guest_suite_2",
	"guest_bath": "master_bath",
	"studio": "master_office",
	"east_suite": "guest_suite_1",
	"upper_east_corridor": "maids_lounge",
	"family_lounge": "upper_salon",
	"linen_room": "maids_lounge",
	"east_bath": "master_bath",
	"bedroom_5": "maid_suite_2",
}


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
## "" = outside, "#void" = the open double height, "#elevator" = elevator shaft.
static func wall_segments(storey: int) -> Array:
	var cells: Array = [] # [rect, id]
	for r in rooms_on_storey(storey):
		for rr: Rect2 in r[4]:
			cells.append([rr, str(r[0])])
	for v: Rect2 in VOIDS.get(storey, []):
		cells.append([v, "#void"])
	if ELEVATOR_SHAFT.get_area() > 0.0:
		cells.append([ELEVATOR_SHAFT, "#elevator"])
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
