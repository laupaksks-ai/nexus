"""Genera fotografías cinematográficas originales con SSD-1B + LCM-LoRA (CPU)."""
import sys, time, torch
from diffusers import StableDiffusionXLPipeline, LCMScheduler, AutoencoderKL

torch.set_num_threads(4)
STYLE = ", cinematic film still, shot on ARRI Alexa, anamorphic lens, shallow depth of field, volumetric light, natural color grading, teal and emerald tones, highly detailed, photorealistic, 8k"
NEG = "text, watermark, logo, cartoon, illustration, painting, deformed, extra legs, extra limbs, blurry, low quality, oversaturated, people faces close-up"

SHOTS = {
    "a1_horses": "wild horses galloping across golden grassland at dawn, backlit by rising sun, dust and mist in the air, wide shot",
    "a1_cattle": "herd of cattle grazing in a misty green pasture at sunrise, low angle wide shot, fog over the hills",
    "a1_horse_eye": "extreme close-up of the eye of a dark brown horse, sunrise reflected in the eye, eyelashes, macro photography, dark background",
    "a1_calf": "portrait of a young brown calf standing in tall grass, soft golden morning light, rim light, shallow depth of field",
    "a1_horse_mane": "close-up of a horse mane blowing in the wind at golden hour, backlit, dark moody background",
    "a2_records": "old paper notebooks and handwritten livestock records scattered on a wooden table inside a dim rural barn, single window light, dust particles",
    "a2_corral": "empty wooden cattle corral in the countryside under heavy grey clouds, wide shot, moody",
    "a6_worker": "lone rural worker seen from behind walking through a vast cattle ranch at blue hour, holding a smartphone, wide landscape, no signal, remote",
    "a6_hands_phone": "close-up of weathered hands holding a smartphone in a rural pasture at dusk, cattle softly blurred in the background, bokeh",
    "a7_vet_horse": "veterinarian in a stable gently examining a horse, warm window light, documentary photography, seen from the side",
    "a7_dog": "portrait of a loyal mixed breed dog sitting in a field at golden hour, soft backlight, shallow depth of field",
    "a7_cat": "portrait of a tabby cat sitting near a window, soft moody light, shallow depth of field",
    "a7_inspector": "livestock inspector with a clipboard checking cattle inside a corral at morning, documentary photography, seen from behind",
    "a7_aerial": "aerial drone view of green farmland with scattered cattle at sunrise, long shadows, morning fog",
    "a8_horse_run": "single black horse running toward the camera through shallow water at sunset, splashes, epic, backlit",
}

def main(names):
    pipe = StableDiffusionXLPipeline.from_pretrained(
        "segmind/SSD-1B", variant="fp16", torch_dtype=torch.float32,
        vae=AutoencoderKL.from_pretrained("madebyollin/sdxl-vae-fp16-fix", torch_dtype=torch.float32),
    )
    pipe.scheduler = LCMScheduler.from_config(pipe.scheduler.config)
    pipe.load_lora_weights("latent-consistency/lcm-lora-ssd-1b")
    pipe.fuse_lora()
    pipe.set_progress_bar_config(disable=True)
    for i, name in enumerate(names):
        for seed in (7,):
            import os
            if os.path.exists(f"imgs/{name}_{seed}.png"): continue
            t = time.time()
            g = torch.Generator().manual_seed(seed + i)
            img = pipe(SHOTS[name] + STYLE, negative_prompt=NEG, num_inference_steps=6, guidance_scale=1.5,
                       width=1344, height=768, generator=g).images[0]
            img.save(f"imgs/{name}_{seed}.png")
            print(name, seed, round(time.time() - t, 1), flush=True)

if __name__ == "__main__":
    main(sys.argv[1:] or list(SHOTS))
