shader_type spatial;
// Inverted hull line of the modular characters (next_pass). Same hide rule as the skin.
render_mode cull_front, unshaded, shadows_disabled, fog_disabled;

uniform vec3 line_color : source_color = vec3(0.30, 0.18, 0.24);
uniform float width = 0.0016;
// How far the hull steps back from the camera: shallow creases (knees, lids) draw no line.
uniform float step_back = 0.006;
uniform int hide_mask = 0;
uniform bool is_skin = false;

varying float drawn;

void vertex() {
	drawn = is_skin ? COLOR.b : 1.0; // the head paints where it has no line
	vec3 to_camera = normalize((inverse(MODELVIEW_MATRIX) * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
	VERTEX += NORMAL * width * drawn - to_camera * step_back;
}

void fragment() {
	if (drawn < 0.1 || (is_skin && ((hide_mask >> int(floor(UV2.x * 16.0))) & 1) == 1)) {
		discard;
	}
	ALBEDO = line_color;
}
