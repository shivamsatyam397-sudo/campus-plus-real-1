const $ = (s) => document.querySelector(s);
const main = $("main"), header = $("header");
const CATS = ["Classroom","Wi-Fi","Electricity","Water & Sanitation","Library","Laboratory","Other"];
const ST = { reported:"Reported", assigned:"Assigned", in_progress:"In Progress", resolved:"Resolved", rejected:"Rejected" };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const date = (v) => new Date(v).toLocaleString("en-IN", { dateStyle:"medium", timeStyle:"short" });
const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? "selected" : ""}>${esc(l)}</option>`).join("");
const ISSUE = "*, creator:profiles!created_by(name), assignee:profiles!assigned_to(name), supports(user_id), volunteers(user_id, profiles(name))";
let db, me = null;

function flash(msg, type = "error") {
  $(".flash")?.remove();
  main.insertAdjacentHTML("afterbegin", `<div class="flash ${type}" role="status">${esc(msg)}</div>`);
  scrollTo(0, 0);
}
async function q(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}
// Photo delete fail ho to bhi issue/user delete ho chuka hota hai, isliye error sirf console mein
async function removePhotos(paths) {
  if (!paths.length) return;
  const { error } = await db.storage.from("photos").remove(paths);
  if (error) console.warn(error.message);
}
function onSubmit(sel, work) {
  const form = $(sel);
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    try { await work(Object.fromEntries(new FormData(form))); }
    catch (err) { flash(err.message); }
    button.disabled = false;
  };
}
const card = (i) => `<article class="card">
  <span class="badge ${i.status}">${ST[i.status]}</span> <span class="badge priority-${i.priority}">${i.priority}</span>
  <h3><a href="#issue/${i.id}">${esc(i.title)}</a></h3>
  <p class="muted">${esc(i.category)} · ${esc(i.location)}</p>
  <p class="muted small">${date(i.created_at)} · ${i.supports.length} support</p></article>`;
const grid = (list) => list.length ? `<div class="grid">${list.map(card).join("")}</div>` : `<p class="muted">No issues yet.</p>`;

const themeLabel = () => document.documentElement.dataset.theme === "dark" ? "☀️ Light mode" : "🌙 Dark mode";
function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("cp-theme", next); } catch {}
  $('meta[name="theme-color"]').content = next === "dark" ? "#0b1020" : "#312e81";
  $(".theme-btn").textContent = themeLabel();
}
function nav() {
  document.body.className = me ? "with-sidebar" : "";
  header.className = me ? "sidebar" : "topbar";
  const ok = me && (me.approved || me.role === "admin");
  header.innerHTML = `<a class="logo" href="#">Campus<span>Pulse</span></a>
    <button class="menu-btn" aria-label="Menu">☰</button><nav><a href="#">Home</a>` + (me
    ? `${ok ? `<a href="#mine">Dashboard</a><a href="#issues">All issues</a><a href="#new">Report an issue</a><a href="#profile">My profile</a>` : ""}
       ${me.role === "admin" ? `<a href="#admin">Admin</a>` : ""}<button class="link-btn" id="out">Logout</button>
       <small class="who">${esc(me.name)} (${me.role})</small>`
    : `<a href="#login">Login</a><a class="btn" href="#register">Register</a>`) + `<button type="button" class="theme-btn">${themeLabel()}</button></nav>`;
  $(".theme-btn").onclick = toggleTheme;
  $(".menu-btn").onclick = () => header.classList.toggle("open");
  if (me) $("#out").onclick = async () => { await db.auth.signOut(); location.hash = ""; location.reload(); };
}

const pages = {
  async home() {
    const s = await q(db.rpc("public_stats"));
    const latest = me && (me.approved || me.role === "admin") ? await q(db.from("issues").select(ISSUE).order("id", { ascending:false }).limit(6)) : null;
    main.innerHTML = `<section class="hero"><h1>Campus problems, reported and resolved.</h1>
      <p>Report classroom, Wi-Fi, electricity, water, library and lab issues, and track every step.</p>
      <a class="btn big" href="#new">Report an Issue</a></section>
      <section class="stats">${[["total","Total reported"],["pending","Pending"],["active","Being worked on"],["resolved","Resolved"]]
        .map(([k, l]) => `<div class="card stat"><strong>${s[k]}</strong>${l}</div>`).join("")}</section>
      ${latest ? `<h2>Latest issues</h2>${grid(latest)}` : ""}`;
  },
  pending() {
    main.innerHTML = `<div class="card narrow"><h1>Waiting for approval</h1>
      <p>Your account (${esc(me.email)}) is waiting for admin approval.</p><button class="btn" id="check">Check again</button></div>`;
    $("#check").onclick = () => route();
  },
  async profile() {
    const [req] = await q(db.rpc("my_change"));
    const v = req || me;
    main.innerHTML = `<h1>My profile</h1><form class="card form narrow" id="pf">
      <p>Current: <strong>${esc(me.name)}</strong> · ${esc(me.email)} · College ID: ${esc(me.college_id || "-")}</p>
      ${req ? `<p class="muted">Your change request is waiting for admin approval. Submitting again replaces it.</p>` : ""}
      <label>Name<input name="name" required minlength="2" maxlength="80" value="${esc(v.name)}"></label>
      <label>Login email<input type="email" name="email" required value="${esc(v.email)}"></label>
      <label>Roll number / College ID<input name="college_id" maxlength="40" value="${esc(v.college_id)}"></label>
      <button class="btn">Send for approval</button></form>`;
    onSubmit("#pf", async (d) => {
      await q(db.rpc("request_change", { p_name: d.name, p_email: d.email, p_college_id: d.college_id }));
      await route();
      flash("Request sent to admin.", "success");
    });
  },
  register() { auth(true); },
  login() { auth(false); },
  async mine() {
    let r = db.from("issues").select(ISSUE).order("id", { ascending:false });
    if (me.role !== "admin") r = r.eq(me.role === "staff" ? "assigned_to" : "created_by", me.id);
    const list = await q(r);
    const count = (...s) => list.filter((i) => s.includes(i.status)).length;
    main.innerHTML = `<h1>Dashboard</h1><section class="stats">
      ${[["Total", list.length],["Pending", count("reported")],["Active", count("assigned","in_progress")],["Resolved", count("resolved")]]
        .map(([l, n]) => `<div class="card stat"><strong>${n}</strong>${l}</div>`).join("")}</section>
      <h2>${me.role === "staff" ? "Assigned to you" : me.role === "admin" ? "All issues" : "Your issues"}</h2>${grid(list)}`;
  },
  async issues() {
    const list = await q(db.from("issues").select(ISSUE).order("id", { ascending:false }).limit(500));
    main.innerHTML = `<h1>Campus issues</h1><div class="filters card">
      <input id="s" placeholder="Search" aria-label="Search">
      <select id="st" aria-label="Status">${opts([["","All status"], ...Object.entries(ST)])}</select>
      <select id="c" aria-label="Category">${opts([["","All categories"], ...CATS.map((c) => [c, c])])}</select></div><div id="list"></div>`;
    const show = () => {
      const s = $("#s").value.toLowerCase(), st = $("#st").value, c = $("#c").value;
      $("#list").innerHTML = grid(list.filter((i) => (!st || i.status === st) && (!c || i.category === c) &&
        `${i.title} ${i.description} ${i.location}`.toLowerCase().includes(s)));
    };
    $(".filters").oninput = show;
    show();
  },
  new() {
    main.innerHTML = `<h1>Report an issue</h1><form class="card form" id="f">
      <label>Title<input name="title" required minlength="5" maxlength="120"></label>
      <label>Description<textarea name="description" rows="4" required minlength="10" maxlength="2000"></textarea></label>
      <label>Location<input name="location" required minlength="2" maxlength="120"></label>
      <label>Category<select name="category">${opts(CATS.map((c) => [c, c]))}</select></label>
      <label>Priority<select name="priority">${opts([["low","Low"],["medium","Medium"],["high","High"]], "medium")}</select></label>
      <label>Photo (optional, 5 MB tak)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>
      <button class="btn">Submit</button></form>`;
    onSubmit("#f", async ({ photo, ...issue }) => {
      if (photo.size) {
        if (photo.size > 5242880) throw new Error("Image must be under 5 MB.");
        issue.image_path = `${me.id}/${crypto.randomUUID()}`;
        await q(db.storage.from("photos").upload(issue.image_path, photo, { contentType: photo.type }));
      }
      const row = await q(db.from("issues").insert(issue).select("id").single());
      location.hash = `issue/${row.id}`;
    });
  },
  async issue(id) {
    const [i, comments, history, users] = await Promise.all([
      q(db.from("issues").select(ISSUE).eq("id", id).single()),
      q(db.from("comments").select("*, profiles(name, role)").eq("issue_id", id).order("id")),
      q(db.from("history").select("*, profiles(name)").eq("issue_id", id).order("id")),
      me.role === "admin" ? q(db.rpc("admin_users")) : []
    ]);
    const photo = i.image_path ? (await q(db.storage.from("photos").createSignedUrl(i.image_path, 3600))).signedUrl : "";
    const mine = (t) => i[t].some((x) => x.user_id === me.id);
    const canUpdate = me.role === "admin" || (me.role === "staff" && i.assigned_to === me.id);
    const steps = ["reported","assigned","in_progress","resolved"];
    main.innerHTML = `<article class="card"><span class="badge ${i.status}">${ST[i.status]}</span> <span class="badge priority-${i.priority}">${i.priority}</span>
      <h1>${esc(i.title)}</h1><p class="muted">${esc(i.category)} · ${esc(i.location)} · by ${esc(i.creator.name)} · ${date(i.created_at)}</p>
      ${i.status === "rejected" ? "" : `<ol class="steps">${steps.map((s, n) => `<li class="${n <= steps.indexOf(i.status) ? "done" : ""}">${ST[s]}</li>`).join("")}</ol>`}
      <p class="pre">${esc(i.description)}</p>${photo ? `<img class="photo" src="${esc(photo)}" alt="Photo of the issue">` : ""}
      <p>Assigned to: <strong>${esc(i.assignee?.name || "Not assigned")}</strong></p>
      <div class="row"><button class="btn" data-t="supports">${mine("supports") ? "Supported ✓" : "Support"} (${i.supports.length})</button>
      <button class="btn" data-t="volunteers">${mine("volunteers") ? "Leave volunteering" : "Volunteer"} (${i.volunteers.length})</button></div>
      <p class="muted small">${i.volunteers.map((v) => esc(v.profiles.name)).join(", ")}</p>
      ${me.role === "admin" || i.created_by === me.id ? `<button class="btn danger" id="del">Delete issue</button>` : ""}</article>
      ${me.role === "admin" ? `<form class="card form" id="as"><h2>Assign staff</h2><select name="staff">
        ${opts([["","Not assigned"], ...users.filter((u) => u.role === "staff" && u.approved).map((u) => [u.id, u.name])], i.assigned_to || "")}</select><button class="btn">Save</button></form>` : ""}
      ${canUpdate ? `<form class="card form" id="up"><h2>Update status</h2><select name="status">${opts(Object.entries(ST), i.status)}</select>
        <input name="note" maxlength="500" placeholder="Note (optional)"><button class="btn">Update</button></form>` : ""}
      <h2>History</h2><ul class="card list">${history.map((h) => `<li><strong>${ST[h.status]}</strong> ${esc(h.note)}
        <span class="muted small">${esc(h.profiles?.name || "Deleted user")} · ${date(h.created_at)}</span></li>`).join("")}</ul>
      <h2>Comments</h2><ul class="card list">${comments.map((c) => `<li><strong>${esc(c.profiles.name)}</strong>
        <span class="muted small">(${c.profiles.role}) ${date(c.created_at)}</span><p class="pre">${esc(c.message)}</p>
        ${me.role === "admin" || c.user_id === me.id ? `<button class="btn danger" data-cdel="${c.id}">Delete</button>` : ""}</li>`).join("") || "<li>No comments yet.</li>"}</ul>
      <form class="card form" id="cm"><label>Add a comment<textarea name="message" required maxlength="1000"></textarea></label><button class="btn">Post</button></form>`;
    document.querySelectorAll("[data-t]").forEach((b) => b.onclick = async () => {
      b.disabled = true;
      const t = b.dataset.t;
      try {
        await q(mine(t) ? db.from(t).delete().match({ issue_id: i.id, user_id: me.id }) : db.from(t).insert({ issue_id: i.id }));
        await route();
      } catch (err) { flash(err.message); b.disabled = false; }
    });
    if ($("#del")) $("#del").onclick = async (e) => {
      if (!confirm(`Delete issue "${i.title}"? Its comments and history will also be deleted. This cannot be undone.`)) return;
      e.target.disabled = true;
      try {
        const gone = await q(db.from("issues").delete().eq("id", i.id).select("id"));
        if (!gone.length) throw new Error("Issue was not deleted.");
        if (i.image_path) await removePhotos([i.image_path]);
        location.hash = "issues";
      } catch (err) { flash(err.message); e.target.disabled = false; }
    };
    document.querySelectorAll("[data-cdel]").forEach((b) => b.onclick = async () => {
      if (!confirm("Delete this comment?")) return;
      b.disabled = true;
      try {
        const gone = await q(db.from("comments").delete().eq("id", b.dataset.cdel).select("id"));
        if (!gone.length) throw new Error("Comment was not deleted.");
        await route();
      } catch (err) { flash(err.message); b.disabled = false; }
    });
    onSubmit("#as", async (d) => { await q(db.rpc("assign_issue", { p_issue: i.id, p_staff: d.staff || null })); await route(); });
    onSubmit("#up", async (d) => { await q(db.rpc("set_status", { p_issue: i.id, p_status: d.status, p_note: d.note })); await route(); });
    onSubmit("#cm", async (d) => { await q(db.from("comments").insert({ issue_id: i.id, message: d.message.trim() })); await route(); });
  },
  async admin() {
    const [users, changes] = await Promise.all([q(db.rpc("admin_users")), q(db.rpc("admin_changes"))]);
    const waiting = users.filter((u) => !u.approved && u.role !== "admin");
    const active = users.filter((u) => !waiting.includes(u));
    const byId = Object.fromEntries(users.map((u) => [u.id, u]));
    const info = (u) => `${esc(u.name)}<br>${esc(u.email)}<br>ID: ${esc(u.college_id || "-")}`;
    const delBtn = (u, label) => `<button class="btn danger" data-del="${u.id}" data-name="${esc(u.name)}">${label}</button>`;
    main.innerHTML = `<h1>Admin</h1>
      <h2>New accounts waiting (${waiting.length})</h2><div class="card table-wrap"><table><tr><th>User</th><th>Action</th></tr>
      ${waiting.map((u) => `<tr><td>${info(u)}</td><td><button class="btn" data-ok="${u.id}">Approve</button> ${delBtn(u, "Reject")}</td></tr>`).join("")}</table></div>
      <h2>Profile change requests (${changes.length})</h2><div class="card table-wrap"><table><tr><th>Current</th><th>Requested</th><th>Action</th></tr>
      ${changes.map((c, n) => `<tr><td>${info(byId[c.user_id])}</td><td>${info(c)}</td>
        <td><button class="btn" data-req="${n}" data-yes="1">Approve</button> <button class="btn danger" data-req="${n}">Reject</button></td></tr>`).join("")}</table></div>
      <h2>Users and roles</h2><div class="card table-wrap"><table><tr><th>User</th><th>Role</th><th>Action</th></tr>
      ${active.map((u) => `<tr><td>${info(u)}</td><td>${u.role === "admin" ? "admin"
        : `<select data-u="${u.id}">${opts([["student","student"],["staff","staff"]], u.role)}</select>`}</td>
        <td>${u.role === "admin" ? "" : delBtn(u, "Delete")}</td></tr>`).join("")}</table></div>`;
    const act = (sel, event, work) => document.querySelectorAll(sel).forEach((el) => el[event] = async () => {
      el.disabled = true;
      try {
        const msg = await work(el);
        if (msg) { await route(); flash(msg, "success"); }
      } catch (err) { flash(err.message); }
      el.disabled = false;
    });
    act("[data-u]", "onchange", async (el) => {
      await q(db.rpc("set_role", { p_user: el.dataset.u, p_role: el.value }));
      return "Role updated.";
    });
    act("[data-ok]", "onclick", async (el) => {
      await q(db.rpc("approve_user", { p_user: el.dataset.ok }));
      return "User approved.";
    });
    act("[data-req]", "onclick", async (el) => {
      const c = changes[el.dataset.req], ok = !!el.dataset.yes;
      await q(db.rpc("decide_change", { p_user: c.user_id, p_ok: ok, p_seen: c.created_at }));
      return ok ? "Change approved." : "Change rejected.";
    });
    act("[data-del]", "onclick", async (el) => {
      if (!confirm(`Delete user "${el.dataset.name}"? Their issues and comments will also be deleted. This cannot be undone.`)) return;
      const own = await q(db.from("issues").select("image_path").eq("created_by", el.dataset.del).not("image_path", "is", null));
      await q(db.rpc("delete_user", { p_user: el.dataset.del }));
      await removePhotos(own.map((i) => i.image_path));
      return "User deleted.";
    });
  }
};

function auth(isNew) {
  main.innerHTML = `<form class="card form narrow" id="f"><h1>${isNew ? "Create account" : "Login"}</h1>
    ${isNew ? `<label>Name<input name="name" required minlength="2" maxlength="80"></label>
    <label>Roll number / College ID<input name="college_id" required maxlength="40"></label>` : ""}
    <label>Email<input type="email" name="email" required></label>
    <label>Password<input type="password" name="password" required ${isNew ? 'minlength="10"' : ""}></label>
    <button class="btn">${isNew ? "Register" : "Login"}</button></form>`;
  onSubmit("#f", async ({ name, college_id, email, password }) => {
    const data = await q(isNew
      ? db.auth.signUp({ email, password, options: { data: { name, college_id }, emailRedirectTo: location.href.split("#")[0] } })
      : db.auth.signInWithPassword({ email, password }));
    if (!data.session) return flash("Email check karke account confirm karein, phir login karein.", "success");
    location.hash = "mine";
  });
}

async function route() {
  let [page, id] = location.hash.slice(1).split("/");
  if (!Object.hasOwn(pages, page)) page = "home";
  try {
    const { data: { session } } = await db.auth.getSession();
    me = session ? await q(db.rpc("my_profile").maybeSingle()) : null;
    if (session && !me) await db.auth.signOut({ scope: "local" });
    if (!me && !["home","login","register"].includes(page)) page = "login";
    if (page === "admin" && me.role !== "admin") page = "home";
    if (me && !me.approved && me.role !== "admin" && page !== "home") page = "pending";
    else if (page === "pending") page = "home";
    nav();
    await pages[page](id);
  } catch (err) { flash(err.message); }
}

if (!window.supabase || CONFIG.url.startsWith("PASTE")) {
  main.innerHTML = `<div class="card">${window.supabase ? "config.js mein Supabase URL aur anon key bharein." : "Internet check karke page reload karein."}</div>`;
} else {
  db = supabase.createClient(CONFIG.url, CONFIG.key);
  addEventListener("hashchange", route);
  route();
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
