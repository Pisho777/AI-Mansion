shader_type spatial;
// Soft contact shadow under characters (VIS-UI-04): radial falloff, no hard edge.
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;

uniform float strength : hint_range(0.0, 1.0) = 0.5;
uniform vec3 tint : source_color = vec3(0.04, 0.03, 0.08);

void fragment() {
	vec2 d = UV * 2.0 - 1.0;
	float r = length(d);
	float core = 1.0 - smoothstep(0.0, 1.0, r);
	ALBEDO = tint;
	ALPHA = clamp(core * core * strength, 0.0, 1.0);
}
