"""Pack the validated Blender walks for the web runtime (ChatGPT-assisted).

Run with the Blender candidate directory, the city's road-network.json and the output filename.
The full authoring graph and Blender scripts are not deployed.
"""
import argparse
import hashlib
import json
from pathlib import Path


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def build(source, city):
    report = read(source / "validation.json")
    require(report["topologyPassed"] and report["sourceHashesMatch"] and report["controlsUnchanged"]
            and not report["issues"], "Blender validation did not pass")
    for name in ("pedestrian-network.with-destinations.json", "trips.json"):
        require(sha(source / name) == report["assets"][name], "Changed candidate: " + name)
    graph = read(source / "pedestrian-network.with-destinations.json")
    trips = read(source / "trips.json")
    roads = read(city)
    require(graph["candidateId"] == trips["candidateId"] == report["candidateId"], "Mixed candidate versions")
    require(sha(city) == graph["baseRoadNetworkSha256"]
            and graph["citySha256"] == roads["citySha256"] and graph["exportId"] == roads["exportId"],
            "Export does not match these roads")
    known_crossings = {e["id"] for e in roads["edges"] if e["mode"] == "pedestrian" and e["kind"] == "crosswalk"}
    crossings = {q["edgeId"] for q in graph["crossings"] if q["kind"] == "signal"} & known_crossings
    edges = {q["id"]: q for q in graph["edges"]}
    portals = {q["id"]: q["nodeId"] for q in graph["portals"]}
    goals = {q["id"]: q["nodeId"] for q in graph["destinations"]}
    segments, indexes = [], {}

    def pack_leg(keys, start, end):
        result = []
        for key in keys:
            edge = edges[key]
            require(edge["from"] == start and edge["mode"] == "pedestrian", "Disconnected walk: " + key)
            start = edge["to"]
            if key not in indexes:
                piece = {"points": edge["points"]}
                if edge["kind"] == "crosswalk":
                    require(key in crossings, "No live signal controls " + key)
                    piece["crossing"] = key
                else:
                    require(edge["kind"] == "sidewalk", "Not walkable: " + key)
                indexes[key] = len(segments)
                segments.append(piece)
            result.append(indexes[key])
        require(bool(result) and start == end, "Leg did not reach its endpoint")
        return result

    outward, onward = {}, {}
    for trip in trips["roundTrips"]:
        entrance, target = trip["portalId"], trip["targetId"]
        home, goal = portals[entrance], goals[target]
        require((entrance, target) not in outward and trip["startNodeId"] == home
                and trip["targetNodeId"] == goal, "Unexpected start or stop")
        outward[entrance, target] = pack_leg(trip["outboundEdgeIds"], home, goal)
        onward[entrance, target] = pack_leg(trip["returnEdgeIds"], goal, home)
    visits = [
        {"entrance": entrance, "exit": exit_, "target": target, "inbound": outward[entrance, target],
         "onward": onward[exit_, target]}
        for entrance, target in outward for exit_ in portals
        if entrance != exit_ and (exit_, target) in onward
    ]
    require(len(visits) > 0 and {trip["target"] for trip in visits} == set(goals),
            "Not every stop connects two distinct portals")
    return dict(schemaVersion=1, exportId=graph["exportId"], citySha256=graph["citySha256"],
                candidateId=graph["candidateId"], segments=segments, visits=visits)


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    for name in ("candidate", "road_network", "output"):
        args.add_argument(name, type=Path)
    args = args.parse_args()
    pack = build(args.candidate, args.road_network)
    args.output.write_bytes((json.dumps(pack, separators=(",", ":")) + "\n").encode())