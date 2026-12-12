import sys, torch
from transformers import pipeline
torch.set_num_threads(4)
p = pipeline("automatic-speech-recognition", model="openai/whisper-small", device="cpu")
for f in sys.argv[1:]:
    print(f.split('/')[-1], "|", p(f, generate_kwargs={"language": "spanish"})["text"])
