extends SceneTree
## Throwaway mock-up of the world map (docs/arte/mapa-mundo). Not used by the game. Needs an
## off-screen window (temporary override.cfg, see capture_exterior.gd).
## Args after "--": out dir, storey, width, height, shots (geral norte ponte lago).
var world: Node3D
var stone: Material
var cobble: Material
var wall: Material
var kerb: Material
const FACE := {"geral": [Vector3(22, 0, 3), 104.0, 26.0, 47.0]}

func _init() -> void:
	_run.call_deferred()

func _mat(n: String) -> Material:
	var m := world.find_child(n, true, false)
	if m is MeshInstance3D:
		return m.material_override if m.material_override else m.get_active_material(0)
	for c in m.find_children("*", "MeshInstance3D", true, false):
		return c.material_override if c.material_override else c.get_active_material(0)
	return null

func box(c: Vector3, s: Vector3, m: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var b := BoxMesh.new()
	b.size = s
	mi.mesh = b
	mi.material_override = m
	mi.position = c
	world.add_child(mi)
	return mi

func slab(r: Rect2, m: Material, top := 0.02) -> void:
	box(Vector3(r.get_center().x, top - 0.15, r.get_center().y), Vector3(r.size.x, 0.3, r.size.y), m)

func prop(path: String, p: Vector3, yaw := 0.0, s := 1.0) -> void:
	var n := (load("res://assets/models/" + path) as PackedScene).instantiate() as Node3D
	n.position = p
	n.rotation_degrees.y = yaw
	n.scale = Vector3.ONE * s
	world.add_child(n)

## Stone bridge along X, centred at c, half length hl, half width hw.
func bridge(c: Vector3, hl: float, hw: float) -> void:
	var n := 44
	for i in n:
		var x := lerpf(-hl, hl, (i + 0.5) / n)
		var w := 2.0 * hl / n + 0.01
		var top := 0.03 + 1.05 * pow(cos(x / hl * PI * 0.5), 1.3)
		var o := 2.9
		var bot := -1.6 if absf(x) > o else -0.9 + 1.45 * sqrt(1.0 - x * x / (o * o))
		box(c + Vector3(x, (top + bot) * 0.5 - 0.03, 0), Vector3(w, top - bot - 0.06, hw * 2.0), wall)
		box(c + Vector3(x, top - 0.02, 0), Vector3(w, 0.08, hw * 2.0 - 0.7), stone)
		for side: float in [-1.0, 1.0]:
			box(c + Vector3(x, top + 0.35, side * (hw - 0.2)), Vector3(w, 0.8, 0.4), wall)
			box(c + Vector3(x, top + 0.80, side * (hw - 0.2)), Vector3(w, 0.12, 0.56), kerb)
	for ex: float in [-hl, hl]:
		for side: float in [-1.0, 1.0]:
			box(c + Vector3(ex, 0.8, side * (hw - 0.2)), Vector3(0.9, 1.7, 0.9), wall)
			box(c + Vector3(ex, 1.7, side * (hw - 0.2)), Vector3(1.1, 0.16, 1.1), kerb)

func _run() -> void:
	var a := OS.get_cmdline_user_args()
	var m := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	m.set("_persist_state_enabled", false)
	m.set("_persist_graphics_enabled", false)
	root.add_child(m)
	await process_frame
	DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
	DisplayServer.window_set_size(Vector2i(1600, 1000))
	DisplayServer.window_set_position(Vector2i(-20000, -20000))
	m.set("day_night_cycle_enabled", false)
	m.set("time_of_day_hours", 15.6)
	m.call("_apply_day_night_lighting")
	await create_timer(1.0).timeout
	var vp: SubViewport = m.get("sub_viewport")
	world = vp.get_child(0)
	stone = _mat("CityAve_Roadway"); cobble = _mat("Alameda_Spine"); kerb = _mat("CityAve_Kerb_N"); wall = cobble
	m.get("smart_walls").call("set_manual_storey", int(a[1]))
	for n in ["LotPreview", "LotBorders"]:
		(world.find_child(n, true, false) as Node3D).visible = false
	for c in world.find_child("LotGround", true, false).find_children("*", "MeshInstance3D", true, false):
		c.visible = false
	for b in world.find_child("GrassField", true, false).get_children():
		if str(b.name).begins_with("GrassBlock_"):
			var k := str(b.name).trim_prefix("GrassBlock_").split("_")
			if int(k[0]) < -1 or int(k[0]) > 7 or int(k[1]) < 0 or int(k[1]) > 4:
				b.visible = false
	for n in ["MasterPlayer", "HermesAgent", "ClaraSimAgent", "Pet_biscoito", "Pet_pipoca"]:
		var q := world.find_child(n, true, false) as Node3D
		if q: q.visible = false

	var rv = load("res://tests/mockup_world_river.gd").new()
	rv.cuts = WorldLevels.get_building_footprints()
	print("cuts ", rv.cuts)
	rv.cuts.append(Rect2(-9, -21.5, 18, 6))
	rv.keep = [Rect2(-30, -24, 108, 64), Rect2(-95, 29, 65, 12), Rect2(78, 29, 60, 12), Rect2(34, -29.6, 6, 6), Rect2(29.5, -29.5, 15, 7), Rect2(33.5, 40, 7, 16), Rect2(43, -30, 11, 10)] as Array[Rect2]
	world.add_child(rv)

	# Alameda goes on north to the falls, and south to the lake.
	slab(Rect2(35, -24, 4, 13.6), cobble)
	slab(Rect2(30, -29, 14, 6), cobble, 0.03)
	for x: float in [30.0, 44.0]:
		box(Vector3(x, 0.3, -26), Vector3(0.4, 0.7, 6.4), wall)
	for sx: float in [-1.0, 1.0]:
		box(Vector3(37 + sx * 4.6, 0.3, -29), Vector3(5.2, 0.7, 0.4), wall)
	prop("garden_gazebo.glb", Vector3(49.5, 0, -25.5), 0.0)
	slab(Rect2(44, -26.6, 4, 2.0), cobble)
	prop("bench_garden.glb", Vector3(33, 0.03, -26.5), 180)
	prop("bench_garden.glb", Vector3(41, 0.03, -26.5), 180)
	slab(Rect2(35, 40, 4, 9), cobble)
	slab(Rect2(31, 48, 12, 5), cobble, 0.03)
	var wood := StandardMaterial3D.new()
	wood.albedo_color = Color(0.45, 0.29, 0.17)
	for i in 16:
		box(Vector3(37, 0.05, 53.2 + i * 0.4), Vector3(2.6, 0.12, 0.34), wood)
	for i in 4:
		for sx: float in [-1.2, 1.2]:
			box(Vector3(37 + sx, -0.4, 53.4 + i * 1.9), Vector3(0.2, 1.8, 0.2), wood)
	# The avenue goes on west over the river to the gate of the world.
	for r: Array in [[-36.0, 6.0], [-95.0, 47.0], [78.0, 60.0]]:
		slab(Rect2(r[0], 30, r[1], 1.6), cobble, 0.022)
		slab(Rect2(r[0], 31.5, r[1], 7), stone, 0.012)
		slab(Rect2(r[0], 38.4, r[1], 1.6), cobble, 0.022)
	bridge(Vector3(-42, 0, 35), 6.1, 4.4)
	var gate := world.find_child("AutoGate_South", true, false) as Node3D
	for side: float in [-1.0, 1.0]:
		var pl := gate.get_node("Pillar_L").duplicate() as Node3D
		pl.position = Vector3(-53, 0, 35 + side * 4.6)
		pl.scale = Vector3.ONE * 1.5
		world.add_child(pl)
	for p: Array in [[34, -15], [40, -21], [31, -23.6], [43, -23.6], [34.4, 44], [39.6, 44], [31.6, 52.4], [42.4, 52.4], [-34, 29.6], [-34, 40.4], [-50, 29.6], [-50, 40.4], [-58, 29.6], [-58, 40.4]]:
		prop("streetlamp.glb", Vector3(p[0], 0, p[1]))

	var env := (world.find_child("WorldEnvironment", true, false) as WorldEnvironment).environment
	env.fog_enabled = false
	vp.size = Vector2i(int(a[2]), int(a[3]))
	(vp.get_parent() as SubViewportContainer).stretch = false
	vp.size = Vector2i(int(a[2]), int(a[3]))
	var c := Camera3D.new()
	vp.add_child(c)
	c.projection = Camera3D.PROJECTION_ORTHOGONAL
	c.far = 340
	var sun := world.find_child("DirectionalLight3D", true, false) as DirectionalLight3D
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	sun.directional_shadow_max_distance = 330.0
	sun.shadow_bias = 0.05
	RenderingServer.directional_shadow_atlas_set_size(8192, true)
	var shots := {"geral": [Vector3(20, 0, 5), 110.0, 24.0, 48.0], "norte": [Vector3(37, 0, -30), 42.0, 24.0, 42.0], "ponte": [Vector3(-42, 0, 35), 34.0, 24.0, 42.0], "lago": [Vector3(38, 0, 52), 40.0, 24.0, 45.0]}
	for i in range(4, a.size()):
		var s: Array = shots[a[i]]
		c.size = s[1]
		var y := deg_to_rad(s[2]); var p := deg_to_rad(s[3])
		c.look_at_from_position(s[0] + Vector3(sin(y) * cos(p), sin(p), cos(y) * cos(p)) * 220.0, s[0])
		c.make_current()
		await create_timer(1.2).timeout
		await RenderingServer.frame_post_draw
		vp.get_texture().get_image().save_png(a[0] + "/" + a[i] + a[1] + ".png")
		# label anchors
		for l: Array in [["casa", Vector3(-9,8,-12)], ["sede", Vector3(74,4,-6)], ["cachoeira", Vector3(37,3,-42)], ["mirante", Vector3(37,0,-26)], ["ponte", Vector3(-42,1,35)], ["lago", Vector3(39,0,59)], ["rio", Vector3(-42,0,0)], ["portal", Vector3(-53,2,30.4)], ["alameda", Vector3(37,0,5)], ["avenida", Vector3(10,0,35)]]:
			if a[i] == "geral": print("LBL ", l[0], " ", c.unproject_position(l[1]))
	quit()
