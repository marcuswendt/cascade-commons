import json
p = "/Users/marcus/Documents/Cascade/commons/vikos-views.cascade"
g = json.load(open(p))
R1 = "/Users/marcus/Documents/Substrate/Work/Projects/Observatory/_attachments/capsule/views-round1/"
RT = "/Users/marcus/.field-io/cairn/agents/MW-CLOUD-OBSERVATORY/work/rt-test/views/"
RN = "/Users/marcus/Documents/Cascade/commons/renders/vikos-views/"
cap = 18.0 / (14.44 ** 2 + 22.67 ** 2) ** 0.5
td = "%.2f,%.2f" % (14.44 * cap, 22.67 * cap)
vec = {
    "orthogonal": ("10,0.77", "7.63,0.82", "17.2,-0.75"),
    "top-down": (td, td, td),
    "oblique-left": ("-1.68,-2.73", "-0.54,-1.22", "-5.14,1.44"),
}
ids = {n["id"] for n in g["nodes"]}
y = 1100
def add(nid, module, props, x, y):
    if nid in ids:
        return
    g["nodes"].append({"id": nid, "module": module, "position": [x, y], "source": "project", "props": dict(props, **{"by": "MW-CLOUD-OBSERVATORY"}) if module != "project.gradient-domain" and module != "project.video-scale" and module != "project.video-drift-correct" else props})
for name, (near, bank, fog) in vec.items():
    add("drift-" + name, "project.video-drift-correct", {
        "src": RN + "veo-" + name + ".mp4", "out": R1 + "view-" + name + ".mp4", "near": near, "bank": bank, "fog": fog,
        "mask": RT + "mask-" + name + ".png", "report": R1 + "drift-" + name + ".json"}, 1620, y)
    add("gd-" + name, "project.gradient-domain", {
        "src": R1 + "view-" + name + ".mp4", "out": R1 + "view-" + name + "-gd.mp4",
        "framesDir": RT + "gd-frames-" + name, "width": 640}, 1880, y)
    add("scale-" + name, "project.video-scale", {
        "src": R1 + "view-" + name + ".mp4", "out": R1 + "view-" + name + "_640.mp4", "width": 640}, 2140, y)
    y += 260
json.dump(g, open(p, "w"), indent=2)
