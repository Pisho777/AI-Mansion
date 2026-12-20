class_name EstateLotSign
extends WorldInteractable

## "Lote disponível" sign standing at the border of an available lot (GODOT-LOTS-A).
## Walking up to it and pressing E asks the EstateLotWorld to unlock the lot.

var lot_id: String = ""
var lot_world: Node = null


func _ready() -> void:
	super._ready()
	add_to_group(WorldNameplates.GROUP)


func get_nameplate_info() -> Dictionary:
	return {"name": title, "kind": "sign", "height": 1.62}


func is_interaction_possible() -> bool:
	return lot_world != null and not lot_id.is_empty()


func get_interact_prompt() -> String:
	return InteractionPrompt.format("Desbloquear %s" % title)


func interact(_master: Node) -> void:
	if lot_world != null and lot_world.has_method("request_unlock"):
		lot_world.call("request_unlock", lot_id)
