# v2 front-end — server-side integration

**For the developer wiring the Python side to the v2 front-end.**

The v2 restyle ([v2-frontend.md](v2-frontend.md)) is **view-only** — templates,
CSS, JS, images. The templates reference **one small piece of new controller
code** that is not part of that change and must be added for the signed-in pages
to work. Everything else is a drop-in re-skin: existing routes, context, and
model APIs are untouched.

Production already runs the equivalent controller; this is about getting a clean
checkout / CI to render the new pages.

---

## What to open / edit on the backend

One file needs edits for the pages to work; two test files need a small update.
**No new dependencies, no new endpoints beyond the one route, no model/storage/
schema changes.**

| File | Action | Section |
| --- | --- | --- |
| `src/radspion/web/agent.py` | **Add** the `GET /agent/data` (`mission_data`) route, and add an `intel_missions` dict to the existing dashboard context | §1 |
| `tests/test_personnel.py` | **Remove** one now-stale assertion (the removed CONFIDENTIAL stamp) | §2 |
| `tests/test_agent_dashboard.py` | *(optional)* **Add** tests for the new `/agent/data` route | §2 |
| `static/img/confidential_your_eyes_only.png` | *(optional)* delete — no longer referenced | §2 |

Nothing else in `web/`, `radspion.py`, `database.py`, the SQL, or the config is
touched. The route uses only facade methods that already exist.

---

## 0. Landing / About / Privacy know who is signed in

`src/radspion/web/main.py` — the `index`, `about` and `privacy` views now
resolve the optional session user (the same `resolve_optional_session_user()`
call the `activity` view makes) and pass it as `user`. The landing page swaps
its Google sign-in card for a "Session Active" card with a way into the
dashboard; `base_content_v2.html` gives About / Privacy the signed-in shell
(header bar, rail, footer) when `user` is set and the public shell otherwise.
No new routes, no storage changes; a signed-out visitor sees exactly what they
saw before.

## 1. Required: `mission_data` route + dashboard `intel_missions` context

`src/radspion/web/agent.py`. Without this, a clean checkout **500s on every
signed-in page** — the shared nav (`agent/_rail.html`, `agent/_mobile_nav.html`)
calls `url_for('agent.mission_data')`, and `dashboard.html` iterates
`intel_missions`.

```diff
@@ def dashboard():
     radspion.sync_mission_status(g.user.id)
     dashboard_groups = radspion.get_agent_dashboard(g.user.id)
     completed_total = dashboard_completed_total(dashboard_groups)
+    # Intel column: completed missions link their debrief and recovered data
+    # from the dashboard, so their rendered detail rides along.
+    intel_missions = {
+        mission.slug: detail
+        for group in dashboard_groups
+        for mission in group.missions
+        if mission.status == "completed"
+        and (detail := radspion.get_mission_detail(g.user.id, mission.slug)) is not None
+    }
     welcome_memo_html = None
     ...
     return render_template(
         "agent/dashboard.html",
         ...
+        intel_missions=intel_missions,
         post_login_clearance_result=pop_post_login_clearance_result(session),
     )


+@agent_bp.get("/data")
+@login_required
+def mission_data():
+    """Mission Data: recovered data and debriefs from every completed mission."""
+    radspion = current_app.extensions["radspion"]
+    radspion.sync_mission_status(g.user.id)
+    dashboard_groups = radspion.get_agent_dashboard(g.user.id)
+    completed_missions = [
+        {"group": group.name, "detail": detail}
+        for group in dashboard_groups
+        for mission in group.missions
+        if mission.status == "completed"
+        and (detail := radspion.get_mission_detail(g.user.id, mission.slug)) is not None
+    ]
+    return render_template(
+        "agent/mission_data.html",
+        user=g.user,
+        completed_missions=completed_missions,
+    )
```

Uses only existing facade methods (`sync_mission_status`, `get_agent_dashboard`,
`get_mission_detail`). No model, storage, or schema changes.

### Template ↔ context contract

| Template | Needs from the view |
| --- | --- |
| `agent/_rail.html`, `agent/_mobile_nav.html` | route **`agent.mission_data`** must exist |
| `agent/dashboard.html` | **`intel_missions`**: `dict[slug -> MissionDetail]` for completed missions (empty dict OK) |
| `agent/mission_data.html` | **`completed_missions`**: `list[{"group": str, "detail": MissionDetail}]`, dashboard order (arc grouping is derived in the template from first appearance) |

`MissionDetail` fields the templates read: `slug`, `title`, `status`,
`brief_html`, `debrief_html`, `recovered_data`. Top bar also reads
`user.codename` and `user.display_name`.

> **Perf note:** the dashboard and Mission Data render every completed mission's
> debrief markdown per request. Fine at classroom scale; if an agent can
> complete dozens of missions, consider an on-demand endpoint instead.

---

## 2. Two test assertions to drop

The v2 port intentionally removed two bits of markup. Update these tracked tests
alongside the templates:

- `tests/test_personnel.py` — remove `assert "confidential_your_eyes_only.png" in body`
  (the CONFIDENTIAL stamp was removed from the Personnel File). The image
  `static/img/confidential_your_eyes_only.png` is now unused.
- Add coverage for the new route if desired: `/agent/data` should render the
  completed missions' recovered data (`recovered-data__value`) and
  `data-intel-open="debrief:<slug>"` links, and an empty state (`datacard--empty`)
  for an agent with no completions.

Everything else in the existing suite passes against the v2 templates unchanged.

---

## 2a. Recovered Data "Upload file" — front end done, file handling is yours

> **For the backend devs:** the Upload file UI and its modal flow are built;
> how files are handled server-side is **your call**. Nothing below is wired on
> the server. The front end runs on a placeholder so it works end to end today.

The active mission's Recovered Data field (page and dashboard overlay) has an
**Upload file** band under the text area (Figma `104:236`).

**Agent flow**

1. **Upload file** opens a file picker. Choosing a file only **attaches** it:
   a line under the field shows `name · size` with a **Remove** link, and the
   button becomes **Replace file**. Files over 3 MB are refused on attach
   (`UPLOAD_MAX_BYTES`).
2. **Submit data** with a file attached opens the transmission modal, which:
   - **Uploading field data**: a progress bar, "Uploading intel.txt… N%".
   - **Processing field data**: the fake step sequence ("Verifying file
     integrity…", "Decrypting contents…", "Extracting field data…", "Checking
     agency records…"), running while the submit request is in flight.
   - The usual outcome (Data Accepted / Verification Failed / Previously
     Completed). A wrong answer keeps the file attached; a failed upload
     detaches it and shows a failure outcome.
3. With no file attached, Submit data behaves exactly as before (text area).

**The placeholder you'll replace:** `uploadFile(file, onProgress)` in
`static/js/mission-detail-submit.js`. Today it reads the file **in the browser**
(`FileReader`, so the bar tracks the local read), converts `\r\n` / `\r` to `\n`,
and resolves with the text, which the modal then submits as `completion_data`
through the existing `POST /api/missions/<slug>/submit` JSON request (see
[api.yaml](api.yaml)). The file input has **no `name`**; the file never reaches
the server as a file.

**Modal contract:** `RadspionTransmission.transmit({ ..., upload: { name,
run(onProgress) -> Promise, failure }, request(uploadResult) })` in
`static/js/transmission-modal.js`. `run` reports 0-100 progress and resolves
with whatever `request` needs; the bar is ramped over ~0.9s so a fast upload
doesn't flash. If `run` rejects, `failure` is shown as the outcome. Reduced
motion skips the animations but keeps the phase labels.

**Open questions for the devs** — decide, then swap `uploadFile` (and `request`):

- Should the **file itself** reach the server (an audit copy, binary payloads,
  answers the agent can't hand-edit), or is sending its text enough?
- **Field data can be any kind of file** (the picker has no type filter; the
  client caps size at 3 MB). The placeholder only works for text files: it
  sends the file's text, so an image, PDF or archive arrives mangled and can't
  match. Binary answers need the real upload, plus a way to compare them
  (`missions.completion_data` is text today; e.g. store a hash, or a file per
  mission).
- If sent: field name and body (`multipart/form-data` via XHR, so
  `upload.onprogress` can drive the bar), a server-side size limit
  (`MAX_CONTENT_LENGTH`, at least 3 MB to match the client), and text-vs-file
  precedence (the front end currently sends the file and ignores the text area
  when a file is attached).
- Should "Processing" reflect real server-side checks instead of fixed steps?
- `docs/api.yaml` and the tests would need to cover whatever you choose;
  `tests/acceptance/test_mission_upload_flows.py` covers the current UI.

---

## 3. Verifying

With section 1 applied, on a checkout with a test DB (`create_test_db --force`):

```bash
make            # ruff + unit suite
make acceptance # Playwright browser tests
```

All the behaviour-bearing selectors the JS and tests rely on are preserved:
`clearance-form`, `name="clearance_code"`, `data-transmission-modal`,
`data-mission-group`, `data-show-completed`, `data-group-counts`,
`mission-list__item` (with `data-mission-slug`, which replaced the visible
`mission-card__slug`), `status-badge` (mission page / overlay only),
`recovered-data-form`, `recovered-data__value`, `mission-detail__title`,
`mission-detail__meta`, `mission-panel__collapse`, `site-header--public`,
`site-header__agent-link[--current]`, `page page--activity`,
`page page--personnel`. The `_mission_chevron.html` fragment is byte-for-byte
unchanged (a unit test pins it).
