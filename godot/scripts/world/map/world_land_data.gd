class_name WorldLandData
extends Resource

## What tools/bake_world_land.gd calculated about the land (WORLD-MAP-01): heights and the
## place of every plant and rock. The game only reads it, so the map opens fast.
## After a change in WorldMapLayout or WorldLandMaker, bake again; a test compares `key`.

const PATH := "res://assets/world_map/land.res"
const X0 := -96.0
const X1 := 180.0
const Z0 := -128.0
const Z1 := 128.0
const GRID := 0.6
const NX := 461
const NZ := 427
const FLOATS := 8 # per place: x, y, z, yaw, tilt x, tilt z, width, height

@export var key := ""
@export var heights: PackedFloat32Array
@export var above: PackedFloat32Array # metres over the water beside the point
@export var past: PackedFloat32Array # metres from the shoreline, negative in the water
@export var places: Dictionary = {} # kind -> PackedFloat32Array
@export var tones: Dictionary = {} # kind -> PackedColorArray

static var _loaded: WorldLandData


static func get_data() -> WorldLandData:
	if _loaded == null:
		_loaded = load(PATH) as WorldLandData
	return _loaded


func grid(data: PackedFloat32Array, p: Vector2) -> float:
	var fx := clampf((p.x - X0) / GRID, 0.0, NX - 1.001)
	var fz := clampf((p.y - Z0) / GRID, 0.0, NZ - 1.001)
	var ix := int(fx)
	var iz := int(fz)
	var q := iz * NX + ix
	return lerpf(lerpf(data[q], data[q + 1], fx - ix), lerpf(data[q + NX], data[q + NX + 1], fx - ix), fz - iz)


func height(p: Vector2) -> float:
	return grid(heights, p)


func transforms(kind: String) -> Array[Transform3D]:
	var d: PackedFloat32Array = places[kind]
	var out: Array[Transform3D] = []
	out.resize(d.size() / FLOATS)
	for i in out.size():
		var q := i * FLOATS
		out[i] = Transform3D(Basis.from_euler(Vector3(d[q + 4], d[q + 3], d[q + 5])).scaled_local(Vector3(d[q + 6], d[q + 7], d[q + 6])), Vector3(d[q], d[q + 1], d[q + 2]))
	return out
