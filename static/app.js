(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const HIVE_RADIUS = 7;
  const HEX_SIZE = 34;
  const ROOT_3 = Math.sqrt(3);
  const GRID_ROTATION = -Math.PI / 6;
  const FIT_VIEW = { width: 940, height: 820 };
  const DIRECTIONS = {
    E: [1, 0],
    NE: [1, -1],
    NW: [0, -1],
    W: [-1, 0],
    SW: [-1, 1],
    SE: [0, 1],
  };
  const DIRECTION_ORDER = ["E", "NE", "NW", "W", "SW", "SE"];
  const OPPOSITE = { E: "W", NE: "SW", NW: "SE", W: "E", SW: "NE", SE: "NW" };
  const PENTAGON_COUNT = 12;

  const byId = (id) => document.getElementById(id);
  const dom = {
    svg: byId("hex-grid"),
    cellsLayer: byId("cells-layer"),
    axisLayer: byId("axis-layer"),
    interactionLayer: byId("interaction-layer"),
    gridSurface: byId("grid-surface"),
    globeSurface: byId("globe-surface"),
    boardPanel: byId("board-panel"),
    formulaInput: byId("formula-input"),
    formulaState: byId("formula-state"),
    addressValue: byId("address-value"),
    addressBox: byId("address-box"),
    inspector: byId("inspector"),
    inspectorAddress: byId("inspector-address"),
    identityValue: byId("identity-value"),
    identityLabel: byId("identity-label"),
    identityNote: byId("identity-note"),
    coordinateLine: byId("coordinate-line"),
    neighborList: byId("neighbor-list"),
    inspectorFormula: byId("inspector-formula"),
    formulaExplanation: byId("formula-explanation"),
    statusSum: byId("status-sum"),
    statusAverage: byId("status-average"),
    statusMorale: byId("status-morale"),
    selectionSummary: byId("selection-summary"),
    zoomReadout: byId("zoom-readout"),
    wrapToggle: byId("wrap-toggle"),
    undoButton: byId("undo-button"),
    redoButton: byId("redo-button"),
    dialog: byId("function-dialog"),
    toast: byId("toast"),
    onboarding: byId("onboarding-card"),
    canvas: byId("globe-canvas"),
    globeSelection: byId("globe-selection"),
    sharePopover: byId("share-popover"),
  };

  const state = {
    cells: new Map(),
    selected: keyOf(2, 0),
    selectedKeys: [keyOf(2, 0)],
    fillPreview: [],
    fillDirection: null,
    fillSource: null,
    wrap: true,
    view: "grid",
    camera: { x: 0, y: 0, zoom: 1 },
    history: [],
    future: [],
    pollenEpoch: 0,
    panning: null,
    filling: null,
    globe: {
      points: [],
      projected: [],
      yaw: -0.6,
      pitch: 0.1,
      dragging: null,
      lastFrame: performance.now(),
      focusedOnce: false,
    },
  };

  function keyOf(q, r) {
    return `${q},${r}`;
  }

  function coordinateFromKey(key) {
    const [q, r] = key.split(",").map(Number);
    return { q, r };
  }

  function addCoordinate(coordinate, vector, multiplier = 1) {
    return {
      q: coordinate.q + vector[0] * multiplier,
      r: coordinate.r + vector[1] * multiplier,
    };
  }

  function hexDistance(a, b = { q: 0, r: 0 }) {
    const dq = a.q - b.q;
    const dr = a.r - b.r;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  }

  function isInsideHive(q, r) {
    return Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r)) <= HIVE_RADIUS;
  }

  function rotateGridPoint(x, y) {
    const cosine = Math.cos(GRID_ROTATION);
    const sine = Math.sin(GRID_ROTATION);
    return {
      x: x * cosine - y * sine,
      y: x * sine + y * cosine,
    };
  }

  function axialToPixel(q, r) {
    return rotateGridPoint(HEX_SIZE * 1.5 * q, HEX_SIZE * ROOT_3 * (r + q / 2));
  }

  function hexagonPoints(size = HEX_SIZE) {
    return Array.from({ length: 6 }, (_, index) => {
      const angle = GRID_ROTATION + (Math.PI / 3) * index;
      return `${(Math.cos(angle) * size).toFixed(3)},${(Math.sin(angle) * size).toFixed(3)}`;
    }).join(" ");
  }

  function appendAddressPart(parts, direction, amount) {
    if (amount > 0) parts.push(`${direction}${amount}`);
  }

  function addressOf(q, r) {
    if (q === 0 && r === 0) return "QUEEN";
    const parts = [];

    if (q >= 0 && r >= 0) {
      appendAddressPart(parts, "E", q);
      appendAddressPart(parts, "SE", r);
    } else if (q <= 0 && r <= 0) {
      appendAddressPart(parts, "W", -q);
      appendAddressPart(parts, "NW", -r);
    } else if (q >= 0 && r <= 0) {
      const diagonal = Math.min(q, -r);
      appendAddressPart(parts, "NE", diagonal);
      appendAddressPart(parts, "E", q - diagonal);
      appendAddressPart(parts, "NW", -r - diagonal);
    } else {
      const diagonal = Math.min(-q, r);
      appendAddressPart(parts, "SW", diagonal);
      appendAddressPart(parts, "W", -q - diagonal);
      appendAddressPart(parts, "SE", r - diagonal);
    }

    return parts.join("·");
  }

  function parseAddress(rawAddress) {
    if (typeof rawAddress !== "string") return null;
    const address = rawAddress.trim().toUpperCase();
    if (address === "QUEEN" || address === "Q") return { q: 0, r: 0 };
    const tokens = address.split(/[·.\s]+/).filter(Boolean);
    if (!tokens.length) return null;

    const coordinate = { q: 0, r: 0 };
    for (const token of tokens) {
      const match = token.match(/^(NE|NW|SE|SW|E|W)(\d+)$/);
      if (!match) return null;
      const vector = DIRECTIONS[match[1]];
      const amount = Number(match[2]);
      coordinate.q += vector[0] * amount;
      coordinate.r += vector[1] * amount;
    }

    return state.cells.has(keyOf(coordinate.q, coordinate.r)) ? coordinate : null;
  }

  function createDemoCells() {
    const cells = new Map();
    const noteworthy = new Map([
      [keyOf(0, 0), ["Executive Nectar Reserve", "THE ORIGIN CELL", "120"]],
      [keyOf(2, -2), ["VP of Pollen", "MANUAL OVERRIDE", "184"]],
      [keyOf(-3, 0), ["Legacy Systems", "COMBOL DEPARTMENT", "64"]],
      [keyOf(1, 3), ["Drone Logistics", "FLIGHT RISK", "147"]],
      [keyOf(-2, 4), ["Unpaid Interns", "COST CENTER", "22"]],
      [keyOf(4, -1), ["Q4 Vibes", "SOFT METRIC", "96"]],
      [keyOf(0, -5), ["Offshore Honey", "TAX EFFICIENT", "173"]],
    ]);

    for (let q = -HIVE_RADIUS; q <= HIVE_RADIUS; q += 1) {
      const rMin = Math.max(-HIVE_RADIUS, -q - HIVE_RADIUS);
      const rMax = Math.min(HIVE_RADIUS, -q + HIVE_RADIUS);
      for (let r = rMin; r <= rMax; r += 1) {
        const key = keyOf(q, r);
        const special = noteworthy.get(key);
        const input = special?.[2] ?? "=ROUND(INWARD * 0.88 + POLLEN(12), 1)";
        cells.set(key, {
          key,
          q,
          r,
          input,
          note: special?.[0] ?? "",
          label: special?.[1] ?? (hexDistance({ q, r }) === HIVE_RADIUS ? "EDGE CASE" : "CALCULATED CELL"),
          computed: 0,
          error: null,
        });
      }
    }

    state.cells = cells;
    state.selected = keyOf(2, 0);
    state.selectedKeys = [state.selected];
    state.fillPreview = [];
    state.pollenEpoch = 0;
  }

  function directNeighbor(coordinate, direction) {
    const candidate = addCoordinate(coordinate, DIRECTIONS[direction]);
    return state.cells.has(keyOf(candidate.q, candidate.r)) ? candidate : null;
  }

  function neighborCoordinate(coordinate, direction, shouldWrap = state.wrap) {
    const direct = directNeighbor(coordinate, direction);
    if (direct) return direct;
    if (!shouldWrap) return null;

    let cursor = { ...coordinate };
    const reverse = OPPOSITE[direction];
    while (true) {
      const next = directNeighbor(cursor, reverse);
      if (!next) break;
      cursor = next;
    }
    return cursor;
  }

  function stepCoordinate(coordinate, direction, amount, shouldWrap = state.wrap) {
    let cursor = { ...coordinate };
    for (let step = 0; step < amount; step += 1) {
      const next = neighborCoordinate(cursor, direction, shouldWrap);
      if (!next) return null;
      cursor = next;
    }
    return cursor;
  }

  function inwardCoordinate(coordinate) {
    const currentDistance = hexDistance(coordinate);
    if (currentDistance === 0) return null;
    for (const direction of DIRECTION_ORDER) {
      const next = directNeighbor(coordinate, direction);
      if (next && hexDistance(next) === currentDistance - 1) return next;
    }
    return null;
  }

  function outwardCoordinate(coordinate) {
    const currentDistance = hexDistance(coordinate);
    for (const direction of DIRECTION_ORDER) {
      const next = directNeighbor(coordinate, direction);
      if (next && hexDistance(next) === currentDistance + 1) return next;
    }
    return null;
  }

  function ringCoordinates(origin, radius) {
    const requestedRadius = Math.max(0, Math.floor(radius));
    if (requestedRadius === 0) return [{ ...origin }];

    const visited = new Map([[keyOf(origin.q, origin.r), 0]]);
    let frontier = [origin];
    for (let distance = 1; distance <= requestedRadius; distance += 1) {
      const nextFrontier = [];
      for (const coordinate of frontier) {
        for (const direction of DIRECTION_ORDER) {
          const next = neighborCoordinate(coordinate, direction, state.wrap);
          if (!next) continue;
          const key = keyOf(next.q, next.r);
          if (visited.has(key)) continue;
          visited.set(key, distance);
          nextFrontier.push(next);
        }
      }
      frontier = nextFrontier;
    }
    return frontier;
  }

  function diskCoordinates(origin, radius) {
    const requestedRadius = Math.max(0, Math.floor(radius));
    const coordinates = [{ ...origin }];
    const seen = new Set([keyOf(origin.q, origin.r)]);
    for (let distance = 1; distance <= requestedRadius; distance += 1) {
      for (const coordinate of ringCoordinates(origin, distance)) {
        const key = keyOf(coordinate.q, coordinate.r);
        if (seen.has(key)) continue;
        seen.add(key);
        coordinates.push(coordinate);
      }
    }
    return coordinates;
  }

  function rayCoordinates(origin, direction, length) {
    const requestedLength = Math.max(0, Math.min(state.cells.size, Math.floor(length)));
    const coordinates = [];
    const seen = new Set([keyOf(origin.q, origin.r)]);
    let cursor = { ...origin };
    for (let step = 0; step < requestedLength; step += 1) {
      const next = neighborCoordinate(cursor, direction, state.wrap);
      if (!next) break;
      const key = keyOf(next.q, next.r);
      if (seen.has(key)) break;
      seen.add(key);
      coordinates.push(next);
      cursor = next;
    }
    return coordinates;
  }

  function wedgeCoordinates(origin, direction, radius) {
    const requestedRadius = Math.max(0, Math.floor(radius));
    const directionIndex = DIRECTION_ORDER.indexOf(direction);
    if (directionIndex < 0) return [];
    const left = DIRECTION_ORDER[(directionIndex + 1) % DIRECTION_ORDER.length];
    const right =
      DIRECTION_ORDER[(directionIndex - 1 + DIRECTION_ORDER.length) % DIRECTION_ORDER.length];
    const coordinates = [];
    const seen = new Set();

    const addCoordinateInWedge = (distance, sideDirection, offset) => {
      const forward = DIRECTIONS[direction];
      const side = DIRECTIONS[sideDirection];
      const coordinate = {
        q: origin.q + forward[0] * (distance - offset) + side[0] * offset,
        r: origin.r + forward[1] * (distance - offset) + side[1] * offset,
      };
      const key = keyOf(coordinate.q, coordinate.r);
      if (!state.cells.has(key) || seen.has(key)) return;
      seen.add(key);
      coordinates.push(coordinate);
    };

    for (let distance = 1; distance <= requestedRadius; distance += 1) {
      for (let offset = 0; offset <= distance; offset += 1) {
        addCoordinateInWedge(distance, left, offset);
      }
      for (let offset = 1; offset <= distance; offset += 1) {
        addCoordinateInWedge(distance, right, offset);
      }
    }
    return coordinates;
  }

  function shortestPathCoordinates(start, destination) {
    const startKey = keyOf(start.q, start.r);
    const destinationKey = keyOf(destination.q, destination.r);
    if (startKey === destinationKey) return [{ ...start }];

    const queue = [{ ...start }];
    const previous = new Map([[startKey, null]]);
    for (let index = 0; index < queue.length; index += 1) {
      const coordinate = queue[index];
      for (const direction of DIRECTION_ORDER) {
        const next = directNeighbor(coordinate, direction);
        if (!next) continue;
        const nextKey = keyOf(next.q, next.r);
        if (previous.has(nextKey)) continue;
        previous.set(nextKey, keyOf(coordinate.q, coordinate.r));
        queue.push(next);
        if (nextKey === destinationKey) {
          const path = [];
          let cursorKey = destinationKey;
          while (cursorKey) {
            path.push(coordinateFromKey(cursorKey));
            cursorKey = previous.get(cursorKey);
          }
          return path.reverse();
        }
      }
    }
    return [];
  }

  function fail(code) {
    throw new Error(code);
  }

  function numeric(value) {
    if (Array.isArray(value)) fail("#VALUE!");
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "boolean") return value ? 1 : 0;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
      return Number(value);
    }
    fail("#VALUE!");
  }

  function flattenValues(values) {
    return values.flat(Infinity);
  }

  function flattenNumbers(values) {
    const numbers = [];
    for (const value of flattenValues(values)) {
      if (typeof value === "number" && Number.isFinite(value)) numbers.push(value);
      else if (typeof value === "boolean") numbers.push(value ? 1 : 0);
      else if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
        numbers.push(Number(value));
      }
    }
    return numbers;
  }

  function average(numbers) {
    if (!numbers.length) fail("#DIV/0!");
    return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
  }

  function median(numbers) {
    if (!numbers.length) fail("#N/A");
    const sorted = [...numbers].sort((a, b) => a - b);
    const midpoint = Math.floor(sorted.length / 2);
    return sorted.length % 2
      ? sorted[midpoint]
      : (sorted[midpoint - 1] + sorted[midpoint]) / 2;
  }

  function variance(numbers, sample = true) {
    const divisor = numbers.length - (sample ? 1 : 0);
    if (divisor <= 0) fail("#DIV/0!");
    const mean = average(numbers);
    return numbers.reduce((sum, value) => sum + (value - mean) ** 2, 0) / divisor;
  }

  function percentile(numbers, requestedPercentile) {
    if (!numbers.length) fail("#N/A");
    const amount = Math.max(0, Math.min(1, requestedPercentile));
    const sorted = [...numbers].sort((a, b) => a - b);
    const position = (sorted.length - 1) * amount;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    const weight = position - lower;
    return sorted[lower] * (1 - weight) + sorted[upper] * weight;
  }

  function criterionMatches(value, criterion) {
    if (typeof criterion !== "string") return value === criterion;
    const comparison = criterion.match(/^(<=|>=|<>|!=|=|<|>)(.*)$/);
    const operator = comparison?.[1] ?? "=";
    const rawTarget = (comparison?.[2] ?? criterion).trim();
    const target =
      rawTarget !== "" && Number.isFinite(Number(rawTarget)) ? Number(rawTarget) : rawTarget;
    const comparableValue =
      typeof target === "number" && Number.isFinite(Number(value)) ? Number(value) : String(value);

    if (!comparison && /[*?]/.test(rawTarget)) {
      const escaped = rawTarget.replace(/[.+^${}()|[\]\\]/g, "\\$&");
      const pattern = escaped.replace(/\*/g, ".*").replace(/\?/g, ".");
      return new RegExp(`^${pattern}$`, "i").test(String(value));
    }
    if (operator === "=") return comparableValue === target;
    if (operator === "<>" || operator === "!=") return comparableValue !== target;
    if (operator === "<") return comparableValue < target;
    if (operator === ">") return comparableValue > target;
    if (operator === "<=") return comparableValue <= target;
    if (operator === ">=") return comparableValue >= target;
    return false;
  }

  function greatestCommonDivisor(first, second) {
    let a = Math.abs(Math.trunc(first));
    let b = Math.abs(Math.trunc(second));
    while (b) [a, b] = [b, a % b];
    return a;
  }

  function pollenAt(coordinate, amplitude = 10) {
    const seed =
      Math.sin(
        coordinate.q * 12.9898 +
          coordinate.r * 78.233 +
          state.pollenEpoch * 19.191 +
          Number(amplitude) * 0.017,
      ) * 43758.5453;
    const fraction = seed - Math.floor(seed);
    return (fraction - 0.5) * numeric(amplitude);
  }

  class Tokenizer {
    constructor(source) {
      this.source = source;
      this.index = 0;
      this.current = this.read();
    }

    advance() {
      const previous = this.current;
      this.current = this.read();
      return previous;
    }

    read() {
      while (/\s/.test(this.source[this.index] ?? "")) this.index += 1;
      if (this.index >= this.source.length) return { type: "eof", value: "" };

      const rest = this.source.slice(this.index);
      const number = rest.match(/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i);
      if (number) {
        this.index += number[0].length;
        return { type: "number", value: Number(number[0]) };
      }

      const identifier = rest.match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (identifier) {
        this.index += identifier[0].length;
        return { type: "identifier", value: identifier[0].toUpperCase() };
      }

      const quote = this.source[this.index];
      if (quote === '"' || quote === "'") {
        this.index += 1;
        let value = "";
        while (this.index < this.source.length && this.source[this.index] !== quote) {
          if (this.source[this.index] === "\\" && this.index + 1 < this.source.length) {
            this.index += 1;
          }
          value += this.source[this.index];
          this.index += 1;
        }
        if (this.source[this.index] !== quote) fail("#PARSE!");
        this.index += 1;
        return { type: "string", value };
      }

      const twoCharacter = rest.slice(0, 2);
      if ([">=", "<=", "==", "!="].includes(twoCharacter)) {
        this.index += 2;
        return { type: "operator", value: twoCharacter };
      }

      const character = this.source[this.index];
      if ("+-*/%^(),><!".includes(character)) {
        this.index += 1;
        return {
          type: "(),".includes(character) ? "punctuation" : "operator",
          value: character,
        };
      }

      fail("#PARSE!");
    }
  }

  class FormulaParser {
    constructor(source, coordinate, evaluateAt) {
      this.tokens = new Tokenizer(source);
      this.coordinate = coordinate;
      this.evaluateAt = evaluateAt;
    }

    parse() {
      const result = this.comparison();
      if (this.tokens.current.type !== "eof") fail("#PARSE!");
      return result;
    }

    take(value) {
      if (
        (this.tokens.current.type === "operator" ||
          this.tokens.current.type === "punctuation") &&
        this.tokens.current.value === value
      ) {
        this.tokens.advance();
        return true;
      }
      return false;
    }

    expect(value) {
      if (!this.take(value)) fail("#PARSE!");
    }

    comparison() {
      let left = this.addition();
      while ([">", "<", ">=", "<=", "==", "!="].includes(this.tokens.current.value)) {
        const operator = this.tokens.advance().value;
        const right = this.addition();
        if (operator === ">") left = numeric(left) > numeric(right) ? 1 : 0;
        if (operator === "<") left = numeric(left) < numeric(right) ? 1 : 0;
        if (operator === ">=") left = numeric(left) >= numeric(right) ? 1 : 0;
        if (operator === "<=") left = numeric(left) <= numeric(right) ? 1 : 0;
        if (operator === "==") left = left === right ? 1 : 0;
        if (operator === "!=") left = left !== right ? 1 : 0;
      }
      return left;
    }

    addition() {
      let left = this.multiplication();
      while (this.tokens.current.value === "+" || this.tokens.current.value === "-") {
        const operator = this.tokens.advance().value;
        const right = this.multiplication();
        left = operator === "+" ? numeric(left) + numeric(right) : numeric(left) - numeric(right);
      }
      return left;
    }

    multiplication() {
      let left = this.power();
      while (["*", "/", "%"].includes(this.tokens.current.value)) {
        const operator = this.tokens.advance().value;
        const right = this.power();
        if ((operator === "/" || operator === "%") && numeric(right) === 0) fail("#DIV/0!");
        if (operator === "*") left = numeric(left) * numeric(right);
        if (operator === "/") left = numeric(left) / numeric(right);
        if (operator === "%") left = numeric(left) % numeric(right);
      }
      return left;
    }

    power() {
      const left = this.unary();
      if (this.take("^")) return Math.pow(numeric(left), numeric(this.power()));
      return left;
    }

    unary() {
      if (this.take("-")) return -numeric(this.unary());
      if (this.take("+")) return numeric(this.unary());
      if (this.take("!")) return numeric(this.unary()) ? 0 : 1;
      return this.primary();
    }

    primary() {
      const token = this.tokens.current;
      if (token.type === "number" || token.type === "string") {
        this.tokens.advance();
        return token.value;
      }

      if (this.take("(")) {
        const value = this.comparison();
        this.expect(")");
        return value;
      }

      if (token.type === "identifier") {
        const name = this.tokens.advance().value;
        if (this.take("(")) {
          const argumentsList = [];
          if (!this.take(")")) {
            do {
              argumentsList.push(this.comparison());
            } while (this.take(","));
            this.expect(")");
          }
          return this.call(name, argumentsList);
        }
        return this.reference(name);
      }

      fail("#PARSE!");
    }

    valueAt(coordinate) {
      if (!coordinate) return 0;
      return this.evaluateAt(keyOf(coordinate.q, coordinate.r));
    }

    valuesAt(coordinates) {
      return coordinates.map((coordinate) => this.valueAt(coordinate));
    }

    coordinateFromArgument(value) {
      const coordinate = parseAddress(value);
      if (!coordinate) fail("#REF!");
      return coordinate;
    }

    directionFromArgument(value) {
      const direction = String(value ?? "").toUpperCase();
      if (!(direction in DIRECTIONS)) fail("#REF!");
      return direction;
    }

    reference(name) {
      if (name in DIRECTIONS) {
        return this.valueAt(neighborCoordinate(this.coordinate, name, state.wrap));
      }
      if (name === "INWARD") return this.valueAt(inwardCoordinate(this.coordinate));
      if (name === "OUTWARD") return this.valueAt(outwardCoordinate(this.coordinate));
      if (name === "SELF") return this.valueAt(this.coordinate);
      if (name === "Q") return this.coordinate.q;
      if (name === "R") return this.coordinate.r;
      if (name === "S") return -this.coordinate.q - this.coordinate.r;
      if (name === "RADIUS" || name === "DISTANCE") return hexDistance(this.coordinate);
      if (name === "PI") return Math.PI;
      if (name === "TRUE") return 1;
      if (name === "FALSE") return 0;
      fail("#NAME?");
    }

    call(name, args) {
      const numbers = () => flattenNumbers(args);
      const values = () => flattenValues(args);
      const firstValues = () => flattenValues([args[0] ?? []]);
      const firstNumbers = () => flattenNumbers([args[0] ?? []]);
      const rounded = (mode) => {
        const value = numeric(args[0] ?? 0);
        const places = Math.max(-6, Math.min(6, Math.trunc(numeric(args[1] ?? 0))));
        const factor = 10 ** places;
        if (mode === "up") return (Math.sign(value) * Math.ceil(Math.abs(value) * factor)) / factor;
        if (mode === "down") return (Math.sign(value) * Math.floor(Math.abs(value) * factor)) / factor;
        return Math.round((value + Number.EPSILON) * factor) / factor;
      };
      const valuesAtRange = (coordinates) => this.valuesAt(coordinates);

      switch (name) {
        case "SUM":
        case "NECTAR":
        case "SWARM":
          return numbers().reduce((sum, value) => sum + value, 0);
        case "PRODUCT":
          return numbers().reduce((product, value) => product * value, 1);
        case "AVG":
        case "AVERAGE":
        case "HEXPECTED":
          return average(numbers());
        case "HONEY":
          return average(args.length ? numbers() : flattenNumbers(this.call("NEIGHBORS", [])));
        case "MIN":
          return numbers().length ? Math.min(...numbers()) : 0;
        case "MAX":
          return numbers().length ? Math.max(...numbers()) : 0;
        case "COUNT":
        case "BEECOUNT":
          return numbers().length;
        case "COUNTA":
          return values().filter((value) => value !== "" && value !== null && value !== undefined).length;
        case "MEDIAN":
          return median(numbers());
        case "MODE": {
          const counts = new Map();
          for (const value of numbers()) counts.set(value, (counts.get(value) ?? 0) + 1);
          const ranked = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
          if (!ranked.length || ranked[0][1] < 2) fail("#N/A");
          return ranked[0][0];
        }
        case "STDEV":
        case "STDEVS":
        case "HEXDEV":
          return Math.sqrt(variance(numbers(), true));
        case "STDEVP":
          return Math.sqrt(variance(numbers(), false));
        case "VAR":
        case "VARS":
          return variance(numbers(), true);
        case "VARP":
          return variance(numbers(), false);
        case "SUMSQ":
          return numbers().reduce((sum, value) => sum + value ** 2, 0);
        case "LARGE": {
          const sorted = firstNumbers().sort((a, b) => b - a);
          const index = Math.trunc(numeric(args[1] ?? 1)) - 1;
          if (index < 0 || index >= sorted.length) fail("#NUM!");
          return sorted[index];
        }
        case "SMALL": {
          const sorted = firstNumbers().sort((a, b) => a - b);
          const index = Math.trunc(numeric(args[1] ?? 1)) - 1;
          if (index < 0 || index >= sorted.length) fail("#NUM!");
          return sorted[index];
        }
        case "RANK": {
          const value = numeric(args[0] ?? 0);
          const range = flattenNumbers([args[1] ?? []]);
          const ascending = numeric(args[2] ?? 0) !== 0;
          return 1 + range.filter((candidate) => (ascending ? candidate < value : candidate > value)).length;
        }
        case "PERCENTILE":
          return percentile(firstNumbers(), numeric(args[1] ?? 0.5));
        case "QUARTILE":
          return percentile(firstNumbers(), numeric(args[1] ?? 2) / 4);
        case "COUNTIF":
          return firstValues().filter((value) => criterionMatches(value, args[1])).length;
        case "SUMIF":
        case "AVERAGEIF": {
          const range = firstValues();
          const sumRange = args.length > 2 ? flattenValues([args[2]]) : range;
          const matches = range
            .map((value, index) => (criterionMatches(value, args[1]) ? sumRange[index] : null))
            .filter((value) => value !== null);
          const matchingNumbers = flattenNumbers(matches);
          return name === "SUMIF"
            ? matchingNumbers.reduce((sum, value) => sum + value, 0)
            : average(matchingNumbers);
        }
        case "SUMPRODUCT": {
          const ranges = args.map((argument) => flattenNumbers([argument]));
          const length = Math.min(...ranges.map((range) => range.length));
          if (!Number.isFinite(length)) return 0;
          let total = 0;
          for (let index = 0; index < length; index += 1) {
            total += ranges.reduce((product, range) => product * range[index], 1);
          }
          return total;
        }

        case "ABS":
          return Math.abs(numeric(args[0] ?? 0));
        case "SIGN":
          return Math.sign(numeric(args[0] ?? 0));
        case "SQRT":
          return Math.sqrt(numeric(args[0] ?? 0));
        case "CBRT":
          return Math.cbrt(numeric(args[0] ?? 0));
        case "EXP":
          return Math.exp(numeric(args[0] ?? 0));
        case "LN":
          return Math.log(numeric(args[0] ?? 0));
        case "LOG":
          return Math.log(numeric(args[0] ?? 0)) / Math.log(numeric(args[1] ?? 10));
        case "LOG10":
          return Math.log10(numeric(args[0] ?? 0));
        case "SIN":
          return Math.sin(numeric(args[0] ?? 0));
        case "COS":
          return Math.cos(numeric(args[0] ?? 0));
        case "TAN":
          return Math.tan(numeric(args[0] ?? 0));
        case "ASIN":
          return Math.asin(numeric(args[0] ?? 0));
        case "ACOS":
          return Math.acos(numeric(args[0] ?? 0));
        case "ATAN":
          return Math.atan(numeric(args[0] ?? 0));
        case "ATAN2":
          return Math.atan2(numeric(args[0] ?? 0), numeric(args[1] ?? 0));
        case "POW":
        case "POWER":
          return Math.pow(numeric(args[0] ?? 0), numeric(args[1] ?? 1));
        case "MOD": {
          const divisor = numeric(args[1] ?? 1);
          if (divisor === 0) fail("#DIV/0!");
          return numeric(args[0] ?? 0) % divisor;
        }
        case "ROUND":
          return rounded("nearest");
        case "ROUNDUP":
          return rounded("up");
        case "ROUNDDOWN":
          return rounded("down");
        case "CEILING": {
          const significance = Math.abs(numeric(args[1] ?? 1));
          if (significance === 0) return 0;
          return Math.ceil(numeric(args[0] ?? 0) / significance) * significance;
        }
        case "FLOOR": {
          const significance = Math.abs(numeric(args[1] ?? 1));
          if (significance === 0) return 0;
          return Math.floor(numeric(args[0] ?? 0) / significance) * significance;
        }
        case "INT":
          return Math.floor(numeric(args[0] ?? 0));
        case "TRUNC": {
          const value = numeric(args[0] ?? 0);
          const places = Math.max(0, Math.min(6, Math.trunc(numeric(args[1] ?? 0))));
          const factor = 10 ** places;
          return Math.trunc(value * factor) / factor;
        }
        case "CLAMP":
          return Math.min(
            numeric(args[2] ?? Number.POSITIVE_INFINITY),
            Math.max(numeric(args[1] ?? Number.NEGATIVE_INFINITY), numeric(args[0] ?? 0)),
          );
        case "GCD":
          return numbers().reduce((result, value) => greatestCommonDivisor(result, value), 0);
        case "LCM":
          return numbers().reduce(
            (result, value) =>
              result === 0 || value === 0
                ? 0
                : Math.abs(result * value) / greatestCommonDivisor(result, value),
            1,
          );
        case "FACT": {
          const value = Math.trunc(numeric(args[0] ?? 0));
          if (value < 0 || value > 170) fail("#NUM!");
          let result = 1;
          for (let factor = 2; factor <= value; factor += 1) result *= factor;
          return result;
        }
        case "COMBIN": {
          const population = Math.trunc(numeric(args[0] ?? 0));
          const choices = Math.trunc(numeric(args[1] ?? 0));
          if (population < 0 || choices < 0 || choices > population) fail("#NUM!");
          let result = 1;
          for (let index = 1; index <= choices; index += 1) {
            result = (result * (population - choices + index)) / index;
          }
          return result;
        }

        case "IF":
          return numeric(args[0] ?? 0) ? (args[1] ?? 0) : (args[2] ?? 0);
        case "IFS":
          for (let index = 0; index + 1 < args.length; index += 2) {
            if (numeric(args[index])) return args[index + 1];
          }
          fail("#N/A");
        case "AND":
          return numbers().every(Boolean) ? 1 : 0;
        case "OR":
          return numbers().some(Boolean) ? 1 : 0;
        case "NOT":
          return numeric(args[0] ?? 0) ? 0 : 1;
        case "XOR":
          return numbers().filter(Boolean).length % 2;
        case "CHOOSE": {
          const index = Math.trunc(numeric(args[0] ?? 1));
          if (index < 1 || index >= args.length) fail("#VALUE!");
          return args[index];
        }
        case "SWITCH": {
          const expression = args[0];
          for (let index = 1; index + 1 < args.length; index += 2) {
            if (args[index] === expression) return args[index + 1];
          }
          if (args.length % 2 === 0) return args.at(-1);
          fail("#N/A");
        }
        case "ISNUMBER":
          return typeof args[0] === "number" && Number.isFinite(args[0]) ? 1 : 0;
        case "ISTEXT":
          return typeof args[0] === "string" ? 1 : 0;
        case "ISBLANK":
          return args[0] === "" || args[0] === null || args[0] === undefined ? 1 : 0;
        case "ISEVEN":
          return Math.abs(Math.trunc(numeric(args[0] ?? 0))) % 2 === 0 ? 1 : 0;
        case "ISODD":
          return Math.abs(Math.trunc(numeric(args[0] ?? 0))) % 2 === 1 ? 1 : 0;

        case "CONCAT":
        case "CONCATENATE":
          return values().join("");
        case "TEXTJOIN": {
          const delimiter = String(args[0] ?? "");
          const ignoreEmpty = Boolean(numeric(args[1] ?? 1));
          const joinedValues = flattenValues(args.slice(2)).filter(
            (value) => !ignoreEmpty || (value !== "" && value !== null && value !== undefined),
          );
          return joinedValues.join(delimiter);
        }
        case "LEN":
          return String(args[0] ?? "").length;
        case "UPPER":
          return String(args[0] ?? "").toUpperCase();
        case "LOWER":
          return String(args[0] ?? "").toLowerCase();
        case "PROPER":
          return String(args[0] ?? "")
            .toLowerCase()
            .replace(/\b\w/g, (letter) => letter.toUpperCase());
        case "TRIM":
          return String(args[0] ?? "").trim().replace(/\s+/g, " ");
        case "CLEAN":
          return String(args[0] ?? "").replace(/[\u0000-\u001f\u007f]/g, "");
        case "LEFT":
          return String(args[0] ?? "").slice(0, Math.max(0, Math.trunc(numeric(args[1] ?? 1))));
        case "RIGHT": {
          const amount = Math.max(0, Math.trunc(numeric(args[1] ?? 1)));
          return amount ? String(args[0] ?? "").slice(-amount) : "";
        }
        case "MID":
          return String(args[0] ?? "").slice(
            Math.max(0, Math.trunc(numeric(args[1] ?? 1)) - 1),
            Math.max(0, Math.trunc(numeric(args[1] ?? 1)) - 1) +
              Math.max(0, Math.trunc(numeric(args[2] ?? 0))),
          );
        case "REPLACE": {
          const source = String(args[0] ?? "");
          const start = Math.max(0, Math.trunc(numeric(args[1] ?? 1)) - 1);
          const amount = Math.max(0, Math.trunc(numeric(args[2] ?? 0)));
          return source.slice(0, start) + String(args[3] ?? "") + source.slice(start + amount);
        }
        case "SUBSTITUTE": {
          const source = String(args[0] ?? "");
          const search = String(args[1] ?? "");
          const replacement = String(args[2] ?? "");
          if (!search) return source;
          if (args[3] === undefined) return source.split(search).join(replacement);
          const requested = Math.trunc(numeric(args[3]));
          let occurrence = 0;
          return source.replaceAll(search, (match) => {
            occurrence += 1;
            return occurrence === requested ? replacement : match;
          });
        }
        case "REPT":
          return String(args[0] ?? "").repeat(
            Math.max(0, Math.min(1000, Math.trunc(numeric(args[1] ?? 1)))),
          );
        case "FIND": {
          const position = String(args[1] ?? "").indexOf(String(args[0] ?? ""));
          if (position < 0) fail("#VALUE!");
          return position + 1;
        }
        case "SEARCH": {
          const position = String(args[1] ?? "")
            .toLowerCase()
            .indexOf(String(args[0] ?? "").toLowerCase());
          if (position < 0) fail("#VALUE!");
          return position + 1;
        }
        case "EXACT":
          return String(args[0] ?? "") === String(args[1] ?? "") ? 1 : 0;
        case "VALUE": {
          const parsed = Number(String(args[0] ?? "").replaceAll(",", ""));
          if (!Number.isFinite(parsed)) fail("#VALUE!");
          return parsed;
        }
        case "CHAR":
          return String.fromCharCode(Math.trunc(numeric(args[0] ?? 0)));
        case "CODE":
          return String(args[0] ?? "").charCodeAt(0) || 0;
        case "TEXT": {
          const value = numeric(args[0] ?? 0);
          const pattern = String(args[1] ?? "0");
          if (pattern.endsWith("%")) {
            const decimals = pattern.split(".")[1]?.replace("%", "").length ?? 0;
            return `${(value * 100).toFixed(decimals)}%`;
          }
          const decimals = pattern.split(".")[1]?.length ?? 0;
          return value.toLocaleString(undefined, {
            useGrouping: pattern.includes(","),
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          });
        }

        case "INDEX": {
          const range = firstValues();
          const index = Math.trunc(numeric(args[1] ?? 1)) - 1;
          if (index < 0 || index >= range.length) fail("#REF!");
          return range[index];
        }
        case "MATCH":
        case "XMATCH": {
          const range = flattenValues([args[1] ?? []]);
          const index = range.findIndex((value) => criterionMatches(value, args[0]));
          if (index < 0) fail("#N/A");
          return index + 1;
        }
        case "XLOOKUP":
        case "HEXLOOKUP": {
          const lookupRange = flattenValues([args[1] ?? []]);
          const returnRange = flattenValues([args[2] ?? []]);
          const index = lookupRange.findIndex((value) => criterionMatches(value, args[0]));
          if (index < 0) {
            if (args.length > 3) return args[3];
            fail("#N/A");
          }
          if (index >= returnRange.length) fail("#REF!");
          return returnRange[index];
        }
        case "UNIQUE":
          return [...new Set(firstValues())];
        case "SORT":
          return [...firstValues()].sort((first, second) =>
            typeof first === "number" && typeof second === "number"
              ? first - second
              : String(first).localeCompare(String(second)),
          );
        case "REVERSE":
          return [...firstValues()].reverse();
        case "TAKE": {
          const amount = Math.trunc(numeric(args[1] ?? 1));
          return amount >= 0 ? firstValues().slice(0, amount) : firstValues().slice(amount);
        }
        case "DROP": {
          const amount = Math.trunc(numeric(args[1] ?? 1));
          return amount >= 0 ? firstValues().slice(amount) : firstValues().slice(0, amount);
        }
        case "SEQUENCE": {
          const amount = Math.max(0, Math.min(1000, Math.trunc(numeric(args[0] ?? 1))));
          const start = numeric(args[1] ?? 1);
          const step = numeric(args[2] ?? 1);
          return Array.from({ length: amount }, (_, index) => start + index * step);
        }
        case "FILTER": {
          const range = firstValues();
          const include = flattenValues([args[1] ?? []]);
          return range.filter((_, index) => Boolean(include[index % Math.max(1, include.length)]));
        }

        case "TODAY":
          return new Date().toISOString().slice(0, 10);
        case "NOW":
          return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
        case "DATE": {
          const date = new Date(
            Date.UTC(
              Math.trunc(numeric(args[0] ?? 1970)),
              Math.trunc(numeric(args[1] ?? 1)) - 1,
              Math.trunc(numeric(args[2] ?? 1)),
            ),
          );
          return date.toISOString().slice(0, 10);
        }
        case "YEAR":
        case "MONTH":
        case "DAY": {
          const date = new Date(String(args[0] ?? ""));
          if (Number.isNaN(date.getTime())) fail("#VALUE!");
          if (name === "YEAR") return date.getUTCFullYear();
          if (name === "MONTH") return date.getUTCMonth() + 1;
          return date.getUTCDate();
        }

        case "POLLEN":
        case "BUZZ":
          return pollenAt(this.coordinate, args[0] ?? 10);
        case "RAND":
          return (pollenAt(this.coordinate, 2) + 1) / 2;
        case "RANDBETWEEN": {
          const lower = Math.ceil(numeric(args[0] ?? 0));
          const upper = Math.floor(numeric(args[1] ?? 1));
          if (upper < lower) fail("#NUM!");
          const random = (pollenAt(this.coordinate, 2) + 1) / 2;
          return lower + Math.floor(random * (upper - lower + 1));
        }
        case "RING":
          return valuesAtRange(ringCoordinates(this.coordinate, numeric(args[0] ?? 1)));
        case "DISK":
        case "HONEYCOMB":
        case "COLONY": {
          const coordinates = diskCoordinates(this.coordinate, numeric(args[0] ?? 1));
          const includeSelf = numeric(args[1] ?? 0) !== 0;
          return valuesAtRange(includeSelf ? coordinates : coordinates.slice(1));
        }
        case "NEIGHBORS":
        case "NEIGHBOURS":
          return valuesAtRange(
            DIRECTION_ORDER.map((direction) =>
              neighborCoordinate(this.coordinate, direction, state.wrap),
            ).filter(Boolean),
          );
        case "RAY":
        case "SPOKE":
        case "WAGGLE":
          return valuesAtRange(
            rayCoordinates(
              this.coordinate,
              this.directionFromArgument(args[0]),
              numeric(args[1] ?? HIVE_RADIUS),
            ),
          );
        case "WEDGE":
          return valuesAtRange(
            wedgeCoordinates(
              this.coordinate,
              this.directionFromArgument(args[0]),
              numeric(args[1] ?? 1),
            ),
          );
        case "PATH":
        case "ROUTE": {
          const start =
            args.length > 1 ? this.coordinateFromArgument(args[0]) : { ...this.coordinate };
          const destination = this.coordinateFromArgument(args.length > 1 ? args[1] : args[0]);
          const path = shortestPathCoordinates(start, destination);
          return valuesAtRange(args.length > 1 ? path : path.slice(1));
        }
        case "HIVE": {
          const includeSelf = numeric(args[0] ?? 0) !== 0;
          return valuesAtRange(
            [...state.cells.values()].filter(
              (coordinate) => includeSelf || coordinate.key !== this.coordinate.key,
            ),
          );
        }
        case "EDGE": {
          const includeSelf = numeric(args[0] ?? 0) !== 0;
          return valuesAtRange(
            [...state.cells.values()].filter(
              (coordinate) =>
                hexDistance(coordinate) === HIVE_RADIUS &&
                (includeSelf || coordinate.key !== this.coordinate.key),
            ),
          );
        }
        case "CELL":
          return this.valueAt(this.coordinateFromArgument(args[0]));
        case "QUEEN":
          return this.valueAt({ q: 0, r: 0 });
        case "HEX": {
          const coordinate = {
            q: Math.trunc(numeric(args[0] ?? 0)),
            r: Math.trunc(numeric(args[1] ?? 0)),
          };
          if (!state.cells.has(keyOf(coordinate.q, coordinate.r))) fail("#REF!");
          return this.valueAt(coordinate);
        }
        case "STEP":
        case "WRAP":
        case "STING": {
          const coordinate = stepCoordinate(
            this.coordinate,
            this.directionFromArgument(args[0]),
            Math.max(0, Math.trunc(numeric(args[1] ?? 1))),
            state.wrap,
          );
          return this.valueAt(coordinate);
        }
        case "DISTANCE": {
          const start =
            args.length > 1 ? this.coordinateFromArgument(args[0]) : { ...this.coordinate };
          const destination =
            args.length > 0
              ? this.coordinateFromArgument(args.length > 1 ? args[1] : args[0])
              : { q: 0, r: 0 };
          return hexDistance(start, destination);
        }
        case "ADDRESS":
          if (!args.length) return addressOf(this.coordinate.q, this.coordinate.r);
          return addressOf(Math.trunc(numeric(args[0])), Math.trunc(numeric(args[1])));
        case "COORD": {
          const axis = String(args[0] ?? "Q").toUpperCase();
          if (axis === "Q") return this.coordinate.q;
          if (axis === "R") return this.coordinate.r;
          if (axis === "S") return -this.coordinate.q - this.coordinate.r;
          fail("#REF!");
        }
        case "RINGCOUNT": {
          const radius = Math.max(0, Math.trunc(numeric(args[0] ?? 1)));
          return radius === 0 ? 1 : radius * 6;
        }
        case "DISKCOUNT":
          return Math.max(0, diskCoordinates(this.coordinate, numeric(args[0] ?? 1)).length - 1);
        case "RAYCOUNT":
          return rayCoordinates(
            this.coordinate,
            this.directionFromArgument(args[0]),
            numeric(args[1] ?? HIVE_RADIUS),
          ).length;
        case "WEDGECOUNT":
          return wedgeCoordinates(
            this.coordinate,
            this.directionFromArgument(args[0]),
            numeric(args[1] ?? 1),
          ).length;
        case "PATHLENGTH":
          return hexDistance(this.coordinate, this.coordinateFromArgument(args[0]));
        case "HIVEMIND": {
          const coordinates = diskCoordinates(this.coordinate, numeric(args[0] ?? 1)).slice(1);
          return average(flattenNumbers(valuesAtRange(coordinates)));
        }
        default:
          fail("#NAME?");
      }
    }
  }

  function evaluateCell(cellKey, stack, memo) {
    if (memo.has(cellKey)) return memo.get(cellKey);
    if (stack.has(cellKey)) fail("#ORBIT!");
    const cell = state.cells.get(cellKey);
    if (!cell) return 0;

    const input = cell.input.trim();
    if (!input.startsWith("=")) {
      const value = input === "" ? 0 : Number.isFinite(Number(input)) ? Number(input) : input;
      memo.set(cellKey, value);
      return value;
    }

    const nextStack = new Set(stack);
    nextStack.add(cellKey);
    const parser = new FormulaParser(input.slice(1), cell, (dependencyKey) =>
      evaluateCell(dependencyKey, nextStack, memo),
    );
    const value = parser.parse();
    if (typeof value === "number" && !Number.isFinite(value)) fail("#VALUE!");
    if (Array.isArray(value)) fail("#VALUE!");
    memo.set(cellKey, value);
    return value;
  }

  function evaluateAll() {
    const memo = new Map();
    for (const cell of state.cells.values()) {
      try {
        cell.computed = evaluateCell(cell.key, new Set(), memo);
        cell.error = null;
      } catch (error) {
        const message = String(error?.message ?? "#BUZZ!");
        cell.computed = message.startsWith("#") ? message : "#BUZZ!";
        cell.error = cell.computed;
      }
    }
  }

  function formatValue(value) {
    if (typeof value === "string") return value;
    if (!Number.isFinite(value)) return "#VALUE!";
    const absolute = Math.abs(value);
    if (absolute >= 10000) return value.toLocaleString(undefined, { maximumFractionDigits: 0 });
    if (absolute > 0 && absolute < 0.01) return value.toExponential(1);
    return Number(value.toFixed(1)).toLocaleString(undefined, { maximumFractionDigits: 1 });
  }

  function compactValue(value, maximumLength = 9) {
    const formatted = formatValue(value);
    return formatted.length > maximumLength
      ? `${formatted.slice(0, maximumLength - 1)}…`
      : formatted;
  }

  function mixColor(first, second, amount) {
    const from = first.match(/\w\w/g).map((part) => parseInt(part, 16));
    const to = second.match(/\w\w/g).map((part) => parseInt(part, 16));
    return `#${from
      .map((value, index) => Math.round(value + (to[index] - value) * amount).toString(16).padStart(2, "0"))
      .join("")}`;
  }

  function colorForValue(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "#f4cec5";
    const normalized = Math.max(0, Math.min(1, value / 190));
    if (normalized < 0.52) return mixColor("#e7f1e8", "#ffe495", normalized / 0.52);
    return mixColor("#ffe495", "#ef8a67", (normalized - 0.52) / 0.48);
  }

  function svgElement(name, attributes = {}) {
    const element = document.createElementNS(SVG_NS, name);
    for (const [attribute, value] of Object.entries(attributes)) {
      element.setAttribute(attribute, String(value));
    }
    return element;
  }

  function renderAxes() {
    dom.axisLayer.replaceChildren();
    const fragment = document.createDocumentFragment();
    const rayLength = HIVE_RADIUS + 0.65;
    for (const direction of DIRECTION_ORDER) {
      const vector = DIRECTIONS[direction];
      const end = axialToPixel(vector[0] * rayLength, vector[1] * rayLength);
      fragment.append(
        svgElement("line", {
          x1: 0,
          y1: 0,
          x2: end.x,
          y2: end.y,
          class: "axis-ray",
        }),
      );
      const badge = svgElement("g", { transform: `translate(${end.x} ${end.y})` });
      badge.append(svgElement("circle", { r: 13, class: "axis-badge" }));
      const text = svgElement("text", { y: 3.2, class: "axis-text" });
      text.textContent = direction;
      badge.append(text);
      fragment.append(badge);
    }
    dom.axisLayer.append(fragment);
  }

  function displayAddress(address) {
    return address.length > 11 ? `${address.slice(0, 10)}…` : address;
  }

  function renderCells() {
    const fragment = document.createDocumentFragment();
    const previewKeys = new Set(state.fillPreview.map((coordinate) => keyOf(coordinate.q, coordinate.r)));
    const points = hexagonPoints();

    for (const cell of state.cells.values()) {
      const position = axialToPixel(cell.q, cell.r);
      const classes = ["hex-cell"];
      if (cell.key === state.selected) classes.push("selected");
      if (cell.input.startsWith("=")) classes.push("formula-cell");
      if (cell.error) classes.push("error-cell");
      if (previewKeys.has(cell.key)) classes.push("fill-preview");

      const group = svgElement("g", {
        class: classes.join(" "),
        transform: `translate(${position.x} ${position.y})`,
        "data-cell-key": cell.key,
        role: "gridcell",
        tabindex: cell.key === state.selected ? 0 : -1,
        "aria-label": `${addressOf(cell.q, cell.r)}, ${formatValue(cell.computed)}${cell.input.startsWith("=") ? ", formula" : ""}`,
      });
      group.append(
        svgElement("polygon", {
          points,
          class: "cell-body",
          fill: colorForValue(cell.computed),
        }),
      );

      const address = svgElement("text", { y: -13, class: "cell-address" });
      address.textContent = displayAddress(addressOf(cell.q, cell.r));
      group.append(address);

      const value = svgElement("text", { y: 7, class: "cell-value" });
      value.textContent = compactValue(cell.computed);
      group.append(value);

      if (cell.note) {
        const note = svgElement("text", { y: 19, class: "cell-note" });
        note.textContent = cell.note.length > 15 ? `${cell.note.slice(0, 14)}…` : cell.note;
        group.append(note);
      }

      if (cell.input.startsWith("=")) {
        const mark = svgElement("text", { x: -23, y: -18, class: "formula-mark" });
        mark.textContent = "ƒ";
        group.append(mark);
      }
      if (cell.q === 0 && cell.r === 0) {
        const queen = svgElement("text", { x: 22, y: -18, class: "queen-mark" });
        queen.textContent = "♛";
        group.append(queen);
      }
      fragment.append(group);
    }
    dom.cellsLayer.replaceChildren(fragment);
    renderInteraction();
  }

  function renderInteraction() {
    dom.interactionLayer.replaceChildren();
    const selected = state.cells.get(state.selected);
    if (!selected) return;
    const source = axialToPixel(selected.q, selected.r);

    if (state.fillPreview.length) {
      const last = state.fillPreview[state.fillPreview.length - 1];
      const destination = axialToPixel(last.q, last.r);
      dom.interactionLayer.append(
        svgElement("line", {
          x1: source.x,
          y1: source.y,
          x2: destination.x,
          y2: destination.y,
          class: "fill-guide",
        }),
      );
    }

    const handleOffset = rotateGridPoint(HEX_SIZE * 0.5, HEX_SIZE * ROOT_3 * 0.5);
    const handlePosition = {
      x: source.x + handleOffset.x,
      y: source.y + handleOffset.y,
    };
    dom.interactionLayer.append(
      svgElement("circle", {
        cx: handlePosition.x,
        cy: handlePosition.y,
        r: 5.5,
        class: "fill-handle",
        "data-fill-handle": "true",
        "aria-label": "Drag to autofill in any of six directions",
      }),
    );
  }

  function formulaDescription(cell) {
    if (cell.error) {
      if (cell.error === "#ORBIT!") return "A circular reference achieved orbit. It will remain there indefinitely.";
      return `${cell.error} — a tiny bee is already investigating.`;
    }
    if (!cell.input.startsWith("=")) {
      return typeof cell.computed === "number"
        ? "A stubborn, artisanal constant. No neighboring cells were consulted."
        : "Plain text. Numerically useless, emotionally valid.";
    }
    if (cell.input.includes("INWARD")) {
      return "Walks one ring toward QUEEN, keeps 88%, then adds locally sourced pollen noise.";
    }
    if (cell.input.includes("RING")) {
      return "Consults an entire ring of nearby stakeholders before making a number.";
    }
    if (/\b(DISK|HONEYCOMB|COLONY)\b/.test(cell.input)) {
      return "Audits a compact hexagonal district: every cell within the requested radius.";
    }
    if (/\b(RAY|SPOKE|WAGGLE)\b/.test(cell.input)) {
      return "Projects a one-cell-wide range along a spoke until the edge—or through it.";
    }
    if (cell.input.includes("WEDGE")) {
      return "Rolls up a 120-degree slice of the org chart. Synergy has an angle now.";
    }
    if (/\b(PATH|ROUTE)\b/.test(cell.input)) {
      return "Follows a deterministic shortest path between hive addresses.";
    }
    if (/\b(XLOOKUP|MATCH|INDEX)\b/.test(cell.input)) {
      return "Performs a lookup over a hex-shaped range. VLOOKUP has lost its sense of vertical.";
    }
    if (/\b(MEDIAN|MODE|STDEV|VAR|PERCENTILE|RANK)\b/.test(cell.input)) {
      return "Applies respectable statistics to a deeply unserious geometry.";
    }
    if (/\b(CONCAT|TEXTJOIN|UPPER|LOWER|PROPER)\b/.test(cell.input)) {
      return "Turns nearby data into text, because eventually every analysis becomes a label.";
    }
    if (cell.input.includes("NEIGHBOR")) {
      return "Asks all six immediate neighbors. Consensus may create an orbital reference.";
    }
    if (/\b(NE|NW|SE|SW|E|W)\b/.test(cell.input)) {
      return "Uses relative compass references. Drag it and those directions travel with the formula.";
    }
    if (cell.input.includes("CELL")) {
      return "Uses a fixed hive address. This reference refuses to move during autofill.";
    }
    return "A valid hexpression, pending review by the Formula Apiary.";
  }

  function renderInspector() {
    const cell = state.cells.get(state.selected);
    if (!cell) return;
    const address = addressOf(cell.q, cell.r);
    const value = formatValue(cell.computed);

    dom.addressValue.textContent = address;
    dom.formulaInput.value = cell.input;
    dom.inspectorAddress.textContent = address;
    dom.identityValue.textContent = compactValue(cell.computed, 8);
    dom.identityLabel.textContent = cell.label;
    dom.identityNote.textContent = cell.note || (cell.input.startsWith("=") ? "Distributed Nectar Forecast" : "Unlabeled Honey Asset");
    dom.coordinateLine.textContent = `axial q ${cell.q} · r ${cell.r} · s ${-cell.q - cell.r}`;
    dom.inspectorFormula.textContent = cell.input || "(empty)";
    dom.formulaExplanation.textContent = formulaDescription(cell);

    dom.formulaState.className = "formula-state";
    if (cell.error) {
      dom.formulaState.classList.add("error");
      dom.formulaState.lastElementChild.textContent = cell.error;
    } else if (cell.input.startsWith("=")) {
      dom.formulaState.classList.add("formula");
      dom.formulaState.lastElementChild.textContent = "hexpression";
    } else {
      dom.formulaState.lastElementChild.textContent = "constant";
    }

    const identityPath = document.querySelector(".identity-hex path");
    if (identityPath) identityPath.style.fill = colorForValue(cell.computed);

    const neighborFragment = document.createDocumentFragment();
    for (const direction of DIRECTION_ORDER) {
      const coordinate = neighborCoordinate(cell, direction, state.wrap);
      const neighbor = coordinate ? state.cells.get(keyOf(coordinate.q, coordinate.r)) : null;
      const item = document.createElement("button");
      item.className = "neighbor-item";
      if (neighbor) item.dataset.neighborKey = neighbor.key;

      const directionBadge = document.createElement("span");
      directionBadge.className = "neighbor-direction";
      directionBadge.textContent = direction;
      const data = document.createElement("span");
      data.className = "neighbor-data";
      const strong = document.createElement("strong");
      strong.textContent = neighbor ? formatValue(neighbor.computed) : "∅";
      const addressLine = document.createElement("span");
      addressLine.textContent = neighbor ? addressOf(neighbor.q, neighbor.r) : "edge";
      data.append(strong, addressLine);
      item.append(directionBadge, data);
      neighborFragment.append(item);
    }
    dom.neighborList.replaceChildren(neighborFragment);

    const selectionCells = state.selectedKeys.map((key) => state.cells.get(key)).filter(Boolean);
    const numbers = selectionCells
      .map((selectedCell) => selectedCell.computed)
      .filter((computed) => typeof computed === "number" && Number.isFinite(computed));
    const sum = numbers.reduce((total, number) => total + number, 0);
    const average = numbers.length ? sum / numbers.length : 0;
    dom.statusSum.textContent = formatValue(sum);
    dom.statusAverage.textContent = formatValue(average);
    dom.statusMorale.textContent = `${Math.round(76 + (Math.abs(average) % 18))}%`;
    dom.selectionSummary.textContent = `${selectionCells.length} cell${selectionCells.length === 1 ? "" : "s"} selected`;

    const globeStrong = dom.globeSelection.querySelector("strong");
    const globeValue = dom.globeSelection.querySelector("em");
    globeStrong.textContent = address;
    globeValue.textContent = value;
  }

  function renderAll({ evaluate = false } = {}) {
    if (evaluate) evaluateAll();
    renderCells();
    renderInspector();
    updateHistoryButtons();
  }

  function selectCell(cellKey, { revealInspector = true } = {}) {
    if (!state.cells.has(cellKey)) return;
    state.selected = cellKey;
    state.selectedKeys = [cellKey];
    state.fillPreview = [];
    if (revealInspector) dom.inspector.classList.remove("closed");
    renderCells();
    renderInspector();
  }

  function snapshot() {
    return {
      inputs: Array.from(state.cells, ([key, cell]) => [key, cell.input]),
      pollenEpoch: state.pollenEpoch,
      selected: state.selected,
    };
  }

  function restoreSnapshot(saved) {
    for (const [key, input] of saved.inputs) {
      const cell = state.cells.get(key);
      if (cell) cell.input = input;
    }
    state.pollenEpoch = saved.pollenEpoch ?? 0;
    state.selected = state.cells.has(saved.selected) ? saved.selected : state.selected;
    state.selectedKeys = [state.selected];
    renderAll({ evaluate: true });
  }

  function recordHistory() {
    state.history.push(snapshot());
    if (state.history.length > 60) state.history.shift();
    state.future = [];
    updateHistoryButtons();
  }

  function updateHistoryButtons() {
    dom.undoButton.disabled = state.history.length === 0;
    dom.redoButton.disabled = state.future.length === 0;
  }

  function undo() {
    if (!state.history.length) return;
    state.future.push(snapshot());
    restoreSnapshot(state.history.pop());
    showToast("Undid one organizational decision.");
  }

  function redo() {
    if (!state.future.length) return;
    state.history.push(snapshot());
    restoreSnapshot(state.future.pop());
    showToast("Redid it. Bold.");
  }

  function applyFormula() {
    const cell = state.cells.get(state.selected);
    if (!cell) return;
    const nextInput = dom.formulaInput.value.trim();
    if (nextInput === cell.input) return;
    recordHistory();
    cell.input = nextInput;
    state.selectedKeys = [cell.key];
    renderAll({ evaluate: true });
    showToast(nextInput.startsWith("=") ? "Hexpression accepted by the hive." : "Constant installed without peer review.");
  }

  function updateViewBox() {
    const base = fittedViewDimensions();
    const width = base.width / state.camera.zoom;
    const height = base.height / state.camera.zoom;
    dom.svg.setAttribute(
      "viewBox",
      `${state.camera.x - width / 2} ${state.camera.y - height / 2} ${width} ${height}`,
    );
    dom.zoomReadout.textContent = `${Math.round(state.camera.zoom * 100)}%`;
  }

  function fittedViewDimensions() {
    const rect = dom.svg.getBoundingClientRect();
    const viewportAspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    const contentAspect = FIT_VIEW.width / FIT_VIEW.height;
    if (viewportAspect >= contentAspect) {
      return { width: FIT_VIEW.height * viewportAspect, height: FIT_VIEW.height };
    }
    return { width: FIT_VIEW.width, height: FIT_VIEW.width / viewportAspect };
  }

  function zoomBy(factor, anchor = null) {
    const previousZoom = state.camera.zoom;
    const nextZoom = Math.max(0.68, Math.min(2.6, previousZoom * factor));
    if (anchor) {
      const base = fittedViewDimensions();
      const oldWidth = base.width / previousZoom;
      const oldHeight = base.height / previousZoom;
      const newWidth = base.width / nextZoom;
      const newHeight = base.height / nextZoom;
      const relativeX = anchor.x / anchor.rect.width;
      const relativeY = anchor.y / anchor.rect.height;
      const worldX = state.camera.x - oldWidth / 2 + relativeX * oldWidth;
      const worldY = state.camera.y - oldHeight / 2 + relativeY * oldHeight;
      state.camera.x = worldX - (relativeX - 0.5) * newWidth;
      state.camera.y = worldY - (relativeY - 0.5) * newHeight;
    }
    state.camera.zoom = nextZoom;
    updateViewBox();
  }

  function fitView() {
    state.camera = { x: 0, y: 0, zoom: 1 };
    updateViewBox();
  }

  function eventToWorld(event) {
    const rect = dom.svg.getBoundingClientRect();
    const viewBox = dom.svg.viewBox.baseVal;
    return {
      x: viewBox.x + ((event.clientX - rect.left) / rect.width) * viewBox.width,
      y: viewBox.y + ((event.clientY - rect.top) / rect.height) * viewBox.height,
    };
  }

  function bestFillPath(source, point) {
    let best = null;
    for (const direction of DIRECTION_ORDER) {
      for (let amount = 1; amount <= HIVE_RADIUS * 2; amount += 1) {
        const coordinate = stepCoordinate(source, direction, amount, false);
        if (!coordinate) break;
        const pixel = axialToPixel(coordinate.q, coordinate.r);
        const distance = Math.hypot(pixel.x - point.x, pixel.y - point.y);
        if (!best || distance < best.distance) best = { direction, amount, distance };
      }
    }
    if (!best || best.distance > HEX_SIZE * 1.8) return { path: [], direction: null };
    const path = [];
    for (let amount = 1; amount <= best.amount; amount += 1) {
      const coordinate = stepCoordinate(source, best.direction, amount, false);
      if (coordinate) path.push(coordinate);
    }
    return { path, direction: best.direction };
  }

  function beginFill(event) {
    event.preventDefault();
    event.stopPropagation();
    const sourceCell = state.cells.get(state.selected);
    if (!sourceCell) return;
    state.fillSource = { q: sourceCell.q, r: sourceCell.r };
    state.filling = { pointerId: event.pointerId };
    state.fillPreview = [];
    dom.svg.setPointerCapture(event.pointerId);
    dom.onboarding.classList.add("hidden");
  }

  function updateFill(event) {
    if (!state.filling || state.filling.pointerId !== event.pointerId) return;
    const result = bestFillPath(state.fillSource, eventToWorld(event));
    const previous = state.fillPreview.map((coordinate) => keyOf(coordinate.q, coordinate.r)).join("|");
    const next = result.path.map((coordinate) => keyOf(coordinate.q, coordinate.r)).join("|");
    if (previous === next) return;
    state.fillPreview = result.path;
    state.fillDirection = result.direction;
    renderCells();
  }

  function finishFill(event) {
    if (!state.filling || state.filling.pointerId !== event.pointerId) return;
    const preview = [...state.fillPreview];
    const direction = state.fillDirection;
    const sourceKey = keyOf(state.fillSource.q, state.fillSource.r);
    const source = state.cells.get(sourceKey);
    state.filling = null;
    state.fillPreview = [];
    state.fillDirection = null;
    if (dom.svg.hasPointerCapture(event.pointerId)) dom.svg.releasePointerCapture(event.pointerId);

    if (!preview.length || !source) {
      renderCells();
      return;
    }

    recordHistory();
    for (const coordinate of preview) {
      const destination = state.cells.get(keyOf(coordinate.q, coordinate.r));
      if (destination) destination.input = source.input;
    }
    state.selectedKeys = [sourceKey, ...preview.map((coordinate) => keyOf(coordinate.q, coordinate.r))];
    state.selected = keyOf(preview.at(-1).q, preview.at(-1).r);
    renderAll({ evaluate: true });
    showToast(
      `${source.input.startsWith("=") ? "Formula" : "Value"} flew ${direction} across ${preview.length} cell${preview.length === 1 ? "" : "s"}.`,
    );
  }

  function startPan(event) {
    if (event.button !== 0) return;
    state.panning = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      cameraX: state.camera.x,
      cameraY: state.camera.y,
    };
    dom.svg.classList.add("panning");
    dom.svg.setPointerCapture(event.pointerId);
  }

  function updatePan(event) {
    if (!state.panning || state.panning.pointerId !== event.pointerId) return;
    const rect = dom.svg.getBoundingClientRect();
    const viewBox = dom.svg.viewBox.baseVal;
    state.camera.x =
      state.panning.cameraX - ((event.clientX - state.panning.clientX) / rect.width) * viewBox.width;
    state.camera.y =
      state.panning.cameraY - ((event.clientY - state.panning.clientY) / rect.height) * viewBox.height;
    updateViewBox();
  }

  function finishPan(event) {
    if (!state.panning || state.panning.pointerId !== event.pointerId) return;
    state.panning = null;
    dom.svg.classList.remove("panning");
    if (dom.svg.hasPointerCapture(event.pointerId)) dom.svg.releasePointerCapture(event.pointerId);
  }

  function setView(mode) {
    if (mode !== "grid" && mode !== "globe") return;
    state.view = mode;
    dom.gridSurface.classList.toggle("active", mode === "grid");
    dom.globeSurface.classList.toggle("active", mode === "globe");
    document.querySelectorAll(".view-switcher button").forEach((button) => {
      const active = button.dataset.mode === mode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    if (mode === "globe") {
      if (!state.wrap) {
        state.wrap = true;
        dom.wrapToggle.checked = true;
        renderAll({ evaluate: true });
      }
      if (!state.globe.focusedOnce) {
        focusSelectedOnGlobe();
        state.globe.focusedOnce = true;
      }
      showToast("Planet mode engaged. Edge cases have been abolished.");
    }
    const nextHash = mode === "globe" ? "#planet" : "";
    if (window.location.hash !== nextHash) {
      history.replaceState(null, "", `${window.location.pathname}${window.location.search}${nextHash}`);
    }
  }

  function createGlobePoints() {
    const cells = [...state.cells.values()].sort((a, b) => {
      const ringDifference = hexDistance(a) - hexDistance(b);
      if (ringDifference) return ringDifference;
      return Math.atan2(a.r, a.q) - Math.atan2(b.r, b.q);
    });
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const pentagons = new Set(
      Array.from({ length: PENTAGON_COUNT }, (_, index) =>
        Math.floor(((index + 0.35) * cells.length) / PENTAGON_COUNT),
      ),
    );

    state.globe.points = cells.map((cell, index) => {
      const y = 1 - (2 * (index + 0.5)) / cells.length;
      const radial = Math.sqrt(Math.max(0, 1 - y * y));
      const angle = index * goldenAngle;
      return {
        key: cell.key,
        x: Math.cos(angle) * radial,
        y,
        z: Math.sin(angle) * radial,
        sides: pentagons.has(index) ? 5 : 6,
      };
    });
  }

  function rotatePoint(point) {
    const cosYaw = Math.cos(state.globe.yaw);
    const sinYaw = Math.sin(state.globe.yaw);
    const x1 = point.x * cosYaw + point.z * sinYaw;
    const z1 = -point.x * sinYaw + point.z * cosYaw;
    const cosPitch = Math.cos(state.globe.pitch);
    const sinPitch = Math.sin(state.globe.pitch);
    return {
      x: x1,
      y: point.y * cosPitch - z1 * sinPitch,
      z: point.y * sinPitch + z1 * cosPitch,
    };
  }

  function focusSelectedOnGlobe() {
    const point = state.globe.points.find((candidate) => candidate.key === state.selected);
    if (!point) return;
    state.globe.yaw = Math.atan2(-point.x, point.z);
    const horizontal = Math.sqrt(point.x * point.x + point.z * point.z);
    state.globe.pitch = Math.atan2(point.y, horizontal);
  }

  function drawPolygon(context, x, y, radius, sides, rotation = 0) {
    context.beginPath();
    for (let index = 0; index < sides; index += 1) {
      const angle = rotation + (index / sides) * Math.PI * 2;
      const pointX = x + Math.cos(angle) * radius;
      const pointY = y + Math.sin(angle) * radius;
      if (index === 0) context.moveTo(pointX, pointY);
      else context.lineTo(pointX, pointY);
    }
    context.closePath();
  }

  function resizeCanvas() {
    const rect = dom.canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * ratio));
    const height = Math.max(1, Math.round(rect.height * ratio));
    if (dom.canvas.width !== width || dom.canvas.height !== height) {
      dom.canvas.width = width;
      dom.canvas.height = height;
    }
    return { width: rect.width, height: rect.height, ratio };
  }

  function drawGlobe(timestamp) {
    const { width, height, ratio } = resizeCanvas();
    const context = dom.canvas.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const delta = Math.min(40, timestamp - state.globe.lastFrame);
    state.globe.lastFrame = timestamp;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (state.view === "globe" && !state.globe.dragging && !reduceMotion) {
      state.globe.yaw += delta * 0.000075;
    }

    const radius = Math.max(80, Math.min(height * 0.42, width * 0.31));
    const centerX = width * (width < 650 ? 0.52 : 0.53);
    const centerY = height * 0.54;

    context.save();
    context.shadowColor = "rgba(255, 197, 54, .12)";
    context.shadowBlur = radius * 0.18;
    context.beginPath();
    context.arc(centerX, centerY, radius * 1.015, 0, Math.PI * 2);
    context.fillStyle = "#1d211b";
    context.fill();
    context.restore();

    const globeGradient = context.createRadialGradient(
      centerX - radius * 0.34,
      centerY - radius * 0.4,
      radius * 0.08,
      centerX,
      centerY,
      radius * 1.05,
    );
    globeGradient.addColorStop(0, "#3d4738");
    globeGradient.addColorStop(0.55, "#20251e");
    globeGradient.addColorStop(1, "#0c0e0b");
    context.beginPath();
    context.arc(centerX, centerY, radius, 0, Math.PI * 2);
    context.fillStyle = globeGradient;
    context.fill();
    context.strokeStyle = "rgba(229, 206, 137, .16)";
    context.lineWidth = 1;
    context.stroke();

    const projected = state.globe.points
      .map((point) => ({ point, rotated: rotatePoint(point) }))
      .sort((a, b) => a.rotated.z - b.rotated.z);
    state.globe.projected = [];

    for (const item of projected) {
      const { point, rotated } = item;
      if (rotated.z < -0.15) continue;
      const perspective = 0.96 + rotated.z * 0.04;
      const x = centerX + rotated.x * radius * perspective;
      const y = centerY - rotated.y * radius * perspective;
      const cell = state.cells.get(point.key);
      const tileRadius = radius * 0.128 * (0.86 + rotated.z * 0.13);
      const edgeFade = Math.max(0.18, Math.min(1, (rotated.z + 0.14) / 0.46));

      drawPolygon(
        context,
        x,
        y,
        tileRadius,
        point.sides,
        point.sides === 5 ? -Math.PI / 2 : Math.PI / 6,
      );
      context.globalAlpha = edgeFade * 0.92;
      context.fillStyle = colorForValue(cell.computed);
      context.fill();
      context.strokeStyle =
        point.sides === 5 ? "rgba(255, 194, 31, .9)" : "rgba(17, 22, 16, .58)";
      context.lineWidth = point.sides === 5 ? 1.6 : 1.1;
      context.stroke();
      context.globalAlpha = 1;

      if (point.key === state.selected) {
        drawPolygon(context, x, y, tileRadius + 3, point.sides, point.sides === 5 ? -Math.PI / 2 : Math.PI / 6);
        context.strokeStyle = "#ffd152";
        context.lineWidth = 3;
        context.stroke();
        context.shadowColor = "rgba(255, 195, 31, .65)";
        context.shadowBlur = 14;
        context.stroke();
        context.shadowBlur = 0;

        if (rotated.z > 0.42 && tileRadius > 18) {
          context.fillStyle = "rgba(31, 28, 19, .82)";
          context.font = `700 ${Math.max(7, tileRadius * 0.28)}px ${getComputedStyle(document.body).fontFamily}`;
          context.textAlign = "center";
          context.textBaseline = "middle";
          context.fillText(displayAddress(addressOf(cell.q, cell.r)), x, y - 4);
          context.font = `800 ${Math.max(9, tileRadius * 0.37)}px ${getComputedStyle(document.body).fontFamily}`;
          context.fillText(formatValue(cell.computed), x, y + 7);
        }
      }

      state.globe.projected.push({
        key: point.key,
        x,
        y,
        radius: tileRadius,
        depth: rotated.z,
      });
    }

    const shade = context.createRadialGradient(
      centerX + radius * 0.35,
      centerY + radius * 0.2,
      radius * 0.4,
      centerX + radius * 0.2,
      centerY + radius * 0.1,
      radius * 1.25,
    );
    shade.addColorStop(0, "rgba(0, 0, 0, 0)");
    shade.addColorStop(0.72, "rgba(0, 0, 0, .08)");
    shade.addColorStop(1, "rgba(0, 0, 0, .6)");
    context.beginPath();
    context.arc(centerX, centerY, radius, 0, Math.PI * 2);
    context.fillStyle = shade;
    context.fill();

    requestAnimationFrame(drawGlobe);
  }

  function globePointerPosition(event) {
    const rect = dom.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function beginGlobeDrag(event) {
    const position = globePointerPosition(event);
    state.globe.dragging = {
      pointerId: event.pointerId,
      startX: position.x,
      startY: position.y,
      lastX: position.x,
      lastY: position.y,
      moved: false,
    };
    dom.canvas.classList.add("dragging");
    dom.canvas.setPointerCapture(event.pointerId);
  }

  function updateGlobeDrag(event) {
    const dragging = state.globe.dragging;
    if (!dragging || dragging.pointerId !== event.pointerId) return;
    const position = globePointerPosition(event);
    const dx = position.x - dragging.lastX;
    const dy = position.y - dragging.lastY;
    if (Math.hypot(position.x - dragging.startX, position.y - dragging.startY) > 4) dragging.moved = true;
    state.globe.yaw += dx * 0.008;
    state.globe.pitch = Math.max(-1.35, Math.min(1.35, state.globe.pitch + dy * 0.007));
    dragging.lastX = position.x;
    dragging.lastY = position.y;
  }

  function finishGlobeDrag(event) {
    const dragging = state.globe.dragging;
    if (!dragging || dragging.pointerId !== event.pointerId) return;
    const position = globePointerPosition(event);
    if (!dragging.moved) {
      const nearest = state.globe.projected
        .filter((projected) => projected.depth > 0.05)
        .map((projected) => ({
          ...projected,
          distance: Math.hypot(projected.x - position.x, projected.y - position.y),
        }))
        .filter((projected) => projected.distance <= projected.radius * 1.1)
        .sort((a, b) => a.distance - b.distance)[0];
      if (nearest) selectCell(nearest.key, { revealInspector: false });
    }
    state.globe.dragging = null;
    dom.canvas.classList.remove("dragging");
    if (dom.canvas.hasPointerCapture(event.pointerId)) dom.canvas.releasePointerCapture(event.pointerId);
  }

  let toastTimer = null;
  function showToast(message) {
    window.clearTimeout(toastTimer);
    dom.toast.textContent = message;
    dom.toast.classList.add("visible");
    toastTimer = window.setTimeout(() => dom.toast.classList.remove("visible"), 2400);
  }

  function openFunctionGuide() {
    if (typeof dom.dialog.showModal === "function") dom.dialog.showModal();
    else dom.dialog.setAttribute("open", "");
  }

  function insertReference(reference) {
    const input = dom.formulaInput;
    const existing = input.value.startsWith("=") ? input.value : "=";
    const start = input.selectionStart ?? existing.length;
    const end = input.selectionEnd ?? existing.length;
    const spacer = start > 1 && !/[\s(,+\-*/]$/.test(existing.slice(0, start)) ? " + " : "";
    input.value = `${existing.slice(0, start)}${spacer}${reference}${existing.slice(end)}`;
    input.focus();
    const cursor = start + spacer.length + reference.length;
    input.setSelectionRange(cursor, cursor);
  }

  function moveSelection(direction) {
    const current = coordinateFromKey(state.selected);
    const next = neighborCoordinate(current, direction, state.wrap);
    if (next) selectCell(keyOf(next.q, next.r));
  }

  function bindEvents() {
    dom.svg.addEventListener("click", (event) => {
      const cellGroup = event.target.closest?.("[data-cell-key]");
      if (cellGroup) selectCell(cellGroup.dataset.cellKey);
    });
    dom.svg.addEventListener("dblclick", (event) => {
      const cellGroup = event.target.closest?.("[data-cell-key]");
      if (!cellGroup) return;
      selectCell(cellGroup.dataset.cellKey);
      dom.formulaInput.focus();
      dom.formulaInput.select();
    });
    dom.svg.addEventListener("pointerdown", (event) => {
      if (event.target.closest?.("[data-fill-handle]")) {
        beginFill(event);
        return;
      }
      if (event.target.closest?.("[data-cell-key]")) return;
      startPan(event);
    });
    dom.svg.addEventListener("pointermove", (event) => {
      if (state.filling) updateFill(event);
      else updatePan(event);
    });
    dom.svg.addEventListener("pointerup", (event) => {
      if (state.filling) finishFill(event);
      else finishPan(event);
    });
    dom.svg.addEventListener("pointercancel", (event) => {
      if (state.filling) finishFill(event);
      else finishPan(event);
    });
    dom.svg.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const rect = dom.svg.getBoundingClientRect();
        zoomBy(event.deltaY < 0 ? 1.1 : 0.91, {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
          rect,
        });
      },
      { passive: false },
    );

    dom.formulaInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        applyFormula();
        dom.svg.focus();
      }
      if (event.key === "Escape") {
        dom.formulaInput.value = state.cells.get(state.selected)?.input ?? "";
        dom.formulaInput.blur();
      }
    });
    byId("formula-submit").addEventListener("click", applyFormula);

    document.addEventListener("keydown", (event) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        dom.dialog.open
      ) {
        return;
      }
      const directionByArrow = {
        ArrowLeft: "W",
        ArrowRight: "E",
        ArrowUp: event.shiftKey ? "NE" : "NW",
        ArrowDown: event.shiftKey ? "SW" : "SE",
      };
      const directionByLetter = {
        w: "NW",
        e: "NE",
        a: "W",
        d: "E",
        z: "SW",
        x: "SE",
      };
      const letterKey =
        event.ctrlKey || event.metaKey || event.altKey ? "" : event.key.toLowerCase();
      const direction = directionByArrow[event.key] ?? directionByLetter[letterKey];
      if (direction) {
        event.preventDefault();
        moveSelection(direction);
      } else if (letterKey === "s") {
        event.preventDefault();
      } else if (event.key === "Enter") {
        event.preventDefault();
        dom.formulaInput.focus();
        dom.formulaInput.select();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        dom.formulaInput.value = "";
        applyFormula();
      }
    });

    byId("zoom-in").addEventListener("click", () => zoomBy(1.15));
    byId("zoom-out").addEventListener("click", () => zoomBy(0.87));
    byId("floating-plus").addEventListener("click", () => zoomBy(1.15));
    byId("floating-minus").addEventListener("click", () => zoomBy(0.87));
    byId("fit-view").addEventListener("click", fitView);
    dom.zoomReadout.addEventListener("click", fitView);

    document.querySelectorAll(".view-switcher button").forEach((button) => {
      button.addEventListener("click", () => setView(button.dataset.mode));
    });
    dom.wrapToggle.addEventListener("change", () => {
      state.wrap = dom.wrapToggle.checked;
      renderAll({ evaluate: true });
      showToast(
        state.wrap
          ? "Edges loop. Your reference may return from the other side."
          : "Edges restored. Please mind the drop.",
      );
    });

    dom.undoButton.addEventListener("click", undo);
    dom.redoButton.addEventListener("click", redo);
    byId("reset-button").addEventListener("click", () => {
      createDemoCells();
      state.history = [];
      state.future = [];
      renderAll({ evaluate: true });
      showToast("The hive has been restored to factory settings.");
    });

    dom.neighborList.addEventListener("click", (event) => {
      const item = event.target.closest("[data-neighbor-key]");
      if (item) selectCell(item.dataset.neighborKey);
    });
    byId("inspector-close").addEventListener("click", () => dom.inspector.classList.add("closed"));
    document.querySelectorAll("[data-insert]").forEach((button) => {
      button.addEventListener("click", () => insertReference(button.dataset.insert));
    });

    for (const id of ["fx-button", "help-button", "show-guide"]) {
      byId(id).addEventListener("click", openFunctionGuide);
    }
    dom.dialog.querySelectorAll("[data-formula]").forEach((button) => {
      button.addEventListener("click", () => {
        dom.formulaInput.value = button.dataset.formula;
        applyFormula();
        dom.dialog.close();
      });
    });
    byId("copy-formula").addEventListener("click", async () => {
      const formula = state.cells.get(state.selected)?.input ?? "";
      try {
        await navigator.clipboard.writeText(formula);
        showToast("Formula copied. Chain of custody already compromised.");
      } catch {
        showToast("Clipboard declined the formula on ethical grounds.");
      }
    });
    dom.addressBox.addEventListener("click", async () => {
      const address = addressOf(
        state.cells.get(state.selected).q,
        state.cells.get(state.selected).r,
      );
      try {
        await navigator.clipboard.writeText(address);
        showToast(`${address} copied to your tiny location clipboard.`);
      } catch {
        showToast(`${address}: commit this one to memory.`);
      }
    });
    byId("dismiss-onboarding").addEventListener("click", () => dom.onboarding.classList.add("hidden"));

    byId("swarm-menu").addEventListener("click", () => {
      state.pollenEpoch += 1;
      renderAll({ evaluate: true });
      showToast(`Swarm simulation ${state.pollenEpoch + 1} complete. Confidence remains decorative.`);
    });
    byId("format-menu").addEventListener("click", () =>
      showToast("Conditional formatting is already judging every cell."),
    );

    document.querySelectorAll("[data-toast]").forEach((button) => {
      button.addEventListener("click", () => showToast(button.dataset.toast));
    });

    byId("share-button").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText("https://hexcel.local/hive/nectar-forecast#QUEEN");
      } catch {
        // The visual gag still works when clipboard permission is unavailable.
      }
      dom.sharePopover.hidden = false;
      window.setTimeout(() => {
        dom.sharePopover.hidden = true;
      }, 3000);
    });

    dom.canvas.addEventListener("pointerdown", beginGlobeDrag);
    dom.canvas.addEventListener("pointermove", updateGlobeDrag);
    dom.canvas.addEventListener("pointerup", finishGlobeDrag);
    dom.canvas.addEventListener("pointercancel", finishGlobeDrag);
    window.addEventListener("resize", updateViewBox);
  }

  function initialize() {
    createDemoCells();
    evaluateAll();
    renderAxes();
    updateViewBox();
    renderAll();
    createGlobePoints();
    bindEvents();
    if (window.matchMedia("(max-width: 840px)").matches) dom.inspector.classList.add("closed");
    if (window.location.hash.toLowerCase() === "#planet") setView("globe");
    requestAnimationFrame(drawGlobe);

    window.setTimeout(() => {
      if (!dom.onboarding.classList.contains("hidden")) {
        dom.onboarding.animate(
          [
            { transform: "translateY(0)" },
            { transform: "translateY(-3px)" },
            { transform: "translateY(0)" },
          ],
          { duration: 650, easing: "ease-in-out" },
        );
      }
    }, 900);
  }

  initialize();
})();
