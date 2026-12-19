// Headless, seeded soak on exported streets. Developed with ChatGPT assistance.
// Compile with npm test first. Example: node content/3dPortfolio/Tools/soak-city-pedestrians.mjs mixed 23 36 420 10 3 report.json
// CITY_SOAK_REPLAY=content/3dPortfolio/Tests/fixtures/west-y55-queue-stage1.json replays the saved crowd in 'open' mode.
import { readFileSync, writeFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { observeApproachProgress } from './pedestrian-approach-progress.mjs';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { StreetCrowd } from '../../../node_modules/.city-tests/content/3dPortfolio/Public/street-crowd.mjs';
import { readPortalTrips } from '../../../node_modules/.city-tests/content/3dPortfolio/Public/pedestrian-corridors.mjs';
import { readPortalVisits } from '../../../node_modules/.city-tests/content/3dPortfolio/Public/pedestrian-visit-trips.mjs';
import { readPedestrianItineraries } from '../../../node_modules/.city-tests/content/3dPortfolio/Public/pedestrian-itineraries.mjs';
import { readAstraStage1 } from '../../../node_modules/.city-tests/content/3dPortfolio/Public/astra-stage1.mjs';
import { RoadNetwork } from '../../../node_modules/.city-tests/content/3dPortfolio/Public/road_network.mjs';
import { RoadSimulationManager } from '../../../node_modules/.city-tests/content/3dPortfolio/Public/simulation.mjs';
import { advanceCitySimulation } from '../../../node_modules/.city-tests/content/3dPortfolio/Public/simulation-step.mjs';

const [mode = 'mixed', seed = '23', count = '36', seconds = '420', fps = '30', rate = '1', output] = process.argv.slice(2);
if (!['open', 'signals', 'mixed'].includes(mode) ||
    ![seed, count, seconds, rate].every(x => Number.isFinite(+x) && +x > 0) ||
    (fps !== 'jitter' && !(Number.isFinite(+fps) && +fps > 0))) {
    throw Error('usage: [open|signals|mixed] [seed] [walkers] [sim-seconds] [fps|jitter] [sim-speed] [report.json]');
}
const pack = new URL('../Public/exports/actors-runtime-candidate-v13-native-vehicles/', import.meta.url);
const replay = process.env.CITY_SOAK_REPLAY ? JSON.parse(readFileSync(process.env.CITY_SOAK_REPLAY, 'utf8')) : undefined;
const useStage = (replay?.export ?? process.env.CITY_SOAK_EXPORT) === 'astra-stage1';
const stage = new URL('astra-stage1/', pack);
const json = (file, base = pack) => JSON.parse(readFileSync(new URL(file + '.json', base), 'utf8'));
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({width: 1, height: 1, close() {}});
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function model(file, base = pack) {
    const bytes = readFileSync(new URL(file, base));
    return (await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
}
const [city, garden] = await Promise.all([model('city.meshopt.glb', useStage ? stage : pack), model('north-gardens-v1/north-gardens.glb')]);
city.add(garden);
const roads = json('road-network', useStage ? stage : pack);
const astra = useStage ? readAstraStage1(roads, json('priority-approaches', stage)) : undefined;
if (useStage && !astra) throw Error('Astra test export does not match the runtime navigation contract');
const catalog = json('vehicle-catalog').models;
const instances = new Map(catalog.map(model => {
    const { halfWidthMetres: w, halfLengthMetres: l, heightMetres: h, centerOffset = [0,0,0] } = model.footprint;
    const [x,y,z] = centerOffset;
    return [model.id, [{name: model.id.replaceAll('.', ''), geometry: {boundingBox: new Box3(new Vector3(x-w,y-h/2,z-l),new Vector3(x+w,y+h/2,z+l))}}, []]];
}));
const network = new RoadNetwork(roads);
const actors = [];
const state = { network, actors, vehiclesModelsPoses: new Map(instances.values()),
    findVehicaleInstanceByName: id => instances.get(id) };
// Match the same callable fixture as north-parking: both snapshots share the underlying poses.
const scene = Object.assign(() => state, state);
const vehicles = catalog.map(({id}) => ({id, speed: 15, rotatingSpeed: 8}));
const manager = new RoadSimulationManager(json('simulation-zones', useStage ? stage : pack), scene, {}, () => vehicles);
const random = Math.random;
let prng = +seed;
let clock = 0, admissions = 0, finishes = 0, serial = 0;
const report = new Map(), ids = new WeakMap(), tracking = new Map(), lastCross = new WeakMap();
const currentGreens = new Map(), greenWindows = [];
const mayCross = id => mode === 'open' || manager.canPedestrianEnter(id);
const crowd = StreetCrowd.create(roads, city, mayCross, undefined, astra);
const visits = json('pedestrian-visit-trips');
crowd.portalTrips = readPortalTrips(json('pedestrian-corridors', useStage ? stage : pack), roads).filter(({edge}) => crowd.traffic.addPortalTrip(edge));
crowd.portalVisits = readPortalVisits(visits, roads).filter(({edge,crossings,haltAt}) => crowd.traffic.addPortalTrip(edge,crossings,haltAt));
crowd.itineraries = readPedestrianItineraries(visits, roads).filter(({edge,crossings,pauses}) => crowd.traffic.addPortalTrip(edge,crossings,pauses));
crowd.prototypes.push({});
crowd.createView = function (agent, _prototype, _variation, tripCorridor) { this.views.push({agent,tripCorridor}); };
crowd.removeView = function (i) { this.traffic.remove(this.views[i].agent); this.views.splice(i,1); };
const walk = crowd.traffic;
function restore(queue) {
    walk.agents.splice(0);
    for (const row of queue) {
        const path = walk.paths.get(row.edge);
        if (!path) throw Error('Replay path missing: ' + row.edge);
        const agent = { kind:row.kind, edgeId:row.edge, distance:row.distance, offset:row.offset,
            pace:row.pace, radius:row.radius, halfLength:row.halfLength, side:row.side, yaw:row.heading,
            vx:row.velocity[0], vz:row.velocity[1], speed:row.speed, diagnosticMotion:row.motion };
        if (row.crosswalk) {
            const span = path.crossings.find(c => c.id === row.crosswalk);
            const landing = span?.landing ?? walk.zebraLandings.get(row.crosswalk);
            if (span && row.crosswalkState !== 'leaving') agent.crossing = span;
            else if (landing && path.edge.kind === 'crosswalk')
                agent.crossing = {id:row.crosswalk, start:0, end:path.length, landing};
            else if (landing && row.crosswalkState === 'crossing') {
                agent.crossing = {id:row.crosswalk, start:path.length, end:path.length, landing};
            } else if (landing) walk.clearing.set(agent,{id:row.crosswalk,landing});
        }
        const directed = row.directedRoute;
        const circuit = directed === undefined ? astra?.circuits.find(c => c.includes(row.edge)) : undefined;
        if (directed !== undefined) {
            if (!Array.isArray(directed.edges) || directed.edges[0] !== row.edge || typeof directed.repeat !== 'boolean')
                throw Error('Replay directed route is invalid: ' + row.edge);
            if (directed.edges.length === 1 && !directed.repeat) {
                // In a finite route the current edge may already be its final one.
                walk.explicitRoutes.set(agent, new Map([[row.edge, '']]));
            } else if (!walk.setDirectedRoute(agent, directed.edges, directed.repeat)) {
                throw Error('Replay directed route rejected: ' + row.edge);
            }
        } else if (circuit) {
            const i = circuit.indexOf(row.edge);
            if (!walk.setDirectedRoute(agent,[...circuit.slice(i),...circuit.slice(0,i)],true))
                throw Error('Replay directed route rejected: ' + row.edge);
        }
        const visit = walk.destinations.get(row.edge);
        if (visit) walk.activeVisits.set(agent,visit);
        const pauses = walk.portalStops.get(row.edge)?.filter(x => x.at >= row.distance-.015);
        if (pauses?.length) walk.stops.set(agent,pauses.map(x=>({at:x.at,remaining:x.seconds})));
        ids.set(agent,row.id ?? ++serial);
        serial = Math.max(serial,ids.get(agent));
        walk.agents.push(agent);
        lastCross.set(agent, agent.crossing?.id ?? (path.edge.kind === 'crosswalk' ? row.edge : undefined));
    }
}
const replayIncident = replay?.incidents.find(x => x.key === process.env.CITY_SOAK_INCIDENT) ?? replay?.incidents[0];
if (replay && (!replayIncident?.snapshot?.length || mode !== 'open'))
    throw Error('Replay requires a full incident snapshot and the open (no cars) mode.');

const localFetch = globalThis.fetch;
const round = value => Math.round(value * 1000) / 1000;
const position = a => walk.pose(a);
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const outbound = a => walk.nextForAgent(walk.paths.get(a.edgeId), a);
function approach(a) {
    const path = walk.paths.get(a.edgeId);
    if (path.edge.kind !== 'sidewalk' || a.crossing || walk.clearing.has(a)) return;
    const up = path.crossings.find(c => c.start >= a.distance - .05 && c.start - a.distance <= 2.7);
    if (up) return { id: up.id, remaining: up.start - a.distance };
    const next = outbound(a);
    if (next?.edge.kind === 'crosswalk' && path.length - a.distance <= 2.7)
        return { id: next.edge.id, remaining: path.length - a.distance };
}
// Serialize the actual chosen branch, not merely the edge on which we found the actor.
function directedSnapshot(a) {
    const route = walk.explicitRoutes.get(a);
    if (!route) return;
    const visited = new Set([a.edgeId]);
    const edges = [a.edgeId];
    for (let next = route.get(a.edgeId); next; next = route.get(next)) {
        if (visited.has(next)) {
            if (next !== a.edgeId) throw Error('Invalid directed loop in capture: ' + a.edgeId);
            return { edges, repeat: true };
        }
        edges.push(next);
        visited.add(next);
    }
    return { edges, repeat: false };
}
function snapshot(a) {
    const path = walk.paths.get(a.edgeId);
    if (!ids.has(a)) ids.set(a, ++serial);
    const p = position(a);
    const next = outbound(a);
    return {
        id: ids.get(a) ?? null, kind: a.kind, edge: a.edgeId, distance: round(a.distance),
        offset: round(a.offset), speed: round(a.speed), heading: round(a.yaw),
        position: [round(p.x),round(p.y),round(p.z)], motion: a.diagnosticMotion,
        next: next?.edge.id, destination: walk.stops.get(a)?.[0]?.at,
        crosswalk: a.crossing?.id ?? walk.clearing.get(a)?.id,
        crosswalkState: a.crossing ? 'crossing' : walk.clearing.has(a) ? 'leaving' : undefined,
        pace: a.pace, radius: a.radius, halfLength: a.halfLength, side: a.side, velocity: [round(a.vx), round(a.vz)],
        routeLength: round(path.length), directedRoute: directedSnapshot(a),
    };
}
function record(kind, key, score, actor, extra) {
    const token = kind + ':' + key;
    const prior = report.get(token);
    const t = round(clock);
    if (!prior) {
        const p = position(actor);
        report.set(token, {kind, key, firstSeen: t, lastSeen: t, seconds: round(score), actor: snapshot(actor),
            nearby: walk.agents.filter(other => other !== actor && distance(position(other),p) < 3.2).map(snapshot),
            snapshot: walk.agents.map(snapshot),
            signal: extra?.zebra ? manager.readPedestrianDiagnostic(extra.zebra) : undefined, ...extra});
    } else {
        prior.lastSeen = t;
        prior.seconds = Math.max(prior.seconds, round(score));
    }
}
function inspect() {
    const agents = walk.agents;
    const currentAgents = new Set(agents);
    for (const [a] of tracking) if (!currentAgents.has(a)) tracking.delete(a);
    const poses = agents.map(position);
    agents.forEach((a,i) => {
        if (!ids.has(a)) ids.set(a,++serial);
        const p = walk.paths.get(a.edgeId);
        const cross = a.crossing?.id ?? (p.edge.kind === 'crosswalk' ? a.edgeId : undefined);
        const intent = approach(a);
        const wait = intent?.id;
        const valid = a.distance >= -1e-5 && a.distance <= p.length + 1e-5;
        let s = tracking.get(a);
        const pose = poses[i];
        if (!s) {
            s = { start: clock, anchor: pose, cross: undefined, elapsed: clock, green: 0, overlap: 0, onStripe: 0 };
            tracking.set(a,s);
        }
        const dt = clock - s.elapsed;
        s.elapsed = clock;
        const intendingToCross = !cross && !!wait;
        const open = intendingToCross && mayCross(wait);
        const paused = a.diagnosticMotion === 'pause-at-destination';
        if (distance(pose,s.anchor)>=.24 || paused || s.cross !== cross) {
            s.start=clock; s.anchor=pose; s.green=0;
        }
        if (s.wait !== wait) { s.wait = wait; s.green = 0; }
        if (open && !paused) s.green += dt;
        s.approach = observeApproachProgress(s.approach, open && !paused
            ? {edge:a.edgeId,zebra:wait,clock,along:a.distance} : undefined);
        if (s.approach?.oscillating) {
            const {started, initial, forward, backward, switches} = s.approach;
            record('oscillating-on-green',wait,clock-started,a,{
                zebra:wait, remaining:round(intent.remaining), shifts:{forward:round(forward),
                    backward:round(backward), net:round(a.distance-initial), reversals:switches},
            });
        }
        s.cross = cross;
        const inRoad = p.edge.kind === 'crosswalk' ? a.distance>.45&&a.distance<p.length-.3 :
            a.crossing && a.distance>a.crossing.start+.35 && a.distance<a.crossing.end-.28;
        s.onStripe = inRoad && a.speed < .13 ? s.onStripe + dt : 0;
        const other = agents.find((b,j) => i !== j && Math.abs(poses[j].y-pose.y) < .24 &&
            distance(poses[j],pose) < .70 * (a.radius+b.radius));
        s.overlap = other ? s.overlap + dt : 0;
        if (!valid) record('outside-route',a.edgeId,clock-s.start,a);
        if (s.onStripe > 2.25) record('stopped-on-zebra',cross,s.onStripe,a,{zebra:cross});
        if (open && s.green > 8.6) record('waiting-on-green',wait,s.green,a,{zebra:wait});
        if (!intendingToCross && !cross && !paused && clock-s.start>11.5)
            record('stopped-on-sidewalk',a.edgeId,clock-s.start,a);
        if (s.overlap > 1) record('body-overlap',a.edgeId,s.overlap,a,{other:snapshot(other)});
    });
}
try {
    Math.random = () => ((prng = (Math.imul(prng,1664525)+1013904223)>>>0)/4294967296);
    globalThis.fetch = async url => {
        if (!String(url).endsWith('/north-gardens-v1/parking.json')) throw Error('Unexpected soak request: ' + url);
        return new Response(readFileSync(new URL('north-gardens-v1/parking.json', pack)));
    };
    manager.setup({ startingVehiclesCountGetter: () => mode === 'mixed' ? 12 : 0, initialCityPackUrl: 'city-test' }, city, astra?.byJunction);
    await setImmediate();
    if (replayIncident) restore(replayIncident.snapshot);
    manager.setOccupiedCrosswalks(walk.occupiedCrosswalks, walk.waitingCrosswalks, walk.readyPriorityCrosswalks);
    const crossingIds = new Set([...walk.paths.values()].flatMap(path => [
        ...(path.edge.kind === 'crosswalk' ? [path.edge.id] : []), ...path.crossings.map(span => span.id),
    ]));
    const frameTimes = fps === 'jitter' ? [.05,.083,.012,.033,.027,.1,.041] : [1 / +fps];
    function sampleGreens() {
        for (const id of crossingIds) {
            const situation = manager.readPedestrianDiagnostic(id);
            const green = mode === 'open' || situation?.lamp === 'on' || (!situation && mayCross(id));
            const window = currentGreens.get(id);
            if (green && !window) {
                const waiting = walk.agents.flatMap(a => {
                    const intent = approach(a);
                    return intent?.id === id ? [{ remaining: round(intent.remaining), ...snapshot(a) }] : [];
                });
                currentGreens.set(id, { id, openedAt: round(clock), waiting, admissions: [] });
            } else if (!green && window) {
                greenWindows.push({ ...window, closedAt: round(clock) });
                currentGreens.delete(id);
            }
        }
    }
    let lastInspect = 0;
    for (let frame=0; clock < +seconds - 1e-8; frame++) {
        if (!replayIncident) crowd.setPopulation(+count);
        advanceCitySimulation(Math.min(+seconds-clock, frameTimes[frame%frameTimes.length] * +rate), step => {
            clock += step;
            manager.updateControllers(step);
            for (const actor of actors) actor.update(step);
            manager.update(step);
            // Observe entry in the simulation step itself, not at a later diagnostic sample.
            const openBefore = new Set([...crossingIds].filter(mayCross));
            sampleGreens();
            walk.update(step);
            for (const agent of walk.agents) {
                const edge = walk.paths.get(agent.edgeId).edge;
                const cross = agent.crossing?.id ?? (edge.kind === 'crosswalk' ? edge.id : undefined);
                const previous = lastCross.get(agent);
                if (cross && cross !== previous) {
                    admissions++;
                    currentGreens.get(cross)?.admissions.push({ at: round(clock), ...snapshot(agent) });
                    if (mode !== 'open' && !openBefore.has(cross) && !mayCross(cross))
                        record('entered-on-red',cross,0,agent,{zebra:cross});
                }
                if (previous && cross !== previous) finishes++;
                lastCross.set(agent,cross);
            }
            if (clock-lastInspect >= .16) { inspect(); lastInspect = clock; }
        });
    }
} finally {
    Math.random = random;
    globalThis.fetch = localFetch;
}
const incidents = [...report.values()];
const windows = [...greenWindows, ...currentGreens.values()];
const admissionsByCrossing = Object.create(null);
for (const {id,admissions:actors} of windows) admissionsByCrossing[id] = (admissionsByCrossing[id] ?? 0) + actors.length;
const result = { mode, export: useStage ? 'astra-stage1' : 'original', seed:+seed, count:+count, seconds:round(clock), fps, speed:+rate,
    replay: replayIncident?.key, admissions, finishes, admissionsByCrossing, incidents, greenWindows: windows };
if (output) writeFileSync(output, JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({...result, greenWindows: result.greenWindows.length, incidents:incidents.map(({kind,key,seconds,firstSeen}) => ({kind,key,seconds,firstSeen}))}));
if (incidents.length) process.exitCode = 1;
