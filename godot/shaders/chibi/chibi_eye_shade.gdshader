shader_type spatial;
// Shadow of the upper lid over the eye: multiplies whatever is behind it.
render_mode unshaded, blend_mul, cull_disabled, depth_draw_never, shadows_disabled, fog_disabled;

uniform vec3 shade : source_color = vec3(0.70, 0.66, 0.82);

void fragment() {
	ALBEDO = shade;
}
