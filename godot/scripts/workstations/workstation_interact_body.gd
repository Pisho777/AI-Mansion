extends StaticBody3D

## Interaction volume of a WorkstationMonitor (WS-MON-01). The Master's proximity scan
## looks at nodes of the "interactables" group; this body is that node and hands the
## prompt and the interaction to its monitor. It has no collision layer: the desk under
## it already blocks movement, and navigation stays as it was.

var monitor: Node = null


func _ready() -> void:
	add_to_group("interactables")
	add_to_group("workstation_interactables")


func is_interaction_possible() -> bool:
	return monitor != null and is_instance_valid(monitor) and (monitor as Node3D).is_visible_in_tree()


func get_interact_prompt() -> String:
	if monitor != null and monitor.has_method("get_interact_prompt"):
		return str(monitor.call("get_interact_prompt"))
	return ""


func interact(master: Node) -> void:
	if monitor != null and monitor.has_method("interact"):
		monitor.call("interact", master)
