shader_type spatial;
render_mode cull_disabled, diffuse_lambert, specular_disabled, shadows_disabled;
#include "res://shaders/chibi/chibi_face2d.gdshaderinc"

uniform vec3 inside_color : source_color = vec3(0.50, 0.15, 0.19);
uniform vec3 tongue_color : source_color = vec3(0.95, 0.52, 0.52);
uniform vec4 shapes = vec4(0.0); // smile, open, frown, round
uniform float shape_wavy = 0.0;

varying vec2 pos;

void vertex() {
	pos = face_position(UV, UV2, CUSTOM0, CUSTOM1, shapes, shape_wavy);
}

void fragment() {
	vec3 col = inside_color;
	float tongue = 1.0 - smoothstep(0.92, 1.08, length((pos - vec2(0.0, -0.030)) / vec2(0.019, 0.016)));
	col = mix(col, tongue_color, tongue);
	float teeth = smoothstep(-0.0030, -0.0015, pos.y) * shapes.y * (1.0 - smoothstep(0.016, 0.019, abs(pos.x)));
	col = mix(col, vec3(1.0, 0.98, 0.97), clamp(teeth, 0.0, 1.0));
	ALBEDO = col;
	ROUGHNESS = 1.0;
}

void light() {
	DIFFUSE_LIGHT += LIGHT_COLOR * ATTENUATION * 0.85 / PI;
}
