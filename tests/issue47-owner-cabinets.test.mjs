import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import test from "node:test";

const source = readFileSync(new URL("../test/app.js", import.meta.url), "utf8");
const component = source.slice(source.indexOf("function X0()"), source.indexOf("Se();function K0"));
const roles = ["carrier", "logistic", "supplier", "designer", "content", "purchasing", "certification"];
const users = roles.map(role => ({role, login: "test." + role, name: role}));

function mountPreview(payload, {principal = "owner", storage = new Map(), posted = []} = {}) {
  let index = 0;
  const state = [];
  const effects = new Set();
  const pendingEffects = [];
  const requests = [];
  const node = (type, props, key) => ({type, props, key});
  const preview = runInNewContext(component + "\nX0", {
    yo: {
      useState(initial) {
        const key = index++;
        if (!(key in state)) state[key] = initial;
        return [state[key], value => { state[key] = value; }];
      },
      useRef(initial) {
        const key = index++;
        if (!(key in state)) state[key] = {current: initial};
        return state[key];
      },
      useEffect(effect) {
        const key = index++;
        if (effects.has(key)) return;
        effects.add(key);
        pendingEffects.push(effect);
      },
    },
    window: {freightPreviewKey: "preview", freightNavigate: () => {}},
    sessionStorage: {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key)},
    fetch: async (path, options) => {
      const method = options?.method ?? "GET";
      requests.push(`${method} ${path}`);
      if (path === "/api/session?owner-check=1" && method === "GET") return {ok:true, json:async () => ({role: principal})};
      if (path === "/api/test-cabinets" && method === "GET") return {ok:true, json:async () => payload};
      assert.equal(path, "/api/test-cabinets");
      assert.equal(method, "POST");
      posted.push(JSON.parse(options.body).login);
      return {ok: true, json: async () => ({})};
    },
    r: node, o: node, J: value => value, ke: value => value,
  });
  function render() {
    index = 0;
    const tree = preview();
    pendingEffects.splice(0).forEach(effect => effect());
    const buttons = [];
    const alerts = [];
    const walk = value => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value?.props) {
        if (value.type === "button") buttons.push(value);
        if (value.props.role === "alert") alerts.push(value.props.children);
        walk(value.props.children);
      }
    };
    walk(tree);
    return {buttons, alerts};
  }
  return {render, requests};
}

async function openPreview(view) {
  const {buttons} = view.render();
  assert.deepEqual(view.requests, [], "Preview must never request data on mount");
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].props.children, "Загрузить кабинеты");
  await buttons[0].props.onClick();
  assert.deepEqual(view.requests, ["GET /api/session?owner-check=1", "GET /api/test-cabinets"]);
  return view.render().buttons;
}

test("Owner selects seven roles and can return to the eighth cabinet", async () => {
  const payload = {environment: "staging", presets: [], users};
  const storage = new Map();
  const posted = [];
  for (const role of roles) {
    // A successful selection navigates and mounts a new cabinet.
    const buttons = await openPreview(mountPreview(payload, {storage, posted}));
    const button = buttons.find(button => button.key === role);
    assert.equal(button.props.disabled, false);
    await button.props.onClick();
    assert.equal(storage.get("preview"), "test." + role);
  }
  const buttons = await openPreview(mountPreview(payload, {storage, posted}));
  assert.equal(buttons[0].props["aria-pressed"], false);
  await buttons[0].props.onClick();
  assert.equal(storage.has("preview"), false);
  assert.deepEqual(posted, [...users.map(user => user.login), ""]);
});

test("Unavailable role cannot be selected", async () => {
  const buttons = await openPreview(mountPreview({environment: "staging", presets: [], users: users.slice(0, 4)}));
  for (const role of roles.slice(4)) assert.equal(buttons.find(button => button.key === role).props.disabled, true);
});

test("A non-Owner session cannot load preview data or see role controls", async () => {
  const view = mountPreview({environment: "staging", presets: [], users}, {principal: "carrier"});
  const {buttons} = view.render();
  assert.deepEqual(view.requests, []);
  assert.equal(buttons.some(button => roles.includes(button.key)), false);
  await buttons[0].props.onClick();
  assert.deepEqual(view.requests, ["GET /api/session?owner-check=1"], "Rejected session must not request the preview payload");
  const rejected = view.render();
  assert.equal(rejected.buttons.some(button => roles.includes(button.key)), false);
  assert.match(rejected.alerts[0], /Доступ .* не подтверждён/);
});
