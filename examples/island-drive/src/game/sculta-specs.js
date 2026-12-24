// Per-car performance specifications for the Car Design Studio collection.
// Dimensions/wheelbase/track/wheel radius come from rig_auto.json at runtime;
// these are the dynamics + powertrain parameters derived from each car's class.
//
// engine.type drives the procedural audio model:
//   v8 | v12 | v10 | i6 | f6 | i4 | ev
// torque: [rpm, Nm] points (NA curves fall off past peak; turbos hold longer)

export const SPECS = {
  'vesper-k04': {
    name: 'Vesper K-04', no: 1, tag: 'Rift livery', klass: 'Track GT',
    mass: 1420, powerKW: 478, drive: 'rwd',
    redline: 7600, idle: 850, shiftUp: 0.92, shiftDown: 0.42,
    gears: [3.55, 2.15, 1.56, 1.21, 0.97, 0.79, 0.64], final: 3.42,
    engine: { type: 'v8', cylinders: 8, turbo: true },
    torque: [[800, 420], [2500, 640], [4200, 700], [5800, 660], [6800, 580], [7600, 480]],
    cd: 0.34, area: 1.98, clA: [0.28, 0.42],
    brake: 3200, mu: 1.38, abs: true, tc: true,
    color: '#548ee2',
  },
  'vane-02': {
    name: 'Vane 02', no: 2, tag: 'Kairo livery', klass: 'Sport GT',
    mass: 1340, powerKW: 455, drive: 'rwd',
    redline: 7500, idle: 850, shiftUp: 0.92, shiftDown: 0.42,
    gears: [3.42, 2.10, 1.52, 1.18, 0.95, 0.77, 0.62], final: 3.36,
    engine: { type: 'v8', cylinders: 8, turbo: true },
    torque: [[800, 400], [2400, 610], [4000, 665], [5600, 630], [6600, 555], [7500, 460]],
    cd: 0.33, area: 1.95, clA: [0.22, 0.34],
    brake: 3000, mu: 1.34, abs: true, tc: true,
    color: '#c74a3a',
  },
  'aeris-r09': {
    name: 'Aeris R-09', no: 3, tag: 'Track hypercar', klass: 'Hypercar (EV)',
    mass: 1310, powerKW: 700, drive: 'awd',
    redline: 12000, idle: 0, shiftUp: 1.0, shiftDown: 1.0,
    gears: [1.0], final: 8.0,
    engine: { type: 'ev', cylinders: 0, turbo: false },
    ev: true,
    torque: [[0, 900], [3000, 900], [6000, 720], [9000, 520], [12000, 360]],
    cd: 0.30, area: 1.90, clA: [0.35, 0.62],
    brake: 3400, mu: 1.45, abs: true, tc: true,
    color: '#e8a13a',
  },
  'noctis-g12': {
    name: 'Noctis G-12', no: 4, tag: 'Front-engine GT', klass: 'Front-engine GT',
    mass: 1620, powerKW: 440, drive: 'rwd',
    redline: 7200, idle: 750, shiftUp: 0.90, shiftDown: 0.40,
    gears: [3.30, 2.05, 1.48, 1.15, 0.92, 0.74], final: 3.23,
    engine: { type: 'v12', cylinders: 12, turbo: false },
    torque: [[900, 480], [2800, 620], [4500, 640], [5800, 590], [6600, 530], [7200, 460]],
    cd: 0.33, area: 2.06, clA: [0.16, 0.26],
    brake: 3100, mu: 1.30, abs: true, tc: true,
    color: '#701c28',
  },
  'sola-s06': {
    name: 'Sola S-06', no: 5, tag: 'Open speedster', klass: 'Speedster',
    mass: 1130, powerKW: 350, drive: 'rwd',
    redline: 7800, idle: 900, shiftUp: 0.93, shiftDown: 0.44,
    gears: [3.31, 2.00, 1.44, 1.10, 0.88, 0.72], final: 3.44,
    engine: { type: 'f6', cylinders: 6, turbo: false },
    torque: [[1000, 320], [3000, 430], [4800, 460], [6200, 430], [7000, 390], [7800, 330]],
    cd: 0.36, area: 1.85, clA: [0.14, 0.22],
    brake: 2500, mu: 1.32, abs: true, tc: false,
    color: '#1f7a5c',
  },
  'lumen-c05': {
    name: 'Lumen C-05', no: 6, tag: 'Pop-up headlights', klass: '80s Sports',
    mass: 1290, powerKW: 320, drive: 'rwd',
    redline: 7200, idle: 850, shiftUp: 0.90, shiftDown: 0.40,
    gears: [3.36, 2.05, 1.42, 1.05, 0.82, 0.68], final: 3.70,
    engine: { type: 'v8', cylinders: 8, turbo: false },
    torque: [[900, 340], [2600, 440], [4200, 470], [5600, 440], [6400, 400], [7200, 340]],
    cd: 0.38, area: 1.90, clA: [0.12, 0.20],
    brake: 2600, mu: 1.24, abs: true, tc: false,
    color: '#c8c9cd',
  },
  'strata-x03': {
    name: 'Strata X-03', no: 7, tag: 'Rally raid', klass: 'Rally Raid',
    mass: 1890, powerKW: 360, drive: 'awd',
    redline: 7000, idle: 900, shiftUp: 0.90, shiftDown: 0.38,
    gears: [3.60, 2.15, 1.55, 1.18, 0.94, 0.76], final: 3.90,
    engine: { type: 'i4', cylinders: 4, turbo: true },
    torque: [[1200, 480], [2400, 560], [3800, 550], [5000, 490], [6000, 430], [7000, 360]],
    cd: 0.42, area: 2.35, clA: [0.10, 0.18],
    brake: 3000, mu: 1.18, abs: true, tc: true,
    groundClearance: 0.24, travel: 0.30,
    color: '#d8c9a3',
  },
  'forma-p16': {
    name: 'Forma P-16', no: 8, tag: 'Serviceable track car', klass: 'Track Car',
    mass: 1280, powerKW: 390, drive: 'rwd',
    redline: 7500, idle: 900, shiftUp: 0.93, shiftDown: 0.44,
    gears: [3.27, 1.98, 1.42, 1.10, 0.89, 0.73], final: 3.62,
    engine: { type: 'v8', cylinders: 8, turbo: false },
    torque: [[900, 360], [2700, 480], [4300, 510], [5700, 480], [6700, 430], [7500, 370]],
    cd: 0.35, area: 1.92, clA: [0.30, 0.48],
    brake: 3100, mu: 1.44, abs: false, tc: false,
    color: '#22262e',
  },
  'regalia-l08': {
    name: 'Regalia L-08', no: 9, tag: 'Four-door Gran Turismo', klass: 'Gran Turismo',
    mass: 1960, powerKW: 507, drive: 'awd',
    redline: 7000, idle: 700, shiftUp: 0.89, shiftDown: 0.40,
    gears: [3.60, 2.15, 1.52, 1.15, 0.90, 0.72], final: 3.15,
    engine: { type: 'v12', cylinders: 12, turbo: false },
    torque: [[800, 540], [2500, 680], [4200, 700], [5500, 660], [6300, 600], [7000, 520]],
    cd: 0.32, area: 2.24, clA: [0.14, 0.22],
    brake: 3600, mu: 1.26, abs: true, tc: true,
    color: '#1d5a5e',
  },
  'tidewater-63': {
    name: 'Tidewater 63', no: 10, tag: 'Oval-track GT racer', klass: 'Oval Racer',
    mass: 1310, powerKW: 540, drive: 'rwd',
    redline: 8200, idle: 1100, shiftUp: 0.95, shiftDown: 0.48,
    gears: [2.90, 1.75, 1.25, 1.00], final: 3.70,
    engine: { type: 'v8', cylinders: 8, turbo: false },
    torque: [[1500, 560], [3500, 680], [5000, 700], [6500, 660], [7500, 600], [8200, 520]],
    cd: 0.40, area: 1.95, clA: [0.42, 0.75],
    brake: 3300, mu: 1.52, abs: false, tc: false,
    color: '#0e7d84',
  },
  'tamarack-62': {
    name: 'Tamarack 62', no: 11, tag: 'Fendered oval racer', klass: 'Classic Racer',
    mass: 1360, powerKW: 520, drive: 'rwd',
    redline: 8000, idle: 1050, shiftUp: 0.95, shiftDown: 0.48,
    gears: [3.00, 1.80, 1.30, 1.00], final: 3.60,
    engine: { type: 'v8', cylinders: 8, turbo: false },
    torque: [[1400, 540], [3200, 660], [4800, 690], [6200, 650], [7200, 590], [8000, 510]],
    cd: 0.42, area: 1.98, clA: [0.38, 0.70],
    brake: 3200, mu: 1.50, abs: false, tc: false,
    color: '#b03a2e',
  },
};

export const CAR_ORDER = Object.keys(SPECS).sort((a, b) => SPECS[a].no - SPECS[b].no);

/** Interpolate engine torque (Nm) at rpm from the [rpm, Nm] curve. */
export function torqueAt(spec, rpm) {
  const c = spec.torque;
  if (rpm <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (rpm <= c[i][0]) {
      const [r0, t0] = c[i - 1], [r1, t1] = c[i];
      const f = (rpm - r0) / (r1 - r0);
      return t0 + (t1 - t0) * f;
    }
  }
  // past redline: fall off sharply
  const last = c[c.length - 1];
  const over = rpm - last[0];
  return Math.max(0, last[1] * Math.max(0, 1 - over / 900));
}
