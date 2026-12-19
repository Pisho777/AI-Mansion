"""Cliente minimo do ComfyUI local para o Canal A.
  python comfy.py imagem --prompt "..." --out img.png [--seed 1] [--w 1920 --h 1088]
  python comfy.py video  --img img.png --prompt "..." --out clip.mp4 [--w 832 --h 480 --frames 81]
"""
import argparse, json, shutil, time, urllib.request, uuid, os
URL = os.environ.get("COMFY_URL", "http://127.0.0.1:8199")
BASE = os.environ.get("COMFY_DIR", os.path.dirname(os.path.abspath(__file__)))  # pasta com input/ e output/ do ComfyUI
NEG_WAN = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

def post(graph):
    req = urllib.request.Request(URL + "/prompt", json.dumps({"prompt": graph, "client_id": str(uuid.uuid4())}).encode(), {"Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(req))["prompt_id"]
    except urllib.error.HTTPError as e:
        raise SystemExit(e.read().decode()[:3000])

def wait(pid):
    while True:
        h = json.load(urllib.request.urlopen(f"{URL}/history/{pid}"))
        if pid in h:
            st = h[pid]["status"]
            if st["status_str"] != "success":
                raise SystemExit(json.dumps(st, indent=1)[-3000:])
            for o in h[pid]["outputs"].values():
                for k in ("images", "video", "gifs"):
                    for f in o.get(k, []):
                        return os.path.join(BASE, "output", f["subfolder"], f["filename"])
            raise SystemExit("sem saida")
        time.sleep(1)

def n(t, **i): return {"class_type": t, "inputs": i}

def imagem(a):
    return {
        "1": n("UNETLoader", unet_name="z_image_turbo_bf16.safetensors", weight_dtype="default"),
        "2": n("CLIPLoader", clip_name="qwen_3_4b.safetensors", type="lumina2", device="default"),
        "3": n("VAELoader", vae_name="ae.safetensors"),
        "4": n("CLIPTextEncode", clip=["2", 0], text=a.prompt),
        "5": n("ConditioningZeroOut", conditioning=["4", 0]),
        "6": n("EmptySD3LatentImage", width=a.w, height=a.h, batch_size=1),
        "7": n("ModelSamplingAuraFlow", model=["1", 0], shift=3.0),
        "8": n("KSampler", model=["7", 0], seed=a.seed, steps=a.steps or 8, cfg=1.0, sampler_name="res_multistep", scheduler="simple", positive=["4", 0], negative=["5", 0], latent_image=["6", 0], denoise=1.0),
        "9": n("VAEDecode", samples=["8", 0], vae=["3", 0]),
        "10": n("SaveImage", images=["9", 0], filename_prefix="canal_a/img"),
    }

def video(a):
    name = f"{uuid.uuid4().hex}.png"
    shutil.copy(a.img, os.path.join(BASE, "input", name))
    s = a.steps or 4
    g = {
        "1": n("UNETLoader", unet_name="wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors", weight_dtype="default"),
        "2": n("UNETLoader", unet_name="wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors", weight_dtype="default"),
        "3": n("LoraLoaderModelOnly", model=["1", 0], lora_name="wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors", strength_model=1.0),
        "4": n("LoraLoaderModelOnly", model=["2", 0], lora_name="wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors", strength_model=1.0),
        "5": n("ModelSamplingSD3", model=["3", 0], shift=5.0),
        "6": n("ModelSamplingSD3", model=["4", 0], shift=5.0),
        "7": n("CLIPLoader", clip_name="umt5_xxl_fp8_e4m3fn_scaled.safetensors", type="wan", device="default"),
        "8": n("VAELoader", vae_name="wan_2.1_vae.safetensors"),
        "9": n("CLIPTextEncode", clip=["7", 0], text=a.prompt),
        "10": n("CLIPTextEncode", clip=["7", 0], text=NEG_WAN),
        "11": n("LoadImage", image=name),
        "12": n("WanImageToVideo", positive=["9", 0], negative=["10", 0], vae=["8", 0], width=a.w, height=a.h, length=a.frames, batch_size=1, start_image=["11", 0]),
        "13": n("KSamplerAdvanced", model=["5", 0], add_noise="enable", noise_seed=a.seed, steps=s, cfg=1.0, sampler_name="euler", scheduler="simple", positive=["12", 0], negative=["12", 1], latent_image=["12", 2], start_at_step=0, end_at_step=s // 2, return_with_leftover_noise="enable"),
        "14": n("KSamplerAdvanced", model=["6", 0], add_noise="disable", noise_seed=0, steps=s, cfg=1.0, sampler_name="euler", scheduler="simple", positive=["12", 0], negative=["12", 1], latent_image=["13", 0], start_at_step=s // 2, end_at_step=10000, return_with_leftover_noise="disable"),
        "15": n("VAEDecode", samples=["14", 0], vae=["8", 0]),
        "16": n("CreateVideo", images=["15", 0], fps=16.0),
        "17": n("SaveVideo", video=["16", 0], filename_prefix="canal_a/wan", format="mp4", codec="h264"),
    }
    return g

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("modo", choices=["imagem", "video"])
    p.add_argument("--prompt", required=True); p.add_argument("--out", required=True); p.add_argument("--img")
    p.add_argument("--seed", type=int, default=1); p.add_argument("--steps", type=int)
    p.add_argument("--w", type=int); p.add_argument("--h", type=int); p.add_argument("--frames", type=int, default=81)
    a = p.parse_args()
    a.w = a.w or (1920 if a.modo == "imagem" else 832); a.h = a.h or (1088 if a.modo == "imagem" else 480)
    t = time.time()
    f = wait(post(imagem(a) if a.modo == "imagem" else video(a)))
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    shutil.copy(f, a.out)
    print(f"{a.out} {time.time() - t:.0f}s", flush=True)
