(async function () {
  var COLS = [
    { key: "todo", label: "To Do" },
    { key: "in_progress", label: "In Progress" },
    { key: "review", label: "Review" },
    { key: "done", label: "Done" },
  ];
  var ARCHIVE_AGE_MS = 48 * 60 * 60 * 1000;
  var state = { profiles: [], tasks: [], editing: null, q: "", who: "", view: "dashboard", keep: [], pending: [], commentPending: [] };
  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement;
  var themeToggle = $("themeToggle");
  themeToggle.setAttribute("aria-pressed", String(root.dataset.theme === "dark"));
  themeToggle.addEventListener("click", function () {
    var dark = root.dataset.theme !== "dark";
    root.dataset.theme = dark ? "dark" : "light";
    themeToggle.setAttribute("aria-pressed", String(dark));
    try {
      localStorage.setItem("third-realm-dashboard-theme", root.dataset.theme);
    } catch {}
  });
  var COLORS = ["#2dc76a", "#e8833a", "#4a7bd8", "#c4478f", "#8a63d2"];
  function colorFor(id) {
    var hash = 0;
    for (var i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
    return COLORS[hash % COLORS.length];
  }
  function initials(name) {
    return name.trim().split(/\s+/).slice(0, 2).map(function (part) {
      return part.charAt(0);
    }).join("").toUpperCase();
  }
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
    });
  }

  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.classList.add("show");
    setTimeout(function () { t.classList.remove("show"); }, 2400);
  }

  var db;
  try {
    db = await openDashboardStorage();
    await load();
  } catch {
    toast("Browser storage is unavailable. Changes cannot be saved.");
  }

  async function load() {
    [state.profiles, state.tasks] = await Promise.all([db.list("members"), db.list("tasks")]);
    state.tasks.sort(function (a, b) { return b.created_at.localeCompare(a.created_at); });
  }

  async function change(store, id, update) {
    try {
      if (!db) throw new Error("Storage is unavailable");
      await db.change(store, id, update);
      await load();
      renderAll();
      return true;
    } catch {
      toast("Could not save. Check browser storage and try again.");
      return false;
    }
  }

  function readImages(files) {
    return Promise.all(files.map(function (file) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(reader.result); };
        reader.onerror = function () { reject(reader.error); };
        reader.readAsDataURL(file);
      });
    }));
  }

  $("addMember").addEventListener("click", async function () {
    var name = (prompt("Member name") || "").trim();
    if (!name) return;
    if (name.length > 60) { toast("Use a name under 61 characters."); return; }
    await change("members", crypto.randomUUID(), function () {
      return { display_name: name };
    });
  });

  function profile(id) { return state.profiles.find(function (x) { return x.id === id; }); }
  function nameOf(id) { var p = profile(id); return p ? p.display_name : "Unassigned"; }

  // ---- Sidebar / filters ----
  function renderPeople() {
    $("members").innerHTML = state.profiles.map(function (p) {
      var working = state.tasks.filter(function (t) { return t.assignee === p.id && t.status === "in_progress"; });
      var sub = working.length ? "Working on: " + esc(working[0].title) : "Not working on anything";
      var name = p.display_name;
      return '<div class="member"><div class="avatar" style="background:' + colorFor(p.id) + '">' +
        esc(initials(name)) + '<span class="dot"></span></div><div>' +
        esc(name) + "<small>" + sub + "</small></div></div>";
    }).join("");

    var opts = '<option value="">Everyone</option>' + state.profiles.map(function (p) {
      return '<option value="' + p.id + '">' + esc(p.display_name) + "</option>";
    }).join("");
    var cur = $("filterAssignee").value;
    $("filterAssignee").innerHTML = opts; $("filterAssignee").value = cur;

    $("fAssignee").innerHTML = '<option value="">Unassigned</option>' + state.profiles.map(function (p) {
      return '<option value="' + p.id + '">' + esc(p.display_name) + "</option>";
    }).join("");
  }

  // ---- Stats ----
  function renderStats() {
    $("statsPanel").style.display = state.view === "archive" ? "none" : "";
    var activeTasks = state.tasks.filter(function (t) { return !isArchivedTask(t); });
    var total = activeTasks.length;
    var done = activeTasks.filter(function (t) { return t.status === "done"; }).length;
    var pct = total ? Math.round((done / total) * 100) : 0;
    $("pct").textContent = pct + "%";
    $("kInProg").textContent = activeTasks.filter(function (t) { return t.status === "in_progress"; }).length;
    $("kOpen").textContent = total - done;

    // gauge: tick marks, filled up to pct
    var ticks = "", n = 36;
    for (var i = 0; i < n; i++) {
      var a = Math.PI + (Math.PI * i) / (n - 1);
      var x1 = 100 + Math.cos(a) * 78, y1 = 100 + Math.sin(a) * 78;
      var x2 = 100 + Math.cos(a) * 94, y2 = 100 + Math.sin(a) * 94;
      var on = (i / (n - 1)) * 100 <= pct && pct > 0;
      ticks += '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) +
        '" stroke="' + (on ? "var(--ink)" : "var(--gauge-track, #c9cab0)") + '" stroke-width="2.4" stroke-linecap="round"/>';
    }
    $("gaugeSvg").innerHTML = ticks;

    // bars: tasks finished per weekday this week (Mon..Fri)
    var now = new Date();
    var monday = new Date(now); monday.setHours(0, 0, 0, 0);
    monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    var counts = [0, 0, 0, 0, 0];
    activeTasks.forEach(function (t) {
      if (t.status !== "done" || !t.completed_at) return;
      var d = new Date(t.completed_at);
      var idx = Math.floor((d - monday) / 86400000);
      if (idx >= 0 && idx < 5) counts[idx]++;
    });
    var max = Math.max.apply(null, counts.concat([1]));
    var days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
    $("bars").innerHTML = counts.map(function (c, i) {
      var h = c ? Math.max(12, (c / max) * 80) : 8;
      return '<div class="bar-col"><div class="bar ' + (c ? "" : "empty") + '" style="height:' + h + 'px"></div><span>' + days[i] + "</span></div>";
    }).join("");
  }

  // ---- Board ----
  function fmtDate(d) {
    if (!d) return "No due date";
    var dt = new Date(d + "T00:00:00");
    return dt.toLocaleDateString(undefined, { day: "2-digit", month: "short" });
  }
  function fmtDateTime(d) {
    if (!d) return "";
    return new Date(d).toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  function taskComments(t) {
    if (!Array.isArray(t && t.comments)) return [];
    return t.comments.filter(function (c) {
      if (!c) return false;
      var text = typeof c.text === "string" ? c.text.trim() : "";
      return text.length > 0 || commentImages(c).length > 0;
    });
  }
  function commentImages(comment) {
    if (!Array.isArray(comment && comment.images)) return [];
    return comment.images.filter(function (x) { return typeof x === "string" && x; });
  }
  function visible(t) {
    if (state.view === "archive" && !isArchivedTask(t)) return false;
    if (state.view !== "archive" && isArchivedTask(t)) return false;
    if (state.who && t.assignee !== state.who) return false;
    if (state.q) {
      var hay = (t.title + " " + (t.description || "")).toLowerCase();
      if (hay.indexOf(state.q.toLowerCase()) === -1) return false;
    }
    return true;
  }
  function isArchivedTask(t) {
    if (!t || t.status !== "done") return false;
    var raw = t.completed_at || t.created_at;
    if (!raw) return false;
    var doneAt = new Date(raw).getTime();
    if (!isFinite(doneAt)) return false;
    return Date.now() - doneAt >= ARCHIVE_AGE_MS;
  }
  function syncNav() {
    $("navDashboard").classList.toggle("active", state.view === "dashboard");
    $("navArchive").classList.toggle("active", state.view === "archive");
  }
  function renderBoard() {
    if (state.view === "archive") {
      var archived = state.tasks.filter(function (t) { return visible(t); });
      var cards = archived.map(function (t) {
        var prio = t.priority === "high" ? "prio-high" : t.priority === "low" ? "prio-low" : "prio-med";
        var who = t.assignee ? nameOf(t.assignee) : "Unassigned";
        var imgs = (t.images || []);
        var imgHtml = imgs.length ? '<div class="card-img" data-zoom="' + esc(imgs[0]) + '"><img src="' + esc(imgs[0]) + '" alt="" loading="lazy" draggable="false" />' +
          (imgs.length > 1 ? '<span class="more">+' + (imgs.length - 1) + "</span>" : "") + "</div>" : "";
        return '<div class="card done" draggable="true" data-id="' + t.id + '">' + imgHtml +
          '<div class="top"><h5>' + esc(t.title) + '</h5><button class="menu" data-edit="' + t.id + '" title="Edit">⋮</button></div>' +
          "<p>" + esc(t.description || "") + "</p>" +
          '<div class="meta"><span class="tagpill">📅 ' + fmtDate(t.due_date) + '</span>' +
          '<span class="tagpill ' + prio + '">' + esc(t.priority) + "</span>" +
          '<span class="assignee"><span class="avatar sm" style="background:' + (t.assignee ? colorFor(t.assignee) : "#aaa") + '">' +
          esc(initials(who)) + "</span>" + esc(who.split(" ")[0]) + "</span></div></div>";
      }).join("") || '<div class="empty-note">No archived tasks yet</div>';
      $("board").innerHTML = '<div><div class="col-head"><h3>Archive</h3><span class="count-pill">' + archived.length +
        '</span></div><div class="col-body" data-col="done">' + cards + "</div></div>";
      wireDnD();
      return;
    }
    $("board").innerHTML = COLS.map(function (c) {
      var items = state.tasks.filter(function (t) { return t.status === c.key && visible(t); });
      var cards = items.map(function (t) {
        var prio = t.priority === "high" ? "prio-high" : t.priority === "low" ? "prio-low" : "prio-med";
        var who = t.assignee ? nameOf(t.assignee) : "Unassigned";
        var imgs = (t.images || []);
        var imgHtml = imgs.length ? '<div class="card-img" data-zoom="' + esc(imgs[0]) + '"><img src="' + esc(imgs[0]) + '" alt="" loading="lazy" draggable="false" />' +
          (imgs.length > 1 ? '<span class="more">+' + (imgs.length - 1) + "</span>" : "") + "</div>" : "";
        return '<div class="card' + (t.status === "done" ? " done" : "") + '" draggable="true" data-id="' + t.id + '">' + imgHtml +
          '<div class="top"><h5>' + esc(t.title) + '</h5><button class="menu" data-edit="' + t.id + '" title="Edit">⋮</button></div>' +
          "<p>" + esc(t.description || "") + "</p>" +
          '<div class="meta"><span class="tagpill">📅 ' + fmtDate(t.due_date) + '</span>' +
          '<span class="tagpill ' + prio + '">' + esc(t.priority) + "</span>" +
          '<span class="assignee"><span class="avatar sm" style="background:' + (t.assignee ? colorFor(t.assignee) : "#aaa") + '">' +
          esc(initials(who)) + "</span>" + esc(who.split(" ")[0]) + "</span></div></div>";
      }).join("") || '<div class="empty-note">Nothing here yet</div>';
      return '<div><div class="col-head"><h3>' + c.label + '</h3><span class="count-pill">' + items.length +
        '</span></div><div class="col-body" data-col="' + c.key + '">' + cards + "</div></div>";
    }).join("");
    wireDnD();
  }

  function wireDnD() {
    document.querySelectorAll(".card").forEach(function (el) {
      el.addEventListener("dragstart", function (e) {
        el.classList.add("dragging"); e.dataTransfer.setData("text/plain", el.dataset.id);
      });
      el.addEventListener("dragend", function () { el.classList.remove("dragging"); });
    });
    document.querySelectorAll(".col-body").forEach(function (col) {
      col.addEventListener("dragover", function (e) { e.preventDefault(); col.classList.add("over"); });
      col.addEventListener("dragleave", function () { col.classList.remove("over"); });
      col.addEventListener("drop", async function (e) {
        e.preventDefault(); col.classList.remove("over");
        var id = e.dataTransfer.getData("text/plain");
        await setStatus(id, col.dataset.col);
      });
    });
    document.querySelectorAll(".card").forEach(function (el) {
      el.addEventListener("click", function () { openDetail(el.dataset.id); });
    });
    document.querySelectorAll("[data-zoom]").forEach(function (el) {
      el.addEventListener("click", function (e) { e.stopPropagation(); $("lbImg").src = el.dataset.zoom; $("lightbox").classList.add("open"); });
    });
    document.querySelectorAll("[data-edit]").forEach(function (b) {
      b.addEventListener("click", function (e) { e.stopPropagation(); openModal(b.dataset.edit); });
    });
  }

  async function setStatus(id, status) {
    var t = state.tasks.find(function (x) { return String(x.id) === String(id); });
    if (!t || t.status === status) return;
    var patch = { status: status, completed_at: status === "done" ? new Date().toISOString() : null };
    await change("tasks", t.id, function (current) {
      if (!current || current.status === status) return current;
      return Object.assign(current, patch);
    });
  }

  // ---- Modal ----
  function openModal(id) {
    var t = id ? state.tasks.find(function (x) { return String(x.id) === String(id); }) : null;
    state.editing = t || null;
    $("modalTitle").textContent = t ? "Edit task" : "New task";
    $("fTitle").value = t ? t.title : "";
    $("fDesc").value = t ? t.description || "" : "";
    $("fAssignee").value = t ? t.assignee || "" : "";
    $("fPrio").value = t ? t.priority : "medium";
    $("fStatus").value = t ? t.status : "todo";
    $("fDue").value = t ? t.due_date || "" : "";
    $("delBtn").style.display = t ? "block" : "none";
    state.keep = t ? (t.images || []).slice() : [];
    state.pending = [];
    $("fFiles").value = "";
    renderThumbs();
    $("modalBg").classList.add("open");
    $("fTitle").focus();
  }
  function openDetail(id) {
    var t = state.tasks.find(function (x) { return String(x.id) === String(id); });
    if (!t) return;
    var cols = { todo: "To Do", in_progress: "In Progress", review: "Review", done: "Done" };
    var prio = t.priority === "high" ? "prio-high" : t.priority === "low" ? "prio-low" : "prio-med";
    var who = t.assignee ? nameOf(t.assignee) : "Unassigned";
    var imgs = (t.images || []);
    var comments = taskComments(t);
    function person(pid, nm) {
      return '<span class="avatar sm" style="background:' + (pid ? colorFor(pid) : "#aaa") + '">' + esc(initials(nm)) + "</span>" + esc(nm);
    }
    var commentsHtml = comments.length ? comments.map(function (c) {
      var cImgs = commentImages(c);
      return '<div class="comment-item"><div class="comment-meta"><strong>' + "Comment" + "</strong><span>" +
        esc(fmtDateTime(c.created_at)) + '</span></div>' +
        (c.text ? "<p>" + esc(c.text) + "</p>" : "") +
        (cImgs.length ? '<div class="comment-gallery">' + cImgs.map(function (a) {
          return '<img src="' + esc(a) + '" alt="" data-z="' + esc(a) + '" />';
        }).join("") + "</div>" : "") + "</div>";
    }).join("") : '<div class="comment-empty">No comments yet.</div>';
    state.commentPending = [];
    function renderCommentThumbs() {
      var root = $("dCommentThumbs");
      root.textContent = "";
      state.commentPending.forEach(function (f, i) {
        var wrap = document.createElement("div");
        wrap.className = "comment-file";
        var name = document.createElement("span");
        name.textContent = f.name;
        var btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.rc = String(i);
        btn.textContent = "×";
        btn.addEventListener("click", function () { state.commentPending.splice(+btn.dataset.rc, 1); renderCommentThumbs(); });
        wrap.appendChild(name);
        wrap.appendChild(btn);
        root.appendChild(wrap);
      });
    }
    function addCommentFiles(list) {
      Array.prototype.forEach.call(list, function (f) {
        if (!/^image\//.test(f.type)) return;
        if (f.size > 8 * 1024 * 1024) { toast(f.name + " is over 8 MB"); return; }
        state.commentPending.push(f);
      });
      renderCommentThumbs();
    }
    $("detail").innerHTML =
      '<div class="d-head"><h3>' + esc(t.title) + '</h3><button class="x" id="dClose" type="button">×</button></div>' +
      '<div class="chips"><span class="tagpill">' + cols[t.status] + '</span><span class="tagpill ' + prio + '">' + esc(t.priority) + " priority</span></div>" +
      '<div class="desc' + (t.description ? "" : " none") + '">' + (t.description ? esc(t.description) : "No details yet.") + "</div>" +
      (imgs.length ? '<div class="gallery">' + imgs.map(function (a) { return '<img src="' + esc(a) + '" alt="" data-z="' + esc(a) + '" />'; }).join("") + "</div>" : "") +
      '<div class="grid">' +
      "<div><small>Assigned to</small><span>" + person(t.assignee, who) + "</span></div>" +
      "<div><small>Due date</small><span>" + (t.due_date ? "📅 " + fmtDate(t.due_date) : "No due date") + "</span></div>" +
      "<div><small>Created</small><span>" + (t.created_at ? new Date(t.created_at).toLocaleDateString() : "") + "</span></div>" +
      "</div>" +
      '<section class="comments"><h4>Comments</h4><div class="comment-list">' + commentsHtml + '</div><form id="dCommentForm" class="comment-form">' +
      '<textarea id="dCommentInput" rows="3" maxlength="800" placeholder="Add a comment..."></textarea>' +
      '<label class="comment-attach"><span>Attach images or paste a screenshot</span><input id="dCommentFiles" type="file" accept="image/*" multiple /></label>' +
      '<div class="thumbs comment-thumbs" id="dCommentThumbs"></div>' +
      '<button type="submit" class="btn-primary" id="dCommentBtn">Post comment</button></form></section>' +
      '<div class="modal-actions"><button type="button" class="btn-ghost" id="dDone">Close</button><button type="button" class="btn-primary" id="dEdit">Edit task</button></div>';
    $("detailBg").classList.add("open");
    $("dClose").onclick = $("dDone").onclick = closeDetail;
    $("dEdit").onclick = function () { closeDetail(); openModal(t.id); };
    $("dCommentFiles").addEventListener("change", function (e) { addCommentFiles(e.target.files); e.target.value = ""; });
    $("dCommentInput").addEventListener("paste", function (e) {
      if (!e.clipboardData) return;
      addCommentFiles(e.clipboardData.files);
      if (e.clipboardData.files && e.clipboardData.files.length) e.preventDefault();
    });
    renderCommentThumbs();
    $("dCommentForm").onsubmit = async function (e) {
      e.preventDefault();
      var input = $("dCommentInput");
      var btn = $("dCommentBtn");
      var text = input.value.trim();
      if (btn.disabled || (!text && !state.commentPending.length)) return;
      btn.disabled = true;
      btn.textContent = "Posting...";
      try {
        var images = await readImages(state.commentPending);
        var comment = { text: text, images: images, created_at: new Date().toISOString() };
        if (await change("tasks", t.id, function (current) {
          if (!current) throw new Error("Task was deleted");
          current.comments = taskComments(current).concat(comment);
          return current;
        })) {
          if ($("dCommentBtn") === btn && $("detailBg").classList.contains("open")) openDetail(t.id);
          toast("Comment added");
        }
      } catch {
        toast("Could not read the attachment.");
      } finally {
        btn.disabled = false;
        btn.textContent = "Post comment";
      }
    };
    $("detail").querySelectorAll("[data-z]").forEach(function (im) {
      im.onclick = function () { $("lbImg").src = im.dataset.z; $("lightbox").classList.add("open"); };
    });
  }
  function closeDetail() { $("detailBg").classList.remove("open"); }
  $("detailBg").addEventListener("click", function (e) { if (e.target === $("detailBg")) closeDetail(); });

  function renderThumbs() {
    $("thumbs").querySelectorAll('img[src^="blob:"]').forEach(function (img) {
      URL.revokeObjectURL(img.src);
    });
    var h = state.keep.map(function (a, i) {
      return '<div class="thumb"><img src="' + esc(a || "") + '" alt="" /><button type="button" data-rk="' + i + '">×</button></div>';
    }).join("") + state.pending.map(function (f, i) {
      return '<div class="thumb"><img src="' + URL.createObjectURL(f) + '" alt="" /><button type="button" data-rp="' + i + '">×</button></div>';
    }).join("");
    $("thumbs").innerHTML = h;
    $("thumbs").querySelectorAll("[data-rk]").forEach(function (b) {
      b.addEventListener("click", function () { state.keep.splice(+b.dataset.rk, 1); renderThumbs(); });
    });
    $("thumbs").querySelectorAll("[data-rp]").forEach(function (b) {
      b.addEventListener("click", function () { state.pending.splice(+b.dataset.rp, 1); renderThumbs(); });
    });
  }
  function addFiles(list) {
    Array.prototype.forEach.call(list, function (f) {
      if (!/^image\//.test(f.type)) return;
      if (f.size > 8 * 1024 * 1024) { toast(f.name + " is over 8 MB"); return; }
      state.pending.push(f);
    });
    renderThumbs();
  }
  $("fFiles").addEventListener("change", function (e) { addFiles(e.target.files); e.target.value = ""; });
  document.addEventListener("paste", function (e) {
    if (!$("modalBg").classList.contains("open") || !e.clipboardData) return;
    addFiles(e.clipboardData.files);
  });
  $("lightbox").addEventListener("click", function () { $("lightbox").classList.remove("open"); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { $("lightbox").classList.remove("open"); closeModal(); closeDetail(); }
  });

  function closeModal() { $("modalBg").classList.remove("open"); }
  $("addBtn").addEventListener("click", function () { openModal(null); });
  $("cancelBtn").addEventListener("click", closeModal);
  $("modalBg").addEventListener("click", function (e) { if (e.target === $("modalBg")) closeModal(); });

  $("taskForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var status = $("fStatus").value;
    var row = {
      title: $("fTitle").value.trim(),
      description: $("fDesc").value.trim(),
      assignee: $("fAssignee").value || null,
      priority: $("fPrio").value,
      status: status,
      due_date: $("fDue").value || null,
    };
    if (!row.title) { toast("Enter a task title."); return; }
    var editing = state.editing;
    var keep = state.keep.slice();
    var saveBtn = $("taskForm").querySelector('[type="submit"]');
    if (saveBtn.disabled) return;
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving...";
    try {
      row.images = keep.concat(await readImages(state.pending));
      var id = editing ? editing.id : crypto.randomUUID();
      if (await change("tasks", id, function (current) {
        if (editing && !current) throw new Error("Task was deleted");
        var now = new Date().toISOString();
        if (!current || current.status !== status) row.completed_at = status === "done" ? now : null;
        return Object.assign(current || { created_at: now }, row);
      })) {
        if (state.editing === editing) closeModal();
        toast("Saved");
      }
    } catch {
      toast("Could not read the attachment.");
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save";
    }
  });
  $("delBtn").addEventListener("click", async function () {
    if (!state.editing || !confirm("Delete this task?")) return;
    var editing = state.editing;
    if (await change("tasks", editing.id, function () { return undefined; })) {
      if (state.editing === editing) closeModal();
      toast("Deleted");
    }
  });
  $("search").addEventListener("input", function (e) { state.q = e.target.value; renderBoard(); });
  $("filterAssignee").addEventListener("change", function (e) { state.who = e.target.value; renderBoard(); });

  function renderAll() { renderPeople(); renderStats(); renderBoard(); }
  $("navDashboard").addEventListener("click", function (e) {
    e.preventDefault();
    state.view = "dashboard";
    syncNav();
    renderBoard();
  });
  $("navArchive").addEventListener("click", function (e) {
    e.preventDefault();
    state.view = "archive";
    syncNav();
    renderBoard();
  });
  syncNav();
  renderAll();
})();
