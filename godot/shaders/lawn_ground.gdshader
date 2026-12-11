// Painted soil-and-grass ground under the 3D tufts (VIS-GRASS).
// Same world-space colour field as the blades (painted_lawn.gdshaderinc), a little
// darker and cooler, like the shade inside dense grass, plus brush streaks and small
// light dabs. Between tufts the eye reads one continuous painted lawn, which is what
// makes the field look dense without drawing millions of blades.
shader_type spatial;
render_mode diffuse_burley, specular_disabled;

#include "res://shaders/painted_lawn.gdshaderinc"

uniform vec3 tint : source_color = vec3(1.0);
uniform float under_shade : hint_range(0.3, 1.0) = 0.82;
uniform vec3 soil_color : source_color = vec3(0.42, 0.34, 0.20);

varying vec3 v_world;
varying float v_cloud;

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_cloud = pl_cloud(v_world.xz, TIME * wind_speed);
}

void fragment() {
	vec2 xz = v_world.xz;
	float sunny;
	vec3 col = pl_lawn_color(xz, sunny);
	// Under the tufts: darker, cooler.
	col = mix(col * under_shade, paint_cool * 0.6, 0.12);
	// Brush streaks and dabs of light, like strokes left on the canvas.
	float streak = pl_streaks(xz * 2.4);
	col *= 0.86 + streak * 0.30;
	float dab = smoothstep(0.80, 0.92, pl_noise(xz * 3.1 + vec2(5.0, 1.0)));
	col = mix(col, mix(paint_light, paint_sun, sunny), dab * 0.35);
	// A few worn soil spots peek through.
	float worn = smoothstep(0.76, 0.86, pl_fbm(xz * 0.35 + vec2(90.0, -12.0)));
	col = mix(col, soil_color, worn * 0.45);
	ALBEDO = col * tint;
	ROUGHNESS = 0.95;
}

void light() {
	pl_light(NORMAL, LIGHT, LIGHT_COLOR, ATTENUATION, v_cloud, 0.0, VIEW, ALBEDO, LIGHT_IS_DIRECTIONAL, DIFFUSE_LIGHT);
}
