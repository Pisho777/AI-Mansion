class_name NatureProps
extends RefCounted

## Vegetation of the main map (VIS-NAT-01): replaces the old blocky trees with the
## project's nature models in res://assets/models/nature/ (trees, bushes, flowers,
## rocks). Scenes are loaded once and shared by every instance, and only a small set
## of variants is used, so memory stays bounded even with dozens of trees.
##
## Scale: the source models are about 7 to 9 m tall; the mansion storey is 4 m, so
## trees are placed at roughly 0.5 to 0.65 (4 to 6 m), like garden trees next to a
## two-storey house.

const DIR := "res://assets/models/nature/"

## VIS-EXT-01: garden trees, bushes and flowers are our own (OwnFoliage, built by code).
const TREES_GARDEN: Array[String] = ["trees/garden_oak_1", "trees/garden_oak_2", "trees/garden_linden"]
const TREE_BLOSSOM := "trees/blossom_cherry"
const TREES_GROVE: Array[String] = ["trees/pine_1.glb", "trees/pine_3.glb", "trees/common_tree_3.glb"]
const BUSHES: Array[String] = ["bushes/garden_green", "bushes/garden_rose", "bushes/garden_hydrangea"]
const FLOWERS: Array[String] = ["flowers/garden_lavender", "flowers/garden_lily", "flowers/garden_daisy"]
const ROCKS: Array[String] = ["rocks/rock_medium_1.glb", "rocks/rock_medium_2.glb"]

static var _cache: Dictionary = {}


static func _scene(rel: String) -> PackedScene:
	if _cache.has(rel):
		return _cache[rel]
	var path := DIR + rel
	var sc: PackedScene = null
	if ResourceLoader.exists(path):
		sc = load(path) as PackedScene
	else:
		push_warning("Missing nature model: " + path)
	_cache[rel] = sc
	return sc


## Spawns `rel` under `parent`. `trunk` > 0 adds a small trunk collider (radius in m)
## so characters walk around the tree but not into its canopy. Returns the holder or
## null when the model is missing.
static func spawn(parent: Node3D, rel: String, pos: Vector3, yaw_deg: float, s: float, trunk: float = 0.0, node_name: String = "") -> Node3D:
	var own := OwnFoliage.has(rel)
	var sc: PackedScene = null if own else _scene(rel)
	if parent == null or (sc == null and not own):
		return null
	var holder := Node3D.new()
	holder.name = node_name if node_name != "" else rel.get_file().get_basename()
	holder.position = pos
	holder.rotation_degrees.y = yaw_deg
	holder.set_meta("nature_prop", rel)
	parent.add_child(holder)
	var inst: Node3D = OwnFoliage.instance(rel) if own else sc.instantiate() as Node3D
	if inst != null:
		inst.scale = Vector3.ONE * s
		holder.add_child(inst)
		# Trees, bushes and flowers move with the shared wind (VIS-E).
		if not own:
			FoliageWind.apply(inst, FoliageWind.kind_for_path(rel))
	if trunk > 0.0:
		var body := StaticBody3D.new()
		body.name = "TrunkCol"
		var cs := CollisionShape3D.new()
		var shape := CylinderShape3D.new()
		shape.radius = trunk
		shape.height = 2.4
		cs.shape = shape
		body.position = Vector3(0.0, 1.2, 0.0)
		body.add_child(cs)
		holder.add_child(body)
	return holder


static func pick(list: Array[String], rng: RandomNumberGenerator) -> String:
	return list[rng.randi_range(0, list.size() - 1)]


## A garden tree with a trunk collider.
static func tree(parent: Node3D, pos: Vector3, rng: RandomNumberGenerator, grove: bool = false, node_name: String = "") -> Node3D:
	var rel := pick(TREES_GROVE if grove else TREES_GARDEN, rng)
	return spawn(parent, rel, pos, rng.randf_range(0.0, 360.0), rng.randf_range(0.5, 0.65), 0.35, node_name)
