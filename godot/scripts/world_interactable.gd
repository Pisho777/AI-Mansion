class_name WorldInteractable
extends StaticBody3D

const InteractionPrompt := preload("res://scripts/ui/interaction_prompt.gd")

## Interactive 3D prop, furniture anchor, light, or portal in AI MANSION (Godot 4.7).

signal portal_triggered(target_env: String, spawn_pos: Vector3)
signal object_inspected(title: String, detail: String)
signal anchor_activated(anchor_pos: Vector3, facing_dir: String, anim_name: String, title: String)

@export var interact_kind: String = "info" # "portal" | "light" | "anchor" | "info"
@export var title: String = "Objeto"
@export var detail_text: String = ""
@export var target_environment: String = ""
@export var target_spawn: Vector3 = Vector3.ZERO
@export var linked_light: Light3D = null

@export var anchor_local_offset: Vector3 = Vector3.ZERO
@export var anchor_facing: String = "south"
@export var anchor_animation: String = "sitting_south"

func _ready() -> void:
	add_to_group("interactables")

func is_interaction_possible() -> bool:
	if interact_kind == "light" and linked_light == null:
		return false
	if interact_kind == "portal" and target_environment.strip_edges() == "":
		return false
	return true

func get_interact_prompt() -> String:
	match interact_kind:
		"portal":
			return InteractionPrompt.format(title)
		"light":
			return InteractionPrompt.format("Alternar %s" % title)
		"anchor":
			return InteractionPrompt.format(title)
		"storage":
			return InteractionPrompt.format("Consultar %s" % title)
		_:
			return InteractionPrompt.format("Consultar %s" % title)

func interact(_master: Node) -> void:
	if not is_interaction_possible():
		return
	if interact_kind == "portal":
		portal_triggered.emit(target_environment, target_spawn)
	elif interact_kind == "light" and linked_light != null:
		linked_light.visible = not linked_light.visible
		object_inspected.emit(title, "Luz %s." % ("acesa" if linked_light.visible else "apagada"))
	elif interact_kind == "anchor":
		var world_anchor := global_position + (global_transform.basis * anchor_local_offset)
		anchor_activated.emit(world_anchor, anchor_facing, anchor_animation, title)
	else:
		object_inspected.emit(title, detail_text)
