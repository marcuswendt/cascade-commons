import json
p = "/Users/marcus/Documents/Cascade/commons/vikos-views.cascade"
g = json.load(open(p))
for n in g["nodes"]:
    if n["id"].startswith("gd-"):
        n["props"]["t1"] = 8.5
json.dump(g, open(p, "w"), indent=2)
