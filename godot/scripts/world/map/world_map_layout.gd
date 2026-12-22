class_name WorldMapLayout
extends RefCounted

## Where everything is on the main map (WORLD-MAP-01): mansion, office on the other bank of
## the river, bridge, lookout, falls, lake. Data and questions about places; WorldLand makes
## the land, WorldMap puts it in the game. Metres, +X east, +Z south.

const FALLS := Vector2(66.0, -78.0)
const HILL := Vector2(-20.0, -46.0)
const KIOSK := Vector2(84.0, 31.5)
const BRIDGE := Vector2(57.0, 12.0)
const BRIDGE_YAW := 11.4
const PIER := Rect2(73.2, 53.8, 3.6, 15.4)
const LAKE := Vector2(66.0, 54.0)

## Level ground around the two houses: gardens, and the only places to build.
const MANSION_YARD := Rect2(-30.6, -24.8, 61.2, 55.2)
const OFFICE_YARD := Rect2(85.2, -29.0, 34.2, 32.4)

## Where the paths of the map run into the yards.
const YARD_PATHS: Array[Rect2] = [
	Rect2(-3.4, 29.4, 6.8, 1.0), Rect2(29.4, 0.5, 1.2, 3.2), Rect2(-30.6, -1.5, 1.2, 3.0),
	Rect2(101.0, 1.7, 4.0, 1.7), Rect2(85.2, -9.0, 1.6, 3.0),
]

## Picture of the whole map as it was drawn: axes on the ground and size in metres.
const ACROSS := Vector2(0.91355, -0.40674)
const DOWN := Vector2(0.40674, 0.91355)
const PICTURE := Vector2(194.6, 163.8)
const CORNER := Vector2(-60.74, -61.10)
## Walkable part of the picture, 0..1 across and down.
const PLAY := Rect2(0.03, 0.05, 0.94, 0.93)

const PLACES := [
	["bridge", "Ponte do Rio", Vector2(57, 12), 21.0],
	["lookout", "Mirante", Vector2(-20, -46), 8.0],
	["falls", "Cachoeira", Vector2(73, -62), 20.0],
	["kiosk", "Quiosque do Lago", Vector2(84, 31.5), 9.0],
	["pier", "Píer", Vector2(75, 64), 12.0],
	["river_view", "Belvedere do Rio", Vector2(45.8, -39.6), 7.0],
	["office_plaza", "Praça do Escritório", Vector2(103, 9.5), 8.0],
	["entrance", "Entrada da Propriedade", Vector2(-0.5, 36.5), 9.0],
	["lookout", "Trilha do Mirante", Vector2(-20, -46), 24.0],
	["lake", "Lago", Vector2(66, 54), 30.0],
]


static func yards() -> Array[Rect2]:
	return [MANSION_YARD, OFFICE_YARD]


static func in_yard(p: Vector2, margin: float = 0.0) -> bool:
	return MANSION_YARD.grow(margin).has_point(p) or OFFICE_YARD.grow(margin).has_point(p)


static func on_picture(p: Vector2) -> Vector2:
	return (Vector2(p.dot(ACROSS), p.dot(DOWN)) - CORNER) / PICTURE


static func from_picture(s: Vector2) -> Vector2:
	var q := CORNER + s * PICTURE
	return ACROSS * q.x + DOWN * q.y


static func is_walkable_area(p: Vector2) -> bool:
	return PLAY.has_point(on_picture(p))


## Nearest point inside the walkable part.
static func clamp_point(p: Vector2) -> Vector2:
	var s := on_picture(p)
	if PLAY.has_point(s):
		return p
	return from_picture(s.clamp(PLAY.position, PLAY.end))


static func place_id(p: Vector2) -> String:
	for q: Array in PLACES:
		if p.distance_to(q[2]) <= float(q[3]):
			return str(q[0])
	return "wood"


static func place_name(p: Vector2) -> String:
	for q: Array in PLACES:
		if p.distance_to(q[2]) <= float(q[3]):
			return str(q[1])
	return "Bosque" if p.x < 57.0 else "Bosque da Outra Margem"


## Every path of the map. Ends always meet another path, a place or the bridge.
static func network() -> PathNetwork:
	var n := PathNetwork.new(Rect2(-72, -72, 208, 232))
	n.styles["mirante"] = PathStyle.preset("flagstone", {"stone_size": 0.5, "rotation": 25.0, "softness": 0.14, "irregularity": 0.2})
	n.styles["quiosque"] = PathStyle.preset("plaza", {"stone_size": 0.46, "rotation": 40.0})
	var put := func(id: String, points: Array, width: float, style: String, more: Dictionary = {}) -> void:
		var p := {"points": points, "width": width, "style": style, "seed": id.hash() % 1000}
		p.merge(more, true)
		n.put(id, p)
	var place := func(id: String, x: float, z: float, r: float, style: String) -> void:
		n.put(id, {"kind": "area", "points": [[x, z]], "radius": r, "style": style})
	# From the front gate to the city.
	put.call("estrada", [[0, 28.5], [-0.6, 36], [-3, 48], [-10, 62], [-18, 77], [-24, 92], [-31, 110], [-38, 130], [-50, 164]], 6.4, "road")
	place.call("largo_entrada", -0.5, 36.5, 5.2, "road")
	# House to bridge, along the front and from the east gate.
	put.call("frente", [[-1, 37], [8, 42.0], [18, 41.5], [27, 36], [33, 26], [37.4, 16.0]], 3.4, "flagstone")
	put.call("portao_leste", [[29.6, 2.0], [32.5, 2.6], [35.0, 7.0], [36.6, 15.5]], 2.8, "flagstone")
	place.call("ponte_oeste", 36.4, 16.2, 4.7, "flagstone")
	put.call("ponte_entrada_o", [[34.5, 16.6], [40.4, 15.3]], 7.0, "flagstone", {"wobble": 0.0})
	# West side: from the entrance to the west gate.
	put.call("oeste", [[-2, 38], [-16, 38.5], [-32, 34], [-43, 23], [-43, 9], [-37, 1.5], [-29.8, 0]], 2.6, "flagstone")
	# Lookout: down in three flights around the hill, then to the river and the east gate.
	var hill: Array = []
	for q: Array in [[150, 4.6], [150, 9.0], [125, 10.5], [95, 12.5], [65, 15.0], [35, 17.5], [10, 20.5]]:
		var a := deg_to_rad(float(q[0]))
		hill.append([-20.0 + cos(a) * float(q[1]), -46.0 + sin(a) * float(q[1])])
	put.call("mirante", hill, 2.2, "mirante", {"wobble": 0.04})
	place.call("topo_mirante", -20, -46, 5.4, "mirante")
	put.call("passeio", [hill[6], [5, -40.5], [12, -38.5], [20, -35], [29, -33.5], [38, -35], [44.6, -38.8]], 2.4, "flagstone")
	place.call("mirante_rio", 45.8, -39.6, 2.9, "flagstone")
	put.call("muro_leste", [[29, -33.5], [33.4, -27], [34.6, -12], [34.0, -2], [32.6, 2.6]], 2.4, "flagstone")
	# East side of the river: the office, all the way around it, and the falls.
	place.call("ponte_leste", 77.6, 7.8, 4.7, "flagstone")
	put.call("ponte_entrada_l", [[73.6, 8.7], [79.5, 7.4]], 7.0, "flagstone", {"wobble": 0.0})
	put.call("sede_frente", [[78, 8], [86, 10.0], [94, 14.0], [103, 15.6], [113, 14.6], [121, 8.5], [123.5, -5], [122.6, -20], [119.0, -31.0], [108, -34.4], [95, -33.6], [86.5, -31.5], [82, -22], [80, -10], [78.4, 6]], 3.2, "flagstone")
	put.call("sede_oeste", [[86.4, -7.5], [83.0, -7.7], [79.6, -9.2]], 2.6, "flagstone")
	put.call("sede_entrada", [[103, 1.8], [103, 15.6]], 3.8, "flagstone", {"wobble": 0.03})
	place.call("largo_sede", 103, 9.5, 5.2, "plaza")
	put.call("cachoeira", [[80.6, -14], [75, -26], [72.8, -38], [73.4, -50], [76, -58]], 1.7, "trail")
	place.call("mirante_queda", 76.2, -58.6, 2.8, "flagstone")
	# Lake: kiosk with its ring, and the pier joined to the road by a trail in the wood.
	put.call("lago", [[80, 9.5], [83.2, 17], [84, 24.8]], 2.4, "flagstone")
	var ring: Array = []
	for i in 8:
		ring.append([84.0 + cos(TAU * i / 8.0 - PI * 0.5) * 6.4, 31.5 + sin(TAU * i / 8.0 - PI * 0.5) * 6.4])
	put.call("volta_quiosque", ring, 1.8, "quiosque", {"closed": true})
	put.call("quiosque_entrada", [[84, 25], [84, 31]], 2.2, "quiosque")
	place.call("quiosque", 84, 31.5, 4.0, "quiosque")
	put.call("pier", [[75, 68.4], [73, 73.2], [63, 78], [46, 82.5], [28, 84], [10, 85], [-6, 83.5], [-19.5, 79]], 2.0, "trail")
	place.call("largo_pier", 75, 69.6, 2.6, "flagstone")
	return n
