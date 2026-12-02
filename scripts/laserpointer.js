const MODULE_ID = "laserpointer";
const SOCKET = `module.${MODULE_ID}`;

const TRAIL_MS = 600;
const MOVE_TOLERANCE_PX = 6;
const MIN_STEP_PX = 2;
const SEND_INTERVAL_MS = 33;
const REMOTE_TIMEOUT_MS = 3000;
const GLOW_PX = 16;
const CORE_PX = 6;
const CENTER_PX = 2;
const HEAD_GLOW_R = 14;
const HEAD_CORE_R = 7;
const HEAD_CENTER_R = 3;

class Trail {
  points = [];
  active = true;
  lastSeen = performance.now();

  constructor(color, parent) {
    this.color = color;
    this.graphics = parent.addChild(new PIXI.Graphics());
  }

  add(x, y, t, scale) {
    const last = this.points.at(-1);
    if ( last && (Math.hypot(x - last.x, y - last.y) * scale < MIN_STEP_PX) ) return;
    this.points.push({x, y, t});
  }

  prune(now) {
    const keep = this.active ? 1 : 0;
    let i = 0;
    while ( (i < this.points.length - keep) && (now - this.points[i].t > TRAIL_MS) ) i++;
    if ( i ) this.points.splice(0, i);
  }

  get finished() {
    return !this.active && !this.points.length;
  }

  draw(now, scale) {
    const g = this.graphics;
    const pts = this.points;
    g.clear();
    if ( !pts.length ) return;
    const inv = 1 / scale;
    const passes = [[GLOW_PX, this.color, 0.3], [CORE_PX, this.color, 1], [CENTER_PX, 0xFFFFFF, 0.9]];
    for ( const [width, color, alpha] of passes ) {
      for ( let i = 1; i < pts.length; i++ ) {
        const f = 1 - ((now - pts[i].t) / TRAIL_MS);
        if ( f <= 0 ) continue;
        g.lineStyle({width: width * f * inv, color, alpha: alpha * f, cap: PIXI.LINE_CAP.ROUND, join: PIXI.LINE_JOIN.ROUND});
        g.moveTo(pts[i - 1].x, pts[i - 1].y);
        g.lineTo(pts[i].x, pts[i].y);
      }
    }
    if ( !this.active ) return;
    const head = pts.at(-1);
    g.lineStyle(0);
    g.beginFill(this.color, 0.35).drawCircle(head.x, head.y, HEAD_GLOW_R * inv).endFill();
    g.beginFill(this.color, 1).drawCircle(head.x, head.y, HEAD_CORE_R * inv).endFill();
    g.beginFill(0xFFFFFF, 1).drawCircle(head.x, head.y, HEAD_CENTER_R * inv).endFill();
  }

  destroy() {
    this.graphics.destroy();
  }
}

let layer = null;
const trails = new Map();

function getTrail(user) {
  let trail = trails.get(user.id);
  if ( !trail ) {
    trail = new Trail(Number(user.color), layer);
    trails.set(user.id, trail);
  }
  return trail;
}

function render() {
  if ( !layer ) return;
  const now = performance.now();
  const scale = canvas.stage.scale.x;
  for ( const [userId, trail] of trails ) {
    if ( trail.active && (userId !== game.user.id) && (now - trail.lastSeen > REMOTE_TIMEOUT_MS) ) trail.active = false;
    trail.prune(now);
    if ( trail.finished ) {
      trail.destroy();
      trails.delete(userId);
      continue;
    }
    trail.draw(now, scale);
  }
}

function onCanvasReady() {
  onCanvasTearDown();
  layer = canvas.controls.addChild(new PIXI.Container());
  layer.eventMode = "none";
  canvas.app.ticker.add(render);
}

function onCanvasTearDown() {
  endLocal();
  if ( !layer ) return;
  canvas.app?.ticker.remove(render);
  for ( const trail of trails.values() ) trail.destroy();
  trails.clear();
  layer.destroy({children: true});
  layer = null;
}

let outbox = [];
let lastSend = 0;

function sceneKey() {
  return {scene: canvas.scene?.id ?? null, level: canvas.level?.id ?? null};
}

function flush(type) {
  const now = performance.now();
  if ( (type === "move") && (!outbox.length || (now - lastSend < SEND_INTERVAL_MS)) ) return;
  const points = outbox.map(p => [Math.round(p.x), Math.round(p.y), Math.round(now - p.t)]);
  outbox = [];
  lastSend = now;
  const payload = {type, user: game.user.id, ...sceneKey(), points};
  if ( type === "move" ) game.socket.volatile.emit(SOCKET, payload);
  else game.socket.emit(SOCKET, payload);
}

function onMessage(data) {
  if ( !layer || !data || (data.user === game.user.id) ) return;
  const user = game.users.get(data.user);
  if ( !user ) return;
  const {scene, level} = sceneKey();
  if ( (data.scene !== scene) || (data.level !== level) ) return;
  const now = performance.now();
  const scale = canvas.stage.scale.x;
  const trail = getTrail(user);
  trail.active = true;
  trail.lastSeen = now;
  for ( const [x, y, age] of data.points ?? [] ) trail.add(x, y, now - age, scale);
  if ( data.type === "end" ) trail.active = false;
}

const TRIGGERS = {
  middleShort: {button: 1, long: false, label: "Mittlere Maustaste kurz"},
  middleLong: {button: 1, long: true, label: "Mittlere Maustaste lang"},
  rightLong: {button: 2, long: true, label: "Rechte Maustaste lang"},
  leftLong: {button: 0, long: true, label: "Linke Maustaste lang (ersetzt den normalen Ping, nur im Standardmodus)"}
};

function registerSettings() {
  game.settings.register(MODULE_ID, "trigger", {
    name: "Laserpointer-Auslöser",
    hint: "Womit du den Laserpointer startest. Bei der linken Taste gibt es keinen normalen Ping mehr; "
      + "Shift-Ping (Ansicht ziehen) und Alt-Ping (Alarm) bleiben immer.",
    scope: "client",
    config: true,
    type: String,
    choices: Object.fromEntries(Object.entries(TRIGGERS).map(([k, v]) => [k, v.label])),
    default: "middleShort",
    onChange: () => endLocal()
  });
}

function getTrigger() {
  return TRIGGERS[game.settings.get(MODULE_ID, "trigger")] ?? TRIGGERS.middleShort;
}

const local = {
  active: false,
  button: null,
  timer: null,
  startX: 0,
  startY: 0,
  clientX: 0,
  clientY: 0,
  hudBefore: null
};

function addLocalPoint(x, y) {
  if ( !layer ) return;
  const now = performance.now();
  const trail = getTrail(game.user);
  const before = trail.points.length;
  trail.add(x, y, now, canvas.stage.scale.x);
  if ( trail.points.length > before ) outbox.push({x, y, t: now});
}

function isStandardMode() {
  return (canvas.activeLayer instanceof foundry.canvas.layers.TokenLayer) && (ui.controls?.tool?.name === "select");
}

function startLocal(origin, button) {
  endLocal();
  if ( !layer ) return;
  local.active = true;
  local.button = button;
  getTrail(game.user).active = true;
  addLocalPoint(origin.x, origin.y);
  flush("move");
}

function cancelPending() {
  clearTimeout(local.timer);
  local.timer = null;
}

function endLocal() {
  cancelPending();
  local.button = null;
  if ( !local.active ) return;
  local.active = false;
  const trail = trails.get(game.user.id);
  if ( trail ) trail.active = false;
  flush("end");
}

function onLongPressTimer() {
  local.timer = null;
  const button = local.button;
  if ( button === 2 ) {
    const hud = canvas.activeLayer?.hud;
    if ( hud?.object && (hud.object !== local.hudBefore) ) hud.close();
  }
  startLocal(canvas.canvasCoordinatesFromClient({x: local.clientX, y: local.clientY}), button);
}

function onPointerDown(event) {
  const trigger = getTrigger();
  if ( (event.button !== trigger.button) || (trigger.button === 0) ) return;
  if ( !canvas.ready || !layer || !game.user.hasPermission("PING_CANVAS") ) return;
  endLocal();
  local.button = event.button;
  local.startX = local.clientX = event.clientX;
  local.startY = local.clientY = event.clientY;
  if ( !trigger.long ) return startLocal(canvas.canvasCoordinatesFromClient({x: event.clientX, y: event.clientY}), event.button);
  local.hudBefore = canvas.activeLayer?.hud?.object ?? null;
  local.timer = setTimeout(onLongPressTimer, foundry.canvas.interaction.MouseInteractionManager.LONG_PRESS_DURATION_MS);
}

function onMouseDown(event) {
  if ( (event.button === 1) && (getTrigger().button === 1) ) event.preventDefault();
}

function onPointerMove(event) {
  if ( (local.timer === null) && !local.active ) return;
  local.clientX = event.clientX;
  local.clientY = event.clientY;
  if ( local.timer !== null ) {
    const moved = Math.hypot(event.clientX - local.startX, event.clientY - local.startY);
    if ( moved > MOVE_TOLERANCE_PX ) {
      cancelPending();
      local.button = null;
    }
    return;
  }
  const {x, y} = canvas.canvasCoordinatesFromClient({x: event.clientX, y: event.clientY});
  addLocalPoint(x, y);
  flush("move");
}

function onPointerUp(event) {
  if ( event.button === local.button ) endLocal();
}

function patchCore() {
  const ControlsLayer = foundry.canvas.layers.ControlsLayer;
  const onLongPress = ControlsLayer.prototype._onLongPress;
  ControlsLayer.prototype._onLongPress = function(event, origin) {
    const keyboard = game.keyboard;
    if ( (getTrigger().button !== 0) || keyboard.isModifierActive("SHIFT") || keyboard.isModifierActive("ALT") ) {
      return onLongPress.call(this, event, origin);
    }
    if ( !layer || !isStandardMode() || keyboard.isModifierActive("CONTROL")
      || !game.user.hasPermission("PING_CANVAS") ) return;
    event.interactionData.cancelled = true;
    canvas.currentMouseManager?.cancel(event);
    startLocal(origin, 0);
  };

  const Canvas = foundry.canvas.Canvas;
  const onDragRightMove = Canvas.prototype._onDragRightMove;
  Canvas.prototype._onDragRightMove = function(event) {
    if ( local.active && (local.button === 2) ) return;
    return onDragRightMove.call(this, event);
  };
}

Hooks.once("init", () => {
  registerSettings();
  patchCore();
});

Hooks.once("ready", () => {
  game.socket.on(SOCKET, onMessage);
  const view = canvas.app?.view;
  if ( !view ) return;
  view.addEventListener("pointerdown", onPointerDown, {capture: true});
  view.addEventListener("mousedown", onMouseDown, {capture: true});
  window.addEventListener("pointermove", onPointerMove, {capture: true, passive: true});
  window.addEventListener("pointerup", onPointerUp, {capture: true});
  window.addEventListener("pointercancel", endLocal, {capture: true});
  window.addEventListener("blur", endLocal);
  if ( canvas.ready ) onCanvasReady();
});

Hooks.on("canvasReady", () => {
  if ( game.ready ) onCanvasReady();
});
Hooks.on("canvasTearDown", onCanvasTearDown);
