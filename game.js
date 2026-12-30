const stage = document.querySelector("#stage");
const gate = document.querySelector("#gate");
const enterButton = document.querySelector("#enter-vr");
const deviceStatus = document.querySelector("#device-status");
const overlay = document.querySelector("#overlay");
const computer = document.querySelector("#computer");
const hudStatus = document.querySelector("#hud-status");
const hudWallet = document.querySelector("#hud-wallet");
const saleStatus = document.querySelector("#sale-status");

const canvas = document.createElement("canvas");
canvas.setAttribute("aria-label", "Orangutan VR game");
stage.prepend(canvas);
const gl = canvas.getContext("webgl2", { antialias: true, alpha: false });

if (!gl) {
  deviceStatus.textContent = "This browser cannot create a WebGL 2 context.";
  enterButton.disabled = true;
}

const vertexSource = `#version 300 es
in vec3 aPosition;
in vec3 aNormal;
uniform mat4 uViewProjection;
uniform mat4 uModel;
out vec3 vNormal;
void main() {
  vNormal = normalize(mat3(uModel) * aNormal);
  gl_Position = uViewProjection * uModel * vec4(aPosition, 1.0);
}`;

const fragmentSource = `#version 300 es
precision highp float;
in vec3 vNormal;
uniform vec3 uColor;
out vec4 outColor;
void main() {
  vec3 lightDir = normalize(vec3(-0.4, 0.85, 0.3));
  float light = 0.34 + 0.66 * max(dot(normalize(vNormal), lightDir), 0.0);
  outColor = vec4(uColor * light, 1.0);
}`;

function compileShader(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "Shader compilation failed.");
  }
  return shader;
}

function createProgram() {
  const program = gl.createProgram();
  gl.attachShader(program, compileShader(gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || "Shader linking failed.");
  }
  return program;
}

function createGeometry(vertices, indices) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vertexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "aPosition");
  const normal = gl.getAttribLocation(program, "aNormal");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(normal);
  gl.vertexAttribPointer(normal, 3, gl.FLOAT, false, 24, 12);
  gl.bindVertexArray(null);
  return { vao, count: indices.length };
}

function makeCubeGeometry() {
  const faces = [
    [[1, 0, 0], [[1,-1,-1],[1,1,-1],[1,1,1],[1,-1,1]]],
    [[-1, 0, 0], [[-1,-1,1],[-1,1,1],[-1,1,-1],[-1,-1,-1]]],
    [[0, 1, 0], [[-1,1,-1],[-1,1,1],[1,1,1],[1,1,-1]]],
    [[0, -1, 0], [[-1,-1,1],[-1,-1,-1],[1,-1,-1],[1,-1,1]]],
    [[0, 0, 1], [[1,-1,1],[1,1,1],[-1,1,1],[-1,-1,1]]],
    [[0, 0, -1], [[-1,-1,-1],[-1,1,-1],[1,1,-1],[1,-1,-1]]]
  ];
  const vertices = [];
  const indices = [];
  for (const [normal, points] of faces) {
    const base = vertices.length / 6;
    for (const point of points) vertices.push(...point, ...normal);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return createGeometry(vertices, indices);
}

function makeSphereGeometry() {
  const vertices = [];
  const indices = [];
  const rows = 12;
  const columns = 16;
  for (let row = 0; row <= rows; row++) {
    const v = row / rows;
    const phi = v * Math.PI;
    for (let column = 0; column <= columns; column++) {
      const u = column / columns;
      const theta = u * Math.PI * 2;
      const x = Math.sin(phi) * Math.cos(theta);
      const y = Math.cos(phi);
      const z = Math.sin(phi) * Math.sin(theta);
      vertices.push(x, y, z, x, y, z);
    }
  }
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const a = row * (columns + 1) + column;
      const b = a + columns + 1;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return createGeometry(vertices, indices);
}

let program;
let cube;
let sphere;
try {
  program = createProgram();
  cube = makeCubeGeometry();
  sphere = makeSphereGeometry();
} catch (error) {
  deviceStatus.textContent = error.message || "WebGL setup failed.";
  enterButton.disabled = true;
}

if (gl && program) {
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.cullFace(gl.BACK);
  gl.useProgram(program);
}

const viewProjectionLocation = gl && program
  ? gl.getUniformLocation(program, "uViewProjection") : null;
const modelLocation = gl && program ? gl.getUniformLocation(program, "uModel") : null;
const colorLocation = gl && program ? gl.getUniformLocation(program, "uColor") : null;
const world = [];
const solids = [];
const geometry = { cube, sphere };

function color(hex) {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  return [(value >> 16 & 255) / 255, (value >> 8 & 255) / 255, (value & 255) / 255];
}

function addObject(kind, name, x, y, z, sx, sy, sz, tint, solid = false) {
  const object = {
    kind, name, position: [x, y, z], scale: [sx, sy, sz],
    tint: Array.isArray(tint) ? tint : color(tint), yaw: 0, visible: true
  };
  world.push(object);
  if (solid && kind === "box") solids.push(object);
  return object;
}

const palette = {
  ground: "#44371f",
  wood: "#654323",
  dirt: "#593a24",
  concrete: "#343936",
  tile: "#55554d",
  ceiling: "#242823",
  black: "#151a16",
  fur: localStorage.getItem("random-orangutans-fur") || "#c24613",
  spider: "#7d2c12",
  face: "#32170e",
  eye: "#ff3510",
  berry: "#d6303b",
  leaf: "#78a94b"
};

function buildCabinAndWorld() {
  addObject("box", "deep ground", 0,-14,-10, 200,.5,220, "#0e120f");
  addObject("box", "forest clearing", 0,-.25,32, 170,.5,92,palette.ground);
  addObject("box", "west field", -55,-.25,-35, 50,.5,40,palette.ground);
  addObject("box", "east field", 55,-.25,-35, 50,.5,40,palette.ground);
  addObject("box", "far field", 0,-.25,-78, 170,.5,46,palette.ground);

  addObject("box", "cabin floor", 0,.03,0, 10,.16,8,palette.wood);
  addObject("box", "cabin back", 0,2,3.95, 10,4,.25,palette.wood,true);
  addObject("box", "cabin left", -4.9,2,0, .25,4,8,palette.wood,true);
  addObject("box", "cabin right", 4.9,2,0, .25,4,8,palette.wood,true);
  addObject("box", "cabin front left", -3.15,2,-3.95, 3.5,4,.25,palette.wood,true);
  addObject("box", "cabin front right", 3.15,2,-3.95, 3.5,4,.25,palette.wood,true);
  addObject("box", "cabin roof", 0,4.1,0, 10.4,.3,8.4,palette.wood);
  addObject("box", "computer desk", 0,.52,2.55, 2.6,.9,.85,"#45301b",true);
  addObject("box", "computer monitor", 0,1.42,2.4, 1.35,.95,.14,"#43b798");

  addObject("box", "tunnel floor", 0,-.04,-9.5, 3.2,.2,11.2,palette.dirt);
  addObject("box", "tunnel wall", -1.65,1.35,-9.5, .3,2.8,11.2,palette.dirt,true);
  addObject("box", "tunnel wall", 1.65,1.35,-9.5, .3,2.8,11.2,palette.dirt,true);
  addObject("box", "tunnel roof", 0,2.8,-9.5, 3.6,.25,11.2,palette.dirt);
  for (let i = 0; i < 4; i++) {
    const z = -5.2 - i * 2.8;
    addObject("box", "tunnel support", -1.42,1.35,z, .18,2.5,.24,palette.wood,true);
    addObject("box", "tunnel support", 1.42,1.35,z, .18,2.5,.24,palette.wood,true);
    addObject("box", "tunnel beam", 0,2.55,z, 3,.18,.24,palette.wood,true);
  }
}

function tileOverPit(x, z, radius) {
  const dx = Math.max(Math.abs(x) - 2.525, 0);
  const dz = Math.max(Math.abs(z + 35) - 2.525, 0);
  return Math.hypot(dx, dz) < radius;
}

function buildMallAndCave() {
  for (let ix = 0; ix < 12; ix++) {
    const x = -27.5 + ix * 5;
    for (let iz = 0; iz < 8; iz++) {
      const z = -17.5 - iz * 5;
      if (tileOverPit(x,z,12.5)) continue;
      addObject("box", "mall floor", x,-.05,z, 5.05,.2,5.05,palette.tile);
      if ((ix + iz) % 2 === 0) {
        addObject("box", "broken mall ceiling", x,7.7,z, 5.05,.25,5.05,palette.ceiling);
      }
    }
  }
  addObject("box", "mall west wall", -30,2.2,-35, .5,4.4,40,palette.concrete,true);
  addObject("box", "mall east wall", 30,2.2,-35, .5,4.4,40,palette.concrete,true);
  addObject("box", "mall rear wall", 0,2.2,-55, 60,4.4,.5,palette.concrete,true);
  addObject("box", "mall front", -16.5,2.2,-15, 27,4.4,.5,palette.concrete,true);
  addObject("box", "mall front", 16.5,2.2,-15, 27,4.4,.5,palette.concrete,true);
  for (let i = 0; i < 4; i++) {
    const z = -20 - i * 8;
    for (const side of [-1,1]) {
      addObject("box", "store divider", side*17.5,1.7,z, 7,3.4,.25,palette.concrete,true);
      addObject("box", "store divider", side*27,1.7,z, 6,3.4,.25,palette.concrete,true);
    }
  }
  for (let i = 0; i < 5; i++) {
    const z = -19 - i * 7;
    for (const side of [-1,1]) {
      addObject("box", "hallway partition", side*14,1.7,z, .25,3.4,5.1,palette.concrete,true);
    }
  }
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8;
    const wall = addObject("box", "pit shaft", Math.cos(angle)*12,-6.75,
      -35 + Math.sin(angle)*12, 4.8,13.5,.5,palette.black,false);
    wall.yaw = i * Math.PI / 8 + Math.PI / 2;
  }

  addObject("box", "lower cave floor", 0,-13.65,-35, 80,.3,70,"#29221b");
  addObject("box", "cave north boundary", 0,-10.5,-.2, 80,6.3,.8,palette.black,true);
  addObject("box", "cave south boundary", 0,-10.5,-69.8, 80,6.3,.8,palette.black,true);
  for (const side of [-1,1]) {
    for (const z of [-15,-55]) {
      addObject("box", "cave boundary", side*39.8,-10.5,z, .8,6.3,30,palette.black,true);
    }
  }
  for (let ix = 0; ix < 16; ix++) {
    const x = -37.5 + ix * 5;
    for (let iz = 0; iz < 14; iz++) {
      const z = -2.5 - iz * 5;
      if (tileOverPit(x,z,12.5)) continue;
      addObject("box", "cave roof", x,-7.7,z, 5.05,.3,5.05,palette.black);
    }
  }
  for (const side of [-1,1]) {
    const x = side*49;
    addObject("box", "cave branch floor", x,-13.65,-35, 19,.3,9,"#29221b");
    addObject("box", "cave branch roof", x,-7.7,-35, 19,.3,9,palette.black);
    addObject("box", "cave branch wall", x,-10.5,-30.5, 19,6.3,.5,palette.black,true);
    addObject("box", "cave branch wall", x,-10.5,-39.5, 19,6.3,.5,palette.black,true);
  }
}

buildCabinAndWorld();
buildMallAndCave();

for (let i = 0; i < 5; i++) {
  const x = (i - 2) * 4;
  addObject("box", "climb tree", x,3,7, 1.2,6,1.2,"#4c3218",true);
  addObject("box", "tree platform", x,6,7, 3,.25,3,palette.wood);
}
for (let i = 0; i < 24; i++) {
  const x = Math.sin(i * 12.989) * 55;
  const z = 12 + i * 2.7;
  addObject("sphere", "tree crown", x,6+(i%3),z, 1.8,2,1.8,"#35552b");
  addObject("box", "tree trunk", x,2.5,z, .8,5,.8,"#4b3219",true);
}

function addSphere(name, x, y, z, sx, sy, sz, tint) {
  return {
    kind:"sphere", name, position:[x,y,z], scale:[sx,sy,sz],
    tint:Array.isArray(tint)?tint:color(tint), visible:true
  };
}

function makeStalker() {
  const parts = [];
  parts.push(addSphere("stalker body",0,.85,0,.55,.8,.38,palette.black));
  parts.push(addSphere("stalker head",0,1.65,.08,.42,.42,.4,"#0b100d"));
  for (const side of [-1,1]) {
    parts.push(addSphere("stalker eye",side*.15,1.72,.43,.07,.055,.04,palette.eye));
    parts.push({
      kind:"box",name:"stalker arm",position:[side*.62,.73,0],
      scale:[.2,1.6,.22],tint:color(palette.black),visible:true
    });
  }
  return { position: [0,0,-68], parts };
}

function makeCaveSpider() {
  const parts = [];
  parts.push(addSphere("spider abdomen",0,.55,-.1,1.05,.62,1.25,palette.spider));
  parts.push(addSphere("orangutan head",0,.72,.95,.68,.63,.62,palette.spider));
  parts.push(addSphere("spider face",0,.62,1.48,.43,.36,.18,palette.face));
  for (const side of [-1,1]) {
    parts.push(addSphere("spider eye",side*.2,.82,1.63,.09,.08,.05,palette.eye));
    for (let i = 0; i < 4; i++) {
      const z = .8 - i*.55;
      const start = [side*.72,.55,z];
      const end = [side*(1.65+(i%2)*.18),-.75,z+(i-1.5)*.38];
      parts.push({
        kind:"segment", name:"spider leg", start, end, tint:color("#35160f"),
        position:[0,0,0], scale:[1,1,1], visible:true
      });
    }
  }
  for (let i = 0; i < 14; i++) {
    const angle = i*Math.PI*2/14;
    parts.push(addSphere("shaggy fur",Math.cos(angle)*.9,.75+Math.sin(angle*2)*.32,
      Math.sin(angle)*1.05-.1,.18,.22,.18,"#b84213"));
  }
  return { position:[0,-13.5,-48], parts };
}

const stalker = makeStalker();
const spider = makeCaveSpider();
const monsterFur = color(palette.fur);

const controllerPositions = [null,null];
const previousHands = [null,null];
const controllersGripping = [false,false];
const supplies = [
  [-5,.45,-6],[-2,.45,-8],[3,.45,-7],[6,.45,-3],[-7,.45,2],[-4,.45,5],
  [1,.45,5],[5,.45,7],[8,.45,4],[-8,.45,9],[0,.45,11],[8,.45,12],
  [-19,.45,-21],[19,.45,-25],[-22,.45,-39],[23,.45,-46],[-18,.45,-51],[18,.45,-19]
].map((p,i) => {
  const obj = addSphere("forest supply",...p,.24,.28,.24,i%2 ? palette.leaf : palette.berry);
  obj.value = 2 + i%3;
  obj.startY = p[1];
  obj.available = true;
  return obj;
});

const player = { x:0, y:0, z:0, vx:0, vy:0, vz:0 };
let session = null;
let referenceSpace = null;
let lastFrameTime = 0;
let bananas = Number(localStorage.getItem("random-orangutans-bananas") || 0);
let supplyCount = 0;
let survivalSeconds = 0;
let rewardSeconds = 0;
let lastCatch = 0;
let furColor = color(palette.fur);
let cosmetic = localStorage.getItem("random-orangutans-cosmetic") || "none";
let yaw = 0;
const hands = [null,null];

function isSafe() {
  return Math.abs(player.x) < 4 && Math.abs(player.z) < 3.4 && player.y > -1;
}

function floorHeight(x,z,y) {
  const inMall = Math.abs(x) < 30 && z < -15 && z > -55;
  const inPit = Math.hypot(x,z+35) < 12.5;
  if (inMall && inPit) return -13.5;
  const inCave = Math.abs(x) < 40 && z < 0 && z > -70;
  const inBranch = Math.abs(x) < 59 && z < -30 && z > -40;
  if (y < -1 && (inCave || inBranch)) return -13.5;
  return 0;
}

function viewDirection(viewerPose) {
  const matrix = viewerPose.transform.matrix;
  let x = -matrix[8];
  let z = -matrix[10];
  const length = Math.hypot(x,z) || 1;
  x /= length;
  z /= length;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [x*c-z*s, x*s+z*c];
}

function handTouchesSurface(hand) {
  if (hand[1] < .35) return true;
  if (Math.abs(hand[0]) > 4.5 && Math.abs(hand[0]) < 5.5) return true;
  if (Math.abs(hand[2]+4) < .45 && Math.abs(hand[0]) > 1.4) return true;
  return Math.abs(hand[0]) > 29 && hand[2] < -15 && hand[2] > -55;
}

function updateInput(frame, viewerPose, delta) {
  const [forwardX,forwardZ] = viewDirection(viewerPose);
  const rightX = -forwardZ;
  const rightZ = forwardX;
  for (let i = 0; i < 2; i++) {
    controllerPositions[i] = null;
    hands[i] = null;
  }
  let controllerIndex = 0;
  for (const source of session.inputSources) {
    if (source.gamepad) {
      const axes = source.gamepad.axes;
      if (source.handedness === "left" && axes.length >= 2) {
        const offset = axes.length >= 4 ? 2 : 0;
        const moveX = axes[offset] || 0;
        const moveY = axes[offset+1] || 0;
        if (Math.abs(moveX) > .16 || Math.abs(moveY) > .16) {
          player.vx += (rightX*moveX - forwardX*moveY) * 5 * delta;
          player.vz += (rightZ*moveX - forwardZ*moveY) * 5 * delta;
        }
      }
      if (controllerIndex < 2) {
        controllersGripping[controllerIndex] =
          source.gamepad.buttons.some((button,index) => index === 1 && button.pressed);
      }
    }
    const space = source.gripSpace || source.targetRaySpace;
    const pose = space ? frame.getPose(space,referenceSpace) : null;
    if (pose && controllerIndex < 2) {
      const p = pose.transform.position;
      const hand = [p.x+player.x,p.y+player.y,p.z+player.z];
      if (controllerIndex < 2) {
        controllerPositions[controllerIndex] = hand;
        hands[controllerIndex] = { side:source.handedness==="left"?-1:1, position:hand };
      }
      if (controllerIndex < 2 && controllersGripping[controllerIndex] &&
          previousHands[controllerIndex] &&
          handTouchesSurface(hand)) {
        player.vx -= (hand[0]-previousHands[controllerIndex][0])*2.7;
        player.vz -= (hand[2]-previousHands[controllerIndex][2])*2.7;
      }
      if (controllerIndex < 2) previousHands[controllerIndex] = hand;
      for (const supply of supplies) {
        if (supply.available && Math.hypot(
          hand[0]-supply.position[0], hand[1]-supply.position[1], hand[2]-supply.position[2]) < .72) {
          supply.available = false;
          supply.respawnAt = performance.now()+25000;
          supplyCount++;
        }
      }
    }
    controllerIndex++;
  }
}

function resolveWalls() {
  const radius = .32;
  for (const wall of solids) {
    if (wall.scale[1] < .8) continue;
    const [x,y,z] = wall.position;
    const [sx,sy,sz] = wall.scale;
    if (player.y < y-sy/2-.8 || player.y > y+sy/2+1.5) continue;
    const dx = player.x-x;
    const dz = player.z-z;
    const px = sx/2+radius-Math.abs(dx);
    const pz = sz/2+radius-Math.abs(dz);
    if (px > 0 && pz > 0) {
      if (px < pz) {
        player.x += Math.sign(dx || 1)*px;
        player.vx = 0;
      } else {
        player.z += Math.sign(dz || 1)*pz;
        player.vz = 0;
      }
    }
  }
}

function updateGame(delta, time) {
  const safe = isSafe();
  computer.hidden = !safe;
  if (safe) {
    survivalSeconds = 0;
    rewardSeconds = 0;
  } else {
    survivalSeconds += delta;
    rewardSeconds += delta;
    if (rewardSeconds >= 60) {
      rewardSeconds -= 60;
      bananas += 5;
      persistWallet();
      saleStatus.textContent = "Survival bonus +5 bananas";
    }
  }

  for (const item of supplies) {
    if (!item.available && time >= item.respawnAt) item.available = true;
    item.visible = item.available;
    if (item.available) item.position[1] = item.startY + Math.sin(time*.002+item.name.length)*.12;
  }

  const inCave = player.y < -7;
  if (inCave) {
    moveMonster(spider,delta,2.4,[player.x,spider.position[1],player.z]);
    if (distanceXZ(player.x,player.z,spider.position[0],spider.position[2]) < 1.8 &&
        Math.abs(player.y-spider.position[1]) < 3 && time-lastCatch>2500) {
      catchPlayer(time);
    }
  } else if (safe) {
    const awayX = stalker.position[0]-player.x;
    const awayZ = stalker.position[2]-player.z;
    const length = Math.hypot(awayX,awayZ)||1;
    moveMonster(stalker,delta,3.9,[player.x+awayX/length*70,0,player.z+awayZ/length*70]);
  } else {
    moveMonster(stalker,delta,2.8,[player.x,0,player.z]);
    if (distanceXZ(player.x,player.z,stalker.position[0],stalker.position[2]) < 1.45 &&
        time-lastCatch>2500) catchPlayer(time);
  }

  player.vy -= 9.8*delta;
  player.x += player.vx*delta;
  player.y += player.vy*delta;
  player.z += player.vz*delta;
  const floor = floorHeight(player.x,player.z,player.y);
  if (player.y <= floor) {
    player.y = floor;
    player.vy = 0;
  }
  resolveWalls();
  player.vx *= Math.exp(-1.5*delta);
  player.vz *= Math.exp(-1.5*delta);

  hudStatus.textContent = safe
    ? "Safe cabin · computer and store"
    : `Outside safe zone · survived ${Math.floor(survivalSeconds)}s`;
  hudWallet.textContent = `Bananas ${bananas} · Supplies ${supplyCount}`;
}

function distanceXZ(ax,az,bx,bz) {
  return Math.hypot(ax-bx,az-bz);
}

function moveMonster(monster,delta,speed,destination) {
  const dx = destination[0]-monster.position[0];
  const dz = destination[2]-monster.position[2];
  const distance = Math.hypot(dx,dz);
  if (distance > .01) {
    const step = Math.min(distance,speed*delta);
    monster.position[0] += dx/distance*step;
    monster.position[2] += dz/distance*step;
    monster.yaw = Math.atan2(dx,dz);
  }
}

function catchPlayer(time) {
  lastCatch = time;
  player.x = 0; player.y = 0; player.z = 0;
  player.vx = 0; player.vy = 0; player.vz = 0;
  supplyCount = 0;
  survivalSeconds = 0;
  saleStatus.textContent = "Caught! Unsold supplies were lost.";
}

function persistWallet() {
  localStorage.setItem("random-orangutans-bananas",String(bananas));
}

function translation(x,y,z) {
  const result = identity();
  result[12]=x; result[13]=y; result[14]=z;
  return result;
}

function identity() {
  return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
}

function multiply(a,b) {
  const out = new Float32Array(16);
  for (let col=0; col<4; col++) {
    for (let row=0; row<4; row++) {
      out[col*4+row] = a[row]*b[col*4] + a[4+row]*b[col*4+1] +
        a[8+row]*b[col*4+2] + a[12+row]*b[col*4+3];
    }
  }
  return out;
}

function modelMatrix(position,scale,yawAngle=0) {
  const c=Math.cos(yawAngle), s=Math.sin(yawAngle);
  return new Float32Array([
    c*scale[0],0,-s*scale[0],0,
    0,scale[1],0,0,
    s*scale[2],0,c*scale[2],0,
    position[0],position[1],position[2],1
  ]);
}

function segmentMatrix(start,end,width) {
  const dx=end[0]-start[0], dy=end[1]-start[1], dz=end[2]-start[2];
  const length=Math.hypot(dx,dy,dz)||1;
  const y=[dx/length,dy/length,dz/length];
  let x=[y[2],0,-y[0]];
  let xLen=Math.hypot(...x)||1;
  x=x.map(v=>v/xLen);
  const z=[
    x[1]*y[2]-x[2]*y[1],
    x[2]*y[0]-x[0]*y[2],
    x[0]*y[1]-x[1]*y[0]
  ];
  return new Float32Array([
    x[0]*width,x[1]*width,x[2]*width,0,
    y[0]*length,y[1]*length,y[2]*length,0,
    z[0]*width,z[1]*width,z[2]*width,0,
    (start[0]+end[0])/2,(start[1]+end[1])/2,(start[2]+end[2])/2,1
  ]);
}

function drawObject(object,viewProjection,offset=null) {
  if (!object.visible) return;
  let position = object.position;
  let model;
  if (object.kind==="segment") {
    const start=[object.start[0]+offset[0],object.start[1]+offset[1],object.start[2]+offset[2]];
    const end=[object.end[0]+offset[0],object.end[1]+offset[1],object.end[2]+offset[2]];
    model=segmentMatrix(start,end,.14);
  } else {
    if (offset) position=[position[0]+offset[0],position[1]+offset[1],position[2]+offset[2]];
    model=modelMatrix(position,object.scale,object.yaw||0);
  }
  const geometryData=object.kind==="sphere" ? geometry.sphere : geometry.cube;
  gl.bindVertexArray(geometryData.vao);
  gl.uniformMatrix4fv(viewProjectionLocation,false,viewProjection);
  gl.uniformMatrix4fv(modelLocation,false,model);
  gl.uniform3fv(colorLocation,object.tint);
  gl.drawElements(gl.TRIANGLES,geometryData.count,gl.UNSIGNED_SHORT,0);
}

function drawHands(viewProjection) {
  for (const hand of hands) {
    if (!hand) continue;
    const shoulder=[player.x+hand.side*.22,player.y+1.2,player.z+.1];
    drawObject({kind:"segment",start:shoulder,end:hand.position,tint:furColor,visible:true},
      viewProjection,[0,0,0]);
    drawObject({kind:"sphere",position:hand.position,scale:[.13,.13,.13],
      tint:furColor,visible:true},viewProjection);
    if (cosmetic==="leaf") {
      drawObject({kind:"sphere",position:[hand.position[0],hand.position[1]+.2,hand.position[2]],
        scale:[.12,.08,.12],tint:color("#6da948"),visible:true},viewProjection);
    } else if (cosmetic==="glasses") {
      for (const side of [-1,1]) {
        drawObject({kind:"sphere",position:[hand.position[0]+side*.07,hand.position[1]+.02,
          hand.position[2]+.08],scale:[.06,.06,.035],tint:color("#101514"),visible:true},viewProjection);
      }
    }
  }
}

function drawMonster(monster,viewProjection) {
  const offset=monster.position;
  for (const part of monster.parts) {
    if (part.kind==="segment") {
      drawObject(part,viewProjection,offset);
    } else {
      const object={...part,position:[
        monster.position[0]+part.position[0],
        monster.position[1]+part.position[1],
        monster.position[2]+part.position[2]
      ],yaw:monster.yaw||0};
      drawObject(object,viewProjection);
    }
  }
}

function renderFrame(time,frame) {
  if (!session) return;
  session.requestAnimationFrame(renderFrame);
  const viewerPose=frame.getViewerPose(referenceSpace);
  if (!viewerPose) return;
  const delta=Math.min(Math.max((time-lastFrameTime)/1000,0),.05);
  lastFrameTime=time;
  updateInput(frame,viewerPose,delta);
  updateGame(delta,time);

  const layer=session.renderState.baseLayer;
  gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer);
  gl.enable(gl.SCISSOR_TEST);
  for (const view of viewerPose.views) {
    const viewport=layer.getViewport(view);
    gl.viewport(viewport.x,viewport.y,viewport.width,viewport.height);
    gl.scissor(viewport.x,viewport.y,viewport.width,viewport.height);
    gl.clearColor(.055,.075,.05,1);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const bodyOffset=translation(-player.x,-player.y,-player.z);
    const viewMatrix=multiply(view.transform.inverse.matrix,bodyOffset);
    const viewProjection=multiply(view.projectionMatrix,viewMatrix);
    for (const object of world) drawObject(object,viewProjection);
    drawMonster(stalker,viewProjection);
    drawMonster(spider,viewProjection);
    drawHands(viewProjection);
  }
  gl.disable(gl.SCISSOR_TEST);
}

document.querySelector("#sell").addEventListener("click",()=>{
  if (!supplyCount) {
    saleStatus.textContent="No supplies to sell.";
    return;
  }
  const payout=supplyCount*3;
  bananas+=payout;
  supplyCount=0;
  persistWallet();
  saleStatus.textContent=`Sold for ${payout} bananas.`;
});

document.querySelectorAll("[data-color]").forEach(button=>{
  button.addEventListener("click",()=>{
    furColor=color(button.dataset.color);
    palette.fur=button.dataset.color;
    localStorage.setItem("random-orangutans-fur",palette.fur);
  });
});

document.querySelectorAll("[data-cosmetic]").forEach(button=>{
  button.addEventListener("click",()=>{
    const cost=Number(button.dataset.cost);
    if (bananas<cost) {
      saleStatus.textContent=`Need ${cost} bananas for that cosmetic.`;
      return;
    }
    bananas-=cost;
    cosmetic=button.dataset.cosmetic;
    localStorage.setItem("random-orangutans-cosmetic",cosmetic);
    persistWallet();
    saleStatus.textContent=`${cosmetic} equipped.`;
  });
});

async function enterVR() {
  if (!navigator.xr || !gl) {
    deviceStatus.textContent="Open this link in a WebXR-capable VR headset browser.";
    return;
  }
  enterButton.disabled=true;
  deviceStatus.textContent="Starting immersive VR…";
  try {
    const supported=await navigator.xr.isSessionSupported("immersive-vr");
    if (!supported) throw new Error("This browser does not support immersive VR.");
    await gl.makeXRCompatible();
    session=await navigator.xr.requestSession("immersive-vr",{
      requiredFeatures:["local-floor"],
      optionalFeatures:["bounded-floor","dom-overlay"],
      domOverlay:{root:overlay}
    });
    const layer=new XRWebGLLayer(session,gl,{antialias:true,alpha:false});
    session.updateRenderState({baseLayer:layer});
    referenceSpace=await session.requestReferenceSpace("local-floor");
    gate.hidden=true;
    overlay.hidden=false;
    lastFrameTime=performance.now();
    session.requestAnimationFrame(renderFrame);
    session.addEventListener("end",()=>{
      session=null;
      overlay.hidden=true;
      gate.hidden=false;
      enterButton.disabled=false;
      deviceStatus.textContent="VR session ended. Enter VR to play again.";
    });
  } catch (error) {
    session=null;
    deviceStatus.textContent=error.message||"VR could not start. Check headset permissions.";
    enterButton.disabled=false;
  }
}

enterButton.addEventListener("click",enterVR);
if (!navigator.xr) {
  deviceStatus.textContent="A WebXR-capable VR headset is required. Desktop play is disabled.";
} else {
  navigator.xr.isSessionSupported("immersive-vr").then(supported=>{
    deviceStatus.textContent=supported
      ?"Headset detected. Put it on and enter VR."
      :"Immersive VR is not supported by this browser.";
  }).catch(()=>{
    deviceStatus.textContent="Open this page in a WebXR-capable headset browser.";
  });
}
