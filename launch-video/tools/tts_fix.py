import torch, torchaudio as ta
from chatterbox.mtl_tts import ChatterboxMultilingualTTS
torch.set_num_threads(4)
m = ChatterboxMultilingualTTS.from_pretrained(device="cpu")
for i,(t,s) in enumerate([("Vet gard.",1),("Vetgárd.",2),("Vet guard.",3),("Vetgard, Vetgard.",4)]):
    torch.manual_seed(s)
    w = m.generate(t, language_id="es", audio_prompt_path="tts/sample_es_MX-claude-high.wav", exaggeration=0.5, cfg_weight=0.35, temperature=0.6)
    ta.save(f"tts/fix_{i}.wav", w, m.sr); print("done",i,flush=True)
