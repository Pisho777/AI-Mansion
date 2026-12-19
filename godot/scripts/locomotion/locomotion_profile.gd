class_name LocomotionProfile
extends Resource

## Numbers of the character motor (LOCO-01). Every phase of the movement has its own
## parameter, in m/s and m/s², so one can be tuned without touching the others.

@export_group("Speeds")
@export var slow_speed: float = 0.75
@export var walk_speed: float = 1.70
@export var run_speed: float = 4.00

@export_group("Ground")
## Rest -> walk.
@export var ground_accel: float = 6.5
## From the walking speed up to the running speed.
@export var run_accel: float = 5.0
## Keys released: until it stops.
@export var ground_decel: float = 9.0
## Still moving, but towards a slower pace (run -> walk -> slow walk).
@export var pace_decel: float = 6.0
## How fast the speed across the wanted direction dies: the grip in a curve.
@export var turn_grip: float = 14.0

@export_group("Air")
@export var air_accel: float = 5.0
@export var air_decel: float = 1.2
@export var gravity_up: float = 17.0
@export var gravity_down: float = 24.0
@export var max_fall_speed: float = 16.0

@export_group("Jump")
@export var can_jump: bool = false
## Space held until the top, and the cut that a quick tap leaves.
@export var jump_height: float = 0.95
@export var jump_cut_speed: float = 1.9
@export var jump_min_hold: float = 0.05
@export var coyote_time: float = 0.10
@export var jump_buffer: float = 0.12

@export_group("Steps")
@export var step_height: float = 0.32

@export_group("Water")
@export var swim_speed: float = 1.15
@export var swim_fast_speed: float = 1.65
@export var swim_slow_speed: float = 0.60
@export var swim_accel: float = 2.2
@export var swim_drag: float = 1.5
## Share of the speed left when wading with the water at swimming depth.
@export var wade_factor: float = 0.45


func speed_for(pace: int) -> float:
	match pace:
		CharacterMotor.Pace.SLOW:
			return slow_speed
		CharacterMotor.Pace.RUN:
			return run_speed
	return walk_speed


func swim_speed_for(pace: int) -> float:
	match pace:
		CharacterMotor.Pace.SLOW:
			return swim_slow_speed
		CharacterMotor.Pace.RUN:
			return swim_fast_speed
	return swim_speed


static func for_master() -> LocomotionProfile:
	var p := LocomotionProfile.new()
	p.can_jump = true
	return p


static func for_npc() -> LocomotionProfile:
	return LocomotionProfile.new()
