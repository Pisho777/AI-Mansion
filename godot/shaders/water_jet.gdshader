// Falling water of the fountain jets and plumes (VIS-E): bright streaks that run down
// the jet mesh, a soft see-through body and a gentle wobble. Uses model-space height
// so no UVs are needed on the imported mesh.
shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_disabled, diffuse_burley, specular_schlick_ggx;

uniform vec3 water_color : source_color = vec3(0.55, 0.90, 0.97);
uniform vec3 streak_color : source_color = vec3(0.96, 1.0, 1.0);
uniform float alpha = 0.72;
uniform float flow_speed = 1.6;
// Model-space Y range of the jet, to run the streaks from top to bottom.
uniform float y_min = 0.0;
uniform float y_max = 1.0;

varying vec3 v_local;

float hash11(float p) {
	return fract(sin(p * 127.1) * 43758.5453);
}

void vertex() {
	v_local = VERTEX;
	float wob = sin(TIME * 7.0 + VERTEX.y * 12.0) * 0.006;
	VERTEX.x += wob;
	VERTEX.z += wob * 0.7;
}

void fragment() {
	float h = clamp((v_local.y - y_min) / max(0.01, y_max - y_min), 0.0, 1.0);
	float ang = atan(v_local.z, v_local.x);
	// Streaks: lanes around the jet, each scrolling down at its own pace.
	float lane = floor(ang * 6.0);
	float speed = flow_speed * (0.8 + hash11(lane) * 0.6);
	float s = fract(h * 3.0 + TIME * speed + hash11(lane + 3.0));
	float streak = smoothstep(0.0, 0.15, s) * smoothstep(0.55, 0.2, s);
	vec3 col = mix(water_color, streak_color, streak * 0.75);
	ALBEDO = col;
	EMISSION = streak_color * streak * 0.25;
	ROUGHNESS = 0.1;
	SPECULAR = 0.6;
	ALPHA = clamp(alpha * (0.75 + streak * 0.35), 0.0, 1.0);
}
