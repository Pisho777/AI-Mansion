class_name LocomotionAnimator
extends RefCounted

## Plays what CharacterMotor says the body is doing (LOCO-01). One table for the Master and
## for every AI; the pace of the clip itself follows the real speed in ChibiModelVisual.

const STATE_ANIM := {
	CharacterMotor.State.JUMPING: "jumping",
	CharacterMotor.State.FALLING: "falling",
	CharacterMotor.State.LANDING: "landing",
	CharacterMotor.State.CLIMBING: "climbing_out",
	CharacterMotor.State.SWIMMING: "swimming",
	CharacterMotor.State.FLOATING: "swimming_idle",
}


## `heading` is where the character wants to go (zero keeps the last direction).
static func apply(body: Character2DIn3D, motor: CharacterMotor, heading: Vector3) -> void:
	var vis := body.chibi_visual
	if vis != null:
		vis.steer_dir = heading
		vis.slow_gait = motor.state == CharacterMotor.State.SLOW_WALKING
	var moving := motor.state in [CharacterMotor.State.SLOW_WALKING, CharacterMotor.State.WALKING, CharacterMotor.State.RUNNING]
	if STATE_ANIM.has(motor.state):
		var anim: String = STATE_ANIM[motor.state]
		if body.has_visual_animation(anim):
			# A second jump starts the clip again.
			body.play_named_animation(anim, motor.take_restart() and body.current_anim_id == anim)
			return
	body.play_directional_animation(moving)
