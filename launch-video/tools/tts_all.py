import json, sys, torch, torchaudio as ta
from chatterbox.mtl_tts import ChatterboxMultilingualTTS
torch.set_num_threads(4); torch.manual_seed(3)
m = ChatterboxMultilingualTTS.from_pretrained(device="cpu")
only = set(sys.argv[1:])
for k, text in json.load(open("narration.json")):
    if only and k not in only: continue
    text = text.replace("VETGUARD", "Vetgard")
    w = m.generate(text, language_id="es", audio_prompt_path="tts/sample_es_MX-claude-high.wav", exaggeration=0.45, cfg_weight=0.35, temperature=0.7)
    ta.save(f"tts/vo_{k}.wav", w, m.sr); print("done", k, flush=True)
