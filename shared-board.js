"use strict";

const sharedBoardApi = "https://gwlgkojgaenkixstfjlp.supabase.co/rest/v1/";
const sharedBoardKey = "sb_publishable_DWbEozCv7UsCPqWb2_uKyQ_Ywl5wKcU";

async function sharedRows(table, order) {
  const rows = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const query = new URLSearchParams({ order, limit: String(pageSize), offset: String(offset) });
    const response = await fetch(sharedBoardApi + table + "?" + query, {
      headers: { apikey: sharedBoardKey },
      cache: "no-store",
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error("Could not load " + table + " (" + response.status + ")");
    const page = await response.json();
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function loadSharedBoard() {
  const [members, tasks] = await Promise.all([
    sharedRows("third_realm_members", "display_name.asc,id.asc"),
    sharedRows("third_realm_tasks", "created_at.desc,id.asc")
  ]);
  return { members, tasks };
}

async function createSharedTask(task) {
  const response = await fetch(sharedBoardApi + "third_realm_tasks", {
    method: "POST",
    headers: { apikey: sharedBoardKey, "Content-Type": "application/json" },
    body: JSON.stringify(task),
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Could not create task (" + response.status + ")");
}
