extends Node3D
## Maids walking the paths of the world map mock-up: load test (key M in the viewer).

const VisualScript := preload("res://scripts/characters/chibi_model_visual.gd")

var land: Node3D
var maids: Array = [] # [visual, path id, metres, direction]


func fill(n: int) -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	var looks := ModuleLibrary.presets_in("maid")
	if looks.is_empty():
		looks = ["maid_classica"]
	var roads: Array = ["frente", "estrada", "oeste", "sede_frente", "muro_leste", "passeio", "mirante", "portao_leste", "volta_quiosque", "lago", "sede_entrada", "cachoeira"]
	var crowd := CrowdLod.new()
	add_child(crowd)
	var rng := RandomNumberGenerator.new()
	rng.seed = 40
	for i in n:
		var v := VisualScript.new() as ChibiModelVisual
		var look := CharacterLook.preset(looks[i % looks.size()])
		if not v.setup("modular", {"look": look, "height_m": look.height_m}, null):
			push_error("maid setup failed")
			return
		add_child(v)
		var id: String = roads[i % roads.size()]
		var total: float = land.grades[id].run[land.grades[id].run.size() - 1]
		if id == "estrada":
			total = 70.0
		maids.append([v, id, rng.randf() * total, 1.0 if rng.randf() < 0.5 else -1.0, total, rng.randf_range(-0.6, 0.6)])
		v.play("walk", true)
		crowd.watch(v)
	print("maids ", maids.size(), " looks ", looks)


func _process(delta: float) -> void:
	for m: Array in maids:
		m[2] += m[3] * delta * 1.1
		if m[2] <= 0.0 or m[2] >= m[4]:
			m[3] = -m[3]
			m[2] = clampf(m[2], 0.0, m[4])
		var a: Array = land.grades[m[1]].at(m[2])
		var p: Vector2 = a[0] + a[1] * m[5]
		var d: Vector2 = Vector2(a[1].y, -a[1].x) * m[3]
		m[0].position = Vector3(p.x, a[2] + 0.02, p.y)
		m[0].face_world_vector(Vector3(d.x, 0, d.y))
