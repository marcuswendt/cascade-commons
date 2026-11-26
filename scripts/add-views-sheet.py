import json
p = "/Users/marcus/Documents/Cascade/commons/vikos-views.cascade"
g = json.load(open(p))
M = "/Users/marcus/Documents/Substrate/Work/Projects/Observatory/_attachments/capsule/motion/"
if not any(n["id"] == "scale-data-long" for n in g["nodes"]):
    g["nodes"].append({"id": "scale-data-long", "module": "project.video-scale", "position": [2400, 1400], "source": "project",
                       "props": {"src": M + "data-long.mp4", "out": M + "data-long_640.mp4", "width": 640, "overwrite": True}})
json.dump(g, open(p, "w"), indent=2)
