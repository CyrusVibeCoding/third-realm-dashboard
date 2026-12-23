(async function () {
  var COLS = [
    { key: "todo", label: "To Do" },
    { key: "in_progress", label: "In Progress" },
    { key: "review", label: "Review" },
    { key: "done", label: "Done" },
  ];
  var ARCHIVE_AGE_MS = 48 * 60 * 60 * 1000;
  var state = { profiles: [], tasks: [], q: "", who: "", view: "dashboard" };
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

  var refreshTimer;
  var refreshing = false;
  var refreshAgain = false;
  async function refreshBoard() {
    if (refreshing) return;
    clearTimeout(refreshTimer);
    refreshing = true;
    try {
      var data = await loadSharedBoard();
      state.profiles = data.members;
      state.tasks = data.tasks;
      $("boardStatus").hidden = true;
      renderPeople();
      renderBoard();
    } catch {
      $("boardStatus").hidden = false;
      $("boardStatus").textContent = "Could not refresh the shared board. Retrying shortly.";
    } finally {
      refreshing = false;
      refreshTimer = setTimeout(refreshBoard, refreshAgain ? 0 : 30000);
      refreshAgain = false;
    }
  }

  function sharedImages(images) {
    return Array.isArray(images) ? images.filter(function (url) {
      return typeof url === "string" && /^(https:\/\/|data:image\/(png|jpeg|webp|gif);base64,)/i.test(url);
    }) : [];
  }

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
    state.tasks.forEach(function (t) {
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
    return sharedImages(comment && comment.images);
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
        var imgs = sharedImages(t.images);
        var imgHtml = imgs.length ? '<div class="card-img" data-zoom="' + esc(imgs[0]) + '"><img src="' + esc(imgs[0]) + '" alt="" loading="lazy" draggable="false" />' +
          (imgs.length > 1 ? '<span class="more">+' + (imgs.length - 1) + "</span>" : "") + "</div>" : "";
        return '<div class="card done" tabindex="0" data-id="' + t.id + '">' + imgHtml +
          '<div class="top"><h5>' + esc(t.title) + '</h5></div>' +
          "<p>" + esc(t.description || "") + "</p>" +
          '<div class="meta"><span class="tagpill">📅 ' + fmtDate(t.due_date) + '</span>' +
          '<span class="tagpill ' + prio + '">' + esc(t.priority) + "</span>" +
          '<span class="assignee"><span class="avatar sm" style="background:' + (t.assignee ? colorFor(t.assignee) : "#aaa") + '">' +
          esc(initials(who)) + "</span>" + esc(who.split(" ")[0]) + "</span></div></div>";
      }).join("") || '<div class="empty-note">No archived tasks yet</div>';
      $("board").innerHTML = '<div><div class="col-head"><h3>Archive</h3><span class="count-pill">' + archived.length +
        '</span></div><div class="col-body" data-col="done">' + cards + "</div></div>";
      wireCards();
      return;
    }
    $("board").innerHTML = COLS.map(function (c) {
      var items = state.tasks.filter(function (t) { return t.status === c.key && visible(t); });
      var cards = items.map(function (t) {
        var prio = t.priority === "high" ? "prio-high" : t.priority === "low" ? "prio-low" : "prio-med";
        var who = t.assignee ? nameOf(t.assignee) : "Unassigned";
        var imgs = sharedImages(t.images);
        var imgHtml = imgs.length ? '<div class="card-img" data-zoom="' + esc(imgs[0]) + '"><img src="' + esc(imgs[0]) + '" alt="" loading="lazy" draggable="false" />' +
          (imgs.length > 1 ? '<span class="more">+' + (imgs.length - 1) + "</span>" : "") + "</div>" : "";
        return '<div class="card' + (t.status === "done" ? " done" : "") + '" tabindex="0" data-id="' + t.id + '">' + imgHtml +
          '<div class="top"><h5>' + esc(t.title) + '</h5></div>' +
          "<p>" + esc(t.description || "") + "</p>" +
          '<div class="meta"><span class="tagpill">📅 ' + fmtDate(t.due_date) + '</span>' +
          '<span class="tagpill ' + prio + '">' + esc(t.priority) + "</span>" +
          '<span class="assignee"><span class="avatar sm" style="background:' + (t.assignee ? colorFor(t.assignee) : "#aaa") + '">' +
          esc(initials(who)) + "</span>" + esc(who.split(" ")[0]) + "</span></div></div>";
      }).join("") || '<div class="empty-note">Nothing here yet</div>';
      return '<div><div class="col-head"><h3>' + c.label + '</h3><span class="count-pill">' + items.length +
        '</span></div><div class="col-body" data-col="' + c.key + '">' + cards + "</div></div>";
    }).join("");
    wireCards();
  }

  function wireCards() {
    document.querySelectorAll(".card").forEach(function (card) {
      card.addEventListener("click", function () { openDetail(card.dataset.id); });
      card.addEventListener("keydown", function (event) {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        openDetail(card.dataset.id);
      });
    });
    document.querySelectorAll("[data-zoom]").forEach(function (el) {
      el.addEventListener("click", function (event) {
        event.stopPropagation();
        $("lbImg").src = el.dataset.zoom;
        $("lightbox").classList.add("open");
      });
    });
  }

  function openDetail(id) {
    var t = state.tasks.find(function (x) { return String(x.id) === String(id); });
    if (!t) return;
    var cols = { todo: "To Do", in_progress: "In Progress", review: "Review", done: "Done" };
    var prio = t.priority === "high" ? "prio-high" : t.priority === "low" ? "prio-low" : "prio-med";
    var who = t.assignee ? nameOf(t.assignee) : "Unassigned";
    var imgs = sharedImages(t.images);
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
      '<section class="comments"><h4>Comments</h4><div class="comment-list">' + commentsHtml + '</div></section>' +
      '<div class="modal-actions"><button type="button" class="btn-ghost" id="dDone">Close</button></div>';
    $("detailBg").classList.add("open");
    $("dClose").focus();
    $("dClose").onclick = $("dDone").onclick = closeDetail;
    $("detail").querySelectorAll("[data-z]").forEach(function (im) {
      im.onclick = function () { $("lbImg").src = im.dataset.z; $("lightbox").classList.add("open"); };
    });
  }
  function closeDetail() { $("detailBg").classList.remove("open"); }

  var taskForm = $("taskForm");
  var saveTask = taskForm.querySelector('[type="submit"]');
  var taskFiles = [];

  function closeTaskForm() {
    if (saveTask.disabled) return;
    $("modalBg").classList.remove("open");
    $("addBtn").focus();
  }

  $("addBtn").addEventListener("click", function () {
    taskForm.reset();
    taskFiles = [];
    $("thumbs").textContent = "";
    $("taskError").textContent = "";
    $("fAssignee").innerHTML = '<option value="">Unassigned</option>' + state.profiles.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.display_name) + '</option>';
    }).join("");
    $("modalBg").classList.add("open");
    $("fTitle").focus();
  });
  $("cancelBtn").addEventListener("click", closeTaskForm);
  $("modalBg").addEventListener("click", function (event) {
    if (event.target === $("modalBg")) closeTaskForm();
  });

  function addTaskFiles(files) {
    if (saveTask.disabled) return;
    var next = taskFiles.concat(Array.from(files));
    if (next.length > 4 || next.some(function (file) {
      return !/^image\/(png|jpeg|webp|gif)$/.test(file.type) || !file.size;
    }) || next.reduce(function (total, file) { return total + file.size; }, 0) > 1000000) {
      $("taskError").textContent = "Use up to four PNG, JPEG, WebP, or GIF files under 1 MB total.";
      return;
    }
    taskFiles = next;
    $("taskError").textContent = "";
    renderTaskFiles();
  }

  function renderTaskFiles() {
    $("thumbs").replaceChildren();
    taskFiles.forEach(function (file, index) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "btn-ghost";
      button.textContent = "Remove " + file.name;
      button.onclick = function () {
        if (saveTask.disabled) return;
        taskFiles.splice(index, 1);
        renderTaskFiles();
      };
      $("thumbs").append(button);
    });
  }

  $("fFiles").addEventListener("change", function (event) {
    addTaskFiles(event.target.files);
    event.target.value = "";
  });
  taskForm.addEventListener("paste", function (event) {
    if (event.clipboardData && event.clipboardData.files.length) {
      event.preventDefault();
      addTaskFiles(event.clipboardData.files);
    }
  });

  taskForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (saveTask.disabled) return;
    var title = $("fTitle").value.trim();
    if (!title) {
      $("taskError").textContent = "Enter a task title.";
      $("fTitle").focus();
      return;
    }
    var task = {
      title: title,
      description: $("fDesc").value.trim(),
      assignee: $("fAssignee").value || null,
      priority: $("fPrio").value,
      status: $("fStatus").value,
      due_date: $("fDue").value || null
    };
    saveTask.disabled = true;
    saveTask.textContent = "Saving…";
    $("taskError").textContent = "";
    try {
      task.images = await Promise.all(taskFiles.map(function (file) {
        return new Promise(function (resolve, reject) {
          var reader = new FileReader();
          reader.onload = function () { resolve(reader.result); };
          reader.onerror = function () { reject(reader.error); };
          reader.readAsDataURL(file);
        });
      }));
      await createSharedTask(task);
    } catch {
      $("taskError").textContent = "Could not confirm the save. Check the board before trying again.";
      return;
    } finally {
      saveTask.disabled = false;
      saveTask.textContent = "Save";
    }
    closeTaskForm();
    $("search").value = state.q = "";
    $("filterAssignee").value = state.who = "";
    $("navDashboard").click();
    if (refreshing) {
      // A read already in flight may have started before the insert committed.
      refreshAgain = true;
    } else {
      refreshBoard();
    }
  });
  $("detailBg").addEventListener("click", function (e) { if (e.target === $("detailBg")) closeDetail(); });

  $("lightbox").addEventListener("click", function () { $("lightbox").classList.remove("open"); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if ($("lightbox").classList.contains("open")) $("lightbox").classList.remove("open");
    else if ($("modalBg").classList.contains("open")) closeTaskForm();
    else closeDetail();
  });
  $("search").addEventListener("input", function (e) { state.q = e.target.value; renderBoard(); });
  $("filterAssignee").addEventListener("change", function (e) { state.who = e.target.value; renderBoard(); });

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
  window.addEventListener("focus", refreshBoard);
  refreshBoard();
})();
