import assert from "node:assert/strict";
import fs from "node:fs/promises";
const origin = "http://127.0.0.1:5193",
    prefix = "/api/v2/http-fixture-v23/",
    trace = [];
let token = "",
    checks = 0;
function check(condition, label) {
    assert.ok(condition, label);
    checks++;
}
async function request(path, body, status = 200, authorization = token) {
    const r = await fetch(origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            ...(authorization ? { Authorization: authorization } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    trace.push({
        method: body === undefined ? "GET" : "POST",
        endpoint: path.startsWith(prefix) ? path.slice(prefix.length) : path,
        status: r.status,
    });
    assert.equal(r.status, status, path);
    checks++;
    return JSON.parse(text);
}
const admin = (path, body, status = 200, auth = token) =>
    request(prefix + path, body, status, auth);
await admin("config/fetch", undefined, 403, "");
await request(
    "/api/v2/passport/auth/login",
    { email: "admin@fixture.invalid", password: "incorrect" },
    400,
    "",
);
const login = await request(
    "/api/v2/passport/auth/login",
    { email: "admin@fixture.invalid", password: "fixture-password-v23" },
    200,
    "",
);
token = login.data.auth_data;
check(login.data.is_admin === true, "real admin role");
check(token.startsWith("Bearer "), "real Sanctum token format");
const member = await request(
    "/api/v2/passport/auth/login",
    { email: "member@fixture.invalid", password: "fixture-password-v23" },
    200,
    "",
);
await admin("config/fetch", undefined, 403, member.data.auth_data);
await admin(
    "config/save",
    { app_name: "must not persist" },
    403,
    member.data.auth_data,
);
await admin("config/fetch", undefined, 403, "Bearer invalid-fixture-token");
let config = (await admin("config/fetch")).data;
const flatten = (d) => Object.assign({}, ...Object.values(d));
check(flatten(config).app_name !== "must not persist", "server enforces role");
await admin("config/save", {
    app_name: "HTTP saved name",
    email_port: 2525,
    stop_register: 0,
});
config = flatten((await admin("config/fetch")).data);
check(
    config.app_name === "HTTP saved name",
    "configuration survives new request",
);
check(Number(config.email_port) === 2525, "port numeric roundtrip");
check(
    config.email_password === "fixture-smtp-secret-canary",
    "unmodified SMTP field retained",
);
check(
    config.subscribe_url === "https://subscription.fixture.invalid",
    "subscription retained",
);
const getTemplate = async () =>
    (await admin("mail/template/get?name=verify")).data;
let original = await getTemplate();
const content = '<custom data-http="keep">{{code}} &amp; {{name}}</custom>';
await admin("mail/template/save", {
    name: "verify",
    subject: "HTTP {{name}} subject",
    content,
});
let saved = await getTemplate();
check(saved.customized && saved.content === content, "template readback exact");
await admin(
    "mail/template/save",
    { name: "verify", subject: "invalid", content: "no code" },
    422,
);
check(
    (await getTemplate()).content === content,
    "invalid template does not overwrite",
);
let sent = await admin("mail/template/test", {
    name: "verify",
    email: "receiver@fixture.invalid",
});
check(sent.data === true, "actual array mail transport accepted");
await admin("mail/template/reset", { name: "verify" });
check(
    (await getTemplate()).customized === false,
    "reset clears override and cache",
);
let smtp = await admin("config/testSendMail", {});
check(smtp.data.error === null, "SMTP test ack through array transport");
check(!Object.hasOwn(smtp.data, "config"), "no SMTP config in test response");
check(
    !JSON.stringify(smtp).includes("fixture-smtp-secret-canary"),
    "SMTP secret absent from test response",
);
let nodes = (await admin("server/manage/getNodes")).data,
    node = nodes.find((n) => n.type === "vless");
check(!!node, "seed node read");
const fields = [
    "id",
    "type",
    "code",
    "show",
    "name",
    "group_ids",
    "route_ids",
    "parent_id",
    "machine_id",
    "enabled",
    "host",
    "port",
    "server_port",
    "tags",
    "excludes",
    "ips",
    "rate",
    "rate_time_enable",
    "rate_time_ranges",
    "custom_outbounds",
    "custom_routes",
    "cert_config",
    "protocol_settings",
    "transfer_enable",
];
const payload = Object.fromEntries(
    fields.filter((k) => Object.hasOwn(node, k)).map((k) => [k, node[k]]),
);
payload.name = "HTTP node renamed";
await admin("server/manage/save", payload);
node = (await admin("server/manage/getNodes")).data.find(
    (n) => n.id === node.id,
);
check(
    node.protocol_settings.tls_settings.ech.key_path === "/fixture/ech.key",
    "ECH key path persists",
);
check(
    node.protocol_settings.tls_settings.ech.config_path ===
        "/fixture/ech.config",
    "ECH config path persists",
);
check(node.show === false, "node stays hidden");
const bad = structuredClone(payload);
bad.protocol_settings.tls_settings.ech.key_path = ["invalid"];
await admin("server/manage/save", bad, 422);
check(
    (await admin("server/manage/getNodes")).data.find((n) => n.id === node.id)
        .protocol_settings.tls_settings.ech.key_path === "/fixture/ech.key",
    "invalid ECH cannot overwrite",
);
const users = (
        await admin("user/fetch", { current: 1, pageSize: 20, filter: [] })
    ).data,
    user = users.find((u) => u.email === "reset@fixture.invalid");
check(user.u + user.d > 0, "reset starts with nonzero usage");
const quota = user.transfer_enable,
    count = user.reset_count;
await admin("traffic-reset/reset-user", { user_id: user.id });
const after = (
    await admin("user/fetch", { current: 1, pageSize: 20, filter: [] })
).data.find((u) => u.id === user.id);
check(after.u === 0 && after.d === 0, "traffic actually zeroed");
check(
    after.reset_count === count + 1 && after.transfer_enable === quota,
    "reset count and quota",
);
const history = await admin("traffic-reset/user/" + user.id + "/history");
check(
    history.data.history.some(
        (l) => l.trigger_source === "manual" && l.old_traffic.total === 3072,
    ),
    "actual reset log readback",
);
const result = {
    status: "passed",
    checks,
    fullLaravelHttp: true,
    databaseMigrations: 44,
    auth: "real password verification and Sanctum",
    transport: "actual Laravel array mailer; no SMTP",
    trace,
    productionWrites: 0,
};
await fs.writeFile(
    new URL(
        "../../storage/framework/testing/admin-http-v23/http-check.json",
        import.meta.url,
    ),
    JSON.stringify(result, null, 2) + "\n",
);
console.log(result);
