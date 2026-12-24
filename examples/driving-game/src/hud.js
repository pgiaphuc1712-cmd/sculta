// HUD: analog speedo/tacho cluster, shift lights, gear, minimap, clock,
// surface + car info, district name, full-screen city map, control hints.
// DOM/SVG based (crisp at any DPI).
export class HUD {
  constructor() {
    this.el = {
      speed: document.getElementById('hud-speed'),
      speedUnit: document.getElementById('hud-speed-unit'),
      gear: document.getElementById('hud-gear'),
      tacho: document.getElementById('hud-tacho'),
      shiftLights: document.getElementById('hud-shift'),
      clock: document.getElementById('hud-clock'),
      surface: document.getElementById('hud-surface'),
      district: document.getElementById('hud-district'),
      carName: document.getElementById('hud-car'),
      odo: document.getElementById('hud-odo'),
      mode: document.getElementById('hud-mode'),
      hint: document.getElementById('hud-hint'),
      menu: document.getElementById('menu'),
      grid: document.getElementById('car-grid'),
      loading: document.getElementById('loading'),
      loadingBar: document.getElementById('loading-bar'),
      loadingText: document.getElementById('loading-text'),
      help: document.getElementById('help'),
      toast: document.getElementById('toast'),
      fps: document.getElementById('hud-fps'),
      mapScreen: document.getElementById('map-screen'),
      mapCoords: document.getElementById('map-coords'),
    };
    this.ctx = document.getElementById('minimap').getContext('2d');
    const cm = document.getElementById('city-map');
    this.mapCanvas = cm;
    this.mapCtx = cm ? cm.getContext('2d') : null;
    this.minimapReady = false;
    this.mapOpen = false;
    this._mf = null;             // cached world.mapFeatures()
    this._toastTimer = 0;
    this._fpsAcc = 0;
    this._fpsN = 0;
    this._fpsT = 0;
    // designed map artwork (tools/render-map.mjs writes it from the real plan)
    this.mapImg = null;
    this.mapReady = false;
    if (typeof Image !== 'undefined') {
      const img = new Image();
      img.onload = () => { this.mapImg = img; this.mapReady = true; };
      img.onerror = () => { this.mapReady = false; };
      img.src = 'assets/map/city-map.png';
    }
    // clicking the minimap opens the city map
    const mini = document.getElementById('minimap');
    if (mini) {
      mini.style.cursor = 'pointer';
      mini.addEventListener('click', () => this.toggleMap(true));
    }
  }

  buildCarGrid(manifest, onPick) {
    const grid = this.el.grid;
    grid.innerHTML = '';
    for (const m of manifest) {
      const card = document.createElement('button');
      card.className = 'car-card';
      card.dataset.slug = m.slug;
      const img = m.poster
        ? `<img src="${m.poster}" alt="${m.name}" loading="lazy">`
        : `<div class="car-fallback">${m.name}</div>`;
      card.innerHTML = `
        ${img}
        <div class="car-meta">
          <span class="car-no">${String(m.no).padStart(2, '0')}</span>
          <span class="car-title">${m.name}</span>
          <span class="car-tag">${m.tag}</span>
        </div>`;
      card.addEventListener('click', () => onPick(m.slug));
      grid.appendChild(card);
    }
  }

  setLoading(pct, text) {
    if (this.el.loading) {
      this.el.loadingBar.style.width = `${Math.round(pct * 100)}%`;
      if (text) this.el.loadingText.textContent = text;
      this.el.loading.classList.toggle('hidden', pct >= 1);
    }
  }

  showMenu(show) {
    this.el.menu.classList.toggle('hidden', !show);
  }

  /** full-screen city map (M) */
  toggleMap(force) {
    this.mapOpen = force === undefined ? !this.mapOpen : force;
    if (this.el.mapScreen) this.el.mapScreen.classList.toggle('hidden', !this.mapOpen);
    return this.mapOpen;
  }

  toast(msg, dur = 2.6) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.el.toast.classList.remove('show'), dur * 1000);
  }

  update(dt, st) {
    this._fpsAcc += dt; this._fpsN++;
    if (this._fpsAcc > 0.5) {
      const fps = this._fpsN / this._fpsAcc;
      this.el.fps.textContent = `${Math.round(fps)} fps`;
      this._fpsAcc = 0; this._fpsN = 0;
    }

    this.el.speed.textContent = String(Math.round(st.kmh));
    this.el.gear.textContent = st.gear;
    this.el.clock.textContent = st.clock;
    this.el.surface.textContent = st.surface;
    if (this.el.district && st.district) this.el.district.textContent = st.district;
    this.el.carName.textContent = st.carName;
    this.el.odo.textContent = `${st.odo.toFixed(1)} km`;
    this.el.mode.textContent = st.mode;
    this.el.speedUnit.textContent = st.ev ? 'km/h · EV' : 'km/h';

    const rpmFrac = Math.min(1.15, st.rpmFrac);
    const circ = 2 * Math.PI * 54;
    this.el.tacho.style.strokeDasharray = `${circ}`;
    this.el.tacho.style.strokeDashoffset = `${circ * (1 - Math.min(1, rpmFrac))}`;
    this.el.tacho.classList.toggle('hot', rpmFrac > 0.93);
    const lights = this.el.shiftLights.children;
    const lit = Math.round(Math.max(0, Math.min(1, (rpmFrac - 0.72) / 0.25)) * lights.length);
    for (let i = 0; i < lights.length; i++) lights[i].classList.toggle('on', i < lit);
  }

  // ---------------------------------------------------------------- minimap
  /** minimap: real city plan (river, park, districts, diagonals, rings) */
  drawMinimap(world, player, traffic, size = 190, range = 340) {
    const ctx = this.ctx;
    const c = ctx.canvas;
    const W = c.width, H = c.height;
    const scale = (W / 2) / range;
    if (!this._mf) this._mf = world.mapFeatures();
    const F = this._mf;
    const px = player.pos.x, pz = player.pos.z;
    const X = (x) => (x - px) * scale;
    const Z = (z) => (z - pz) * scale;
    const vis = (x, z, pad = 60) => Math.abs(x - px) < range + pad && Math.abs(z - pz) < range + pad;

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2, H / 2);

    // ground
    ctx.fillStyle = 'rgba(16,22,28,0.92)';
    ctx.fillRect(-W / 2, -H / 2, W, H);

    // district tints
    const tint = (r, col) => {
      if (!r) return;
      ctx.fillStyle = col;
      ctx.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * scale, (r.z1 - r.z0) * scale);
    };
    tint(F.historic, 'rgba(190,150,100,0.30)');
    tint(F.industrial, 'rgba(140,140,150,0.22)');
    tint(F.park, 'rgba(70,130,70,0.42)');
    if (F.subcenter) {
      ctx.fillStyle = 'rgba(120,170,220,0.22)';
      ctx.beginPath();
      ctx.arc(X(F.subcenter.x), Z(F.subcenter.z), F.subcenter.r * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // river
    ctx.strokeStyle = 'rgba(60,140,175,0.95)';
    ctx.lineWidth = Math.max(3, F.riverHalf * 2 * scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    let started = false;
    for (const [rx, rz] of F.river) {
      if (!vis(rx, rz, 400)) { started = false; continue; }
      if (!started) { ctx.moveTo(X(rx), Z(rz)); started = true; }
      else ctx.lineTo(X(rx), Z(rz));
    }
    ctx.stroke();
    ctx.lineCap = 'butt';

    // lake + plazas + glorietas
    if (F.lake && vis(F.lake.x, F.lake.z, 200)) {
      ctx.fillStyle = 'rgba(70,150,180,0.9)';
      ctx.beginPath(); ctx.arc(X(F.lake.x), Z(F.lake.z), F.lake.r * scale, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(200,175,140,0.75)';
    for (const p of F.plazas || []) {
      if (!vis(p.x, p.z, 120)) continue;
      ctx.beginPath(); ctx.arc(X(p.x), Z(p.z), Math.max(1.5, p.r * scale), 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(230,200,120,0.8)';
    for (const g of F.glorietas || []) {
      if (!vis(g.x, g.z, 120)) continue;
      ctx.beginPath(); ctx.arc(X(g.x), Z(g.z), Math.max(1.5, g.r * scale), 0, Math.PI * 2); ctx.fill();
    }
    if (F.mainPlaza && vis(F.mainPlaza.x, F.mainPlaza.z, 150)) {
      const p = F.mainPlaza;
      ctx.fillStyle = 'rgba(225,195,150,0.9)';
      ctx.fillRect(X(p.x - p.w / 2), Z(p.z - p.d / 2), p.w * scale, p.d * scale);
    }

    // grid streets (only those inside the window)
    ctx.strokeStyle = 'rgba(205,212,218,0.8)';
    for (const rx of world.roadsX) {
      if (!vis(rx, pz, 30)) continue;
      const k = Math.round(rx / 160);
      ctx.lineWidth = k % 4 === 0 ? 2.6 : k % 2 === 0 ? 1.9 : 1.1;
      ctx.beginPath(); ctx.moveTo(X(rx), -H); ctx.lineTo(X(rx), H); ctx.stroke();
    }
    for (const rz of world.roadsZ) {
      if (!vis(px, rz, 30)) continue;
      const k = Math.round(rz / 160);
      ctx.lineWidth = k % 4 === 0 ? 2.6 : k % 2 === 0 ? 1.9 : 1.1;
      ctx.beginPath(); ctx.moveTo(-W, Z(rz)); ctx.lineTo(W, Z(rz)); ctx.stroke();
    }

    // ring roads
    ctx.strokeStyle = 'rgba(225,232,238,0.95)';
    for (const R of F.rings) {
      ctx.lineWidth = R === F.rings[0] ? 2.4 : 2.8;
      const r = R * scale;
      ctx.strokeRect(X(-R), Z(-R), r * 2, r * 2);
    }

    // diagonal avenues (accent)
    ctx.strokeStyle = 'rgba(255,205,130,0.95)';
    for (const d of F.diagonals) {
      ctx.lineWidth = Math.max(2, d.half * 2 * scale);
      ctx.beginPath();
      ctx.moveTo(X(d.x0 + d.dx * d.from), Z(d.z0 + d.dz * d.from));
      ctx.lineTo(X(d.x0 + d.dx * d.to), Z(d.z0 + d.dz * d.to));
      ctx.stroke();
    }

    // aqueduct (dashed stone line)
    if (F.aqueduct) {
      const a = F.aqueduct;
      ctx.strokeStyle = 'rgba(214,190,150,0.95)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(X(a.x), Z(a.z0)); ctx.lineTo(X(a.x), Z(a.z1)); ctx.stroke();
      ctx.setLineDash([]);
    }

    // traffic
    if (traffic) {
      ctx.fillStyle = 'rgba(255,190,80,0.95)';
      for (const t of traffic.cars) {
        const x = X(t.pos.x), y = Z(t.pos.z);
        if (Math.abs(x) < W / 2 && Math.abs(y) < H / 2) {
          ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // player arrow (heading; map x = world x, z down; yaw0 faces +z)
    const h = player.headingYaw();
    ctx.rotate(Math.PI - h);
    ctx.fillStyle = '#4fd1ff';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(5.5, 7); ctx.lineTo(0, 4); ctx.lineTo(-5.5, 7);
    ctx.closePath(); ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(120,140,160,0.5)';
    ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  }

  // ------------------------------------------------------------ city map (M)
  /** full-screen designed city map — the actual 10x10 km plan, drawn to scale */
  drawCityMap(world, player, traffic) {
    const ctx = this.mapCtx;
    const cv = this.mapCanvas;
    if (!ctx || !cv) return;
    const dpr = Math.min(2, (typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1));
    const cssW = cv.clientWidth || 720;
    const cssH = cv.clientHeight || 720;
    if (cv.width !== Math.round(cssW * dpr)) {
      cv.width = Math.round(cssW * dpr);
      cv.height = Math.round(cssH * dpr);
    }
    const S = cv.width;
    ctx.save();
    ctx.clearRect(0, 0, S, S);

    const F = this._mf || (this._mf = world.mapFeatures());
    const HALF = F.cityR;                      // world half-extent shown (4960 m)
    const M = S * 0.035;                      // margin for the coordinate frame
    const inner = S - M * 2;
    const X = (x) => M + ((x + HALF) / (2 * HALF)) * inner;
    const Z = (z) => M + ((z + HALF) / (2 * HALF)) * inner;
    const SC = inner / (2 * HALF);

    // --- base: the designed map artwork (tools/render-map.mjs) ---
    if (this.mapReady && this.mapImg) {
      ctx.drawImage(this.mapImg, 0, 0, S, S);
      this._mapOverlay(ctx, S, M, inner, X, Z, SC, F, player, traffic, true);
      ctx.restore();
      if (this.el.mapCoords) {
        const km = (v) => `${v >= 0 ? '+' : '−'}${(Math.abs(v) / 1000).toFixed(2)}`;
        this.el.mapCoords.textContent =
          `X ${km(player.pos.x)} km · Z ${km(player.pos.z)} km · ${world.districtAt(player.pos.x, player.pos.z)}`;
      }
      return;
    }
    ctx.fillStyle = '#121a22';
    ctx.fillRect(M, M, inner, inner);

    // --- district tints ---
    const tint = (r, col, label, lx, lz) => {
      ctx.fillStyle = col;
      ctx.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * SC, (r.z1 - r.z0) * SC);
    };
    tint(F.historic, 'rgba(198,152,98,0.34)');
    tint(F.industrial, 'rgba(150,150,160,0.26)');
    tint(F.park, 'rgba(64,124,72,0.46)');
    if (F.subcenter) {
      ctx.fillStyle = 'rgba(96,156,210,0.26)';
      ctx.beginPath(); ctx.arc(X(F.subcenter.x), Z(F.subcenter.z), F.subcenter.r * SC, 0, Math.PI * 2); ctx.fill();
    }

    // --- street grid (fine) ---
    ctx.strokeStyle = 'rgba(226,232,238,0.30)';
    ctx.lineWidth = Math.max(0.6, 1.1 * (S / 760));
    for (const rx of world.roadsX) {
      ctx.beginPath(); ctx.moveTo(X(rx), M); ctx.lineTo(X(rx), M + inner); ctx.stroke();
    }
    for (const rz of world.roadsZ) {
      ctx.beginPath(); ctx.moveTo(M, Z(rz)); ctx.lineTo(M + inner, Z(rz)); ctx.stroke();
    }

    // --- ring roads ---
    ctx.strokeStyle = 'rgba(236,242,248,0.85)';
    ctx.lineWidth = Math.max(1.2, 2.0 * (S / 760));
    for (const R of F.rings) {
      const r = R * SC;
      ctx.strokeRect(X(-R), Z(-R), r * 2, r * 2);
    }

    // --- diagonal avenues ---
    ctx.strokeStyle = 'rgba(255,204,126,0.95)';
    ctx.lineWidth = Math.max(1.6, 2.6 * (S / 760));
    ctx.lineCap = 'round';
    for (const d of F.diagonals) {
      ctx.beginPath();
      ctx.moveTo(X(d.x0 + d.dx * d.from), Z(d.z0 + d.dz * d.from));
      ctx.lineTo(X(d.x0 + d.dx * d.to), Z(d.z0 + d.dz * d.to));
      ctx.stroke();
    }
    ctx.lineCap = 'butt';

    // --- river ---
    ctx.strokeStyle = 'rgba(58,138,176,0.95)';
    ctx.lineWidth = Math.max(1.6, F.riverHalf * 2 * SC * 1.6);
    ctx.lineCap = 'round';
    ctx.beginPath();
    F.river.forEach(([rx, rz], i) => (i ? ctx.lineTo(X(rx), Z(rz)) : ctx.moveTo(X(rx), Z(rz))));
    ctx.stroke();
    ctx.lineCap = 'butt';

    // --- lake, plazas, glorietas, main plaza ---
    if (F.lake) {
      ctx.fillStyle = 'rgba(74,150,182,0.95)';
      ctx.beginPath(); ctx.arc(X(F.lake.x), Z(F.lake.z), F.lake.r * SC, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(214,186,146,0.95)';
    for (const p of F.plazas || []) {
      ctx.beginPath(); ctx.arc(X(p.x), Z(p.z), Math.max(1.5, p.r * SC), 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,214,130,0.95)';
    for (const g of F.glorietas || []) {
      ctx.beginPath(); ctx.arc(X(g.x), Z(g.z), Math.max(1.5, g.r * SC), 0, Math.PI * 2); ctx.fill();
    }
    if (F.mainPlaza) {
      const p = F.mainPlaza;
      ctx.fillStyle = 'rgba(232,202,158,1)';
      ctx.fillRect(X(p.x - p.w / 2), Z(p.z - p.d / 2), p.w * SC, p.d * SC);
    }
    // aqueduct
    if (F.aqueduct) {
      const a = F.aqueduct;
      ctx.strokeStyle = 'rgba(222,196,152,0.95)';
      ctx.lineWidth = Math.max(1.2, 2.0 * (S / 760));
      ctx.setLineDash([5 * (S / 760), 4 * (S / 760)]);
      ctx.beginPath(); ctx.moveTo(X(a.x), Z(a.z0)); ctx.lineTo(X(a.x), Z(a.z1)); ctx.stroke();
      ctx.setLineDash([]);
    }

    // --- downtown core outline ---
    ctx.strokeStyle = 'rgba(120,220,255,0.9)';
    ctx.lineWidth = Math.max(1, 1.6 * (S / 760));
    const cr = F.coreR * SC;
    ctx.strokeRect(X(-F.coreR), Z(-F.coreR), cr * 2, cr * 2);

    // --- labels (drawn crisp, not part of any artwork) ---
    const fs = Math.max(9, Math.round(11 * (S / 760) * (this.mapReady ? 1 : 1.15)));
    ctx.font = `600 ${fs}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = (txt, x, z, col = 'rgba(238,244,250,0.92)', rot = 0) => {
      ctx.save();
      ctx.translate(X(x), Z(z));
      if (rot) ctx.rotate(rot);
      ctx.lineWidth = Math.max(2, fs * 0.34);
      ctx.strokeStyle = 'rgba(6,10,14,0.85)';
      ctx.strokeText(txt, 0, 0);
      ctx.fillStyle = col;
      ctx.fillText(txt, 0, 0);
      ctx.restore();
    };
    label('DOWNTOWN', 0, -140);
    label('CENTRO HISTÓRICO', (F.historic.x0 + F.historic.x1) / 2, F.historic.z0 + 90, 'rgba(248,222,180,0.95)');
    label('PARQUE CENTRAL', (F.park.x0 + F.park.x1) / 2, F.park.z0 + 150, 'rgba(206,240,200,0.95)');
    label('LAGO', F.lake.x, F.lake.z, 'rgba(190,230,245,0.9)');
    label('ZONA INDUSTRIAL', (F.industrial.x0 + F.industrial.x1) / 2, F.industrial.z0 + 160, 'rgba(216,220,228,0.9)');
    if (F.subcenter) label('DISTRITO FINANCIERO', F.subcenter.x, F.subcenter.z - 240, 'rgba(198,226,248,0.95)');
    label('SUBURBIOS', 3900, 3900, 'rgba(206,214,222,0.8)');
    label('SUBURBIOS', -3900, 3900, 'rgba(206,214,222,0.8)');
    label('RÍO', -2600, 780 + 170 * Math.sin(-2600 / 1500) - 130, 'rgba(178,222,240,0.95)');
    label('RÍO', 2600, 780 + 170 * Math.sin(2600 / 1500) - 130, 'rgba(178,222,240,0.95)');
    label('ANILLO PERIFÉRICO', 0, -F.rings[1] - 130, 'rgba(226,234,242,0.8)');
    label('RING BOULEVARD', 0, F.rings[0] + 150, 'rgba(226,234,242,0.8)');
    label('ACUEDUCTO', F.aqueduct.x - 210, (F.aqueduct.z0 + F.aqueduct.z1) / 2, 'rgba(232,208,168,0.95)', -Math.PI / 2);
    for (const d of F.diagonals) {
      const t = d.from + (d.to - d.from) * 0.18;
      label(d.name, d.x0 + d.dx * t, d.z0 + d.dz * t - 120, 'rgba(255,220,160,0.95)', Math.atan2(d.dz, d.dx));
    }

    this._mapOverlay(ctx, S, M, inner, X, Z, SC, F, player, traffic, false);

    // --- frame, ticks, scale bar, north arrow ---
    ctx.strokeStyle = 'rgba(150,175,200,0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(M, M, inner, inner);
    // 1 km ticks
    ctx.strokeStyle = 'rgba(150,175,200,0.35)';
    ctx.fillStyle = 'rgba(190,205,220,0.75)';
    ctx.font = `500 ${Math.max(8, Math.round(9 * (S / 760)))}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    for (let km = -4; km <= 4; km++) {
      const v = km * 1000;
      const gx = X(v), gz = Z(v);
      ctx.beginPath(); ctx.moveTo(gx, M + inner); ctx.lineTo(gx, M + inner + 6 * (S / 760)); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(M, gz); ctx.lineTo(M - 6 * (S / 760), gz); ctx.stroke();
      if (km !== 0) {
        ctx.fillText(`${km > 0 ? '+' : ''}${km}km`, gx, M + inner + 14 * (S / 760));
        ctx.save();
        ctx.translate(M - 10 * (S / 760), gz);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(`${km > 0 ? '+' : ''}${km}km`, 0, 0);
        ctx.restore();
      }
    }
    ctx.restore();

    // coordinate readout
    if (this.el.mapCoords) {
      const km = (v) => `${v >= 0 ? '+' : '−'}${(Math.abs(v) / 1000).toFixed(2)}`;
      this.el.mapCoords.textContent =
        `X ${km(player.pos.x)} km · Z ${km(player.pos.z)} km · ${world.districtAt(player.pos.x, player.pos.z)}`;
    }
  }

  /** live markers drawn over whichever base map is in use */
  _mapOverlay(ctx, S, M, inner, X, Z, SC, F, player, traffic, artwork) {
    // --- traffic + player ---
    if (traffic) {
      ctx.fillStyle = 'rgba(255,190,80,0.95)';
      for (const t of traffic.cars) {
        ctx.beginPath(); ctx.arc(X(t.pos.x), Z(t.pos.z), Math.max(1.2, 2.0 * (S / 760)), 0, Math.PI * 2); ctx.fill();
      }
    }
    const px = X(player.pos.x), pz = Z(player.pos.z);
    const HALF = F.cityR;
    const outside = Math.abs(player.pos.x) > HALF || Math.abs(player.pos.z) > HALF;
    const pulse = 4 + (performance.now() / 420) % 4;
    ctx.strokeStyle = 'rgba(79,209,255,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px, pz, pulse * (S / 190), 0, Math.PI * 2); ctx.stroke();
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(Math.PI - player.headingYaw());
    const k = Math.max(4, 7 * (S / 760) * 1.6);
    ctx.fillStyle = outside ? 'rgba(255,140,120,0.95)' : '#4fd1ff';
    ctx.beginPath();
    ctx.moveTo(0, -k); ctx.lineTo(k * 0.72, k); ctx.lineTo(0, k * 0.45); ctx.lineTo(-k * 0.72, k);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    if (outside) {
      const fs = Math.max(10, Math.round(12 * (S / 760)));
      ctx.font = `600 ${fs}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = Math.max(2, fs * 0.3);
      ctx.strokeStyle = 'rgba(6,10,14,0.8)';
      ctx.strokeText('FUERA DE LA CIUDAD', S / 2, M + fs * 1.8);
      ctx.fillStyle = 'rgba(255,150,130,0.98)';
      ctx.fillText('FUERA DE LA CIUDAD', S / 2, M + fs * 1.8);
    }
  }
}
