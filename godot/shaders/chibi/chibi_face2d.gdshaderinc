// 2D position of a facial vertex after its blendshapes (scripts/art/modular3d/face.py):
// UV = rest position, UV2 / CUSTOM0 / CUSTOM1 = how far each of the five shapes moves it.
const float FACE_SCALE = 4.0;

vec2 face_uv(vec2 uv) {
	return vec2(uv.x - 0.5, 0.5 - uv.y) / FACE_SCALE;
}

vec2 face_position(vec2 uv, vec2 d0, vec4 d12, vec4 d34, vec4 w, float w4) {
	return face_uv(uv) + face_uv(d0) * w.x + face_uv(d12.xy) * w.y + face_uv(d12.zw) * w.z
			+ face_uv(d34.xy) * w.w + face_uv(d34.zw) * w4;
}
