shader_type spatial;
// Lashes, brows, lid folds and lip lines: one tone, only the light level of the world.
render_mode cull_disabled, diffuse_lambert, specular_disabled, shadows_disabled;

uniform vec3 base_color : source_color = vec3(0.17, 0.10, 0.18);

void fragment() {
	ALBEDO = base_color;
	ROUGHNESS = 1.0;
}

void light() {
	DIFFUSE_LIGHT += LIGHT_COLOR * ATTENUATION * 0.8 / PI;
}
