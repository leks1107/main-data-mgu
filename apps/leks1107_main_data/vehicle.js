'use strict';

const DME = 0x12;
const EGS = 0x18;
const BDC = 0x40;
const G_DME = /^0F(?:242[246789ACE]|2460|25A[02]|26(?:B[48C]|E[048])|2930)$/;
const G_AUTO = /^0F(?:21D0|25D0|2D60|2D70|2D80|3530|3540)$/;
const F_AUTO = /^0F14B[08]$/;

// VIN descriptors are scoped to validated markets and generations. EU type codes do not use the US year rule.
const vehicles = [
    { match: /^(?:5UXCR6C0.[LMNP]|WBACR61)/, model: 'X5 G05 xDrive40i', engine: 'B58B30M1', dme: G_DME,
        gearbox: 'GA8X51CZ', egs: G_AUTO, tankCapacity: 83 },
    { match: /^(?:5UXTA6C0.[MNP]|WBATA61)/, model: 'X5 G05 xDrive45e', engine: 'B58B30M1', dme: G_DME,
        gearbox: 'GA8P75HZ', egs: /^0F(?:1890|1F20|21E0)$/, tankCapacity: 69 },
    { match: /^WBACV61/, model: 'X5 G05 xDrive30d', engine: 'B57D30O0', dme: /^0F(?:1FE8|1FF[048]|267[048C])$/,
        gearbox: '8HP76', egs: G_AUTO, tankCapacity: 80 },
    { match: /^WBA3A5C5.E/, model: '328i F30', engine: 'N20B20O0', dme: /^0F1810$/,
        gearbox: 'GA8HP45Z', egs: F_AUTO, tankCapacity: 60, coolant: { protection: 117, emergency: 122 } },
    { match: /^WBA3A9C5.E/, model: '335i F30', engine: 'N55B30M0', dme: /^0F13F0$/,
        gearbox: 'GA8HP45Z', egs: F_AUTO, tankCapacity: 60, coolant: { protection: 117, emergency: 125 } },
];

function readData(reply, identity, service, headerLength) {
    if (!reply || reply.length < headerLength || reply[0] !== service) return null;
    const id = headerLength === 3 ? (reply[1] << 8) | reply[2] : reply[1];
    return id === identity ? Buffer.from(reply.slice(headerLength)) : null;
}

const fromDid = (reply, did) => readData(reply, did, 0x62, 3);
const fromPid = (reply, pid) => readData(reply, pid, 0x41, 2);

function decodeVin(reply) {
    const bytes = fromDid(reply, 0xF190);
    if (!bytes || bytes.length !== 17) return null;
    const vin = bytes.toString('latin1');
    return /^[A-HJ-NPR-Z0-9]{17}$/.test(vin) && !/^0+$/.test(vin) ? vin : null;
}

function decodeIndex(reply) {
    const bytes = fromDid(reply, 0xF150);
    return bytes && bytes.length >= 3 && bytes[0] === 0x0F ? bytes.slice(0, 3).toString('hex').toUpperCase() : null;
}

function identify(bodyVin, engineVin, engineIndex, gearboxIndex) {
    const empty = { model: null, engine: null, gearbox: null, tankCapacity: null, coolant: null };
    if (bodyVin && engineVin && bodyVin !== engineVin) return Object.assign(empty, { conflict: true });
    const vin = bodyVin || engineVin;
    const variant = vin && vehicles.find((v) => v.match.test(vin));
    if (!variant) return empty;

    const engineMatches = variant.dme.test(engineIndex || '');
    return {
        model: variant.model,
        engine: engineMatches ? variant.engine : null,
        gearbox: variant.egs.test(gearboxIndex || '') ? variant.gearbox : null,
        tankCapacity: variant.tankCapacity,
        // A DME VIN match binds a quantitative profile to the block providing the temperature.
        coolant: engineMatches && engineVin && variant.coolant ? variant.coolant : null,
    };
}

function walk(object, visit) {
    if (!object || typeof object !== 'object') return;
    visit(object);
    Object.keys(object).forEach((key) => walk(object[key], visit));
}

function applyCheckControl(active, packet) {
    const entries = [];
    walk(packet, (entry) => {
        const id = Number(entry.ccmId);
        if (Number.isInteger(id) && 'activeState' in entry) entries.push({ id, entry });
    });
    // basicList is a snapshot. A bare record is also accepted as an individual update.
    const snapshot = Array.isArray(packet) || !!(packet && (Array.isArray(packet.basicList) || Array.isArray(packet.value))) ||
        (entries.length > 0 && !('ccmId' in packet));
    if (snapshot) active.clear();
    for (const { id, entry } of entries) {
        if (entry.activeState === 'AKTIV' || entry.activeState === 0) {
            active.set(id, entry.requestorDiagAddr == null ? NaN : Number(entry.requestorDiagAddr));
        }
        else active.delete(id);
    }
}

function applyCheckNames(names, packet) {
    walk(packet, (entry) => {
        const id = Number(entry.cCIdentifer === undefined ? entry.cCIdentifier : entry.cCIdentifer);
        const name = entry.cCShortName || entry.cCName;
        if (Number.isInteger(id) && name) names.set(id, String(name));
    });
}

function checkWarnings(active, names) {
    let engine = null;
    let gearbox = null;
    for (const [id, source] of active) {
        if (!Number.isFinite(source) || source === DME || source === 0x13) {
            if (id === 39) engine = 'hot';
            if (id === 257 && engine !== 'hot') engine = 'hotWarning';
        }
        if (!Number.isFinite(source) || source === EGS) {
            const name = source === EGS ? names.get(id) || '' : '';
            if (id === 105 || /transmission (?:has )?overheated|transmission overheating|перегрев (?:акпп|коробки передач)|getriebe überhitzt/iu.test(name)) gearbox = 'hot';
            if (gearbox !== 'hot' && (id === 104 || /transmission (?:temperature too high|too hot)|температура (?:акпп|коробки передач) слишком высока|getriebe zu heiß/iu.test(name))) gearbox = 'hotWarning';
        }
    }
    return { engine, gearbox };
}

function coolantStatus(value, source, profile, warning) {
    if (warning) return warning;
    if (source !== 'dme' || !profile || !Number.isFinite(value)) return null;
    if (value >= profile.emergency) return 'emergency';
    return value >= profile.protection ? 'protection' : null;
}

module.exports = { DME, EGS, BDC, fromDid, fromPid, decodeVin, decodeIndex, identify, applyCheckControl, applyCheckNames, checkWarnings, coolantStatus };
