import json
p = "/Users/marcus/Documents/Cascade/commons/vikos-views.cascade"
g = json.load(open(p))
base = "/Users/marcus/Documents/Substrate/Work/Projects/Observatory/_attachments/capsule/views-round1/"
common = ("Locked-off camera, no camera move, no new objects, no people, no birds, keep the composition and colours of the input exactly. "
          "Slow time-lapse: fog in the valley breathes, rising and settling and drifting slowly sideways; ")
tails = {
    "orthogonal": "a few small faint clouds drift slowly. Static camera. Soft, quiet, very little motion.",
    "top-down": "the fog flows slowly along the valley. Static camera, looking down. Soft, quiet, very little motion.",
    "oblique-left": "high clouds drift slowly. Static camera. Soft, quiet, very little motion.",
}
ids = {n["id"] for n in g["nodes"]}
y = 1100
for name, tail in tails.items():
    nid = "veo-" + name
    if nid in ids:
        continue
    g["nodes"].append({
        "id": nid, "module": "project.fal-video", "position": [1360, y], "source": "project",
        "props": {
            "enabled": True,
            "imagePath": base + "view-" + name + ".png",
            "prompt": common + tail,
            "negativePrompt": "camera movement, zoom, pan, new objects, people, birds, text",
            "aspectRatio": "16:9", "duration": "8s",
            "resolution": "720p", "params": "{\"generate_audio\": false}",
            "out": "renders/vikos-views/veo-" + name + ".mp4",
            "by": "MW-CLOUD-OBSERVATORY",
        },
    })
    y += 260
json.dump(g, open(p, "w"), indent=2)
